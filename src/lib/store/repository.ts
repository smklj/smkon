import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/service";
import type { Json, TablesInsert } from "@/lib/supabase/database.types";
import { log } from "@/lib/observability/log";
import { getDefaultStoreSettings } from "./defaults";
import { DEMO_STORE_PRODUCTS } from "./demo-catalog";
import { fallbackCatalogSource, isDemoCatalogEnabled, isDemoProductId, type CatalogSource } from "./catalog-source";
import { normalizePaymentTerms } from "@/lib/commerce/pricing";
import type {
  StoreCouponInfo,
  StoreOrderView,
  StoreProduct,
  StoreSettings,
  StoreFulfillmentMode,
  StoreBanner,
  StoreCategoryNav,
  StoreSocialLinks,
  StoreDigitalDeliveryType,
  StoreProductReviews,
  StoreDigitalDeliveryView,
} from "./types";
import { hasVariants, type ProductVariant } from "@/lib/commerce/variants";
import { summarizeReviews } from "@/lib/commerce/reviews";
import { sanitizeSearchTerm } from "@/lib/commerce/catalog-filters";
import { isAffiliateProduct, storefrontSectionFor } from "@/lib/commerce/affiliate";
import { summarizeVariants, type VariantSummary } from "@/lib/commerce/product-card";
import { couponDiscountCents, rankCrossSell } from "@/lib/commerce/cart";
import { DIGITAL_DELIVERY_MAX_DOWNLOADS, effectiveExpiry, evaluateDownloadAccess } from "@/lib/commerce/digital-delivery";

export type ListStoreProductsOptions = {
  organizationId?: string;
  category?: string;
  search?: string;
  featured?: boolean;
  bestseller?: boolean;
  newArrival?: boolean;
  fulfillmentMode?: StoreFulfillmentMode;
  minPriceCents?: number;
  maxPriceCents?: number;
  /** Só o que pode ir ao carrinho agora: sem controle de estoque, ou com estoque > 0 (L2). */
  inStockOnly?: boolean;
  sort?: "price_asc" | "price_desc" | "newest" | "score";
  limit?: number;
  offset?: number;
};

/**
 * Uma leitura por request (L6): layout, `generateMetadata` e página pediam as configurações
 * separadamente (3 idas ao banco por página). `cache` do React deduplica dentro da renderização;
 * fora dela (rotas de API) só repassa a chamada.
 */
function configuredStoreOrgId(): string | null {
  const id = (process.env.STORE_ORGANIZATION_ID || process.env.STORE_DEFAULT_ORGANIZATION_ID || "").trim();
  return id || null;
}

export const getStoreSettings = cache(async function getStoreSettings(orgId?: string): Promise<StoreSettings> {
  const supabase = createServiceClient();
  if (!supabase) return getDefaultStoreSettings(orgId);

  try {
    const pinnedOrgId = orgId || configuredStoreOrgId();
    let query = supabase.from("store_settings").select("*");
    if (pinnedOrgId) {
      query = query.eq("organization_id", pinnedOrgId);
    }
    const { data, error } = await query.order("updated_at", { ascending: false }).limit(1).maybeSingle();

    if (error || !data) {
      return getDefaultStoreSettings(orgId);
    }

    const row = data as Record<string, unknown>;
    return {
      id: String(row.id || row.organization_id),
      organization_id: String(row.organization_id),
      store_name: String(row.store_name || "SMKON Loja"),
      store_tagline: String(row.store_tagline || ""),
      logo_url: row.logo_url ? String(row.logo_url) : null,
      hero_banners: Array.isArray(row.hero_banners)
        ? (row.hero_banners as unknown as StoreBanner[])
        : getDefaultStoreSettings().hero_banners,
      announcement_bar: typeof row.announcement_bar === "object" && row.announcement_bar !== null
        ? (row.announcement_bar as unknown as StoreSettings["announcement_bar"])
        : getDefaultStoreSettings().announcement_bar,
      categories_nav: Array.isArray(row.categories_nav)
        ? (row.categories_nav as unknown as StoreCategoryNav[])
        : getDefaultStoreSettings().categories_nav,
      primary_color: String(row.primary_color || "#B8964A"),
      accent_color: String(row.accent_color || "#80611F"),
      support_email: row.support_email ? String(row.support_email) : null,
      support_whatsapp: row.support_whatsapp ? String(row.support_whatsapp) : null,
      social_links: (() => {
        if (typeof row.social_links !== "object" || row.social_links === null || Array.isArray(row.social_links)) {
          return {} as StoreSocialLinks;
        }
        const clean = { ...(row.social_links as Record<string, unknown>) };
        delete clean.__quote_engine_v2;
        return clean as unknown as StoreSocialLinks;
      })(),
      shipping_origin_cep: String(row.shipping_origin_cep || "01001000"),
      free_shipping_min_cents: row.free_shipping_min_cents ? Number(row.free_shipping_min_cents) : null,
      is_store_active: Boolean(row.is_store_active ?? true),
      updated_at: String(row.updated_at || new Date().toISOString()),
      legal_business_name: row.legal_business_name ? String(row.legal_business_name) : null,
      legal_document: row.legal_document ? String(row.legal_document) : null,
      legal_address: row.legal_address ? String(row.legal_address) : null,
      support_hours_label: row.support_hours_label ? String(row.support_hours_label) : null,
      store_alert_email: row.store_alert_email ? String(row.store_alert_email) : null,
      meta_pixel_id: row.meta_pixel_id ? String(row.meta_pixel_id) : null,
      ga4_measurement_id: row.ga4_measurement_id ? String(row.ga4_measurement_id) : null,
      google_ads_id: row.google_ads_id ? String(row.google_ads_id) : null,
      tiktok_pixel_id: row.tiktok_pixel_id ? String(row.tiktok_pixel_id) : null,
      payment_terms: normalizePaymentTerms({
        pixDiscountPercent: row.pix_discount_percent ?? null,
        maxInterestFreeInstallments: row.max_interest_free_installments,
        minInstallmentCents: row.min_installment_cents,
      }),
    };
  } catch (err) {
    log("error", "store.getStoreSettings", { error: err instanceof Error ? err.message : String(err) });
    return getDefaultStoreSettings(orgId);
  }
});

