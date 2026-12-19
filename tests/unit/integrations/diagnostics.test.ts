import assert from "node:assert/strict";
import test from "node:test";
import { runSecurityAdminDiagnostics } from "../../../src/lib/integrations/core/diagnostics.ts";

test("diagnostics: retorna 0 em not_implemented e 0 em needs_investigation", () => {
  const summary = runSecurityAdminDiagnostics({});
  assert.equal(summary.total, 16);
  assert.equal(summary.not_implemented, 0);
  assert.equal(summary.needs_investigation, 0);
  assert.equal(summary.ready_for_credentials, 16);
  assert.equal(summary.encryptionKeyConfigured, false);
});

test("diagnostics: detecta chave de criptografia e Stripe operacional", () => {
  const summary = runSecurityAdminDiagnostics({
    INTEGRATION_TOKEN_ENCRYPTION_KEY: "A".repeat(44),
    STRIPE_SECRET_KEY: "sk_live_123456",
    STRIPE_WEBHOOK_SECRET: "whsec_123456",
  });
  assert.equal(summary.encryptionKeyConfigured, true);
  assert.equal(summary.operational, 1);
  assert.equal(summary.ready_for_credentials, 15);
});
