/**
 * Agendamento 2 · Marco A3 — padrão de tabela do Painel (regras puras).
 * Estado na URL, ordenação, paginação, busca sem acento, formatação pt-BR e a página de
 * pedidos (argumentos da função do banco, mapeamento e contingência sem a migration).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PAGE_SIZE,
  applyClientTable,
  ariaSort,
  clearFilters,
  compareValues,
  dayRangeUtc,
  defaultTableState,
  formatCents,
  formatDay,
  formatDayTime,
  formatInteger,
  hasActiveFilters,
  matchesSearch,
  normalizeSearch,
  pageInfo,
  pageRangeLabel,
  parseTableState,
  tableQuery,
  toggleSort,
  withFilter,
  withSearch,
  type TableSpec,
  type TableState,
} from "../../src/lib/admin/table.ts";
import {
  ORDER_TABLE_SPEC,
  isMissingFunction,
  lastPageIfBeyond,
  mapOrderSearch,
  isRefundDue,
  orderSearchArgs,
  orderSearchErrorMessage,
} from "../../src/lib/admin/store-orders.ts";

type S = "nome" | "valor" | "data";
type F = "tipo" | "de" | "ate";
const SPEC: TableSpec<S, F> = {
  sorts: { data: "desc", nome: "asc", valor: "desc" },
  defaultSort: "data",
  filters: { tipo: { type: "enum", values: ["a", "b"] }, de: { type: "date" }, ate: { type: "date" } },
  period: { from: "de", to: "ate" },
};
const params = (query: string) => new URLSearchParams(query);

test("estado padrão: sem busca, ordem natural da coluna padrão, página 1, 25 por página", () => {
  const state = defaultTableState(SPEC);
  assert.deepEqual(state, { q: "", sort: "data", dir: "desc", page: 1, pageSize: DEFAULT_PAGE_SIZE, filters: { tipo: null, de: null, ate: null } });
  assert.equal(tableQuery(SPEC, state), "", "estado padrão não suja a URL");
});

test("URL ↔ estado: ida e volta preserva tudo e omite o que é padrão", () => {
  const parsed = parseTableState(SPEC, params("q=Jo%C3%A3o&tipo=b&de=2026-12-01&ate=2026-12-05&ordem=valor&dir=asc&pagina=3&por=50"), { strict: true });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, {
    q: "João",
    sort: "valor",
    dir: "asc",
    page: 3,
    pageSize: 50,
    filters: { tipo: "b", de: "2026-12-01", ate: "2026-12-05" },
  });
  const again = parseTableState(SPEC, params(tableQuery(SPEC, parsed.value)), { strict: true });
  assert.ok(again.ok);
  assert.deepEqual(again.value, parsed.value);
  // Coluna nova sem dir: usa o sentido natural (valor = maior primeiro) e não grava dir na URL.
  const natural = parseTableState(SPEC, params("ordem=valor"), { strict: true });
  assert.ok(natural.ok);
  assert.equal(natural.value.dir, "desc");
  assert.equal(tableQuery(SPEC, natural.value), "ordem=valor");
});

test("modo estrito (API) recusa cada valor inválido com o campo", () => {
  const cases: [string, string][] = [
    ["ordem=customer_email", "ordem"],
    ["dir=up", "dir"],
    ["pagina=0", "pagina"],
    ["pagina=abc", "pagina"],
    ["por=500", "por"],
    ["tipo=c", "tipo"],
    ["de=2026-02-30", "de"],
    ["ate=13/12/2026", "ate"],
    [`q=${"x".repeat(101)}`, "q"],
    ["de=2026-12-05&ate=2026-12-01", "ate"],
    ["ordem=__proto__", "ordem"],
  ];
  for (const [query, field] of cases) {
    const result = parseTableState(SPEC, params(query), { strict: true });
    assert.equal(result.ok, false, query);
    if (!result.ok) assert.equal(result.field, field, query);
  }
});

test("modo tolerante (tela) troca valor inválido pelo padrão e nunca falha", () => {
  const result = parseTableState(SPEC, params("ordem=hack&dir=up&pagina=-2&por=7&tipo=z&de=ontem&q=%20ok%20&de=2026-12-09&ate=2026-12-01"), { strict: false });
  assert.ok(result.ok);
  assert.equal(result.value.sort, "data");
  assert.equal(result.value.dir, "desc");
  assert.equal(result.value.page, 1);
  assert.equal(result.value.pageSize, 25);
  assert.equal(result.value.filters.tipo, null);
  assert.equal(result.value.q, "ok");
});

test("ordenação: mesma coluna inverte; coluna nova começa no sentido natural; volta à página 1", () => {
  const base = { ...defaultTableState(SPEC), page: 4 };
  const byName = toggleSort(SPEC, base, "nome");
  assert.deepEqual([byName.sort, byName.dir, byName.page], ["nome", "asc", 1]);
  const flipped = toggleSort(SPEC, byName, "nome");
  assert.equal(flipped.dir, "desc");
  assert.equal(toggleSort(SPEC, flipped, "valor").dir, "desc", "valor começa do maior");
  assert.equal(ariaSort(flipped, "nome"), "descending");
  assert.equal(ariaSort(byName, "nome"), "ascending");
  assert.equal(ariaSort(byName, "valor"), "none");
});

test("busca e filtro voltam à página 1; limpar mantém ordem e tamanho da página", () => {
  const base: TableState<S, F> = { ...defaultTableState(SPEC), page: 5, pageSize: 50, sort: "nome", dir: "asc" };
  assert.equal(withSearch(base, "x").page, 1);
  const filtered = withFilter(base, "tipo", "a");
  assert.equal(filtered.page, 1);
  assert.equal(filtered.filters.tipo, "a");
  assert.equal(withFilter(filtered, "tipo", "").filters.tipo, null, "opção 'Todos' (vazio) remove o filtro");
  assert.ok(hasActiveFilters(filtered));
  const cleared = clearFilters(SPEC, { ...filtered, q: "abc" });
  assert.ok(!hasActiveFilters(cleared));
  assert.deepEqual([cleared.sort, cleared.dir, cleared.pageSize], ["nome", "asc", 50]);
});

test("paginação: faixa, última página, página além do fim e lista vazia", () => {
  const info = pageInfo(163, 2, 25);
  assert.deepEqual(
    { from: info.from, to: info.to, pageCount: info.pageCount, offset: info.offset, hasPrev: info.hasPrev, hasNext: info.hasNext },
    { from: 26, to: 50, pageCount: 7, offset: 25, hasPrev: true, hasNext: true },
  );
  assert.equal(pageRangeLabel(info), "26–50 de 163");
  const last = pageInfo(163, 7, 25);
  assert.deepEqual([last.from, last.to, last.hasNext], [151, 163, false]);
  assert.equal(pageInfo(163, 99, 25).page, 7, "página além do fim vira a última");
  const empty = pageInfo(0, 3, 25);
  assert.deepEqual([empty.page, empty.pageCount, empty.from, empty.to], [1, 1, 0, 0]);
  assert.equal(pageRangeLabel(empty), "Nenhum resultado");
  assert.equal(pageRangeLabel(pageInfo(1234, 1, 25)), "1–25 de 1.234");
});

test("busca sem acento, sem maiúsculas e por palavras em qualquer ordem", () => {
  assert.equal(normalizeSearch("  JOÃO   da Conceição "), "joao da conceicao");
  assert.ok(matchesSearch("João da Silva joao@x.com", "joao"));
  assert.ok(matchesSearch("Caneca Térmica Preta", "preta caneca"));
  assert.ok(!matchesSearch("Caneca Térmica Preta", "caneca azul"));
  assert.ok(matchesSearch("qualquer coisa", "   "), "busca vazia acha tudo");
});

test("comparação: números, textos em pt-BR com números naturais e vazios sempre no fim", () => {
  assert.ok(compareValues(2, 10, "asc") < 0);
  assert.ok(compareValues("item 2", "item 10", "asc") < 0, "ordem natural de números no texto");
  assert.equal(compareValues("ação", "Acao", "asc"), 0, "sem diferenciar acento e maiúscula");
  assert.ok(compareValues(null, 5, "asc") > 0);
  assert.ok(compareValues(null, 5, "desc") > 0, "vazio no fim também no sentido decrescente");
  assert.ok(compareValues("", "a", "asc") > 0);
});

test("tabela no navegador: busca + filtro + ordenação estável + página", () => {
  const rows = [
    { id: "1", nome: "Caneca", tipo: "a", valor: 3000 },
    { id: "2", nome: "Camiseta", tipo: "b", valor: 8000 },
    { id: "3", nome: "Caderno", tipo: "a", valor: 3000 },
    { id: "4", nome: "Curso", tipo: "b", valor: null as number | null },
    { id: "5", nome: "Câmera", tipo: "a", valor: 120000 },
  ];
  const accessors = {
    search: (r: (typeof rows)[number]) => r.nome,
    filter: { tipo: (r: (typeof rows)[number]) => r.tipo, de: () => null, ate: () => null },
    sort: { nome: (r: (typeof rows)[number]) => r.nome, valor: (r: (typeof rows)[number]) => r.valor, data: (r: (typeof rows)[number]) => r.id },
    key: (r: (typeof rows)[number]) => r.id,
  };
  const byValue = applyClientTable(rows, { ...defaultTableState(SPEC), sort: "valor", dir: "desc" }, accessors);
  assert.deepEqual(byValue.rows.map((r) => r.id), ["5", "2", "1", "3", "4"], "empate desempata pela chave; vazio no fim");
  const filtered = applyClientTable(rows, withFilter({ ...defaultTableState(SPEC), sort: "nome", dir: "asc" }, "tipo", "a"), accessors);
  assert.deepEqual(filtered.rows.map((r) => r.nome), ["Caderno", "Câmera", "Caneca"]);
  const searched = applyClientTable(rows, withSearch(defaultTableState(SPEC), "camera"), accessors);
  assert.deepEqual(searched.rows.map((r) => r.id), ["5"], "busca sem acento acha Câmera");
  const paged = applyClientTable(rows, { ...defaultTableState(SPEC), sort: "nome", dir: "asc", pageSize: 2, page: 3 }, accessors);
  assert.deepEqual([paged.rows.length, paged.info.total, paged.info.page], [1, 5, 3]);
});

test("formatação pt-BR: R$ com milhar e vírgula, inteiros, datas no fuso de Brasília", () => {
  assert.equal(formatCents(123456), "R$ 1.234,56");
  assert.equal(formatCents(0), "R$ 0,00");
  assert.equal(formatCents(null), "—", "sem permissão de receita: travessão, não zero");
  assert.equal(formatCents(990, "usd"), "US$ 9,90");
  assert.equal(formatCents(990, "???"), "R$ 9,90", "moeda inválida cai em BRL");
  assert.equal(formatInteger(1234567), "1.234.567");
  assert.equal(formatInteger(undefined), "—");
  // 02/12 00:30 UTC = 01/12 21:30 em Brasília (UTC−3)
  assert.equal(formatDay("2026-12-02T00:30:00Z"), "01/12/2026");
  assert.equal(formatDayTime("2026-12-02T00:30:00Z"), "01/12/2026 21:30");
  assert.equal(formatDay("não é data"), "—");
});

test("período em dias de Brasília vira limites UTC com o fim exclusivo", () => {
  assert.deepEqual(dayRangeUtc("2026-12-02", "2026-12-03"), {
    from: "2026-12-02T03:00:00.000Z",
    to: "2026-12-04T03:00:00.000Z",
  });
  assert.deepEqual(dayRangeUtc("2026-12-31", null), { from: "2026-12-31T03:00:00.000Z", to: null });
});

test("pedidos: estado da URL vira argumentos exatos de store_admin_search_orders", () => {
  const parsed = parseTableState(
    ORDER_TABLE_SPEC,
    params("q=%20maria%20&status=paid&pagamento=approved&tipo=digital&de=2026-12-02&ate=2026-12-03&ordem=total&pagina=2&por=50"),
    { strict: true },
  );
  assert.ok(parsed.ok);
  assert.deepEqual(orderSearchArgs("org-1", parsed.value), {
    p_organization_id: "org-1",
    p_query: "maria",
    p_status: "paid",
    p_payment_status: "approved",
    p_fulfillment: "digital",
    p_from: "2026-12-02T03:00:00.000Z",
    p_to: "2026-12-04T03:00:00.000Z",
    p_sort: "total_cents",
    p_direction: "desc",
    p_limit: 50,
    p_offset: 50,
  });
  const fallback = orderSearchArgs("org-1", defaultTableState(ORDER_TABLE_SPEC));
  assert.deepEqual(
    [fallback.p_query, fallback.p_fulfillment, fallback.p_sort, fallback.p_direction, fallback.p_offset],
    [null, null, "created_at", "desc", 0],
  );
  assert.equal(orderSearchArgs("org-1", { ...parsed.value, filters: { ...parsed.value.filters, tipo: "fisico" } }).p_fulfillment, "physical");
  // Status e pagamento só aceitam os valores do banco.
  assert.equal(parseTableState(ORDER_TABLE_SPEC, params("status=pago"), { strict: true }).ok, false);
  assert.equal(parseTableState(ORDER_TABLE_SPEC, params("ordem=cliente"), { strict: true }).ok, false);
});

test("pedidos: mapeia o jsonb do banco e sobrevive a resposta torta", () => {
  const mapped = mapOrderSearch({
    total: "163",
    rows: [{ id: "o1", order_code: "SMK-A3PED001", status: "cancelled", payment_status: "approved", refund_due_at: "2026-12-01T12:00:00Z", total_cents: 5000, currency: "BRL", customer_name: null, customer_email: null, created_at: "2026-12-01T12:00:00Z" }, null, 7],
  });
  assert.equal(mapped.total, 163);
  assert.equal(mapped.orders.length, 1);
  assert.equal(mapped.orders[0].customer_name, "", "Financeiro: nome nulo vira vazio, não 'null'");
  assert.equal(mapped.orders[0].status, "cancelled");
  assert.equal(mapped.orders[0].refund_due_at, "2026-12-01T12:00:00Z");
  assert.ok(isRefundDue(mapped.orders[0]), "pagamento aprovado depois do fechamento exige estorno");
  assert.ok(!isRefundDue({ refund_due_at: null, payment_status: "approved" }), "sem marcador de estorno não gera alerta");
  assert.ok(!isRefundDue({ refund_due_at: "2026-12-01T12:00:00Z", payment_status: "refunded" }), "estorno confirmado encerra alerta");
  assert.deepEqual(mapOrderSearch(null), { orders: [], total: 0 });
  assert.deepEqual(mapOrderSearch([1, 2]), { orders: [], total: 0 });
});

test("pedidos: página além da última volta para a última que existe", () => {
  const state = { ...defaultTableState(ORDER_TABLE_SPEC), page: 9 };
  assert.equal(lastPageIfBeyond(60, state), 3);
  assert.equal(lastPageIfBeyond(0, state), null, "sem pedidos: nada a corrigir");
  assert.equal(lastPageIfBeyond(60, { ...state, page: 2 }), null);
});

test("pedidos: detecta a função ausente (migration não aplicada) e traduz erros de validação", () => {
  assert.ok(isMissingFunction({ code: "PGRST202", message: "Could not find the function public.store_admin_search_orders" }));
  assert.ok(isMissingFunction({ code: "42883", message: "function does not exist" }));
  assert.ok(!isMissingFunction({ code: "42501", message: "forbidden" }));
  assert.ok(!isMissingFunction(null));
  assert.equal(orderSearchErrorMessage("invalid_period"), "A data final vem antes da inicial.");
  assert.equal(orderSearchErrorMessage("forbidden"), null, "permissão não vira mensagem de validação");
});
