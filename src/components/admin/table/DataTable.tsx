"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  MAX_SEARCH_LENGTH,
  TABLE_PAGE_SIZES,
  pageRangeLabel,
  type PageInfo,
  type SortDirection,
} from "@/lib/admin/table";

/**
 * Padrão de tabela do Painel (A3). Um componente para toda lista do admin:
 * cabeçalho ordenável com `aria-sort`, números alinhados à direita (tabular), texto longo
 * truncado com reticências e o valor inteiro no `title`, skeleton com as mesmas colunas,
 * vazio com ação primária, erro com "Tentar de novo" e cartões no celular.
 * As regras (estado, ordenação, paginação, formatação) ficam em `src/lib/admin/table.ts`.
 */

export type DataColumn<T, S extends string = string> = {
  id: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Coluna ordenável por esta chave. */
  sortKey?: S;
  /** `end` para números e dinheiro (alinhados à direita, algarismos de largura fixa). */
  align?: "start" | "end";
  /** Largura fixa (ex.: "140px", "18%"); sem ela, a coluna divide o espaço que sobra. */
  width?: string;
  /** Some no celular (o cartão fica com o essencial). */
  hideOnMobile?: boolean;
  /** Nome de cada sentido no seletor do celular (padrão: "crescente"/"decrescente"). */
  sortLabels?: { asc: string; desc: string };
};

type Status = "loading" | "error" | "ready";

type DataTableProps<T, S extends string> = {
  /** Descrição da tabela para leitor de tela. */
  caption: string;
  columns: DataColumn<T, S>[];
  rows: T[];
  rowKey: (row: T) => string;
  status: Status;
  /** Recarregando com linhas na tela (troca de página/filtro): mantém as linhas e marca ocupado. */
  refreshing?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  sort?: { key: S; dir: SortDirection };
  /** Sem `dir`: clique no cabeçalho (inverte/começa no natural). Com `dir`: seletor do celular. */
  onSort?: (key: S, dir?: SortDirection) => void;
  empty: { title: string; description?: string; action?: ReactNode };
  skeletonRows?: number;
  footer?: ReactNode;
};

function SortIcon({ state }: { state: "ascending" | "descending" | "none" }) {
  return (
    <svg className="dt-sort-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M6 1.5 9 5H3z" className={state === "ascending" ? "is-on" : undefined} />
      <path d="M6 10.5 3 7h6z" className={state === "descending" ? "is-on" : undefined} />
    </svg>
  );
}

