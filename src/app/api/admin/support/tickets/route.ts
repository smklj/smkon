import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import {
  ensureSupportBootstrap,
  getSupportSettings,
  recordSupportEvent,
  type AnySupabase,
} from "@/lib/support/repository";
import { addBusinessMinutes, evaluateTicketSla } from "@/lib/support/sla";
import { generateTicketProtocol, isValidChannel, isValidUuid, validateCreateCustomerTicket } from "@/lib/support/validation";
import { TICKET_PRIORITIES, TICKET_STATUSES, type SupportTicket } from "@/lib/support/types";

export async function GET(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.tickets.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    await ensureSupportBootstrap(db, organizationId);

    const params = new URL(request.url).searchParams;
    const view = params.get("view") || "all";
    const status = params.get("status") || "";
    const priority = params.get("priority") || "";
    const category = params.get("category") || "";
    const channel = params.get("channel") || "";
    const assigned = params.get("assigned") || "";
    const q = (params.get("q") || "").trim().slice(0, 120);
    const page = Math.max(1, Number(params.get("page") || 1) || 1);
    const pageSize = Math.min(50, Math.max(5, Number(params.get("pageSize") || 20) || 20));

    let query = db
      .from("support_tickets")
      .select("*", { count: "exact" })
      .eq("organization_id", organizationId);

    if (view === "mine") {
      query = query.eq("assigned_to", ctx.user.id).not("status", "in", "(resolved,closed)");
    } else if (view === "unassigned") {
      query = query.is("assigned_to", null).not("status", "in", "(resolved,closed)");
    } else if (view === "urgent") {
      query = query.eq("priority", "urgent").not("status", "in", "(resolved,closed)");
    } else if (view === "overdue") {
      const nowIso = new Date().toISOString();
      query = query
        .not("status", "in", "(resolved,closed,waiting_customer)")
        .or(`first_response_due_at.lt.${nowIso},resolution_due_at.lt.${nowIso}`);
    }

    if (status && (TICKET_STATUSES as readonly string[]).includes(status)) {
      query = query.eq("status", status);
    }
    if (priority && (TICKET_PRIORITIES as readonly string[]).includes(priority)) {
      query = query.eq("priority", priority);
    }
    if (category) {
      query = query.eq("category_slug", category);
    }
    if (channel && isValidChannel(channel)) {
      query = query.eq("channel", channel);
    }
    if (assigned === "unassigned") {
      query = query.is("assigned_to", null);
    } else if (assigned) {
      if (!isValidUuid(assigned)) {
        return jsonError(400, "invalid_assigned", "Filtro de atendente inválido.");
      }
      query = query.eq("assigned_to", assigned);
    }
    if (q) {
      const safeQ = q.replace(/[%_,()]/g, "");
      if (safeQ) {
        query = query.or(
          `protocol.ilike.%${safeQ}%,subject.ilike.%${safeQ}%,customer_name.ilike.%${safeQ}%,customer_email.ilike.%${safeQ}%,order_code.ilike.%${safeQ}%`,
        );
      }
    }

    const sortBy = params.get("sort") === "due" ? "first_response_due_at" : "updated_at";
    const ascending = params.get("dir") === "asc";
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data, count, error } = await query
      .order(sortBy, { ascending, nullsFirst: false })
      .range(from, to);

    if (error) throw error;

    const now = new Date();
    const items = ((data ?? []) as SupportTicket[]).map((ticket) => ({
      ...ticket,
      sla: evaluateTicketSla(ticket, now),
    }));

    return NextResponse.json({
      items,
      total: count ?? items.length,
      page,
      pageSize,
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.tickets.get", err, "Falha ao listar tickets de suporte.");
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.tickets.write");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    await ensureSupportBootstrap(db, organizationId);

    const rawBody = await request.json().catch(() => null);
    const parsed = validateCreateCustomerTicket(rawBody);
    if (!parsed.ok) return jsonError(400, "invalid_ticket", parsed.error);

    const settings = await getSupportSettings(db, organizationId);
    const now = new Date();
    const protocol = generateTicketProtocol(now, randomBytes(4).toString("hex"));
    const firstDue = addBusinessMinutes(now, 540, {
      timezone: settings.timezone,
      businessHours: settings.business_hours,
      holidays: settings.holidays,
    });
    const resDue = addBusinessMinutes(now, 1620, {
      timezone: settings.timezone,
      businessHours: settings.business_hours,
      holidays: settings.holidays,
    });

    const rawChannel = (rawBody as Record<string, unknown> | null)?.channel;
    const channel = isValidChannel(rawChannel) ? rawChannel : parsed.value.channel;

    const { data: ticket, error } = await db
      .from("support_tickets")
      .insert({
        organization_id: organizationId,
        protocol,
        channel,
        customer_name: parsed.value.customer_name,
        customer_email: parsed.value.customer_email,
        customer_phone: parsed.value.customer_phone,
        order_code: parsed.value.order_code,
        category_slug: parsed.value.category_slug,
        assigned_to: ctx.user.id,
        subject: parsed.value.subject,
        description: parsed.value.description,
        status: "in_analysis",
        priority: "normal",
        first_response_due_at: firstDue.toISOString(),
        resolution_due_at: resDue.toISOString(),
        diagnostics: parsed.value.diagnostics,
      })
      .select("*")
      .single();

    if (error || !ticket) throw error ?? new Error("Falha ao criar ticket.");

    await db.from("support_ticket_messages").insert({
      organization_id: organizationId,
      ticket_id: ticket.id,
      sender_type: "customer",
      sender_name: parsed.value.customer_name,
      channel,
      body: parsed.value.description,
    });

    await recordSupportEvent(db, {
      organization_id: organizationId,
      ticket_id: ticket.id,
      event_type: "created",
      actor_type: "agent",
      actor_id: ctx.user.id,
      actor_name: ctx.user.email || "Atendente",
      payload: { protocol, channel, source: "admin_manual" },
    });

    return NextResponse.json({ ticket }, { status: 201 });
  } catch (err) {
    return toErrorResponse("api.admin.support.tickets.post", err, "Falha ao registrar ticket.");
  }
}

