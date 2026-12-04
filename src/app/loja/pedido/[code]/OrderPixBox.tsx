"use client";

import { useState } from "react";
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
  isSimulation = false,
}: {
  orderCode: string;
  totalAmountCents: number;
  qrCodeCopy: string;
  qrCodeBase64?: string;
  ticketUrl?: string;
  isSimulation?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const hasValidQrImage = Boolean(qrCodeBase64 && qrCodeBase64.length > 100);
  const safeTicketUrl = safeHttpUrl(ticketUrl);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qrCodeCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      const input = document.getElementById("pix-copy-input") as HTMLInputElement | null;
      input?.select();
    }
  };

  return (
    <div className="store-pix-card">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
          paddingBottom: "1rem",
          marginBottom: "1.15rem",
          borderBottom: "1px solid rgba(22, 163, 74, 0.2)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "10px",
              background: "rgba(22, 163, 74, 0.14)",
              color: "#15803d",
              display: "grid",
              placeItems: "center",
            }}
          >
            <IconQrCode size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 800, color: "#09090b", margin: 0 }}>
              Pagamento via PIX · Pedido {orderCode}
            </h2>
            <p style={{ fontSize: "0.82rem", color: "#3f3f46", margin: "0.15rem 0 0" }}>
              Valor exato a transferir: <strong style={{ color: "#15803d" }}>{formatMoney(totalAmountCents)}</strong>
            </p>
          </div>
        </div>

        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.35rem",
            padding: "0.35rem 0.7rem",
            borderRadius: "999px",
            background: "rgba(22, 163, 74, 0.12)",
            color: "#15803d",
            fontSize: "0.75rem",
            fontWeight: 700,
          }}
        >
          <IconClock size={13} /> Aprovação instantânea
        </span>
      </div>

      <div className="store-pix-layout">
        <div className="store-pix-qr-frame">
          {hasValidQrImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/png;base64,${qrCodeBase64}`}
              alt={`QR Code PIX do pedido ${orderCode}`}
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
            />
          ) : (
            <div style={{ textAlign: "center", color: "#15803d", padding: "0.5rem" }}>
              <IconQrCode size={76} />
              <span style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginTop: "0.45rem", color: "#52525b" }}>
                Use o Copia e Cola →
              </span>
            </div>
          )}
        </div>

        <div>
          <p style={{ margin: "0 0 0.75rem", fontSize: "0.86rem", color: "#3f3f46", lineHeight: 1.5 }}>
            Abra o aplicativo do seu banco, escolha <strong>Pagar com PIX</strong>, escaneie o QR Code ao lado ou utilize o código Copia e Cola abaixo:
          </p>

          <label className="store-flow-label" htmlFor="pix-copy-input">
            Código PIX Copia e Cola
          </label>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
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
                fontSize: "0.78rem",
                background: "#ffffff",
              }}
            />
            <button
              type="button"
              onClick={handleCopy}
              className="store-btn store-btn-primary"
              style={{
                background: copied ? "#15803d" : "#09090b",
                color: "#ffffff",
                borderColor: copied ? "#15803d" : "#09090b",
                whiteSpace: "nowrap",
              }}
            >
              {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
              {copied ? "Código Copiado!" : "Copiar PIX"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem", color: "#15803d", fontWeight: 600 }}>
              <IconZap size={14} /> Assim que pagar, esta página atualiza automaticamente.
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
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: "#9a6e08",
                  textDecoration: "none",
                }}
              >
                Abrir comprovante Mercado Pago
                <IconArrowUpRight size={14} />
              </a>
            )}
          </div>

          {isSimulation && (
            <p
              style={{
                margin: "0.75rem 0 0",
                padding: "0.55rem 0.75rem",
                borderRadius: "8px",
                background: "rgba(184, 134, 11, 0.1)",
                color: "#7c5806",
                fontSize: "0.76rem",
              }}
            >
              Modo de demonstração sem chave ativa do Mercado Pago no ambiente: o QR acima é ilustrativo para validação do fluxo.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
