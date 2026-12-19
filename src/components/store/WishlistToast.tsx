"use client";

import { useWishlist } from "@/lib/store/wishlist-context";
import { useCart } from "@/lib/store/cart-context";
import { IconClose } from "@/components/store/StoreIcons";

export function WishlistToast() {
  const { toast, undoToast, dismissToast, isWishlistOpen } = useWishlist();
  const { isCartOpen } = useCart();

  if (!toast || isWishlistOpen || isCartOpen) return null;

  return (
    <div
      className="store-wishlist-toast"
      role={toast.isError ? "alert" : "status"}
      aria-live={toast.isError ? "assertive" : "polite"}
      data-store-portal="true"
    >
      <span>{toast.message}</span>
      {toast.productId && !toast.isError && (
        <button type="button" className="store-wishlist-undo" onClick={undoToast}>
          Desfazer
        </button>
      )}
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Fechar aviso de favoritos"
        className="store-cart-toast-close"
      >
        <IconClose size={13} />
      </button>
    </div>
  );
}
