/**
 * Testes unitários dos itens de preferência Mercado Pago (com cupom + frete sem perda de centavos)
 * e dos templates de e-mail transacional da loja.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildMercadoPagoPreferenceItems } from "../../src/lib/integrations/mercado-pago/client.ts";
import {
  buildOrderCreatedEmail,
  buildOrderShippedEmail,
  buildPaymentApprovedEmail,
} from "../../src/lib/store/order-emails.ts";

function sumPreferenceCents(lines: ReturnType<typeof buildMercadoPagoPreferenceItems>): number {
  return lines.reduce((acc, line) => acc + Math.round(line.unit_price * 100) * line.quantity, 0);
}

test("Mercado Pago Checkout Pro: sem cupom mantém preços originais e soma o frete", () => {
  const lines = buildMercadoPagoPreferenceItems(
    [
      { id: "p1", title: "Teclado", quantity: 2, unit_price: 149.9 },
      { id: "p2", title: "Mouse", quantity: 1, unit_price: 89.5 },
    ],
    { shippingAmountCents: 2490 },
  );

  assert.equal(lines.length, 3);
  assert.equal(sumPreferenceCents(lines), 2 * 14990 + 8950 + 2490);
  assert.ok(lines.every((l) => l.unit_price > 0));
});

test("Mercado Pago Checkout Pro: aplica cupom proporcionalmente com soma exata em centavos", () => {
  const lines = buildMercadoPagoPreferenceItems(
    [
      { id: "p1", title: "Cabo USB-C", quantity: 3, unit_price: 33.33 }, // 9999c
      { id: "p2", title: "Hub USB", quantity: 2, unit_price: 55.55 }, // 11110c
    ],
    { discountAmountCents: 3166, shippingAmountCents: 1890 }, // subtotal 21109c -> itens 17943c + frete 1890c = 19833c
  );

  assert.equal(sumPreferenceCents(lines), 21109 - 3166 + 1890);
  assert.ok(lines.every((l) => l.unit_price > 0));
});

test("Mercado Pago Checkout Pro: cupom de 100% dos itens com frete cobra exatamente o frete", () => {
  const lines = buildMercadoPagoPreferenceItems(
    [{ id: "p1", title: "Mousepad", quantity: 1, unit_price: 50.0 }],
    { discountAmountCents: 5000, shippingAmountCents: 1500 },
  );

  assert.equal(lines.length, 1);
  assert.equal(lines[0].id, "shipping");
  assert.equal(sumPreferenceCents(lines), 1500);
});

test("Mercado Pago Checkout Pro: cupom muito alto sem frete preserva mínimo positivo de 1 centavo", () => {
  const lines = buildMercadoPagoPreferenceItems(
    [
      { id: "p1", title: "Item A", quantity: 1, unit_price: 10.0 },
      { id: "p2", title: "Item B", quantity: 1, unit_price: 10.0 },
    ],
    { discountAmountCents: 5000 },
  );

  assert.equal(sumPreferenceCents(lines), 1);
  assert.ok(lines.every((l) => l.unit_price > 0));
});

test("e-mail de pedido criado escapa HTML e inclui código, total e link do pedido", () => {
  const email = buildOrderCreatedEmail({
    storeName: "SMKON <Oficial>",
    orderCode: "SMK-2026-0001",
    customerName: '<script>Ana</script> Silva',
    totalCents: 18990,
    paymentMethod: "pix",
    items: [{ name: "PDV <Pro>", quantity: 1, subtotalCents: 18990 }],
    siteUrl: "https://smkon.smkonlj.workers.dev/",
  });

  assert.match(email.subject, /SMK-2026-0001/);
  assert.match(email.text, /PIX/);
  assert.match(email.text, /https:\/\/smkon\.smkonlj\.workers\.dev\/loja\/pedido\/SMK-2026-0001/);
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /&lt;script&gt;Ana&lt;\/script&gt;/);
  assert.match(email.html, /PDV &lt;Pro&gt;/);
  assert.match(email.html, /SMKON &lt;Oficial&gt;/);
});

test("e-mail de pagamento aprovado e de pedido enviado montam textos e rastreio corretamente", () => {
  const approved = buildPaymentApprovedEmail({
    storeName: "SMKON Loja Oficial",
    orderCode: "SMK-2026-0002",
    customerName: "Carlos Souza",
    totalCents: 24990,
    hasPhysical: true,
    siteUrl: "https://smkon.smkonlj.workers.dev",
  });
  assert.match(approved.subject, /Pagamento confirmado/);
  assert.match(approved.text, /em preparação/);

  const shipped = buildOrderShippedEmail({
    storeName: "SMKON Loja Oficial",
    orderCode: "SMK-2026-0002",
    customerName: "Carlos Souza",
    trackingCode: "BR123456789XX",
    trackingUrl: "https://melhorrastreio.com.br/rastreio/BR123456789XX",
    siteUrl: "https://smkon.smkonlj.workers.dev",
  });
  assert.match(shipped.subject, /SMK-2026-0002/);
  assert.match(shipped.text, /BR123456789XX/);
  assert.match(shipped.html, /https:\/\/melhorrastreio\.com\.br\/rastreio\/BR123456789XX/);
});
