/**
 * Gestão de cor do motor de render (M1).
 *
 * - Entrada: toda camada rasterizada chega em sRGB codificado (8 bits, alfa reto).
 * - Espaço de trabalho: "srgb" (mesclagem nos valores codificados, como CSS, Canvas 2D,
 *   Figma e o padrão do Photoshop) ou "linear" (luz linear, primárias sRGB, meio-float:
 *   mistura fisicamente correta, como "Mesclar cores RGB usando gama 1,0").
 * - Saída: "srgb" ou "display-p3" (mesma curva de transferência, primárias P3). A matriz
 *   converte linear sRGB → linear P3; a exportação de arquivo é sempre sRGB.
 *
 * As mesmas fórmulas estão em GLSL em shaders.ts; os testes comparam as duas.
 */

export type WorkingSpace = "srgb" | "linear";
export type OutputColorSpace = "srgb" | "display-p3";

export const WORKING_SPACES: readonly WorkingSpace[] = ["srgb", "linear"];
export const OUTPUT_COLOR_SPACES: readonly OutputColorSpace[] = ["srgb", "display-p3"];

/** Curva sRGB (IEC 61966-2-1), também usada pelo Display P3. Entrada e saída em 0..1. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  if (c <= 0) return 0;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** Linear sRGB → linear Display P3 (D65 nos dois; linhas = saída). */
export const LINEAR_SRGB_TO_P3: Mat3 = [
  0.8224621, 0.177538, 0.0,
  0.0331941, 0.9668058, 0.0,
  0.0170827, 0.0723974, 0.9105199,
];

/** Linear Display P3 → linear sRGB. */
export const LINEAR_P3_TO_SRGB: Mat3 = [
  1.2249401, -0.2249404, 0.0,
  -0.0420569, 1.0420571, 0.0,
  -0.0196376, -0.0786361, 1.0982735,
];

export type Rgb = [number, number, number];

export function mulMat3(m: Mat3, [r, g, b]: Rgb): Rgb {
  return [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b];
}

/** Valor de 8 bits → 0..1. */
export function unorm8(v: number): number {
  return v / 255;
}

/** 0..1 → 8 bits com arredondamento e recorte (o que o hardware faz ao gravar RGBA8). */
export function toUnorm8(v: number): number {
  if (!(v > 0)) return 0;
  if (v >= 1) return 255;
  return Math.round(v * 255);
}

/** Cor sRGB codificada → valores do espaço de trabalho. */
export function decodeToWorking(rgb: Rgb, space: WorkingSpace): Rgb {
  return space === "linear" ? [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])] : rgb;
}

/** Espaço de trabalho → saída codificada no espaço da tela/arquivo. */
export function encodeFromWorking(rgb: Rgb, space: WorkingSpace, output: OutputColorSpace): Rgb {
  if (output === "srgb") {
    return space === "linear" ? [linearToSrgb(rgb[0]), linearToSrgb(rgb[1]), linearToSrgb(rgb[2])] : rgb;
  }
  const linear = space === "linear" ? rgb : ([srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])] as Rgb);
  const p3 = mulMat3(LINEAR_SRGB_TO_P3, linear);
  return [linearToSrgb(p3[0]), linearToSrgb(p3[1]), linearToSrgb(p3[2])];
}

/** "#RRGGBB" ou "#RGB" → sRGB 0..1. */
export function parseHexColor(hex: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new RangeError(`Cor inválida: ${hex}`);
  const s = m[1].length === 3 ? m[1].split("").map((ch) => ch + ch).join("") : m[1];
  return [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
}
