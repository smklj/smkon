"use client";

import { useState } from "react";
import { useCart } from "@/lib/store/cart-context";
import { formatMoney } from "@/lib/store/format";
import { IconCheck, IconClose } from "@/components/store/StoreIcons";

export function CouponBox({ compact = false }: { compact?: boolean }) {
  const { coupon, setCoupon, subtotalCents } = useCart();
  const [couponCode, setCouponCode] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;

    setCouponLoading(true);
    setCouponError(null);

    try {
      const res = await fetch("/api/store/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode.trim(), subtotalCents }),
      });

      const data = await res.json();
      if (data.valid && data.coupon) {
        setCoupon(data.coupon);
        setCouponCode("");
      } else {
        setCouponError(data.reason || "Cupom inválido ou expirado.");
      }
    } catch {
      setCouponError("Não foi possível validar o cupom agora.");
    } finally {
      setCouponLoading(false);
    }
  };

  if (coupon) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          padding: compact ? "0.55rem 0.75rem" : "0.75rem 0.9rem",
          borderRadius: "10px",
          background: "rgba(22, 163, 74, 0.08)",
          border: "1px solid rgba(22, 163, 74, 0.28)",
          color: "#15803d",
          fontSize: compact ? "0.8rem" : "0.84rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", minWidth: 0 }}>
          <IconCheck size={14} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Cupom <strong>{coupon.code}</strong>{" "}
            {coupon.discountAmountCents > 0
              ? `(-${formatMoney(coupon.discountAmountCents)})`
              : "aplicado"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCoupon(null)}
          aria-label={`Remover cupom ${coupon.code}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.25rem",
            background: "transparent",
            border: "none",
            color: "#52525b",
            fontSize: "0.75rem",
            fontWeight: 600,
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          <IconClose size={13} />
          Remover
        </button>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={handleApplyCoupon} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          type="text"
          placeholder="Código do cupom"
          value={couponCode}
          onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
          className="store-flow-input"
          style={{
            flex: 1,
            minWidth: 0,
            width: "auto",
            height: compact ? "38px" : "42px",
            padding: "0 0.75rem",
            fontSize: compact ? "0.82rem" : "0.86rem",
          }}
        />
        <button
          type="submit"
          disabled={couponLoading || !couponCode.trim()}
          className="store-btn store-btn-secondary"
          style={{
            height: compact ? "38px" : "42px",
            padding: compact ? "0 0.85rem" : "0 1.05rem",
            fontSize: "0.8rem",
            whiteSpace: "nowrap",
            opacity: couponLoading || !couponCode.trim() ? 0.55 : 1,
          }}
        >
          {couponLoading ? "..." : "Aplicar"}
        </button>
      </form>
      {couponError && (
        <p style={{ color: "#b91c1c", fontSize: "0.76rem", margin: "0.4rem 0 0", fontWeight: 500 }}>
          {couponError}
        </p>
      )}
    </div>
  );
}
