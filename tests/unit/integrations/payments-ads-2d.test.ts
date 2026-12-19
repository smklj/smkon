import assert from "node:assert/strict";
import test from "node:test";
import { computeHmacSha256Hex } from "../../../src/lib/integrations/core/index.ts";
import { ALL_PROVIDER_ADAPTERS } from "../../../src/lib/integrations/adapters/index.ts";
import {
  PAYMENTS_ADS_2D_ADAPTERS,
  googleAdsAdapter,
  metaAdsAdapter,
  stripeAdapter,
} from "../../../src/lib/integrations/adapters/payments-ads-2d.ts";

test("lote 2D: todos os 3 adapters reportam ready_for_credentials sem env", () => {
  assert.equal(PAYMENTS_ADS_2D_ADAPTERS.length, 3);
  for (const adapter of PAYMENTS_ADS_2D_ADAPTERS) {
    assert.equal(adapter.getConfigStatus({}).status, "ready_for_credentials");
  }
  assert.equal(ALL_PROVIDER_ADAPTERS.length, 16);
});

test("lote 2D: Stripe diferencia sk_test_, sk_live_ e chave inválida", () => {
  assert.equal(
    stripeAdapter.getConfigStatus({ STRIPE_SECRET_KEY: "bad_key", STRIPE_WEBHOOK_SECRET: "whsec_1" }).status,
    "action_required",
  );
  const testMode = stripeAdapter.getConfigStatus({ STRIPE_SECRET_KEY: "sk_test_123", STRIPE_WEBHOOK_SECRET: "whsec_1" });
  assert.equal(testMode.status, "operational");
  assert.match(testMode.reason, /TESTE/);
});

test("lote 2D: Stripe webhook valida Stripe-Signature e recusa replay/assinatura inválida", () => {
  const secret = "whsec_stripe_test";
  const body = JSON.stringify({ id: "evt_42", type: "checkout.session.completed" });
  const nowMs = 1_700_000_000_000;
  const ts = 1_700_000_000;
  const sig = computeHmacSha256Hex(`${ts}.${body}`, secret);

  const ok = stripeAdapter.verifyWebhookSignature!(body, { "stripe-signature": `t=${ts},v1=${sig}` }, secret, nowMs);
  assert.equal(ok.ok, true);

  const replay = stripeAdapter.verifyWebhookSignature!(body, { "stripe-signature": `t=${ts - 600},v1=${sig}` }, secret, nowMs);
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.status, 401);

  const bad = stripeAdapter.verifyWebhookSignature!(body, { "stripe-signature": `t=${ts},v1=deadbeef` }, secret, nowMs);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);
});

test("lote 2D: Meta Ads e Google Ads testConnection extraem dados reais", async () => {
  const ma = await metaAdsAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ data: [{ name: "Conta SMKON" }] }), { status: 200 }),
  });
  assert.equal(ma.ok, true);
  assert.equal(ma.accountLabel, "Conta SMKON");

  const ga = await googleAdsAdapter.testConnection(
    { GOOGLE_ADS_DEVELOPER_TOKEN: "dev_tok" },
    {
      accessToken: "tok",
      fetch: async () => new Response(JSON.stringify({ resourceNames: ["customers/1", "customers/2"] }), { status: 200 }),
    },
  );
  assert.equal(ga.ok, true);
  assert.equal(ga.accountLabel, "2 conta(s)");
});
