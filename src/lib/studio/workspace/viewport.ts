/**
 * Viewport do workspace (M2): a matriz única tela ↔ canvas.
 *
 * Convenção: um ponto do documento (unidades do documento, y para baixo) aparece na tela
 * do workspace (px CSS, relativos ao canto superior esquerdo da área de trabalho) em
 * `tela = documento · zoom + (x, y)`. Tudo o que desenha por cima do canvas (seleção,
 * réguas, guias, encaixe) e todo evento de ponteiro passa por estas funções, que usam a
 * mesma `Affine` do motor de render (affine.ts). Funções puras, testadas em
 * tests/unit/studio-workspace.test.ts.
 */
import { apply, intersect, invert, type Affine, type Point, type Rect } from "../render/affine.ts";

export type Viewport = {
  /** Px CSS por unidade do documento. */
  zoom: number;
  /** Posição do canto (0, 0) do documento na tela do workspace, em px CSS. */
  x: number;
  y: number;
};

export type Size = { width: number; height: number };

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 32;

/** Degraus de zoom (como no Photoshop) usados por "Aproximar"/"Afastar" e pelo menu. */
export const ZOOM_STEPS = [
  0.02, 0.03, 0.0417, 0.0625, 0.0833, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32,
] as const;

/** Margem mínima do documento que precisa continuar na tela durante o pan (px CSS). */
export const PAN_KEEP_VISIBLE = 48;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Matriz documento → tela. */
export function viewportMatrix(v: Viewport): Affine {
  return [v.zoom, 0, 0, v.zoom, v.x, v.y];
}

export function canvasToScreen(v: Viewport, p: Point): Point {
  return apply(viewportMatrix(v), p);
}

export function screenToCanvas(v: Viewport, p: Point): Point {
  return apply(invert(viewportMatrix(v)), p);
}

/** Retângulo do documento na tela. */
export function docScreenRect(v: Viewport, doc: Size): Rect {
  return { x: v.x, y: v.y, width: doc.width * v.zoom, height: doc.height * v.zoom };
}

/** Parte do documento visível na área de trabalho (unidades do documento), ou null. */
export function visibleDocRect(v: Viewport, area: Size, doc: Size): Rect | null {
  const tl = screenToCanvas(v, { x: 0, y: 0 });
  const br = screenToCanvas(v, { x: area.width, y: area.height });
  return intersect({ x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y }, { x: 0, y: 0, width: doc.width, height: doc.height });
}

/**
 * Zoom ancorado: o ponto da tela `anchor` continua sobre o mesmo ponto do documento
 * (zoom no cursor, na pinça e nos atalhos — que ancoram no centro da área).
 */
export function zoomAt(v: Viewport, nextZoom: number, anchor: Point): Viewport {
  const zoom = clampZoom(nextZoom);
  const docPoint = screenToCanvas(v, anchor);
  return { zoom, x: anchor.x - docPoint.x * zoom, y: anchor.y - docPoint.y * zoom };
}

/**
 * Fator de zoom da roda/pinça. Trackpad (pinça vira wheel com ctrlKey e deltas pequenos) e
 * roda de mouse (deltas de ~100) dão a mesma sensação: cada 100 px de delta ≈ ×1,25.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const clamped = Math.max(-400, Math.min(400, pixels));
  return Math.pow(2, -clamped / 310);
}

/** Próximo degrau acima (direction 1) ou abaixo (-1) do zoom atual. */
export function steppedZoom(zoom: number, direction: 1 | -1): number {
  const eps = 1e-3;
  if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom * (1 + eps)) ?? MAX_ZOOM;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < zoom * (1 - eps)) return ZOOM_STEPS[i];
  return MIN_ZOOM;
}

/** Enquadra o documento inteiro na área, centralizado, com `padding` px CSS em volta. */
export function fitViewport(doc: Size, area: Size, padding = 40): Viewport {
  const availW = Math.max(1, area.width - 2 * padding);
  const availH = Math.max(1, area.height - 2 * padding);
  const zoom = clampZoom(Math.min(availW / doc.width, availH / doc.height));
  return centerViewport(doc, area, zoom);
}

/** Documento centralizado na área com um zoom fixo (ex.: 100%). */
export function centerViewport(doc: Size, area: Size, zoom: number): Viewport {
  const z = clampZoom(zoom);
  return { zoom: z, x: Math.round((area.width - doc.width * z) / 2), y: Math.round((area.height - doc.height * z) / 2) };
}

/** Pan livre, mas o documento nunca some: pelo menos PAN_KEEP_VISIBLE px dele ficam na área. */
export function clampPan(v: Viewport, doc: Size, area: Size, keep = PAN_KEEP_VISIBLE): Viewport {
  const w = doc.width * v.zoom;
  const h = doc.height * v.zoom;
  const kx = Math.min(keep, w, area.width);
  const ky = Math.min(keep, h, area.height);
  const x = Math.min(area.width - kx, Math.max(kx - w, v.x));
  const y = Math.min(area.height - ky, Math.max(ky - h, v.y));
  return x === v.x && y === v.y ? v : { ...v, x, y };
}

export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/**
 * Onde o canvas do motor fica e o que ele mostra: só a interseção do documento com a área
 * (fora dela a mesa de trabalho é CSS, sem custo de GPU), alinhada aos pixels do monitor
 * para a imagem não borrar. `view` é a região do documento que vai para o canvas inteiro.
 */
export type CanvasPlacement = { css: Rect; view: Rect };

export function canvasPlacement(v: Viewport, area: Size, doc: Size, dpr: number): CanvasPlacement | null {
  const onScreen = intersect(docScreenRect(v, doc), { x: 0, y: 0, width: area.width, height: area.height });
  if (!onScreen) return null;
  const d = Math.max(1, dpr);
  const left = Math.floor(onScreen.x * d) / d;
  const top = Math.floor(onScreen.y * d) / d;
  const right = Math.ceil((onScreen.x + onScreen.width) * d) / d;
  const bottom = Math.ceil((onScreen.y + onScreen.height) * d) / d;
  if (right - left < 1 / d || bottom - top < 1 / d) return null;
  const css = { x: left, y: top, width: right - left, height: bottom - top };
  const a = screenToCanvas(v, { x: left, y: top });
  const b = screenToCanvas(v, { x: right, y: bottom });
  return { css, view: { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y } };
}

/** Rótulo do zoom em porcentagem, como nos editores (até 1 casa abaixo de 10%). */
export function formatZoom(zoom: number): string {
  const percent = zoom * 100;
  if (percent < 10) return `${(Math.round(percent * 10) / 10).toLocaleString("pt-BR")}%`;
  return `${Math.round(percent)}%`;
}

/** Lê "150", "150%" ou "1,5x" digitados no campo de zoom. */
export function parseZoomInput(text: string): number | null {
  const clean = text.trim().toLowerCase().replace(",", ".");
  const times = clean.match(/^(\d+(?:\.\d+)?)\s*x$/);
  if (times) return clampZoom(Number(times[1]));
  const percent = clean.match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (percent) return clampZoom(Number(percent[1]) / 100);
  return null;
}
