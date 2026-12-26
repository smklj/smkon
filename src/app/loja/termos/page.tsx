import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";

export const metadata: Metadata = {
  title: "Termos de Uso",
  alternates: { canonical: "/loja/termos" },
  description: "Condições gerais de compra, pagamento e entrega da SMKON.",
};

export default function TermosPage() {
  return (
    <StoreLegalPage
      kicker="TRANSPARÊNCIA & CONFORMIDADE"
      title="Termos de Uso"
      updatedAt="Dezembro de 2026"
      sections={[
        {
          heading: "1. Objeto e Catálogo",
          body: "A loja oficial SMKON comercializa produtos físicos, periféricos de tecnologia, infoprodutos com liberação automática e recomendações curadas em marketplaces parceiros oficiais (identificados como Shopee Oficial).",
        },
        {
          heading: "2. Preços, Pagamentos e Estoque",
          body: "Os preços exibidos em reais (BRL) são validados diretamente no servidor durante o fechamento do pedido. Pagamentos via PIX, Cartão de Crédito ou Boleto são processados em ambiente criptografado pelo Mercado Pago.",
        },
        {
          heading: "3. Produtos Digitais e Serviços Sob Medida",
          body: "Produtos digitais são liberados automaticamente após confirmação do pagamento pelo gateway. Orçamentos gerados pelo simulador SMKON Engineering constituem estimativas técnicas iniciais sujeitas à formalização de escopo.",
        },
      ]}
    />
  );
}
