import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { log } from "@/lib/observability/log";
import { createServiceClient } from "@/lib/supabase/service";
import { verifyMercadoPagoWebhook } from "@/lib/integrations/mercado-pago/validator";
import { getMercadoPagoAccessToken, getMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";
import { createDeliveryToken, finalizeDigitalDeliveries, siteBaseUrl, type DeliveryToken } from "@/lib/store/digital-delivery-service";
import { sendStoreEmail } from "@/lib/store/email";
import { buildOwnerNewSaleEmail, buildOwnerRefundDueEmail, buildPaymentApprovedEmail } from "@/lib/store/order-emails";
import { getStoreSettings } from "@/lib/store/repository";
import { isOrderClosed } from "@/lib/commerce/digital-delivery";
import { recordPurchaseEvent } from "@/lib/analytics/server";
import { sendMetaCapiPurchase } from "@/lib/analytics/meta-capi";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";

function mapMercadoPagoStatus(status: string): "pending" | "approved" | "rejected" | "refunded" | "cancelled" {
  switch (status) {
    case "approved":
    case "authorized":
      return "approved";
    case "refunded":
    case "charged_back":
      return "refunded";
    case "cancelled":
      return "cancelled";
    case "rejected":
      return "rejected";
    default:
      return "pending";
  }
}

export async function POST(request: NextRequest) {
  try {
    const xSignature = request.headers.get("x-signature");
    const xRequestId = request.headers.get("x-request-id");
    const searchParams = request.nextUrl.searchParams;

    let body: { data?: { id?: string | number }; type?: string; action?: string } = {};
    try {
      body = (await request.json()) as { data?: { id?: string | number }; type?: string; action?: string };
    } catch {
      // Alguns pings do MP mandam corpo vazio com query string
    }

    const dataId = body?.data?.id || searchParams.get("id") || searchParams.get("data.id");
    const topic = String(body?.type || body?.action || searchParams.get("topic") || searchParams.get("type") || "");

    // Validação criptográfica obrigatória (fail-closed: sem segredo, recusa a requisição)
    const webhookSecret = (process.env.MERCADO_PAGO_WEBHOOK_SECRET || "").trim();
    if (!webhookSecret) {
      log("error", "mp.webhook.secret_missing", { dataId });
      return NextResponse.json({ error: "Webhook não configurado.", code: "webhook_not_configured" }, { status: 503 });
    }

    const isValid = verifyMercadoPagoWebhook({
      xSignatureHeader: xSignature,
      xRequestIdHeader: xRequestId,
      dataId: dataId ? String(dataId) : null,
      webhookSecret,
    });

    if (!isValid) {
      log("warn", "mp.webhook.invalid_signature", { dataId, xSignature });
      return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
    }

    // Se não for evento de pagamento sem ID, responde 200 OK; se ID tiver formato inválido, bloqueia com 400
    if (dataId && !/^[0-9A-Za-z_-]{1,64}$/.test(String(dataId))) {
      return NextResponse.json({ error: "Identificador de notificação inválido." }, { status: 400 });
    }
    if (!dataId || (topic && !topic.includes("payment"))) {
      return NextResponse.json({ received: true });
    }

    if (!getMercadoPagoAccessToken()) {
      log("warn", "mp.webhook.token_not_configured", { dataId });
      return NextResponse.json({ error: "Gateway não configurado." }, { status: 503 });
    }

    // Busca detalhes oficiais do pagamento na API do Mercado Pago
    const payment = await getMercadoPagoPayment(dataId);
    if (!payment) {
      log("warn", "mp.webhook.payment_not_found", { dataId });
      return NextResponse.json({ received: true });
    }

    const externalReference = String(payment.external_reference || "");
    const paymentStatus = String(payment.status || "");
    const transactionAmount = Number(payment.transaction_amount || 0);
    const amountCents = Math.round(transactionAmount * 100);

    if (!externalReference) {
      log("warn", "mp.webhook.no_external_reference", { dataId });
      return NextResponse.json({ received: true });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return NextResponse.json({ error: "Banco de dados indisponível." }, { status: 503 });
    }

    const { data: orderData, error: orderErr } = await supabase
      .from("store_orders")
      .select("*")
      .eq("order_code", externalReference)
      .maybeSingle();

    const order = orderData as unknown as {
      id: string;
      organization_id: string;
      order_code: string;
      status: string;
      payment_status: string;
      payment_provider: string;
      total_cents: number;
      customer_name: string;
      customer_email: string;
      has_physical_items?: boolean;
      has_digital_items?: boolean;
    } | null;

    if (orderErr || !order) {
      log("warn", "mp.webhook.order_not_found_in_db", { externalReference });
      return NextResponse.json({ received: true });
    }

    if (order.payment_provider === "none") {
      log("warn", "mp.webhook.dry_run_order_ignored", { externalReference });
      return NextResponse.json({ received: true });
    }

    const mappedStatus = mapMercadoPagoStatus(paymentStatus);
    const expectedTotalCents = Number(order.total_cents ?? 0);
    if (mappedStatus === "approved" && amountCents < Math.max(0, expectedTotalCents - 1)) {
      log("warn", "mp.webhook.amount_mismatch", {
        orderCode: externalReference,
        expectedTotalCents,
        amountCents,
      });
      return NextResponse.json({ error: "Divergência no valor pago." }, { status: 400 });
    }
    const paymentMethodId = payment.payment_method_id ? String(payment.payment_method_id) : null;
    const paymentTypeId = payment.payment_type_id ? String(payment.payment_type_id) : null;
    const mappedMethod =
      paymentMethodId === "pix"
        ? "pix"
        : paymentTypeId === "ticket" || paymentMethodId === "bolbradesco" || paymentMethodId === "pec"
          ? "boleto"
          : "credit_card";

    // Extrai taxas reais cobradas pelo Mercado Pago (`fee_details[].amount`) para o ledger financeiro.
    const feeDetails = Array.isArray(payment.fee_details)
      ? (payment.fee_details as Array<{ amount?: unknown }>)
      : [];
    const feeCents = Math.max(
      0,
      Math.round(
        feeDetails.reduce((sum, entry) => {
          const val = Number(entry?.amount ?? 0);
          return sum + (Number.isFinite(val) && val > 0 ? val * 100 : 0);
        }, 0),
      ),
    );

    // Prepara tokens de entrega digital caso seja aprovado e haja produtos digitais
    // O token cru fica só em memória até o e-mail (L4); o banco recebe o hash.
    const deliveryTokens: DeliveryToken[] = [];
    // Pedido cancelado no painel e pago depois (Pix ainda válido): não gera entrega nem e-mail.
    const orderClosed = isOrderClosed({ status: order.status, payment_status: order.payment_status });
    if (orderClosed && mappedStatus === "approved") {
      log("warn", "mp.webhook.approved_on_closed_order", { orderCode: externalReference, status: order.status });
    }
    if (mappedStatus === "approved" && order.has_digital_items && !orderClosed) {
      const { data: items } = await supabase
        .from("store_order_items")
        .select("id, fulfillment_mode")
        .eq("order_id", order.id)
        .eq("fulfillment_mode", "internal_digital");

      for (const item of items ?? []) deliveryTokens.push(createDeliveryToken(String(item.id)));
    }

    // Tenta confirmar via RPC atômica idempotente com assinatura oficial do banco
    const payloadHash = createHash("sha256").update(JSON.stringify(payment)).digest("hex");
    const { data: rpcResult, error: rpcError } = await supabase.rpc("store_confirm_payment", {
      p_order_id: order.id,
      p_provider: "mercado_pago",
      p_external_payment_id: String(dataId),
      p_payment_status: mappedStatus,
      p_payment_method: mappedMethod,
      p_amount_cents: amountCents,
      p_fee_cents: feeCents,
      p_payload_hash: payloadHash,
      p_delivery_tokens: deliveryTokens.map(({ order_item_id, token_hash, token_hint }) => ({ order_item_id, token_hash, token_hint })),
    });

    if (rpcError || !rpcResult) {
      log("error", "mp.webhook.rpc_failed", {
        error: rpcError?.message ?? "empty_rpc_result",
        code: rpcError?.code,
        orderCode: externalReference,
        mappedStatus,
      });
      return NextResponse.json(
        { error: "Falha ao confirmar pagamento de forma atômica.", code: "payment_confirmation_failed" },
        { status: 503 },
      );
    }

    const resultObj =
      typeof rpcResult === "object" && rpcResult !== null && !Array.isArray(rpcResult)
        ? (rpcResult as Record<string, unknown>)
        : {};

    if (resultObj.conflict === "payment_on_cancelled_order") {
      log("warn", "mp.webhook.payment_on_cancelled_order", {
        orderCode: externalReference,
        externalPaymentId: String(dataId),
        amountCents,
      });
      const alertSettings = await getStoreSettings(order.organization_id).catch(() => null);
      const ownerAlertEmail = alertSettings?.store_alert_email || alertSettings?.support_email || process.env.STORE_ALERT_EMAIL;
      if (ownerAlertEmail) {
        await sendStoreEmail({
          to: ownerAlertEmail,
          ...buildOwnerRefundDueEmail({
            storeName: alertSettings?.store_name || "SMKON Loja",
            orderCode: externalReference,
            amountCents,
            externalPaymentId: String(dataId),
            siteUrl: siteBaseUrl(),
          }),
        }).catch(() => undefined);
      }
      return NextResponse.json({ ok: true, source: "rpc", conflict: "payment_on_cancelled_order" });
    }

    const idempotent = resultObj.idempotent === true;
    const storeSettings = mappedStatus === "approved" && !orderClosed
      ? await getStoreSettings(order.organization_id).catch(() => null)
      : null;

    if (mappedStatus === "approved" && !orderClosed) {
      const funnelRes = await recordPurchaseEvent(supabase, order);
      // Meta Conversions API server-side (só envia se houve consentimento de medição e CAPI configurada).
      if (funnelRes.stored && !idempotent) {
        await sendMetaCapiPurchase({
          pixelId: storeSettings?.meta_pixel_id,
          orderId: order.id,
          orderCode: order.order_code,
          totalCents: expectedTotalCents || amountCents,
          customerEmail: order.customer_email,
          customerPhone: (orderData as Record<string, unknown>)?.customer_phone
            ? String((orderData as Record<string, unknown>).customer_phone)
            : null,
          siteUrl: siteBaseUrl(),
        }).catch(() => undefined);
      }
    }

    if (mappedStatus === "approved" && order.payment_status !== "approved" && !idempotent) {
      await supabase.from("store_shipment_events").insert({
        organization_id: order.organization_id,
        order_id: order.id,
        status: "PAGAMENTO_APROVADO",
        description: "Pagamento confirmado automaticamente via Mercado Pago.",
        location: "Sistema Central SMKON",
      });
    }

    if (mappedStatus === "approved" && order.has_digital_items && !idempotent && !orderClosed) {
      const delivery = await finalizeDigitalDeliveries(supabase, { order, tokens: deliveryTokens });
      log("info", "mp.webhook.digital_delivery", { orderCode: externalReference, emailStatus: delivery.emailStatus });
    }
    if (
      mappedStatus === "approved" &&
      order.payment_status !== "approved" &&
      !idempotent &&
      !orderClosed &&
      (!order.has_digital_items || order.has_physical_items)
    ) {
      const emailRes = await sendStoreEmail({
        to: order.customer_email,
        ...buildPaymentApprovedEmail({
          storeName: storeSettings?.store_name || "SMKON Loja",
          orderCode: order.order_code,
          customerName: order.customer_name,
          totalCents: expectedTotalCents || amountCents,
          hasPhysical: Boolean(order.has_physical_items),
          siteUrl: siteBaseUrl(),
        }),
      });
      log("info", "mp.webhook.payment_approved_email", { orderCode: externalReference, sent: emailRes.sent });
    }

    // Alerta operacional para o lojista quando uma venda é aprovada
    if (mappedStatus === "approved" && order.payment_status !== "approved" && !idempotent && !orderClosed) {
      const ownerAlertEmail = storeSettings?.store_alert_email || storeSettings?.support_email || process.env.STORE_ALERT_EMAIL;
      if (ownerAlertEmail && ownerAlertEmail.toLowerCase() !== order.customer_email.toLowerCase()) {
        await sendStoreEmail({
          to: ownerAlertEmail,
          ...buildOwnerNewSaleEmail({
            storeName: storeSettings?.store_name || "SMKON Loja",
            orderCode: order.order_code,
            customerName: order.customer_name,
            customerEmail: order.customer_email,
            totalCents: expectedTotalCents || amountCents,
            paymentMethod: mappedMethod,
            hasPhysical: Boolean(order.has_physical_items),
            hasDigital: Boolean(order.has_digital_items),
            siteUrl: siteBaseUrl(),
          }),
        }).catch(() => undefined);
      }
    }

    if (mappedStatus === "cancelled" || mappedStatus === "rejected" || mappedStatus === "refunded") {
      revalidateStorefront();
    }

    log("info", "mp.webhook.confirmed_via_rpc", { orderCode: externalReference, mappedStatus, rpcResult: resultObj });
    return NextResponse.json({ ok: true, source: "rpc" });
  } catch (err) {
    log("error", "mp.webhook.error", { error: String(err) });
    return NextResponse.json({ error: "Erro interno no webhook." }, { status: 500 });
  }
}
