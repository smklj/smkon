import { test } from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/lib/http/errors.ts";
import { OFFICIAL_SMKON_PRESETS } from "../../src/lib/media/smart-banner-engine.ts";
import { OFFICIAL_POST_PRESETS } from "../../src/lib/content/smart-post-generator.ts";
import { bannerConfigToScene } from "../../src/lib/scene/templates/smkon-banner.ts";
import { postPackageToScene } from "../../src/lib/scene/templates/smkon-post.ts";
import { reelsToScene, REELS_DEFAULTS } from "../../src/lib/scene/templates/smkon-reels.ts";
import type { SceneDocument } from "../../src/lib/scene/types.ts";
import { flattenLayers, parseStudioDocument, STUDIO_LIMITS } from "../../src/lib/studio/document/schema.ts";
import {
  migrateSceneToStudio,
  openStudioDocument,
  parseStudioJson,
  projectStudioToScene,
  serializeStudioDocument,
} from "../../src/lib/studio/document/migrate.ts";
import type { StudioDocument, StudioGroup } from "../../src/lib/studio/document/types.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const MASK = "33333333-3333-4333-8333-333333333333";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;
const loose = (doc: StudioDocument): Loose => structuredClone(doc) as unknown as Loose;

/** Todos os documentos v1 reais que o produto gera hoje. */
function realV1Docs(): Array<[string, SceneDocument]> {
  const docs: Array<[string, SceneDocument]> = [];
  for (const [name, preset] of Object.entries(OFFICIAL_SMKON_PRESETS)) docs.push([`banner ${name}`, bannerConfigToScene(preset)]);
  for (const [name, post] of Object.entries(OFFICIAL_POST_PRESETS)) docs.push([`post ${name}`, postPackageToScene(post)]);
  docs.push(["reels", reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 6 }, { assetId: B, duration: 4.5 }], "Olha esse fone incrível")]);
  return docs;
}

function grouped(): StudioDocument {
  return parseStudioDocument({
    schema: 2,
    kind: "image",
    width: 1080,
    height: 1080,
    pages: [
      {
        id: "p1",
        nodes: [
          { id: "bg", type: "brand", element: "smk-backdrop", x: 0, y: 0, locked: "brand", props: { variant: "post" } },
          {
            type: "group",
            id: "oferta",
            name: "Oferta",
            children: [
              { id: "selo", type: "rect", x: 60, y: 160, width: 200, height: 60, fill: "#111111", fitText: { layerId: "preco", charWidth: 20, padding: 16, minWidth: 120 } },
              { type: "group", id: "textos", children: [{ id: "preco", type: "text", text: "R$ 10", font: "badge", size: 32, color: "#FFFFFF", x: 80, y: 200 }] },
            ],
          },
          { id: "titulo", type: "text", text: "Olá", font: "display", size: 48, color: "#FFFFFF", x: 80, y: 400 },
        ],
      },
    ],
  });
}

test("migração v1 → v2 → v1 é sem perda em todos os templates oficiais", () => {
  const docs = realV1Docs();
  assert.ok(docs.length >= 3);
  for (const [name, v1] of docs) {
    const v2 = migrateSceneToStudio(v1);
    assert.equal(v2.schema, 2, name);
    assert.equal(v2.pages.length, v1.pages.length, name);
    assert.deepEqual(flattenLayers(v2.pages[0].nodes), v1.pages[0].layers, name);
    const back = projectStudioToScene(v2);
    assert.ok(back.ok, `${name}: ${back.ok ? "" : back.issues.join("; ")}`);
    assert.deepEqual(back.doc, v1, name);
  }
});

test("abrir: aceita v1 e v2, recusa outra versão e JSON quebrado", () => {
  const [, v1] = realV1Docs()[0];
  const fromV1 = openStudioDocument(structuredClone(v1));
  assert.equal(fromV1.schema, 2);
  assert.deepEqual(openStudioDocument(loose(fromV1)), fromV1);
  assert.throws(() => openStudioDocument({ ...loose(fromV1), schema: 3 }), /versão 3 não suportada/);
  assert.throws(() => openStudioDocument([]), ValidationError);
  assert.throws(() => parseStudioJson("{ quebrado"), /não é um JSON válido/);
  assert.deepEqual(parseStudioJson(JSON.stringify(v1)), fromV1);
});

