import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REDACTED,
  auditQuery,
  auditRange,
  changedFields,
  describeAuditRow,
  formatAuditDate,
  formatAuditValue,
  kindOf,
  paginateAudit,
  parseAuditFilters,
  redactAuditData,
  type AuditRow,
} from "../../src/lib/admin/audit.ts";
import { mapOrderSummary, withoutCustomer, mapAdminOrderRow } from "../../src/lib/admin/store-orders.ts";

const params = (query: string) => new URLSearchParams(query);

function row(partial: Partial<AuditRow>): AuditRow {
  return {
    id: 10,
    occurred_at: "2026-12-12T23:47:03.000Z",
    action: "UPDATE",
    table_name: "store_orders",
    record_id: "a2000000-0000-4000-8000-000000000001",
    actor_id: "a2000000-0000-4000-8000-0000000000a4",
    actor_email: "atendente@smkon.test",
    actor_role: "support",
    old_data: null,
    new_data: null,
    ...partial,
  };
}

test("filtros válidos viram valores tipados", () => {
  const result = parseAuditFilters(
    params("from=2026-12-01&to=2026-12-12&kind=status&entity=store_orders&actor=a2000000-0000-4000-8000-0000000000a4&record=SMK-1&before=120"),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, {
    from: "2026-12-01",
    to: "2026-12-12",
    kind: "status",
    entity: "store_orders",
    actorId: "a2000000-0000-4000-8000-0000000000a4",
    recordId: "SMK-1",
    beforeId: 120,
  });
});

test("filtros vazios e com espaço são ignorados", () => {
  const result = parseAuditFilters(params("from=&kind=%20&record=%20%20"));
  assert.deepEqual(result, {
    ok: true,
    value: { from: null, to: null, kind: null, entity: null, actorId: null, recordId: null, beforeId: null },
  });
});

test("filtros inválidos apontam o campo", () => {
  const cases: Array<[string, string]> = [
    ["from=2026-02-30", "from"],
    ["to=12/12/2026", "to"],
    ["from=2026-12-12&to=2026-12-01", "to"],
    ["kind=drop", "kind"],
    ["entity=store_orders;drop", "entity"],
    ["actor=nao-e-uuid", "actorId"],
    [`record=${"x".repeat(201)}`, "recordId"],
    ["before=-1", "beforeId"],
  ];
  for (const [query, field] of cases) {
    const result = parseAuditFilters(params(query));
    assert.equal(result.ok, false, query);
    if (!result.ok) assert.equal(result.field, field, query);
  }
});

test("período usa dias no fuso de Brasília e inclui o último dia", () => {
  assert.deepEqual(auditRange({ from: "2026-12-01", to: "2026-12-12" }), {
    from: "2026-12-01T03:00:00.000Z",
    to: "2026-12-13T03:00:00.000Z",
  });
  assert.deepEqual(auditRange({ from: null, to: null }), { from: null, to: null });
  assert.equal(formatAuditDate("2026-12-12T23:47:03.000Z"), "12/12/2026, 20:47:03");
  assert.equal(formatAuditDate("lixo"), "—");
});

test("querystring só leva o que está preenchido e volta pelo parser", () => {
  const query = auditQuery({ from: "2026-12-01", kind: "credential", entity: null, beforeId: 7 });
  assert.equal(query, "from=2026-12-01&kind=credential&before=7");
  const back = parseAuditFilters(params(query));
  assert.equal(back.ok && back.value.beforeId, 7);
});

test("redação esconde dados pessoais e segredos, inclusive aninhados", () => {
  const out = redactAuditData({
    status: "paid",
    customer_email: "a@b.c",
    customer_name: "Fulana",
    user_token_hash: "abc",
    encrypted_config: { iv: "x" },
    idempotency_key: "k",
    content_hash: "abc123",
    name: "Caneca",
    shipping: { postal_code: "01001000", city: "São Paulo" },
  });
  assert.deepEqual(out, {
    status: "paid",
    customer_email: REDACTED,
    customer_name: REDACTED,
    user_token_hash: REDACTED,
    encrypted_config: REDACTED,
    idempotency_key: REDACTED,
    content_hash: "abc123",
    name: "Caneca",
    shipping: { postal_code: REDACTED, city: "São Paulo" },
  });
  assert.equal(redactAuditData(null), null);
  assert.equal(redactAuditData(["a"]), null);
});

test("tipo da ação: status só quando o status mudou", () => {
  assert.equal(kindOf("INSERT", null, {}), "create");
  assert.equal(kindOf("DELETE", {}, null), "delete");
  assert.equal(kindOf("APPROVE", null, {}), "approve");
  assert.equal(kindOf("CREDENTIAL", null, {}), "credential");
  assert.equal(kindOf("UPDATE", { status: "paid" }, { status: "preparing" }), "status");
  assert.equal(kindOf("UPDATE", { status: "paid", tracking_code: null }, { status: "paid", tracking_code: "BR1" }), "update");
});

