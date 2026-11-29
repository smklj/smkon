/**
 * Fábrica de Reels · R2 — validação do pedido de roteiro (função pura, testada).
 */
import { ValidationError } from "../http/errors.ts";
import { isPlainObject, isUuid } from "../validation/fields.ts";
import { isScriptPattern, type ScriptPattern } from "./script.ts";

export type ScriptRequest = { productId: string; duration: number; pattern?: ScriptPattern; publishOn?: string };

/** Corpo da rota: produto, duração do vídeo (s), padrão opcional e dia de publicação opcional. */
export function parseScriptRequest(body: unknown): ScriptRequest {
  if (!isPlainObject(body)) throw new ValidationError("Corpo da requisição inválido.");
  const raw = body as Record<string, unknown>;
  if (!isUuid(raw.productId)) throw new ValidationError("Escolha um produto.");
  const duration = raw.duration === undefined ? 30 : raw.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 1 || duration > 180) {
    throw new ValidationError("Duração do vídeo: de 1 a 180 segundos.");
  }
  if (raw.pattern !== undefined && raw.pattern !== null && raw.pattern !== "" && !isScriptPattern(raw.pattern)) {
    throw new ValidationError("Padrão de gancho inválido.");
  }
  if (raw.publishOn !== undefined && raw.publishOn !== null && typeof raw.publishOn !== "string") {
    throw new ValidationError("Data de publicação inválida (use aaaa-mm-dd).");
  }
  return {
    productId: raw.productId,
    duration,
    ...(isScriptPattern(raw.pattern) ? { pattern: raw.pattern } : {}),
    ...(typeof raw.publishOn === "string" && raw.publishOn ? { publishOn: raw.publishOn } : {}),
  };
}

