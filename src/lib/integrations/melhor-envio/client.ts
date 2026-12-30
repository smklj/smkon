import { log } from "../../observability/log.ts";
import type { MelhorEnvioCalculateParams, ShippingOption } from "./types";

export function getMelhorEnvioToken(override?: string): string | null {
  return override || process.env.MELHOR_ENVIO_TOKEN || null;
}

/**
 * Consulta de cotação de frete via Melhor Envio API v2 ou estimativa padrão de logística.
 */
export async function calculateShipping(
  params: MelhorEnvioCalculateParams,
): Promise<ShippingOption[]> {
  const token = getMelhorEnvioToken(params.accessToken);
  const cleanFrom = params.originPostalCode.replace(/\D/g, "");
  const cleanTo = params.destinationPostalCode.replace(/\D/g, "");

  if (cleanTo.length !== 8) {
    throw new Error("CEP de destino inválido.");
  }

  // Se não houver token configurado, fornece cálculo inteligente baseado em distância de faixas de CEP
  if (!token) {
    log("info", "melhor_envio.fallback_estimate", { from: cleanFrom, to: cleanTo });
    const isSameState = cleanFrom.substring(0, 1) === cleanTo.substring(0, 1);
    const isCapital = cleanTo.endsWith("000") || cleanTo.substring(1, 3) === "00";

    const pacDays = isSameState ? (isCapital ? 3 : 5) : 7;
    const sedexDays = isSameState ? (isCapital ? 1 : 2) : 3;

    const baseWeightKg = params.items.reduce((acc, i) => acc + (i.weight || 0.3) * i.quantity, 0);
    const weightFactor = Math.max(1, Math.ceil(baseWeightKg));

    const pacPriceCents = (isSameState ? 1990 : 2990) + (weightFactor - 1) * 450;
    const sedexPriceCents = (isSameState ? 2890 : 4590) + (weightFactor - 1) * 700;

    return [
      {
        serviceId: "correios-pac",
        serviceName: "PAC Econômico",
        carrierName: "Correios",
        priceCents: pacPriceCents,
        deliveryDays: pacDays,
        currency: "BRL",
        description: "Opção econômica com rastreamento completo.",
      },
      {
        serviceId: "correios-sedex",
        serviceName: "SEDEX Expresso",
        carrierName: "Correios",
        priceCents: sedexPriceCents,
        deliveryDays: sedexDays,
        currency: "BRL",
        description: "Envio prioritário com entrega rápida.",
      },
      {
        serviceId: "jadlog-package",
        serviceName: "Jadlog Package",
        carrierName: "Jadlog",
        priceCents: Math.round(pacPriceCents * 0.95),
        deliveryDays: pacDays + 1,
        currency: "BRL",
        description: "Transportadora privada com seguro incluso.",
      },
    ];
  }

  const useSandbox = params.isSandbox ?? (process.env.MELHOR_ENVIO_SANDBOX === "true");
  const baseUrl = useSandbox
    ? "https://sandbox.melhorenvio.com.br"
    : "https://melhorenvio.com.br";
  const userAgent = (process.env.MELHOR_ENVIO_USER_AGENT || "").trim() || "SMKON Commerce (contato@smkon.com.br)";

  const payload = {
    from: { postal_code: cleanFrom },
    to: { postal_code: cleanTo },
    products: params.items.map((item) => ({
      id: item.id,
      width: Math.max(11, item.width || 15),
      height: Math.max(2, item.height || 5),
      length: Math.max(16, item.length || 20),
      weight: Math.max(0.1, item.weight || 0.3),
      insurance_value: Math.max(1, item.insurance_value || 10),
      quantity: item.quantity,
    })),
  };

  try {
    const res = await fetch(`${baseUrl}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": userAgent,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      log("error", "melhor_envio.calculate.failed", { status: res.status });
      throw new Error(`Falha ao calcular frete: ${res.statusText}`);
    }

    const data = await res.json();
    if (!Array.isArray(data)) return [];

    const options: ShippingOption[] = [];

    for (const service of data) {
      if (service.error || !service.price) continue;

      const priceFloat = parseFloat(service.custom_price || service.price);
      options.push({
        serviceId: String(service.id),
        serviceName: service.name,
        carrierName: service.company?.name || "Transportadora",
        priceCents: Math.round(priceFloat * 100),
        deliveryDays: service.custom_delivery_time || service.delivery_time || 5,
        currency: "BRL",
        description: service.company?.name ? `Entrega por ${service.company.name}` : undefined,
      });
    }

    return options.sort((a, b) => a.priceCents - b.priceCents);
  } catch (err) {
    log("error", "melhor_envio.calculate.exception", { error: String(err) });
    throw err;
  }
}

export type CreateMelhorEnvioLabelParams = {
  serviceId: number;
  from: {
    name: string;
    phone: string;
    email: string;
    document: string;
    address: string;
    number: string;
    district: string;
    city: string;
    stateAbbr: string;
    postalCode: string;
  };
  to: {
    name: string;
    phone: string;
    email: string;
    document: string;
    address: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    stateAbbr: string;
    postalCode: string;
  };
  products: Array<{ name: string; quantity: number; unitaryValueReais: number }>;
  volumes: Array<{ height: number; width: number; length: number; weight: number }>;
  insuranceValueReais: number;
  orderCode: string;
  invoiceKey?: string | null;
  accessToken?: string;
  isSandbox?: boolean;
};

export type MelhorEnvioLabelResult =
  | { ok: true; melhorEnvioOrderId: string; trackingCode: string | null; labelUrl: string | null }
  | { ok: false; error: string };

/**
 * Fluxo completo de emissão de etiqueta no Melhor Envio v2:
 * 1) Insere no carrinho (/me/cart)
 * 2) Compra o frete com saldo da carteira (/me/shipment/checkout)
 * 3) Gera etiqueta (/me/shipment/generate)
 * 4) Obtém link PDF de impressão (/me/shipment/print)
 */
export async function createMelhorEnvioLabel(params: CreateMelhorEnvioLabelParams): Promise<MelhorEnvioLabelResult> {
  const token = getMelhorEnvioToken(params.accessToken);
  if (!token) {
    return { ok: false, error: "MELHOR_ENVIO_TOKEN não configurado neste ambiente." };
  }

  const useSandbox = params.isSandbox ?? (process.env.MELHOR_ENVIO_SANDBOX === "true");
  const baseUrl = useSandbox ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";
  const userAgent = (process.env.MELHOR_ENVIO_USER_AGENT || "").trim() || "SMKON Commerce (contato@smkon.com.br)";
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": userAgent,
  };

  const cleanDoc = (doc: string) => doc.replace(/\D/g, "");
  const fromDoc = cleanDoc(params.from.document);
  const toDoc = cleanDoc(params.to.document);

  const cartPayload = {
    service: params.serviceId,
    from: {
      name: params.from.name.slice(0, 60),
      phone: params.from.phone.replace(/\D/g, ""),
      email: params.from.email,
      ...(fromDoc.length === 14 ? { company_document: fromDoc } : { document: fromDoc }),
      address: params.from.address,
      number: params.from.number,
      district: params.from.district,
      city: params.from.city,
      state_abbr: params.from.stateAbbr,
      country_id: "BR",
      postal_code: params.from.postalCode.replace(/\D/g, ""),
    },
    to: {
      name: params.to.name.slice(0, 60),
      phone: params.to.phone.replace(/\D/g, ""),
      email: params.to.email,
      ...(toDoc.length === 14 ? { company_document: toDoc } : { document: toDoc }),
      address: params.to.address,
      number: params.to.number,
      complement: params.to.complement || "",
      district: params.to.district,
      city: params.to.city,
      state_abbr: params.to.stateAbbr,
      country_id: "BR",
      postal_code: params.to.postalCode.replace(/\D/g, ""),
    },
    products: params.products.map((p) => ({
      name: p.name.slice(0, 80),
      quantity: String(p.quantity),
      unitary_value: p.unitaryValueReais.toFixed(2),
    })),
    volumes: params.volumes.map((v) => ({
      height: Math.max(2, Math.round(v.height)),
      width: Math.max(11, Math.round(v.width)),
      length: Math.max(16, Math.round(v.length)),
      weight: Number(Math.max(0.1, v.weight).toFixed(2)),
    })),
    options: {
      insurance_value: Number(Math.max(1, params.insuranceValueReais).toFixed(2)),
      receipt: false,
      own_hand: false,
      non_commercial: !params.invoiceKey,
      ...(params.invoiceKey ? { invoice: { key: params.invoiceKey } } : {}),
      platform: "SMKON",
      tags: [{ tag: params.orderCode }],
    },
  };

  try {
    const cartRes = await fetch(`${baseUrl}/api/v2/me/cart`, {
      method: "POST",
      headers,
      body: JSON.stringify(cartPayload),
    });
    const cartData = (await cartRes.json().catch(() => ({}))) as { id?: string; error?: string; message?: string };
    if (!cartRes.ok || !cartData.id) {
      return { ok: false, error: cartData.message || cartData.error || `Melhor Envio recusou o carrinho (HTTP ${cartRes.status}).` };
    }
    const meOrderId = String(cartData.id);

    const checkoutRes = await fetch(`${baseUrl}/api/v2/me/shipment/checkout`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orders: [meOrderId] }),
    });
    if (!checkoutRes.ok) {
      const errData = (await checkoutRes.json().catch(() => ({}))) as { message?: string; error?: string };
      return { ok: false, error: errData.message || errData.error || `Saldo insuficiente ou erro no checkout do Melhor Envio (HTTP ${checkoutRes.status}).` };
    }

    await fetch(`${baseUrl}/api/v2/me/shipment/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orders: [meOrderId] }),
    }).catch(() => undefined);

    const printRes = await fetch(`${baseUrl}/api/v2/me/shipment/print`, {
      method: "POST",
      headers,
      body: JSON.stringify({ mode: "public", orders: [meOrderId] }),
    });
    const printData = (await printRes.json().catch(() => ({}))) as { url?: string };

    const trackRes = await fetch(`${baseUrl}/api/v2/me/shipment/tracking`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orders: [meOrderId] }),
    });
    const trackData = (await trackRes.json().catch(() => ({}))) as Record<string, { tracking?: string }>;
    const trackingCode = trackData?.[meOrderId]?.tracking ? String(trackData[meOrderId].tracking) : null;

    return {
      ok: true,
      melhorEnvioOrderId: meOrderId,
      trackingCode,
      labelUrl: printData?.url ? String(printData.url) : null,
    };
  } catch (err) {
    log("error", "melhor_envio.label.exception", { orderCode: params.orderCode, error: String(err) });
    return { ok: false, error: "Erro de comunicação com o Melhor Envio ao emitir etiqueta." };
  }
}
