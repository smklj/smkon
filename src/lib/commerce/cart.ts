/**
 * Regras puras do carrinho (L3): conferência com o catálogo real, teto de quantidade, cupom,
 * barra de frete grátis, validade do frete escolhido e sugestões discretas. Nada aqui lê rede
 * ou armazenamento; o contexto do carrinho e a rota `/api/store/cart` usam estas funções e os
 * testes ficam em tests/unit/store-cart.test.ts.
 */
import { buildCartLine, cartLineKey, lineLimitKind, lineMaxQuantity, MAX_LINE_QUANTITY, type CartLineRejection } from "./cart-lines.ts";
import { isAffiliateProduct } from "./affiliate.ts";
import { describeStock } from "./stock.ts";
import { FREE_SHIPPING_SERVICE_ID, remainingForFreeShipping } from "./shipping.ts";
import { formatBRL } from "./pricing.ts";
import type { CartItem, StoreProduct } from "../store/types";

export { lineLimitKind, lineMaxQuantity, MAX_LINE_QUANTITY } from "./cart-lines.ts";

// ---------------------------------------------------------------------------------------------
// Conferência com o catálogo

export type CartRemovalReason = "unavailable" | "out_of_stock" | "variant_unavailable" | "affiliate";

export type CartChange =
  | { kind: "removed"; lineKey: string; name: string; reason: CartRemovalReason }
  | { kind: "quantity_reduced"; lineKey: string; name: string; from: number; to: number; limit: "stock" | "per_order" }
  | { kind: "price_changed"; lineKey: string; name: string; fromCents: number; toCents: number };

function lineName(item: Pick<CartItem, "name" | "variantLabel">): string {
  return item.variantLabel ? `${item.name} (${item.variantLabel})` : item.name;
}

function removalFromRejection(reason: CartLineRejection): CartRemovalReason {
  if (reason === "out_of_stock") return "out_of_stock";
  if (reason === "affiliate") return "affiliate";
  return "variant_unavailable";
}

/**
 * Refaz cada linha a partir do catálogo lido agora: preço, foto, estoque e teto vêm do banco,
 * nunca do aparelho. Linha de produto que saiu da loja, esgotou ou perdeu a variação é removida;
 * quantidade acima do estoque desce ao estoque. Toda diferença volta em `changes` para a tela
 * avisar, sem mudar nada em silêncio.
 *
 * `checkedIds` = produtos que foram de fato enviados à conferência. Linha que entrou na sacola
 * depois do envio fica como está (senão seria removida como "saiu da loja" por não estar na
 * resposta); a próxima conferência cuida dela.
 */
export function reconcileCart(
  items: readonly CartItem[],
  products: readonly StoreProduct[],
  checkedIds?: ReadonlySet<string>,
): { items: CartItem[]; changes: CartChange[] } {
  const byId = new Map(products.map((p) => [p.id, p]));
  const next: CartItem[] = [];
  const changes: CartChange[] = [];

  for (const item of items) {
    const key = cartLineKey(item);
    if (checkedIds && !checkedIds.has(item.productId)) {
      next.push(item);
      continue;
    }
    const product = byId.get(item.productId);
    if (!product) {
      changes.push({ kind: "removed", lineKey: key, name: lineName(item), reason: "unavailable" });
      continue;
    }
    if (isAffiliateProduct(product)) {
      changes.push({ kind: "removed", lineKey: key, name: lineName(item), reason: "affiliate" });
      continue;
    }

    let variant = null;
    if (item.variantId) {
      variant = product.variants?.find((v) => v.id === item.variantId) ?? null;
      if (!variant) {
        changes.push({ kind: "removed", lineKey: key, name: lineName(item), reason: "variant_unavailable" });
        continue;
      }
    }

    const built = buildCartLine(product, variant, item.quantity);
    if (!built.ok) {
      changes.push({ kind: "removed", lineKey: key, name: lineName(item), reason: removalFromRejection(built.reason) });
      continue;
    }

    const max = lineMaxQuantity(built.item);
    const quantity = Math.max(1, Math.min(Math.floor(item.quantity) || 1, max));
    const fresh: CartItem = { ...built.item, quantity };

    if (quantity < item.quantity) {
      changes.push({
        kind: "quantity_reduced",
        lineKey: key,
        name: lineName(fresh),
        from: item.quantity,
        to: quantity,
        limit: lineLimitKind(fresh),
      });
    }
    if (fresh.priceCents !== item.priceCents) {
      changes.push({ kind: "price_changed", lineKey: key, name: lineName(fresh), fromCents: item.priceCents, toCents: fresh.priceCents });
    }
    next.push(fresh);
  }

  return { items: next, changes };
}

