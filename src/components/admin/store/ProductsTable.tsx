"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { DataTable, TablePagination, TableToolbar, Truncate, type DataColumn } from "@/components/admin/table/DataTable";
import type { StoreProduct } from "@/lib/store/types";
import { isAffiliateProduct } from "@/lib/commerce/affiliate";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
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

type ProductSort = "atualizado" | "nome" | "preco" | "estoque";
type ProductFilter = "tipo" | "loja";

const FULFILLMENT_LABEL: Record<string, string> = {
  internal_physical: "Físico próprio",
  internal_digital: "Infoproduto",
  external_affiliate: "Afiliado",
};

export const PRODUCT_TABLE_SPEC: TableSpec<ProductSort, ProductFilter> = {
  sorts: { atualizado: "desc", nome: "asc", preco: "desc", estoque: "desc" },
  defaultSort: "atualizado",
  filters: {
    tipo: { type: "enum", values: Object.keys(FULFILLMENT_LABEL) },
    loja: { type: "enum", values: ["publicado", "oculto"] },
  },
};

function effectiveMode(product: StoreProduct): StoreProduct["fulfillment_mode"] {
  if (isAffiliateProduct(product)) return "external_affiliate";
  return product.fulfillment_mode;
}

function safeThumbUrl(urls: string[] | undefined): string {
  const valid = (urls ?? []).find((u) => typeof u === "string" && /^(\/(?!\/)|https:\/\/)/i.test(u.trim()));
  return valid || PRODUCT_IMAGE_PLACEHOLDER;
}

/** Estoque para ordenar: afiliado (externo) e sem controle de estoque vão para o fim. */
function stockValue(product: StoreProduct): number | null {
  if (effectiveMode(product) === "external_affiliate" || !product.track_inventory) return null;
  return product.stock_quantity;
}

type Props = {
  products: StoreProduct[];
  status: "loading" | "error" | "ready";
  errorMessage: string | null;
  onRetry: () => void;
  onCreate: () => void;
  onEdit?: (product: StoreProduct) => void;
  onVariants?: (product: StoreProduct) => void;
  onArchive?: (product: StoreProduct) => void;
  onPermanentDelete?: (product: StoreProduct) => void;
  onTogglePublish: (product: StoreProduct) => void;
  /** Produto com publicação em andamento (evita duplo clique). */
  pendingId: string | null;
};

