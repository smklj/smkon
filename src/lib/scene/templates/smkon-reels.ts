/**
 * Template "smkon-reels" (F4): vídeo vertical da marca a partir de clipes da biblioteca.
 *
 * O template cuida da camada de cima: logo (marca, travado) o vídeo inteiro, gancho
 * nos primeiros segundos e chamada para ação no fim. Clipes e legenda são o conteúdo
 * da linha do tempo e se editam sem soltar o template.
 *
 * Preço (Fábrica R2, opcional): numa janela do meio do vídeo, o preço e a linha "Preço
 * em loja em dd/mm/aaaa" aparecem como camadas LIGADAS à mesma evidência verificada
 * (bindings.ts). O texto nunca é digitado: vem dos dados, e o servidor e a fila
 * conferem (inclusive a regra dos 7 dias).
 */
import { ValidationError } from "../../http/errors.ts";
import { isUuid } from "../../validation/fields.ts";
import { BindingError } from "../bindings.ts";
import { isSceneFormat, SCENE_FORMATS, type SceneFormat } from "../geometry.ts";
import { parseSceneDocument, SCENE_LIMITS } from "../schema.ts";
import type { CaptionStyle, CaptionWord, JsonObject, SceneDocument, SceneLayer, TextLayer, VideoClip } from "../types.ts";
import { captionsFromScript, CAPTION_THEMES } from "../video.ts";

export const SMKON_REELS_TEMPLATE = { id: "smkon-reels", version: 1 } as const;

/** Janela do preço ligado (segundos do vídeo) e a evidência verificada que ele mostra. */
export type ReelsPrice = { productId: string; evidenceId: string; start: number; end: number };

export type ReelsParams = {
  aspectRatio: SceneFormat;
  hook: string;
  cta: string;
  captionStyle: CaptionStyle;
  price?: ReelsPrice;
};

/** Textos já formatados das camadas ligadas do preço (formatBinding). */
export type ReelsPriceTexts = { price: string; priceSource: string };

export const REELS_DEFAULTS: ReelsParams = {
  aspectRatio: "9:16",
  hook: "ACHADO QUE VALE CADA CENTAVO",
  cta: "LINK NA BIO",
  captionStyle: "hormozi",
};

/** Segundos do gancho no começo e da chamada no fim. */
export const HOOK_SECONDS = 3;
export const CTA_SECONDS = 3;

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
  const params: ReelsParams = {
    aspectRatio,
    hook: textOf(raw.hook, REELS_DEFAULTS.hook, "Gancho", 60),
    cta: textOf(raw.cta, REELS_DEFAULTS.cta, "Chamada final", 40),
    captionStyle: style as CaptionStyle,
  };
  if (raw.price !== undefined && raw.price !== null) params.price = parseReelsPrice(raw.price);
  return params;
}

