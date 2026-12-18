/**
 * Plano de render (M1): transforma uma página do StudioDocument v2 na lista do que o
 * compositor desenha, sem tocar em pixels.
 *
 * Cada camada vira uma textura no seu "espaço local" (a camada em x = y = 0, sem
 * rotação, opacidade 1) mais uma matriz local → documento. Assim mover, girar, mudar
 * opacidade ou modo de mesclagem não rasteriza de novo: só a matriz e os uniforms
 * mudam. A chave de conteúdo (`contentKey`) muda apenas quando o desenho muda.
 *
 * Grupos são compostos isolados (os filhos se misturam entre si e o resultado se
 * mistura no fundo com a opacidade e o modo do grupo), como no Photoshop. Um grupo
 * Normal, 100% e só com filhos Normal é achatado: o resultado é idêntico e economiza
 * um buffer.
 */
import { rectWidth } from "../../scene/render.ts";
import { BRAND_ELEMENTS } from "../../scene/elements.ts";
import type { ScenePage, TextLayer } from "../../scene/types.ts";
import { flattenLayers } from "../document/schema.ts";
import type { BlendMode, StudioDocument, StudioLayer, StudioNode } from "../document/types.ts";
import { compose, intersect, invert, rotate, snapOut, transformRect, translate, type Affine, type Rect } from "./affine.ts";

export type TextMetrics = { width: number; ascent: number; descent: number };
export type MeasureText = (layer: TextLayer) => TextMetrics;

export type RenderLayerItem = {
  kind: "layer";
  id: string;
  layer: StudioLayer;
  opacity: number;
  blend: BlendMode;
  /** Espaço local → documento. */
  transform: Affine;
  /** Caixa (estimada com folga) do desenho no espaço local. */
  bounds: Rect;
  /** Muda só quando o desenho da camada muda. */
  contentKey: string;
};

export type RenderGroupItem = {
  kind: "group";
  id: string;
  opacity: number;
  blend: BlendMode;
  items: RenderItem[];
};

export type RenderItem = RenderLayerItem | RenderGroupItem;

export type RenderPlan = {
  width: number;
  height: number;
  items: RenderItem[];
  /** Camadas desenhadas (grupos não contam). */
  layerCount: number;
  /** Grupos que precisam de buffer próprio. */
  isolatedGroups: number;
  /** Recursos do documento que este motor ainda não aplica (aviso honesto na tela). */
  warnings: string[];
};

export type PlanOptions = {
  /** Vídeo: instante em segundos (mesma regra do renderizador SVG). */
  time?: number;
  /** Medida real do texto (navegador). Sem ela, estimativa com folga. */
  measureText?: MeasureText;
  /**
   * Cache por objeto de camada (o editor troca só a camada editada): evita recalcular
   * chave e caixa de 120 camadas a cada quadro de arrasto. Válido para um mesmo tamanho
   * de documento e uma mesma `measureText`.
   */
  memo?: WeakMap<StudioLayer, { contentKey: string; bounds: Rect }>;
  /**
   * Revisão da imagem de cada mídia (M2.3): sobe quando o bitmap chega ou é trocado, e a
   * chave do desenho das camadas de imagem muda junto. Zero (ou ausente) não altera a chave.
   */
  assetRevision?: (assetId: string) => number;
};

/** Estimativa conservadora (largura média de glifo de uma fonte display pesada). */
export function estimateTextMetrics(layer: TextLayer): TextMetrics {
  const chars = [...layer.text].length;
  const spacing = (layer.letterSpacing ?? 0) * layer.size;
  return { width: chars * (layer.size * 0.72 + Math.max(0, spacing)), ascent: layer.size * 1.0, descent: layer.size * 0.32 };
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Campos que não mudam o desenho local (aplicados pelo compositor ou ignorados). */
const POSE_KEYS = new Set(["x", "y", "rotation", "opacity", "hidden", "blendMode", "mask", "adjustments", "name", "locked", "time", "id"]);

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Chave do desenho local. Inclui o que vem de fora da camada (largura do fitText, tamanho do documento nas marcas). */
export function layerContentKey(
  layer: StudioLayer,
  context: { page: ScenePage; width: number; height: number; assetRevision?: (assetId: string) => number },
): string {
  const own: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(layer)) if (!POSE_KEYS.has(key)) own[key] = value;
  if (layer.type === "rect" && layer.fitText) own.__fitWidth = rectWidth(layer, context.page);
  if (layer.type === "brand") own.__doc = [context.width, context.height];
  const revision = layer.type === "image" ? (context.assetRevision?.(layer.assetId) ?? 0) : 0;
  if (revision) own.__asset = revision;
  const json = stableJson(own);
  return `${layer.type}:${fnv1a(json)}:${json.length.toString(36)}`;
}

