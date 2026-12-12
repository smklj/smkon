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
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [saved, setSaved] = useState<CartItem | null>(null);

  const close = useCallback(() => {
    closeCart();
    setSaved(null);
  }, [closeCart]);

  // Ao abrir: confere a sacola, prende o foco e trava o fundo. Ao fechar: devolve o foco.
  useEffect(() => {
    if (!isCartOpen) return;
    refreshCart();
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      const target = returnFocusRef.current;
      if (target && document.contains(target)) target.focus();
    };
  }, [isCartOpen, close, refreshCart]);

  if (!isCartOpen) return null;

  const empty = items.length === 0;

  return (
    <div className="cart-root">
      <div className="cart-scrim" onClick={close} aria-hidden="true" />
      <div ref={panelRef} className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="cart-drawer-head">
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
