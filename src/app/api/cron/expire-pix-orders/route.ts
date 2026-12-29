import { NextResponse } from "next/server";
import { bearerMatches, cronSecret } from "@/lib/agents/worker/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { cancelMercadoPagoPayment, getMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";
import { createDeliveryToken, finalizeDigitalDeliveries, siteBaseUrl, type DeliveryToken } from "@/lib/store/digital-delivery-service";
import { sendStoreEmail } from "@/lib/store/email";
import { buildPaymentApprovedEmail } from "@/lib/store/order-emails";
import { getStoreSettings } from "@/lib/store/repository";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { log } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

const DEFAULT_PIX_EXPIRY_MINUTES = 45;
const MIN_EXPIRY_MINUTES = 15;
const MAX_EXPIRY_MINUTES = 1440;
const CARD_EXPIRY_HOURS = 24;
const BOLETO_EXPIRY_DAYS = 5;
const BATCH_LIMIT = 50;

function resolvePixExpiryMinutes(env: Record<string, string | undefined>): number {
  const raw = Number(env.PIX_ORDER_EXPIRY_MINUTES);
  if (!Number.isFinite(raw)) return DEFAULT_PIX_EXPIRY_MINUTES;
  return Math.max(MIN_EXPIRY_MINUTES, Math.min(MAX_EXPIRY_MINUTES, Math.round(raw)));
}

type PendingOrder = {
  id: string;
  organization_id: string;
  order_code: string;
  payment_provider: string | null;
  payment_method: string | null;
  external_payment_id: string | null;
  total_cents: number;
  customer_name: string;
  customer_email: string;
  has_physical_items?: boolean;
  has_digital_items?: boolean;
  created_at: string;
};

/**
 * Cancela automaticamente pedidos pendentes expirados (PIX: 45 min, Cartão: 24h, Boleto: 5 dias)
 * e devolve o estoque reservado de forma atômica via `store_confirm_payment(..., 'cancelled')`.
 *
 * - Para PIX no Mercado Pago: verifica status real antes; se já foi pago (webhook atrasado),
 *   reconcilia como aprovado em vez de cancelar; se pendente, cancela no MP antes de cancelar local.
 * - Protegido por `Authorization: Bearer <CRON_SECRET>` (liberado em `machine-routes.ts`).
 */
