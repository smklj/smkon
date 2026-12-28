import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";
import { getStoreSettings } from "@/lib/store/repository";

export const metadata: Metadata = {
  title: "Política de Privacidade (LGPD)",
  alternates: { canonical: "/loja/privacidade" },
  description: "Quais dados a loja SMKON trata, para quê, mediante consentimento quando aplicável e como exercer seus direitos.",
};

export default async function PrivacidadePage() {
  const settings = await getStoreSettings();
  const businessName = settings.legal_business_name || settings.store_name || "SMKON";
  const idParts = [
    businessName,
    settings.legal_document ? `CNPJ/CPF ${settings.legal_document}` : null,
    settings.legal_address ? `endereço: ${settings.legal_address}` : null,
  ].filter(Boolean);
  const contactParts = [
    settings.support_email ? `e-mail ${settings.support_email}` : null,
    settings.support_whatsapp ? `WhatsApp ${settings.support_whatsapp}` : null,
    "Central de Suporte (/loja/suporte)",
  ].filter(Boolean);

  return (
    <StoreLegalPage
      kicker="PROTEÇÃO DE DADOS · LGPD"
      title="Política de Privacidade"
      updatedAt="28 de dezembro de 2026"
      sections={[
        {
          heading: "1. Controlador e dados do pedido",
          body: `Esta loja é operada por ${idParts.join(" · ")}. Para emitir, cobrar, faturar e entregar o pedido tratamos nome completo, e-mail, CPF, telefone/WhatsApp e, quando há produto físico, o endereço de entrega. Base legal: execução de contrato (LGPD, art. 7º, V) e cumprimento de obrigação legal e fiscal (art. 7º, II).`,
        },
        {
          heading: "2. Segurança e acesso ao pedido",
          body: "A consulta de pedidos, endereços e downloads digitais exige a sessão autenticada do comprador ou a confirmação do e-mail usado na compra. Dados de cartão de crédito nunca transitam nem ficam armazenados em nossos servidores — o pagamento é processado diretamente em ambiente criptografado do Mercado Pago.",
        },
        {
          id: "cookies",
          heading: "3. Cookies e armazenamento no aparelho",
          body: [
            "Necessários (sempre ativos): sacola, favoritos, acesso ao pedido e a sua escolha de privacidade (cookie smkon_consent, validade de 12 meses).",
            "Medição da loja: eventos agregados sem dados pessoais identificáveis (produtos vistos, itens adicionados à sacola, início do checkout, confirmação de pagamento e parâmetros UTM de campanha) só são coletados após consentimento prévio e explícito, que pode ser recusado ou revogado a qualquer momento pelo link \"Cookies\" no rodapé. Sem consentimento ou após recusa, não criamos sessão de medição, não capturamos UTMs e não enviamos eventos. Os registros de medição são mantidos por até 12 meses para análise de desempenho da vitrine. O sinal Global Privacy Control (GPC) do navegador também impede automaticamente a coleta enquanto não houver consentimento explícito.",
            "Marketing de terceiros: pixels de anúncio e ferramentas de análise externas exigem consentimento explícito separado e permanecem desativados por padrão. Atualmente nenhum pixel de anúncio de terceiros está ativo nesta loja.",
          ].join("\n\n"),
        },
        {
          heading: "4. Retenção e direitos do titular",
          body: `Os dados de pedidos e documentos fiscais são mantidos pelo prazo exigido pela legislação tributária e civil brasileira. Você pode solicitar confirmação de tratamento, acesso, correção, anonimização, portabilidade ou eliminação dos seus dados, bem como revogar consentimentos, pelos canais oficiais: ${contactParts.join(" · ")}.`,
        },
      ]}
    />
  );
}
