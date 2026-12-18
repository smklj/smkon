"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { buildCartLine, cartLineKey, mergeCartLine, parseStoredCart, setCartLineQuantity, upsertCartLine } from "@/lib/commerce/cart-lines";
import {
  cartTotals,
  freeShippingProgress,
  physicalSignature,
  reconcileCart,
  shippingStillValid,
  type CartChange,
  type FreeShippingProgress,
} from "@/lib/commerce/cart";
import type { ProductVariant } from "@/lib/commerce/variants";
import { trackFunnelEvent } from "@/lib/analytics/browser";
import type { CartItem, ShippingOption, StoreCouponInfo, StoreProduct } from "./types";

export { cartLineKey };

type CartToastPayload = {
  name: string;
  imageUrl: string;
  quantity: number;
  nonce: number;
};

/** Estado da última conferência com o catálogo (`/api/store/cart`). */
export type CartCheck = {
  status: "idle" | "checking" | "ok" | "unavailable";
  /** Mudanças da última conferência, para a tela avisar (some quando o cliente dispensa). */
  changes: CartChange[];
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
  /** Mescla linhas restauradas sem somar novamente quando o link é aberto mais de uma vez. */
  mergeLines: (lines: CartItem[]) => void;
  coupon: StoreCouponInfo | null;
  setCoupon: (coupon: StoreCouponInfo | null) => void;
  /** Motivo do último cupom retirado automaticamente (expirou, limite de uso...). */
  couponNotice: string | null;
  dismissCouponNotice: () => void;
  shippingOption: ShippingOption | null;
  setShippingOption: (option: ShippingOption | null) => void;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  itemCount: number;
  hasPhysical: boolean;
  hasDigital: boolean;
  /** Quanto falta no subtotal para o cupom aplicado valer. */
  couponMissingCents: number;
  /** Mínimo de frete grátis de `store_settings` (null = a loja não oferece). */
  freeShippingMinCents: number | null;
  freeShipping: FreeShippingProgress | null;
  check: CartCheck;
  /** Confere a sacola com o catálogo agora (ignora se conferiu há pouco, salvo `force`). */
  refreshCart: (force?: boolean) => void;
  dismissChanges: () => void;
  crossSell: StoreProduct[];
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  lastAdded: CartToastPayload | null;
  dismissToast: () => void;
};

const CartContext = createContext<CartContextType | null>(null);

const STORAGE_KEY = "smkon_cart_v1";
const COUPON_STORAGE_KEY = "smkon_cart_coupon_v1";
/** v2 guarda a cotação junto com o pacote para o qual foi feita (v1 não tinha e é descartada). */
const SHIPPING_STORAGE_KEY = "smkon_cart_shipping_v2";
const CHECK_INTERVAL_MS = 20_000;

type StoredShipping = { option: ShippingOption; signature: string };

function parseStoredShipping(raw: unknown): StoredShipping | null {
  const value = raw as Partial<StoredShipping> | null;
  if (!value || typeof value.signature !== "string" || !value.option || typeof value.option.serviceId !== "string") return null;
  if (!Number.isFinite(value.option.priceCents)) return null;
  return { option: value.option, signature: value.signature };
}

function parseStoredCoupon(raw: unknown): StoreCouponInfo | null {
  const value = raw as Partial<StoreCouponInfo> | null;
  if (!value || typeof value.code !== "string" || !Number.isFinite(value.discountValue)) return null;
  if (value.discountType !== "percentage" && value.discountType !== "fixed") return null;
  return value as StoreCouponInfo;
}

