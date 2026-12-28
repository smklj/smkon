"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IconLock } from "@/components/store/StoreIcons";

export function OrderAccessGate({ orderCode }: { orderCode: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(orderCode)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "E-mail não confere com este pedido.");
        setLoading(false);
        return;
      }
      router.refresh();
    } catch {
      setError("Erro ao verificar acesso. Tente novamente.");
      setLoading(false);
    }
  };

  return (
    <div className="order-gate-shell">
      <div className="store-flow-card order-gate-card">
        <div className="order-gate-head">
          <div className="order-badge-icon is-pending" aria-hidden="true">
            <IconLock size={20} />
          </div>
          <div>
            <span className="store-section-kicker">
              Proteção de Privacidade · LGPD
            </span>
            <h1 className="order-gate-title">
              Confirmar acesso ao pedido {orderCode}
            </h1>
          </div>
        </div>

        <p className="order-gate-sub">
          Para proteger seu endereço, dados de entrega, pagamento PIX e downloads digitais, informe o e-mail utilizado na compra.
        </p>

        <form onSubmit={handleVerify} className="order-gate-form">
          <div>
            <label className="store-flow-label" htmlFor="gate-email">
              E-mail da compra *
            </label>
            <input
              id="gate-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="store-flow-input"
            />
          </div>

          {error && (
            <div role="alert" className="store-track-error">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="store-btn store-btn-primary store-btn-block"
          >
            <IconLock size={15} />
            <span>{loading ? "Verificando..." : "Visualizar Pedido"}</span>
          </button>
        </form>

        <div className="order-gate-foot">
          <Link href="/loja/rastrear" className="cart-link">
            Consultar outro pedido
          </Link>
        </div>
      </div>
    </div>
  );
}
