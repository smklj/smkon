import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canQuickAdd,
  cartTotals,
  couponDiscountCents,
  couponMissingCents,
  describeCartChange,
  freeShippingProgress,
  lineLimitKind,
  lineMaxQuantity,
  parseCartCheckBody,
  resolveOrderCoupon,
  physicalSignature,
  rankCrossSell,
  reconcileCart,
  shippingStillValid,
} from "../../src/lib/commerce/cart.ts";
import { buildCartLine, setCartLineQuantity } from "../../src/lib/commerce/cart-lines.ts";
import { FREE_SHIPPING_SERVICE_ID } from "../../src/lib/commerce/shipping.ts";
import type { ProductVariant } from "../../src/lib/commerce/variants.ts";
import type { CartItem, StoreProduct } from "../../src/lib/store/types.ts";

function product(extra: Partial<StoreProduct> = {}): StoreProduct {
  return {
    id: "p1",
    organization_id: "o1",
    name: "Mouse",
    slug: "mouse",
    sku: null,
    short_description: null,
    description: null,
    category: "Periféricos",
    subcategory: null,
    price_cents: 10000,
    compare_at_price_cents: null,
    currency: "BRL",
    image_urls: ["/m.jpg"],
    fulfillment_mode: "internal_physical",
    is_published_in_store: true,
    is_featured: false,
    is_bestseller: false,
    is_new_arrival: false,
    stock_quantity: 10,
    track_inventory: true,
    weight_grams: 200,
    height_cm: 4,
    width_cm: 10,
    length_cm: 12,
    affiliate_url: null,
    source: "smkon_store",
    digital_delivery_type: null,
    digital_benefits: [],
    digital_instructions: null,
    score: null,
    updated_at: "2026-12-01T00:00:00Z",
    variant_option_names: [],
    ...extra,
  };
}

function line(p: StoreProduct, qty: number, variant: ProductVariant | null = null): CartItem {
  const res = buildCartLine(p, variant, qty);
  assert.ok(res.ok);
  return res.item;
}

const vG: ProductVariant = {
  id: "vG", option_values: ["G"], sku: null, price_cents: 12000, compare_at_price_cents: null,
  stock_quantity: 3, image_url: null, position: 0, is_active: true,
};

// --- teto de quantidade -----------------------------------------------------------------------

test("sacola: teto da linha é o estoque real até o limite de 10 por pedido (igual à PDP); digital 1", () => {
  assert.equal(lineMaxQuantity({ fulfillmentMode: "internal_physical", trackInventory: true, maxStock: 3 }), 3);
  assert.equal(lineLimitKind({ fulfillmentMode: "internal_physical", trackInventory: true, maxStock: 3 }), "stock");
  assert.equal(lineMaxQuantity({ fulfillmentMode: "internal_physical", trackInventory: true, maxStock: 500 }), 10);
  assert.equal(lineLimitKind({ fulfillmentMode: "internal_physical", trackInventory: true, maxStock: 500 }), "per_order");
  assert.equal(lineLimitKind({ fulfillmentMode: "internal_physical", trackInventory: false, maxStock: 0 }), "per_order");
  assert.equal(lineMaxQuantity({ fulfillmentMode: "internal_physical", trackInventory: true, maxStock: -2 }), 0);
  assert.equal(lineMaxQuantity({ fulfillmentMode: "internal_digital", trackInventory: false, maxStock: 0 }), 1);
  assert.equal(lineMaxQuantity({ fulfillmentMode: "internal_physical", trackInventory: false, maxStock: 0 }), 10);
});

test("sacola: o + não passa do estoque nem do limite sem controle", () => {
  const tracked = [line(product({ stock_quantity: 2 }), 1)];
  assert.equal(setCartLineQuantity(tracked, "p1", 5)[0].quantity, 2);
  const untracked = [line(product({ track_inventory: false, stock_quantity: 0 }), 1)];
  assert.equal(setCartLineQuantity(untracked, "p1", 40)[0].quantity, 10);
  assert.equal(setCartLineQuantity(untracked, "p1", 0).length, 0, "zero remove a linha");
});

