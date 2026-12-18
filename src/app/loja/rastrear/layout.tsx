import type { Metadata } from "next";

// A página é client component: os metadados ficam neste layout (L6).
export const metadata: Metadata = {
  title: "Acompanhar pedido",
  description: "Consulte o andamento do pedido com o código SMK e o e-mail usado na compra.",
  alternates: { canonical: "/loja/rastrear" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