function parseReelsPrice(value: unknown): ReelsPrice {
  const raw = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  if (!isUuid(raw.productId) || !isUuid(raw.evidenceId)) throw new BindingError("Preço do vídeo sem produto ou evidência.");
  const start = raw.start;
  const end = raw.end;
  if (typeof start !== "number" || typeof end !== "number" || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new ValidationError("Janela do preço inválida.");
  }
  return { productId: raw.productId, evidenceId: raw.evidenceId, start: round3(start), end: round3(end) };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Janela do preço numa duração: entre o fim do gancho e o começo da chamada final.
 * Se a duração encolheu e não sobra ao menos 1 s ali, o preço fica o vídeo todo:
 * preço ligado nunca some por causa de um corte.
 */
export function priceWindow(price: Pick<ReelsPrice, "start" | "end">, duration: number): { start: number; end: number } {
  const low = Math.min(HOOK_SECONDS, duration);
  const high = Math.max(low, duration - CTA_SECONDS);
  const room = high - low;
  if (room < 1) return { start: 0, end: round3(duration) };
  // Mesma duração quando cabe (no mínimo 1 s), empurrada para dentro do meio.
  const length = Math.min(Math.max(price.end - price.start, 1), room);
  const start = Math.min(Math.max(price.start, low), high - length);
  return { start: round3(start), end: round3(start + length) };
}

/** Corpo do texto numa linha que cabe na largura útil. */
function lineSize(text: string, width: number, max: number): number {
  return Math.max(28, Math.min(max, Math.floor((width - 120) / (Math.max(1, text.length) * 0.62))));
}

function priceLayers(price: ReelsPrice, texts: ReelsPriceTexts, width: number, height: number, duration: number): SceneLayer[] {
  const time = priceWindow(price, duration);
  const left = 80;
  const pillTop = Math.round(height * 0.4);
  const priceSize = 88;
  const charWidth = 52;
  const padding = 64;
  const sourceSize = Math.max(22, Math.min(32, Math.floor((width - left * 2) / (Math.max(1, texts.priceSource.length) * 0.56))));
  return [
    {
      id: "price-bg",
      name: "Preço (fundo)",
      type: "rect",
      x: left,
      y: pillTop,
      width: Math.max(300, texts.price.length * charWidth + padding),
      height: 124,
      radius: 20,
      fill: "#F59E0B",
      fitText: { layerId: "price", charWidth, padding, minWidth: 300 },
      time,
    },
    {
      id: "price",
      name: "Preço",
      type: "text",
      text: texts.price,
      font: "display",
      size: priceSize,
      color: "#080D12",
      x: left + padding / 2,
      y: pillTop + 94,
      bind: { field: "price.value", productId: price.productId, evidenceId: price.evidenceId },
      time,
    },
    {
      id: "price-source-bg",
      name: "Fonte e data do preço (fundo)",
      type: "rect",
      x: left - 12,
      y: pillTop + 138,
      width: Math.min(width - (left - 12) * 2, Math.round(texts.priceSource.length * sourceSize * 0.56 + 24)),
      height: Math.round(sourceSize + 26),
      radius: 10,
      fill: "#080D12",
      opacity: 0.78,
      time,
    },
    {
      id: "price-source",
      name: "Fonte e data do preço",
      type: "text",
      text: texts.priceSource,
      font: "body",
      size: sourceSize,
      color: "#E2E8F0",
      x: left,
      y: pillTop + 138 + sourceSize + 4,
      bind: { field: "price.source", productId: price.productId, evidenceId: price.evidenceId },
      time,
    },
  ];
}

function overlayLayers(params: ReelsParams, width: number, height: number, duration: number, priceTexts?: ReelsPriceTexts): SceneLayer[] {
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
    ...(params.price ? priceLayers(params.price, requirePriceTexts(priceTexts), width, height, duration) : []),
  ];
}

function requirePriceTexts(texts: ReelsPriceTexts | undefined): ReelsPriceTexts {
  if (!texts?.price || !texts.priceSource) throw new BindingError("Preço do vídeo sem os dados da evidência verificada.");
  return texts;
}

/**
 * Textos e vínculo atuais das camadas do preço (para refazer a camada de cima sem buscar
 * dados). O vínculo das camadas é a fonte da verdade: "Atualizar dados do produto" (F5)
 * troca a evidência nelas, e o template acompanha. Preço e fonte precisam apontar para a
 * mesma evidência; senão, undefined (trata como editado à mão).
 */
function priceStateOf(doc: SceneDocument): { texts: ReelsPriceTexts; productId: string; evidenceId: string } | undefined {
  const find = (id: string) => doc.pages[0]?.layers.find((layer) => layer.id === id && layer.type === "text") as TextLayer | undefined;
  const price = find("price");
  const source = find("price-source");
  if (!price?.text || !source?.text || price.bind?.field !== "price.value" || source.bind?.field !== "price.source") return undefined;
  const { productId, evidenceId } = price.bind;
  if (!evidenceId || source.bind.productId !== productId || source.bind.evidenceId !== evidenceId) return undefined;
  return { texts: { price: price.text, priceSource: source.text }, productId, evidenceId };
}