/** Ponto de giro igual ao do renderizador SVG (render.ts). */
function pivotOf(layer: StudioLayer, page: ScenePage): [number, number] {
  switch (layer.type) {
    case "rect":
      return [rectWidth(layer, page) / 2, layer.height / 2];
    case "image":
      return [layer.width / 2, layer.height / 2];
    default:
      return [0, 0];
  }
}

export function layerTransform(layer: StudioLayer, page: ScenePage): Affine {
  const [px, py] = pivotOf(layer, page);
  const steps: Affine[] = [];
  if (layer.rotation) steps.push(rotate(layer.rotation, px, py));
  steps.push(translate(layer.x, layer.y));
  return compose(...steps);
}

/** Caixa do desenho no espaço local, com folga para traço, antisserrilhado e sombras. */
export function layerLocalBounds(
  layer: StudioLayer,
  context: { page: ScenePage; width: number; height: number; measureText?: MeasureText },
): Rect {
  switch (layer.type) {
    case "rect": {
      const width = rectWidth(layer, context.page);
      const sw = layer.stroke ? (layer.strokeWidth ?? 1) : 0;
      const pad = sw / 2 + 1;
      return { x: -pad, y: -pad, width: width + 2 * pad, height: layer.height + 2 * pad };
    }
    case "image":
      return { x: -1, y: -1, width: layer.width + 2, height: layer.height + 2 };
    case "text": {
      const m = (context.measureText ?? estimateTextMetrics)(layer);
      const left = layer.anchor === "middle" ? -m.width / 2 : layer.anchor === "end" ? -m.width : 0;
      const pad = Math.max(4, layer.size * 0.15);
      return { x: left - pad, y: -m.ascent - pad, width: m.width + 2 * pad, height: m.ascent + m.descent + 2 * pad };
    }
    case "brand": {
      const s = layer.scale ?? 1;
      const spec = BRAND_ELEMENTS[layer.element];
      if (spec?.fullBleed) return { x: -1, y: -1, width: context.width * s + 2, height: context.height * s + 2 };
      if (layer.element === "smk-halo" && typeof layer.props.r === "number") {
        const r = layer.props.r * s + 2;
        return { x: -r, y: -r, width: 2 * r, height: 2 * r };
      }
      if (layer.element === "check-bullet") return { x: -2 * s, y: -2 * s, width: 38 * s, height: 38 * s };
      // Desenho sem caixa conhecida: o documento inteiro ao redor do ponto de origem.
      return { x: -context.width * s, y: -context.height * s, width: 3 * context.width * s, height: 3 * context.height * s };
    }
  }
}

/**
 * Região local que precisa existir na textura para desenhar `view` (retângulo do
 * documento), com `margin` de folga em volta (arrastar sem rasterizar de novo).
 */
export function neededLocalRegion(item: RenderLayerItem, view: Rect, margin = 0): Rect | null {
  const expanded = { x: view.x - margin, y: view.y - margin, width: view.width + 2 * margin, height: view.height + 2 * margin };
  const visible = transformRect(invert(item.transform), expanded);
  const region = intersect(item.bounds, visible);
  return region ? snapOut(region) : null;
}

/**
 * Camada só transladada: alinha a região à grade de pixels do destino (`view` em `scale`
 * pixels por unidade). Assim a textura cai pixel a pixel no destino, sem reamostragem, e a
 * exportação sai igual ao SVG do editor v1 também nas bordas antisserrilhadas.
 */
export function alignRegionToPixelGrid(region: Rect, transform: Affine, view: Rect, scale: number): Rect {
  const [a, b, c, d, e, f] = transform;
  if (a !== 1 || b !== 0 || c !== 0 || d !== 1) return region;
  const x0 = Math.floor((e + region.x - view.x) * scale + 1e-6);
  const y0 = Math.floor((f + region.y - view.y) * scale + 1e-6);
  const x1 = Math.ceil((e + region.x + region.width - view.x) * scale - 1e-6);
  const y1 = Math.ceil((f + region.y + region.height - view.y) * scale - 1e-6);
  return { x: x0 / scale + view.x - e, y: y0 / scale + view.y - f, width: (x1 - x0) / scale, height: (y1 - y0) / scale };
}

