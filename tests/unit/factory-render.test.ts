import { test } from "node:test";
import assert from "node:assert/strict";

import {
  checkRenderOutput,
  classifyRenderError,
  prepareRenderJob,
  RENDER_LIMITS,
  RenderJobError,
  renderStoragePath,
  renderVideoBitrate,
  type ClaimedRender,
  type RenderProbe,
} from "../../src/lib/factory/render.ts";
import { REELS_DEFAULTS, reelsSceneFromClips } from "../../src/lib/scene/templates/smkon-reels.ts";
import type { SceneDocument } from "../../src/lib/scene/types.ts";

const ORG = "11111111-1111-4111-8111-111111111111";
const ITEM = "22222222-2222-4222-8222-222222222222";
const HASH = "a".repeat(64);
const VID_A = "33333333-3333-4333-8333-333333333333";
const VID_B = "44444444-4444-4444-8444-444444444444";

function videoDoc(duration = 10): SceneDocument {
  const half = Math.round((duration / 2) * 1000) / 1000;
  return reelsSceneFromClips(
    REELS_DEFAULTS,
    [
      { id: "clipe", assetId: VID_A, start: 0, in: 0, duration: half },
      { id: "clipe-2", assetId: VID_B, start: half, in: 1, duration: Math.round((duration - half) * 1000) / 1000 },
    ],
    duration,
    "Achado que vale cada centavo",
  );
}

function job(scene: unknown, overrides: Partial<ClaimedRender> = {}): ClaimedRender {
  return { render_id: "r1", organization_id: ORG, content_item_id: ITEM, version: 3, content_hash: HASH, attempts: 1, scene, ...overrides };
}

function probeFor(doc: SceneDocument, overrides: Partial<RenderProbe> = {}): RenderProbe {
  const duration = doc.video!.duration;
  return {
    sizeBytes: 5_000_000,
    durationSeconds: duration + 0.012,
    width: doc.width,
    height: doc.height,
    videoCodec: "avc",
    frames: Math.round(duration * 30),
    audioCodec: "aac",
    audioSampleRate: 48_000,
    ...overrides,
  };
}

test("renderStoragePath: caminho da versão, igual ao que o banco exige; recusa ids fora do padrão", () => {
  assert.equal(renderStoragePath(ORG, ITEM, HASH), `${ORG}/${ITEM}/${HASH}.mp4`);
  assert.throws(() => renderStoragePath("../x", ITEM, HASH), RenderJobError);
  assert.throws(() => renderStoragePath(ORG, ITEM, "A".repeat(64)), RenderJobError);
  assert.throws(() => renderStoragePath(ORG, `${ITEM}/..`, HASH), RenderJobError);
});

test("prepareRenderJob: cena de vídeo válida → documento, caminho e mídias a baixar", () => {
  const doc = videoDoc();
  const prepared = prepareRenderJob(job(JSON.parse(JSON.stringify(doc))));
  assert.equal(prepared.path, `${ORG}/${ITEM}/${HASH}.mp4`);
  assert.deepEqual(prepared.videoIds.sort(), [VID_A, VID_B].sort());
  assert.deepEqual(prepared.imageIds, []);
  assert.equal(prepared.doc.video!.duration, 10);
});

test("prepareRenderJob: cena inválida, imagem e vídeo sem clipes falham de vez (sem nova tentativa)", () => {
  const image = { schema: 1, kind: "image", width: 1080, height: 1080, pages: [{ id: "p", layers: [] }] };
  for (const [scene, code] of [
    [null, "invalid_scene"],
    [{ schema: 1, kind: "video" }, "invalid_scene"],
    [image, "not_a_video"],
  ] as const) {
    assert.throws(() => prepareRenderJob(job(scene)), (error: unknown) => {
      assert.ok(error instanceof RenderJobError);
      assert.equal(error.code, code);
      assert.equal(classifyRenderError(error).retry, false);
      return true;
    });
  }
  const tooLong = { ...videoDoc(), video: { ...videoDoc().video!, duration: 181 } };
  assert.throws(() => prepareRenderJob(job(tooLong)), (error: unknown) => error instanceof RenderJobError && error.code === "invalid_scene");
});

