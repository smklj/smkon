/**
 * Token/Cookie HMAC para isolamento seguro de tickets de clientes na loja pública (OS 01).
 * Segue o mesmo padrão criptográfico de `store-security.ts` (compatível com Cloudflare Workers).
 */
import { createHmac, randomBytes } from "node:crypto";
import { timingSafeHexEqual } from "../security/store-security.ts";

let ephemeralSupportKey: string | null = null;

function getSupportSigningKey(): string {
  const configured = process.env.STORE_TOKEN_ENCRYPTION_KEY || process.env.SUPABASE_SECRET_KEY;
  if (configured) return configured;
  if (!ephemeralSupportKey) {
    ephemeralSupportKey = randomBytes(32).toString("hex");
  }
  return ephemeralSupportKey;
}

export function supportTicketCookieName(protocol: string): string {
  const safe = protocol.replace(/[^A-Za-z0-9_-]/g, "");
  return `smkon_sup_${safe}`;
}

export function createSupportAccessToken(protocol: string, customerEmail: string): string {
  const cleanProtocol = protocol.trim().toUpperCase();
  const cleanEmail = customerEmail.trim().toLowerCase();
  return createHmac("sha256", getSupportSigningKey())
    .update(`support_access:${cleanProtocol}:${cleanEmail}`)
    .digest("hex");
}

export function verifySupportAccessToken(
  token: string | null | undefined,
  protocol: string,
  customerEmail: string,
): boolean {
  if (!token) return false;
  const expected = createSupportAccessToken(protocol, customerEmail);
  return timingSafeHexEqual(token, expected);
}

