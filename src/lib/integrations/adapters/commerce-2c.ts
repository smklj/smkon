import { createHmac, timingSafeEqual } from "node:crypto";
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
 * Lote 2C — Marketplaces, E-commerce & Afiliados:
 * Mercado Livre (OAuth2), Shopify (Admin API + HMAC),
 * TikTok Shop Seller (separado), TikTok Shop Affiliate (separado) e Amazon Associados.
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
      reason: "Credenciais presentes; requer aprovação oficial do programa de parceiros.",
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

function verifyBase64HmacSha256(rawBody: string, secret: string, receivedB64: string | undefined): boolean {
  if (!secret || !receivedB64) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const actual = Buffer.from(receivedB64.trim(), "base64");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export const mercadoLivreAdapter: IntegrationProviderAdapter = {
  id: "mercado_livre",
  category: "marketplace",
  displayName: "Mercado Livre",
  authType: "oauth2",
  requiredEnvKeys: [
    "MERCADO_LIVRE_CLIENT_ID",
    "MERCADO_LIVRE_CLIENT_SECRET",
    "MERCADO_LIVRE_REDIRECT_URI",
    "MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY",
  ],
  requiredScopes: ["read", "offline_access"],
  requiresExternalApproval: false,
  developerPortalUrl: "https://developers.mercadolivre.com.br/",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(_env, deps): Promise<ProviderTestResult> {
    if (!deps?.accessToken) {
      return { ok: false, latencyMs: 0, message: "Token OAuth do Mercado Livre ausente." };
    }
    const started = Date.now();
    try {
      const res = await fetchWithRetry(
        "https://api.mercadolibre.com/users/me",
        { method: "GET", headers: { Authorization: `Bearer ${deps.accessToken}` } },
        { fetch: deps.fetch, timeoutMs: 8000, maxRetries: 1 },
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) return { ok: false, latencyMs, httpStatus: res.status, message: `HTTP ${res.status}` };
      const j = (await res.json()) as { nickname?: string };
      return { ok: true, latencyMs, httpStatus: res.status, accountLabel: j.nickname, message: "Conexão confirmada." };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "integration_http_unreachable" };
    }
  },
};

export const shopifyAdapter: IntegrationProviderAdapter = {
  id: "shopify",
  category: "marketplace",
  displayName: "Shopify",
  authType: "oauth2",
  requiredEnvKeys: ["SHOPIFY_API_KEY", "SHOPIFY_API_SECRET", "SHOPIFY_REDIRECT_URI"],
  requiredScopes: ["read_products", "read_orders", "read_inventory"],
  requiresExternalApproval: false,
  webhookEnvKey: "SHOPIFY_WEBHOOK_SECRET",
  developerPortalUrl: "https://shopify.dev/docs/api/admin-graphql",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(env, deps): Promise<ProviderTestResult> {
    const shop = env.SHOPIFY_SHOP_DOMAIN?.trim();
    if (!shop || !deps?.accessToken) {
      return { ok: false, latencyMs: 0, message: "SHOPIFY_SHOP_DOMAIN ou token de acesso ausente." };
    }
    const started = Date.now();
    try {
      const res = await fetchWithRetry(
        `https://${shop}/admin/api/2025-01/shop.json`,
        { method: "GET", headers: { "X-Shopify-Access-Token": deps.accessToken } },
        { fetch: deps.fetch, timeoutMs: 8000, maxRetries: 1 },
      );
      const latencyMs = Date.now() - started;
      if (!res.ok) return { ok: false, latencyMs, httpStatus: res.status, message: `HTTP ${res.status}` };
      const j = (await res.json()) as { shop?: { name?: string } };
      return { ok: true, latencyMs, httpStatus: res.status, accountLabel: j.shop?.name, message: "Conexão confirmada." };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, message: error instanceof Error ? error.message : "integration_http_unreachable" };
    }
  },
  verifyWebhookSignature(rawBody, headers, secret): WebhookVerificationResult {
    const sig = headers["x-shopify-hmac-sha256"] ?? headers["X-Shopify-Hmac-Sha256"];
    if (!verifyBase64HmacSha256(rawBody, secret, sig)) {
      return { ok: false, status: 401, reason: "invalid_shopify_hmac" };
    }
    const eventId = headers["x-shopify-webhook-id"] ?? `shopify:${Date.now()}`;
    const eventType = headers["x-shopify-topic"] ?? "unknown";
    return { ok: true, eventId, eventType, receivedAt: new Date().toISOString() };
  },
};