export function CartProvider({
  children,
  freeShippingMinCents = null,
}: {
  children: React.ReactNode;
  freeShippingMinCents?: number | null;
}) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [coupon, setCouponState] = useState<StoreCouponInfo | null>(null);
  const [couponNotice, setCouponNotice] = useState<string | null>(null);
  const [shipping, setShipping] = useState<StoredShipping | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [lastAdded, setLastAdded] = useState<CartToastPayload | null>(null);
  const [check, setCheck] = useState<CartCheck>({ status: "idle", changes: [] });
  const [crossSell, setCrossSell] = useState<StoreProduct[]>([]);

  const itemsRef = useRef<CartItem[]>(items);
  const lastCheckRef = useRef<{ at: number; key: string } | null>(null);
  const checkAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Carrega estado persistido após hidratação SSR para evitar mismatch React #418
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const storedItems = window.localStorage.getItem(STORAGE_KEY);
        if (storedItems) setItems(parseStoredCart(JSON.parse(storedItems)));
        const storedCoupon = window.localStorage.getItem(COUPON_STORAGE_KEY);
        if (storedCoupon) setCouponState(parseStoredCoupon(JSON.parse(storedCoupon)));
        const storedShipping = window.localStorage.getItem(SHIPPING_STORAGE_KEY);
        if (storedShipping) setShipping(parseStoredShipping(JSON.parse(storedShipping)));
        window.localStorage.removeItem("smkon_cart_shipping_v1");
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
      if (shipping) window.localStorage.setItem(SHIPPING_STORAGE_KEY, JSON.stringify(shipping));
      else window.localStorage.removeItem(SHIPPING_STORAGE_KEY);
    } catch {
      // Ignora erro de storage
    }
  }, [shipping, hydrated]);

  useEffect(() => {
    if (!lastAdded) return;
    const t = window.setTimeout(() => setLastAdded(null), 3600);
    return () => window.clearTimeout(t);
  }, [lastAdded]);

  const totals = cartTotals(items, coupon, shipping?.option ?? null);

  // Cotação feita para outro pacote, ou "frete grátis" abaixo do mínimo, deixa de valer.
  const shippingValid = shippingStillValid(
    shipping?.option ?? null,
    shipping?.signature ?? null,
    items,
    totals.subtotalCents,
    freeShippingMinCents,
  );
  useEffect(() => {
    if (!hydrated || shippingValid) return;
    const t = window.setTimeout(() => setShipping(null), 0);
    return () => window.clearTimeout(t);
  }, [hydrated, shippingValid]);
  const shippingOption = shippingValid ? (shipping?.option ?? null) : null;
  const effectiveTotals = shippingValid ? totals : cartTotals(items, coupon, null);

  const setShippingOption = useCallback((option: ShippingOption | null) => {
    setShipping(option ? { option, signature: physicalSignature(itemsRef.current) } : null);
  }, []);

  const setCoupon = useCallback((next: StoreCouponInfo | null) => {
    setCouponState(next);
    setCouponNotice(null);
  }, []);

  // Cupom aplicado é conferido de novo no servidor quando o subtotal muda (expira, limite de
  // usos). Abaixo do mínimo ele fica guardado com o aviso de quanto falta, sem desconto.
  const couponCode = coupon?.code ?? null;
  const couponActive = Boolean(coupon) && totals.couponMissingCents === 0;
  const subtotalForCoupon = totals.subtotalCents;
  useEffect(() => {
    if (!hydrated || !couponCode || !couponActive || subtotalForCoupon <= 0) return;
    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/store/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: couponCode, subtotalCents: subtotalForCoupon }),
          signal: controller.signal,
        });
        if (res.status === 429 || res.status >= 500) return; // sem resposta confiável: mantém
        const data = (await res.json()) as { valid?: boolean; coupon?: StoreCouponInfo; reason?: string };
        if (data.valid && data.coupon) {
          const fresh = data.coupon;
          setCouponState((prev) =>
            prev && prev.code === fresh.code &&
            (prev.discountValue !== fresh.discountValue || prev.discountType !== fresh.discountType || prev.minOrderCents !== fresh.minOrderCents)
              ? fresh
              : prev,
          );
        } else {
          setCouponState((prev) => (prev && prev.code === couponCode ? null : prev));
          setCouponNotice(`Cupom ${couponCode} retirado: ${data.reason ?? "não vale mais."}`);
        }
      } catch {
        // Rede caiu ou a conferência foi cancelada: o checkout confere de novo.
      }
    }, 500);
    return () => {
      controller.abort();
      window.clearTimeout(t);
    };
  }, [hydrated, couponCode, couponActive, subtotalForCoupon]);

  const refreshCart = useCallback((force = false) => {
    const current = itemsRef.current;
    if (current.length === 0) {
      setCrossSell([]);
      return;
    }
    const key = current.map((i) => cartLineKey(i)).sort().join(",");
    const last = lastCheckRef.current;
    if (!force && last && last.key === key && Date.now() - last.at < CHECK_INTERVAL_MS) return;
    lastCheckRef.current = { at: Date.now(), key };

    checkAbortRef.current?.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;
    setCheck((prev) => ({ ...prev, status: "checking" }));

    void (async () => {
      try {
        const res = await fetch("/api/store/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: current.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null })) }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { products?: StoreProduct[]; crossSell?: StoreProduct[] };
        const products = Array.isArray(data.products) ? data.products : [];
        // Refaz sobre a sacola de agora (o cliente pode ter mexido enquanto a conferência ia).
        // Só as linhas enviadas são refeitas: o que entrou depois fica para a próxima conferência.
        const result = reconcileCart(itemsRef.current, products, new Set(current.map((i) => i.productId)));
        setItems(result.items);
        setCrossSell(Array.isArray(data.crossSell) ? data.crossSell : []);
        setCheck((prev) => ({
          status: "ok",
          changes: result.changes.length > 0 ? result.changes : prev.changes,
        }));
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        lastCheckRef.current = null;
        setCheck((prev) => ({ ...prev, status: "unavailable" }));
      }
    })();
  }, []);

  // Primeira conferência logo depois de ler a sacola salva no aparelho.
  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => refreshCart(true), 0);
    return () => window.clearTimeout(t);
  }, [hydrated, refreshCart]);

  const addItem = useCallback(
    (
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
      trackFunnelEvent("add_to_cart", [
        { product_id: line.item.productId, variant_id: line.item.variantId ?? null, quantity: line.item.quantity },
      ]);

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
    },
    [],
  );

  const removeItem = useCallback((lineKey: string) => {
    setItems((prev) => prev.filter((i) => cartLineKey(i) !== lineKey));
  }, []);

  const updateQuantity = useCallback((lineKey: string, quantity: number) => {
    setItems((prev) => setCartLineQuantity(prev, lineKey, quantity));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    setCouponState(null);
    setShipping(null);
    setCrossSell([]);
    setCheck({ status: "idle", changes: [] });
  }, []);

  const mergeLines = useCallback((lines: CartItem[]) => {
    setItems((prev) => lines.reduce((current, line) => upsertCartLine(current, line), prev));
  }, []);

  const openCart = useCallback(() => {
    setLastAdded(null);
    setIsCartOpen(true);
  }, []);
  const closeCart = useCallback(() => setIsCartOpen(false), []);
  const dismissToast = useCallback(() => setLastAdded(null), []);
  const dismissChanges = useCallback(() => setCheck((prev) => ({ ...prev, changes: [] })), []);
  const dismissCouponNotice = useCallback(() => setCouponNotice(null), []);

  // Sugestão que entrou na sacola sai da lista na hora.
  const visibleCrossSell = useMemo(() => {
    const inCart = new Set(items.map((i) => i.productId));
    return crossSell.filter((p) => !inCart.has(p.id));
  }, [crossSell, items]);

  const value: CartContextType = {
        items,
        hydrated,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        mergeLines,
        coupon,
        setCoupon,
        couponNotice,
        dismissCouponNotice,
        shippingOption,
        setShippingOption,
        subtotalCents: effectiveTotals.subtotalCents,
        discountCents: effectiveTotals.discountCents,
        shippingCents: effectiveTotals.shippingCents,
        totalCents: effectiveTotals.totalCents,
        itemCount: effectiveTotals.itemCount,
        hasPhysical: effectiveTotals.hasPhysical,
        hasDigital: effectiveTotals.hasDigital,
        couponMissingCents: effectiveTotals.couponMissingCents,
        freeShippingMinCents,
        freeShipping: freeShippingProgress(effectiveTotals.subtotalCents, freeShippingMinCents, effectiveTotals.hasPhysical),
        check,
        refreshCart,
        dismissChanges,
        crossSell: visibleCrossSell,
        isCartOpen,
        openCart,
        closeCart,
        lastAdded,
        dismissToast,
      };

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * O que o servidor desenhou: sacola vazia e ainda não lida. Componentes dentro do Suspense da
 * loja hidratam depois do provedor; se lessem a sacola real já no primeiro render, o HTML
 * divergiria do servidor (React #418 no badge do cabeçalho, no carrinho e no checkout).
 */
function serverView(ctx: CartContextType): CartContextType {
  return {
    ...ctx,
    items: [],
    hydrated: false,
    coupon: null,
    couponNotice: null,
    shippingOption: null,
    subtotalCents: 0,
    discountCents: 0,
    shippingCents: 0,
    totalCents: 0,
    itemCount: 0,
    hasPhysical: false,
    hasDigital: false,
    couponMissingCents: 0,
    freeShipping: null,
    check: { status: "idle", changes: [] },
    crossSell: [],
    isCartOpen: false,
    lastAdded: null,
  };
}

export function useCart(): CartContextType {
  const ctx = useContext(CartContext);
  // Durante a hidratação `useSyncExternalStore` devolve o valor do servidor (false); logo depois,
  // o do cliente (true) e o componente redesenha com a sacola real.
  const isClient = useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);
  const fallback = useMemo(() => (ctx ? serverView(ctx) : null), [ctx]);
  if (!ctx || !fallback) throw new Error("useCart must be used within CartProvider");
  return isClient ? ctx : fallback;
}

/** Sacola lida do aparelho e segura para desenhar (L0 P0-7): false no HTML do servidor e na hidratação. */
export function useCartReady(): boolean {
  return useCart().hydrated;
}
