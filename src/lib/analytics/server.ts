import { createHash } from "node:crypto";
import { log } from "@/lib/observability/log";
import {
  attributionColumns,
  buildClientEventRecord,
  purchaseEventIdFromHash,
  type CatalogProduct,
  type CatalogVariant,
  type ClientEventRequest,
  type FunnelEventRecord,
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
  if (!products || products.length === 0) return { stored: false, reason: "product_unavailable" };

  const variantIds = [...new Set(req.items.map((i) => i.variant_id).filter((v): v is string => Boolean(v)))];
  let variants: CatalogVariant[] = [];
  if (variantIds.length > 0) {
    const { data } = await db
      .from("product_variants")
      .select("id, product_id, price_cents, is_active")
      .in("id", variantIds);
    variants = (data ?? []) as CatalogVariant[];
  }

  const built = buildClientEventRecord(req, products as CatalogProduct[], variants, now);
  if (!built.ok) return { stored: false, reason: built.reason };

  const { error: insertError } = await db
    .from("store_funnel_events")
    .upsert(built.record, { onConflict: "event_id", ignoreDuplicates: true });
  if (insertError) {
    log("warn", "store.funnel.insert_failed", { event: req.event_name, error: insertError.message });
    return { stored: false, reason: "insert_failed" };
  }
  return { stored: true };
}

/** UTMs da visita gravadas no pedido (sem sessão). Sem consentimento de medição: só "unknown". */
export async function recordOrderAttribution(
  client: unknown,
  input: { orderId: string; organizationId: string; attribution: OrderAttributionInput },
): Promise<RecordResult> {
  const { attribution } = input;
  if (!attribution.measurement) return { stored: false, reason: "no_measurement_consent" };
  const db = client as Db;
  const last = attribution.last ?? attribution.first;
  const first = attribution.first ?? attribution.last;
  const lastCols = attributionColumns(last);
  const row = {
    order_id: input.orderId,
    organization_id: input.organizationId,
    revenue_channel: "own",
    traffic_type: lastCols.traffic_type,
    utm_source: lastCols.utm_source,
    utm_medium: lastCols.utm_medium,
    utm_campaign: lastCols.utm_campaign,
    utm_content: lastCols.utm_content,
    landing_path: lastCols.landing_path,
    referrer_host: lastCols.referrer_host,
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
    .select("measurement_consent, traffic_type, utm_source, utm_medium, utm_campaign, utm_content, landing_path, referrer_host")
    .eq("order_id", order.id)
    .maybeSingle();
  if (!attribution || attribution.measurement_consent !== true) {
    return { stored: false, reason: "no_measurement_consent" };
  }
  const a = attribution as Partial<FunnelEventRecord>;
  const record: FunnelEventRecord = {
    event_id: purchaseEventIdFromHash(createHash("sha256").update(`purchase:${order.id}`).digest("hex")),
    organization_id: order.organization_id,
    event_name: "purchase",
    occurred_at: now.toISOString(),
    // Sem sessão: o pedido identifica a pessoa (ver migration). O passo "compra" conta pedidos.
    session_id: null,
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
