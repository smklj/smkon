import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";

export const metadata: Metadata = {
  title: "Política de Privacidade (LGPD)",
  alternates: { canonical: "/loja/privacidade" },
  description: "Quais dados a loja SMKON trata, para quê, com qual base legal, por quanto tempo e como exercer seus direitos.",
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
            "Medição da loja: registramos produtos vistos, itens adicionados à sacola, início do checkout e pagamento aprovado, junto com o link ou campanha de origem da visita (parâmetros UTM). O registro de navegação usa um identificador de sessão aleatório, sem nome, e-mail, CPF ou IP, fica só com a SMKON e é apagado após 13 meses; ele nunca é ligado ao seu pedido. No pedido guardamos apenas de qual link ou campanha a compra veio (sem o histórico de navegação), pelo mesmo tempo que o próprio pedido. Serve para saber quais conteúdos e campanhas geram vendas. Base legal: legítimo interesse (art. 7º, IX e art. 10). Você pode se opor a qualquer momento em \"Cookies\", no rodapé; o sinal Global Privacy Control do navegador também é respeitado.",
            "Marketing de terceiros: pixels de anúncio e ferramentas de análise de outras empresas só carregam com o seu consentimento (art. 7º, I). Hoje nenhuma está ativa nesta loja.",
          ].join("\n\n"),
        },
        {
          heading: "4. Direitos do titular",
          body: "Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou eliminação dos seus dados, e se opor à medição, pelos canais de atendimento informados no rodapé da loja.",
        },
      ]}
    />
  );
}
