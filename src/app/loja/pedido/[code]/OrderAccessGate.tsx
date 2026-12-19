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
    <div className="store-container" style={{ paddingTop: "2rem", paddingBottom: "4rem" }}>
      <div className="store-flow-card" style={{ maxWidth: "520px", margin: "1rem auto 0", padding: "2rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "var(--radius-md)",
              background: "var(--gold-soft)",
              border: "1px solid var(--gold-border)",
              color: "var(--gold-dark)",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <IconLock size={20} />
          </div>
          <div>
            <span style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.06em", color: "var(--gold-dark)" }}>
              PROTEÇÃO DE PRIVACIDADE · LGPD
            </span>
            <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0.15rem 0 0", color: "var(--text-primary)" }}>
              Confirmar Acesso ao Pedido {orderCode}
            </h1>
          </div>
        </div>

        <p style={{ fontSize: "0.88rem", color: "#52525b", lineHeight: 1.55, margin: "0 0 1.25rem" }}>
          Para proteger seu endereço, dados de entrega, pagamento PIX e downloads digitais, informe o e-mail utilizado na compra.
        </p>

        <form onSubmit={handleVerify} style={{ display: "grid", gap: "0.9rem" }}>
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
            <div
              role="alert"
              style={{
                padding: "0.7rem 0.85rem",
                borderRadius: "10px",
                background: "rgba(220, 38, 38, 0.08)",
                border: "1px solid rgba(220, 38, 38, 0.25)",
                color: "#b91c1c",
                fontSize: "0.82rem",
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="store-btn store-btn-primary"
            style={{ width: "100%" }}
          >
            <IconLock size={15} />
            {loading ? "Verificando..." : "Visualizar Pedido"}
          </button>
        </form>

        <div style={{ marginTop: "1rem", textAlign: "center" }}>
          <Link href="/loja/rastrear" style={{ fontSize: "0.82rem", color: "#52525b", fontWeight: 600 }}>
            Consultar outro pedido
          </Link>
        </div>
      </div>
    </div>
  );
}
