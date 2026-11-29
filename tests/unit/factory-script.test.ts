import { test } from "node:test";
import assert from "node:assert/strict";

import {
  AFFILIATE_DISCLOSURE,
  claimToSpeech,
  parsePublishOn,
  planReelsScript,
  rankPatterns,
  scriptBindingData,
  scriptCaptions,
  scriptToReelsScene,
  spokenName,
  timeScript,
  type ScriptEvidence,
  type ScriptInput,
  type ScriptProduct,
} from "../../src/lib/factory/script.ts";
import { parseScriptRequest } from "../../src/lib/factory/schema.ts";
import { assertBindingsMatch, refreshBindings, unboundPriceLayers } from "../../src/lib/scene/bindings.ts";
import { proposeAdjustment, verifyScene } from "../../src/lib/scene/assist/index.ts";
import { parseSceneDocument } from "../../src/lib/scene/schema.ts";
import { priceWindow, rebuildReelsOverlay, reelsTexts } from "../../src/lib/scene/templates/smkon-reels.ts";
import { reformatScene } from "../../src/lib/scene/templates/index.ts";
import { withClips } from "../../src/lib/scene/video-edit.ts";
import type { TextLayer } from "../../src/lib/scene/types.ts";

const PRODUCT = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_PRODUCT = "aaaaaaaa-0000-4000-8000-000000000002";
const PRICE = "bbbbbbbb-0000-4000-8000-000000000001";
const PRICE_OLD = "bbbbbbbb-0000-4000-8000-000000000002";
const RATING = "bbbbbbbb-0000-4000-8000-000000000003";
const B1 = "cccccccc-0000-4000-8000-000000000001";
const B2 = "cccccccc-0000-4000-8000-000000000002";
const B3 = "cccccccc-0000-4000-8000-000000000003";
const B4 = "cccccccc-0000-4000-8000-000000000004";
const DEMAND = "dddddddd-0000-4000-8000-000000000001";
const REFUND = "dddddddd-0000-4000-8000-000000000002";
const CLIP = "eeeeeeee-0000-4000-8000-000000000001";

/** 29/11/2026 10:00 em Brasília. */
const NOW = new Date("2026-11-29T13:00:00Z");

const product = (extra: Partial<ScriptProduct> = {}): ScriptProduct => ({
  id: PRODUCT,
  name: "Mini Processador Elétrico USB Recarregável 250ml",
  currency: "BRL",
  status: "active",
  revenueDomain: "owned_sales",
  ...extra,
});

function ev(id: string, kind: string, claim: string, value: number | null, observedAt: string, reviewStatus: ScriptEvidence["reviewStatus"] = "verified"): ScriptEvidence {
  return { id, productId: PRODUCT, kind, value, claim, sourceUrl: "https://www.loja.example.com/p/123", observedAt, reviewStatus };
}

const fullEvidence = (): ScriptEvidence[] => [
  ev(PRICE, "price", "Preço na página: R$ 89,90", 89.9, "2026-11-27T15:00:00Z"),
  ev(PRICE_OLD, "price", "Preço antigo", 99.9, "2026-11-10T15:00:00Z"),
  ev(RATING, "rating", "Nota 4,7", 4.7, "2026-11-26T15:00:00Z"),
  ev(B1, "other", "Tritura alho e cebola em segundos", null, "2026-11-28T15:00:00Z"),
  ev(B2, "other", "carrega pelo cabo USB", null, "2026-11-27T15:00:00Z"),
  ev(B3, "other", "Copo de 250 ml lavável.", null, "2026-11-26T15:00:00Z"),
];

const input = (extra: Partial<ScriptInput> = {}): ScriptInput => ({ product: product(), evidence: fullEvidence(), references: [], now: NOW, ...extra });

