import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EDGE_TRIM_SECONDS,
  fillShots,
  matchProductFile,
  mergeShots,
  planAssembly,
  productCode,
  productNameTokens,
  selectProductMedia,
  SHOT_MAX_SECONDS,
  usableRange,
  type AssemblySource,
  type LibraryVideo,
  type ShotSource,
} from "../../src/lib/factory/assembly.ts";
import { planReelsScript, scriptBindingData, scriptCaptions, scriptNaturalDuration, type ScriptEvidence, type ScriptProduct } from "../../src/lib/factory/script.ts";
import { assertBindingsMatch } from "../../src/lib/scene/bindings.ts";
import { parseSceneDocument } from "../../src/lib/scene/schema.ts";
import { rebuildReelsOverlay } from "../../src/lib/scene/templates/smkon-reels.ts";
import type { BrandLayer, SceneDocument, TextLayer } from "../../src/lib/scene/types.ts";

const PRODUCT = "a1b2c3d4-0000-4000-8000-000000000001";
const PRICE = "bbbbbbbb-0000-4000-8000-000000000001";
const B1 = "cccccccc-0000-4000-8000-000000000001";
const B2 = "cccccccc-0000-4000-8000-000000000002";
const RATING = "cccccccc-0000-4000-8000-000000000003";
const V1 = "eeeeeeee-0000-4000-8000-000000000001";
const V2 = "eeeeeeee-0000-4000-8000-000000000002";
const V3 = "eeeeeeee-0000-4000-8000-000000000003";
const V4 = "eeeeeeee-0000-4000-8000-000000000004";

/** 29/11/2026 10:00 em Brasília. */
const NOW = new Date("2026-11-29T13:00:00Z");

const product: ScriptProduct = {
  id: PRODUCT,
  name: "Mini Processador Elétrico USB Recarregável 250ml",
  currency: "BRL",
  status: "active",
  revenueDomain: "owned_sales",
};

function ev(id: string, kind: string, claim: string, value: number | null, observedAt: string): ScriptEvidence {
  return { id, productId: PRODUCT, kind, value, claim, sourceUrl: "https://www.loja.example.com/p/123", observedAt, reviewStatus: "verified" };
}

const evidence: ScriptEvidence[] = [
  ev(PRICE, "price", "Preço na página: R$ 89,90", 89.9, "2026-11-27T15:00:00Z"),
  ev(RATING, "rating", "Nota 4,7", 4.7, "2026-11-26T15:00:00Z"),
  ev(B1, "other", "Tritura alho e cebola em segundos", null, "2026-11-28T15:00:00Z"),
  ev(B2, "other", "carrega pelo cabo USB", null, "2026-11-27T15:00:00Z"),
];

const script = () => planReelsScript({ product, evidence, references: [], now: NOW });
const bindingData = scriptBindingData(product, evidence);

const source = (assetId: string, duration: number, name?: string): AssemblySource => ({ assetId, duration, ...(name ? { name } : {}) });

const isFrame = (seconds: number) => Math.abs(seconds * 30 - Math.round(seconds * 30)) < 0.02;

/** Invariantes de toda montagem: sem buraco, sem sobreposição, no quadro, faixa útil, sem repetir trecho. */
function assertTimeline(doc: SceneDocument, sources: readonly AssemblySource[], allowReuse = false) {
  const video = doc.video!;
  assert.ok(video.clips.length >= 1 && video.clips.length <= 40);
  let cursor = 0;
  const used = new Map<string, Array<[number, number]>>();
  for (const clip of video.clips) {
    assert.ok(Math.abs(clip.start - cursor) < 0.0006, `buraco ou sobreposição em ${clip.id} (${clip.start} vs ${cursor})`);
    assert.ok(isFrame(clip.start), `${clip.id} começa fora do quadro: ${clip.start}`);
    assert.ok(isFrame(clip.in), `${clip.id} entra fora do quadro: ${clip.in}`);
    const file = sources.find((item) => item.assetId === clip.assetId)!;
    const trim = file.duration >= 2 ? EDGE_TRIM_SECONDS : 0;
    assert.ok(clip.in >= trim - 0.0006, `${clip.id} usa a borda inicial do arquivo`);
    assert.ok(clip.in + clip.duration <= file.duration - trim + 0.0015, `${clip.id} passa do fim útil do arquivo`);
    used.set(clip.assetId, [...(used.get(clip.assetId) ?? []), [clip.in, clip.in + clip.duration]]);
    cursor = clip.start + clip.duration;
  }
  assert.ok(Math.abs(cursor - video.duration) < 0.0006, "o último clipe fecha no fim do vídeo");
  for (const [asset, ranges] of allowReuse ? [] : used) {
    const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i][0] >= sorted[i - 1][1] - 0.0015, `trecho repetido de ${asset}`);
  }
  parseSceneDocument(doc);
}

