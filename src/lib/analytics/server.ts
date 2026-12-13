import { createHash } from "node:crypto";
import { log } from "@/lib/observability/log";
import {
  attributionColumns,
  purchaseEventIdFromHash,
  revenueChannelForFulfillment,
  type ClientEventRequest,
  type FunnelEventRecord,
  type RevenueChannel,
} from "./events";
import type { OrderAttributionInput } from "./attribution";
import type { FunnelRow } from "./funnel";

/**
 * Gravação e leitura do funil (servidor). As tabelas `store_funnel_events` e
 * `store_order_attributions` (migration 20261213043000) não têm escrita para anon/authenticated:
 * só o service_role grava, sempre com organização, preço e canal lidos do banco.
 */

// Tabelas novas ainda fora de database.types.ts (gerado à mão): acesso solto e tipado aqui.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any };

export type RecordResult = { stored: true } | { stored: false; reason: string };

type ProductRow = {
  id: string;
  organization_id: string;
  fulfillment_mode: string | null;
  price_cents: number | null;
};
type VariantRow = { id: string; product_id: string; price_cents: number | null; is_active: boolean };

export async function recordClientFunnelEvent(
  client: unknown,
  req: ClientEventRequest,
  now: Date = new Date(),
): Promise<RecordResult> {
  const db = client as Db;
  const productIds = [...new Set(req.items.map((i) => i.product_id))];
  const { data: products, error } = await db
    .from("products")
    .select("id, organization_id, fulfillment_mode, price_cents")
    .in("id", productIds)
    .eq("is_published_in_store", true)
    .neq("status", "archived");
  if (error) {
    log("warn", "store.funnel.product_lookup_failed", { error: error.message });
    return { stored: false, reason: "lookup_failed" };
  }
  const productMap = new Map<string, ProductRow>(((products ?? []) as ProductRow[]).map((p) => [p.id, p]));
  if (productMap.size === 0) return { stored: false, reason: "product_unavailable" };

  const variantIds = [...new Set(req.items.map((i) => i.variant_id).filter((v): v is string => Boolean(v)))];
  const variantMap = new Map<string, VariantRow>();
  if (variantIds.length > 0) {
    const { data: variants } = await db
      .from("product_variants")
      .select("id, product_id, price_cents, is_active")
      .in("id", variantIds);
    for (const v of (variants ?? []) as VariantRow[]) variantMap.set(v.id, v);
  }

  // Loja de uma organização: a primeira manda; item de outra organização é descartado.
  const organizationId = productMap.get(req.items.find((i) => productMap.has(i.product_id))?.product_id ?? "")?.organization_id;
  if (!organizationId) return { stored: false, reason: "product_unavailable" };

  let value = 0;
  let units = 0;
  let lines = 0;
  const channels = new Set<RevenueChannel>();
  let firstProduct: ProductRow | null = null;
  let firstVariant: string | null = null;
  for (const item of req.items) {
    const product = productMap.get(item.product_id);
    if (!product || product.organization_id !== organizationId) continue;
    const variant = item.variant_id ? variantMap.get(item.variant_id) : undefined;
    const validVariant = variant && variant.product_id === product.id && variant.is_active ? variant : undefined;
    const unit = Math.max(0, Number(validVariant?.price_cents ?? product.price_cents ?? 0));
    value += unit * item.quantity;
    units += item.quantity;
    lines += 1;
    channels.add(revenueChannelForFulfillment(product.fulfillment_mode));
    if (!firstProduct) {
      firstProduct = product;
      firstVariant = validVariant?.id ?? null;
    }
  }
  if (!firstProduct || lines === 0) return { stored: false, reason: "product_unavailable" };

  const single = req.event_name !== "begin_checkout";
  const record: FunnelEventRecord = {
    event_id: req.event_id,
    organization_id: organizationId,
    event_name: req.event_name,
    occurred_at: now.toISOString(),
    session_id: req.session_id,
    product_id: single ? firstProduct.id : null,
    variant_id: single ? firstVariant : null,
    order_id: null,
    quantity: units,
    item_count: lines,
    value_cents: value,
    currency: "BRL",
    // Checkout só leva venda própria; com afiliado misturado, o próprio prevalece.
    revenue_channel: channels.has("own") ? "own" : channels.has("affiliate") ? "affiliate" : "own",
    ...attributionColumns(req.touch),
  };

  const { error: insertError } = await db
    .from("store_funnel_events")
    .upsert(record, { onConflict: "event_id", ignoreDuplicates: true });
  if (insertError) {
    log("warn", "store.funnel.insert_failed", { event: req.event_name, error: insertError.message });
    return { stored: false, reason: "insert_failed" };
  }
  return { stored: true };
}

