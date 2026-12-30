"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { StoreSettings } from "@/lib/store/types";
import {
  IconBag,
  IconChevronLeft,
  IconChevronRight,
  IconCode,
  IconMessage,
  IconPackage,
  IconStar,
  IconTruck,
  IconZap,
} from "./StoreIcons";

type StoreSidebarItem = {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
};

const PRIMARY_ITEMS: StoreSidebarItem[] = [
  { key: "fisico", label: "Produtos Físicos", href: "/loja/produtos?tipo=fisico", icon: <IconPackage size={17} /> },
  { key: "digital", label: "Infoprodutos", href: "/loja/produtos?tipo=digital", icon: <IconZap size={17} /> },
  { key: "afiliado", label: "Achados da Shopee", href: "/loja/produtos?tipo=afiliado", icon: <IconStar size={17} /> },
  { key: "todos", label: "Catálogos", href: "/loja/produtos", icon: <IconBag size={17} /> },
  { key: "orcamentos", label: "Sites & APIs", href: "/loja/orcamentos", icon: <IconCode size={17} /> },
];

const UTILITY_ITEMS: StoreSidebarItem[] = [
  { key: "rastrear", label: "Rastrear pedido", href: "/loja/rastrear", icon: <IconTruck size={17} /> },
  { key: "suporte", label: "Suporte", href: "/loja/suporte", icon: <IconMessage size={17} /> },
];

function resolveStoreKey(pathname: string, tipo: string | null): string {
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

function StoreSidebarMenus({
  pathname,
  expanded,
  onNavigate,
}: {
  pathname: string;
  expanded: boolean;
  onNavigate: () => void;
}) {
  const searchParams = useSearchParams();
  const routeKey = resolveStoreKey(pathname, searchParams.get("tipo"));
  return (
    <>
      <nav className="store-sidebar-nav" aria-label="Seções da loja">
        {expanded && <span className="store-sidebar-section-label">Loja</span>}
        <ul className="store-sidebar-list">
          {PRIMARY_ITEMS.map((item) => {
            const isItemActive = routeKey === item.key;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  draggable={false}
                  data-tooltip={item.label}
                  data-store-primary-nav-item={PRIMARY_ITEMS.includes(item) ? item.key : undefined}
                  className={isItemActive ? "store-sidebar-item active" : "store-sidebar-item"}
                  aria-current={isItemActive ? "page" : undefined}
                  onClick={onNavigate}
                >
                  <span className="store-sidebar-icon" aria-hidden="true">{item.icon}</span>
                  <span className="store-sidebar-label">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="store-sidebar-footer-links">
        {expanded && <span className="store-sidebar-section-label">Atendimento</span>}
        <ul className="store-sidebar-list">
          {UTILITY_ITEMS.map((item) => {
            const isItemActive = routeKey === item.key;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  draggable={false}
                  data-tooltip={item.label}
                  className={isItemActive ? "store-sidebar-item active" : "store-sidebar-item"}
                  aria-current={isItemActive ? "page" : undefined}
                  onClick={onNavigate}
                >
                  <span className="store-sidebar-icon" aria-hidden="true">{item.icon}</span>
                  <span className="store-sidebar-label">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

export function StoreShell({
  settings,
  header,
  children,
  overlays,
  footer,
}: {
  settings: StoreSettings;
  header: React.ReactNode;
  children: React.ReactNode;
  overlays: React.ReactNode;
  footer: React.ReactNode;
}) {
  const pathname = usePathname();
  const isCheckoutFlow = pathname.startsWith("/loja/carrinho") || pathname.startsWith("/loja/checkout");
  const isPdpRoute = pathname.startsWith("/loja/produtos/") && pathname !== "/loja/produtos";
  const flowMode = isCheckoutFlow ? "checkout" : isPdpRoute ? "pdp" : "browse";

  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [expanded]);

  return (
    <div
      data-store-theme="light"
      data-flow-mode={flowMode}
      className={expanded ? "store-body store-shell sidebar-expanded" : "store-body store-shell"}
    >
      {/* Sidebar vertical arquitetônica (Desktop) */}
      <aside
        className="store-sidebar"
        aria-label={`${settings.store_name} — navegação principal`}
        data-expanded={expanded ? "true" : "false"}
      >
        <div className="store-sidebar-top" aria-hidden="true" />

        <Suspense
          fallback={
            <nav className="store-sidebar-nav" aria-label="Seções da loja">
              <ul className="store-sidebar-list">
                {PRIMARY_ITEMS.map((item) => (
                  <li key={item.key}>
                    <Link href={item.href} className="store-sidebar-item" data-tooltip={item.label}>
                      <span className="store-sidebar-icon" aria-hidden="true">{item.icon}</span>
                      <span className="store-sidebar-label">{item.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          }
        >
          <StoreSidebarMenus pathname={pathname} expanded={expanded} onNavigate={() => setExpanded(false)} />
        </Suspense>

        <div className="store-sidebar-footer">
          <button
            type="button"
            className="store-sidebar-expand-rail"
            onClick={() => setExpanded((current) => !current)}
            aria-expanded={expanded}
            aria-label={expanded ? "Recolher menu lateral" : "Expandir menu lateral"}
            title={expanded ? "Recolher menu" : "Expandir menu"}
            data-tooltip={expanded ? undefined : "Expandir menu"}
          >
            <span className="store-sidebar-icon" aria-hidden="true">
              {expanded ? <IconChevronLeft size={16} /> : <IconChevronRight size={16} />}
            </span>
            {expanded && <span className="store-sidebar-label">Recolher menu</span>}
          </button>
        </div>
      </aside>

      {expanded && (
        <div
          className="store-sidebar-scrim"
          aria-hidden="true"
          onClick={() => setExpanded(false)}
        />
      )}

      {header}

      {!isCheckoutFlow && settings.categories_nav && settings.categories_nav.length > 0 && (
        <nav className="store-cat-strip" aria-label="Categorias em destaque">
          <div className="store-cat-strip-inner">
            <Link href="/loja/produtos" className="store-cat-strip-link">
              Todos os produtos
            </Link>
            {settings.categories_nav.slice(0, 8).map((cat) => (
              <Link
                key={cat.id || cat.slug}
                href={`/loja/produtos?categoria=${encodeURIComponent(cat.slug)}`}
                className="store-cat-strip-link"
              >
                {cat.name}
              </Link>
            ))}
            <Link href="/loja/orcamentos" className="store-cat-strip-link is-accent">
              Sites & APIs
            </Link>
          </div>
        </nav>
      )}

      {settings.announcement_bar?.enabled && settings.announcement_bar.text?.trim() && (
        <div className="store-announcement" role="region" aria-label="Aviso da loja">
          {settings.announcement_bar.link ? (
            <Link href={settings.announcement_bar.link} className="store-announcement-link">
              {settings.announcement_bar.text.trim()}
            </Link>
          ) : (
            <span>{settings.announcement_bar.text.trim()}</span>
          )}
        </div>
      )}

      {!settings.is_store_active && (
        <div className="store-paused-banner" role="status">
          <strong>Loja em manutenção temporária.</strong> Novos pedidos estão pausados no momento; clientes com pedidos em andamento continuam acessando rastreio, downloads e suporte normalmente.
        </div>
      )}

      <main className="store-container">
        {children}
      </main>

      {overlays}
      {footer}
    </div>
  );
}
