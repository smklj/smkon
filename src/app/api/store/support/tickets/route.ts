import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import {
  checkStoreRateLimit,
  getClientIp,
  safeOrderCode,
  sha256Hex,
} from "@/lib/security/store-security";
import {
  generateSupportProtocol,
  supportAccessCookieName,
} from "@/lib/support/protocol";
import {
  computeTicketSlaDeadlines,
  DEFAULT_BUSINESS_HOURS,
  type BusinessHoursConfig,
} from "@/lib/support/sla-engine";
import { selectBestAgentForTicket } from "@/lib/support/distribution";
import { sanitizeDiagnosticPayload } from "@/lib/support/diagnostics";
import { INITIAL_SUPPORT_CATEGORIES, isSupportChannel } from "@/lib/support/types";
import { log } from "@/lib/observability/log";
import type { Json } from "@/lib/supabase/database.types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`support-create:${clientIp}`, 8, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas solicitações abertas em sequência. Aguarde alguns minutos.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: "Dados da solicitação inválidos.", code: "invalid_body" }, { status: 400 });
    }

    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const customerEmail = typeof body.customerEmail === "string" ? body.customerEmail.trim().toLowerCase() : "";
    const customerPhone = typeof body.customerPhone === "string" ? body.customerPhone.trim().slice(0, 40) : null;
    const rawCategory = typeof body.categorySlug === "string" ? body.categorySlug.trim().toLowerCase() : "outros";
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const channel = isSupportChannel(body.channel) ? body.channel : "web";
    const rawOrderCode = typeof body.orderCode === "string" && body.orderCode.trim() ? safeOrderCode(body.orderCode) : null;

    if (customerName.length < 2 || customerName.length > 160) {
      return NextResponse.json({ error: "Informe seu nome completo (2 a 160 caracteres).", code: "invalid_name" }, { status: 400 });
    }
    if (!EMAIL_RE.test(customerEmail) || customerEmail.length > 200) {
      return NextResponse.json({ error: "Informe um e-mail válido para acompanhamento do protocolo.", code: "invalid_email" }, { status: 400 });
    }
    if (subject.length < 3 || subject.length > 200) {
      return NextResponse.json({ error: "Informe um assunto entre 3 e 200 caracteres.", code: "invalid_subject" }, { status: 400 });
    }
    if (description.length < 5 || description.length > 8000) {
      return NextResponse.json({ error: "Descreva sua solicitação com pelo menos 5 caracteres.", code: "invalid_description" }, { status: 400 });
    }

    const categoryMeta =
      INITIAL_SUPPORT_CATEGORIES.find((c) => c.slug === rawCategory) ??
      INITIAL_SUPPORT_CATEGORIES[INITIAL_SUPPORT_CATEGORIES.length - 1];

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Central de Suporte indisponível neste ambiente.", code: "service_unavailable" },
        { status: 503 },
      );
    }

    // Resolve organização da loja (via pedido vinculado ou store_settings principal)
    let organizationId: string | null = null;
    let linkedOrderId: string | null = null;

    if (rawOrderCode) {
      const { data: orderRow } = await supabase
        .from("store_orders")
        .select("id, organization_id, customer_email")
        .eq("order_code", rawOrderCode)
        .maybeSingle();
      if (orderRow && orderRow.customer_email.toLowerCase() === customerEmail) {
        organizationId = orderRow.organization_id;
        linkedOrderId = orderRow.id;
      }
    }

    if (!organizationId) {
      const { data: settingsRow } = await supabase
        .from("store_settings")
        .select("organization_id")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      organizationId = settingsRow?.organization_id ?? null;
    }

    if (!organizationId) {
      const { data: orgRow } = await supabase
        .from("organizations")
        .select("id")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      organizationId = orgRow?.id ?? null;
    }

    if (!organizationId) {
      return NextResponse.json({ error: "Organização da loja não configurada.", code: "org_not_found" }, { status: 503 });
    }

    // Garante categorias/departamentos inicializados idempotentemente
    await supabase.rpc("support_bootstrap_workspace", { p_organization_id: organizationId });

    const [catRowRes, slaRes, agentsRes] = await Promise.all([
      supabase
        .from("support_categories")
        .select("department_id, default_priority")
        .eq("organization_id", organizationId)
        .eq("slug", categoryMeta.slug)
        .maybeSingle(),
      supabase
        .from("support_sla_config")
        .select("*")
        .eq("organization_id", organizationId)
        .maybeSingle(),
      supabase
        .from("support_agents")
        .select("user_id, display_name, availability_status, is_active, department_slugs, specialties, max_concurrent_tickets")
        .eq("organization_id", organizationId)
        .eq("is_active", true)
        .eq("availability_status", "online"),
    ]);

    const slaRow = slaRes.data;
    const slaCfg: BusinessHoursConfig = slaRow
      ? {
          businessDays: Array.isArray(slaRow.business_days) ? slaRow.business_days : DEFAULT_BUSINESS_HOURS.businessDays,
          startHour: Number(slaRow.start_hour ?? 9),
          endHour: Number(slaRow.end_hour ?? 18),
          utcOffsetMinutes: -180,
          holidays: Array.isArray(slaRow.holidays) ? slaRow.holidays.map(String) : [],
          firstResponseBusinessHours: Number(slaRow.first_response_business_hours ?? 9),
          resolutionBusinessHours: Number(slaRow.resolution_business_hours ?? 27),
        }
      : DEFAULT_BUSINESS_HOURS;

    const now = new Date();
    const deadlines = computeTicketSlaDeadlines(now, slaCfg);

    // Distribuição automática por menor carga se houver atendente online
    let assignedAgentId: string | null = null;
    if (slaRow?.auto_assign_enabled !== false && (agentsRes.data?.length ?? 0) > 0) {
      const onlineIds = (agentsRes.data ?? []).map((a) => a.user_id);
      const { data: openCounts } = await supabase
        .from("support_tickets")
        .select("assigned_agent_id")
        .eq("organization_id", organizationId)
        .in("assigned_agent_id", onlineIds)
        .not("status", "in", "(resolved,closed)");

      const countMap = new Map<string, number>();
      for (const row of openCounts ?? []) {
        if (row.assigned_agent_id) {
          countMap.set(row.assigned_agent_id, (countMap.get(row.assigned_agent_id) ?? 0) + 1);
        }
      }

      const chosen = selectBestAgentForTicket(
        (agentsRes.data ?? []).map((a) => ({
          userId: a.user_id,
          displayName: a.display_name,
          availabilityStatus: a.availability_status as "online" | "busy" | "away" | "offline",
          isActive: a.is_active,
          departmentSlugs: a.department_slugs ?? [],
          specialties: a.specialties ?? [],
          maxConcurrentTickets: a.max_concurrent_tickets,
          activeTicketCount: countMap.get(a.user_id) ?? 0,
        })),
        { categorySlug: categoryMeta.slug },
      );
      assignedAgentId = chosen?.userId ?? null;
    }

    const protocol = generateSupportProtocol(now);
    const rawAccessToken = randomBytes(24).toString("hex");
    const accessTokenHash = sha256Hex(rawAccessToken);
    const diagnosticPayload = categoryMeta.capturesDiagnostics
      ? sanitizeDiagnosticPayload(body.diagnostics)
      : null;

    // Cliente NUNCA define a própria prioridade (OS-01 §7): vem da regra da categoria no servidor
    const priority = (catRowRes.data?.default_priority as "low" | "normal" | "high" | "urgent" | undefined) ?? categoryMeta.defaultPriority;

    const { data: ticket, error: insertErr } = await supabase
      .from("support_tickets")
      .insert({
        organization_id: organizationId,
        protocol,
        access_token_hash: accessTokenHash,
        channel,
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: customerPhone,
        order_code: rawOrderCode,
        order_id: linkedOrderId,
        department_id: catRowRes.data?.department_id ?? null,
        category_slug: categoryMeta.slug,
        subject,
        description,
        status: assignedAgentId ? "awaiting_agent" : "open",
        priority,
        assigned_agent_id: assignedAgentId,
        sla_first_response_due_at: deadlines.firstResponseDueAt,
        sla_resolution_due_at: deadlines.resolutionDueAt,
        diagnostic_payload: diagnosticPayload as unknown as Json,
      })
      .select("id, protocol, status, category_slug, subject, sla_first_response_due_at, sla_resolution_due_at, created_at")
      .single();

    if (insertErr || !ticket) {
      log("error", "store.support.create_ticket_failed", { error: insertErr?.message });
      return NextResponse.json(
        { error: "Não foi possível registrar seu chamado agora. Tente novamente.", code: "ticket_create_failed" },
        { status: 500 },
      );
    }

    await Promise.all([
      supabase.from("support_messages").insert({
        organization_id: organizationId,
        ticket_id: ticket.id,
        sender_type: "customer",
        sender_name: customerName,
        body: description,
        is_internal_note: false,
        channel,
      }),
      supabase.from("support_ticket_events").insert({
        organization_id: organizationId,
        ticket_id: ticket.id,
        event_type: "ticket_created",
        actor_type: "customer",
        actor_name: customerName,
        detail: {
          category_slug: categoryMeta.slug,
          channel,
          auto_assigned: Boolean(assignedAgentId),
          order_code: rawOrderCode,
        },
      }),
    ]);

    const res = NextResponse.json({ ticket }, { status: 201 });
    res.cookies.set(supportAccessCookieName(ticket.protocol), rawAccessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    log("error", "store.support.tickets.post", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Erro interno ao abrir chamado.", code: "internal_error" }, { status: 500 });
  }
}