test("renderVideoBitrate: 8 Mb/s em vídeo curto; 180 s ainda cabem em 50 MB com folga", () => {
  assert.equal(renderVideoBitrate(15), RENDER_LIMITS.maxVideoBitrate);
  for (const seconds of [30, 45, 60, 90, 120, 180]) {
    const video = renderVideoBitrate(seconds);
    const bytes = ((video + RENDER_LIMITS.audioBitrate) * seconds) / 8;
    assert.ok(bytes <= RENDER_LIMITS.targetBytes, `${seconds}s → ${bytes} bytes`);
    assert.ok(bytes < RENDER_LIMITS.maxBytes * 0.9);
    assert.ok(video >= RENDER_LIMITS.minVideoBitrate);
    assert.equal(video % 1000, 0);
  }
  assert.ok(renderVideoBitrate(180) > 1_700_000 && renderVideoBitrate(180) < 2_100_000);
  assert.ok(renderVideoBitrate(60, false) > renderVideoBitrate(60, true));
  assert.throws(() => renderVideoBitrate(0), RenderJobError);
  assert.throws(() => renderVideoBitrate(400), (error: unknown) => error instanceof RenderJobError && error.code === "too_long");
});

test("checkRenderOutput: MP4 certo passa; cada desvio vira um problema legível", () => {
  const doc = videoDoc();
  assert.deepEqual(checkRenderOutput(probeFor(doc), doc, "aac"), []);
  assert.deepEqual(checkRenderOutput(probeFor(doc, { audioCodec: null, audioSampleRate: null }), doc, null), []);

  const cases: Array<[Partial<RenderProbe>, string | null, RegExp]> = [
    [{ sizeBytes: 60 * 1024 * 1024 }, "aac", /passa de 50 MB/],
    [{ sizeBytes: 0 }, "aac", /vazio/],
    [{ width: 720 }, "aac", /tamanho 720×1920/],
    [{ videoCodec: "vp9" }, "aac", /H\.264/],
    [{ frames: 299 }, "aac", /299 quadros \(esperados 300\)/],
    [{ durationSeconds: 9.5 }, "aac", /duração/],
    [{ audioCodec: "opus" }, "aac", /pede AAC/],
    [{ audioSampleRate: 44_100 }, "aac", /44100 Hz/],
    [{ audioCodec: null, audioSampleRate: null }, "aac", /áudio em nenhum/],
    [{}, null, /inesperada/],
  ];
  for (const [override, engineAudio, pattern] of cases) {
    const problems = checkRenderOutput(probeFor(doc, override), doc, engineAudio);
    assert.ok(problems.some((problem) => pattern.test(problem)), `${JSON.stringify(override)} → ${problems.join(" | ")}`);
  }
});

test("classifyRenderError: mídia sumida falha de vez; rede e Storage voltam à fila", () => {
  assert.deepEqual(
    { code: classifyRenderError(new Error("Uma imagem do design não está mais disponível na biblioteca.")).code, retry: classifyRenderError(new Error("Uma imagem do design não está mais disponível na biblioteca.")).retry },
    { code: "media_missing", retry: false },
  );
  assert.equal(classifyRenderError(new Error("O navegador não decodifica um dos vídeos do design.")).retry, false);
  assert.equal(classifyRenderError(new Error("Este navegador não consegue codificar vídeo neste tamanho.")).code, "encoder_unavailable");
  const network = classifyRenderError(new Error("upload: fetch failed"));
  assert.equal(network.code, "transient");
  assert.equal(network.retry, true);
  assert.equal(classifyRenderError(new Error("algo novo")).code, "render_error");
  assert.equal(classifyRenderError("texto").retry, true);
  assert.ok(classifyRenderError(new Error("x".repeat(900))).detail.length <= 500);
  const typed = classifyRenderError(new RenderJobError("output_invalid", "MP4 fora do padrão"));
  assert.deepEqual(typed, { code: "output_invalid", detail: "MP4 fora do padrão", retry: false });
});
