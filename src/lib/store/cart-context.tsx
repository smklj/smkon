"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { buildCartLine, cartLineKey, mergeCartLine, parseStoredCart, setCartLineQuantity } from "@/lib/commerce/cart-lines";
import type { ProductVariant } from "@/lib/commerce/variants";
import type { CartItem, ShippingOption, StoreCouponInfo, StoreProduct } from "./types";

export { cartLineKey };

type CartToastPayload = {
  name: string;
  imageUrl: string;
  quantity: number;
  nonce: number;
};

type CartContextType = {
  items: CartItem[];
  hydrated: boolean;
  /** Devolve false quando o item não pode ir ao carrinho (ex.: falta escolher a variação). */
  addItem: (
    product: StoreProduct,
    quantity?: number,
    options?: { openDrawer?: boolean; variant?: ProductVariant | null },
  ) => boolean;
  /** `lineKey` = cartLineKey(item): produto + variação. */
  removeItem: (lineKey: string) => void;
  updateQuantity: (lineKey: string, quantity: number) => void;
  clearCart: () => void;
  coupon: StoreCouponInfo | null;
  setCoupon: (coupon: StoreCouponInfo | null) => void;
  shippingOption: ShippingOption | null;
  setShippingOption: (option: ShippingOption | null) => void;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  itemCount: number;
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  lastAdded: CartToastPayload | null;
  dismissToast: () => void;
};

const CartContext = createContext<CartContextType | null>(null);

const STORAGE_KEY = "smkon_cart_v1";
const COUPON_STORAGE_KEY = "smkon_cart_coupon_v1";
const SHIPPING_STORAGE_KEY = "smkon_cart_shipping_v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [coupon, setCoupon] = useState<StoreCouponInfo | null>(null);
  const [shippingOption, setShippingOption] = useState<ShippingOption | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [lastAdded, setLastAdded] = useState<CartToastPayload | null>(null);

  // Carrega estado persistido após hidratação SSR para evitar mismatch React #418
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const storedItems = window.localStorage.getItem(STORAGE_KEY);
        if (storedItems) {
          setItems(parseStoredCart(JSON.parse(storedItems)));
        }
        const storedCoupon = window.localStorage.getItem(COUPON_STORAGE_KEY);
        if (storedCoupon) {
          setCoupon(JSON.parse(storedCoupon));
        }
        const storedShipping = window.localStorage.getItem(SHIPPING_STORAGE_KEY);
        if (storedShipping) {
          setShippingOption(JSON.parse(storedShipping));
        }
      } catch {
        // Ignora erro de localStorage corrompido
      } finally {
        setHydrated(true);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignora erro de quota
    }
  }, [items, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (coupon) window.localStorage.setItem(COUPON_STORAGE_KEY, JSON.stringify(coupon));
      else window.localStorage.removeItem(COUPON_STORAGE_KEY);
    } catch {
      // Ignora erro de storage
    }
  }, [coupon, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (shippingOption) window.localStorage.setItem(SHIPPING_STORAGE_KEY, JSON.stringify(shippingOption));
      else window.localStorage.removeItem(SHIPPING_STORAGE_KEY);
    } catch {
      // Ignora erro de storage
    }
  }, [shippingOption, hydrated]);

  useEffect(() => {
    if (!lastAdded) return;
    const t = window.setTimeout(() => setLastAdded(null), 3600);
    return () => window.clearTimeout(t);
  }, [lastAdded]);

  const addItem = (
    product: StoreProduct,
    quantity = 1,
    options?: { openDrawer?: boolean; variant?: ProductVariant | null },
  ): boolean => {
    // Produtos Shopee/afiliados externos abrem direto o link oficial
    if (product.fulfillment_mode === "external_affiliate") {
      if (product.affiliate_url) window.open(product.affiliate_url, "_blank", "noopener,noreferrer");
      return false;
    }

    const line = buildCartLine(product, options?.variant ?? null, quantity);
    if (!line.ok) return false;

    setItems((prev) => mergeCartLine(prev, line.item));

    if (options?.openDrawer) {
      setIsCartOpen(true);
    } else {
      setLastAdded({
        name: line.item.variantLabel ? `${product.name} (${line.item.variantLabel})` : product.name,
        imageUrl: line.item.imageUrl,
        quantity: line.item.quantity,
        nonce: Date.now(),
      });
    }
    return true;
  };

  const removeItem = (lineKey: string) => {
    setItems((prev) => prev.filter((i) => cartLineKey(i) !== lineKey));
  };

  const updateQuantity = (lineKey: string, quantity: number) => {
    setItems((prev) => setCartLineQuantity(prev, lineKey, quantity));
  };

  const clearCart = () => {
    setItems([]);
    setCoupon(null);
    setShippingOption(null);
  };

  const openCart = () => {
    setLastAdded(null);
    setIsCartOpen(true);
  };
  const closeCart = () => setIsCartOpen(false);
  const dismissToast = () => setLastAdded(null);

  const subtotalCents = items.reduce((acc, i) => acc + i.priceCents * i.quantity, 0);

  let discountCents = 0;
  if (coupon) {
    if (coupon.discountType === "percentage") {
      discountCents = Math.round((subtotalCents * coupon.discountValue) / 100);
    } else {
      discountCents = Math.min(coupon.discountValue, subtotalCents);
    }
  }

  // Verifica se o frete é aplicável (se houver pelo menos um produto físico)
  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const shippingCents = hasPhysical && shippingOption ? shippingOption.priceCents : 0;

  const totalCents = Math.max(0, subtotalCents - discountCents + shippingCents);
  const itemCount = items.reduce((acc, i) => acc + i.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        hydrated,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        coupon,
        setCoupon,
        shippingOption,
        setShippingOption,
        subtotalCents,
        discountCents,
        shippingCents,
        totalCents,
        itemCount,
        isCartOpen,
        openCart,
        closeCart,
        lastAdded,
        dismissToast,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
