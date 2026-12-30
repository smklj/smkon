"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DataTable, TablePagination, TableToolbar, Truncate, type DataColumn } from "@/components/admin/table/DataTable";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABEL,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  orderStatusLabel,
  paymentStatusLabel,
} from "@/lib/admin/order-status";
import {
  EMPTY_ORDER_SUMMARY,
  ORDER_FULFILLMENT_FILTERS,
  ORDER_FULFILLMENT_LABEL,
  ORDER_TABLE_SPEC,
  type AdminOrderSummary,
  type AdminStoreOrder,
  isRefundDue,
  type OrderFilter,
  type OrderSort,
  type OrderTableState,
} from "@/lib/admin/store-orders";
import {
  clearFilters,
  formatCents,
  formatDayTime,
  hasActiveFilters,
  pageInfo,
  pageRangeLabel,
  tableQuery,
  toggleSort,
  withFilter,
  withSearch,
  withSort,
  type PageInfo,
} from "@/lib/admin/table";

type Props = {
  initialState: OrderTableState;
  canSeeCustomers: boolean;
  canUpdate: boolean;
  /** Abre o diálogo de gestão do pedido (A0.1). */
  onManage: (order: AdminStoreOrder) => void;
  /** Abre os detalhes completos do pedido (itens, endereço, NF-e, etiqueta, estorno). */
  onInspect?: (order: AdminStoreOrder) => void;
  /** Muda quando um pedido foi salvo: recarrega a página atual. */
  reloadKey: number;
  /** Querystring da tabela (só o que difere do padrão), para a página guardar na URL. */
  onQueryChange: (query: string) => void;
  /** Resumo de todos os pedidos (abas Pedidos e Vendas). */
  onSummary: (summary: AdminOrderSummary) => void;
};

type Result =
  | { key: string; ok: true; orders: AdminStoreOrder[]; page: PageInfo; degraded: boolean }
  | { key: string; ok: false; message: string };

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; orders: AdminStoreOrder[]; page: PageInfo; degraded: boolean; refreshing: boolean };

const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";

const PAYMENT_BADGE: Record<"ok" | "warn" | "danger" | "muted", string> = {
  ok: "badge-ok",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "",
};

const STATUS_BADGE: Record<string, string> = {
  pending_payment: "badge-warn",
  paid: "badge-info",
  preparing: "badge-info",
  shipped: "badge-info",
  delivered: "badge-ok",
  cancelled: "",
  refunded: "",
};

