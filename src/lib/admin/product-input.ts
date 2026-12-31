/**
 * Entrada de produto vinda do Painel (Agendamento 2 · Marco A0.1).
 *
 * O servidor grava com service role, então NADA do corpo da requisição vai direto ao banco:
 * cada campo passa por esta allowlist com validação igual aos `check` da tabela `products`
 * (migrations 20261118120000 e 20261125120000). Campos fora da lista são recusados com erro,
 * não ignorados em silêncio, para o cliente perceber o contrato.
 *
 * Fora da lista de propósito:
 * - `organization_id`, `created_by`, `slug`, `source`, `type`, `revenue_domain`: derivados no servidor.
 * - `score`, `score_reasons`, `evidence`: só o banco calcula a partir de evidência verificada (S9).
 * - `status` e `fulfillment_mode` na edição: mudar o modo muda domínio de receita e entrega;
 *   fica para o CRUD de produtos, com arquivamento próprio.
 */

export const FULFILLMENT_MODES = ["internal_physical", "internal_digital", "external_affiliate"] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];

export const ADMIN_PRODUCT_SOURCES = [
  "shopee",
  "smkon_store",
  "hotmart",
  "kiwify",
  "amazon",
  "mercado_livre",
  "shein",
  "shopify",
  "manual",
  "other",
] as const;
export type AdminProductSource = (typeof ADMIN_PRODUCT_SOURCES)[number];

export const ADMIN_PRODUCT_TYPES = ["physical", "digital", "info", "service", "unknown"] as const;
export type AdminProductType = (typeof ADMIN_PRODUCT_TYPES)[number];

export const DIGITAL_DELIVERY_TYPES = ["file", "link", "license_key", "course_access"] as const;

/** Preço máximo aceito pelo painel: R$ 1.000.000,00. */
export const MAX_PRICE_CENTS = 100_000_000;
export const MAX_STOCK = 1_000_000;
export const MAX_IMAGES = 12;

type FieldErrors = Record<string, string>;

export type ProductInputResult<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

/** Campos que a edição (PATCH) aceita. */
export const PRODUCT_PATCH_FIELDS = [
  "name",
  "fulfillment_mode",
  "source",
  "type",
  "short_description",
  "description",
  "category",
  "subcategory",
  "sku",
  "price_cents",
  "compare_at_price_cents",
  "image_urls",
  "is_published_in_store",
  "is_featured",
  "is_bestseller",
  "is_new_arrival",
  "stock_quantity",
  "track_inventory",
  "weight_grams",
  "height_cm",
  "width_cm",
  "length_cm",
  "affiliate_url",
  "digital_delivery_type",
  "digital_asset_path",
  "digital_external_url",
  "digital_benefits",
  "digital_instructions",
  "brand",
  "gtin_ean",
  "ncm",
  "cost_cents",
  "video_url",
  "seo_title",
  "seo_description",
] as const;
type PatchField = (typeof PRODUCT_PATCH_FIELDS)[number];

/** Campos que o cadastro (POST) aceita (mesma allowlist da edição). */
export const PRODUCT_CREATE_FIELDS = PRODUCT_PATCH_FIELDS;

export type ProductPatch = Partial<Record<PatchField, unknown>>;

export type ProductCreate = {
  name: string;
  fulfillment_mode: FulfillmentMode;
  price_cents: number;
} & ProductPatch;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, field: string, max: number, errors: FieldErrors, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    errors[field] = `${label}: valor inválido.`;
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > max) errors[field] = `${label}: até ${max} caracteres.`;
  return trimmed;
}

function integerIn(value: unknown, field: string, min: number, max: number, errors: FieldErrors, label: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    errors[field] = `${label}: informe um número inteiro entre ${min.toLocaleString("pt-BR")} e ${max.toLocaleString("pt-BR")}.`;
    return null;
  }
  return value;
}