/** Frase curta e factual para cada mudança (vai para uma região `role="status"`). */
export function describeCartChange(change: CartChange): string {
  switch (change.kind) {
    case "removed": {
      const why: Record<CartRemovalReason, string> = {
        unavailable: "saiu da loja",
        out_of_stock: "esgotou",
        variant_unavailable: "não está mais à venda nessa opção",
        affiliate: "agora é vendido só pela loja parceira",
      };
      return `${change.name} ${why[change.reason]} e foi retirado da sacola.`;
    }
    case "quantity_reduced":
      if (change.limit === "per_order") {
        return `${change.name}: o limite é de ${MAX_LINE_QUANTITY} unidades por pedido. Ajustamos a quantidade de ${change.from} para ${change.to}.`;
      }
      return change.to === 1
        ? `${change.name}: resta 1 unidade. Ajustamos a quantidade de ${change.from} para 1.`
        : `${change.name}: restam ${change.to} unidades. Ajustamos a quantidade de ${change.from} para ${change.to}.`;
    case "price_changed":
      return `${change.name} mudou de preço: de ${formatBRL(change.fromCents)} para ${formatBRL(change.toCents)}.`;
  }
}

// ---------------------------------------------------------------------------------------------
// Cupom

export type CouponRule = {
  discountType: "percentage" | "fixed";
  discountValue: number;
  /** Mínimo do pedido (subtotal dos itens). Ausente em cupom salvo antes do L3: o servidor confere. */
  minOrderCents?: number | null;
};

/** Quanto falta no subtotal para o cupom valer (0 quando já vale). */
export function couponMissingCents(rule: CouponRule, subtotalCents: number): number {
  const min = Math.max(0, Math.round(rule.minOrderCents ?? 0));
  return Math.max(0, min - Math.max(0, Math.round(subtotalCents)));
}

/**
 * Desconto do cupom sobre o subtotal dos itens — mesma conta do servidor (`validateCoupon`).
 * Abaixo do mínimo o desconto é zero (o cupom fica guardado, com o aviso de quanto falta).
 */
export function couponDiscountCents(rule: CouponRule, subtotalCents: number): number {
  const subtotal = Math.max(0, Math.round(subtotalCents));
  if (subtotal === 0 || couponMissingCents(rule, subtotal) > 0) return 0;
  const value = Math.max(0, Number(rule.discountValue) || 0);
  if (rule.discountType === "percentage") return Math.min(subtotal, Math.round((subtotal * Math.min(value, 100)) / 100));
  return Math.min(Math.round(value), subtotal);
}

// ---------------------------------------------------------------------------------------------
// Totais e frete

export type CartTotals = {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  itemCount: number;
  hasPhysical: boolean;
  hasDigital: boolean;
  /** Quanto falta para o cupom aplicado valer (0 sem cupom ou já valendo). */
  couponMissingCents: number;
};

export function cartTotals(
  items: readonly CartItem[],
  coupon: CouponRule | null,
  shipping: { priceCents: number } | null,
): CartTotals {
  const subtotalCents = items.reduce((acc, i) => acc + Math.round(i.priceCents) * i.quantity, 0);
  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const hasDigital = items.some((i) => i.fulfillmentMode === "internal_digital");
  const discountCents = coupon ? couponDiscountCents(coupon, subtotalCents) : 0;
  const shippingCents = hasPhysical && shipping ? Math.max(0, Math.round(shipping.priceCents)) : 0;
  return {
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents: Math.max(0, subtotalCents - discountCents + shippingCents),
    itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
    hasPhysical,
    hasDigital,
    couponMissingCents: coupon ? couponMissingCents(coupon, subtotalCents) : 0,
  };
}

export type FreeShippingProgress = { reached: boolean; remainingCents: number; percent: number };

/**
 * Barra de frete grátis: só com item físico e com mínimo configurado na loja
 * (`store_settings.free_shipping_min_cents`). Usa o subtotal dos itens, como o checkout.
 */
export function freeShippingProgress(
  subtotalCents: number,
  thresholdCents: number | null | undefined,
  hasPhysical: boolean,
): FreeShippingProgress | null {
  if (!hasPhysical) return null;
  const remaining = remainingForFreeShipping(subtotalCents, thresholdCents);
  if (remaining === null || !thresholdCents) return null;
  const percent = Math.max(0, Math.min(100, Math.floor((Math.max(0, subtotalCents) / thresholdCents) * 100)));
  return { reached: remaining === 0, remainingCents: remaining, percent: remaining === 0 ? 100 : Math.min(percent, 99) };
}

/** Assinatura dos itens físicos: muda quando peso/volume do pacote muda e a cotação fica velha. */
export function physicalSignature(items: readonly CartItem[]): string {
  return items
    .filter((i) => i.fulfillmentMode === "internal_physical")
    .map((i) => `${cartLineKey(i)}x${i.quantity}`)
    .sort()
    .join("|");
}

