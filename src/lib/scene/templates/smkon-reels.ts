/**
 * Template "smkon-reels" (F4): vídeo vertical da marca a partir de clipes da biblioteca.
 *
 * O template cuida da camada de cima: logo (marca, travado) o vídeo inteiro, gancho
 * nos primeiros segundos e chamada para ação no fim. Clipes e legenda são o conteúdo
 * da linha do tempo e se editam sem soltar o template.
 */
import { ValidationError } from "../../http/errors.ts";
import { isUuid } from "../../validation/fields.ts";
import { isSceneFormat, SCENE_FORMATS, type SceneFormat } from "../geometry.ts";
import { parseSceneDocument, SCENE_LIMITS } from "../schema.ts";
import type { CaptionStyle, JsonObject, SceneDocument, SceneLayer, TextLayer, VideoClip } from "../types.ts";
import { captionsFromScript, CAPTION_THEMES } from "../video.ts";

export const SMKON_REELS_TEMPLATE = { id: "smkon-reels", version: 1 } as const;

export type ReelsParams = {
  aspectRatio: SceneFormat;
  hook: string;
  cta: string;
  captionStyle: CaptionStyle;
};

export const REELS_DEFAULTS: ReelsParams = {
  aspectRatio: "9:16",
  hook: "ACHADO QUE VALE CADA CENTAVO",
  cta: "LINK NA BIO",
  captionStyle: "hormozi",
};

/** Segundos do gancho no começo e da chamada no fim. */
const HOOK_SECONDS = 3;
const CTA_SECONDS = 3;

export type SourceClip = { assetId: string; duration: number };

export function parseReelsParams(raw: Record<string, unknown>): ReelsParams {
  const textOf = (value: unknown, fallback: string, label: string, max: number) => {
    const result = typeof value === "string" ? value.trim() : fallback;
    if (!result || result.length > max) throw new ValidationError(`${label}: de 1 a ${max} caracteres.`);
    return result;
  };
  const aspectRatio = raw.aspectRatio ?? REELS_DEFAULTS.aspectRatio;
  if (!isSceneFormat(aspectRatio)) throw new ValidationError("Formato deve ser 1:1, 4:5 ou 9:16.");
  const style = raw.captionStyle ?? REELS_DEFAULTS.captionStyle;
  if (typeof style !== "string" || !Object.hasOwn(CAPTION_THEMES, style)) throw new ValidationError("Estilo de legenda inválido.");
  return {
    aspectRatio,
    hook: textOf(raw.hook, REELS_DEFAULTS.hook, "Gancho", 60),
    cta: textOf(raw.cta, REELS_DEFAULTS.cta, "Chamada final", 40),
    captionStyle: style as CaptionStyle,
  };
}

/** Corpo do texto numa linha que cabe na largura útil. */
function lineSize(text: string, width: number, max: number): number {
  return Math.max(28, Math.min(max, Math.floor((width - 120) / (Math.max(1, text.length) * 0.62))));
}

function overlayLayers(params: ReelsParams, width: number, height: number, duration: number): SceneLayer[] {
  const hookEnd = Math.min(HOOK_SECONDS, duration);
  const ctaStart = Math.max(0, duration - CTA_SECONDS);
  const hookSize = lineSize(params.hook, width, 72);
  const ctaSize = lineSize(params.cta, width, 80);
  const hookY = Math.round(height * 0.2);
  const ctaY = Math.round(height * 0.62);
  const cx = Math.round(width / 2);
  const pad = 36;
  const hookWidth = Math.min(width - 60, Math.round(params.hook.length * hookSize * 0.62 + pad * 2));
  const ctaWidth = Math.min(width - 60, Math.round(params.cta.length * ctaSize * 0.62 + pad * 2));
  const accent = "#F59E0B";
  return [
    {
      id: "logo",
      name: "Logo SMKON",
      type: "brand",
      element: "smk-logo",
      x: width - 240,
      y: 70,
      scale: 1.6,
      locked: "brand",
      props: { variant: "post" },
    },
    {
      id: "hook-bg",
      name: "Gancho (fundo)",
      type: "rect",
      x: Math.round(cx - hookWidth / 2),
      y: Math.round(hookY - hookSize - 18),
      width: hookWidth,
      height: Math.round(hookSize + 44),
      radius: 18,
      fill: "#080D12",
      opacity: 0.82,
      time: { start: 0, end: hookEnd },
    },
    {
      id: "hook",
      name: "Gancho",
      type: "text",
      text: params.hook,
      font: "display",
      size: hookSize,
      color: "#FFFFFF",
      anchor: "middle",
      x: cx,
      y: hookY,
      time: { start: 0, end: hookEnd },
    },
    {
      id: "cta-bg",
      name: "Chamada final (fundo)",
      type: "rect",
      x: Math.round(cx - ctaWidth / 2),
      y: Math.round(ctaY - ctaSize - 20),
      width: ctaWidth,
      height: Math.round(ctaSize + 48),
      radius: 22,
      fill: accent,
      time: { start: ctaStart, end: duration },
    },
    {
      id: "cta",
      name: "Chamada final",
      type: "text",
      text: params.cta,
      font: "display",
      size: ctaSize,
      color: "#080D12",
      anchor: "middle",
      x: cx,
      y: ctaY,
      time: { start: ctaStart, end: duration },
    },
  ];
}

