/**
 * Fábrica de Reels · R6 — pedidos de render sem pessoa (servidor, com a sessão do usuário).
 *
 * O pedido passa por request_content_render (owner/admin, versão salva e atual, só vídeo); o
 * worker do GitHub Actions faz o resto. A leitura usa a RLS da tabela e do bucket: cada
 * workspace só vê os próprios renders. Nada é publicado aqui.
 */
import type { SupabaseClient } from "@/lib/products/repository";
import type { Database } from "@/lib/supabase/database.types";

export const RENDER_BUCKET = "content-renders";
/** Validade do link de download do MP4 pronto. */
const DOWNLOAD_SECONDS = 600;

type RenderRow = Database["public"]["Tables"]["content_renders"]["Row"];

export type RenderView = {
  id: string;
  version: number;
  contentHash: string;
  status: "queued" | "rendering" | "done" | "failed" | "canceled";
  requestedAt: string;
  finishedAt: string | null;
  attempts: number;
  sizeBytes: number | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  renderMs: number | null;
  errorCode: string | null;
  errorDetail: string | null;
  downloadUrl: string | null;
};

/** Ambiente sem a migration da R6 (tabela ou função inexistente no PostgREST). */
export class RenderUnavailableError extends Error {
  constructor() {
    super("render_unavailable");
    this.name = "RenderUnavailableError";
  }
}

function unavailable(error: { code?: string } | null): boolean {
  return Boolean(error && ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? ""));
}

export function toRenderView(row: RenderRow, downloadUrl: string | null = null): RenderView {
  return {
    id: row.id,
    version: row.version,
    contentHash: row.content_hash,
    status: row.status as RenderView["status"],
    requestedAt: row.requested_at,
    finishedAt: row.finished_at,
    attempts: row.attempts,
    sizeBytes: row.size_bytes,
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    videoCodec: row.video_codec,
    audioCodec: row.audio_codec,
    renderMs: row.render_ms,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    downloadUrl,
  };
}

export async function requestRender(supabase: SupabaseClient, contentItemId: string, contentHash: string): Promise<RenderView> {
  const { data, error } = await supabase.rpc("request_content_render", { p_content_item_id: contentItemId, p_expected_hash: contentHash });
  if (unavailable(error)) throw new RenderUnavailableError();
  if (error) throw error;
  return toRenderView(data as RenderRow);
}

export async function cancelRender(supabase: SupabaseClient, renderId: string): Promise<RenderView> {
  const { data, error } = await supabase.rpc("cancel_content_render", { p_render_id: renderId });
  if (unavailable(error)) throw new RenderUnavailableError();
  if (error) throw error;
  return toRenderView(data as RenderRow);
}

/** Últimos renders da peça (mais novo primeiro), com link de download para os prontos. */
export async function listRenders(supabase: SupabaseClient, organizationId: string, contentItemId: string, limit = 10): Promise<RenderView[]> {
  const { data, error } = await supabase
    .from("content_renders")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("content_item_id", contentItemId)
    .order("requested_at", { ascending: false })
    .limit(limit);
  if (unavailable(error)) throw new RenderUnavailableError();
  if (error) throw error;
  const rows = (data ?? []) as RenderRow[];
  const paths = rows.filter((row) => row.status === "done" && row.storage_path).map((row) => row.storage_path!);
  const urls = new Map<string, string>();
  if (paths.length) {
    const signed = await supabase.storage.from(RENDER_BUCKET).createSignedUrls(paths, DOWNLOAD_SECONDS, { download: true });
    for (const item of signed.data ?? []) if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl);
  }
  return rows.map((row) => toRenderView(row, row.storage_path ? (urls.get(row.storage_path) ?? null) : null));
}
