/**
 * Filtros, ordenação, paginação e trilha da listagem da loja (L2).
 *
 * Uma única leitura da URL vale para a página `/loja/produtos`, para a API pública
 * `/api/store/products` (contagem ao vivo do drawer) e para os chips de filtro aplicado.
 * Entrada da URL é hostil: tudo é normalizado aqui, inclusive o termo de busca que vai para o
 * filtro `or()` do PostgREST. Módulo puro (sem rede, sem banco, sem alias "@/"), testado em
 * tests/unit/store-catalog-filters.test.ts.
 */

export type CatalogKind = "fisico" | "digital" | "afiliado";
export type CatalogSort = "newest" | "price_asc" | "price_desc";

export type CatalogFilters = {
  kind: CatalogKind | null;
  category: string | null;
  query: string | null;
  /** Em centavos; null = sem limite. */
  minPriceCents: number | null;
  maxPriceCents: number | null;
  inStockOnly: boolean;
  featured: boolean;
  bestseller: boolean;
  sort: CatalogSort;
  page: number;
};

export type CategoryRef = { name: string; slug: string };

export const CATALOG_PAGE_SIZE = 24;
export const MAX_CATALOG_PAGE = 50;
export const MAX_QUERY_LENGTH = 80;
/** R$ 1.000.000,00: acima disso o número da URL é lixo, não preço. */
export const MAX_PRICE_CENTS = 100_000_000;

export const EMPTY_FILTERS: CatalogFilters = Object.freeze({
  kind: null,
  category: null,
  query: null,
  minPriceCents: null,
  maxPriceCents: null,
  inStockOnly: false,
  featured: false,
  bestseller: false,
  sort: "newest",
  page: 1,
}) as CatalogFilters;

export const KIND_LABELS: Record<CatalogKind, string> = {
  fisico: "Produtos Físicos",
  digital: "Infoprodutos",
  afiliado: "Achados da Shopee",
};

export const SORT_LABELS: Record<CatalogSort, string> = {
  newest: "Mais recentes",
  price_asc: "Menor preço",
  price_desc: "Maior preço",
};

/** Faixas prontas do drawer, em reais inteiros. */
export const PRICE_PRESETS: ReadonlyArray<{ label: string; min: number | null; max: number | null }> = [
  { label: "Até R$ 100", min: null, max: 100 },
  { label: "R$ 100 a R$ 300", min: 100, max: 300 },
  { label: "R$ 300 a R$ 600", min: 300, max: 600 },
  { label: "Acima de R$ 600", min: 600, max: null },
];

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function read(params: ParamSource, key: string): string | null {
  if (params instanceof URLSearchParams) return params.get(key);
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function parseKind(raw: string | null): CatalogKind | null {
  switch (raw) {
    case "fisico":
    case "hardware":
      return "fisico";
    case "digital":
      return "digital";
    // "shopee" é o nome antigo, ainda usado em links do menu e da home.
    case "afiliado":
    case "shopee":
      return "afiliado";
    default:
      return null;
  }
}

function parseSort(raw: string | null): CatalogSort {
  // "score" (nota interna de curadoria) saiu da vitrine (L0 P1-1): links antigos caem no padrão.
  return raw === "price_asc" || raw === "price_desc" ? raw : "newest";
}

/** Reais inteiros da URL ("120", "120,50", "1.200") → centavos, ou null se inválido. */
export function parsePriceParam(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!/^\d{1,7}([.,]\d{3})*([.,]\d{1,2})?$/.test(trimmed)) return null;
  // Último separador seguido de 1–2 dígitos é decimal; os demais são milhar.
  const decimal = /[.,](\d{1,2})$/.exec(trimmed);
  const intPart = (decimal ? trimmed.slice(0, decimal.index) : trimmed).replace(/[.,]/g, "");
  const cents = Number(intPart) * 100 + (decimal ? Number(decimal[1].padEnd(2, "0")) : 0);
  if (!Number.isFinite(cents) || cents < 0 || cents > MAX_PRICE_CENTS) return null;
  return cents;
}

/** Slug de categoria: só letras minúsculas, dígitos e hífen (o resto não existe no menu). */
export function normalizeCategorySlug(raw: string | null): string | null {
  if (!raw) return null;
  const slug = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,47}$/.test(slug) ? slug : null;
}

/**
 * Termo de busca seguro para `ilike` dentro de `or()` do PostgREST: vírgula, parênteses, aspas,
 * barra invertida e curingas (`%`, `_`, `*`) mudariam o filtro em vez de buscar o texto.
 * Também colapsa espaços e corta no limite. Vazio → null.
 */
