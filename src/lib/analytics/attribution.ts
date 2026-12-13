/**
 * Atribuição da visita (ADR-008): UTMs capturadas na chegada, guardadas no aparelho e gravadas no pedido.
 *
 * Modelo: primeiro toque + último toque não direto, janela de 30 dias.
 * - Chegada com UTM, clique de anúncio (gclid etc.) ou referência externa = novo toque (vira o "último").
 * - Visita direta não apaga uma campanha anterior (padrão de "último clique não direto").
 * - Navegação interna (referência do próprio site, sem UTM) não é toque.
 * Puro: sem `window`, sem banco.
 */

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
export type UtmKey = (typeof UTM_KEYS)[number];
export type Utm = Record<UtmKey, string | null>;

export const TRAFFIC_TYPES = [
  "paid_media",
  "social",
  "email",
  "affiliate",
  "organic_search",
  "referral",
  "direct",
  "unknown",
] as const;
export type TrafficType = (typeof TRAFFIC_TYPES)[number];

export type AttributionTouch = Utm & {
  traffic_type: TrafficType;
  landing_path: string | null;
  referrer_host: string | null;
  touched_at: string;
};

export type StoredAttribution = { v: 1; first: AttributionTouch; last: AttributionTouch };

export const ATTRIBUTION_WINDOW_DAYS = 30;
const UTM_MAX = 150;

const PAID_MEDIUMS = new Set([
  "cpc", "ppc", "cpm", "cpv", "cpa", "paid", "paidsocial", "paid_social", "paid-social", "paidsearch",
  "paid_search", "display", "ads", "ad", "banner", "retargeting", "remarketing", "anuncio", "anuncios",
]);
const SOCIAL_MEDIUMS = new Set(["social", "social_media", "social-media", "sm", "organic_social", "social_organic", "bio", "story", "stories", "reels"]);
const EMAIL_MEDIUMS = new Set(["email", "e-mail", "e_mail", "newsletter", "mail"]);
const AFFILIATE_MEDIUMS = new Set(["affiliate", "affiliates", "afiliado", "afiliados", "partner", "parceiro"]);
const ORGANIC_MEDIUMS = new Set(["organic", "seo"]);

const SOCIAL_SOURCES = [
  "instagram", "facebook", "fb", "ig", "tiktok", "youtube", "yt", "whatsapp", "wa", "twitter", "x",
  "threads", "pinterest", "linkedin", "kwai", "telegram", "reddit",
];
const SOCIAL_HOSTS = [
  "instagram.com", "facebook.com", "fb.com", "fb.me", "t.co", "x.com", "twitter.com", "tiktok.com",
  "youtube.com", "youtu.be", "wa.me", "whatsapp.com", "pinterest.com", "pin.it", "linkedin.com", "lnkd.in",
  "threads.net", "threads.com", "kwai.com", "t.me", "telegram.org", "reddit.com",
];
const SEARCH_HOSTS = ["google.", "bing.com", "duckduckgo.com", "search.yahoo.", "yahoo.com", "ecosia.org", "yandex.", "baidu.com", "search.brave.com"];
/** Identificadores de clique que só existem em anúncio pago. `fbclid` fica de fora: aparece em link orgânico. */
const PAID_CLICK_IDS = ["gclid", "gbraid", "wbraid", "msclkid", "ttclid", "dclid", "li_fat_id"];

/** Texto livre de UTM: sem controle, espaços colapsados, até 150 caracteres. Vazio vira null. */
export function sanitizeUtmValue(value: unknown, { lower = false } = {}): string | null {
  if (typeof value !== "string") return null;
  let clean = value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (lower) clean = clean.toLowerCase();
  return clean.slice(0, UTM_MAX);
}

export function readUtm(params: URLSearchParams): Utm {
  return {
    utm_source: sanitizeUtmValue(params.get("utm_source"), { lower: true }),
    utm_medium: sanitizeUtmValue(params.get("utm_medium"), { lower: true }),
    utm_campaign: sanitizeUtmValue(params.get("utm_campaign")),
    utm_content: sanitizeUtmValue(params.get("utm_content")),
  };
}

export function hasUtm(utm: Utm): boolean {
  return UTM_KEYS.some((k) => utm[k] !== null);
}

export function hostFromReferrer(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.toLowerCase().replace(/^www\./, "").slice(0, 255) || null;
  } catch {
    return null;
  }
}

function hostMatches(host: string, list: string[]): boolean {
  return list.some((entry) => (entry.endsWith(".") ? host.startsWith(entry) || host.includes(`.${entry}`) : host === entry || host.endsWith(`.${entry}`)));
}

