/**
 * Fonte única de preço da loja: formatação BRL, desconto "De/Por", Pix e parcelamento.
 *
 * Regra de verdade comercial (L0, P0-3/P0-4): a vitrine só anuncia o que o pagamento de fato
 * cobra. Sem configuração explícita da loja, nada de "sem juros" e nada de "desconto no Pix".
 * Módulo puro (sem rede, sem banco, sem alias "@/"), testado em tests/unit/store-pricing.test.ts.
 */

export type PaymentTerms = {
  /**
   * Desconto do Pix em %, ou null. Só pode ser diferente de null quando o checkout aplica o
   * mesmo desconto no valor cobrado (Lei 13.455/2017). Até o L4 o checkout não aplica,
   * então o repositório sempre entrega null aqui.
   */
  pixDiscountPercent: number | null;
  /** Maior número de parcelas sem juros configurado na conta do meio de pagamento, ou null. */
  maxInterestFreeInstallments: number | null;
  /** Valor mínimo de cada parcela, em centavos. */
  minInstallmentCents: number;
};

export const DEFAULT_MIN_INSTALLMENT_CENTS = 500;
export const MAX_INSTALLMENTS = 24;
export const MAX_PIX_DISCOUNT_PERCENT = 30;

/** Termos sem nenhuma promessa: é o padrão quando a loja não configurou nada. */
export const NO_PAYMENT_TERMS: PaymentTerms = Object.freeze({
  pixDiscountPercent: null,
  maxInterestFreeInstallments: null,
  minInstallmentCents: DEFAULT_MIN_INSTALLMENT_CENTS,
});

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normaliza a configuração vinda do banco. Valor fora da faixa vira "não configurado"
 * (nunca é corrigido para um número que a loja não escolheu).
 */
export function normalizePaymentTerms(raw: {
  pixDiscountPercent?: unknown;
  maxInterestFreeInstallments?: unknown;
  minInstallmentCents?: unknown;
} | null | undefined): PaymentTerms {
  if (!raw) return { ...NO_PAYMENT_TERMS };

  const pix = finiteNumber(raw.pixDiscountPercent);
  const pixDiscountPercent = pix !== null && pix > 0 && pix <= MAX_PIX_DISCOUNT_PERCENT ? pix : null;

  const max = finiteNumber(raw.maxInterestFreeInstallments);
  const maxInterestFreeInstallments =
    max !== null && Number.isInteger(max) && max >= 2 && max <= MAX_INSTALLMENTS ? max : null;

  const min = finiteNumber(raw.minInstallmentCents);
  const minInstallmentCents =
    min !== null && Number.isInteger(min) && min >= 100 ? min : DEFAULT_MIN_INSTALLMENT_CENTS;

  return { pixDiscountPercent, maxInterestFreeInstallments, minInstallmentCents };
}

function safeCents(cents: number): number {
  return Number.isFinite(cents) ? Math.max(0, Math.round(cents)) : 0;
}

/** "R$ 1.234,56" (com espaço não separável, como o Intl gera). */
export function formatBRL(cents: number): string {
  return (safeCents(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Separa reais e centavos para tipografia de preço ("R$ 1.234" + ",56"). */
export function splitBRL(cents: number): { main: string; frac: string } {
  const safe = safeCents(cents);
  const whole = Math.floor(safe / 100);
  return { main: `R$ ${whole.toLocaleString("pt-BR")}`, frac: `,${String(safe % 100).padStart(2, "0")}` };
}

/** Percentual do "De/Por" arredondado para baixo (nunca anuncia desconto maior que o real). */
export function compareAtDiscountPercent(compareAtCents: number | null | undefined, priceCents: number): number | null {
  if (compareAtCents === null || compareAtCents === undefined) return null;
  const before = safeCents(compareAtCents);
  const now = safeCents(priceCents);
  if (before <= 0 || now >= before) return null;
  const pct = Math.floor(((before - now) / before) * 100);
  return pct >= 1 ? pct : null;
}

/** Preço no Pix, ou null quando não há desconto configurado. Arredonda a favor do cliente. */
export function pixPriceCents(priceCents: number, terms: PaymentTerms): number | null {
  if (terms.pixDiscountPercent === null) return null;
  const price = safeCents(priceCents);
  if (price === 0) return null;
  return Math.floor((price * (100 - terms.pixDiscountPercent)) / 100);
}

/** Desconto exato em centavos no Pix (mesmo arredondamento de `pixPriceCents` no checkout e na vitrine). */
export function pixDiscountCents(amountCents: number, terms: PaymentTerms): number {
  const safe = safeCents(amountCents);
  const discounted = pixPriceCents(safe, terms);
  if (discounted === null) return 0;
  return Math.max(0, safe - discounted);
}

export type InterestFreeOffer = { count: number; installmentCents: number };

/**
 * Maior parcelamento sem juros que respeita o mínimo por parcela. A parcela é arredondada
 * para cima (o anúncio nunca mostra parcela menor que a cobrada). null quando não cabe em 2x.
 */
export function interestFreeOffer(totalCents: number, terms: PaymentTerms): InterestFreeOffer | null {
  if (terms.maxInterestFreeInstallments === null) return null;
  const total = safeCents(totalCents);
  const byMinimum = Math.floor(total / terms.minInstallmentCents);
  const count = Math.min(terms.maxInterestFreeInstallments, byMinimum);
  if (count < 2) return null;
  return { count, installmentCents: Math.ceil(total / count) };
}

export type PaymentOfferSummary = {
  pix: { priceCents: number; discountPercent: number } | null;
  installments: InterestFreeOffer | null;
  /** Frase pronta para o bloco de compra. Só afirma o que foi configurado. */
  cardLine: string;
};

export function describePaymentOffer(priceCents: number, terms: PaymentTerms): PaymentOfferSummary {
  const pixCents = pixPriceCents(priceCents, terms);
  const installments = interestFreeOffer(priceCents, terms);
  return {
    pix: pixCents === null || terms.pixDiscountPercent === null
      ? null
      : { priceCents: pixCents, discountPercent: terms.pixDiscountPercent },
    installments,
    cardLine: installments
      ? `ou ${installments.count}x de ${formatBRL(installments.installmentCents)} sem juros no cartão`
      : "Parcelamento no cartão: as condições aparecem na etapa de pagamento",
  };
}
