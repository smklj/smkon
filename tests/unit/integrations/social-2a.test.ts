import assert from "node:assert/strict";
import test from "node:test";
import { computeHmacSha256Hex } from "../../../src/lib/integrations/core/index.ts";
import {
  SOCIAL_2A_ADAPTERS,
  facebookAdapter,
  instagramAdapter,
  threadsAdapter,
  tiktokSocialAdapter,
  youtubeAdapter,
} from "../../../src/lib/integrations/adapters/social-2a.ts";

test("lote 2A: todos os 5 adapters reportam ready_for_credentials sem env", () => {
  assert.equal(SOCIAL_2A_ADAPTERS.length, 5);
  for (const adapter of SOCIAL_2A_ADAPTERS) {
    const status = adapter.getConfigStatus({});
    assert.equal(status.status, "ready_for_credentials");
    assert.ok(status.missingEnvKeys.length > 0);
  }
});

test("lote 2A: Meta webhook valida HMAC-SHA256 e recusa assinatura inválida", () => {
  const secret = "meta_secret_123";
  const body = JSON.stringify({ object: "instagram", entry: [{ id: "123", time: 1700000000 }] });
  const sig = `sha256=${computeHmacSha256Hex(body, secret)}`;

  const ok = instagramAdapter.verifyWebhookSignature!(body, { "x-hub-signature-256": sig }, secret);
  assert.equal(ok.ok, true);

  const bad = facebookAdapter.verifyWebhookSignature!(body, { "x-hub-signature-256": "sha256=deadbeef" }, secret);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);
});

test("lote 2A: testConnection usa fetch injetado e extrai accountLabel real", async () => {
  const th = await threadsAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ id: "1", username: "smkon" }), { status: 200 }),
  });
  assert.equal(th.ok, true);
  assert.equal(th.accountLabel, "@smkon");

  const tt = await tiktokSocialAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ data: { user: { display_name: "SMKON" } } }), { status: 200 }),
  });
  assert.equal(tt.ok, true);
  assert.equal(tt.accountLabel, "SMKON");

  const yt = await youtubeAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ items: [{ snippet: { title: "Canal SMKON" } }] }), { status: 200 }),
  });
  assert.equal(yt.ok, true);
  assert.equal(yt.accountLabel, "Canal SMKON");
});