/** Caminho de chegada sem query (UTM e ids de clique não vão para o banco duas vezes). */
export function landingPath(pathname: string | null | undefined): string | null {
  if (!pathname || !pathname.startsWith("/")) return null;
  return pathname.split(/[?#]/)[0].slice(0, 300);
}

export function classifyTraffic(input: { utm: Utm; referrerHost: string | null; paidClickId?: boolean }): TrafficType {
  const { utm, referrerHost } = input;
  const medium = utm.utm_medium;
  const source = utm.utm_source;
  if (medium) {
    if (PAID_MEDIUMS.has(medium) || medium.includes("paid")) return "paid_media";
    if (AFFILIATE_MEDIUMS.has(medium)) return "affiliate";
    if (EMAIL_MEDIUMS.has(medium)) return "email";
    if (SOCIAL_MEDIUMS.has(medium)) return "social";
    if (ORGANIC_MEDIUMS.has(medium)) return "organic_search";
  }
  if (input.paidClickId) return "paid_media";
  if (source && SOCIAL_SOURCES.includes(source)) return "social";
  if (hasUtm(utm)) return "referral";
  if (referrerHost) {
    if (hostMatches(referrerHost, SEARCH_HOSTS)) return "organic_search";
    if (hostMatches(referrerHost, SOCIAL_HOSTS)) return "social";
    return "referral";
  }
  return "direct";
}

/**
 * Toque da página atual, ou null quando é navegação interna (não muda a atribuição).
 * `siteHost` é o host da própria loja (referência dele = navegação interna).
 */
export function touchFromLanding(input: {
  url: string;
  referrer: string | null | undefined;
  siteHost: string;
  now: Date;
}): AttributionTouch | null {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return null;
  }
  const utm = readUtm(url.searchParams);
  const site = input.siteHost.toLowerCase().replace(/^www\./, "");
  const refHost = hostFromReferrer(input.referrer);
  const external = refHost && refHost !== site ? refHost : null;
  const paidClickId = PAID_CLICK_IDS.some((key) => url.searchParams.has(key));
  if (!hasUtm(utm) && !paidClickId && !external && refHost === site) return null;
  return {
    ...utm,
    traffic_type: classifyTraffic({ utm, referrerHost: external, paidClickId }),
    landing_path: landingPath(url.pathname),
    referrer_host: external,
    touched_at: input.now.toISOString(),
  };
}

function isExpired(touch: AttributionTouch, now: Date): boolean {
  const at = Date.parse(touch.touched_at);
  if (!Number.isFinite(at)) return true;
  return now.getTime() - at > ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

/** Junta o toque novo ao que está guardado (regras no topo do arquivo). */
export function mergeAttribution(
  stored: StoredAttribution | null,
  touch: AttributionTouch | null,
  now: Date,
): StoredAttribution | null {
  const current = stored && !isExpired(stored.last, now) ? stored : null;
  if (!touch) return current;
  if (!current) return { v: 1, first: touch, last: touch };
  if (touch.traffic_type === "direct") return current;
  return { v: 1, first: current.first, last: touch };
}

/** Valida um toque vindo do navegador ou do armazenamento local (nunca confia no formato). */
export function sanitizeTouch(raw: unknown): AttributionTouch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const t = raw as Record<string, unknown>;
  const traffic = typeof t.traffic_type === "string" && (TRAFFIC_TYPES as readonly string[]).includes(t.traffic_type)
    ? (t.traffic_type as TrafficType)
    : null;
  const touchedAt = typeof t.touched_at === "string" && Number.isFinite(Date.parse(t.touched_at))
    ? new Date(Date.parse(t.touched_at)).toISOString()
    : null;
  if (!traffic || !touchedAt) return null;
  const referrer = sanitizeUtmValue(t.referrer_host, { lower: true });
  return {
    utm_source: sanitizeUtmValue(t.utm_source, { lower: true }),
    utm_medium: sanitizeUtmValue(t.utm_medium, { lower: true }),
    utm_campaign: sanitizeUtmValue(t.utm_campaign),
    utm_content: sanitizeUtmValue(t.utm_content),
    traffic_type: traffic,
    landing_path: typeof t.landing_path === "string" ? landingPath(t.landing_path) : null,
    referrer_host: referrer && /^[a-z0-9.-]+$/.test(referrer) ? referrer.slice(0, 255) : null,
    touched_at: touchedAt,
  };
}

export function parseStoredAttribution(raw: string | null | undefined, now: Date): StoredAttribution | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; first?: unknown; last?: unknown };
    if (parsed?.v !== 1) return null;
    const first = sanitizeTouch(parsed.first);
    const last = sanitizeTouch(parsed.last);
    if (!first || !last) return null;
    const stored: StoredAttribution = { v: 1, first, last };
    return isExpired(last, now) ? null : stored;
  } catch {
    return null;
  }
}

/** O que vai junto do pedido no checkout (o servidor valida de novo com `sanitizeOrderAttribution`). */
export type OrderAttributionInput = {
  session_id: string | null;
  first: AttributionTouch | null;
  last: AttributionTouch | null;
  measurement: boolean;
};

export function sanitizeOrderAttribution(raw: unknown, sessionPattern: RegExp): OrderAttributionInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { session_id: null, first: null, last: null, measurement: false };
  }
  const r = raw as Record<string, unknown>;
  const measurement = r.measurement === true;
  if (!measurement) return { session_id: null, first: null, last: null, measurement: false };
  return {
    session_id: typeof r.session_id === "string" && sessionPattern.test(r.session_id) ? r.session_id : null,
    first: sanitizeTouch(r.first),
    last: sanitizeTouch(r.last),
    measurement: true,
  };
}
