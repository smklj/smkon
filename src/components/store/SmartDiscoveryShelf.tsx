"use client";

import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWishlist } from "@/lib/store/wishlist-context";
import type { StoreProduct } from "@/lib/store/types";
import { ProductCard } from "./ProductCard";
import {
  IconBag,
  IconCpu,
  IconHeart,
  IconHistory,
  IconSliders,
  IconStar,
  IconZap,
} from "./StoreIcons";

type VitrineTab = "todos" | "fisico" | "digital" | "shopee" | "ofertas" | "trilha";
type SortMode = "relevance" | "price_asc" | "price_desc";

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function calcDiscountRatio(product: StoreProduct): number {
  if (!product.compare_at_price_cents || product.compare_at_price_cents <= product.price_cents) {
    return 0;
  }
  return (product.compare_at_price_cents - product.price_cents) / product.compare_at_price_cents;
}

const TABS: Array<{ key: VitrineTab; label: string; icon: React.ReactNode }> = [
  { key: "todos", label: "Tudo", icon: <IconStar size={14} /> },
  { key: "fisico", label: "Físicos", icon: <IconBag size={14} /> },
  { key: "digital", label: "Digitais", icon: <IconCpu size={14} /> },
  { key: "shopee", label: "Achados Shopee", icon: <IconBag size={14} /> },
  { key: "ofertas", label: "Com desconto", icon: <IconZap size={14} /> },
];

export function SmartDiscoveryShelf({
  products,
  children,
}: {
  products: StoreProduct[];
  children: React.ReactNode;
}) {
  const { favorites, recentIds, openWishlist } = useWishlist();
  const [activeTab, setActiveTab] = useState<VitrineTab>("todos");
  const [sortMode, setSortMode] = useState<SortMode>("relevance");

  const trilhaCount = useMemo(() => {
    const merged = new Set([...favorites, ...recentIds]);
    return products.filter((p) => merged.has(p.id)).length;
  }, [products, favorites, recentIds]);

  const recentProducts = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return recentIds
      .map((id) => byId.get(id))
      .filter((p): p is StoreProduct => Boolean(p))
      .slice(0, 4);
  }, [products, recentIds]);

  const showInteractiveGrid = activeTab !== "todos" || sortMode !== "relevance";

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (activeTab === "fisico") {
      list = list.filter((p) => p.fulfillment_mode === "internal_physical");
    } else if (activeTab === "digital") {
      list = list.filter((p) => p.fulfillment_mode === "internal_digital");
    } else if (activeTab === "shopee") {
      list = list.filter((p) => p.fulfillment_mode === "external_affiliate");
    } else if (activeTab === "ofertas") {
      list = list
        .filter((p) => calcDiscountRatio(p) > 0)
        .sort((a, b) => calcDiscountRatio(b) - calcDiscountRatio(a));
    } else if (activeTab === "trilha") {
      const merged = new Set([...favorites, ...recentIds]);
      list = list.filter((p) => merged.has(p.id));
    }

    if (sortMode === "price_asc") {
      list.sort((a, b) => a.price_cents - b.price_cents);
    } else if (sortMode === "price_desc") {
      list.sort((a, b) => b.price_cents - a.price_cents);
    }
    return list;
  }, [products, activeTab, sortMode, favorites, recentIds]);

  return (
    <>
      <section className="store-pill-toolbar" aria-label="Filtrar a vitrine">
        <div className="store-pill-tabs-wrap">
          <div className="store-pill-tabs-list" role="tablist" aria-label="Filtrar vitrine">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                onClick={() => setActiveTab(t.key)}
                className={activeTab === t.key ? "store-pill-tab active" : "store-pill-tab"}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "trilha"}
              onClick={() => setActiveTab("trilha")}
              className={activeTab === "trilha" ? "store-pill-tab active" : "store-pill-tab"}
            >
              <IconHeart size={14} filled={favorites.length > 0} />
              <span>Favoritos e vistos{trilhaCount > 0 ? ` (${trilhaCount})` : ""}</span>
            </button>
          </div>
        </div>

        <label className="store-pill-sort">
          <IconSliders size={14} />
          <span className="sr-only">Ordenação rápida da vitrine</span>
          <select
            aria-label="Ordenação rápida da vitrine"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="store-pill-sort-select"
          >
            <option value="relevance">Ordem da loja</option>
            <option value="price_asc">Menor preço</option>
            <option value="price_desc">Maior preço</option>
          </select>
        </label>
      </section>

      {!showInteractiveGrid && recentProducts.length > 0 && (
        <section className="store-recent-strip" aria-label="Produtos vistos recentemente">
          <div className="store-recent-header">
            <span className="store-recent-kicker">
              <IconHistory size={14} />
              <span>Continuar de onde você parou</span>
            </span>
            <button
              type="button"
              onClick={openWishlist}
              className="store-recent-link"
            >
              Ver salvos ({favorites.length})
            </button>
          </div>
          <div className="store-recent-row">
            {recentProducts.map((p) => (
              <Link key={p.id} href={`/loja/produtos/${p.slug}`} className="store-recent-item">
                <Image
                  src={p.image_urls[0] || PRODUCT_IMAGE_PLACEHOLDER}
                  alt=""
                  width={44}
                  height={44}
                  className="store-recent-item-img"
                />
                <div className="store-recent-item-body">
                  <div className="store-recent-item-name">{p.name}</div>
                  <div className="store-recent-item-price">{formatBRL(p.price_cents)}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {showInteractiveGrid ? (
        <section className="store-section">
          <div className="store-section-header">
            <div>
              <span className="store-section-kicker">
                {filteredProducts.length} {filteredProducts.length === 1 ? "produto" : "produtos"}
              </span>
              <h2 className="store-section-title">
                {activeTab === "fisico"
                  ? "Produtos físicos"
                  : activeTab === "digital"
                    ? "Produtos digitais"
                    : activeTab === "shopee"
                      ? "Achados da Shopee"
                      : activeTab === "ofertas"
                        ? "Com desconto"
                        : activeTab === "trilha"
                          ? "Favoritos e vistos recentemente"
                          : "Todos os produtos"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab("todos");
                setSortMode("relevance");
              }}
              className="store-btn store-btn-secondary store-btn-sm"
            >
              Mostrar tudo
            </button>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="store-empty-card">
              <p className="store-empty-card-text">
                {activeTab === "trilha"
                  ? "Você ainda não salvou ou visualizou produtos para montar sua trilha."
                  : "Nenhum produto encontrado nesta seleção."}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("todos")}
                className="store-btn store-btn-primary store-btn-sm"
              >
                Explorar Produtos
              </button>
            </div>
          ) : (
            <div className="store-grid">
              {filteredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      ) : (
        children
      )}
    </>
  );
}
