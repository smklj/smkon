import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";
import { getStoreSettings } from "@/lib/store/repository";

export const metadata: Metadata = {
  title: "Trocas e Devoluções",
  alternates: { canonical: "/loja/trocas" },
  description: "Política de devolução em até 7 dias corridos, garantia legal, estornos e suporte.",
};

export default async function TrocasPage() {
  const settings = await getStoreSettings();
  const contactHint = settings.support_email
    ? `pela Central de Suporte (/loja/suporte) ou pelo e-mail ${settings.support_email}`
    : "pela Central de Suporte (/loja/suporte)";

  return (
    <StoreLegalPage
      kicker="GARANTIA & CÓDIGO DE DEFESA DO CONSUMIDOR"
      title="Trocas e Devoluções"
      updatedAt="28 de dezembro de 2026"
      sections={[
        {
          heading: "1. Direito de Arrependimento (7 dias corridos)",
          body: `Para compras online de produtos físicos vendidos e entregues pela SMKON, você tem até 7 dias corridos a partir do recebimento para solicitar devolução ou troca com reembolso integral (CDC, art. 49), sem custo de frete reverso. O item deve ser devolvido em embalagem original, com acessórios e sem sinais de mau uso. Para iniciar o processo, abra um protocolo ${contactHint} informando o código do pedido (SMK-...).`,
        },
        {
          heading: "2. Defeito Técnico, Avaria e Garantia Legal",
          body: "Produtos físicos contam com garantia legal de 90 dias para bens duráveis (CDC, art. 26), além de eventual garantia adicional do fabricante. Caso o produto chegue com avaria de transporte ou apresente defeito funcional, registre o chamado com o código do pedido e fotos ou vídeo curto para orientarmos a logística reversa e substituição ou reembolso.",
        },
        {
          heading: "3. Prazos de Estorno",
          body: "Após o recebimento e conferência do item devolvido (ou confirmação do cancelamento de pedido ainda não despachado), o estorno é solicitado ao Mercado Pago em até 2 dias úteis. Pagamentos via PIX costumam ser devolvidos na conta de origem em até 5 dias úteis; pagamentos em cartão de crédito seguem o fechamento de fatura da administradora do cartão.",
        },
        {
          heading: "4. Produtos Digitais",
          body: "Para sistemas, planilhas e conteúdos digitais, você conta com suporte técnico dedicado caso enfrente qualquer dificuldade de download, instalação ou uso. Pedidos de cancelamento podem ser avaliados dentro do prazo legal de 7 dias corridos pela Central de Suporte, respeitando as características do acesso digital entregue.",
        },
        {
          heading: "5. Achados da Shopee (Links de Afiliado)",
          body: "Itens identificados como Achados da Shopee são adquiridos diretamente no ambiente da Shopee. Trocas, devoluções, garantia e reembolsos desses pedidos seguem as regras da Garantia Shopee e do vendedor do anúncio.",
        },
      ]}
    />
  );
}
