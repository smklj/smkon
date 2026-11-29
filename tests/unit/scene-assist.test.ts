import { test } from "node:test";
import assert from "node:assert/strict";

import { assertBindingsMatch, type BindingData } from "../../src/lib/scene/bindings.ts";
import {
  ASSIST_ACTIONS,
  diffScenes,
  proposeAdjustment,
  safeAreaOf,
  verifyScene,
} from "../../src/lib/scene/assist/index.ts";
import { applyOperation } from "../../src/lib/scene/operations.ts";
import { parseSceneDocument } from "../../src/lib/scene/schema.ts";
import { offerTexts, offerToScene, OFFER_DEFAULTS, type OfferParams } from "../../src/lib/scene/templates/smkon-oferta.ts";
import type { SceneDocument, TextLayer } from "../../src/lib/scene/types.ts";

const P1 = "aaaaaaaa-0000-4000-8000-000000000001";
const PRICE = "bbbbbbbb-0000-4000-8000-000000000001";
const PRICE_NEW = "bbbbbbbb-0000-4000-8000-000000000002";
const RATING = "bbbbbbbb-0000-4000-8000-000000000003";

function data(): BindingData {
  return {
    products: { [P1]: { id: P1, name: "Fone Bluetooth X1", currency: "BRL" } },
    evidence: {
      [PRICE]: { id: PRICE, productId: P1, kind: "price", value: 1299.9, sourceUrl: "https://www.loja.com.br/x1", observedAt: "2026-11-20T02:30:00Z", reviewStatus: "verified" },
      [PRICE_NEW]: { id: PRICE_NEW, productId: P1, kind: "price", value: 1199, sourceUrl: "https://outra.com/x1", observedAt: "2026-11-23T15:00:00Z", reviewStatus: "verified" },
      [RATING]: { id: RATING, productId: P1, kind: "rating", value: 4.7, sourceUrl: "https://loja.com.br/x1#reviews", observedAt: "2026-11-20T12:00:00Z", reviewStatus: "verified" },
    },
  };
}

const params = (extra: Partial<OfferParams> = {}): OfferParams => ({
  ...OFFER_DEFAULTS,
  productId: P1,
  priceEvidenceId: PRICE,
  ratingEvidenceId: RATING,
  ...extra,
});
const offer = () => offerToScene(params(), offerTexts(params(), data()));

/** Peça simples 1:1: fundo, um título perto da borda e um selo que acompanha o título. */
function simple(): SceneDocument {
  return parseSceneDocument({
    schema: 1,
    kind: "image",
    width: 1080,
    height: 1080,
    pages: [
      {
        id: "p1",
        layers: [
          { id: "fundo", type: "rect", x: 0, y: 0, width: 1080, height: 1080, fill: "#0b0b0b" },
          { id: "selo", type: "rect", x: 10, y: 10, width: 200, height: 60, fill: "#ffffff", fitText: { layerId: "titulo", charWidth: 20, padding: 16, minWidth: 80 } },
          { id: "titulo", name: "Título", type: "text", x: 20, y: 50, text: "ACHADO", font: "display", size: 48, color: "#000000" },
          { id: "rodape", name: "Rodapé", type: "text", x: 540, y: 1070, text: "link na bio", font: "body", size: 30, color: "#ffffff", anchor: "middle" },
          { id: "trava", name: "Travado", type: "text", x: 0, y: 30, text: "fixo", font: "body", size: 30, color: "#ffffff", locked: "position" },
        ],
      },
    ],
  });
}

const boxes = {
  "p1/fundo": { x: 0, y: 0, width: 1080, height: 1080 },
  "p1/selo": { x: 10, y: 10, width: 200, height: 60 },
  "p1/titulo": { x: 20, y: 12, width: 180, height: 48 },
  "p1/rodape": { x: 460, y: 1044, width: 160, height: 34 },
  "p1/trava": { x: 0, y: 6, width: 60, height: 30 },
};

const NOW = new Date("2026-11-24T15:00:00Z");

test("catálogo de ações: título e descrição para cada uma", () => {
  for (const [id, action] of Object.entries(ASSIST_ACTIONS)) {
    assert.ok(action.title.length > 3, id);
    assert.ok(action.description.length > 20, id);
  }
});

test("área segura: 5% no feed; topo e base maiores no 9:16; escala pela largura", () => {
  assert.deepEqual(safeAreaOf({ width: 1080, height: 1080 }), { x: 54, y: 54, width: 972, height: 972 });
  assert.deepEqual(safeAreaOf({ width: 1080, height: 1920 }), { x: 60, y: 250, width: 960, height: 1250 });
  assert.deepEqual(safeAreaOf({ width: 720, height: 1280 }), { x: 40, y: 250 * (720 / 1080), width: 640, height: 1250 * (720 / 1080) });
  const odd = safeAreaOf({ width: 1000, height: 500 });
  assert.equal(odd.x, 50);
  assert.equal(odd.y, 25);
});

