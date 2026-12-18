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
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  normalizeOrderStatus,
  normalizePaymentStatus,
  type OrderStatus,
  type PaymentStatus,
} from "./order-status.ts";
import { dayRangeUtc, pageInfo, type TableSpec, type TableState } from "./table.ts";

export const ADMIN_ORDER_COLUMNS =
  "id, order_code, status, payment_status, payment_method, has_physical_items, has_digital_items, " +
  "customer_name, customer_email, total_cents, currency, tracking_code, tracking_url, shipping_carrier, " +
  "shipping_service_name, shipping_status, refund_due_at, created_at, updated_at";

/**
 * Quantos pedidos a lista antiga (`store_admin_list_orders`) carrega. Desde o A3 a tela usa a
 * página do banco (`store_admin_search_orders`); a lista antiga só entra como contingência
 * enquanto a migration 20261213064700 não estiver aplicada. O resumo cobre todos.
 */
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
  /** Pagamento aprovado depois do cancelamento: exige estorno no provedor. */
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

/** Pagamento recebido em pedido fechado e ainda não estornado: exige estorno no provedor. */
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

// ---------------------------------------------------------------------------------------------
// A3 — página de pedidos (busca, filtros, ordenação, paginação no banco)
// ---------------------------------------------------------------------------------------------

export const ORDER_FULFILLMENT_FILTERS = ["fisico", "digital"] as const;
export type OrderFulfillmentFilter = (typeof ORDER_FULFILLMENT_FILTERS)[number];

export const ORDER_FULFILLMENT_LABEL: Record<OrderFulfillmentFilter, string> = {
  fisico: "Com envio físico",
  digital: "Só digital",
};

/** Estado da tabela de pedidos na URL: `q`, `status`, `pagamento`, `tipo`, `de`, `ate`, `ordem`, `dir`, `pagina`, `por`. */
export type OrderSort = "data" | "total" | "codigo" | "status";
export type OrderFilter = "status" | "pagamento" | "tipo" | "de" | "ate";
export type OrderTableState = TableState<OrderSort, OrderFilter>;

export const ORDER_TABLE_SPEC: TableSpec<OrderSort, OrderFilter> = {
  sorts: { data: "desc", total: "desc", codigo: "asc", status: "asc" },
  defaultSort: "data",
  filters: {
    status: { type: "enum", values: ORDER_STATUSES },
    pagamento: { type: "enum", values: PAYMENT_STATUSES },
    tipo: { type: "enum", values: ORDER_FULFILLMENT_FILTERS },
    de: { type: "date" },
    ate: { type: "date" },
  },
  period: { from: "de", to: "ate" },
};

const SORT_COLUMN: Record<OrderSort, string> = {
  data: "created_at",
  total: "total_cents",
  codigo: "order_code",
  status: "status",
};

export type OrderSearchArgs = {
  p_organization_id: string;
  p_query: string | null;
  p_status: string | null;
  p_payment_status: string | null;
  p_fulfillment: "physical" | "digital" | null;
  p_from: string | null;
  p_to: string | null;
  p_sort: string;
  p_direction: "asc" | "desc";
  p_limit: number;
  p_offset: number;
};

/** Argumentos de `store_admin_search_orders` a partir do estado (já validado) da tabela. */
export function orderSearchArgs(organizationId: string, state: OrderTableState, page = state.page): OrderSearchArgs {
  const range = dayRangeUtc(state.filters.de, state.filters.ate);
  const tipo = state.filters.tipo;
  return {
    p_organization_id: organizationId,
    p_query: state.q.trim() || null,
    p_status: state.filters.status,
    p_payment_status: state.filters.pagamento,
    p_fulfillment: tipo === "fisico" ? "physical" : tipo === "digital" ? "digital" : null,
    p_from: range.from,
    p_to: range.to,
    p_sort: SORT_COLUMN[state.sort],
    p_direction: state.dir,
    p_limit: state.pageSize,
    p_offset: (Math.max(1, page) - 1) * state.pageSize,
  };
}

/** Converte o jsonb `{ total, rows }` de `store_admin_search_orders`. */
export function mapOrderSearch(data: unknown): { orders: AdminStoreOrder[]; total: number } {
  const record = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const rows = Array.isArray(record.rows) ? (record.rows as unknown[]) : [];
  return {
    orders: rows
      .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
      .map(mapAdminOrderRow),
    total: integer(record.total),
  };
}

/**
 * A página pedida passou da última (ex.: filtro mudou em outra aba): devolve a última página
 * que existe, ou `null` quando a página pedida é válida.
 */
export function lastPageIfBeyond(total: number, state: OrderTableState): number | null {
  if (total === 0 || state.page <= 1) return null;
  const info = pageInfo(total, state.page, state.pageSize);
  return info.page < state.page ? info.page : null;
}

/** A função do banco ainda não existe (migration do A3 não aplicada nesse ambiente). */
export function isMissingFunction(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "");
}

const SEARCH_ERROR_MESSAGE: Record<string, string> = {
  invalid_query: "A busca aceita até 100 caracteres.",
  invalid_filter: "Filtro inválido.",
  invalid_period: "A data final vem antes da inicial.",
  invalid_sort: "Ordenação inválida.",
  invalid_page: "Página inválida.",
};

/** Mensagem para os erros de validação que o banco devolve (segunda porta). */
export function orderSearchErrorMessage(code: string): string | null {
  return SEARCH_ERROR_MESSAGE[code] ?? null;
}
