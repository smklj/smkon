import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveVerifiedShippingPackage, type ShippingCatalogProduct, type ShippingCatalogVariant } from "../../src/lib/commerce/shipping.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("Frete server-side usa exclusivamente preço, peso e dimensões do banco (ignora adulteração do cliente)", () => {
  const products = new Map<string, ShippingCatalogProduct>([
    [
      "prod-1",
      {
        id: "prod-1",
        fulfillment_mode: "internal_physical",
        price_cents: 12000,
        weight_grams: 1500,
        width_cm: 20,
        height_cm: 10,
        length_cm: 30,
      },
    ],
    [
      "prod-digital",
      {
        id: "prod-digital",
        fulfillment_mode: "internal_digital",
        price_cents: 5000,
        weight_grams: null,
        width_cm: null,
        height_cm: null,
        length_cm: null,
      },
    ],
  ]);

  const variants = new Map<string, ShippingCatalogVariant>([
    ["var-1", { id: "var-1", product_id: "prod-1", price_cents: 15000, is_active: true }],
    ["var-inactive", { id: "var-inactive", product_id: "prod-1", price_cents: 9000, is_active: false }],
  ]);

  const ok = resolveVerifiedShippingPackage(
    [
      { productId: "prod-1", variantId: "var-1", quantity: 2 },
      { productId: "prod-digital", quantity: 1 },
    ],
    products,
    variants,
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.subtotalCents, 35000);
    assert.equal(ok.value.hasPhysical, true);
    assert.equal(ok.value.physicalItems.length, 1);
    assert.equal(ok.value.physicalItems[0].weight, 1.5);
    assert.equal(ok.value.physicalItems[0].insurance_value, 150);
  }

  const badVariant = resolveVerifiedShippingPackage(
    [{ productId: "prod-1", variantId: "var-inactive", quantity: 1 }],
    products,
    variants,
  );
  assert.equal(badVariant.ok, false);
  if (!badVariant.ok) assert.equal(badVariant.code, "variant_unavailable");

  const missingProduct = resolveVerifiedShippingPackage(
    [{ productId: "inexistente", quantity: 1 }],
    products,
    variants,
  );
  assert.equal(missingProduct.ok, false);
  if (!missingProduct.ok) assert.equal(missingProduct.code, "item_not_found");
});

test("Invariantes P0: checkout e webhook sem fallbacks não atômicos e order status protegido", () => {
  const checkout = readFileSync(join(ROOT, "src/app/api/store/checkout/route.ts"), "utf8");
  assert.doesNotMatch(checkout, /\.from\("store_orders"\)\s*\.\s*insert\(/, "checkout não pode inserir store_orders fora da RPC atômica");
  assert.doesNotMatch(checkout, /\.from\("store_order_items"\)\s*\.\s*insert\(/, "checkout não pode inserir store_order_items fora da RPC atômica");

  const webhook = readFileSync(join(ROOT, "src/app/api/webhooks/mercadopago/route.ts"), "utf8");
  assert.doesNotMatch(webhook, /payment_status:\s*"approved"/, "webhook não pode marcar pagamento aprovado fora de store_confirm_payment");
  assert.match(webhook, /webhook_not_configured/, "webhook deve falhar fechado (503) sem MERCADO_PAGO_WEBHOOK_SECRET");

  const orderLookup = readFileSync(join(ROOT, "src/app/api/store/orders/[code]/route.ts"), "utf8");
  const authIdx = orderLookup.indexOf("hasValidOrderAccessCookie");
  const modeIdx = orderLookup.indexOf('mode === "status"');
  assert.ok(authIdx > 0 && modeIdx > authIdx, "polling ?mode=status deve exigir validação de acesso antes de responder");
});