test("serialização canônica: estável, idempotente e reabre igual", () => {
  const doc = grouped();
  const text = serializeStudioDocument(doc);
  assert.equal(serializeStudioDocument(parseStudioJson(text)), text);
  // Mesma informação com chaves em outra ordem e valores neutros → mesma string.
  const shuffled = loose(doc);
  const title = shuffled.pages[0].nodes[2];
  shuffled.pages[0].nodes[2] = { color: title.color, y: title.y, x: title.x, text: title.text, font: title.font, size: title.size, type: "text", id: title.id, blendMode: "normal", adjustments: [] };
  assert.equal(serializeStudioDocument(shuffled as StudioDocument), text);
});

test("grupos: aninhados, ids únicos na página inteira, sem vazio e com profundidade limitada", () => {
  const doc = grouped();
  assert.deepEqual(flattenLayers(doc.pages[0].nodes).map((layer) => layer.id), ["bg", "selo", "preco", "titulo"]);

  const dup = loose(doc);
  dup.pages[0].nodes[1].id = "titulo";
  assert.throws(() => parseStudioDocument(dup), /id repetido "titulo"/);

  const dupLayer = loose(doc);
  dupLayer.pages[0].nodes[1].children[1].children[0].id = "bg";
  assert.throws(() => parseStudioDocument(dupLayer), /id repetido "bg"/);

  const empty = loose(doc);
  empty.pages[0].nodes[1].children = [];
  assert.throws(() => parseStudioDocument(empty), /ao menos um item/);

  let deep: Loose = { id: "t", type: "text", text: "a", font: "body", size: 10, color: "#FFFFFF", x: 0, y: 0 };
  for (let i = 0; i < STUDIO_LIMITS.maxGroupDepth + 1; i += 1) deep = { type: "group", id: `g${i}`, children: [deep] };
  assert.throws(() => parseStudioDocument({ ...loose(doc), pages: [{ id: "p1", nodes: [deep] }] }), /além de 4 níveis/);

  // Regras do v1 continuam valendo dentro de grupos (fitText aponta para texto existente).
  const orphan = loose(doc);
  orphan.pages[0].nodes[1].children[0].fitText.layerId = "nao-existe";
  assert.throws(() => parseStudioDocument(orphan), /texto inexistente.*ordem de pintura/);

  const unknown = loose(doc);
  unknown.pages[0].nodes[1].extra = 1;
  assert.throws(() => parseStudioDocument(unknown), /campo desconhecido "extra"/);
});

test("campos não destrutivos: mesclagem, ajustes e máscara são validados", () => {
  const doc = loose(grouped());
  const title = doc.pages[0].nodes[2];
  title.blendMode = "screen";
  title.adjustments = [
    { id: "exp", type: "exposure", value: 0.333, enabled: true },
    { id: "sat", type: "saturation", value: -40, enabled: false },
  ];
  title.mask = { assetId: MASK, inverted: true, disabled: false };
  const parsed = parseStudioDocument(doc);
  const out = parsed.pages[0].nodes[2] as Loose;
  assert.equal(out.blendMode, "screen");
  assert.equal(out.adjustments[0].value, 0.33);
  assert.deepEqual(out.mask, { assetId: MASK, inverted: true });

  const cases: Array<[(d: Loose) => void, RegExp]> = [
    [(d) => (d.pages[0].nodes[2].blendMode = "add"), /modo de mesclagem desconhecido/],
    [(d) => (d.pages[0].nodes[2].adjustments = [{ id: "x", type: "exposure", value: 9, enabled: true }]), /fora do intervalo -5..5/],
    [(d) => (d.pages[0].nodes[2].adjustments = [{ id: "x", type: "curvas", value: 1, enabled: true }]), /ajuste desconhecido/],
    [(d) => (d.pages[0].nodes[2].adjustments = [{ id: "x", type: "blur", value: 1, enabled: true }, { id: "x", type: "blur", value: 2, enabled: true }]), /ajuste repetido/],
    [(d) => (d.pages[0].nodes[2].mask = { assetId: "nao-uuid" }), /máscara da biblioteca inválida/],
    [(d) => (d.pages[0].nodes[1].opacity = 2), /0..1/],
  ];
  for (const [mutate, message] of cases) {
    const bad = loose(grouped());
    mutate(bad);
    assert.throws(() => parseStudioDocument(bad), message);
  }
});

