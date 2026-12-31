import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { log } from "@/lib/observability/log";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { createPixPayment, createPreference, getMercadoPagoAccessToken } from "@/lib/integrations/mercado-pago/client";
import { calculateShipping } from "@/lib/integrations/melhor-envio/client";
import { getStoreSettings, validateCoupon } from "@/lib/store/repository";
import { withFreeShipping } from "@/lib/commerce/shipping";
import { resolveOrderCoupon } from "@/lib/commerce/cart";
import { isAffiliateProduct } from "@/lib/commerce/affiliate";
import { pixDiscountCents as computePixDiscountCents } from "@/lib/commerce/pricing";
import { hasVariants, variantLabel } from "@/lib/commerce/variants";
import { getClientIp, orderAccessCookieName } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import {
  firstInvalidField,
  normalizeCheckoutCustomer,
  normalizeCheckoutCustomerExtras,
  normalizeShippingAddress,
  validateCheckoutForm,
  type CheckoutFormValues,
} from "@/lib/commerce/checkout-form";
import { getCheckoutReadiness } from "@/lib/store/checkout-readiness";
import { sendStoreEmail } from "@/lib/store/email";
import { buildOrderCreatedEmail } from "@/lib/store/order-emails";
import { sanitizeOrderAttribution } from "@/lib/analytics/attribution";
import { serverMayRecordMeasurement } from "@/lib/analytics/consent";
import { recordOrderAttribution } from "@/lib/analytics/server";

/** O que o checkout faz de verdade neste ambiente (sem expor chave nenhuma). */
export async function GET() {
  return NextResponse.json(getCheckoutReadiness(), { headers: { "Cache-Control": "no-store" } });
}

