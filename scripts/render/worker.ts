/**
 * Worker do render sem pessoa (Fábrica R6). Roda no GitHub Actions (.github/workflows/render.yml):
 * reserva pedidos de content_renders, renderiza com o motor do editor em Chromium headless,
 * confere o MP4, envia ao bucket privado content-renders e fecha o pedido.
 *
 * Nada é publicado aqui: publicar continua exigindo a aprovação da versão exata (content_hash).
 *
 * Ambiente:
 *   SUPABASE_URL           https://<ref>.supabase.co
 *   SUPABASE_SECRET_KEY    chave service_role (segredo do ambiente render-staging/render-production)
 *   RENDER_WORKER_ID       opcional; padrão gh-actions/<run_id>/<attempt> ou local/<pid>
 *   RENDER_MAX_JOBS        opcional; padrão 5 por execução
 *   RENDER_BUDGET_SECONDS  opcional; padrão 1500 (não começa pedido novo depois disso)
 *
 *   node scripts/render/worker.ts
 */
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  checkRenderOutput,
  classifyRenderError,
  prepareRenderJob,
  RENDER_LIMITS,
  RenderJobError,
  renderVideoBitrate,
  type ClaimedRender,
} from "../../src/lib/factory/render.ts";
import { probeMp4 } from "./probe.ts";
import { HeadlessRenderer } from "./renderer.ts";

