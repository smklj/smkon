/**
 * Contrato de funil (ADR-008). Dono: Loja (Agendamento 1). Consumidor: Painel (A5).
 *
 * Nomes de evento e de campo são fixos: mudar exige ADR novo e migração retrocompatível.
 * Este arquivo é puro (sem banco, sem navegador) para valer igual no Worker, no navegador e nos testes.
 */

import {
  TRAFFIC_TYPES,
  sanitizeTouch,
  type AttributionTouch,
  type TrafficType,
} from "./attribution.ts";

export const FUNNEL_EVENT_NAMES = ["view_item", "add_to_cart", "begin_checkout", "purchase"] as const;
export type FunnelEventName = (typeof FUNNEL_EVENT_NAMES)[number];

/** O navegador só pode relatar estes. `purchase` nasce no servidor, na confirmação do pagamento. */
export const CLIENT_FUNNEL_EVENT_NAMES = ["view_item", "add_to_cart", "begin_checkout"] as const;
export type ClientFunnelEventName = (typeof CLIENT_FUNNEL_EVENT_NAMES)[number];

/**
 * Natureza da receita (nunca se misturam):
 * - `own`: venda própria (produto físico ou digital vendido e entregue pela loja);
 * - `affiliate`: comissão de afiliado (produto externo, ex.: Shopee; a venda acontece fora);
 * - `media`: receita de mídia/anúncio vendido. A loja não produz esse canal hoje; o valor existe no
 *   contrato para o Painel somar fontes de mídia sem criar um quarto canal.
 * De onde veio o visitante (anúncio pago, social, e-mail...) é `traffic_type`, outra dimensão.
 */
export const REVENUE_CHANNELS = ["own", "affiliate", "media"] as const;
export type RevenueChannel = (typeof REVENUE_CHANNELS)[number];

export type FulfillmentMode = "internal_physical" | "internal_digital" | "external_affiliate";

export function revenueChannelForFulfillment(mode: string | null | undefined): RevenueChannel {
  return mode === "external_affiliate" ? "affiliate" : "own";
}

/** Linha gravada em `store_funnel_events` (o Painel lê exatamente estes campos). */
export type FunnelEventRecord = {
  event_id: string;
  organization_id: string;
  event_name: FunnelEventName;
  occurred_at: string;
  session_id: string | null;
  product_id: string | null;
  variant_id: string | null;
  order_id: string | null;
  quantity: number | null;
  item_count: number | null;
  value_cents: number | null;
  currency: "BRL";
  revenue_channel: RevenueChannel;
  traffic_type: TrafficType;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  landing_path: string | null;
  referrer_host: string | null;
};

export const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export type ClientEventItem = { product_id: string; variant_id: string | null; quantity: number };

export type ClientEventRequest = {
  event_id: string;
  event_name: ClientFunnelEventName;
  session_id: string;
  items: ClientEventItem[];
  touch: AttributionTouch | null;
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

const MAX_ITEMS: Record<ClientFunnelEventName, number> = { view_item: 1, add_to_cart: 1, begin_checkout: 30 };

/**
 * Valida o corpo enviado pelo navegador para `POST /api/store/events`.
 * O valor, a organização e o canal de receita nunca vêm daqui: o servidor lê do catálogo.
 */
export function parseClientEventRequest(raw: unknown): ParseResult<ClientEventRequest> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: "invalid_body", message: "Corpo do evento inválido." };
  }
  const body = raw as Record<string, unknown>;
  const name = body.event_name;
  if (name === "purchase") {
    return { ok: false, code: "purchase_server_only", message: "purchase só é registrado na confirmação do pagamento." };
  }
  if (typeof name !== "string" || !(CLIENT_FUNNEL_EVENT_NAMES as readonly string[]).includes(name)) {
    return { ok: false, code: "unknown_event", message: "Evento fora do contrato de funil." };
  }
  const eventName = name as ClientFunnelEventName;
  if (!isUuid(body.event_id)) {
    return { ok: false, code: "invalid_event_id", message: "event_id deve ser um UUID." };
  }
  if (typeof body.session_id !== "string" || !SESSION_ID_PATTERN.test(body.session_id)) {
    return { ok: false, code: "invalid_session", message: "session_id inválido." };
  }
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS[eventName]) {
    return { ok: false, code: "invalid_items", message: `${eventName} aceita de 1 a ${MAX_ITEMS[eventName]} item(ns).` };
  }
  const items: ClientEventItem[] = [];
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== "object") {
      return { ok: false, code: "invalid_items", message: "Item inválido." };
    }
    const item = rawItem as Record<string, unknown>;
    if (!isUuid(item.product_id)) {
      return { ok: false, code: "invalid_items", message: "product_id deve ser um UUID." };
    }
    const variantId = item.variant_id == null || item.variant_id === "" ? null : item.variant_id;
    if (variantId !== null && !isUuid(variantId)) {
      return { ok: false, code: "invalid_items", message: "variant_id deve ser um UUID." };
    }
    const quantity = item.quantity == null ? 1 : Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      return { ok: false, code: "invalid_items", message: "Quantidade deve ser inteira entre 1 e 100." };
    }
    items.push({ product_id: item.product_id, variant_id: variantId as string | null, quantity });
  }
  return {
    ok: true,
    value: {
      event_id: body.event_id.toLowerCase(),
      event_name: eventName,
      session_id: body.session_id,
      items,
      touch: sanitizeTouch(body.touch),
    },
  };
}

