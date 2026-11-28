import { test } from "node:test";
import assert from "node:assert/strict";

import { parseSceneDocument } from "../../src/lib/scene/schema.ts";
import { applyOperation, SceneOperationError } from "../../src/lib/scene/operations.ts";
import {
  captionAt,
  captionBlocks,
  captionsFromScript,
  clipAssetIds,
  clipAt,
  layerVisibleAt,
  overlayKey,
  renderVideoOverlaySvg,
  splitClipAt,
} from "../../src/lib/scene/video.ts";
import { fitToDuration, withClips } from "../../src/lib/scene/video-edit.ts";
import { parseReelsParams, rebuildReelsOverlay, reelsTexts, reelsToScene, REELS_DEFAULTS } from "../../src/lib/scene/templates/smkon-reels.ts";
import { reformatScene } from "../../src/lib/scene/templates/index.ts";
import { renderPageSvg } from "../../src/lib/scene/render.ts";
import type { SceneDocument } from "../../src/lib/scene/types.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const reels = (script = "Olha esse fone incrível por um preço justo") =>
  reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 6 }, { assetId: B, duration: 4.5 }], script);

function raw(doc: SceneDocument) {
  return structuredClone(doc) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

test("schema: vídeo exige linha do tempo; imagem e carrossel não aceitam tempo", () => {
  const doc = reels();
  assert.equal(doc.kind, "video");
  assert.equal(doc.video?.duration, 10.5);
  const noTimeline = raw(doc);
  delete noTimeline.video;
  assert.throws(() => parseSceneDocument(noTimeline), /precisa da linha do tempo/);
  const image = { schema: 1, kind: "image", width: 1080, height: 1080, pages: [{ id: "p", layers: [] }] };
  assert.throws(() => parseSceneDocument({ ...image, video: doc.video }), /só documentos de vídeo/);
  assert.throws(
    () => parseSceneDocument({ ...image, pages: [{ id: "p", layers: [{ id: "t", type: "text", text: "a", font: "body", size: 10, color: "#FFFFFF", x: 0, y: 0, time: { start: 0, end: 1 } }] }] }),
    /janela de tempo só existe em vídeo/,
  );
  const twoPages = raw(doc);
  twoPages.pages.push({ id: "outra", layers: [] });
  assert.throws(() => parseSceneDocument(twoPages), /uma página de sobreposições/);
});

test("schema: clipes não se sobrepõem, cabem na duração e usam vídeo da biblioteca", () => {
  const overlap = raw(reels());
  overlap.video.clips[1].start = 5;
  assert.throws(() => parseSceneDocument(overlap), /se sobrepõem/);
  const beyond = raw(reels());
  beyond.video.clips[1].duration = 9;
  assert.throws(() => parseSceneDocument(beyond), /passa do fim do vídeo/);
  const badAsset = raw(reels());
  badAsset.video.clips[0].assetId = "x";
  assert.throws(() => parseSceneDocument(badAsset), /vídeo da biblioteca inválido/);
  const tooLong = raw(reels());
  tooLong.video.duration = 181;
  assert.throws(() => parseSceneDocument(tooLong), /fora do intervalo/);
  const lateLayer = raw(reels());
  lateLayer.pages[0].layers.find((layer: { id: string }) => layer.id === "cta").time = { start: 9, end: 11 };
  assert.throws(() => parseSceneDocument(lateLayer), /depois do fim do vídeo/);
  // Segundos arredondados a milissegundo.
  const noisy = raw(reels());
  noisy.video.clips[0].duration = 5.99999999;
  noisy.video.clips[1].start = 5.99999999;
  assert.equal(parseSceneDocument(noisy).video?.clips[0].duration, 6);
});

test("schema: legenda em ordem, palavras sem espaço, dentro da duração", () => {
  const bad = (change: (words: { text: string; start: number; end: number }[]) => void) => {
    const doc = raw(reels());
    change(doc.video.captions.words);
    return () => parseSceneDocument(doc);
  };
  assert.throws(bad((w) => (w[1].start = w[0].end - 0.2)), /fora de ordem/);
  assert.throws(bad((w) => (w[0].text = "duas palavras")), /sem espaços/);
  assert.throws(bad((w) => (w[0].end = w[0].start)), /fim deve ser depois/);
  assert.throws(bad((w) => (w[w.length - 1].end = 99)), /fora do intervalo/);
});

test("captionsFromScript cobre o intervalo inteiro, proporcional ao tamanho das palavras", () => {
  const words = captionsFromScript("  Um   fone  incrível ", 1, 4);
  assert.deepEqual(words.map((word) => word.text), ["Um", "fone", "incrível"]);
  assert.equal(words[0].start, 1);
  assert.equal(words[2].end, 4);
  assert.ok(words[2].end - words[2].start > words[0].end - words[0].start, "palavra longa fica mais tempo");
  assert.deepEqual(captionsFromScript("", 0, 3), []);
});

test("blocos de legenda: até 4 palavras, quebra em pausa; palavra ativa no instante", () => {
  const words = [
    { text: "um", start: 0, end: 0.3 },
    { text: "dois", start: 0.3, end: 0.6 },
    { text: "três", start: 0.6, end: 0.9 },
    { text: "quatro", start: 0.9, end: 1.2 },
    { text: "cinco", start: 1.2, end: 1.5 },
    { text: "depois", start: 3, end: 3.4 },
  ];
  assert.deepEqual(captionBlocks(words).map((block) => block.words.length), [4, 1, 1]);
  const track = { style: "hormozi" as const, y: 1500, size: 72, words };
  assert.equal(captionAt(track, 0.95)?.active, 3);
  assert.equal(captionAt(track, 2), null, "pausa sem legenda");
});

test("render do quadro: janelas de tempo e legenda com a palavra ativa destacada", () => {
  const doc = reels("compre agora");
  const start = renderVideoOverlaySvg(doc, 0.2);
  assert.ok(start.includes("ACHADO QUE VALE CADA CENTAVO"), "gancho no começo");
  assert.ok(!start.includes("LINK NA BIO"), "chamada só no fim");
  assert.ok(start.includes('fill="#FFD700">COMPRE</tspan>'), "palavra falada em dourado e caixa alta");
  const end = renderVideoOverlaySvg(doc, 9);
  assert.ok(end.includes("LINK NA BIO") && !end.includes("ACHADO QUE"));
  assert.ok(renderPageSvg(doc).includes("LINK NA BIO"), "sem tempo: todas as camadas (miniatura)");
  assert.notEqual(overlayKey(doc, 0.2), overlayKey(doc, 9));
  assert.equal(layerVisibleAt(doc.pages[0].layers[0], 100), true, "logo o vídeo todo");
  // Texto do usuário escapado também na legenda.
  const xss = reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 3 }], "<script>&");
  assert.ok(renderVideoOverlaySvg(xss, 0.5).includes("&lt;SCRIPT&gt;&amp;"));
});

