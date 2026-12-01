/**
 * Fábrica de Reels R6 — render do MP4 sem pessoa (regras puras, testadas).
 *
 * O worker (scripts/render) roda no GitHub Actions: reserva um pedido (content_renders), valida a
 * cena da versão pedida, gera o MP4 com o MESMO motor da exportação do editor (export-video.ts,
 * WebCodecs + Mediabunny em Chromium headless), confere o arquivo gerado e envia ao Storage.
 * Este módulo decide o que não depende de navegador nem de rede: validação do pedido, bitrate que
 * cabe no limite de arquivo do plano gratuito, caminho no Storage, conferência do MP4 e
 * classificação de erro (tentar de novo ou falhar de vez).
 */
import { sceneAssetIds } from "../scene/geometry.ts";
import { parseSceneDocument, SCENE_LIMITS } from "../scene/schema.ts";
import type { SceneDocument } from "../scene/types.ts";
import { clipAssetIds, VIDEO_FPS } from "../scene/video.ts";

export const RENDER_LIMITS = {
  /** Limite por arquivo do Supabase Free (e do bucket content-renders). */
  maxBytes: 52_428_800,
  /** Alvo do arquivo: folga para contêiner, quadros-chave e variação do codificador. */
  targetBytes: 44 * 1024 * 1024,
  maxVideoBitrate: 8_000_000,
  minVideoBitrate: 1_000_000,
  audioBitrate: 160_000,
  audioSampleRate: 48_000,
  fps: VIDEO_FPS,
  maxSeconds: SCENE_LIMITS.maxVideoSeconds,
  maxClips: SCENE_LIMITS.maxClips,
} as const;

const HASH = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Pedido reservado pelo worker (linha de claim_content_render). */
export type ClaimedRender = {
  render_id: string;
  organization_id: string;
  content_item_id: string;
  version: number;
  content_hash: string;
  attempts: number;
  scene: unknown;
};

export class RenderJobError extends Error {
  readonly code: string;
  readonly retry: boolean;
  constructor(code: string, message: string, retry = false) {
    super(message);
    this.name = "RenderJobError";
    this.code = code;
    this.retry = retry;
  }
}

/** `<organization_id>/<content_item_id>/<content_hash>.mp4` — o mesmo que o banco exige. */
export function renderStoragePath(organizationId: string, contentItemId: string, contentHash: string): string {
  if (!UUID.test(organizationId) || !UUID.test(contentItemId) || !HASH.test(contentHash)) {
    throw new RenderJobError("invalid_job", "Pedido de render com identificadores inválidos.");
  }
  return `${organizationId}/${contentItemId}/${contentHash}.mp4`;
}

/**
 * Valida o pedido: identificadores, cena de vídeo válida (mesmo parser do editor, com os limites
 * da F4: ≤ 180 s, ≤ 40 clipes) e lista as mídias que o render precisa baixar.
 */
export function prepareRenderJob(job: ClaimedRender): { doc: SceneDocument; path: string; videoIds: string[]; imageIds: string[] } {
  const path = renderStoragePath(job.organization_id, job.content_item_id, job.content_hash);
  let doc: SceneDocument;
  try {
    doc = parseSceneDocument(job.scene);
  } catch (error) {
    throw new RenderJobError("invalid_scene", `Cena inválida: ${error instanceof Error ? error.message : "formato desconhecido"}.`);
  }
  if (doc.kind !== "video" || !doc.video) throw new RenderJobError("not_a_video", "A versão pedida não é um vídeo.");
  if (doc.video.clips.length === 0) throw new RenderJobError("empty_timeline", "O vídeo não tem clipes.");
  if (doc.video.duration > RENDER_LIMITS.maxSeconds) throw new RenderJobError("too_long", "O vídeo passa de 180 s.");
  return { doc, path, videoIds: clipAssetIds(doc), imageIds: sceneAssetIds(doc) };
}

/**
 * Bitrate de vídeo para o arquivo caber em `targetBytes`: até 8 Mb/s (bom para 1080×1920 a 30
 * quadros/s); 180 s ficam perto de 1,8 Mb/s. Abaixo de 1 Mb/s a qualidade não serve para publicar.
 */