// --- conferência com o catálogo ---------------------------------------------------------------

test("conferência: produto que saiu da loja é removido e avisado", () => {
  const res = reconcileCart([line(product(), 2)], []);
  assert.equal(res.items.length, 0);
  assert.deepEqual(res.changes, [{ kind: "removed", lineKey: "p1", name: "Mouse", reason: "unavailable" }]);
  assert.match(describeCartChange(res.changes[0]), /Mouse saiu da loja e foi retirado da sacola/);
});

test("conferência: esgotado sai; estoque menor reduz a quantidade", () => {
  const item = line(product(), 5);
  const out = reconcileCart([item], [product({ stock_quantity: 0 })]);
  assert.equal(out.items.length, 0);
  assert.equal(out.changes[0].kind === "removed" && out.changes[0].reason, "out_of_stock");

  const low = reconcileCart([item], [product({ stock_quantity: 2 })]);
  assert.equal(low.items[0].quantity, 2);
  assert.equal(low.items[0].maxStock, 2, "o teto passa a ser o estoque de agora");
  assert.deepEqual(low.changes, [{ kind: "quantity_reduced", lineKey: "p1", name: "Mouse", from: 5, to: 2, limit: "stock" }]);
  assert.match(describeCartChange(low.changes[0]), /restam 2 unidades/);
});

test("conferência: preço novo do banco substitui o salvo e é avisado", () => {
  const res = reconcileCart([line(product(), 1)], [product({ price_cents: 11990 })]);
  assert.equal(res.items[0].priceCents, 11990);
  assert.equal(res.changes[0].kind, "price_changed");
  assert.match(describeCartChange(res.changes[0]), /de R\$\s?100,00 para R\$\s?119,90/);
});

test("conferência: sem mudança não gera aviso", () => {
  const p = product();
  const res = reconcileCart([line(p, 2)], [p]);
  assert.equal(res.items[0].quantity, 2);
  assert.deepEqual(res.changes, []);
});

test("conferência: variação desativada ou sumida sai; variação ok usa preço e estoque dela", () => {
  const p = product({ variant_option_names: ["Tamanho"], variants: [vG] });
  const item = line(p, 2, vG);
  assert.equal(reconcileCart([item], [{ ...p, variants: [] }]).changes[0].kind, "removed");
  const res = reconcileCart([item], [{ ...p, variants: [{ ...vG, price_cents: 13000, stock_quantity: 1 }] }]);
  assert.equal(res.items[0].priceCents, 13000);
  assert.equal(res.items[0].quantity, 1);
  assert.deepEqual(res.changes.map((c) => c.kind), ["quantity_reduced", "price_changed"]);
});

test("conferência: produto que virou afiliado sai da sacola", () => {
  const res = reconcileCart([line(product(), 1)], [product({ fulfillment_mode: "external_affiliate" })]);
  assert.equal(res.items.length, 0);
  assert.equal(res.changes[0].kind === "removed" && res.changes[0].reason, "affiliate");
});

// --- cupom ------------------------------------------------------------------------------------

test("cupom: percentual e fixo sobre o subtotal, nunca acima dele", () => {
  assert.equal(couponDiscountCents({ discountType: "percentage", discountValue: 10 }, 25990), 2599);
  assert.equal(couponDiscountCents({ discountType: "fixed", discountValue: 5000 }, 3000), 3000);
  assert.equal(couponDiscountCents({ discountType: "fixed", discountValue: 5000 }, 0), 0);
  assert.equal(couponDiscountCents({ discountType: "percentage", discountValue: 150 }, 1000), 1000);
});

test("cupom: abaixo do mínimo não desconta e diz quanto falta", () => {
  const rule = { discountType: "fixed" as const, discountValue: 2000, minOrderCents: 15000 };
  assert.equal(couponDiscountCents(rule, 14999), 0);
  assert.equal(couponMissingCents(rule, 14999), 1);
  assert.equal(couponDiscountCents(rule, 15000), 2000);
  assert.equal(couponMissingCents(rule, 15000), 0);
  assert.equal(couponMissingCents({ discountType: "fixed", discountValue: 1 }, 0), 0, "cupom salvo antes do L3 sem mínimo");
});

