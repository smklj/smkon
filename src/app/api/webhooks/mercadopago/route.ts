import { NextResponse, type NextRequest } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { log } from "@/lib/observability/log";
import { createServiceClient } from "@/lib/supabase/service";
import { verifyMercadoPagoWebhook } from "@/lib/integrations/mercado-pago/validator";
import { getMercadoPagoAccessToken, getMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";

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
    const deliveryTokens: Array<{ order_item_id: string; token_hash: string; token_hint: string }> = [];
    if (mappedStatus === "approved" && order.has_digital_items) {
      const { data: items } = await supabase
        .from("store_order_items")
        .select("id, fulfillment_mode")
        .eq("order_id", order.id)
        .eq("fulfillment_mode", "internal_digital");

      for (const item of items ?? []) {
        const rawTok = randomBytes(24).toString("hex");
        const tokenHash = createHash("sha256").update(rawTok).digest("hex");
        deliveryTokens.push({
          order_item_id: String(item.id),
          token_hash: tokenHash,
          token_hint: rawTok.slice(-6),
        });
      }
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
      p_delivery_tokens: deliveryTokens,
    });

    if (!rpcError && rpcResult) {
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

      log("info", "mp.webhook.confirmed_via_rpc", { orderCode: externalReference, mappedStatus, rpcResult });
      return NextResponse.json({ ok: true, source: "rpc" });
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

      log("info", "mp.webhook.payment_confirmed", { orderCode: externalReference, amountCents });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    log("error", "mp.webhook.error", { error: String(err) });
    return NextResponse.json({ error: "Erro interno no webhook." }, { status: 500 });
  }
}
