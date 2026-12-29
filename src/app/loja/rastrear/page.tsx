"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IconArrowUpRight } from "@/components/store/StoreIcons";

export default function RastrearPedidoPage() {
  const router = useRouter();
  const [orderCode, setOrderCode] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const codigo = new URLSearchParams(window.location.search).get("codigo");
        if (codigo) setOrderCode(codigo.trim().toUpperCase());
      } catch {
        // Ignora erro de query
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = orderCode.trim().toUpperCase();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanCode) {
      setError("Informe o código do pedido (ex: SMK-261125-1234).");
      return;
    }
    if (!cleanEmail) {
      setError("Informe o e-mail usado na compra para validar seu acesso.");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const res = await fetch(
        `/api/store/orders/${encodeURIComponent(cleanCode)}/verify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail }),
        },
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          res.status === 429
            ? errData.error || "Muitas tentativas. Aguarde alguns minutos e tente novamente."
            : "Pedido não encontrado ou e-mail não confere com a compra.",
        );
        setLoading(false);
        return;
      }
      router.push(`/loja/pedido/${encodeURIComponent(cleanCode)}`);
    } catch {
      setError("Erro ao consultar pedido. Tente novamente.");
      setLoading(false);
    }
  };

  return (
    <div className="store-track-shell">
      <div className="store-track-card">
        <span className="store-section-kicker">Rastreamento & Downloads</span>

        <h1 className="store-track-title">Acompanhe seu pedido</h1>
        <p className="store-track-sub">
          Informe o código do pedido (ex: <code>SMK-261125-1234</code>) para acompanhar o envio, consultar o status do PIX ou acessar seus produtos digitais.
        </p>

        <form onSubmit={handleTrack} className="store-track-form">
          <div className="store-track-field">
            <label htmlFor="track-code" className="store-flow-label">
              Código do Pedido *
            </label>
            <input
              id="track-code"
              type="text"
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
              placeholder="SMK-261125-1234"
              required
              className="store-flow-input"
            />
          </div>

          <div className="store-track-field">
            <label htmlFor="track-email" className="store-flow-label">
              E-mail da Compra *
            </label>
            <input
              id="track-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="store-flow-input"
            />
          </div>

          {error && (
            <div className="store-track-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="store-btn store-btn-primary store-btn-block"
          >
            <span>{loading ? "Consultando pedido..." : "Consultar Pedido"}</span>
            {!loading && <IconArrowUpRight size={15} />}
          </button>
        </form>

        <div className="store-track-foot">
          <span>Não lembra o código? Fale com nosso suporte no canto inferior direito.</span>
          <Link href="/loja/produtos" className="store-section-link">
            <span>Voltar ao catálogo</span>
            <IconArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