/** UTMs da visita gravadas no pedido. Sem consentimento de medição: linha só com "unknown". */
export async function recordOrderAttribution(
  client: unknown,
  input: { orderId: string; organizationId: string; attribution: OrderAttributionInput },
): Promise<RecordResult> {
  const db = client as Db;
  const { attribution } = input;
  const last = attribution.last ?? attribution.first;
  const first = attribution.first ?? attribution.last;
  const lastCols = attributionColumns(last);
  const row = {
    order_id: input.orderId,
    organization_id: input.organizationId,
    session_id: attribution.session_id,
    revenue_channel: "own",
    ...lastCols,
    touched_at: last?.touched_at ?? null,
    first_traffic_type: first?.traffic_type ?? "unknown",
    first_utm_source: first?.utm_source ?? null,
    first_utm_medium: first?.utm_medium ?? null,
    first_utm_campaign: first?.utm_campaign ?? null,
    first_utm_content: first?.utm_content ?? null,
    first_touched_at: first?.touched_at ?? null,
    measurement_consent: attribution.measurement,
  };
  const { error } = await db
    .from("store_order_attributions")
    .upsert(row, { onConflict: "order_id", ignoreDuplicates: true });
  if (error) {
    log("warn", "store.funnel.order_attribution_failed", { error: error.message });
    return { stored: false, reason: "insert_failed" };
  }
  return { stored: true };
}

/**
 * `purchase` na aprovação do pagamento (webhook). Idempotente: `event_id` derivado do pedido.
 * `value_cents` = total pago (itens − desconto + frete), o mesmo valor conferido no webhook.
 */
export async function recordPurchaseEvent(
  client: unknown,
  order: { id: string; organization_id: string; total_cents: number },
  now: Date = new Date(),
): Promise<RecordResult> {
  const db = client as Db;
  const { data: attribution } = await db
    .from("store_order_attributions")
    .select("session_id, traffic_type, utm_source, utm_medium, utm_campaign, utm_content, landing_path, referrer_host")
    .eq("order_id", order.id)
    .maybeSingle();
  const a = (attribution ?? null) as Partial<FunnelEventRecord> | null;
  const record: FunnelEventRecord = {
    event_id: purchaseEventIdFromHash(createHash("sha256").update(`purchase:${order.id}`).digest("hex")),
    organization_id: order.organization_id,
    event_name: "purchase",
    occurred_at: now.toISOString(),
    session_id: a?.session_id ?? null,
    product_id: null,
    variant_id: null,
    order_id: order.id,
    quantity: null,
    item_count: null,
    value_cents: Math.max(0, Number(order.total_cents) || 0),
    currency: "BRL",
    revenue_channel: "own",
    traffic_type: a?.traffic_type ?? "unknown",
    utm_source: a?.utm_source ?? null,
    utm_medium: a?.utm_medium ?? null,
    utm_campaign: a?.utm_campaign ?? null,
    utm_content: a?.utm_content ?? null,
    landing_path: a?.landing_path ?? null,
    referrer_host: a?.referrer_host ?? null,
  };
  const { error } = await db
    .from("store_funnel_events")
    .upsert(record, { onConflict: "event_id", ignoreDuplicates: true });
  if (error) {
    log("warn", "store.funnel.purchase_failed", { orderId: order.id, error: error.message });
    return { stored: false, reason: "insert_failed" };
  }
  return { stored: true };
}

/**
 * Leitura para o Painel: passe o cliente da sessão (RLS limita a owner/admin/analyst da organização).
 * Junte com `aggregateFunnel` de `./funnel`.
 */
export async function readFunnelRows(
  client: unknown,
  input: { organizationId: string; from: Date; to: Date; limit?: number },
): Promise<{ rows: FunnelRow[]; truncated: boolean } | { error: string }> {
  const db = client as Db;
  const limit = Math.min(Math.max(input.limit ?? 50_000, 1), 100_000);
  const { data, error } = await db
    .from("store_funnel_events")
    .select("event_name, session_id, value_cents, revenue_channel, traffic_type, utm_campaign, order_id")
    .eq("organization_id", input.organizationId)
    .gte("occurred_at", input.from.toISOString())
    .lt("occurred_at", input.to.toISOString())
    .order("occurred_at", { ascending: true })
    .limit(limit + 1);
  if (error) return { error: error.message };
  const rows = (data ?? []) as FunnelRow[];
  return { rows: rows.slice(0, limit), truncated: rows.length > limit };
}
