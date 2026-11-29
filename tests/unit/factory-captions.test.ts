import { test } from "node:test";
import assert from "node:assert/strict";

import {
  alignToScript,
  buildAutoCaptions,
  cleanAsrWords,
  dropSilentWords,
  hasSpeechEnergy,
  normalizeToken,
  spokenPriceMentions,
  tokenSimilarity,
  type AsrChunk,
} from "../../src/lib/factory/captions.ts";
import { activeRatio, frameEnergy, peakDb, SILENCE_FLOOR_DB } from "../../src/lib/scene/audio-energy.ts";
import { parseSceneDocument, SCENE_LIMITS } from "../../src/lib/scene/schema.ts";
import { reelsToScene } from "../../src/lib/scene/templates/smkon-reels.ts";

const chunk = (text: string, start: number, end: number | null): AsrChunk => ({ text, timestamp: [start, end] });

/** Áudio de teste: tom de 220 Hz nos trechos dados (16 kHz), silêncio no resto. */
function tone(duration: number, spans: Array<[number, number]>, amplitude = 0.3, rate = 16_000): Float32Array {
  const samples = new Float32Array(Math.ceil(duration * rate));
  for (const [from, to] of spans) {
    for (let i = Math.floor(from * rate); i < Math.min(samples.length, Math.floor(to * rate)); i += 1) {
      samples[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / rate);
    }
  }
  return samples;
}

test("frameEnergy: tom de 0,3 de amplitude ≈ -13,5 dBFS; silêncio no piso", () => {
  const energy = frameEnergy(tone(2, [[0, 1]]), 16_000);
  assert.equal(energy.frameSec, 0.02);
  assert.equal(energy.db.length, 100);
  assert.ok(Math.abs(energy.db[10] - 20 * Math.log10(0.3 / Math.SQRT2)) < 0.2);
  assert.equal(energy.db[80], SILENCE_FLOOR_DB);
  assert.ok(peakDb(energy, 0.5, 0.6) > -20);
  assert.equal(peakDb(energy, 1.2, 1.9), SILENCE_FLOOR_DB);
  assert.equal(activeRatio(energy, -40), 0.5);
  assert.throws(() => frameEnergy(new Float32Array(10), 0));
});

test("hasSpeechEnergy: menos de 2% do tempo com som é 'sem fala'", () => {
  assert.equal(hasSpeechEnergy(frameEnergy(tone(10, [[0, 0.1]]), 16_000)), false);
  assert.equal(hasSpeechEnergy(frameEnergy(tone(10, [[0, 1]]), 16_000)), true);
  assert.equal(hasSpeechEnergy(frameEnergy(new Float32Array(0), 16_000)), false);
});

test("cleanAsrWords: tira espaços, junta pontuação solta e completa fim ausente ou zerado", () => {
  const { words } = cleanAsrWords(
    [chunk(" Olha", 0, 0.4), chunk(" o", 0.4, 0.5), chunk(" preço", 0.5, 0.9), chunk(".", 0.9, 0.95), chunk(" Compra", 1.2, null), chunk(" já", 1.6, 1.8)],
    10,
  );
  // Fim zerado (visto no Whisper antes de um corte): 0,3 s, sem passar da próxima palavra.
  const zero = cleanAsrWords([chunk(" you.", 5.96, 5.96), chunk(" Ask", 6.6, 6.96), chunk(" a", 7, 7), chunk(" b", 7.1, 7.3)], 10).words;
  assert.deepEqual(zero.map((word) => [word.text, word.start, word.end]), [["you.", 5.96, 6.26], ["Ask", 6.6, 6.96], ["a", 7, 7.1], ["b", 7.1, 7.3]]);
  assert.deepEqual(words, [
    { text: "Olha", start: 0, end: 0.4 },
    { text: "o", start: 0.4, end: 0.5 },
    { text: "preço.", start: 0.5, end: 0.9 },
    { text: "Compra", start: 1.2, end: 1.5 },
    { text: "já", start: 1.6, end: 1.8 },
  ]);
});