export async function saveStoreSettings(
  orgId: string,
  settings: Partial<StoreSettings> & {
    max_interest_free_installments?: number | null;
    min_installment_cents?: number;
    pix_discount_percent?: number | null;
    updated_by?: string | null;
  },
  /** Opcional (Painel A2): cliente service role que informa o autor à trilha de auditoria. */
  client?: ReturnType<typeof createServiceClient>,
): Promise<StoreSettings> {
  const supabase = client ?? createServiceClient();
  if (!supabase) throw new Error("Supabase service client not available.");

  // Preserva o blob interno de orçamentos (__quote_engine_v2) ao atualizar social_links pelo painel.
  let mergedSocialLinks: Json | undefined;
  if (settings.social_links !== undefined) {
    const cleanLinks = { ...(settings.social_links as Record<string, unknown>) };
    delete cleanLinks.__quote_engine_v2;
    const { data: existing } = await supabase
      .from("store_settings")
      .select("social_links")
      .eq("organization_id", orgId)
      .maybeSingle();
    const prevSocial =
      existing?.social_links && typeof existing.social_links === "object" && !Array.isArray(existing.social_links)
        ? (existing.social_links as Record<string, unknown>)
        : null;
    if (prevSocial && "__quote_engine_v2" in prevSocial) {
      cleanLinks.__quote_engine_v2 = prevSocial.__quote_engine_v2;
    }
    mergedSocialLinks = cleanLinks as unknown as Json;
  }

  const payload: TablesInsert<"store_settings"> = {
    organization_id: orgId,
    ...(settings.store_name !== undefined ? { store_name: settings.store_name } : {}),
    ...(settings.store_tagline !== undefined ? { store_tagline: settings.store_tagline } : {}),
    ...(settings.logo_url !== undefined ? { logo_url: settings.logo_url } : {}),
    ...(settings.hero_banners !== undefined ? { hero_banners: settings.hero_banners as unknown as Json } : {}),
    ...(settings.announcement_bar !== undefined ? { announcement_bar: settings.announcement_bar as unknown as Json } : {}),
    ...(settings.categories_nav !== undefined ? { categories_nav: settings.categories_nav as unknown as Json } : {}),
    ...(settings.primary_color !== undefined ? { primary_color: settings.primary_color } : {}),
    ...(settings.accent_color !== undefined ? { accent_color: settings.accent_color } : {}),
    ...(settings.support_email !== undefined ? { support_email: settings.support_email } : {}),
    ...(settings.support_whatsapp !== undefined ? { support_whatsapp: settings.support_whatsapp } : {}),
    ...(mergedSocialLinks !== undefined ? { social_links: mergedSocialLinks } : {}),
    ...(settings.shipping_origin_cep !== undefined ? { shipping_origin_cep: settings.shipping_origin_cep } : {}),
    ...(settings.free_shipping_min_cents !== undefined ? { free_shipping_min_cents: settings.free_shipping_min_cents } : {}),
    ...(settings.is_store_active !== undefined ? { is_store_active: settings.is_store_active } : {}),
    ...(settings.max_interest_free_installments !== undefined
      ? { max_interest_free_installments: settings.max_interest_free_installments }
      : {}),
    ...(settings.min_installment_cents !== undefined ? { min_installment_cents: settings.min_installment_cents } : {}),
    ...(settings.pix_discount_percent !== undefined ? { pix_discount_percent: settings.pix_discount_percent } : {}),
    ...(settings.legal_business_name !== undefined ? { legal_business_name: settings.legal_business_name } : {}),
    ...(settings.legal_document !== undefined ? { legal_document: settings.legal_document } : {}),
    ...(settings.legal_address !== undefined ? { legal_address: settings.legal_address } : {}),
    ...(settings.support_hours_label !== undefined ? { support_hours_label: settings.support_hours_label } : {}),
    ...(settings.store_alert_email !== undefined ? { store_alert_email: settings.store_alert_email } : {}),
    ...(settings.meta_pixel_id !== undefined ? { meta_pixel_id: settings.meta_pixel_id } : {}),
    ...(settings.ga4_measurement_id !== undefined ? { ga4_measurement_id: settings.ga4_measurement_id } : {}),
    ...(settings.google_ads_id !== undefined ? { google_ads_id: settings.google_ads_id } : {}),
    ...(settings.tiktok_pixel_id !== undefined ? { tiktok_pixel_id: settings.tiktok_pixel_id } : {}),
    ...(settings.updated_by !== undefined ? { updated_by: settings.updated_by } : {}),
    updated_at: new Date().toISOString(),
  } as TablesInsert<"store_settings">;

  let { error } = await supabase
    .from("store_settings")
    .upsert(payload, { onConflict: "organization_id" })
    .select()
    .single();

  // Retrocompatibilidade: se as colunas V3 ainda não foram migradas no banco remoto, salva sem elas.
  if (error && /column .* does not exist/i.test(error.message)) {
    const fallbackPayload = { ...(payload as Record<string, unknown>) };
    for (const col of [
      "pix_discount_percent",
      "store_alert_email",
      "meta_pixel_id",
      "ga4_measurement_id",
      "google_ads_id",
      "tiktok_pixel_id",
    ]) {
      delete fallbackPayload[col];
    }
    const retry = await supabase
      .from("store_settings")
      .upsert(fallbackPayload as TablesInsert<"store_settings">, { onConflict: "organization_id" })
      .select()
      .single();
    error = retry.error;
  }

  if (error) {
    log("error", "store.saveStoreSettings", { error: error.message });
    throw error;
  }

  return getStoreSettings(orgId);
}

