/**
 * Regras puras de frete da loja (L0, P0-5). O valor vem do cliente da integração
 * (src/lib/integrations/melhor-envio, escopo do Painel); aqui só decidimos como a loja o
 * apresenta: estimativa sinalizada quando não há cotação real e frete grátis com prazo real.
 */

export type QuoteLike = {
  serviceId: string;
  serviceName: string;
  carrierName: string;
  priceCents: number;
  deliveryDays: number;
  currency: string;
  description?: string;
  isEstimate?: boolean;
};

export const FREE_SHIPPING_SERVICE_ID = "free-shipping-promo";

export const SHIPPING_ESTIMATE_NOTICE =
  "Valores estimados pela tabela da loja. A cotação em tempo real da transportadora ainda não está configurada.";

/** Marca cada opção como estimativa (ou não). */
export function markEstimate<T extends QuoteLike>(quotes: readonly T[], isEstimate: boolean): Array<T & { isEstimate: boolean }> {
  return quotes.map((q) => ({ ...q, isEstimate }));
}

/**
 * Acrescenta o frete grátis da loja quando o subtotal atinge o mínimo. O prazo é o do serviço
 * mais barato (é ele que a loja usa para enviar), nunca um número fixo.
 */
export function withFreeShipping<T extends QuoteLike>(
  quotes: readonly T[],
  subtotalCents: number,
  thresholdCents: number | null | undefined,
): QuoteLike[] {
  if (!thresholdCents || thresholdCents <= 0 || subtotalCents < thresholdCents || quotes.length === 0) {
    return [...quotes];
  }
  const cheapest = [...quotes].sort((a, b) => a.priceCents - b.priceCents || a.deliveryDays - b.deliveryDays)[0];
  const free: QuoteLike = {
    serviceId: FREE_SHIPPING_SERVICE_ID,
    serviceName: "Frete grátis",
    carrierName: cheapest.carrierName,
    priceCents: 0,
    deliveryDays: cheapest.deliveryDays,
    currency: cheapest.currency,
    description: `Pedido acima do mínimo para frete grátis, enviado por ${cheapest.serviceName}.`,
    ...(cheapest.isEstimate !== undefined ? { isEstimate: cheapest.isEstimate } : {}),
  };
  return [free, ...quotes];
}

/** Quanto falta para o frete grátis (0 quando já atingiu; null quando a loja não oferece). */
export function remainingForFreeShipping(subtotalCents: number, thresholdCents: number | null | undefined): number | null {
  if (!thresholdCents || thresholdCents <= 0) return null;
  return Math.max(0, thresholdCents - Math.max(0, Math.round(subtotalCents)));
}

export function formatDeliveryDays(days: number): string {
  const d = Math.max(0, Math.round(days));
  if (d === 0) return "no mesmo dia";
  return d === 1 ? "1 dia útil" : `${d} dias úteis`;
}
