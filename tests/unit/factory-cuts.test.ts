import { test } from "node:test";
import assert from "node:assert/strict";

import {
  applyCuts,
  captionsMatchAudio,
  CUT_RULES,
  detectRetakes,
  detectSceneChanges,
  detectSilences,
  frameHistogram,
  histogramDistance,
  mergeIntervals,
  planAutoCuts,
  refineSceneChange,
  sceneSampleTimes,
  silenceLevels,
  type CutRange,
  type SceneFrame,
} from "../../src/lib/factory/cuts.ts";
import { proposeAdjustment } from "../../src/lib/scene/assist/index.ts";
import type { EnergyFrames } from "../../src/lib/scene/audio-energy.ts";
import { parseSceneDocument } from "../../src/lib/scene/schema.ts";
import { reelsToScene, REELS_DEFAULTS } from "../../src/lib/scene/templates/smkon-reels.ts";
import type { CaptionWord, SceneDocument } from "../../src/lib/scene/types.ts";
import { clipAt } from "../../src/lib/scene/video.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const FRAME = 0.02;

/** Energia por trechos: [início, fim, dBFS]; o resto fica no ruído. */
function energy(duration: number, spans: [number, number, number][], noise = -45): EnergyFrames {
  const db = new Float32Array(Math.round(duration / FRAME)).fill(noise);
  for (const [start, end, level] of spans) {
    for (let i = Math.round(start / FRAME); i < Math.round(end / FRAME); i += 1) db[i] = level;
  }
  return { db, frameSec: FRAME };
}

const reels = (words?: CaptionWord[]) =>
  reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 6 }, { assetId: B, duration: 4.5 }], "", words ? { captions: words } : {});

const w = (text: string, start: number, end: number): CaptionWord => ({ text, start, end });

/** Palavras de uma frase em sequência, 0,3 s cada, a partir de `start`. */
function phrase(text: string, start: number, step = 0.3): CaptionWord[] {
  return text.split(" ").map((token, index) => w(token, Math.round((start + index * step) * 1000) / 1000, Math.round((start + index * step + step - 0.02) * 1000) / 1000));
}

const solid = (r: number, g: number, b: number, pixels = 64) => {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let p = 0; p < pixels; p += 1) data.set([r, g, b, 255], p * 4);
  return data;
};

/* ---------------- silêncio ---------------- */

test("silenceLevels: o limiar acompanha o ruído da gravação e fica entre −55 e −30 dBFS", () => {
  const room = silenceLevels(energy(10, [[0, 5, -15]], -42));
  assert.equal(Math.round(room.noiseDb), -42);
  assert.equal(Math.round(room.speechDb), -15);
  assert.ok(room.thresholdDb > -36 && room.thresholdDb < -32, `limiar ${room.thresholdDb}`);
  assert.equal(silenceLevels(energy(10, [[0, 5, -15]], -90)).thresholdDb, CUT_RULES.thresholdMinDb);
  // Silêncio digital inserido na edição não puxa o ruído para −100 (caso real do vídeo de teste da R4).
  const inserted = silenceLevels(energy(10, [[0, 5, -15], [6, 7.5, -100]], -42));
  assert.equal(Math.round(inserted.noiseDb), -42);
  assert.equal(silenceLevels(energy(2, [], -100)).noiseDb, -100);
  assert.equal(silenceLevels(energy(10, [[0, 5, -2]], -20)).thresholdDb, CUT_RULES.thresholdMaxDb);
});

test("detectSilences: pausa longa vira corte com respiro de 0,15 s; pausa curta fica; bordas cortam até o fim", () => {
  // fala 0,3–2; pausa 2–3,2 (1,2 s); fala 3,2–4; pausa curta 4–4,4; fala 4,4–5; silêncio até 6.
  const e = energy(6, [[0.3, 2, -15], [3.2, 4, -15], [4.4, 5, -15]]);
  const cuts = detectSilences(e, 6);
  assert.deepEqual(
    cuts.map((cut) => [cut.start, cut.end, cut.reason]),
    [
      [2.15, 3.05, "silence"],
      [5.15, 6, "silence"],
    ],
  );
  assert.match(cuts[0].label, /Silêncio de 1,2 s \(2,0 s a 3,2 s\)/);
  // Começo mudo maior que 0,5 s: corta desde 0 (o gancho começa na fala).
  const lead = detectSilences(energy(4, [[0.8, 4, -15]]), 4);
  assert.deepEqual(lead.map((cut) => [cut.start, cut.end]), [[0, 0.65]]);
});