function mapProductRow(row: Record<string, unknown>): StoreProduct {
  let images: string[] = [];
  if (Array.isArray(row.image_urls)) {
    images = row.image_urls.map(String);
  } else if (typeof row.image_urls === "string" && row.image_urls.trim()) {
    try {
      const parsed = JSON.parse(row.image_urls);
      images = Array.isArray(parsed) ? parsed.map(String) : [String(row.image_urls)];
    } catch {
      images = [row.image_urls];
    }
  }

  let benefits: string[] = [];
  if (Array.isArray(row.digital_benefits)) {
    benefits = row.digital_benefits.map(String);
  } else if (typeof row.digital_benefits === "string" && row.digital_benefits.trim()) {
    try {
      const parsed = JSON.parse(row.digital_benefits);
      benefits = Array.isArray(parsed) ? parsed.map(String) : [String(row.digital_benefits)];
    } catch {
      benefits = [row.digital_benefits];
    }
  }

  const rawMode = String(row.fulfillment_mode || "internal_physical");
  const fulfillmentMode: StoreFulfillmentMode =
    rawMode === "internal_digital" || rawMode === "external_affiliate" ? rawMode : "internal_physical";

  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    name: String(row.name || ""),
    slug: String(row.slug || row.id),
    sku: row.sku ? String(row.sku) : null,
    short_description: row.short_description ? String(row.short_description) : null,
    description: row.description ? String(row.description) : null,
    category: String(row.category || "Geral"),
    subcategory: row.subcategory ? String(row.subcategory) : null,
    price_cents: Number(row.price_cents || 0),
    compare_at_price_cents: row.compare_at_price_cents ? Number(row.compare_at_price_cents) : null,
    currency: String(row.currency || "BRL"),
    // Sem foto cadastrada a lista fica vazia: a vitrine mostra um espaço neutro, nunca outra foto.
    image_urls: images.filter((url) => url.trim().length > 0),
    fulfillment_mode: fulfillmentMode,
    is_published_in_store: Boolean(row.is_published_in_store),
    is_featured: Boolean(row.is_featured),
    is_bestseller: Boolean(row.is_bestseller),
    is_new_arrival: Boolean(row.is_new_arrival),
    stock_quantity: Number(row.stock_quantity ?? 0),
    track_inventory: Boolean(row.track_inventory ?? true),
    weight_grams: row.weight_grams ? Number(row.weight_grams) : null,
    height_cm: row.height_cm ? Number(row.height_cm) : null,
    width_cm: row.width_cm ? Number(row.width_cm) : null,
    length_cm: row.length_cm ? Number(row.length_cm) : null,
    affiliate_url: row.affiliate_url ? String(row.affiliate_url) : null,
    source: String(row.source || "smkon_store"),
    type: row.type ? String(row.type) : null,
    revenue_domain: row.revenue_domain ? String(row.revenue_domain) : null,
    digital_delivery_type: (row.digital_delivery_type as unknown as StoreDigitalDeliveryType) || null,
    digital_benefits: benefits,
    digital_instructions: row.digital_instructions ? String(row.digital_instructions) : null,
    brand: row.brand ? String(row.brand) : null,
    gtin_ean: row.gtin_ean ? String(row.gtin_ean) : null,
    ncm: row.ncm ? String(row.ncm) : null,
    cost_cents: row.cost_cents !== null && row.cost_cents !== undefined ? Number(row.cost_cents) : null,
    video_url: row.video_url ? String(row.video_url) : null,
    seo_title: row.seo_title ? String(row.seo_title) : null,
    seo_description: row.seo_description ? String(row.seo_description) : null,
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    updated_at: String(row.updated_at || new Date().toISOString()),
    // Coluna da migration L1b: sem ela (banco ainda não migrado) o produto segue sem variação.
    variant_option_names: Array.isArray(row.variant_option_names)
      ? row.variant_option_names.map(String).filter((n) => n.trim().length > 0)
      : [],
  };
}

function mapVariantRow(row: Record<string, unknown>): ProductVariant {
  return {
    id: String(row.id),
    option_values: Array.isArray(row.option_values) ? row.option_values.map(String) : [],
    sku: row.sku ? String(row.sku) : null,
    price_cents: row.price_cents !== null && row.price_cents !== undefined ? Number(row.price_cents) : null,
    compare_at_price_cents:
      row.compare_at_price_cents !== null && row.compare_at_price_cents !== undefined
        ? Number(row.compare_at_price_cents)
        : null,
    stock_quantity: Number(row.stock_quantity ?? 0),
    image_url: row.image_url ? String(row.image_url) : null,
    position: Number(row.position ?? 0),
    is_active: Boolean(row.is_active ?? true),
  };
}

/**
 * Variações ativas do produto. Produto com eixos mas sem variação legível (erro ou tabela ainda
 * não migrada) volta com lista vazia: a PDP mostra "indisponível" em vez de vender sem variação,
 * e o checkout recusa de qualquer forma (variant_required).
 */
async function loadVariants(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  product: StoreProduct,
): Promise<ProductVariant[]> {
  if (!hasVariants(product.variant_option_names)) return [];
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, option_values, sku, price_cents, compare_at_price_cents, stock_quantity, image_url, position, is_active")
    .eq("product_id", product.id)
    .eq("is_active", true)
    .order("position", { ascending: true });
  if (error) {
    log("warn", "store.loadVariants", { error: error.message });
    return [];
  }
  return ((data ?? []) as unknown as Record<string, unknown>[])
    .map(mapVariantRow)
    .filter((v) => v.option_values.length === product.variant_option_names.length);
}

/**
 * Card da listagem com variação (L2): menor/maior preço e quantas variações têm estoque, numa
 * consulta só para a página inteira. Falha de leitura deixa o card no total somado pelo gatilho.
 */
async function attachVariantSummaries(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  products: StoreProduct[],
): Promise<void> {
  const withVariants = products.filter((p) => hasVariants(p.variant_option_names));
  if (withVariants.length === 0) return;
  const { data, error } = await supabase
    .from("product_variants")
    .select("product_id, price_cents, stock_quantity, is_active")
    .in("product_id", withVariants.map((p) => p.id))
    .eq("is_active", true);
  if (error) {
    log("warn", "store.attachVariantSummaries", { error: error.message });
    return;
  }
  const byProduct = new Map<string, Array<{ price_cents: number | null; stock_quantity: number; is_active: boolean }>>();
  for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
    const id = String(row.product_id);
    const list = byProduct.get(id) ?? [];
    list.push({
      price_cents: row.price_cents === null || row.price_cents === undefined ? null : Number(row.price_cents),
      stock_quantity: Number(row.stock_quantity ?? 0),
      is_active: Boolean(row.is_active ?? true),
    });
    byProduct.set(id, list);
  }
  for (const product of withVariants) {
    const summary: VariantSummary | null = summarizeVariants(product.price_cents, product.track_inventory, byProduct.get(product.id) ?? []);
    product.variant_summary = summary;
  }
}