export function DataTable<T, S extends string>({
  caption,
  columns,
  rows,
  rowKey,
  status,
  refreshing = false,
  errorMessage,
  onRetry,
  sort,
  onSort,
  empty,
  skeletonRows = 5,
  footer,
}: DataTableProps<T, S>) {
  const colgroup = (
    <colgroup>
      {columns.map((column) => (
        <col key={column.id} style={column.width ? { width: column.width } : undefined} />
      ))}
    </colgroup>
  );

  const head = (
    <thead>
      <tr>
        {columns.map((column) => {
          const sortState = column.sortKey && sort ? (sort.key === column.sortKey ? (sort.dir === "asc" ? "ascending" : "descending") : "none") : undefined;
          return (
            <th
              key={column.id}
              scope="col"
              className={column.align === "end" ? "dt-num" : undefined}
              aria-sort={sortState}
            >
              {column.sortKey && onSort ? (
                <button
                  type="button"
                  className="dt-sort"
                  onClick={() => onSort(column.sortKey as S)}
                  title={`Ordenar por ${column.header.toLowerCase()}`}
                >
                  <span>{column.header}</span>
                  <SortIcon state={sortState ?? "none"} />
                </button>
              ) : (
                column.header
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );

  if (status === "loading") {
    return (
      <div className="dt-wrap" aria-busy="true">
        <table className="dt" aria-label={`${caption} (carregando)`}>
          {colgroup}
          {head}
          <tbody>
            {Array.from({ length: skeletonRows }, (_, index) => (
              <tr key={index} className="dt-skeleton-row">
                {columns.map((column) => (
                  <td key={column.id} className={column.align === "end" ? "dt-num" : undefined} data-label={column.header}>
                    <span className="dt-skeleton" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="dt-error feedback feedback-error" role="alert">
        <span>{errorMessage || "Não foi possível carregar a lista."}</span>
        {onRetry ? (
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Tentar de novo
          </button>
        ) : null}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="empty dt-empty">
        <p className="empty-title">{empty.title}</p>
        {empty.description ? <p>{empty.description}</p> : null}
        {empty.action ? <div className="empty-action">{empty.action}</div> : null}
      </div>
    );
  }

  const sortable = columns.filter((column) => column.sortKey);
  const mobileSort =
    sort && onSort && sortable.length > 0 ? (
      <label className="dt-mobile-sort">
        <span>Ordenar por</span>
        <select
          value={`${sort.key}:${sort.dir}`}
          onChange={(event) => {
            const [key, dir] = event.target.value.split(":");
            onSort(key as S, dir as SortDirection);
          }}
        >
          {sortable.flatMap((column) =>
            (["desc", "asc"] as const).map((dir) => (
              <option key={`${column.sortKey}:${dir}`} value={`${column.sortKey}:${dir}`}>
                {column.header} — {column.sortLabels?.[dir] ?? (dir === "asc" ? "crescente" : "decrescente")}
              </option>
            )),
          )}
        </select>
      </label>
    ) : null;

  return (
    <>
      {mobileSort}
      <div className={`dt-wrap${refreshing ? " is-refreshing" : ""}`} aria-busy={refreshing || undefined}>
        <table className="dt">
          <caption className="sr-only">{caption}</caption>
          {colgroup}
          {head}
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={[column.align === "end" ? "dt-num" : "", column.hideOnMobile ? "dt-hide-mobile" : ""].filter(Boolean).join(" ") || undefined}
                    data-label={column.header}
                  >
                    <div className="dt-cell">{column.render(row)}</div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer}
    </>
  );
}

/** Texto de uma linha com reticências; o valor inteiro aparece ao passar o mouse e para leitor de tela. */
export function Truncate({ text, className }: { text: string; className?: string }) {
  return (
    <span className={`dt-truncate${className ? ` ${className}` : ""}`} title={text}>
      {text}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Barra de busca e filtros
// ---------------------------------------------------------------------------------------------

export type TableFilterControl =
  | { type: "select"; id: string; label: string; value: string | null; allLabel: string; options: { value: string; label: string }[] }
  | { type: "date"; id: string; label: string; value: string | null; error?: string | null; hint?: string };

type ToolbarProps = {
  search: { value: string; label: string; placeholder: string; hint?: string };
  onSearch: (value: string) => void;
  filters: TableFilterControl[];
  onFilter: (id: string, value: string | null) => void;
  onClear: () => void;
  canClear: boolean;
  /** "1–25 de 163" ou contagem equivalente. */
  resultLabel?: string;
  busy?: boolean;
};

/** Espera o usuário parar de digitar antes de buscar (Enter busca na hora). */
const SEARCH_DEBOUNCE_MS = 350;

export function TableToolbar({ search, onSearch, filters, onFilter, onClear, canClear, resultLabel, busy }: ToolbarProps) {
  const baseId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeCount = filters.filter((filter) => Boolean(filter.value)).length;
  const [draft, setDraft] = useState(search.value);
  const [lastExternal, setLastExternal] = useState(search.value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // "Limpar filtros" (ou voltar no histórico) troca o valor de fora: o campo acompanha.
  if (search.value !== lastExternal) {
    setLastExternal(search.value);
    setDraft(search.value);
  }

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const tooLong = draft.trim().length > MAX_SEARCH_LENGTH;

  function commit(value: string) {
    if (timer.current) clearTimeout(timer.current);
    if (value.trim().length > MAX_SEARCH_LENGTH) return;
    if (value.trim() !== search.value.trim()) onSearch(value.trim());
  }

  function change(value: string) {
    setDraft(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(value), SEARCH_DEBOUNCE_MS);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(draft);
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      setDraft("");
      commit("");
    }
  }

  const searchHintId = `${baseId}-search-hint`;
  const filtersId = `${baseId}-filters`;

  return (
    <div className="dt-toolbar" role="search" aria-label={search.label} data-open={filtersOpen || undefined}>
      <label className="field dt-search">
        <span>{search.label}</span>
        <input
          type="search"
          value={draft}
          placeholder={search.placeholder}
          onChange={(event) => change(event.target.value)}
          onKeyDown={keyDown}
          aria-invalid={tooLong || undefined}
          aria-describedby={searchHintId}
          autoComplete="off"
          spellCheck={false}
        />
        <small id={searchHintId} className={tooLong ? "field-error" : undefined}>
          {tooLong ? `Até ${MAX_SEARCH_LENGTH} caracteres.` : search.hint ?? "Sem diferenciar acentos e maiúsculas"}
        </small>
      </label>
      {filters.length > 0 ? (
        <button
          type="button"
          className="button button-secondary dt-filters-toggle"
          aria-expanded={filtersOpen}
          aria-controls={filtersId}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filtros{activeCount > 0 ? ` (${activeCount})` : ""}
        </button>
      ) : null}
      <div className="dt-filters" id={filtersId}>
      {filters.map((filter) => {
        const id = `${baseId}-${filter.id}`;
        if (filter.type === "select") {
          return (
            <label key={filter.id} className="field dt-filter">
              <span>{filter.label}</span>
              <select id={id} value={filter.value ?? ""} onChange={(event) => onFilter(filter.id, event.target.value || null)}>
                <option value="">{filter.allLabel}</option>
                {filter.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        return (
          <label key={filter.id} className="field dt-filter">
            <span>{filter.label}</span>
            <input
              id={id}
              type="date"
              value={filter.value ?? ""}
              onChange={(event) => onFilter(filter.id, event.target.value || null)}
              aria-invalid={filter.error ? true : undefined}
              aria-describedby={`${id}-hint`}
            />
            <small id={`${id}-hint`} className={filter.error ? "field-error" : undefined}>
              {filter.error ?? filter.hint ?? " "}
            </small>
          </label>
        );
      })}
      </div>
      <div className="dt-toolbar-end">
        <span className="dt-count" role="status" aria-live="polite" aria-busy={busy || undefined}>
          {resultLabel ?? "\u00a0"}
        </span>
        <button type="button" className="button button-ghost" onClick={onClear} disabled={!canClear}>
          Limpar filtros
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Paginação
// ---------------------------------------------------------------------------------------------

type PaginationProps = {
  info: PageInfo;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  busy?: boolean;
  label: string;
};

export function TablePagination({ info, pageSize, onPage, onPageSize, busy, label }: PaginationProps) {
  const sizeId = useId();
  return (
    <nav className="dt-pagination" aria-label={label}>
      <span className="dt-range">{pageRangeLabel(info)}</span>
      <div className="dt-pagination-controls">
        <label className="dt-page-size" htmlFor={sizeId}>
          <span>Por página</span>
          <select id={sizeId} value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))} disabled={busy}>
            {TABLE_PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => onPage(info.page - 1)}
          disabled={!info.hasPrev || busy}
          aria-label="Página anterior"
        >
          Anterior
        </button>
        <span className="dt-page" aria-current="page">
          Página {info.page.toLocaleString("pt-BR")} de {info.pageCount.toLocaleString("pt-BR")}
        </span>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => onPage(info.page + 1)}
          disabled={!info.hasNext || busy}
          aria-label="Próxima página"
        >
          Próxima
        </button>
      </div>
    </nav>
  );
}
