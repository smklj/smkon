/**
 * Teste de fumaça do render sem pessoa (R6), sem Supabase e sem rede externa:
 * 1. gera dois vídeos de teste no Chromium headless (número do quadro gravado em barras;
 *    A com tom de 440 Hz, B sem áudio);
 * 2. monta um vídeo no modelo smkon-reels (logo travado, gancho, chamada, legenda) com três
 *    clipes alternando A e B, cortados no meio;
 * 3. renderiza com o MESMO caminho do worker (HeadlessRenderer + bitrate do limite gratuito);
 * 4. confere o MP4 no Node (checkRenderOutput: H.264, AAC 48 kHz, tamanho, quadros, duração) e
 *    lê as barras de CADA quadro: cada um precisa ser exatamente o quadro planejado da origem.
 *
 *   npm install --no-save playwright && node scripts/render/smoke.ts
 */
import { checkRenderOutput, renderVideoBitrate } from "../../src/lib/factory/render.ts";
import { REELS_DEFAULTS, reelsSceneFromClips } from "../../src/lib/scene/templates/smkon-reels.ts";
import type { VideoClip } from "../../src/lib/scene/types.ts";
import { probeMp4 } from "./probe.ts";
import { HeadlessRenderer } from "./renderer.ts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const renderer = new HeadlessRenderer({ smoke: true });
await renderer.start();
try {
  const tools = await renderer.smokePage();
  // A: 4 s com som; B: 3 s sem trilha de áudio. 540×960 (o motor amplia para 1080×1920).
  await tools.evaluate((spec) => window.smokeMakeClip(spec), { source: 1, frames: 120, width: 540, height: 960, tone: true, uploadUrl: `${renderer.baseUrl}/files/a.mp4` });
  await tools.evaluate((spec) => window.smokeMakeClip(spec), { source: 2, frames: 90, width: 540, height: 960, tone: false, uploadUrl: `${renderer.baseUrl}/files/b.mp4` });

  const clips: VideoClip[] = [
    { id: "clipe", assetId: A, start: 0, in: 0.5, duration: 1.5 },
    { id: "clipe-2", assetId: B, start: 1.5, in: 0, duration: 1 },
    { id: "clipe-3", assetId: A, start: 2.5, in: 2, duration: 1.2 },
  ];
  const duration = 3.7;
  const doc = reelsSceneFromClips(REELS_DEFAULTS, clips, duration, "Achado que vale cada centavo link na bio");
  const mediaUrls = { [A]: `${renderer.baseUrl}/files/a.mp4`, [B]: `${renderer.baseUrl}/files/b.mp4` };

  const bitrate = renderVideoBitrate(duration);
  const started = Date.now();
  const out = await renderer.render({ doc, mediaUrls, videoBitrate: bitrate, audioBitrate: 160_000 });
  console.log(`render: ${out.mp4.byteLength} bytes em ${Date.now() - started} ms (${out.videoCodec} + ${out.audioCodec ?? "sem áudio"}, Chromium ${out.browser})`);

  const probe = await probeMp4(out.mp4);
  console.log("probe:", JSON.stringify(probe));
  const problems = checkRenderOutput(probe, doc, out.audioCodec);
  if (problems.length) fail(`MP4 fora do padrão: ${problems.join("; ")}`);
  if (out.audioCodec !== "aac") fail(`áudio deveria sair AAC (fallback WASM), saiu ${out.audioCodec}`);

  // Um id fora do pedido não recebe URL (mesmo contrato da rota do app).
  const leaked = await tools.evaluate(async (base) => {
    const res = await fetch(`${base}/api/media/signed-urls`, { method: "POST", body: JSON.stringify({ ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }) });
    return Object.keys((await res.json()).urls ?? {}).length;
  }, renderer.baseUrl);
  if (leaked !== 0) fail("URLs do pedido continuaram disponíveis depois do render");

  renderer.addFile("out.mp4", { body: out.mp4, type: "video/mp4" });
  const frames = await tools.evaluate((url) => window.smokeReadFrames(url), `${renderer.baseUrl}/files/out.mp4`);
  const expectedFrames = Math.round(duration * 30);
  if (frames.length !== expectedFrames) fail(`${frames.length} quadros decodificados (esperados ${expectedFrames})`);
  let exact = 0;
  const wrong: string[] = [];
  frames.forEach((frame, index) => {
    const t = index / 30;
    const clip = clips.find((c) => t >= c.start - 1e-6 && t < c.start + c.duration - 1e-6)!;
    const source = clip.assetId === A ? 1 : 2;
    const expected = Math.round((clip.in + t - clip.start) * 30) | (source << 10);
    if (frame.code === expected) exact += 1;
    else if (wrong.length < 8) wrong.push(`quadro ${index}: lido ${frame.code & 1023}/${frame.code >> 10}, esperado ${expected & 1023}/${source}`);
  });
  console.log(`quadros exatos: ${exact}/${frames.length}`);
  if (exact !== frames.length) fail(`quadros diferentes do planejado: ${wrong.join("; ")}`);
  // Som: A tem tom de 440 Hz (RMS ≈ 0,21), B não tem trilha. Janelas de 0,1 s longe dos cortes.
  const levels = await tools.evaluate(({ url, w }) => window.smokeAudioLevels(url, w), { url: `${renderer.baseUrl}/files/out.mp4`, w: 0.1 });
  const level = (from: number, to: number) => Math.max(...levels.slice(Math.round(from * 10), Math.round(to * 10)));
  const quiet = (from: number, to: number) => Math.min(...levels.slice(Math.round(from * 10), Math.round(to * 10)));
  const audio = { tomA1: quiet(0.2, 1.3), mudoB: level(1.7, 2.3), tomA2: quiet(2.7, 3.5) };
  console.log("áudio (RMS):", JSON.stringify(audio));
  if (audio.tomA1 < 0.1 || audio.tomA2 < 0.1) fail("o som do vídeo A sumiu do MP4");
  if (audio.mudoB > 0.01) fail("apareceu som no trecho do vídeo B, que não tem áudio");
  console.log("✓ render sem pessoa: MP4 H.264 + AAC 48 kHz, todos os quadros e o som no lugar");
} finally {
  await renderer.stop();
}