/* ---------------- escolha dos vídeos ---------------- */

test("palavras do nome do produto: todas as significativas, sem acento e sem conectivos", () => {
  assert.deepEqual(productNameTokens("Mini Processador Elétrico USB Recarregável 250ml"), ["mini", "processador", "eletrico", "usb", "recarregavel", "250ml"]);
  assert.deepEqual(productNameTokens("Kit para Café com Leite"), ["cafe", "leite"]);
  assert.deepEqual(productNameTokens("Fone X1 de ouvido"), ["fone", "x1", "ouvido"]);
  assert.equal(productCode(PRODUCT), "a1b2c3d4");
});

test("arquivo do produto: código no nome ou todas as palavras; parecido não basta", () => {
  const p = { id: PRODUCT, name: "Air Fryer Mondial 4L" };
  assert.equal(matchProductFile("produto-a1b2c3d4-uso.mp4", p), "código do produto no nome do arquivo");
  assert.equal(matchProductFile("A1B2C3D4.mov", p), "código do produto no nome do arquivo");
  assert.match(matchProductFile("Air_Fryer MONDIAL 4l cozinha.mp4", p) ?? "", /"air", "fryer", "mondial", "4l"/);
  // Palavras seguidas do nome coladas valem ("airfryer" = "air" + "fryer").
  assert.ok(matchProductFile("airfryer-mondial-4l.mp4", p));
  assert.ok(matchProductFile("airfryermondial4l.mp4", p));
  // Outra air fryer (sem "mondial") não entra: mostrar outro produto engana.
  assert.equal(matchProductFile("air-fryer-philips-4l.mp4", p), null);
  assert.equal(matchProductFile("unboxing.mp4", p), null);
});

test("arquivo do produto: falsos positivos da revisão ficam de fora", () => {
  const named = (name: string) => ({ id: PRODUCT, name });
  // Palavra dentro de outra não conta.
  assert.equal(matchProductFile("lapiseira-preta-grafite.mp4", named("Lápis Preto Grafite")), null);
  assert.equal(matchProductFile("mesada-semanal-dobravel.mp4", named("Mesa Semanal Dobrável")), null);
  // Volume, cor e modelo depois da 4ª palavra contam.
  assert.equal(matchProductFile("mini-processador-eletrico-usb-recarregavel-500ml.mp4", named("Mini Processador Elétrico USB Recarregável 250ml")), null);
  assert.ok(matchProductFile("mini-processador-eletrico-usb-recarregavel-250ml.mp4", named("Mini Processador Elétrico USB Recarregável 250ml")));
  // Nome curto (≤ 2 palavras) só pelo código: "iPhone 15" não aceita "iphone-15-pro-max".
  assert.equal(matchProductFile("iphone-15-pro-max.mp4", named("iPhone 15")), null);
  assert.equal(matchProductFile("copo-termico-tampa-garrafa-concorrente.mp4", named("Copo Térmico")), null);
  assert.ok(matchProductFile("a1b2c3d4-copo.mp4", named("Copo Térmico")));
  const none = selectProductMedia({ product: named("Copo Térmico"), library: [], publishOn: "2026-11-30" });
  assert.match(none.notes[0], /código a1b2c3d4, ou escolha/);
});

