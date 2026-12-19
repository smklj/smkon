import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Motor seguro de validação de webhooks: HMAC-SHA256 em tempo constante,
 * proteção contra replay (janela de timestamp) e interface de idempotência.
 */

export const DEFAULT_REPLAY_TOLERANCE_SECONDS = 300;

export function computeHmacSha256Hex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function verifyHmacSha256Hex(
  payload: string,
  secret: string,
  receivedHex: string | null | undefined,
): boolean {
  if (!secret || !receivedHex) return false;
  const normalized = receivedHex.trim().toLowerCase().replace(/^sha256=/, "");
  if (!/^[0-9a-f]{64}$/.test(normalized)) return false;
  const expected = computeHmacSha256Hex(payload, secret);
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(normalized, "hex"));
}

export function isTimestampWithinTolerance(
  timestampSeconds: number,
  toleranceSeconds = DEFAULT_REPLAY_TOLERANCE_SECONDS,
  nowMs = Date.now(),
): boolean {
  if (!Number.isFinite(timestampSeconds) || timestampSeconds <= 0) return false;
  const nowSeconds = Math.floor(nowMs / 1000);
  return Math.abs(nowSeconds - timestampSeconds) <= toleranceSeconds;
}

export interface WebhookIdempotencyStore {
  hasProcessed(provider: string, eventId: string): Promise<boolean>;
  markProcessed(provider: string, eventId: string): Promise<void>;
}

export class InMemoryWebhookIdempotencyStore implements WebhookIdempotencyStore {
  private readonly seen = new Set<string>();

  private key(provider: string, eventId: string): string {
    return `${provider}:${eventId}`;
  }

  async hasProcessed(provider: string, eventId: string): Promise<boolean> {
    return this.seen.has(this.key(provider, eventId));
  }

  async markProcessed(provider: string, eventId: string): Promise<void> {
    this.seen.add(this.key(provider, eventId));
  }
}
