/**
 * Encaixe inteligente (M2): ao mover uma camada, as bordas e o centro da caixa dela
 * encaixam nas bordas/centro do documento, das outras camadas e nas guias; depois do
 * encaixe, as distâncias até as vizinhas (como no Figma) são medidas.
 *
 * Tudo em unidades do documento; o limiar chega já dividido pelo zoom (o encaixe "puxa"
 * sempre os mesmos ~6 px de tela, em qualquer zoom). Funções puras.
 */
import type { Rect } from "../render/affine.ts";
import type { Guide } from "./rulers.ts";

export type SnapKind = "documento" | "camada" | "guia";

/** Linha de encaixe: axis "x" = linha vertical em x = position, de y = from até to. */
export type SnapLine = { axis: "x" | "y"; position: number; from: number; to: number; kind: SnapKind };

/** Medida: axis "x" = distância horizontal de from até to, desenhada na altura `at`. */
export type Measurement = { axis: "x" | "y"; from: number; to: number; at: number; value: number };

export type SnapContext = {
  doc: { width: number; height: number };
  /** Caixas (alinhadas aos eixos) das outras camadas visíveis. */
  others: readonly Rect[];
  guides: readonly Guide[];
};

export type SnapOptions = { threshold: number; toDocument?: boolean; toLayers?: boolean; toGuides?: boolean };

type Target = { value: number; kind: SnapKind; span: [number, number] | null };

function axisTargets(ctx: SnapContext, axis: "x" | "y", options: SnapOptions): Target[] {
  const out: Target[] = [];
  const size = axis === "x" ? ctx.doc.width : ctx.doc.height;
  const cross = axis === "x" ? ctx.doc.height : ctx.doc.width;
  if (options.toDocument !== false) {
    for (const value of [0, size / 2, size]) out.push({ value, kind: "documento", span: [0, cross] });
  }
  if (options.toLayers !== false) {
    for (const r of ctx.others) {
      const start = axis === "x" ? r.x : r.y;
      const length = axis === "x" ? r.width : r.height;
      const span: [number, number] = axis === "x" ? [r.y, r.y + r.height] : [r.x, r.x + r.width];
      for (const value of [start, start + length / 2, start + length]) out.push({ value, kind: "camada", span });
    }
  }
  if (options.toGuides !== false) {
    for (const guide of ctx.guides) if (guide.axis === axis) out.push({ value: guide.position, kind: "guia", span: null });
  }
  return out;
}

function edges(r: Rect, axis: "x" | "y"): number[] {
  const start = axis === "x" ? r.x : r.y;
  const length = axis === "x" ? r.width : r.height;
  return [start, start + length / 2, start + length];
}

function bestShift(moving: Rect, targets: Target[], axis: "x" | "y", threshold: number): number | null {
  let best: number | null = null;
  for (const edge of edges(moving, axis)) {
    for (const target of targets) {
      const diff = target.value - edge;
      if (Math.abs(diff) <= threshold && (best === null || Math.abs(diff) < Math.abs(best))) best = diff;
    }
  }
  return best;
}

function linesFor(moved: Rect, targets: Target[], axis: "x" | "y", ctx: SnapContext): SnapLine[] {
  const out: SnapLine[] = [];
  const movedSpan: [number, number] = axis === "x" ? [moved.y, moved.y + moved.height] : [moved.x, moved.x + moved.width];
  const cross = axis === "x" ? ctx.doc.height : ctx.doc.width;
  for (const edge of edges(moved, axis)) {
    for (const target of targets) {
      if (Math.abs(target.value - edge) > 1e-6) continue;
      const span = target.span ?? [0, cross];
      const from = Math.min(span[0], movedSpan[0]);
      const to = Math.max(span[1], movedSpan[1]);
      // Uma linha por posição e tipo; alvos repetidos só esticam a linha.
      const existing = out.find((line) => Math.abs(line.position - target.value) < 1e-6 && line.kind === target.kind);
      if (existing) {
        existing.from = Math.min(existing.from, from);
        existing.to = Math.max(existing.to, to);
        continue;
      }
      out.push({ axis, position: target.value, from, to, kind: target.kind });
    }
  }
  return out;
}

