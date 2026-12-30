/**
 * Validação estrita e merge não-destrutivo de `store_settings` (SSOT Painel ↔ Loja).
 * Módulo puro (sem rede, sem banco, sem React), testável via node:test.
 */
import type { StoreBanner, StoreCategoryNav, StoreSocialLinks } from "../store/types.ts";

export type StoreSettingsPatch = {
  store_name?: string;
  store_tagline?: string;
  logo_url?: string | null;
  hero_banners?: StoreBanner[];
  announcement_bar?: { enabled: boolean; text: string; link?: string };
  categories_nav?: StoreCategoryNav[];
  primary_color?: string;
  accent_color?: string;
  support_email?: string | null;
  support_whatsapp?: string | null;
  social_links?: StoreSocialLinks;
  shipping_origin_cep?: string;
  free_shipping_min_cents?: number | null;
  is_store_active?: boolean;
  max_interest_free_installments?: number | null;
  min_installment_cents?: number;
  pix_discount_percent?: number | null;
  legal_business_name?: string | null;
  legal_document?: string | null;
  legal_address?: string | null;
  support_hours_label?: string | null;
  store_alert_email?: string | null;
  meta_pixel_id?: string | null;
  ga4_measurement_id?: string | null;
  google_ads_id?: string | null;
  tiktok_pixel_id?: string | null;
};

type FieldErrors = Record<string, string>;

export type StoreSettingsParseResult =
  | { ok: true; value: StoreSettingsPatch }
  | { ok: false; errors: FieldErrors };

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeHttpsOrPath(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("..")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function isSafeHttps(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function optionalTrimmed(value: unknown, field: string, max: number, errors: FieldErrors, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    errors[field] = `${label}: valor inválido.`;
    return null;
  }
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length > max) {
    errors[field] = `${label}: até ${max} caracteres.`;
    return null;
  }
  return clean;
}

const ALLOWED_KEYS = new Set([
  "store_name",
  "store_tagline",
  "logo_url",
  "hero_banners",
  "announcement_bar",
  "categories_nav",
  "primary_color",
  "accent_color",
  "support_email",
  "support_whatsapp",
  "social_links",
  "shipping_origin_cep",
  "free_shipping_min_cents",
  "is_store_active",
  "max_interest_free_installments",
  "min_installment_cents",
  "pix_discount_percent",
  "legal_business_name",
  "legal_document",
  "legal_address",
  "support_hours_label",
  "store_alert_email",
  "meta_pixel_id",
  "ga4_measurement_id",
  "google_ads_id",
  "tiktok_pixel_id",
]);

