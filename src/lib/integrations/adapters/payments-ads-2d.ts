import {
  computeHmacSha256Hex,
  evaluateRequiredEnv,
  fetchWithRetry,
  isTimestampWithinTolerance,
  verifyHmacSha256Hex,
  type IntegrationProviderAdapter,
  type ProviderConfigStatus,
  type ProviderTestResult,
  type WebhookVerificationResult,
} from "../core/index.ts";

/**
 * Lote 2D — Pagamentos & Tráfego Pago:
 * Stripe (Stripe-Signature + test/live), Meta Ads e Google Ads.
 */

type Env = Readonly<Record<string, string | undefined>>;

function buildStatus(
  adapter: Pick<IntegrationProviderAdapter, "id" | "requiredEnvKeys" | "requiresExternalApproval" | "webhookEnvKey">,
  env: Env,
): ProviderConfigStatus {
  const { configured, missing } = evaluateRequiredEnv(env, adapter.requiredEnvKeys);
  const webhookConfigured = adapter.webhookEnvKey
    ? typeof env[adapter.webhookEnvKey] === "string" && env[adapter.webhookEnvKey]!.trim().length > 0
    : false;
  if (missing.length > 0) {
    return {
      providerId: adapter.id,
      status: "ready_for_credentials",
      configuredEnvKeys: configured,
      missingEnvKeys: missing,
      webhookConfigured,
      reason: `Faltam variáveis: ${missing.join(", ")}.`,
    };
  }
  if (adapter.requiresExternalApproval) {
    return {
      providerId: adapter.id,
      status: "pending_platform_review",
      configuredEnvKeys: configured,
      missingEnvKeys: [],
      webhookConfigured,
      reason: "Credenciais presentes; requer aprovação oficial da plataforma de anúncios.",
    };
  }
  return {
    providerId: adapter.id,
    status: "operational",
    configuredEnvKeys: configured,
    missingEnvKeys: [],
    webhookConfigured,
    reason: "Credenciais configuradas.",
  };
}

export function verifyStripeSignatureHeader(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowMs = Date.now(),
): WebhookVerificationResult {
  if (!header || !secret) return { ok: false, status: 401, reason: "missing_stripe_signature" };
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ["", ""];
    }),
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1) return { ok: false, status: 401, reason: "malformed_stripe_signature" };
  if (!isTimestampWithinTolerance(ts, 300, nowMs)) {
    return { ok: false, status: 401, reason: "stripe_timestamp_outside_tolerance" };
  }
  const signedPayload = `${ts}.${rawBody}`;
  const expected = computeHmacSha256Hex(signedPayload, secret);
  if (!verifyHmacSha256Hex(signedPayload, secret, v1) || expected.length !== 64) {
    return { ok: false, status: 401, reason: "invalid_stripe_signature" };
  }
  try {
    const parsed = JSON.parse(rawBody) as { id?: string; type?: string };
    return {
      ok: true,
      eventId: parsed.id ?? `stripe:${ts}`,
      eventType: parsed.type ?? "unknown",
      receivedAt: new Date(nowMs).toISOString(),
    };
  } catch {
    return { ok: false, status: 400, reason: "invalid_json_body" };
  }
}

