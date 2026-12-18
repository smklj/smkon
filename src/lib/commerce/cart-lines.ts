/**
 * Linhas do carrinho com variação (L1b). Cada linha é um par produto + variação: a mesma camiseta
 * em P e em G são duas linhas, com estoque e preço próprios. Puro, testado em
 * tests/unit/store-cart-lines.test.ts.
 */
import { PRODUCT_IMAGE_PLACEHOLDER } from "../store/gallery.ts";
import { UNTRACKED_MAX_QUANTITY } from "./stock.ts";
import { hasVariants, variantInStock, variantLabel, variantPricing, type ProductVariant } from "./variants.ts";
import type { CartItem, StoreProduct } from "../store/types";

export function cartLineKey(item: { productId: string; variantId?: string | null }): string {
  return item.variantId ? `${item.productId}::${item.variantId}` : item.productId;
}

/**
 * Limite por pedido de cada linha — o mesmo do seletor da PDP (`describeStock`, 10 unidades).
 * Abaixo dele manda o estoque real.
 */
export const MAX_LINE_QUANTITY = UNTRACKED_MAX_QUANTITY;

/** Teto do seletor de quantidade da linha (L3): digital 1; senão o menor entre estoque e limite. */
export function lineMaxQuantity(item: Pick<CartItem, "fulfillmentMode" | "trackInventory" | "maxStock">): number {
  if (item.fulfillmentMode === "internal_digital") return 1;
  if (item.trackInventory) {
    const stock = Number.isFinite(item.maxStock) ? Math.floor(item.maxStock) : 0;
    return Math.max(0, Math.min(stock, MAX_LINE_QUANTITY));
  }
  return MAX_LINE_QUANTITY;
}

/** O teto da linha vem do estoque ("stock") ou do limite por pedido ("per_order")? */
export function lineLimitKind(item: Pick<CartItem, "fulfillmentMode" | "trackInventory" | "maxStock">): "stock" | "per_order" {
  if (item.fulfillmentMode === "internal_digital") return "per_order";
  return item.trackInventory && Math.floor(item.maxStock) <= MAX_LINE_QUANTITY ? "stock" : "per_order";
}

export type CartLineRejection = "affiliate" | "variant_required" | "variant_mismatch" | "out_of_stock";

/**
 * Monta a linha do carrinho. Recusa (sem adicionar) produto de afiliado, produto com variação
 * sem variação escolhida, variação de outro produto e item esgotado.
 */
export function buildCartLine(
  product: StoreProduct,
  variant: ProductVariant | null,
  quantity: number,
): { ok: true; item: CartItem } | { ok: false; reason: CartLineRejection } {
  if (product.fulfillment_mode === "external_affiliate") return { ok: false, reason: "affiliate" };
  const withVariants = hasVariants(product.variant_option_names);
  if (withVariants && !variant) return { ok: false, reason: "variant_required" };
  if (
    variant &&
    (!withVariants ||
      !variant.is_active ||
      variant.option_values.length !== product.variant_option_names.length ||
      (product.variants && !product.variants.some((v) => v.id === variant.id)))
  ) {
    return { ok: false, reason: "variant_mismatch" };
  }

  const stock = variant ? variant.stock_quantity : product.stock_quantity;
  const inStock = variant ? variantInStock(variant, product.track_inventory) : !product.track_inventory || stock > 0;
  if (!inStock) return { ok: false, reason: "out_of_stock" };

  const pricing = variantPricing(product, variant);
  const wanted = Math.max(1, Math.floor(quantity) || 1);
  const capped = product.track_inventory ? Math.min(wanted, Math.max(1, stock)) : wanted;

  return {
    ok: true,
    item: {
      productId: product.id,
      variantId: variant?.id ?? null,
      variantLabel: variant ? variantLabel(product.variant_option_names, variant.option_values) : null,
      name: product.name,
      slug: product.slug,
      priceCents: pricing.price_cents,
      compareAtPriceCents: pricing.compare_at_price_cents,
      imageUrl: variant?.image_url || product.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER,
      quantity: product.fulfillment_mode === "internal_digital" ? 1 : capped,
      fulfillmentMode: product.fulfillment_mode,
      digitalDeliveryType: product.digital_delivery_type,
      maxStock: product.fulfillment_mode === "internal_digital" ? 1 : stock,
      trackInventory: product.track_inventory,
      weightGrams: product.weight_grams,
      dimensions: {
        height: product.height_cm || 5,
        width: product.width_cm || 15,
        length: product.length_cm || 20,
      },
    },
  };
}

/** Soma à linha existente (mesmo produto e variação) respeitando o estoque; senão, acrescenta. */
export function mergeCartLine(items: CartItem[], line: CartItem): CartItem[] {
  const key = cartLineKey(line);
  const existing = items.find((i) => cartLineKey(i) === key);
  if (!existing) return [...items, line];
  return items.map((i) => {
    if (cartLineKey(i) !== key) return i;
    const total = i.quantity + line.quantity;
    // Preço, foto e teto vêm da leitura mais recente do catálogo.
    return { ...line, quantity: Math.max(1, Math.min(total, lineMaxQuantity(line))) };
  });
}

/** Insere ou atualiza uma linha sem somar quantidades; usado na restauração idempotente da sacola. */
export function upsertCartLine(items: CartItem[], line: CartItem): CartItem[] {
  const key = cartLineKey(line);
  const existing = items.find((item) => cartLineKey(item) === key);
  if (!existing) return [...items, line];
  const quantity = Math.max(existing.quantity, line.quantity);
  return items.map((item) =>
    cartLineKey(item) === key
      ? { ...line, quantity: Math.max(1, Math.min(quantity, lineMaxQuantity(line))) }
      : item,
  );
}

/** Ajusta a quantidade de uma linha; zero ou menos remove a linha. */
export function setCartLineQuantity(items: CartItem[], key: string, quantity: number): CartItem[] {
  if (quantity <= 0) return items.filter((i) => cartLineKey(i) !== key);
  return items.map((i) => {
    if (cartLineKey(i) !== key) return i;
    return { ...i, quantity: Math.max(1, Math.min(Math.floor(quantity), lineMaxQuantity(i))) };
  });
}

/** Lê o carrinho salvo no aparelho descartando o que não tem forma de linha. */
export function parseStoredCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (i): i is CartItem =>
      typeof i === "object" &&
      i !== null &&
      typeof (i as CartItem).productId === "string" &&
      Number.isFinite((i as CartItem).quantity) &&
      (i as CartItem).quantity > 0 &&
      Number.isFinite((i as CartItem).priceCents),
  );
}
