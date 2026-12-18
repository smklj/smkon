// L4 — entrega digital no servidor (service_role). Usado pelo webhook do Mercado Pago e pelas
// duas rotas de download (link do e-mail e botão da página do pedido).
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { log } from "@/lib/observability/log";
import {
  buildDeliveryEmail,
  deliveryExpiresAt,
  DIGITAL_DELIVERY_MAX_DOWNLOADS,
  DIGITAL_SIGNED_URL_TTL_SECONDS,
  effectiveExpiry,
  evaluateDownloadAccess,
  resolveDigitalSource,
  type DigitalProductSource,
  type DownloadDenial,
} from "@/lib/commerce/digital-delivery";
import { getStoreEmailStatus, sendStoreEmail } from "@/lib/store/email";

export const DIGITAL_BUCKET = "digital-products";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

export type DeliveryToken = { order_item_id: string; token_hash: string; token_hint: string; raw: string };

export function createDeliveryToken(orderItemId: string): DeliveryToken {
  const raw = randomBytes(24).toString("hex");
  return {
    order_item_id: orderItemId,
    token_hash: createHash("sha256").update(raw).digest("hex"),
    token_hint: raw.slice(-6),
    raw,
  };
}

export function siteBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://smkon.smkonlj.workers.dev"
  ).replace(/\/+$/, "");
}

/**
 * Depois que store_confirm_payment gravou as entregas: fixa validade e limite (a RPC grava sem
 * prazo) e manda o e-mail com os links quando há provedor. Nunca derruba o webhook.
 * Devolve o que aconteceu, para log e testes de integração.
 */
export async function finalizeDigitalDeliveries(
  db: Db,
  params: {
    order: { id: string; order_code: string; customer_name: string; customer_email: string };
    tokens: DeliveryToken[];
    approvedAt?: Date;
  },
): Promise<{ expiresAt: string; emailed: boolean; emailStatus: string }> {
  const approvedAt = params.approvedAt ?? new Date();
  const expiresAt = deliveryExpiresAt(approvedAt);

  const { error: updateError } = await db
    .from("store_digital_deliveries")
    .update({ expires_at: expiresAt, max_downloads: DIGITAL_DELIVERY_MAX_DOWNLOADS })
    .eq("order_id", params.order.id)
    .is("expires_at", null);
  if (updateError) {
    // Sem a data gravada, effectiveExpiry usa criação + 30 dias: o link não fica eterno.
    log("warn", "store.digital.expiry_update_failed", { orderCode: params.order.order_code, error: updateError.message });
  }

  if (params.tokens.length === 0) return { expiresAt, emailed: false, emailStatus: "no_items" };

  const emailStatus = getStoreEmailStatus();
  if (!emailStatus.configured) {
    log("info", "store.digital.email_not_configured", { orderCode: params.order.order_code });
    return { expiresAt, emailed: false, emailStatus: "not_configured" };
  }

  // Só manda os tokens que de fato viraram entrega (a RPC ignora item repetido ou não digital).
  const { data: rows } = await db
    .from("store_digital_deliveries")
    .select("order_item_id, delivery_token_hash")
    .eq("order_id", params.order.id);
  const stored = new Set(((rows ?? []) as Array<{ delivery_token_hash: string }>).map((r) => r.delivery_token_hash));
  const valid = params.tokens.filter((t) => stored.has(t.token_hash));
  if (valid.length === 0) return { expiresAt, emailed: false, emailStatus: "no_new_tokens" };

  const { data: itemRows } = await db
    .from("store_order_items")
    .select("id, product_name, variant_label")
    .in("id", valid.map((t) => t.order_item_id));
  const names = new Map(
    ((itemRows ?? []) as Array<{ id: string; product_name: string; variant_label?: string | null }>).map((i) => [
      String(i.id),
      i.variant_label ? `${i.product_name} (${i.variant_label})` : String(i.product_name),
    ]),
  );

  const email = buildDeliveryEmail({
    orderCode: params.order.order_code,
    customerName: params.order.customer_name,
    siteUrl: siteBaseUrl(),
    items: valid.map((t) => ({ productName: names.get(t.order_item_id) ?? "Produto digital", token: t.raw })),
    expiresAt,
    maxDownloads: DIGITAL_DELIVERY_MAX_DOWNLOADS,
  });
  const result = await sendStoreEmail({ to: params.order.customer_email, ...email });
  if (!result.sent) {
    log("warn", "store.digital.email_failed", { orderCode: params.order.order_code, reason: result.reason });
    return { expiresAt, emailed: false, emailStatus: result.reason };
  }
  log("info", "store.digital.email_sent", { orderCode: params.order.order_code, items: valid.length });
  return { expiresAt, emailed: true, emailStatus: "sent" };
}