export function sanitizeSearchTerm(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[,()"'\\%_*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
    .trim();
  return cleaned.length >= 1 ? cleaned : null;
}

function parsePage(raw: string | null): number {
  if (!raw || !/^\d{1,3}$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 1 ? Math.min(n, MAX_CATALOG_PAGE) : 1;
}

export function parseCatalogFilters(params: ParamSource): CatalogFilters {
  let min = parsePriceParam(read(params, "preco_min"));
  let max = parsePriceParam(read(params, "preco_max"));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  if (min === 0) min = null;

  return {
    kind: parseKind(read(params, "tipo")),
    category: normalizeCategorySlug(read(params, "categoria")),
    query: sanitizeSearchTerm(read(params, "q")),
    minPriceCents: min,
    maxPriceCents: max,
    inStockOnly: read(params, "disponivel") === "1",
    featured: read(params, "destaque") === "true",
    bestseller: read(params, "mais_vendidos") === "true",
    sort: parseSort(read(params, "ordem")),
    page: parsePage(read(params, "pagina")),
  };
}

function centsToParam(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/**
 * Query string canônica (ordem fixa, só o que difere do padrão). A mesma combinação de filtros
 * sempre gera a mesma URL: bom para cache, para o histórico e para o canonical do L6.
 */
export function serializeCatalogFilters(filters: CatalogFilters): string {
  const out = new URLSearchParams();
  if (filters.kind) out.set("tipo", filters.kind);
  if (filters.category) out.set("categoria", filters.category);
  if (filters.query) out.set("q", filters.query);
  if (filters.minPriceCents !== null) out.set("preco_min", centsToParam(filters.minPriceCents));
  if (filters.maxPriceCents !== null) out.set("preco_max", centsToParam(filters.maxPriceCents));
  if (filters.inStockOnly) out.set("disponivel", "1");
  if (filters.featured) out.set("destaque", "true");
  if (filters.bestseller) out.set("mais_vendidos", "true");
  if (filters.sort !== "newest") out.set("ordem", filters.sort);
  if (filters.page > 1) out.set("pagina", String(filters.page));
  return out.toString();
}

export function catalogHref(filters: CatalogFilters, base = "/loja/produtos"): string {
  const qs = serializeCatalogFilters(filters);
  return qs ? `${base}?${qs}` : base;
}

/** Troca um ou mais campos e volta para a página 1 (filtro novo = resultado novo). */
export function withFilters(filters: CatalogFilters, patch: Partial<CatalogFilters>): CatalogFilters {
  return { ...filters, page: 1, ...patch };
}

export function countActiveFilters(filters: CatalogFilters): number {
  let n = 0;
  if (filters.kind) n++;
  if (filters.category) n++;
  if (filters.minPriceCents !== null || filters.maxPriceCents !== null) n++;
  if (filters.inStockOnly) n++;
  if (filters.featured) n++;
  if (filters.bestseller) n++;
  return n;
}

export function hasAnyFilter(filters: CatalogFilters): boolean {
  return countActiveFilters(filters) > 0 || filters.query !== null;
}

/** Opções do repositório (`listStoreProducts`) para estes filtros. */
export function toListOptions(filters: CatalogFilters, pageSize = CATALOG_PAGE_SIZE) {
  return {
    category: filters.category ?? undefined,
    search: filters.query ?? undefined,
    fulfillmentMode:
      filters.kind === "fisico"
        ? ("internal_physical" as const)
        : filters.kind === "digital"
          ? ("internal_digital" as const)
          : filters.kind === "afiliado"
            ? ("external_affiliate" as const)
            : undefined,
    minPriceCents: filters.minPriceCents ?? undefined,
    maxPriceCents: filters.maxPriceCents ?? undefined,
    inStockOnly: filters.inStockOnly,
    featured: filters.featured,
    bestseller: filters.bestseller,
    sort: filters.sort,
    limit: pageSize,
    offset: (filters.page - 1) * pageSize,
  };
}

function reais(cents: number): string {
  const value = cents / 100;
  return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function priceRangeLabel(minCents: number | null, maxCents: number | null): string | null {
  if (minCents !== null && maxCents !== null) return `${reais(minCents)} a ${reais(maxCents)}`;
  if (minCents !== null) return `A partir de ${reais(minCents)}`;
  if (maxCents !== null) return `Até ${reais(maxCents)}`;
  return null;
}

/**
 * Link da categoria de um produto (trilha da PDP). `products.category` guarda o nome
 * ("Tecnologia & Setup"); o filtro usa o slug do menu. Sem categoria correspondente no menu,
 * cai numa busca pelo nome (nunca num link que ignora o filtro).
 */
export function categoryHrefFor(categoryName: string, categories: readonly CategoryRef[]): string {
  const key = categoryName.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
  const match = categories.find(
    (c) => c.name.normalize("NFC").trim().toLocaleLowerCase("pt-BR") === key || c.slug === key,
  );
  if (match) return catalogHref({ ...EMPTY_FILTERS, category: match.slug });
  const query = sanitizeSearchTerm(categoryName.replace(/&/g, " "));
  return query ? catalogHref({ ...EMPTY_FILTERS, query }) : "/loja/produtos";
}

/** Havia termo de busca na URL, mas nada sobrou depois de sanear (ex.: "((" ou "%%"). */
export function isRejectedQuery(raw: string | null | undefined): boolean {
  return typeof raw === "string" && raw.trim() !== "" && sanitizeSearchTerm(raw) === null;
}

export function categoryName(slug: string, categories: readonly CategoryRef[]): string {
  return categories.find((c) => c.slug === slug)?.name ?? slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export type FilterChip = { key: string; label: string; removeHref: string };

/** Chips do que está aplicado; cada um tira só o próprio filtro. */
export function activeFilterChips(filters: CatalogFilters, categories: readonly CategoryRef[]): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.query) {
    chips.push({ key: "q", label: `Busca: “${filters.query}”`, removeHref: catalogHref(withFilters(filters, { query: null })) });
  }
  if (filters.kind) {
    chips.push({ key: "tipo", label: KIND_LABELS[filters.kind], removeHref: catalogHref(withFilters(filters, { kind: null })) });
  }
  if (filters.category) {
    chips.push({
      key: "categoria",
      label: categoryName(filters.category, categories),
      removeHref: catalogHref(withFilters(filters, { category: null })),
    });
  }
  const price = priceRangeLabel(filters.minPriceCents, filters.maxPriceCents);
  if (price) {
    chips.push({
      key: "preco",
      label: price,
      removeHref: catalogHref(withFilters(filters, { minPriceCents: null, maxPriceCents: null })),
    });
  }
  if (filters.inStockOnly) {
    chips.push({ key: "disponivel", label: "Com estoque", removeHref: catalogHref(withFilters(filters, { inStockOnly: false })) });
  }
  if (filters.featured) {
    chips.push({ key: "destaque", label: "Destaques", removeHref: catalogHref(withFilters(filters, { featured: false })) });
  }
  if (filters.bestseller) {
    chips.push({ key: "mais_vendidos", label: "Mais vendidos", removeHref: catalogHref(withFilters(filters, { bestseller: false })) });
  }
  return chips;
}

/** "Limpar tudo" mantém a ordenação escolhida e tira o resto. */
export function clearFiltersHref(filters: CatalogFilters): string {
  return catalogHref({ ...EMPTY_FILTERS, sort: filters.sort });
}

export type Crumb = { label: string; href: string | null };

/** Trilha: Início / Produtos / [tipo] / [categoria]. O último item não tem link. */
export function catalogBreadcrumbs(filters: CatalogFilters, categories: readonly CategoryRef[]): Crumb[] {
  const crumbs: Crumb[] = [
    { label: "Início", href: "/loja" },
    { label: "Produtos", href: "/loja/produtos" },
  ];
  if (filters.kind) crumbs.push({ label: KIND_LABELS[filters.kind], href: catalogHref({ ...EMPTY_FILTERS, kind: filters.kind }) });
  if (filters.category) {
    crumbs.push({
      label: categoryName(filters.category, categories),
      href: catalogHref({ ...EMPTY_FILTERS, kind: filters.kind, category: filters.category }),
    });
  }
  crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], href: null };
  return crumbs;
}

export function catalogHeading(filters: CatalogFilters, categories: readonly CategoryRef[]): string {
  if (filters.query) return `Resultados para “${filters.query}”`;
  if (filters.category) return categoryName(filters.category, categories);
  if (filters.kind) return KIND_LABELS[filters.kind];
  return "Todos os produtos";
}

export function resultCountLabel(total: number): string {
  if (total === 0) return "Nenhum produto";
  return total === 1 ? "1 produto" : `${total.toLocaleString("pt-BR")} produtos`;
}

export type Pagination = {
  page: number;
  totalPages: number;
  prevHref: string | null;
  nextHref: string | null;
  /** "Mostrando 25–48 de 60". */
  rangeLabel: string;
};

export function paginate(filters: CatalogFilters, total: number, pageSize = CATALOG_PAGE_SIZE): Pagination {
  const totalPages = Math.max(1, Math.min(MAX_CATALOG_PAGE, Math.ceil(total / pageSize)));
  const page = Math.min(filters.page, totalPages);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return {
    page,
    totalPages,
    prevHref: page > 1 ? catalogHref({ ...filters, page: page - 1 }) : null,
    nextHref: page < totalPages ? catalogHref({ ...filters, page: page + 1 }) : null,
    rangeLabel: total === 0 ? "Nenhum produto" : `Mostrando ${from}–${to} de ${total.toLocaleString("pt-BR")}`,
  };
}