/** Anexa resumo de avaliações aprovadas em uma consulta em lote para exibir estrelas nos cards. */
async function attachReviewSummaries(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  products: StoreProduct[],
): Promise<void> {
  const ids = products.filter((p) => !isAffiliateProduct(p) && !isDemoProductId(p.id)).map((p) => p.id);
  if (ids.length === 0) return;
  const { data, error } = await supabase
    .from("product_reviews")
    .select("product_id, rating")
    .in("product_id", ids)
    .eq("status", "approved")
    .limit(2000);
  if (error || !data) return;
  const byProduct = new Map<string, Array<{ rating: number; status: "approved" }>>();
  for (const row of data as unknown as Array<{ product_id: string; rating: number }>) {
    const pid = String(row.product_id);
    const list = byProduct.get(pid) ?? [];
    list.push({ rating: Number(row.rating), status: "approved" });
    byProduct.set(pid, list);
  }
  for (const product of products) {
    const list = byProduct.get(product.id);
    if (list && list.length > 0) {
      product.review_summary = summarizeReviews(list);
    }
  }
}

const REVIEWS_PAGE = 20;

/** Avaliações aprovadas do produto; sem tabela ou sem avaliação → resumo null (nada é exibido). */
export async function getProductReviews(productId: string): Promise<StoreProductReviews> {
  const empty: StoreProductReviews = { summary: null, reviews: [] };
  if (isDemoProductId(productId)) return empty;
  const supabase = createServiceClient();
  if (!supabase) return empty;
  try {
    const { data, error } = await supabase
      .from("product_reviews")
      .select("id, rating, title, body, author_display_name, status, created_at, order_item_id")
      .eq("product_id", productId)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error || !data) return empty;
    const rows = data as unknown as Record<string, unknown>[];
    const summary = summarizeReviews(rows.map((r) => ({ rating: Number(r.rating), status: "approved" as const })));
    if (!summary) return empty;

    const page = rows.slice(0, REVIEWS_PAGE);
    const itemIds = page.map((r) => String(r.order_item_id));
    const labels = new Map<string, string | null>();
    if (itemIds.length > 0) {
      const { data: items } = await supabase
        .from("store_order_items")
        .select("id, variant_label")
        .in("id", itemIds);
      for (const it of (items ?? []) as unknown as Record<string, unknown>[]) {
        labels.set(String(it.id), it.variant_label ? String(it.variant_label) : null);
      }
    }
    return {
      summary,
      reviews: page.map((r) => ({
        id: String(r.id),
        rating: Number(r.rating),
        title: r.title ? String(r.title) : null,
        body: String(r.body),
        author_display_name: String(r.author_display_name),
        status: "approved",
        created_at: String(r.created_at),
        variant_label: labels.get(String(r.order_item_id)) ?? null,
      })),
    };
  } catch (err) {
    log("warn", "store.getProductReviews", { error: String(err) });
    return empty;
  }
}

export type StoreProductList = { products: StoreProduct[]; total: number; source: CatalogSource };

function catalogFallback(
  options: ListStoreProductsOptions,
  failure: "no_client" | "query_error" | "no_rows",
): StoreProductList {
  const source = fallbackCatalogSource(failure, isDemoCatalogEnabled());
  if (source === "demo") return filterDemoProducts(options);
  return { products: [], total: 0, source };
}

function normalizeFold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function filterDemoProducts(options: ListStoreProductsOptions): StoreProductList {
  let items = [...DEMO_STORE_PRODUCTS];

  if (options.category) {
    const cat = normalizeFold(options.category);
    items = items.filter(
      (p) => normalizeFold(p.category).includes(cat) || normalizeFold(p.subcategory || "").includes(cat),
    );
  }
  if (options.fulfillmentMode) {
    const wantedSection =
      options.fulfillmentMode === "external_affiliate"
        ? "afiliado"
        : options.fulfillmentMode === "internal_digital"
          ? "digital"
          : "fisico";
    items = items.filter((p) => storefrontSectionFor(p) === wantedSection);
  }
  if (options.featured) {
    items = items.filter((p) => p.is_featured);
  }
  if (options.bestseller) {
    items = items.filter((p) => p.is_bestseller);
  }
  if (options.newArrival) {
    items = items.filter((p) => p.is_new_arrival);
  }
  if (options.minPriceCents !== undefined) {
    items = items.filter((p) => p.price_cents >= options.minPriceCents!);
  }
  if (options.maxPriceCents !== undefined) {
    items = items.filter((p) => p.price_cents <= options.maxPriceCents!);
  }
  if (options.inStockOnly) {
    items = items.filter((p) => !p.track_inventory || p.stock_quantity > 0);
  }
  const demoSearch = sanitizeSearchTerm(options.search);
  if (demoSearch) {
    const q = demoSearch.toLowerCase();
    items = items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.short_description || "").toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }

  switch (options.sort) {
    case "price_asc":
      items.sort((a, b) => a.price_cents - b.price_cents);
      break;
    case "price_desc":
      items.sort((a, b) => b.price_cents - a.price_cents);
      break;
    case "score":
      items.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      break;
    default:
      break;
  }

  const total = items.length;
  const offset = options.offset || 0;
  const limit = options.limit || 24;
  const page = items.slice(offset, offset + limit).map((p) =>
    hasVariants(p.variant_option_names) && p.variants
      ? { ...p, variant_summary: summarizeVariants(p.price_cents, p.track_inventory, p.variants) }
      : p,
  );
  return { products: page, total, source: "demo" };
}

