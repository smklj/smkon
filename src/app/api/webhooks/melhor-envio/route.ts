import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { sendStoreEmail } from "@/lib/store/email";
import { buildOrderShippedEmail } from "@/lib/store/order-emails";
import { siteBaseUrl } from "@/lib/store/digital-delivery-service";
import { log } from "@/lib/observability/log";

/**
 * Webhook fail-closed do Melhor Envio para sincronização automática de rastreio e entrega.
 * Valida `X-ME-Signature` (HMAC-SHA256 base64 com `MELHOR_ENVIO_WEBHOOK_SECRET`).
 */
function verifySignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("base64");
  const a = Buffer.from(signatureHeader.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const EVENT_COPY: Record<string, { label: string; shippingStatus: string; orderStatus?: string }> = {
  "order.posted": { label: "Objeto postado na transportadora.", shippingStatus: "posted", orderStatus: "shipped" },
  "order.delivered": { label: "Objeto entregue ao destinatário.", shippingStatus: "delivered", orderStatus: "delivered" },
  "order.generated": { label: "Etiqueta de envio gerada.", shippingStatus: "label_generated" },
  "order.released": { label: "Envio liberado no Melhor Envio.", shippingStatus: "pending_dispatch" },
  "order.cancelled": { label: "Etiqueta cancelada no Melhor Envio.", shippingStatus: "pending_dispatch" },
};

export async function POST(request: NextRequest) {
  const secret = (process.env.MELHOR_ENVIO_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json({ error: "Webhook Melhor Envio não configurado." }, { status: 503 });
  }

  const rawBody = await request.text();
  if (!verifySignature(rawBody, request.headers.get("x-me-signature"), secret)) {
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }

  let payload: { event?: string; data?: { id?: string; tracking?: string; status?: string; tracking_url?: string } };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const eventName = String(payload?.event || "");
  const meOrderId = String(payload?.data?.id || "").trim();
  const tracking = payload?.data?.tracking ? String(payload.data.tracking).trim() : null;
  const trackingUrl = payload?.data?.tracking_url ? String(payload.data.tracking_url).trim() : null;

  if (!meOrderId) return NextResponse.json({ received: true });

  const supabase = createServiceClient();
  if (!supabase) return NextResponse.json({ error: "Banco indisponível." }, { status: 503 });

  const { data: orderData } = await (supabase.from("store_orders") as unknown as {
    select: (cols: string) => {
      or: (f: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> };
    };
  })
    .select("id, organization_id, order_code, status, customer_name, customer_email, tracking_code, tracking_url")
    .or(tracking ? `melhor_envio_order_id.eq.${meOrderId},tracking_code.eq.${tracking}` : `melhor_envio_order_id.eq.${meOrderId}`)
    .maybeSingle();

  if (!orderData) {
    return NextResponse.json({ received: true, matched: false });
  }

  const mapped = EVENT_COPY[eventName] ?? {
    label: `Atualização da transportadora (${eventName || "rastreio"}).`,
    shippingStatus: "in_transit",
  };

  const orderId = String(orderData.id);
  const organizationId = String(orderData.organization_id);
  const orderCode = String(orderData.order_code);

  await supabase.from("store_shipment_events").insert({
    organization_id: organizationId,
    order_id: orderId,
    status: eventName || "tracking_update",
    description: mapped.label,
    location: "Melhor Envio",
  });

  const patch: Record<string, unknown> = {
    shipping_status: mapped.shippingStatus,
    updated_at: new Date().toISOString(),
  };
  if (tracking) patch.tracking_code = tracking;
  if (trackingUrl) patch.tracking_url = trackingUrl;
  if (mapped.orderStatus && orderData.status !== "cancelled" && orderData.status !== "refunded") {
    patch.status = mapped.orderStatus;
  }

  await supabase.from("store_orders").update(patch as never).eq("id", orderId);

  if (eventName === "order.posted" && orderData.customer_email) {
    const settings = await getStoreSettings(organizationId).catch(() => null);
    await sendStoreEmail({
      to: String(orderData.customer_email),
      ...buildOrderShippedEmail({
        storeName: settings?.store_name || "SMKON Loja",
        orderCode,
        customerName: String(orderData.customer_name || "Cliente"),
        trackingCode: tracking || (orderData.tracking_code ? String(orderData.tracking_code) : null),
        trackingUrl: trackingUrl || (orderData.tracking_url ? String(orderData.tracking_url) : null),
        siteUrl: siteBaseUrl(),
      }),
    }).catch(() => undefined);
  }

  log("info", "melhor_envio.webhook.processed", { orderCode, eventName, tracking });
  return NextResponse.json({ ok: true });
}
