import assert from "node:assert/strict";
import test from "node:test";
import { isValidCnpj, isValidCpfOrCnpj, validateCheckoutField } from "../../src/lib/commerce/checkout-form.ts";
import { parseStoreSettingsPatch } from "../../src/lib/commerce/store-settings.ts";
import { parseProductCreate } from "../../src/lib/admin/product-input.ts";
import {
  buildAbandonedCartEmail,
  buildBackInStockEmail,
  buildCustomerOtpEmail,
  buildOwnerNewSaleEmail,
  buildOwnerRefundDueEmail,
  buildPixReminderEmail,
  buildReviewInviteEmail,
} from "../../src/lib/store/order-emails.ts";
import { productJsonLd } from "../../src/lib/store/seo.ts";

test("validação real de CNPJ aceita válido e rejeita dígitos inválidos", () => {
  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("11.222.333/0001-82"), false);
  assert.equal(isValidCnpj("00.000.000/0000-00"), false);
  assert.equal(isValidCpfOrCnpj("11222333000181"), true);

  assert.equal(
    validateCheckoutField(
      "document",
      { name: "Empresa Teste", email: "a@b.com", document: "11.222.333/0001-81", documentType: "CNPJ", phone: "11999999999" },
      { hasPhysical: false },
    ),
    null,
  );
  assert.match(
    validateCheckoutField(
      "document",
      { name: "Empresa Teste", email: "a@b.com", document: "11.222.333/0001-99", documentType: "CNPJ", phone: "11999999999" },
      { hasPhysical: false },
    ) ?? "",
    /CNPJ não é válido/i,
  );
});

test("store_settings V3 valida desconto PIX, e-mail de alertas, pixels e banner mobile", () => {
  const ok = parseStoreSettingsPatch({
    pix_discount_percent: 5,
    store_alert_email: "alertas@smkon.com.br",
    meta_pixel_id: "123456789012345",
    ga4_measurement_id: "G-ABC1234567",
    google_ads_id: "AW-123456789",
    tiktok_pixel_id: "C1234567890",
    hero_banners: [
      {
        title: "Oferta",
        cta_text: "Ver",
        cta_href: "/loja/produtos",
        image_url: "/brand/hero-luxury-gold.jpg",
        mobile_image_url: "https://cdn.smkon.com.br/hero-mobile.webp",
      },
    ],
  });
  assert.equal(ok.ok, true);

  const bad = parseStoreSettingsPatch({ pix_discount_percent: 45, ga4_measurement_id: "INVALID" });
  assert.equal(bad.ok, false);
});

test("product-input V3 valida brand, gtin_ean, ncm, cost_cents e video_url", () => {
  const ok = parseProductCreate({
    name: "Mouse Gamer Pro",
    fulfillment_mode: "internal_physical",
    price_cents: 19900,
    brand: "SMKON",
    gtin_ean: "7891234567890",
    ncm: "84716053",
    cost_cents: 9500,
    video_url: "https://cdn.smkon.com.br/demo.mp4",
  });
  assert.equal(ok.ok, true);

  const bad = parseProductCreate({
    name: "Mouse Gamer Pro",
    fulfillment_mode: "internal_physical",
    price_cents: 19900,
    ncm: "123",
    video_url: "javascript:alert(1)",
  });
  assert.equal(bad.ok, false);
});

test("productJsonLd inclui brand e gtin quando cadastrados", () => {
  const ld = productJsonLd(
    "https://smkon.com.br",
    {
      id: "p1",
      name: "Teclado Mecânico",
      slug: "teclado-mecanico",
      sku: "TEC-01",
      brand: "SMKON",
      gtin_ean: "7891234567890",
      short_description: "Teclado ABNT2",
      description: null,
      category: "Periféricos",
      price_cents: 29900,
      compare_at_price_cents: null,
      currency: "BRL",
      image_urls: ["https://cdn.smkon.com.br/teclado.webp"],
      fulfillment_mode: "internal_physical",
      track_inventory: true,
      stock_quantity: 5,
      variant_option_names: [],
    },
    { storeName: "SMKON" },
  );
  assert.ok(ld);
  assert.deepEqual((ld as Record<string, unknown>).brand, { "@type": "Brand", name: "SMKON" });
  assert.equal((ld as Record<string, unknown>).gtin, "7891234567890");
});

test("templates de e-mail operacionais e de retenção escapam HTML e geram assunto válido", () => {
  const sale = buildOwnerNewSaleEmail({
    storeName: "SMKON",
    orderCode: "SMK-A1B2C3D4",
    customerName: "João <script>",
    customerEmail: "joao@example.com",
    totalCents: 15000,
    paymentMethod: "pix",
    hasPhysical: true,
    hasDigital: false,
    siteUrl: "https://smkon.com.br",
  });
  assert.match(sale.subject, /SMK-A1B2C3D4/);
  assert.doesNotMatch(sale.html, /<script>/);

  const refund = buildOwnerRefundDueEmail({
    storeName: "SMKON",
    orderCode: "SMK-A1B2C3D4",
    amountCents: 15000,
    externalPaymentId: "998877",
    siteUrl: "https://smkon.com.br",
  });
  assert.match(refund.subject, /Estorno/i);

  const pix = buildPixReminderEmail({
    storeName: "SMKON",
    orderCode: "SMK-A1B2C3D4",
    customerName: "Ana",
    totalCents: 5000,
    siteUrl: "https://smkon.com.br",
  });
  assert.match(pix.html, /SMK-A1B2C3D4/);

  const cart = buildAbandonedCartEmail({
    storeName: "SMKON",
    customerName: "Ana",
    subtotalCents: 12000,
    items: [{ name: "Teclado", quantity: 1 }],
    siteUrl: "https://smkon.com.br",
  });
  assert.match(cart.html, /Teclado/);

  const review = buildReviewInviteEmail({
    storeName: "SMKON",
    orderCode: "SMK-A1B2C3D4",
    customerName: "Ana",
    siteUrl: "https://smkon.com.br",
  });
  assert.match(review.html, /Avaliar/);

  const stock = buildBackInStockEmail({
    storeName: "SMKON",
    productName: "Headset Pro",
    productSlug: "headset-pro",
    priceCents: 24900,
    siteUrl: "https://smkon.com.br",
  });
  assert.match(stock.html, /headset-pro/);

  const otp = buildCustomerOtpEmail({ storeName: "SMKON", code: "482910" });
  assert.match(otp.html, /482910/);
});
