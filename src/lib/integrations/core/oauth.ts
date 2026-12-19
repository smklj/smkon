import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Utilitários OAuth2 seguros: state anti-CSRF com TTL e PKCE (S256).
 */

export type PkcePair = {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
};

export function createPkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge, codeChallengeMethod: "S256" };
}

export function generateOAuthState(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

export function verifyOAuthState(
  expected: string | null | undefined,
  received: string | null | undefined,
): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length || a.length < 16) return false;
  return timingSafeEqual(a, b);
}

export function isStateExpired(createdAtMs: number, ttlMs: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(ttlMs) || ttlMs <= 0) return true;
  return nowMs - createdAtMs > ttlMs;
}
