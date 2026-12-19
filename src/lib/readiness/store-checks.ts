/**
 * Prontidão honesta dos provedores da Loja Virtual (Mercado Pago, Melhor Envio e assinatura de tokens).
 *
 * Função pura sobre `process.env` (ou dicionário injetado em testes). Nunca devolve valores de
 * segredos — apenas estado operacional real, variáveis ausentes/inválidas e rótulo para o Painel.
 */
import type { ReadinessCheck } from "./checks.ts";

export type StoreProviderMode = "production" | "sandbox" | "incomplete" | "unconfigured";

export type StoreProviderDiagnostic = {
  provider: "mercado_pago" | "melhor_envio" | "store_security";
  title: string;
  mode: StoreProviderMode;
  label: string;
  tone: "ok" | "warn" | "neutral" | "danger";
  detail: string;
  missing: string[];
  invalid: string[];
};

type Env = Readonly<Record<string, string | undefined>>;

const has = (env: Env, name: string) => typeof env[name] === "string" && env[name]!.trim().length > 0;

export function inspectStoreProviders(env: Env): {
  mercadoPago: StoreProviderDiagnostic;
  melhorEnvio: StoreProviderDiagnostic;
  storeSecurity: StoreProviderDiagnostic;
} {
  const hasMpToken = has(env, "MERCADO_PAGO_ACCESS_TOKEN");
  const hasMpWebhookSecret = has(env, "MERCADO_PAGO_WEBHOOK_SECRET");
  const mpTokenVal = env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ?? "";
  const isMpTestToken = mpTokenVal.startsWith("TEST-");

  let mercadoPago: StoreProviderDiagnostic;
  if (!hasMpToken && !hasMpWebhookSecret) {
    mercadoPago = {
      provider: "mercado_pago",
      title: "Mercado Pago (PIX, Cartão e Boleto)",
      mode: "unconfigured",
      label: "Não configurado (simulação)",
      tone: "neutral",
      detail: "Sem credenciais: pedidos usam modo simulação local e o webhook recusa chamadas externas.",
      missing: ["MERCADO_PAGO_ACCESS_TOKEN", "MERCADO_PAGO_WEBHOOK_SECRET"],
      invalid: [],
    };
  } else if (!hasMpToken || !hasMpWebhookSecret) {
    const missing: string[] = [];
    if (!hasMpToken) missing.push("MERCADO_PAGO_ACCESS_TOKEN");
    if (!hasMpWebhookSecret) missing.push("MERCADO_PAGO_WEBHOOK_SECRET");
    mercadoPago = {
      provider: "mercado_pago",
      title: "Mercado Pago (PIX, Cartão e Boleto)",
      mode: "incomplete",
      label: "Configuração incompleta",
      tone: "danger",
      detail: `Falta configurar ${missing.join(" e ")} para processar pagamentos e validar webhooks com HMAC.`,
      missing,
      invalid: [],
    };
  } else if (isMpTestToken) {
    mercadoPago = {
      provider: "mercado_pago",
      title: "Mercado Pago (PIX, Cartão e Boleto)",
      mode: "sandbox",
      label: "Sandbox (teste)",
      tone: "warn",
      detail: "Credencial TEST- detectada e segredo de webhook presente.",
      missing: [],
      invalid: [],
    };
  } else {
    mercadoPago = {
      provider: "mercado_pago",
      title: "Mercado Pago (PIX, Cartão e Boleto)",
      mode: "production",
      label: "Ativo (produção)",
      tone: "ok",
      detail: "Token de acesso e segredo HMAC do webhook configurados.",
      missing: [],
      invalid: [],
    };
  }

  const hasMeToken = has(env, "MELHOR_ENVIO_TOKEN");
  const meSandbox = env.MELHOR_ENVIO_SANDBOX !== "false";

  let melhorEnvio: StoreProviderDiagnostic;
  if (!hasMeToken) {
    melhorEnvio = {
      provider: "melhor_envio",
      title: "Melhor Envio (Cotação de Frete)",
      mode: "unconfigured",
      label: "Tabela estimada (sem token)",
      tone: "neutral",
      detail: "Sem MELHOR_ENVIO_TOKEN: a vitrine exibe valores estimados pela tabela contingencial da loja.",
      missing: ["MELHOR_ENVIO_TOKEN"],
      invalid: [],
    };
  } else if (meSandbox) {
    melhorEnvio = {
      provider: "melhor_envio",
      title: "Melhor Envio (Cotação de Frete)",
      mode: "sandbox",
      label: "Sandbox (teste)",
      tone: "warn",
      detail: "Token configurado em ambiente sandbox (defina MELHOR_ENVIO_SANDBOX=false em produção).",
      missing: [],
      invalid: [],
    };
  } else {
    melhorEnvio = {
      provider: "melhor_envio",
      title: "Melhor Envio (Cotação de Frete)",
      mode: "production",
      label: "Ativo (produção)",
      tone: "ok",
      detail: "Cotação em tempo real PAC/SEDEX habilitada em produção.",
      missing: [],
      invalid: [],
    };
  }

  const hasStoreTokenKey = has(env, "STORE_TOKEN_ENCRYPTION_KEY");
  const storeKeyValid = !hasStoreTokenKey || (env.STORE_TOKEN_ENCRYPTION_KEY?.trim().length ?? 0) >= 32;
  const hasServiceKey = has(env, "SUPABASE_SECRET_KEY");

  let storeSecurity: StoreProviderDiagnostic;
  if (!storeKeyValid) {
    storeSecurity = {
      provider: "store_security",
      title: "Assinatura de Cookies & Protocolos da Loja",
      mode: "incomplete",
      label: "Chave curta/inválida",
      tone: "danger",
      detail: "STORE_TOKEN_ENCRYPTION_KEY deve ter ao menos 32 caracteres.",
      missing: [],
      invalid: ["STORE_TOKEN_ENCRYPTION_KEY"],
    };
  } else if (hasStoreTokenKey) {
    storeSecurity = {
      provider: "store_security",
      title: "Assinatura de Cookies & Protocolos da Loja",
      mode: "production",
      label: "Chave dedicada ativa",
      tone: "ok",
      detail: "Cookies de acompanhamento de pedido e protocolos de suporte assinados com chave dedicada.",
      missing: [],
      invalid: [],
    };
  } else if (hasServiceKey) {
    storeSecurity = {
      provider: "store_security",
      title: "Assinatura de Cookies & Protocolos da Loja",
      mode: "sandbox",
      label: "Usando chave de servidor",
      tone: "warn",
      detail: "Recomendado definir STORE_TOKEN_ENCRYPTION_KEY dedicada (32+ caracteres) em produção.",
      missing: ["STORE_TOKEN_ENCRYPTION_KEY"],
      invalid: [],
    };
  } else {
    storeSecurity = {
      provider: "store_security",
      title: "Assinatura de Cookies & Protocolos da Loja",
      mode: "unconfigured",
      label: "Chave efêmera local",
      tone: "neutral",
      detail: "Sem STORE_TOKEN_ENCRYPTION_KEY: sessões de pedido não persistem entre reinícios do Worker.",
      missing: ["STORE_TOKEN_ENCRYPTION_KEY"],
      invalid: [],
    };
  }

  return { mercadoPago, melhorEnvio, storeSecurity };
}

