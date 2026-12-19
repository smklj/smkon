"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cartLineKey, useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { CouponBox } from "@/components/store/CouponBox";
import { CartLine } from "@/components/store/CartLine";
import { CartCrossSell, CartNotices, CartTotalsList, FreeShippingBar } from "@/components/store/CartParts";
import type { CartItem } from "@/lib/store/types";
import { IconClose } from "@/components/store/StoreIcons";
import { useOverlayDialog, useSheetDrag } from "@/components/store/useOverlayManager";

/**
 * Sacola em drawer (L3): lateral no desktop, folha inteira no celular. Confere estoque e preço
 * ao abrir, mostra o que mudou, barra de frete grátis com o mínimo da loja, cupom recolhido,
 * "salvar para depois" (favoritos) e até 3 sugestões da mesma categoria.
 */
export function CartDrawer() {
  const { items, isCartOpen, closeCart, refreshCart, hasPhysical, itemCount, check } = useCart();
  const { favorites, openWishlist } = useWishlist();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<CartItem | null>(null);
  const [isMobileSheet, setIsMobileSheet] = useState(false);

  const close = useCallback(() => {
    closeCart();
    setSaved(null);
  }, [closeCart]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 780px)");
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!isCartOpen) return;
    refreshCart();
  }, [isCartOpen, refreshCart]);

  useOverlayDialog({
    id: "cart-drawer",
    open: isCartOpen,
    panelRef,
    onClose: close,
  });

  useSheetDrag({
    sheetRef: panelRef,
    enabled: isCartOpen && isMobileSheet,
    direction: "down",
    onClose: close,
  });

  if (!isCartOpen) return null;

  const empty = items.length === 0;

  return (
    <div className="cart-root" data-store-portal="true">
      <div className="cart-scrim" onClick={close} aria-hidden="true" />
      <div ref={panelRef} className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle-bar" data-sheet-drag-handle="true" aria-hidden="true">
          <span className="sheet-handle-pill" />
        </div>
        <header className="cart-drawer-head" data-sheet-drag-handle="true">
          <h2 id={titleId}>
            Sacola {itemCount > 0 && <span className="cart-muted">({itemCount})</span>}
          </h2>
          <button type="button" className="cart-close" onClick={close} aria-label="Fechar sacola" data-autofocus>
            <IconClose size={18} />
          </button>
        </header>

        <div className="cart-drawer-body">
          <CartNotices />

          {saved && (
            <div className="cart-notice" role="status">
              <p>
                {saved.name} foi para os favoritos.
              </p>
              <button
                type="button"
                className="cart-link"
                onClick={() => {
                  close();
                  openWishlist();
                }}
              >
                Ver favoritos
              </button>
            </div>
          )}

          {empty ? (
            <div className="cart-empty">
              <p className="cart-empty-title">Sua sacola está vazia</p>
              {check.changes.length === 0 && (
                <p className="cart-muted">Os produtos que você adicionar aparecem aqui, com o frete e o total.</p>
              )}
              <div className="cart-empty-actions">
                <Link href="/loja/produtos" onClick={close} className="cart-btn cart-btn-primary">
                  Ver produtos
                </Link>
                {favorites.length > 0 && (
                  <button
                    type="button"
                    className="cart-btn"
                    onClick={() => {
                      close();
                      openWishlist();
                    }}
                  >
                    Ver favoritos ({favorites.length})
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <FreeShippingBar />
              <ul className="cart-lines" aria-label="Itens da sacola">
                {items.map((item) => (
                  <CartLine key={cartLineKey(item)} item={item} variant="drawer" onNavigate={close} onSavedForLater={setSaved} />
                ))}
              </ul>
              <CouponBox />
              <CartCrossSell onNavigate={close} />
            </>
          )}
        </div>

        {!empty && (
          <footer className="cart-drawer-foot">
            <CartTotalsList shippingPendingLabel="calcule na sacola ou no checkout" />
            <Link href="/loja/checkout" onClick={close} className="cart-btn cart-btn-primary cart-btn-block">
              Finalizar compra
            </Link>
            <Link href="/loja/carrinho" onClick={close} className="cart-btn cart-btn-block">
              {hasPhysical ? "Ver sacola e calcular frete" : "Ver sacola"}
            </Link>
            <p className="cart-foot-note">Pix, cartão ou boleto na próxima etapa.</p>
          </footer>
        )}
      </div>
    </div>
  );
}
