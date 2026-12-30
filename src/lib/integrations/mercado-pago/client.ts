import { log } from "../../observability/log.ts";
import type {
  MercadoPagoPayer,
  MercadoPagoPaymentItem,
  MercadoPagoPixResponse,
  MercadoPagoPreferenceResponse,
} from "./types";

const MP_BASE_URL = "https://api.mercadopago.com";

export function getMercadoPagoAccessToken(overrideToken?: string): string | null {
  return overrideToken || process.env.MERCADO_PAGO_ACCESS_TOKEN || null;
}

export type CreatePixPaymentParams = {
  orderCode: string;
  amountCents: number;
  payer: MercadoPagoPayer;
  accessToken?: string;
  webhookUrl?: string;
  /** Validade do QR Code PIX em minutos (padrão 45 min, alinhado ao cron de expiração). */
  expiresInMinutes?: number;
};

export async function createPixPayment({
  orderCode,
  amountCents,
  payer,
  accessToken,
  webhookUrl,
  expiresInMinutes = 45,
}: CreatePixPaymentParams): Promise<MercadoPagoPixResponse> {
  const token = getMercadoPagoAccessToken(accessToken);
  const amountReais = Number((amountCents / 100).toFixed(2));
  const clampedMinutes = Math.max(15, Math.min(1440, Math.round(expiresInMinutes)));
  const expirationIso = new Date(Date.now() + clampedMinutes * 60 * 1000).toISOString();

  // Simulação segura caso ainda não haja credenciais configuradas em desenvolvimento
  if (!token) {
    log("warn", "mp.createPix.dry_run", { orderCode, reason: "no_token_configured" });
    const dummyQr = `00020126580014br.gov.bcb.pix0136smkon-${orderCode}520400005303986540${amountReais}5802BR5916SMKON LOJA OFICIAL6009SAO PAULO62070503***6304ABCD`;
    return {
      id: `sim_mp_${orderCode}`,
      status: "pending",
      qr_code: dummyQr,
      qr_code_base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      ticket_url: `${(process.env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev").replace(/\/+$/, "")}/loja/pedido/${orderCode}`,
      date_of_expiration: expirationIso,
    };
  }

  const payload = {
    transaction_amount: amountReais,
    description: `Pedido SMKON #${orderCode}`,
    payment_method_id: "pix",
    external_reference: orderCode,
    date_of_expiration: expirationIso,
    payer: {
      email: payer.email,
      first_name: payer.first_name || payer.email.split("@")[0],
      last_name: payer.last_name || "Cliente",
      identification: payer.identification
        ? {
            type: payer.identification.type,
            number: payer.identification.number.replace(/\D/g, ""),
          }
        : undefined,
    },
    notification_url:
      webhookUrl ||
      ((process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL)
        ? `${process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/mercadopago`
        : undefined),
  };

  const res = await fetch(`${MP_BASE_URL}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": `pix_${orderCode}_${amountCents}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    log("error", "mp.createPix.failed", { status: res.status, errorText, orderCode });
    throw new Error(`Falha ao gerar cobrança PIX: ${res.statusText}`);
  }

  const data = await res.json();
  const poi = data.point_of_interaction?.transaction_data;

  return {
    id: data.id,
    status: data.status,
    status_detail: data.status_detail,
    qr_code: poi?.qr_code || "",
    qr_code_base64: poi?.qr_code_base64 || "",
    ticket_url: poi?.ticket_url || data.transaction_details?.external_resource_url,
    date_of_expiration: data.date_of_expiration,
  };
}

export type CreatePreferenceParams = {
  orderCode: string;
  items: MercadoPagoPaymentItem[];
  payer: MercadoPagoPayer;
  accessToken?: string;
  shippingAmountCents?: number;
  discountAmountCents?: number;
  returnBaseUrl?: string;
  webhookUrl?: string;
  excludedPaymentTypes?: string[];
  statementDescriptor?: string;
};

export type MercadoPagoPreferenceLineItem = {
  id: string;
  title: string;
  description?: string;
  quantity: number;
  unit_price: number;
  currency_id: string;
};

/**
 * Monta os itens enviados ao Checkout Pro garantindo soma exata em centavos após cupom e frete.
 * O Mercado Pago rejeita itens com valor negativo em diversas contas; por isso, quando há
 * desconto, distribuímos o abatimento proporcionalmente entre os itens sem perda de centavos.
 */
