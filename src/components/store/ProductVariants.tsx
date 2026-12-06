"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ProductGallery } from "@/components/store/ProductGallery";
import { compareAtDiscountPercent, describePaymentOffer, formatBRL, splitBRL, type PaymentTerms } from "@/lib/commerce/pricing";
import { describeStock, type StockInfo } from "@/lib/commerce/stock";
import {
  buildOptionAxes,
  findVariant,
  galleryForVariant,
  hasVariants,
  initialSelection,
  missingAxes,
  selectOption,
  variantPriceRange,
  variantPricing,
  type ProductVariant,
  type VariantSelection,
} from "@/lib/commerce/variants";
import type { StoreProduct } from "@/lib/store/types";

type VariantState = {
  product: StoreProduct;
  withVariants: boolean;
  selection: VariantSelection;
  variant: ProductVariant | null;
  /** Eixos que faltam escolher ("Tamanho"). Vazio quando a escolha está completa ou não há variação. */
  missing: string[];
  setOption: (axis: number, value: string) => void;
  priceCents: number;
  compareAtCents: number | null;
  stock: StockInfo;
};

const VariantContext = createContext<VariantState | null>(null);

const URL_PARAM = "variante";

/**
 * Estado da variação escolhida na PDP (L1b), compartilhado entre galeria, preço, estoque e
 * botões de compra. Produto sem variação passa pelo mesmo caminho com `variant` nulo.
 */