test("roteiro: produto, benefícios verificados, prova e preço ligado com até quando vale", () => {
  const script = planReelsScript(input());
  assert.equal(script.productName, "Mini Processador Elétrico USB Recarregável 250ml");
  assert.equal(script.publishOn, "2026-11-29");
  assert.deepEqual(script.price, {
    productId: PRODUCT,
    evidenceId: PRICE,
    price: "R$ 89,90",
    priceSource: "Preço em loja.example.com em 27/11/2026",
    validUntil: "2026-12-04",
  });
  assert.deepEqual(
    script.beats.map((beat) => [beat.role, beat.text]),
    [
      ["intro", "Esse é o Mini Processador Elétrico USB."],
      ["price", "Olha o preço."],
      ["benefit", "Tritura alho e cebola em segundos."],
      ["benefit", "Carrega pelo cabo USB."],
      ["benefit", "Copo de 250 ml lavável."],
      ["proof", "Avaliação 4,7 de 5 na loja."],
    ],
  );
  assert.equal(script.rating, 4.7);
  assert.deepEqual(script.patterns, ["achado"]);
  assert.match(script.patternReason, /Sem referências/);
  assert.deepEqual(new Set(script.evidenceIds), new Set([PRICE, B1, B2, B3, RATING]));
});

test("cronometragem: gancho em 0–3 s, chamada nos últimos 3 s, meio no ritmo de fala", () => {
  const timed = timeScript(planReelsScript(input()), 20);
  assert.equal(timed.duration, 20);
  assert.equal(timed.hook, "ACHADO QUE VALE CADA CENTAVO");
  assert.equal(timed.cta, "LINK NA BIO");
  const hook = timed.beats[0];
  const cta = timed.beats[timed.beats.length - 1];
  assert.deepEqual([hook.role, hook.start, hook.end], ["hook", 0, 3]);
  assert.deepEqual([cta.role, cta.text, cta.start, cta.end], ["cta", "Link na bio.", 17, 20]);
  // Meio contínuo, sem buracos nem sobreposição, em ordem.
  for (let i = 1; i < timed.beats.length; i += 1) assert.equal(timed.beats[i].start, timed.beats[i - 1].end);
  assert.deepEqual(
    timed.beats.map((beat) => beat.role),
    ["hook", "intro", "benefit", "benefit", "benefit", "price", "proof", "cta"],
  );
  assert.ok(timed.priceWindow && timed.priceWindow.start >= 3 && timed.priceWindow.end <= 17);
  // Ritmo: nenhum trecho do meio passa de 2,5 palavras/s.
  for (const beat of timed.beats.slice(1, -1)) {
    const words = beat.text.split(/\s+/).length;
    assert.ok(words / (beat.end - beat.start) <= 2.5 + 1e-6, `${beat.text} rápido demais`);
  }
  // Legenda: palavras dentro de cada trecho; as do gancho nos 3 primeiros segundos.
  const words = scriptCaptions(timed);
  assert.equal(words.map((word) => word.text).join(" "), timed.narration);
  assert.deepEqual(words.slice(0, 3).map((word) => word.text), ["Olha", "esse", "achado."]);
  assert.ok(words.slice(0, 3).every((word) => word.end <= 3));
  assert.ok(!/R\$|\d+,\d\d/.test(timed.narration), "preço nunca vai para a fala");
  assert.match(timed.caption, /R\$ 89,90 · Preço em loja\.example\.com em 27\/11\/2026\./);
  assert.match(timed.caption, /✓ Tritura alho e cebola em segundos\./);
  assert.ok(!timed.caption.includes(AFFILIATE_DISCLOSURE));
});

