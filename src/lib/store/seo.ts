/**
 * SEO técnico da loja (L6): URL pública, canonical, indexação e dados estruturados (JSON-LD).
 *
 * Regras de conteúdo (L0 §1.5, fontes em docs/LOJA_L6_SEO_PERFORMANCE.md):
 * - `Product` com `Offer` (não `AggregateOffer`); variações em `ProductGroup` + `hasVariant`.
 * - `aggregateRating` só com avaliação real aprovada (nunca nota interna nem número inventado).
 * - Afiliado não leva `Product`/`Offer`: preço, estoque e entrega são do anúncio na Shopee e o
 *   dado ficaria velho (preço divergente da página é motivo de ação manual no Google).
 * - Frete não entra em `shippingDetails`: o valor depende do CEP e da cotação da transportadora,
 *   e a loja não promete frete grátis sem cotação (decisão do L1).
 * - Demo nunca vira dado estruturado nem entra no índice.
 *
 * Módulo puro (sem rede, banco ou alias "@/"), testado em tests/unit/store-seo.test.ts.
 */

import { isAffiliateProduct } from "../commerce/affiliate.ts";
import { describeStock } from "../commerce/stock.ts";
import { hasVariants, variantInStock, variantLabel, variantPricing, type ProductVariant } from "../commerce/variants.ts";
import type { ReviewSummary } from "../commerce/reviews.ts";
import { EMPTY_FILTERS, catalogHref, normalizeCategorySlug, type CatalogFilters } from "../commerce/catalog-filters.ts";

export const DEFAULT_SITE_URL = "https://smkon.smkonlj.workers.dev";
export const PLACEHOLDER_IMAGE = "/brand/sem-foto.svg";

type Env = Record<string, string | undefined>;

/**
 * URL pública sem barra final. Valor inválido (sem http/https) cai no padrão.
 * O padrão lê `process.env.NEXT_PUBLIC_SITE_URL` LITERAL: o vinext substitui esse literal no build
 * do Worker (é assim que o deploy passa a variável); uma leitura dinâmica (`env[nome]`) não seria
 * substituída e o canonical cairia no domínio workers.dev. (Achado da revisão do L6.)
 */
export function storeSiteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_SITE_URL): string {
  const value = raw?.trim().replace(/\/+$/, "");
  if (value && /^https?:\/\/[^\s/]+/i.test(value)) return value;
  return DEFAULT_SITE_URL;
}

/**
 * A loja entra no índice por padrão (o layout raiz do app é `noindex` e a loja herdava isso).
 * `STORE_NOINDEX=1` tira tudo do índice (ambiente de teste com domínio público).
 */
export function isStoreIndexable(env: Env = process.env): boolean {
  return env.STORE_NOINDEX !== "1";
}

/** Caminho relativo ou URL http(s) → URL absoluta; qualquer outro esquema → null. */
export function absoluteUrl(base: string, pathOrUrl: string | null | undefined): string | null {
  const value = pathOrUrl?.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return `${base}${value}`;
}

/** Fotos reais, absolutas e sem repetição (a imagem neutra de "sem foto" não conta). */
export function productImageUrls(base: string, images: readonly string[]): string[] {
  const out: string[] = [];
  for (const img of images) {
    if (!img || img === PLACEHOLDER_IMAGE) continue;
    const url = absoluteUrl(base, img);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/**
 * Serializa para dentro de `<script type="application/ld+json">`. Escapa `<`, `>` e `&`
 * (impede fechar a tag com `</script>` vindo de nome/descrição de produto) e os separadores
 * U+2028/U+2029.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** Centavos → "349.00" (formato do schema.org: ponto decimal, sem milhar). */
export function schemaPrice(cents: number): string {
  return (Math.max(0, Math.round(cents)) / 100).toFixed(2);
}

/** Texto plano curto para `description` (sem quebra dupla nem espaço sobrando). */
export function plainDescription(text: string | null | undefined, max = 5000): string | undefined {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Descrição de meta tag: ~155 caracteres, corta na palavra. */
export function metaDescription(text: string | null | undefined, max = 155): string | undefined {
  const clean = plainDescription(text, 10_000);
  if (!clean) return undefined;
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export type BreadcrumbItem = { name: string; path: string };

/** `BreadcrumbList` (pelo menos 2 itens). O último item pode ficar sem `item` (página atual). */
export function breadcrumbJsonLd(base: string, items: readonly BreadcrumbItem[]) {
  if (items.length < 2) return null;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(base, crumb.path) ?? undefined,
    })),
  };
}

