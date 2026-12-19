import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  InMemoryWebhookIdempotencyStore,
  computeHmacSha256Hex,
  createPkcePair,
  decryptToken,
  encryptToken,
  evaluateRequiredEnv,
  fetchWithRetry,
  generateOAuthState,
  isStateExpired,
  isTimestampWithinTolerance,
  verifyHmacSha256Hex,
  verifyOAuthState,
} from "../../../src/lib/integrations/core/index.ts";

test("core: AES-256-GCM roundtrip e rejeição de adulteração", () => {
  const key = randomBytes(32);
  const keyring = { activeKeyId: "k1", keys: { k1: key } };
  const ctx = {
    scope: "integrations-core",
    provider: "stripe",
    organizationId: "org_123",
    externalAccountId: "acct_456",
  };
  const envelope = encryptToken("secret_token_value", ctx, keyring);
  assert.equal(decryptToken(envelope, ctx, keyring), "secret_token_value");
  assert.throws(() =>
    decryptToken(envelope, { ...ctx, externalAccountId: "acct_other" }, keyring),
  );
});

test("core: OAuth state timing-safe, TTL e PKCE S256", () => {
  const state = generateOAuthState();
  assert.equal(verifyOAuthState(state, state), true);
  assert.equal(verifyOAuthState(state, state + "x"), false);
  assert.equal(verifyOAuthState(state, null), false);
  assert.equal(isStateExpired(1000, 5000, 4000), false);
  assert.equal(isStateExpired(1000, 5000, 7000), true);

  const pkce = createPkcePair();
  assert.equal(pkce.codeChallengeMethod, "S256");
  assert.ok(pkce.codeVerifier.length >= 43);
  assert.ok(pkce.codeChallenge.length >= 43);
  assert.notEqual(pkce.codeVerifier, pkce.codeChallenge);
});

test("core: webhook HMAC timing-safe, janela de replay e idempotência", async () => {
  const secret = "whsec_test_1234567890";
  const body = JSON.stringify({ id: "evt_1", type: "payment.succeeded" });
  const sig = computeHmacSha256Hex(body, secret);

  assert.equal(verifyHmacSha256Hex(body, secret, sig), true);
  assert.equal(verifyHmacSha256Hex(body, secret, `sha256=${sig}`), true);
  assert.equal(verifyHmacSha256Hex(body + " ", secret, sig), false);
  assert.equal(verifyHmacSha256Hex(body, secret, "invalid"), false);

  const now = 1_700_000_000_000;
  assert.equal(isTimestampWithinTolerance(1_700_000_000 - 60, 300, now), true);
  assert.equal(isTimestampWithinTolerance(1_700_000_000 - 600, 300, now), false);

  const store = new InMemoryWebhookIdempotencyStore();
  assert.equal(await store.hasProcessed("stripe", "evt_1"), false);
  await store.markProcessed("stripe", "evt_1");
  assert.equal(await store.hasProcessed("stripe", "evt_1"), true);
  assert.equal(await store.hasProcessed("shopify", "evt_1"), false);
});

test("core: evaluateRequiredEnv identifica chaves configuradas e ausentes", () => {
  const res = evaluateRequiredEnv(
    { A: "valor", B: "   ", C: undefined },
    ["A", "B", "C", "D"],
  );
  assert.deepEqual(res.configured, ["A"]);
  assert.deepEqual(res.missing, ["B", "C", "D"]);
});

test("core: fetchWithRetry faz retry em 429/503 e respeita sucesso posterior", async () => {
  let calls = 0;
  const slept: number[] = [];
  const res = await fetchWithRetry(
    "https://example.com/api",
    {},
    {
      maxRetries: 2,
      baseDelayMs: 10,
      sleep: async (ms) => {
        slept.push(ms);
      },
      fetch: async () => {
        calls++;
        if (calls === 1) {
          return new Response("busy", { status: 429, headers: { "retry-after": "0" } });
        }
        return new Response("ok", { status: 200 });
      },
    },
  );
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.equal(slept.length, 1);
  assert.equal(slept[0], 0);
});