test("vídeo curto: sai o que não cabe, por prioridade, e diz por quê", () => {
  const script = planReelsScript(input());
  const short = timeScript(script, 10);
  assert.deepEqual(short.beats.map((beat) => beat.role), ["hook", "intro", "price", "cta"]);
  assert.equal(short.beats[1].text, "Esse é o Mini Processador Elétrico.", "nome encurtado para caber com o preço");
  assert.ok(short.notes.some((note) => note.includes("Tritura alho") && note.includes("não coube")));
  const tiny = timeScript(script, 7);
  assert.equal(tiny.priceWindow, null);
  assert.ok(tiny.notes.some((note) => note.startsWith("Preço ficou de fora: vídeo curto demais")));
  assert.ok(!tiny.caption.includes("R$"), "sem preço no vídeo, sem preço na legenda do post");
  const two = timeScript(script, 2);
  assert.deepEqual(two.beats.map((beat) => [beat.role, beat.start, beat.end]), [["hook", 0, 2]]);
});

test("preço: só verificado, só até 7 dias antes do dia da publicação; senão sai sem preço", () => {
  const onLastDay = planReelsScript(input({ publishOn: "2026-12-04" }));
  assert.equal(onLastDay.price?.evidenceId, PRICE);
  const late = planReelsScript(input({ publishOn: "2026-12-05" }));
  assert.equal(late.price, null);
  assert.ok(late.notes.some((note) => note.includes("passou de 7 dias") && note.includes("05/12/2026")));
  assert.ok(!late.beats.some((beat) => beat.role === "price"));

  const pending = planReelsScript(input({ evidence: [ev(PRICE, "price", "R$ 10", 10, "2026-11-28T15:00:00Z", "pending")] }));
  assert.equal(pending.price, null);
  assert.ok(pending.notes.some((note) => note.includes("pendente")));
  assert.ok(pending.notes.some((note) => note.startsWith("Sem preço verificado")));
  const rejected = planReelsScript(input({ evidence: [ev(PRICE, "price", "R$ 10", 10, "2026-11-28T15:00:00Z", "rejected")] }));
  assert.equal(rejected.price, null);
  // Evidência de outro produto nunca entra.
  const foreign = planReelsScript(input({ evidence: [{ ...ev(PRICE, "price", "R$ 10", 10, "2026-11-28T15:00:00Z"), productId: OTHER_PRODUCT }] }));
  assert.equal(foreign.price, null);
});

test("benefícios: sem link, sem preço, sem texto longo, sem repetição, até 3", () => {
  assert.deepEqual(claimToSpeech("  bateria   dura 30 horas;"), { text: "Bateria dura 30 horas." });
  assert.ok("skip" in claimToSpeech("Veja em https://loja.example.com"));
  assert.ok("skip" in claimToSpeech("De R$ 199 por menos"));
  assert.ok("skip" in claimToSpeech("Sai por 50 reais"));
  assert.ok("skip" in claimToSpeech("x".repeat(111)));
  const script = planReelsScript(
    input({
      evidence: [
        ev(B1, "other", "Tritura alho", null, "2026-11-28T15:00:00Z"),
        ev(B2, "other", "tritura   ALHO.", null, "2026-11-27T15:00:00Z"),
        ev(B3, "other", "Custa só R$ 20", null, "2026-11-26T15:00:00Z"),
        ev(B4, "other", "Leve", null, "2026-11-25T15:00:00Z"),
        ev("cccccccc-0000-4000-8000-000000000005", "other", "Silencioso", null, "2026-11-24T15:00:00Z"),
        ev("cccccccc-0000-4000-8000-000000000006", "other", "Bonito", null, "2026-11-23T15:00:00Z"),
      ],
    }),
  );
  assert.deepEqual(script.beats.filter((beat) => beat.role === "benefit").map((beat) => beat.text), ["Tritura alho.", "Leve.", "Silencioso."]);
  assert.ok(script.notes.some((note) => note.includes("Custa só R$ 20") && note.includes("preço")));
  assert.ok(script.notes.some((note) => note.includes("entram os 3 mais recentes")));
});

