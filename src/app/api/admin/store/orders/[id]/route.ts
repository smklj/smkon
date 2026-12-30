import { NextResponse, type NextRequest } from "next/server";
import { requirePanelPermission } from "@/lib/admin/access";
import { jsonError, toErrorResponse } from "@/lib/http/errors";
import { getStoreSettings } from "@/lib/store/repository";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isSafeHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Detalhe completo de um pedido da loja para operação (separação, endereço, Declaração de Conteúdo,
 * NF-e, etiqueta Melhor Envio e estorno). Respeita RLS + RBAC por ação.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requirePanelPermission("store.orders.read");
    if ("response" in ctx) return ctx.response;

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return jsonError(400, "invalid_order_id", "ID do pedido inválido.");
    }

    const orgId = ctx.workspace.organizationId;
    const canSeeCustomers = ctx.can("store.customers.read");
    const canSeeRevenue = ctx.can("store.revenue.read");

    const { data: orderData, error: orderErr } = await ctx.supabase
      .from("store_orders")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (orderErr) throw orderErr;
    if (!orderData) return jsonError(404, "order_not_found", "Pedido não encontrado.");

    const order = orderData as unknown as Record<string, unknown>;

    const [itemsRes, eventsRes, settings] = await Promise.all([
      ctx.supabase
        .from("store_order_items")
        .select("*")
        .eq("order_id", id)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: true }),
      ctx.supabase
        .from("store_shipment_events")
        .select("*")
        .eq("order_id", id)
        .eq("organization_id", orgId)
        .order("occurred_at", { ascending: false }),
      getStoreSettings(orgId),
    ]);

    if (itemsRes.error) throw itemsRes.error;

    const sanitizedOrder = {
      id: String(order.id),
      order_code: String(order.order_code ?? ""),
      status: String(order.status ?? ""),
      payment_status: String(order.payment_status ?? ""),
      payment_provider: String(order.payment_provider ?? "none"),
      payment_method: order.payment_method ? String(order.payment_method) : null,
      external_payment_id: order.external_payment_id ? String(order.external_payment_id) : null,
      has_physical_items: Boolean(order.has_physical_items),
      has_digital_items: Boolean(order.has_digital_items),
      customer_name: canSeeCustomers ? String(order.customer_name ?? "") : "Restrito",
      customer_email: canSeeCustomers ? String(order.customer_email ?? "") : "—",
      customer_phone: canSeeCustomers ? String(order.customer_phone ?? "") : "",
      customer_document: canSeeCustomers && order.customer_document ? String(order.customer_document) : null,
      customer_document_type: order.customer_document_type ? String(order.customer_document_type) : null,
      shipping_address: canSeeCustomers ? (order.shipping_address ?? null) : null,
      coupon_code: order.coupon_code ? String(order.coupon_code) : null,
      subtotal_cents: canSeeRevenue ? Number(order.subtotal_cents ?? 0) : null,
      discount_cents: canSeeRevenue ? Number(order.discount_cents ?? 0) : null,
      pix_discount_cents: canSeeRevenue ? Number(order.pix_discount_cents ?? 0) : null,
      shipping_cents: canSeeRevenue ? Number(order.shipping_cents ?? 0) : null,
      total_cents: canSeeRevenue ? Number(order.total_cents ?? 0) : null,
      currency: String(order.currency ?? "BRL"),
      shipping_provider: order.shipping_provider ? String(order.shipping_provider) : null,
      shipping_service_id: order.shipping_service_id ? String(order.shipping_service_id) : null,
      shipping_service_name: order.shipping_service_name ? String(order.shipping_service_name) : null,
      shipping_carrier: order.shipping_carrier ? String(order.shipping_carrier) : null,
      shipping_delivery_days: order.shipping_delivery_days !== null && order.shipping_delivery_days !== undefined ? Number(order.shipping_delivery_days) : null,
      shipping_status: order.shipping_status ? String(order.shipping_status) : null,
      tracking_code: order.tracking_code ? String(order.tracking_code) : null,
      tracking_url: order.tracking_url ? String(order.tracking_url) : null,
      melhor_envio_order_id: order.melhor_envio_order_id ? String(order.melhor_envio_order_id) : null,
      melhor_envio_label_url: order.melhor_envio_label_url ? String(order.melhor_envio_label_url) : null,
      invoice_number: order.invoice_number ? String(order.invoice_number) : null,
      invoice_key: order.invoice_key ? String(order.invoice_key) : null,
      invoice_url: order.invoice_url ? String(order.invoice_url) : null,
      notes: order.notes ? String(order.notes) : null,
      refund_due_at: order.refund_due_at ? String(order.refund_due_at) : null,
      paid_at: order.paid_at ? String(order.paid_at) : null,
      created_at: String(order.created_at ?? ""),
      updated_at: String(order.updated_at ?? ""),
    };

    const items = ((itemsRes.data ?? []) as unknown as Array<Record<string, unknown>>).map((it) => ({
      id: String(it.id),
      product_id: String(it.product_id),
      product_name: String(it.product_name ?? ""),
      variant_label: it.variant_label ? String(it.variant_label) : null,
      sku: it.sku ? String(it.sku) : null,
      fulfillment_mode: String(it.fulfillment_mode ?? "internal_physical"),
      quantity: Number(it.quantity ?? 1),
      unit_price_cents: canSeeRevenue ? Number(it.unit_price_cents ?? 0) : null,
      total_cents: canSeeRevenue ? Number(it.total_cents ?? 0) : null,
    }));

    const events = ((eventsRes.data ?? []) as unknown as Array<Record<string, unknown>>).map((ev) => ({
      id: String(ev.id),
      status: String(ev.status ?? ""),
      description: String(ev.description ?? ""),
      location: ev.location ? String(ev.location) : null,
      occurred_at: String(ev.occurred_at ?? ""),
    }));

    return NextResponse.json({
      order: sanitizedOrder,
      items,
      events,
      sender: {
        store_name: settings.store_name,
        legal_business_name: settings.legal_business_name ?? settings.store_name,
        legal_document: settings.legal_document ?? "",
        legal_address: settings.legal_address ?? "",
        shipping_origin_cep: settings.shipping_origin_cep,
        support_email: settings.support_email ?? "",
      },
      capabilities: {
        canRefund: ctx.can("store.orders.update") && ctx.can("store.revenue.read"),
        canUpdate: ctx.can("store.orders.update"),
        canGenerateLabel: Boolean(process.env.MELHOR_ENVIO_TOKEN),
      },
    });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.detail", err, "Falha ao carregar detalhes do pedido.");
  }
}