function positiveDecimal(value: unknown, field: string, max: number, errors: FieldErrors, label: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) {
    errors[field] = `${label}: informe um valor maior que zero e até ${max}.`;
    return null;
  }
  return Math.round(value * 100) / 100;
}

function strictBoolean(value: unknown, field: string, errors: FieldErrors, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    errors[field] = `${label}: use verdadeiro ou falso.`;
    return undefined;
  }
  return value;
}

/** URL https válida (o banco e a vitrine não aceitam http nem javascript:). */
export function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\//i.test(value) || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Foto de produto: https:// ou caminho do próprio site. Imagens de marca (`/brand/*`) não são
 * foto de produto — a vitrine usa `/brand/sem-foto.svg` quando não há foto (decisão do L1).
 */
function imageUrls(value: unknown, errors: FieldErrors): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    errors.image_urls = "Fotos: envie uma lista de links.";
    return undefined;
  }
  const cleaned = value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
  if (cleaned.length !== value.length) {
    errors.image_urls = "Fotos: há um link vazio ou inválido.";
    return undefined;
  }
  if (cleaned.length > MAX_IMAGES) {
    errors.image_urls = `Fotos: até ${MAX_IMAGES} imagens.`;
    return undefined;
  }
  for (const url of cleaned) {
    if (url.startsWith("/brand/")) {
      errors.image_urls = "Fotos: imagem da marca não é foto de produto. Deixe sem foto ou envie a foto real.";
      return undefined;
    }
    const sitePath = url.startsWith("/") && !url.startsWith("//") && !url.includes("..") && url.length <= 500;
    if (!sitePath && !isHttpsUrl(url)) {
      errors.image_urls = "Fotos: use links https:// ou caminhos do próprio site.";
      return undefined;
    }
  }
  return [...new Set(cleaned)];
}

function textList(value: unknown, field: string, maxItems: number, maxLength: number, errors: FieldErrors, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    errors[field] = `${label}: envie uma lista de textos.`;
    return undefined;
  }
  const cleaned = (value as string[]).map((item) => item.trim()).filter((item) => item.length > 0);
  if (cleaned.length > maxItems || cleaned.some((item) => item.length > maxLength)) {
    errors[field] = `${label}: até ${maxItems} itens de ${maxLength} caracteres.`;
    return undefined;
  }
  return cleaned;
}

function unknownKeys(body: Record<string, unknown>, allowed: readonly string[], ignore: readonly string[]): string[] {
  return Object.keys(body).filter((key) => !allowed.includes(key) && !ignore.includes(key));
}

