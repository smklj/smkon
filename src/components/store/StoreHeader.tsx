"use client";

import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { Logo } from "@/components/brand/Logo";
import { formatBRL } from "@/lib/commerce/pricing";
import type { StoreProduct, StoreSettings } from "@/lib/store/types";
import { affiliatePlatformMeta, isAffiliateProduct } from "@/lib/commerce/affiliate";
import { useOverlayDialog, useSheetDrag } from "./useOverlayManager";
import { SmkDrawerBrand, SmkMenuButton } from "./SmkMenuButton";
import {
  IconArrowUpRight,
  IconBag,
  IconChevronRight,
  IconClose,
  IconCode,
  IconHeart,
  IconHistory,
  IconMessage,
  IconPackage,
  IconSearch,
  IconStar,
  IconTruck,
  IconZap,
} from "./StoreIcons";

const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const RECENT_SEARCHES_KEY = "smkon_recent_searches_v1";

type SearchScope = "todos" | "fisico" | "digital" | "afiliado";

const SCOPE_OPTIONS: Array<{ key: SearchScope; label: string }> = [
  { key: "todos", label: "Todos" },
  { key: "fisico", label: "Produtos Físicos" },
  { key: "digital", label: "Infoprodutos" },
  { key: "afiliado", label: "Achados da Shopee" },
];

const QUICK_CATEGORIES = [
  { label: "Produtos Físicos", href: "/loja/produtos?tipo=fisico" },
  { label: "Infoprodutos", href: "/loja/produtos?tipo=digital" },
  { label: "Achados da Shopee", href: "/loja/produtos?tipo=afiliado" },
  { label: "Catálogos", href: "/loja/produtos" },
  { label: "Sites & APIs", href: "/loja/orcamentos" },
];

function resolveActiveKey(pathname: string, tipo: string | null): string {
  if (pathname === "/" || pathname === "/loja") return "home";
  if (pathname.startsWith("/loja/orcamentos")) return "orcamentos";
  if (pathname.startsWith("/loja/rastrear") || pathname.startsWith("/loja/pedido")) return "rastrear";
  if (pathname.startsWith("/loja/suporte")) return "suporte";
  if (pathname.startsWith("/loja/produtos")) {
    if (tipo === "fisico" || tipo === "hardware") return "fisico";
    if (tipo === "digital") return "digital";
    if (tipo === "afiliado" || tipo === "shopee") return "afiliado";
    return "todos";
  }
  return "home";
}