export function ProductsTable({ products, status, errorMessage, onRetry, onCreate, onEdit, onVariants, onArchive, onPermanentDelete, onTogglePublish, pendingId }: Props) {
  const [state, setState] = useState<TableState<ProductSort, ProductFilter>>(() => defaultTableState(PRODUCT_TABLE_SPEC));

  const view = useMemo(
    () =>
      applyClientTable(products, state, {
        search: (p) => [p.name, p.sku ?? "", p.category, p.subcategory ?? "", p.slug].join(" "),
        filter: {
          tipo: (p) => effectiveMode(p),
          loja: (p) => (p.is_published_in_store ? "publicado" : "oculto"),
        },
        sort: {
          atualizado: (p) => p.updated_at,
          nome: (p) => p.name,
          preco: (p) => p.price_cents,
          estoque: stockValue,
        },
        key: (p) => p.id,
      }),
    [products, state],
  );

  const columns: DataColumn<StoreProduct, ProductSort>[] = [
    {
      id: "nome",
      header: "Produto",
      sortKey: "nome",
      sortLabels: { asc: "A a Z", desc: "Z a A" },
      render: (p) => {
        const thumb = safeThumbUrl(p.image_urls);
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <Image
              src={thumb}
              alt={p.name}
              width={40}
              height={40}
              unoptimized
              style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 6, flexShrink: 0, background: "var(--surface-2)" }}
            />
            <div style={{ minWidth: 0 }}>
              <Truncate text={p.name} className="dt-primary" />
              <span className="dt-sub">{p.sku ? `SKU ${p.sku}` : p.category}</span>
            </div>
          </div>
        );
      },
    },
    {
      id: "tipo",
      header: "Tipo",
      width: "130px",
      render: (p) => {
        const mode = effectiveMode(p);
        return (
          <span className={`badge ${mode === "external_affiliate" ? "badge-warn" : mode === "internal_digital" ? "badge-info" : ""}`}>
            {FULFILLMENT_LABEL[mode] ?? mode}
          </span>
        );
      },
    },
    { id: "categoria", header: "Categoria", width: "15%", hideOnMobile: true, render: (p) => <Truncate text={p.category || "—"} /> },
    {
      id: "preco",
      header: "Preço",
      sortKey: "preco",
      sortLabels: { desc: "maior primeiro", asc: "menor primeiro" },
      align: "end",
      width: "120px",
      render: (p) => <span className="dt-primary">{formatCents(p.price_cents, p.currency)}</span>,
    },
    {
      id: "estoque",
      header: "Estoque",
      sortKey: "estoque",
      sortLabels: { desc: "maior primeiro", asc: "menor primeiro" },
      align: "end",
      width: "110px",
      render: (p) =>
        effectiveMode(p) === "external_affiliate" ? (
          <span className="muted">Externo</span>
        ) : !p.track_inventory ? (
          <span className="muted">Sem controle</span>
        ) : p.variant_option_names?.length ? (
          <span title="Soma das variações">{formatInteger(p.stock_quantity)} un.</span>
        ) : (
          `${formatInteger(p.stock_quantity)} un.`
        ),
    },
    {
      id: "atualizado",
      header: "Atualizado",
      sortKey: "atualizado",
      sortLabels: { desc: "mais recentes", asc: "mais antigos" },
      width: "128px",
      hideOnMobile: true,
      render: (p) => <span className="dt-nowrap">{formatDay(p.updated_at)}</span>,
    },
    {
      id: "loja",
      header: "Na loja",
      width: "120px",
      render: (p) => (
        <span className={`badge ${p.is_published_in_store ? "badge-ok" : ""}`}>{p.is_published_in_store ? "Publicado" : "Oculto"}</span>
      ),
    },
    {
      id: "acoes",
      header: "Ações",
      align: "end",
      width: "360px",
      render: (p) => {
        const mode = effectiveMode(p);
        const busy = pendingId === p.id;
        return (
          <div className="dt-actions">
            {onEdit ? (
              <button type="button" className="button button-ghost button-small" onClick={() => onEdit(p)} disabled={busy}>
                Editar
              </button>
            ) : null}
            {onVariants && mode !== "external_affiliate" ? (
              <button type="button" className="button button-ghost button-small" onClick={() => onVariants(p)} disabled={busy}>
                Variações
              </button>
            ) : null}
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => onTogglePublish(p)}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? "Salvando…" : p.is_published_in_store ? "Ocultar" : "Publicar"}
            </button>
            {p.is_published_in_store ? (
              <a className="button button-ghost button-small" href={`/loja/produtos/${p.slug || p.id}`} target="_blank" rel="noopener noreferrer">
                Ver
              </a>
            ) : (
              <button type="button" className="button button-ghost button-small" disabled title="Publique na loja para visualizar na vitrine">
                Ver
              </button>
            )}
            {onArchive ? (
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => onArchive(p)}
                disabled={busy}
              >
                Arquivar
              </button>
            ) : null}
            {onPermanentDelete ? (
              <button
                type="button"
                className="button button-ghost button-small dt-danger"
                onClick={() => onPermanentDelete(p)}
                disabled={busy}
              >
                Excluir
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const filtered = hasActiveFilters(state);
  const clear = () => setState((current) => clearFilters(PRODUCT_TABLE_SPEC, current));

  return (
    <div className="dt-block">
      <TableToolbar
        search={{ value: state.q, label: "Buscar produtos", placeholder: "Nome, SKU ou categoria" }}
        onSearch={(value) => setState((current) => withSearch(current, value))}
        filters={[
          {
            type: "select",
            id: "tipo",
            label: "Tipo",
            value: state.filters.tipo,
            allLabel: "Todos",
            options: Object.entries(FULFILLMENT_LABEL).map(([value, label]) => ({ value, label })),
          },
          {
            type: "select",
            id: "loja",
            label: "Na loja",
            value: state.filters.loja,
            allLabel: "Todos",
            options: [
              { value: "publicado", label: "Publicados" },
              { value: "oculto", label: "Ocultos" },
            ],
          },
        ]}
        onFilter={(id, value) => setState((current) => withFilter(current, id as ProductFilter, value))}
        onClear={clear}
        canClear={filtered}
        resultLabel={status === "ready" ? pageRangeLabel(view.info) : undefined}
      />
      <DataTable
        caption="Produtos do catálogo da loja"
        columns={columns}
        rows={view.rows}
        rowKey={(p) => p.id}
        status={status}
        errorMessage={errorMessage}
        onRetry={onRetry}
        sort={{ key: state.sort, dir: state.dir }}
        onSort={(key, dir) => setState((current) => (dir ? withSort(current, key, dir) : toggleSort(PRODUCT_TABLE_SPEC, current, key)))}
        empty={
          filtered
            ? {
                title: "Nenhum produto com esses filtros",
                description: "Confira a busca ou limpe os filtros para ver o catálogo inteiro.",
                action: (
                  <button type="button" className="button button-secondary" onClick={clear}>
                    Limpar filtros
                  </button>
                ),
              }
            : {
                title: "Nenhum produto no catálogo",
                description: "Cadastre o primeiro produto próprio, infoproduto ou achado de afiliado.",
                action: (
                  <button type="button" className="button button-primary" onClick={onCreate}>
                    Cadastrar produto
                  </button>
                ),
              }
        }
        footer={
          view.info.total > 0 ? (
            <TablePagination
              label="Paginação dos produtos"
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
