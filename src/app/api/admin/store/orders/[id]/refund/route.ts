import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { createServiceClientAs } from "@/lib/admin/service-actor";
import { refundMercadoPagoPayment } from "@/lib/integrations/mercado-pago/client";
import { revalidateStorefront } from "@/lib/commerce/cache-invalidation";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { log } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Estorno real via API do Mercado Pago direto do painel administrativo.
 * Exige `store.orders.update` + `store.revenue.read`.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requirePanelPermission("store.orders.update");
    if ("response" in ctx) return ctx.response;
    if (!ctx.can("store.revenue.read")) {
      return jsonError(403, "forbidden", "Seu papel não tem permissão financeira para acionar estornos.");
    }

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return jsonError(400, "invalid_order_id", "ID do pedido inválido.");
    }

    const body = (await request.json().catch(() => ({}))) as { amountCents?: unknown; reason?: unknown };
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 400) : "";
    if (reason.length < 5) {
      return jsonError(400, "reason_required", "Informe o motivo do estorno (mínimo 5 caracteres).");
    }

    const { data: orderData, error: fetchErr } = await ctx.supabase
      .from("store_orders")
      .select("id, organization_id, order_code, status, payment_status, payment_provider, payment_method, external_payment_id, total_cents")
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!orderData) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const order = orderData as unknown as {
      id: string;
      organization_id: string;
      order_code: string;
      status: string;
      payment_status: string;
      payment_provider: string;
      payment_method: string | null;
      external_payment_id: string | null;
      total_cents: number;
    };

    if (order.payment_provider !== "mercado_pago" || !order.external_payment_id) {
      return jsonError(422, "refund_unsupported", "Este pedido não possui ID de pagamento real no Mercado Pago.");
    }
    if (order.payment_status === "refunded") {
      return jsonError(409, "already_refunded", "Este pedido já foi estornado.");
    }

    const requestedAmount =
      typeof body.amountCents === "number" && Number.isInteger(body.amountCents) && body.amountCents > 0
        ? body.amountCents
        : undefined;
    if (requestedAmount !== undefined && requestedAmount > order.total_cents) {
      return jsonError(400, "invalid_amount", "O valor do estorno parcial não pode exceder o total do pedido.");
    }

    const mpRes = await refundMercadoPagoPayment(order.external_payment_id, {
      amountCents: requestedAmount,
      idempotencyKey: `admin_refund_${order.id}_${requestedAmount ?? "full"}`,
    });

    if (!mpRes.ok) {
      return jsonError(502, "mp_refund_failed", mpRes.error || "O Mercado Pago recusou o estorno.");
    }

    const isFullRefund = !requestedAmount || requestedAmount >= order.total_cents;
    const service = createServiceClientAs(ctx.user.id);
    if (isFullRefund && service) {
      const { error: rpcErr } = await service.rpc("store_confirm_payment", {
        p_order_id: order.id,
        p_provider: "mercado_pago",
        p_external_payment_id: order.external_payment_id,
        p_payment_status: "refunded",
        p_payment_method: order.payment_method || "pix",
        p_amount_cents: order.total_cents,
        p_fee_cents: 0,
      });
      if (rpcErr) {
        log("warn", "admin.order.refund.rpc_failed", { orderCode: order.order_code, error: rpcErr.message });
      }
      revalidateStorefront();
    }

    if (service) {
      await service.from("store_shipment_events").insert({
        organization_id: ctx.workspace.organizationId,
        order_id: order.id,
        status: isFullRefund ? "refunded" : "partial_refund",
        description: `${isFullRefund ? "Estorno integral" : `Estorno parcial de R$ ${(requestedAmount! / 100).toFixed(2)}`} acionado via Mercado Pago (ID ${mpRes.refundId ?? "confirmado"}). Motivo: ${reason}`,
        location: "Painel SMKON",
      });
    }

    return NextResponse.json({
      ok: true,
      refundId: mpRes.refundId ?? null,
      full: isFullRefund,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.refund", err, "Falha ao processar estorno.");
  }
}
