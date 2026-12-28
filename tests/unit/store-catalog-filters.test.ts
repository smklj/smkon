import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_FILTERS,
  activeFilterChips,
  catalogBreadcrumbs,
  catalogHeading,
  catalogHref,
  clearFiltersHref,
  countActiveFilters,
  paginate,
  parseCatalogFilters,
  parsePriceParam,
  priceRangeLabel,
  resultCountLabel,
  sanitizeSearchTerm,
  serializeCatalogFilters,
  toListOptions,
  withFilters,
} from "../../src/lib/commerce/catalog-filters.ts";

const CATS = [
  { name: "Tecnologia & Setup", slug: "tecnologia" },
  { name: "Utilidades & Casa", slug: "utilidades" },
];

test("URL vazia = filtros padrão", () => {
  assert.deepEqual(parseCatalogFilters(new URLSearchParams()), EMPTY_FILTERS);
  assert.equal(catalogHref(EMPTY_FILTERS), "/loja/produtos");
});

test("tipo aceita o nome antigo 'shopee' e ignora valor desconhecido", () => {
  assert.equal(parseCatalogFilters({ tipo: "shopee" }).kind, "afiliado");
  assert.equal(parseCatalogFilters({ tipo: "afiliado" }).kind, "afiliado");
  assert.equal(parseCatalogFilters({ tipo: "fisico" }).kind, "fisico");
  assert.equal(parseCatalogFilters({ tipo: "hardware" }).kind, "fisico");
  assert.equal(parseCatalogFilters({ tipo: "<script>" }).kind, null);
});

test("ordenação por 'score' (nota interna) cai no padrão", () => {
  assert.equal(parseCatalogFilters({ ordem: "score" }).sort, "newest");
  assert.equal(parseCatalogFilters({ ordem: "price_desc" }).sort, "price_desc");
});

test("preço da URL: reais com milhar e decimal; lixo vira null", () => {
  assert.equal(parsePriceParam("120"), 12000);
  assert.equal(parsePriceParam("120,5"), 12050);
  assert.equal(parsePriceParam("1.200"), 120000);
  assert.equal(parsePriceParam("1.200,90"), 120090);
  assert.equal(parsePriceParam("12.50"), 1250);
  assert.equal(parsePriceParam("-5"), null);
  assert.equal(parsePriceParam("1e9"), null);
  assert.equal(parsePriceParam("abc"), null);
  assert.equal(parsePriceParam("99999999"), null);
});

test("mínimo maior que máximo é trocado; mínimo zero some", () => {
  const f = parseCatalogFilters({ preco_min: "500", preco_max: "100" });
  assert.equal(f.minPriceCents, 10000);
  assert.equal(f.maxPriceCents, 50000);
  assert.equal(parseCatalogFilters({ preco_min: "0" }).minPriceCents, null);
});

test("categoria só aceita slug; página fica entre 1 e 50", () => {
  assert.equal(parseCatalogFilters({ categoria: "Tecnologia" }).category, "tecnologia");
  assert.equal(parseCatalogFilters({ categoria: "a,b)" }).category, null);
  assert.equal(parseCatalogFilters({ pagina: "0" }).page, 1);
  assert.equal(parseCatalogFilters({ pagina: "1000" }).page, 1);
  assert.equal(parseCatalogFilters({ pagina: "80" }).page, 50);
  assert.equal(parseCatalogFilters({ pagina: "3" }).page, 3);
});

test("busca saneada para o or() do PostgREST", () => {
  assert.equal(sanitizeSearchTerm("teclado"), "teclado");
  assert.equal(sanitizeSearchTerm("  teclado   75%  "), "teclado 75");
  // Vírgula e parênteses abririam outro filtro dentro do or().
  assert.equal(sanitizeSearchTerm("x,status.eq.archived)"), "x status.eq.archived");
  assert.equal(sanitizeSearchTerm("a_b*c\\d'e\"f:g"), "a b c d e f g");
  assert.equal(sanitizeSearchTerm("\u0000\u0007"), null);
  assert.equal(sanitizeSearchTerm(""), null);
  assert.equal(sanitizeSearchTerm("x".repeat(200))!.length, 80);
  assert.equal(parseCatalogFilters({ q: "mouse,(" }).query, "mouse");
});

test("serialização canônica e ida e volta", () => {
  const f = parseCatalogFilters({
    ordem: "price_asc",
    disponivel: "1",
    preco_max: "300",
    preco_min: "100",
    q: "mouse",
    categoria: "tecnologia",
    tipo: "shopee",
    pagina: "2",
  });
  const qs = serializeCatalogFilters(f);
  assert.equal(qs, "tipo=afiliado&categoria=tecnologia&q=mouse&preco_min=100&preco_max=300&disponivel=1&ordem=price_asc&pagina=2");
  assert.deepEqual(parseCatalogFilters(new URLSearchParams(qs)), f);
  assert.equal(serializeCatalogFilters({ ...EMPTY_FILTERS, minPriceCents: 12050 }), "preco_min=120.50");
});

test("trocar um filtro volta para a página 1 e mantém os outros", () => {
  const f = parseCatalogFilters({ tipo: "fisico", pagina: "3", ordem: "price_asc" });
  const next = withFilters(f, { inStockOnly: true });
  assert.equal(next.page, 1);
  assert.equal(next.kind, "fisico");
  assert.equal(next.sort, "price_asc");
});

