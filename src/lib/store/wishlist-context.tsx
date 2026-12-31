"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

export type WishlistToastState = {
  message: string;
  productId?: string;
  previousValue?: boolean;
  isError?: boolean;
};

type WishlistContextValue = {
  favorites: string[];
  recentIds: string[];
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => void;
  trackView: (productId: string) => void;
  clearRecent: () => void;
  isWishlistOpen: boolean;
  openWishlist: () => void;
  closeWishlist: () => void;
  toast: WishlistToastState | null;
  undoToast: () => void;
  dismissToast: () => void;
};

const FAVORITES_KEY = "smkon_wishlist_v1";
const RECENT_KEY = "smkon_recent_v1";

function readStoredList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeStoredList(key: string, values: string[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(values));
    return true;
  } catch {
    return false;
  }
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [toast, setToast] = useState<WishlistToastState | null>(null);

  const favoritesRef = useRef<string[]>([]);
  const pendingRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  // Hidrata favoritos salvos apenas no cliente após montagem para evitar hydration mismatch SSR.
  // Os vistos recentes ficam só em memória: recarregar a página limpa a faixa "Continuar de onde você parou".
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const storedFavs = readStoredList(FAVORITES_KEY);
      favoritesRef.current = storedFavs;
      setFavorites(storedFavs);
      try {
        window.localStorage.removeItem(RECENT_KEY);
      } catch {
        // Ignora armazenamento indisponível/bloqueado.
      }
      setRecentIds([]);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((next: WishlistToastState) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(next);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const toggleFavorite = useCallback(
    (productId: string) => {
      if (!productId || pendingRef.current.has(productId)) return;
      pendingRef.current.add(productId);

      const prev = favoritesRef.current;
      const wasFav = prev.includes(productId);
      const next = wasFav ? prev.filter((id) => id !== productId) : [...prev, productId];

      // Atualização otimista com rollback imediato caso o armazenamento falhe
      favoritesRef.current = next;
      setFavorites(next);

      const persisted = writeStoredList(FAVORITES_KEY, next);
      if (!persisted) {
        favoritesRef.current = prev;
        setFavorites(prev);
        showToast({
          message: "Não foi possível salvar os favoritos neste navegador.",
          isError: true,
        });
      } else {
        showToast({
          message: wasFav ? "Removido dos favoritos" : "Salvo nos favoritos",
          productId,
          previousValue: wasFav,
        });
      }

      window.setTimeout(() => {
        pendingRef.current.delete(productId);
      }, 120);
    },
    [showToast],
  );

  const undoToast = useCallback(() => {
    if (!toast?.productId || typeof toast.previousValue !== "boolean") {
      dismissToast();
      return;
    }
    const { productId, previousValue } = toast;
    const prev = favoritesRef.current;
    const next = previousValue
      ? prev.includes(productId)
        ? prev
        : [...prev, productId]
      : prev.filter((id) => id !== productId);
    favoritesRef.current = next;
    setFavorites(next);
    if (!writeStoredList(FAVORITES_KEY, next)) {
      favoritesRef.current = prev;
      setFavorites(prev);
    }
    dismissToast();
  }, [toast, dismissToast]);

  const trackView = useCallback((productId: string) => {
    if (!productId) return;
    setRecentIds((prev) => {
      const filtered = prev.filter((id) => id !== productId);
      return [productId, ...filtered].slice(0, 8);
    });
  }, []);

  const clearRecent = useCallback(() => {
    setRecentIds([]);
  }, []);

  const isFavorite = useCallback((productId: string) => favorites.includes(productId), [favorites]);

  const value = useMemo<WishlistContextValue>(
    () => ({
      favorites,
      recentIds,
      isFavorite,
      toggleFavorite,
      trackView,
      clearRecent,
      isWishlistOpen,
      openWishlist: () => setIsWishlistOpen(true),
      closeWishlist: () => setIsWishlistOpen(false),
      toast,
      undoToast,
      dismissToast,
    }),
    [
      favorites,
      recentIds,
      isFavorite,
      toggleFavorite,
      trackView,
      clearRecent,
      isWishlistOpen,
      toast,
      undoToast,
      dismissToast,
    ],
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * Favoritos vêm do aparelho: no HTML do servidor e na hidratação a lista é vazia, para o
 * coração do card e o contador não divergirem do servidor (React #418) quando o Suspense da
 * loja hidrata depois do provedor. Logo depois o componente redesenha com a lista real.
 */
export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  const isClient = useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);
  const fallback = useMemo<WishlistContextValue | null>(
    () =>
      ctx
        ? {
            ...ctx,
            favorites: [],
            recentIds: [],
            isFavorite: () => false,
            isWishlistOpen: false,
            toast: null,
          }
        : null,
    [ctx],
  );
  if (ctx && fallback) return isClient ? ctx : fallback;
  if (!ctx) {
    return {
      favorites: [],
      recentIds: [],
      isFavorite: () => false,
      toggleFavorite: () => {},
      trackView: () => {},
      clearRecent: () => {},
      isWishlistOpen: false,
      openWishlist: () => {},
      closeWishlist: () => {},
      toast: null,
      undoToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}
