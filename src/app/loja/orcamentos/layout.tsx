import type { Metadata } from "next";

// A página é client component: os metadados ficam neste layout (L6).
export const metadata: Metadata = {
  title: "Orçamento de software",
  description: "Simule o orçamento de um projeto de software sob medida: escopo, prazo e faixa de preço antes de falar com a equipe.",
  alternates: { canonical: "/loja/orcamentos" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
