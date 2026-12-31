"use client";

import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { hasVariants } from "@/lib/commerce/variants";
import { affiliatePlatformMeta, isAffiliateProduct } from "@/lib/commerce/affiliate";
import { describeStock } from "@/lib/commerce/stock";
import { isDemoProductId } from "@/lib/store/catalog-source";
import { safeHttpUrl } from "@/lib/security/url-safety";
import { useSlidingPill } from "@/components/ui/SlidingPill";
import type { StoreProduct } from "@/lib/store/types";
import { IconArrowUpRight, IconClose, IconHeart, IconHistory } from "./StoreIcons";
import { useOverlayDialog, useSheetDrag } from "./useOverlayManager";

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

type DrawerTab = "salvos" | "recentes";

export function WishlistDrawer() {
  const {
    favorites,
    recentIds,
    isWishlistOpen,
    closeWishlist,
    toggleFavorite,
    clearRecent,
  } = useWishlist();
  const { addItem } = useCart();

  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const [isMobileSheet, setIsMobileSheet] = useState(false);
  const [tab, setTab] = useState<DrawerTab>("salvos");
  const [catalog, setCatalog] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 780px)");
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useOverlayDialog({
    id: "wishlist-drawer",
    open: isWishlistOpen,
    panelRef,
    onClose: closeWishlist,
  });

  useSheetDrag({
    sheetRef: panelRef,
    enabled: isWishlistOpen && isMobileSheet,
    direction: "down",
    onClose: closeWishlist,
  });

  const { containerRef, pillRef, sheenRef } = useSlidingPill({
    activeKey: isWishlistOpen ? tab : null,
    orientation: "horizontal",
    onScrubKey: (key) => {
      if (key === "salvos" || key === "recentes") setTab(key);
    },
    onCommitKey: (key) => {
      if (key === "salvos" || key === "recentes") setTab(key);
    },
  });

  useEffect(() => {
    if (!isWishlistOpen || catalog.length > 0) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/store/products?limite=60");
        const data = await res.json();
        if (active && res.ok && Array.isArray(data.products)) {
          setCatalog(data.products);
        }
      } catch {
        // Ignora falha temporária de rede
      } finally {
        if (active) setLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isWishlistOpen, catalog.length]);

  if (!isWishlistOpen) return null;

  const byId = new Map(catalog.map((p) => [p.id, p]));
  const targetIds = tab === "salvos" ? favorites : recentIds;
  const resolvedProducts = targetIds
    .map((id) => byId.get(id))
    .filter((p): p is StoreProduct => Boolean(p));

  return (
    <div className="store-drawer-overlay" data-store-portal="true" onClick={closeWishlist}>
      <aside
        ref={panelRef}
        className="store-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle-bar" data-sheet-drag-handle="true" aria-hidden="true">
          <span className="sheet-handle-pill" />
        </div>
        <div className="store-drawer-header" data-sheet-drag-handle="true">
          <h2 id={titleId} className="store-drawer-title">
            Sua Seleção
          </h2>
          <button
            type="button"
            onClick={closeWishlist}
            aria-label="Fechar janela"
            data-autofocus
            className="cart-close"
          >
            <IconClose size={18} />
          </button>
        </div>

        <div className="wdrawer-tabs-bar">
          <div ref={containerRef} className="store-pill-tabs-wrap wdrawer-tabs-wrap">
            <div ref={pillRef} className="store-pill-indicator" aria-hidden="true">
              <div ref={sheenRef} className="store-pill-indicator-sheen" />
            </div>
            <div className="store-pill-tabs-list wdrawer-tabs-list">
              <button
                type="button"
                data-sliding-key="salvos"
                onClick={() => setTab("salvos")}
                className={tab === "salvos" ? "store-pill-tab active" : "store-pill-tab"}
              >
                <IconHeart size={13} filled={tab === "salvos"} />
                <span>Salvos ({favorites.length})</span>
              </button>
              <button
                type="button"
                data-sliding-key="recentes"
                onClick={() => setTab("recentes")}
                className={tab === "recentes" ? "store-pill-tab active" : "store-pill-tab"}
              >
                <IconHistory size={13} />
                <span>Vistos ({recentIds.length})</span>
              </button>
            </div>
          </div>
        </div>

        {loading && resolvedProducts.length === 0 ? (
          <div className="wdrawer-empty">
            <p className="wdrawer-empty-sub">Carregando seleção...</p>
          </div>
        ) : resolvedProducts.length === 0 ? (
          <div className="wdrawer-empty">
            <span className="wdrawer-empty-icon" aria-hidden="true">
              {tab === "salvos" ? <IconHeart size={24} /> : <IconHistory size={24} />}
            </span>
            <h3 className="wdrawer-empty-title">
              {tab === "salvos" ? "Nenhum item favoritado" : "Nenhum produto visto recentemente"}
            </h3>
            <p className="wdrawer-empty-sub">
              {tab === "salvos"
                ? "Toque no coração de qualquer produto para guardar na sua seleção."
                : "Os produtos que você visitar aparecem aqui para retomada rápida."}
            </p>
            <Link
              href="/loja/produtos"
              onClick={closeWishlist}
              className="store-btn store-btn-primary store-btn-sm"
            >
              Explorar catálogo
            </Link>
          </div>
        ) : (
          <div className="store-drawer-items">
            {tab === "recentes" && recentIds.length > 0 && (
              <div className="wdrawer-clear-row">
                <button
                  type="button"
                  onClick={clearRecent}
                  className="cart-link"
                >
                  Limpar histórico
                </button>
              </div>
            )}

            {resolvedProducts.map((product) => {
              const isAffiliate = isAffiliateProduct(product);
              const affiliateMeta = isAffiliate ? affiliatePlatformMeta(product) : null;
              const affiliateHref = isAffiliate ? safeHttpUrl(product.affiliate_url) : null;
              const img = product.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER;
              const withVars = !isAffiliate && hasVariants(product.variant_option_names);
              const displayPriceCents =
                withVars && product.variant_summary?.minPriceCents != null
                  ? product.variant_summary.minPriceCents
                  : product.price_cents;
              const stock = describeStock(product);
              const isDemo = isDemoProductId(product.id);
              const inStock = withVars && product.variant_summary ? product.variant_summary.inStockCount > 0 : stock.purchasable;
              const canBuy = inStock && !isDemo && !isAffiliate;
              return (
                <div key={product.id} className="store-drawer-item">
                  <Link href={`/loja/produtos/${product.slug}`} onClick={closeWishlist} className="wdrawer-thumb-link">
                    <Image
                      src={img}
                      alt={product.name}
                      className="store-drawer-item-img"
                      width={72}
                      height={72}
                    />
                  </Link>
                  <div className="store-drawer-item-info">
                    <Link
                      href={`/loja/produtos/${product.slug}`}
                      onClick={closeWishlist}
                      className="store-drawer-item-title"
                    >
                      {product.name}
                    </Link>
                    <span className="store-drawer-item-price">{formatBRL(displayPriceCents)}</span>
                    {isAffiliate && affiliateMeta ? (
                      <span className="pcard-disclosure" style={{ fontSize: 11 }}>{affiliateMeta.disclosure}</span>
                    ) : null}

                    <div className="wdrawer-item-actions">
                      {isAffiliate && affiliateMeta ? (
                        affiliateHref ? (
                          <a
                            href={affiliateHref}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            className="wdrawer-action-pill is-shopee"
                          >
                            <span>{affiliateMeta.ctaLabel}</span>
                            <IconArrowUpRight size={11} />
                          </a>
                        ) : (
                          <span className="wdrawer-action-pill" aria-disabled="true">
                            Link indisponível
                          </span>
                        )
                      ) : withVars && canBuy ? (
                        <Link
                          href={`/loja/produtos/${product.slug}`}
                          onClick={closeWishlist}
                          className="wdrawer-action-pill"
                        >
                          <span>Escolher opções</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled={!canBuy}
                          onClick={() => {
                            if (!canBuy) return;
                            if (addItem(product, 1)) closeWishlist();
                          }}
                          className="wdrawer-action-pill is-solid"
                        >
                          <span>{isDemo ? "Demonstração" : stock.state === "out" ? "Esgotado" : "Adicionar à sacola"}</span>
                        </button>
                      )}

                      {tab === "salvos" && (
                        <button
                          type="button"
                          onClick={() => toggleFavorite(product.id)}
                          className="wdrawer-remove-btn"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
}
