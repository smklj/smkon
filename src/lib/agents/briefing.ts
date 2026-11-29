/**
 * S25 (fase 1) — briefing dos agentes na Visão geral: o que os agentes fizeram nas últimas 24 h, o que espera
 * uma pessoa e quanto custou. Só leitura, sob RLS (qualquer membro do workspace lê): nada aqui escreve no banco.
 *
 * As fontes já existem: agent_runs (S13, com mission_id do S24), agent_missions (S24), content_items.agent_run_id
 * (rascunhos criados por agentes) e agent_model_usage (custo do modelo). Cada fonte ausente no banco (migration
 * não aplicada) vira "indisponível" em vez de zero.
 */
import type { createClient } from "../supabase/server.ts";
import { isMissingSchemaObject } from "../tenancy/members.ts";
import { formatUsd } from "./detail.ts";
import { missionSkipReason } from "./types.ts";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export const BRIEFING_WINDOW_HOURS = 24;

export type BriefingRunRow = { status: string; mission_id?: string | null };
export type BriefingMissionRow = {
  name: string;
  enabled: boolean;
  next_run_at: string | null;
  last_skip_reason: string | null;
  last_skipped_at: string | null;
};
export type BriefingDraftRow = { status: string };
export type BriefingUsageRow = { cost_usd: number | string };

export type BriefingInput = {
  runs: BriefingRunRow[];
  missions: BriefingMissionRow[] | null;
  drafts: BriefingDraftRow[] | null;
  usage: BriefingUsageRow[] | null;
  now: Date;
};

export type AgentBriefing = {
  runs: { total: number; fromMissions: number; succeeded: number; failed: number; active: number; cancelled: number };
  /** null = fonte indisponível neste banco. */
  drafts: { created: number; awaiting: number } | null;
  costUsd: number | null;
  missions: {
    active: number;
    next: { name: string; at: string } | null;
    skipped: { name: string; reason: string; at: string }[];
  } | null;
  headline: string;
  /** Itens que pedem uma pessoa, em ordem de prioridade. */
  attention: string[];
};

const ACTIVE = new Set(["queued", "planning", "executing", "verifying"]);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function toNumber(value: number | string): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Função pura: recebe as linhas das últimas 24 h e monta o briefing. */
export function summarizeBriefing(input: BriefingInput): AgentBriefing {
  const runs = { total: 0, fromMissions: 0, succeeded: 0, failed: 0, active: 0, cancelled: 0 };
  for (const run of input.runs) {
    runs.total += 1;
    if (run.mission_id) runs.fromMissions += 1;
    if (run.status === "succeeded") runs.succeeded += 1;
    else if (run.status === "failed" || run.status === "killed") runs.failed += 1;
    else if (run.status === "cancelled") runs.cancelled += 1;
    else if (ACTIVE.has(run.status)) runs.active += 1;
  }

  const drafts = input.drafts
    ? { created: input.drafts.length, awaiting: input.drafts.filter((d) => d.status === "draft").length }
    : null;

  // Soma em micro-dólares para não acumular erro de ponto flutuante.
  const costUsd = input.usage
    ? input.usage.reduce((sum, row) => sum + Math.round(toNumber(row.cost_usd) * 1_000_000), 0) / 1_000_000
    : null;

  let missions: AgentBriefing["missions"] = null;
  if (input.missions) {
    const since = input.now.getTime() - BRIEFING_WINDOW_HOURS * 3_600_000;
    const active = input.missions.filter((m) => m.enabled);
    const upcoming = active
      .filter((m): m is BriefingMissionRow & { next_run_at: string } => Boolean(m.next_run_at))
      .sort((a, b) => Date.parse(a.next_run_at) - Date.parse(b.next_run_at));
    missions = {
      active: active.length,
      next: upcoming[0] ? { name: upcoming[0].name, at: upcoming[0].next_run_at } : null,
      skipped: input.missions
        .filter((m) => m.last_skip_reason && m.last_skipped_at && Date.parse(m.last_skipped_at) >= since)
        .map((m) => ({ name: m.name, reason: missionSkipReason(m.last_skip_reason) ?? "", at: m.last_skipped_at as string })),
    };
  }

  const parts: string[] = [];
  if (runs.total === 0) {
    parts.push(`Nenhuma execução de agente nas últimas ${BRIEFING_WINDOW_HOURS} h.`);
  } else {
    const detail = [
      runs.succeeded ? plural(runs.succeeded, "concluída", "concluídas") : "",
      runs.failed ? plural(runs.failed, "com falha", "com falha") : "",
      runs.active ? plural(runs.active, "em andamento", "em andamento") : "",
    ].filter(Boolean).join(", ");
    parts.push(
      `Nas últimas ${BRIEFING_WINDOW_HOURS} h os agentes fizeram ${plural(runs.total, "execução", "execuções")}` +
        `${detail ? ` (${detail})` : ""}.`,
    );
  }
  if (drafts && drafts.created > 0) {
    parts.push(`Criaram ${plural(drafts.created, "rascunho", "rascunhos")}; ${plural(drafts.awaiting, "espera", "esperam")} sua aprovação.`);
  }

  const attention: string[] = [];
  if (drafts && drafts.awaiting > 0) attention.push(`${plural(drafts.awaiting, "rascunho de agente", "rascunhos de agentes")} para revisar no Content Studio`);
  if (runs.failed > 0) attention.push(`${plural(runs.failed, "execução falhou", "execuções falharam")}: veja o motivo em Agentes`);
  for (const skip of missions?.skipped ?? []) attention.push(`Missão "${skip.name}" pulou: ${skip.reason}`);

  return { runs, drafts, costUsd, missions, headline: parts.join(" "), attention };
}

