/**
 * Padrão de tabela do Painel (Agendamento 2 · Marco A3).
 *
 * Regras puras, sem React e sem rede, usadas pelas tabelas do admin (pedidos no servidor;
 * produtos e cupons no navegador) para que busca, filtros, ordenação, paginação e formatação
 * se comportem igual em toda tela:
 *
 * - O estado da tabela vive na URL (`q`, filtros, `ordem`, `dir`, `pagina`, `por`), só com o que
 *   difere do padrão. Lido de forma tolerante na tela (valor inválido volta ao padrão) e estrita
 *   na API (valor inválido = 400 com o campo).
 * - Ordenação: clicar na mesma coluna inverte; coluna nova começa no sentido natural dela
 *   (datas e valores do maior para o menor; textos de A a Z). Vazios sempre no fim.
 * - Busca sem acento e sem diferenciar maiúsculas ("joao" acha "João").
 * - Números, dinheiro e datas em pt-BR, no fuso do workspace (America/Sao_Paulo).
 */

export type SortDirection = "asc" | "desc";

export const TABLE_PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;
/** Busca maior que isso é recusada (evita consulta cara e URL gigante). */
export const MAX_SEARCH_LENGTH = 100;
/** Fuso do workspace (o mesmo da auditoria e da fila de publicação). UTC−3, sem horário de verão. */
export const TABLE_TIME_ZONE = "America/Sao_Paulo";
export const TABLE_UTC_OFFSET_MINUTES = 180;

export type FilterSpec = { type: "enum"; values: readonly string[] } | { type: "date" };

export type TableSpec<S extends string, F extends string> = {
  /** Colunas ordenáveis e o sentido natural de cada uma. */
  sorts: Record<S, SortDirection>;
  defaultSort: S;
  filters: Record<F, FilterSpec>;
  /** Par de filtros de data que formam um período (o fim não pode vir antes do início). */
  period?: { from: F; to: F };
};

export type TableState<S extends string, F extends string> = {
  q: string;
  sort: S;
  dir: SortDirection;
  page: number;
  pageSize: number;
  filters: Record<F, string | null>;
};

