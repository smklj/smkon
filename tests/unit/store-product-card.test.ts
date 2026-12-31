import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AFFILIATE_DISCLOSURE,
  describeProductCard,
  summarizeVariants,
  type ProductCardInput,
} from "../../src/lib/commerce/product-card.ts";
import { NO_PAYMENT_TERMS, normalizePaymentTerms } from "../../src/lib/commerce/pricing.ts";

const base: ProductCardInput = {
  name: "Mouse",
  price_cents: 26900,
  compare_at_price_cents: null,
  image_urls: ["/a.jpg"],
  fulfillment_mode: "internal_physical",
  track_inventory: true,
  stock_quantity: 20,
  is_featured: false,
  is_new_arrival: false,
  variant_option_names: [],
};

const TERMS = normalizePaymentTerms({ maxInterestFreeInstallments: 10, minInstallmentCents: 500, pixDiscountPercent: 5 });

test("sem condição configurada: nada de Pix nem 'sem juros'", () => {
  const card = describeProductCard(base, NO_PAYMENT_TERMS);
  assert.equal(card.pixLine, null);
  assert.equal(card.installmentsLine, null);
  assert.equal(card.priceCents, 26900);
  assert.equal(card.cta.kind, "add");
  assert.equal(card.availability.label, "Em estoque");
  assert.deepEqual(card.badges, []);
});

test("Pix e parcelas só com a condição da loja (parcela arredondada para cima)", () => {
  const card = describeProductCard(base, TERMS);
  assert.equal(card.pixLine, "R$ 255,55 no Pix");
  assert.equal(card.installmentsLine, "ou 10x de R$ 26,90 sem juros");
  assert.match(card.accessiblePrice, /Preço R\$\s269,00\. R\$\s255,55 no Pix\. ou 10x/);
});

test("De/Por real vira selo -N%; preço antigo menor ou igual é ignorado", () => {
  const card = describeProductCard({ ...base, compare_at_price_cents: 34900 }, NO_PAYMENT_TERMS);
  assert.equal(card.discountPercent, 22);
  assert.equal(card.compareAtCents, 34900);
  assert.deepEqual(card.badges, [{ label: "-22%", tone: "ink" }]);
  const fake = describeProductCard({ ...base, compare_at_price_cents: 26900 }, NO_PAYMENT_TERMS);
  assert.equal(fake.discountPercent, null);
  assert.equal(fake.compareAtCents, null);
});

test("no máximo dois selos: tipo + um comercial (esgotado vence desconto)", () => {
  const digital = describeProductCard(
    { ...base, fulfillment_mode: "internal_digital", compare_at_price_cents: 40000, is_new_arrival: true, is_featured: true },
    NO_PAYMENT_TERMS,
  );
  assert.deepEqual(digital.badges.map((b) => b.label), ["Digital", "-32%"]);
  const out = describeProductCard({ ...base, stock_quantity: 0, compare_at_price_cents: 40000 }, NO_PAYMENT_TERMS);
  assert.deepEqual(out.badges.map((b) => b.label), ["Esgotado"]);
  assert.equal(out.cta.kind, "unavailable");
  assert.equal(describeProductCard({ ...base, is_new_arrival: true, is_featured: true }, NO_PAYMENT_TERMS).badges[0].label, "Novo");
  assert.equal(describeProductCard({ ...base, is_featured: true }, NO_PAYMENT_TERMS).badges[0].label, "Destaque");
});

test("estoque baixo mostra últimas unidades (produto sem variação)", () => {
  const card = describeProductCard({ ...base, stock_quantity: 3 }, NO_PAYMENT_TERMS);
  assert.equal(card.availability.state, "low");
  assert.equal(card.availability.label, "Últimas 3 unidades");
});

test("afiliado: aviso de comissão, sem Pix/parcela, CTA externo", () => {
  const card = describeProductCard({ ...base, fulfillment_mode: "external_affiliate", source: "shopee", track_inventory: false }, TERMS);
  assert.equal(card.affiliateDisclosure, AFFILIATE_DISCLOSURE);
  assert.match(AFFILIATE_DISCLOSURE, /comissão/);
  assert.equal(card.pixLine, null);
  assert.equal(card.installmentsLine, null);
  assert.equal(card.cta.kind, "affiliate");
  assert.equal(card.cta.label, "Ver na loja da Shopee");
  assert.equal(card.badges[0].label, "Shopee");
  assert.equal(card.availability.label, "Vendido e entregue pela Shopee");

  const hotmart = describeProductCard({ ...base, fulfillment_mode: "external_affiliate", source: "hotmart", track_inventory: false }, TERMS);
  assert.equal(hotmart.cta.kind, "affiliate");
  assert.equal(hotmart.cta.label, "Ver na loja oficial");
  assert.equal(hotmart.badges[0].label, "Hotmart");
});

