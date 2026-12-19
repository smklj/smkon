import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { recordAdminAudit } from "@/lib/admin/audit";
import { canTransitionTicketStatus } from "@/lib/support/state-machine";
import { evaluateTicketSla } from "@/lib/support/sla-engine";
import { findSimilarTickets, suggestTicketTriage, summarizeTicketConversation } from "@/lib/support/ai-copilots";
import { isSupportPriority, isSupportStatus } from "@/lib/support/types";
import type { Json, TablesUpdate } from "@/lib/supabase/database.types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

async function authContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: jsonError(401, "not_authenticated", "Não autenticado.") } as const;
  const workspace = await findWorkspace(supabase, user.id);
  if (!workspace) return { response: jsonError(409, "no_workspace", "Workspace ainda não criado.") } as const;
  const canAccess = workspace.role === "owner" || workspace.role === "admin" || workspace.role === "analyst";
  if (!canAccess) return { response: jsonError(403, "forbidden", "Acesso restrito à equipe de atendimento.") } as const;

  const service = createServiceClient();
  if (!service) return { response: jsonError(503, "service_unavailable", "Servidor sem SUPABASE_SECRET_KEY.") } as const;
  return {
    supabase,
    workspace,
    userId: user.id,
    actorName: user.email?.split("@")[0] || "Equipe SMKON",
    service,
  } as const;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const { id } = await params;
    if (!UUID_RE.test(id)) return jsonError(400, "invalid_id", "ID de ticket inválido.");

    const orgId = ctx.workspace.organizationId;
    const { data: ticket, error: ticketErr } = await ctx.service
      .from("support_tickets")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (ticketErr) throw ticketErr;
    if (!ticket) return jsonError(404, "ticket_not_found", "Ticket não encontrado.");

    // Registra presença do atendente atual (controle anti-colisão OS-01)
    await ctx.service.from("support_ticket_presence").upsert(
      {
        ticket_id: ticket.id,
        user_id: ctx.userId,
        organization_id: orgId,
        agent_name: ctx.actorName,
        mode: "viewing",
        last_ping_at: new Date().toISOString(),
      },
      { onConflict: "ticket_id,user_id" },
    );

    const activeCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();

    const [
      messagesRes,
      eventsRes,
      presenceRes,
      csatRes,
      qaRes,
      customerOrdersRes,
      customerTicketsRes,
      recentOrgTicketsRes,
    ] = await Promise.all([
      ctx.service
        .from("support_messages")
        .select("*")
        .eq("ticket_id", ticket.id)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: true }),
      ctx.service
        .from("support_ticket_events")
        .select("*")
        .eq("ticket_id", ticket.id)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false })
        .limit(50),
      ctx.service
        .from("support_ticket_presence")
        .select("user_id, agent_name, mode, last_ping_at")
        .eq("ticket_id", ticket.id)
        .eq("organization_id", orgId)
        .gte("last_ping_at", activeCutoff),
      ctx.service
        .from("support_csat_ratings")
        .select("*")
        .eq("ticket_id", ticket.id)
        .eq("organization_id", orgId)
        .maybeSingle(),
      ctx.service
        .from("support_qa_reviews")
        .select("*")
        .eq("ticket_id", ticket.id)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      ctx.service
        .from("store_orders")
        .select("id, order_code, status, payment_status, total_cents, tracking_code, created_at")
        .eq("organization_id", orgId)
        .ilike("customer_email", ticket.customer_email)
        .order("created_at", { ascending: false })
        .limit(10),
      ctx.service
        .from("support_tickets")
        .select("id, protocol, status, subject, created_at")
        .eq("organization_id", orgId)
        .ilike("customer_email", ticket.customer_email)
        .neq("id", ticket.id)
        .order("created_at", { ascending: false })
        .limit(10),
      ctx.service
        .from("support_tickets")
        .select("id, protocol, subject, customer_email, status")
        .eq("organization_id", orgId)
        .neq("id", ticket.id)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    const messages = messagesRes.data ?? [];
    const slaHealth = evaluateTicketSla({
      status: ticket.status,
      firstResponseDueAt: ticket.sla_first_response_due_at,
      resolutionDueAt: ticket.sla_resolution_due_at,
      firstHumanResponseAt: ticket.first_human_response_at,
      slaPausedSeconds: ticket.sla_paused_seconds,
    });

    const aiAssist = {
      triage: suggestTicketTriage({
        subject: ticket.subject,
        description: ticket.description,
        currentCategory: ticket.category_slug,
      }),
      summary: summarizeTicketConversation({
        protocol: ticket.protocol,
        subject: ticket.subject,
        status: ticket.status,
        messages,
      }),
      similarTickets: findSimilarTickets(
        { subject: ticket.subject, description: ticket.description, customerEmail: ticket.customer_email },
        recentOrgTicketsRes.data ?? [],
      ),
    };

    return NextResponse.json({
      ticket: { ...ticket, sla_health: slaHealth },
      messages,
      events: eventsRes.data ?? [],
      presence: presenceRes.data ?? [],
      csat: csatRes.data ?? null,
      qaReviews: qaRes.data ?? [],
      customerContext: {
        orders: customerOrdersRes.data ?? [],
        previousTickets: customerTicketsRes.data ?? [],
      },
      aiAssist,
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.ticket.get", err, "Falha ao carregar detalhes do ticket.");
  }
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const { id } = await params;
    if (!UUID_RE.test(id)) return jsonError(400, "invalid_id", "ID de ticket inválido.");

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError(400, "invalid_body", "Corpo inválido.");

    const orgId = ctx.workspace.organizationId;
    const { data: ticket, error: findErr } = await ctx.service
      .from("support_tickets")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!ticket) return jsonError(404, "ticket_not_found", "Ticket não encontrado.");

    // Controle de concorrência otimista (evita sobrescrita ou resposta duplicada simultânea)
    if (typeof body.expectedVersion === "number" && body.expectedVersion !== ticket.version) {
      return jsonError(
        409,
        "concurrency_conflict",
        "Outro atendente atualizou este chamado enquanto você escrevia. Recarregue antes de enviar.",
      );
    }

    // Avaliação de qualidade (QA) interna
    if (body.action === "qa_review") {
      const score = Number(body.score);
      const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : null;
      if (!Number.isInteger(score) || score < 1 || score > 5) {
        return jsonError(400, "invalid_qa_score", "Nota QA deve estar entre 1 e 5.");
      }
      const { data: qa, error: qaErr } = await ctx.service
        .from("support_qa_reviews")
        .insert({
          organization_id: orgId,
          ticket_id: ticket.id,
          reviewer_id: ctx.userId,
          score,
          checklist: (typeof body.checklist === "object" && body.checklist !== null ? body.checklist : {}) as Json,
          notes,
        })
        .select("*")
        .single();
      if (qaErr) throw qaErr;
      return NextResponse.json({ qa }, { status: 201 });
    }

    const nowIso = new Date().toISOString();
    const updatePatch: TablesUpdate<"support_tickets"> = {
      version: ticket.version + 1,
      updated_at: nowIso,
    };
    const eventsToLog: Array<{ event_type: string; detail: Json }> = [];

    // 1. Mensagem pública ao cliente ou Nota Interna (jamais exposta ao cliente)
    let createdMessage = null;
    if (typeof body.messageBody === "string" && body.messageBody.trim().length > 0) {
      const isInternalNote = body.isInternalNote === true;
      const msgText = body.messageBody.trim().slice(0, 8000);

      const { data: msg, error: msgErr } = await ctx.service
        .from("support_messages")
        .insert({
          organization_id: orgId,
          ticket_id: ticket.id,
          sender_type: "agent",
          sender_user_id: ctx.userId,
          sender_name: ctx.actorName,
          body: msgText,
          is_internal_note: isInternalNote,
          channel: ticket.channel,
        })
        .select("*")
        .single();
      if (msgErr) throw msgErr;
      createdMessage = msg;

      if (!isInternalNote && !ticket.first_human_response_at) {
        updatePatch.first_human_response_at = nowIso;
      }
      eventsToLog.push({
        event_type: isInternalNote ? "internal_note_added" : "agent_replied",
        detail: { is_internal_note: isInternalNote },
      });
    }

    // 2. Mudança de status com máquina de estados e pausa de SLA
    if (body.status !== undefined) {
      if (!isSupportStatus(body.status)) return jsonError(400, "invalid_status", "Status inválido.");
      const fromStatus = isSupportStatus(ticket.status) ? ticket.status : "open";
      const transition = canTransitionTicketStatus(fromStatus, body.status, "agent");
      if (!transition.ok) return jsonError(422, transition.code, transition.message);

      if (body.status !== ticket.status) {
        updatePatch.status = body.status;
        if (body.status === "awaiting_customer") {
          updatePatch.sla_paused_at = nowIso;
        } else if (ticket.status === "awaiting_customer" && ticket.sla_paused_at) {
          const deltaSec = Math.max(0, Math.round((Date.now() - new Date(ticket.sla_paused_at).getTime()) / 1000));
          updatePatch.sla_paused_at = null;
          updatePatch.sla_paused_seconds = ticket.sla_paused_seconds + deltaSec;
        }
        if (body.status === "resolved") updatePatch.resolved_at = nowIso;
        if (body.status === "closed") updatePatch.closed_at = nowIso;
        eventsToLog.push({
          event_type: "status_changed",
          detail: { from: ticket.status, to: body.status },
        });
      }
    }

    // 3. Prioridade
    if (body.priority !== undefined) {
      if (!isSupportPriority(body.priority)) return jsonError(400, "invalid_priority", "Prioridade inválida.");
      if (body.priority !== ticket.priority) {
        updatePatch.priority = body.priority;
        eventsToLog.push({
          event_type: "priority_changed",
          detail: { from: ticket.priority, to: body.priority },
        });
      }
    }

    // 4. Atribuição / Transferência
    if ("assignedAgentId" in body) {
      const nextAgent =
        body.assignedAgentId === null || body.assignedAgentId === ""
          ? null
          : typeof body.assignedAgentId === "string" && UUID_RE.test(body.assignedAgentId)
            ? body.assignedAgentId
            : "invalid";
      if (nextAgent === "invalid") return jsonError(400, "invalid_agent_id", "ID de responsável inválido.");
      if (nextAgent !== ticket.assigned_agent_id) {
        updatePatch.assigned_agent_id = nextAgent;
        eventsToLog.push({
          event_type: ticket.assigned_agent_id ? "ticket_transferred" : "ticket_assigned",
          detail: {
            from_agent: ticket.assigned_agent_id,
            to_agent: nextAgent,
            reason: typeof body.transferReason === "string" ? body.transferReason.trim().slice(0, 300) : null,
          },
        });
      }
    }

    // 5. Vínculo a incidente
    if ("incidentId" in body) {
      const nextIncident =
        body.incidentId === null || body.incidentId === ""
          ? null
          : typeof body.incidentId === "string" && UUID_RE.test(body.incidentId)
            ? body.incidentId
            : "invalid";
      if (nextIncident === "invalid") return jsonError(400, "invalid_incident_id", "ID de incidente inválido.");
      updatePatch.incident_id = nextIncident;
      eventsToLog.push({ event_type: "incident_linked", detail: { incident_id: nextIncident } });
    }

    const { data: updated, error: updErr } = await ctx.service
      .from("support_tickets")
      .update(updatePatch)
      .eq("id", ticket.id)
      .eq("organization_id", ctx.workspace.organizationId)
      .select("*")
      .single();

    if (updErr) throw updErr;

    if (eventsToLog.length > 0) {
      await ctx.service.from("support_ticket_events").insert(
        eventsToLog.map((ev) => ({
          organization_id: orgId,
          ticket_id: ticket.id,
          event_type: ev.event_type,
          actor_type: "agent",
          actor_user_id: ctx.userId,
          actor_name: ctx.actorName,
          detail: ev.detail,
        })),
      );
    }

    await recordAdminAudit(ctx.service, {
      organizationId: orgId,
      actorId: ctx.userId,
      action: "UPDATE",
      tableName: "support_tickets",
      recordId: ticket.id,
      oldData: { status: ticket.status, priority: ticket.priority, assigned_agent_id: ticket.assigned_agent_id },
      newData: { status: updated.status, priority: updated.priority, assigned_agent_id: updated.assigned_agent_id },
    });

    return NextResponse.json({ ticket: updated, message: createdMessage });
  } catch (err) {
    return toErrorResponse("api.admin.support.ticket.patch", err, "Falha ao atualizar chamado.");
  }
}