export type OrganizationInput = {
  store_name: string;
  logo_url: string | null;
  support_email: string | null;
  social_links: Record<string, string | undefined>;
};

/** Perfil oficial: https com caminho (a página inicial de uma rede, como shopee.com.br, não é perfil). */
function profileUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (url.pathname.replace(/\/+$/, "") === "" && !url.search) return null;
    return value;
  } catch {
    return null;
  }
}

/** Título da home: o nome da loja e o que ela vende, sem repetir "loja" quando o nome já diz. */
export function storeHomeTitle(storeName: string): string {
  return `${storeName} — tecnologia, periféricos e produtos digitais`;
}

/** `Organization` da home: nome, URL, logo e perfis oficiais (só links http/https cadastrados). */
export function organizationJsonLd(base: string, settings: OrganizationInput) {
  const sameAs = Object.values(settings.social_links ?? {})
    .map((url) => profileUrl(url))
    .filter((url): url is string => url !== null);
  const logo = absoluteUrl(base, settings.logo_url);
  const email = settings.support_email?.trim();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${base}/#organization`,
    name: settings.store_name,
    url: `${base}/`,
    ...(logo ? { logo } : {}),
    ...(email ? { contactPoint: { "@type": "ContactPoint", contactType: "customer support", email, availableLanguage: "pt-BR" } } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

export function websiteJsonLd(base: string, storeName: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${base}/#website`,
    name: storeName,
    url: `${base}/`,
    inLanguage: "pt-BR",
    publisher: { "@id": `${base}/#organization` },
  };
}

export type ProductJsonLdInput = {
  id: string;
  name: string;
  slug: string;
  sku: string | null;
  brand?: string | null;
  gtin_ean?: string | null;
  short_description: string | null;
  description: string | null;
  category: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: string;
  image_urls: string[];
  fulfillment_mode: "internal_physical" | "internal_digital" | "external_affiliate";
  source?: string | null;
  revenue_domain?: string | null;
  track_inventory: boolean;
  stock_quantity: number;
  variant_option_names: string[];
  variants?: ProductVariant[];
};

const AVAILABILITY = {
  in: "https://schema.org/InStock",
  out: "https://schema.org/OutOfStock",
} as const;

/** Eixos que o Google entende em `variesBy`; os demais ficam só no nome da variação. */
const VARIES_BY: Record<string, { schema: string; prop: string }> = {
  cor: { schema: "https://schema.org/color", prop: "color" },
  color: { schema: "https://schema.org/color", prop: "color" },
  tamanho: { schema: "https://schema.org/size", prop: "size" },
  size: { schema: "https://schema.org/size", prop: "size" },
  material: { schema: "https://schema.org/material", prop: "material" },
  estampa: { schema: "https://schema.org/pattern", prop: "pattern" },
  padrao: { schema: "https://schema.org/pattern", prop: "pattern" },
  "padrão": { schema: "https://schema.org/pattern", prop: "pattern" },
};

function axisKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Devolução em 7 dias após o recebimento (CDC art. 49), como diz /loja/trocas. */
function returnPolicy() {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "BR",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 7,
    // Sem `returnFees`/`returnMethod`: /loja/trocas não diz quem paga o frete de volta nem como o
    // produto volta. O dado estruturado não afirma mais do que a página (revisão do L6).
  };
}

type OfferContext = { base: string; url: string; storeName: string; physical: boolean; currency: string };

function offer(ctx: OfferContext, priceCents: number, inStock: boolean) {
  return {
    "@type": "Offer",
    url: ctx.url,
    price: schemaPrice(priceCents),
    priceCurrency: ctx.currency,
    availability: inStock ? AVAILABILITY.in : AVAILABILITY.out,
    ...(ctx.physical ? { itemCondition: "https://schema.org/NewCondition", hasMerchantReturnPolicy: returnPolicy() } : {}),
    seller: { "@type": "Organization", name: ctx.storeName },
  };
}

function ratingBlock(summary: ReviewSummary | null | undefined) {
  if (!summary || !Number.isFinite(summary.count) || summary.count < 1) return {};
  const value = Math.min(5, Math.max(1, summary.average));
  return {
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: value.toFixed(1),
      reviewCount: summary.count,
      bestRating: 5,
      worstRating: 1,
    },
  };
}

