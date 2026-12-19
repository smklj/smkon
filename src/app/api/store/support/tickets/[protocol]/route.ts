import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import {
  createSupportAccessToken,
  supportTicketCookieName,
  verifySupportAccessToken,
} from "@/lib/support/access-token";
import {
  getSupportSettings,
  recordSupportEvent,
  resolveStoreOrganizationId,
  signSupportAttachments,
  type AnySupabase,
} from "@/lib/support/repository";
import {
  normalizeEmail,
  normalizeProtocol,
  validateCsatPayload,
  validateMessageBody,
} from "@/lib/support/validation";
import type { SupportAttachment, SupportTicket } from "@/lib/support/types";
import { log } from "@/lib/observability/log";

type RouteContext = { params: Promise<{ protocol: string }> };

async function loadVerifiedCustomerTicket(
  request: NextRequest,
  rawProtocol: string,
  suppliedEmail: string | null,
) {
  const protocol = normalizeProtocol(rawProtocol);
  if (!protocol) return { error: "Protocolo inválido (ex.: SUP-261219-A1B2C3).", status: 400 } as const;

  const service = createServiceClient();
  if (!service) return { error: "Serviço indisponível.", status: 503 } as const;
  const db = service as AnySupabase;

  const orgId = await resolveStoreOrganizationId(db);
  if (!orgId) return { error: "Workspace não encontrado.", status: 404 } as const;

  const { data: ticketRow } = await db
    .from("support_tickets")
    .select("*")
    .eq("organization_id", orgId)
    .eq("protocol", protocol)
    .maybeSingle();

  if (!ticketRow) return { error: "Protocolo não encontrado ou e-mail não confere.", status: 404 } as const;
  const ticket = ticketRow as SupportTicket;

  const cookieToken = request.cookies.get(supportTicketCookieName(protocol))?.value;
  const cookieValid = verifySupportAccessToken(cookieToken, protocol, ticket.customer_email);
  const emailMatch = Boolean(suppliedEmail && suppliedEmail === ticket.customer_email);

  if (!cookieValid && !emailMatch) {
    return { error: "Protocolo não encontrado ou e-mail não confere.", status: 404 } as const;
  }

  return { db, orgId, ticket, shouldSetCookie: !cookieValid && emailMatch } as const;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const ip = getClientIp(request);
    const rate = checkStoreRateLimit(`support:ticket:get:${ip}`, 30, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Muitas consultas. Aguarde alguns segundos." }, { status: 429 });
    }

    const { protocol } = await context.params;
    const emailParam = normalizeEmail(request.nextUrl.searchParams.get("email"));
    const verified = await loadVerifiedCustomerTicket(request, protocol, emailParam);
    if ("error" in verified) {
      return NextResponse.json({ error: verified.error }, { status: verified.status });
    }

    const { db, orgId, ticket, shouldSetCookie } = verified;

    // Cliente NUNCA recebe support_ticket_internal_notes nem campos internos de gestão
    const [msgRes, attRes, csatRes, settings] = await Promise.all([
      db
        .from("support_ticket_messages")
        .select("id,sender_type,sender_name,channel,body,created_at")
        .eq("organization_id", orgId)
        .eq("ticket_id", ticket.id)
        .order("created_at", { ascending: true }),
      db
        .from("support_ticket_attachments")
        .select("id,ticket_id,message_id,storage_path,file_name,mime_type,size_bytes,uploaded_by_type,created_at")
        .eq("organization_id", orgId)
        .eq("ticket_id", ticket.id)
        .order("created_at", { ascending: true }),
      db
        .from("support_satisfaction")
        .select("rating,resolved_confirmed,comment,created_at")
        .eq("organization_id", orgId)
        .eq("ticket_id", ticket.id)
        .maybeSingle(),
      getSupportSettings(db, orgId),
    ]);

    const signedAttachments = await signSupportAttachments(
      db,
      (attRes.data ?? []) as SupportAttachment[],
    );

    const canReopen =
      (ticket.status === "resolved" || ticket.status === "closed") &&
      settings.allow_customer_reopen_days > 0 &&
      Boolean(
        ticket.resolved_at &&
          Date.now() - new Date(ticket.resolved_at).getTime() <=
            settings.allow_customer_reopen_days * 24 * 60 * 60 * 1000,
      );

    const response = NextResponse.json({
      ticket: {
        protocol: ticket.protocol,
        subject: ticket.subject,
        category_slug: ticket.category_slug,
        order_code: ticket.order_code,
        status: ticket.status,
        channel: ticket.channel,
        customer_name: ticket.customer_name,
        created_at: ticket.created_at,
        updated_at: ticket.updated_at,
        first_response_due_at: ticket.first_response_due_at,
        resolved_at: ticket.resolved_at,
        can_reopen: canReopen,
      },
      messages: msgRes.data ?? [],
      attachments: signedAttachments.map((a) => ({
        id: a.id,
        file_name: a.file_name,
        mime_type: a.mime_type,
        size_bytes: a.size_bytes,
        uploaded_by_type: a.uploaded_by_type,
        created_at: a.created_at,
        signed_url: a.signed_url ?? null,
      })),
      satisfaction: csatRes.data ?? null,
    });

    if (shouldSetCookie) {
      response.cookies.set(
        supportTicketCookieName(ticket.protocol),
        createSupportAccessToken(ticket.protocol, ticket.customer_email),
        {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        },
      );
    }

    return response;
  } catch (err) {
    log("error", "api.store.support.ticket.get", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Não foi possível consultar o protocolo." }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const ip = getClientIp(request);
    const rate = checkStoreRateLimit(`support:ticket:post:${ip}`, 20, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Muitas ações em sequência. Aguarde alguns instantes." }, { status: 429 });
    }

    const { protocol } = await context.params;
    const rawBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const emailParam = normalizeEmail(rawBody.email);
    const verified = await loadVerifiedCustomerTicket(request, protocol, emailParam);
    if ("error" in verified) {
      return NextResponse.json({ error: verified.error }, { status: verified.status });
    }

    const { db, orgId, ticket } = verified;
    const action = typeof rawBody.action === "string" ? rawBody.action : "reply";

    if (action === "csat") {
      if (ticket.status !== "resolved" && ticket.status !== "closed") {
        return NextResponse.json(
          { error: "A avaliação fica disponível após a resolução do atendimento." },
          { status: 409 },
        );
      }
      const parsed = validateCsatPayload(rawBody);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

      const { error } = await db.from("support_satisfaction").upsert(
        {
          organization_id: orgId,
          ticket_id: ticket.id,
          rating: parsed.value.rating,
          resolved_confirmed: parsed.value.resolved_confirmed,
          comment: parsed.value.comment,
        },
        { onConflict: "organization_id,ticket_id" },
      );
      if (error) throw error;

      await recordSupportEvent(db, {
        organization_id: orgId,
        ticket_id: ticket.id,
        event_type: "csat_submitted",
        actor_type: "customer",
        actor_name: ticket.customer_name,
        payload: { rating: parsed.value.rating, resolved_confirmed: parsed.value.resolved_confirmed },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "reopen") {
      if (ticket.status !== "resolved" && ticket.status !== "closed") {
        return NextResponse.json({ error: "Este ticket já está em aberto." }, { status: 409 });
      }
      const settings = await getSupportSettings(db, orgId);
      const maxMs = settings.allow_customer_reopen_days * 24 * 60 * 60 * 1000;
      if (
        settings.allow_customer_reopen_days <= 0 ||
        (ticket.resolved_at && Date.now() - new Date(ticket.resolved_at).getTime() > maxMs)
      ) {
        return NextResponse.json(
          { error: "O prazo para reabertura deste protocolo expirou. Por favor, abra um novo ticket." },
          { status: 409 },
        );
      }

      const reason = typeof rawBody.body === "string" ? rawBody.body.trim().slice(0, 4000) : "";
      await db
        .from("support_tickets")
        .update({
          status: "waiting_support",
          reopened_count: ticket.reopened_count + 1,
          version: ticket.version + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ticket.id)
        .eq("organization_id", orgId);

      if (reason) {
        await db.from("support_ticket_messages").insert({
          organization_id: orgId,
          ticket_id: ticket.id,
          sender_type: "customer",
          sender_name: ticket.customer_name,
          channel: "web_center",
          body: reason,
        });
      }

      await recordSupportEvent(db, {
        organization_id: orgId,
        ticket_id: ticket.id,
        event_type: "reopened",
        actor_type: "customer",
        actor_name: ticket.customer_name,
        payload: { reopened_count: ticket.reopened_count + 1 },
      });

      return NextResponse.json({ ok: true, status: "waiting_support" });
    }

    // Ação padrão: resposta do cliente
    if (ticket.status === "closed") {
      return NextResponse.json(
        { error: "Este atendimento foi encerrado. Reabra o protocolo (se elegível) ou abra uma nova solicitação." },
        { status: 409 },
      );
    }

    const parsedMsg = validateMessageBody(rawBody);
    if (!parsedMsg.ok) return NextResponse.json({ error: parsedMsg.error }, { status: 400 });

    const { data: msg, error: msgError } = await db
      .from("support_ticket_messages")
      .insert({
        organization_id: orgId,
        ticket_id: ticket.id,
        sender_type: "customer",
        sender_name: ticket.customer_name,
        channel: "web_center",
        body: parsedMsg.value.body,
        idempotency_key: parsedMsg.value.idempotency_key,
      })
      .select("id,sender_type,sender_name,channel,body,created_at")
      .single();

    if (msgError) throw msgError;

    const nextStatus = ticket.status === "waiting_customer" ? "waiting_support" : ticket.status;
    await db
      .from("support_tickets")
      .update({
        status: nextStatus,
        version: ticket.version + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", ticket.id)
      .eq("organization_id", orgId);

    await recordSupportEvent(db, {
      organization_id: orgId,
      ticket_id: ticket.id,
      event_type: "message_customer",
      actor_type: "customer",
      actor_name: ticket.customer_name,
      payload: { message_id: msg.id },
    });

    return NextResponse.json({ message: msg, status: nextStatus }, { status: 201 });
  } catch (err) {
    log("error", "api.store.support.ticket.post", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Não foi possível processar sua ação." }, { status: 500 });
  }
}