/** Valida os campos comuns (edição e cadastro). Só inclui no resultado o que veio no corpo. */
function parseCommon(body: Record<string, unknown>, errors: FieldErrors): ProductPatch {
  const out: ProductPatch = {};
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  if (has("name")) {
    const name = optionalText(body.name, "name", 200, errors, "Nome");
    if (!name) errors.name ??= "Nome: obrigatório.";
    else out.name = name;
  }
  if (has("fulfillment_mode")) {
    const mode = body.fulfillment_mode;
    if (typeof mode !== "string" || !(FULFILLMENT_MODES as readonly string[]).includes(mode)) {
      errors.fulfillment_mode = "Vitrine / modo de atendimento inválido.";
    } else {
      out.fulfillment_mode = mode as FulfillmentMode;
    }
  }
  if (has("source")) {
    const src = body.source;
    if (typeof src !== "string" || !(ADMIN_PRODUCT_SOURCES as readonly string[]).includes(src)) {
      errors.source = "Fonte / plataforma inválida.";
    } else {
      out.source = src as AdminProductSource;
    }
  }
  if (has("type")) {
    const prodType = body.type;
    if (typeof prodType !== "string" || !(ADMIN_PRODUCT_TYPES as readonly string[]).includes(prodType)) {
      errors.type = "Tipo de produto inválido.";
    } else {
      out.type = prodType as AdminProductType;
    }
  }
  if (has("short_description")) out.short_description = optionalText(body.short_description, "short_description", 320, errors, "Resumo");
  if (has("description")) out.description = optionalText(body.description, "description", 12000, errors, "Descrição");
  if (has("category")) out.category = optionalText(body.category, "category", 80, errors, "Categoria");
  if (has("subcategory")) out.subcategory = optionalText(body.subcategory, "subcategory", 80, errors, "Subcategoria");
  if (has("sku")) out.sku = optionalText(body.sku, "sku", 80, errors, "SKU");
  if (has("digital_instructions")) {
    out.digital_instructions = optionalText(body.digital_instructions, "digital_instructions", 4000, errors, "Instruções de acesso");
  }

  if (has("price_cents")) {
    const price = integerIn(body.price_cents, "price_cents", 1, MAX_PRICE_CENTS, errors, "Preço (centavos)");
    if (price === null) errors.price_cents ??= "Preço: obrigatório.";
    else out.price_cents = price;
  }
  if (has("compare_at_price_cents")) {
    // 0 é como o formulário antigo representava "sem preço de comparação".
    const raw = body.compare_at_price_cents === 0 ? null : body.compare_at_price_cents;
    out.compare_at_price_cents = integerIn(raw, "compare_at_price_cents", 1, MAX_PRICE_CENTS, errors, "Preço “de”");
  }
  if (has("stock_quantity")) {
    const stock = integerIn(body.stock_quantity, "stock_quantity", 0, MAX_STOCK, errors, "Estoque");
    if (stock === null) errors.stock_quantity ??= "Estoque: obrigatório.";
    else out.stock_quantity = stock;
  }
  if (has("weight_grams")) {
    const raw = body.weight_grams === 0 ? null : body.weight_grams;
    out.weight_grams = integerIn(raw, "weight_grams", 1, 100_000, errors, "Peso (g)");
  }
  for (const [key, label] of [["height_cm", "Altura (cm)"], ["width_cm", "Largura (cm)"], ["length_cm", "Comprimento (cm)"]] as const) {
    if (has(key)) out[key] = positiveDecimal(body[key] === 0 ? null : body[key], key, 500, errors, label);
  }

  for (const [key, label] of [
    ["is_published_in_store", "Publicado"],
    ["is_featured", "Destaque"],
    ["is_bestseller", "Mais vendido"],
    ["is_new_arrival", "Novidade"],
    ["track_inventory", "Controlar estoque"],
  ] as const) {
    const value = strictBoolean(body[key], key, errors, label);
    if (value !== undefined) out[key] = value;
  }

  const images = imageUrls(body.image_urls, errors);
  if (images !== undefined) out.image_urls = images;

  if (has("affiliate_url")) {
    const url = optionalText(body.affiliate_url, "affiliate_url", 2048, errors, "Link de afiliado");
    if (url && !isHttpsUrl(url)) errors.affiliate_url = "Link de afiliado: use um link https:// válido.";
    out.affiliate_url = url;
  }
  if (has("digital_delivery_type")) {
    const type = body.digital_delivery_type;
    if (type === null || type === undefined || type === "") out.digital_delivery_type = null;
    else if (typeof type === "string" && (DIGITAL_DELIVERY_TYPES as readonly string[]).includes(type)) out.digital_delivery_type = type;
    else errors.digital_delivery_type = "Tipo de entrega digital inválido.";
  }
  if (has("digital_asset_path")) {
    const path = optionalText(body.digital_asset_path, "digital_asset_path", 500, errors, "Arquivo no Storage");
    if (path && (path.startsWith("/") || path.includes("..") || path.includes("\\") || !/^[A-Za-z0-9._\-/ ]+$/.test(path))) {
      errors.digital_asset_path = "Arquivo no Storage: use um caminho relativo seguro (ex.: <org-id>/arquivo.zip).";
    }
    out.digital_asset_path = path;
  }
  if (has("digital_external_url")) {
    const url = optionalText(body.digital_external_url, "digital_external_url", 2048, errors, "Link externo de entrega");
    if (url && !isHttpsUrl(url)) errors.digital_external_url = "Link externo de entrega: use um link https:// válido.";
    out.digital_external_url = url;
  }
  const benefits = textList(body.digital_benefits, "digital_benefits", 20, 200, errors, "Benefícios");
  if (benefits !== undefined) out.digital_benefits = benefits;

  if (has("brand")) out.brand = optionalText(body.brand, "brand", 100, errors, "Marca");
  if (has("gtin_ean")) {
    const val = optionalText(body.gtin_ean, "gtin_ean", 14, errors, "EAN/GTIN");
    if (val && !/^[0-9]{8,14}$/.test(val)) errors.gtin_ean = "EAN/GTIN: informe 8 a 14 dígitos numéricos.";
    else out.gtin_ean = val;
  }
  if (has("ncm")) {
    const val = optionalText(body.ncm, "ncm", 8, errors, "NCM");
    if (val && !/^[0-9]{8}$/.test(val)) errors.ncm = "NCM: informe exatamente 8 dígitos numéricos.";
    else out.ncm = val;
  }
  if (has("cost_cents")) {
    const raw = body.cost_cents === 0 ? null : body.cost_cents;
    out.cost_cents = integerIn(raw, "cost_cents", 1, MAX_PRICE_CENTS, errors, "Custo (centavos)");
  }
  if (has("video_url")) {
    const val = optionalText(body.video_url, "video_url", 2048, errors, "Vídeo do produto");
    if (val && !isHttpsUrl(val)) errors.video_url = "Vídeo do produto: use um link https:// válido.";
    else out.video_url = val;
  }
  if (has("seo_title")) out.seo_title = optionalText(body.seo_title, "seo_title", 120, errors, "Título SEO");
  if (has("seo_description")) out.seo_description = optionalText(body.seo_description, "seo_description", 320, errors, "Descrição SEO");

  return out;
}

