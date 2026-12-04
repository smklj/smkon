import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
export { safeHttpUrl, safeOrderCode } from "./url-safety.ts";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function timingSafeHexEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (cleanA.length !== cleanB.length || !/^[a-f0-9]+$/.test(cleanA) || !/^[a-f0-9]+$/.test(cleanB)) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(cleanA, "hex"), Buffer.from(cleanB, "hex"));
  } catch {
    return false;
  }
}

export function orderAccessCookieName(orderCode: string): string {
  const safeCode = orderCode.replace(/[^A-Za-z0-9_-]/g, "");
  return `smkon_order_${safeCode}`;
}

export function getClientIp(request: NextRequest | Request): string {
  const h = request.headers;
  const cfIp = h.get("cf-connecting-ip");
  if (cfIp) return cfIp.split(",")[0].trim().slice(0, 64);
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
  const realIp = h.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  return "unknown";
}

type RateBucket = { count: number; resetAt: number };
const rateStore = new Map<string, RateBucket>();

/** Limite de taxa em janela móvel por isolate para mitigar força bruta e spam em endpoints públicos. */
export function checkStoreRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  if (rateStore.size > 2000) {
    for (const [k, v] of rateStore.entries()) {
      if (v.resetAt <= now) rateStore.delete(k);
    }
  }

  const current = rateStore.get(bucketKey);
  if (!current || current.resetAt <= now) {
    rateStore.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

let ephemeralFallbackKey: string | null = null;

function getOrderSigningKey(): string {
  const configured =
    process.env.STORE_TOKEN_ENCRYPTION_KEY || process.env.SUPABASE_SECRET_KEY;
  if (configured) return configured;

  // Inicialização preguiçosa (Workers proíbem randomBytes no escopo global)
  if (!ephemeralFallbackKey) {
    ephemeralFallbackKey = randomBytes(32).toString("hex");
  }
  return ephemeralFallbackKey;
}

/** Cria cookie HMAC verificável após o comprador confirmar o e-mail do pedido. */
export function createVerifiedOrderCookieValue(orderCode: string, customerEmail: string): string {
  const cleanCode = orderCode.trim().toUpperCase();
  const cleanEmail = customerEmail.trim().toLowerCase();
  const sig = createHmac("sha256", getOrderSigningKey())
    .update(`verify:${cleanCode}:${cleanEmail}`)
    .digest("hex");
  return `v1.${sig}`;
}

export function hasValidOrderAccessCookie(params: {
  orderCode: string;
  accessTokenHash?: string | null;
  customerEmail?: string | null;
  cookieValue?: string | null;
}): boolean {
  const { orderCode, accessTokenHash, customerEmail, cookieValue } = params;
  if (!cookieValue || typeof cookieValue !== "string") return false;
  const trimmed = cookieValue.trim();

  if (trimmed.startsWith("v1.") && customerEmail) {
    const expected = createVerifiedOrderCookieValue(orderCode, customerEmail);
    return timingSafeHexEqual(trimmed.slice(3), expected.slice(3));
  }

  if (accessTokenHash) {
    return timingSafeHexEqual(sha256Hex(trimmed), accessTokenHash);
  }

  return false;
}
