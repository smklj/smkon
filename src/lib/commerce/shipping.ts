/**
 * Regras puras de frete da loja (L0, P0-5). O valor vem do cliente da integração
 * (src/lib/integrations/melhor-envio, escopo do Painel); aqui só decidimos como a loja o
 * apresenta: estimativa sinalizada quando não há cotação real e frete grátis com prazo real.
 */

import { isAffiliateProduct } from "./affiliate.ts";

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

export type ShippingCatalogProduct = {
  id: string;
  fulfillment_mode: string | null;
  source?: string | null;
  revenue_domain?: string | null;
  category?: string | null;
  price_cents: number | null;
  weight_grams: number | null;
  width_cm: number | null;
  height_cm: number | null;
  length_cm: number | null;
};

export type ShippingCatalogVariant = {
  id: string;
  product_id: string;
  price_cents: number | null;
  is_active: boolean;
};

export type VerifiedShippingPackage = {
  subtotalCents: number;
  hasPhysical: boolean;
  physicalItems: Array<{
    id: string;
    width: number;
    height: number;
    length: number;
    weight: number;
    insurance_value: number;
    quantity: number;
  }>;
};

/**
 * Monta o pacote de cotação exclusivamente com preço, modo de entrega, peso e dimensões
 * vindos do banco (nunca confia em priceCents/weightGrams enviados pelo navegador).
 */
export function resolveVerifiedShippingPackage(
  requestedItems: ReadonlyArray<{ productId: string; variantId?: string | null; quantity: number }>,
  productsById: ReadonlyMap<string, ShippingCatalogProduct>,
  variantsById: ReadonlyMap<string, ShippingCatalogVariant>,
): { ok: true; value: VerifiedShippingPackage } | { ok: false; code: string; error: string } {
  if (requestedItems.length === 0 || requestedItems.length > 30) {
    return { ok: false, code: "invalid_input", error: "Informe entre 1 e 30 itens para calcular o frete." };
  }

  let subtotalCents = 0;
  const physicalItems: VerifiedShippingPackage["physicalItems"] = [];

  for (const req of requestedItems) {
    const product = productsById.get(req.productId);
    if (!product) {
      return { ok: false, code: "item_not_found", error: "Um ou mais produtos não estão disponíveis na loja." };
    }
    if (isAffiliateProduct(product)) {
      return {
        ok: false,
        code: "external_product_cannot_ship",
        error: "Produtos de afiliado não têm frete calculado pela SMKON. A entrega é feita pela loja parceira.",
      };
    }

    const quantity = Math.round(Number(req.quantity));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 100) {
      return { ok: false, code: "invalid_quantity", error: "Quantidade inválida para cotação de frete." };
    }

    let unitPriceCents = Number(product.price_cents ?? 0);
    if (req.variantId) {
      const variant = variantsById.get(req.variantId);
      if (!variant || variant.product_id !== product.id || !variant.is_active) {
        return { ok: false, code: "variant_unavailable", error: "Uma das variações selecionadas não está disponível." };
      }
      if (variant.price_cents !== null && variant.price_cents !== undefined) {
        unitPriceCents = Number(variant.price_cents);
      }
    }

    if (!Number.isFinite(unitPriceCents) || unitPriceCents <= 0) {
      return { ok: false, code: "product_price_unavailable", error: "Produto sem preço válido para cotação." };
    }

    subtotalCents += unitPriceCents * quantity;

    const mode = product.fulfillment_mode || "internal_physical";
    if (mode === "internal_physical") {
      const weightKg = product.weight_grams ? product.weight_grams / 1000 : 0.3;
      physicalItems.push({
        id: product.id,
        width: Math.max(1, Math.min(200, Number(product.width_cm || 15))),
        height: Math.max(1, Math.min(200, Number(product.height_cm || 5))),
        length: Math.max(1, Math.min(200, Number(product.length_cm || 20))),
        weight: Math.max(0.1, Math.min(50, Number(weightKg))),
        insurance_value: Math.max(1, Math.round(unitPriceCents) / 100),
        quantity,
      });
    }
  }

  return {
    ok: true,
    value: {
      subtotalCents,
      hasPhysical: physicalItems.length > 0,
      physicalItems,
    },
  };
}
