"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import type { StoreSettings } from "@/lib/store/types";
import {
  IconBag,
  IconChevronLeft,
  IconChevronRight,
  IconCode,
  IconCpu,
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
  { key: "home", label: "Início", href: "/", icon: <IconStar size={17} /> },
  { key: "fisico", label: "Hardware", href: "/loja/produtos?tipo=fisico", icon: <IconCpu size={17} /> },
  { key: "todos", label: "Catálogo", href: "/loja/produtos", icon: <IconBag size={17} /> },
  { key: "digital", label: "Infoprodutos", href: "/loja/produtos?tipo=digital", icon: <IconZap size={17} /> },
  { key: "afiliado", label: "Achados Shopee", href: "/loja/produtos?tipo=afiliado", icon: <IconPackage size={17} /> },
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
    if (tipo === "fisico") return "fisico";
    if (tipo === "digital") return "digital";
    if (tipo === "afiliado" || tipo === "shopee") return "afiliado";
    return "todos";
  }
  return "home";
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
  const searchParams = useSearchParams();
  const routeKey = resolveStoreKey(pathname, searchParams.get("tipo"));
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
        aria-label="Navegação principal da loja"
        data-expanded={expanded ? "true" : "false"}
      >
        <div className="store-sidebar-top">
          <Link
            href="/"
            draggable={false}
            className="store-sidebar-brand"
            aria-label={settings.store_name}
            onClick={() => setExpanded(false)}
          >
            {expanded ? (
              <Logo
                variant="horizontal-matte"
                className="store-sidebar-brand-full"
                title="SMKON"
              />
            ) : (
              <Logo
                variant="symbol-matte"
                className="store-sidebar-monogram"
                title="SMKON"
              />
            )}
          </Link>

          {expanded && (
            <button
              type="button"
              className="store-sidebar-toggle"
              onClick={() => setExpanded(false)}
              aria-expanded={true}
              aria-label="Recolher menu lateral"
              title="Recolher"
            >
              <IconChevronLeft size={15} />
            </button>
          )}
        </div>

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
                    className={isItemActive ? "store-sidebar-item active" : "store-sidebar-item"}
                    aria-current={isItemActive ? "page" : undefined}
                    onClick={() => setExpanded(false)}
                  >
                    <span className="store-sidebar-icon" aria-hidden="true">{item.icon}</span>
                    <span className="store-sidebar-label">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="store-sidebar-footer">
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
                    onClick={() => setExpanded(false)}
                  >
                    <span className="store-sidebar-icon" aria-hidden="true">{item.icon}</span>
                    <span className="store-sidebar-label">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {!expanded && (
            <button
              type="button"
              className="store-sidebar-expand-rail"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
              aria-label="Expandir menu lateral"
              data-tooltip="Expandir menu"
            >
              <IconChevronRight size={15} />
            </button>
          )}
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

      <main className="store-container">
        {children}
      </main>

      {overlays}
      {footer}
    </div>
  );
}
