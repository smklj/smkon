/**
 * Rasterização de camada (M1, navegador, thread principal).
 *
 * Cada camada é desenhada pelo MESMO renderizador SVG da prévia e da exportação atuais
 * (src/lib/scene/render.ts), na pose neutra (x = y = 0, sem rotação, opacidade 1) e só
 * na região local pedida, na densidade pedida. Por isso a textura sai idêntica ao que o
 * editor v1 mostra, e uma exportação 8K redesenha o vetor nítido em vez de ampliar pixels.
 *
 * Roda na thread principal porque o navegador só decodifica SVG como imagem no DOM; o
 * resultado (ImageBitmap) é transferido para o Worker do compositor sem cópia.
 */
import { renderPageSvg } from "../../scene/render.ts";
import { SVG_TYPE_ATTRIBUTES } from "../../media/svg-typography.ts";
import type { SceneDocument, SceneLayer, TextLayer } from "../../scene/types.ts";
import { flattenLayers } from "../document/schema.ts";
import type { StudioDocument, StudioLayer } from "../document/types.ts";
import type { Rect } from "./affine.ts";
import { estimateTextMetrics, type TextMetrics } from "./plan.ts";

/** URL utilizável dentro de um SVG desenhado como imagem: data: ou blob: (URLs externas não carregam). */
export type AssetResolver = (assetId: string) => string | undefined;

function stripV2(layer: StudioLayer): SceneLayer {
  const copy = { ...layer } as Record<string, unknown>;
  delete copy.blendMode;
  delete copy.adjustments;
  delete copy.mask;
  return copy as SceneLayer;
}

function neutral(layer: StudioLayer): SceneLayer {
  const copy = stripV2(layer) as Record<string, unknown>;
  copy.x = 0;
  copy.y = 0;
  delete copy.rotation;
  delete copy.opacity;
  delete copy.hidden;
  return copy as SceneLayer;
}

/** Documento v1 com só a camada pedida visível (as outras continuam lá para o fitText). */
export function singleLayerScene(doc: StudioDocument, pageIndex: number, layerId: string): SceneDocument {
  const page = doc.pages[pageIndex];
  if (!page) throw new RangeError(`Página ${pageIndex} não existe.`);
  const layers = flattenLayers(page.nodes).map((layer) => (layer.id === layerId ? neutral(layer) : { ...stripV2(layer), hidden: true }));
  if (!layers.some((layer) => layer.id === layerId && !layer.hidden)) throw new RangeError(`Camada ${layerId} não existe.`);
  return { schema: 1, kind: doc.kind, width: doc.width, height: doc.height, pages: [{ id: page.id, layers }] };
}