export type TableParseResult<S extends string, F extends string> =
  | { ok: true; value: TableState<S, F> }
  | { ok: false; field: string; message: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Nomes dos parâmetros na URL (em português, como o resto das rotas do app). */
export const TABLE_PARAM = { q: "q", sort: "ordem", dir: "dir", page: "pagina", pageSize: "por" } as const;

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function isValidDay(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function defaultTableState<S extends string, F extends string>(spec: TableSpec<S, F>): TableState<S, F> {
  const filters = {} as Record<F, string | null>;
  for (const key of Object.keys(spec.filters) as F[]) filters[key] = null;
  return {
    q: "",
    sort: spec.defaultSort,
    dir: spec.sorts[spec.defaultSort],
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    filters,
  };
}

/**
 * Lê o estado da tabela da URL. `strict: true` (API) recusa valor inválido com o campo;
 * `strict: false` (tela) troca o valor inválido pelo padrão e nunca falha.
 */
export function parseTableState<S extends string, F extends string>(
  spec: TableSpec<S, F>,
  params: URLSearchParams,
  options: { strict: boolean },
): TableParseResult<S, F> {
  const state = defaultTableState(spec);
  const fail = (field: string, message: string): TableParseResult<S, F> | null => (options.strict ? { ok: false, field, message } : null);

  const q = clean(params.get(TABLE_PARAM.q));
  if (q.length > MAX_SEARCH_LENGTH) {
    const error = fail("q", `A busca aceita até ${MAX_SEARCH_LENGTH} caracteres.`);
    if (error) return error;
  } else {
    state.q = q;
  }

  const sort = clean(params.get(TABLE_PARAM.sort));
  if (sort) {
    if (Object.hasOwn(spec.sorts, sort)) {
      state.sort = sort as S;
      state.dir = spec.sorts[sort as S];
    } else {
      const error = fail("ordem", "Coluna de ordenação inválida.");
      if (error) return error;
    }
  }

  const dir = clean(params.get(TABLE_PARAM.dir));
  if (dir) {
    if (dir === "asc" || dir === "desc") state.dir = dir;
    else {
      const error = fail("dir", "Sentido de ordenação inválido.");
      if (error) return error;
    }
  }

  const page = clean(params.get(TABLE_PARAM.page));
  if (page) {
    if (/^\d{1,6}$/.test(page) && Number(page) >= 1) state.page = Number(page);
    else {
      const error = fail("pagina", "Página inválida.");
      if (error) return error;
    }
  }

  const pageSize = clean(params.get(TABLE_PARAM.pageSize));
  if (pageSize) {
    if ((TABLE_PAGE_SIZES as readonly number[]).includes(Number(pageSize))) state.pageSize = Number(pageSize);
    else {
      const error = fail("por", `Itens por página: ${TABLE_PAGE_SIZES.join(", ")}.`);
      if (error) return error;
    }
  }

  for (const key of Object.keys(spec.filters) as F[]) {
    const raw = clean(params.get(key));
    if (!raw) continue;
    const filter = spec.filters[key];
    const valid = filter.type === "enum" ? filter.values.includes(raw) : isValidDay(raw);
    if (valid) state.filters[key] = raw;
    else {
      const error = fail(key, filter.type === "date" ? "Data inválida." : "Filtro inválido.");
      if (error) return error;
    }
  }

  if (spec.period) {
    const from = state.filters[spec.period.from];
    const to = state.filters[spec.period.to];
    if (from && to && from > to) {
      const error = fail(spec.period.to, "A data final vem antes da inicial.");
      if (error) return error;
      state.filters[spec.period.to] = null;
    }
  }

  return { ok: true, value: state };
}

/** Querystring com o estado (só o que difere do padrão), para a URL da tela e para o fetch. */
export function tableQuery<S extends string, F extends string>(spec: TableSpec<S, F>, state: TableState<S, F>): string {
  const params = new URLSearchParams();
  const q = state.q.trim();
  if (q) params.set(TABLE_PARAM.q, q);
  for (const key of Object.keys(spec.filters) as F[]) {
    const value = state.filters[key];
    if (value) params.set(key, value);
  }
  if (state.sort !== spec.defaultSort) params.set(TABLE_PARAM.sort, state.sort);
  if (state.dir !== spec.sorts[state.sort]) params.set(TABLE_PARAM.dir, state.dir);
  if (state.page > 1) params.set(TABLE_PARAM.page, String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) params.set(TABLE_PARAM.pageSize, String(state.pageSize));
  return params.toString();
}

/** Há busca ou filtro aplicado (decide entre "nada com esses filtros" e "nenhum registro ainda"). */
export function hasActiveFilters<S extends string, F extends string>(state: TableState<S, F>): boolean {
  return state.q.trim().length > 0 || Object.values<string | null>(state.filters).some((value) => Boolean(value));
}

/** Mesma coluna inverte o sentido; coluna nova começa no sentido natural. Volta à página 1. */
export function toggleSort<S extends string, F extends string>(
  spec: TableSpec<S, F>,
  state: TableState<S, F>,
  key: S,
): TableState<S, F> {
  if (state.sort === key) return { ...state, dir: state.dir === "asc" ? "desc" : "asc", page: 1 };
  return { ...state, sort: key, dir: spec.sorts[key], page: 1 };
}

/** Ordem escolhida direto (seletor "Ordenar por" do celular). Volta à página 1. */
export function withSort<S extends string, F extends string>(state: TableState<S, F>, key: NoInfer<S>, dir: SortDirection): TableState<S, F> {
  return { ...state, sort: key, dir, page: 1 };
}

/** Troca busca/filtro sempre volta à página 1 (a página 4 de outro filtro não faz sentido). */
export function withFilter<S extends string, F extends string>(state: TableState<S, F>, key: NoInfer<F>, value: string | null): TableState<S, F> {
  return { ...state, filters: { ...state.filters, [key]: value || null }, page: 1 };
}

export function withSearch<S extends string, F extends string>(state: TableState<S, F>, q: string): TableState<S, F> {
  return { ...state, q, page: 1 };
}

export function clearFilters<S extends string, F extends string>(spec: TableSpec<S, F>, state: TableState<S, F>): TableState<S, F> {
  const empty = defaultTableState(spec);
  return { ...state, q: "", filters: empty.filters, page: 1 };
}

/** Valor de `aria-sort` do cabeçalho (só a coluna ordenada recebe ascending/descending). */
export function ariaSort<S extends string, F extends string>(state: TableState<S, F>, key: S): "ascending" | "descending" | "none" {
  if (state.sort !== key) return "none";
  return state.dir === "asc" ? "ascending" : "descending";
}

export type PageInfo = {
  page: number;
  pageCount: number;
  /** Primeiro item da página (1-based); 0 quando não há itens. */
  from: number;
  to: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  offset: number;
};

/** Paginação a partir do total. A página pedida além da última vira a última. */
export function pageInfo(total: number, page: number, pageSize: number): PageInfo {
  const safeTotal = Math.max(0, Math.trunc(total));
  const size = Math.max(1, Math.trunc(pageSize));
  const pageCount = Math.max(1, Math.ceil(safeTotal / size));
  const current = Math.min(Math.max(1, Math.trunc(page)), pageCount);
  const offset = (current - 1) * size;
  return {
    page: current,
    pageCount,
    from: safeTotal === 0 ? 0 : offset + 1,
    to: Math.min(offset + size, safeTotal),
    total: safeTotal,
    hasPrev: current > 1,
    hasNext: current < pageCount,
    offset,
  };
}

/** "1–25 de 1.234", "Nenhum resultado". */
export function pageRangeLabel(info: PageInfo): string {
  if (info.total === 0) return "Nenhum resultado";
  return `${formatInteger(info.from)}–${formatInteger(info.to)} de ${formatInteger(info.total)}`;
}

/** Minúsculas, sem acento e com espaços simples. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Cada palavra da busca precisa aparecer em algum lugar do texto (ordem livre). */
export function matchesSearch(haystack: string, query: string): boolean {
  const terms = normalizeSearch(query).split(" ").filter(Boolean);
  if (terms.length === 0) return true;
  const text = normalizeSearch(haystack);
  return terms.every((term) => text.includes(term));
}

const COLLATOR = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

export type SortValue = string | number | boolean | null | undefined;

/** Compara dois valores de célula; vazios sempre no fim, qualquer que seja o sentido. */
export function compareValues(a: SortValue, b: SortValue, dir: SortDirection): number {
  const emptyA = a === null || a === undefined || a === "";
  const emptyB = b === null || b === undefined || b === "";
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  let result: number;
  if (typeof a === "number" && typeof b === "number") result = a - b;
  else if (typeof a === "boolean" && typeof b === "boolean") result = Number(a) - Number(b);
  else result = COLLATOR.compare(String(a), String(b));
  return dir === "asc" ? result : -result;
}

export type ClientTableAccessors<T, S extends string, F extends string> = {
  /** Texto pesquisável da linha (tudo que a busca deve achar). */
  search: (row: T) => string;
  /** Valor da linha para cada filtro (comparado por igualdade com o valor escolhido). */
  filter: Record<F, (row: T) => string | null>;
  sort: Record<S, (row: T) => SortValue>;
  /** Desempate estável (ex.: id). */
  key: (row: T) => string;
};

/**
 * Busca, filtro, ordenação e paginação no navegador, para listas pequenas que já vêm inteiras
 * do servidor (produtos e cupons do workspace). Pedidos crescem sem limite e paginam no banco.
 */
export function applyClientTable<T, S extends string, F extends string>(
  rows: readonly T[],
  state: TableState<S, F>,
  accessors: ClientTableAccessors<T, S, F>,
): { rows: T[]; info: PageInfo } {
  const filterKeys = Object.keys(accessors.filter) as F[];
  const filtered = rows.filter((row) => {
    if (!matchesSearch(accessors.search(row), state.q)) return false;
    return filterKeys.every((key) => {
      const wanted = state.filters[key];
      return !wanted || accessors.filter[key](row) === wanted;
    });
  });
  const sortBy = accessors.sort[state.sort];
  const sorted = [...filtered].sort(
    (a, b) => compareValues(sortBy(a), sortBy(b), state.dir) || COLLATOR.compare(accessors.key(a), accessors.key(b)),
  );
  const info = pageInfo(sorted.length, state.page, state.pageSize);
  return { rows: sorted.slice(info.offset, info.offset + state.pageSize), info };
}

/** Limites em UTC de um período de dias no fuso do workspace: `to` inclui o dia inteiro (fim exclusivo). */
export function dayRangeUtc(
  from: string | null,
  to: string | null,
  offsetMinutes = TABLE_UTC_OFFSET_MINUTES,
): { from: string | null; to: string | null } {
  const shift = (day: string, addDays: number) => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + addDays);
    date.setUTCMinutes(date.getUTCMinutes() + offsetMinutes);
    return date.toISOString();
  };
  return { from: from ? shift(from, 0) : null, to: to ? shift(to, 1) : null };
}

