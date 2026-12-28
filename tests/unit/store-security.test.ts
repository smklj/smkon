import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { safeHttpUrl, safeOrderCode } from "../../src/lib/security/url-safety.ts";
import {
  checkStoreRateLimit,
  createVerifiedOrderCookieValue,
  hasValidOrderAccessCookie,
  sha256Hex,
  timingSafeHexEqual,
} from "../../src/lib/security/store-security.ts";
import { consumeStoreRateLimit } from "../../src/lib/security/store-rate-limit.ts";
import { verifyMercadoPagoWebhook } from "../../src/lib/integrations/mercado-pago/validator.ts";

test("Segurança URL: aceita https/http e bloqueia javascript/data/protocol-relative XSS", () => {
  assert.equal(safeHttpUrl("https://shopee.com.br/item"), "https://shopee.com.br/item");
  assert.equal(safeHttpUrl("http://localhost:3000/ok"), "http://localhost:3000/ok");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeHttpUrl("//evil.example.com/phish"), null);
  assert.equal(safeHttpUrl(""), null);
});

test("Segurança Pedido: normaliza código válido e rejeita injeção/path traversal", () => {
  assert.equal(safeOrderCode("smk-abc1234"), "SMK-ABC1234");
  assert.equal(safeOrderCode("SMK-261125-1234"), "SMK-261125-1234");
  assert.equal(safeOrderCode("../etc/passwd"), null);
  assert.equal(safeOrderCode("SMK-12"), null);
});

test("Segurança Acesso Pedido: token bruto (checkout) e HMAC verificado (email) validam em tempo constante", () => {
  const rawToken = "a".repeat(48);
  const accessHash = sha256Hex(rawToken);

  assert.equal(
    hasValidOrderAccessCookie({
      orderCode: "SMK-TEST999",
      accessTokenHash: accessHash,
      customerEmail: "buyer@smkon.com.br",
      cookieValue: rawToken,
    }),
    true,
  );

  const verifiedCookie = createVerifiedOrderCookieValue("SMK-TEST999", "buyer@smkon.com.br");
  assert.equal(
    hasValidOrderAccessCookie({
      orderCode: "SMK-TEST999",
      accessTokenHash: accessHash,
      customerEmail: "buyer@smkon.com.br",
      cookieValue: verifiedCookie,
    }),
    true,
  );

  assert.equal(
    hasValidOrderAccessCookie({
      orderCode: "SMK-TEST999",
      accessTokenHash: accessHash,
      customerEmail: "attacker@smkon.com.br",
      cookieValue: verifiedCookie,
    }),
    false,
  );

  assert.equal(timingSafeHexEqual(accessHash, accessHash), true);
  assert.equal(timingSafeHexEqual("deadbeef", "deadbeee"), false);
});

test("Segurança Rate Limit: bloqueia após atingir limite e retorna retryAfterSec", () => {
  const key = `test-bucket-${Date.now()}`;
  const t0 = 1_700_000_000_000;
  assert.equal(checkStoreRateLimit(key, 2, 60_000, t0).allowed, true);
  assert.equal(checkStoreRateLimit(key, 2, 60_000, t0 + 1000).allowed, true);
  const blocked = checkStoreRateLimit(key, 2, 60_000, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 50);
  assert.equal(checkStoreRateLimit(key, 2, 60_000, t0 + 61_000).allowed, true);
});

test("Mercado Pago Webhook: rejeita timestamp não numérico (NaN bypass)", () => {
  const secret = "test_secret_123456";
  const manifest = "id:123;request-id:req;ts:NaN;";
  const v1 = createHmac("sha256", secret).update(manifest).digest("hex");
  const ok = verifyMercadoPagoWebhook({
    xSignatureHeader: `ts=NaN,v1=${v1}`,
    xRequestIdHeader: "req",
    dataId: "123",
    webhookSecret: secret,
  });
  assert.equal(ok, false);
});

test("Segurança Rate Limit Persistente: usa RPC quando disponível e faz fallback para tabela/memória", async () => {
  const subject = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
  const expectedHash = sha256Hex(subject.toLowerCase());
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];

  const rpcClient = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: [{ allowed: false, retry_after_seconds: 95 }], error: null };
    },
    from: () => {
      throw new Error("não deveria cair na tabela quando RPC respondeu");
    },
  };

  const blocked = await consumeStoreRateLimit(
    { scope: "store_checkout", subject, maxRequests: 15, windowMs: 300_000, now: 1_750_000_000_000 },
    rpcClient,
  );
  assert.deepEqual(blocked, { allowed: false, retryAfterSec: 95, backend: "postgres_rpc" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "rate_limit_consume_store");
  assert.equal(calls[0].args.p_subject, expectedHash);

  // Fallback para tabela `rate_limit_buckets` quando RPC ainda não existe (42883)
  let upsertedHits = 0;
  const tableClient = {
    rpc: async () => ({ data: null, error: { code: "42883", message: "function rate_limit_consume_store does not exist" } }),
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { hits: 10 }, error: null }),
            }),
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        upsertedHits = Number(row.hits ?? 0);
        return { error: null };
      },
    }),
  };

  const tableBlocked = await consumeStoreRateLimit(
    { scope: "store_order_verify", subject: `${subject}:SMK-999`, maxRequests: 10, windowMs: 300_000, now: 1_750_000_010_000 },
    tableClient,
  );
  assert.equal(tableBlocked.allowed, false);
  assert.equal(tableBlocked.backend, "postgres_table");
  assert.equal(upsertedHits, 11);

  // Fallback para memória quando não há cliente de serviço
  const memOk = await consumeStoreRateLimit(
    { scope: "store_support_ticket", subject: `mem-${subject}`, maxRequests: 8, windowMs: 600_000, now: 1_750_000_020_000 },
    null,
  );
  assert.deepEqual(memOk, { allowed: true, retryAfterSec: 0, backend: "memory" });
});

test("Mercado Pago Webhook: fail-closed quando segredo está ausente ou em branco", () => {
  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal(
    verifyMercadoPagoWebhook({
      xSignatureHeader: `ts=${nowSec},v1=${"a".repeat(64)}`,
      xRequestIdHeader: "req_fail_closed",
      dataId: "12345",
      webhookSecret: "",
    }),
    false,
  );
  assert.equal(
    verifyMercadoPagoWebhook({
      xSignatureHeader: `ts=${nowSec},v1=${"a".repeat(64)}`,
      xRequestIdHeader: "req_fail_closed",
      dataId: "12345",
      webhookSecret: "   ",
    }),
    false,
  );
});
