import {
  evaluateRequiredEnv,
  fetchWithRetry,
  type IntegrationProviderAdapter,
  type ProviderConfigStatus,
  type ProviderTestResult,
} from "../core/index.ts";

/**
 * Lote 2B — Redes sociais profissionais & descoberta:
 * Pinterest (API v5), LinkedIn (Community Management API) e X/Twitter (API v2 OAuth 2.0 PKCE).
 */

type Env = Readonly<Record<string, string | undefined>>;

function buildStatus(
  adapter: Pick<IntegrationProviderAdapter, "id" | "requiredEnvKeys" | "requiresExternalApproval">,
  env: Env,
): ProviderConfigStatus {
  const { configured, missing } = evaluateRequiredEnv(env, adapter.requiredEnvKeys);
  if (missing.length > 0) {
    return {
      providerId: adapter.id,
      status: "ready_for_credentials",
      configuredEnvKeys: configured,
      missingEnvKeys: missing,
      webhookConfigured: false,
      reason: `Faltam variáveis: ${missing.join(", ")}.`,
    };
  }
  if (adapter.requiresExternalApproval) {
    return {
      providerId: adapter.id,
      status: "pending_platform_review",
      configuredEnvKeys: configured,
      missingEnvKeys: [],
      webhookConfigured: false,
      reason: "Credenciais presentes; requer aprovação oficial do portal de desenvolvedor.",
    };
  }
  return {
    providerId: adapter.id,
    status: "operational",
    configuredEnvKeys: configured,
    missingEnvKeys: [],
    webhookConfigured: false,
    reason: "Credenciais configuradas.",
  };
}

async function runTokenMeCheck(
  url: string,
  accessToken: string | undefined,
  doFetch: typeof globalThis.fetch | undefined,
  labelExtractor: (json: Record<string, unknown>) => string | undefined,
): Promise<ProviderTestResult> {
  if (!accessToken) {
    return { ok: false, latencyMs: 0, message: "Token de acesso ausente para teste de conexão." };
  }
  const started = Date.now();
  try {
    const res = await fetchWithRetry(
      url,
      { method: "GET", headers: { Authorization: `Bearer ${accessToken}` } },
      { fetch: doFetch, timeoutMs: 8000, maxRetries: 1 },
    );
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return { ok: false, latencyMs, httpStatus: res.status, message: `Provedor recusou a chamada (HTTP ${res.status}).` };
    }
    const json = (await res.json()) as Record<string, unknown>;
    return {
      ok: true,
      latencyMs,
      httpStatus: res.status,
      accountLabel: labelExtractor(json),
      message: "Conexão confirmada pelo provedor.",
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: error instanceof Error ? error.message : "integration_http_unreachable",
    };
  }
}

export const pinterestAdapter: IntegrationProviderAdapter = {
  id: "pinterest",
  category: "social",
  displayName: "Pinterest",
  authType: "oauth2",
  requiredEnvKeys: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "PINTEREST_REDIRECT_URI"],
  requiredScopes: ["boards:read", "pins:read", "pins:write", "user_accounts:read"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.pinterest.com/docs/api/v5/",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://api.pinterest.com/v5/user_account",
      deps?.accessToken,
      deps?.fetch,
      (j) => (typeof j.username === "string" ? `@${j.username}` : undefined),
    );
  },
};

export const linkedinAdapter: IntegrationProviderAdapter = {
  id: "linkedin",
  category: "social",
  displayName: "LinkedIn",
  authType: "oauth2",
  requiredEnvKeys: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_REDIRECT_URI"],
  requiredScopes: ["openid", "profile", "w_member_social"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://learn.microsoft.com/en-us/linkedin/marketing/",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://api.linkedin.com/v2/userinfo",
      deps?.accessToken,
      deps?.fetch,
      (j) => (typeof j.name === "string" ? j.name : undefined),
    );
  },
};

export const xAdapter: IntegrationProviderAdapter = {
  id: "x",
  category: "social",
  displayName: "X / Twitter",
  authType: "oauth2",
  requiredEnvKeys: ["X_CLIENT_ID", "X_CLIENT_SECRET", "X_REDIRECT_URI"],
  requiredScopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
  requiresExternalApproval: false,
  developerPortalUrl: "https://developer.x.com/en/docs/twitter-api",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://api.twitter.com/2/users/me",
      deps?.accessToken,
      deps?.fetch,
      (j) => {
        const data = j.data as { username?: string } | undefined;
        return typeof data?.username === "string" ? `@${data.username}` : undefined;
      },
    );
  },
};

export const SOCIAL_2B_ADAPTERS: readonly IntegrationProviderAdapter[] = [
  pinterestAdapter,
  linkedinAdapter,
  xAdapter,
];
