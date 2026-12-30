/**
 * Headers de segurança.
 *
 * - `securityHeaders()`: headers fixos, aplicados a todas as respostas via next.config.ts.
 * - `contentSecurityPolicy({ nonce })`: CSP por requisição, montada no Proxy (src/proxy.ts)
 *   com um nonce novo a cada requisição. O Next.js lê o nonce do cabeçalho
 *   `Content-Security-Policy` da requisição e o aplica aos seus scripts e estilos inline.
 *
 * Decisões (docs/S6_1_PROGRESS.md):
 * - script-src sem 'unsafe-inline' e sem 'strict-dynamic': os chunks do Next vêm de 'self'.
 * - COOP/COEP (isolamento de origem, exigido por SharedArrayBuffer/WASM multithread) valem SÓ nas
 *   rotas do Content Studio (`studioIsolationHeaders`). Na loja e no painel eles quebrariam popups de
 *   pagamento, pixels, fontes e imagens de terceiros (docs/ARCHITECTURE_DECISIONS.md, ADR-003).
 * - style-src: elementos <style> só com nonce; atributos style="" liberados em style-src-attr
 *   (usados em gráficos e acentos; não executam código e não aceitam nonce).
 */

type CspOptions = { nonce: string; supabaseUrl?: string; isDev?: boolean };

export const NONCE_HEADER = "x-nonce";
export const CSP_HEADER = "Content-Security-Policy";

const NONCE_PATTERN = /^[A-Za-z0-9+/]{16,}={0,2}$/;

/** Nonce imprevisível de 128 bits em base64 (Web Crypto: funciona no Proxy e no Node). */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function supabaseOrigins(supabaseUrl?: string): { http: string; ws: string } {
  let http = "https://*.supabase.co";
  if (supabaseUrl) {
    try {
      http = new URL(supabaseUrl).origin;
    } catch {
      // URL inválida: mantém o curinga do Supabase em vez de derrubar a requisição.
    }
  }
  return { http, ws: http.replace(/^https:/, "wss:").replace(/^http:/, "ws:") };
}

export function contentSecurityPolicy({ nonce, supabaseUrl, isDev = false }: CspOptions): string {
  if (!NONCE_PATTERN.test(nonce)) throw new Error("CSP nonce inválido.");
  const supabase = supabaseOrigins(supabaseUrl);
  const nonceSource = `'nonce-${nonce}'`;
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      nonceSource,
      "https://www.googletagmanager.com",
      "https://connect.facebook.net",
      "https://analytics.tiktok.com",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", nonceSource],
    "style-src-attr": ["'unsafe-inline'"],
    // Mídia do workspace vem do Storage por URL assinada; imagens de catálogo externo (ex.: Shopee) usam HTTPS.
    "img-src": ["'self'", "data:", "blob:", supabase.http, "https:"],
    "media-src": ["'self'", "blob:", supabase.http],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      supabase.http,
      supabase.ws,
      "https://www.google-analytics.com",
      "https://analytics.google.com",
      "https://www.facebook.com",
      "https://analytics.tiktok.com",
      ...(isDev ? ["ws:"] : []),
    ],
    "frame-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "worker-src": ["'self'", "blob:"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self), usb=(), interest-cohort=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  ];
}

/**
 * Rotas do Content Studio que recebem isolamento de origem (COOP + COEP). Padrões do `headers()`
 * do next.config. Nada fora daqui (loja, checkout, painel) recebe COOP/COEP.
 */
export const STUDIO_ISOLATED_SOURCES = [
  "/studio",
  "/studio/:path*",
  "/admin/studio",
  "/admin/studio/:path*",
] as const;

/**
 * Scripts de Web Worker (transcritor, encoders) criados por uma página isolada precisam vir com COEP
 * compatível, senão o navegador recusa o worker. O caminho do worker muda entre `next build` e vinext,
 * então o header vai em todo `/_next/static/*`: COEP só tem efeito em documentos e workers, e esses
 * arquivos são JS/CSS do próprio app; nenhuma página da loja ganha isolamento por isso.
 */
export const STUDIO_WORKER_SCRIPT_SOURCES = ["/_next/static/:path*"] as const;

/**
 * COEP `credentialless` (e não `require-corp`): libera imagens/mídia de terceiros sem CORP,
 * carregadas sem cookies (ex.: URLs assinadas do Supabase Storage continuam funcionando).
 */
export function studioIsolationHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  ];
}

export function workerScriptHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ];
}

/** O caminho recebe isolamento de origem? (espelha STUDIO_ISOLATED_SOURCES; usado em testes e no proxy). */
export function isStudioIsolatedPath(pathname: string): boolean {
  return /^\/(admin\/)?studio(\/|$)/.test(pathname);
}
