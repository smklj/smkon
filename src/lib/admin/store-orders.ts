/**
 * Leitura de pedidos da Loja para o Painel (Agendamento 2 · Marco A0.1).
 *
 * Contrato do banco = migrations (`20261125120000_storefront_commerce.sql`): `total_cents`,
 * `shipping_carrier`, status `pending_payment|paid|...`. O bloco `store_orders` de
 * `database.types.ts` foi editado à mão com outros nomes (`total_amount_cents`...) e não bate
 * com o banco; por isso a lista seleciona colunas explícitas e mapeia aqui, sem depender dele.
 * Dados sensíveis do pedido (hash do token de acesso, QR Pix, endereço) não vão para a tela da lista.
 */

import {
  normalizeOrderStatus,
  normalizePaymentStatus,
  type OrderStatus,
  type PaymentStatus,
} from "./order-status.ts";

export const ADMIN_ORDER_COLUMNS =
  "id, order_code, status, payment_status, payment_method, has_physical_items, has_digital_items, " +
  "customer_name, customer_email, total_cents, currency, tracking_code, tracking_url, shipping_carrier, " +
  "shipping_service_name, shipping_status, refund_due_at, created_at, updated_at";

/** Quantos pedidos a lista carrega (paginação/filtros entram no A3). O resumo cobre todos. */
export const ADMIN_ORDER_LIST_LIMIT = 100;

export type AdminStoreOrder = {
  id: string;
  order_code: string;
  status: OrderStatus | null;
  raw_status: string;
  payment_status: PaymentStatus | null;
  payment_method: string | null;
  has_physical_items: boolean;
  has_digital_items: boolean;
  customer_name: string;
  customer_email: string;
  total_cents: number;
  currency: string;
  tracking_code: string | null;
  tracking_url: string | null;
  shipping_carrier: string | null;
  shipping_service_name: string | null;
  shipping_status: string | null;
  /**
   * Quando o provedor aprovou pagamento depois de o pedido ser fechado (cancelado/reembolsado).
   * O banco não aprova esse pedido (`store_confirm_payment`): o valor tem de ser estornado no provedor.
   */
  refund_due_at: string | null;
  created_at: string;
};

export type AdminOrderSummary = {
  totalOrders: number;
  pendingPaymentOrders: number;
  approvedOrders: number;
  /**
   * Soma de `total_cents` só dos pedidos com pagamento aprovado pelo provedor.
   * `null` quando o papel não tem `store.revenue.read` (o banco devolve nula; A2).
   */
  approvedRevenueCents: number | null;
  cancelledOrders: number;
  refundedOrders: number;
  awaitingDispatchOrders: number;
  /** Pedidos fechados que receberam pagamento depois e ainda precisam de estorno no provedor. */
  refundDueOrders: number;
  /** Ticket médio dos pedidos aprovados (0 quando não há aprovado; `null` sem permissão de receita). */
  approvedAverageTicketCents: number | null;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function integer(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function mapAdminOrderRow(row: Record<string, unknown>): AdminStoreOrder {
  return {
    id: String(row.id),
    order_code: String(row.order_code ?? ""),
    status: normalizeOrderStatus(row.status),
    raw_status: String(row.status ?? ""),
    payment_status: normalizePaymentStatus(row.payment_status),
    payment_method: text(row.payment_method),
    has_physical_items: row.has_physical_items === true,
    has_digital_items: row.has_digital_items === true,
    customer_name: String(row.customer_name ?? ""),
    customer_email: String(row.customer_email ?? ""),
    total_cents: integer(row.total_cents),
    currency: text(row.currency)?.trim() || "BRL",
    tracking_code: text(row.tracking_code),
    tracking_url: text(row.tracking_url),
    shipping_carrier: text(row.shipping_carrier),
    shipping_service_name: text(row.shipping_service_name),
    shipping_status: text(row.shipping_status),
    refund_due_at: text(row.refund_due_at),
    created_at: String(row.created_at ?? ""),
  };
}

/**
 * Pagamento recebido em pedido fechado e ainda não estornado: o dinheiro está no provedor,
 * o pedido não vale como venda e alguém precisa estornar. Some quando o provedor confirma o estorno.
 */
export function isRefundDue(order: Pick<AdminStoreOrder, "refund_due_at" | "payment_status">): boolean {
  return order.refund_due_at !== null && order.payment_status !== "refunded";
}

export const EMPTY_ORDER_SUMMARY: AdminOrderSummary = {
  totalOrders: 0,
  pendingPaymentOrders: 0,
  approvedOrders: 0,
  approvedRevenueCents: 0,
  cancelledOrders: 0,
  refundedOrders: 0,
  awaitingDispatchOrders: 0,
  refundDueOrders: 0,
  approvedAverageTicketCents: 0,
};

/** Converte a linha de `store_admin_order_summary` (bigint pode vir como texto). */
export function mapOrderSummary(row: Record<string, unknown> | null | undefined): AdminOrderSummary {
  if (!row) return { ...EMPTY_ORDER_SUMMARY };
  const approvedOrders = integer(row.approved_orders);
  const approvedRevenueCents =
    row.approved_revenue_cents === null || row.approved_revenue_cents === undefined ? null : integer(row.approved_revenue_cents);
  return {
    totalOrders: integer(row.total_orders),
    pendingPaymentOrders: integer(row.pending_payment_orders),
    approvedOrders,
    approvedRevenueCents,
    cancelledOrders: integer(row.cancelled_orders),
    refundedOrders: integer(row.refunded_orders),
    awaitingDispatchOrders: integer(row.awaiting_dispatch_orders),
    refundDueOrders: integer(row.refund_due_orders),
    approvedAverageTicketCents:
      approvedRevenueCents === null ? null : approvedOrders > 0 ? Math.round(approvedRevenueCents / approvedOrders) : 0,
  };
}

/** Pedido sem nome e e-mail do cliente, para papel sem `store.customers.read` (Financeiro; A2). */
export function withoutCustomer(order: AdminStoreOrder): AdminStoreOrder {
  return { ...order, customer_name: "", customer_email: "" };
}