async function fetchOrders(query: string) {
  const response = await fetch(`/api/admin/store/orders${query ? `?${query}` : ""}`, { cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof data.error === "string" ? data.error : `Não foi possível carregar os pedidos (erro ${response.status}).`;
    throw new Error(message);
  }
  return {
    orders: Array.isArray(data.orders) ? (data.orders as AdminStoreOrder[]) : [],
    page: (data.page as PageInfo | undefined) ?? pageInfo(0, 1, 25),
    summary: (data.summary as AdminOrderSummary | undefined) ?? EMPTY_ORDER_SUMMARY,
    degraded: data.degraded === true,
  };
}

export function OrdersTable({ initialState, canSeeCustomers, canUpdate, onManage, onInspect, reloadKey, onQueryChange, onSummary }: Props) {
  const [state, setState] = useState<OrderTableState>(initialState);
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const query = tableQuery(ORDER_TABLE_SPEC, state);
  // Callbacks da página guardados em ref: trocar a função não dispara nova busca.
  const callbacks = useRef({ onSummary, onQueryChange });
  useEffect(() => {
    callbacks.current = { onSummary, onQueryChange };
  });
  // Período invertido é erro do campo: não busca até corrigir (o servidor recusaria com 400).
  const periodError =
    state.filters.de && state.filters.ate && state.filters.de > state.filters.ate ? "A data final vem antes da inicial." : null;
  const requestKey = `${query}#${reloadKey}#${attempt}`;

  useEffect(() => {
    if (periodError) return;
    callbacks.current.onQueryChange(query);
    let active = true;
    fetchOrders(query).then(
      (data) => {
        if (!active) return;
        callbacks.current.onSummary(data.summary);
        setResult({ key: requestKey, ok: true, orders: data.orders, page: data.page, degraded: data.degraded });
        // O servidor pode ter devolvido a última página (a pedida não existe mais): a URL acompanha.
        if (!data.degraded && data.page.page !== state.page) setState((current) => ({ ...current, page: data.page.page }));
      },
      (error: unknown) => {
        if (!active) return;
        const offline = error instanceof TypeError || !(error instanceof Error);
        setResult({ key: requestKey, ok: false, message: offline ? OFFLINE : (error as Error).message });
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- requestKey resume query, recarga e nova tentativa
  }, [requestKey, periodError]);

  // Estado de tela derivado: resultado da chave atual, ou o anterior marcado como "recarregando".
  const load: Load =
    result === null
      ? { status: "loading" }
      : result.key === requestKey
        ? result.ok
          ? { status: "ready", orders: result.orders, page: result.page, degraded: result.degraded, refreshing: false }
          : { status: "error", message: result.message }
        : result.ok
          ? { status: "ready", orders: result.orders, page: result.page, degraded: result.degraded, refreshing: !periodError }
          : periodError
            ? { status: "error", message: result.message }
            : { status: "loading" };

  const degraded = load.status === "ready" && load.degraded;
  const filtered = hasActiveFilters(state);
  const busy = load.status === "loading" || (load.status === "ready" && load.refreshing);

  const setFilter = (id: string, value: string | null) => setState((current) => withFilter(current, id as OrderFilter, value));

  const columns = useMemo(() => {
    const list: DataColumn<AdminStoreOrder, OrderSort>[] = [
      {
        id: "codigo",
        header: "Pedido",
        sortKey: "codigo",
        sortLabels: { asc: "A a Z", desc: "Z a A" },
        width: "150px",
        render: (order) => (
          <>
            <Truncate text={order.order_code} className="dt-primary dt-code" />
            <span className="dt-sub">{order.has_physical_items ? (order.has_digital_items ? "Físico + digital" : "Físico") : "Digital"}</span>
          </>
        ),
      },
      {
        id: "data",
        header: "Data",
        sortKey: "data",
        sortLabels: { desc: "mais recentes", asc: "mais antigos" },
        width: "132px",
        render: (order) => <span className="dt-nowrap">{formatDayTime(order.created_at)}</span>,
      },
    ];
    if (canSeeCustomers) {
      list.push({
        id: "cliente",
        header: "Cliente",
        render: (order) => (
          <>
            <Truncate text={order.customer_name || "—"} className="dt-primary" />
            <span className="dt-sub" title={order.customer_email}>
              {order.customer_email}
            </span>
          </>
        ),
      });
    }
    list.push(
      {
        id: "total",
        header: "Total",
        sortKey: "total",
        sortLabels: { desc: "maior primeiro", asc: "menor primeiro" },
        align: "end",
        width: "120px",
        render: (order) => <span className="dt-primary">{formatCents(order.total_cents, order.currency)}</span>,
      },
      {
        id: "pagamento",
        header: "Pagamento",
        width: "130px",
        render: (order) => (
          <>
            <span className={`badge ${order.payment_status ? PAYMENT_BADGE[PAYMENT_STATUS_TONE[order.payment_status]] : ""}`}>
              {paymentStatusLabel(order.payment_status)}
            </span>
            {isRefundDue(order) ? (
              <span className="dt-sub" style={{ color: "var(--danger)" }} title="O provedor aprovou o pagamento depois que o pedido foi cancelado. Estorne no provedor.">
                Estornar no provedor
              </span>
            ) : null}
          </>
        ),
      },
      {
        id: "status",
        header: "Status",
        sortKey: "status",
        sortLabels: { asc: "ciclo do pedido", desc: "ciclo invertido" },
        width: "170px",
        render: (order) => <span className={`badge ${STATUS_BADGE[order.raw_status] ?? ""}`}>{orderStatusLabel(order.raw_status)}</span>,
      },
      {
        id: "rastreio",
        header: "Rastreio",
        width: "150px",
        hideOnMobile: true,
        render: (order) =>
          order.tracking_code ? <Truncate text={order.tracking_code} className="dt-code" /> : <span className="muted">—</span>,
      },
    );
    if (canUpdate || onInspect) {
      list.push({
        id: "acoes",
        header: "Ações",
        align: "end",
        width: canUpdate && onInspect ? "200px" : "112px",
        render: (order) => (
          <div className="dt-actions">
            {onInspect ? (
              <button type="button" className="button button-ghost button-small" onClick={() => onInspect(order)}>
                Detalhes
              </button>
            ) : null}
            {canUpdate ? (
              <button type="button" className="button button-secondary button-small" onClick={() => onManage(order)}>
                Gerenciar
              </button>
            ) : null}
          </div>
        ),
      });
    }
    return list;
  }, [canSeeCustomers, canUpdate, onManage, onInspect]);

  const info = load.status === "ready" ? load.page : pageInfo(0, state.page, state.pageSize);

  return (
    <div className="dt-block">
      {degraded ? (
        <p className="feedback feedback-info dt-notice" role="status">
          Busca, filtros e paginação de pedidos ficam disponíveis quando a migration <code>20261213064700_admin_orders_search</code> for
          aplicada neste ambiente. Por enquanto, a lista mostra os {info.total.toLocaleString("pt-BR")} pedidos mais recentes.
        </p>
      ) : (
        <TableToolbar
          search={{
            value: state.q,
            label: "Buscar pedidos",
            placeholder: canSeeCustomers ? "Código, nome ou e-mail" : "Código do pedido",
            hint: canSeeCustomers ? undefined : "Seu papel busca só pelo código do pedido",
          }}
          onSearch={(value) => setState((current) => withSearch(current, value))}
          filters={[
            {
              type: "select",
              id: "status",
              label: "Status",
              value: state.filters.status,
              allLabel: "Todos",
              options: ORDER_STATUSES.map((value) => ({ value, label: ORDER_STATUS_LABEL[value] })),
            },
            {
              type: "select",
              id: "pagamento",
              label: "Pagamento",
              value: state.filters.pagamento,
              allLabel: "Todos",
              options: PAYMENT_STATUSES.map((value) => ({ value, label: PAYMENT_STATUS_LABEL[value] })),
            },
            {
              type: "select",
              id: "tipo",
              label: "Tipo",
              value: state.filters.tipo,
              allLabel: "Todos",
              options: ORDER_FULFILLMENT_FILTERS.map((value) => ({ value, label: ORDER_FULFILLMENT_LABEL[value] })),
            },
            {
              type: "date",
              id: "de",
              label: "De",
              value: state.filters.de,
              hint: "Fuso de Brasília",
              error: null,
            },
            {
              type: "date",
              id: "ate",
              label: "Até",
              value: state.filters.ate,
              hint: "Inclui o dia todo",
              error: periodError,
            },
          ]}
          onFilter={setFilter}
          onClear={() => setState((current) => clearFilters(ORDER_TABLE_SPEC, current))}
          canClear={filtered}
          resultLabel={load.status === "ready" ? pageRangeLabel(load.page) : undefined}
          busy={busy}
        />
      )}

      <DataTable
        caption="Pedidos da loja"
        columns={columns}
        rows={load.status === "ready" ? load.orders : []}
        rowKey={(order) => order.id}
        status={load.status}
        refreshing={load.status === "ready" && load.refreshing}
        errorMessage={load.status === "error" ? load.message : null}
        onRetry={() => setAttempt((n) => n + 1)}
        sort={degraded ? undefined : { key: state.sort, dir: state.dir }}
        onSort={degraded ? undefined : (key, dir) => setState((current) => (dir ? withSort(current, key, dir) : toggleSort(ORDER_TABLE_SPEC, current, key)))}
        empty={
          filtered
            ? {
                title: "Nenhum pedido com esses filtros",
                description: "Confira a busca e o período, ou limpe os filtros para ver todos.",
                action: (
                  <button type="button" className="button button-secondary" onClick={() => setState((current) => clearFilters(ORDER_TABLE_SPEC, current))}>
                    Limpar filtros
                  </button>
                ),
              }
            : {
                title: "Nenhum pedido ainda",
                description: "Os pedidos aparecem aqui assim que alguém finaliza uma compra na loja.",
                action: (
                  <a className="button button-secondary" href="/loja" target="_blank" rel="noopener noreferrer">
                    Abrir a loja
                  </a>
                ),
              }
        }
        footer={
          !degraded && load.status === "ready" && load.page.total > 0 ? (
            <TablePagination
              label="Paginação dos pedidos"
              info={load.page}
              pageSize={state.pageSize}
              busy={busy}
              onPage={(page) => setState((current) => ({ ...current, page }))}
              onPageSize={(pageSize) => setState((current) => ({ ...current, pageSize, page: 1 }))}
            />
          ) : null
        }
      />
    </div>
  );
}