test("seleção: só vídeo licenciado no dia da publicação; o resto fica de fora com o motivo", () => {
  const library: LibraryVideo[] = [
    { id: V1, name: "mini-processador-eletrico-usb-recarregavel-250ml-1.mp4", kind: "video", licenseStatus: "valid", licenseUntil: null },
    { id: V2, name: "mini processador eletrico usb recarregavel 250ml 2.mp4", kind: "video", licenseStatus: "none" },
    { id: V3, name: "a1b2c3d4-close.mp4", kind: "video", licenseStatus: "valid", licenseUntil: "2026-12-01" },
    { id: V4, name: "a1b2c3d4-foto.jpg", kind: "image", licenseStatus: "valid", licenseUntil: null },
    { id: "eeeeeeee-0000-4000-8000-000000000005", name: "outro-produto.mp4", kind: "video", licenseStatus: "valid", licenseUntil: null },
    { id: "eeeeeeee-0000-4000-8000-000000000006", name: "a1b2c3d4-b.mp4", kind: "video", licenseStatus: "valid" },
  ];
  const before = selectProductMedia({ product, library, publishOn: "2026-11-30" });
  assert.deepEqual(before.picked.map((item) => item.id), [V1, V3, "eeeeeeee-0000-4000-8000-000000000006"]);
  assert.match(before.picked[0].reason, /nome do arquivo tem/);
  assert.equal(before.picked[1].reason, "código do produto no nome do arquivo");
  assert.deepEqual(before.blocked, [{ name: "mini processador eletrico usb recarregavel 250ml 2.mp4", reason: "sem licença registrada" }]);

  // Publicar depois do fim da licença tira o vídeo.
  const after = selectProductMedia({ product, library, publishOn: "2026-12-02" });
  assert.deepEqual(after.picked.map((item) => item.id), [V1, "eeeeeeee-0000-4000-8000-000000000006"]);
  assert.ok(after.blocked.some((item) => item.name === "a1b2c3d4-close.mp4" && item.reason === "licença vale só até 01/12/2026"));
  assert.match(after.notes[0], /2 vídeo\(s\) do produto ficaram de fora pela licença/);

  // Teto do pool e o mais recente primeiro (ordem da rota).
  const many: LibraryVideo[] = Array.from({ length: 10 }, (_, i) => ({
    id: `eeeeeeee-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
    name: `a1b2c3d4-${i}.mp4`,
    kind: "video",
    licenseStatus: "valid",
  }));
  const capped = selectProductMedia({ product, library: many, publishOn: "2026-11-30", max: 3 });
  assert.equal(capped.picked.length, 3);
  assert.equal(capped.picked[0].name, "a1b2c3d4-0.mp4");
  assert.ok(capped.notes.some((note) => note.includes("Mais de 3 vídeos")));

  const none = selectProductMedia({ product, library: [], publishOn: "2026-11-30" });
  assert.equal(none.picked.length, 0);
  assert.match(none.notes[0], /código a1b2c3d4 ou todas as palavras "mini", "processador", "eletrico", "usb", "recarregavel", "250ml"/);
});

/* ---------------- montagem ---------------- */

test("montagem: duração natural do roteiro, tomadas alternadas no quadro, marca e preço ligado", () => {
  const s = script();
  const sources = [source(V1, 10, "a.mp4"), source(V2, 8, "b.mp4"), source(V3, 6, "c.mp4")];
  const result = planAssembly(s, sources, { bindingData, now: NOW });
  const natural = scriptNaturalDuration(s);
  assert.equal(result.naturalDuration, natural);
  assert.ok(Math.abs(result.duration - natural) < 1 / 30 + 0.001, `duração ${result.duration} vs natural ${natural}`);
  assert.equal(result.doc.video!.duration, result.duration);
  assertTimeline(result.doc, sources);

  // Nenhum trecho do roteiro caiu por falta de tempo.
  assert.equal(result.timed.beats.length, s.beats.length + 2);
  assert.ok(!result.notes.some((note) => note.includes("ficou de fora")), result.notes.join(" | "));

  // Tomadas de até 3,5 s, nunca o mesmo arquivo em seguida (há 3 arquivos com trecho de sobra).
  const clips = result.doc.video!.clips;
  for (const clip of clips) assert.ok(clip.duration <= SHOT_MAX_SECONDS + 0.001, `${clip.id}: ${clip.duration} s`);
  for (let i = 1; i < clips.length; i += 1) assert.notEqual(clips[i].assetId, clips[i - 1].assetId);
  // A primeira tomada é do primeiro vídeo da lista (o gancho abre com o melhor match).
  assert.equal(clips[0].assetId, V1);
  // Cada trecho do roteiro começa numa troca de tomada.
  for (const beat of result.timed.beats) {
    assert.ok(clips.some((clip) => Math.abs(clip.start - Math.round(beat.start * 30) / 30) < 0.001), `sem corte no começo de "${beat.text}"`);
  }

  // Marca travada, gancho e chamada nos 3 s, preço ligado à evidência dentro do meio.
  const layers = result.doc.pages[0].layers;
  const logo = layers.find((layer) => layer.id === "logo") as BrandLayer;
  assert.equal(logo.locked, "brand");
  assert.equal(logo.element, "smk-logo");
  assert.deepEqual(layers.find((layer) => layer.id === "hook")!.time, { start: 0, end: 3 });
  assert.deepEqual(layers.find((layer) => layer.id === "cta")!.time, { start: result.duration - 3 > 0 ? Math.round((result.duration - 3) * 1000) / 1000 : 0, end: result.duration });
  const price = layers.find((layer) => layer.id === "price") as TextLayer;
  assert.equal(price.text, "R$ 89,90");
  assert.deepEqual(price.bind, { field: "price.value", productId: PRODUCT, evidenceId: PRICE });
  assert.ok(price.time!.start >= 3 && price.time!.end <= result.duration - 3 + 0.001);
  assertBindingsMatch(result.doc, bindingData);
  assert.equal(result.doc.template?.id, "smkon-reels");

  // Legenda palavra a palavra do roteiro, sem preço.
  assert.deepEqual(result.doc.video!.captions!.words, scriptCaptions(result.timed));
  assert.ok(!result.doc.video!.captions!.words.some((word) => /89|R\$/.test(word.text)));

  // Verifier da F5: sem erro; avisa até quando o preço vale.
  assert.ok(!result.checks.some((check) => check.severity === "error"), JSON.stringify(result.checks));
  assert.ok(result.checks.some((check) => check.id === "evidence_age" && check.severity === "warning"));

  // Uso por arquivo bate com os clipes; o template continua refazendo a camada de cima.
  const total = result.usage.reduce((sum, item) => sum + item.seconds, 0);
  assert.ok(Math.abs(total - result.duration) < 0.01);
  assert.ok(rebuildReelsOverlay(result.doc, { aspectRatio: "4:5" }));
});

test("montagem: vídeos curtos limitam a duração e o roteiro cronometra no que coube", () => {
  const s = script();
  const sources = [source(V1, 3.6), source(V2, 3.6)];
  const result = planAssembly(s, sources);
  // 3,6 s − 0,3 s de cada ponta = 3,0 s por arquivo.
  assert.equal(result.duration, 6);
  assertTimeline(result.doc, sources);
  assert.ok(result.notes.some((note) => note.includes("Os vídeos somam 6,0 s utilizáveis")));
  assert.ok(result.notes.some((note) => note.includes("ficou de fora")));
  // Todo o trecho dos arquivos é usado, sem repetir.
  assert.ok(!result.notes.some((note) => note.includes("Faltou trecho novo")));
});

test("montagem: entre 6 e 7,5 s o meio não cabe e o gancho cobre o buraco, sem passar do arquivo", () => {
  // Caso da revisão: dois takes curtos (4,044 s e 4,434 s) davam um clipe até 4,567 s num arquivo de 4,044 s.
  for (const sources of [
    [source(V1, 4.044), source(V2, 4.434)],
    [source(V1, 0.86), source(V2, 5.513), source(V3, 0.721)],
    [source(V1, 3.9), source(V2, 3.9)],
  ]) {
    const result = planAssembly(script(), sources);
    assert.ok(result.duration >= 6 && result.duration < 8, `duração ${result.duration}`);
    assertTimeline(result.doc, sources);
  }
  // Varredura: qualquer duração de 1 a 20 s com dois vídeos justos respeita as invariantes. Trecho
  // repetido só com o aviso (sobras menores que uma tomada em footage justo).
  for (let d = 1; d <= 20; d += 0.37) {
    const sources = [source(V1, d * 0.55 + 0.6), source(V2, d * 0.45 + 0.6)];
    const result = planAssembly(script(), sources, { duration: d });
    assertTimeline(result.doc, sources, result.notes.some((note) => note.startsWith("Faltou trecho novo")));
  }
});

test("montagem: muitos vídeos curtos entram até 8, sem estourar 40 clipes; o logo é conferido", () => {
  const sources = Array.from({ length: 70 }, (_, i) => source(`eeeeeeee-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`, 1.5 + (i % 5) * 0.1));
  const result = planAssembly(script(), sources, { duration: 60 });
  assert.ok(result.doc.video!.clips.length <= 40);
  assert.ok(result.notes.some((note) => note.includes("Mais de 8 vídeos na lista")));
  assert.ok(new Set(result.doc.video!.clips.map((clip) => clip.assetId)).size <= 8);
  assert.ok(!result.checks.some((check) => check.id === "locks"));
});

test("montagem: um vídeo só, com trecho de sobra, ganha saltos de 1 s entre as tomadas", () => {
  const sources = [source(V1, 40)];
  const result = planAssembly(script(), sources, { duration: 15 });
  assert.equal(result.duration, 15);
  assertTimeline(result.doc, sources);
  const clips = result.doc.video!.clips;
  assert.ok(clips.length >= 4);
  for (let i = 1; i < clips.length; i += 1) {
    const jump = clips[i].in - (clips[i - 1].in + clips[i - 1].duration);
    assert.ok(Math.abs(jump - 1) < 0.002, `salto de ${jump} s entre ${clips[i - 1].id} e ${clips[i].id}`);
  }
  assert.ok(result.notes.some((note) => note.includes("Só um vídeo do produto")));

  // Sem sobra (o arquivo dá só o que o vídeo precisa): segue a gravação num clipe contínuo.
  const tight = planAssembly(script(), [source(V1, 15.6)], { duration: 15 });
  assert.deepEqual(tight.doc.video!.clips, [{ id: "clipe", assetId: V1, start: 0, in: 0.3, duration: 15 }]);
});

test("montagem: 180 s cabe em 40 clipes com tomadas mais longas; volume mudo quando pedido", () => {
  const sources = [source(V1, 70), source(V2, 70), source(V3, 70)];
  const result = planAssembly(script(), sources, { duration: 180, clipAudio: "mute" });
  assert.equal(result.duration, 180);
  assertTimeline(result.doc, sources);
  assert.ok(result.doc.video!.clips.length <= 40);
  assert.ok(result.notes.some((note) => /Tomadas de até \d+,\d s para caber no limite de 40 clipes/.test(note)));
  assert.ok(result.doc.video!.clips.every((clip) => clip.volume === 0));
  // Sem pedir, o som dos clipes fica como está.
  assert.ok(planAssembly(script(), sources).doc.video!.clips.every((clip) => clip.volume === undefined));
});

test("montagem: repetidos, sem duração e curtos demais ficam de fora; nada utilizável é erro", () => {
  const result = planAssembly(script(), [source(V1, 12, "a.mp4"), source(V1, 12, "a.mp4"), source(V2, Number.NaN, "b.mp4"), source(V3, 0.3, "c.mp4")]);
  assert.ok(result.notes.some((note) => note.includes("Vídeo repetido")));
  assert.ok(result.notes.some((note) => note.includes("b.mp4 ficou de fora: duração desconhecida")));
  assert.ok(result.notes.some((note) => note.includes("c.mp4 ficou de fora: menos de 0,5 s")));
  assert.ok(result.doc.video!.clips.every((clip) => clip.assetId === V1));
  assert.throws(() => planAssembly(script(), [source(V3, 0.2)]), /Nenhum vídeo utilizável/);
  assert.throws(() => planAssembly(script(), [source("nao-e-uuid", 10)]), /Vídeo da biblioteca inválido/);
  assert.throws(() => planAssembly(script(), [source(V1, 10)], { duration: 200 }), /de 1 a 180 segundos/);
});

test("montagem: fala editada vira a legenda do vídeo inteiro; preço na fala é recusado", () => {
  const sources = [source(V1, 30), source(V2, 30)];
  const edited = planAssembly(script(), sources, { narration: "Olha esse achado incrível da loja", hook: "MEU GANCHO", cta: "CORRE NA BIO" });
  const words = edited.doc.video!.captions!.words;
  assert.equal(words[0].text, "Olha");
  assert.equal(words.at(-1)!.end, edited.duration);
  assert.equal((edited.doc.pages[0].layers.find((layer) => layer.id === "hook") as TextLayer).text, "MEU GANCHO");
  assert.equal((edited.doc.pages[0].layers.find((layer) => layer.id === "cta") as TextLayer).text, "CORRE NA BIO");
  assert.throws(() => planAssembly(script(), sources, { narration: "Só R$ 89,90 hoje" }), /Não escreva preço no roteiro/);
});

/* ---------------- tomadas (quadros) ---------------- */

function shotSource(assetId: string, frames: number, order: number): ShotSource {
  return { assetId, duration: frames / 30, first: 0, last: frames, cursor: 0, used: 0, shots: 0, order };
}

test("tomadas: sem trecho do tamanho, usa a sobra de um arquivo e completa com outro", () => {
  const a = shotSource(V1, 40, 0);
  const b = shotSource(V2, 70, 1);
  const notes: string[] = [];
  const shots = fillShots([{ role: "hook", startF: 0, lengthF: 90 }], [a, b], notes);
  // Ninguém tem 90 quadros: a sobra de B (70) entra inteira, porque o resto (20) ainda é uma tomada.
  assert.deepEqual(shots.map((shot) => [shot.source.assetId, shot.startF, shot.inF, shot.lengthF]), [
    [V2, 0, 0, 70],
    [V1, 70, 0, 20],
  ]);
  // Se o resto ficasse menor que 0,5 s, B para antes e deixa 1 s para A.
  const c = shotSource(V1, 40, 0);
  const d = shotSource(V2, 80, 1);
  const split = fillShots([{ role: "hook", startF: 0, lengthF: 90 }], [c, d], []);
  assert.deepEqual(split.map((shot) => [shot.source.assetId, shot.lengthF]), [
    [V2, 60],
    [V1, 30],
  ]);
  assert.deepEqual(notes, []);
});

test("tomadas: sobras menores que meio segundo fazem recomeçar o arquivo mais longo (com aviso)", () => {
  const a = shotSource(V1, 40, 0);
  const b = shotSource(V2, 40, 1);
  const notes: string[] = [];
  const grid = [
    { role: "hook" as const, startF: 0, lengthF: 28 },
    { role: "intro" as const, startF: 28, lengthF: 28 },
    { role: "cta" as const, startF: 56, lengthF: 24 },
  ];
  const shots = fillShots(grid, [a, b], notes);
  assert.deepEqual(shots.map((shot) => [shot.source.assetId, shot.inF, shot.lengthF]), [
    [V1, 0, 28],
    [V2, 0, 28],
    [V1, 0, 24],
  ]);
  assert.match(notes[0], /Faltou trecho novo: 0,8 s repetem trechos já usados/);
});

test("tomadas seguidas do mesmo arquivo e trecho viram um clipe; faixa útil sem as bordas", () => {
  const a = shotSource(V1, 300, 0);
  const merged = mergeShots([
    { role: "hook", source: a, startF: 0, inF: 9, lengthF: 90 },
    { role: "intro", source: a, startF: 90, inF: 99, lengthF: 60 },
    { role: "cta", source: a, startF: 150, inF: 0, lengthF: 30 },
  ]);
  assert.deepEqual(merged.map((shot) => [shot.startF, shot.inF, shot.lengthF]), [
    [0, 9, 150],
    [150, 0, 30],
  ]);
  assert.deepEqual(usableRange(10), { first: 9, last: 291 });
  assert.deepEqual(usableRange(1.5), { first: 0, last: 45 });
});
