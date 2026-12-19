"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/store/format";
import { safeHttpUrl } from "@/lib/security/url-safety";
import {
  IconArrowUpRight,
  IconCheck,
  IconClock,
  IconCopy,
  IconQrCode,
  IconZap,
} from "@/components/store/StoreIcons";

export function OrderPixBox({
  orderCode,
  totalAmountCents,
  qrCodeCopy,
  qrCodeBase64,
  ticketUrl,
  expiresAt,
}: {
  orderCode: string;
  totalAmountCents: number;
  qrCodeCopy: string;
  qrCodeBase64?: string;
  ticketUrl?: string;
  expiresAt?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [isExpired, setIsExpired] = useState(false);

  const hasValidQrImage = Boolean(qrCodeBase64 && qrCodeBase64.length > 100);
  const safeTicketUrl = safeHttpUrl(ticketUrl);

  useEffect(() => {
    if (!expiresAt) return;
    const target = Date.parse(expiresAt);
    if (!Number.isFinite(target)) return;
    const check = () => setIsExpired(Date.now() > target);
    const timer = window.setTimeout(check, 0);
    const interval = window.setInterval(check, 15000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [expiresAt]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qrCodeCopy);
      setCopied(true);
    } catch {
      const input = document.getElementById("pix-copy-input") as HTMLInputElement | null;
      input?.select();
    }
  };

  return (
    <div className={`store-pix-card${isExpired ? " is-expired" : ""}`}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
          paddingBottom: "1rem",
          marginBottom: "1.15rem",
          borderBottom: "1px solid var(--border-default)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "var(--radius-sm)",
              background: isExpired ? "#FEF2F2" : "var(--gold-soft)",
              border: isExpired ? "1px solid #F3C6C6" : "1px solid var(--gold-border)",
              color: isExpired ? "var(--danger)" : "var(--gold-dark)",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <IconQrCode size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>
              {isExpired ? `PIX expirado · Pedido ${orderCode}` : `Pagamento via PIX · Pedido ${orderCode}`}
            </h2>
            <p style={{ fontSize: "0.84rem", color: "var(--text-secondary)", margin: "0.15rem 0 0" }}>
              Valor exato a transferir: <strong style={{ color: "var(--text-primary)" }}>{formatMoney(totalAmountCents)}</strong>
            </p>
          </div>
        </div>

        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.35rem",
            padding: "0.35rem 0.75rem",
            borderRadius: "999px",
            background: isExpired ? "#FEF2F2" : "var(--gold-soft)",
            border: isExpired ? "1px solid #F3C6C6" : "1px solid var(--gold-border)",
            color: isExpired ? "var(--danger)" : "var(--gold-dark)",
            fontSize: "0.75rem",
            fontWeight: 700,
          }}
        >
          <IconClock size={13} /> {isExpired ? "Prazo encerrado" : "Aguardando pagamento"}
        </span>
      </div>

      {isExpired ? (
        <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--danger)", lineHeight: 1.55, fontWeight: 600 }}>
          O prazo deste código PIX terminou. Se você já realizou o pagamento, aguarde a confirmação do banco; caso contrário, gere um novo pedido ou fale com o Suporte SMKON informando o número {orderCode}.
        </p>
      ) : (
        <div className="store-pix-layout">
          <div className="store-pix-qr-frame">
            {hasValidQrImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`data:image/png;base64,${qrCodeBase64}`}
                alt={`QR Code PIX do pedido ${orderCode}`}
                width={168}
                height={168}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            ) : (
              <div style={{ textAlign: "center", color: "var(--gold-dark)", padding: "0.5rem" }}>
                <IconQrCode size={76} />
                <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginTop: "0.45rem", color: "var(--text-secondary)" }}>
                  Use o Copia e Cola
                </span>
              </div>
            )}
          </div>

          <div>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Abra o aplicativo do seu banco, escolha <strong style={{ color: "var(--text-primary)" }}>Pagar com PIX</strong>, escaneie o QR Code ao lado ou utilize o código Copia e Cola abaixo:
            </p>

            <label className="store-flow-label" htmlFor="pix-copy-input">
              Código PIX Copia e Cola
            </label>
            <div className="store-pix-copy-row">
              <input
                id="pix-copy-input"
                type="text"
                readOnly
                value={qrCodeCopy}
                onFocus={(e) => e.currentTarget.select()}
                className="store-flow-input"
                style={{
                  flex: 1,
                  minWidth: "200px",
                  fontFamily: "var(--font-geist-mono), monospace",
                  fontSize: "0.82rem",
                }}
              />
              <button
                type="button"
                onClick={handleCopy}
                className="store-btn store-btn-primary"
                style={{ whiteSpace: "nowrap", minHeight: "46px" }}
              >
                {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                {copied ? "Código copiado" : "Copiar PIX"}
              </button>
            </div>

            {copied && (
              <p className="store-pix-copy-note" role="status" aria-live="polite">
                Código PIX copiado. Conclua o pagamento no aplicativo do seu banco — a confirmação aparece automaticamente aqui assim que o banco aprovar.
              </p>
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem", color: "var(--success)", fontWeight: 600 }}>
                <IconZap size={14} /> A página só confirma o pagamento após retorno do banco.
              </span>

              {safeTicketUrl && !safeTicketUrl.includes(`/loja/pedido/${orderCode}`) && (
                <a
                  href={safeTicketUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    color: "var(--gold-dark)",
                    textDecoration: "underline",
                    textUnderlineOffset: "2px",
                  }}
                >
                  Abrir comprovante Mercado Pago
                  <IconArrowUpRight size={14} />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
