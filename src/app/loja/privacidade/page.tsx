import type { Metadata } from "next";
import { StoreLegalPage } from "@/components/store/StoreLegalPage";

export const metadata: Metadata = {
  title: "Política de Privacidade (LGPD) | SMKON Loja Oficial",
  description: "Como protegemos e tratamos seus dados pessoais em conformidade com a Lei Geral de Proteção de Dados.",
};

export default function PrivacidadePage() {
  return (
    <StoreLegalPage
      kicker="PROTEÇÃO DE DADOS · LGPD"
      title="Política de Privacidade"
      updatedAt="Dezembro de 2026"
      sections={[
        {
          heading: "1. Dados Coletados",
          body: "Coletamos apenas os dados necessários para emissão fiscal, processamento seguro de pagamentos e entrega logística do pedido: nome completo, e-mail, CPF, telefone/WhatsApp e endereço de entrega quando houver produto físico.",
        },
        {
          heading: "2. Segurança e Controle de Acesso ao Pedido",
          body: "A consulta de pedidos, endereços e downloads digitais exige autenticação da sessão do comprador ou confirmação expressa do e-mail utilizado na compra. Dados de cartão de crédito nunca transitam nem são armazenados em nossos servidores — são tratados exclusivamente pelo Mercado Pago.",
        },
        {
          heading: "3. Direitos do Titular",
          body: "Você pode solicitar acesso, correção ou eliminação de seus dados cadastrais pelos canais oficiais de atendimento informados no rodapé da loja.",
        },
      ]}
    />
  );
}