test("clipAt mapeia o tempo da linha para o tempo do arquivo", () => {
  const doc = reels();
  assert.deepEqual(clipAt(doc.video!, 7)?.sourceTime, 1);
  assert.equal(clipAt(doc.video!, 7)?.clip.assetId, B);
  assert.equal(clipAt(doc.video!, 10.5), null);
  assert.deepEqual(clipAssetIds(doc), [A, B]);
});

test("operações de vídeo: cortar com a tesoura, ajustar, remover e juntar", () => {
  const doc = reels();
  const split = splitClipAt(doc, "clipe", 2.5);
  assert.ok(split);
  assert.deepEqual(
    split.video!.clips.map((clip) => [clip.id, clip.start, clip.in, clip.duration]),
    [["clipe", 0, 0, 2.5], ["clipe-3", 2.5, 2.5, 3.5], ["clipe-2", 6, 0, 4.5]],
  );
  assert.equal(splitClipAt(doc, "clipe", 0.05), null, "perto da borda não corta");
  const trimmed = applyOperation(doc, { op: "video.clip.update", clipId: "clipe-2", patch: { in: 1, duration: 3 } });
  assert.equal(trimmed.video!.clips[1].in, 1);
  assert.throws(() => applyOperation(doc, { op: "video.clip.update", clipId: "clipe", patch: { assetId: B } as never }), /não pode ser alterado/);
  assert.throws(() => applyOperation(doc, { op: "video.clip.update", clipId: "clipe", patch: { duration: 9 } }), /se sobrepõem/);
  const removed = applyOperation(doc, { op: "video.clip.remove", clipId: "clipe" });
  const rippled = withClips(removed, removed.video!.clips, { ripple: true });
  assert.equal(rippled.video!.clips[0].start, 0);
  assert.equal(rippled.video!.duration, 4.5);
  assert.equal(rippled.template?.detached, undefined, "mexer na linha do tempo não solta o template");
  const cta = rippled.pages[0].layers.find((layer) => layer.id === "cta");
  assert.deepEqual(cta?.time, { start: 1.5, end: 4.5 }, "chamada final acompanha o novo fim");
  assert.ok(rippled.video!.captions!.words.every((word) => word.end <= 4.5), "legenda cortada no fim");
  const image = parseSceneDocument({ schema: 1, kind: "image", width: 10 * 108, height: 1080, pages: [{ id: "p", layers: [] }] });
  assert.throws(() => applyOperation(image, { op: "video.clip.remove", clipId: "x" }), SceneOperationError);
});

test("fitToDuration sem template: janelas e legenda cortadas", () => {
  const edited = applyOperation(reels(), { op: "layer.update", pageId: "video", layerId: "hook", patch: { text: "Outro" } });
  assert.equal(edited.template?.detached, true);
  const shorter = fitToDuration(withClips(edited, [{ ...edited.video!.clips[0], duration: 2 }]), 2);
  assert.equal(shorter.video!.duration, 2);
  for (const layer of shorter.pages[0].layers) if (layer.time) assert.ok(layer.time.end <= 2 && layer.time.start < layer.time.end);
});

test("template reels: formatos refazem a camada de cima e mantêm clipes e legenda", () => {
  const doc = reels();
  assert.deepEqual(reelsTexts(doc), { hook: REELS_DEFAULTS.hook, cta: REELS_DEFAULTS.cta });
  const square = reformatScene(doc, "1:1");
  assert.equal(square.via, "template");
  assert.deepEqual([square.doc.width, square.doc.height], [1080, 1080]);
  assert.deepEqual(square.doc.video!.clips, doc.video!.clips);
  assert.equal(square.doc.video!.captions!.words.length, doc.video!.captions!.words.length);
  const renamed = rebuildReelsOverlay(doc, { cta: "CUPOM NA BIO", captionStyle: "viral_neon" });
  assert.equal(reelsTexts(renamed!).cta, "CUPOM NA BIO");
  assert.equal(renamed!.video!.captions!.style, "viral_neon");
  assert.throws(() => parseReelsParams({ hook: "" }), /Gancho/);
  assert.throws(() => reelsToScene(REELS_DEFAULTS, []), /ao menos um vídeo/);
  const long = reelsToScene(REELS_DEFAULTS, [{ assetId: A, duration: 150 }, { assetId: B, duration: 100 }]);
  assert.equal(long.video!.duration, 180, "corta no limite de 180 s");
});