test("detectSilences: pausa acima do ruído (respiro) é marcada como respiro", () => {
  // Ruído −45 nas bordas (0–0,6 e 5,4–6); entre as falas, pausa a −38 dBFS.
  const e = energy(6, [[0.6, 2, -15], [2, 3, -38], [3, 5.4, -15]], -45);
  const cuts = detectSilences(e, 6).filter((item) => item.start > 1 && item.end < 5);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].reason, "breath");
  assert.match(cuts[0].label, /^Respiro ou pausa de 1,0 s/);
});

/* ---------------- retakes ---------------- */

test("detectRetakes: frase recomeçada corta a primeira tentativa até o recomeço", () => {
  const words = [...phrase("Esse fone é muito", 0.5), ...phrase("esse fone, é muito bom mesmo", 2)];
  const cuts = detectRetakes(words);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].reason, "retake");
  assert.equal(cuts[0].start, 0.45);
  assert.equal(cuts[0].end, 1.95);
  assert.match(cuts[0].label, /Retake: “Esse fone é muito” dito de novo/);
});

test("detectRetakes: encadeia várias tentativas e ignora repetição colada, frase distante e frase diferente", () => {
  const chained = [...phrase("olha só isso", 0), ...phrase("olha só isso", 1.2), ...phrase("olha só isso aqui", 2.4)];
  const cuts = detectRetakes(chained);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].start, 0);
  assert.equal(cuts[0].end, 2.35);

  assert.deepEqual(detectRetakes(phrase("compra compra compra compra agora", 0)), []);
  assert.deepEqual(detectRetakes([...phrase("esse fone é bom", 0), ...phrase("esse fone é bom", 14)]), []);
  assert.deepEqual(detectRetakes([...phrase("esse fone é bom", 0), ...phrase("essa capa é linda", 1.5)]), []);
  // Tentativa longa demais antes do recomeço não é retake (é outra frase que repete o começo).
  const long = [...phrase("esse fone é bom para treinar correr pular nadar e dormir", 0), ...phrase("esse fone é bom", 4)];
  assert.deepEqual(detectRetakes(long), []);
});

test("detectRetakes: repetição de efeito sem hesitação não é retake (caso real do discurso de JFK)", () => {
  // Palavras e tempos da transcrição real (Whisper Base) de "...can do for you, ask what you can do for your country".
  const speech = [w("can", 9.2, 9.42), w("do", 9.42, 9.66), w("for", 9.66, 9.92), w("you,", 9.92, 10.56), w("ask", 11.08, 11.34), w("what", 11.34, 11.62), w("you", 11.62, 11.92), w("can", 11.92, 12.16), w("do", 12.16, 12.38), w("for", 12.38, 12.56), w("your", 12.56, 12.94), w("country.", 12.94, 13)];
  assert.deepEqual(detectRetakes(speech), []);
  // Vírgula sozinha não é hesitação; reticências são.
  const comma = [w("esse", 0, 0.3), w("fone", 0.3, 0.6), w("é,", 0.6, 0.9), w("esse", 0.9, 1.2), w("fone", 1.2, 1.5), w("é", 1.5, 1.8), w("ótimo", 1.8, 2.1)];
  assert.deepEqual(detectRetakes(comma), []);
  const dots = comma.map((word, index) => (index === 2 ? { ...word, text: "é…" } : word));
  assert.equal(detectRetakes(dots).length, 1);
});

test("detectRetakes: frase repetida inteira e fechada é ênfase, mesmo com pausa", () => {
  // "Corre que acaba, corre que acaba! Link na bio." (achado da revisão independente)
  const emphasis = [w("Corre", 0, 0.3), w("que", 0.3, 0.5), w("acaba,", 0.5, 0.9), w("corre", 1.3, 1.6), w("que", 1.6, 1.8), w("acaba!", 1.8, 2.2), w("Link", 2.4, 2.6), w("na", 2.6, 2.7), w("bio.", 2.7, 3)];
  assert.deepEqual(detectRetakes(emphasis), []);
  // Repetição no fim da fala também fica (não há recomeço que continue).
  assert.deepEqual(detectRetakes([...phrase("link na bio", 0), ...phrase("link na bio", 1.3)]), []);
});