export function isTrafficType(value: unknown): value is TrafficType {
  return typeof value === "string" && (TRAFFIC_TYPES as readonly string[]).includes(value);
}

/** Campos de atribuição de um evento/pedido a partir do toque guardado (ou "unknown" sem toque). */
export function attributionColumns(touch: AttributionTouch | null): Pick<
  FunnelEventRecord,
  "traffic_type" | "utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "landing_path" | "referrer_host"
> {
  if (!touch) {
    return {
      traffic_type: "unknown",
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
      landing_path: null,
      referrer_host: null,
    };
  }
  return {
    traffic_type: touch.traffic_type,
    utm_source: touch.utm_source,
    utm_medium: touch.utm_medium,
    utm_campaign: touch.utm_campaign,
    utm_content: touch.utm_content,
    landing_path: touch.landing_path,
    referrer_host: touch.referrer_host,
  };
}

/**
 * `event_id` do purchase derivado do pedido (UUID v8 a partir de um hash): o webhook pode chegar
 * várias vezes e o índice único em `event_id` impede contar a mesma venda duas vezes.
 */
export function purchaseEventIdFromHash(sha256Hex: string): string {
  const hex = sha256Hex.toLowerCase().replace(/[^0-9a-f]/g, "").padEnd(32, "0").slice(0, 32).split("");
  hex[12] = "8"; // versão 8 (personalizado, RFC 9562)
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16); // variante RFC
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export type CatalogProduct = {
  id: string;
  organization_id: string;
  fulfillment_mode: string | null;
  price_cents: number | null;
};
export type CatalogVariant = { id: string; product_id: string; price_cents: number | null; is_active: boolean };

/**
 * Monta a linha de um evento do navegador a partir do catálogo lido no servidor (puro, testável).
 * - Organização = a do primeiro produto encontrado; item de outra organização é descartado.
 * - Preço = da variação ativa do próprio produto, senão o do produto; nunca o do navegador.
 * - `add_to_cart`/`begin_checkout` só contam produto próprio: afiliado não entra na sacola, e somar
 *   o preço dele em `own` misturaria canais. `view_item` aceita os dois (canal `affiliate`).
 */
export function buildClientEventRecord(
  req: ClientEventRequest,
  products: CatalogProduct[],
  variants: CatalogVariant[],
  now: Date,
): { ok: true; record: FunnelEventRecord } | { ok: false; reason: "product_unavailable" } {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const variantMap = new Map(variants.map((v) => [v.id, v]));
  const ownOnly = req.event_name !== "view_item";
  const eligible = req.items.filter((i) => {
    const p = productMap.get(i.product_id);
    return p && (!ownOnly || revenueChannelForFulfillment(p.fulfillment_mode) === "own");
  });
  const organizationId = eligible.length > 0 ? productMap.get(eligible[0].product_id)!.organization_id : null;
  if (!organizationId) return { ok: false, reason: "product_unavailable" };

  let value = 0;
  let units = 0;
  let lines = 0;
  let first: { product: CatalogProduct; variantId: string | null } | null = null;
  for (const item of eligible) {
    const product = productMap.get(item.product_id)!;
    if (product.organization_id !== organizationId) continue;
    const variant = item.variant_id ? variantMap.get(item.variant_id) : undefined;
    const valid = variant && variant.product_id === product.id && variant.is_active ? variant : undefined;
    const unit = Math.max(0, Number(valid?.price_cents ?? product.price_cents ?? 0));
    value += unit * item.quantity;
    units += item.quantity;
    lines += 1;
    first ??= { product, variantId: valid?.id ?? null };
  }
  if (!first) return { ok: false, reason: "product_unavailable" };

  const single = req.event_name !== "begin_checkout";
  return {
    ok: true,
    record: {
      event_id: req.event_id,
      organization_id: organizationId,
      event_name: req.event_name,
      occurred_at: now.toISOString(),
      session_id: req.session_id,
      product_id: single ? first.product.id : null,
      variant_id: single ? first.variantId : null,
      order_id: null,
      quantity: units,
      item_count: lines,
      value_cents: value,
      currency: "BRL",
      revenue_channel: revenueChannelForFulfillment(first.product.fulfillment_mode),
      ...attributionColumns(req.touch),
    },
  };
}