function priceRelation(price: unknown, compareAt: unknown, errors: FieldErrors) {
  if (typeof price === "number" && typeof compareAt === "number" && compareAt <= price) {
    errors.compare_at_price_cents = "Preço “de”: precisa ser maior que o preço de venda (senão não há desconto real).";
  }
}

/**
 * Edição de produto. `id` vem à parte; qualquer outro campo fora da allowlist é recusado.
 * `current` (preço atual) permite validar o preço "de" quando só um dos dois muda.
 */
export function parseProductPatch(
  body: unknown,
  current?: {
    price_cents: number | null;
    compare_at_price_cents: number | null;
    fulfillment_mode?: string | null;
    source?: string | null;
    affiliate_url?: string | null;
  },
): ProductInputResult<ProductPatch> {
  if (!isPlainObject(body)) return { ok: false, errors: { _form: "Corpo da requisição inválido." } };
  const errors: FieldErrors = {};
  const extra = unknownKeys(body, PRODUCT_PATCH_FIELDS, ["id"]);
  if (extra.length > 0) errors._form = `Campo(s) não editável(is) pelo painel: ${extra.join(", ")}.`;

  const value = parseCommon(body, errors);
  if (Object.keys(value).length === 0 && !errors._form) errors._form = "Nada para atualizar.";
  const effectiveMode = (value.fulfillment_mode as FulfillmentMode | undefined) ?? current?.fulfillment_mode;
  const effectiveSource = (value.source as AdminProductSource | undefined) ?? current?.source ?? null;
  const effectiveAffiliateUrl =
    "affiliate_url" in value ? (value.affiliate_url as string | null) : (current?.affiliate_url ?? null);
  const effectivePriceCents =
    typeof value.price_cents === "number" ? value.price_cents : (current?.price_cents ?? null);

  if (effectiveSource === "shopee" && effectiveMode && effectiveMode !== "external_affiliate") {
    errors.fulfillment_mode ??= "Produtos com fonte Shopee devem usar a vitrine Achados da Shopee / Afiliado.";
  }
  const requiresAffiliate = effectiveMode === "external_affiliate" || effectiveSource === "shopee";
  if (
    requiresAffiliate &&
    ("fulfillment_mode" in value || "source" in value || "affiliate_url" in value || value.is_published_in_store === true) &&
    !effectiveAffiliateUrl
  ) {
    errors.affiliate_url ??= "Link de afiliado: obrigatório para achado de afiliado / Shopee.";
  }
  if (value.is_published_in_store === true && (effectivePriceCents === null || effectivePriceCents < 1)) {
    errors.price_cents ??= "Preço: informe um preço maior que R$ 0,00 antes de publicar na loja.";
  }
  priceRelation(
    value.price_cents ?? current?.price_cents,
    "compare_at_price_cents" in value ? value.compare_at_price_cents : current?.compare_at_price_cents,
    errors,
  );
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

/** Cadastro de produto. Nome, modo e preço são obrigatórios; afiliado exige link https. */
export function parseProductCreate(body: unknown): ProductInputResult<ProductCreate> {
  if (!isPlainObject(body)) return { ok: false, errors: { _form: "Corpo da requisição inválido." } };
  const errors: FieldErrors = {};
  const extra = unknownKeys(body, PRODUCT_CREATE_FIELDS, []);
  if (extra.length > 0) errors._form = `Campo(s) não aceito(s) no cadastro: ${extra.join(", ")}.`;

  const value = parseCommon({ name: body.name, price_cents: body.price_cents, ...body }, errors);
  const mode = body.fulfillment_mode ?? "internal_physical";
  if (typeof mode !== "string" || !(FULFILLMENT_MODES as readonly string[]).includes(mode)) {
    errors.fulfillment_mode = "Tipo de produto inválido.";
  }
  if (value.source === "shopee" && mode !== "external_affiliate") {
    errors.fulfillment_mode ??= "Produtos com fonte Shopee devem usar a vitrine Achados da Shopee / Afiliado.";
  }
  if ((mode === "external_affiliate" || value.source === "shopee") && !value.affiliate_url) {
    errors.affiliate_url ??= "Link de afiliado: obrigatório para achado de afiliado / Shopee.";
  }
  priceRelation(value.price_cents, value.compare_at_price_cents, errors);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { ...value, fulfillment_mode: mode as FulfillmentMode } as ProductCreate,
  };
}