/**
 * Vídeo novo: os clipes em sequência (cada um inteiro, até 180 s no total), a camada
 * da marca por cima e a legenda distribuída pelo roteiro.
 */
export function reelsToScene(params: ReelsParams, sources: readonly SourceClip[], script = ""): SceneDocument {
  if (sources.length === 0) throw new ValidationError("Escolha ao menos um vídeo da biblioteca.");
  const { width, height } = SCENE_FORMATS[params.aspectRatio];
  const clips: VideoClip[] = [];
  let cursor = 0;
  for (const [index, source] of sources.entries()) {
    if (!isUuid(source.assetId)) throw new ValidationError("Vídeo da biblioteca inválido.");
    const room = SCENE_LIMITS.maxVideoSeconds - cursor;
    if (room < 0.1) break;
    const duration = Math.round(Math.min(Math.max(0.1, source.duration), room) * 1000) / 1000;
    clips.push({ id: index === 0 ? "clipe" : `clipe-${index + 1}`, assetId: source.assetId, start: Math.round(cursor * 1000) / 1000, in: 0, duration });
    cursor += duration;
  }
  const duration = Math.max(1, Math.round(cursor * 1000) / 1000);
  const words = captionsFromScript(script, 0, duration);
  const templateParams: JsonObject = { ...params };
  return parseSceneDocument({
    schema: 1,
    kind: "video",
    width,
    height,
    template: { ...SMKON_REELS_TEMPLATE, params: templateParams },
    pages: [{ id: "video", layers: overlayLayers(params, width, height, duration) }],
    video: {
      duration,
      clips,
      ...(words.length
        ? { captions: { style: params.captionStyle, y: Math.round(height * 0.8), size: Math.round(width * 0.067), words } }
        : {}),
    },
  });
}

/**
 * Refaz a camada de cima pelo template (mudou duração, formato ou textos), mantendo
 * clipes e legenda. Null se o documento não é deste template ou foi editado à mão.
 */
export function rebuildReelsOverlay(doc: SceneDocument, change: Partial<ReelsParams> = {}): SceneDocument | null {
  if (!doc.video || doc.template?.id !== SMKON_REELS_TEMPLATE.id || doc.template.detached) return null;
  let params: ReelsParams;
  try {
    params = parseReelsParams({ ...(doc.template.params as Record<string, unknown>), ...change });
  } catch {
    return null;
  }
  const { width, height } = SCENE_FORMATS[params.aspectRatio];
  const sx = width / doc.width;
  const sy = height / doc.height;
  const captions = doc.video.captions
    ? {
        ...doc.video.captions,
        style: change.captionStyle ?? doc.video.captions.style,
        y: Math.round(doc.video.captions.y * sy),
        size: Math.max(12, Math.round(doc.video.captions.size * Math.min(sx, sy))),
      }
    : undefined;
  return parseSceneDocument({
    ...doc,
    width,
    height,
    template: { ...SMKON_REELS_TEMPLATE, params: { ...params } },
    pages: [{ id: doc.pages[0].id, layers: overlayLayers(params, width, height, doc.video.duration) }],
    video: { ...doc.video, ...(captions ? { captions } : {}) },
  });
}

/** Textos atuais do gancho e da chamada (para o formulário). */
export function reelsTexts(doc: SceneDocument): { hook?: string; cta?: string } {
  const find = (id: string) => (doc.pages[0]?.layers.find((layer) => layer.id === id && layer.type === "text") as TextLayer | undefined)?.text;
  return { hook: find("hook"), cta: find("cta") };
}
