import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { log } from "@/lib/observability/log";
import { createServiceClient } from "@/lib/supabase/service";
import { verifyMercadoPagoWebhook } from "@/lib/integrations/mercado-pago/validator";
import { getMercadoPagoAccessToken, getMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";
import { createDeliveryToken, finalizeDigitalDeliveries, type DeliveryToken } from "@/lib/store/digital-delivery-service";
import { isOrderClosed } from "@/lib/commerce/digital-delivery";
import { recordPurchaseEvent } from "@/lib/analytics/server";
import { markCartRecoveryConverted } from "@/lib/store/cart-recovery-service";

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

    // Validação criptográfica da assinatura
    const webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET || "";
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
    const mappedMethod =
      paymentMethodId === "pix"
        ? "pix"
        : paymentMethodId === "bolbradesco" || paymentMethodId === "pec"
          ? "boleto"
          : "credit_card";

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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: rpcResult, error: rpcError } = await (supabase.rpc as any)("store_confirm_payment", {
      p_order_id: order.id,
      p_provider: "mercado_pago",
      p_external_payment_id: String(dataId),
      p_payment_status: mappedStatus,
      p_payment_method: mappedMethod,
      p_amount_cents: amountCents,
      p_fee_cents: 0,
      p_payload_hash: payloadHash,
      p_delivery_tokens: deliveryTokens.map(({ order_item_id, token_hash, token_hint }) => ({ order_item_id, token_hash, token_hint })),
    });

    if (!rpcError && rpcResult) {
      // Funil (L5): a venda entra no Painel só aprovada, uma vez por pedido (event_id do pedido).
      if (mappedStatus === "approved" && !orderClosed) {
        await recordPurchaseEvent(supabase, order);
        // L7: lembrete de sacola para só com pagamento aprovado (Pix gerado e não pago segue abandono).
        await markCartRecoveryConverted(supabase, { organizationId: order.organization_id, email: order.customer_email, orderId: order.id });
      }
      if (mappedStatus === "approved" && order.payment_status !== "approved") {
        await supabase.from("store_shipment_events").insert({
          organization_id: order.organization_id,
          order_id: order.id,
          status: "PAGAMENTO_APROVADO",
          description: "Pagamento confirmado automaticamente via Mercado Pago.",
          location: "Sistema Central SMKON",
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
      }

      // Entrega digital (L4): validade + e-mail, só na primeira confirmação (a repetida é idempotente).
      const idempotent = Boolean((rpcResult as { idempotent?: boolean } | null)?.idempotent);
      if (mappedStatus === "approved" && order.has_digital_items && !idempotent && !orderClosed) {
        const delivery = await finalizeDigitalDeliveries(supabase, { order, tokens: deliveryTokens });
        log("info", "mp.webhook.digital_delivery", { orderCode: externalReference, emailStatus: delivery.emailStatus });
      }

      log("info", "mp.webhook.confirmed_via_rpc", { orderCode: externalReference, mappedStatus, rpcResult });
      return NextResponse.json({ ok: true, source: "rpc" });
    }

    // Erro passageiro da RPC: responde 503 para o Mercado Pago reenviar, em vez de marcar pago por
    // fora (sem ledger e sem entrega digital, que a confirmação repetida depois não criaria mais).
    const rpcMissing = rpcError?.code === "PGRST202" || rpcError?.code === "42883";
    if (!rpcMissing) {
      log("error", "mp.webhook.rpc_failed", { error: rpcError?.message, code: rpcError?.code, orderCode: externalReference });
      return NextResponse.json({ error: "Confirmação indisponível; tente de novo." }, { status: 503 });
    }
    log("warn", "mp.webhook.rpc_fallback", { error: rpcError?.message, orderCode: externalReference });

    // Fallback de confirmação direta usando colunas canônicas de store_orders
    if (mappedStatus === "approved" && order.payment_status !== "approved") {
      const now = new Date().toISOString();

      await supabase
        .from("store_orders")
        .update({
          payment_status: "approved",
          status: "paid",
          payment_provider: "mercado_pago",
          payment_method: mappedMethod,
          external_payment_id: String(dataId),
          shipping_status: order.has_physical_items ? "pending_dispatch" : "not_required",
          updated_at: now,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        .eq("id", order.id);

      await supabase.from("store_shipment_events").insert({
        organization_id: order.organization_id,
        order_id: order.id,
        status: "PAGAMENTO_APROVADO",
        description: "Pagamento aprovado com sucesso via Mercado Pago.",
        location: "Sistema Central SMKON",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);

      // Sem a RPC, as entregas digitais são gravadas aqui mesmo (mesmos hashes, mesmo limite).
      if (order.has_digital_items && deliveryTokens.length > 0 && !orderClosed) {
        const { data: digitalItems } = await supabase
          .from("store_order_items")
          .select("id, product_id")
          .eq("order_id", order.id)
          .eq("fulfillment_mode", "internal_digital");
        const productByItem = new Map((digitalItems ?? []).map((i) => [String(i.id), String(i.product_id)]));
        const rows = deliveryTokens
          .filter((t) => productByItem.has(t.order_item_id))
          .map((t) => ({
            organization_id: order.organization_id,
            order_id: order.id,
            order_item_id: t.order_item_id,
            product_id: productByItem.get(t.order_item_id),
            delivery_token_hash: t.token_hash,
            delivery_token_hint: t.token_hint,
          }));
        if (rows.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (supabase.from("store_digital_deliveries") as any).upsert(rows, { onConflict: "order_item_id", ignoreDuplicates: true });
          await finalizeDigitalDeliveries(supabase, { order, tokens: deliveryTokens });
        }
      }

      if (!orderClosed) await recordPurchaseEvent(supabase, order);
      log("info", "mp.webhook.payment_confirmed", { orderCode: externalReference, amountCents });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    log("error", "mp.webhook.error", { error: String(err) });
    return NextResponse.json({ error: "Erro interno no webhook." }, { status: 500 });
  }
}
