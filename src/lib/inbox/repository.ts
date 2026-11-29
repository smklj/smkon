/**
 * S25 — leitura da caixa de aprovação. Sempre com o cliente da sessão (RLS por workspace):
 * nada aqui escreve, e cada seção falha sozinha (tabela ausente neste banco → "unavailable").
 */
import type { createClient } from "../supabase/server.ts";
import { isMissingSchemaObject } from "../tenancy/members.ts";
import {
  INBOX_SECTION_LIMIT,
  type Inbox,
  type InboxContent,
  type InboxEvidence,
  type InboxExternalAction,
  type InboxMissionSkip,
  type InboxPublicationFailure,
  type InboxRunFailure,
  type InboxSection,
  type RunsLastDay,
} from "./types.ts";

export type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

type Row = Record<string, unknown>;
type QueryResult = { data: Row[] | null; error: { code?: string; message?: string } | null; count: number | null };

const DAY_MS = 24 * 60 * 60 * 1000;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Converte o resultado de uma consulta em seção; tabela ausente vira "unavailable", outro erro sobe. */
export function toSection<T>(result: QueryResult, map: (row: Row) => T): InboxSection<T> {
  if (result.error) {
    if (isMissingSchemaObject(result.error)) return { state: "unavailable" };
    throw result.error;
  }
  const items = (result.data ?? []).map(map);
  return { state: "ok", items, total: result.count ?? items.length };
}

export function mapContent(row: Row): InboxContent {
  const approved = typeof row.approved_version === "number" ? row.approved_version : null;
  return {
    id: str(row.id),
    title: str(row.title),
    product: strOrNull(row.product),
    version: typeof row.version === "number" ? row.version : 1,
    updatedAt: str(row.updated_at),
    fromAgent: typeof row.agent_run_id === "string",
    agentRunId: strOrNull(row.agent_run_id),
    reapproval: approved !== null,
  };
}

export function countRuns(rows: Row[]): RunsLastDay {
  const runs: RunsLastDay = { completed: 0, failed: 0, active: 0, cancelled: 0 };
  for (const row of rows) {
    const status = str(row.status);
    if (status === "succeeded") runs.completed += 1;
    else if (status === "failed") runs.failed += 1;
    else if (status === "cancelled" || status === "killed") runs.cancelled += 1;
    else runs.active += 1;
  }
  return runs;
}

/** Carrega a caixa inteira em paralelo. `now` injetável para testes. */
export async function loadInbox(supabase: SupabaseClient, organizationId: string, now: Date = new Date()): Promise<Inbox> {
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const limit = INBOX_SECTION_LIMIT;

  const [content, evidence, actions, publications, failures, skips, runs] = await Promise.all([
    supabase
      .from("content_items")
      .select("id,title,product,version,updated_at,agent_run_id,approved_version", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "draft")
      .order("updated_at", { ascending: false })
      .limit(limit),
    supabase
      .from("product_evidence")
      .select("id,product_id,kind,claim,created_at", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("review_status", "pending")
      .order("created_at", { ascending: true })
      .limit(limit),
    supabase
      .from("external_action_requests")
      .select("id,action,requested_at", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "pending_approval")
      .order("requested_at", { ascending: true })
      .limit(limit),
    supabase
      .from("publication_jobs")
      .select("id,channel,scheduled_for,content_item_id", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "dry_run_failed")
      .gte("scheduled_for", since)
      .order("scheduled_for", { ascending: true })
      .limit(limit),
    supabase
      .from("agent_runs")
      .select("id,agent,goal,finished_at,error_code", { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "failed")
      .gte("finished_at", since)
      .order("finished_at", { ascending: false })
      .limit(limit),
    supabase
      .from("agent_missions")
      .select("id,name,last_skip_reason,last_skipped_at", { count: "exact" })
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .not("last_skip_reason", "is", null)
      .gte("last_skipped_at", since)
      .order("last_skipped_at", { ascending: false })
      .limit(limit),
    supabase
      .from("agent_runs")
      .select("status")
      .eq("organization_id", organizationId)
      .gte("created_at", since)
      .limit(500),
  ]);

  const evidenceSection = toSection<InboxEvidence>(evidence as QueryResult, (row) => ({
    id: str(row.id),
    productId: str(row.product_id),
    productName: null,
    kind: str(row.kind),
    claim: str(row.claim),
    createdAt: str(row.created_at),
  }));
  const publicationSection = toSection<InboxPublicationFailure>(publications as QueryResult, (row) => ({
    id: str(row.id),
    contentItemId: str(row.content_item_id),
    title: null,
    channel: str(row.channel),
    scheduledFor: str(row.scheduled_for),
  }));

  // Nomes dos produtos e títulos dos conteúdos: uma consulta cada, só para os itens mostrados.
  await Promise.all([
    attachNames(supabase, "products", "name", evidenceSection, (item) => item.productId, (item, name) => {
      item.productName = name;
    }),
    attachNames(supabase, "content_items", "title", publicationSection, (item) => item.contentItemId, (item, name) => {
      item.title = name;
    }),
  ]);

  const runsResult = runs as QueryResult;
  let runsLastDay: RunsLastDay | null = null;
  if (!runsResult.error) runsLastDay = countRuns(runsResult.data ?? []);
  else if (!isMissingSchemaObject(runsResult.error)) throw runsResult.error;

  return {
    content: toSection(content as QueryResult, mapContent),
    evidence: evidenceSection,
    externalActions: toSection<InboxExternalAction>(actions as QueryResult, (row) => ({
      id: str(row.id),
      action: str(row.action),
      requestedAt: str(row.requested_at),
    })),
    publicationFailures: publicationSection,
    runFailures: toSection<InboxRunFailure>(failures as QueryResult, (row) => ({
      id: str(row.id),
      agent: str(row.agent),
      goal: str(row.goal),
      finishedAt: strOrNull(row.finished_at),
      errorCode: strOrNull(row.error_code),
    })),
    missionSkips: toSection<InboxMissionSkip>(skips as QueryResult, (row) => ({
      id: str(row.id),
      name: str(row.name),
      reason: str(row.last_skip_reason),
      skippedAt: str(row.last_skipped_at),
    })),
    runsLastDay,
  };
}

/** Busca id→nome numa tabela (sob RLS) e aplica nos itens da seção. Falha aqui não derruba a caixa. */
async function attachNames<T>(
  supabase: SupabaseClient,
  table: "products" | "content_items",
  column: "name" | "title",
  section: InboxSection<T>,
  idOf: (item: T) => string | null,
  apply: (item: T, name: string | null) => void,
): Promise<void> {
  if (section.state !== "ok" || section.items.length === 0) return;
  const ids = [...new Set(section.items.map(idOf).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data, error } = await supabase.from(table).select(`id,${column}`).in("id", ids);
    if (!error) {
      for (const row of (data ?? []) as unknown as Row[]) names.set(str(row.id), str(row[column]));
    }
  }
  for (const item of section.items) {
    const id = idOf(item);
    apply(item, id ? names.get(id) ?? null : null);
  }
}
