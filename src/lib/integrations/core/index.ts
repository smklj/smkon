/**
 * Barrel do núcleo unificado de integrações (Etapa 1).
 * Reexporta o cofre AES-256-GCM já existente em ../shared/token-envelope.ts.
 */
export * from "./adapter.ts";
export * from "./oauth.ts";
export * from "./webhook.ts";
export * from "./http.ts";
export {
  encryptToken,
  decryptToken,
  isTokenEnvelope,
  loadTokenKeyring,
  type TokenEnvelope,
  type TokenEnvelopeContext,
  type TokenKeyring,
} from "../shared/token-envelope.ts";
