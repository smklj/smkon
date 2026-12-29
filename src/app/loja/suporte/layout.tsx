import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Central de Suporte",
  description:
    "Abra um chamado com protocolo único, acompanhe solicitações em andamento ou consulte a base de conhecimento oficial.",
  alternates: { canonical: "/loja/suporte" },
};

export default function SuporteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
