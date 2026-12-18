/**
 * Leitura do funil para o Painel (A5). Pura: recebe as linhas já filtradas por organização e período.
 *
 * Regras:
 * - Conversão por sessão (visitante pseudônimo), não por evento: 10 visualizações da mesma pessoa
 *   contam uma sessão em `view_item`. O passo `purchase` não tem sessão (o pedido identifica a
 *   pessoa e não é ligado à navegação): ele conta pedidos, e `checkout_to_purchase` = pedidos ÷
 *   sessões que abriram o checkout.
 * - Valor = vendas **aprovadas, bruto** (total pago no momento da aprovação), separadas por canal
 *   (`own`/`affiliate`/`media`) e por origem. Pendente nunca entra (o evento nasce na aprovação),
 *   mas estorno/chargeback posterior **não é descontado** aqui: receita líquida e conciliação são do
 *   financeiro (Painel A6), não do funil.
 */

import { FUNNEL_EVENT_NAMES, REVENUE_CHANNELS, type FunnelEventName, type FunnelEventRecord, type RevenueChannel } from "./events.ts";
import { TRAFFIC_TYPES, type TrafficType } from "./attribution.ts";

export type FunnelRow = Pick<
  FunnelEventRecord,
  "event_name" | "session_id" | "value_cents" | "revenue_channel" | "traffic_type" | "utm_campaign" | "order_id"
>;

export type FunnelStep = { name: FunnelEventName; events: number; sessions: number };

export type FunnelReport = {
  steps: FunnelStep[];
  /** Fração de sessões que passou de um passo ao seguinte; null quando o passo anterior não teve sessão. */
  conversion: {
    view_to_cart: number | null;
    cart_to_checkout: number | null;
    checkout_to_purchase: number | null;
    view_to_purchase: number | null;
  };
  orders: number;
  /** Vendas aprovadas (bruto, sem descontar estorno posterior), em centavos, por canal de receita. */
  revenueByChannel: Record<RevenueChannel, number>;
  byTraffic: Record<TrafficType, { sessions: number; orders: number; revenue_cents: number }>;
  topCampaigns: Array<{ utm_campaign: string; orders: number; revenue_cents: number }>;
};

function ratio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.min(1, numerator / denominator);
}

export function aggregateFunnel(rows: FunnelRow[], { campaignLimit = 10 } = {}): FunnelReport {
  const sessionsByStep = new Map<FunnelEventName, Set<string>>();
  const eventsByStep = new Map<FunnelEventName, number>();
  for (const name of FUNNEL_EVENT_NAMES) {
    sessionsByStep.set(name, new Set());
    eventsByStep.set(name, 0);
  }

  const revenueByChannel = Object.fromEntries(REVENUE_CHANNELS.map((c) => [c, 0])) as Record<RevenueChannel, number>;
  const trafficSessions = new Map<TrafficType, Set<string>>();
  const byTraffic = Object.fromEntries(
    TRAFFIC_TYPES.map((t) => [t, { sessions: 0, orders: 0, revenue_cents: 0 }]),
  ) as FunnelReport["byTraffic"];
  for (const t of TRAFFIC_TYPES) trafficSessions.set(t, new Set());
  const campaigns = new Map<string, { orders: number; revenue_cents: number }>();
  const countedOrders = new Set<string>();
  let orders = 0;

  for (const row of rows) {
    if (!sessionsByStep.has(row.event_name)) continue;
    eventsByStep.set(row.event_name, (eventsByStep.get(row.event_name) ?? 0) + 1);
    if (row.session_id) {
      sessionsByStep.get(row.event_name)!.add(row.session_id);
      trafficSessions.get(row.traffic_type)?.add(row.session_id);
    }
    if (row.event_name !== "purchase") continue;
    // Um pedido conta uma vez, mesmo se a leitura trouxer linha repetida. Sem order_id (pedido
    // apagado depois) não há como saber se é o mesmo: conta (o banco já garante um purchase por pedido).
    if (row.order_id) {
      if (countedOrders.has(row.order_id)) continue;
      countedOrders.add(row.order_id);
    }
    const value = Math.max(0, Number(row.value_cents ?? 0));
    orders += 1;
    revenueByChannel[row.revenue_channel] += value;
    const traffic = byTraffic[row.traffic_type];
    if (traffic) {
      traffic.orders += 1;
      traffic.revenue_cents += value;
    }
    if (row.utm_campaign) {
      const current = campaigns.get(row.utm_campaign) ?? { orders: 0, revenue_cents: 0 };
      current.orders += 1;
      current.revenue_cents += value;
      campaigns.set(row.utm_campaign, current);
    }
  }

  for (const t of TRAFFIC_TYPES) byTraffic[t].sessions = trafficSessions.get(t)!.size;

  const steps = FUNNEL_EVENT_NAMES.map((name) => ({
    name,
    events: name === "purchase" ? orders : eventsByStep.get(name) ?? 0,
    // Compra não carrega sessão: o passo conta pedidos.
    sessions: name === "purchase" ? orders : sessionsByStep.get(name)!.size,
  }));
  const s = Object.fromEntries(steps.map((step) => [step.name, step.sessions])) as Record<FunnelEventName, number>;

  return {
    steps,
    conversion: {
      view_to_cart: ratio(s.add_to_cart, s.view_item),
      cart_to_checkout: ratio(s.begin_checkout, s.add_to_cart),
      checkout_to_purchase: ratio(s.purchase, s.begin_checkout),
      view_to_purchase: ratio(s.purchase, s.view_item),
    },
    orders,
    revenueByChannel,
    byTraffic,
    topCampaigns: [...campaigns.entries()]
      .map(([utm_campaign, v]) => ({ utm_campaign, ...v }))
      .sort((a, b) => b.revenue_cents - a.revenue_cents || b.orders - a.orders || a.utm_campaign.localeCompare(b.utm_campaign))
      .slice(0, campaignLimit),
  };
}