// --- totais e frete ---------------------------------------------------------------------------

test("totais: frete só com item físico; cupom inativo não desconta", () => {
  const phys = line(product(), 2);
  const dig = line(product({ id: "d1", fulfillment_mode: "internal_digital", track_inventory: false }), 1);
  const t = cartTotals([phys, dig], { discountType: "percentage", discountValue: 10, minOrderCents: 50000 }, { priceCents: 2500 });
  assert.equal(t.subtotalCents, 30000);
  assert.equal(t.discountCents, 0);
  assert.equal(t.couponMissingCents, 20000);
  assert.equal(t.shippingCents, 2500);
  assert.equal(t.totalCents, 32500);
  assert.equal(t.itemCount, 3);
  assert.ok(t.hasPhysical && t.hasDigital);

  const onlyDigital = cartTotals([dig], null, { priceCents: 2500 });
  assert.equal(onlyDigital.shippingCents, 0, "frete escolhido não entra sem item físico");
});

test("frete grátis: barra só com mínimo configurado e item físico", () => {
  assert.equal(freeShippingProgress(10000, null, true), null);
  assert.equal(freeShippingProgress(10000, 0, true), null);
  assert.equal(freeShippingProgress(10000, 24900, false), null);
  assert.deepEqual(freeShippingProgress(10000, 24900, true), { reached: false, remainingCents: 14900, percent: 40 });
  assert.deepEqual(freeShippingProgress(24899, 24900, true), { reached: false, remainingCents: 1, percent: 99 });
  assert.deepEqual(freeShippingProgress(30000, 24900, true), { reached: true, remainingCents: 0, percent: 100 });
});

test("frete escolhido: vale só para o pacote cotado; grátis cai abaixo do mínimo", () => {
  const items = [line(product(), 2)];
  const sig = physicalSignature(items);
  const pac = { serviceId: "pac" };
  assert.equal(shippingStillValid(null, null, items, 20000, 24900), true);
  assert.equal(shippingStillValid(pac, sig, items, 20000, 24900), true);
  assert.equal(shippingStillValid(pac, null, items, 20000, 24900), false, "cotação sem pacote (versão antiga) não vale");
  const more = setCartLineQuantity(items, "p1", 3);
  assert.equal(shippingStillValid(pac, sig, more, 30000, 24900), false, "quantidade mudou, cotação velha");
  const free = { serviceId: FREE_SHIPPING_SERVICE_ID };
  assert.equal(shippingStillValid(free, sig, items, 24900, 24900), true);
  assert.equal(shippingStillValid(free, sig, items, 24899, 24900), false);
  assert.equal(shippingStillValid(free, sig, items, 99999, null), false);
});

test("assinatura do pacote ignora itens digitais e a ordem das linhas", () => {
  const a = line(product(), 1);
  const b = line(product({ id: "p2" }), 2);
  const d = line(product({ id: "d1", fulfillment_mode: "internal_digital", track_inventory: false }), 1);
  assert.equal(physicalSignature([a, b, d]), physicalSignature([b, a]));
  assert.notEqual(physicalSignature([a]), physicalSignature([a, b]));
});

// --- sugestões --------------------------------------------------------------------------------

test("sugestões: sem itens da sacola, afiliado ou esgotado; mesma categoria primeiro", () => {
  const cart = [product({ id: "c1", category: "Periféricos", subcategory: "Mouse" })];
  const candidates = [
    product({ id: "c1" }),
    product({ id: "aff", fulfillment_mode: "external_affiliate" }),
    product({ id: "out", stock_quantity: 0 }),
    product({ id: "other", category: "Cursos", updated_at: "2026-12-10T00:00:00Z" }),
    product({ id: "same", category: "Periféricos", updated_at: "2026-11-01T00:00:00Z" }),
    product({ id: "sub", category: "Periféricos", subcategory: "Mouse", updated_at: "2026-10-01T00:00:00Z" }),
    product({ id: "var-out", variant_option_names: ["Cor"], variant_summary: { count: 2, inStockCount: 0, minPriceCents: 1, maxPriceCents: 1 } }),
  ];
  assert.deepEqual(rankCrossSell(candidates, cart, 3).map((p) => p.id), ["sub", "same", "other"]);
  assert.deepEqual(rankCrossSell(candidates, cart, 0), []);
});

