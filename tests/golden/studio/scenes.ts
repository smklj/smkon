/**
 * Cenas das imagens douradas do compositor (M1).
 *
 * Texturas procedurais (sem SVG nem fonte, idênticas em Node e no navegador) compostas
 * nos 16 modos de mesclagem, nos dois espaços de trabalho, com grupo isolado, rotação,
 * xadrez de transparência e saída Display P3. Cada cena tem 32×32 px; a folha dourada
 * (studio-compositor.png) as junta numa grade.
 *
 * Usada por tests/unit/studio-render.test.ts (referência em CPU, exata) e por
 * tests/gpu/run.mjs (WebGL2 de verdade no Chromium, com tolerância).
 */
import { BLEND_MODES, type BlendMode } from "../../../src/lib/studio/document/types.ts";
import type { Affine } from "../../../src/lib/studio/render/affine.ts";
import type { FrameNode, FrameSpec } from "../../../src/lib/studio/render/frame.ts";
import type { ReferenceTexture } from "../../../src/lib/studio/render/reference.ts";

export const SCENE_SIZE = 32;
export const SHEET_COLUMNS = 8;

function texture(width: number, height: number, fill: (x: number, y: number) => [number, number, number, number]): ReferenceTexture {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(fill(x, y), (y * width + x) * 4);
  }
  return { width, height, data, region: { x: 0, y: 0, width, height } };
}

/** Fundo: gradiente colorido; última quarta parte com alfa 50% e uma coluna transparente. */
const backdrop = texture(32, 32, (x, y) => [x * 8, y * 8, 255 - ((x * 4 + y * 3) % 256), x >= 31 ? 0 : x >= 24 ? 128 : 255]);
/** Fonte: gradiente invertido com faixas de alfa 255 / 190 / 70. */
const source = texture(24, 24, (x, y) => [255 - x * 10, (x + y) * 5, y * 10, y < 12 ? 255 : y < 18 ? 190 : 70]);
/** Pequena, para grupo e rotação. */
const chip = texture(12, 20, (x, y) => [40 + x * 16, 200 - y * 6, 90 + (x * y) % 120, x < 2 ? 160 : 255]);

export const GOLDEN_TEXTURES = new Map<string, ReferenceTexture>([
  ["backdrop", backdrop],
  ["source", source],
  ["chip", chip],
]);

const T = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];

export type GoldenScene = { name: string; spec: FrameSpec };

function frame(items: FrameNode[], extra: Partial<FrameSpec> = {}): FrameSpec {
  return {
    items,
    view: { x: 0, y: 0, width: SCENE_SIZE, height: SCENE_SIZE },
    width: SCENE_SIZE,
    height: SCENE_SIZE,
    working: "srgb",
    output: "srgb",
    background: { kind: "transparent" },
    ...extra,
  };
}

function blendScene(mode: BlendMode, working: FrameSpec["working"]): GoldenScene {
  return {
    name: `${working}/${mode}`,
    spec: frame(
      [
        { kind: "layer", id: "fundo", key: "backdrop", transform: T(0, 0), opacity: 1, blend: "normal" },
        { kind: "layer", id: "fonte", key: "source", transform: T(4, 4), opacity: 0.85, blend: mode },
      ],
      { working },
    ),
  };
}

export function goldenScenes(): GoldenScene[] {
  const scenes: GoldenScene[] = [];
  for (const working of ["srgb", "linear"] as const) for (const mode of BLEND_MODES) scenes.push(blendScene(mode, working));
  scenes.push({
    name: "grupo-isolado",
    spec: frame([
      { kind: "layer", id: "fundo", key: "backdrop", transform: T(0, 0), opacity: 1, blend: "normal" },
      {
        kind: "group",
        id: "grupo",
        opacity: 0.7,
        blend: "multiply",
        items: [
          { kind: "layer", id: "a", key: "source", transform: T(2, 6), opacity: 1, blend: "normal" },
          { kind: "layer", id: "b", key: "chip", transform: T(14, 3), opacity: 0.9, blend: "difference" },
        ],
      },
    ]),
  });
  scenes.push({
    name: "rotacao-90",
    spec: frame([
      { kind: "layer", id: "fundo", key: "backdrop", transform: T(0, 0), opacity: 1, blend: "normal" },
      // 90° em torno do centro do chip (6, 10), depois para (10, 6): centros de pixel caem em centros de texel.
      { kind: "layer", id: "chip", key: "chip", transform: [0, 1, -1, 0, 26, 2], opacity: 1, blend: "screen" },
    ]),
  });
  scenes.push({
    name: "xadrez",
    spec: frame([{ kind: "layer", id: "fonte", key: "source", transform: T(4, 4), opacity: 0.6, blend: "normal" }], { background: { kind: "checker", size: 8 } }),
  });
  scenes.push({
    name: "p3-linear",
    spec: frame(
      [
        { kind: "layer", id: "fundo", key: "backdrop", transform: T(0, 0), opacity: 1, blend: "normal" },
        { kind: "layer", id: "fonte", key: "source", transform: T(4, 4), opacity: 0.85, blend: "soft-light" },
      ],
      { working: "linear", output: "display-p3" },
    ),
  });
  scenes.push({
    name: "jpeg-fundo",
    spec: frame([{ kind: "layer", id: "fonte", key: "source", transform: T(4, 4), opacity: 0.5, blend: "normal" }], { background: { kind: "solid", color: [0x08 / 255, 0x0d / 255, 0x12 / 255] } }),
  });
  return scenes;
}

/** Junta as cenas numa folha (grade de SHEET_COLUMNS colunas). */
export function assembleSheet(images: Uint8ClampedArray[] | Uint8Array[]): { width: number; height: number; data: Uint8ClampedArray } {
  const rows = Math.ceil(images.length / SHEET_COLUMNS);
  const width = SHEET_COLUMNS * SCENE_SIZE;
  const height = rows * SCENE_SIZE;
  const data = new Uint8ClampedArray(width * height * 4);
  images.forEach((image, index) => {
    const ox = (index % SHEET_COLUMNS) * SCENE_SIZE;
    const oy = Math.floor(index / SHEET_COLUMNS) * SCENE_SIZE;
    for (let y = 0; y < SCENE_SIZE; y++) {
      data.set(image.subarray(y * SCENE_SIZE * 4, (y + 1) * SCENE_SIZE * 4), ((oy + y) * width + ox) * 4);
    }
  });
  return { width, height, data };
}

/** Recorta a cena `index` de uma folha. */
export function sceneFromSheet(sheet: { width: number; data: Uint8Array | Uint8ClampedArray }, index: number): Uint8ClampedArray {
  const ox = (index % SHEET_COLUMNS) * SCENE_SIZE;
  const oy = Math.floor(index / SHEET_COLUMNS) * SCENE_SIZE;
  const out = new Uint8ClampedArray(SCENE_SIZE * SCENE_SIZE * 4);
  for (let y = 0; y < SCENE_SIZE; y++) {
    const start = ((oy + y) * sheet.width + ox) * 4;
    out.set(sheet.data.subarray(start, start + SCENE_SIZE * 4), y * SCENE_SIZE * 4);
  }
  return out;
}