/** Converte diagnósticos da loja para o formato de `ReadinessCheck` em Admin → Prontidão. */
export function storeReadinessChecks(env: Env): ReadinessCheck[] {
  const { mercadoPago, melhorEnvio } = inspectStoreProviders(env);
  const needService = has(env, "SUPABASE_SECRET_KEY") ? [] : ["SUPABASE_SECRET_KEY"];

  const mpCheck: ReadinessCheck =
    mercadoPago.mode === "unconfigured"
      ? {
          id: "mercado-pago",
          title: "Loja · Mercado Pago",
          status: "off",
          unlocks: "Cobrança real via PIX, cartão (Checkout Pro) e boleto com confirmação automática por webhook HMAC.",
          missing: [],
          invalid: [],
          hint: "Desligado (sem MERCADO_PAGO_ACCESS_TOKEN; checkout em modo simulação).",
        }
      : {
          id: "mercado-pago",
          title: "Loja · Mercado Pago",
          status: mercadoPago.invalid.length > 0 ? "invalid" : [...needService, ...mercadoPago.missing].length > 0 ? "action" : "ready",
          unlocks: "Cobrança real via PIX, cartão (Checkout Pro) e boleto com confirmação automática por webhook HMAC.",
          missing: [...new Set([...needService, ...mercadoPago.missing])],
          invalid: mercadoPago.invalid,
          hint: mercadoPago.detail,
        };

  const meCheck: ReadinessCheck =
    melhorEnvio.mode === "unconfigured"
      ? {
          id: "melhor-envio",
          title: "Loja · Melhor Envio",
          status: "off",
          unlocks: "Cotação de frete PAC e SEDEX em tempo real na página do produto e no checkout.",
          missing: [],
          invalid: [],
          hint: "Desligado (sem MELHOR_ENVIO_TOKEN; loja usa tabela estimada sinalizada).",
        }
      : {
          id: "melhor-envio",
          title: "Loja · Melhor Envio",
          status: "ready",
          unlocks: "Cotação de frete PAC e SEDEX em tempo real na página do produto e no checkout.",
          missing: [],
          invalid: [],
          hint: melhorEnvio.detail,
        };

  return [mpCheck, meCheck];
}
