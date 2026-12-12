// L4 — o que o checkout consegue fazer de verdade neste ambiente. Lido no servidor a cada
// requisição (GET /api/store/checkout); o navegador nunca vê valores de chave, só sim/não.
import { getStoreEmailStatus } from "./email.ts";

export type CheckoutReadiness = {
  /** Mercado Pago com token: Pix, cartão e boleto reais. Sem ele o checkout não cria pedido. */
  payment: { ready: boolean; webhookSigned: boolean };
  /** Melhor Envio com token: cotação real. Sem ele, estimativa marcada como tal. */
  shipping: { live: boolean };
  /** Provedor de e-mail: links de download também por e-mail. */
  email: { ready: boolean };
};

export function getCheckoutReadiness(env: Record<string, string | undefined> = process.env): CheckoutReadiness {
  return {
    payment: {
      ready: Boolean((env.MERCADO_PAGO_ACCESS_TOKEN || "").trim()),
      webhookSigned: Boolean((env.MERCADO_PAGO_WEBHOOK_SECRET || "").trim()),
    },
    shipping: { live: Boolean((env.MELHOR_ENVIO_TOKEN || "").trim()) },
    email: { ready: getStoreEmailStatus(env).configured },
  };
}
