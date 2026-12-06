"use client";

import Link from "next/link";
import { useEffect } from "react";
import { cartLineKey, useCart } from "@/lib/store/cart-context";
import { formatMoney } from "@/lib/store/format";
import { CouponBox } from "@/components/store/CouponBox";
import {
  IconBag,
  IconChevronRight,
  IconClose,
  IconCreditCard,
  IconLock,
  IconPackage,
  IconQrCode,
  IconTruck,
  IconZap,
} from "@/components/store/StoreIcons";

export function CartDrawer() {
  const {
    items,
    isCartOpen,
    closeCart,
    removeItem,
    updateQuantity,
    clearCart,
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents,
    shippingOption,
  } = useCart();

  useEffect(() => {
    if (!isCartOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCart();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isCartOpen, closeCart]);

  if (!isCartOpen) return null;

  const freeGoalCents = 29900;
  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const hasDigital = items.some((i) => i.fulfillmentMode === "internal_digital");
  const progressPct = Math.min(100, Math.round((subtotalCents / freeGoalCents) * 100));
  const remainingCents = Math.max(0, freeGoalCents - subtotalCents);
  const totalCount = items.reduce((acc, i) => acc + i.quantity, 0);

  return (
    <div
      className="store-drawer-overlay"
      onClick={closeCart}
      role="dialog"
      aria-modal="true"
      aria-label="Sacola de compras"
    >
      <div className="store-drawer" onClick={(e) => e.stopPropagation()}>
        {/* Cabeçalho */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "0.95rem 1.2rem",
            borderBottom: "1px solid var(--store-border)",
            background: "#ffffff",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <div
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "10px",
                background: "rgba(184, 134, 11, 0.12)",
                color: "#9a6e08",
                display: "grid",
                placeItems: "center",
              }}
            >
              <IconBag size={17} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 800, color: "#09090b" }}>
                Sua Sacola ({totalCount})
              </h3>
              {items.length > 0 && (
                <span style={{ fontSize: "0.72rem", color: "#52525b" }}>
                  {hasPhysical && hasDigital
                    ? "Envio físico + entrega digital"
                    : hasPhysical
                      ? "Envio nacional rastreado"
                      : "Entrega digital imediata"}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#71717a",
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  padding: "0.35rem 0.5rem",
                }}
              >
                Limpar
              </button>
            )}
            <button
              type="button"
              onClick={closeCart}
              aria-label="Fechar sacola"
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "999px",
                display: "grid",
                placeItems: "center",
                background: "rgba(9, 9, 11, 0.05)",
                border: "1px solid rgba(9, 9, 11, 0.1)",
                color: "#09090b",
                cursor: "pointer",
              }}
            >
              <IconClose size={16} />
            </button>
          </div>
        </div>

        {/* Lista de itens */}
        <div style={{ flex: 1, overflowY: "auto", padding: "1rem 1.2rem", background: "#ffffff" }}>
          {items.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3.25rem 1rem", color: "#52525b" }}>
              <div
                style={{
                  width: "56px",
                  height: "56px",
                  borderRadius: "16px",
                  margin: "0 auto 1rem",
                  background: "rgba(184, 134, 11, 0.1)",
                  color: "#9a6e08",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <IconBag size={24} />
              </div>
              <p style={{ margin: "0 0 0.4rem", fontWeight: 800, fontSize: "1.02rem", color: "#09090b" }}>
                Sua sacola está vazia
              </p>
              <p style={{ margin: "0 0 1.35rem", fontSize: "0.86rem", lineHeight: 1.55 }}>
                Explore hardware, periféricos e sistemas digitais com entrega rápida e pagamento em PIX ou cartão.
              </p>
              <Link
                href="/loja/produtos"
                onClick={closeCart}
                className="store-btn store-btn-primary"
                style={{ textDecoration: "none" }}
              >
                Explorar Catálogo
                <IconChevronRight size={15} />
              </Link>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {items.map((item) => {
                const isDigital = item.fulfillmentMode === "internal_digital";
                return (
                  <div key={cartLineKey(item)} className="store-drawer-item-card">
                    <Link
                      href={`/loja/produtos/${item.slug}`}
                      onClick={closeCart}
                      style={{
                        width: "66px",
                        height: "66px",
                        borderRadius: "10px",
                        overflow: "hidden",
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        background: "#ffffff",
                        border: "1px solid rgba(9, 9, 11, 0.08)",
                      }}
                    >
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <IconPackage size={22} />
                      )}
                    </Link>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.4rem" }}>
                        <Link
                          href={`/loja/produtos/${item.slug}`}
                          onClick={closeCart}
                          style={{
                            fontSize: "0.86rem",
                            fontWeight: 700,
                            color: "#09090b",
                            textDecoration: "none",
                            lineHeight: 1.3,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {item.name}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeItem(cartLineKey(item))}
                          aria-label={`Remover ${item.name}`}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "#71717a",
                            cursor: "pointer",
                            padding: "2px",
                            flexShrink: 0,
                          }}
                        >
                          <IconClose size={14} />
                        </button>
                      </div>
                      {item.variantLabel && <p className="store-variant-label">{item.variantLabel}</p>}

                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap", marginTop: "0.28rem" }}>
                        <span
                          style={{
                            fontSize: "0.66rem",
                            fontWeight: 700,
                            padding: "0.12rem 0.45rem",
                            borderRadius: "999px",
                            background: isDigital ? "rgba(22, 163, 74, 0.1)" : "rgba(154, 110, 8, 0.1)",
                            color: isDigital ? "#15803d" : "#7c5806",
                          }}
                        >
                          {isDigital ? "Digital" : "Físico"}
                        </span>
                        {item.quantity > 1 && (
                          <span style={{ fontSize: "0.72rem", color: "#71717a" }}>
                            {formatMoney(item.priceCents)}/un
                          </span>
                        )}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: "0.55rem",
                        }}
                      >
                        <div className="store-qty-stepper">
                          <button
                            type="button"
                            onClick={() => updateQuantity(cartLineKey(item), item.quantity - 1)}
                            aria-label="Diminuir quantidade"
                          >
                            -
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(cartLineKey(item), item.quantity + 1)}
                            aria-label="Aumentar quantidade"
                          >
                            +
                          </button>
                        </div>

                        <strong style={{ fontSize: "0.92rem", color: "#09090b" }}>
                          {formatMoney(item.priceCents * item.quantity)}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div style={{ paddingTop: "0.25rem" }}>
                <CouponBox compact />
              </div>
            </div>
          )}
        </div>

        {/* Rodapé da sacola */}
        {items.length > 0 && (
          <div
            className="store-drawer-footer"
            style={{
              padding: "0.9rem 1.2rem calc(0.95rem + env(safe-area-inset-bottom, 0px))",
              borderTop: "1px solid var(--store-border)",
              gap: "0.7rem",
            }}
          >
            {hasPhysical && (
              <div
                style={{
                  background: remainingCents === 0 ? "rgba(22, 163, 74, 0.08)" : "rgba(184, 134, 11, 0.08)",
                  border: `1px solid ${remainingCents === 0 ? "rgba(22, 163, 74, 0.25)" : "rgba(184, 134, 11, 0.24)"}`,
                  borderRadius: "10px",
                  padding: "0.55rem 0.75rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem", marginBottom: "0.35rem" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 700, color: remainingCents === 0 ? "#15803d" : "#7c5806" }}>
                    <IconTruck size={13} />
                    {remainingCents === 0 ? "Frete Grátis liberado!" : `Faltam ${formatMoney(remainingCents)} p/ Frete Grátis`}
                  </span>
                  <span style={{ color: remainingCents === 0 ? "#15803d" : "#7c5806", fontWeight: 700 }}>
                    {progressPct}%
                  </span>
                </div>
                <div style={{ height: "5px", background: "rgba(9,9,11,0.09)", borderRadius: "999px", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: "100%",
                      background: remainingCents === 0 ? "#16a34a" : "#9a6e08",
                      transition: "width 0.3s ease",
                    }}
                  />
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "0.28rem", fontSize: "0.84rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
                <span>Subtotal · {totalCount} {totalCount === 1 ? "item" : "itens"}</span>
                <span>{formatMoney(subtotalCents)}</span>
              </div>
              {discountCents > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#15803d", fontWeight: 600 }}>
                  <span>Desconto aplicado</span>
                  <span>-{formatMoney(discountCents)}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
                <span>Entrega</span>
                <span>
                  {!hasPhysical ? (
                    <strong style={{ color: "#15803d" }}>Grátis (Digital)</strong>
                  ) : shippingOption ? (
                    shippingCents === 0 ? (
                      <strong style={{ color: "#15803d" }}>Grátis</strong>
                    ) : (
                      formatMoney(shippingCents)
                    )
                  ) : (
                    "Calcular no carrinho"
                  )}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  paddingTop: "0.45rem",
                  marginTop: "0.1rem",
                  borderTop: "1px solid rgba(9, 9, 11, 0.08)",
                }}
              >
                <strong style={{ fontSize: "0.95rem", color: "#09090b" }}>Total</strong>
                <strong style={{ fontSize: "1.22rem", color: "#9a6e08" }}>{formatMoney(totalCents)}</strong>
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.45rem" }}>
              <Link
                href="/loja/checkout"
                onClick={closeCart}
                className="store-btn store-btn-primary"
                style={{ width: "100%", padding: "0.82rem 1rem", fontSize: "0.92rem" }}
              >
                <IconLock size={15} />
                Finalizar Compra · {formatMoney(totalCents)}
              </Link>
              <Link
                href="/loja/carrinho"
                onClick={closeCart}
                className="store-btn store-btn-secondary"
                style={{ width: "100%", padding: "0.62rem 0.9rem", fontSize: "0.82rem" }}
              >
                Abrir Carrinho e Simular Frete
                <IconChevronRight size={14} />
              </Link>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: "0.9rem",
                fontSize: "0.71rem",
                color: "#71717a",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.28rem" }}>
                <IconQrCode size={12} /> PIX imediato
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.28rem" }}>
                <IconCreditCard size={12} /> Cartão
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.28rem" }}>
                <IconZap size={12} /> Mercado Pago
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
