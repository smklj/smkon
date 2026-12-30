import { NextResponse } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import {
  computeDashboardMetrics,
  ensureSupportBootstrap,
  type AnySupabase,
} from "@/lib/support/repository";
import { detectIncidentSuggestion } from "@/lib/support/triage";
import { isValidChannel, isValidUuid } from "@/lib/support/validation";
import type { SupportChannel } from "@/lib/support/types";

export async function GET(request: Request) {
  try {
    const ctx = await requirePanelPermission("support.tickets.read");
    if ("response" in ctx) return ctx.response;
    const organizationId = ctx.workspace.organizationId;
    const db = ctx.supabase as AnySupabase;

    await ensureSupportBootstrap(db, organizationId);

    const url = new URL(request.url);
    const from = url.searchParams.get("from")?.trim() || null;
    const to = url.searchParams.get("to")?.trim() || null;
    const category = url.searchParams.get("category")?.trim() || null;
    const rawChannel = url.searchParams.get("channel")?.trim() || null;
    const channel: SupportChannel | null = rawChannel && isValidChannel(rawChannel) ? rawChannel : null;
    const agentId = url.searchParams.get("agent")?.trim() || null;
    if (agentId && !isValidUuid(agentId)) {
      return jsonError(400, "invalid_agent", "Filtro de atendente inválido.");
    }

    const [metrics, recentTicketsRes, activeIncidentsRes] = await Promise.all([
      computeDashboardMetrics(db, organizationId, { from, to, category, channel, agentId }),
      db
        .from("support_tickets")
        .select("customer_email,category_slug,created_at,incident_id")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("support_incidents")
        .select("id,code,title,severity,status,started_at")
        .eq("organization_id", organizationId)
        .not("status", "in", "(resolved,closed)")
        .order("started_at", { ascending: false })
        .limit(10),
    ]);

    const incidentSuggestion = detectIncidentSuggestion(recentTicketsRes.data ?? []);

    return NextResponse.json({
      metrics,
      incidentSuggestion,
      activeIncidents: activeIncidentsRes.data ?? [],
      permissions: {
        canWrite: ctx.can("support.tickets.write"),
        canManage: ctx.can("support.manage"),
      },
    });
  } catch (err) {
    return toErrorResponse("api.admin.support.dashboard.get", err, "Falha ao carregar indicadores da Central de Suporte.");
  }
}