test("captionsMatchAudio: legenda do roteiro espalhada sobre silêncio não serve para retakes", () => {
  const e = energy(6, [[0.5, 2.5, -15]]);
  assert.equal(captionsMatchAudio(phrase("olha esse fone incrível", 0.6), e).ok, true);
  const spread = [w("olha", 0, 1.5), w("esse", 1.5, 3), w("fone", 3, 4.5), w("incrível", 4.5, 6)];
  const result = captionsMatchAudio(spread, e);
  assert.equal(result.ok, false);
  assert.equal(result.silentRatio, 0.5);
});

/* ---------------- mudança de cena ---------------- */

test("frameHistogram/histogramDistance: quadros iguais 0, preto e branco 1, cores diferentes no meio", () => {
  const black = frameHistogram(solid(0, 0, 0));
  const white = frameHistogram(solid(255, 255, 255));
  const red = frameHistogram(solid(250, 10, 10));
  const blue = frameHistogram(solid(10, 10, 250));
  assert.equal(histogramDistance(black, frameHistogram(solid(3, 3, 3))), 0);
  assert.equal(histogramDistance(black, white), 1);
  assert.ok(Math.abs(histogramDistance(red, blue) - 2 / 3) < 1e-6);
  assert.equal(frameHistogram(new Uint8ClampedArray(0)).length, 48);
});

test("detectSceneChanges: troca brusca dentro do clipe; flash junta na maior; clipes diferentes não se comparam", () => {
  const dark = frameHistogram(solid(10, 10, 10));
  const light = frameHistogram(solid(240, 240, 240));
  const red = frameHistogram(solid(250, 10, 10));
  const frames: SceneFrame[] = [
    { t: 0, clipId: "a", histogram: dark },
    { t: 0.25, clipId: "a", histogram: dark },
    { t: 0.5, clipId: "a", histogram: light },
    { t: 0.75, clipId: "a", histogram: red },
    { t: 1, clipId: "a", histogram: red },
    { t: 3, clipId: "a", histogram: red },
    { t: 3.25, clipId: "b", histogram: dark },
  ];
  const splits = detectSceneChanges(frames);
  assert.deepEqual(splits.map((split) => split.at), [0.5]);
  assert.equal(splits[0].score, 1);
  assert.deepEqual(
    sceneSampleTimes({ start: 2, in: 1, duration: 1 }).map((s) => [s.source, s.timeline]),
    [
      [1, 2],
      [1.25, 2.25],
      [1.5, 2.5],
      [1.75, 2.75],
    ],
  );
});

/* ---------------- montagem ---------------- */

test("mergeIntervals junta trechos sobrepostos e colados", () => {
  assert.deepEqual(mergeIntervals([{ start: 3, end: 4 }, { start: 1, end: 2 }, { start: 1.5, end: 2.5 }, { start: 4, end: 5 }]), [
    { start: 1, end: 2.5 },
    { start: 3, end: 5 },
  ]);
});

const cut = (start: number, end: number): CutRange => ({ start, end, reason: "silence", label: "" });