export async function listStoreProducts(
  options: ListStoreProductsOptions = {},
): Promise<StoreProductList> {
  const supabase = createServiceClient();
  if (!supabase) return catalogFallback(options, "no_client");

  try {
    let query = supabase
      .from("products")
      .select("*", { count: "exact" })
      .eq("is_published_in_store", true)
      .eq("status", "active");

    const effectiveOrgId = options.organizationId || configuredStoreOrgId();
    if (effectiveOrgId) {
      query = query.eq("organization_id", effectiveOrgId);
    }

    // Categoria e busca chegam da URL: resolve slug (ex. "perifericos" → "Periféricos") contra
    // categories_nav para não falhar com acentos ou hífens no Postgres `ilike`.
    const category = sanitizeSearchTerm(options.category);
    if (category) {
      const settings = await getStoreSettings(effectiveOrgId ?? undefined).catch(() => null);
      const navMatch = settings?.categories_nav?.find(
        (c) => c.slug.toLowerCase() === category.toLowerCase() || normalizeFold(c.name) === normalizeFold(category),
      );
      const categoryQuery = sanitizeSearchTerm(navMatch?.name) ?? category.replace(/-/g, " ");
      query = query.ilike("category", `%${categoryQuery}%`);
    }

    if (options.fulfillmentMode === "external_affiliate") {
      query = query.or(
        "fulfillment_mode.eq.external_affiliate,source.eq.shopee,revenue_domain.eq.affiliate,category.ilike.achados da shopee,category.ilike.achados-da-shopee",
      );
    } else if (options.fulfillmentMode === "internal_physical") {
      query = query
        .or("fulfillment_mode.eq.internal_physical,fulfillment_mode.is.null")
        .neq("source", "shopee")
        .neq("revenue_domain", "affiliate")
        .not("category", "ilike", "achados da shopee")
        .not("category", "ilike", "achados-da-shopee");
    } else if (options.fulfillmentMode === "internal_digital") {
      query = query
        .eq("fulfillment_mode", "internal_digital")
        .neq("source", "shopee")
        .neq("revenue_domain", "affiliate")
        .not("category", "ilike", "achados da shopee")
        .not("category", "ilike", "achados-da-shopee");
    }

    if (options.featured) {
      query = query.eq("is_featured", true);
    }

    if (options.bestseller) {
      query = query.eq("is_bestseller", true);
    }

    if (options.newArrival) {
      query = query.eq("is_new_arrival", true);
    }

    if (options.minPriceCents !== undefined) {
      query = query.gte("price_cents", options.minPriceCents);
    }

    if (options.maxPriceCents !== undefined) {
      query = query.lte("price_cents", options.maxPriceCents);
    }

    if (options.inStockOnly) {
      query = query.or("track_inventory.eq.false,stock_quantity.gt.0");
    }

    const search = sanitizeSearchTerm(options.search);
    if (search) {
      const tokens = search
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
        .slice(0, 4);
      if (tokens.length > 1) {
        for (const token of tokens) {
          query = query.or(
            `name.ilike.%${token}%,short_description.ilike.%${token}%,description.ilike.%${token}%,category.ilike.%${token}%,sku.ilike.%${token}%`,
          );
        }
      } else {
        query = query.or(
          `name.ilike.%${search}%,short_description.ilike.%${search}%,description.ilike.%${search}%,category.ilike.%${search}%,sku.ilike.%${search}%`,
        );
      }
    }

    switch (options.sort) {
      case "price_asc":
        query = query.order("price_cents", { ascending: true });
        break;
      case "price_desc":
        query = query.order("price_cents", { ascending: false });
        break;
      case "score":
        query = query.order("score", { ascending: false, nullsFirst: false });
        break;
      case "newest":
      default:
        query = query.order("updated_at", { ascending: false });
        break;
    }

    const limit = options.limit || 24;
    const offset = options.offset || 0;
    query = query.range(offset, offset + limit - 1);

    const { data, count, error } = await query;
    if (error) {
      log("error", "store.listStoreProducts", { error: error.message });
      return catalogFallback(options, "query_error");
    }

    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    if (rows.length === 0) {
      return catalogFallback(options, "no_rows");
    }
    const products = rows.map(mapProductRow);
    await Promise.all([attachVariantSummaries(supabase, products), attachReviewSummaries(supabase, products)]);
    return {
      products,
      total: count ?? rows.length,
      source: "live",
    };
  } catch (err) {
    log("error", "store.listStoreProducts.unhandled", { error: String(err) });
    return catalogFallback(options, "query_error");
  }
}

export type StoreProductLookup = {
  product: StoreProduct | null;
  related: StoreProduct[];
  /** "unavailable" = o banco falhou; a página mostra erro com nova tentativa, não 404. */
  source: CatalogSource;
};

function demoLookup(slug: string): StoreProductLookup | null {
  if (!isDemoCatalogEnabled()) return null;
  const demoMatch = DEMO_STORE_PRODUCTS.find((p) => p.slug === slug || p.id === slug);
  if (!demoMatch) return null;
  return {
    product: demoMatch,
    related: DEMO_STORE_PRODUCTS.filter((p) => p.id !== demoMatch.id).slice(0, 4),
    source: "demo",
  };
}

export async function getStoreProductBySlug(
  slug: string,
  organizationId?: string,
): Promise<StoreProductLookup> {
  const supabase = createServiceClient();
  if (!supabase) {
    return demoLookup(slug) ?? { product: null, related: [], source: "unavailable" };
  }

  try {
    let query = supabase
      .from("products")
      .select("*")
      .eq("is_published_in_store", true)
      .eq("status", "active");

    const effectiveOrgId = organizationId || configuredStoreOrgId();
    if (effectiveOrgId) {
      query = query.eq("organization_id", effectiveOrgId);
    }

    // Slug ou UUID
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug);
    if (isUuid) {
      query = query.or(`slug.eq.${slug},id.eq.${slug}`);
    } else {
      query = query.eq("slug", slug);
    }

    const { data, error } = await query.maybeSingle();
    if (error) {
      log("error", "store.getStoreProductBySlug", { error: error.message });
      return demoLookup(slug) ?? { product: null, related: [], source: "unavailable" };
    }
    if (!data) {
      return demoLookup(slug) ?? { product: null, related: [], source: "empty" };
    }

    const baseProduct = mapProductRow(data as Record<string, unknown>);
    const product: StoreProduct = { ...baseProduct, variants: await loadVariants(supabase, baseProduct) };

    // Relacionados da mesma categoria
    const { data: relatedData } = await supabase
      .from("products")
      .select("*")
      .eq("organization_id", product.organization_id)
      .eq("is_published_in_store", true)
      .eq("status", "active")
      .neq("id", product.id)
      .ilike("category", `%${product.category}%`)
      .limit(4);

    const relatedRows = (relatedData ?? []) as unknown as Record<string, unknown>[];
    const relatedProducts = relatedRows.map(mapProductRow);
    await attachVariantSummaries(supabase, relatedProducts);
    return {
      product,
      related: relatedProducts,
      source: "live",
    };
  } catch (err) {
    log("error", "store.getStoreProductBySlug.unhandled", { error: String(err) });
    return demoLookup(slug) ?? { product: null, related: [], source: "unavailable" };
  }
}

