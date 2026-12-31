"use client";

import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/lib/store/cart-context";
import type { StoreProduct } from "@/lib/store/types";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { IconArrowUpRight, IconCheck, IconClose, IconZap } from "./StoreIcons";
import { formatBRL, interestFreeOffer, pixPriceCents } from "@/lib/commerce/pricing";
import { AFFILIATE_DISCLOSURE } from "@/lib/commerce/product-card";
import { affiliatePlatformMeta, isAffiliateProduct } from "@/lib/commerce/affiliate";
import { usePaymentTerms } from "@/lib/store/pricing-context";
import { isDemoProductId } from "@/lib/store/catalog-source";
import { describeStock } from "@/lib/commerce/stock";
import { hasVariants } from "@/lib/commerce/variants";
import { useOverlayDialog } from "./useOverlayManager";

export function QuickViewModal({
  product,
  onClose,
}: {
  product: StoreProduct;
  onClose: () => void;
}) {
  const { addItem } = useCart();
  const [qty, setQty] = useState(1);
  const modalRef = useRef<HTMLDivElement>(null);
  useOverlayDialog({
    id: "quick-view",
    open: true,
    panelRef: modalRef,
    onClose,
  });
  const isAffiliate = isAffiliateProduct(product);
  const affiliateMeta = isAffiliate ? affiliatePlatformMeta(product) : null;
  const isDigital = !isAffiliate && product.fulfillment_mode === "internal_digital";
  const imageUrl = product.image_urls[0] || null;
  const paymentTerms = usePaymentTerms();
  const isDemo = isDemoProductId(product.id);
  const stock = describeStock(product);
  const productHasVariants = !isAffiliate && hasVariants(product.variant_option_names);
  const inStock =
    productHasVariants && product.variant_summary
      ? product.variant_summary.inStockCount > 0
      : stock.purchasable;
  const canBuy = inStock && !isDemo && !isAffiliate;
  const displayPriceCents =
    productHasVariants && product.variant_summary?.minPriceCents != null
      ? product.variant_summary.minPriceCents
      : product.price_cents;
  const hasPriceRange =
    productHasVariants &&
    product.variant_summary != null &&
    product.variant_summary.minPriceCents < product.variant_summary.maxPriceCents;
  const pixCents = isAffiliate || hasPriceRange ? null : pixPriceCents(displayPriceCents, paymentTerms);
  const installments = isAffiliate ? null : interestFreeOffer(displayPriceCents, paymentTerms);
  const affiliateHref = safeHttpUrl(product.affiliate_url);

  const modalContent = (
    <div
      className="store-quickview-overlay"
      data-store-portal="true"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        className="store-quickview-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Visualização rápida de ${product.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} className="store-quickview-close" aria-label="Fechar" data-autofocus>
          <IconClose size={17} />
        </button>

        <div className="store-quickview-grid">
          <div className="store-quickview-media">
            {imageUrl ? (
              <Image
                src={imageUrl}
                alt={product.name}
                width={460}
                height={460}
                className="store-quickview-img"
              />
            ) : (
              <span className="store-card-image-empty">Sem foto cadastrada</span>
            )}
          </div>

          <div className="store-quickview-info">
            <span className="pcard-category">{product.category}</span>
            <h2 className="store-quickview-title">{product.name}</h2>

            <div className="store-quickview-price-block">
              {!hasPriceRange && product.compare_at_price_cents && product.compare_at_price_cents > displayPriceCents && (
                <div className="store-compare-price">{formatBRL(product.compare_at_price_cents)}</div>
              )}
              <div className="store-quickview-price">
                {hasPriceRange ? `A partir de ${formatBRL(displayPriceCents)}` : formatBRL(displayPriceCents)}
              </div>
              {pixCents !== null && (
                <div className="store-quickview-pix">
                  {formatBRL(pixCents)} no Pix
                </div>
              )}
              {installments && (
                <div className="store-quickview-installments">
                  ou {installments.count}x de {formatBRL(installments.installmentCents)} sem juros
                </div>
              )}
            </div>

            <p className="store-quickview-desc">
              {product.short_description || product.description || "Produto selecionado no catálogo SMKON."}
            </p>

            {isAffiliate && <p className="pcard-disclosure">{affiliateMeta?.disclosure ?? AFFILIATE_DISCLOSURE}</p>}

            <div className="store-quickview-assurance">
              {isDigital ? (
                <>
                  <IconZap size={14} />
                  <span>Liberação automática após a confirmação do pagamento</span>
                </>
              ) : (
                <>
                  <IconCheck size={14} />
                  <span>
                    {isAffiliate && affiliateMeta
                      ? affiliateMeta.quickViewAssurance
                      : "Envio rastreado para todo o Brasil"}
                  </span>
                </>
              )}
            </div>

            <div className="store-quickview-actions">
              {isAffiliate && affiliateMeta ? (
                affiliateHref ? (
                  <a
                    href={affiliateHref}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    className="store-btn store-btn-shopee store-quickview-cta"
                  >
                    <span>{affiliateMeta.ctaLabel}</span>
                    <IconArrowUpRight size={14} />
                  </a>
                ) : (
                  <span className="store-btn store-btn-secondary store-quickview-cta" aria-disabled="true">
                    Link indisponível
                  </span>
                )
              ) : productHasVariants && canBuy ? (
                <Link
                  href={`/loja/produtos/${product.slug}`}
                  onClick={onClose}
                  className="store-btn store-btn-primary store-quickview-cta"
                >
                  Escolher {product.variant_option_names.join(" e ").toLowerCase()}
                </Link>
              ) : (
                <>
                  {!isDigital && canBuy && (
                    <div className="store-qty-stepper">
                      <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Diminuir quantidade">−</button>
                      <span>{qty}</span>
                      <button type="button" onClick={() => setQty((q) => Math.min(Math.max(1, stock.maxQuantity), q + 1))} aria-label="Aumentar quantidade">+</button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={!canBuy}
                    onClick={() => {
                      if (!canBuy) return;
                      if (addItem(product, isDigital ? 1 : qty, { openDrawer: true })) onClose();
                    }}
                    className="store-btn store-btn-primary store-quickview-cta"
                  >
                    {isDemo ? "Demonstração" : stock.state === "out" ? "Esgotado" : "Adicionar à sacola"}
                  </button>
                </>
              )}
            </div>

            <Link
              href={`/loja/produtos/${product.slug}`}
              onClick={onClose}
              className="store-quickview-more"
            >
              <span>Ver especificações completas</span>
              <IconArrowUpRight size={13} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return modalContent;
  return createPortal(modalContent, document.body);
}
