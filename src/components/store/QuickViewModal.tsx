"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/lib/store/cart-context";
import type { StoreProduct } from "@/lib/store/types";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { IconArrowUpRight, IconCheck, IconClose, IconZap } from "./StoreIcons";
import { formatBRL, interestFreeOffer } from "@/lib/commerce/pricing";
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
  const isShopee = product.fulfillment_mode === "external_affiliate";
  const isDigital = product.fulfillment_mode === "internal_digital";
  const imageUrl = product.image_urls[0] || null;
  const paymentTerms = usePaymentTerms();
  const isDemo = isDemoProductId(product.id);
  const stock = describeStock(product);
  const canBuy = stock.purchasable && !isDemo;
  const installments = isShopee ? null : interestFreeOffer(product.price_cents, paymentTerms);

  return (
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
          <IconClose size={18} />
        </button>

        <div className="store-quickview-grid">
          <div className="store-quickview-media">
            {imageUrl ? (
              <Image
                src={imageUrl}
                alt={product.name}
                width={420}
                height={420}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <span className="store-card-image-empty">Sem foto cadastrada</span>
            )}
          </div>

          <div className="store-quickview-info">
            <span className="store-card-category">{product.category}</span>
            <h2 style={{ fontSize: "20px", fontWeight: 700, color: "var(--store-text)", lineHeight: 1.3 }}>
              {product.name}
            </h2>


            <div style={{ margin: "4px 0" }}>
              {product.compare_at_price_cents && product.compare_at_price_cents > product.price_cents && (
                <div className="store-compare-price">{formatBRL(product.compare_at_price_cents)}</div>
              )}
              <div style={{ fontSize: "26px", fontWeight: 800, color: "var(--store-text)" }}>
                {formatBRL(product.price_cents)}
              </div>
              {installments && (
                <div style={{ fontSize: "12px", color: "var(--store-success)", fontWeight: 600 }}>
                  ou {installments.count}x de {formatBRL(installments.installmentCents)} sem juros
                </div>
              )}
            </div>

            <p style={{ fontSize: "13px", color: "var(--store-muted)", lineHeight: 1.55 }}>
              {product.short_description || product.description || "Produto selecionado no catálogo oficial SMKON."}
            </p>

            <div style={{ fontSize: "12px", color: "var(--store-muted)", display: "flex", alignItems: "center", gap: "6px" }}>
              {isDigital ? (
                <>
                  <IconZap size={14} />
                  <span>Liberação automática imediata após pagamento</span>
                </>
              ) : (
                <>
                  <IconCheck size={14} />
                  <span>
                    {isShopee ? "Compra finalizada no site oficial Shopee" : "Envio rastreado para todo o Brasil"}
                  </span>
                </>
              )}
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "auto", paddingTop: "12px" }}>
              {isShopee ? (
                <a
                  href={safeHttpUrl(product.affiliate_url) || "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="store-btn store-btn-shopee"
                  style={{ flex: 1 }}
                >
                  <span>Comprar na Shopee</span>
                  <IconArrowUpRight size={14} />
                </a>
              ) : hasVariants(product.variant_option_names) && canBuy ? (
                <Link
                  href={`/loja/produtos/${product.slug}`}
                  onClick={onClose}
                  className="store-btn store-btn-primary"
                  style={{ flex: 1 }}
                >
                  Escolher {product.variant_option_names.join(" e ").toLowerCase()}
                </Link>
              ) : (
                <>
                  <div className="store-qty-stepper">
                    <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))}>-</button>
                    <span>{qty}</span>
                    <button type="button" onClick={() => setQty((q) => Math.min(Math.max(1, stock.maxQuantity), q + 1))}>+</button>
                  </div>
                  <button
                    type="button"
                    disabled={!canBuy}
                    onClick={() => {
                      if (!canBuy) return;
                      if (addItem(product, qty, { openDrawer: true })) onClose();
                    }}
                    className="store-btn store-btn-primary"
                    style={{ flex: 1 }}
                  >
                    {isDemo ? "Demonstração" : stock.state === "out" ? "Esgotado" : "Adicionar ao Carrinho"}
                  </button>
                </>
              )}
            </div>

            <Link
              href={`/loja/produtos/${product.slug}`}
              onClick={onClose}
              style={{ fontSize: "12px", color: "var(--store-accent)", textDecoration: "none", textAlign: "center" }}
            >
              Ver especificações completas →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