export async function validateCoupon(
  organizationId: string | null | undefined,
  code: string,
  subtotalCents: number,
): Promise<{ valid: boolean; coupon?: StoreCouponInfo; reason?: string }> {
  const supabase = createServiceClient();
  if (!supabase) return { valid: false, reason: "Serviço indisponível." };

  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, reason: "Informe um código de cupom." };
  }

  let query = supabase
    .from("store_coupons")
    .select("*")
    .eq("code", cleanCode)
    .eq("active", true);

  if (organizationId && organizationId !== "00000000-0000-0000-0000-000000000000") {
    query = query.eq("organization_id", organizationId);
  } else {
    query = query.order("created_at", { ascending: false }).limit(1);
  }

  const { data, error } = await query.maybeSingle();

  if (error || !data) {
    return { valid: false, reason: "Cupom não encontrado ou inativo." };
  }

  const row = data;

  if (row.expires_at && new Date(String(row.expires_at)).getTime() < Date.now()) {
    return { valid: false, reason: "Este cupom já expirou." };
  }

  if (row.max_uses && Number(row.used_count || 0) >= Number(row.max_uses)) {
    return { valid: false, reason: "Este cupom atingiu o limite de usos." };
  }

  const minOrderCents = Number(row.min_order_cents || 0);
  if (subtotalCents < minOrderCents) {
    return {
      valid: false,
      reason: `Valor mínimo para este cupom é de ${(minOrderCents / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })}.`,
    };
  }

  const discountType =
    row.discount_type === "percent" || row.discount_type === "percentage"
      ? "percentage"
      : "fixed";
  const discountValue = Number(row.discount_value || 0);
  // Mesma conta da sacola (src/lib/commerce/cart.ts): o desconto mostrado é o cobrado.
  const discountAmountCents = couponDiscountCents({ discountType, discountValue, minOrderCents }, subtotalCents);

  return {
    valid: true,
    coupon: {
      code: String(row.code),
      discountType,
      discountValue,
      discountAmountCents,
      minOrderCents,
      description: row.description ? String(row.description) : undefined,
    },
  };
}

