/**
 * Referências · leitura de metadados públicos pelo oEmbed oficial.
 *
 * Regras:
 * - Só os endpoints oficiais e públicos (sem chave, sem custo): TikTok e YouTube.
 *   Instagram exige token de app da Meta; Shopee e Mercado Livre não têm oEmbed.
 *   Nesses casos os dados são preenchidos à mão.
 * - O servidor nunca acessa o link colado (evita SSRF): só chama o host fixo do
 *   provedor, passando o link como parâmetro.
 * - Guarda só título, autor e provedor. Miniatura e HTML de incorporação são
 *   descartados: nada da mídia de terceiros é baixado nem guardado.
 * - Qualquer falha (rede, tempo, formato) devolve null; a referência é salva
 *   com dados manuais, sem travar o usuário.
 */
import type { ReferencePlatform } from "./types.ts";

export type OEmbedMetadata = {
  title: string | null;
  authorName: string | null;
  authorUrl: string | null;
  providerName: string | null;
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const ENDPOINTS: Partial<Record<ReferencePlatform, (url: string) => string>> = {
  tiktok: (url) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
  youtube: (url) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
};

/** Domínios aceitos no link do autor devolvido pelo provedor. */
const AUTHOR_HOSTS: Partial<Record<ReferencePlatform, string[]>> = {
  tiktok: ["tiktok.com"],
  youtube: ["youtube.com"],
};

export const OEMBED_TIMEOUT_MS = 4000;
const MAX_BODY_BYTES = 64 * 1024;

export function oembedEndpoint(platform: ReferencePlatform, url: string): string | null {
  const build = ENDPOINTS[platform];
  return build ? build(url) : null;
}

/** Texto curto e limpo: sem caracteres de controle, espaços simples, cortado em `max`. */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return Array.from(text).slice(0, max).join("");
}

function cleanAuthorUrl(value: unknown, platform: ReferencePlatform): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowed = AUTHOR_HOSTS[platform] ?? [];
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!allowed.some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
    url.hash = "";
    url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** Valida o JSON do provedor e fica só com os campos permitidos. */
export function parseOEmbedPayload(payload: unknown, platform: ReferencePlatform): OEmbedMetadata | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const metadata: OEmbedMetadata = {
    title: cleanText(data.title, 500),
    authorName: cleanText(data.author_name, 200),
    authorUrl: cleanAuthorUrl(data.author_url, platform),
    providerName: cleanText(data.provider_name, 100),
  };
  return metadata.title || metadata.authorName ? metadata : null;
}

/** Consulta o oEmbed oficial. Nunca lança: falha vira null. */
export async function fetchOEmbed(
  platform: ReferencePlatform,
  url: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = OEMBED_TIMEOUT_MS,
): Promise<OEmbedMetadata | null> {
  const endpoint = oembedEndpoint(platform, url);
  if (!endpoint) return null;
  try {
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) return null;
    const body = await response.text();
    if (body.length > MAX_BODY_BYTES) return null;
    return parseOEmbedPayload(JSON.parse(body), platform);
  } catch {
    return null;
  }
}