const LEASE_SECONDS = 1800;
/** Validade das URLs assinadas: o decodificador lê o vídeo por partes durante todo o render. */
const SIGNED_URL_SECONDS = 3600;

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Falta a variável ${name}.`);
    process.exit(2);
  }
  return value;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

const url = env("SUPABASE_URL");
// RENDER_ALLOW_LOCAL_SUPABASE=1 só no teste do worker (scripts/render/worker-check.ts, Supabase falso local).
const localTest = process.env.RENDER_ALLOW_LOCAL_SUPABASE === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(url);
if (!localTest && !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) {
  console.error("SUPABASE_URL fora do padrão https://<ref>.supabase.co.");
  process.exit(2);
}
const supabase = createClient(url, env("SUPABASE_SECRET_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const workerId = (process.env.RENDER_WORKER_ID?.trim()
  || (process.env.GITHUB_RUN_ID ? `gh-actions/${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT ?? "1"}` : `local/${process.pid}`))
  .replace(/[^A-Za-z0-9._:/-]/g, "-").slice(0, 120);
const maxJobs = intEnv("RENDER_MAX_JOBS", 5, 1, 20);
const budgetMs = intEnv("RENDER_BUDGET_SECONDS", 1500, 60, 5400) * 1000;

type Summary = { id: string; status: "done" | "failed" | "retry"; detail: string };
const summary: Summary[] = [];

async function claim(): Promise<ClaimedRender | null> {
  const { data, error } = await supabase.rpc("claim_content_render", { p_worker: workerId, p_lease_seconds: LEASE_SECONDS });
  if (error) throw new Error(`claim_content_render: ${error.message}`);
  const rows = (data ?? []) as ClaimedRender[];
  return rows[0] ?? null;
}

/** URLs assinadas só das mídias ativas do workspace do pedido (mesma regra da rota do app). */
async function signMedia(organizationId: string, ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from("media_assets")
    .select("id,storage_path,archived_at,organization_id")
    .in("id", ids);
  if (error) throw new Error(`media_assets: ${error.message}`);
  const rows = (data ?? []) as Array<{ id: string; storage_path: string; archived_at: string | null; organization_id: string }>;
  const active = new Map(rows.filter((row) => row.organization_id === organizationId && !row.archived_at).map((row) => [row.id, row]));
  const missing = ids.filter((id) => !active.has(id));
  if (missing.length) {
    throw new RenderJobError("media_missing", `${missing.length} mídia(s) do vídeo não estão mais ativas na biblioteca do workspace.`);
  }
  const paths = ids.map((id) => active.get(id)!.storage_path);
  const { data: signed, error: signError } = await supabase.storage.from("content-media").createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (signError) throw new Error(`createSignedUrls: ${signError.message}`);
  const byPath = new Map((signed ?? []).filter((item) => item.signedUrl && !item.error).map((item) => [item.path, item.signedUrl]));
  const urls: Record<string, string> = {};
  for (const id of ids) {
    const signedUrl = byPath.get(active.get(id)!.storage_path);
    if (!signedUrl) throw new RenderJobError("media_missing", "Um arquivo do vídeo não está no Storage.");
    urls[id] = signedUrl;
  }
  return urls;
}

async function processJob(renderer: HeadlessRenderer, job: ClaimedRender) {
  const started = Date.now();
  console.log(`→ render ${job.render_id} (peça ${job.content_item_id}, versão ${job.version}, tentativa ${job.attempts})`);
  try {
    const { doc, path, videoIds, imageIds } = prepareRenderJob(job);
    const mediaUrls = await signMedia(job.organization_id, [...new Set([...videoIds, ...imageIds])]);
    let lastLog = 0;
    const renderAt = (videoBitrate: number) => renderer.render({
      doc,
      mediaUrls,
      videoBitrate,
      audioBitrate: RENDER_LIMITS.audioBitrate,
      onProgress: (stage, ratio) => {
        if (Date.now() - lastLog > 15_000) {
          lastLog = Date.now();
          console.log(`  ${stage} ${Math.round(ratio * 100)}%`);
        }
      },
    });
    const bitrate = renderVideoBitrate(doc.video!.duration);
    let out = await renderAt(bitrate);
    if (out.mp4.byteLength > RENDER_LIMITS.maxBytes) {
      // O codificador passou do alvo (cena com muito movimento): uma nova tentativa a 70%.
      console.log(`  ${(out.mp4.byteLength / 1048576).toFixed(1)} MB passou de 50 MB; renderizando de novo com bitrate menor`);
      out = await renderAt(Math.max(RENDER_LIMITS.minVideoBitrate, Math.floor(bitrate * 0.7)));
    }
    const probe = await probeMp4(out.mp4);
    const problems = checkRenderOutput(probe, doc, out.audioCodec);
    if (problems.length) throw new RenderJobError("output_invalid", `MP4 fora do padrão: ${problems.join("; ")}.`);

    const sha256 = createHash("sha256").update(out.mp4).digest("hex");
    const upload = await supabase.storage.from("content-renders").upload(path, out.mp4, { contentType: "video/mp4", upsert: true });
    if (upload.error) throw new Error(`upload: ${upload.error.message}`);

    const renderMs = Date.now() - started;
    const { error } = await supabase.rpc("complete_content_render", {
      p_render_id: job.render_id,
      p_worker: workerId,
      p_result: {
        size_bytes: probe.sizeBytes,
        sha256,
        duration_seconds: Math.round(probe.durationSeconds * 1000) / 1000,
        width: probe.width,
        height: probe.height,
        frames: probe.frames,
        video_codec: probe.videoCodec,
        audio_codec: probe.audioCodec ?? "",
        render_ms: renderMs,
      },
    });
    if (error) throw new Error(`complete_content_render: ${error.message}`);
    const detail = `${(probe.sizeBytes / 1048576).toFixed(1)} MB, ${probe.durationSeconds.toFixed(1)} s, ${probe.frames} quadros, H.264${probe.audioCodec ? " + AAC" : ""}, ${(renderMs / 1000).toFixed(1)} s de render`;
    console.log(`  ✓ pronto: ${detail}`);
    summary.push({ id: job.render_id, status: "done", detail });
  } catch (error) {
    const { code, detail, retry } = classifyRenderError(error);
    console.error(`  ✗ ${code}: ${detail}${retry ? " (volta à fila)" : ""}`);
    const { error: failError } = await supabase.rpc("fail_content_render", {
      p_render_id: job.render_id,
      p_worker: workerId,
      p_code: code,
      p_detail: detail,
      p_retry: retry,
    });
    if (failError) console.error(`  não foi possível registrar a falha: ${failError.message} (o lease devolve o pedido à fila)`);
    summary.push({ id: job.render_id, status: retry && job.attempts < 3 ? "retry" : "failed", detail: `${code}: ${detail}` });
  }
}

const startedAt = Date.now();
let renderer: HeadlessRenderer | null = null;
let processed = 0;
try {
  while (processed < maxJobs && Date.now() - startedAt < budgetMs) {
    const job = await claim();
    if (!job) break;
    if (!renderer) {
      renderer = new HeadlessRenderer();
      await renderer.start();
    }
    await processJob(renderer, job);
    processed += 1;
  }
} finally {
  await renderer?.stop();
}

const lines = summary.map((item) => `| \`${item.id}\` | ${item.status} | ${item.detail.replace(/\|/g, "/")} |`);
console.log(processed ? `${processed} pedido(s) processado(s) por ${workerId}.` : "Fila vazia.");
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    processed
      ? `### Render sem pessoa\n\n| pedido | resultado | detalhe |\n|---|---|---|\n${lines.join("\n")}\n`
      : "### Render sem pessoa\n\nFila vazia.\n",
  );
}
if (summary.some((item) => item.status === "failed")) process.exitCode = 1;
