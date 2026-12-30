import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { createMelhorEnvioLabel } from "@/lib/integrations/melhor-envio/client";
import { getStoreSettings } from "@/lib/store/repository";
import { jsonError, toErrorResponse } from "@/lib/http/errors";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Compra e gera etiqueta de envio diretamente no Melhor Envio v2 a partir de um pedido pago.
 */
export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requirePanelPermission("store.orders.update");
    if ("response" in ctx) return ctx.response;

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return jsonError(400, "invalid_order_id", "ID do pedido inválido.");
    }

    const orgId = ctx.workspace.organizationId;
    const [orderRes, itemsRes, settings] = await Promise.all([
      ctx.supabase
        .from("store_orders")
        .select("*")
        .eq("id", id)
        .eq("organization_id", orgId)
        .maybeSingle(),
      ctx.supabase
        .from("store_order_items")
        .select("product_id, product_name, quantity, unit_price_cents, fulfillment_mode")
        .eq("order_id", id)
        .eq("organization_id", orgId),
      getStoreSettings(orgId),
    ]);

    if (orderRes.error) throw orderRes.error;
    if (!orderRes.data) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const order = orderRes.data as unknown as Record<string, unknown>;
    if (!order.has_physical_items) {
      return jsonError(422, "not_physical", "Este pedido não possui itens físicos para envio.");
    }
    if (order.payment_status !== "approved") {
      return jsonError(422, "not_paid", "Aguarde a confirmação do pagamento antes de comprar a etiqueta.");
    }

    const address = order.shipping_address as Record<string, string> | null;
    if (!address || !address.postalCode || !address.street || !address.city || !address.state) {
      return jsonError(422, "missing_address", "Endereço de entrega incompleto neste pedido.");
    }

    const senderDoc = (settings.legal_document || "").replace(/\D/g, "");
    const senderCep = (settings.shipping_origin_cep || "").replace(/\D/g, "");
    if (!senderDoc || senderCep.length !== 8 || !settings.legal_address || !settings.support_email) {
      return jsonError(
        422,
        "sender_incomplete",
        "Preencha Razão Social, CNPJ/CPF, Endereço, CEP de origem e E-mail de suporte em Aparência e Integrações antes de gerar etiquetas.",
      );
    }

    const serviceId = Number(order.shipping_service_id);
    if (!Number.isInteger(serviceId) || serviceId <= 0) {
      return jsonError(422, "invalid_shipping_service", "Este pedido não tem um ID numérico de serviço do Melhor Envio.");
    }

    const physicalItems = ((itemsRes.data ?? []) as unknown as Array<Record<string, unknown>>).filter(
      (i) => i.fulfillment_mode === "internal_physical",
    );

    const labelRes = await createMelhorEnvioLabel({
      serviceId,
      orderCode: String(order.order_code),
      invoiceKey: order.invoice_key ? String(order.invoice_key) : null,
      from: {
        name: settings.legal_business_name || settings.store_name,
        phone: settings.support_whatsapp || "11999999999",
        email: settings.support_email,
        document: senderDoc,
        address: settings.legal_address.slice(0, 80),
        number: "S/N",
        district: "Centro",
        city: "São Paulo",
        stateAbbr: "SP",
        postalCode: senderCep,
      },
      to: {
        name: String(order.customer_name || "Cliente"),
        phone: String(order.customer_phone || ""),
        email: String(order.customer_email || ""),
        document: String(order.customer_document || senderDoc),
        address: address.street,
        number: address.number || "S/N",
        complement: address.complement || "",
        district: address.neighborhood || "Centro",
        city: address.city,
        stateAbbr: address.state,
        postalCode: address.postalCode,
      },
      products: physicalItems.map((i) => ({
        name: String(i.product_name || "Produto"),
        quantity: Number(i.quantity || 1),
        unitaryValueReais: Math.max(1, Number(i.unit_price_cents || 100) / 100),
      })),
      volumes: [{ height: 10, width: 15, length: 20, weight: 0.5 }],
      insuranceValueReais: Math.max(1, Number(order.subtotal_cents || 100) / 100),
    });

    if (!labelRes.ok) {
      return jsonError(502, "melhor_envio_label_failed", labelRes.error);
    }

    await ctx.supabase
      .from("store_orders")
      .update({
        melhor_envio_order_id: labelRes.melhorEnvioOrderId,
        melhor_envio_label_url: labelRes.labelUrl,
        ...(labelRes.trackingCode ? { tracking_code: labelRes.trackingCode } : {}),
        shipping_status: "label_generated",
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId);

    return NextResponse.json({
      ok: true,
      melhorEnvioOrderId: labelRes.melhorEnvioOrderId,
      trackingCode: labelRes.trackingCode,
      labelUrl: labelRes.labelUrl,
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.label", err, "Falha ao gerar etiqueta no Melhor Envio.");
  }
}