test("applyCuts: recorta os clipes, junta a partir de 0 e cada instante continua mostrando o mesmo quadro do arquivo", () => {
  const before = reels([w("antes", 1.6, 2.4), w("some", 2.45, 2.8), w("depois", 3.5, 3.8), w("fim", 8, 8.4)]);
  const result = applyCuts(before, [cut(2, 3), cut(7, 7.5)]);
  const after = result.doc;
  assert.deepEqual(
    after.video!.clips.map((clip) => [clip.id, clip.assetId === A ? "A" : "B", clip.start, clip.in, clip.duration]),
    [
      ["clipe", "A", 0, 0, 2],
      ["clipe-3", "A", 2, 3, 3],
      ["clipe-2", "B", 5, 0, 1],
      ["clipe-4", "B", 6, 1.5, 3],
    ],
  );
  assert.equal(after.video!.duration, 9);
  assert.equal(result.removedSeconds, 1.5);
  // Mesmo quadro de origem antes e depois (tempo original → tempo novo).
  for (const [original, remapped] of [
    [1, 1],
    [3.5, 2.5],
    [6.2, 5.2],
    [8, 6.5],
    [10.4, 8.9],
  ]) {
    const was = clipAt(before.video!, original)!;
    const now = clipAt(after.video!, remapped)!;
    assert.equal(now.clip.assetId, was.clip.assetId, `t=${original}`);
    assert.ok(Math.abs(now.sourceTime - was.sourceTime) < 1e-6, `t=${original}: ${now.sourceTime} ≠ ${was.sourceTime}`);
  }
  // Legenda no tempo novo: a palavra no corte sai, a que atravessa a borda encolhe.
  assert.deepEqual(after.video!.captions!.words, [w("antes", 1.6, 2), w("depois", 2.5, 2.8), w("fim", 6.5, 6.9)]);
  assert.match(result.notes.join(" "), /1 palavra\(s\) da legenda estavam nos trechos cortados/);
  // Template da marca refeito na duração nova (chamada final nos últimos 3 s).
  const cta = after.pages[0].layers.find((layer) => layer.time && layer.time.end === 9 && layer.time.start === 6);
  assert.ok(cta, "chamada final deveria ir para 6–9 s");
  assert.doesNotThrow(() => parseSceneDocument(after));
  assert.equal(before.video!.duration, 10.5, "o original não muda");
});

test("applyCuts: pedaço curto entre cortes sai junto; buraco entre clipes fecha; divisão de cena mantém o conteúdo", () => {
  const base = reels();
  const tiny = applyCuts(base, [cut(2, 3), cut(3.1, 4)]);
  assert.equal(tiny.doc.video!.duration, 8.5);
  assert.match(tiny.notes.join(" "), /1 pedaço\(s\) com menos de 0,25 s/);

  const holed = parseSceneDocument({ ...base, video: { ...base.video!, clips: [base.video!.clips[0], { ...base.video!.clips[1], start: 7, duration: 3.5 }] } });
  const closed = applyCuts(holed, [cut(1, 2)]);
  assert.deepEqual(closed.doc.video!.clips.map((clip) => [clip.start, clip.duration]), [
    [0, 1],
    [1, 4],
    [5, 3.5],
  ]);

  const split = applyCuts(base, [], [{ at: 2.5, score: 0.9 }, { at: 6.1, score: 0.8 }]);
  assert.deepEqual(split.doc.video!.clips.map((clip) => [clip.start, clip.in, clip.duration]), [
    [0, 0, 2.5],
    [2.5, 2.5, 3.5],
    [6, 0, 4.5],
  ]);
  assert.equal(split.doc.video!.duration, 10.5);
  assert.deepEqual(split.splits.map((item) => item.at), [2.5], "6,1 s fica a menos de 0,25 s da borda do clipe");
  assert.deepEqual(split.doc.video!.captions, base.video!.captions);
});

test("applyCuts: clipe original curto, longe dos cortes, fica (achado da revisão independente)", () => {
  const base = reels();
  const three = parseSceneDocument({
    ...base,
    video: {
      ...base.video!,
      duration: 9.2,
      clips: [
        { id: "clipe", assetId: A, start: 0, in: 0, duration: 5 },
        { id: "curto", assetId: B, start: 5, in: 0, duration: 0.2 },
        { id: "final", assetId: B, start: 5.2, in: 1, duration: 4 },
      ],
      captions: undefined,
    },
    template: undefined,
    pages: [{ id: "video", layers: [] }],
  });
  const result = applyCuts(three, [cut(1, 2)]);
  assert.deepEqual(result.doc.video!.clips.map((clip) => [clip.id, clip.duration]), [
    ["clipe", 1],
    ["clipe-2", 3],
    ["curto", 0.2],
    ["final", 4],
  ]);
  assert.doesNotMatch(result.notes.join(" "), /pedaço/);
});

