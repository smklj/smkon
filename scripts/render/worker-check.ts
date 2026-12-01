/**
 * Teste do worker da R6 de ponta a ponta contra um Supabase FALSO local (sem rede, sem segredo):
 * o processo real `node scripts/render/worker.ts` reserva os pedidos pelo RPC, busca as mídias,
 * assina as URLs, renderiza no Chromium headless, envia o MP4 ao Storage e fecha o pedido.
 *
 * Pedido 1: vídeo com dois clipes do workspace → MP4 enviado no caminho da versão, conclusão com
 *           tamanho e sha256 do arquivo enviado, H.264 + AAC 48 kHz.
 * Pedido 2: um clipe arquivado → falha de vez com media_missing (sem nova tentativa), nada enviado.
 * Pedido 3: clipe de OUTRO workspace → mesma falha (o worker não assina mídia alheia).
 *
 *   npm install --no-save playwright && node scripts/render/worker-check.ts
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { REELS_DEFAULTS, reelsSceneFromClips } from "../../src/lib/scene/templates/smkon-reels.ts";
import { probeMp4 } from "./probe.ts";
import { HeadlessRenderer } from "./renderer.ts";

const ORG = "0a0a0a0a-0000-4000-8000-00000000000a";
const OTHER_ORG = "0b0b0b0b-0000-4000-8000-00000000000b";
const ITEM = "1c1c1c1c-0000-4000-8000-00000000001c";
const HASH = "c".repeat(64);
const A = "aaaaaaaa-0000-4000-8000-0000000000a1";
const B = "bbbbbbbb-0000-4000-8000-0000000000b2";
const ARCHIVED = "dddddddd-0000-4000-8000-0000000000d3";
const FOREIGN = "eeeeeeee-0000-4000-8000-0000000000e4";
const SECRET = "sb_secret_teste_local_nao_e_segredo";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

// 1. Vídeos de teste gerados no navegador (mesmas ferramentas do teste de fumaça).
const maker = new HeadlessRenderer({ smoke: true });
await maker.start();
const tools = await maker.smokePage();
await tools.evaluate((spec) => window.smokeMakeClip(spec), { source: 1, frames: 90, width: 540, height: 960, tone: true, uploadUrl: `${maker.baseUrl}/files/a.mp4` });
await tools.evaluate((spec) => window.smokeMakeClip(spec), { source: 2, frames: 60, width: 540, height: 960, tone: false, uploadUrl: `${maker.baseUrl}/files/b.mp4` });
const clipBytes = {
  a: Buffer.from(await (await fetch(`${maker.baseUrl}/files/a.mp4`)).arrayBuffer()),
  b: Buffer.from(await (await fetch(`${maker.baseUrl}/files/b.mp4`)).arrayBuffer()),
};
await maker.stop();

const docOk = reelsSceneFromClips(REELS_DEFAULTS, [
  { id: "clipe", assetId: A, start: 0, in: 0.3, duration: 1.5 },
  { id: "clipe-2", assetId: B, start: 1.5, in: 0, duration: 1.2 },
], 2.7, "Achado que vale cada centavo");
const docArchived = reelsSceneFromClips(REELS_DEFAULTS, [{ id: "clipe", assetId: ARCHIVED, start: 0, in: 0, duration: 1 }], 1, "");
const docForeign = reelsSceneFromClips(REELS_DEFAULTS, [{ id: "clipe", assetId: FOREIGN, start: 0, in: 0, duration: 1 }], 1, "");

const media: Record<string, { organization_id: string; storage_path: string; archived_at: string | null; bytes: Buffer }> = {
  [A]: { organization_id: ORG, storage_path: `${ORG}/a.mp4`, archived_at: null, bytes: clipBytes.a },
  [B]: { organization_id: ORG, storage_path: `${ORG}/b.mp4`, archived_at: null, bytes: clipBytes.b },
  [ARCHIVED]: { organization_id: ORG, storage_path: `${ORG}/x.mp4`, archived_at: "2026-11-01T00:00:00Z", bytes: clipBytes.a },
  [FOREIGN]: { organization_id: OTHER_ORG, storage_path: `${OTHER_ORG}/y.mp4`, archived_at: null, bytes: clipBytes.a },
};
const queue = [
  { render_id: "r-ok", organization_id: ORG, content_item_id: ITEM, version: 2, content_hash: HASH, attempts: 1, scene: docOk },
  { render_id: "r-archived", organization_id: ORG, content_item_id: ITEM, version: 3, content_hash: "d".repeat(64), attempts: 1, scene: docArchived },
  { render_id: "r-foreign", organization_id: ORG, content_item_id: ITEM, version: 4, content_hash: "e".repeat(64), attempts: 1, scene: docForeign },
];
const claims: Array<{ p_worker: string; p_lease_seconds: number }> = [];
const completed: Array<Record<string, unknown>> = [];
const failed: Array<Record<string, unknown>> = [];
const uploads = new Map<string, Buffer>();
const signedFor: string[] = [];
let unauthorized = 0;

// 2. Supabase falso: só as rotas que o worker usa, com a chave conferida.
const fake = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "range");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  const json = (status: number, value: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  // Arquivo assinado: o navegador baixa sem chave, por Range.
  if (req.method === "GET" && url.pathname.startsWith("/storage/v1/object/sign/content-media/")) {
    const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/sign/content-media/".length));
    const asset = Object.values(media).find((item) => item.storage_path === path);
    if (!asset || url.searchParams.get("token") !== "ok") return json(400, { error: "token" });
    const total = asset.bytes.length;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    if (!range) {
      res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": total, "Accept-Ranges": "bytes" });
      return res.end(asset.bytes);
    }
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    res.writeHead(206, { "Content-Type": "video/mp4", "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": end - start + 1 });
    return res.end(asset.bytes.subarray(start, end + 1));
  }
  if (req.headers.apikey !== SECRET) {
    unauthorized += 1;
    return json(401, { message: "chave inválida" });
  }
  const payload = req.method === "GET" ? null : await body(req);
  if (req.method === "POST" && url.pathname === "/rest/v1/rpc/claim_content_render") {
    claims.push(JSON.parse(payload!.toString()));
    const next = queue.shift();
    return json(200, next ? [next] : []);
  }
  if (req.method === "GET" && url.pathname === "/rest/v1/media_assets") {
    const ids = /^in\.\((.*)\)$/.exec(url.searchParams.get("id") ?? "")?.[1].split(",").map((id) => id.replace(/"/g, "")) ?? [];
    return json(200, ids.filter((id) => media[id]).map((id) => ({ id, storage_path: media[id].storage_path, archived_at: media[id].archived_at, organization_id: media[id].organization_id })));
  }
  if (req.method === "POST" && url.pathname === "/storage/v1/object/sign/content-media") {
    const { paths } = JSON.parse(payload!.toString()) as { paths: string[] };
    signedFor.push(...paths);
    return json(200, paths.map((path) => ({ path, error: null, signedURL: `/object/sign/content-media/${path}?token=ok` })));
  }
  if (req.method === "POST" && url.pathname.startsWith("/storage/v1/object/content-renders/")) {
    const path = url.pathname.slice("/storage/v1/object/content-renders/".length);
    if (req.headers["content-type"] !== "video/mp4") return json(400, { message: "tipo" });
    uploads.set(path, payload!);
    return json(200, { Key: `content-renders/${path}`, Id: "obj" });
  }
  if (req.method === "POST" && url.pathname === "/rest/v1/rpc/complete_content_render") {
    completed.push(JSON.parse(payload!.toString()));
    return json(200, { id: "r-ok", status: "done" });
  }
  if (req.method === "POST" && url.pathname === "/rest/v1/rpc/fail_content_render") {
    failed.push(JSON.parse(payload!.toString()));
    return json(200, { status: "failed" });
  }
  json(404, { message: `rota falsa inexistente: ${req.method} ${url.pathname}` });
});
await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
const port = (fake.address() as { port: number }).port;

// 3. O worker de verdade, como no GitHub Actions.
const child = spawn(process.execPath, ["scripts/render/worker.ts"], {
  env: {
    ...process.env,
    SUPABASE_URL: `http://127.0.0.1:${port}`,
    SUPABASE_SECRET_KEY: SECRET,
    RENDER_ALLOW_LOCAL_SUPABASE: "1",
    RENDER_WORKER_ID: "check/1",
    RENDER_MAX_JOBS: "5",
    GITHUB_STEP_SUMMARY: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
child.stdout.on("data", (chunk) => (output += chunk));
child.stderr.on("data", (chunk) => (output += chunk));
const code = await new Promise<number>((resolve) => child.on("close", (value) => resolve(value ?? -1)));
fake.close();
console.log(output.split("\n").filter((line) => line.trim() && !/MODULE_TYPELESS|Reparsing|"type": "module"|trace-warnings/.test(line)).join("\n"));

// 4. Conferências.
if (code !== 1) fail(`o worker deveria sair com código 1 (houve falha de documento), saiu ${code}`);
if (unauthorized) fail(`${unauthorized} chamada(s) sem a chave`);
if (claims.length !== 4 || claims.some((claim) => claim.p_worker !== "check/1" || claim.p_lease_seconds !== 1800)) {
  fail(`reservas inesperadas: ${JSON.stringify(claims)}`);
}
const path = `${ORG}/${ITEM}/${HASH}.mp4`;
const uploaded = uploads.get(path);
if (!uploaded || uploads.size !== 1) fail(`upload esperado só em ${path}; houve ${[...uploads.keys()].join(", ") || "nenhum"}`);
if (completed.length !== 1) fail(`uma conclusão esperada, houve ${completed.length}`);
const result = completed[0].p_result as Record<string, number | string>;
if (completed[0].p_render_id !== "r-ok" || completed[0].p_worker !== "check/1") fail("conclusão de outro pedido ou worker");
if (result.size_bytes !== uploaded.length) fail("tamanho declarado diferente do arquivo enviado");
if (result.sha256 !== createHash("sha256").update(uploaded).digest("hex")) fail("sha256 declarado diferente do arquivo enviado");
const probe = await probeMp4(new Uint8Array(uploaded));
if (probe.videoCodec !== "avc" || probe.audioCodec !== "aac" || probe.audioSampleRate !== 48_000 || probe.frames !== 81 || probe.width !== 1080) {
  fail(`MP4 enviado fora do padrão: ${JSON.stringify(probe)}`);
}
if (result.frames !== 81 || result.video_codec !== "avc" || result.audio_codec !== "aac") fail(`metadados da conclusão: ${JSON.stringify(result)}`);
const failures = failed.map((item) => `${item.p_render_id}:${item.p_code}:${item.p_retry}`).sort();
if (JSON.stringify(failures) !== JSON.stringify(["r-archived:media_missing:false", "r-foreign:media_missing:false"])) {
  fail(`falhas inesperadas: ${JSON.stringify(failed)}`);
}
if (signedFor.some((item) => item.startsWith(OTHER_ORG) || item.endsWith("/x.mp4"))) fail("o worker assinou mídia arquivada ou de outro workspace");
console.log(`✓ worker: 1 render enviado e concluído (${uploaded.length} bytes, sha256 conferido), 2 falhas de documento sem nova tentativa, nada assinado fora do workspace`);