// ---------------------------------------------------------------------------------------------
// Formatação pt-BR (números à direita nas tabelas; valores sempre pelo mesmo formatador)
// ---------------------------------------------------------------------------------------------

const INTEGER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const CURRENCY = new Map<string, Intl.NumberFormat>();
const DATE = new Intl.DateTimeFormat("pt-BR", { timeZone: TABLE_TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric" });
const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TABLE_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function currencyFormatter(currency: string): Intl.NumberFormat {
  const code = /^[A-Z]{3}$/.test(currency) ? currency : "BRL";
  let formatter = CURRENCY.get(code);
  if (!formatter) {
    formatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: code });
    CURRENCY.set(code, formatter);
  }
  return formatter;
}

/** Espaço comum no lugar do espaço inquebrável do Intl (texto previsível em teste e cópia). */
function plainSpaces(value: string): string {
  return value.replace(/[  ]/g, " ");
}

/** Centavos → "R$ 1.234,56". `null` (sem permissão ou sem valor) → "—". */
export function formatCents(cents: number | null | undefined, currency = "BRL"): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "—";
  return plainSpaces(currencyFormatter(currency.trim().toUpperCase()).format(cents / 100));
}

/** Inteiro com separador de milhar: 1234 → "1.234". */
export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return INTEGER.format(Math.trunc(value));
}

/** "13/12/2026" no fuso do workspace. */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE.format(date);
}

/** "13/12/2026 02:47" no fuso do workspace. */
export function formatDayTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : plainSpaces(DATE_TIME.format(date)).replace(",", "");
}