test("prova: avaliação abaixo de 4 não é citada; demanda e reembolso verificados entram", () => {
  const script = planReelsScript(
    input({
      evidence: [
        ev(RATING, "rating", "Nota 3,9", 3.9, "2026-11-26T15:00:00Z"),
        ev(DEMAND, "demand_signal", "Mais buscado da categoria em novembro", null, "2026-11-26T15:00:00Z"),
        ev(REFUND, "refund_policy", "7 dias", 7, "2026-11-26T15:00:00Z"),
      ],
    }),
  );
  assert.equal(script.rating, null);
  assert.equal(script.demand, true);
  assert.ok(script.notes.some((note) => note.includes("3,9") && note.includes("não é citada")));
  assert.deepEqual(script.beats.filter((beat) => beat.role === "proof").map((beat) => beat.text), ["Mais buscado da categoria em novembro.", "Reembolso em até 7 dias."]);
});

test("referências: padrão mais usado (as do produto pesam mais); urgência e antes/depois nunca", () => {
  const ranking = rankPatterns([
    { tags: ["pergunta"], sameProduct: false },
    { tags: ["pergunta"], sameProduct: false },
    { tags: ["preco", "urgencia"], sameProduct: true },
    { tags: ["antes_depois"], sameProduct: false },
  ]);
  assert.deepEqual(ranking.patterns, ["preco", "pergunta", "achado"]);
  assert.match(ranking.reason, /^Preço: o padrão mais usado nas referências \(1 ligada\(s\) a este produto\)/);
  assert.ok(ranking.notes.some((note) => note.includes("Urgência") && note.includes("escassez")));
  assert.ok(ranking.notes.some((note) => note.includes("Antes e depois")));
  assert.deepEqual(rankPatterns([], "lista").patterns, ["lista", "achado"]);

  const script = planReelsScript(input({ references: [{ tags: ["preco"], sameProduct: true }] }));
  assert.equal(timeScript(script, 20).hook, "OLHA O PREÇO DISSO");
  // Sem o preço na tela, o gancho de preço não vale: cai para o próximo.
  const tiny = timeScript(script, 7);
  assert.equal(tiny.pattern, "achado");
  assert.ok(tiny.notes.some((note) => note.includes('Gancho "Preço" não usado')));
});

test("ganchos dependem do que ficou no vídeo: lista conta os benefícios exibidos", () => {
  const script = planReelsScript(input({ pattern: "lista" }));
  const long = timeScript(script, 30);
  assert.equal(long.hook, "3 MOTIVOS PARA TER ISSO");
  assert.deepEqual(long.beats.filter((beat) => beat.role === "benefit").map((beat) => beat.text.split(":")[0]), ["Um", "Dois", "Três"]);
  assert.ok(long.caption.includes("✓ Tritura alho e cebola em segundos."), "legenda do post sem o número falado");
  const mid = timeScript(script, 13);
  const shown = mid.beats.filter((beat) => beat.role === "benefit").length;
  if (shown >= 2) assert.equal(mid.hook, `${shown} MOTIVOS PARA TER ISSO`);
  else assert.notEqual(mid.pattern, "lista");
  const proof = timeScript(planReelsScript(input({ pattern: "prova_social" })), 30);
  assert.equal(proof.hook, "QUEM COMPROU APROVOU");
  const noProof = timeScript(planReelsScript(input({ pattern: "prova_social", evidence: [] })), 30);
  assert.equal(noProof.pattern, "achado");
  for (const pattern of ["achado", "preco", "pergunta", "lista", "review", "comparacao", "tutorial", "prova_social"] as const) {
    const timed = timeScript(planReelsScript(input({ pattern })), 30);
    assert.ok(timed.hook.length <= 60 && timed.hook === timed.hook.toLocaleUpperCase("pt-BR"), pattern);
    assert.ok(!/testei/i.test(timed.narration), "sem afirmar uso que não aconteceu");
  }
});