test("planAutoCuts: clipe sem áudio (B-roll) ou com volume 0 nunca é cortado por silêncio (achado da revisão independente)", () => {
  const base = reels();
  // Clipe A com fala até 5,6 s; clipe B (6–10,5 s) mudo: silêncio digital no áudio mixado.
  const e = energy(10.5, [[0, 5.6, -15], [6, 10.5, -100]]);
  const options = { silences: true, retakes: false, scenes: false };
  const plan = planAutoCuts(base, { energy: e, frames: [], options, mutedClipIds: ["clipe-2"] });
  assert.deepEqual(plan.cuts.map((item) => [item.start, item.end]), [[5.75, 6]]);
  assert.equal(plan.doc!.video!.clips.length, 2);
  assert.equal(plan.doc!.video!.clips[1].duration, 4.5);
  assert.match(plan.notes.join(" "), /1 clipe\(s\) sem áudio \(ou com volume 0\) ficam fora/);
  // Volume 0 no documento já basta (sem a lista do navegador).
  const quiet = parseSceneDocument({ ...base, video: { ...base.video!, clips: [base.video!.clips[0], { ...base.video!.clips[1], volume: 0 }] } });
  assert.equal(planAutoCuts(quiet, { energy: e, frames: [], options }).doc!.video!.clips.at(-1)!.duration, 4.5);
});

test("refineSceneChange: quadros a 30/s acham a troca exata entre duas amostras", () => {
  const dark = frameHistogram(solid(10, 10, 10));
  const light = frameHistogram(solid(240, 240, 240));
  const split = { at: 8, score: 1, from: 7.75 };
  const dense: SceneFrame[] = [];
  for (let i = 0; i <= 7; i += 1) {
    const t = Math.round((7.75 + i / 30) * 1000) / 1000;
    dense.push({ t, clipId: "a", histogram: t >= 7.9 ? light : dark });
  }
  assert.equal(refineSceneChange(split, dense).at, 7.917);
  // Transição suave (nenhum par passa do limiar): fica o ponto original.
  assert.equal(refineSceneChange(split, [{ t: 7.75, clipId: "a", histogram: dark }, { t: 7.8, clipId: "a", histogram: dark }]).at, 8);
  // No plano, os quadros densos refinam a divisão.
  const frames: SceneFrame[] = [
    { t: 7.5, clipId: "clipe-2", histogram: dark },
    { t: 7.75, clipId: "clipe-2", histogram: dark },
    { t: 8, clipId: "clipe-2", histogram: light },
  ];
  const plan = planAutoCuts(reels(), { energy: null, frames, denseFrames: dense.map((frame) => ({ ...frame, clipId: "clipe-2" })), options: { silences: false, retakes: false, scenes: true } });
  assert.deepEqual(plan.splits.map((item) => item.at), [7.917]);
});

test("applyCuts: respeita 40 clipes (sai o menor corte) e recusa vídeo com menos de 1 s", () => {
  const long = reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 100 }], "");
  const many = Array.from({ length: 60 }, (_, i) => cut(1 + i * 1.5, 1.3 + i * 1.5 + (i === 0 ? 0.2 : 0)));
  const result = applyCuts(long, many);
  assert.ok(result.doc.video!.clips.length <= 40);
  assert.match(result.notes.join(" "), /Limite de 40 clipes: 21 corte\(s\) menor\(es\)/);
  assert.ok(result.cuts.some((item) => item.end - item.start > 0.45), "o maior corte fica");
  assert.throws(() => applyCuts(reels(), [cut(0, 10)]), /menos de 1 s/);
});

/* ---------------- plano e proposta da F5 ---------------- */

