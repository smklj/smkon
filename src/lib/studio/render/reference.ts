/**
 * Compositor de referência em CPU (M1).
 *
 * Mesmo algoritmo do compositor WebGL2, em Float64 e sem atalhos: é a fonte das
 * imagens douradas e o juiz dos testes de GPU. Amostragem pelo vizinho mais próximo
 * (a GPU usa NEAREST nos testes; na prévia usa LINEAR, que não entra na comparação).
 */
import { apply, invert, type Rect } from "./affine.ts";
import { compositePixel, type Premultiplied } from "./blend.ts";
import { decodeToWorking, encodeFromWorking, toUnorm8, unorm8, type Rgb } from "./color.ts";
import type { Background, FrameNode, FrameSpec } from "./frame.ts";

export type Bitmap = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export type ReferenceTexture = Bitmap & { region: Rect };

/** Cinzas do xadrez de transparência (sRGB), iguais no shader. */
export const CHECKER_LIGHT = 0x2a / 255;
export const CHECKER_DARK = 0x1e / 255;

type Buffer = Float64Array; // RGBA pré-multiplicado, espaço de trabalho

function newBuffer(width: number, height: number): Buffer {
  return new Float64Array(width * height * 4);
}

function sampleNearest(tex: ReferenceTexture, lx: number, ly: number, working: FrameSpec["working"]): Premultiplied | null {
  const u = ((lx - tex.region.x) / tex.region.width) * tex.width;
  const v = ((ly - tex.region.y) / tex.region.height) * tex.height;
  if (!(u >= 0 && v >= 0 && u < tex.width && v < tex.height)) return null;
  const i = (Math.floor(v) * tex.width + Math.floor(u)) * 4;
  const a = unorm8(tex.data[i + 3]);
  if (a === 0) return null;
  const rgb = decodeToWorking([unorm8(tex.data[i]), unorm8(tex.data[i + 1]), unorm8(tex.data[i + 2])], working);
  return [rgb[0] * a, rgb[1] * a, rgb[2] * a, a];
}

function drawNodes(items: readonly FrameNode[], target: Buffer, spec: FrameSpec, textures: ReadonlyMap<string, ReferenceTexture>): void {
  const { width, height, view } = spec;
  const pxToDoc = (px: number, py: number) => ({ x: view.x + (px / width) * view.width, y: view.y + (py / height) * view.height });
  for (const item of items) {
    if (item.kind === "group") {
      const layer = newBuffer(width, height);
      drawNodes(item.items, layer, spec, textures);
      for (let p = 0; p < width * height; p++) {
        const i = p * 4;
        const src: Premultiplied = [layer[i], layer[i + 1], layer[i + 2], layer[i + 3]];
        const out = compositePixel(item.blend, [target[i], target[i + 1], target[i + 2], target[i + 3]], src, item.opacity);
        target.set(out, i);
      }
      continue;
    }
    const tex = textures.get(item.key);
    if (!tex) throw new Error(`Textura ausente: ${item.key}`);
    const docToLocal = invert(item.transform);
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const local = apply(docToLocal, pxToDoc(px + 0.5, py + 0.5));
        const src = sampleNearest(tex, local.x, local.y, spec.working);
        if (!src) continue;
        const i = (py * width + px) * 4;
        const out = compositePixel(item.blend, [target[i], target[i + 1], target[i + 2], target[i + 3]], src, item.opacity);
        target.set(out, i);
      }
    }
  }
}

export function backgroundAt(bg: Background, px: number, py: number): Rgb | null {
  if (bg.kind === "transparent") return null;
  if (bg.kind === "solid") return bg.color;
  const v = (Math.floor(px / bg.size) + Math.floor(py / bg.size)) % 2 === 0 ? CHECKER_LIGHT : CHECKER_DARK;
  return [v, v, v];
}

/** Compõe o quadro e devolve RGBA de 8 bits em alfa reto, codificado no espaço de saída. */
export function compositeReference(spec: FrameSpec, textures: ReadonlyMap<string, ReferenceTexture>): Uint8ClampedArray {
  const { width, height } = spec;
  const acc = newBuffer(width, height);
  drawNodes(spec.items, acc, spec, textures);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const i = (py * width + px) * 4;
      const a = Math.min(1, acc[i + 3]);
      let rgb: Rgb = a > 0 ? [acc[i] / a, acc[i + 1] / a, acc[i + 2] / a] : [0, 0, 0];
      rgb = encodeFromWorking(rgb, spec.working, spec.output);
      let alpha = a;
      const bg = backgroundAt(spec.background, px + 0.5, py + 0.5);
      if (bg) {
        rgb = [rgb[0] * a + bg[0] * (1 - a), rgb[1] * a + bg[1] * (1 - a), rgb[2] * a + bg[2] * (1 - a)];
        alpha = 1;
      }
      out[i] = toUnorm8(rgb[0]);
      out[i + 1] = toUnorm8(rgb[1]);
      out[i + 2] = toUnorm8(rgb[2]);
      out[i + 3] = toUnorm8(alpha);
    }
  }
  return out;
}

/** Diferença máxima por canal e quantos pixels passam da tolerância. */
export function compareRgba(a: ArrayLike<number>, b: ArrayLike<number>, tolerance: number): { maxDiff: number; over: number; pixels: number } {
  if (a.length !== b.length) throw new RangeError(`Tamanhos diferentes: ${a.length} × ${b.length}`);
  let maxDiff = 0;
  let over = 0;
  for (let i = 0; i < a.length; i += 4) {
    let pixelMax = 0;
    for (let c = 0; c < 4; c++) pixelMax = Math.max(pixelMax, Math.abs(a[i + c] - b[i + c]));
    maxDiff = Math.max(maxDiff, pixelMax);
    if (pixelMax > tolerance) over++;
  }
  return { maxDiff, over, pixels: a.length / 4 };
}

