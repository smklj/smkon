/**
 * Modos de mesclagem e composição — implementação de referência em CPU (M1).
 *
 * Fórmulas da especificação W3C "Compositing and Blending Level 1" (as mesmas do
 * CSS `mix-blend-mode`, do Canvas 2D e, para os 16 modos, do Photoshop):
 *   Cs' = (1 − αb)·Cs + αb·B(Cb, Cs)
 *   co  = αs·Cs' + (1 − αs)·cb            (resultado pré-multiplicado)
 *   αo  = αs + αb·(1 − αs)
 * onde Cb é a cor de fundo sem pré-multiplicar e cb, pré-multiplicada.
 *
 * O shader do WebGL2 (shaders.ts) espelha este arquivo linha a linha. Esta versão é a
 * fonte das imagens douradas: os testes de GPU comparam o compositor com ela.
 */
import type { BlendMode } from "../document/types.ts";
import type { Rgb } from "./color.ts";

/** Índice numérico de cada modo, igual no CPU e no shader (uniform int u_blend). */
export const BLEND_MODE_INDEX: Record<BlendMode, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
  "color-dodge": 6,
  "color-burn": 7,
  "hard-light": 8,
  "soft-light": 9,
  difference: 10,
  exclusion: 11,
  hue: 12,
  saturation: 13,
  color: 14,
  luminosity: 15,
};

/** Rótulos em pt-BR (os mesmos do Photoshop em português). */
export const BLEND_MODE_LABEL: Record<BlendMode, string> = {
  normal: "Normal",
  multiply: "Multiplicação",
  screen: "Divisão (Screen)",
  overlay: "Sobrepor",
  darken: "Escurecer",
  lighten: "Clarear",
  "color-dodge": "Subexposição de cores",
  "color-burn": "Superexposição de cores",
  "hard-light": "Luz direta",
  "soft-light": "Luz indireta",
  difference: "Diferença",
  exclusion: "Exclusão",
  hue: "Matiz",
  saturation: "Saturação",
  color: "Cor",
  luminosity: "Luminosidade",
};

function multiply(b: number, s: number): number {
  return b * s;
}

function screen(b: number, s: number): number {
  return b + s - b * s;
}

function hardLight(b: number, s: number): number {
  return s <= 0.5 ? multiply(b, 2 * s) : screen(b, 2 * s - 1);
}

function colorDodge(b: number, s: number): number {
  if (b === 0) return 0;
  if (s >= 1) return 1;
  return Math.min(1, b / (1 - s));
}

function colorBurn(b: number, s: number): number {
  if (b >= 1) return 1;
  if (s <= 0) return 0;
  return 1 - Math.min(1, (1 - b) / s);
}

function softLight(b: number, s: number): number {
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
  return b + (2 * s - 1) * (d - b);
}

/** Modos separáveis: a mesma função em cada canal. */
function separable(mode: BlendMode, b: number, s: number): number {
  switch (mode) {
    case "normal":
      return s;
    case "multiply":
      return multiply(b, s);
    case "screen":
      return screen(b, s);
    case "overlay":
      return hardLight(s, b);
    case "darken":
      return Math.min(b, s);
    case "lighten":
      return Math.max(b, s);
    case "color-dodge":
      return colorDodge(b, s);
    case "color-burn":
      return colorBurn(b, s);
    case "hard-light":
      return hardLight(b, s);
    case "soft-light":
      return softLight(b, s);
    case "difference":
      return Math.abs(b - s);
    case "exclusion":
      return b + s - 2 * b * s;
    default:
      throw new RangeError(`Modo não separável: ${mode}`);
  }
}

export function lum([r, g, b]: Rgb): number {
  return 0.3 * r + 0.59 * g + 0.11 * b;
}

function clipColor(c: Rgb): Rgb {
  const l = lum(c);
  const n = Math.min(c[0], c[1], c[2]);
  const x = Math.max(c[0], c[1], c[2]);
  let out: Rgb = [c[0], c[1], c[2]];
  if (n < 0) out = out.map((v) => l + ((v - l) * l) / (l - n)) as Rgb;
  if (x > 1) out = out.map((v) => l + ((v - l) * (1 - l)) / (x - l)) as Rgb;
  return out;
}

function setLum(c: Rgb, l: number): Rgb {
  const d = l - lum(c);
  return clipColor([c[0] + d, c[1] + d, c[2] + d]);
}

export function sat([r, g, b]: Rgb): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/** SetSat da especificação, sem depender da ordem dos canais. */
function setSat(c: Rgb, s: number): Rgb {
  const max = Math.max(c[0], c[1], c[2]);
  const min = Math.min(c[0], c[1], c[2]);
  if (max <= min) return [0, 0, 0];
  return c.map((v) => ((v - min) * s) / (max - min)) as Rgb;
}

export const NON_SEPARABLE: readonly BlendMode[] = ["hue", "saturation", "color", "luminosity"];

/** B(Cb, Cs) para os 16 modos. Cores sem pré-multiplicar, 0..1. */
export function blendColor(mode: BlendMode, cb: Rgb, cs: Rgb): Rgb {
  switch (mode) {
    case "hue":
      return setLum(setSat(cs, sat(cb)), lum(cb));
    case "saturation":
      return setLum(setSat(cb, sat(cs)), lum(cb));
    case "color":
      return setLum(cs, lum(cb));
    case "luminosity":
      return setLum(cb, lum(cs));
    default:
      return [separable(mode, cb[0], cs[0]), separable(mode, cb[1], cs[1]), separable(mode, cb[2], cs[2])];
  }
}

/** Pixel RGBA pré-multiplicado em ponto flutuante. */
export type Premultiplied = [number, number, number, number];

/**
 * Compõe a fonte sobre o fundo. `src` e `dst` pré-multiplicados no espaço de trabalho.
 * `opacity` multiplica a fonte inteira (opacidade da camada ou do grupo).
 */
export function compositePixel(mode: BlendMode, dst: Premultiplied, src: Premultiplied, opacity = 1): Premultiplied {
  const as = src[3] * opacity;
  const ab = dst[3];
  if (as <= 0) return [dst[0], dst[1], dst[2], dst[3]];
  const cs: Rgb = [src[0] / src[3], src[1] / src[3], src[2] / src[3]];
  let mixed: Rgb = cs;
  if (mode !== "normal" && ab > 0) {
    const cb: Rgb = [dst[0] / ab, dst[1] / ab, dst[2] / ab];
    const b = blendColor(mode, cb, cs);
    mixed = [(1 - ab) * cs[0] + ab * b[0], (1 - ab) * cs[1] + ab * b[1], (1 - ab) * cs[2] + ab * b[2]];
  }
  return [
    as * mixed[0] + (1 - as) * dst[0],
    as * mixed[1] + (1 - as) * dst[1],
    as * mixed[2] + (1 - as) * dst[2],
    as + ab * (1 - as),
  ];
}