test("sugestões: adicionar direto só sem variação e com estoque", () => {
  assert.equal(canQuickAdd(product()), true);
  assert.equal(canQuickAdd(product({ stock_quantity: 0 })), false);
  assert.equal(canQuickAdd(product({ variant_option_names: ["Cor"] })), false);
});

// --- corpo da conferência ---------------------------------------------------------------------

test("corpo da conferência: 1 a 30 linhas com ids limpos", () => {
  assert.deepEqual(parseCartCheckBody({ items: [{ productId: "p1" }, { productId: "p2", variantId: "v1" }] }), [
    { productId: "p1", variantId: null },
    { productId: "p2", variantId: "v1" },
  ]);
  assert.equal(parseCartCheckBody({ items: [] }), null);
  assert.equal(parseCartCheckBody(null), null);
  assert.equal(parseCartCheckBody({ items: Array.from({ length: 31 }, () => ({ productId: "p" })) }), null);
  assert.equal(parseCartCheckBody({ items: [{ productId: "p1,id.eq.x" }] }), null);
  assert.equal(parseCartCheckBody({ items: [{ productId: "p1", variantId: "v 1" }] }), null);
});

test("conferência: linha que entrou depois do envio fica como está (não 'saiu da loja')", () => {
  const a = line(product(), 1);
  const b = line(product({ id: "p2", name: "Teclado" }), 1);
  // Enviado só A; B foi adicionado enquanto a conferência ia e não está na resposta.
  const res = reconcileCart([a, b], [product()], new Set(["p1"]));
  assert.deepEqual(res.items.map((i) => i.productId), ["p1", "p2"]);
  assert.deepEqual(res.changes, []);
  // Sem o conjunto (comportamento antigo) B seria removido por engano.
  assert.equal(reconcileCart([a, b], [product()]).changes[0].kind, "removed");
});

test("conferência: sacola antiga acima do limite por pedido avisa o limite, não falta de estoque", () => {
  const old: CartItem = { ...line(product({ track_inventory: false, stock_quantity: 0 }), 1), quantity: 25 };
  const res = reconcileCart([old], [product({ track_inventory: false, stock_quantity: 0 })]);
  assert.equal(res.items[0].quantity, 10);
  assert.equal(res.changes[0].kind === "quantity_reduced" && res.changes[0].limit, "per_order");
  const msg = describeCartChange(res.changes[0]);
  assert.match(msg, /limite é de 10 unidades por pedido/);
  assert.doesNotMatch(msg, /restam/);
});

test("cupom no pedido: sem cupom passa, válido desconta, inválido recusa com 409", () => {
  assert.deepEqual(resolveOrderCoupon(undefined, null), { ok: true, code: null, discountCents: 0 });
  assert.deepEqual(resolveOrderCoupon("  ", null), { ok: true, code: null, discountCents: 0 });
  assert.deepEqual(
    resolveOrderCoupon("off10", { valid: true, coupon: { code: "OFF10", discountAmountCents: 1500 } }),
    { ok: true, code: "OFF10", discountCents: 1500 },
  );
  const bad = resolveOrderCoupon("off10", { valid: false, reason: "Este cupom já expirou." });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.status, 409);
  assert.equal(bad.code, "coupon_invalid");
  assert.equal(bad.error, "Este cupom já expirou. Remova o cupom OFF10 para continuar.");
  const noCheck = resolveOrderCoupon("x10", null);
  assert.equal(noCheck.ok, false, "cupom enviado sem conferência não vira desconto");
});