test("planAutoCuts: explica cada regra (sem áudio, sem legenda, legenda do roteiro, nada a cortar)", () => {
  const options = { silences: true, retakes: true, scenes: true };
  const silent = planAutoCuts(reels(), { energy: null, frames: [], options });
  assert.equal(silent.doc, null);
  assert.match(silent.notes.join(" "), /não tem áudio/);

  const talking = energy(10.5, [[0, 10.5, -15]]);
  const noCaptions = { ...reels(), video: { ...reels().video! } };
  delete noCaptions.video.captions;
  assert.match(planAutoCuts(noCaptions, { energy: talking, frames: [], options }).notes.join(" "), /não tem legenda/);

  const fromScript = reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 6 }, { assetId: B, duration: 4.5 }], "olha esse fone incrível por um preço justo");
  const quiet = energy(10.5, [[0, 3, -15]]);
  const plan = planAutoCuts(fromScript, { energy: quiet, frames: [], options: { silences: false, retakes: true, scenes: false } });
  assert.match(plan.notes.join(" "), /caem em silêncio \(parece a legenda do roteiro/);

  // Troca de cena dentro de um silêncio cortado: o corte já separa as cenas.
  const dark = frameHistogram(solid(10, 10, 10));
  const light = frameHistogram(solid(240, 240, 240));
  const frames: SceneFrame[] = [
    { t: 2.75, clipId: "clipe", histogram: dark },
    { t: 3, clipId: "clipe", histogram: light },
    { t: 4.5, clipId: "clipe", histogram: light },
    { t: 4.75, clipId: "clipe", histogram: dark },
  ];
  const withPause = planAutoCuts(reels(), { energy: energy(10.5, [[0, 2, -15], [4, 10.5, -15]]), frames, options: { silences: true, retakes: false, scenes: true } });
  assert.deepEqual(withPause.splits.map((split) => split.at), [4.75]);
  assert.match(withPause.notes.join(" "), /Mudança de cena: 2 ponto\(s\); 1 divide o clipe ali \(nada é apagado\); 1 cai dentro ou na borda de um corte/);

  const nothing = planAutoCuts(reels(), { energy: talking, frames: [], options: { silences: true, retakes: false, scenes: true } });
  assert.equal(nothing.doc, null);
  assert.match(nothing.notes.join(" "), /Nenhuma pausa/);
  assert.match(nothing.notes.join(" "), /nenhuma troca brusca/);
});

test("proposta da F5: cortes passam pelo Executor e pelo Verifier e mostram o que muda (sem permissão de marca)", () => {
  const words = [...phrase("esse fone é", 0.5), ...phrase("esse fone é muito bom", 1.7), ...phrase("compre agora", 4)];
  const doc = reels(words);
  const e = energy(10.5, [[0.4, 3.2, -15], [3.9, 4.7, -15], [6, 10.5, -15]]);
  const proposal = proposeAdjustment(doc, { action: "auto-cuts", analysis: { energy: e, frames: [], options: { silences: true, retakes: true, scenes: false } } }, { allowBrand: false });
  assert.equal(proposal.title, "Cortes automáticos");
  assert.equal(proposal.applicable, true, JSON.stringify(proposal.checks));
  assert.deepEqual(proposal.checks.filter((check) => check.severity === "error"), []);
  assert.deepEqual(
    proposal.segments!.cuts.map((item) => [item.reason, item.start, item.end]),
    [
      ["retake", 0.45, 1.65],
      ["silence", 3.35, 3.75],
      ["silence", 4.85, 5.85],
    ],
  );
  const video = proposal.changes.find((change) => change.kind === "video.update");
  assert.match(video!.label, /clipes \(2 → \d+\)/);
  assert.match(video!.label, /duração \(10,5 s → 7,8 s\)/);
  assert.match(video!.label, /legenda \(10 → 7 palavras\)/);
  // A frase que ficou começa logo no início e as palavras seguem em ordem.
  const kept = proposal.doc.video!.captions!.words;
  assert.equal(kept[0].text, "esse");
  assert.equal(kept[0].start, 0.5, "a tentativa que ficou entra no lugar da que saiu");
  // O pedaço de 0,15 s entre o silêncio e o fim do primeiro clipe saiu junto.
  assert.match(proposal.notes.join(" "), /1 pedaço\(s\) com menos de 0,25 s/);
  assert.deepEqual(kept.map((word) => word.text), ["esse", "fone", "é", "muito", "bom", "compre", "agora"]);
  assert.equal(doc.video!.duration, 10.5, "a peça aberta não muda");

  const none = proposeAdjustment(doc, { action: "auto-cuts", analysis: { energy: energy(10.5, [[0, 10.5, -15]]), frames: [], options: { silences: true, retakes: false, scenes: false } } }, { allowBrand: false });
  assert.equal(none.applicable, false);
  assert.equal(none.segments, undefined);
  assert.match(none.notes.join(" "), /Nenhuma pausa/);
});

test("proposta da F5: cortes que zerariam o vídeo viram erro sem documento inválido", () => {
  const doc: SceneDocument = reels();
  const proposal = proposeAdjustment(doc, { action: "auto-cuts", analysis: { energy: energy(10.5, [[0, 0.3, -15]], -80), frames: [], options: { silences: true, retakes: false, scenes: false } } }, { allowBrand: false });
  assert.equal(proposal.applicable, false);
  assert.match(proposal.checks[0].message, /menos de 1 s/);
  assert.equal(proposal.doc, doc);
});
