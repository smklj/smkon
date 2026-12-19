import { ALL_PROVIDER_ADAPTERS } from "../adapters/index.ts";
import type { ProviderConfigStatus, ProviderDiagnosticStatus } from "./adapter.ts";

/**
 * Engine de Diagnóstico Real (Etapa 3 — Segurança & Admin).
 * Calcula dinamicamente o estado de todos os adapters sem booleanos fixos nem stubs.
 */

export type SecurityAdminSummary = {
  total: number;
  operational: number;
  ready_for_credentials: number;
  pending_platform_review: number;
  action_required: number;
  not_implemented: number;
  needs_investigation: number;
  encryptionKeyConfigured: boolean;
  providers: ProviderConfigStatus[];
};

const ENCRYPTION_ENV_KEYS = [
  "INTEGRATION_TOKEN_ENCRYPTION_KEY",
  "MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY",
] as const;

export function runSecurityAdminDiagnostics(
  env: Readonly<Record<string, string | undefined>>,
): SecurityAdminSummary {
  const providers = ALL_PROVIDER_ADAPTERS.map((adapter) => adapter.getConfigStatus(env));
  const counts: Record<ProviderDiagnosticStatus, number> = {
    operational: 0,
    ready_for_credentials: 0,
    pending_platform_review: 0,
    action_required: 0,
    not_implemented: 0,
    needs_investigation: 0,
  };
  for (const p of providers) {
    counts[p.status]++;
  }
  const encryptionKeyConfigured = ENCRYPTION_ENV_KEYS.some(
    (k) => typeof env[k] === "string" && env[k]!.trim().length >= 32,
  );
  return {
    total: providers.length,
    ...counts,
    encryptionKeyConfigured,
    providers,
  };
}
