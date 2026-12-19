/**
 * Sanitização estrita de diagnóstico técnico enviado em tickets de "Problemas técnicos no site" (OS-01).
 * Whitelist rígida de campos seguros + redação automática de tokens, cookies, senhas e CPFs.
 */

export type SanitizedDiagnostic = {
  pagePath?: string;
  action?: string;
  errorCode?: string;
  requestId?: string;
  viewport?: string;
  userAgentSummary?: string;
  capturedAt: string;
};

const SECRET_PATTERN = /(bearer\s+[a-z0-9._-]+|eyJ[a-zA-Z0-9_-]{10,}|sb_[a-z]+_[a-zA-Z0-9_-]+|password\s*[:=]\s*\S+|cookie\s*[:=]\s*\S+)/gi;
const CPF_PATTERN = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;

function cleanText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .replace(SECRET_PATTERN, "[REDACTED]")
    .replace(CPF_PATTERN, "[REDACTED_DOC]")
    .trim()
    .slice(0, maxLen);
  return cleaned || undefined;
}

export function sanitizeDiagnosticPayload(raw: unknown): SanitizedDiagnostic | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  let pagePath = cleanText(obj.pagePath, 200);
  if (pagePath) {
    // Remove query strings para não capturar tokens/e-mails da URL
    pagePath = pagePath.split("?")[0].split("#")[0];
  }

  const out: SanitizedDiagnostic = {
    pagePath,
    action: cleanText(obj.action, 120),
    errorCode: cleanText(obj.errorCode, 80),
    requestId: cleanText(obj.requestId, 80),
    viewport: cleanText(obj.viewport, 40),
    userAgentSummary: cleanText(obj.userAgentSummary, 160),
    capturedAt: new Date().toISOString(),
  };

  const hasData = Boolean(out.pagePath || out.action || out.errorCode || out.requestId || out.viewport || out.userAgentSummary);
  return hasData ? out : null;
}