export function ProductVariantProvider({
  product,
  initialVariantId,
  children,
}: {
  product: StoreProduct;
  initialVariantId?: string | null;
  children: React.ReactNode;
}) {
  const names = product.variant_option_names;
  const variants = useMemo(() => product.variants ?? [], [product.variants]);
  const withVariants = hasVariants(names);
  const [selection, setSelection] = useState<VariantSelection>(() =>
    initialSelection(names, variants, initialVariantId ?? null),
  );

  const variant = withVariants ? findVariant(variants, names, selection) : null;
  const missing = withVariants ? missingAxes(names, selection) : [];

  // A URL acompanha a combinação escolhida: link compartilhado abre na mesma variação.
  useEffect(() => {
    if (!withVariants) return;
    const url = new URL(window.location.href);
    const current = url.searchParams.get(URL_PARAM);
    const next = variant?.id ?? null;
    if (current === next) return;
    if (next) url.searchParams.set(URL_PARAM, next);
    else url.searchParams.delete(URL_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
  }, [variant?.id, withVariants]);

  const setOption = useCallback(
    (axis: number, value: string) => setSelection((sel) => selectOption(names, variants, sel, axis, value)),
    [names, variants],
  );

  const pricing = variantPricing(product, variant);
  const stock = describeStock(
    withVariants
      ? {
          fulfillment_mode: product.fulfillment_mode,
          track_inventory: product.track_inventory,
          // Sem combinação completa vale o total do produto, só para dizer se ainda há algo à venda.
          stock_quantity: variant ? variant.stock_quantity : variants.length > 0 ? product.stock_quantity : 0,
        }
      : product,
  );

  const value: VariantState = {
    product,
    withVariants,
    selection,
    variant,
    missing,
    setOption,
    priceCents: pricing.price_cents,
    compareAtCents: pricing.compare_at_price_cents,
    stock,
  };

  return <VariantContext.Provider value={value}>{children}</VariantContext.Provider>;
}

export function useProductVariant(): VariantState {
  const ctx = useContext(VariantContext);
  if (!ctx) throw new Error("useProductVariant precisa de ProductVariantProvider");
  return ctx;
}

/** Galeria com a foto da variação escolhida na frente. */
export function VariantGallery() {
  const { product, variant } = useProductVariant();
  const images = galleryForVariant(product.image_urls, variant);
  // Remonta ao trocar a foto principal para voltar à primeira imagem.
  return <ProductGallery key={images[0] ?? "sem-foto"} images={images} productName={product.name} />;
}

/** Bloco de preço: o da variação escolhida, ou "a partir de" quando as variações custam diferente. */
export function VariantPrice({ terms, isAffiliate }: { terms: PaymentTerms; isAffiliate: boolean }) {
  const { product, variant, withVariants, priceCents, compareAtCents } = useProductVariant();
  const range = withVariants && !variant
    ? variantPriceRange(product, product.variants ?? [], product.variant_option_names.length)
    : null;
  const fromPrice = range && range.minCents !== range.maxCents ? range.minCents : null;
  const shownCents = fromPrice ?? priceCents;
  const discountPct = fromPrice === null ? compareAtDiscountPercent(compareAtCents, priceCents) : null;
  const offer = describePaymentOffer(shownCents, terms);
  const price = splitBRL(shownCents);

  return (
    <div className="pdp-price" aria-live="polite">
      {discountPct !== null && compareAtCents !== null && (
        <p className="pdp-price-before">
          <span className="pdp-strike">{formatBRL(compareAtCents)}</span>
          <span className="pdp-discount">−{discountPct}%</span>
        </p>
      )}
      <p className="pdp-price-now">
        {fromPrice !== null && <span className="pdp-price-from">a partir de</span>}
        <span aria-hidden="true">
          {price.main}
          <span className="pdp-price-frac">{price.frac}</span>
        </span>
        <span className="pdp-sr-only">
          {fromPrice !== null ? "A partir de " : "Preço: "}
          {formatBRL(shownCents)}
        </span>
      </p>
      {!isAffiliate && (
        <>
          {offer.pix && (
            <p className="pdp-price-line">
              <strong>{formatBRL(offer.pix.priceCents)}</strong> no Pix ({offer.pix.discountPercent}% de desconto)
            </p>
          )}
          <p className="pdp-price-line">{offer.cardLine}</p>
        </>
      )}
    </div>
  );
}

/** Disponibilidade da combinação escolhida (ou do produto, sem variação). */
export function VariantStock() {
  const { stock, withVariants, variant, product } = useProductVariant();
  if (withVariants && !variant) {
    if ((product.variants ?? []).length === 0 || stock.state === "out") {
      return (
        <p className="pdp-stock is-out">
          <span className="pdp-stock-dot" aria-hidden="true" />
          Indisponível no momento
        </p>
      );
    }
    return null;
  }
  return (
    <p className={`pdp-stock is-${stock.state}`}>
      <span className="pdp-stock-dot" aria-hidden="true" />
      {stock.label}
    </p>
  );
}

const STATE_HINT: Record<string, string> = {
  out: "esgotado",
  unavailable: "indisponível nesta combinação",
};

/**
 * Seletor de variação em botões (não dropdown): todas as opções à vista, esgotado riscado e
 * combinação inexistente esmaecida. Escolher uma opção incompatível limpa só o eixo conflitante.
 */
export function VariantSelector() {
  const { product, withVariants, selection, setOption, variant } = useProductVariant();
  if (!withVariants) return null;
  const variants = product.variants ?? [];
  if (variants.length === 0) return null;
  const axes = buildOptionAxes(product.variant_option_names, variants, selection, product.track_inventory);

  return (
    <div className="pdp-variants">
      {axes.map((axis, axisIndex) => {
        const chosen = selection[axisIndex];
        const labelId = `pdp-variant-axis-${axisIndex}`;
        return (
          <fieldset key={axis.name} className="pdp-variant-axis">
            <legend id={labelId}>
              {axis.name}
              {chosen ? <span className="pdp-variant-chosen">: {chosen}</span> : <span className="pdp-variant-pending"> — escolha</span>}
            </legend>
            <div className="pdp-variant-options" role="radiogroup" aria-labelledby={labelId}>
              {axis.values.map(({ value, state }) => {
                const selected = chosen === value;
                const hint = STATE_HINT[state];
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={hint ? `${value}, ${hint}` : value}
                    className={`pdp-variant-option is-${state}${selected ? " is-selected" : ""}`}
                    onClick={() => setOption(axisIndex, value)}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {variant?.sku && <p className="pdp-variant-sku">Código da opção: {variant.sku}</p>}
    </div>
  );
}
