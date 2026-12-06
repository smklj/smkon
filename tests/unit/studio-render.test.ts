/**
 * Motor de render do Content Studio (M1): regras puras e imagem dourada da referência.
 * O mesmo compositor em WebGL2 é comparado com esta referência em tests/gpu/run.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { OFFICIAL_SMKON_PRESETS } from "../../src/lib/media/smart-banner-engine.ts";
import { OFFICIAL_POST_PRESETS } from "../../src/lib/content/smart-post-generator.ts";
import { bannerConfigToScene } from "../../src/lib/scene/templates/smkon-banner.ts";
import { postPackageToScene } from "../../src/lib/scene/templates/smkon-post.ts";
import { renderPageSvg } from "../../src/lib/scene/render.ts";
import { parseStudioDocument } from "../../src/lib/studio/document/schema.ts";
import { migrateSceneToStudio, serializeStudioDocument } from "../../src/lib/studio/document/migrate.ts";
import { BLEND_MODES, type StudioDocument, type StudioLayer } from "../../src/lib/studio/document/types.ts";
import {
  apply,
  compose,
  containsRect,
  hitTest,
  invert,
  rotate,
  transformRect,
  translate,
  unitQuadToClip,
  type Affine,
} from "../../src/lib/studio/render/affine.ts";
import {
  decodeToWorking,
  encodeFromWorking,
  LINEAR_P3_TO_SRGB,
  LINEAR_SRGB_TO_P3,
  linearToSrgb,
  mulMat3,
  parseHexColor,
  srgbToLinear,
  toUnorm8,
} from "../../src/lib/studio/render/color.ts";
import { BLEND_MODE_INDEX, BLEND_MODE_LABEL, blendColor, compositePixel, lum, sat } from "../../src/lib/studio/render/blend.ts";
import {
  alignRegionToPixelGrid,
  buildRenderPlan,
  layerTransform,
  neededLocalRegion,
  planLayers,
  rasterScaleBucket,
  type RenderLayerItem,
} from "../../src/lib/studio/render/plan.ts";
import { groupDepth, planToFrame, textureKey, unchangedPrefix } from "../../src/lib/studio/render/frame.ts";
import { estimateExportMemory, MAX_EXPORT_EDGE, planTiles, resolveExportSize } from "../../src/lib/studio/render/tiles.ts";
import { buildStressDocument, STRESS_MAX_LAYERS, STRESS_MIN_LAYERS } from "../../src/lib/studio/render/stress.ts";
import { compareRgba, compositeReference } from "../../src/lib/studio/render/reference.ts";
import { layerSvg, singleLayerScene } from "../../src/lib/studio/render/rasterize.ts";
import { BLEND_FUNCTIONS, LAYER_FRAGMENT, PRESENT_FRAGMENT } from "../../src/lib/studio/render/shaders.ts";
import { assembleSheet, GOLDEN_TEXTURES, goldenScenes, sceneFromSheet } from "../golden/studio/scenes.ts";
import { decodePng, encodePng } from "../helpers/png.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const closePoint = (p: { x: number; y: number }, x: number, y: number, eps = 1e-9) => {
  close(p.x, x, eps);
  close(p.y, y, eps);
};

// ---- matriz afim ------------------------------------------------------------------------

test("afim: composição em ordem de aplicação, inversa e rotação exata em múltiplos de 90°", () => {
  const m = compose(rotate(30, 10, 20), translate(5, -7));
  const back = apply(invert(m), apply(m, { x: 3.5, y: -8 }));
  closePoint(back, 3.5, -8, 1e-9);
  assert.deepEqual([...rotate(90)], [0, 1, -1, 0, 0, 0]);
  assert.deepEqual([...rotate(180)], [-1, 0, -0, -1, 0, 0]);
  // Horário na tela (y para baixo): (1, 0) vai para (0, 1).
  closePoint(apply(rotate(90), { x: 1, y: 0 }), 0, 1);
  // O centro de giro fica parado.
  closePoint(apply(rotate(37, 40, 60), { x: 40, y: 60 }), 40, 60, 1e-9);
  assert.throws(() => invert([0, 0, 0, 0, 1, 1]), RangeError);
});

test("afim: caixa de retângulo girado, teste de clique e quadrilátero no espaço de recorte", () => {
  const box = transformRect(rotate(90, 50, 50), { x: 0, y: 40, width: 100, height: 20 });
  close(box.x, 40);
  close(box.y, 0);
  close(box.width, 20);
  close(box.height, 100);
  const m: Affine = compose(rotate(45, 10, 10), translate(100, 100));
  assert.equal(hitTest(m, { x: 0, y: 0, width: 20, height: 20 }, apply(m, { x: 10, y: 10 })), true);
  assert.equal(hitTest(m, { x: 0, y: 0, width: 20, height: 20 }, { x: 100, y: 100 }), false);

  const view = { x: 0, y: 0, width: 200, height: 100 };
  const toClip = (mat: Float32Array, u: number, v: number) => ({ x: mat[0] * u + mat[3] * v + mat[6], y: mat[1] * u + mat[4] * v + mat[7] });
  // Tela: topo-esquerda do documento em (-1, +1).
  const screen = unitQuadToClip({ x: 0, y: 0, width: 200, height: 100 }, [1, 0, 0, 1, 0, 0], view, true);
  closePoint(toClip(screen, 0, 0), -1, 1, 1e-6);
  closePoint(toClip(screen, 1, 1), 1, -1, 1e-6);
  // Buffer: topo vira a linha 0 (y = -1).
  const fbo = unitQuadToClip({ x: 50, y: 25, width: 100, height: 50 }, [1, 0, 0, 1, 0, 0], view, false);
  closePoint(toClip(fbo, 0, 0), -0.5, -0.5, 1e-6);
  closePoint(toClip(fbo, 1, 1), 0.5, 0.5, 1e-6);
});

// ---- cor -------------------------------------------------------------------------------

test("cor: curva sRGB ida e volta nos 256 níveis e valores conhecidos", () => {
  for (let i = 0; i < 256; i++) assert.equal(toUnorm8(linearToSrgb(srgbToLinear(i / 255))), i);
  close(srgbToLinear(0.5), 0.214041140482232, 1e-12);
  close(linearToSrgb(0.18), 0.461356129, 1e-6);
  assert.equal(linearToSrgb(-0.1), 0);
  assert.deepEqual(parseHexColor("#fff"), [1, 1, 1]);
  assert.throws(() => parseHexColor("vermelho"), RangeError);
});

test("cor: matrizes sRGB ↔ Display P3 são inversas e o vermelho sRGB cai no ponto conhecido do P3", () => {
  for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.2, 0.5, 0.9]] as Array<[number, number, number]>) {
    const round = mulMat3(LINEAR_P3_TO_SRGB, mulMat3(LINEAR_SRGB_TO_P3, v));
    for (let c = 0; c < 3; c++) close(round[c], v[c], 2e-6);
  }
  const red = encodeFromWorking([1, 0, 0], "srgb", "display-p3");
  // color(srgb 1 0 0) = color(display-p3 0.9175 0.2003 0.1386) (CSS Color 4).
  close(red[0], 0.9175, 5e-4);
  close(red[1], 0.2003, 5e-4);
  close(red[2], 0.1386, 5e-4);
  // Branco e preto não mudam em nenhuma combinação.
  for (const working of ["srgb", "linear"] as const) {
    for (const output of ["srgb", "display-p3"] as const) {
      const white = encodeFromWorking(decodeToWorking([1, 1, 1], working), working, output);
      for (const c of white) close(c, 1, 1e-5);
    }
  }
});

// ---- mesclagem -------------------------------------------------------------------------

test("mesclagem: fórmulas da W3C nos modos separáveis", () => {
  const b = (mode: (typeof BLEND_MODES)[number], cb: number, cs: number) => blendColor(mode, [cb, cb, cb], [cs, cs, cs])[0];
  close(b("multiply", 0.5, 0.5), 0.25);
  close(b("screen", 0.5, 0.5), 0.75);
  close(b("overlay", 0.25, 0.5), 0.25); // fundo escuro: multiplica por 2·fonte
  close(b("overlay", 0.75, 0.5), 0.75);
  close(b("hard-light", 0.5, 0.25), 0.25);
  close(b("darken", 0.3, 0.6), 0.3);
  close(b("lighten", 0.3, 0.6), 0.6);
  close(b("color-dodge", 0, 1), 0);
  close(b("color-dodge", 0.5, 1), 1);
  close(b("color-dodge", 0.25, 0.5), 0.5);
  close(b("color-burn", 1, 0), 1);
  close(b("color-burn", 0.5, 0), 0);
  close(b("color-burn", 0.75, 0.5), 0.5);
  close(b("soft-light", 0.25, 0.25), 0.25 - 0.5 * 0.25 * 0.75);
  close(b("soft-light", 0.16, 0.75), 0.16 + 0.5 * (((16 * 0.16 - 12) * 0.16 + 4) * 0.16 - 0.16));
  close(b("soft-light", 0.64, 0.75), 0.64 + 0.5 * (0.8 - 0.64));
  close(b("difference", 0.2, 0.7), 0.5);
  close(b("exclusion", 0.5, 0.5), 0.5);
});

test("mesclagem: modos não separáveis preservam luminância/saturação como a especificação manda", () => {
  const cb: [number, number, number] = [0.8, 0.3, 0.2];
  const cs: [number, number, number] = [0.1, 0.4, 0.9];
  close(lum(blendColor("luminosity", cb, cs)), lum(cs), 1e-9);
  close(lum(blendColor("color", cb, cs)), lum(cb), 1e-9);
  close(lum(blendColor("hue", cb, cs)), lum(cb), 1e-9);
  close(sat(blendColor("saturation", cb, cs)), sat(cs), 1e-9);
  // Cinza não tem matiz: "hue" com fonte cinza vira cinza com a luminância do fundo.
  const grey = blendColor("hue", cb, [0.5, 0.5, 0.5]);
  close(sat(grey), 0);
  close(grey[0], lum(cb));
});

test("mesclagem: composição pré-multiplicada (fundo transparente, opacidade, Normal = source-over)", () => {
  // Fundo vazio: qualquer modo devolve a fonte (só a opacidade conta).
  for (const mode of BLEND_MODES) {
    const out = compositePixel(mode, [0, 0, 0, 0], [0.3, 0.2, 0.1, 0.5], 0.5);
    [0.15, 0.1, 0.05, 0.25].forEach((v, i) => close(out[i], v, 1e-12));
  }
  // Normal sobre opaco: co = cs + cb·(1 − αs).
  const normal = compositePixel("normal", [0.2, 0.4, 0.6, 1], [0.5, 0, 0, 0.5]);
  [0.6, 0.2, 0.3, 1].forEach((v, i) => close(normal[i], v, 1e-12));
  // Multiplicação opaca sobre opaco = produto.
  const mul = compositePixel("multiply", [0.5, 0.5, 0.5, 1], [0.5, 1, 0, 1]);
  [0.25, 0.5, 0, 1].forEach((v, i) => close(mul[i], v, 1e-12));
  // Fonte transparente não muda nada.
  assert.deepEqual(compositePixel("difference", [0.1, 0.2, 0.3, 0.4], [0, 0, 0, 0]), [0.1, 0.2, 0.3, 0.4]);
});

test("mesclagem: índices do shader cobrem os 16 modos, sem repetição, e o GLSL espelha a referência", () => {
  const indices = BLEND_MODES.map((mode) => BLEND_MODE_INDEX[mode]);
  assert.deepEqual([...indices].sort((a, b) => a - b), [...Array(16).keys()]);
  for (const mode of BLEND_MODES) assert.ok(BLEND_MODE_LABEL[mode], `rótulo de ${mode}`);
  for (const fn of ["bSoftLight", "clipColor", "setSat", "composite"]) assert.ok(BLEND_FUNCTIONS.includes(fn));
  assert.ok(LAYER_FRAGMENT.startsWith("#version 300 es"));
  assert.ok(PRESENT_FRAGMENT.includes("SRGB_TO_P3"));
});

// ---- plano de render -------------------------------------------------------------------

function officialDocs(): Array<[string, StudioDocument]> {
  const docs: Array<[string, StudioDocument]> = [];
  for (const [name, preset] of Object.entries(OFFICIAL_SMKON_PRESETS)) docs.push([`banner ${name}`, migrateSceneToStudio(bannerConfigToScene(preset))]);
  for (const [name, post] of Object.entries(OFFICIAL_POST_PRESETS)) docs.push([`post ${name}`, migrateSceneToStudio(postPackageToScene(post))]);
  return docs;
}

test("plano: todos os templates oficiais viram plano com todas as camadas visíveis e sem avisos", () => {
  for (const [name, doc] of officialDocs()) {
    const plan = buildRenderPlan(doc);
    const visible = doc.pages[0].nodes.filter((node) => !node.hidden).length;
    assert.equal(plan.layerCount, visible, name);
    assert.equal(plan.warnings.length, 0, name);
    for (const item of planLayers(plan.items)) {
      assert.ok(item.bounds.width > 0 && item.bounds.height > 0, `${name}/${item.id}`);
      assert.match(item.contentKey, /^(text|rect|image|brand):[0-9a-f]{8}:/);
    }
  }
});

function grouped(extra: Record<string, unknown> = {}): StudioDocument {
  return parseStudioDocument({
    schema: 2,
    kind: "image",
    width: 1080,
    height: 1080,
    pages: [
      {
        id: "p1",
        nodes: [
          { id: "bg", type: "brand", element: "smk-backdrop", x: 0, y: 0, props: { variant: "post" } },
          {
            type: "group",
            id: "neutro",
            children: [
              { id: "selo", type: "rect", x: 60, y: 160, width: 200, height: 60, fill: "#111111", fitText: { layerId: "preco", charWidth: 20, padding: 16, minWidth: 120 } },
              { id: "preco", type: "text", text: "R$ 10", font: "badge", size: 32, color: "#FFFFFF", x: 80, y: 200 },
            ],
          },
          {
            type: "group",
            id: "isolado",
            opacity: 0.5,
            children: [{ id: "caixa", type: "rect", x: 300, y: 300, width: 100, height: 80, fill: "#2563FF", rotation: 30, blendMode: "screen" }],
          },
          { id: "escondido", type: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#FFFFFF", hidden: true },
          { id: "titulo", type: "text", text: "Olá", font: "display", size: 48, color: "#FFFFFF", x: 80, y: 400, ...extra },
        ],
      },
    ],
  });
}

test("plano: grupo neutro é achatado, grupo com opacidade fica isolado, oculto sai", () => {
  const plan = buildRenderPlan(grouped());
  assert.deepEqual(plan.items.map((item) => `${item.kind}:${item.id}`), ["layer:bg", "layer:selo", "layer:preco", "group:isolado", "layer:titulo"]);
  assert.equal(plan.isolatedGroups, 1);
  assert.equal(plan.layerCount, 5);
  const group = plan.items[3];
  assert.ok(group.kind === "group" && group.opacity === 0.5 && group.items[0].blend === "screen");
  assert.equal(groupDepth(plan.items), 1);
});

test("plano: chave do desenho ignora pose e muda com o conteúdo (inclusive o texto ligado por fitText)", () => {
  const base = buildRenderPlan(grouped());
  const keyOf = (doc: StudioDocument, id: string) => planLayers(buildRenderPlan(doc).items).find((item) => item.id === id)!.contentKey;
  const moved = grouped({ x: 500, y: 20, rotation: 45, opacity: 0.3, blendMode: "multiply" });
  assert.equal(keyOf(moved, "titulo"), keyOf(grouped(), "titulo"));
  assert.notEqual(keyOf(grouped({ text: "Tchau" }), "titulo"), keyOf(grouped(), "titulo"));
  // O selo acompanha o preço: preço mais longo → selo mais largo → chave nova.
  const longer = structuredClone(grouped()) as unknown as { pages: Array<{ nodes: Array<{ children?: Array<Record<string, unknown>> }> }> };
  longer.pages[0].nodes[1].children![1].text = "R$ 1.234,56";
  assert.notEqual(keyOf(parseStudioDocument(longer), "selo"), planLayers(base.items).find((i) => i.id === "selo")!.contentKey);
  assert.equal(keyOf(parseStudioDocument(longer), "preco") === planLayers(base.items).find((i) => i.id === "preco")!.contentKey, false);
});

test("plano: memo reaproveita chave e caixa por objeto de camada, exceto forma com fitText", () => {
  const doc = grouped();
  const memo = new WeakMap<StudioLayer, { contentKey: string; bounds: { x: number; y: number; width: number; height: number } }>();
  buildRenderPlan(doc, 0, { memo });
  const layers = planLayers(buildRenderPlan(doc, 0, { memo }).items);
  const titulo = layers.find((item) => item.id === "titulo")!;
  assert.ok(memo.has(titulo.layer));
  assert.equal(memo.has(layers.find((item) => item.id === "selo")!.layer), false);
});

test("plano: giro no mesmo ponto do SVG (centro da forma, âncora do texto) e janela de tempo do vídeo", () => {
  const page = { id: "p", layers: [] };
  const rect = { id: "r", type: "rect", x: 100, y: 50, width: 40, height: 20, rotation: 90 } as StudioLayer;
  const t = layerTransform(rect, page);
  closePoint(apply(t, { x: 20, y: 10 }), 120, 60, 1e-9); // centro parado no lugar
  const text = { id: "t", type: "text", text: "a", font: "body", size: 10, color: "#fff", x: 30, y: 40, rotation: 90 } as StudioLayer;
  closePoint(apply(layerTransform(text, page), { x: 0, y: 0 }), 30, 40, 1e-9);
  const svg = renderPageSvg({ schema: 1, kind: "image", width: 200, height: 200, pages: [{ id: "p", layers: [rect as never] }] });
  assert.match(svg, /rotate\(90 120 60\)/);

  const video = parseStudioDocument({
    schema: 2,
    kind: "video",
    width: 720,
    height: 1280,
    pages: [{ id: "p", nodes: [{ id: "legenda", type: "text", text: "Oi", font: "body", size: 40, color: "#FFFFFF", x: 10, y: 100, time: { start: 1, end: 2 } }] }],
    video: { duration: 3, clips: [] },
  });
  assert.equal(buildRenderPlan(video, 0, { time: 0.5 }).layerCount, 0);
  assert.equal(buildRenderPlan(video, 0, { time: 1.5 }).layerCount, 1);
});

test("plano: máscara e ajustes geram aviso honesto (ainda não aplicados pelo motor)", () => {
  const doc = grouped({ mask: { assetId: "33333333-3333-4333-8333-333333333333" }, adjustments: [{ id: "a1", type: "exposure", value: 1, enabled: true }] });
  const warnings = buildRenderPlan(doc).warnings;
  assert.equal(warnings.length, 2);
  assert.match(warnings.join(" "), /Marco 3/);
  assert.match(warnings.join(" "), /Marco 6/);
  const off = grouped({ mask: { assetId: "33333333-3333-4333-8333-333333333333", disabled: true }, adjustments: [{ id: "a1", type: "exposure", value: 1, enabled: false }] });
  assert.equal(buildRenderPlan(off).warnings.length, 0);
});

test("plano: região necessária, alinhamento à grade de pixels e degraus de densidade", () => {
  const item = planLayers(buildRenderPlan(grouped()).items).find((layer) => layer.id === "titulo") as RenderLayerItem;
  const full = neededLocalRegion(item, { x: 0, y: 0, width: 1080, height: 1080 })!;
  assert.ok(containsRect(item.bounds, full) || containsRect(full, item.bounds));
  assert.equal(neededLocalRegion(item, { x: 2000, y: 2000, width: 10, height: 10 }), null);

  const aligned = alignRegionToPixelGrid({ x: -3.3, y: -40.7, width: 50.2, height: 60.1 }, [1, 0, 0, 1, 80.25, 400], { x: 0, y: 0, width: 1080, height: 1080 }, 2);
  for (const v of [(80.25 + aligned.x) * 2, (400 + aligned.y) * 2, aligned.width * 2, aligned.height * 2]) close(v, Math.round(v), 1e-9);
  assert.ok(containsRect(aligned, { x: -3.3, y: -40.7, width: 50.2, height: 60.1 }));
  // Camada girada não é alinhada (reamostragem inevitável).
  const rotated = rotate(10);
  assert.deepEqual(alignRegionToPixelGrid({ x: 0, y: 0, width: 5, height: 5 }, rotated, { x: 0, y: 0, width: 10, height: 10 }, 1), { x: 0, y: 0, width: 5, height: 5 });

  let previous = 0;
  for (const ppu of [0.05, 0.3, 0.5, 0.71, 1, 1.2, 2, 3, 7.9, 30]) {
    const bucket = rasterScaleBucket(ppu);
    assert.ok(bucket >= Math.min(16, ppu) - 1e-9, `${bucket} ≥ ${ppu}`);
    assert.ok(bucket >= previous);
    previous = bucket;
  }
  assert.equal(rasterScaleBucket(1), 1);
  assert.equal(rasterScaleBucket(1.2), Math.SQRT2);
});

test("quadro: plano → quadro descarta camada sem textura e grupo vazio", () => {
  const plan = buildRenderPlan(grouped());
  const frame = planToFrame(plan.items, (contentKey, id) => (id === "caixa" ? null : textureKey(contentKey, 1)));
  assert.deepEqual(frame.map((item) => item.id), ["bg", "selo", "preco", "titulo"]);
  assert.match(textureKey("text:abc:1", 0.70710678), /@0\.7071$/);
  assert.equal(unchangedPrefix(["a", "b", "c"], ["a", "b", "x", "c"]), 2);
  assert.equal(unchangedPrefix([], ["a"]), 0);
  assert.equal(unchangedPrefix(["a"], ["a"]), 1);
});

// ---- exportação em blocos ---------------------------------------------------------------

test("blocos: 8K no lado maior, cobertura exata sem sobreposição e memória estimada", () => {
  const size = resolveExportSize(1080, 1350, { mode: "long-edge", pixels: 99999 });
  assert.equal(Math.max(size.width, size.height), MAX_EXPORT_EDGE);
  assert.deepEqual([size.width, size.height], [6554, 8192]);
  assert.throws(() => resolveExportSize(1080, 1080, { mode: "scale", scale: 0 }), RangeError);

  const tiles = planTiles(size, 2048);
  assert.equal(tiles.length, 4 * 4);
  let area = 0;
  for (const tile of tiles) {
    area += tile.px.width * tile.px.height;
    assert.ok(tile.px.width <= 2048 && tile.px.height <= 2048);
    close(tile.doc.x * size.scaleX, tile.px.x, 1e-6);
    close((tile.doc.y + tile.doc.height) * size.scaleY, tile.px.y + tile.px.height, 1e-6);
  }
  assert.equal(area, size.width * size.height);
  const last = tiles.at(-1)!;
  assert.equal(last.px.x + last.px.width, size.width);
  assert.equal(last.px.y + last.px.height, size.height);

  const memory = estimateExportMemory(size, 2048, 1, true);
  assert.equal(memory.cpuBytes, 6554 * 8192 * 4);
  assert.equal(memory.gpuBytes, 2048 * 2048 * 8 * 3 + 2048 * 2048 * 4);
});

// ---- cena de carga ---------------------------------------------------------------------

test("carga: documento válido, determinístico, com os 16 modos e grupos isolados", () => {
  const doc = buildStressDocument(50);
  assert.equal(serializeStudioDocument(doc), serializeStudioDocument(buildStressDocument(50)));
  const plan = buildRenderPlan(doc);
  assert.equal(plan.layerCount, 50);
  assert.ok(plan.isolatedGroups >= 3);
  const modes = new Set(planLayers(plan.items).map((item) => item.blend));
  assert.equal(modes.size, 16);
  assert.equal(buildRenderPlan(buildStressDocument(999)).layerCount, STRESS_MAX_LAYERS);
  assert.equal(buildRenderPlan(buildStressDocument(1)).layerCount, STRESS_MIN_LAYERS);
});

// ---- rasterização (parte pura) ---------------------------------------------------------

test("rasterização: só a camada pedida aparece, na pose neutra, no recorte pedido", () => {
  const doc = grouped({ rotation: 15, opacity: 0.4, blendMode: "multiply" });
  const scene = singleLayerScene(doc, 0, "titulo");
  const layers = scene.pages[0].layers;
  const target = layers.find((layer) => layer.id === "titulo")!;
  assert.equal(target.hidden, undefined);
  assert.deepEqual([target.x, target.y, target.rotation, target.opacity], [0, 0, undefined, undefined]);
  assert.ok(!("blendMode" in target));
  assert.ok(layers.filter((layer) => layer.id !== "titulo").every((layer) => layer.hidden));
  const svg = layerSvg(doc, 0, "titulo", { x: -5, y: -50, width: 120, height: 70 }, 240, 140, () => undefined);
  assert.match(svg, /^<svg[^>]* viewBox="-5 -50 120 70" width="240" height="140" preserveAspectRatio="none">/);
  assert.match(svg, />Olá<\/text>/);
  assert.doesNotMatch(svg, /R\$ 10/);
  assert.throws(() => singleLayerScene(doc, 0, "nao-existe"), RangeError);
});

test("renderizador SVG: sem viewBox/pixelSize a saída é a mesma de antes", () => {
  const doc = bannerConfigToScene(OFFICIAL_SMKON_PRESETS["top-perifericos"]);
  const svg = renderPageSvg(doc);
  assert.ok(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}" width="${doc.width}" height="${doc.height}">`));
});

// ---- imagem dourada --------------------------------------------------------------------

test("dourada: referência em CPU reproduz exatamente a folha gravada (37 cenas)", () => {
  const sheet = decodePng(readFileSync(new URL("../golden/studio/studio-compositor.png", import.meta.url)));
  const scenes = goldenScenes();
  assert.equal(scenes.length, 37);
  scenes.forEach((scene, index) => {
    const actual = compositeReference(scene.spec, GOLDEN_TEXTURES);
    const result = compareRgba(actual, sceneFromSheet(sheet, index), 0);
    assert.equal(result.over, 0, `${scene.name}: ${result.over} pixels diferentes (máx. ${result.maxDiff})`);
  });
});

test("dourada: a comparação acusa modo trocado e o PNG mínimo faz ida e volta", () => {
  const scenes = goldenScenes();
  const multiply = compositeReference(scenes.find((s) => s.name === "srgb/multiply")!.spec, GOLDEN_TEXTURES);
  const screen = compositeReference(scenes.find((s) => s.name === "srgb/screen")!.spec, GOLDEN_TEXTURES);
  assert.ok(compareRgba(multiply, screen, 3).over > 100);
  const sheet = assembleSheet([multiply, screen]);
  const back = decodePng(encodePng(sheet.width, sheet.height, sheet.data));
  assert.deepEqual(back.data, sheet.data);
});