export function buildMercadoPagoPreferenceItems(
  items: MercadoPagoPaymentItem[],
  opts: { discountAmountCents?: number; shippingAmountCents?: number } = {},
): MercadoPagoPreferenceLineItem[] {
  const shippingCents = Math.max(0, Math.round(opts.shippingAmountCents ?? 0));
  const rawDiscountCents = Math.max(0, Math.round(opts.discountAmountCents ?? 0));

  const lines = items.map((item) => {
    const qty = Math.max(1, Math.round(item.quantity));
    const unitCents = Math.max(1, Math.round(item.unit_price * 100));
    return { item, qty, unitCents, lineCents: unitCents * qty };
  });

  const subtotalCents = lines.reduce((sum, l) => sum + l.lineCents, 0);
  const preferenceItems: MercadoPagoPreferenceLineItem[] = [];

  if (rawDiscountCents <= 0 || lines.length === 0) {
    for (const l of lines) {
      preferenceItems.push({
        id: l.item.id,
        title: l.item.title,
        description: l.item.description,
        quantity: l.qty,
        unit_price: Number((l.unitCents / 100).toFixed(2)),
        currency_id: "BRL",
      });
    }
  } else {
    // Se o desconto consumir todo o subtotal, ainda garantimos pelo menos 1 centavo no total de itens
    // (ou 0 se o frete já cobrir o pedido mínimo).
    const minItemsTotal = shippingCents > 0 ? 0 : 1;
    const effectiveDiscount = Math.min(rawDiscountCents, Math.max(0, subtotalCents - minItemsTotal));
    const targetItemsCents = Math.max(minItemsTotal, subtotalCents - effectiveDiscount);

    if (targetItemsCents === 0) {
      // Caso extremo: cupom cobre 100% dos itens e o cliente paga apenas o frete.
      // O item de frete abaixo representa o total exato da cobrança.
    } else {
      // Garante ao menos 1 centavo por linha ativa; se targetItemsCents < lines.length, consolida em 1 linha.
      if (targetItemsCents < lines.length) {
        const title = lines.map((l) => (l.qty > 1 ? `${l.qty}x ${l.item.title}` : l.item.title)).join(" + ").slice(0, 250);
        preferenceItems.push({
          id: "order-items-discounted",
          title,
          description: "Itens do pedido com desconto de cupom aplicado",
          quantity: 1,
          unit_price: Number((targetItemsCents / 100).toFixed(2)),
          currency_id: "BRL",
        });
      } else {
        const allocated = lines.map((l) => Math.max(1, Math.floor((l.lineCents * targetItemsCents) / subtotalCents)));
        let diff = targetItemsCents - allocated.reduce((a, b) => a + b, 0);

        // Distribui diferença de arredondamento priorizando as linhas de maior valor (sem nunca cair abaixo de 1c)
        const orderBySize = lines
          .map((l, idx) => ({ idx, lineCents: l.lineCents }))
          .sort((a, b) => b.lineCents - a.lineCents);
        let cursor = 0;
        while (diff !== 0 && orderBySize.length > 0) {
          const targetIdx = orderBySize[cursor % orderBySize.length].idx;
          if (diff > 0) {
            allocated[targetIdx] += 1;
            diff -= 1;
          } else if (allocated[targetIdx] > 1) {
            allocated[targetIdx] -= 1;
            diff += 1;
          }
          cursor += 1;
          if (cursor > orderBySize.length * 1000) break;
        }

        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          const finalLineCents = allocated[i];
          const divisible = l.qty === 1 || finalLineCents % l.qty === 0;
          preferenceItems.push({
            id: l.item.id,
            title: divisible ? l.item.title : `${l.qty}x ${l.item.title}`.slice(0, 250),
            description: l.item.description ? `${l.item.description} (cupom aplicado)` : "Cupom de desconto aplicado",
            quantity: divisible ? l.qty : 1,
            unit_price: Number(((divisible ? finalLineCents / l.qty : finalLineCents) / 100).toFixed(2)),
            currency_id: "BRL",
          });
        }
      }
    }
  }

  if (shippingCents > 0) {
    preferenceItems.push({
      id: "shipping",
      title: "Frete e Envio",
      description: "Serviço de frete e envio",
      quantity: 1,
      unit_price: Number((shippingCents / 100).toFixed(2)),
      currency_id: "BRL",
    });
  }

  return preferenceItems;
}