export function StoreHeader({ settings }: { settings: StoreSettings }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeKey = resolveActiveKey(pathname, searchParams.get("tipo"));
  const router = useRouter();
  const listboxId = useId();
  const mobileListboxId = useId();
  const mobileSearchDialogId = useId();

  const { itemCount, openCart } = useCart();
  const { favorites, openWishlist, trackView } = useWishlist();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [scope, setScope] = useState<SearchScope>("todos");
  const [results, setResults] = useState<StoreProduct[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const headerRef = useRef<HTMLElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileSearchDialogRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const closeSearch = useCallback(() => {
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setSelectedIndex(-1);
  }, []);
  const openMobileSearch = useCallback(() => {
    setMobileSearchOpen(true);
    setSearchFocused(true);
  }, []);

  useOverlayDialog({
    id: "mobile-nav-drawer",
    open: mobileMenuOpen,
    panelRef: drawerRef,
    onClose: closeMobileMenu,
    returnFocusRef: menuBtnRef,
  });

  useOverlayDialog({
    id: "mobile-store-search",
    open: mobileSearchOpen,
    panelRef: mobileSearchDialogRef,
    onClose: closeSearch,
    returnFocusRef: mobileSearchTriggerRef,
  });

  useSheetDrag({
    sheetRef: drawerRef,
    enabled: mobileMenuOpen,
    direction: "left",
    onClose: closeMobileMenu,
  });

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((s): s is string => typeof s === "string").slice(0, 5));
        }
      } catch {
        // Ignora erro de storage
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // Atalho global "/" para focar a busca
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") return;
        e.preventDefault();
        const isMobile = window.matchMedia("(max-width: 960px)").matches;
        if (isMobile) {
          openMobileSearch();
        } else {
          desktopInputRef.current?.focus();
          setSearchFocused(true);
        }
      } else if (e.key === "Escape" && searchFocused && !mobileMenuOpen) {
        closeSearch();
        desktopInputRef.current?.blur();
        mobileInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [searchFocused, mobileMenuOpen, closeSearch, openMobileSearch]);

  // Fecha o dropdown ao clicar fora do cabeçalho
  useEffect(() => {
    if (!searchFocused) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (headerRef.current?.contains(target) || mobileSearchDialogRef.current?.contains(target)) return;
      closeSearch();
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [searchFocused, closeSearch]);

  // Busca preditiva com debounce e estado de erro honesto
  useEffect(() => {
    const q = searchTerm.trim();
    if (!searchFocused || q.length < 2) {
      const clearTimer = window.setTimeout(() => {
        setResults([]);
        setSearching(false);
        setSearchError(false);
        setSelectedIndex(-1);
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    const controller = new AbortController();
    const debounce = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(false);
      try {
        const tipoParam = scope !== "todos" ? `&tipo=${scope}` : "";
        const res = await fetch(`/api/store/products?q=${encodeURIComponent(q)}${tipoParam}&limite=5`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (Array.isArray(data.products)) {
          setResults(data.products);
          setSelectedIndex(-1);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setSearchError(true);
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(debounce);
    };
  }, [searchTerm, scope, searchFocused]);

  const saveSearchTerm = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    setRecentSearches(next);
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    } catch {
      // Ignora erro de storage
    }
  };

  const buildSearchHref = (query: string) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (scope !== "todos") params.set("tipo", scope);
    const qs = params.toString();
    return qs ? `/loja/produtos?${qs}` : "/loja/produtos";
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    closeSearch();
    if (selectedIndex >= 0 && results[selectedIndex]) {
      const chosen = results[selectedIndex];
      trackView(chosen.id);
      router.push(`/loja/produtos/${chosen.slug}`);
      return;
    }
    if (searchTerm.trim()) {
      saveSearchTerm(searchTerm);
    }
    router.push(buildSearchHref(searchTerm.trim()));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      closeSearch();
      e.currentTarget.blur();
    } else if (e.key === "ArrowDown" && results.length > 0) {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length > 0) {
      e.preventDefault();
      setSelectedIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    }
  };

  const clearSearch = (targetRef: React.RefObject<HTMLInputElement | null>) => {
    setSearchTerm("");
    setResults([]);
    setSearchError(false);
    setSelectedIndex(-1);
    targetRef.current?.focus();
  };

  const isDefaultLogo =
    !settings.logo_url ||
    settings.logo_url === "/brand/smkon-logo-horizontal-white.svg" ||
    settings.logo_url === "/brand/smkon-logo-horizontal-gold.svg" ||
    settings.logo_url === "/brand/smkon-icon-light.jpg";

  const quickCategories =
    settings.categories_nav && settings.categories_nav.length > 0
      ? settings.categories_nav.slice(0, 6).map((c) => ({
          label: c.name,
          href: `/loja/produtos?categoria=${encodeURIComponent(c.slug)}`,
        }))
      : QUICK_CATEGORIES;

  const hasQuery = searchTerm.trim().length >= 2;

  const renderDropdown = (id: string) => (
    <div id={id} className="store-search-dropdown" role="listbox" aria-label="Sugestões de busca">
      <div className="store-cmd-scopes">
        {SCOPE_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setScope(opt.key)}
            className={scope === opt.key ? "store-cmd-scope active" : "store-cmd-scope"}
            aria-pressed={scope === opt.key}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {!hasQuery ? (
        <>
          {recentSearches.length > 0 && (
            <>
              <div className="store-search-section-label">Buscas recentes</div>
              <div className="store-search-chips">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="store-search-chip"
                    onClick={() => {
                      setSearchTerm(term);
                      closeSearch();
                      router.push(buildSearchHref(term));
                    }}
                  >
                    <IconHistory size={12} />
                    <span>{term}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="store-search-section-label">Explorar coleções</div>
          <div className="store-search-chips">
            {quickCategories.map((cat) => (
              <Link
                key={cat.href}
                href={cat.href}
                className="store-search-chip"
                onClick={closeSearch}
              >
                <span>{cat.label}</span>
                <IconArrowUpRight size={12} />
              </Link>
            ))}
          </div>
        </>
      ) : searching && results.length === 0 ? (
        <div className="store-search-feedback" role="status">
          Buscando no catálogo...
        </div>
      ) : searchError ? (
        <div className="store-search-feedback is-error" role="alert">
          <span>Não conseguimos buscar sugestões agora.</span>
          <button
            type="button"
            className="store-search-chip"
            onClick={() => {
              closeSearch();
              router.push(buildSearchHref(searchTerm.trim()));
            }}
          >
            Abrir busca no catálogo
          </button>
        </div>
      ) : results.length > 0 ? (
        <>
          <div className="store-search-section-label">Resultados sugeridos</div>
          {results.map((prod, idx) => {
            const img = prod.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER;
            const optionId = `${id}-opt-${idx}`;
            return (
              <Link
                key={prod.id}
                id={optionId}
                href={`/loja/produtos/${prod.slug}`}
                role="option"
                aria-selected={idx === selectedIndex}
                onClick={() => {
                  saveSearchTerm(searchTerm);
                  trackView(prod.id);
                  closeSearch();
                }}
                className={idx === selectedIndex ? "store-search-result selected" : "store-search-result"}
              >
                <Image
                  src={img}
                  alt=""
                  width={44}
                  height={44}
                  className="store-search-result-img"
                />
                <div className="store-search-result-body">
                  <div className="store-search-result-title">{prod.name}</div>
                  <div className="store-search-result-meta">
                    {prod.category}
                    {isAffiliateProduct(prod)
                      ? ` · ${affiliatePlatformMeta(prod).badgeLabel}`
                      : prod.fulfillment_mode === "internal_digital"
                        ? " · Infoproduto"
                        : ""}
                  </div>
                </div>
                <span className="store-search-result-price">
                  {formatBRL(prod.price_cents)}
                </span>
              </Link>
            );
          })}
          <Link
            href={buildSearchHref(searchTerm.trim())}
            onClick={() => {
              saveSearchTerm(searchTerm);
              closeSearch();
            }}
            className="store-search-see-all"
          >
            <span>Ver todos os resultados para &ldquo;{searchTerm.trim()}&rdquo;</span>
            <IconArrowUpRight size={13} />
          </Link>
        </>
      ) : (
        <div className="store-search-feedback">
          <span>Nenhum produto encontrado para &ldquo;{searchTerm.trim()}&rdquo;.</span>
          <Link
            href="/loja/orcamentos"
            onClick={closeSearch}
            className="store-search-chip"
          >
            <IconCode size={12} />
            <span>Precisa sob medida? Simular orçamento</span>
          </Link>
        </div>
      )}
    </div>
  );

  const mobileNavItems = [
    { key: "fisico", label: "Produtos Físicos", href: "/loja/produtos?tipo=fisico", icon: <IconPackage size={18} /> },
    { key: "digital", label: "Infoprodutos", href: "/loja/produtos?tipo=digital", icon: <IconZap size={18} /> },
    { key: "afiliado", label: "Achados da Shopee", href: "/loja/produtos?tipo=afiliado", icon: <IconStar size={18} /> },
    { key: "todos", label: "Catálogos", href: "/loja/produtos", icon: <IconBag size={18} /> },
    { key: "orcamentos", label: "Sites & APIs", href: "/loja/orcamentos", icon: <IconCode size={18} /> },
  ];

  const isClient = useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);

  return (
    <header ref={headerRef} className={`store-header${mobileMenuOpen ? " is-menu-open" : ""}`}>
      <div className="store-header-container">
        {/* Esquerda: Hambúrguer animado SMK (mobile) + Wordmark limpo (desktop) / Horizontal (mobile) */}
        <div className="store-header-left">
          <SmkMenuButton
            ref={menuBtnRef}
            isOpen={mobileMenuOpen}
            onToggle={(nextOpen) => setMobileMenuOpen(nextOpen)}
            controlsId="store-mobile-nav-drawer"
            className="store-mobile-menu-btn"
          />

          <Link href="/" className="store-logo" aria-label={settings.store_name}>
            {isDefaultLogo || !settings.logo_url ? (
              <Logo
                variant="horizontal-matte"
                className="store-header-official"
                title="SMKON"
              />
            ) : (
              <Image
                src={settings.logo_url}
                alt={settings.store_name}
                width={140}
                height={32}
                className="store-header-custom-logo"
              />
            )}
          </Link>
        </div>

        {/* Centro Desktop: Busca minimalista em pílula */}
        <div className={`store-search-desktop-wrap${searchFocused ? " is-focused" : ""}`}>
          <form onSubmit={handleSearch} className="store-search-bar" role="search">
            <span className="store-search-bar-icon" aria-hidden="true">
              <IconSearch size={16} />
            </span>
            <input
              ref={desktopInputRef}
              type="search"
              role="combobox"
              aria-label="Buscar produtos na SMKON"
              aria-controls={listboxId}
              aria-expanded={searchFocused}
              aria-autocomplete="list"
              aria-activedescendant={
                selectedIndex >= 0 && results[selectedIndex] ? `${listboxId}-opt-${selectedIndex}` : undefined
              }
              placeholder="Buscar produtos físicos, infoprodutos ou achados da Shopee..."
              className="store-search-bar-input"
              value={searchTerm}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={handleKeyDown}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setSearchFocused(true);
              }}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => clearSearch(desktopInputRef)}
                className="store-search-bar-clear"
                aria-label="Limpar busca"
              >
                <IconClose size={15} />
              </button>
            )}
          </form>
          {searchFocused && renderDropdown(listboxId)}
        </div>

        {/* Direita: Favoritos e Sacola (navegação principal na barra vertical) */}
        <div className="store-header-tools">
          <button
            ref={mobileSearchTriggerRef}
            type="button"
            onClick={openMobileSearch}
            className="store-mobile-search-trigger"
            aria-label="Buscar produtos"
            aria-haspopup="dialog"
            aria-expanded={mobileSearchOpen}
            aria-controls={mobileSearchDialogId}
          >
            <IconSearch size={19} />
          </button>
          <button
            type="button"
            onClick={openWishlist}
            className="store-tool-btn"
            title="Favoritos e vistos recentemente"
            aria-label="Abrir favoritos e histórico recente"
          >
            <IconHeart size={18} filled={favorites.length > 0} />
            {favorites.length > 0 && <span className="store-tool-count">{favorites.length}</span>}
          </button>

          <button
            type="button"
            onClick={openCart}
            className="store-tool-bag"
            aria-label={`Abrir sacola de compras${itemCount > 0 ? `, ${itemCount} itens` : ""}`}
            title="Abrir carrinho"
          >
            <IconBag size={18} />
            {itemCount > 0 && <span className="store-tool-bag-count">{itemCount}</span>}
          </button>
        </div>
      </div>

      {isClient &&
        createPortal(
          <div
            className={`store-mobile-search-overlay${mobileSearchOpen ? " is-open" : ""}`}
            data-store-portal="true"
            role="presentation"
            aria-hidden={!mobileSearchOpen}
            onClick={closeSearch}
          >
            <div
              id={mobileSearchDialogId}
              ref={mobileSearchDialogRef}
              className="store-mobile-search-panel"
              role="dialog"
              aria-modal={mobileSearchOpen ? "true" : undefined}
              aria-label="Buscar produtos"
              aria-hidden={!mobileSearchOpen}
              tabIndex={-1}
              onClick={(event) => event.stopPropagation()}
            >
              <form onSubmit={handleSearch} className="store-search-bar is-mobile" role="search">
                <span className="store-search-bar-icon" aria-hidden="true">
                  <IconSearch size={18} />
                </span>
                <input
                  ref={mobileInputRef}
                  data-autofocus="true"
                  type="search"
                  role="combobox"
                  aria-label="Buscar produtos na SMKON"
                  aria-controls={mobileListboxId}
                  aria-expanded={mobileSearchOpen}
                  aria-autocomplete="list"
                  aria-activedescendant={
                    selectedIndex >= 0 && results[selectedIndex]
                      ? `${mobileListboxId}-opt-${selectedIndex}`
                      : undefined
                  }
                  placeholder="Buscar produtos, PDV, Shopee..."
                  className="store-search-bar-input"
                  value={searchTerm}
                  onFocus={() => setSearchFocused(true)}
                  onKeyDown={handleKeyDown}
                  onChange={(event) => {
                    setSearchTerm(event.target.value);
                    setSearchFocused(true);
                  }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => clearSearch(mobileInputRef)}
                    className="store-search-bar-clear"
                    aria-label="Limpar busca"
                  >
                    <IconClose size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeSearch}
                  className="store-mobile-search-dismiss"
                  aria-label="Fechar busca"
                >
                  <IconClose size={17} />
                </button>
              </form>
              {mobileSearchOpen && renderDropdown(mobileListboxId)}
            </div>
          </div>,
          document.body,
        )}

      {/* Drawer Mobile de Navegação sincronizado (520ms) */}
      {isClient &&
        createPortal(
          <div
            className={`store-mobile-nav-overlay${mobileMenuOpen ? " is-open" : ""}`}
            data-store-portal="true"
            role="presentation"
            aria-hidden={!mobileMenuOpen}
            onClick={closeMobileMenu}
          >
            <nav
              id="store-mobile-nav-drawer"
              ref={drawerRef}
              className={`store-mobile-nav-drawer${mobileMenuOpen ? " is-open" : ""}`}
              role="dialog"
              aria-modal={mobileMenuOpen ? "true" : undefined}
              aria-label="Menu da loja"
              aria-hidden={!mobileMenuOpen}
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="store-mobile-nav-head" data-sheet-drag-handle="true">
                <Link
                  href="/"
                  onClick={closeMobileMenu}
                  className="store-mobile-nav-brand"
                  aria-label={settings.store_name}
                  tabIndex={mobileMenuOpen ? 0 : -1}
                >
                  {isDefaultLogo || !settings.logo_url ? (
                    <SmkDrawerBrand
                      isOpen={mobileMenuOpen}
                      className="store-drawer-logo"
                    />
                  ) : (
                    <Image
                      src={settings.logo_url}
                      alt={settings.store_name}
                      width={132}
                      height={28}
                      className="store-header-custom-logo"
                    />
                  )}
                </Link>
                <button
                  type="button"
                  data-autofocus
                  onClick={closeMobileMenu}
                  className="store-mobile-nav-close"
                  aria-label="Fechar menu"
                  tabIndex={mobileMenuOpen ? 0 : -1}
                >
                  <IconClose size={20} />
                </button>
              </div>

              <div className="store-mobile-nav-links">
                <span className="store-mobile-nav-section-label">Navegar</span>
                {mobileNavItems.map((item) => {
                  const isActive = activeKey === item.key;
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      data-store-primary-nav-item={item.key}
                      onClick={closeMobileMenu}
                      className={`store-mobile-nav-link store-mobile-nav-stagger ${isActive ? "active" : ""}`}
                      aria-current={isActive ? "page" : undefined}
                      tabIndex={mobileMenuOpen ? 0 : -1}
                    >
                      <span className="store-mobile-nav-link-left">
                        <span className="store-mobile-nav-link-icon" aria-hidden="true">{item.icon}</span>
                        <span>{item.label}</span>
                      </span>
                      <IconChevronRight size={16} />
                    </Link>
                  );
                })}

                {settings.categories_nav && settings.categories_nav.length > 0 && (
                  <>
                    <span className="store-mobile-nav-section-label">Categorias</span>
                    {settings.categories_nav.slice(0, 6).map((cat) => (
                      <Link
                        key={cat.id || cat.slug}
                        href={`/loja/produtos?categoria=${encodeURIComponent(cat.slug)}`}
                        onClick={closeMobileMenu}
                        className="store-mobile-nav-link is-sub"
                        tabIndex={mobileMenuOpen ? 0 : -1}
                      >
                        <span>{cat.name}</span>
                        <IconChevronRight size={15} />
                      </Link>
                    ))}
                  </>
                )}

                <span className="store-mobile-nav-section-label">Atalhos</span>
                <button
                  type="button"
                  className="store-mobile-nav-link"
                  tabIndex={mobileMenuOpen ? 0 : -1}
                  onClick={() => {
                    closeMobileMenu();
                    openWishlist();
                  }}
                >
                  <span className="store-mobile-nav-link-left">
                    <span className="store-mobile-nav-link-icon" aria-hidden="true">
                      <IconHeart size={18} filled={favorites.length > 0} />
                    </span>
                    <span>Favoritos{favorites.length > 0 ? ` (${favorites.length})` : ""}</span>
                  </span>
                  <IconChevronRight size={16} />
                </button>

                <Link
                  href="/loja/rastrear"
                  onClick={closeMobileMenu}
                  className={`store-mobile-nav-link ${activeKey === "rastrear" ? "active" : ""}`}
                  tabIndex={mobileMenuOpen ? 0 : -1}
                >
                  <span className="store-mobile-nav-link-left">
                    <span className="store-mobile-nav-link-icon" aria-hidden="true">
                      <IconTruck size={18} />
                    </span>
                    <span>Rastrear pedido</span>
                  </span>
                  <IconChevronRight size={16} />
                </Link>

                <Link
                  href="/loja/suporte"
                  onClick={closeMobileMenu}
                  className={`store-mobile-nav-link ${activeKey === "suporte" ? "active" : ""}`}
                  tabIndex={mobileMenuOpen ? 0 : -1}
                >
                  <span className="store-mobile-nav-link-left">
                    <span className="store-mobile-nav-link-icon" aria-hidden="true">
                      <IconMessage size={18} />
                    </span>
                    <span>Suporte SMKON</span>
                  </span>
                  <IconChevronRight size={16} />
                </Link>
              </div>

              <div className="store-mobile-nav-foot safe-bottom">
                <Link
                  href="/loja/carrinho"
                  onClick={closeMobileMenu}
                  className="store-btn store-btn-primary store-btn-block"
                  tabIndex={mobileMenuOpen ? 0 : -1}
                >
                  <IconBag size={16} />
                  <span>Ir para Sacola ({itemCount})</span>
                </Link>
              </div>
            </nav>
          </div>,
          document.body,
        )}
    </header>
  );
}