/**
 * JSON-LD da PDP. Sem variação → `Product` + `Offer`; com variação ativa → `ProductGroup` com
 * uma `Product` por combinação (URL própria `?variante=`; o canonical da página continua sem ela).
 * Afiliado ou produto sem preço → null.
 */
export function productJsonLd(
  base: string,
  product: ProductJsonLdInput,
  options: { storeName: string; reviews?: ReviewSummary | null },
) {
  if (isAffiliateProduct(product)) return null;
  if (!Number.isFinite(product.price_cents) || product.price_cents <= 0) return null;

  const url = `${base}/loja/produtos/${encodeURIComponent(product.slug)}`;
  const images = productImageUrls(base, product.image_urls);
  const description = plainDescription(product.description || product.short_description);
  const physical = product.fulfillment_mode === "internal_physical";
  const ctx: OfferContext = {
    base,
    url,
    storeName: options.storeName,
    physical,
    currency: (product.currency || "BRL").toUpperCase(),
  };
  const common = {
    name: product.name,
    ...(description ? { description } : {}),
    ...(images.length > 0 ? { image: images } : {}),
    category: product.category,
    ...(product.brand?.trim() ? { brand: { "@type": "Brand", name: product.brand.trim() } } : {}),
    ...(product.gtin_ean && /^[0-9]{8,14}$/.test(product.gtin_ean) ? { gtin: product.gtin_ean } : {}),
  };

  const axes = product.variant_option_names ?? [];
  const variants = hasVariants(axes)
    ? (product.variants ?? []).filter((v) => v.is_active && v.option_values.length === axes.length)
    : [];

  // Produto com eixos e nenhuma variação ativa: a PDP não deixa comprar. Sem Offer "InStock" falsa.
  if (hasVariants(axes) && variants.length === 0) return null;

  if (variants.length === 0) {
    const stock = describeStock(product);
    return {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": `${url}#product`,
      ...common,
      ...(product.sku ? { sku: product.sku } : {}),
      url,
      offers: offer(ctx, product.price_cents, stock.purchasable),
      ...ratingBlock(options.reviews),
    };
  }

  const variesBy = Array.from(
    new Set(axes.map((name) => VARIES_BY[axisKey(name)]?.schema).filter((v): v is string => Boolean(v))),
  );
  const isDigital = product.fulfillment_mode === "internal_digital";

  return {
    "@context": "https://schema.org",
    "@type": "ProductGroup",
    "@id": `${url}#product`,
    ...common,
    url,
    productGroupID: product.sku || product.id,
    ...(variesBy.length > 0 ? { variesBy } : {}),
    hasVariant: variants.map((variant) => {
      const priced = variantPricing(product, variant);
      const variantUrl = `${url}?variante=${encodeURIComponent(variant.id)}`;
      const ownImage = absoluteUrl(base, variant.image_url);
      const attrs: Record<string, string> = {};
      axes.forEach((name, i) => {
        const mapped = VARIES_BY[axisKey(name)];
        if (mapped && variant.option_values[i]) attrs[mapped.prop] = variant.option_values[i];
      });
      const inStock = isDigital || variantInStock(variant, product.track_inventory);
      return {
        "@type": "Product",
        name: `${product.name} (${variantLabel(axes, variant.option_values)})`,
        ...(variant.sku ? { sku: variant.sku } : {}),
        ...(ownImage ? { image: ownImage } : images.length > 0 ? { image: images[0] } : {}),
        ...attrs,
        offers: offer({ ...ctx, url: variantUrl }, priced.price_cents, inStock),
      };
    }),
    ...ratingBlock(options.reviews),
  };
}

/**
 * Indexação da listagem (navegação facetada, L0 §1.5):
 * - base, tipo e categoria (e as páginas seguintes deles) entram no índice com canonical próprio;
 *   cada página da paginação aponta para si mesma (orientação do Google para paginação);
 * - ordenação não muda o conjunto: canonical para a mesma URL sem `ordem`;
 * - categoria que não está no menu da loja: `noindex, follow` (evita página vazia indexável);
 * - busca, faixa de preço, "disponível", destaque e mais vendidos: `noindex, follow`, sem canonical
 *   (noindex e canonical apontando para outra URL são sinais conflitantes).
 */
