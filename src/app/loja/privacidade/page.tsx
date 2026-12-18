import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";

export const metadata: Metadata = {
  title: "Política de Privacidade (LGPD)",
  alternates: { canonical: "/loja/privacidade" },
  description: "Quais dados a loja SMKON trata, para quê, mediante consentimento quando aplicável e como exercer seus direitos.",
};

export default function PrivacidadePage() {
  return (
    <StoreLegalPage
      kicker="PROTEÇÃO DE DADOS · LGPD"
      title="Política de Privacidade"
      updatedAt="13 de dezembro de 2026"
      sections={[
        {
          heading: "1. Dados do pedido",
          body: "Para emitir, cobrar e entregar o pedido tratamos nome completo, e-mail, CPF, telefone/WhatsApp e, quando há produto físico, o endereço de entrega. Base legal: execução de contrato (art. 7º, V) e obrigação legal fiscal (art. 7º, II).",
        },
        {
          heading: "2. Segurança e acesso ao pedido",
          body: "A consulta de pedidos, endereços e downloads digitais exige a sessão do comprador ou a confirmação do e-mail usado na compra. Dados de cartão nunca passam nem ficam em nossos servidores: são tratados pelo Mercado Pago.",
        },
        {
          id: "cookies",
          heading: "3. Cookies e armazenamento no aparelho",
          body: [
            "Necessários (sempre ativos): sacola, favoritos, acesso ao pedido e a sua escolha de cookies (cookie smkon_consent, 12 meses).",
            "Medição da loja: produtos vistos, itens adicionados à sacola, início do checkout, pagamento aprovado e parâmetros UTM só são coletados depois de consentimento prévio e explícito, que pode ser recusado ou revogado pelo link \"Cookies\", no rodapé. Sem escolha ou após recusa, não criamos sessão de medição, não capturamos UTMs e não enviamos eventos. A medição é própria da SMKON; nenhum dado é enviado a ferramentas de terceiros nesta implementação. O prazo de retenção ainda será definido após avaliação de finalidade e necessidade; 13 meses é apenas uma proposta pendente de validação, não um prazo aprovado. O sinal Global Privacy Control também impede a coleta enquanto não houver consentimento explícito.",
            "Marketing de terceiros: pixels de anúncio e ferramentas de análise de outras empresas exigem consentimento explícito, separado da medição própria, e permanecem desligados por padrão. Hoje nenhuma está ativa nesta loja.",
          ].join("\n\n"),
        },
        {
          id: "lembrete-sacola",
          heading: "4. Lembrete de sacola por e-mail",
          body: "Este recurso permanece desativado até a conclusão da configuração técnica e da validação da base legal. Se e quando for habilitado, o lembrete dependerá de autorização explícita no checkout, com caixa desmarcada por padrão. O plano técnico prevê até dois e-mails, sem envio entre 22 h e 8 h, e link de saída em cada mensagem. O prazo de retenção dos dados da sacola e a base legal final serão publicados após validação pelo responsável pela loja.",
        },
        {
          heading: "5. Direitos do titular",
          body: "Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou eliminação dos seus dados, e se opor à medição, pelos canais de atendimento informados no rodapé da loja.",
        },
      ]}
    />
  );
}