test("afiliado: aviso de link de afiliado na legenda do post; arquivado não gera", () => {
  const timed = timeScript(planReelsScript(input({ product: product({ revenueDomain: "affiliate" }) })), 20);
  assert.ok(timed.caption.endsWith(AFFILIATE_DISCLOSURE));
  assert.throws(() => planReelsScript(input({ product: product({ status: "archived" }) })), /arquivado/);
});

test("data de publicação: hoje por padrão, sem passado, até 60 dias, formato estrito", () => {
  assert.equal(parsePublishOn(undefined, NOW), "2026-11-29");
  assert.equal(parsePublishOn("2026-12-01", NOW), "2026-12-01");
  assert.throws(() => parsePublishOn("2026-11-28", NOW), /passado/);
  assert.throws(() => parsePublishOn("2027-02-01", NOW), /60 dias/);
  assert.throws(() => parsePublishOn("2026-02-30", NOW), /inválida/);
  assert.throws(() => parsePublishOn("29/11/2026", NOW), /inválida/);
  // 23:30 em Brasília ainda é o mesmo dia (UTC já virou).
  assert.equal(parsePublishOn(undefined, new Date("2026-11-30T02:30:00Z")), "2026-11-29");
});

test("pedido da rota: produto, duração e padrão validados", () => {
  assert.deepEqual(parseScriptRequest({ productId: PRODUCT, duration: 15 }), { productId: PRODUCT, duration: 15 });
  assert.deepEqual(parseScriptRequest({ productId: PRODUCT, pattern: "lista", publishOn: "2026-12-01" }), {
    productId: PRODUCT,
    duration: 30,
    pattern: "lista",
    publishOn: "2026-12-01",
  });
  assert.throws(() => parseScriptRequest({ productId: "x" }), /produto/);
  assert.throws(() => parseScriptRequest({ productId: PRODUCT, duration: 181 }), /180/);
  assert.throws(() => parseScriptRequest({ productId: PRODUCT, pattern: "urgencia" }), /Padrão/);
  assert.throws(() => parseScriptRequest([]), /Corpo/);
});

test("nome falado: até 4 palavras sem cortar palavra", () => {
  assert.equal(spokenName("Mini Processador Elétrico USB Recarregável"), "Mini Processador Elétrico USB");
  assert.equal(spokenName("Fone"), "Fone");
  assert.equal(spokenName("Superextraordinariamente Gigantesco Liquidificador Industrial"), "Superextraordinariamente");
});

test("vídeo montado: preço LIGADO à evidência na janela do trecho, confere como no servidor", () => {
  const script = planReelsScript(input());
  const data = scriptBindingData(product(), fullEvidence());
  const { doc, timed } = scriptToReelsScene(script, [{ assetId: CLIP, duration: 12 }, { assetId: CLIP, duration: 8 }]);
  assert.equal(doc.video!.duration, 20);
  assert.deepEqual(reelsTexts(doc), { hook: timed.hook, cta: "LINK NA BIO" });
  const layers = doc.pages[0].layers;
  const price = layers.find((layer) => layer.id === "price") as TextLayer;
  const source = layers.find((layer) => layer.id === "price-source") as TextLayer;
  assert.equal(price.text, "R$ 89,90");
  assert.deepEqual(price.bind, { field: "price.value", productId: PRODUCT, evidenceId: PRICE });
  assert.equal(source.text, "Preço em loja.example.com em 27/11/2026");
  assert.deepEqual(price.time, timed.priceWindow);
  assert.deepEqual(source.time, timed.priceWindow);
  assertBindingsMatch(doc, data);
  assert.deepEqual(unboundPriceLayers(doc), []);
  assert.equal(doc.video!.captions!.words.map((word) => word.text).join(" "), timed.narration);
  // Verifier da F5: sem erro e com o aviso de até quando o preço vale.
  const checks = verifyScene(doc, doc, { allowBrand: false, bindingData: data, now: NOW });
  assert.ok(checks.every((check) => check.severity !== "error"));
  assert.ok(checks.some((check) => check.id === "evidence_age" && check.message.includes("04/12/2026")));
  // Preço forjado no documento: a conferência recusa.
  const forged = structuredClone(doc);
  (forged.pages[0].layers.find((layer) => layer.id === "price") as TextLayer).text = "R$ 9,90";
  assert.throws(() => assertBindingsMatch(parseSceneDocument(forged), data), /deve mostrar "R\$ 89,90"/);
});