export function catalogIndexing(
  filters: CatalogFilters,
  knownCategorySlugs: readonly string[],
): { index: boolean; canonicalPath: string | null } {
  // Categoria fora do menu (link antigo, slug inventado) seria página vazia ou fina no índice.
  if (filters.category && !knownCategorySlugs.includes(filters.category)) return { index: false, canonicalPath: null };
  const faceted =
    filters.query !== null ||
    filters.minPriceCents !== null ||
    filters.maxPriceCents !== null ||
    filters.inStockOnly ||
    filters.featured ||
    filters.bestseller;
  if (faceted) return { index: false, canonicalPath: null };
  return {
    index: true,
    canonicalPath: catalogHref({ ...EMPTY_FILTERS, kind: filters.kind, category: filters.category, page: filters.page }),
  };
}

/** Trilha visível (último item sem link) → itens do `BreadcrumbList`; "Início" aponta para "/". */
export function breadcrumbItemsFromCrumbs(
  crumbs: ReadonlyArray<{ label: string; href: string | null }>,
  currentPath: string,
): BreadcrumbItem[] {
  return crumbs.map((crumb) => ({
    name: crumb.label,
    path: crumb.href === "/loja" ? "/" : (crumb.href ?? currentPath),
  }));
}

export type SitemapEntry = {
  url: string;
  lastModified?: string;
  changeFrequency?: "daily" | "weekly" | "monthly";
  priority?: number;
};

/** Páginas institucionais indexáveis (as de transação ficam de fora: carrinho, checkout, pedido). */
export const STATIC_SITEMAP_PATHS: ReadonlyArray<{ path: string; changeFrequency: SitemapEntry["changeFrequency"]; priority: number }> = [
  { path: "/", changeFrequency: "daily", priority: 1 },
  { path: "/loja/produtos", changeFrequency: "daily", priority: 0.9 },
  { path: "/loja/orcamentos", changeFrequency: "monthly", priority: 0.5 },
  { path: "/loja/sobre", changeFrequency: "monthly", priority: 0.4 },
  { path: "/loja/suporte", changeFrequency: "monthly", priority: 0.4 },
  { path: "/loja/rastrear", changeFrequency: "monthly", priority: 0.3 },
  { path: "/loja/trocas", changeFrequency: "monthly", priority: 0.3 },
  { path: "/loja/termos", changeFrequency: "monthly", priority: 0.2 },
  { path: "/loja/privacidade", changeFrequency: "monthly", priority: 0.2 },
];

/**
 * Sitemap da loja: só URLs canônicas e indexáveis. Produto demo nunca entra; categoria só a
 * cadastrada no menu (a mesma URL que o canonical da listagem gera); `lastModified` só quando
 * existe data real (página estática não ganha "agora" a cada leitura).
 */
export function buildStoreSitemap(
  base: string,
  input: {
    products: ReadonlyArray<{ id: string; slug: string; updated_at: string | null }>;
    categorySlugs: readonly string[];
  },
): SitemapEntry[] {
  const entries: SitemapEntry[] = STATIC_SITEMAP_PATHS.map((s) => ({
    url: `${base}${s.path}`,
    changeFrequency: s.changeFrequency,
    priority: s.priority,
  }));
  const seen = new Set(entries.map((e) => e.url));
  const push = (entry: SitemapEntry) => {
    if (seen.has(entry.url)) return;
    seen.add(entry.url);
    entries.push(entry);
  };
  for (const kind of ["fisico", "digital", "afiliado"] as const) {
    push({ url: `${base}${catalogHref({ ...EMPTY_FILTERS, kind })}`, changeFrequency: "daily", priority: 0.7 });
  }
  for (const raw of input.categorySlugs) {
    const slug = normalizeCategorySlug(raw);
    if (!slug) continue;
    push({ url: `${base}${catalogHref({ ...EMPTY_FILTERS, category: slug })}`, changeFrequency: "daily", priority: 0.7 });
  }
  for (const p of input.products) {
    if (!p.slug || p.id.startsWith("demo-")) continue;
    const modified = p.updated_at ? new Date(p.updated_at) : null;
    push({
      url: `${base}/loja/produtos/${encodeURIComponent(p.slug)}`,
      ...(modified && !Number.isNaN(modified.getTime()) ? { lastModified: modified.toISOString() } : {}),
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }
  return entries;
}
