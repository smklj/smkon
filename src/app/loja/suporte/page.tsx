import type { Metadata } from "next";
import { StoreSupportPortalClient } from "./StoreSupportPortalClient";

export const metadata: Metadata = {
  title: "Central de Suporte & Protocolos | SMKON Loja",
  description: "Abra solicitações de atendimento, acompanhe protocolos, consulte a base de ajuda e avalie seu atendimento.",
};

export default function StoreSupportPage() {
  return (
    <div style={{ maxWidth: "980px", margin: "0 auto", padding: "36px 20px 64px" }}>
      <div style={{ marginBottom: "24px" }}>
        <p style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--store-muted)", marginBottom: "6px" }}>
          Atendimento Oficial SMKON
        </p>
        <h1 style={{ fontSize: "clamp(1.6rem, 3vw, 2.2rem)", margin: 0, color: "var(--store-text)" }}>
          Central de Suporte &amp; Protocolos
        </h1>
        <p style={{ color: "var(--store-muted)", marginTop: "8px", lineHeight: 1.6 }}>
          Abra um chamado com protocolo único, acompanhe respostas da nossa equipe ou consulte artigos de ajuda.
        </p>
      </div>
      <StoreSupportPortalClient />
    </div>
  );
}
