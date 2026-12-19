import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import {
  createVerifiedSupportCookieValue,
  hasValidSupportAccessCookie,
  safeSupportProtocol,
  supportAccessCookieName,
} from "@/lib/support/protocol";
import { canTransitionTicketStatus } from "@/lib/support/state-machine";
import { isSupportStatus } from "@/lib/support/types";
import { log } from "@/lib/observability/log";

type RouteContext = { params: Promise<{ protocol: string }> };

async function loadAuthorizedTicket(request: NextRequest, rawProtocol: string, emailParam?: string) {
  const protocol = safeSupportProtocol(rawProtocol);
  if (!protocol) return { error: NextResponse.json({ error: "Protocolo inválido.", code: "invalid_protocol" }, { status: 400 }) } as const;

  const supabase = createServiceClient();
  if (!supabase) {
    return { error: NextResponse.json({ error: "Central de Suporte indisponível.", code: "service_unavailable" }, { status: 503 }) } as const;
  }

  const { data: ticket, error } = await supabase
    .from("support_tickets")
    .select("*")
    .eq("protocol", protocol)
    .maybeSingle();

  if (error || !ticket) {
    return { error: NextResponse.json({ error: "Protocolo não encontrado.", code: "ticket_not_found" }, { status: 404 }) } as const;
  }

  const cookieVal = request.cookies.get(supportAccessCookieName(protocol))?.value;
  const hasCookie = hasValidSupportAccessCookie({
    protocol: ticket.protocol,
    accessTokenHash: ticket.access_token_hash,
    customerEmail: ticket.customer_email,
    cookieValue: cookieVal,
  });

  const cleanEmail = emailParam?.trim().toLowerCase();
  const hasEmailMatch = Boolean(cleanEmail && ticket.customer_email.toLowerCase() === cleanEmail);

  if (!hasCookie && !hasEmailMatch) {
    return {
      error: NextResponse.json(
        { error: "Informe o e-mail usado na abertura do chamado para consultar este protocolo.", code: "email_required" },
        { status: 401 },
      ),
    } as const;
  }

  return { supabase, ticket, shouldSetCookie: hasEmailMatch && !hasCookie } as const;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`support-lookup:${clientIp}`, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas consultas em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const { protocol } = await params;
    const emailParam = request.nextUrl.searchParams.get("email") || undefined;
    const ctx = await loadAuthorizedTicket(request, protocol, emailParam);
    if ("error" in ctx) return ctx.error;

    // Isolamento estrito: notas internas (`is_internal_note = true`) JAMAIS são retornadas ao cliente!
    const [messagesRes, csatRes] = await Promise.all([
      ctx.supabase
        .from("support_messages")
        .select("id, sender_type, sender_name, body, channel, created_at")
        .eq("ticket_id", ctx.ticket.id)
        .eq("is_internal_note", false)
        .order("created_at", { ascending: true }),
      ctx.supabase
        .from("support_csat_ratings")
        .select("rating, comment, created_at")
        .eq("ticket_id", ctx.ticket.id)
        .maybeSingle(),
    ]);

    const res = NextResponse.json({
      ticket: {
        protocol: ctx.ticket.protocol,
        status: ctx.ticket.status,
        category_slug: ctx.ticket.category_slug,
        subject: ctx.ticket.subject,
        order_code: ctx.ticket.order_code,
        customer_name: ctx.ticket.customer_name,
        sla_first_response_due_at: ctx.ticket.sla_first_response_due_at,
        sla_resolution_due_at: ctx.ticket.sla_resolution_due_at,
        resolved_at: ctx.ticket.resolved_at,
        created_at: ctx.ticket.created_at,
        updated_at: ctx.ticket.updated_at,
      },
      messages: messagesRes.data ?? [],
      csat: csatRes.data ?? null,
    });

    if (ctx.shouldSetCookie) {
      res.cookies.set(
        supportAccessCookieName(ctx.ticket.protocol),
        createVerifiedSupportCookieValue(ctx.ticket.protocol, ctx.ticket.customer_email),
        {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 14,
        },
      );
    }

    return res;
  } catch (err) {
    log("error", "store.support.ticket.get", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Erro ao consultar protocolo.", code: "internal_error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`support-reply:${clientIp}`, 20, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas mensagens em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const { protocol } = await params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: "Corpo inválido.", code: "invalid_body" }, { status: 400 });

    const emailParam = typeof body.email === "string" ? body.email : undefined;
    const ctx = await loadAuthorizedTicket(request, protocol, emailParam);
    if ("error" in ctx) return ctx.error;

    // Ação 1: Avaliação CSAT (1 a 5)
    if (body.action === "csat") {
      const rating = Number(body.rating);
      const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 1000) : null;
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return NextResponse.json({ error: "Informe uma nota de 1 a 5.", code: "invalid_rating" }, { status: 400 });
      }
      if (ctx.ticket.status !== "resolved" && ctx.ticket.status !== "closed") {
        return NextResponse.json({ error: "A avaliação fica disponível após a resolução do atendimento.", code: "csat_not_ready" }, { status: 409 });
      }

      const { error: csatErr } = await ctx.supabase
        .from("support_csat_ratings")
        .upsert(
          {
            organization_id: ctx.ticket.organization_id,
            ticket_id: ctx.ticket.id,
            rating,
            comment,
          },
          { onConflict: "ticket_id" },
        );

      if (csatErr) {
        return NextResponse.json({ error: "Falha ao registrar avaliação.", code: "csat_failed" }, { status: 500 });
      }

      await ctx.supabase.from("support_ticket_events").insert({
        organization_id: ctx.ticket.organization_id,
        ticket_id: ctx.ticket.id,
        event_type: rating <= 2 ? "csat_low_alert" : "csat_submitted",
        actor_type: "customer",
        actor_name: ctx.ticket.customer_name,
        detail: { rating },
      });

      return NextResponse.json({ ok: true, rating });
    }

    // Ação 2: Nova mensagem do cliente (ou reabertura)
    const messageBody = typeof body.message === "string" ? body.message.trim() : "";
    if (messageBody.length < 1 || messageBody.length > 8000) {
      return NextResponse.json({ error: "Escreva uma mensagem válida.", code: "invalid_message" }, { status: 400 });
    }

    const currentStatus = isSupportStatus(ctx.ticket.status) ? ctx.ticket.status : "open";
    if (currentStatus === "closed") {
      return NextResponse.json({ error: "Este chamado já está encerrado. Abra uma nova solicitação.", code: "ticket_closed" }, { status: 409 });
    }

    let nextStatus = currentStatus;
    let reopenedCount = ctx.ticket.reopened_count;
    let pausedSeconds = ctx.ticket.sla_paused_seconds;

    if (currentStatus === "resolved" || currentStatus === "awaiting_customer") {
      const check = canTransitionTicketStatus(currentStatus, "awaiting_agent", "customer", {
        resolvedAt: ctx.ticket.resolved_at,
      });
      if (!check.ok) {
        return NextResponse.json({ error: check.message, code: check.code }, { status: 409 });
      }
      nextStatus = "awaiting_agent";
      if (currentStatus === "resolved") reopenedCount += 1;
      if (currentStatus === "awaiting_customer" && ctx.ticket.sla_paused_at) {
        const deltaSec = Math.max(0, Math.round((Date.now() - new Date(ctx.ticket.sla_paused_at).getTime()) / 1000));
        pausedSeconds += deltaSec;
      }
    }

    const { data: msg, error: msgErr } = await ctx.supabase
      .from("support_messages")
      .insert({
        organization_id: ctx.ticket.organization_id,
        ticket_id: ctx.ticket.id,
        sender_type: "customer",
        sender_name: ctx.ticket.customer_name,
        body: messageBody,
        is_internal_note: false,
        channel: ctx.ticket.channel,
      })
      .select("id, sender_type, sender_name, body, channel, created_at")
      .single();

    if (msgErr || !msg) {
      return NextResponse.json({ error: "Falha ao enviar mensagem.", code: "message_failed" }, { status: 500 });
    }

    await Promise.all([
      ctx.supabase
        .from("support_tickets")
        .update({
          status: nextStatus,
          reopened_count: reopenedCount,
          sla_paused_at: null,
          sla_paused_seconds: pausedSeconds,
          version: ctx.ticket.version + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ctx.ticket.id),
      ctx.supabase.from("support_ticket_events").insert({
        organization_id: ctx.ticket.organization_id,
        ticket_id: ctx.ticket.id,
        event_type: currentStatus === "resolved" ? "ticket_reopened" : "customer_replied",
        actor_type: "customer",
        actor_name: ctx.ticket.customer_name,
        detail: { from_status: currentStatus, to_status: nextStatus },
      }),
    ]);

    return NextResponse.json({ message: msg, status: nextStatus }, { status: 201 });
  } catch (err) {
    log("error", "store.support.ticket.post", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Erro interno ao responder chamado.", code: "internal_error" }, { status: 500 });
  }
}
