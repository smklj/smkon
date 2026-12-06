/**
 * Variações de produto (L1b): combinação de valores ("Preto", "G") nos eixos do produto
 * ("Cor", "Tamanho"), cada uma com SKU, preço, estoque e foto próprios.
 *
 * Regras puras, sem rede nem banco (tests/unit/store-variants.test.ts). O banco garante o mesmo
 * no checkout (supabase/migrations/20261206130000_store_variants_reviews.sql).
 */

export const MAX_VARIANT_AXES = 3;

export type ProductVariant = {
  id: string;
  option_values: string[];
  sku: string | null;
  /** Null = mesmo preço do produto. */
  price_cents: number | null;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  image_url: string | null;
  position: number;
  is_active: boolean;
};

/** Escolha parcial: um valor (ou null) por eixo, na ordem de `optionNames`. */
export type VariantSelection = Array<string | null>;

export type OptionValueState = "available" | "out" | "unavailable";

export type OptionAxis = {
  name: string;
  values: Array<{ value: string; state: OptionValueState }>;
};

type ProductPricing = { price_cents: number; compare_at_price_cents: number | null };

function activeOnly(variants: ProductVariant[], axes: number): ProductVariant[] {
  return variants
    .filter((v) => v.is_active && v.option_values.length === axes)
    .sort((a, b) => a.position - b.position);
}

export function hasVariants(optionNames: readonly string[] | null | undefined): boolean {
  return Array.isArray(optionNames) && optionNames.length > 0;
}

/** Tem estoque para venda? Produto sem controle de estoque: toda variação ativa vende. */
export function variantInStock(variant: ProductVariant, trackInventory: boolean): boolean {
  if (!trackInventory) return true;
  return Number.isFinite(variant.stock_quantity) && variant.stock_quantity > 0;
}

/** Combinação exata; null enquanto faltar escolher algum eixo ou se ela não existir. */
export function findVariant(
  variants: ProductVariant[],
  optionNames: readonly string[],
  selection: VariantSelection,
): ProductVariant | null {
  if (selection.length !== optionNames.length || selection.some((v) => v === null)) return null;
  return (
    activeOnly(variants, optionNames.length).find((v) =>
      v.option_values.every((value, i) => value === selection[i]),
    ) ?? null
  );
}

/**
 * Valores de cada eixo na ordem em que aparecem nas variações (pela posição) e o estado de cada
 * um considerando o que já foi escolhido nos outros eixos:
 * - available: existe combinação com estoque;
 * - out: a combinação existe, mas esgotou (mostrado riscado);
 * - unavailable: não existe com os outros valores escolhidos.
 */
export function buildOptionAxes(
  optionNames: readonly string[],
  variants: ProductVariant[],
  selection: VariantSelection,
  trackInventory: boolean,
): OptionAxis[] {
  const active = activeOnly(variants, optionNames.length);
  return optionNames.map((name, axis) => {
    const ordered: string[] = [];
    for (const v of active) {
      const value = v.option_values[axis];
      if (!ordered.includes(value)) ordered.push(value);
    }
    return {
      name,
      values: ordered.map((value) => {
        const matches = active.filter(
          (v) =>
            v.option_values[axis] === value &&
            v.option_values.every((other, i) => i === axis || selection[i] == null || selection[i] === other),
        );
        const state: OptionValueState =
          matches.length === 0
            ? "unavailable"
            : matches.some((v) => variantInStock(v, trackInventory))
              ? "available"
              : "out";
        return { value, state };
      }),
    };
  });
}

/**
 * Escolha inicial: a variação pedida na URL (se existir e estiver ativa) ou, quando só há uma
 * combinação, ela mesma. Caso contrário nada vem marcado: o cliente escolhe (não pré-selecionar
 * tamanho evita compra no tamanho errado).
 */
export function initialSelection(
  optionNames: readonly string[],
  variants: ProductVariant[],
  requestedVariantId?: string | null,
): VariantSelection {
  const active = activeOnly(variants, optionNames.length);
  const requested = requestedVariantId ? active.find((v) => v.id === requestedVariantId) : undefined;
  if (requested) return [...requested.option_values];
  if (active.length === 1) return [...active[0].option_values];
  return optionNames.map(() => null);
}

/**
 * Troca o valor de um eixo. Se a nova combinação não existir, limpa os outros eixos que ficaram
 * incompatíveis em vez de deixar o cliente preso numa escolha impossível.
 */
export function selectOption(
  optionNames: readonly string[],
  variants: ProductVariant[],
  selection: VariantSelection,
  axis: number,
  value: string | null,
): VariantSelection {
  const next = optionNames.map((_, i) => (i === axis ? value : (selection[i] ?? null)));
  if (value === null) return next;
  const active = activeOnly(variants, optionNames.length);
  const compatible = (sel: VariantSelection) =>
    active.some((v) => v.option_values.every((other, i) => sel[i] == null || sel[i] === other));
  if (compatible(next)) return next;
  return next.map((current, i) => {
    if (i === axis || current === null) return current;
    const probe = optionNames.map((_, j) => (j === axis ? value : j === i ? current : null));
    return compatible(probe) ? current : null;
  });
}

/** Preço efetivo: o da variação quando ela tem preço próprio; senão, o do produto. */
export function variantPricing(product: ProductPricing, variant: ProductVariant | null): ProductPricing {
  if (!variant || variant.price_cents === null) return product;
  return {
    price_cents: variant.price_cents,
    compare_at_price_cents: variant.compare_at_price_cents,
  };
}

/** Menor e maior preço entre as variações ativas (para "a partir de" antes da escolha). */
export function variantPriceRange(
  product: ProductPricing,
  variants: ProductVariant[],
  axes: number,
): { minCents: number; maxCents: number } {
  const prices = activeOnly(variants, axes).map((v) => v.price_cents ?? product.price_cents);
  if (prices.length === 0) return { minCents: product.price_cents, maxCents: product.price_cents };
  return { minCents: Math.min(...prices), maxCents: Math.max(...prices) };
}

/** Rótulo legível, igual ao gravado no pedido pelo banco: "Cor: Preto · Tamanho: G". */
export function variantLabel(optionNames: readonly string[], values: readonly string[]): string {
  return optionNames.map((name, i) => `${name}: ${values[i] ?? ""}`).join(" · ");
}

/** Eixos ainda sem escolha, para o botão dizer o que falta ("Escolha Tamanho"). */
export function missingAxes(optionNames: readonly string[], selection: VariantSelection): string[] {
  return optionNames.filter((_, i) => selection[i] == null);
}

/** Galeria com a foto da variação primeiro (sem repetir), quando ela tiver foto própria. */
export function galleryForVariant(images: string[], variant: ProductVariant | null): string[] {
  const own = variant?.image_url?.trim();
  if (!own) return images;
  return [own, ...images.filter((url) => url !== own)];
}
