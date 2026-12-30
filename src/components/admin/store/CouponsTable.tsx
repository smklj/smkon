"use client";

import { useMemo, useState } from "react";
import { DataTable, TablePagination, TableToolbar, Truncate, type DataColumn } from "@/components/admin/table/DataTable";
import {
  applyClientTable,
  clearFilters,
  defaultTableState,
  formatCents,
  formatDay,
  formatInteger,
  hasActiveFilters,
  pageRangeLabel,
  toggleSort,
  withFilter,
  withSearch,
  withSort,
  type TableSpec,
  type TableState,
} from "@/lib/admin/table";

export interface StoreCouponRow {
  id: string;
  code: string;
  description: string | null;
  discount_type: "percent" | "fixed" | string;
  discount_value: number;
  min_order_cents: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

type CouponSort = "criado" | "codigo" | "usos" | "validade";
type CouponFilter = "situacao" | "tipo";
type CouponSituation = "ativo" | "pausado" | "expirado" | "esgotado";

export const COUPON_TABLE_SPEC: TableSpec<CouponSort, CouponFilter> = {
  sorts: { criado: "desc", codigo: "asc", usos: "desc", validade: "asc" },
  defaultSort: "criado",
  filters: {
    situacao: { type: "enum", values: ["ativo", "pausado", "expirado", "esgotado"] },
    tipo: { type: "enum", values: ["percent", "fixed"] },
  },
};

const SITUATION_LABEL: Record<CouponSituation, string> = { ativo: "Ativo", pausado: "Pausado", expirado: "Expirado", esgotado: "Esgotado" };
const SITUATION_BADGE: Record<CouponSituation, string> = { ativo: "badge-ok", pausado: "", expirado: "badge-danger", esgotado: "badge-warn" };

/** Expirado/esgotado valem mais que pausado: um cupom vencido ou sem usos não volta a valer só porque foi ativado. */
export function couponSituation(coupon: StoreCouponRow, checkedAt: number): CouponSituation {
  if (checkedAt > 0 && coupon.expires_at && new Date(coupon.expires_at).getTime() < checkedAt) return "expirado";
  if (coupon.max_uses !== null && coupon.max_uses > 0 && coupon.used_count >= coupon.max_uses) return "esgotado";
  return coupon.active ? "ativo" : "pausado";
}

function discountLabel(coupon: StoreCouponRow): string {
  return coupon.discount_type === "percent" ? `${formatInteger(coupon.discount_value)}%` : formatCents(coupon.discount_value);
}

type Props = {
  coupons: StoreCouponRow[];
  /** Hora do servidor na última leitura (decide "expirado" sem depender do relógio do navegador). */
  checkedAt: number;
  status: "loading" | "error" | "ready";
  errorMessage: string | null;
  onRetry: () => void;
  onToggle: (coupon: StoreCouponRow) => void;
  onDelete: (coupon: StoreCouponRow) => void;
  /** Cupom com ação em andamento (evita duplo clique). */
  pendingId: string | null;
  /** Leva o foco ao formulário de criação (estado vazio). */
  onCreate: () => void;
};

export function CouponsTable({ coupons, checkedAt, status, errorMessage, onRetry, onToggle, onDelete, pendingId, onCreate }: Props) {
  const [state, setState] = useState<TableState<CouponSort, CouponFilter>>(() => defaultTableState(COUPON_TABLE_SPEC));

  const view = useMemo(
    () =>
      applyClientTable(coupons, state, {
        search: (c) => `${c.code} ${c.description ?? ""}`,
        filter: {
          situacao: (c) => couponSituation(c, checkedAt),
          tipo: (c) => (c.discount_type === "percent" || c.discount_type === "fixed" ? c.discount_type : null),
        },
        sort: {
          criado: (c) => c.created_at,
          codigo: (c) => c.code,
          usos: (c) => c.used_count,
          validade: (c) => c.expires_at,
        },
        key: (c) => c.id,
      }),
    [coupons, state, checkedAt],
  );

  const columns: DataColumn<StoreCouponRow, CouponSort>[] = [
    {
      id: "codigo",
      header: "Código",
      sortKey: "codigo",
      sortLabels: { asc: "A a Z", desc: "Z a A" },
      render: (c) => (
        <>
          <Truncate text={c.code} className="dt-primary dt-code" />
          {c.description ? <span className="dt-sub" title={c.description}>{c.description}</span> : null}
        </>
      ),
    },
    { id: "desconto", header: "Desconto", align: "end", width: "110px", render: (c) => <span className="dt-primary">{discountLabel(c)}</span> },
    {
      id: "minimo",
      header: "Mínimo",
      align: "end",
      width: "120px",
      hideOnMobile: true,
      render: (c) => (c.min_order_cents > 0 ? formatCents(c.min_order_cents) : <span className="muted">Sem mínimo</span>),
    },
    {
      id: "usos",
      header: "Usos",
      sortKey: "usos",
      sortLabels: { desc: "mais usados", asc: "menos usados" },
      align: "end",
      width: "100px",
      render: (c) => `${formatInteger(c.used_count)} / ${c.max_uses === null ? "∞" : formatInteger(c.max_uses)}`,
    },
    {
      id: "validade",
      header: "Validade",
      sortKey: "validade",
      sortLabels: { asc: "vence antes", desc: "vence depois" },
      width: "116px",
      render: (c) => (c.expires_at ? <span className="dt-nowrap">{formatDay(c.expires_at)}</span> : <span className="muted">Sem prazo</span>),
    },
    {
      id: "criado",
      header: "Criado em",
      sortKey: "criado",
      sortLabels: { desc: "mais recentes", asc: "mais antigos" },
      width: "112px",
      hideOnMobile: true,
      render: (c) => <span className="dt-nowrap">{formatDay(c.created_at)}</span>,
    },
    {
      id: "situacao",
      header: "Situação",
      width: "112px",
      render: (c) => {
        const situation = couponSituation(c, checkedAt);
        return <span className={`badge ${SITUATION_BADGE[situation]}`}>{SITUATION_LABEL[situation]}</span>;
      },
    },
    {
      id: "acoes",
      header: "Ações",
      align: "end",
      width: "184px",
      render: (c) => {
        const situation = couponSituation(c, checkedAt);
        const exhausted = c.max_uses !== null && c.used_count >= c.max_uses;
        const canToggle = situation !== "expirado" && !exhausted;
        return (
          <div className="dt-actions">
            {canToggle ? (
              <button type="button" className="button button-secondary" onClick={() => onToggle(c)} disabled={pendingId === c.id}>
                {c.active ? "Pausar" : "Ativar"}
              </button>
            ) : null}
            <button type="button" className="button button-ghost dt-danger" onClick={() => onDelete(c)} disabled={pendingId === c.id}>
              Excluir
            </button>
          </div>
        );
      },
    },
  ];

  const filtered = hasActiveFilters(state);
  const clear = () => setState((current) => clearFilters(COUPON_TABLE_SPEC, current));

  return (
    <div className="dt-block">
      <TableToolbar
        search={{ value: state.q, label: "Buscar cupons", placeholder: "Código ou descrição" }}
        onSearch={(value) => setState((current) => withSearch(current, value))}
        filters={[
          {
            type: "select",
            id: "situacao",
            label: "Situação",
            value: state.filters.situacao,
            allLabel: "Todas",
            options: (Object.keys(SITUATION_LABEL) as CouponSituation[]).map((value) => ({ value, label: SITUATION_LABEL[value] })),
          },
          {
            type: "select",
            id: "tipo",
            label: "Desconto",
            value: state.filters.tipo,
            allLabel: "Todos",
            options: [
              { value: "percent", label: "Percentual" },
              { value: "fixed", label: "Valor fixo" },
            ],
          },
        ]}
        onFilter={(id, value) => setState((current) => withFilter(current, id as CouponFilter, value))}
        onClear={clear}
        canClear={filtered}
        resultLabel={status === "ready" ? pageRangeLabel(view.info) : undefined}
      />
      <DataTable
        caption="Cupons da loja"
        columns={columns}
        rows={view.rows}
        rowKey={(c) => c.id}
        status={status}
        errorMessage={errorMessage}
        onRetry={onRetry}
        sort={{ key: state.sort, dir: state.dir }}
        onSort={(key, dir) => setState((current) => (dir ? withSort(current, key, dir) : toggleSort(COUPON_TABLE_SPEC, current, key)))}
        skeletonRows={3}
        empty={
          filtered
            ? {
                title: "Nenhum cupom com esses filtros",
                action: (
                  <button type="button" className="button button-secondary" onClick={clear}>
                    Limpar filtros
                  </button>
                ),
              }
            : {
                title: "Nenhum cupom ainda",
                description: "Crie o primeiro cupom no formulário acima.",
                action: (
                  <button type="button" className="button button-secondary" onClick={onCreate}>
                    Criar cupom
                  </button>
                ),
              }
        }
        footer={
          view.info.total > 0 ? (
            <TablePagination
              label="Paginação dos cupons"
              info={view.info}
              pageSize={state.pageSize}
              onPage={(page) => setState((current) => ({ ...current, page }))}
              onPageSize={(pageSize) => setState((current) => ({ ...current, pageSize, page: 1 }))}
            />
          ) : null
        }
      />
    </div>
  );
}