test("vídeo montado: textos trocados pela pessoa; roteiro com preço digitado é recusado", () => {
  const script = planReelsScript(input());
  const sources = [{ assetId: CLIP, duration: 20 }];
  const { doc } = scriptToReelsScene(script, sources, { hook: "MEU GANCHO", cta: "CUPOM NA BIO", aspectRatio: "4:5", captionStyle: "viral_neon", narration: "Olha que coisa boa" });
  assert.deepEqual(reelsTexts(doc), { hook: "MEU GANCHO", cta: "CUPOM NA BIO" });
  assert.deepEqual([doc.width, doc.height], [1080, 1350]);
  assert.equal(doc.video!.captions!.style, "viral_neon");
  assert.equal(doc.video!.captions!.words.map((word) => word.text).join(" "), "Olha que coisa boa");
  assert.throws(() => scriptToReelsScene(script, sources, { narration: "Só R$ 10 hoje" }), /Não escreva preço/);
  assert.throws(() => scriptToReelsScene(script, []), /ao menos um vídeo/);
  const noPrice = scriptToReelsScene(planReelsScript(input({ evidence: [] })), sources).doc;
  assert.ok(!noPrice.pages[0].layers.some((layer) => layer.id.startsWith("price")));
});

test("template: preço sobrevive a corte, formato e troca de texto; atualizar dados troca a evidência", () => {
  const script = planReelsScript(input());
  const data = scriptBindingData(product(), fullEvidence());
  const { doc } = scriptToReelsScene(script, [{ assetId: CLIP, duration: 12 }, { assetId: CLIP, duration: 8 }]);

  const square = reformatScene(doc, "1:1");
  assert.equal(square.via, "template");
  assertBindingsMatch(square.doc, data);
  assert.equal(square.doc.pages[0].layers.filter((layer) => layer.id.startsWith("price")).length, 4);

  const renamed = rebuildReelsOverlay(doc, { cta: "CUPOM NA BIO" });
  assert.ok(renamed);
  assertBindingsMatch(renamed, data);

  // Corta para 7 s: a janela do preço se ajusta ao meio; para 5 s, o preço fica o vídeo todo.
  const seven = withClips(doc, [{ ...doc.video!.clips[0], duration: 7 }]);
  const priceLayer = (d: typeof doc) => d.pages[0].layers.find((layer) => layer.id === "price")!;
  const stored = (doc.template!.params as { price: { start: number; end: number } }).price;
  assert.deepEqual(priceLayer(seven).time, priceWindow(stored, 7));
  assert.ok(priceLayer(seven).time!.start >= 3 && priceLayer(seven).time!.end <= 4);
  const five = withClips(doc, [{ ...doc.video!.clips[0], duration: 5 }]);
  assert.deepEqual(priceLayer(five).time, { start: 0, end: 5 }, "preço ligado nunca some por corte");
  assertBindingsMatch(five, data);

  // F5 "Atualizar dados do produto": evidência nova verificada troca preço e fonte juntos.
  const NEW = "bbbbbbbb-0000-4000-8000-000000000009";
  const fresher = { ...data, evidence: { ...data.evidence, [NEW]: { ...data.evidence[PRICE], id: NEW, value: 79.9, observedAt: "2026-11-29T12:00:00Z" } } };
  const refreshed = refreshBindings(doc, fresher, { [PRODUCT]: { price: NEW } });
  assert.equal(refreshed.changed, 2);
  const proposal = proposeAdjustment(doc, { action: "refresh-product", data: fresher, latest: { [PRODUCT]: { price: NEW } } }, { allowBrand: false, bindingData: fresher, now: NOW });
  assert.equal(proposal.applicable, true);
  assert.equal((proposal.doc.pages[0].layers.find((layer) => layer.id === "price") as TextLayer).text, "R$ 79,90");
  // Sem os textos do preço, o template não refaz a camada (trata como editado à mão).
  const stripped = structuredClone(doc);
  stripped.pages[0].layers = stripped.pages[0].layers.filter((layer) => layer.id !== "price-source");
  assert.equal(rebuildReelsOverlay(parseSceneDocument(stripped)), null);
});

