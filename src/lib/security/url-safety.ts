const HTTP_PROTOCOLS = new Set(["http:", "https:"]);
const ORDER_CODE_RE = /^SMK-[A-Z0-9-]{4,24}$/;

/** Sanitiza URLs externas aceitando apenas http:// ou https:// (compatível com client e server). */
export function safeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;
  try {
    const parsed = new URL(trimmed);
    if (!HTTP_PROTOCOLS.has(parsed.protocol)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Normaliza e valida código de pedido no formato SMK-... */
export function safeOrderCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim().toUpperCase();
  return ORDER_CODE_RE.test(clean) ? clean : null;
}
