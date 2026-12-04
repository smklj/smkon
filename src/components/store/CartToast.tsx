"use client";

import { useCart } from "@/lib/store/cart-context";
import { IconBag, IconCheck, IconClose } from "@/components/store/StoreIcons";

export function CartToast() {
  const { lastAdded, itemCount, openCart, dismissToast, isCartOpen } = useCart();

  if (!lastAdded || isCartOpen) return null;

  return (
    <div className="store-cart-toast" role="status" aria-live="polite">
      <div className="store-cart-toast-icon" aria-hidden="true">
        <IconCheck size={15} />
      </div>

      <div className="store-cart-toast-body">
        <strong className="store-cart-toast-title">Adicionado à sacola</strong>
        <span className="store-cart-toast-sub">{lastAdded.name}</span>
      </div>

      <button
        type="button"
        onClick={openCart}
        className="store-btn store-btn-primary store-cart-toast-cta"
      >
        <IconBag size={13} />
        <span>Ver ({itemCount})</span>
      </button>

      <button
        type="button"
        onClick={dismissToast}
        aria-label="Fechar aviso"
        className="store-cart-toast-close"
      >
        <IconClose size={13} />
      </button>
    </div>
  );
}
