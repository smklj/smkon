import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCartLine,
  cartLineKey,
  mergeCartLine,
  parseStoredCart,
  setCartLineQuantity,
} from "../../src/lib/commerce/cart-lines.ts";
import type { ProductVariant } from "../../src/lib/commerce/variants.ts";
import type { StoreProduct } from "../../src/lib/store/types.ts";

function product(extra: Partial<StoreProduct> = {}): StoreProduct {
  return {
    id: "p1",
    organization_id: "o1",
    name: "Camiseta",
    slug: "camiseta",
    sku: "CAM",
    short_description: null,
    description: null,
    category: "Moda",
    subcategory: null,
    price_cents: 8000,
    compare_at_price_cents: null,
    currency: "BRL",
    image_urls: ["/cam.jpg"],
    fulfillment_mode: "internal_physical",
    is_published_in_store: true,
    is_featured: false,
    is_bestseller: false,
    is_new_arrival: false,
    stock_quantity: 4,
    track_inventory: true,
    weight_grams: 300,
    height_cm: 3,
    width_cm: 20,
    length_cm: 30,
    affiliate_url: null,
    source: "smkon_store",
    digital_delivery_type: null,
    digital_benefits: [],
    digital_instructions: null,
    score: null,
    updated_at: "2026-12-06T00:00:00Z",
    variant_option_names: [],
    ...extra,
  };
}

const vG: ProductVariant = {
  id: "vG", option_values: ["Preto", "G"], sku: "CAM-G", price_cents: 8500, compare_at_price_cents: null,
  stock_quantity: 2, image_url: "/cam-g.jpg", position: 1, is_active: true,
};
const vP: ProductVariant = { ...vG, id: "vP", option_values: ["Preto", "P"], price_cents: null, stock_quantity: 0, image_url: null };
const withVariants = product({ variant_option_names: ["Cor", "Tamanho"], variants: [vG, vP], stock_quantity: 2 });

test("carrinho: chave separa variações do mesmo produto e mantém a chave antiga sem variação", () => {
  assert.equal(cartLineKey({ productId: "p1" }), "p1");
  assert.equal(cartLineKey({ productId: "p1", variantId: null }), "p1");
  assert.notEqual(cartLineKey({ productId: "p1", variantId: "vG" }), cartLineKey({ productId: "p1", variantId: "vP" }));
});

test("carrinho: produto com variação exige a variação escolhida", () => {
  assert.deepEqual(buildCartLine(withVariants, null, 1), { ok: false, reason: "variant_required" });
  assert.deepEqual(buildCartLine(product(), vG, 1), { ok: false, reason: "variant_mismatch" });
  assert.deepEqual(buildCartLine(withVariants, { ...vG, id: "outro" }, 1), { ok: false, reason: "variant_mismatch" });
  assert.deepEqual(buildCartLine(withVariants, vP, 1), { ok: false, reason: "out_of_stock" });
  assert.deepEqual(buildCartLine(product({ fulfillment_mode: "external_affiliate" }), null, 1), { ok: false, reason: "affiliate" });
});

test("carrinho: linha da variação leva preço, foto, rótulo e estoque dela", () => {
  const res = buildCartLine(withVariants, vG, 5);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.item.priceCents, 8500);
  assert.equal(res.item.imageUrl, "/cam-g.jpg");
  assert.equal(res.item.variantLabel, "Cor: Preto · Tamanho: G");
  assert.equal(res.item.maxStock, 2);
  assert.equal(res.item.quantity, 2, "quantidade limitada ao estoque da variação");
});

test("carrinho: soma na mesma linha sem passar do estoque; variação diferente vira outra linha", () => {
  const first = buildCartLine(withVariants, vG, 1);
  assert.ok(first.ok);
  if (!first.ok) return;
  let items = mergeCartLine([], first.item);
  items = mergeCartLine(items, first.item);
  items = mergeCartLine(items, first.item);
  assert.equal(items.length, 1);
  assert.equal(items[0].quantity, 2);
  const simple = buildCartLine(product({ id: "p2" }), null, 1);
  assert.ok(simple.ok);
  if (!simple.ok) return;
  items = mergeCartLine(items, simple.item);
  assert.equal(items.length, 2);
  items = setCartLineQuantity(items, cartLineKey(first.item), 9);
  assert.equal(items[0].quantity, 2);
  items = setCartLineQuantity(items, cartLineKey(first.item), 0);
  assert.deepEqual(items.map((i) => i.productId), ["p2"]);
});

test("carrinho: digital fica em 1 unidade; sem controle de estoque não limita", () => {
  const digital = buildCartLine(product({ fulfillment_mode: "internal_digital", track_inventory: false, stock_quantity: 0 }), null, 3);
  assert.ok(digital.ok && digital.item.quantity === 1);
  const untracked = buildCartLine(product({ track_inventory: false, stock_quantity: 0 }), null, 3);
  assert.ok(untracked.ok && untracked.item.quantity === 3);
});

test("carrinho: armazenamento corrompido não quebra a loja", () => {
  assert.deepEqual(parseStoredCart(null), []);
  assert.deepEqual(parseStoredCart({}), []);
  const kept = parseStoredCart([{ productId: "p1", quantity: 1, priceCents: 100 }, { productId: 3 }, null, { productId: "x", quantity: 0, priceCents: 1 }]);
  assert.equal(kept.length, 1);
});
