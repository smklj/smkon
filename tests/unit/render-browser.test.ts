import { test } from "node:test";
import assert from "node:assert/strict";
import { browserLaunchOptions, H264_PROBE_CODECS } from "../../scripts/render/renderer.ts";

test("render: sem variável usa o Chromium do Playwright", () => {
  assert.deepEqual(browserLaunchOptions({}), {});
  assert.deepEqual(browserLaunchOptions({ SMKON_RENDER_BROWSER: "chromium" }), {});
});

test("render: SMKON_RENDER_BROWSER=chrome usa o Google Chrome (H.264 no Linux)", () => {
  assert.deepEqual(browserLaunchOptions({ SMKON_RENDER_BROWSER: "chrome" }), { channel: "chrome" });
  assert.deepEqual(browserLaunchOptions({ SMKON_RENDER_BROWSER: " Chrome " }), { channel: "chrome" });
});

test("render: valor desconhecido falha em vez de cair num navegador sem H.264", () => {
  assert.throws(() => browserLaunchOptions({ SMKON_RENDER_BROWSER: "firefox" }), /SMKON_RENDER_BROWSER inválido/);
});

test("render: checagem prévia cobre perfis H.264 nível 4.0 (1080×1920 a 30 fps)", () => {
  assert.ok(H264_PROBE_CODECS.length >= 1);
  for (const codec of H264_PROBE_CODECS) assert.match(codec, /^avc1\.[0-9a-f]{4}28$/);
});
