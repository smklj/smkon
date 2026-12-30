import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import {
  dispatchSupportNotification,
  recordSupportEvent,
  signSupportAttachments,
  type AnySupabase,
} from "@/lib/support/repository";
import { evaluateTicketSla } from "@/lib/support/sla";
import { evaluateEscalationRecommendation } from "@/lib/support/routing";
import { analyzeTicketTriage, findPotentialDuplicates } from "@/lib/support/triage";
import {
  isValidUuid,
  validateAdminTicketPatch,
  validateMessageBody,
} from "@/lib/support/validation";
import {
  TICKET_STATUS_LABEL,
  type SupportAttachment,
  type SupportTicket,
  type TicketStatus,
} from "@/lib/support/types";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const ctx = await requirePanelPermission("support.tickets.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    const { id } = await context.params;
    if (!isValidUuid(id)) return jsonError(400, "invalid_id", "Identificador de ticket inválido.");

    const { data: ticketRow, error } = await db
      .from("support_tickets")
      .select("*")
      .eq("id", id)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (error) throw error;
    if (!ticketRow) return jsonError(404, "not_found", "Ticket não encontrado.");
    const ticket = ticketRow as SupportTicket;

    // GET mantém-se somente leitura (presença de visualização deve ser sinalizada via mutação explícita).

    const [msgRes, notesRes, attRes, eventsRes, csatRes, customerTicketsRes, ordersRes] = await Promise.all([
      db
        .from("support_ticket_messages")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("ticket_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("support_ticket_internal_notes")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("ticket_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("support_ticket_attachments")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("ticket_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("support_ticket_events")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("ticket_id", id)
        .order("created_at", { ascending: true }),
      db
        .from("support_satisfaction")
        .select("rating,resolved_confirmed,comment,created_at")
        .eq("organization_id", organizationId)
        .eq("ticket_id", id)
        .maybeSingle(),
      db
        .from("support_tickets")
        .select("id,protocol,subject,status,priority,order_code,customer_email,created_at")
        .eq("organization_id", organizationId)
        .eq("customer_email", ticket.customer_email)
        .order("created_at", { ascending: false })
        .limit(15),
      // Perfil contextual do cliente: apenas status e código dos pedidos (NUNCA dados de pagamento!)
      db
        .from("store_orders")
        .select("order_code,status,payment_status,created_at")
        .eq("organization_id", organizationId)
        .eq("customer_email", ticket.customer_email)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    const signedAttachments = await signSupportAttachments(db, (attRes.data ?? []) as SupportAttachment[]);
    const sla = evaluateTicketSla(ticket);
    const triage = analyzeTicketTriage(ticket.subject, ticket.description);
    const duplicates = findPotentialDuplicates(
      {
        id: ticket.id,
        customer_email: ticket.customer_email,
        order_code: ticket.order_code,
        subject: ticket.subject,
      },
      customerTicketsRes.data ?? [],
    );
    const unassignedMinutes = ticket.assigned_to
      ? 0
      : Math.max(0, Math.round((Date.now() - new Date(ticket.created_at).getTime()) / 60_000));
    const escalation = evaluateEscalationRecommendation({
      priority: ticket.priority,
      escalated_level: ticket.escalated_level,
      reopened_count: ticket.reopened_count,
      isOverdue: sla.isOverdue,
      unassignedMinutes,
    });

    const otherViewerActive = Boolean(
      ticket.active_viewer_id &&
        ticket.active_viewer_id !== ctx.user.id &&
        ticket.active_viewer_at &&
        Date.now() - new Date(ticket.active_viewer_at).getTime() < 5 * 60 * 1000,
    );

    return NextResponse.json({
      ticket,
      sla,
      otherViewerActive,
      messages: msgRes.data ?? [],
      internalNotes: notesRes.data ?? [],
      attachments: signedAttachments,
      events: eventsRes.data ?? [],
      satisfaction: csatRes.data ?? null,
      customerProfile: {
        name: ticket.customer_name,
        email: ticket.customer_email,
        phone: ticket.customer_phone,
        ticketHistory: customerTicketsRes.data ?? [],
        recentOrders: ordersRes.data ?? [],
      },
      assistive: {
        triage,
        duplicates,
        escalation,
      },
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.ticket.get", err, "Falha ao carregar detalhes do ticket.");
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const ctx = await requirePanelPermission("support.tickets.write");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    const { id } = await context.params;
    if (!isValidUuid(id)) return jsonError(400, "invalid_id", "Identificador de ticket inválido.");

    const rawBody = await request.json().catch(() => null);
    const parsed = validateAdminTicketPatch(rawBody);
    if (!parsed.ok) return jsonError(400, "invalid_patch", parsed.error);

    const { data: currentRow, error: loadErr } = await db
      .from("support_tickets")
      .select("*")
      .eq("id", id)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (loadErr) throw loadErr;
    if (!currentRow) return jsonError(404, "not_found", "Ticket não encontrado.");
    const current = currentRow as SupportTicket;

    // Controle de concorrência otimista: impede sobrescrever alterações de outro atendente
    if (parsed.value.expected_version !== undefined && parsed.value.expected_version !== current.version) {
      return jsonError(
        409,
        "concurrency_conflict",
        "Este ticket foi atualizado por outro atendente enquanto você editava. Recarregue antes de salvar.",
      );
    }

    const nowIso = new Date().toISOString();
    const patchPayload: Record<string, unknown> = {
      version: current.version + 1,
      updated_at: nowIso,
    };

    const eventsToLog: Array<{ type: string; payload: Record<string, unknown> }> = [];

    if (parsed.value.status !== undefined && parsed.value.status !== current.status) {
      patchPayload.status = parsed.value.status;
      if (parsed.value.status === "resolved") patchPayload.resolved_at = nowIso;
      if (parsed.value.status === "closed") patchPayload.closed_at = nowIso;
      eventsToLog.push({
        type:
          parsed.value.status === "resolved"
            ? "resolved"
            : parsed.value.status === "closed"
              ? "closed"
              : "status_changed",
        payload: { from: current.status, to: parsed.value.status },
      });
    }

    if (parsed.value.priority !== undefined && parsed.value.priority !== current.priority) {
      patchPayload.priority = parsed.value.priority;
      eventsToLog.push({
        type: "priority_changed",
        payload: { from: current.priority, to: parsed.value.priority },
      });
    }

    if (parsed.value.assigned_to !== undefined && parsed.value.assigned_to !== current.assigned_to) {
      if (parsed.value.assigned_to !== null) {
        const { data: member } = await db
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", organizationId)
          .eq("user_id", parsed.value.assigned_to)
          .maybeSingle();
        if (!member) {
          return jsonError(400, "invalid_assignee", "Responsável não pertence a este workspace.");
        }
      }
      patchPayload.assigned_to = parsed.value.assigned_to;
      eventsToLog.push({
        type: current.assigned_to ? "transferred" : "assigned",
        payload: { from: current.assigned_to, to: parsed.value.assigned_to },
      });
    }

    if (parsed.value.queue_id !== undefined && parsed.value.queue_id !== current.queue_id) {
      if (parsed.value.queue_id !== null) {
        const { data: queue } = await db
          .from("support_queues")
          .select("id")
          .eq("id", parsed.value.queue_id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (!queue) {
          return jsonError(400, "invalid_queue", "Fila não encontrada neste workspace.");
        }
      }
      patchPayload.queue_id = parsed.value.queue_id;
      eventsToLog.push({
        type: "transferred",
        payload: { queue_from: current.queue_id, queue_to: parsed.value.queue_id },
      });
    }

    if (parsed.value.category_slug !== undefined && parsed.value.category_slug !== current.category_slug) {
      patchPayload.category_slug = parsed.value.category_slug;
    }

    if (parsed.value.incident_id !== undefined && parsed.value.incident_id !== current.incident_id) {
      if (parsed.value.incident_id !== null) {
        const { data: incident } = await db
          .from("support_incidents")
          .select("id")
          .eq("id", parsed.value.incident_id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (!incident) {
          return jsonError(400, "invalid_incident", "Incidente não encontrado neste workspace.");
        }
      }
      patchPayload.incident_id = parsed.value.incident_id;
      eventsToLog.push({
        type: "incident_linked",
        payload: { incident_id: parsed.value.incident_id },
      });
    }

    if (parsed.value.escalated_level !== undefined && parsed.value.escalated_level !== current.escalated_level) {
      patchPayload.escalated_level = parsed.value.escalated_level;
      eventsToLog.push({
        type: "escalated",
        payload: { from: current.escalated_level, to: parsed.value.escalated_level },
      });
    }

    if (parsed.value.related_ticket_ids !== undefined) {
      patchPayload.related_ticket_ids = parsed.value.related_ticket_ids;
    }

    const { data: updated, error: updateErr } = await db
      .from("support_tickets")
      .update(patchPayload)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .eq("version", current.version)
      .select("*")
      .maybeSingle();

    if (updateErr) throw updateErr;
    if (!updated) {
      return jsonError(
        409,
        "concurrency_conflict",
        "Conflito de edição concorrente detectado. Atualize o ticket e tente novamente.",
      );
    }

    const actorName = ctx.user.email || "Atendente";
    for (const ev of eventsToLog) {
      await recordSupportEvent(db, {
        organization_id: organizationId,
        ticket_id: id,
        event_type: ev.type,
        actor_type: "agent",
        actor_id: ctx.user.id,
        actor_name: actorName,
        payload: ev.payload,
      });
    }

    if (parsed.value.status && parsed.value.status !== current.status) {
      const label = TICKET_STATUS_LABEL[parsed.value.status as TicketStatus];
      const esc = (v: string) =>
        v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      await dispatchSupportNotification(db, {
        organization_id: organizationId,
        ticket_id: id,
        recipient_type: "customer",
        recipient_address: current.customer_email,
        event_type: `status_${parsed.value.status}`,
        subject: `[SMKON] Atualização do protocolo ${current.protocol}: ${label}`,
        text: `Olá, ${current.customer_name}!\n\nSeu atendimento (${current.protocol}) teve o status atualizado para: ${label}.\nAcompanhe os detalhes na Central de Suporte da SMKON.`,
        html: `<p>Olá, <strong>${esc(current.customer_name)}</strong>!</p><p>Seu atendimento <strong>${esc(current.protocol)}</strong> teve o status atualizado para: <strong>${esc(label)}</strong>.</p>`,
      });
    }

    return NextResponse.json({ ticket: updated });
  } catch (err) {
    return toErrorResponse("api.admin.support.ticket.patch", err, "Falha ao atualizar ticket.");
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const ctx = await requirePanelPermission("support.tickets.write");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    const { id } = await context.params;
    if (!isValidUuid(id)) return jsonError(400, "invalid_id", "Identificador de ticket inválido.");

    const rawBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof rawBody.action === "string" ? rawBody.action : "reply";

    const { data: ticketRow } = await db
      .from("support_tickets")
      .select("*")
      .eq("id", id)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!ticketRow) return jsonError(404, "not_found", "Ticket não encontrado.");
    const ticket = ticketRow as SupportTicket;
    const actorName = ctx.user.email || "Equipe SMKON";

    if (action === "internal_note") {
      const parsed = validateMessageBody(rawBody);
      if (!parsed.ok) return jsonError(400, "invalid_note", parsed.error);
      const rawNoteType = typeof rawBody.note_type === "string" ? rawBody.note_type : "internal";
      const noteType =
        rawNoteType === "qa_review" || rawNoteType === "escalation" ? rawNoteType : "internal";

      const { data: note, error } = await db
        .from("support_ticket_internal_notes")
        .insert({
          organization_id: organizationId,
          ticket_id: id,
          author_user_id: ctx.user.id,
          author_name: actorName,
          note_type: noteType,
          body: parsed.value.body.slice(0, 4000),
        })
        .select("*")
        .single();

      if (error) throw error;

      await recordSupportEvent(db, {
        organization_id: organizationId,
        ticket_id: id,
        event_type: "internal_note",
        actor_type: "agent",
        actor_id: ctx.user.id,
        actor_name: actorName,
        payload: { note_type: noteType },
      });

      return NextResponse.json({ note }, { status: 201 });
    }

    // Resposta oficial ao cliente
    const parsedMsg = validateMessageBody(rawBody);
    if (!parsedMsg.ok) return jsonError(400, "invalid_message", parsedMsg.error);

    const { data: message, error: msgErr } = await db
      .from("support_ticket_messages")
      .insert({
        organization_id: organizationId,
        ticket_id: id,
        sender_type: "agent",
        sender_user_id: ctx.user.id,
        sender_name: actorName,
        channel: ticket.channel,
        body: parsedMsg.value.body,
        idempotency_key: parsedMsg.value.idempotency_key,
      })
      .select("*")
      .single();

    if (msgErr) throw msgErr;

    const nowIso = new Date().toISOString();
    const requestedStatus = typeof rawBody.next_status === "string" ? rawBody.next_status : "waiting_customer";
    const nextStatus: TicketStatus =
      requestedStatus === "resolved" || requestedStatus === "in_progress" || requestedStatus === "waiting_customer"
        ? requestedStatus
        : "waiting_customer";

    const updateFields: Record<string, unknown> = {
      status: nextStatus,
      version: ticket.version + 1,
      updated_at: nowIso,
    };
    if (!ticket.first_responded_at) updateFields.first_responded_at = nowIso;
    if (!ticket.assigned_to) updateFields.assigned_to = ctx.user.id;
    if (nextStatus === "resolved") updateFields.resolved_at = nowIso;

    await db
      .from("support_tickets")
      .update(updateFields)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId);

    await recordSupportEvent(db, {
      organization_id: organizationId,
      ticket_id: id,
      event_type: "message_agent",
      actor_type: "agent",
      actor_id: ctx.user.id,
      actor_name: actorName,
      payload: { message_id: message.id, next_status: nextStatus },
    });

    const escHtml = (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    await dispatchSupportNotification(db, {
      organization_id: organizationId,
      ticket_id: id,
      recipient_type: "customer",
      recipient_address: ticket.customer_email,
      event_type: "agent_reply",
      subject: `[SMKON] Nova resposta no protocolo ${ticket.protocol}`,
      text: `Olá, ${ticket.customer_name}!\n\nNossa equipe respondeu ao seu protocolo ${ticket.protocol}:\n\n${parsedMsg.value.body}\n\nVocê pode responder diretamente na Central de Suporte da loja SMKON.`,
      html: `<p>Olá, <strong>${escHtml(ticket.customer_name)}</strong>!</p><p>Nossa equipe respondeu ao seu protocolo <strong>${escHtml(ticket.protocol)}</strong>:</p><blockquote style="border-left:3px solid #B8964A;padding-left:12px;margin:12px 0;white-space:pre-wrap">${escHtml(parsedMsg.value.body)}</blockquote>`,
    });

    return NextResponse.json({ message, status: nextStatus }, { status: 201 });
  } catch (err) {
    return toErrorResponse("api.admin.support.ticket.post", err, "Falha ao registrar resposta no ticket.");
  }
}
