import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyStatus,
  isConnectionTestId,
  metricoolStatus,
  runConnectionTest,
  type FetchLike,
} from "../../src/lib/integrations/connection-test.ts";
import { validateMetricoolCredentials } from "../../src/lib/admin/integration-input.ts";

type Call = { url: string; init?: RequestInit };

function fakeFetch(responder: (call: Call) => Response | Promise<Response>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return responder({ url, init });
    },
  };
}

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let clock = 0;
const now = () => (clock += 25);

test("classifica status HTTP", () => {
  assert.equal(classifyStatus(200), "ok");
  assert.equal(classifyStatus(401), "credential_rejected");
  assert.equal(classifyStatus(403), "credential_rejected");
  assert.equal(classifyStatus(400), "unexpected_status");
  assert.equal(classifyStatus(400, true), "credential_rejected");
  assert.equal(classifyStatus(429), "rate_limited");
  assert.equal(classifyStatus(503), "provider_unavailable");
  assert.equal(isConnectionTestId("mercado_pago"), true);
  assert.equal(isConnectionTestId("qualquer"), false);
});

test("Mercado Pago: GET /users/me com Bearer; detalhes seguros; corpo do provedor não volta", async () => {
  const token = "APP_USR-1234567890123456-segredo";
  const { fetch, calls } = fakeFetch(() => json(200, { id: 1, site_id: "MLB", email: "dono@loja.com", nickname: "LOJA" }));
  const result = await runConnectionTest("mercado_pago", { env: { MERCADO_PAGO_ACCESS_TOKEN: token }, fetch, now });
  assert.equal(result.ok, true);
  assert.equal(result.code, "ok");
  assert.deepEqual(result.details, { modo: "produção", site: "MLB" });
  assert.equal(calls[0].url, "https://api.mercadopago.com/users/me");
  assert.equal((calls[0].init?.headers as Record<string, string>).authorization, `Bearer ${token}`);
  assert.equal(calls[0].init?.method, "GET");
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(token) && !serialized.includes("dono@loja.com") && !serialized.includes("LOJA"));
  assert.ok(result.latencyMs >= 0);
});