export type SnapResult = { dx: number; dy: number; lines: SnapLine[] };

/**
 * `moving` é a caixa na posição proposta (já com o deslocamento do ponteiro). Devolve o
 * ajuste fino (dx, dy) para encaixar e as linhas a desenhar. Sem alvo perto: (0, 0).
 */
export function snapMove(moving: Rect, ctx: SnapContext, options: SnapOptions): SnapResult {
  const xs = axisTargets(ctx, "x", options);
  const ys = axisTargets(ctx, "y", options);
  const dx = bestShift(moving, xs, "x", options.threshold) ?? 0;
  const dy = bestShift(moving, ys, "y", options.threshold) ?? 0;
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, lines: [...linesFor(moved, xs, "x", ctx), ...linesFor(moved, ys, "y", ctx)] };
}

function overlap(a0: number, a1: number, b0: number, b1: number): [number, number] | null {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi > lo ? [lo, hi] : null;
}

/**
 * Distâncias da caixa até a vizinha mais próxima em cada lado (só vizinhas que se
 * sobrepõem no outro eixo, como no Figma); sem vizinha, até a borda do documento quando a
 * caixa está dentro dele.
 */
export function measureGaps(box: Rect, ctx: SnapContext): Measurement[] {
  const out: Measurement[] = [];
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const mid = (range: [number, number]) => (range[0] + range[1]) / 2;
  let left: { gap: number; at: number } | null = null;
  let toRight: { gap: number; at: number } | null = null;
  let top: { gap: number; at: number } | null = null;
  let below: { gap: number; at: number } | null = null;
  for (const r of ctx.others) {
    const vertical = overlap(box.y, bottom, r.y, r.y + r.height);
    if (vertical) {
      const gapLeft = box.x - (r.x + r.width);
      if (gapLeft >= 0 && (!left || gapLeft < left.gap)) left = { gap: gapLeft, at: mid(vertical) };
      const gapRight = r.x - right;
      if (gapRight >= 0 && (!toRight || gapRight < toRight.gap)) toRight = { gap: gapRight, at: mid(vertical) };
    }
    const horizontal = overlap(box.x, right, r.x, r.x + r.width);
    if (horizontal) {
      const gapTop = box.y - (r.y + r.height);
      if (gapTop >= 0 && (!top || gapTop < top.gap)) top = { gap: gapTop, at: mid(horizontal) };
      const gapBottom = r.y - bottom;
      if (gapBottom >= 0 && (!below || gapBottom < below.gap)) below = { gap: gapBottom, at: mid(horizontal) };
    }
  }
  const inside = box.x >= 0 && box.y >= 0 && right <= ctx.doc.width && bottom <= ctx.doc.height;
  const cy = box.y + box.height / 2;
  const cx = box.x + box.width / 2;
  if (left) out.push({ axis: "x", from: box.x - left.gap, to: box.x, at: left.at, value: left.gap });
  else if (inside && box.x > 0) out.push({ axis: "x", from: 0, to: box.x, at: cy, value: box.x });
  if (toRight) out.push({ axis: "x", from: right, to: right + toRight.gap, at: toRight.at, value: toRight.gap });
  else if (inside && right < ctx.doc.width) out.push({ axis: "x", from: right, to: ctx.doc.width, at: cy, value: ctx.doc.width - right });
  if (top) out.push({ axis: "y", from: box.y - top.gap, to: box.y, at: top.at, value: top.gap });
  else if (inside && box.y > 0) out.push({ axis: "y", from: 0, to: box.y, at: cx, value: box.y });
  if (below) out.push({ axis: "y", from: bottom, to: bottom + below.gap, at: below.at, value: below.gap });
  else if (inside && bottom < ctx.doc.height) out.push({ axis: "y", from: bottom, to: ctx.doc.height, at: cx, value: ctx.doc.height - bottom });
  return out.filter((m) => m.value > 0);
}

/** Medida exibida: inteiro quando o valor é inteiro, senão 1 casa (pt-BR). */
export function formatMeasure(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toLocaleString("pt-BR");
}