export type DeliveryRow = {
  id: string;
  order_id: string;
  order_item_id: string;
  product_id: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  download_count: number;
  max_downloads: number;
};

export type OpenDeliveryResult =
  | { ok: true; kind: "redirect"; url: string }
  | { ok: true; kind: "instructions"; productName: string; text: string; orderCode: string }
  | DownloadDenial
  | { ok: false; code: "not_found" | "unavailable" | "concurrent_limit" | "service_unavailable"; status: number; message: string };

const DELIVERY_COLUMNS =
  "id, order_id, order_item_id, product_id, created_at, expires_at, revoked_at, download_count, max_downloads";

export async function findDeliveryByToken(db: Db, rawToken: string): Promise<DeliveryRow | null> {
  const hash = createHash("sha256").update(rawToken).digest("hex");
  const { data } = await db.from("store_digital_deliveries").select(DELIVERY_COLUMNS).eq("delivery_token_hash", hash).maybeSingle();
  return (data as DeliveryRow | null) ?? null;
}

export async function findDeliveryForOrder(db: Db, orderId: string, deliveryId: string): Promise<DeliveryRow | null> {
  const { data } = await db
    .from("store_digital_deliveries")
    .select(DELIVERY_COLUMNS)
    .eq("id", deliveryId)
    .eq("order_id", orderId)
    .maybeSingle();
  return (data as DeliveryRow | null) ?? null;
}

/**
 * Confere pagamento, revogação, validade e limite; conta o acesso de forma otimista (só incrementa
 * se ninguém incrementou antes) e devolve para onde mandar o comprador.
 */
export async function openDelivery(db: Db, delivery: DeliveryRow, now: Date = new Date()): Promise<OpenDeliveryResult> {
  const { data: order } = await db
    .from("store_orders")
    .select("id, order_code, status, payment_status")
    .eq("id", delivery.order_id)
    .maybeSingle();
  if (!order) return { ok: false, code: "not_found", status: 404, message: "Pedido não encontrado." };

  const decision = evaluateDownloadAccess(delivery, order as { status: string; payment_status: string }, now);
  if (!decision.ok) return decision;

  const { data: product } = await db
    .from("products")
    .select("name, organization_id, digital_delivery_type, digital_asset_path, digital_external_url, digital_instructions")
    .eq("id", delivery.product_id)
    .maybeSingle();
  const productRow = product as (DigitalProductSource & { name?: string; organization_id?: string }) | null;
  const source = resolveDigitalSource(productRow, productRow?.organization_id ?? "");
  if (source.kind === "missing") {
    log("warn", "store.digital.source_missing", { productId: delivery.product_id });
    return {
      ok: false,
      code: "unavailable",
      status: 409,
      message: "O material deste produto ainda está sendo preparado. Fale com o atendimento informando o número do pedido.",
    };
  }

  const { data: updated } = await db
    .from("store_digital_deliveries")
    .update({
      download_count: Number(delivery.download_count) + 1,
      last_accessed_at: now.toISOString(),
      ...(delivery.expires_at ? {} : { expires_at: effectiveExpiry(delivery) }),
    })
    .eq("id", delivery.id)
    .eq("download_count", Number(delivery.download_count))
    .select("id");
  if (!updated || (updated as unknown[]).length === 0) {
    return { ok: false, code: "concurrent_limit", status: 429, message: "Outro download deste link começou agora. Tente de novo." };
  }

  if (source.kind === "link") return { ok: true, kind: "redirect", url: source.url };
  if (source.kind === "instructions") {
    return {
      ok: true,
      kind: "instructions",
      productName: String(productRow?.name ?? "Produto digital"),
      text: source.text,
      orderCode: String((order as { order_code: string }).order_code),
    };
  }

  const { data: signed, error: signError } = await db.storage
    .from(DIGITAL_BUCKET)
    .createSignedUrl(source.path, DIGITAL_SIGNED_URL_TTL_SECONDS, { download: true });
  if (signError || !signed?.signedUrl) {
    log("error", "store.digital.sign_failed", { productId: delivery.product_id, error: signError?.message });
    // Devolve o acesso contado: a falha foi nossa.
    await db
      .from("store_digital_deliveries")
      .update({ download_count: Number(delivery.download_count) })
      .eq("id", delivery.id)
      .eq("download_count", Number(delivery.download_count) + 1);
    return {
      ok: false,
      code: "unavailable",
      status: 503,
      message: "Não conseguimos gerar o arquivo agora. Tente de novo em alguns minutos; o acesso não foi descontado.",
    };
  }
  return { ok: true, kind: "redirect", url: signed.signedUrl };
}
