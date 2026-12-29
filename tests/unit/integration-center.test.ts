import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  centerSummary,
  groupByCategory,
  integrationCenter,
  maskCredential,
  storeProviderStatus,
  type WorkspaceIntegrations,
} from "../../src/lib/integrations/center.ts";

const KEY = randomBytes(32).toString("base64");
const MP_TOKEN = "APP_USR-1234567890123456-120612-abcdefabcdefabcdefabcdefabcdef12-987654321";
const SECRETS = {
  SUPABASE_SECRET_KEY: "sb_secret_valor_que_nao_pode_vazar_123",
  MERCADO_PAGO_ACCESS_TOKEN: MP_TOKEN,
  MERCADO_PAGO_WEBHOOK_SECRET: "webhook-secret-que-nao-pode-vazar",
  MELHOR_ENVIO_TOKEN: "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.melhor",
  GEMINI_API_KEY: "AIzaSy" + "g".repeat(33),
  INTEGRATION_TOKEN_ENCRYPTION_KEY: KEY,
  LOG_DRAIN_TOKEN: "drain-token-que-nao-pode-vazar",
};
const BASE = {
  NEXT_PUBLIC_SUPABASE_URL: "https://hpplboyysmfcjsnjrdmw.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop",
  NEXT_PUBLIC_SITE_URL: "https://smkon.smkonlj.workers.dev",
};
const byId = (env: Record<string, string>, ws?: WorkspaceIntegrations) =>
  Object.fromEntries(integrationCenter(env, ws).map((item) => [item.id, item]));

test("máscara: segredo nunca revela caracteres; público mostra só prefixo/origem", () => {
  assert.equal(maskCredential("secret", MP_TOKEN), "•••••••• definida");
  assert.equal(maskCredential("workspace", "qualquer"), "•••••••• definida");
  assert.equal(maskCredential("secret", "  "), "não definida");
  assert.equal(maskCredential("build", "https://abc.supabase.co/rest/v1"), "https://abc.supabase.co");
  assert.equal(maskCredential("build", "sb_publishable_abcdefghijklmnop"), "sb_publi…mnop");
  assert.equal(maskCredential("config", "oidc"), "oidc");
});

test("nenhum valor de segredo aparece no catálogo serializado", () => {
  const json = JSON.stringify(integrationCenter({ ...BASE, ...SECRETS, LOG_DRAIN_URL: "https://logs.example.com/ingest?token=abc" }));
  for (const [name, value] of Object.entries(SECRETS)) {
    assert.ok(!json.includes(value), `${name} vazou`);
  }
  assert.ok(!json.includes("token=abc"), "URL do log drain é tratada como segredo");
});

test("ambiente vazio: pendente de credencial, sem teste, e honestidade sobre simulação", () => {
  const items = byId({});
  assert.equal(items.supabase.state, "pending_credential");
  assert.equal(items.supabase.testId, undefined);
  assert.equal(items["mercado-pago"].state, "pending_credential");
  assert.match(items["mercado-pago"].notes.join(" "), /modo simulação/);
  assert.equal(items["mercado-pago"].testId, undefined);
  assert.ok(items["mercado-pago"].testBlockedReason);
  assert.equal(items["melhor-envio"].state, "pending_credential");
  assert.match(items["melhor-envio"].notes.join(" "), /estimada/);
  assert.equal(items.stripe.state, "not_implemented");
  assert.equal(items.email.state, "pending_credential");
  assert.equal(items.analytics.state, "pending_credential");
  assert.equal(items["studio-whisper"].state, "local");
  assert.equal(items["log-drain"].state, "off");
  assert.equal(items.kiwify.state, "off");
});

test("credenciais presentes: conectado e com teste disponível", () => {
  const items = byId({
    ...BASE,
    ...SECRETS,
    RESEND_API_KEY: "re_test_1234567890abcdef",
    STORE_EMAIL_FROM: "SMKON <noreply@smkon.com.br>",
  });
  for (const id of ["supabase", "supabase-service", "site-url", "mercado-pago", "melhor-envio", "gemini", "email", "analytics"]) {
    assert.equal(items[id].state, "connected", id);
  }
  assert.equal(items.supabase.testId, "supabase_public");
  assert.equal(items["supabase-service"].testId, "supabase_service");
  assert.equal(items["mercado-pago"].testId, "mercado_pago");
  assert.equal(items["melhor-envio"].testId, "melhor_envio");
  assert.equal(items.gemini.testId, "gemini");
});

test("Mercado Pago: token malformado é inválido e não libera teste; token TEST- avisa sandbox", () => {
  const bad = byId({ ...BASE, MERCADO_PAGO_ACCESS_TOKEN: "abc", MERCADO_PAGO_WEBHOOK_SECRET: "x".repeat(20) })["mercado-pago"];
  assert.equal(bad.state, "invalid");
  assert.equal(bad.testId, undefined);
  const sandbox = byId({ ...BASE, MERCADO_PAGO_ACCESS_TOKEN: MP_TOKEN.replace("APP_USR", "TEST"), MERCADO_PAGO_WEBHOOK_SECRET: "x".repeat(20) })["mercado-pago"];
  assert.equal(sandbox.state, "connected");
  assert.match(sandbox.notes.join(" "), /sandbox/);
  const noWebhook = byId({ ...BASE, MERCADO_PAGO_ACCESS_TOKEN: MP_TOKEN })["mercado-pago"];
  assert.equal(noWebhook.state, "pending_credential", "sem segredo do webhook o pedido nunca vira pago");
  assert.equal(noWebhook.testId, "mercado_pago", "o token em si pode ser testado");
});