export function layerSvg(doc: StudioDocument, pageIndex: number, layerId: string, region: Rect, pixelWidth: number, pixelHeight: number, resolve: AssetResolver): string {
  return renderPageSvg(singleLayerScene(doc, pageIndex, layerId), {
    idPrefix: `r${layerId.replace(/-/g, "")}`,
    resolveAsset: resolve,
    viewBox: region,
    pixelSize: { width: pixelWidth, height: pixelHeight },
  });
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export type RasterResult = { bitmap: ImageBitmap; width: number; height: number; ms: number };

/** Imagem já decodificada (fotos grandes, até 8K): desenhada direto, sem passar por SVG/base64. */
export type BitmapResolver = (assetId: string) => ImageBitmap | undefined;

/**
 * Caixa de destino da imagem dentro da camada (equivale ao preserveAspectRatio do SVG:
 * "cover" = xMidYMid slice, "contain" = xMidYMid meet).
 */
export function fitImageBox(fit: "cover" | "contain", box: { width: number; height: number }, image: { width: number; height: number }): Rect {
  const s = fit === "contain" ? Math.min(box.width / image.width, box.height / image.height) : Math.max(box.width / image.width, box.height / image.height);
  const width = image.width * s;
  const height = image.height * s;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

function rasterizeImageLayer(layer: Extract<StudioLayer, { type: "image" }>, source: ImageBitmap, region: Rect, width: number, height: number) {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error("O navegador não permitiu desenhar a camada.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Mesmo mapeamento do viewBox: unidade local → pixel da textura.
  ctx.setTransform(width / region.width, 0, 0, height / region.height, (-region.x * width) / region.width, (-region.y * height) / region.height);
  ctx.beginPath();
  ctx.rect(0, 0, layer.width, layer.height);
  ctx.clip();
  const dest = fitImageBox(layer.fit ?? "cover", layer, source);
  ctx.drawImage(source, dest.x, dest.y, dest.width, dest.height);
  return canvas;
}

/**
 * Desenha a região local `region` da camada em `scale` pixels por unidade.
 * O bitmap sai pré-multiplicado (o compositor faz o upload sem converter).
 */
export async function rasterizeLayer(
  doc: StudioDocument,
  pageIndex: number,
  layerId: string,
  region: Rect,
  scale: number,
  resolve: AssetResolver,
  bitmapFor?: BitmapResolver,
): Promise<RasterResult> {
  const started = performance.now();
  // -1e-6: região alinhada à grade dá inteiro exato; o ruído do ponto flutuante não pode virar +1 px.
  const width = Math.max(1, Math.ceil(region.width * scale - 1e-6));
  const height = Math.max(1, Math.ceil(region.height * scale - 1e-6));
  const target = flattenLayers(doc.pages[pageIndex]?.nodes ?? []).find((layer) => layer.id === layerId);
  const decoded = target?.type === "image" ? bitmapFor?.(target.assetId) : undefined;
  if (target?.type === "image" && decoded) {
    const canvas = rasterizeImageLayer(target, decoded, region, width, height);
    const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: "premultiply" });
    return { bitmap, width, height, ms: performance.now() - started };
  }
  // A região é esticada até o pixel inteiro: a textura cobre exatamente `region`.
  const svg = layerSvg(doc, pageIndex, layerId, region, width, height, resolve);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image(width, height);
    image.decoding = "async";
    image.src = url;
    await image.decode();
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error("O navegador não permitiu desenhar a camada.");
    ctx.drawImage(image, 0, 0, width, height);
    const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: "premultiply" });
    return { bitmap, width, height, ms: performance.now() - started };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const FONT_CLASS = { display: "sora-title", badge: "sora-badge", body: "inter-body" } as const;

let measureCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null;

/**
 * Medida do texto com a fonte que o SVG vai usar. O SVG desenhado como imagem não enxerga
 * as webfonts da página: mede com a pilha completa e com a de reserva e fica com a maior.
 */
export function measureTextLayer(layer: TextLayer): TextMetrics {
  if (!measureCtx) {
    const canvas = makeCanvas(8, 8);
    measureCtx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  }
  const estimate = estimateTextMetrics(layer);
  if (!measureCtx) return estimate;
  const typo = SVG_TYPE_ATTRIBUTES[FONT_CLASS[layer.font]] ?? {};
  const weight = layer.weight ?? Number(typo["font-weight"] ?? 400);
  const stacks = [typo["font-family"] ?? "system-ui, sans-serif", "system-ui, sans-serif"];
  const spacingEm = layer.letterSpacing ?? Number.parseFloat(typo["letter-spacing"] ?? "0");
  const chars = [...layer.text].length;
  let width = 0;
  let ascent = 0;
  let descent = 0;
  for (const family of stacks) {
    measureCtx.font = `${weight} ${layer.size}px ${family}`;
    const m = measureCtx.measureText(layer.text);
    width = Math.max(width, m.width + Math.max(0, spacingEm) * layer.size * chars);
    ascent = Math.max(ascent, m.actualBoundingBoxAscent || layer.size * 0.8, m.fontBoundingBoxAscent || 0);
    descent = Math.max(descent, m.actualBoundingBoxDescent || layer.size * 0.2, m.fontBoundingBoxDescent || 0);
  }
  // 8% de folga: dicas de fonte e antisserrilhado no SVG.
  return { width: width * 1.08, ascent, descent };
}