test("cleanAsrWords: marcas de não-fala saem, inclusive quebradas em pedaços", () => {
  const { words, stats } = cleanAsrWords(
    [chunk(" [Música]", 0, 2), chunk(" Oi", 2, 2.3), chunk(" [Aplausos", 2.3, 2.6), chunk(" fortes]", 2.6, 3), chunk(" (risos)", 3, 3.2), chunk(" ♪", 3.2, 3.4), chunk(" gente", 3.4, 3.8)],
    10,
  );
  assert.deepEqual(words.map((word) => word.text), ["Oi", "gente"]);
  assert.equal(stats.nonSpeech, 5);
});

test("cleanAsrWords: créditos inventados (Amara.org) e laços de repetição saem", () => {
  const credits = ["Legendas", "pela", "comunidade", "Amara.org"].map((text, i) => chunk(` ${text}`, 5 + i * 0.3, 5.3 + i * 0.3));
  const loop = Array.from({ length: 8 }, (_, i) => chunk(" obrigado", 1 + i * 0.2, 1.2 + i * 0.2));
  const { words, stats } = cleanAsrWords([chunk(" Oi", 0, 0.5), ...loop, ...credits], 10);
  assert.deepEqual(words.map((word) => word.text), ["Oi", "obrigado", "obrigado"]);
  assert.equal(stats.hallucinated, 4);
  assert.equal(stats.loops, 6);
  // Repetição curta é fala de verdade: fica.
  const real = cleanAsrWords([chunk(" não", 0, 0.2), chunk(" não", 0.2, 0.4), chunk(" não", 0.4, 0.6)], 10);
  assert.equal(real.words.length, 3);
});

test("cleanAsrWords: uma palavra por item e no máximo 40 caracteres", () => {
  const long = "a".repeat(45);
  const { words, stats } = cleanAsrWords([chunk(" R$ 59", 0, 1), chunk(` ${long}`, 1, 2), chunk(" super-hiper-mega-ultra-power-blaster-turbo", 2, 3)], 10);
  for (const word of words) {
    assert.ok(word.text.length <= SCENE_LIMITS.maxCaptionWordLength, word.text);
    assert.ok(!/\s/.test(word.text));
  }
  assert.deepEqual(words.slice(0, 2).map((word) => word.text), ["R$", "59"]);
  assert.equal(words[0].end, words[1].start);
  assert.equal(words.slice(2, 4).map((word) => word.text).join(""), long);
  assert.ok(stats.split >= 3);
});

test("cleanAsrWords: ordem, sem sobreposição, dentro do vídeo e duração mínima", () => {
  const { words } = cleanAsrWords(
    [chunk(" b", 1, 1.5), chunk(" a", 0.2, 1.2), chunk(" c", 1.5, 1.5), chunk(" fora", 9.99, 10.5), chunk(" depois", 11, 12), chunk(" x", Number.NaN, 1)],
    10,
  );
  assert.deepEqual(words.map((word) => word.text), ["a", "b", "c"]);
  let previous = 0;
  for (const word of words) {
    assert.ok(word.start >= previous - 1e-9);
    assert.ok(word.end > word.start);
    assert.ok(word.end <= 10);
    previous = word.end;
  }
});

test("cleanAsrWords: resultado passa no schema da cena (CaptionTrack válida)", () => {
  const chunks = Array.from({ length: 60 }, (_, i) => chunk(` palavra${i}`, i * 0.15, i * 0.15 + 0.2));
  const { words } = cleanAsrWords(chunks, 9);
  const doc = reelsToScene({ aspectRatio: "9:16", hook: "OI", cta: "LINK NA BIO", captionStyle: "hormozi" }, [{ assetId: "11111111-1111-4111-8111-111111111111", duration: 9 }]);
  doc.video!.captions = { style: "hormozi", y: 1500, size: 72, words };
  assert.doesNotThrow(() => parseSceneDocument(doc));
});

test("dropSilentWords: palavra 'ouvida' no silêncio sai", () => {
  const energy = frameEnergy(tone(4, [[0, 1]]), 16_000);
  const { words, dropped } = dropSilentWords(
    [
      { text: "fala", start: 0.2, end: 0.6 },
      { text: "fantasma", start: 2.5, end: 3 },
    ],
    energy,
  );
  assert.deepEqual(words.map((word) => word.text), ["fala"]);
  assert.equal(dropped, 1);
});

