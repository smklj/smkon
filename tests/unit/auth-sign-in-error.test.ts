import assert from "node:assert/strict";
import test from "node:test";
import { classifySignInError } from "../../src/lib/auth/sign-in-error.ts";

test("credencial recusada pelo Auth continua genérica", () => {
  assert.equal(classifySignInError({ name: "AuthApiError", status: 400, code: "invalid_credentials" }), "invalid-credentials");
  assert.equal(classifySignInError({ name: "AuthApiError", status: 400, code: "email_not_confirmed" }), "invalid-credentials");
  assert.equal(classifySignInError({ name: "AuthApiError", status: 422 }), "invalid-credentials");
});

test("limite de requisições do Auth vira rate-limited", () => {
  assert.equal(classifySignInError({ name: "AuthApiError", status: 429 }), "rate-limited");
  assert.equal(classifySignInError({ status: 400, code: "over_request_rate_limit" }), "rate-limited");
});

test("projeto pausado, falha de rede e 5xx viram auth-unavailable", () => {
  assert.equal(classifySignInError({ name: "AuthRetryableFetchError", status: 0 }), "auth-unavailable");
  assert.equal(classifySignInError({ name: "AuthRetryableFetchError", status: 503 }), "auth-unavailable");
  assert.equal(classifySignInError({ name: "AuthUnknownError", status: 540 }), "auth-unavailable");
  assert.equal(classifySignInError({ name: "AuthApiError", status: 500 }), "auth-unavailable");
  assert.equal(classifySignInError({}), "auth-unavailable");
});
