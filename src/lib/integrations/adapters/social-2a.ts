import {
  evaluateRequiredEnv,
  fetchWithRetry,
  verifyHmacSha256Hex,
  type IntegrationProviderAdapter,
  type ProviderConfigStatus,
  type ProviderTestResult,
  type WebhookVerificationResult,
} from "../core/index.ts";

/**
 * Lote 2A — Redes sociais (Meta & Vídeo):
 * Instagram, Facebook, Threads, TikTok (Social) e YouTube.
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
      reason: "Credenciais presentes; requer aprovação oficial (App Review/Audit) para uso em produção.",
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

function verifyMetaWebhook(
  provider: string,
  rawBody: string,
  headers: Readonly<Record<string, string | undefined>>,
  secret: string,
): WebhookVerificationResult {
  const sig = headers["x-hub-signature-256"] ?? headers["X-Hub-Signature-256"];
  if (!verifyHmacSha256Hex(rawBody, secret, sig)) {
    return { ok: false, status: 401, reason: "invalid_meta_signature" };
  }
  try {
    const parsed = JSON.parse(rawBody) as { entry?: Array<{ id?: string; time?: number }>; object?: string };
    const first = parsed.entry?.[0];
    return {
      ok: true,
      eventId: `${provider}:${first?.id ?? "unknown"}:${first?.time ?? Date.now()}`,
      eventType: parsed.object ?? provider,
      receivedAt: new Date().toISOString(),
    };
  } catch {
    return { ok: false, status: 400, reason: "invalid_json_body" };
  }
}

async function runTokenMeCheck(
  url: string,
  accessToken: string | undefined,
  doFetch: typeof globalThis.fetch | undefined,
  labelExtractor: (json: Record<string, unknown>) => string | undefined,
  extraHeaders: Record<string, string> = {},
): Promise<ProviderTestResult> {
  if (!accessToken) {
    return { ok: false, latencyMs: 0, message: "Token de acesso ausente para teste de conexão." };
  }
  const started = Date.now();
  try {
    const res = await fetchWithRetry(
      url,
      { method: "GET", headers: { Authorization: `Bearer ${accessToken}`, ...extraHeaders } },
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
    const latencyMs = Date.now() - started;
    const msg = error instanceof Error ? error.message : "integration_http_unreachable";
    return { ok: false, latencyMs, message: msg };
  }
}

export const instagramAdapter: IntegrationProviderAdapter = {
  id: "instagram",
  category: "social",
  displayName: "Instagram",
  authType: "oauth2",
  requiredEnvKeys: ["META_APP_ID", "META_APP_SECRET", "META_REDIRECT_URI"],
  requiredScopes: ["instagram_basic", "instagram_content_publish", "instagram_manage_insights"],
  requiresExternalApproval: true,
  webhookEnvKey: "META_WEBHOOK_VERIFY_TOKEN",
  developerPortalUrl: "https://developers.facebook.com/docs/instagram-platform",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://graph.facebook.com/v21.0/me?fields=id,name",
      deps?.accessToken,
      deps?.fetch,
      (j) => (typeof j.name === "string" ? j.name : undefined),
    );
  },
  verifyWebhookSignature(rawBody, headers, secret) {
    return verifyMetaWebhook("instagram", rawBody, headers, secret);
  },
};

export const facebookAdapter: IntegrationProviderAdapter = {
  id: "facebook",
  category: "social",
  displayName: "Facebook",
  authType: "oauth2",
  requiredEnvKeys: ["META_APP_ID", "META_APP_SECRET", "META_REDIRECT_URI"],
  requiredScopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  requiresExternalApproval: true,
  webhookEnvKey: "META_WEBHOOK_VERIFY_TOKEN",
  developerPortalUrl: "https://developers.facebook.com/docs/pages-api",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://graph.facebook.com/v21.0/me?fields=id,name",
      deps?.accessToken,
      deps?.fetch,
      (j) => (typeof j.name === "string" ? j.name : undefined),
    );
  },
  verifyWebhookSignature(rawBody, headers, secret) {
    return verifyMetaWebhook("facebook", rawBody, headers, secret);
  },
};

export const threadsAdapter: IntegrationProviderAdapter = {
  id: "threads",
  category: "social",
  displayName: "Threads",
  authType: "oauth2",
  requiredEnvKeys: ["THREADS_APP_ID", "THREADS_APP_SECRET", "THREADS_REDIRECT_URI"],
  requiredScopes: ["threads_basic", "threads_content_publish", "threads_manage_insights"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.facebook.com/docs/threads",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://graph.threads.net/v1.0/me?fields=id,username",
      deps?.accessToken,
      deps?.fetch,
      (j) => (typeof j.username === "string" ? `@${j.username}` : undefined),
    );
  },
};

export const tiktokSocialAdapter: IntegrationProviderAdapter = {
  id: "tiktok",
  category: "social",
  displayName: "TikTok (Social)",
  authType: "oauth2",
  requiredEnvKeys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REDIRECT_URI"],
  requiredScopes: ["user.info.basic", "video.upload", "video.publish"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.tiktok.com/doc/content-posting-api-get-started",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
      deps?.accessToken,
      deps?.fetch,
      (j) => {
        const data = j.data as { user?: { display_name?: string } } | undefined;
        return typeof data?.user?.display_name === "string" ? data.user.display_name : undefined;
      },
    );
  },
};

export const youtubeAdapter: IntegrationProviderAdapter = {
  id: "youtube",
  category: "social",
  displayName: "YouTube",
  authType: "oauth2",
  requiredEnvKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"],
  requiredScopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://developers.google.com/youtube/v3",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  testConnection(_env, deps) {
    return runTokenMeCheck(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      deps?.accessToken,
      deps?.fetch,
      (j) => {
        const items = j.items as Array<{ snippet?: { title?: string } }> | undefined;
        return typeof items?.[0]?.snippet?.title === "string" ? items[0].snippet.title : undefined;
      },
    );
  },
};

export const SOCIAL_2A_ADAPTERS: readonly IntegrationProviderAdapter[] = [
  instagramAdapter,
  facebookAdapter,
  threadsAdapter,
  tiktokSocialAdapter,
  youtubeAdapter,
];
