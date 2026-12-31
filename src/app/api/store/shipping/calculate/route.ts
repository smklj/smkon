import { NextResponse, type NextRequest } from "next/server";
import { calculateShipping, getMelhorEnvioToken } from "@/lib/integrations/melhor-envio/client";
import {
  SHIPPING_ESTIMATE_NOTICE,
  markEstimate,
  resolveVerifiedShippingPackage,
  withFreeShipping,
  type ShippingCatalogProduct,
  type ShippingCatalogVariant,
} from "@/lib/commerce/shipping";
import { DEMO_STORE_PRODUCTS } from "@/lib/store/demo-catalog";
import { isDemoCatalogEnabled, isDemoProductId } from "@/lib/store/catalog-source";
import { getStoreSettings } from "@/lib/store/repository";
import { createServiceClient } from "@/lib/supabase/service";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = await consumeStoreRateLimit({
      scope: "store_shipping_calc",
      subject: clientIp,
      maxRequests: 30,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas simulações de frete em sequência. Aguarde instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: "Corpo da requisição inválido.", code: "invalid_input" }, { status: 400 });
    }

    const rawDest = body.destinationPostalCode || body.postalCode;
    const rawItems = body.items;

    if (!rawDest || !Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 30) {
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

    const requestedItems = rawItems.map((entry) => {
      const obj = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
      return {
        productId: String(obj.productId || obj.id || "").trim(),
        variantId: typeof obj.variantId === "string" && obj.variantId.trim() ? obj.variantId.trim() : null,
        quantity: Number(obj.quantity ?? 1),
      };
    });

    const productIds = Array.from(new Set(requestedItems.map((i) => i.productId).filter(Boolean)));
    const dbProductIds = productIds.filter((id) => UUID_RE.test(id));
    const demoAllowed = isDemoCatalogEnabled();

    const productsById = new Map<string, ShippingCatalogProduct>();
    const variantsById = new Map<string, ShippingCatalogVariant>();
    let organizationId: string | undefined;

    if (demoAllowed) {
      for (const id of productIds) {
        if (!isDemoProductId(id)) continue;
        const demo = DEMO_STORE_PRODUCTS.find((p) => p.id === id);
        if (demo) {
          productsById.set(demo.id, {
            id: demo.id,
            fulfillment_mode: demo.fulfillment_mode,
            source: demo.source,
            revenue_domain: demo.revenue_domain,
            category: demo.category,
            price_cents: demo.price_cents,
            weight_grams: demo.weight_grams,
            width_cm: demo.width_cm,
            height_cm: demo.height_cm,
            length_cm: demo.length_cm,
          });
        }
      }
    }

    if (dbProductIds.length > 0) {
      const supabase = createServiceClient();
      if (!supabase) {
        return NextResponse.json(
          { error: "Serviço de cotação indisponível no momento.", code: "service_unavailable" },
          { status: 503 },
        );
      }

      const { data: dbProducts, error: prodError } = await supabase
        .from("products")
        .select("id, organization_id, fulfillment_mode, source, revenue_domain, category, price_cents, weight_grams, width_cm, height_cm, length_cm")
        .in("id", dbProductIds)
        .eq("is_published_in_store", true)
        .eq("status", "active");

      if (prodError) {
        return NextResponse.json(
          { error: "Falha ao consultar produtos para cálculo de frete.", code: "shipping_lookup_error" },
          { status: 500 },
        );
      }

      for (const row of dbProducts ?? []) {
        if (!organizationId) organizationId = row.organization_id;
        productsById.set(row.id, {
          id: row.id,
          fulfillment_mode: row.fulfillment_mode,
          source: row.source,
          revenue_domain: row.revenue_domain,
          category: row.category,
          price_cents: row.price_cents,
          weight_grams: row.weight_grams,
          width_cm: row.width_cm,
          height_cm: row.height_cm,
          length_cm: row.length_cm,
        });
      }

      const variantIds = Array.from(
        new Set(requestedItems.map((i) => i.variantId).filter((id): id is string => Boolean(id && UUID_RE.test(id)))),
      );
      if (variantIds.length > 0) {
        const { data: dbVariants, error: varError } = await supabase
          .from("product_variants")
          .select("id, product_id, price_cents, is_active")
          .in("id", variantIds);

        if (varError) {
          return NextResponse.json(
            { error: "Falha ao consultar variações para cálculo de frete.", code: "shipping_lookup_error" },
            { status: 500 },
          );
        }

        for (const v of dbVariants ?? []) {
          variantsById.set(v.id, v);
        }
      }
    }

    const pkg = resolveVerifiedShippingPackage(requestedItems, productsById, variantsById);
    if (!pkg.ok) {
      return NextResponse.json({ error: pkg.error, code: pkg.code }, { status: 400 });
    }

    if (!pkg.value.hasPhysical) {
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

    const settings = await getStoreSettings(organizationId);
    const originPostalCode = settings.shipping_origin_cep || "01001000";

    const quotes = await calculateShipping({
      originPostalCode,
      destinationPostalCode: cleanDest,
      items: pkg.value.physicalItems,
    });

    // Sem token do Melhor Envio o cliente devolve a tabela da loja: a resposta sai marcada (P0-5).
    const isEstimate = !getMelhorEnvioToken();
    const options = withFreeShipping(
      markEstimate(quotes, isEstimate),
      pkg.value.subtotalCents,
      settings.free_shipping_min_cents,
    );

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