/**
 * Densidade da textura em degraus de √2 (evita rasterizar de novo a cada passo de zoom
 * e nunca fica abaixo do necessário).
 */
export function rasterScaleBucket(pixelsPerUnit: number): number {
  const clamped = Math.min(16, Math.max(1 / 16, pixelsPerUnit));
  const step = Math.ceil(Math.log2(clamped) * 2 - 1e-9) / 2;
  return Math.pow(2, step);
}

type BuildContext = { page: ScenePage; doc: StudioDocument; options: PlanOptions; warnings: Set<string>; counts: { layers: number; groups: number } };

function visibleAt(layer: StudioLayer, time: number | undefined): boolean {
  if (time === undefined || !layer.time) return true;
  return time >= layer.time.start && time < layer.time.end;
}

function buildItems(nodes: readonly StudioNode[], ctx: BuildContext): RenderItem[] {
  const out: RenderItem[] = [];
  for (const node of nodes) {
    if (node.hidden) continue;
    if (node.type === "group") {
      const items = buildItems(node.children, ctx);
      if (items.length === 0) continue;
      const opacity = node.opacity ?? 1;
      const blend = node.blendMode ?? "normal";
      const passThrough = blend === "normal" && opacity === 1 && items.every((item) => item.blend === "normal");
      if (passThrough) out.push(...items);
      else {
        ctx.counts.groups++;
        out.push({ kind: "group", id: node.id, opacity, blend, items });
      }
      continue;
    }
    if (!visibleAt(node, ctx.options.time)) continue;
    if (node.mask && !node.mask.disabled) ctx.warnings.add(`Máscara de "${node.name ?? node.id}" ainda não é aplicada por este motor (Marco 3).`);
    if (node.adjustments?.some((adj) => adj.enabled)) ctx.warnings.add(`Ajustes de "${node.name ?? node.id}" ainda não são aplicados por este motor (Marco 6).`);
    const context = { page: ctx.page, width: ctx.doc.width, height: ctx.doc.height, measureText: ctx.options.measureText, assetRevision: ctx.options.assetRevision };
    // Retângulo com fitText depende do texto de outra camada: nunca vem do cache.
    const cacheable = !(node.type === "rect" && node.fitText);
    let cached = cacheable ? ctx.options.memo?.get(node) : undefined;
    if (!cached) {
      cached = { contentKey: layerContentKey(node, context), bounds: layerLocalBounds(node, context) };
      if (cacheable) ctx.options.memo?.set(node, cached);
    }
    ctx.counts.layers++;
    out.push({
      kind: "layer",
      id: node.id,
      layer: node,
      opacity: node.opacity ?? 1,
      blend: node.blendMode ?? "normal",
      transform: layerTransform(node, ctx.page),
      bounds: cached.bounds,
      contentKey: cached.contentKey,
    });
  }
  return out;
}

export function buildRenderPlan(doc: StudioDocument, pageIndex = 0, options: PlanOptions = {}): RenderPlan {
  const page = doc.pages[pageIndex];
  if (!page) throw new RangeError(`Página ${pageIndex} não existe.`);
  // Página v1 equivalente (todas as camadas): rectWidth/fitText procuram a camada de texto por id.
  const scenePage: ScenePage = { id: page.id, layers: flattenLayers(page.nodes) };
  const ctx: BuildContext = { page: scenePage, doc, options, warnings: new Set(), counts: { layers: 0, groups: 0 } };
  const items = buildItems(page.nodes, ctx);
  return { width: doc.width, height: doc.height, items, layerCount: ctx.counts.layers, isolatedGroups: ctx.counts.groups, warnings: [...ctx.warnings] };
}

/** Camadas do plano em ordem de pintura (para listar, testar clique e pedir texturas). */
export function planLayers(items: readonly RenderItem[]): RenderLayerItem[] {
  const out: RenderLayerItem[] = [];
  for (const item of items) {
    if (item.kind === "layer") out.push(item);
    else out.push(...planLayers(item.items));
  }
  return out;
}
