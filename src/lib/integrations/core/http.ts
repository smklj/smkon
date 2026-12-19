/**
 * Cliente HTTP padronizado para integrações:
 * - timeout via AbortController
 * - retry com backoff exponencial + jitter em 429/5xx
 * - respeito ao header Retry-After
 * - erros sanitizados (nunca inclui Authorization ou corpo bruto)
 */

export type ResilientFetchOptions = {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 10_000);
  }
  return null;
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: ResilientFetchOptions = {},
): Promise<Response> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 200;
  const sleep = options.sleep ?? defaultSleep;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      const shouldRetry =
        attempt < maxRetries && (response.status === 429 || response.status >= 500);
      if (!shouldRetry) return response;

      const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"));
      const jitter = Math.floor(Math.random() * 50);
      const delay = retryAfter ?? baseDelayMs * 2 ** attempt + jitter;
      await sleep(delay);
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt >= maxRetries) break;
      const jitter = Math.floor(Math.random() * 50);
      await sleep(baseDelayMs * 2 ** attempt + jitter);
    }
  }

  const isAbort = lastError instanceof Error && lastError.name === "AbortError";
  throw new Error(isAbort ? "integration_http_timeout" : "integration_http_unreachable");
}
