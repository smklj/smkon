"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IconArrowUpRight } from "@/components/store/StoreIcons";
import { formatMoney } from "@/lib/store/format";

type PortalOrder = {
  order_code: string;
  status: string;
  payment_status: string;
  payment_method: string | null;
  total_cents: number;
  tracking_code: string | null;
  has_physical_items: boolean;
  has_digital_items: boolean;
  created_at: string;
};

const STATUS_PT: Record<string, string> = {
  pending_payment: "Aguardando pagamento",
  paid: "Pago",
  preparing: "Em separação",
  shipped: "Enviado",
  delivered: "Entregue",
  cancelled: "Cancelado",
  refunded: "Reembolsado",
};

export default function RastrearPedidoPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"code" | "email">("code");
  const [orderCode, setOrderCode] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Portal "Meus Pedidos" via código OTP de 6 dígitos
  const [otpEmail, setOtpEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [portalOrders, setPortalOrders] = useState<PortalOrder[] | null>(null);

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
      setError("Informe o código do pedido (ex.: SMK-A1B2C3D4).");
      return;
    }
    if (!cleanEmail) {
      setError("Informe o e-mail usado na compra para validar seu acesso.");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(cleanCode)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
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

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOtpNotice(null);
    setLoading(true);
    try {
      const res = await fetch("/api/store/customer/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail.trim().toLowerCase() }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error || "Não foi possível enviar o código.");
        return;
      }
      setOtpSent(true);
      setOtpNotice(data.message || "Código enviado! Confira sua caixa de entrada.");
    } catch {
      setError("Sem conexão no momento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/store/customer/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail.trim().toLowerCase(), code: otpCode.replace(/\D/g, "") }),
      });
      const data = (await res.json().catch(() => ({}))) as { orders?: PortalOrder[]; error?: string };
      if (!res.ok) {
        setError(data.error || "Código inválido ou expirado.");
        return;
      }
      setPortalOrders(data.orders ?? []);
    } catch {
      setError("Sem conexão no momento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const openOrderFromPortal = async (code: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(code)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail.trim().toLowerCase() }),
      });
      if (res.ok) router.push(`/loja/pedido/${encodeURIComponent(code)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="store-track-shell">
      <div className="store-track-card">
        <span className="store-section-kicker">Meus Pedidos, Rastreamento & Downloads</span>

        <h1 className="store-track-title">Acompanhe seus pedidos</h1>
        <p className="store-track-sub">
          Consulte um pedido pelo código (ex.: <code>SMK-A1B2C3D4</code>) ou veja todo o seu histórico e biblioteca digital validando seu e-mail.
        </p>

        <div className="store-track-tabs" role="tablist" aria-label="Modo de consulta">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "code"}
            className={`store-track-tab${mode === "code" ? " is-active" : ""}`}
            onClick={() => { setMode("code"); setError(null); }}
          >
            Por código do pedido
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "email"}
            className={`store-track-tab${mode === "email" ? " is-active" : ""}`}
            onClick={() => { setMode("email"); setError(null); }}
          >
            Todos os meus pedidos (e-mail)
          </button>
        </div>

        {mode === "code" ? (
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
                placeholder="SMK-A1B2C3D4"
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

            <button type="submit" disabled={loading} className="store-btn store-btn-primary store-btn-block">
              <span>{loading ? "Consultando pedido..." : "Consultar Pedido"}</span>
              {!loading && <IconArrowUpRight size={15} />}
            </button>
          </form>
        ) : portalOrders !== null ? (
          <div className="store-portal-orders">
            <div className="store-portal-head">
              <strong>{portalOrders.length} {portalOrders.length === 1 ? "pedido encontrado" : "pedidos encontrados"}</strong>
              <button
                type="button"
                className="pdp-share-link"
                onClick={() => { setPortalOrders(null); setOtpSent(false); setOtpCode(""); }}
              >
                Trocar e-mail
              </button>
            </div>
            {portalOrders.length === 0 ? (
              <p className="store-track-sub">Nenhuma compra registrada com este e-mail ainda.</p>
            ) : (
              <ul className="store-portal-list">
                {portalOrders.map((o) => (
                  <li key={o.order_code} className="store-portal-item">
                    <div>
                      <strong>{o.order_code}</strong>
                      <span className="store-portal-meta">
                        {new Date(o.created_at).toLocaleDateString("pt-BR")} · {STATUS_PT[o.status] ?? o.status} · {formatMoney(o.total_cents)}
                      </span>
                      {o.tracking_code && <span className="store-portal-meta">Rastreio: {o.tracking_code}</span>}
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void openOrderFromPortal(o.order_code)}
                      className="store-btn store-btn-secondary store-btn-sm"
                    >
                      Abrir
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : !otpSent ? (
          <form onSubmit={handleSendOtp} className="store-track-form">
            <div className="store-track-field">
              <label htmlFor="portal-email" className="store-flow-label">
                E-mail usado nas suas compras *
              </label>
              <input
                id="portal-email"
                type="email"
                required
                value={otpEmail}
                onChange={(e) => setOtpEmail(e.target.value)}
                placeholder="seu@email.com"
                className="store-flow-input"
              />
            </div>
            {error && <div className="store-track-error" role="alert">{error}</div>}
            <button type="submit" disabled={loading} className="store-btn store-btn-primary store-btn-block">
              {loading ? "Enviando código…" : "Enviar código de acesso por e-mail"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="store-track-form">
            {otpNotice && <p className="store-v3-notice is-ok" role="status">{otpNotice}</p>}
            <div className="store-track-field">
              <label htmlFor="portal-otp" className="store-flow-label">
                Código de 6 dígitos enviado para {otpEmail} *
              </label>
              <input
                id="portal-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="store-flow-input"
              />
            </div>
            {error && <div className="store-track-error" role="alert">{error}</div>}
            <button type="submit" disabled={loading} className="store-btn store-btn-primary store-btn-block">
              {loading ? "Validando…" : "Acessar Meus Pedidos"}
            </button>
          </form>
        )}

        <div className="store-track-foot">
          <span>Precisa de ajuda? Fale com nosso suporte no canto inferior direito.</span>
          <Link href="/loja/produtos" className="store-section-link">
            <span>Voltar ao catálogo</span>
            <IconArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
