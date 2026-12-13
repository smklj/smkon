import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";

export const metadata: Metadata = {
  title: "Trocas e Devoluções",
  alternates: { canonical: "/loja/trocas" },
  description: "Política de devolução em até 7 dias corridos, garantia e assistência.",
};

export default function TrocasPage() {
  return (
    <StoreLegalPage
      kicker="GARANTIA & CÓDIGO DE DEFESA DO CONSUMIDOR"
      title="Trocas e Devoluções"
      updatedAt="Dezembro de 2026"
      sections={[
        {
          heading: "1. Direito de Arrependimento (7 dias)",
          body: "Para compras realizadas online de produtos físicos entregues diretamente pela SMKON, você tem até 7 dias corridos após o recebimento para solicitar devolução ou troca com reembolso integral, desde que o item esteja em embalagem original e sem sinais de mau uso.",
        },
        {
          heading: "2. Defeito Técnico ou Avaria no Transporte",
          body: "Caso o produto apresente defeito funcional dentro do prazo de garantia ou chegue com avaria na embalagem, informe o código do pedido (SMK-...) pelo atendimento oficial com fotos para logística reversa prioritária.",
        },
        {
          heading: "3. Compras em Parceiros Oficiais (Shopee)",
          body: "Itens identificados com selo Shopee Oficial são adquiridos diretamente no ambiente da Shopee e seguem a Garantia Shopee e os prazos de devolução do respectivo vendedor.",
        },
      ]}
    />
  );
}