test("área segura: move texto e selo juntos, respeita travas e não toca no fundo", () => {
  const doc = simple();
  const proposal = proposeAdjustment(doc, { action: "safe-area", boxes }, { allowBrand: false, now: NOW });

  assert.equal(proposal.applicable, true);
  assert.ok(proposal.operations && proposal.operations.length === 3, "título, rodapé e selo");
  const byId = (id: string) => proposal.doc.pages[0].layers.find((layer) => layer.id === id)!;
  // Título: caixa em x=20,y=12 → dentro de 54: +34, +42.
  assert.deepEqual([byId("titulo").x, byId("titulo").y], [54, 92]);
  // Selo acompanha o título com o mesmo deslocamento.
  assert.deepEqual([byId("selo").x, byId("selo").y], [44, 52]);
  // Rodapé: base em 1078 > 1026 → sobe 52.
  assert.equal(byId("rodape").y, 1018);
  // Fundo e camada travada ficam onde estavam.
  assert.deepEqual([byId("fundo").x, byId("fundo").y], [0, 0]);
  assert.deepEqual([byId("trava").x, byId("trava").y], [0, 30]);
  assert.ok(proposal.notes.some((note) => note.includes("Travado")), "avisa da camada travada");

  // A peça aberta não muda (Executor trabalha numa cópia).
  assert.deepEqual(doc, simple());

  const kinds = proposal.changes.map((change) => change.kind);
  assert.deepEqual(kinds, ["layer.update", "layer.update", "layer.update"]);
  assert.ok(proposal.changes.every((change) => change.label.includes("posição")));
});

test("área segura: camada maior que a área fica e vira observação; peça já ajustada não propõe nada", () => {
  const doc = simple();
  const big = proposeAdjustment(doc, { action: "safe-area", boxes: { "p1/titulo": { x: 0, y: 0, width: 1000, height: 40 } } }, { allowBrand: false });
  assert.equal(big.applicable, false);
  assert.equal(big.changes.length, 0);
  assert.ok(big.notes.some((note) => note.includes("maior que a área segura")));

  const inside = proposeAdjustment(doc, { action: "safe-area", boxes: { "p1/titulo": { x: 100, y: 100, width: 100, height: 40 } } }, { allowBrand: false });
  assert.equal(inside.applicable, false);
  assert.deepEqual(inside.notes, ["Nada a ajustar nesta peça."]);
  assert.equal(inside.doc, doc, "sem mudança devolve a mesma peça");
});

test("atualizar dados do produto: diff do preço e aviso de validade da evidência", () => {
  const doc = offer();
  const proposal = proposeAdjustment(
    doc,
    { action: "refresh-product", data: data(), latest: { [P1]: { price: PRICE_NEW, rating: RATING } } },
    { allowBrand: false, bindingData: data(), now: NOW },
  );
  assert.equal(proposal.applicable, true);
  assert.equal(proposal.operations, null, "documento inteiro (texto ligado não aceita operação de texto)");
  assertBindingsMatch(proposal.doc, data());
  const price = proposal.changes.find((change) => change.layerId === "price");
  assert.ok(price, "o preço aparece no diff");
  assert.deepEqual(price.fields, ["bind", "text"]);
  const age = proposal.checks.find((check) => check.id === "evidence_age");
  assert.equal(age?.severity, "warning");
  assert.match(age!.message, /até 30\/11\/2026/);
});

test("Verifier: evidência de preço com mais de 7 dias bloqueia (mesma regra da fila)", () => {
  const doc = offer();
  // Preço visto em 19/11 (Brasília): último dia de publicação 26/11.
  assert.equal(
    verifyScene(doc, doc, { allowBrand: true, bindingData: data(), now: new Date("2026-11-27T02:00:00Z") }).find((c) => c.id === "evidence_age")?.severity,
    "warning",
    "26/11 às 23h em Brasília ainda vale",
  );
  const late = verifyScene(doc, doc, { allowBrand: true, bindingData: data(), now: new Date("2026-11-27T03:00:00Z") });
  assert.equal(late.find((check) => check.id === "evidence_age")?.severity, "error");

  // Pelo pipeline: a proposta com evidência vencida não pode ser aplicada.
  const proposal = proposeAdjustment(
    doc,
    { action: "safe-area", boxes: { "oferta/price": { x: 0, y: 0, width: 10, height: 10 } } },
    { allowBrand: true, bindingData: data(), now: new Date("2026-12-10T12:00:00Z") },
  );
  assert.ok(proposal.changes.length > 0, "o ajuste em si é possível");
  assert.equal(proposal.applicable, false, "mas a evidência vencida impede aplicar");
});

