import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";
import { getStoreSettings } from "@/lib/store/repository";

export const metadata: Metadata = {
  title: "Termos de Uso",
  alternates: { canonical: "/loja/termos" },
  description: "Condições gerais de compra, pagamento, entrega e atendimento da loja SMKON.",
};

export default async function TermosPage() {
  const settings = await getStoreSettings();
  const businessName = settings.legal_business_name || settings.store_name || "SMKON";
  const identityLine = [
    businessName,
    settings.legal_document ? `CNPJ/CPF: ${settings.legal_document}` : null,
    settings.legal_address ? `Endereço: ${settings.legal_address}` : null,
    settings.support_email ? `E-mail: ${settings.support_email}` : null,
    settings.support_hours_label ? `Atendimento: ${settings.support_hours_label}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <StoreLegalPage
      kicker="TRANSPARÊNCIA & CONFORMIDADE"
      title="Termos de Uso"
      updatedAt="28 de dezembro de 2026"
      sections={[
        {
          heading: "1. Identificação e Objeto",
          body: `Esta loja virtual é operada por ${identityLine}. Comercializamos produtos físicos próprios (hardware, periféricos e utilidades), produtos digitais com entrega automatizada e seleções de produtos em marketplaces parceiros identificados como Achados da Shopee (links de afiliado).`,
        },
        {
          heading: "2. Preços, Pagamentos e Estoque",
          body: "Os preços exibidos em reais (BRL), descontos de cupom, disponibilidade de estoque e cotação de frete são validados no servidor durante o fechamento do pedido. Pagamentos via PIX, Cartão de Crédito e Boleto Bancário são processados pelo Mercado Pago. Pedidos aguardando pagamento ficam sujeitos à confirmação do banco dentro do prazo de validade do meio escolhido.",
        },
        {
          heading: "3. Entrega Física e Produtos Digitais",
          body: "Produtos físicos são enviados para o endereço informado no checkout por Correios ou transportadoras parceiras (via Melhor Envio), com código de rastreio disponibilizado na página do pedido e por e-mail. Produtos digitais têm acesso liberado automaticamente na página do pedido (e por e-mail quando configurado) assim que o pagamento é aprovado; cada link pessoal vale por 30 dias com limite de até 10 acessos.",
        },
        {
          heading: "4. Links de Afiliado (Achados da Shopee)",
          body: "Itens sinalizados como Achados da Shopee (link de afiliado) direcionam para anúncios externos na plataforma Shopee. A SMKON pode receber comissão pelas compras realizadas por esses links, sem custo adicional ao comprador. Preço final, estoque, entrega, garantia e trocas desses itens são de responsabilidade exclusiva do vendedor e da Shopee.",
        },
        {
          heading: "5. Orçamentos Sob Medida e Atendimento",
          body: "Estimativas emitidas pelo simulador SMKON Engineering (/loja/orcamentos) representam propostas técnicas iniciais válidas pelo prazo indicado no documento e sujeitas à formalização contratual. Dúvidas, solicitações e acompanhamento por protocolo estão disponíveis na Central de Suporte (/loja/suporte).",
        },
      ]}
    />
  );
}
