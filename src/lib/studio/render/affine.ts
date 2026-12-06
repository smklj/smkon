/**
 * Matriz afim 2D do motor de render (M1).
 *
 * Convenção do Canvas 2D e do SVG: [a, b, c, d, e, f] leva (x, y) para
 * (a·x + c·y + e, b·x + d·y + f). Eixo y para baixo, ângulos em graus no
 * sentido horário (como `rotate()` do SVG). Funções puras, sem DOM, testadas em
 * tests/unit/studio-render.test.ts.
 */

export type Affine = readonly [number, number, number, number, number, number];

export type Point = { x: number; y: number };

/** Retângulo alinhado aos eixos. width/height ≥ 0. */
export type Rect = { x: number; y: number; width: number; height: number };

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** a ∘ b: aplica `b` primeiro, depois `a`. */
export function multiply(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** Composição em ordem de aplicação: compose(m1, m2, m3) aplica m1, depois m2, depois m3. */
export function compose(...steps: Affine[]): Affine {
  return steps.reduce<Affine>((acc, step) => multiply(step, acc), IDENTITY);
}

export function translate(x: number, y: number): Affine {
  return [1, 0, 0, 1, x, y];
}

export function scale(sx: number, sy: number = sx): Affine {
  return [sx, 0, 0, sy, 0, 0];
}

/** Rotação em graus, sentido horário na tela (y para baixo), em torno de (cx, cy). */
export function rotate(degrees: number, cx = 0, cy = 0): Affine {
  const rad = (degrees * Math.PI) / 180;
  // Ângulos múltiplos de 90° saem exatos (sem 6e-17 no lugar de 0).
  const exact = Number.isInteger(degrees) && degrees % 90 === 0;
  const quarter = (((degrees / 90) % 4) + 4) % 4;
  const cos = exact ? [1, 0, -1, 0][quarter] : Math.cos(rad);
  const sin = exact ? [0, 1, 0, -1][quarter] : Math.sin(rad);
  const r: Affine = [cos, sin, -sin, cos, 0, 0];
  if (cx === 0 && cy === 0) return r;
  return compose(translate(-cx, -cy), r, translate(cx, cy));
}

export function determinant(m: Affine): number {
  return m[0] * m[3] - m[1] * m[2];
}

export function invert(m: Affine): Affine {
  const det = determinant(m);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw new RangeError("Matriz não inversível.");
  const [a, b, c, d, e, f] = m;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function apply(m: Affine, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function corners(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
}

/** Caixa alinhada aos eixos que contém o retângulo depois da transformação. */
export function transformRect(m: Affine, r: Rect): Rect {
  const pts = corners(r).map((p) => apply(m, p));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

export function containsRect(outer: Rect, inner: Rect, epsilon = 1e-6): boolean {
  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.width <= outer.x + outer.width + epsilon &&
    inner.y + inner.height <= outer.y + outer.height + epsilon
  );
}

export function inflate(r: Rect, dx: number, dy: number = dx): Rect {
  return { x: r.x - dx, y: r.y - dy, width: r.width + 2 * dx, height: r.height + 2 * dy };
}

/** Arredonda para fora até a grade de `step` (evita texturas de 1 px a mais/menos por ruído). */
export function snapOut(r: Rect, step = 1): Rect {
  const x = Math.floor(r.x / step) * step;
  const y = Math.floor(r.y / step) * step;
  return { x, y, width: Math.ceil((r.x + r.width) / step) * step - x, height: Math.ceil((r.y + r.height) / step) * step - y };
}

/** Ponto dentro do quadrilátero transformado (teste de clique em camada girada). */
export function hitTest(m: Affine, local: Rect, p: Point): boolean {
  const q = apply(invert(m), p);
  return q.x >= local.x && q.x <= local.x + local.width && q.y >= local.y && q.y <= local.y + local.height;
}

/**
 * Matriz 3×3 coluna-maior (uniform mat3 do GLSL) que leva o quadrado unitário
 * [0,1]² para o espaço de recorte, dados: retângulo local da textura, matriz
 * local→documento, região do documento visível e se o destino vira o eixo y.
 */
export function unitQuadToClip(localRect: Rect, localToDoc: Affine, view: Rect, flipY: boolean): Float32Array {
  const unitToLocal: Affine = [localRect.width, 0, 0, localRect.height, localRect.x, localRect.y];
  // documento → clip: x ∈ [view.x, view.x+w] → [-1, 1]; y: topo → +1 (tela) ou -1 (textura).
  const sx = 2 / view.width;
  const sy = (flipY ? -2 : 2) / view.height;
  const docToClip: Affine = [sx, 0, 0, sy, -1 - view.x * sx, (flipY ? 1 : -1) - view.y * sy];
  const m = compose(unitToLocal, localToDoc, docToClip);
  return new Float32Array([m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1]);
}