/**
 * O frete escolhido ainda vale? Cotação feita para outro pacote não vale; "frete grátis" deixa
 * de valer quando o subtotal cai abaixo do mínimo.
 */
export function shippingStillValid(
  option: { serviceId: string } | null,
  chosenFor: string | null,
  items: readonly CartItem[],
  subtotalCents: number,
  thresholdCents: number | null | undefined,
): boolean {
  if (!option) return true;
  if (chosenFor === null || chosenFor !== physicalSignature(items)) return false;
  if (option.serviceId === FREE_SHIPPING_SERVICE_ID) {
    return Boolean(thresholdCents && thresholdCents > 0 && subtotalCents >= thresholdCents);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Sugestões (cross-sell discreto)

/** Pode ir à sacola direto do drawer: sem variação a escolher e com estoque. */
export function canQuickAdd(product: StoreProduct): boolean {
  if (product.variant_option_names.length > 0) return false;
  return describeStock(product).purchasable;
}

/**
 * Até `limit` produtos para completar a compra: nunca o que já está na sacola, nem afiliado
 * (sai da loja), nem esgotado. Mesma categoria/subcategoria primeiro; depois os mais vendidos;
 * empate pelo mais recente. O "score" interno de oportunidade não entra (não é dado de cliente).
 */
export function rankCrossSell(
  candidates: readonly StoreProduct[],
  cartProducts: readonly Pick<StoreProduct, "id" | "category" | "subcategory">[],
  limit = 3,
): StoreProduct[] {
  const inCart = new Set(cartProducts.map((p) => p.id));
  const categories = new Set(cartProducts.map((p) => p.category.toLowerCase()));
  const subcategories = new Set(cartProducts.map((p) => (p.subcategory ?? "").toLowerCase()).filter(Boolean));
  const seen = new Set<string>();

  const eligible = candidates.filter((p) => {
    if (inCart.has(p.id) || seen.has(p.id)) return false;
    seen.add(p.id);
    if (p.fulfillment_mode === "external_affiliate") return false;
    if (p.variant_option_names.length > 0) {
      return p.variant_summary ? p.variant_summary.inStockCount > 0 : false;
    }
    return describeStock(p).purchasable;
  });

  const rank = (p: StoreProduct) =>
    (categories.has(p.category.toLowerCase()) ? 4 : 0) +
    (p.subcategory && subcategories.has(p.subcategory.toLowerCase()) ? 2 : 0) +
    (p.is_bestseller ? 1 : 0);

  return [...eligible]
    .sort((a, b) => rank(b) - rank(a) || b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------------------------
// Pedido de conferência (corpo da rota /api/store/cart)

export const MAX_CART_LINES = 30;

export type CartCheckLine = { productId: string; variantId: string | null };

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Lê o corpo enviado pelo navegador: no máximo 30 linhas, ids sem caractere estranho. */
export function parseCartCheckBody(body: unknown): CartCheckLine[] | null {
  const raw = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CART_LINES) return null;
  const lines: CartCheckLine[] = [];
  for (const entry of raw) {
    const productId = String((entry as { productId?: unknown })?.productId ?? "");
    const variantRaw = (entry as { variantId?: unknown })?.variantId;
    const variantId = variantRaw === null || variantRaw === undefined || variantRaw === "" ? null : String(variantRaw);
    if (!ID_RE.test(productId) || (variantId !== null && !ID_RE.test(variantId))) return null;
    lines.push({ productId, variantId });
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Cupom no pedido (checkout)

export type CouponCheck = { valid: boolean; coupon?: { code: string; discountAmountCents: number }; reason?: string };

/**
 * Decide o cupom do pedido. Sem cupom: sem desconto. Cupom válido: o desconto do servidor.
 * Cupom inválido: recusa (409) em vez de cobrar sem o desconto que a sacola mostrou (L3).
 */
export function resolveOrderCoupon(
  couponCode: unknown,
  check: CouponCheck | null,
):
  | { ok: true; code: string | null; discountCents: number }
  | { ok: false; status: 409; code: "coupon_invalid"; error: string } {
  const raw = typeof couponCode === "string" ? couponCode.trim() : "";
  if (!raw) return { ok: true, code: null, discountCents: 0 };
  if (check?.valid && check.coupon) {
    return { ok: true, code: check.coupon.code, discountCents: Math.max(0, Math.round(check.coupon.discountAmountCents)) };
  }
  return {
    ok: false,
    status: 409,
    code: "coupon_invalid",
    error: `${check?.reason ?? "Cupom inválido ou expirado."} Remova o cupom ${raw.toUpperCase().slice(0, 40)} para continuar.`,
  };
}