test("normalizeToken e tokenSimilarity", () => {
  assert.equal(normalizeToken("Preço!"), "preco");
  assert.equal(normalizeToken("SMKON."), "smkon");
  assert.equal(tokenSimilarity("preco", "preco"), 1);
  assert.equal(tokenSimilarity("", "a"), 0);
  assert.ok(tokenSimilarity("smkon", "smcon") >= 0.75);
  assert.ok(tokenSimilarity("bolsa", "mesa") < 0.75);
});

test("alignToScript: grafia do roteiro sobre o tempo ouvido; palavras fora do roteiro ficam", () => {
  const heard = [
    { text: "olha", start: 0, end: 0.3 },
    { text: "esse", start: 0.3, end: 0.5 },
    { text: "smcon", start: 0.5, end: 0.9 },
    { text: "tipo", start: 0.9, end: 1.1 },
    { text: "garrafa", start: 1.1, end: 1.5 },
    { text: "termica", start: 1.5, end: 2 },
  ];
  const { words, replaced, skipped } = alignToScript(heard, "Olha esse SMKON: garrafa térmica.");
  assert.equal(skipped, false);
  assert.deepEqual(words.map((word) => word.text), ["Olha", "esse", "SMKON:", "tipo", "garrafa", "térmica."]);
  assert.equal(replaced, 3);
  assert.deepEqual(words.map((word) => [word.start, word.end]), heard.map((word) => [word.start, word.end]));
  // Palavra diferente não é trocada só por estar na mesma posição.
  assert.deepEqual(alignToScript([{ text: "bolsa", start: 0, end: 1 }], "mesa").words[0].text, "bolsa");
  assert.equal(alignToScript([], "x").replaced, 0);
});

test("spokenPriceMentions: avisa preço dito na fala", () => {
  const words = [
    { text: "custa", start: 1, end: 1.3 },
    { text: "R$", start: 1.3, end: 1.5 },
    { text: "59,90", start: 1.5, end: 2 },
    { text: "só", start: 2, end: 2.2 },
    { text: "trinta", start: 8, end: 8.3 },
    { text: "reais", start: 8.3, end: 8.6 },
  ];
  assert.deepEqual(spokenPriceMentions(words), [1.3]);
  assert.deepEqual(spokenPriceMentions([{ text: "10", start: 0, end: 1 }, { text: "reais", start: 1, end: 2 }]), [0]);
  assert.deepEqual(spokenPriceMentions([{ text: "oi", start: 0, end: 1 }]), []);
});

test("buildAutoCaptions: transcrição com fala vira a legenda, com grafia do roteiro e aviso de preço", () => {
  const energy = frameEnergy(tone(6, [[0, 4]]), 16_000);
  const result = buildAutoCaptions({
    chunks: [chunk(" olha", 0, 0.4), chunk(" o", 0.4, 0.5), chunk(" preco", 0.5, 1), chunk(" R$", 1, 1.2), chunk(" 59,90", 1.2, 1.8), chunk(" eco", 4.8, 5.2)],
    duration: 6,
    energy,
    script: "Olha o preço.",
  });
  assert.equal(result.source, "transcription");
  assert.deepEqual(result.words.map((word) => word.text), ["Olha", "o", "preço.", "R$", "59,90"]);
  assert.ok(result.notes.some((note) => note.includes("grafia do roteiro")));
  assert.ok(result.notes.some((note) => note.includes("cita preço em 1,0 s")));
  assert.ok(result.notes.some((note) => note.includes("fora da fala")));
});

test("buildAutoCaptions: sem áudio ou sem fala, fica a legenda atual ou a do roteiro", () => {
  const silent = frameEnergy(new Float32Array(16_000 * 5), 16_000);
  const current = [{ text: "atual", start: 0, end: 1 }];
  const kept = buildAutoCaptions({ chunks: [chunk(" fantasma", 1, 2)], duration: 5, energy: silent, script: "roteiro aqui", current });
  assert.equal(kept.source, "current");
  assert.deepEqual(kept.words, current);
  assert.match(kept.notes[0], /Não há fala.*mantida/);

  const fromScript = buildAutoCaptions({ chunks: null, duration: 5, energy: null, script: "Compra pelo link" });
  assert.equal(fromScript.source, "script");
  assert.deepEqual(fromScript.words.map((word) => word.text), ["Compra", "pelo", "link"]);
  assert.equal(fromScript.words.at(-1)?.end, 5);
  assert.match(fromScript.notes[0], /não tem áudio.*roteiro/);

  const none = buildAutoCaptions({ chunks: null, duration: 5, energy: null, script: "  " });
  assert.equal(none.source, "none");
  assert.deepEqual(none.words, []);
});