test("Mercado Pago: 401 vira credencial recusada", async () => {
  const { fetch } = fakeFetch(() => json(401, { message: "invalid access token APP_USR-xyz" }));
  const result = await runConnectionTest("mercado_pago", { env: { MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-xyz" }, fetch, now });
  assert.equal(result.ok, false);
  assert.equal(result.code, "credential_rejected");
  assert.equal(result.httpStatus, 401);
  assert.ok(!JSON.stringify(result).includes("APP_USR-xyz"));
});

test("sem credencial não chama a rede", async () => {
  const { fetch, calls } = fakeFetch(() => json(200));
  for (const id of ["mercado_pago", "melhor_envio", "gemini", "openai_gateway", "log_drain", "supabase_public", "supabase_service"] as const) {
    const result = await runConnectionTest(id, { env: {}, fetch, now });
    assert.equal(result.code, "missing_credential", id);
  }
  assert.equal(calls.length, 0);
});

test("Melhor Envio usa o mesmo host de produção da cotação da loja", async () => {
  const { fetch, calls } = fakeFetch(() => json(200, { id: "x" }));
  const result = await runConnectionTest("melhor_envio", { env: { MELHOR_ENVIO_TOKEN: "t".repeat(30) }, fetch, now });
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, "https://melhorenvio.com.br/api/v2/me");
  assert.ok((calls[0].init?.headers as Record<string, string>)["user-agent"]);
});

test("Gemini: chave no cabeçalho (não na URL) e 400 do Google conta como chave recusada", async () => {
  const key = "AIzaSy" + "g".repeat(33);
  const { fetch, calls } = fakeFetch(() => json(400, { error: { status: "INVALID_ARGUMENT" } }));
  const result = await runConnectionTest("gemini", { env: { GEMINI_API_KEY: key }, fetch, now });
  assert.equal(result.code, "credential_rejected");
  assert.ok(!calls[0].url.includes(key), "a chave não vai na query string");
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-goog-api-key"], key);
});

test("gateway OpenAI-compatível: /credits valida; 404 cai em /models sem fingir validação", async () => {
  const ok = fakeFetch(() => json(200, { balance: "1" }));
  const verified = await runConnectionTest("openai_gateway", { env: { AI_GATEWAY_API_KEY: "k".repeat(40) }, fetch: ok.fetch, now });
  assert.equal(verified.code, "ok");
  assert.match(ok.calls[0].url, /\/credits$/);

  const fallback = fakeFetch(({ url }) => (url.endsWith("/credits") ? json(404) : json(200, { data: [] })));
  const unverified = await runConnectionTest("openai_gateway", { env: { AI_GATEWAY_API_KEY: "k".repeat(40) }, fetch: fallback.fetch, now });
  assert.equal(unverified.code, "ok_unverified");
  assert.equal(unverified.ok, true);
  assert.match(unverified.message, /primeira chamada/);

  const oidc = await runConnectionTest("openai_gateway", { env: { AI_GATEWAY_API_KEY: "k".repeat(40), AGENT_MODEL_AUTH: "oidc" }, fetch: ok.fetch, now });
  assert.equal(oidc.code, "not_configured");
});

test("falha de rede e timeout são distinguidos", async () => {
  const down: FetchLike = async () => {
    throw new TypeError("fetch failed");
  };
  const unreachable = await runConnectionTest("melhor_envio", { env: { MELHOR_ENVIO_TOKEN: "t".repeat(30) }, fetch: down, now });
  assert.equal(unreachable.code, "unreachable");

  const hang: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  const slow = await runConnectionTest("melhor_envio", { env: { MELHOR_ENVIO_TOKEN: "t".repeat(30) }, fetch: hang, now, timeoutMs: 20 });
  assert.equal(slow.code, "timeout");
});

test("Supabase público: /auth/v1/health com apikey publicável", async () => {
  const { fetch, calls } = fakeFetch(() => json(200, { name: "GoTrue" }));
  const result = await runConnectionTest("supabase_public", {
    env: { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" },
    fetch,
    now,
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, "https://abc.supabase.co/auth/v1/health");
});

test("Supabase servidor e Metricool usam dependências injetadas", async () => {
  const { fetch } = fakeFetch(() => json(200));
  const service = await runConnectionTest("supabase_service", {
    env: { SUPABASE_SECRET_KEY: "sb_secret_x" },
    fetch,
    now,
    supabaseService: async () => ({ ok: false, rejected: true }),
  });
  assert.equal(service.code, "credential_rejected");

  const mc = await runConnectionTest("metricool", { env: {}, fetch, now, metricool: async () => ({ accounts: 3 }) });
  assert.equal(mc.code, "ok");
  assert.deepEqual(mc.details, { contas: 3 });

  const mcRejected = await runConnectionTest("metricool", {
    env: {},
    fetch,
    now,
    metricool: async () => {
      throw new Error("Metricool list providers failed with status 401");
    },
  });
  assert.equal(mcRejected.code, "credential_rejected");
  assert.equal(metricoolStatus(new Error("Metricool credentials not configured for this organization.")), 0);
  assert.equal(metricoolStatus(new Error("boom")), null);
  const unreadable = await runConnectionTest("metricool", {
    env: {},
    fetch,
    now,
    metricool: async () => {
      throw new Error("Token authentication failed.");
    },
  });
  assert.equal(unreadable.code, "stored_credential_unreadable", "chave trocada não vira 'provedor fora do ar'");
});

test("destino de logs recebe um registro de teste sem segredo", async () => {
  const { fetch, calls } = fakeFetch(() => new Response(null, { status: 204 }));
  const result = await runConnectionTest("log_drain", {
    env: { LOG_DRAIN_URL: "https://logs.example.com/in", LOG_DRAIN_TOKEN: "drain-secret", SMKON_ENV: "production" },
    fetch,
    now,
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].init?.method, "POST");
  const body = JSON.parse(String(calls[0].init?.body));
  assert.equal(body.scope, "integrations.connection_test");
  assert.equal(body.env, "production");
  assert.ok(!String(calls[0].init?.body).includes("drain-secret"));
});

test("credencial do Metricool: validação por campo", () => {
  assert.deepEqual(validateMetricoolCredentials({ blogId: " 123456 ", userToken: "A".repeat(32) }), {
    ok: true,
    value: { blogId: "123456", userToken: "A".repeat(32) },
  });
  const empty = validateMetricoolCredentials({ blogId: "", userToken: "" });
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.ok(empty.fieldErrors.blogId && empty.fieldErrors.userToken);
  }
  const bad = validateMetricoolCredentials({ blogId: "abc", userToken: "com espaço no meio do token xx" });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.match(bad.fieldErrors.blogId ?? "", /números/);
    assert.match(bad.fieldErrors.userToken ?? "", /espaços/);
  }
  const extra = validateMetricoolCredentials({ blogId: "1", userToken: "A".repeat(32), organization_id: "x" });
  assert.equal(extra.ok, false, "campo extra é recusado (sem mass assignment)");
  assert.equal(validateMetricoolCredentials(null).ok, false);
});
