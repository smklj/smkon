/* eslint-disable @typescript-eslint/no-explicit-any -- JSON-LD é objeto livre; o teste navega nele sem tipar cada nó. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SITE_URL,
  absoluteUrl,
  breadcrumbItemsFromCrumbs,
  breadcrumbJsonLd,
  buildStoreSitemap,
  catalogIndexing,
  isStoreIndexable,
  metaDescription,
  organizationJsonLd,
  productImageUrls,
  productJsonLd,
  schemaPrice,
  serializeJsonLd,
  storeSiteUrl,
  type ProductJsonLdInput,
} from "../../src/lib/store/seo.ts";
import { EMPTY_FILTERS, parseCatalogFilters } from "../../src/lib/commerce/catalog-filters.ts";
import type { ProductVariant } from "../../src/lib/commerce/variants.ts";

const BASE = "https://loja.exemplo.com.br";
const CAT_SLUGS = ["cursos", "tecnologia"];

const PHYSICAL: ProductJsonLdInput = {
  id: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
  name: "Teclado mecânico 75%",
  slug: "teclado-mecanico-75",
  sku: "TEC-75",
  short_description: "Hot-swap, ABNT2.",
  description: "Teclado  com\n\nswitches lineares.",
  category: "Tecnologia",
  price_cents: 34900,
  compare_at_price_cents: 39900,
  currency: "BRL",
  image_urls: ["/brand/demo-keyboard.jpg", "https://cdn.exemplo.com/t2.jpg", "/brand/sem-foto.svg", "/brand/demo-keyboard.jpg"],
  fulfillment_mode: "internal_physical",
  track_inventory: true,
  stock_quantity: 12,
  variant_option_names: [],
};

function variant(over: Partial<ProductVariant>): ProductVariant {
  return {
    id: "v1",
    option_values: ["Preto"],
    sku: "TEC-75-PT",
    price_cents: null,
    compare_at_price_cents: null,
    stock_quantity: 3,
    image_url: null,
    position: 0,
    is_active: true,
    ...over,
  };
}

test("URL pública: env sem barra final, padrão quando vazia ou sem http(s)", () => {
  assert.equal(storeSiteUrl("https://smkon.com.br///"), "https://smkon.com.br");
  assert.equal(storeSiteUrl(""), DEFAULT_SITE_URL);
  assert.equal(storeSiteUrl("javascript:alert(1)"), DEFAULT_SITE_URL);
  assert.equal(storeSiteUrl("  "), DEFAULT_SITE_URL);
});

test("indexação: liga por padrão e STORE_NOINDEX=1 desliga", () => {
  assert.equal(isStoreIndexable({}), true);
  assert.equal(isStoreIndexable({ STORE_NOINDEX: "0" }), true);
  assert.equal(isStoreIndexable({ STORE_NOINDEX: "1" }), false);
});

test("absoluteUrl aceita só caminho relativo ou http(s)", () => {
  assert.equal(absoluteUrl(BASE, "/a.jpg"), `${BASE}/a.jpg`);
  assert.equal(absoluteUrl(BASE, "https://cdn.x/a.jpg"), "https://cdn.x/a.jpg");
  assert.equal(absoluteUrl(BASE, "//evil.com/a.jpg"), null);
  assert.equal(absoluteUrl(BASE, "data:image/png;base64,AAA"), null);
  assert.equal(absoluteUrl(BASE, "javascript:alert(1)"), null);
  assert.equal(absoluteUrl(BASE, ""), null);
  assert.equal(absoluteUrl(BASE, null), null);
});

test("fotos: sem a imagem neutra e sem repetição", () => {
  assert.deepEqual(productImageUrls(BASE, PHYSICAL.image_urls), [`${BASE}/brand/demo-keyboard.jpg`, "https://cdn.exemplo.com/t2.jpg"]);
});

test("serializeJsonLd não deixa nome de produto fechar a tag script", () => {
  const out = serializeJsonLd({ name: "</script><script>alert(1)</script> &  " });
  assert.ok(!out.includes("<"), out);
  assert.ok(!out.includes(">"), out);
  assert.ok(!out.includes("&"), out);
  assert.ok(!out.includes(" "));
  assert.deepEqual(JSON.parse(out), { name: "</script><script>alert(1)</script> &  " });
});

test("preço no formato do schema.org", () => {
  assert.equal(schemaPrice(34900), "349.00");
  assert.equal(schemaPrice(5), "0.05");
  assert.equal(schemaPrice(123456789), "1234567.89");
});

test("meta description corta na palavra e limpa espaços", () => {
  assert.equal(metaDescription("  curta \n\n descrição "), "curta descrição");
  const long = "palavra ".repeat(40);
  const out = metaDescription(long)!;
  assert.ok(out.length <= 155, String(out.length));
  assert.ok(out.endsWith("palavra…"), out);
  assert.equal(metaDescription(null), undefined);
});

test("Product físico: Offer com preço, BRL, estoque, condição e devolução de 7 dias", () => {
  const ld = productJsonLd(BASE, PHYSICAL, { storeName: "SMKON" }) as Record<string, any>;
  assert.equal(ld["@type"], "Product");
  assert.equal(ld.url, `${BASE}/loja/produtos/teclado-mecanico-75`);
  assert.equal(ld.sku, "TEC-75");
  assert.equal(ld.description, "Teclado com switches lineares.");
  assert.equal(ld.offers["@type"], "Offer");
  assert.equal(ld.offers.price, "349.00", "preço da venda, não o 'de'");
  assert.equal(ld.offers.priceCurrency, "BRL");
  assert.equal(ld.offers.availability, "https://schema.org/InStock");
  assert.equal(ld.offers.itemCondition, "https://schema.org/NewCondition");
  assert.equal(ld.offers.hasMerchantReturnPolicy.merchantReturnDays, 7);
  assert.equal(ld.offers.hasMerchantReturnPolicy.applicableCountry, "BR");
  assert.equal(ld.offers.hasMerchantReturnPolicy.returnFees, undefined, "a página de trocas não diz quem paga o frete de volta");
  assert.equal(ld.offers.shippingDetails, undefined, "frete depende do CEP: não é declarado");
  assert.equal(ld.brand, undefined, "sem campo de marca no catálogo: nada de marca inventada");
  assert.equal(ld.aggregateRating, undefined, "sem avaliação real, sem nota");
});

test("Product esgotado vira OutOfStock; sem controle de estoque fica InStock", () => {
  const out = productJsonLd(BASE, { ...PHYSICAL, stock_quantity: 0 }, { storeName: "SMKON" }) as Record<string, any>;
  assert.equal(out.offers.availability, "https://schema.org/OutOfStock");
  const untracked = productJsonLd(BASE, { ...PHYSICAL, stock_quantity: 0, track_inventory: false }, { storeName: "SMKON" }) as Record<string, any>;
  assert.equal(untracked.offers.availability, "https://schema.org/InStock");
});

test("digital: sem condição física nem política de devolução por correio", () => {
  const ld = productJsonLd(BASE, { ...PHYSICAL, fulfillment_mode: "internal_digital", stock_quantity: 0 }, { storeName: "SMKON" }) as Record<string, any>;
  assert.equal(ld.offers.availability, "https://schema.org/InStock");
  assert.equal(ld.offers.itemCondition, undefined);
  assert.equal(ld.offers.hasMerchantReturnPolicy, undefined);
});

test("afiliado e produto sem preço não geram Product", () => {
  assert.equal(productJsonLd(BASE, { ...PHYSICAL, fulfillment_mode: "external_affiliate" }, { storeName: "SMKON" }), null);
  assert.equal(productJsonLd(BASE, { ...PHYSICAL, price_cents: 0 }, { storeName: "SMKON" }), null);
});

test("aggregateRating só com avaliação aprovada real", () => {
  const ld = productJsonLd(BASE, PHYSICAL, {
    storeName: "SMKON",
    reviews: { count: 3, average: 4.666, distribution: [0, 0, 0, 1, 2] },
  }) as Record<string, any>;
  assert.deepEqual(ld.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: "4.7",
    reviewCount: 3,
    bestRating: 5,
    worstRating: 1,
  });
  const none = productJsonLd(BASE, PHYSICAL, { storeName: "SMKON", reviews: { count: 0, average: 0, distribution: [0, 0, 0, 0, 0] } }) as Record<string, any>;
  assert.equal(none.aggregateRating, undefined);
});

test("variações viram ProductGroup com uma Offer por combinação e URL ?variante=", () => {
  const product: ProductJsonLdInput = {
    ...PHYSICAL,
    variant_option_names: ["Cor", "Layout"],
    variants: [
      variant({ id: "a", option_values: ["Preto", "ABNT2"], sku: "T-PT", stock_quantity: 4 }),
      variant({ id: "b", option_values: ["Branco", "ANSI"], sku: "T-BR", price_cents: 37900, stock_quantity: 0, image_url: "/brand/b.jpg" }),
      variant({ id: "c", option_values: ["Rosa", "ANSI"], is_active: false }),
      variant({ id: "d", option_values: ["Incompleta"] }),
    ],
  };
  const ld = productJsonLd(BASE, product, { storeName: "SMKON" }) as Record<string, any>;
  assert.equal(ld["@type"], "ProductGroup");
  assert.equal(ld.productGroupID, "TEC-75");
  assert.deepEqual(ld.variesBy, ["https://schema.org/color"], "eixo desconhecido (Layout) não vira variesBy");
  assert.equal(ld.hasVariant.length, 2, "inativa e incompleta ficam de fora");
  const [a, b] = ld.hasVariant;
  assert.equal(a.name, "Teclado mecânico 75% (Cor: Preto · Layout: ABNT2)");
  assert.equal(a.color, "Preto");
  assert.equal(a.offers.price, "349.00", "sem preço próprio usa o do produto");
  assert.equal(a.offers.url, `${BASE}/loja/produtos/teclado-mecanico-75?variante=a`);
  assert.equal(a.offers.availability, "https://schema.org/InStock");
  assert.equal(b.offers.price, "379.00");
  assert.equal(b.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(b.image, `${BASE}/brand/b.jpg`);
  assert.equal(ld.offers, undefined, "o grupo não tem Offer própria");
});

test("produto com eixos e nenhuma variação ativa não gera Offer (a PDP não deixa comprar)", () => {
  for (const variants of [[variant({ is_active: false })], []]) {
    assert.equal(
      productJsonLd(BASE, { ...PHYSICAL, track_inventory: false, variant_option_names: ["Cor"], variants }, { storeName: "SMKON" }),
      null,
    );
  }
});

test("BreadcrumbList exige 2 itens e numera a partir de 1", () => {
  assert.equal(breadcrumbJsonLd(BASE, [{ name: "Início", path: "/" }]), null);
  const ld = breadcrumbJsonLd(BASE, [
    { name: "Início", path: "/" },
    { name: "Produtos", path: "/loja/produtos" },
  ]) as Record<string, any>;
  assert.deepEqual(ld.itemListElement.map((i: any) => [i.position, i.item]), [
    [1, `${BASE}/`],
    [2, `${BASE}/loja/produtos`],
  ]);
});

test("trilha visível → JSON-LD: Início vai para / e o último item recebe a URL atual", () => {
  const items = breadcrumbItemsFromCrumbs(
    [
      { label: "Início", href: "/loja" },
      { label: "Produtos", href: "/loja/produtos" },
      { label: "Produtos digitais", href: null },
    ],
    "/loja/produtos?tipo=digital",
  );
  assert.deepEqual(items.map((i) => i.path), ["/", "/loja/produtos", "/loja/produtos?tipo=digital"]);
});

test("Organization só com perfis https (com caminho) e e-mail real", () => {
  const ld = organizationJsonLd(BASE, {
    store_name: "SMKON",
    logo_url: "/brand/logo.png",
    support_email: "contato@smkon.com.br",
    social_links: { instagram: "https://instagram.com/smkon", tiktok: "", youtube: "javascript:x", whatsapp: undefined, shopee: "https://shopee.com.br" },
  }) as Record<string, any>;
  assert.deepEqual(ld.sameAs, ["https://instagram.com/smkon"]);
  assert.equal(ld.logo, `${BASE}/brand/logo.png`);
  assert.equal(ld.contactPoint.email, "contato@smkon.com.br");
  const bare = organizationJsonLd(BASE, { store_name: "SMKON", logo_url: null, support_email: null, social_links: {} }) as Record<string, any>;
  assert.equal(bare.logo, undefined);
  assert.equal(bare.contactPoint, undefined);
  assert.equal(bare.sameAs, undefined);
});

test("listagem: base, tipo, categoria e paginação indexáveis com canonical próprio", () => {
  assert.deepEqual(catalogIndexing(EMPTY_FILTERS, CAT_SLUGS), { index: true, canonicalPath: "/loja/produtos" });
  assert.deepEqual(catalogIndexing(parseCatalogFilters(new URLSearchParams("tipo=digital&categoria=cursos")), CAT_SLUGS), {
    index: true,
    canonicalPath: "/loja/produtos?tipo=digital&categoria=cursos",
  });
  assert.deepEqual(catalogIndexing(parseCatalogFilters(new URLSearchParams("categoria=cursos&pagina=3")), CAT_SLUGS), {
    index: true,
    canonicalPath: "/loja/produtos?categoria=cursos&pagina=3",
  });
});

test("listagem: ordenação aponta para a versão sem ordem; facetas e busca saem do índice", () => {
  assert.deepEqual(catalogIndexing(parseCatalogFilters(new URLSearchParams("tipo=fisico&ordem=price_asc")), CAT_SLUGS), {
    index: true,
    canonicalPath: "/loja/produtos?tipo=fisico",
  });
  assert.deepEqual(
    catalogIndexing(parseCatalogFilters(new URLSearchParams("categoria=nao-existe")), CAT_SLUGS),
    { index: false, canonicalPath: null },
    "categoria fora do menu não vira página indexável",
  );
  for (const qs of ["q=teclado", "preco_min=100", "preco_max=300", "disponivel=1", "destaque=true", "mais_vendidos=true"]) {
    assert.deepEqual(catalogIndexing(parseCatalogFilters(new URLSearchParams(qs)), CAT_SLUGS), { index: false, canonicalPath: null }, qs);
  }
});

test("sitemap: estáticas sem data inventada, tipos, categorias válidas e produtos reais", () => {
  const entries = buildStoreSitemap(BASE, {
    products: [
      { id: "p1", slug: "teclado-mecanico-75", updated_at: "2026-12-10T12:00:00Z" },
      { id: "demo-1", slug: "demo", updated_at: null },
      { id: "p2", slug: "", updated_at: null },
      { id: "p3", slug: "sem-data", updated_at: "lixo" },
    ],
    categorySlugs: ["tecnologia", "Tecnologia", "../x", "cursos"],
  });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes(`${BASE}/`));
  assert.ok(!urls.some((u) => u.includes("/checkout") || u.includes("/carrinho") || u.includes("/pedido")));
  assert.ok(urls.includes(`${BASE}/loja/produtos?tipo=digital`));
  assert.ok(urls.includes(`${BASE}/loja/produtos?categoria=tecnologia`));
  assert.ok(urls.includes(`${BASE}/loja/produtos?categoria=cursos`));
  assert.ok(!urls.some((u) => u.includes("..")));
  assert.equal(urls.filter((u) => u.endsWith("categoria=tecnologia")).length, 1, "sem duplicata");
  assert.ok(urls.includes(`${BASE}/loja/produtos/teclado-mecanico-75`));
  assert.ok(!urls.some((u) => u.endsWith("/demo")));
  assert.equal(entries.find((e) => e.url === `${BASE}/`)!.lastModified, undefined);
  assert.equal(entries.find((e) => e.url.endsWith("/teclado-mecanico-75"))!.lastModified, "2026-12-10T12:00:00.000Z");
  assert.equal(entries.find((e) => e.url.endsWith("/sem-data"))!.lastModified, undefined);
});
