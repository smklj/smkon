"use client";

import { useId, useRef, useState } from "react";
import { useCart } from "@/lib/store/cart-context";
import { formatBRL } from "@/lib/commerce/pricing";

const CODE_RE = /^[A-Z0-9_-]{3,40}$/;

/**
 * Cupom recolhido atrás de um link (Baymard: o campo aberto faz quem não tem cupom sair para
 * procurar um). Valida no servidor ao aplicar; o desconto aparece na linha do total. Cupom
 * abaixo do mínimo fica guardado e diz quanto falta.
 */
export function CouponBox() {
  const { coupon, setCoupon, subtotalCents, discountCents, couponMissingCents } = useCart();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();

  const apply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.trim().toUpperCase();
    if (!CODE_RE.test(clean)) {
      setError("Use de 3 a 40 letras, números, hífen ou sublinhado.");
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/store/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean, subtotalCents }),
      });
      const data = (await res.json().catch(() => ({}))) as { valid?: boolean; coupon?: typeof coupon; reason?: string };
      if (data.valid && data.coupon) {
        setCoupon(data.coupon);
        setCode("");
        setOpen(false);
      } else {
        setError(data.reason || "Cupom não encontrado ou inativo.");
        inputRef.current?.focus();
      }
    } catch {
      setError("Não conseguimos validar o cupom agora. Tente de novo.");
    } finally {
      setLoading(false);
    }
  };

  if (coupon) {
    return (
      <div className="cart-coupon is-applied">
        <p>
          Cupom <strong>{coupon.code}</strong>
          {couponMissingCents > 0 ? (
            <span className="cart-coupon-warn"> · faltam {formatBRL(couponMissingCents)} no subtotal para valer</span>
          ) : discountCents > 0 ? (
            <span> · −{formatBRL(discountCents)}</span>
          ) : null}
        </p>
        <button type="button" className="cart-link" onClick={() => setCoupon(null)} aria-label={`Remover cupom ${coupon.code}`}>
          Remover
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        className="cart-link cart-coupon-toggle"
        aria-expanded="false"
        onClick={() => {
          setOpen(true);
          window.setTimeout(() => inputRef.current?.focus(), 0);
        }}
      >
        Tem cupom de desconto?
      </button>
    );
  }

  return (
    <form className="cart-coupon" onSubmit={apply} noValidate>
      <label htmlFor={inputId} className="cart-coupon-label">
        Cupom de desconto
      </label>
      <div className="cart-coupon-row">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/\s/g, ""));
            if (error) setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button type="submit" disabled={loading || code.trim().length === 0}>
          {loading ? "Validando…" : "Aplicar"}
        </button>
      </div>
      {error && (
        <p id={errorId} className="cart-coupon-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