test("projeção v2 → v1: grupo neutro some, grupo oculto oculta filhos", () => {
  const doc = loose(grouped());
  doc.pages[0].nodes[1].hidden = true;
  doc.pages[0].nodes[2].adjustments = [{ id: "sat", type: "saturation", value: 10, enabled: false }];
  doc.pages[0].nodes[2].mask = { assetId: MASK, disabled: true };
  const result = projectStudioToScene(doc);
  assert.ok(result.ok);
  const layers = result.doc.pages[0].layers;
  assert.deepEqual(layers.map((layer) => [layer.id, layer.hidden === true]), [["bg", false], ["selo", true], ["preco", true], ["titulo", false]]);
  assert.equal("adjustments" in layers[3], false);
  assert.equal("mask" in layers[3], false);
});

test("projeção v2 → v1 recusa o que mudaria pixels e lista cada motivo", () => {
  const doc = loose(grouped());
  const group = doc.pages[0].nodes[1] as StudioGroup;
  group.opacity = 0.5;
  group.blendMode = "multiply";
  doc.pages[0].nodes[2].blendMode = "overlay";
  doc.pages[0].nodes[2].adjustments = [{ id: "c", type: "contrast", value: 20, enabled: true }];
  doc.pages[0].nodes[0].mask = { assetId: MASK };
  const result = projectStudioToScene(doc);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.issues.length, 5);
  assert.match(result.issues.join("\n"), /grupo "oferta": opacidade/);
  assert.match(result.issues.join("\n"), /grupo "oferta": mesclagem "multiply"/);
  assert.match(result.issues.join("\n"), /camada "titulo": mesclagem "overlay"/);
  assert.match(result.issues.join("\n"), /camada "titulo": 1 ajuste/);
  assert.match(result.issues.join("\n"), /camada "bg": máscara ativa/);
});

test("vídeo: linha do tempo e janelas de tempo do v1 continuam validadas na v2", () => {
  const [, reels] = realV1Docs().at(-1)!;
  const v2 = loose(migrateSceneToStudio(reels));
  v2.video.clips[1].start = 1;
  assert.throws(() => parseStudioDocument(v2), /se sobrepõem/);
  const image = loose(grouped());
  image.pages[0].nodes[2].time = { start: 0, end: 1 };
  assert.throws(() => parseStudioDocument(image), /janela de tempo só existe em vídeo/);
});

test("limite de 256 KB vale para o documento v2", () => {
  const doc = loose(grouped());
  const layers: Loose[] = [];
  const adjustments = Array.from({ length: STUDIO_LIMITS.maxAdjustments }, (_, n) => ({ id: `a${n}`, type: "blur", value: 1, enabled: true }));
  for (let i = 0; i < 120; i += 1) {
    layers.push({ id: `t${i}`, type: "text", text: "x".repeat(1000), font: "body", size: 10, color: "#FFFFFF", x: 0, y: 0, adjustments });
  }
  doc.pages[0].nodes = layers;
  // Sem os ajustes o mesmo documento cabe (a parte v1 passa); com eles passa de 256 KB.
  assert.doesNotThrow(() => parseStudioDocument({ ...doc, pages: [{ id: "p1", nodes: layers.map((layer) => ({ ...layer, adjustments: undefined })) }] }));
  assert.throws(() => parseStudioDocument(doc), /256 KB/);
});