export const stripeAdapter: IntegrationProviderAdapter = {
  id: "stripe",
  category: "payment",
  displayName: "Stripe",
  authType: "api_key",
  requiredEnvKeys: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
  requiredScopes: ["checkout", "payment_intents", "webhooks"],
  requiresExternalApproval: false,
  webhookEnvKey: "STRIPE_WEBHOOK_SECRET",
  developerPortalUrl: "https://dashboard.stripe.com/developers",
  getConfigStatus(env) {
    const base = buildStatus(this, env);
    const key = env.STRIPE_SECRET_KEY?.trim() ?? "";
    if (base.status === "operational" && !key.startsWith("sk_live_") && !key.startsWith("sk_test_")) {
      return { ...base, status: "action_required", reason: "STRIPE_SECRET_KEY deve iniciar com sk_live_ ou sk_test_." };
    }
    if (base.status === "operational" && key.startsWith("sk_test_")) {
      return { ...base, reason: "Configurado em modo TESTE (sk_test_)." };
    }
    return base;
  },
  async testConnection(env, deps): Promise<ProviderTestResult> {
    const key = deps?.accessToken ?? env.STRIPE_SECRET_KEY?.trim();
    if (!key) return { ok: false, latencyMs: 0, message: "STRIPE_SECRET_KEY ausente." };
    const started = Date.now();
    try {
      const res = await fetchWithRetry(
        "https://api.stripe.com/v1/account",
        { method: "GET", headers: { Authorization: `Bearer ${key}` } },
        { fetch: deps?.fetch, timeoutMs: 8000, maxRetries: 1 },
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) return { ok: false, latencyMs, httpStatus: res.status, message: `HTTP ${res.status}` };
      const j = (await res.json()) as { id?: string; settings?: { dashboard?: { display_name?: string } } };
      return {
        ok: true,
        latencyMs,
        httpStatus: res.status,
        accountLabel: j.settings?.dashboard?.display_name ?? j.id,
        message: "Conexão Stripe confirmada.",
      };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "integration_http_unreachable" };
    }
  },
  verifyWebhookSignature(rawBody, headers, secret, nowMs) {
    return verifyStripeSignatureHeader(rawBody, headers["stripe-signature"] ?? headers["Stripe-Signature"], secret, nowMs);
  },
};

export const metaAdsAdapter: IntegrationProviderAdapter = {
  id: "meta_ads",
  category: "ads",
  displayName: "Meta Ads",
  authType: "oauth2",
  requiredEnvKeys: ["META_ADS_APP_ID", "META_ADS_APP_SECRET", "META_ADS_REDIRECT_URI"],
  requiredScopes: ["ads_read", "ads_management", "business_management"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.facebook.com/docs/marketing-apis/",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(_env, deps): Promise<ProviderTestResult> {
    if (!deps?.accessToken) return { ok: false, latencyMs: 0, message: "Token OAuth Meta Ads ausente." };
    const started = Date.now();
    try {
      const res = await fetchWithRetry(
        "https://graph.facebook.com/v21.0/me/adaccounts?fields=id,name",
        { method: "GET", headers: { Authorization: `Bearer ${deps.accessToken}` } },
        { fetch: deps.fetch, timeoutMs: 8000, maxRetries: 1 },
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) return { ok: false, latencyMs, httpStatus: res.status, message: `HTTP ${res.status}` };
      const j = (await res.json()) as { data?: Array<{ name?: string }> };
      return { ok: true, latencyMs, httpStatus: res.status, accountLabel: j.data?.[0]?.name, message: "Conexão Meta Ads confirmada." };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "integration_http_unreachable" };
    }
  },
};

export const googleAdsAdapter: IntegrationProviderAdapter = {
  id: "google_ads",
  category: "ads",
  displayName: "Google Ads",
  authType: "oauth2",
  requiredEnvKeys: ["GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_DEVELOPER_TOKEN"],
  requiredScopes: ["https://www.googleapis.com/auth/adwords"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.google.com/google-ads/api/docs/start",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(env, deps): Promise<ProviderTestResult> {
    const devToken = env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
    if (!deps?.accessToken || !devToken) {
      return { ok: false, latencyMs: 0, message: "Token OAuth ou GOOGLE_ADS_DEVELOPER_TOKEN ausente." };
    }
    const started = Date.now();
    try {
      const res = await fetchWithRetry(
        "https://googleads.googleapis.com/v18/customers:listAccessibleCustomers",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${deps.accessToken}`, "developer-token": devToken },
        },
        { fetch: deps.fetch, timeoutMs: 8000, maxRetries: 1 },
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) return { ok: false, latencyMs, httpStatus: res.status, message: `HTTP ${res.status}` };
      const j = (await res.json()) as { resourceNames?: string[] };
      return {
        ok: true,
        latencyMs,
        httpStatus: res.status,
        accountLabel: `${j.resourceNames?.length ?? 0} conta(s)`,
        message: "Conexão Google Ads confirmada.",
      };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "integration_http_unreachable" };
    }
  },
};

export const PAYMENTS_ADS_2D_ADAPTERS: readonly IntegrationProviderAdapter[] = [
  stripeAdapter,
  metaAdsAdapter,
  googleAdsAdapter,
];
