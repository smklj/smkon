/**
 * Referências · reconhecimento e normalização do link (função pura, sem rede).
 *
 * - Só hosts oficiais de cada plataforma (lista fechada; domínio parecido não passa).
 * - Remove rastreadores (utm, igsh, si, fbclid…) e o fragmento, para que o mesmo
 *   vídeo colado de jeitos diferentes vire o mesmo link e não duplique.
 * - Extrai o identificador público quando o formato permite (vídeo, Reel, anúncio).
 * - O link nunca é acessado diretamente pelo servidor: ver oembed.ts.
 */
import { ValidationError } from "../http/errors.ts";
import type { ReferencePlatform } from "./types.ts";

export type ParsedReferenceUrl = {
  /** Link canônico (https, sem rastreadores), usado como chave de duplicidade. */
  url: string;
  platform: ReferencePlatform;
  externalId: string | null;
  /** O endpoint oEmbed oficial aceita este link (TikTok e YouTube). */
  oembed: boolean;
  /** Perfil do autor quando ele aparece no próprio link (TikTok, Instagram). */
  authorHandle: string | null;
};

const MAX_URL = 2048;

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function platformOf(host: string): ReferencePlatform | null {
  // Mesmo alfabeto da constraint do banco (sem "_" e sem caracteres fora de [a-z0-9.-]).
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  if (["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"].includes(host)) return "tiktok";
  if (host === "instagram.com" || host === "www.instagram.com") return "instagram";
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(host)) return "youtube";
  if (hostIs(host, "shopee.com.br") || host === "shp.ee") return "shopee";
  if (hostIs(host, "mercadolivre.com.br") || host === "mercadolivre.com") return "mercado_livre";
  return null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function invalid(message: string): never {
  throw new ValidationError(message);
}

/** Aceita o link como colado (com ou sem https://) e devolve a forma canônica. */
export function parseReferenceUrl(input: string): ParsedReferenceUrl {
  const parsed = canonicalize(input);
  // A forma canônica pode crescer (acentos viram %XX): o limite do banco vale para ela.
  if (parsed.url.length > MAX_URL) invalid("Link longo demais.");
  return parsed;
}

function canonicalize(input: string): ParsedReferenceUrl {
  const raw = input.trim();
  if (!raw) invalid("Cole o link do vídeo ou do anúncio.");
  if (raw.length > MAX_URL || /\s/.test(raw)) invalid("Link inválido.");
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return invalid("Link inválido.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") invalid("Use um link https.");
  if (parsed.username || parsed.password || parsed.port) invalid("Link inválido.");

  const host = parsed.hostname.toLowerCase();
  const platform = platformOf(host);
  if (!platform) invalid("Plataforma não aceita. Use links de TikTok, Instagram, YouTube Shorts, Shopee ou Mercado Livre.");
  const path = parsed.pathname.replace(/\/{2,}/g, "/");

  switch (platform) {
    case "tiktok": {
      if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
        const code = path.match(/^\/([A-Za-z0-9]{5,20})\/?$/)?.[1];
        if (!code) invalid("Link curto do TikTok inválido.");
        return { url: `https://${host}/${code}/`, platform, externalId: null, oembed: false, authorHandle: null };
      }
      const video = path.match(/^\/@([A-Za-z0-9._]{1,64})\/(video|photo)\/(\d{8,25})\/?$/);
      if (video) {
        return {
          url: `https://www.tiktok.com/@${video[1]}/${video[2]}/${video[3]}`,
          platform,
          externalId: video[3],
          oembed: video[2] === "video",
          authorHandle: video[1],
        };
      }
      const short = path.match(/^\/t\/([A-Za-z0-9]{5,20})\/?$/);
      if (short) return { url: `https://www.tiktok.com/t/${short[1]}/`, platform, externalId: null, oembed: false, authorHandle: null };
      return invalid("Cole o link de um vídeo do TikTok (tiktok.com/@perfil/video/…).");
    }
    case "instagram": {
      const post = path.match(/^\/(?:([A-Za-z0-9._]{1,30})\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,64})\/?$/);
      if (!post) invalid("Cole o link de um Reel ou post do Instagram.");
      const kind = post[2] === "reels" ? "reel" : post[2];
      return { url: `https://www.instagram.com/${kind}/${post[3]}/`, platform, externalId: post[3], oembed: false, authorHandle: post[1] ?? null };
    }
    case "youtube": {
      let id: string | null = null;
      let shorts = false;
      if (host === "youtu.be") {
        id = path.slice(1).replace(/\/$/, "");
      } else if (/^\/shorts\/[^/]+\/?$/.test(path)) {
        id = path.split("/")[2];
        shorts = true;
      } else if (path === "/watch") {
        id = parsed.searchParams.get("v");
      }
      if (!id || !YOUTUBE_ID.test(id)) invalid("Cole o link de um Short ou vídeo do YouTube.");
      return {
        url: shorts ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
        platform,
        externalId: id,
        oembed: true,
        authorHandle: null,
      };
    }
    case "shopee": {
      if (host === "shp.ee") {
        const code = path.match(/^\/([A-Za-z0-9]{3,32})\/?$/)?.[1];
        if (!code) invalid("Link curto da Shopee inválido.");
        return { url: `https://shp.ee/${code}`, platform, externalId: null, oembed: false, authorHandle: null };
      }
      if (path === "/" || path === "") invalid("Cole o link de um produto ou vídeo da Shopee.");
      const item = path.match(/-i\.(\d{1,20})\.(\d{1,20})\/?$/) ?? path.match(/^\/product\/(\d{1,20})\/(\d{1,20})\/?$/);
      return {
        url: `https://${host}${path.replace(/\/$/, "")}`,
        platform,
        externalId: item ? `${item[1]}.${item[2]}` : null,
        oembed: false,
        authorHandle: null,
      };
    }
    case "mercado_livre": {
      if (path === "/" || path === "") invalid("Cole o link de um produto ou vídeo do Mercado Livre.");
      const item = path.match(/\/(MLB)-?(\d{5,15})/i) ?? path.match(/\/p\/(MLB)(\d{5,15})/i);
      return {
        url: `https://${host}${path.replace(/\/$/, "")}`,
        platform,
        externalId: item ? `MLB${item[2]}` : null,
        oembed: false,
        authorHandle: null,
      };
    }
  }
}

/** Link público do perfil a partir do @ que já está no link (sem acessar a plataforma). */
export function profileUrl(platform: ReferencePlatform, handle: string): string | null {
  if (platform === "tiktok") return `https://www.tiktok.com/@${handle}`;
  if (platform === "instagram") return `https://www.instagram.com/${handle}/`;
  return null;
}