export const tiktokShopSellerAdapter: IntegrationProviderAdapter = {
  id: "tiktok_shop_seller",
  category: "marketplace",
  displayName: "TikTok Shop (Vendedor)",
  authType: "hybrid",
  requiredEnvKeys: ["TIKTOK_SHOP_APP_KEY", "TIKTOK_SHOP_APP_SECRET", "TIKTOK_SHOP_REDIRECT_URI"],
  requiredScopes: ["seller.product.info", "seller.order.info"],
  requiresExternalApproval: true,
  webhookEnvKey: "TIKTOK_SHOP_WEBHOOK_SECRET",
  developerPortalUrl: "https://partner.tiktokshop.com/docv2/page/overview",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(_env, deps): Promise<ProviderTestResult> {
    if (!deps?.accessToken) {
      return { ok: false, latencyMs: 0, message: "Token Seller do TikTok Shop ausente." };
    }
    return { ok: false, latencyMs: 0, message: "Chamada de verificação Seller requer assinatura HMAC por request com app_key e timestamp." };
  },
  verifyWebhookSignature(rawBody, headers, secret): WebhookVerificationResult {
    const sig = headers["x-tts-signature"] ?? headers["authorization"];
    if (!verifyHmacSha256Hex(rawBody, secret, sig)) {
      return { ok: false, status: 401, reason: "invalid_tiktok_shop_signature" };
    }
    return { ok: true, eventId: `tts:${Date.now()}`, eventType: "seller_event", receivedAt: new Date().toISOString() };
  },
};

export const tiktokShopAffiliateAdapter: IntegrationProviderAdapter = {
  id: "tiktok_shop_affiliate",
  category: "affiliate",
  displayName: "TikTok Shop (Afiliado)",
  authType: "oauth2",
  requiredEnvKeys: ["TIKTOK_SHOP_AFFILIATE_APP_KEY", "TIKTOK_SHOP_AFFILIATE_APP_SECRET", "TIKTOK_SHOP_AFFILIATE_REDIRECT_URI"],
  requiredScopes: ["creator.affiliate.commission", "creator.affiliate.products"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://partner.tiktokshop.com/docv2/page/affiliate-overview",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(_env, deps): Promise<ProviderTestResult> {
    if (!deps?.accessToken) {
      return { ok: false, latencyMs: 0, message: "Token Affiliate do TikTok Shop ausente." };
    }
    return { ok: false, latencyMs: 0, message: "Chamada de verificação Affiliate requer app aprovado no TikTok Partner Center." };
  },
};

export const amazonAssociatesAdapter: IntegrationProviderAdapter = {
  id: "amazon_associates",
  category: "affiliate",
  displayName: "Amazon Associados",
  authType: "sigv4",
  requiredEnvKeys: ["AMAZON_ACCESS_KEY", "AMAZON_SECRET_KEY", "AMAZON_PARTNER_TAG"],
  requiredScopes: ["paapi:searchitems", "paapi:getitems"],
  requiresExternalApproval: true,
  developerPortalUrl: "https://webservices.amazon.com/paapi5/documentation/",
  getConfigStatus(env) {
    return buildStatus(this, env);
  },
  async testConnection(env): Promise<ProviderTestResult> {
    const { missing } = evaluateRequiredEnv(env, this.requiredEnvKeys);
    if (missing.length > 0) {
      return { ok: false, latencyMs: 0, message: `Faltam chaves AWS SigV4: ${missing.join(", ")}.` };
    }
    return { ok: false, latencyMs: 0, message: "Teste ao vivo PA-API 5.0 exige aprovação de vendas qualificáveis na Amazon Associados." };
  },
};

export const COMMERCE_2C_ADAPTERS: readonly IntegrationProviderAdapter[] = [
  mercadoLivreAdapter,
  shopifyAdapter,
  tiktokShopSellerAdapter,
  tiktokShopAffiliateAdapter,
  amazonAssociatesAdapter,
];