test("variação: estoque somado não vira 'últimas N'; esgota só sem nenhuma variação com estoque", () => {
  const withVariants = { ...base, variant_option_names: ["Cor", "Tamanho"], stock_quantity: 2 };
  const summary = summarizeVariants(26900, true, [
    { price_cents: null, stock_quantity: 2, is_active: true },
    { price_cents: null, stock_quantity: 0, is_active: true },
  ]);
  const card = describeProductCard({ ...withVariants, variant_summary: summary }, NO_PAYMENT_TERMS);
  assert.equal(card.availability.state, "options");
  assert.equal(card.availability.label, "Escolha cor e tamanho");
  assert.equal(card.cta.kind, "choose");
  assert.equal(card.priceFrom, false);

  const allOut = summarizeVariants(26900, true, [{ price_cents: null, stock_quantity: 0, is_active: true }]);
  const out = describeProductCard({ ...withVariants, variant_summary: allOut }, NO_PAYMENT_TERMS);
  assert.equal(out.availability.label, "Esgotado");
  assert.equal(out.cta.kind, "unavailable");
});

test("variação com preços diferentes: 'A partir de' o menor, sem De/Por nem Pix", () => {
  const summary = summarizeVariants(48900, true, [
    { price_cents: null, stock_quantity: 5, is_active: true },
    { price_cents: 51900, stock_quantity: 5, is_active: true },
    { price_cents: 39900, stock_quantity: 0, is_active: false },
  ]);
  assert.deepEqual(summary, { count: 2, inStockCount: 2, minPriceCents: 48900, maxPriceCents: 51900 });
  const card = describeProductCard(
    { ...base, price_cents: 48900, compare_at_price_cents: 62900, variant_option_names: ["Switch"], variant_summary: summary },
    TERMS,
  );
  assert.equal(card.priceFrom, true);
  assert.equal(card.priceCents, 48900);
  assert.equal(card.compareAtCents, null);
  assert.equal(card.pixLine, null);
  assert.equal(card.installmentsLine, "ou 10x de R$ 48,90 sem juros");
  assert.match(card.accessiblePrice, /^A partir de/);
  assert.equal(card.availability.label, "Escolha switch");
});

test("variação sem controle de estoque conta todas as ativas; sem ativas → null", () => {
  assert.equal(summarizeVariants(100, false, [{ price_cents: null, stock_quantity: 0, is_active: true }])!.inStockCount, 1);
  assert.equal(summarizeVariants(100, true, [{ price_cents: null, stock_quantity: 9, is_active: false }]), null);
});

test("foto do hover: só a segunda foto diferente da primeira", () => {
  assert.equal(describeProductCard(base, NO_PAYMENT_TERMS).hoverImage, null);
  assert.equal(describeProductCard({ ...base, image_urls: ["/a.jpg", "/b.jpg"] }, NO_PAYMENT_TERMS).hoverImage, "/b.jpg");
  assert.equal(describeProductCard({ ...base, image_urls: ["/a.jpg", "/a.jpg"] }, NO_PAYMENT_TERMS).hoverImage, null);
});

test("demonstração nunca vai ao carrinho", () => {
  assert.equal(describeProductCard(base, NO_PAYMENT_TERMS, { isDemo: true }).cta.kind, "demo");
});

test("variações todas com o mesmo preço, diferente do base: mostra o preço delas, sem De/Por falso", () => {
  const summary = summarizeVariants(26900, true, [
    { price_cents: 29900, stock_quantity: 3, is_active: true },
    { price_cents: 29900, stock_quantity: 3, is_active: true },
  ]);
  const card = describeProductCard(
    { ...base, price_cents: 26900, compare_at_price_cents: 29900, variant_option_names: ["Cor"], variant_summary: summary },
    NO_PAYMENT_TERMS,
  );
  assert.equal(card.priceFrom, false);
  assert.equal(card.priceCents, 29900);
  assert.equal(card.discountPercent, null);
  assert.equal(card.compareAtCents, null);
  assert.ok(!card.badges.some((b) => b.label.startsWith("-")));
});

test("variações com o preço base: De/Por do produto continua valendo", () => {
  const summary = summarizeVariants(26900, true, [{ price_cents: null, stock_quantity: 3, is_active: true }]);
  const card = describeProductCard(
    { ...base, compare_at_price_cents: 34900, variant_option_names: ["Cor"], variant_summary: summary },
    NO_PAYMENT_TERMS,
  );
  assert.equal(card.discountPercent, 22);
});
