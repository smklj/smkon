import { NextResponse, type NextRequest } from "next/server";
import { calculateShipping, getMelhorEnvioToken } from "@/lib/integrations/melhor-envio/client";
import { SHIPPING_ESTIMATE_NOTICE, markEstimate, withFreeShipping } from "@/lib/commerce/shipping";
import { getStoreSettings } from "@/lib/store/repository";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = checkStoreRateLimit(`shipping:${clientIp}`, 30, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas simulações de frete em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = await request.json();
    const { destinationPostalCode, postalCode, items } = body;
    const rawDest = destinationPostalCode || postalCode;

    if (!rawDest || !Array.isArray(items) || items.length === 0 || items.length > 30) {
      return NextResponse.json(
        { error: "CEP de destino e itens são obrigatórios (máximo 30 itens).", code: "invalid_input" },
        { status: 400 },
      );
    }

    const cleanDest = String(rawDest).replace(/\D/g, "");
    if (cleanDest.length !== 8) {
      return NextResponse.json(
        { error: "CEP de destino inválido.", code: "invalid_postal_code" },
        { status: 400 },
      );
    }

    // Apenas produtos físicos exigem frete
    type ShippingItem = { fulfillmentMode?: string; productId?: string; id?: string; dimensions?: { width?: number; height?: number; length?: number }; width?: number; height?: number; length?: number; weightGrams?: number; weight?: number; priceCents?: number; price?: number; quantity?: number };
    const typedItems = items as ShippingItem[];
    const physicalItems = typedItems.filter(
      (item) => !item.fulfillmentMode || item.fulfillmentMode === "internal_physical",
    );

    if (physicalItems.length === 0) {
      return NextResponse.json({
        options: [
          {
            serviceId: "digital-free",
            serviceName: "Entrega Digital Instantânea",
            carrierName: "SMKON Digital",
            priceCents: 0,
            deliveryDays: 0,
            currency: "BRL",
            description: "Envio automático por e-mail e download na página do pedido.",
          },
        ],
      });
    }

    const settings = await getStoreSettings();
    const originPostalCode = settings.shipping_origin_cep || "01001000";

    const quotes = await calculateShipping({
      originPostalCode,
      destinationPostalCode: cleanDest,
      items: physicalItems.map((item) => ({
        id: String(item.productId || item.id),
        width: Number(item.dimensions?.width || item.width || 15),
        height: Number(item.dimensions?.height || item.height || 5),
        length: Number(item.dimensions?.length || item.length || 20),
        weight: Math.max(0.1, Math.min(50, Number((item.weightGrams ? item.weightGrams / 1000 : item.weight) || 0.3))),
        insurance_value: Math.max(1, Number((item.priceCents ? item.priceCents / 100 : item.price) || 10)),
        quantity: Math.max(1, Math.min(100, Math.round(Number(item.quantity || 1)))),
      })),
    });

    // Sem token do Melhor Envio o cliente devolve a tabela da loja: a resposta sai marcada (P0-5).
    const isEstimate = !getMelhorEnvioToken();
    const subtotalCents = typedItems.reduce(
      (acc, item) => acc + Number(item.priceCents || 0) * Number(item.quantity || 1),
      0,
    );
    const options = withFreeShipping(markEstimate(quotes, isEstimate), subtotalCents, settings.free_shipping_min_cents);

    return NextResponse.json({
      options,
      estimate: isEstimate,
      ...(isEstimate ? { notice: SHIPPING_ESTIMATE_NOTICE } : {}),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao calcular frete.", code: "shipping_error" },
      { status: 500 },
    );
  }
}