test("ADR-005: gateway OpenAI-compatível, OIDC inválido e sem 'Vercel' nos rótulos", () => {
  const items = byId({ ...BASE, AGENT_MODEL_AUTH: "oidc", AI_GATEWAY_API_KEY: "k".repeat(40) });
  const gateway = items["openai-gateway"];
  assert.equal(gateway.title, "Gateway OpenAI-compatível");
  assert.equal(gateway.state, "invalid");
  assert.equal(gateway.testId, undefined);
  assert.ok(gateway.fields.some((field) => field.name === "AGENT_MODEL_AUTH" && !field.valid));
  assert.match(gateway.notes.join(" "), /ADR-005/);
  const ok = byId({ ...BASE, AI_GATEWAY_API_KEY: "k".repeat(40) })["openai-gateway"];
  assert.equal(ok.state, "connected");
  assert.equal(ok.testId, "openai_gateway");
  const labels = integrationCenter({ ...BASE, AI_GATEWAY_API_KEY: "k".repeat(40), AGENT_MODEL: "openai/gpt-5-mini", AGENT_MONTHLY_BUDGET_USD: "5" })
    .flatMap((item) => [item.title, item.purpose, ...item.notes])
    .join(" ");
  assert.doesNotMatch(labels, /Vercel AI Gateway/);
});

test("Metricool: ambiente pronto + credencial do workspace = conectado; sem credencial = pendente", () => {
  const env = { ...BASE, SUPABASE_SECRET_KEY: SECRETS.SUPABASE_SECRET_KEY, INTEGRATION_TOKEN_ENCRYPTION_KEY: KEY };
  const pending = byId(env).metricool;
  assert.equal(pending.state, "pending_credential");
  assert.equal(pending.testId, undefined);
  const ws: WorkspaceIntegrations = { readable: true, metricool: { status: "connected", lastSyncedAt: "2026-12-12T12:00:00Z" }, mercadoLivre: null, hotmart: [] };
  const connected = byId(env, ws).metricool;
  assert.equal(connected.state, "connected");
  assert.equal(connected.testId, "metricool");
  assert.match(connected.notes[0], /12\/12\/2026/);
  assert.equal(byId(env, ws)["studio-publish"].state, "connected", "publicação do Studio depende do Metricool");
  const badKey = byId({ ...env, INTEGRATION_TOKEN_ENCRYPTION_KEY: "curta" }, ws).metricool;
  assert.equal(badKey.state, "invalid", "chave de cifragem inválida derruba o conector mesmo com credencial salva");
});

test("Mercado Livre e Hotmart: status vem da conexão do workspace, sem teste avulso", () => {
  const env = {
    ...BASE,
    SUPABASE_SECRET_KEY: SECRETS.SUPABASE_SECRET_KEY,
    MERCADO_LIVRE_CLIENT_ID: "123",
    MERCADO_LIVRE_CLIENT_SECRET: "segredo",
    MERCADO_LIVRE_REDIRECT_URI: "https://smkon.smkonlj.workers.dev/api/integrations/mercado-livre/oauth/callback",
    MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY: KEY,
  };
  assert.equal(byId(env)["mercado-livre"].state, "pending_credential");
  const ws: WorkspaceIntegrations = {
    readable: true,
    metricool: null,
    mercadoLivre: { status: "connected", lastSyncedAt: null },
    hotmart: [{ status: "connected", lastSyncedAt: null }],
  };
  const items = byId(env, ws);
  assert.equal(items["mercado-livre"].state, "connected");
  assert.equal(items["mercado-livre"].testId, undefined);
  assert.equal(items.hotmart.state, "connected");
  assert.match(items.hotmart.notes.join(" "), /só de entrada/);
});

test("resumo ignora desligado, sem integração e local; agrupamento segue a ordem", () => {
  const items = integrationCenter({ ...BASE, ...SECRETS });
  const summary = centerSummary(items);
  const counted = items.filter((item) => !["off", "not_implemented", "local"].includes(item.state));
  assert.equal(summary.total, counted.length);
  assert.equal(summary.connected + summary.attention, summary.total);
  const groups = groupByCategory(items).map((group) => group.category);
  assert.deepEqual(groups.slice(0, 3), ["nucleo", "pagamento", "frete"]);
  assert.ok(groups.includes("email") && groups.includes("analytics") && groups.includes("studio"));
});

test("status da loja: substitui o 'Ativo' fixo pelo estado real", () => {
  const none = storeProviderStatus({});
  assert.deepEqual(none.map((item) => [item.id, item.state]), [["mercado-pago", "pending_credential"], ["melhor-envio", "pending_credential"]]);
  const all = storeProviderStatus({ ...BASE, ...SECRETS });
  assert.ok(all.every((item) => item.state === "connected"));
});
