/**
 * Contrato único para todos os Hubs de Integração (Etapa 1).
 * Mantém a taxonomia de status alinhada ao painel Segurança & Admin.
 */

export type ProviderAuthType = "oauth2" | "api_key" | "sigv4" | "hybrid";

export type ProviderCategory =
  | "social"
  | "marketplace"
  | "affiliate"
  | "payment"
  | "ads";

export type ProviderDiagnosticStatus =
  | "operational"
  | "ready_for_credentials"
  | "pending_platform_review"
  | "action_required"
  | "not_implemented"
  | "needs_investigation";

export type ProviderConfigStatus = {
  providerId: string;
  status: ProviderDiagnosticStatus;
  configuredEnvKeys: string[];
  missingEnvKeys: string[];
  webhookConfigured: boolean;
  reason: string;
};

export type ProviderTestResult = {
  ok: boolean;
  latencyMs: number;
  message: string;
  httpStatus?: number;
  accountLabel?: string;
};

export type WebhookVerificationResult =
  | { ok: true; eventId: string; eventType: string; receivedAt: string }
  | { ok: false; status: 400 | 401 | 403; reason: string };

export interface IntegrationProviderAdapter {
  readonly id: string;
  readonly category: ProviderCategory;
  readonly displayName: string;
  readonly authType: ProviderAuthType;
  readonly requiredEnvKeys: readonly string[];
  readonly requiredScopes: readonly string[];
  readonly requiresExternalApproval: boolean;
  readonly webhookEnvKey?: string;
  readonly developerPortalUrl: string;

  getConfigStatus(env: Readonly<Record<string, string | undefined>>): ProviderConfigStatus;
  testConnection(
    env: Readonly<Record<string, string | undefined>>,
    deps?: { fetch?: typeof globalThis.fetch; accessToken?: string },
  ): Promise<ProviderTestResult>;
  verifyWebhookSignature?(
    rawBody: string,
    headers: Readonly<Record<string, string | undefined>>,
    secret: string,
    nowMs?: number,
  ): WebhookVerificationResult;
}

export function evaluateRequiredEnv(
  env: Readonly<Record<string, string | undefined>>,
  requiredKeys: readonly string[],
): { configured: string[]; missing: string[] } {
  const configured: string[] = [];
  const missing: string[] = [];
  for (const key of requiredKeys) {
    const val = env[key];
    if (typeof val === "string" && val.trim().length > 0) {
      configured.push(key);
    } else {
      missing.push(key);
    }
  }
  return { configured, missing };
}