export async function createPreference({
  orderCode,
  items,
  payer,
  accessToken,
  shippingAmountCents = 0,
  discountAmountCents = 0,
  returnBaseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://smkon.smkonlj.workers.dev",
  webhookUrl,
  excludedPaymentTypes,
  statementDescriptor,
}: CreatePreferenceParams): Promise<MercadoPagoPreferenceResponse> {
  const token = getMercadoPagoAccessToken(accessToken);

  if (!token) {
    return {
      id: `pref_sim_${orderCode}`,
      init_point: `${returnBaseUrl}/loja/pedido/${orderCode}`,
      sandbox_init_point: `${returnBaseUrl}/loja/pedido/${orderCode}`,
    };
  }

  const preferenceItems = buildMercadoPagoPreferenceItems(items, {
    discountAmountCents,
    shippingAmountCents,
  });

  const resolvedNotificationUrl =
    webhookUrl ||
    ((process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL)
      ? `${process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/mercadopago`
      : undefined);

  const payload = {
    items: preferenceItems,
    payer: {
      email: payer.email,
      name: `${payer.first_name || ""} ${payer.last_name || ""}`.trim(),
      identification: payer.identification
        ? {
            type: payer.identification.type,
            number: payer.identification.number.replace(/\D/g, ""),
          }
        : undefined,
    },
    ...(excludedPaymentTypes && excludedPaymentTypes.length > 0
      ? {
          payment_methods: {
            excluded_payment_types: excludedPaymentTypes.map((id) => ({ id })),
          },
        }
      : {}),
    back_urls: {
      success: `${returnBaseUrl}/loja/pedido/${orderCode}?status=success`,
      pending: `${returnBaseUrl}/loja/pedido/${orderCode}?status=pending`,
      failure: `${returnBaseUrl}/loja/pedido/${orderCode}?status=failure`,
    },
    auto_return: "approved",
    external_reference: orderCode,
    statement_descriptor: (statementDescriptor || "SMKON LOJA")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9 ]/g, "")
      .trim()
      .toUpperCase()
      .slice(0, 13) || "SMKON LOJA",
    ...(resolvedNotificationUrl ? { notification_url: resolvedNotificationUrl } : {}),
  };

  const res = await fetch(`${MP_BASE_URL}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    log("error", "mp.createPreference.failed", { status: res.status, errorText, orderCode });
    throw new Error(`Falha ao iniciar checkout: ${res.statusText}`);
  }

  const data = await res.json();
  return {
    id: data.id,
    init_point: data.init_point,
    sandbox_init_point: data.sandbox_init_point,
  };
}

export async function getMercadoPagoPayment(
  paymentId: string | number,
  accessToken?: string,
): Promise<Record<string, unknown> | null> {
  const token = getMercadoPagoAccessToken(accessToken);
  if (!token) return null;

  const cleanId = String(paymentId || "").trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(cleanId)) {
    log("warn", "mp.getPayment.invalid_id", { paymentId: cleanId });
    return null;
  }

  const res = await fetch(`${MP_BASE_URL}/v1/payments/${encodeURIComponent(cleanId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    log("error", "mp.getPayment.failed", { paymentId, status: res.status });
    return null;
  }

  return res.json();
}

/** Cancela uma cobrança pendente (ex.: PIX expirado) diretamente no Mercado Pago para evitar pagamento tardio. */
export async function cancelMercadoPagoPayment(
  paymentId: string | number,
  accessToken?: string,
): Promise<{ ok: boolean; status?: number }> {
  const token = getMercadoPagoAccessToken(accessToken);
  if (!token) return { ok: false };

  const cleanId = String(paymentId || "").trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(cleanId)) return { ok: false };

  try {
    const res = await fetch(`${MP_BASE_URL}/v1/payments/${encodeURIComponent(cleanId)}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "cancelled" }),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    log("warn", "mp.cancelPayment.error", { paymentId: cleanId, error: String(err) });
    return { ok: false };
  }
}

/** Aciona estorno real (total ou parcial) diretamente na API do Mercado Pago. */
export async function refundMercadoPagoPayment(
  paymentId: string | number,
  options: { amountCents?: number; accessToken?: string; idempotencyKey?: string } = {},
): Promise<{ ok: boolean; refundId?: string; status?: number; error?: string }> {
  const token = getMercadoPagoAccessToken(options.accessToken);
  if (!token) return { ok: false, error: "MERCADO_PAGO_ACCESS_TOKEN não configurado." };

  const cleanId = String(paymentId || "").trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(cleanId)) {
    return { ok: false, error: "ID de pagamento inválido." };
  }

  const body =
    typeof options.amountCents === "number" && Number.isFinite(options.amountCents) && options.amountCents > 0
      ? { amount: Number((options.amountCents / 100).toFixed(2)) }
      : {};

  try {
    const res = await fetch(`${MP_BASE_URL}/v1/payments/${encodeURIComponent(cleanId)}/refunds`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": options.idempotencyKey || `refund_${cleanId}_${options.amountCents ?? "full"}`,
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as { id?: string | number; message?: string };
    if (!res.ok) {
      log("error", "mp.refundPayment.failed", { paymentId: cleanId, status: res.status, message: data.message });
      return { ok: false, status: res.status, error: data.message || `Mercado Pago recusou o estorno (HTTP ${res.status}).` };
    }
    return { ok: true, refundId: data.id ? String(data.id) : undefined, status: res.status };
  } catch (err) {
    log("error", "mp.refundPayment.exception", { paymentId: cleanId, error: String(err) });
    return { ok: false, error: "Falha de comunicação com o Mercado Pago ao solicitar estorno." };
  }
}
