"use client";

import React, { useMemo, useState } from "react";
import { useWishlist } from "@/lib/store/wishlist-context";
import type { StoreProduct } from "@/lib/store/types";
import { storefrontSectionFor } from "@/lib/commerce/affiliate";
import { ProductCard } from "./ProductCard";
import {
  IconHeart,
  IconSliders,
} from "./StoreIcons";

type VitrineTab = "todos" | "fisico" | "digital" | "shopee" | "ofertas" | "trilha";
type SortMode = "relevance" | "price_asc" | "price_desc";

function calcDiscountRatio(product: StoreProduct): number {
  if (!product.compare_at_price_cents || product.compare_at_price_cents <= product.price_cents) {
    return 0;
  }
  return (product.compare_at_price_cents - product.price_cents) / product.compare_at_price_cents;
}

const TABS: Array<{ key: VitrineTab; label: string }> = [
  { key: "todos", label: "Todos" },
  { key: "fisico", label: "Produtos Físicos" },
  { key: "digital", label: "Infoprodutos" },
  { key: "shopee", label: "Achados da Shopee" },
  { key: "ofertas", label: "Com desconto" },
];

export function SmartDiscoveryShelf({
  products,
  children,
}: {
  products: StoreProduct[];
  children: React.ReactNode;
}) {
  const { favorites, recentIds } = useWishlist();
  const [activeTab, setActiveTab] = useState<VitrineTab>("todos");
  const [sortMode, setSortMode] = useState<SortMode>("relevance");

  const trilhaCount = useMemo(() => {
    const merged = new Set([...favorites, ...recentIds]);
    return products.filter((p) => merged.has(p.id)).length;
  }, [products, favorites, recentIds]);

  const showInteractiveGrid = activeTab !== "todos" || sortMode !== "relevance";

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (activeTab === "fisico") {
      list = list.filter((p) => storefrontSectionFor(p) === "fisico");
    } else if (activeTab === "digital") {
      list = list.filter((p) => storefrontSectionFor(p) === "digital");
    } else if (activeTab === "shopee") {
      list = list.filter((p) => storefrontSectionFor(p) === "afiliado");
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

      {showInteractiveGrid ? (
        <section className="store-section">
          <div className="store-section-header">
            <div>
              <span className="store-section-kicker">
                {filteredProducts.length} {filteredProducts.length === 1 ? "produto" : "produtos"}
              </span>
              <h2 className="store-section-title">
                {activeTab === "fisico"
                  ? "Produtos Físicos"
                  : activeTab === "digital"
                    ? "Infoprodutos"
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
