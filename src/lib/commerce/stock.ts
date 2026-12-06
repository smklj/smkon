/**
 * Como a vitrine fala de disponibilidade (L0, P1-2): sem número exato de estoque, exceto
 * nas últimas unidades. Módulo puro, testado em tests/unit/store-stock.test.ts.
 */

export const LOW_STOCK_THRESHOLD = 5;

export type StockState = "available" | "low" | "out" | "untracked" | "digital" | "external";

export type StockInfo = {
  state: StockState;
  label: string;
  /** Pode ir ao carrinho. */
  purchasable: boolean;
  /** Teto da quantidade no seletor. */
  maxQuantity: number;
};

export type StockInput = {
  fulfillment_mode: "internal_physical" | "internal_digital" | "external_affiliate";
  track_inventory: boolean;
  stock_quantity: number;
};

export const UNTRACKED_MAX_QUANTITY = 10;

export function describeStock(product: StockInput): StockInfo {
  if (product.fulfillment_mode === "external_affiliate") {
    return { state: "external", label: "Vendido e entregue pela Shopee", purchasable: false, maxQuantity: 0 };
  }
  if (product.fulfillment_mode === "internal_digital") {
    return {
      state: "digital",
      label: "Acesso digital liberado depois da confirmação do pagamento",
      purchasable: true,
      maxQuantity: 1,
    };
  }
  if (!product.track_inventory) {
    return { state: "untracked", label: "Disponível", purchasable: true, maxQuantity: UNTRACKED_MAX_QUANTITY };
  }
  const qty = Number.isFinite(product.stock_quantity) ? Math.max(0, Math.floor(product.stock_quantity)) : 0;
  if (qty === 0) {
    return { state: "out", label: "Esgotado", purchasable: false, maxQuantity: 0 };
  }
  if (qty <= LOW_STOCK_THRESHOLD) {
    return {
      state: "low",
      label: qty === 1 ? "Última unidade" : `Últimas ${qty} unidades`,
      purchasable: true,
      maxQuantity: qty,
    };
  }
  return { state: "available", label: "Em estoque", purchasable: true, maxQuantity: Math.min(qty, UNTRACKED_MAX_QUANTITY) };
}
