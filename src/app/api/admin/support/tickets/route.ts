import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { findWorkspace } from "@/lib/tenancy/service";
import { evaluateTicketSla } from "@/lib/support/sla-engine";
import { isSupportChannel, isSupportPriority, isSupportStatus, type SupportDashboardMetrics } from "@/lib/support/types";

export const dynamic = "force-dynamic";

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
  return { supabase, workspace, userId: user.id, userEmail: user.email ?? "", service } as const;
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await authContext();
    if ("response" in ctx) return ctx.response;
    const orgId = ctx.workspace.organizationId;

    await ctx.service.rpc("support_bootstrap_workspace", { p_organization_id: orgId });

    const url = request.nextUrl;
    const queue = (url.searchParams.get("queue") || "all").trim();
    const statusParam = url.searchParams.get("status") || "";
    const priorityParam = url.searchParams.get("priority") || "";
    const categoryParam = (url.searchParams.get("category") || "").trim();
    const channelParam = url.searchParams.get("channel") || "";
    const search = (url.searchParams.get("q") || "").trim().slice(0, 80);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get("pageSize") || "25", 10) || 25));

    const [allTicketsRes, csatRes, agentsRes] = await Promise.all([
      ctx.service
        .from("support_tickets")
        .select("*")
        .eq("organization_id", orgId)
        .order("updated_at", { ascending: false })
        .limit(500),
      ctx.service
        .from("support_csat_ratings")
        .select("ticket_id, rating")
        .eq("organization_id", orgId),
      ctx.service
        .from("support_agents")
        .select("user_id, display_name, support_role, availability_status, is_active")
        .eq("organization_id", orgId),
    ]);

    if (allTicketsRes.error) throw allTicketsRes.error;
    const allTickets = allTicketsRes.data ?? [];
    const agents = agentsRes.data ?? [];
    const agentNames = new Map(agents.map((a) => [a.user_id, a.display_name]));
    const now = new Date();

    // Cálculo real dos 17 indicadores operacionais da OS-01 §5 (zero dados simulados)
    let open = 0, awaiting_agent = 0, in_analysis = 0, in_progress = 0, awaiting_customer = 0, resolved = 0, closed = 0;
    let overdue = 0, urgent = 0, unassigned = 0, reopened = 0;
    let firstRespSumMin = 0, firstRespCount = 0;
    let resSumMin = 0, resCount = 0;
    let slaChecked = 0, slaMet = 0;
    const byAgent = new Map<string, number>();

    const enriched = allTickets.map((t) => {
      const slaHealth = evaluateTicketSla({
        status: t.status,
        firstResponseDueAt: t.sla_first_response_due_at,
        resolutionDueAt: t.sla_resolution_due_at,
        firstHumanResponseAt: t.first_human_response_at,
        slaPausedSeconds: t.sla_paused_seconds,
        now,
      });

      if (t.status === "open") open += 1;
      else if (t.status === "awaiting_agent") awaiting_agent += 1;
      else if (t.status === "in_analysis") in_analysis += 1;
      else if (t.status === "in_progress") in_progress += 1;
      else if (t.status === "awaiting_customer") awaiting_customer += 1;
      else if (t.status === "resolved") resolved += 1;
      else if (t.status === "closed") closed += 1;

      if (slaHealth === "overdue") overdue += 1;
      if (t.priority === "urgent" && t.status !== "resolved" && t.status !== "closed") urgent += 1;
      if (!t.assigned_agent_id && t.status !== "resolved" && t.status !== "closed") unassigned += 1;
      if (t.reopened_count > 0) reopened += 1;

      if (t.first_human_response_at) {
        const diffMin = Math.max(0, (new Date(t.first_human_response_at).getTime() - new Date(t.created_at).getTime()) / 60_000);
        firstRespSumMin += diffMin;
        firstRespCount += 1;
        slaChecked += 1;
        if (new Date(t.first_human_response_at).getTime() <= new Date(t.sla_first_response_due_at).getTime() + t.sla_paused_seconds * 1000) {
          slaMet += 1;
        }
      }
      if (t.resolved_at) {
        const diffMin = Math.max(0, (new Date(t.resolved_at).getTime() - new Date(t.created_at).getTime()) / 60_000);
        resSumMin += diffMin;
        resCount += 1;
      }

      const key = t.assigned_agent_id ?? "unassigned";
      byAgent.set(key, (byAgent.get(key) ?? 0) + 1);

      return {
        ...t,
        sla_health: slaHealth,
        assigned_agent_name: t.assigned_agent_id ? (agentNames.get(t.assigned_agent_id) ?? "Atendente") : null,
      };
    });

    const csatRows = csatRes.data ?? [];
    const csatAverage =
      csatRows.length > 0
        ? Math.round((csatRows.reduce((acc, r) => acc + r.rating, 0) / csatRows.length) * 100) / 100
        : null;

    const metrics: SupportDashboardMetrics = {
      total: allTickets.length,
      open,
      awaiting_agent,
      in_analysis,
      in_progress,
      awaiting_customer,
      resolved,
      closed,
      overdue,
      urgent,
      unassigned,
      reopened,
      avg_first_response_minutes: firstRespCount > 0 ? Math.round(firstRespSumMin / firstRespCount) : null,
      avg_resolution_minutes: resCount > 0 ? Math.round(resSumMin / resCount) : null,
      sla_compliance_percent: slaChecked > 0 ? Math.round((slaMet / slaChecked) * 100) : null,
      csat_average: csatAverage,
      csat_count: csatRows.length,
      volume_by_agent: Array.from(byAgent.entries()).map(([k, count]) => ({
        agent_id: k === "unassigned" ? null : k,
        label: k === "unassigned" ? "Sem responsável" : (agentNames.get(k) ?? "Atendente"),
        count,
      })),
    };

    let filtered = enriched;
    if (queue === "mine") filtered = filtered.filter((t) => t.assigned_agent_id === ctx.userId);
    else if (queue === "unassigned") filtered = filtered.filter((t) => !t.assigned_agent_id && t.status !== "resolved" && t.status !== "closed");
    else if (queue === "urgent") filtered = filtered.filter((t) => t.priority === "urgent" && t.status !== "resolved" && t.status !== "closed");
    else if (queue === "overdue") filtered = filtered.filter((t) => t.sla_health === "overdue");

    if (isSupportStatus(statusParam)) filtered = filtered.filter((t) => t.status === statusParam);
    if (isSupportPriority(priorityParam)) filtered = filtered.filter((t) => t.priority === priorityParam);
    if (categoryParam) filtered = filtered.filter((t) => t.category_slug === categoryParam);
    if (isSupportChannel(channelParam)) filtered = filtered.filter((t) => t.channel === channelParam);
    if (search) {
      const lower = search.toLowerCase();
      filtered = filtered.filter(
        (t) =>
          t.protocol.toLowerCase().includes(lower) ||
          t.customer_name.toLowerCase().includes(lower) ||
          t.customer_email.toLowerCase().includes(lower) ||
          t.subject.toLowerCase().includes(lower) ||
          (t.order_code?.toLowerCase().includes(lower) ?? false),
      );
    }

    const totalFiltered = filtered.length;
    const offset = (page - 1) * pageSize;
    const paged = filtered.slice(offset, offset + pageSize);

    return NextResponse.json({
      tickets: paged,
      total: totalFiltered,
      page,
      pageSize,
      metrics,
      agents,
      currentUserId: ctx.userId,
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.tickets.get", err, "Falha ao carregar Central de Suporte.");
  }
}
