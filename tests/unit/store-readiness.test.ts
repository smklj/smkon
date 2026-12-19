import assert from "node:assert/strict";
import test from "node:test";
import { inspectStoreProviders, storeReadinessChecks } from "../../src/lib/readiness/store-checks.ts";

test("provedores da loja sem variáveis aparecem como não configurados (nunca 'Ativo' falso)", () => {
  const diag = inspectStoreProviders({});
  assert.equal(diag.mercadoPago.mode, "unconfigured");
  assert.equal(diag.melhorEnvio.mode, "unconfigured");
  assert.equal(diag.storeSecurity.mode, "unconfigured");

  const checks = storeReadinessChecks({});
  assert.equal(checks.find((c) => c.id === "mercado-pago")?.status, "off");
  assert.equal(checks.find((c) => c.id === "melhor-envio")?.status, "off");
});

test("Mercado Pago exige token E segredo de webhook HMAC para ficar pronto", () => {
  const partial = inspectStoreProviders({ MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-123456" });
  assert.equal(partial.mercadoPago.mode, "incomplete");
  assert.deepEqual(partial.mercadoPago.missing, ["MERCADO_PAGO_WEBHOOK_SECRET"]);

  const checkPartial = storeReadinessChecks({
    SUPABASE_SECRET_KEY: "sb_secret_ok",
    MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-123456",
  });
  assert.equal(checkPartial.find((c) => c.id === "mercado-pago")?.status, "action");

  const sandbox = inspectStoreProviders({
    MERCADO_PAGO_ACCESS_TOKEN: "TEST-987654",
    MERCADO_PAGO_WEBHOOK_SECRET: "whsec_abcdef123456",
  });
  assert.equal(sandbox.mercadoPago.mode, "sandbox");

  const prod = inspectStoreProviders({
    MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-987654",
    MERCADO_PAGO_WEBHOOK_SECRET: "whsec_abcdef123456",
  });
  assert.equal(prod.mercadoPago.mode, "production");
  assert.ok(!JSON.stringify(prod).includes("APP_USR-987654"), "nunca vaza segredo");
  assert.ok(!JSON.stringify(prod).includes("whsec_abcdef123456"), "nunca vaza segredo do webhook");
});

test("Melhor Envio diferencia sandbox de produção e STORE_TOKEN_ENCRYPTION_KEY valida tamanho", () => {
  const sb = inspectStoreProviders({ MELHOR_ENVIO_TOKEN: "me_tok_123" });
  assert.equal(sb.melhorEnvio.mode, "sandbox");

  const prod = inspectStoreProviders({
    MELHOR_ENVIO_TOKEN: "me_tok_123",
    MELHOR_ENVIO_SANDBOX: "false",
    STORE_TOKEN_ENCRYPTION_KEY: "k".repeat(32),
  });
  assert.equal(prod.melhorEnvio.mode, "production");
  assert.equal(prod.storeSecurity.mode, "production");

  const badKey = inspectStoreProviders({ STORE_TOKEN_ENCRYPTION_KEY: "curta" });
  assert.equal(badKey.storeSecurity.mode, "incomplete");
  assert.deepEqual(badKey.storeSecurity.invalid, ["STORE_TOKEN_ENCRYPTION_KEY"]);
});