test("campos alterados ignoram updated_at e saem em ordem", () => {
  assert.deepEqual(
    changedFields(
      { price_cents: 100, name: "A", updated_at: "1", stock: 2 },
      { price_cents: 150, name: "B", updated_at: "2", stock: 2 },
    ),
    [
      { field: "name", before: "A", after: "B" },
      { field: "price_cents", before: 100, after: 150 },
    ],
  );
  assert.deepEqual(changedFields(null, { a: 1 }), []);
});

test("descreve mudança de status com autor e papel", () => {
  const entry = describeAuditRow(
    row({ old_data: { status: "paid", tracking_code: null }, new_data: { status: "preparing", order_code: "SMK-1", tracking_code: null } }),
  );
  assert.equal(entry.kind, "status");
  assert.equal(entry.kindLabel, "Mudança de status");
  assert.equal(entry.summary, "Status: Pago → Em separação");
  assert.equal(entry.entityLabel, "Pedidos da loja");
  assert.equal(entry.actorRole, "support");
  assert.deepEqual(entry.changes.map((change) => change.field), ["status"]);
});

test("troca de credencial mostra provedor e campos, nunca valor", () => {
  const entry = describeAuditRow(
    row({
      action: "CREDENTIAL",
      table_name: "metricool_credentials",
      new_data: { provider: "metricool", operation: "rotated", fields: ["user_token_hash", "encrypted_token"] },
    }),
  );
  assert.equal(entry.kind, "credential");
  assert.equal(entry.summary, "Credencial Metricool trocada (user_token_hash, encrypted_token)");
  assert.equal(entry.entityLabel, "Credencial do Metricool");
  const connected = describeAuditRow(row({ action: "CREDENTIAL", new_data: { provider: "mercado_livre", operation: "connected", fields: [] } }));
  assert.equal(connected.summary, "Credencial Mercado Livre conectada");
});

test("criação, exclusão e edição genérica têm resumo legível", () => {
  assert.equal(describeAuditRow(row({ action: "INSERT", table_name: "store_coupons", new_data: { code: "DONO10" } })).summary, "Criou DONO10");
  assert.equal(describeAuditRow(row({ action: "DELETE", table_name: "products", old_data: { name: "Caneca" } })).summary, "Excluiu Caneca");
  const edit = describeAuditRow(
    row({ table_name: "products", old_data: { a: 1, b: 1, c: 1, d: 1 }, new_data: { a: 2, b: 2, c: 2, d: 2 } }),
  );
  assert.equal(edit.summary, "Alterou a, b, c e mais 1");
  assert.equal(describeAuditRow(row({ table_name: "tabela_nova", action: "INSERT", new_data: {} })).entityLabel, "tabela_nova");
});

test("a descrição redige de novo o que o banco mandou", () => {
  const entry = describeAuditRow(row({ old_data: { customer_email: "x@y.z", status: "paid" }, new_data: { customer_email: "w@y.z", status: "paid" } }));
  assert.deepEqual(entry.changes, []);
  assert.equal(JSON.stringify(entry).includes("@y.z"), false);
});

test("paginação: a linha extra só diz que há próxima página", () => {
  const rows = Array.from({ length: 4 }, (_, index) => ({ id: 100 - index }));
  assert.deepEqual(paginateAudit(rows, 3), { items: rows.slice(0, 3), nextBeforeId: 98 });
  assert.deepEqual(paginateAudit(rows.slice(0, 3), 3), { items: rows.slice(0, 3), nextBeforeId: null });
  assert.deepEqual(paginateAudit([], 3), { items: [], nextBeforeId: null });
});

test("valores curtos para a tabela", () => {
  assert.equal(formatAuditValue(null), "—");
  assert.equal(formatAuditValue(true), "sim");
  assert.equal(formatAuditValue({ a: 1 }), '{"a":1}');
  assert.equal(formatAuditValue("x".repeat(100)).length, 80);
});

test("resumo de pedidos: sem permissão de receita, receita e ticket ficam nulos (não zero)", () => {
  const hidden = mapOrderSummary({ total_orders: 2, approved_orders: 1, approved_revenue_cents: null });
  assert.equal(hidden.approvedRevenueCents, null);
  assert.equal(hidden.approvedAverageTicketCents, null);
  assert.equal(hidden.approvedOrders, 1);
  const shown = mapOrderSummary({ total_orders: 2, approved_orders: 2, approved_revenue_cents: "5000" });
  assert.equal(shown.approvedRevenueCents, 5000);
  assert.equal(shown.approvedAverageTicketCents, 2500);
});

test("pedido sem dados do cliente para o Financeiro", () => {
  const order = mapAdminOrderRow({ id: "1", order_code: "SMK-1", customer_name: "Fulana", customer_email: "f@x.y", total_cents: 100 });
  const stripped = withoutCustomer(order);
  assert.equal(stripped.customer_name, "");
  assert.equal(stripped.customer_email, "");
  assert.equal(stripped.total_cents, 100);
});
