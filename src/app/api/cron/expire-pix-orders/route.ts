import { NextResponse } from "next/server";
import { bearerMatches, cronSecret } from "@/lib/agents/worker/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { getMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { log } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

const DEFAULT_EXPIRY_MINUTES = 45;
const MIN_EXPIRY_MINUTES = 15;
const MAX_EXPIRY_MINUTES = 1440;
const BATCH_LIMIT = 50;

function resolveExpiryMinutes(env: Record<string, string | undefined>): number {
  const raw = Number(env.PIX_ORDER_EXPIRY_MINUTES);
  if (!Number.isFinite(raw)) return DEFAULT_EXPIRY_MINUTES;
  return Math.max(MIN_EXPIRY_MINUTES, Math.min(MAX_EXPIRY_MINUTES, Math.round(raw)));
}

type PendingPixOrder = {
  id: string;
  organization_id: string;
  order_code: string;
  payment_provider: string | null;
  external_payment_id: string | null;
  total_cents: number;
  created_at: string;
};

/**
 * Cancela automaticamente pedidos PIX não pagos após o prazo (padrão 45 min) e devolve o
 * estoque reservado de forma atômica via `store_confirm_payment(..., 'cancelled')`.
 *
 * Protegido por `Authorization: Bearer <CRON_SECRET>` (comparação em tempo constante).
 */
async function handleExpirePixOrders(request: Request) {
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

  const expiryMinutes = resolveExpiryMinutes(process.env);
  const cutoffIso = new Date(Date.now() - expiryMinutes * 60 * 1000).toISOString();

  const { data: candidates, error: queryError } = await serviceClient
    .from("store_orders")
    .select("id, organization_id, order_code, payment_provider, external_payment_id, total_cents, created_at")
    .eq("payment_method", "pix")
    .eq("status", "pending_payment")
    .eq("payment_status", "pending")
    .lt("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(BATCH_LIMIT);

  if (queryError) {
    log("error", "cron.expire_pix_orders.query_failed", { error: queryError.message });
    return NextResponse.json({ error: "Falha ao consultar pedidos PIX expirados." }, { status: 500 });
  }

  const orders = (candidates ?? []) as PendingPixOrder[];
  let expired = 0;
  let skippedApproved = 0;
  let failed = 0;

  for (const order of orders) {
    try {
      // Confere no Mercado Pago antes de cancelar para evitar cancelar um PIX cujo webhook só atrasou.
      if (order.external_payment_id && !order.external_payment_id.startsWith("sim_")) {
        const livePayment = await getMercadoPagoPayment(order.external_payment_id).catch(() => null);
        const liveStatus = typeof livePayment?.status === "string" ? livePayment.status.toLowerCase() : null;
        if (liveStatus === "approved" || liveStatus === "accredited") {
          skippedApproved += 1;
          log("info", "cron.expire_pix_orders.skipped_approved", {
            orderCode: order.order_code,
            externalPaymentId: order.external_payment_id,
          });
          continue;
        }
      }

      const { error: rpcError } = await serviceClient.rpc("store_confirm_payment", {
        p_order_id: order.id,
        p_provider: order.payment_provider || "mercadopago",
        p_external_payment_id: order.external_payment_id || `pix-expired:${order.order_code}`,
        p_payment_status: "cancelled",
        p_payment_method: "pix",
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

      // Evento de linha do tempo para o comprador e para o painel.
      const { error: eventErr } = await serviceClient.from("store_shipment_events").insert({
        organization_id: order.organization_id,
        order_id: order.id,
        status: "cancelled",
        description: `Pedido PIX expirado automaticamente após ${expiryMinutes} minutos sem pagamento; estoque devolvido à loja.`,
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

  if (expired > 0) {
    revalidateStorefront();
  }

  log("info", "cron.expire_pix_orders.done", {
    scanned: orders.length,
    expired,
    skippedApproved,
    failed,
    expiryMinutes,
  });

  return NextResponse.json(
    {
      ok: true,
      scanned: orders.length,
      expired,
      skippedApproved,
      failed,
      expiryMinutes,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  return handleExpirePixOrders(request);
}

export async function POST(request: Request) {
  return handleExpirePixOrders(request);
}