test("opções do repositório: modo de entrega, preço, estoque e deslocamento", () => {
  const opts = toListOptions(parseCatalogFilters({ tipo: "digital", preco_min: "10", disponivel: "1", pagina: "2" }));
  assert.equal(opts.fulfillmentMode, "internal_digital");
  assert.equal(opts.minPriceCents, 1000);
  assert.equal(opts.maxPriceCents, undefined);
  assert.equal(opts.inStockOnly, true);
  assert.equal(opts.limit, 24);
  assert.equal(opts.offset, 24);
  assert.equal(toListOptions(parseCatalogFilters({ tipo: "afiliado" })).fulfillmentMode, "external_affiliate");
});

test("chips: um por filtro, cada um remove só o seu", () => {
  const f = parseCatalogFilters({ tipo: "fisico", categoria: "tecnologia", preco_max: "300", disponivel: "1", q: "mouse" });
  const chips = activeFilterChips(f, CATS);
  assert.deepEqual(chips.map((c) => c.label), ["Busca: “mouse”", "Produtos Físicos", "Tecnologia & Setup", "Até R$ 300", "Com estoque"]);
  const price = chips.find((c) => c.key === "preco")!;
  assert.equal(price.removeHref, "/loja/produtos?tipo=fisico&categoria=tecnologia&q=mouse&disponivel=1");
  assert.equal(countActiveFilters(f), 4);
  assert.equal(clearFiltersHref({ ...f, sort: "price_asc" }), "/loja/produtos?ordem=price_asc");
});

test("rótulo de faixa de preço", () => {
  assert.equal(priceRangeLabel(10000, 30000), "R$ 100 a R$ 300");
  assert.equal(priceRangeLabel(12050, null), "A partir de R$ 120,50");
  assert.equal(priceRangeLabel(null, null), null);
});

test("trilha e título", () => {
  const f = parseCatalogFilters({ tipo: "fisico", categoria: "tecnologia" });
  assert.deepEqual(catalogBreadcrumbs(f, CATS), [
    { label: "Início", href: "/loja" },
    { label: "Produtos", href: "/loja/produtos" },
    { label: "Produtos Físicos", href: "/loja/produtos?tipo=fisico" },
    { label: "Tecnologia & Setup", href: null },
  ]);
  assert.deepEqual(catalogBreadcrumbs(EMPTY_FILTERS, CATS).at(-1), { label: "Produtos", href: null });
  assert.equal(catalogHeading(f, CATS), "Tecnologia & Setup");
  assert.equal(catalogHeading(parseCatalogFilters({ q: "mouse" }), CATS), "Resultados para “mouse”");
  assert.equal(catalogHeading(parseCatalogFilters({ categoria: "sem-menu" }), CATS), "Sem menu");
  assert.equal(catalogHeading(EMPTY_FILTERS, CATS), "Todos os produtos");
});

test("contagem e paginação", () => {
  assert.equal(resultCountLabel(0), "Nenhum produto");
  assert.equal(resultCountLabel(1), "1 produto");
  assert.equal(resultCountLabel(1234), "1.234 produtos");
  const p = paginate(parseCatalogFilters({ pagina: "2", tipo: "fisico" }), 60);
  assert.equal(p.totalPages, 3);
  assert.equal(p.prevHref, "/loja/produtos?tipo=fisico");
  assert.equal(p.nextHref, "/loja/produtos?tipo=fisico&pagina=3");
  assert.equal(p.rangeLabel, "Mostrando 25–48 de 60");
  // Página além do fim é presa na última.
  assert.equal(paginate(parseCatalogFilters({ pagina: "9" }), 30).page, 2);
  assert.equal(paginate(EMPTY_FILTERS, 0).rangeLabel, "Nenhum produto");
});

test("link da categoria da PDP usa o slug do menu; sem menu, busca pelo nome", async () => {
  const { categoryHrefFor } = await import("../../src/lib/commerce/catalog-filters.ts");
  assert.equal(categoryHrefFor("Tecnologia & Setup", CATS), "/loja/produtos?categoria=tecnologia");
  assert.equal(categoryHrefFor("tecnologia & setup", CATS), "/loja/produtos?categoria=tecnologia");
  assert.equal(categoryHrefFor("Áudio & Vídeo", CATS), "/loja/produtos?q=%C3%81udio+V%C3%ADdeo");
  assert.equal(categoryHrefFor("&&", CATS), "/loja/produtos");
});

test("busca que some no saneamento é 'sem resultado', não 'sem busca'", async () => {
  const { isRejectedQuery } = await import("../../src/lib/commerce/catalog-filters.ts");
  assert.equal(isRejectedQuery("(("), true);
  assert.equal(isRejectedQuery("%%"), true);
  assert.equal(isRejectedQuery("mouse"), false);
  assert.equal(isRejectedQuery("   "), false);
  assert.equal(isRejectedQuery(null), false);
});

test("repositório só interpola busca e categoria já saneadas no filtro PostgREST", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../src/lib/store/repository.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\$\{options\.(search|category)\}/);
  assert.match(src, /const search = sanitizeSearchTerm\(options\.search\)/);
  assert.match(src, /const category = sanitizeSearchTerm\(options\.category\)/);
});
