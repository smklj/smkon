/** Gera data.json com integrationCenter() real para dois cenários (sem valores reais de segredo). */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { integrationCenter, STATE_LABEL, STATE_TONE, storeProviderStatus } from "../../../../src/lib/integrations/center.ts";

const key = randomBytes(32).toString("base64");
const parcialEnv: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "https://xoyasrizivadxnpmzzno.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_harness_somente_teste",
  NEXT_PUBLIC_SITE_URL: "https://smkon.smkonlj.workers.dev",
  SUPABASE_SECRET_KEY: "sb_secret_harness",
  MERCADO_PAGO_ACCESS_TOKEN: "TEST-1234567890123456-harness-0000000000",
  MELHOR_ENVIO_TOKEN: "harness-token-melhor-envio-000000",
  GEMINI_API_KEY: "AIza" + "h".repeat(35),
  AGENT_MODEL_AUTH: "oidc",
  AGENT_MODEL: "google/gemini-3.8-flash",
  AI_MONTHLY_BUDGET_USD: "5",
  INTEGRATION_TOKEN_ENCRYPTION_KEY: key,
};
const ws = { readable: true, metricool: null, mercadoLivre: null, hotmart: [] };
const store = (env: Record<string, string>) =>
  storeProviderStatus(env).map((item) => ({ id: item.id, title: item.title, label: STATE_LABEL[item.state], tone: STATE_TONE[item.state], note: item.note }));

const data = {
  parcial: { items: integrationCenter(parcialEnv, ws), workspace: ws, store: store(parcialEnv) },
  vazio: { items: integrationCenter({}, { ...ws, readable: false }), workspace: { ...ws, readable: false }, store: store({}) },
};
const json = JSON.stringify(data, null, 2);
// Só nomes com KEY/SECRET/TOKEN são segredos; o modelo (AGENT_MODEL) aparece de propósito na dica.
for (const [name, value] of Object.entries(parcialEnv)) {
  if (/KEY|SECRET|TOKEN/.test(name) && !name.startsWith("NEXT_PUBLIC_") && json.includes(value)) throw new Error(`${name} vazou no data.json`);
}
writeFileSync(new URL("./data.json", import.meta.url), json);
console.log("data.json gerado:", data.parcial.items.length, "conectores");
