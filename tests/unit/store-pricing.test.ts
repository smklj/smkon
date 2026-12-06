import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_PAYMENT_TERMS,
  compareAtDiscountPercent,
  describePaymentOffer,
  formatBRL,
  interestFreeOffer,
  normalizePaymentTerms,
  pixPriceCents,
  splitBRL,
  type PaymentTerms,
} from "../../src/lib/commerce/pricing.ts";

const NBSP = " ";
const terms = (patch: Partial<PaymentTerms>): PaymentTerms => ({ ...NO_PAYMENT_TERMS, ...patch });

test("pricing: formata BRL e separa reais/centavos", () => {
  assert.equal(formatBRL(123456), `R$${NBSP}1.234,56`);
  assert.equal(formatBRL(0), `R$${NBSP}0,00`);
  assert.equal(formatBRL(-50), `R$${NBSP}0,00`, "valor negativo nunca aparece");
  assert.equal(formatBRL(Number.NaN), `R$${NBSP}0,00`);
  assert.deepEqual(splitBRL(48990), { main: "R$ 489", frac: ",90" });
  assert.deepEqual(splitBRL(100000005), { main: "R$ 1.000.000", frac: ",05" });
});

test("pricing: sem configuração, nada de sem juros nem de desconto Pix", () => {
  const offer = describePaymentOffer(48990, NO_PAYMENT_TERMS);
  assert.equal(offer.installments, null);
  assert.equal(offer.pix, null);
  assert.doesNotMatch(offer.cardLine, /sem juros/);
  assert.doesNotMatch(offer.cardLine, /\d+x/);
});

test("pricing: normaliza configuração e descarta valor fora da faixa", () => {
  assert.deepEqual(normalizePaymentTerms(null), NO_PAYMENT_TERMS);
  assert.deepEqual(
    normalizePaymentTerms({ maxInterestFreeInstallments: "6", minInstallmentCents: 1000, pixDiscountPercent: 5 }),
    { maxInterestFreeInstallments: 6, minInstallmentCents: 1000, pixDiscountPercent: 5 },
  );
  const bad = normalizePaymentTerms({ maxInterestFreeInstallments: 1, minInstallmentCents: 50, pixDiscountPercent: 45 });
  assert.equal(bad.maxInterestFreeInstallments, null, "1 parcela não é parcelamento");
  assert.equal(bad.minInstallmentCents, 500, "mínimo inválido volta ao padrão");
  assert.equal(bad.pixDiscountPercent, null, "desconto acima de 30% é tratado como erro de cadastro");
  assert.equal(normalizePaymentTerms({ maxInterestFreeInstallments: 6.5 }).maxInterestFreeInstallments, null);
  assert.equal(normalizePaymentTerms({ maxInterestFreeInstallments: 25 }).maxInterestFreeInstallments, null);
  assert.equal(normalizePaymentTerms({ pixDiscountPercent: 0 }).pixDiscountPercent, null);
});

test("pricing: parcelamento sem juros respeita o teto e o mínimo por parcela", () => {
  const t = terms({ maxInterestFreeInstallments: 6, minInstallmentCents: 1000 });
  assert.deepEqual(interestFreeOffer(60000, t), { count: 6, installmentCents: 10000 });
  // R$ 35,00 com mínimo de R$ 10,00 → 3x
  assert.deepEqual(interestFreeOffer(3500, t), { count: 3, installmentCents: 1167 });
  // R$ 15,00 não cabe em 2x de R$ 10 → sem oferta
  assert.equal(interestFreeOffer(1500, t), null);
  // Parcela arredonda para cima: nunca anuncia parcela menor que a cobrada
  const odd = interestFreeOffer(10001, terms({ maxInterestFreeInstallments: 3, minInstallmentCents: 100 }));
  assert.deepEqual(odd, { count: 3, installmentCents: 3334 });
  assert.ok(odd!.count * odd!.installmentCents >= 10001);
  const line = describePaymentOffer(60000, t).cardLine;
  assert.equal(line, `ou 6x de R$${NBSP}100,00 sem juros no cartão`);
});

test("pricing: preço Pix só existe com desconto configurado e arredonda a favor do cliente", () => {
  assert.equal(pixPriceCents(10000, NO_PAYMENT_TERMS), null);
  assert.equal(pixPriceCents(10000, terms({ pixDiscountPercent: 5 })), 9500);
  assert.equal(pixPriceCents(999, terms({ pixDiscountPercent: 5 })), 949);
  assert.equal(pixPriceCents(0, terms({ pixDiscountPercent: 5 })), null);
  assert.deepEqual(describePaymentOffer(10000, terms({ pixDiscountPercent: 10 })).pix, { priceCents: 9000, discountPercent: 10 });
});

test("pricing: percentual De/Por arredonda para baixo e ignora preço igual ou maior", () => {
  assert.equal(compareAtDiscountPercent(62900, 48900), 22);
  assert.equal(compareAtDiscountPercent(10000, 10000), null);
  assert.equal(compareAtDiscountPercent(10000, 12000), null);
  assert.equal(compareAtDiscountPercent(null, 100), null);
  assert.equal(compareAtDiscountPercent(10000, 9950), null, "menos de 1% não vira selo");
});

import {
  FREE_SHIPPING_SERVICE_ID,
  formatDeliveryDays,
  markEstimate,
  remainingForFreeShipping,
  withFreeShipping,
} from "../../src/lib/commerce/shipping.ts";

const quotes = [
  { serviceId: "sedex", serviceName: "SEDEX", carrierName: "Correios", priceCents: 4590, deliveryDays: 3, currency: "BRL" },
  { serviceId: "pac", serviceName: "PAC", carrierName: "Correios", priceCents: 2990, deliveryDays: 7, currency: "BRL" },
];

test("frete: grátis só a partir do mínimo e com o prazo do serviço mais barato", () => {
  assert.equal(withFreeShipping(quotes, 10000, 24900).length, 2);
  assert.equal(withFreeShipping(quotes, 30000, null).length, 2);
  const withFree = withFreeShipping(quotes, 24900, 24900);
  assert.equal(withFree[0].serviceId, FREE_SHIPPING_SERVICE_ID);
  assert.equal(withFree[0].priceCents, 0);
  assert.equal(withFree[0].deliveryDays, 7, "prazo do PAC, não um número inventado");
  assert.equal(withFreeShipping([], 99999, 100).length, 0, "sem cotação não há frete grátis");
});

test("frete: estimativa marcada e quanto falta para o grátis", () => {
  const est = markEstimate(quotes, true);
  assert.ok(est.every((q) => q.isEstimate === true));
  assert.equal(withFreeShipping(est, 30000, 100)[0].isEstimate, true, "frete grátis herda a marcação");
  assert.equal(remainingForFreeShipping(20000, 24900), 4900);
  assert.equal(remainingForFreeShipping(30000, 24900), 0);
  assert.equal(remainingForFreeShipping(30000, null), null);
  assert.equal(formatDeliveryDays(1), "1 dia útil");
  assert.equal(formatDeliveryDays(7), "7 dias úteis");
});
