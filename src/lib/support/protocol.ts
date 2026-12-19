/**
 * Geração e validação de protocolos únicos de suporte (SMK-SUP-YYYYMMDD-XXXXX)
 * e cookies HMAC de acesso do cliente ao próprio ticket (isolamento estrito OS-01 §6).
 */
import { createHmac, randomBytes } from "node:crypto";
import { sha256Hex, timingSafeHexEqual } from "../security/store-security.ts";

const PROTOCOL_RE = /^SMK-SUP-[0-9]{8}-[A-Z0-9]{5,8}$/;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateSupportProtocol(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const bytes = randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `SMK-SUP-${y}${m}${d}-${suffix}`;
}

export function safeSupportProtocol(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim().toUpperCase();
  return PROTOCOL_RE.test(clean) ? clean : null;
}

export function supportAccessCookieName(protocol: string): string {
  return `smkon_sup_${protocol.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

let ephemeralKey: string | null = null;

function signingKey(): string {
  const configured = process.env.STORE_TOKEN_ENCRYPTION_KEY || process.env.SUPABASE_SECRET_KEY;
  if (configured) return configured;
  if (!ephemeralKey) ephemeralKey = randomBytes(32).toString("hex");
  return ephemeralKey;
}

export function createVerifiedSupportCookieValue(protocol: string, customerEmail: string): string {
  const sig = createHmac("sha256", signingKey())
    .update(`support:v1:${protocol.trim().toUpperCase()}:${customerEmail.trim().toLowerCase()}`)
    .digest("hex");
  return `sv1.${sig}`;
}

export function hasValidSupportAccessCookie(params: {
  protocol: string;
  accessTokenHash?: string | null;
  customerEmail?: string | null;
  cookieValue?: string | null;
}): boolean {
  const { protocol, accessTokenHash, customerEmail, cookieValue } = params;
  if (!cookieValue || typeof cookieValue !== "string") return false;
  const trimmed = cookieValue.trim();

  if (trimmed.startsWith("sv1.") && customerEmail) {
    const expected = createVerifiedSupportCookieValue(protocol, customerEmail);
    return timingSafeHexEqual(trimmed.slice(4), expected.slice(4));
  }

  if (accessTokenHash) {
    return timingSafeHexEqual(sha256Hex(trimmed), accessTokenHash);
  }

  return false;
}