function generateValidOrderCode(): string {
  const timePart = Date.now().toString(36).toUpperCase().slice(-5);
  const randPart = randomBytes(2).toString("hex").toUpperCase();
  return `SMK-${timePart}${randPart}`;
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = await consumeStoreRateLimit({
      scope: "store_checkout",
      subject: clientIp,
      maxRequests: 15,
      windowMs: 5 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas de checkout. Aguarde alguns instantes.", code: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const body = await request.json();
    const { items, customer, shippingAddress, shippingOption, couponCode, paymentMethod } = body;
    // Origem da visita (L5): validada aqui; sem medição permitida não guarda nada além do "não".
    // Segunda trava: o cookie de escolha e o GPC valem também aqui, não só o que o navegador diz.
    const attribution = sanitizeOrderAttribution(body?.attribution, {
      allowed: serverMayRecordMeasurement({
        cookieHeader: request.headers.get("cookie"),
        secGpc: request.headers.get("sec-gpc"),
        now: new Date(),
      }),
    });

    if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
      return NextResponse.json(
        { error: "O carrinho está vazio ou excede o limite de 30 itens.", code: "empty_cart" },
        { status: 400 },
      );
    }

    // Mesmas regras da tela (src/lib/commerce/checkout-form.ts): CPF/CNPJ com dígito verificador, DDD real.
    const formValues: CheckoutFormValues = {
      name: String(customer?.name ?? ""),
      email: String(customer?.email ?? ""),
      document: String(customer?.document ?? ""),
      documentType: customer?.documentType === "CNPJ" ? "CNPJ" : "CPF",
      phone: String(customer?.phone ?? ""),
      notes: typeof body?.notes === "string" ? body.notes : "",
    };
    const customerErrors = validateCheckoutForm(formValues, { hasPhysical: false });
    if (firstInvalidField(customerErrors)) {
      return NextResponse.json(
        { error: "Confira os dados do comprador.", code: "invalid_customer", fieldErrors: customerErrors },
        { status: 400 },
      );
    }
    const { name: cleanName, email: cleanEmail, document: cleanDoc, phone: cleanPhone } = normalizeCheckoutCustomer(formValues);
    const { documentType: cleanDocType, notes: cleanNotes } = normalizeCheckoutCustomerExtras(formValues);

    // Sem meio de pagamento configurado não se cria pedido: nada de estoque preso nem QR ilustrativo (L4).
    if (!getCheckoutReadiness().payment.ready) {
      return NextResponse.json(
        {
          error: "Os pagamentos da loja ainda estão aguardando configuração. Nenhum pedido foi criado e nada foi cobrado.",
          code: "payment_not_configured",
        },
        { status: 503 },
      );
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Serviço temporariamente indisponível.", code: "service_unavailable" },
        { status: 503 },
      );
    }

    // 1. Busca os dados reais dos produtos no banco (nunca confia no preço enviado pelo navegador)
    type RawItem = { productId: string; variantId?: string | null; quantity: number };
    const productIds = (items as RawItem[]).map((i) => String(i.productId));
    if (productIds.some((id) => String(id).startsWith("demo-"))) {
      return NextResponse.json(
        { error: "Item de demonstração visual: cadastre produtos reais no painel para realizar compras.", code: "demo_item_not_purchasable" },
        { status: 400 },
      );
    }
    const { data: dbProducts, error: prodError } = await supabase
      .from("products")
      .select("*")
      .in("id", productIds)
      .eq("is_published_in_store", true)
      .eq("status", "active");

    if (prodError || !dbProducts || dbProducts.length === 0) {
      return NextResponse.json(
        { error: "Um ou mais produtos não estão mais disponíveis no catálogo.", code: "products_unavailable" },
        { status: 400 },
      );
    }

    type DbProduct = {
      id: string; name: string; slug: string; sku: string | null;
      price_cents: number; image_urls: unknown; fulfillment_mode: string;
      organization_id: string; track_inventory: boolean; stock_quantity: number;
      weight_grams: number | null; height_cm: number | null; width_cm: number | null; length_cm: number | null;
      variant_option_names?: string[] | null;
    };
    type DbVariant = {
      id: string; product_id: string; option_values: string[]; sku: string | null;
      price_cents: number | null; stock_quantity: number; image_url: string | null; is_active: boolean;
    };
    const prodMap = new Map<string, DbProduct>(
      (dbProducts as unknown as DbProduct[]).map((p) => [p.id, p])
    );

    // Variações (L1b): preço e estoque vêm da variação escolhida, lida do banco.
    const variantIds = Array.from(
      new Set((items as RawItem[]).map((i) => (i.variantId ? String(i.variantId) : "")).filter(Boolean)),
    );
    const variantMap = new Map<string, DbVariant>();
    if (variantIds.length > 0) {
      const { data: dbVariants, error: variantError } = await supabase
        .from("product_variants" as never)
        .select("id, product_id, option_values, sku, price_cents, stock_quantity, image_url, is_active")
        .in("id", variantIds);
      if (variantError) {
        log("error", "store.checkout.variants_failed", { error: variantError.message });
        return NextResponse.json(
          { error: "Não conseguimos conferir as opções escolhidas agora. Tente de novo em instantes.", code: "service_unavailable" },
          { status: 503 },
        );
      }
      for (const v of (dbVariants ?? []) as unknown as DbVariant[]) variantMap.set(v.id, v);
    }

    let itemsSubtotalCents = 0;
    let hasPhysical = false;
    const validatedOrderItems: Array<Record<string, unknown>> = [];
    const mpItems: Array<{ id: string; title: string; quantity: number; unit_price: number; description: string }> = [];

    const organizationId = dbProducts[0]?.organization_id;
    const hasMixedOrganizations = (dbProducts as unknown as DbProduct[]).some((p) => p.organization_id !== organizationId);
    if (!organizationId || hasMixedOrganizations) {
      return NextResponse.json(
        { error: "Os itens do carrinho pertencem a catálogos distintos. Revise sua sacola.", code: "mixed_organizations" },
        { status: 400 },
      );
    }
    const settings = await getStoreSettings(organizationId);
    if (!settings.is_store_active) {
      return NextResponse.json(
        {
          error: "A loja está temporariamente pausada para manutenção. Nenhum pedido foi criado e nada foi cobrado.",
          code: "store_paused",
        },
        { status: 503 },
      );
    }

    for (const rawItem of (items as RawItem[])) {
      const item = rawItem;
      const prod = prodMap.get(item.productId);
      if (!prod) {
        return NextResponse.json(
          { error: `Produto indisponível ou removido da loja.`, code: "item_not_found" },
          { status: 400 },
        );
      }

      if (isAffiliateProduct(prod)) {
        return NextResponse.json(
          { error: `"${prod.name}" é um achado de afiliado e deve ser adquirido diretamente na loja parceira.`, code: "external_product_cannot_checkout" },
          { status: 400 },
        );
      }

      const effectiveMode = prod.fulfillment_mode || "internal_physical";
      const rawQty = Math.round(Number(item.quantity) || 1);
      if (!Number.isFinite(rawQty) || rawQty <= 0 || rawQty > 100) {
        return NextResponse.json(
          { error: "Quantidade inválida para item do carrinho.", code: "invalid_quantity" },
          { status: 400 },
        );
      }
      if (effectiveMode === "internal_digital" && rawQty > 1) {
        return NextResponse.json(
          { error: `Produtos digitais como "${prod.name}" permitem apenas 1 unidade por pedido.`, code: "digital_quantity_limit" },
          { status: 400 },
        );
      }
      const qty = rawQty;

      const optionNames = Array.isArray(prod.variant_option_names) ? prod.variant_option_names : [];
      const requestedVariantId = item.variantId ? String(item.variantId) : null;
      if (hasVariants(optionNames) && !requestedVariantId) {
        return NextResponse.json(
          { error: `Escolha ${optionNames.join(" e ").toLowerCase()} de "${prod.name}" antes de finalizar.`, code: "variant_required" },
          { status: 400 },
        );
      }
      const variant = requestedVariantId ? variantMap.get(requestedVariantId) : undefined;
      if (
        requestedVariantId &&
        (!hasVariants(optionNames) || !variant || variant.product_id !== prod.id || !variant.is_active ||
          variant.option_values.length !== optionNames.length)
      ) {
        return NextResponse.json(
          { error: `A opção escolhida de "${prod.name}" não está mais à venda. Escolha outra na página do produto.`, code: "variant_unavailable" },
          { status: 400 },
        );
      }
      const label = variant ? variantLabel(optionNames, variant.option_values) : null;
      const displayName = label ? `${prod.name} (${label})` : prod.name;
      const availableStock = variant ? Number(variant.stock_quantity) : prod.stock_quantity;

      // Verificação de estoque para produtos com controle ativo (da variação, quando houver)
      if (effectiveMode === "internal_physical" && prod.track_inventory && availableStock < qty) {
        return NextResponse.json(
          {
            error: availableStock > 0
              ? `Restam ${availableStock} unidade(s) de "${displayName}". Ajuste a quantidade no carrinho.`
              : `"${displayName}" esgotou. Remova do carrinho para continuar.`,
            code: "insufficient_stock",
          },
          { status: 400 },
        );
      }

      if (effectiveMode === "internal_physical") {
        hasPhysical = true;
      }

      const unitPriceCents = Number(variant?.price_cents ?? prod.price_cents);
      const subtotalCents = unitPriceCents * qty;
      itemsSubtotalCents += subtotalCents;

      let images: string[] = [];
      if (Array.isArray(prod.image_urls)) images = prod.image_urls;
      else if (typeof prod.image_urls === "string") {
        try { images = JSON.parse(prod.image_urls); } catch { images = [prod.image_urls]; }
      }

      validatedOrderItems.push({
        product_id: prod.id,
        variant_id: variant?.id ?? null,
        variant_label: label,
        product_name: prod.name,
        product_slug: prod.slug || prod.id,
        sku: variant?.sku || prod.sku || null,
        image_url: variant?.image_url || images[0] || null,
        fulfillment_mode: effectiveMode,
        quantity: qty,
        unit_price_cents: unitPriceCents,
        subtotal_cents: subtotalCents,
      });

      mpItems.push({
        id: variant ? `${prod.id}:${variant.id}` : prod.id,
        title: displayName,
        description: displayName,
        quantity: qty,
        unit_price: Number((unitPriceCents / 100).toFixed(2)),
      });
    }

    // 2. Valida e recalcula frete autoritativamente no servidor (nunca confia no valor enviado pelo navegador)
    let shippingAmountCents = 0;
    let resolvedShippingOption = shippingOption as
      | { serviceId?: string; serviceName?: string; carrierName?: string; deliveryDays?: number }
      | undefined;

    let cleanAddress: ReturnType<typeof normalizeShippingAddress> | null = null;
    // Sem transportadora configurada o frete seria a tabela de estimativa: serve para simular, não para cobrar (L4).
    if (hasPhysical && !getCheckoutReadiness().shipping.live) {
      return NextResponse.json(
        {
          error: "O frete da loja ainda está aguardando configuração, então produtos físicos não podem ser comprados agora. Nada foi cobrado.",
          code: "shipping_not_configured",
        },
        { status: 503 },
      );
    }
    if (hasPhysical) {
      const addressValues: CheckoutFormValues = {
        ...formValues,
        postalCode: String(shippingAddress?.postalCode ?? ""),
        street: String(shippingAddress?.street ?? ""),
        number: String(shippingAddress?.number ?? ""),
        complement: String(shippingAddress?.complement ?? ""),
        neighborhood: String(shippingAddress?.neighborhood ?? ""),
        city: String(shippingAddress?.city ?? ""),
        state: String(shippingAddress?.state ?? ""),
      };
      const addressErrors = validateCheckoutForm(addressValues, { hasPhysical: true });
      if (firstInvalidField(addressErrors)) {
        return NextResponse.json(
          { error: "Confira o endereço de entrega.", code: "missing_shipping_address", fieldErrors: addressErrors },
          { status: 400 },
        );
      }
      cleanAddress = normalizeShippingAddress(addressValues);
      const cleanDestCep = cleanAddress.postalCode;

      const originPostalCode = settings.shipping_origin_cep || "01001000";
      const physicalShippingItems = validatedOrderItems
        .filter((i) => i.fulfillment_mode === "internal_physical")
        .map((i) => {
          const prod = prodMap.get(String(i.product_id));
          return {
            id: i.variant_id ? `${String(i.product_id)}:${String(i.variant_id)}` : String(i.product_id),
            width: Number(prod?.width_cm || 15),
            height: Number(prod?.height_cm || 5),
            length: Number(prod?.length_cm || 20),
            weight: Number(prod?.weight_grams ? prod.weight_grams / 1000 : 0.3),
            insurance_value: Number((Number(i.unit_price_cents) / 100).toFixed(2)),
            quantity: Number(i.quantity),
          };
        });

      // Mesma regra da simulação (src/lib/commerce/shipping.ts): frete grátis com o prazo real.
      const serverQuotes = withFreeShipping(
        await calculateShipping({
          originPostalCode,
          destinationPostalCode: cleanDestCep,
          items: physicalShippingItems,
        }),
        itemsSubtotalCents,
        settings.free_shipping_min_cents,
      );

      if (serverQuotes.length === 0) {
        return NextResponse.json(
          { error: "Nenhuma opção de entrega disponível para o CEP informado.", code: "shipping_unavailable" },
          { status: 400 },
        );
      }

      const requestedId = String(shippingOption?.serviceId || "").trim();
      const matchedQuote = requestedId
        ? serverQuotes.find((q) => q.serviceId === requestedId)
        : serverQuotes[0];
      if (!matchedQuote) {
        return NextResponse.json(
          {
            error: "A opção de frete escolhida não está mais disponível para este carrinho. Recalcule o frete e escolha uma nova opção.",
            code: "shipping_quote_changed",
          },
          { status: 409 },
        );
      }
      if (
        typeof shippingOption?.priceCents === "number" &&
        Number.isFinite(shippingOption.priceCents) &&
        Math.abs(Math.round(shippingOption.priceCents) - Math.round(Number(matchedQuote.priceCents))) > 1
      ) {
        return NextResponse.json(
          {
            error: "O valor do frete foi atualizado pela transportadora. Recalcule o frete antes de concluir o pedido.",
            code: "shipping_quote_changed",
          },
          { status: 409 },
        );
      }
      shippingAmountCents = Math.max(0, Number(matchedQuote.priceCents));
      resolvedShippingOption = {
        serviceId: matchedQuote.serviceId,
        serviceName: matchedQuote.serviceName,
        carrierName: matchedQuote.carrierName,
        deliveryDays: matchedQuote.deliveryDays,
      };
    }

    // 3. Validação segura do cupom no banco
    // A sacola mostrou o desconto: cupom inválido recusa (409) em vez de cobrar sem ele (L3).
    const couponResult = resolveOrderCoupon(
      couponCode,
      couponCode ? await validateCoupon(organizationId, String(couponCode), itemsSubtotalCents) : null,
    );
    if (!couponResult.ok) {
      return NextResponse.json({ error: couponResult.error, code: couponResult.code }, { status: couponResult.status });
    }
    const discountAmountCents = couponResult.discountCents;
    const appliedCouponCode = couponResult.code;

    const resolvedPaymentMethod =
      paymentMethod === "credit_card" || paymentMethod === "boleto" || paymentMethod === "checkout_pro"
        ? paymentMethod
        : "pix";

    // Desconto PIX real (mesma regra de arredondamento da vitrine: `pixDiscountCents`)
    const pixDiscountCents =
      resolvedPaymentMethod === "pix"
        ? computePixDiscountCents(Math.max(0, itemsSubtotalCents - discountAmountCents), settings.payment_terms)
        : 0;
    const totalDiscountCents = discountAmountCents + pixDiscountCents;

    const totalAmountCents = Math.max(0, itemsSubtotalCents - totalDiscountCents + shippingAmountCents);
    if (totalAmountCents < 100) {
      return NextResponse.json(
        {
          error: "O valor final após descontos precisa ser de pelo menos R$ 1,00 para processar o pagamento.",
          code: "order_total_below_minimum",
        },
        { status: 400 },
      );
    }

    // 4. Criação do Pedido no banco (via RPC atômica `store_create_order` com fallback retrocompatível)
    const generatedCode = generateValidOrderCode();
    const rawAccessToken = randomBytes(24).toString("hex");
    const accessTokenHash = createHash("sha256").update(rawAccessToken).digest("hex");
    const hasMercadoPago = Boolean(getMercadoPagoAccessToken());
    const paymentProvider = hasMercadoPago ? "mercado_pago" : "none";

    let orderRecord: Record<string, unknown> | null = null;
    const rpcItems = validatedOrderItems.map((item) => ({
      product_id: String(item.product_id),
      ...(item.variant_id ? { variant_id: String(item.variant_id) } : {}),
      quantity: Number(item.quantity),
    }));
    const hasVariantItems = validatedOrderItems.some((item) => Boolean(item.variant_id));

    const baseRpcArgs = {
      p_organization_id: organizationId,
      p_order_code: generatedCode,
      p_access_token_hash: accessTokenHash,
      p_customer_name: cleanName,
      p_customer_email: cleanEmail,
      p_customer_phone: cleanPhone,
      p_shipping_address: hasPhysical ? cleanAddress : null,
      p_items: rpcItems,
      p_coupon_code: appliedCouponCode,
      p_shipping_cents: shippingAmountCents,
      p_shipping_provider: hasPhysical ? "melhor_envio" : "digital",
      p_shipping_service_id: hasPhysical ? resolvedShippingOption?.serviceId || null : null,
      p_shipping_service_name: hasPhysical ? resolvedShippingOption?.serviceName || null : "Entrega Digital",
      p_shipping_carrier: hasPhysical ? resolvedShippingOption?.carrierName || null : "SMKON Digital",
      p_shipping_delivery_days: hasPhysical ? Number(resolvedShippingOption?.deliveryDays ?? 5) : 0,
      p_payment_provider: paymentProvider,
      p_payment_method: resolvedPaymentMethod,
    };

    const callRpc = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: Record<string, unknown> | null; error: { message?: string; code?: string } | null }>;

    let { data: rpcData, error: rpcError } = await callRpc("store_create_order", {
      ...baseRpcArgs,
      p_customer_document: cleanDoc,
      p_customer_document_type: cleanDocType,
      p_notes: cleanNotes ?? null,
      p_pix_discount_cents: pixDiscountCents,
    });

    // Retrocompatibilidade: se o banco ainda estiver na assinatura V2 de 17 parâmetros, chama V2 e persiste notes.
    if (rpcError && (rpcError.code === "PGRST202" || /could not find the function/i.test(rpcError.message ?? ""))) {
      const fallbackRes = await callRpc("store_create_order", baseRpcArgs);
      rpcData = fallbackRes.data;
      rpcError = fallbackRes.error;
      if (!rpcError && rpcData && cleanNotes) {
        const fallbackId = String(rpcData.order_id ?? rpcData.id ?? "");
        if (fallbackId) {
          await supabase.from("store_orders").update({ notes: cleanNotes }).eq("id", fallbackId);
        }
      }
    }

    if (!rpcError && rpcData) {
      orderRecord = rpcData;
    } else if (rpcError) {
      const msg = String(rpcError.message || "");
      const businessErrors: Record<string, { status: number; error: string }> = {
        insufficient_stock: { status: 409, error: "Estoque insuficiente para um ou mais produtos." },
        product_unavailable: { status: 400, error: "Um ou mais produtos estão indisponíveis no momento." },
        coupon_invalid: { status: 400, error: "Cupom inválido ou expirado." },
        coupon_limit_reached: { status: 400, error: "Este cupom atingiu o limite máximo de utilizações." },
        coupon_already_used_by_customer: { status: 400, error: "Este cupom permite apenas 1 utilização por cliente." },
        coupon_min_order_not_met: { status: 400, error: "O valor mínimo para uso do cupom não foi atingido." },
        shipping_address_required: { status: 400, error: "Endereço de entrega completo é obrigatório." },
        external_product_cannot_checkout: { status: 400, error: "Itens de afiliado não podem ser finalizados no checkout interno." },
        product_price_unavailable: { status: 400, error: "Um ou mais produtos estão sem preço válido configurado." },
        variant_required: { status: 400, error: "Escolha as opções do produto antes de finalizar." },
        variant_unavailable: { status: 400, error: "Uma opção escolhida não está mais à venda. Escolha outra na página do produto." },
      };

      const matchedKey = Object.keys(businessErrors).find((k) => msg.includes(k));
      if (matchedKey) {
        return NextResponse.json(
          { error: businessErrors[matchedKey].error, code: matchedKey },
          { status: businessErrors[matchedKey].status },
        );
      }

      log("error", "store.checkout.rpc_failed", { message: msg, code: rpcError.code, hasVariantItems });
      return NextResponse.json(
        {
          error: "Não foi possível reservar o estoque e registrar o pedido com segurança agora. Tente novamente em instantes.",
          code: "order_creation_unavailable",
        },
        { status: 503 },
      );
    }

    if (!orderRecord) {
      log("error", "store.checkout.rpc_empty_response", { orderCode: generatedCode });
      return NextResponse.json(
        {
          error: "Não foi possível confirmar a criação do pedido. Tente novamente em instantes.",
          code: "order_creation_unavailable",
        },
        { status: 503 },
      );
    }

    const orderId = String(orderRecord.order_id ?? orderRecord.id ?? "");
    const orderCode = String(orderRecord.order_code || generatedCode);
    const persistedTotalCents = Number(orderRecord.total_cents ?? totalAmountCents);

    // UTMs da visita gravadas no pedido (ADR-008). Falhar aqui não impede a compra.
    if (orderId && organizationId) {
      await recordOrderAttribution(supabase, { orderId, organizationId, attribution });
      // Marca eventual carrinho abandonado como recuperado (ignora silenciosamente se tabela V3 ainda não existe).
      await (supabase.from("store_abandoned_carts" as never) as unknown as {
        update: (v: Record<string, unknown>) => { eq: (c: string, val: unknown) => { eq: (c: string, val: unknown) => { is: (c: string, val: null) => Promise<unknown> } } };
      })
        .update({ recovered_order_id: orderId, updated_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("customer_email", cleanEmail)
        .is("recovered_order_id", null)
        .catch(() => undefined);
    }

    revalidateStorefront({
      slugs: Array.from(prodMap.values()).map((p) => p.slug),
    });

    const payer = {
      email: cleanEmail,
      first_name: cleanName.split(" ")[0],
      last_name: cleanName.split(" ").slice(1).join(" ") || "Cliente",
      identification: {
        type: cleanDocType,
        number: cleanDoc,
      },
    };

    const returnBaseUrl =
      process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://smkon.smkonlj.workers.dev";

    const notifyOrderCreated = () =>
      sendStoreEmail({
        to: cleanEmail,
        ...buildOrderCreatedEmail({
          storeName: settings.store_name,
          orderCode,
          customerName: cleanName,
          totalCents: persistedTotalCents,
          paymentMethod: resolvedPaymentMethod,
          items: validatedOrderItems.map((i) => ({
            name: i.variant_label ? `${String(i.product_name)} (${String(i.variant_label)})` : String(i.product_name),
            quantity: Number(i.quantity),
            subtotalCents: Number(i.subtotal_cents),
          })),
          siteUrl: returnBaseUrl,
        }),
      }).catch((err) => {
        log("warn", "store.checkout.email_failed", { orderCode, error: String(err) });
      });

    // Rollback atômico: se o provedor de pagamento falhar após reservar estoque/cupom, cancela o pedido imediatamente.
    const rollbackOrderOnGatewayFailure = async (reason: string) => {
      if (!orderId) return;
      const { error: cancelErr } = await supabase.rpc("store_confirm_payment", {
        p_order_id: orderId,
        p_provider: paymentProvider,
        p_external_payment_id: `gateway-init-failed:${orderCode}`,
        p_payment_status: "cancelled",
        p_payment_method: resolvedPaymentMethod,
        p_amount_cents: persistedTotalCents,
        p_fee_cents: 0,
      });
      if (cancelErr) {
        log("error", "store.checkout.rollback_failed", { orderCode, reason, error: cancelErr.message });
      } else {
        revalidateStorefront({ slugs: Array.from(prodMap.values()).map((p) => p.slug) });
        log("warn", "store.checkout.rolled_back", { orderCode, reason });
      }
    };

    // 5. Integração com Provedor de Pagamentos + persistência no pedido
    if (resolvedPaymentMethod === "credit_card" || resolvedPaymentMethod === "boleto" || resolvedPaymentMethod === "checkout_pro") {
      const excludedPaymentTypes =
        resolvedPaymentMethod === "credit_card"
          ? ["ticket"]
          : resolvedPaymentMethod === "boleto"
            ? ["credit_card", "debit_card"]
            : undefined;

      let preference;
      try {
        preference = await createPreference({
          orderCode,
          items: mpItems,
          payer,
          shippingAmountCents,
          discountAmountCents,
          returnBaseUrl,
          excludedPaymentTypes,
          statementDescriptor: settings.store_name,
        });
      } catch (gatewayErr) {
        await rollbackOrderOnGatewayFailure(String(gatewayErr));
        return NextResponse.json(
          {
            error: "O meio de pagamento não respondeu ao iniciar a cobrança. Nenhum valor foi cobrado e seu estoque foi liberado. Tente novamente.",
            code: "payment_gateway_unavailable",
          },
          { status: 502 },
        );
      }

      const checkoutUrl = preference.init_point || preference.sandbox_init_point;

      if (orderId) {
        await supabase
          .from("store_orders")
          .update({
            external_payment_id: String(preference.id),
            payment_checkout_url: checkoutUrl,
            ...(resolvedPaymentMethod === "boleto" ? { boleto_url: checkoutUrl } : {}),
            updated_at: new Date().toISOString(),
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any)
          .eq("id", orderId);
      }

      await notifyOrderCreated();

      const res = NextResponse.json({
        orderCode,
        status: "pending_payment",
        paymentMethod: resolvedPaymentMethod,
        paymentProvider,
        totalAmountCents: persistedTotalCents,
        checkoutUrl,
      });
      res.cookies.set(orderAccessCookieName(orderCode), rawAccessToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 14,
      });
      return res;
    }

    // PIX padrão
    const pixExpiryMin = Number(process.env.PIX_ORDER_EXPIRY_MINUTES);
    let pixData;
    try {
      pixData = await createPixPayment({
        orderCode,
        amountCents: persistedTotalCents,
        payer,
        expiresInMinutes: Number.isFinite(pixExpiryMin) ? pixExpiryMin : 45,
      });
    } catch (gatewayErr) {
      await rollbackOrderOnGatewayFailure(String(gatewayErr));
      return NextResponse.json(
        {
          error: "Não foi possível gerar o QR Code PIX no momento. Nenhum valor foi cobrado e seu pedido não foi confirmado. Tente novamente.",
          code: "payment_gateway_unavailable",
        },
        { status: 502 },
      );
    }

    if (orderId) {
      await supabase
        .from("store_orders")
        .update({
          external_payment_id: String(pixData.id),
          pix_qr_code: pixData.qr_code || null,
          pix_qr_code_base64: pixData.qr_code_base64 || null,
          payment_checkout_url: pixData.ticket_url || null,
          updated_at: new Date().toISOString(),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        .eq("id", orderId);
    }

    await notifyOrderCreated();

    const res = NextResponse.json({
      orderCode,
      status: "pending_payment",
      paymentMethod: "pix",
      paymentProvider,
      totalAmountCents: persistedTotalCents,
      pix: {
        qrCode: pixData.qr_code,
        qrCodeBase64: pixData.qr_code_base64,
        ticketUrl: pixData.ticket_url,
        expiresAt: pixData.date_of_expiration,
      },
    });
    res.cookies.set(orderAccessCookieName(orderCode), rawAccessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    log("error", "store.checkout.exception", { error: String(err) });
    return NextResponse.json(
      { error: "Não foi possível processar o checkout no momento. Tente novamente.", code: "checkout_error" },
      { status: 500 },
    );
  }
}