export function renderVideoBitrate(durationSeconds: number, hasAudio = true): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new RenderJobError("invalid_scene", "Duração inválida.");
  const audio = hasAudio ? RENDER_LIMITS.audioBitrate : 0;
  const budget = Math.floor((RENDER_LIMITS.targetBytes * 8) / durationSeconds) - audio;
  const bitrate = Math.min(RENDER_LIMITS.maxVideoBitrate, budget);
  if (bitrate < RENDER_LIMITS.minVideoBitrate) {
    throw new RenderJobError("too_long", "O vídeo é longo demais para caber em 50 MB com qualidade de publicação.");
  }
  return Math.floor(bitrate / 1000) * 1000;
}

/** O que o worker leu do MP4 gerado (Mediabunny no Node, sem confiar no relato da página). */
export type RenderProbe = {
  sizeBytes: number;
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string | null;
  frames: number;
  audioCodec: string | null;
  audioSampleRate: number | null;
};

/**
 * Confere o MP4 contra o documento e o que o motor disse que gerou. Devolve a lista de problemas
 * (vazia = ok). Publicação exige H.264 e, havendo som, AAC 48 kHz.
 */
export function checkRenderOutput(probe: RenderProbe, doc: SceneDocument, engineAudioCodec: string | null): string[] {
  const problems: string[] = [];
  const duration = doc.video?.duration ?? 0;
  const expectedFrames = Math.max(1, Math.round(duration * RENDER_LIMITS.fps));
  if (probe.sizeBytes <= 0) problems.push("arquivo vazio");
  if (probe.sizeBytes > RENDER_LIMITS.maxBytes) problems.push(`arquivo de ${(probe.sizeBytes / 1048576).toFixed(1)} MB passa de 50 MB`);
  if (probe.width !== doc.width || probe.height !== doc.height) {
    problems.push(`tamanho ${probe.width}×${probe.height} diferente de ${doc.width}×${doc.height}`);
  }
  if (probe.videoCodec !== "avc") problems.push(`vídeo em ${probe.videoCodec ?? "codec desconhecido"} (publicação pede H.264)`);
  if (probe.frames !== expectedFrames) problems.push(`${probe.frames} quadros (esperados ${expectedFrames})`);
  if (Math.abs(probe.durationSeconds - duration) > 1 / RENDER_LIMITS.fps + 0.05) {
    problems.push(`duração ${probe.durationSeconds.toFixed(3)} s (esperada ${duration.toFixed(3)} s)`);
  }
  if (engineAudioCodec) {
    if (probe.audioCodec !== "aac") problems.push(`áudio em ${probe.audioCodec ?? "nenhum"} (publicação pede AAC)`);
    if (probe.audioSampleRate !== RENDER_LIMITS.audioSampleRate) problems.push(`áudio a ${probe.audioSampleRate ?? 0} Hz (esperado 48000)`);
  } else if (probe.audioCodec) {
    problems.push("trilha de áudio inesperada");
  }
  return problems;
}

/**
 * Erro do render → código do banco e se vale tentar de novo. Mídia que saiu da biblioteca, cena
 * inválida ou arquivo fora do padrão falham de vez (repetir dá o mesmo resultado); rede, Storage e
 * navegador são passageiros.
 */
export function classifyRenderError(error: unknown): { code: string; detail: string; retry: boolean } {
  if (error instanceof RenderJobError) return { code: error.code, detail: error.message, retry: error.retry };
  const message = error instanceof Error ? error.message : String(error);
  const detail = message.slice(0, 500);
  if (/não está mais disponível|não decodifica|mídia fora|media_missing/i.test(message)) {
    return { code: "media_missing", detail, retry: false };
  }
  if (/não consegue codificar|falta WebCodecs/i.test(message)) return { code: "encoder_unavailable", detail, retry: false };
  if (/timeout|timed out|ECONNRESET|ETIMEDOUT|fetch failed|network|503|502|504/i.test(message)) {
    return { code: "transient", detail, retry: true };
  }
  return { code: "render_error", detail, retry: true };
}