test("Verifier: preço digitado sem vínculo vira aviso; trava da marca vira erro", () => {
  const doc = simple();
  const typed = applyOperation(doc, { op: "layer.update", pageId: "p1", layerId: "rodape", patch: { text: "Só R$ 99,90" } });
  const checks = verifyScene(doc, typed, { allowBrand: false });
  assert.deepEqual(checks.map((check) => [check.id, check.severity]), [["unbound_price", "warning"]]);

  const branded = parseSceneDocument({
    ...doc,
    pages: [{ id: "p1", layers: [{ id: "logo", type: "text", x: 10, y: 40, text: "SMKON", font: "display", size: 40, color: "#ffffff", locked: "brand" }] }],
  });
  const moved = applyOperation(branded, { op: "layer.update", pageId: "p1", layerId: "logo", patch: { x: 60 } }, { allowBrand: true });
  assert.equal(verifyScene(branded, moved, { allowBrand: false })[0]?.id, "locks");
  assert.equal(verifyScene(branded, moved, { allowBrand: true }).length, 0);

  // Proposta pela área segura não mexe na marca sem permissão: só observa.
  const proposal = proposeAdjustment(branded, { action: "safe-area", boxes: { "p1/logo": { x: 10, y: 10, width: 100, height: 40 } } }, { allowBrand: false });
  assert.equal(proposal.changes.length, 0);
  assert.ok(proposal.notes.some((note) => note.includes("marca")));
  const owner = proposeAdjustment(branded, { action: "safe-area", boxes: { "p1/logo": { x: 10, y: 10, width: 100, height: 40 } } }, { allowBrand: true });
  assert.equal(owner.changes.length, 0, "nem owner tem a marca movida por regra automática");
});

test("adaptar formato: diff mostra o tamanho novo; mesma proporção não propõe nada", () => {
  const doc = simple();
  const same = proposeAdjustment(doc, { action: "reformat", format: "1:1" }, { allowBrand: true });
  assert.equal(same.applicable, false);
  assert.match(same.notes[0], /já está em 1:1/);

  const tall = proposeAdjustment(doc, { action: "reformat", format: "9:16" }, { allowBrand: true });
  assert.equal(tall.applicable, true);
  assert.equal(tall.changes[0].kind, "doc.resize");
  assert.match(tall.changes[0].label, /1080×1080 → 1080×1920/);
  assert.match(tall.notes[0], /adaptação genérica/);

  const offerTall = proposeAdjustment(offer(), { action: "reformat", format: "9:16" }, { allowBrand: true, bindingData: data(), now: NOW });
  assert.equal(offerTall.applicable, true);
  assert.match(offerTall.notes[0], /template da marca/);
  assertBindingsMatch(offerTall.doc, data());
});

test("diff: inclusão, remoção, ordem e campos com rótulos em português", () => {
  const doc = simple();
  let next = applyOperation(doc, { op: "layer.remove", pageId: "p1", layerId: "rodape" });
  next = applyOperation(next, {
    op: "layer.add",
    pageId: "p1",
    layer: { id: "novo", name: "Novo", type: "text", x: 100, y: 100, text: "oi", font: "body", size: 20, color: "#ffffff" },
  });
  next = applyOperation(next, { op: "layer.move", pageId: "p1", layerId: "fundo", toIndex: 3 });
  next = applyOperation(next, { op: "layer.update", pageId: "p1", layerId: "titulo", patch: { color: "#ff0000", size: 60 } });

  const changes = diffScenes(doc, next);
  const labels = changes.map((change) => change.label);
  assert.ok(labels.includes("Texto “Novo” incluído"));
  assert.ok(labels.includes("Texto “Rodapé” removido"));
  assert.ok(labels.includes("Texto “Título”: cor, tamanho da fonte"));
  const moves = changes.filter((change) => change.kind === "layer.move");
  assert.deepEqual(moves.map((change) => change.layerId), ["fundo"], "só a camada que mudou de lugar");
  assert.deepEqual(diffScenes(doc, doc), []);
});

test("proposta nunca expõe documento inválido: falha do plano volta como erro", () => {
  const doc = simple();
  const broken = proposeAdjustment(doc, { action: "refresh-product", data: { products: {}, evidence: {} }, latest: {} }, { allowBrand: true });
  // Sem camadas ligadas, não há o que atualizar (e nada quebra).
  assert.equal(broken.applicable, false);

  const bound = offer();
  const missing = proposeAdjustment(bound, { action: "refresh-product", data: { products: {}, evidence: {} }, latest: {} }, { allowBrand: true });
  assert.equal(missing.applicable, false);
  assert.equal(missing.checks[0].severity, "error");
  assert.match(missing.checks[0].message, /Produto ligado/);
  assert.equal(missing.doc, bound);
});

test("legenda do layer sem nome usa o começo do texto", () => {
  const doc = simple();
  const next = applyOperation(doc, {
    op: "layer.add",
    pageId: "p1",
    layer: { id: "sem-nome", type: "text", x: 100, y: 100, text: "um texto bem comprido para cortar aqui", font: "body", size: 20, color: "#ffffff" } as TextLayer,
  });
  assert.equal(diffScenes(doc, next)[0].label, "Texto “um texto bem comprido pa…” incluído");
});
