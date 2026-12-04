"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useCart } from "@/lib/store/cart-context";
import { formatMoney } from "@/lib/store/format";
import { CouponBox } from "@/components/store/CouponBox";
import {
  IconBag,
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
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents,
    shippingOption,
  } = useCart();

  useEffect(() => {
    if (!isCartOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCart();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCartOpen, closeCart]);

  if (!isCartOpen) return null;

  const freeGoalCents = 29900;
  const hasPhysical = items.some((i) => i.fulfillmentMode === "internal_physical");
  const hasDigital = items.some((i) => i.fulfillmentMode === "internal_digital");
  const progressPct = Math.min(100, Math.round((subtotalCents / freeGoalCents) * 100));
  const remainingCents = Math.max(0, freeGoalCents - subtotalCents);

  return (
    <div className="store-drawer-overlay" onClick={closeCart} role="dialog" aria-modal="true" aria-label="Sacola de compras">
      <div className="store-drawer" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "1.15rem 1.35rem",
            borderBottom: "1px solid var(--store-border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <IconBag size={18} />
            <div>
              <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--store-text)" }}>
                Sua Sacola ({items.reduce((acc, i) => acc + i.quantity, 0)})
              </h3>
              {items.length > 0 && (
                <span style={{ fontSize: "0.73rem", color: "var(--store-text-muted)" }}>
                  {hasPhysical && hasDigital
                    ? "Envio físico + liberação digital"
                    : hasPhysical
                      ? "Envio com rastreio"
                      : "Entrega digital imediata"}
                </span>
              )}
            </div>
          </div>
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
              background: "rgba(9, 9, 11, 0.04)",
              border: "1px solid var(--store-border)",
              color: "var(--store-text)",
              cursor: "pointer",
            }}
          >
            <IconClose size={16} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "1.15rem 1.35rem" }}>
          {items.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3.5rem 1rem", color: "var(--store-text-muted)" }}>
              <div
                style={{
                  width: "54px",
                  height: "54px",
                  borderRadius: "14px",
                  margin: "0 auto 1rem",
                  background: "rgba(184, 134, 11, 0.1)",
                  color: "#9a6e08",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <IconBag size={24} />
              </div>
              <p style={{ margin: "0 0 0.45rem", fontWeight: 700, color: "var(--store-text)" }}>
                Sua sacola está vazia
              </p>
              <p style={{ margin: "0 0 1.25rem", fontSize: "0.86rem", lineHeight: 1.5 }}>
                Explore hardware, periféricos e sistemas digitais com entrega rápida e pagamento em PIX ou cartão.
              </p>
              <button type="button" onClick={closeCart} className="store-btn-primary">
                Explorar Catálogo
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              {items.map((item) => {
                const isDigital = item.fulfillmentMode === "internal_digital";
                return (
                  <div
                    key={item.productId}
                    className="store-drawer-item"
                    style={{
                      display: "flex",
                      gap: "0.85rem",
                      paddingBottom: "0.85rem",
                      borderBottom: "1px solid var(--store-border)",
                    }}
                  >
                    <Link
                      href={`/loja/produtos/${item.slug}`}
                      onClick={closeCart}
                      className="store-drawer-item-img"
                      style={{
                        width: "70px",
                        height: "70px",
                        borderRadius: "10px",
                        overflow: "hidden",
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        border: "1px solid var(--store-border)",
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
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                        <Link
                          href={`/loja/produtos/${item.slug}`}
                          onClick={closeCart}
                          style={{
                            fontSize: "0.88rem",
                            fontWeight: 700,
                            color: "var(--store-text)",
                            textDecoration: "none",
                            lineHeight: 1.3,
                          }}
                        >
                          {item.name}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeItem(item.productId)}
                          aria-label={`Remover ${item.name}`}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--store-text-muted)",
                            cursor: "pointer",
                            padding: "2px",
                          }}
                        >
                          <IconClose size={14} />
                        </button>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.28rem" }}>
                        <span
                          style={{
                            fontSize: "0.68rem",
                            fontWeight: 700,
                            padding: "0.14rem 0.45rem",
                            borderRadius: "999px",
                            background: isDigital ? "rgba(22, 163, 74, 0.1)" : "rgba(154, 110, 8, 0.1)",
                            color: isDigital ? "#15803d" : "#7c5806",
                          }}
                        >
                          {isDigital ? "Digital imediato" : "Entrega física"}
                        </span>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: "0.6rem",
                        }}
                      >
                        <div className="store-qty-stepper">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                            aria-label="Diminuir quantidade"
                          >
                            -
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                            aria-label="Aumentar quantidade"
                          >
                            +
                          </button>
                        </div>

                        <strong style={{ fontSize: "0.92rem", color: "var(--store-text)" }}>
                          {formatMoney(item.priceCents * item.quantity)}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div style={{ marginTop: "0.25rem" }}>
                <CouponBox compact />
              </div>
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div
            className="store-drawer-footer"
            style={{
              padding: "1.1rem 1.35rem",
              borderTop: "1px solid var(--store-border)",
            }}
          >
            {hasPhysical && (
              <div
                style={{
                  background: "rgba(184, 134, 11, 0.08)",
                  border: "1px solid rgba(184, 134, 11, 0.25)",
                  borderRadius: "10px",
                  padding: "0.65rem 0.8rem",
                  marginBottom: "0.85rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.78rem", marginBottom: "0.4rem" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 700, color: "#7c5806" }}>
                    <IconTruck size={14} />
                    {remainingCents === 0 ? "Frete Grátis liberado!" : `Faltam ${formatMoney(remainingCents)} para Frete Grátis`}
                  </span>
                  <span style={{ color: "#7c5806", fontWeight: 700 }}>{progressPct}%</span>
                </div>
                <div style={{ height: "5px", background: "rgba(9,9,11,0.1)", borderRadius: "999px", overflow: "hidden" }}>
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

            <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginBottom: "0.95rem", fontSize: "0.86rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--store-text-muted)" }}>
                <span>Subtotal</span>
                <span>{formatMoney(subtotalCents)}</span>
              </div>
              {discountCents > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#15803d", fontWeight: 600 }}>
                  <span>Desconto aplicado</span>
                  <span>-{formatMoney(discountCents)}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--store-text-muted)" }}>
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
                    "Calcular no próximo passo"
                  )}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  paddingTop: "0.55rem",
                  marginTop: "0.2rem",
                  borderTop: "1px solid var(--store-border)",
                  color: "var(--store-text)",
                }}
              >
                <strong style={{ fontSize: "0.98rem" }}>Total</strong>
                <strong style={{ fontSize: "1.22rem", color: "#9a6e08" }}>{formatMoney(totalCents)}</strong>
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.55rem" }}>
              <Link
                href="/loja/checkout"
                onClick={closeCart}
                className="store-btn-primary"
                style={{ justifyContent: "center", width: "100%", textDecoration: "none", padding: "0.82rem 1rem" }}
              >
                <IconLock size={15} />
                Ir para Pagamento e Entrega
              </Link>
              <Link
                href="/loja/carrinho"
                onClick={closeCart}
                className="store-btn-secondary"
                style={{ justifyContent: "center", width: "100%", textDecoration: "none", fontSize: "0.84rem" }}
              >
                Ver Sacola Completa e Calcular Frete
              </Link>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: "1rem",
                marginTop: "0.75rem",
                fontSize: "0.73rem",
                color: "var(--store-text-muted)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                <IconQrCode size={13} /> PIX instantâneo
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                <IconCreditCard size={13} /> Até 12x
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                <IconZap size={13} /> Mercado Pago
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