export type CartCatalog = {
  /** Produtos da sacola como estão agora (com variações ativas). Ausente = saiu da loja. */
  products: StoreProduct[];
  /** Sugestões para completar a compra, já filtradas e ordenadas (no máximo 3). */
  crossSell: StoreProduct[];
  source: CatalogSource;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-9a-f][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function demoCartCatalog(productIds: string[]): CartCatalog {
  const products = DEMO_STORE_PRODUCTS.filter((p) => productIds.includes(p.id));
  const candidates = DEMO_STORE_PRODUCTS.map((p) =>
    hasVariants(p.variant_option_names) && p.variants
      ? { ...p, variant_summary: summarizeVariants(p.price_cents, p.track_inventory, p.variants) }
      : p,
  );
  return { products, crossSell: rankCrossSell(candidates, products), source: "demo" };
}

/**
 * Conferência da sacola (L3): lê do banco os produtos e variações das linhas — preço, estoque e
 * publicação de agora — e as sugestões da mesma categoria. "unavailable" quando o banco não
 * responde: a sacola mantém o que tem e avisa que não conseguiu conferir.
 */
export async function getCartCatalog(productIds: string[]): Promise<CartCatalog> {
  const ids = Array.from(new Set(productIds));
  const demoIds = ids.filter(isDemoProductId);
  const realIds = ids.filter((id) => UUID_RE.test(id));
  const supabase = createServiceClient();

  if (realIds.length === 0) {
    // Só itens de demonstração (ou ids inválidos): sem banco não há o que conferir.
    if (demoIds.length > 0 && isDemoCatalogEnabled()) return demoCartCatalog(demoIds);
    return { products: [], crossSell: [], source: supabase ? "live" : "unavailable" };
  }
  if (!supabase) return { products: [], crossSell: [], source: "unavailable" };

  try {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .in("id", realIds)
      .eq("is_published_in_store", true)
      .eq("status", "active");
    if (error) {
      log("error", "store.getCartCatalog", { error: error.message });
      return { products: [], crossSell: [], source: "unavailable" };
    }

    const products = ((data ?? []) as unknown as Record<string, unknown>[]).map(mapProductRow);

    // Variações de todos os produtos numa consulta só. Se a leitura falhar, a resposta é
    // "unavailable" (a sacola fica como está) — lista vazia removeria linhas por engano.
    const withVariants = products.filter((p) => hasVariants(p.variant_option_names));
    if (withVariants.length > 0) {
      const { data: variantRows, error: variantError } = await supabase
        .from("product_variants" as never)
        .select("id, product_id, option_values, sku, price_cents, compare_at_price_cents, stock_quantity, image_url, position, is_active")
        .in("product_id", withVariants.map((p) => p.id))
        .eq("is_active", true)
        .order("position", { ascending: true });
      if (variantError) {
        log("error", "store.getCartCatalog.variants", { error: variantError.message });
        return { products: [], crossSell: [], source: "unavailable" };
      }
      const byProduct = new Map<string, ProductVariant[]>();
      for (const row of (variantRows ?? []) as unknown as Record<string, unknown>[]) {
        const id = String(row.product_id);
        const list = byProduct.get(id) ?? [];
        list.push(mapVariantRow(row));
        byProduct.set(id, list);
      }
      for (const product of withVariants) {
        product.variants = (byProduct.get(product.id) ?? []).filter(
          (v) => v.option_values.length === product.variant_option_names.length,
        );
      }
    }

    let crossSell: StoreProduct[] = [];
    // `.in()` do supabase-js põe aspas em valor com vírgula/parêntese: a categoria vai crua.
    const categories = Array.from(new Set(products.map((p) => p.category).filter((c) => c.trim().length > 0)));
    if (categories.length > 0) {
      let related = supabase
        .from("products")
        .select("*")
        .eq("is_published_in_store", true)
        .eq("status", "active")
        .or("fulfillment_mode.is.null,fulfillment_mode.neq.external_affiliate")
        .neq("source", "shopee")
        .neq("revenue_domain", "affiliate")
        .or("track_inventory.eq.false,stock_quantity.gt.0")
        .order("updated_at", { ascending: false })
        .limit(12);
      related = related.in("category", categories);
      if (products[0]) related = related.eq("organization_id", products[0].organization_id);
      const { data: relatedRows, error: relatedError } = await related;
      if (relatedError) {
        // Sugestão é acessória: sem ela a sacola segue normal.
        log("warn", "store.getCartCatalog.crossSell", { error: relatedError.message });
      } else {
        const candidates = ((relatedRows ?? []) as unknown as Record<string, unknown>[]).map(mapProductRow);
        await attachVariantSummaries(supabase, candidates);
        crossSell = rankCrossSell(candidates, products);
      }
    }

    return { products, crossSell, source: "live" };
  } catch (err) {
    log("error", "store.getCartCatalog.unhandled", { error: String(err) });
    return { products: [], crossSell: [], source: "unavailable" };
  }
}

export async function getStoreOrderByCode(
  orderCode: string,
  customerEmail?: string,
): Promise<StoreOrderView | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;

  try {
    let query = supabase.from("store_orders").select("*").eq("order_code", orderCode);
    if (customerEmail) {
      query = query.ilike("customer_email", customerEmail.trim());
    }

    const { data: orderData, error: orderError } = await query.maybeSingle();
    if (orderError || !orderData) return null;

    const orderRow = orderData as unknown as Record<string, unknown>;

    const { data: itemsData } = await supabase
      .from("store_order_items")
      .select("*")
      .eq("order_id", String(orderRow.id));

    const itemsRows = (itemsData ?? []) as unknown as Record<string, unknown>[];
    const productIds = Array.from(
      new Set(itemsRows.map((i) => String(i.product_id || "")).filter(Boolean)),
    );

    const productLookup = new Map<string, { slug: string; sku: string | null; imageUrl: string | null }>();
    if (productIds.length > 0) {
      const { data: productsMeta } = await supabase
        .from("products")
        .select("id, slug, sku, image_urls")
        .in("id", productIds);

      for (const p of (productsMeta ?? []) as unknown as Array<Record<string, unknown>>) {
        let images: string[] = [];
        if (Array.isArray(p.image_urls)) images = p.image_urls.map(String);
        else if (typeof p.image_urls === "string") {
          try {
            const parsed = JSON.parse(p.image_urls);
            if (Array.isArray(parsed)) images = parsed.map(String);
          } catch {
            images = [p.image_urls];
          }
        }
        productLookup.set(String(p.id), {
          slug: String(p.slug || p.id),
          sku: p.sku ? String(p.sku) : null,
          imageUrl: images[0] || null,
        });
      }
    }

    // Itens já avaliados (L1b). Sem a tabela, nenhum aparece como avaliado.
    const reviewedItemIds = new Set<string>();
    if (itemsRows.length > 0) {
      const { data: reviewRows } = await supabase
        .from("product_reviews")
        .select("order_item_id")
        .in("order_item_id", itemsRows.map((i) => String(i.id)));
      for (const r of (reviewRows ?? []) as unknown as Record<string, unknown>[]) {
        reviewedItemIds.add(String(r.order_item_id));
      }
    }

    // Fetch shipment events
    const { data: eventsData } = await supabase
      .from("store_shipment_events")
      .select("*")
      .eq("order_id", String(orderRow.id))
      .order("occurred_at", { ascending: false });

    // Fetch digital deliveries (only if payment is confirmed/approved)
    let deliveries: Record<string, unknown>[] = [];
    const orderStatus = String(orderRow.status || "");
    const paymentStatus = String(orderRow.payment_status || "");
    if (
      paymentStatus === "approved" ||
      orderStatus === "paid" ||
      orderStatus === "payment_confirmed" ||
      orderStatus === "completed" ||
      orderStatus === "preparing" ||
      orderStatus === "shipped" ||
      orderStatus === "delivered"
    ) {
      const { data: delivData } = await supabase
        .from("store_digital_deliveries")
        .select("*")
        .eq("order_id", String(orderRow.id));
      deliveries = (delivData ?? []) as unknown as Record<string, unknown>[];
    }

    const eventsRows = (eventsData ?? []) as unknown as Record<string, unknown>[];
    const subtotalCents = Number(orderRow.subtotal_cents ?? orderRow.items_subtotal_cents ?? 0);
    const shippingCents = Number(orderRow.shipping_cents ?? orderRow.shipping_amount_cents ?? 0);
    const discountCents = Number(orderRow.discount_cents ?? orderRow.discount_amount_cents ?? 0);
    const totalCents = Number(orderRow.total_cents ?? orderRow.total_amount_cents ?? 0);
    const pixQrCode = orderRow.pix_qr_code ? String(orderRow.pix_qr_code) : "";
    const pixQrBase64 = orderRow.pix_qr_code_base64 ? String(orderRow.pix_qr_code_base64) : undefined;
    const checkoutUrl = orderRow.payment_checkout_url ? String(orderRow.payment_checkout_url) : null;

    return {
      id: String(orderRow.id),
      order_code: String(orderRow.order_code),
      status: orderStatus as StoreOrderView["status"],
      payment_provider: orderRow.payment_provider ? String(orderRow.payment_provider) : undefined,
      payment_method: (orderRow.payment_method || "pix") as StoreOrderView["payment_method"],
      payment_status: paymentStatus as StoreOrderView["payment_status"],
      payment_checkout_url: checkoutUrl,
      boleto_url: orderRow.boleto_url ? String(orderRow.boleto_url) : null,
      has_physical_items: Boolean(orderRow.has_physical_items),
      has_digital_items: Boolean(orderRow.has_digital_items),
      shipping_status: orderRow.shipping_status ? String(orderRow.shipping_status) : undefined,
      items_subtotal_cents: subtotalCents,
      shipping_amount_cents: shippingCents,
      discount_amount_cents: discountCents,
      total_amount_cents: totalCents,
      customer_name: String(orderRow.customer_name),
      customer_email: String(orderRow.customer_email),
      customer_phone: String(orderRow.customer_phone),
      shipping_address: (orderRow.shipping_address as StoreOrderView["shipping_address"]) ?? null,
      shipping_carrier_name: orderRow.shipping_carrier
        ? String(orderRow.shipping_carrier)
        : orderRow.shipping_carrier_name
          ? String(orderRow.shipping_carrier_name)
          : null,
      shipping_service_name: orderRow.shipping_service_name ? String(orderRow.shipping_service_name) : null,
      shipping_estimated_days:
        orderRow.shipping_delivery_days !== null && orderRow.shipping_delivery_days !== undefined
          ? Number(orderRow.shipping_delivery_days)
          : orderRow.shipping_estimated_days !== null && orderRow.shipping_estimated_days !== undefined
            ? Number(orderRow.shipping_estimated_days)
            : null,
      tracking_code: orderRow.tracking_code ? String(orderRow.tracking_code) : null,
      tracking_url: orderRow.tracking_url ? String(orderRow.tracking_url) : null,
      invoice_number: orderRow.invoice_number ? String(orderRow.invoice_number) : null,
      invoice_key: orderRow.invoice_key ? String(orderRow.invoice_key) : null,
      invoice_url: orderRow.invoice_url ? String(orderRow.invoice_url) : null,
      pix_discount_cents: Number(orderRow.pix_discount_cents ?? 0),
      notes: orderRow.notes ? String(orderRow.notes) : null,
      paid_at: orderRow.paid_at ? String(orderRow.paid_at) : null,
      created_at: String(orderRow.created_at),
      items: itemsRows.map((item) => {
        const meta = productLookup.get(String(item.product_id));
        const unitPrice = Number(item.unit_price_cents ?? 0);
        const qty = Number(item.quantity ?? 1);
        return {
          id: String(item.id),
          product_id: String(item.product_id),
          product_name: String(item.product_name),
          product_slug: item.product_slug ? String(item.product_slug) : meta?.slug || String(item.product_id),
          sku: item.sku ? String(item.sku) : meta?.sku || null,
          image_url: item.image_url ? String(item.image_url) : meta?.imageUrl || null,
          fulfillment_mode: item.fulfillment_mode as StoreOrderView["items"][0]["fulfillment_mode"],
          quantity: qty,
          unit_price_cents: unitPrice,
          subtotal_cents: Number(item.total_cents ?? item.subtotal_cents ?? unitPrice * qty),
          variant_label: item.variant_label ? String(item.variant_label) : null,
          reviewed: reviewedItemIds.has(String(item.id)),
        };
      }),
      digital_deliveries: deliveries.map((d) => {
        const matchedItem = itemsRows.find((i) => String(i.id) === String(d.order_item_id));
        const record = {
          created_at: String(d.created_at || orderRow.created_at),
          expires_at: d.expires_at ? String(d.expires_at) : null,
          revoked_at: d.revoked_at ? String(d.revoked_at) : null,
          download_count: Number(d.download_count ?? 0),
          max_downloads: Number(d.max_downloads ?? DIGITAL_DELIVERY_MAX_DOWNLOADS),
        };
        const decision = evaluateDownloadAccess(record, { status: orderStatus, payment_status: paymentStatus });
        const state: StoreDigitalDeliveryView["state"] = decision.ok
          ? "available"
          : decision.code === "expired"
            ? "expired"
            : decision.code === "limit_reached"
              ? "limit_reached"
              : "revoked";
        const name = matchedItem
          ? matchedItem.variant_label
            ? `${String(matchedItem.product_name)} (${String(matchedItem.variant_label)})`
            : String(matchedItem.product_name)
          : "Produto digital";
        return {
          id: String(d.id),
          product_id: String(d.product_id),
          product_name: name,
          download_url: `/api/store/orders/${encodeURIComponent(String(orderRow.order_code))}/downloads/${String(d.id)}`,
          download_count: record.download_count,
          max_downloads: record.max_downloads,
          expires_at: effectiveExpiry(record),
          state,
        };
      }),
      shipment_events: eventsRows.map((e) => ({
        id: String(e.id),
        status: String(e.status),
        description: String(e.description),
        location: e.location ? String(e.location) : null,
        occurred_at: String(e.occurred_at),
      })),
      ...(pixQrCode
        ? {
            pix_payment: {
              qr_code: pixQrCode,
              qr_code_base64: pixQrBase64,
              ticket_url: checkoutUrl || undefined,
            },
          }
        : {}),
    };
  } catch (err) {
    log("error", "store.getStoreOrderByCode", { error: String(err) });
    return null;
  }
}

export async function getStoreOrderAccessMetadata(orderCode: string): Promise<{
  id: string;
  order_code: string;
  customer_email: string;
  access_token_hash: string | null;
  status: string;
  payment_status: string;
} | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("store_orders")
      .select("id, order_code, customer_email, access_token_hash, status, payment_status")
      .eq("order_code", orderCode.trim().toUpperCase())
      .maybeSingle();

    if (error || !data) return null;
    const row = data as unknown as Record<string, unknown>;
    return {
      id: String(row.id),
      order_code: String(row.order_code),
      customer_email: String(row.customer_email || ""),
      access_token_hash: row.access_token_hash ? String(row.access_token_hash) : null,
      status: String(row.status || ""),
      payment_status: String(row.payment_status || ""),
    };
  } catch {
    return null;
  }
}