async function handleExpirePendingOrders(request: Request) {
  const secret = cronSecret(process.env);
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET ausente ou curto demais (mínimo 32 caracteres)." },
      { status: 503 },
    );
  }

  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const serviceClient = createServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "SUPABASE_SECRET_KEY ausente." }, { status: 503 });
  }

  const nowMs = Date.now();
  const pixExpiryMinutes = resolvePixExpiryMinutes(process.env);
  const pixCutoffIso = new Date(nowMs - pixExpiryMinutes * 60 * 1000).toISOString();
  const cardCutoffIso = new Date(nowMs - CARD_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
  const boletoCutoffIso = new Date(nowMs - BOLETO_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const [pixRes, cardRes, boletoRes] = await Promise.all([
    serviceClient
      .from("store_orders")
      .select("id, organization_id, order_code, payment_provider, payment_method, external_payment_id, total_cents, customer_name, customer_email, has_physical_items, has_digital_items, created_at")
      .eq("payment_method", "pix")
      .eq("status", "pending_payment")
      .in("payment_status", ["pending", "rejected"])
      .lt("created_at", pixCutoffIso)
      .order("created_at", { ascending: true })
      .limit(BATCH_LIMIT),
    serviceClient
      .from("store_orders")
      .select("id, organization_id, order_code, payment_provider, payment_method, external_payment_id, total_cents, customer_name, customer_email, has_physical_items, has_digital_items, created_at")
      .in("payment_method", ["credit_card", "checkout_pro"])
      .eq("status", "pending_payment")
      .in("payment_status", ["pending", "rejected"])
      .lt("created_at", cardCutoffIso)
      .order("created_at", { ascending: true })
      .limit(20),
    serviceClient
      .from("store_orders")
      .select("id, organization_id, order_code, payment_provider, payment_method, external_payment_id, total_cents, customer_name, customer_email, has_physical_items, has_digital_items, created_at")
      .eq("payment_method", "boleto")
      .eq("status", "pending_payment")
      .in("payment_status", ["pending", "rejected"])
      .lt("created_at", boletoCutoffIso)
      .order("created_at", { ascending: true })
      .limit(20),
  ]);

  if (pixRes.error || cardRes.error || boletoRes.error) {
    const errMsg = pixRes.error?.message || cardRes.error?.message || boletoRes.error?.message;
    log("error", "cron.expire_pix_orders.query_failed", { error: errMsg });
    return NextResponse.json({ error: "Falha ao consultar pedidos expirados." }, { status: 500 });
  }

  const orders: PendingOrder[] = [
    ...((pixRes.data ?? []) as PendingOrder[]),
    ...((cardRes.data ?? []) as PendingOrder[]),
    ...((boletoRes.data ?? []) as PendingOrder[]),
  ];

  let expired = 0;
  let reconciledApproved = 0;
  let failed = 0;

  for (const order of orders) {
    try {
      const method = order.payment_method || "pix";
      const provider = order.payment_provider || "mercado_pago";
      const isLiveMpPayment =
        method === "pix" &&
        Boolean(order.external_payment_id) &&
        !String(order.external_payment_id).startsWith("sim_");

      if (isLiveMpPayment && order.external_payment_id) {
        const livePayment = await getMercadoPagoPayment(order.external_payment_id).catch(() => null);
        const liveStatus = typeof livePayment?.status === "string" ? livePayment.status.toLowerCase() : null;

        // Reconcilia pagamento aprovado cujo webhook atrasou/falhou em vez de pular silenciosamente.
        if (liveStatus === "approved" || liveStatus === "accredited") {
          const deliveryTokens: DeliveryToken[] = [];
          if (order.has_digital_items) {
            const { data: items } = await serviceClient
              .from("store_order_items")
              .select("id")
              .eq("order_id", order.id)
              .eq("fulfillment_mode", "internal_digital");
            for (const item of items ?? []) deliveryTokens.push(createDeliveryToken(String(item.id)));
          }

          const { error: approveErr } = await serviceClient.rpc("store_confirm_payment", {
            p_order_id: order.id,
            p_provider: provider,
            p_external_payment_id: order.external_payment_id,
            p_payment_status: "approved",
            p_payment_method: "pix",
            p_amount_cents: order.total_cents,
            p_fee_cents: 0,
            p_delivery_tokens: deliveryTokens.map(({ order_item_id, token_hash, token_hint }) => ({
              order_item_id,
              token_hash,
              token_hint,
            })),
          });

          if (!approveErr) {
            if (order.has_digital_items) {
              await finalizeDigitalDeliveries(serviceClient, { order, tokens: deliveryTokens });
            }
            if (!order.has_digital_items || order.has_physical_items) {
              const storeSettings = await getStoreSettings(order.organization_id).catch(() => null);
              await sendStoreEmail({
                to: order.customer_email,
                ...buildPaymentApprovedEmail({
                  storeName: storeSettings?.store_name || "SMKON Loja",
                  orderCode: order.order_code,
                  customerName: order.customer_name,
                  totalCents: order.total_cents,
                  hasPhysical: Boolean(order.has_physical_items),
                  siteUrl: siteBaseUrl(),
                }),
              });
            }
            reconciledApproved += 1;
            log("info", "cron.expire_pix_orders.reconciled_approved", { orderCode: order.order_code });
            continue;
          }
        }

        // Invalida o QR Code PIX no Mercado Pago antes de cancelar localmente para evitar pagamento tardio.
        if (liveStatus === "pending" || liveStatus === "in_process") {
          await cancelMercadoPagoPayment(order.external_payment_id);
        }
      }

      const { error: rpcError } = await serviceClient.rpc("store_confirm_payment", {
        p_order_id: order.id,
        p_provider: provider,
        p_external_payment_id: order.external_payment_id || `expired:${method}:${order.order_code}`,
        p_payment_status: "cancelled",
        p_payment_method: method,
        p_amount_cents: order.total_cents,
        p_fee_cents: 0,
      });

      if (rpcError) {
        failed += 1;
        log("error", "cron.expire_pix_orders.cancel_failed", {
          orderCode: order.order_code,
          error: rpcError.message,
        });
        continue;
      }

      const reasonText =
        method === "pix"
          ? `Pedido PIX expirado automaticamente após ${pixExpiryMinutes} minutos sem pagamento; estoque devolvido à loja.`
          : method === "boleto"
            ? `Boleto expirado automaticamente após ${BOLETO_EXPIRY_DAYS} dias sem compensação; estoque devolvido à loja.`
            : `Checkout expirado automaticamente após ${CARD_EXPIRY_HOURS}h sem confirmação; estoque devolvido à loja.`;

      const { error: eventErr } = await serviceClient.from("store_shipment_events").insert({
        organization_id: order.organization_id,
        order_id: order.id,
        status: "cancelled",
        description: reasonText,
        location: "Sistema SMKON",
      });
      if (eventErr) {
        log("warn", "cron.expire_pix_orders.event_insert_failed", {
          orderCode: order.order_code,
          error: eventErr.message,
        });
      }

      expired += 1;
    } catch (err) {
      failed += 1;
      log("error", "cron.expire_pix_orders.item_error", {
        orderCode: order.order_code,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (expired > 0 || reconciledApproved > 0) {
    revalidateStorefront();
  }

  log("info", "cron.expire_pix_orders.done", {
    scanned: orders.length,
    expired,
    reconciledApproved,
    failed,
    pixExpiryMinutes,
  });

  return NextResponse.json(
    {
      ok: true,
      scanned: orders.length,
      expired,
      reconciledApproved,
      failed,
      pixExpiryMinutes,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  return handleExpirePendingOrders(request);
}

export async function POST(request: Request) {
  return handleExpirePendingOrders(request);
}