test("priceWindow: entre gancho e chamada; sem espaço, o vídeo todo", () => {
  assert.deepEqual(priceWindow({ start: 8, end: 11 }, 20), { start: 8, end: 11 });
  assert.deepEqual(priceWindow({ start: 1, end: 19 }, 20), { start: 3, end: 17 });
  assert.deepEqual(priceWindow({ start: 8, end: 11 }, 7.5), { start: 3, end: 4.5 });
  assert.deepEqual(priceWindow({ start: 8, end: 11 }, 6.5), { start: 0, end: 6.5 });
});

test("revisão: atualizar dados (F5) e depois cortar mantém o vínculo com a evidência nova", () => {
  const script = planReelsScript(input());
  const data = scriptBindingData(product(), fullEvidence());
  const { doc } = scriptToReelsScene(script, [{ assetId: CLIP, duration: 12 }, { assetId: CLIP, duration: 8 }]);
  const NEW = "bbbbbbbb-0000-4000-8000-000000000009";
  const fresher = { ...data, evidence: { ...data.evidence, [NEW]: { ...data.evidence[PRICE], id: NEW, value: 79.9, observedAt: "2026-11-29T12:00:00Z" } } };
  const refreshed = refreshBindings(doc, fresher, { [PRODUCT]: { price: NEW } }).doc;
  const cut = withClips(refreshed, [{ ...refreshed.video!.clips[0], duration: 12 }, { ...refreshed.video!.clips[1], start: 12, duration: 3 }]);
  const renamed = rebuildReelsOverlay(cut, { cta: "CUPOM NA BIO" })!;
  for (const version of [cut, renamed]) {
    const price = version.pages[0].layers.find((layer) => layer.id === "price") as TextLayer;
    assert.equal(price.text, "R$ 79,90");
    assert.equal(price.bind?.evidenceId, NEW);
    assert.equal((version.template!.params as { price: { evidenceId: string } }).price.evidenceId, NEW);
    assertBindingsMatch(version, fresher);
  }
});

test("revisão: preço escrito sem moeda também fica fora da fala; prova antiga não é dita", () => {
  for (const text of ["Sai por 49,90 no Pix", "BRL 49.90", "Custa 1.299,00", "Por 19.90 hoje", "Só 50 reais"]) assert.ok("skip" in claimToSpeech(text), text);
  assert.ok("text" in claimToSpeech("Copo de 250 ml e 2 velocidades"));
  assert.throws(() => scriptToReelsScene(planReelsScript(input()), [{ assetId: CLIP, duration: 20 }], { narration: "Custa só 49,90 hoje" }), /Não escreva preço/);
  const script = planReelsScript(
    input({
      evidence: [
        ev(RATING, "rating", "Nota 4,8", 4.8, "2026-07-01T15:00:00Z"),
        ev(DEMAND, "demand_signal", "Mais vendido da loja", null, "2026-06-01T15:00:00Z"),
      ],
    }),
  );
  assert.equal(script.rating, null);
  assert.equal(script.demand, false);
  assert.ok(script.notes.some((note) => note.startsWith("Avaliação vista em 01/07/2026") && note.includes("90 dias")));
  assert.ok(!script.beats.some((beat) => beat.role === "proof"));
});