/**
 * Campos derivados no servidor a partir do modo. Afiliado entra no domínio `affiliate`;
 * produto próprio (físico ou digital) em `owned_sales` (regra 7: nunca misturar).
 */
export function derivedProductFields(
  mode: FulfillmentMode,
  overrides?: { source?: AdminProductSource; type?: AdminProductType },
) {
  if (mode === "external_affiliate") {
    return {
      source: overrides?.source ?? "shopee",
      type: overrides?.type ?? "physical",
      revenue_domain: "affiliate",
    } as const;
  }
  if (mode === "internal_digital") {
    return {
      source: overrides?.source ?? "smkon_store",
      type: overrides?.type ?? "digital",
      revenue_domain: "owned_sales",
    } as const;
  }
  return {
    source: overrides?.source ?? "smkon_store",
    type: overrides?.type ?? "physical",
    revenue_domain: "owned_sales",
  } as const;
}

/** Slug legível + sufixo aleatório curto (o índice único é por organização). */
export function productSlug(name: string, randomSuffix: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  const suffix = randomSuffix.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
  return `${base || "produto"}-${suffix || "000000"}`;
}

/** Primeira mensagem de erro, para respostas que mostram um texto só. */
export function firstError(errors: FieldErrors): string {
  return errors._form ?? Object.values(errors)[0] ?? "Dados inválidos.";
}