test("buildAutoCaptions: transcrição vazia depois da limpeza cai no roteiro", () => {
  const energy = frameEnergy(tone(5, [[0, 5]]), 16_000);
  const result = buildAutoCaptions({ chunks: [chunk(" [Música]", 0, 5)], duration: 5, energy, script: "oi" });
  assert.equal(result.source, "script");
  assert.match(result.notes.at(-1) ?? "", /não achou palavras/);
});

test("buildAutoCaptions: teto de 1500 palavras com aviso", () => {
  const chunks = Array.from({ length: 1600 }, (_, i) => chunk(` p${i}`, i * 0.1, i * 0.1 + 0.08));
  const energy = frameEnergy(tone(170, [[0, 170]]), 16_000);
  const result = buildAutoCaptions({ chunks, duration: 170, energy, script: "" });
  assert.equal(result.words.length, SCENE_LIMITS.maxCaptionWords);
  assert.ok(result.notes.some((note) => note.includes("limite de 1500 palavras")));
});

test("whisper-models: runtime ONNX servido pelo app, só arquivos esperados", async () => {
  const { selfHostedWasmPaths, isWhisperLanguage, isWhisperModel, WHISPER_MODELS } = await import("../../src/lib/factory/whisper-models.ts");
  const cdn = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0/dist/";
  assert.deepEqual(selfHostedWasmPaths({ mjs: `${cdn}ort-wasm-simd-threaded.asyncify.mjs`, wasm: `${cdn}ort-wasm-simd-threaded.asyncify.wasm` }, "https://app.smkon.com"), {
    mjs: "https://app.smkon.com/vendor/ort/ort-wasm-simd-threaded.asyncify.mjs",
    wasm: "https://app.smkon.com/vendor/ort/ort-wasm-simd-threaded.asyncify.wasm",
  });
  assert.equal(selfHostedWasmPaths({ mjs: `${cdn}outro.mjs`, wasm: `${cdn}ort-wasm-simd-threaded.wasm` }, "https://a.b"), null);
  assert.equal(selfHostedWasmPaths("https://cdn/", "https://a.b"), null);
  assert.equal(selfHostedWasmPaths(undefined, "https://a.b"), null);
  assert.ok(isWhisperModel("base") && isWhisperModel("tiny") && !isWhisperModel("large") && !isWhisperModel("toString"));
  assert.ok(isWhisperLanguage("portuguese") && isWhisperLanguage("") && !isWhisperLanguage("klingon"));
  for (const model of Object.values(WHISPER_MODELS)) assert.match(model.id, /^onnx-community\/whisper-[a-z]+_timestamped$/);
});

test("preço na legenda conta como preço sem vínculo (Verifier da F5 e aviso do editor)", async () => {
  const { captionHasUnboundPrice, unboundPriceLayers } = await import("../../src/lib/scene/bindings.ts");
  assert.equal(captionHasUnboundPrice([{ text: "custa" }, { text: "R$" }, { text: "59,90" }]), true);
  assert.equal(captionHasUnboundPrice([{ text: "R$59" }]), true);
  assert.equal(captionHasUnboundPrice([{ text: "Olha" }, { text: "o" }, { text: "preço." }]), false);
  const doc = reelsToScene({ aspectRatio: "9:16", hook: "OI", cta: "LINK NA BIO", captionStyle: "hormozi" }, [{ assetId: "11111111-1111-4111-8111-111111111111", duration: 9 }]);
  assert.deepEqual(unboundPriceLayers(doc), []);
  doc.video!.captions = { style: "hormozi", y: 1500, size: 72, words: [{ text: "só", start: 0, end: 1 }, { text: "R$", start: 1, end: 1.5 }, { text: "10", start: 1.5, end: 2 }] };
  assert.deepEqual(unboundPriceLayers(doc), ["Legenda"]);
});
