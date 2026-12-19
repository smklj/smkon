import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  COMMERCE_2C_ADAPTERS,
  mercadoLivreAdapter,
  shopifyAdapter,
  tiktokShopAffiliateAdapter,
  tiktokShopSellerAdapter,
} from "../../../src/lib/integrations/adapters/commerce-2c.ts";

test("lote 2C: todos os 5 adapters reportam ready_for_credentials sem env", () => {
  assert.equal(COMMERCE_2C_ADAPTERS.length, 5);
  for (const adapter of COMMERCE_2C_ADAPTERS) {
    assert.equal(adapter.getConfigStatus({}).status, "ready_for_credentials");
  }
});

test("lote 2C: TikTok Shop Seller e Affiliate são estritamente separados", () => {
  assert.notEqual(tiktokShopSellerAdapter.id, tiktokShopAffiliateAdapter.id);
  assert.notEqual(tiktokShopSellerAdapter.category, tiktokShopAffiliateAdapter.category);
  assert.notDeepEqual(tiktokShopSellerAdapter.requiredEnvKeys, tiktokShopAffiliateAdapter.requiredEnvKeys);
});

test("lote 2C: Shopify webhook valida HMAC-SHA256 base64 e recusa inválido", () => {
  const secret = "shpss_secret";
  const body = JSON.stringify({ id: 42 });
  const hmac = createHmac("sha256", secret).update(body, "utf8").digest("base64");
  const ok = shopifyAdapter.verifyWebhookSignature!(
    body,
    { "x-shopify-hmac-sha256": hmac, "x-shopify-webhook-id": "wh_1", "x-shopify-topic": "orders/paid" },
    secret,
  );
  assert.equal(ok.ok, true);

  const bad = shopifyAdapter.verifyWebhookSignature!(body, { "x-shopify-hmac-sha256": "invalid" }, secret);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);
});

test("lote 2C: Mercado Livre testConnection extrai nickname", async () => {
  const res = await mercadoLivreAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ nickname: "SMKON_OFICIAL" }), { status: 200 }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.accountLabel, "SMKON_OFICIAL");
});