/** Anexa ou atualiza dados fiscais (NF-e / DANFE) do pedido. */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requirePanelPermission("store.orders.update");
    if ("response" in ctx) return ctx.response;

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return jsonError(400, "invalid_order_id", "ID do pedido inválido.");
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError(400, "invalid_body", "Dados inválidos.");

    const invoiceNumber =
      typeof body.invoiceNumber === "string" && body.invoiceNumber.trim()
        ? body.invoiceNumber.trim().slice(0, 60)
        : null;
    const rawKey = typeof body.invoiceKey === "string" ? body.invoiceKey.replace(/\D/g, "") : "";
    if (rawKey && rawKey.length !== 44) {
      return jsonError(400, "invalid_invoice_key", "A chave de acesso NF-e deve conter exatamente 44 dígitos.");
    }
    const invoiceUrl =
      typeof body.invoiceUrl === "string" && body.invoiceUrl.trim() ? body.invoiceUrl.trim() : null;
    if (invoiceUrl && !isSafeHttpsUrl(invoiceUrl)) {
      return jsonError(400, "invalid_invoice_url", "O link da DANFE/NF-e deve começar com https://.");
    }

    const { error } = await ctx.supabase
      .from("store_orders")
      .update({
        invoice_number: invoiceNumber,
        invoice_key: rawKey || null,
        invoice_url: invoiceUrl,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", id)
      .eq("organization_id", ctx.workspace.organizationId);

    if (error) {
      if (/column .* does not exist/i.test(error.message)) {
        return jsonError(
          503,
          "migration_pending",
          "Aplique a migration 20261229120000_store_v3_commerce_completeness.sql no Supabase para salvar dados de NF-e.",
        );
      }
      throw error;
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse("api.admin.store.orders.invoice", err, "Falha ao salvar dados fiscais do pedido.");
  }
}