export type ReelsExtras = {
  /** Legenda já cronometrada (roteiro automático); sem ela, a legenda sai de `script`. */
  captions?: CaptionWord[];
  /** Obrigatório quando `params.price` existe. */
  priceTexts?: ReelsPriceTexts;
};

/** Duração do vídeo montado com estas fontes (cada clipe inteiro, até 180 s no total). */
export function reelsDuration(sources: readonly SourceClip[]): number {
  let cursor = 0;
  for (const source of sources) {
    const room = SCENE_LIMITS.maxVideoSeconds - cursor;
    if (room < 0.1) break;
    cursor += Math.round(Math.min(Math.max(0.1, source.duration), room) * 1000) / 1000;
  }
  return Math.max(1, Math.round(cursor * 1000) / 1000);
}

/**
 * Vídeo novo: os clipes em sequência (cada um inteiro, até 180 s no total), a camada
 * da marca por cima e a legenda distribuída pelo roteiro.
 */
export function reelsToScene(params: ReelsParams, sources: readonly SourceClip[], script = "", extras: ReelsExtras = {}): SceneDocument {
  if (sources.length === 0) throw new ValidationError("Escolha ao menos um vídeo da biblioteca.");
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
  return reelsSceneFromClips(params, clips, reelsDuration(sources), script, extras);
}

/**
 * Vídeo do template com clipes já cortados (montagem automática, Fábrica R5): a mesma camada
 * da marca (logo travado, gancho, chamada, preço ligado) e a mesma legenda de `reelsToScene`.
 * Os clipes precisam caber em `duration`; o documento passa pela validação de sempre.
 */
export function reelsSceneFromClips(params: ReelsParams, clips: readonly VideoClip[], duration: number, script = "", extras: ReelsExtras = {}): SceneDocument {
  if (clips.length === 0) throw new ValidationError("Escolha ao menos um vídeo da biblioteca.");
  if (params.price) parseReelsPrice(params.price);
  const { width, height } = SCENE_FORMATS[params.aspectRatio];
  const words = extras.captions ? extras.captions.filter((word) => word.start < duration).map((word) => ({ ...word, end: Math.min(word.end, duration) })) : captionsFromScript(script, 0, duration);
  const templateParams: JsonObject = { ...params, ...(params.price ? { price: { ...params.price } } : {}) };
  return parseSceneDocument({
    schema: 1,
    kind: "video",
    width,
    height,
    template: { ...SMKON_REELS_TEMPLATE, params: templateParams },
    pages: [{ id: "video", layers: overlayLayers(params, width, height, duration, extras.priceTexts) }],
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
  const priceState = params.price ? priceStateOf(doc) : undefined;
  if (params.price && !priceState) return null;
  if (params.price && priceState) params.price = { ...params.price, productId: priceState.productId, evidenceId: priceState.evidenceId };
  const priceTexts = priceState?.texts;
  return parseSceneDocument({
    ...doc,
    width,
    height,
    template: { ...SMKON_REELS_TEMPLATE, params: { ...params, ...(params.price ? { price: { ...params.price } } : {}) } },
    pages: [{ id: doc.pages[0].id, layers: overlayLayers(params, width, height, doc.video.duration, priceTexts) }],
    video: { ...doc.video, ...(captions ? { captions } : {}) },
  });
}

/** Textos atuais do gancho e da chamada (para o formulário). */
export function reelsTexts(doc: SceneDocument): { hook?: string; cta?: string } {
  const find = (id: string) => (doc.pages[0]?.layers.find((layer) => layer.id === id && layer.type === "text") as TextLayer | undefined)?.text;
  return { hook: find("hook"), cta: find("cta") };
}
