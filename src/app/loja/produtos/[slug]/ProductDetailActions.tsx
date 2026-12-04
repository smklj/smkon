"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { formatMoney, maskCep } from "@/lib/store/format";
import { IconCart, IconCheck, IconTruck, IconZap } from "@/components/store/StoreIcons";
import type { ShippingOption, StoreProduct } from "@/lib/store/types";

const LAST_CEP_STORAGE_KEY = "smkon_last_cep";

export function ProductDetailActions({ product }: { product: StoreProduct }) {
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [cep, setCep] = useState("");
  const [quotes, setQuotes] = useState<ShippingOption[]>([]);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const addedTimerRef = useRef<number | null>(null);

  const { addItem, setShippingOption } = useCart();
  const { trackView } = useWishlist();
  const router = useRouter();

  const isPhysical = product.fulfillment_mode === "internal_physical";

  useEffect(() => {
    const timer = window.setTimeout(() => {
      trackView(product.id);
      if (isPhysical) {
        try {
          const saved = window.localStorage.getItem(LAST_CEP_STORAGE_KEY);
          if (saved && saved.replace(/\D/g, "").length === 8) {
            setCep(maskCep(saved));
          }
        } catch {
          // Ignora falha de leitura
        }
      }
    }, 120);
    return () => {
      window.clearTimeout(timer);
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  const maxStock = product.track_inventory ? product.stock_quantity : 99;
  const isOutOfStock = product.track_inventory && product.stock_quantity <= 0;
  const totalPreviewCents = product.price_cents * quantity;

  const handleAddToCart = () => {
    addItem(product, quantity);
    setJustAdded(true);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => setJustAdded(false), 1800);
  };

  const handleBuyNow = () => {
    addItem(product, quantity);
    router.push("/loja/checkout");
  };

  const handleSimulateShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) {
      setQuoteError("Informe um CEP válido com 8 dígitos.");
      return;
    }

    try {
      window.localStorage.setItem(LAST_CEP_STORAGE_KEY, cleanCep);
    } catch {
      // Ignora erro de quota
    }

    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const res = await fetch("/api/store/shipping/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationPostalCode: cleanCep,
          subtotalCents: totalPreviewCents,
          items: [
            {
              productId: product.id,
              quantity,
              priceCents: product.price_cents,
              weightGrams: product.weight_grams,
              dimensions: {
                height: product.height_cm || 5,
                width: product.width_cm || 15,
                length: product.length_cm || 20,
              },
              fulfillmentMode: product.fulfillment_mode,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuoteError(data.error || "Não foi possível simular o frete.");
      } else {
        const list = (data.options || []) as ShippingOption[];
        setQuotes(list);
        if (list.length > 0) setShippingOption(list[0]);
      }
    } catch {
      setQuoteError("Erro ao conectar com o calculador de frete.");
    } finally {
      setQuoteLoading(false);
    }
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {/* Seletor de Quantidade */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span style={{ fontSize: "13px", color: "var(--store-muted)" }}>Quantidade:</span>
          <div className="store-qty-stepper">
            <button
              type="button"
              disabled={quantity <= 1 || isOutOfStock}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Diminuir quantidade"
            >
              -
            </button>
            <span>{quantity}</span>
            <button
              type="button"
              disabled={quantity >= maxStock || isOutOfStock}
              onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
              aria-label="Aumentar quantidade"
            >
              +
            </button>
          </div>
        </div>

        {/* Botões de Ação */}
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleAddToCart}
            className={
              justAdded
                ? "store-btn store-card-btn-added"
                : "store-btn store-btn-secondary"
            }
            style={{ flex: 1, minWidth: "160px", padding: "13px 16px", fontSize: "14px" }}
          >
            {justAdded ? <IconCheck size={16} /> : <IconCart size={16} />}
            <span>{justAdded ? "Adicionado à sacola!" : "Adicionar ao Carrinho"}</span>
          </button>

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleBuyNow}
            className="store-btn store-btn-primary"
            style={{ flex: 1, minWidth: "160px", padding: "13px 16px", fontSize: "14px" }}
          >
            <IconZap size={15} />
            <span>{isOutOfStock ? "Produto Esgotado" : "Comprar Agora"}</span>
          </button>
        </div>

        {/* Simulador rápido de frete direto na PDP */}
        {isPhysical && (
          <div className="store-pdp-shipping-box">
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 700, color: "#09090b", marginBottom: "8px" }}>
              <IconTruck size={15} />
              <span>Simular frete e prazo de entrega</span>
            </div>

            <form onSubmit={handleSimulateShipping} style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                inputMode="numeric"
                placeholder="CEP (00000-000)"
                value={cep}
                onChange={(e) => setCep(maskCep(e.target.value))}
                className="store-flow-input"
                style={{ flex: 1, minWidth: 0, width: "auto", height: "38px", padding: "0 12px", fontSize: "13px" }}
              />
              <button
                type="submit"
                disabled={quoteLoading}
                className="store-btn store-btn-secondary"
                style={{ height: "38px", padding: "0 14px", fontSize: "12.5px", whiteSpace: "nowrap" }}
              >
                {quoteLoading ? "..." : "Calcular"}
              </button>
            </form>

            {quoteError && (
              <p style={{ margin: "6px 0 0", fontSize: "12px", color: "#b91c1c" }}>{quoteError}</p>
            )}

            {quotes.length > 0 && (
              <div style={{ display: "grid", gap: "6px", marginTop: "10px" }}>
                {quotes.slice(0, 3).map((q) => (
                  <div
                    key={q.serviceId}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "12px",
                      padding: "6px 8px",
                      borderRadius: "8px",
                      background: "#ffffff",
                      border: "1px solid rgba(9, 9, 11, 0.08)",
                    }}
                  >
                    <span style={{ color: "#3f3f46" }}>
                      <strong>{q.carrierName}</strong> · {q.deliveryDays} {q.deliveryDays === 1 ? "dia útil" : "dias úteis"}
                    </span>
                    <strong style={{ color: q.priceCents === 0 ? "#15803d" : "#09090b" }}>
                      {q.priceCents === 0 ? "Grátis" : formatMoney(q.priceCents)}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Barra fixa de compra no mobile (<= 960px) */}
      <div className="store-pdp-sticky-bar">
        <div style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontSize: "11px", color: "#52525b", fontWeight: 600 }}>
            {quantity}x · Total à vista
          </span>
          <strong style={{ fontSize: "1.15rem", color: "#9a6e08", lineHeight: 1.1 }}>
            {formatMoney(totalPreviewCents)}
          </strong>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleAddToCart}
            aria-label="Adicionar ao carrinho"
            className={justAdded ? "store-btn store-card-btn-added" : "store-btn store-btn-secondary"}
            style={{ height: "42px", padding: "0 12px" }}
          >
            {justAdded ? <IconCheck size={16} /> : <IconCart size={16} />}
          </button>
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleBuyNow}
            className="store-btn store-btn-primary"
            style={{ height: "42px", padding: "0 16px", fontSize: "13.5px", whiteSpace: "nowrap" }}
          >
            <IconZap size={14} />
            <span>{isOutOfStock ? "Esgotado" : "Comprar"}</span>
          </button>
        </div>
      </div>
    </>
  );
}