export function parseStoreSettingsPatch(body: unknown): StoreSettingsParseResult {
  if (!isPlainObject(body)) {
    return { ok: false, errors: { _form: "Corpo da requisição inválido." } };
  }

  const errors: FieldErrors = {};
  const unknown = Object.keys(body).filter((k) => !ALLOWED_KEYS.has(k));
  if (unknown.length > 0) {
    errors._form = `Campos não permitidos: ${unknown.join(", ")}.`;
  }

  const out: StoreSettingsPatch = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (has("store_name")) {
    const val = optionalTrimmed(body.store_name, "store_name", 120, errors, "Nome da loja");
    if (!val) errors.store_name ??= "Nome da loja é obrigatório.";
    else out.store_name = val;
  }

  if (has("store_tagline")) {
    if (body.store_tagline === null || body.store_tagline === "") {
      out.store_tagline = "";
    } else if (typeof body.store_tagline === "string") {
      const clean = body.store_tagline.trim();
      if (clean.length > 240) errors.store_tagline = "Subtítulo: até 240 caracteres.";
      else out.store_tagline = clean;
    } else {
      errors.store_tagline = "Subtítulo inválido.";
    }
  }

  if (has("logo_url")) {
    const val = optionalTrimmed(body.logo_url, "logo_url", 2048, errors, "Logo");
    if (val && !isSafeHttpsOrPath(val)) errors.logo_url = "Logo: informe uma URL https:// ou caminho interno válido.";
    else out.logo_url = val;
  }

  if (has("primary_color")) {
    const val = typeof body.primary_color === "string" ? body.primary_color.trim() : "";
    if (!HEX_COLOR_RE.test(val)) errors.primary_color = "Cor primária: use formato hexadecimal (#RRGGBB).";
    else out.primary_color = val;
  }

  if (has("accent_color")) {
    const val = typeof body.accent_color === "string" ? body.accent_color.trim() : "";
    if (!HEX_COLOR_RE.test(val)) errors.accent_color = "Cor de destaque: use formato hexadecimal (#RRGGBB).";
    else out.accent_color = val;
  }

  if (has("support_email")) {
    const val = optionalTrimmed(body.support_email, "support_email", 200, errors, "E-mail de suporte");
    if (val && !EMAIL_RE.test(val)) errors.support_email = "E-mail de suporte inválido.";
    else out.support_email = val ? val.toLowerCase() : null;
  }

  if (has("support_whatsapp")) {
    const val = optionalTrimmed(body.support_whatsapp, "support_whatsapp", 40, errors, "WhatsApp");
    if (val) {
      const digits = val.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) {
        errors.support_whatsapp = "WhatsApp: informe DDI + DDD + número (10 a 15 dígitos).";
      } else {
        out.support_whatsapp = digits;
      }
    } else {
      out.support_whatsapp = null;
    }
  }

  if (has("shipping_origin_cep")) {
    const raw = typeof body.shipping_origin_cep === "string" ? body.shipping_origin_cep.replace(/\D/g, "") : "";
    if (raw.length !== 8) errors.shipping_origin_cep = "CEP de origem deve conter exatamente 8 dígitos.";
    else out.shipping_origin_cep = raw;
  }

  if (has("free_shipping_min_cents")) {
    const raw = body.free_shipping_min_cents;
    if (raw === null || raw === "" || raw === 0) {
      out.free_shipping_min_cents = null;
    } else if (typeof raw === "number" && Number.isInteger(raw) && raw > 0 && raw <= 100_000_000) {
      out.free_shipping_min_cents = raw;
    } else {
      errors.free_shipping_min_cents = "Frete grátis mínimo: informe valor inteiro em centavos ou deixe vazio.";
    }
  }

  if (has("is_store_active")) {
    if (typeof body.is_store_active !== "boolean") errors.is_store_active = "Status da loja deve ser booleano.";
    else out.is_store_active = body.is_store_active;
  }

  if (has("max_interest_free_installments")) {
    const raw = body.max_interest_free_installments;
    if (raw === null || raw === "" || raw === 0) {
      out.max_interest_free_installments = null;
    } else if (typeof raw === "number" && Number.isInteger(raw) && raw >= 2 && raw <= 24) {
      out.max_interest_free_installments = raw;
    } else {
      errors.max_interest_free_installments = "Parcelas sem juros: informe entre 2 e 24, ou deixe vazio para não anunciar.";
    }
  }

  if (has("min_installment_cents")) {
    const raw = body.min_installment_cents;
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 100 && raw <= 10_000_000) {
      out.min_installment_cents = raw;
    } else {
      errors.min_installment_cents = "Parcela mínima: informe inteiro a partir de 100 centavos (R$ 1,00).";
    }
  }

  if (has("pix_discount_percent")) {
    const raw = body.pix_discount_percent;
    if (raw === null || raw === "" || raw === 0) {
      out.pix_discount_percent = null;
    } else if (typeof raw === "number" && Number.isFinite(raw) && raw > 0 && raw <= 30) {
      out.pix_discount_percent = Math.round(raw * 100) / 100;
    } else {
      errors.pix_discount_percent = "Desconto PIX: informe um percentual entre 0,5% e 30%, ou deixe vazio.";
    }
  }

  if (has("announcement_bar")) {
    if (!isPlainObject(body.announcement_bar)) {
      errors.announcement_bar = "Barra de aviso inválida.";
    } else {
      const enabled = Boolean(body.announcement_bar.enabled);
      const text = typeof body.announcement_bar.text === "string" ? body.announcement_bar.text.trim() : "";
      const link = typeof body.announcement_bar.link === "string" ? body.announcement_bar.link.trim() : "";
      if (text.length > 220) errors.announcement_bar = "Barra de aviso: texto até 220 caracteres.";
      else if (link && !isSafeHttpsOrPath(link)) errors.announcement_bar = "Barra de aviso: link inválido.";
      else out.announcement_bar = { enabled, text, ...(link ? { link } : {}) };
    }
  }

  if (has("social_links")) {
    if (!isPlainObject(body.social_links)) {
      errors.social_links = "Links sociais inválidos.";
    } else {
      const cleanLinks: StoreSocialLinks = {};
      for (const net of ["instagram", "tiktok", "youtube", "whatsapp", "shopee"] as const) {
        const raw = body.social_links[net];
        if (raw === undefined || raw === null || raw === "") continue;
        if (typeof raw !== "string" || !isSafeHttps(raw)) {
          errors.social_links = `Link de ${net} deve começar com https://.`;
          break;
        }
        cleanLinks[net] = raw.trim();
      }
      if (!errors.social_links) out.social_links = cleanLinks;
    }
  }

  if (has("categories_nav")) {
    if (!Array.isArray(body.categories_nav) || body.categories_nav.length > 12) {
      errors.categories_nav = "Categorias: envie até 12 itens válidos.";
    } else {
      const cleaned: StoreCategoryNav[] = [];
      for (let i = 0; i < body.categories_nav.length; i++) {
        const item = body.categories_nav[i];
        if (!isPlainObject(item)) {
          errors.categories_nav = "Categoria inválida na lista.";
          break;
        }
        const name = typeof item.name === "string" ? item.name.trim() : "";
        const slug = typeof item.slug === "string" ? item.slug.trim().toLowerCase() : "";
        if (!name || name.length > 60 || !SLUG_RE.test(slug) || slug.length > 60) {
          errors.categories_nav = `Categoria #${i + 1}: nome (até 60) e slug (a-z, 0-9, -) obrigatórios.`;
          break;
        }
        cleaned.push({
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 40) : `cat-${slug}`,
          name,
          slug,
          ...(typeof item.description === "string" && item.description.trim()
            ? { description: item.description.trim().slice(0, 140) }
            : {}),
        });
      }
      if (!errors.categories_nav) out.categories_nav = cleaned;
    }
  }

  if (has("hero_banners")) {
    if (!Array.isArray(body.hero_banners) || body.hero_banners.length > 6) {
      errors.hero_banners = "Banners: envie até 6 banners válidos.";
    } else {
      const cleaned: StoreBanner[] = [];
      for (let i = 0; i < body.hero_banners.length; i++) {
        const b = body.hero_banners[i];
        if (!isPlainObject(b)) {
          errors.hero_banners = "Banner inválido na lista.";
          break;
        }
        const title = typeof b.title === "string" ? b.title.trim() : "";
        const ctaText = typeof b.cta_text === "string" ? b.cta_text.trim() : "";
        const ctaHref = typeof b.cta_href === "string" ? b.cta_href.trim() : "";
        const imageUrl = typeof b.image_url === "string" ? b.image_url.trim() : "";
        const mobileImageUrl = typeof b.mobile_image_url === "string" ? b.mobile_image_url.trim() : "";
        if (!title || title.length > 140 || !ctaText || ctaText.length > 60 || !isSafeHttpsOrPath(ctaHref) || !isSafeHttpsOrPath(imageUrl)) {
          errors.hero_banners = `Banner #${i + 1}: título, CTA, link e imagem válidos são obrigatórios.`;
          break;
        }
        if (mobileImageUrl && !isSafeHttpsOrPath(mobileImageUrl)) {
          errors.hero_banners = `Banner #${i + 1}: imagem mobile inválida.`;
          break;
        }
        cleaned.push({
          id: typeof b.id === "string" && b.id.trim() ? b.id.trim().slice(0, 40) : `banner-${i + 1}`,
          title,
          subtitle: typeof b.subtitle === "string" ? b.subtitle.trim().slice(0, 220) : undefined,
          badge_text: typeof b.badge_text === "string" ? b.badge_text.trim().slice(0, 50) : undefined,
          cta_text: ctaText,
          cta_href: ctaHref,
          image_url: imageUrl,
          ...(mobileImageUrl ? { mobile_image_url: mobileImageUrl } : {}),
          active: b.active !== false,
        });
      }
      if (!errors.hero_banners) out.hero_banners = cleaned;
    }
  }

  if (has("legal_business_name")) {
    out.legal_business_name = optionalTrimmed(body.legal_business_name, "legal_business_name", 160, errors, "Razão social");
  }
  if (has("legal_document")) {
    out.legal_document = optionalTrimmed(body.legal_document, "legal_document", 32, errors, "CNPJ/CPF");
  }
  if (has("legal_address")) {
    out.legal_address = optionalTrimmed(body.legal_address, "legal_address", 300, errors, "Endereço físico");
  }
  if (has("support_hours_label")) {
    out.support_hours_label = optionalTrimmed(body.support_hours_label, "support_hours_label", 160, errors, "Horário de atendimento");
  }
  if (has("store_alert_email")) {
    const val = optionalTrimmed(body.store_alert_email, "store_alert_email", 200, errors, "E-mail de alertas");
    if (val && !EMAIL_RE.test(val)) errors.store_alert_email = "E-mail de alertas inválido.";
    else out.store_alert_email = val ? val.toLowerCase() : null;
  }
  if (has("meta_pixel_id")) {
    const val = optionalTrimmed(body.meta_pixel_id, "meta_pixel_id", 32, errors, "Meta Pixel ID");
    if (val && !/^[0-9]{5,32}$/.test(val)) errors.meta_pixel_id = "Meta Pixel ID deve conter apenas números (5 a 32 dígitos).";
    else out.meta_pixel_id = val;
  }
  if (has("ga4_measurement_id")) {
    const val = optionalTrimmed(body.ga4_measurement_id, "ga4_measurement_id", 24, errors, "GA4 Measurement ID");
    if (val && !/^G-[A-Z0-9]{4,20}$/i.test(val)) errors.ga4_measurement_id = "GA4 ID deve seguir o formato G-XXXXXXXXXX.";
    else out.ga4_measurement_id = val ? val.toUpperCase() : null;
  }
  if (has("google_ads_id")) {
    const val = optionalTrimmed(body.google_ads_id, "google_ads_id", 24, errors, "Google Ads ID");
    if (val && !/^AW-[0-9]{5,20}$/i.test(val)) errors.google_ads_id = "Google Ads ID deve seguir o formato AW-XXXXXXXXXX.";
    else out.google_ads_id = val ? val.toUpperCase() : null;
  }
  if (has("tiktok_pixel_id")) {
    const val = optionalTrimmed(body.tiktok_pixel_id, "tiktok_pixel_id", 32, errors, "TikTok Pixel ID");
    if (val && !/^[A-Z0-9]{6,32}$/i.test(val)) errors.tiktok_pixel_id = "TikTok Pixel ID inválido.";
    else out.tiktok_pixel_id = val ? val.toUpperCase() : null;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  if (Object.keys(out).length === 0) {
    return { ok: false, errors: { _form: "Nenhum campo válido enviado para atualização." } };
  }

  return { ok: true, value: out };
}