export function formatBriefingCost(value: number | null): string {
  return value === null ? "—" : formatUsd(value);
}

/** Lê as quatro fontes em paralelo, sob RLS. Fonte ausente → null (indisponível), nunca zero inventado. */
export async function loadAgentBriefing(
  supabase: SupabaseClient,
  organizationId: string,
  now: Date = new Date(),
): Promise<AgentBriefing> {
  const since = new Date(now.getTime() - BRIEFING_WINDOW_HOURS * 3_600_000).toISOString();

  const runsQuery = async (): Promise<BriefingRunRow[]> => {
    const withMission = await supabase
      .from("agent_runs").select("status,mission_id").eq("organization_id", organizationId).gte("created_at", since).limit(500);
    if (!withMission.error) return (withMission.data ?? []) as BriefingRunRow[];
    // Banco sem a coluna do S24: conta as execuções sem separar as de missões.
    if (!isMissingSchemaObject(withMission.error)) throw withMission.error;
    const plain = await supabase
      .from("agent_runs").select("status").eq("organization_id", organizationId).gte("created_at", since).limit(500);
    if (plain.error) throw plain.error;
    return (plain.data ?? []) as BriefingRunRow[];
  };

  const optional = async <T>(query: PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T[] | null> => {
    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaObject(error)) return null;
      throw error;
    }
    return (data ?? []) as T[];
  };

  const [runs, missions, drafts, usage] = await Promise.all([
    runsQuery(),
    optional<BriefingMissionRow>(
      supabase.from("agent_missions").select("name,enabled,next_run_at,last_skip_reason,last_skipped_at")
        .eq("organization_id", organizationId).is("archived_at", null).limit(50),
    ),
    optional<BriefingDraftRow>(
      supabase.from("content_items").select("status")
        .eq("organization_id", organizationId).not("agent_run_id", "is", null).gte("created_at", since).limit(500),
    ),
    optional<BriefingUsageRow>(
      supabase.from("agent_model_usage").select("cost_usd")
        .eq("organization_id", organizationId).gte("created_at", since).limit(2000),
    ),
  ]);

  return summarizeBriefing({ runs, missions, drafts, usage, now });
}
