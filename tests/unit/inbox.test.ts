import { test } from "node:test";
import assert from "node:assert/strict";
import { countRuns, loadInbox, mapContent, toSection, type SupabaseClient } from "../../src/lib/inbox/repository.ts";
import {
  evidenceKindLabel,
  externalActionLabel,
  summarizeInbox,
  type Inbox,
} from "../../src/lib/inbox/types.ts";

const ORG = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("rascunho de agente e rascunho editado depois de aprovado são marcados", () => {
  const fromAgent = mapContent({ id: "c1", title: "Gancho", product: null, version: 3, updated_at: "2026-11-28T12:00:00Z", agent_run_id: "r1", approved_version: null });
  assert.equal(fromAgent.fromAgent, true);
  assert.equal(fromAgent.agentRunId, "r1");
  assert.equal(fromAgent.reapproval, false);
  const edited = mapContent({ id: "c2", title: "Legenda", product: "Curso", version: 4, updated_at: "2026-11-28T12:00:00Z", agent_run_id: null, approved_version: 3 });
  assert.equal(edited.fromAgent, false);
  assert.equal(edited.reapproval, true);
});

test("seção: total do banco, tabela ausente vira indisponível, outro erro sobe", () => {
  assert.deepEqual(toSection({ data: [{ id: "a" }], error: null, count: 12 }, (row) => row.id), { state: "ok", items: ["a"], total: 12 });
  assert.deepEqual(toSection({ data: [{ id: "a" }], error: null, count: null }, (row) => row.id), { state: "ok", items: ["a"], total: 1 });
  assert.deepEqual(toSection({ data: null, error: { code: "42P01" }, count: null }, (row) => row), { state: "unavailable" });
  assert.deepEqual(toSection({ data: null, error: { code: "PGRST205" }, count: null }, (row) => row), { state: "unavailable" });
  assert.throws(() => toSection({ data: null, error: { code: "42501", message: "permission denied" }, count: null }, (row) => row));
});

test("execuções das últimas 24 h por desfecho", () => {
  const rows = ["succeeded", "succeeded", "failed", "killed", "cancelled", "queued", "executing"].map((status) => ({ status }));
  assert.deepEqual(countRuns(rows), { completed: 2, failed: 1, cancelled: 2, active: 2 });
});

test("resumo separa decisões de alertas e conta seções indisponíveis", () => {
  const ok = (total: number) => ({ state: "ok" as const, items: [], total });
  const inbox: Inbox = {
    content: ok(3),
    evidence: ok(2),
    externalActions: { state: "unavailable" },
    publicationFailures: ok(1),
    runFailures: ok(4),
    missionSkips: ok(0),
    runsLastDay: null,
  };
  assert.deepEqual(summarizeInbox(inbox), { decisions: 5, attention: 5, unavailable: 1 });
});

test("rótulos usam o catálogo existente e devolvem o código quando desconhecido", () => {
  assert.equal(evidenceKindLabel("sales_page"), "Página de venda");
  assert.equal(evidenceKindLabel("novo_tipo"), "novo_tipo");
  assert.equal(externalActionLabel("update_photo"), "Trocar foto de perfil");
  assert.equal(externalActionLabel("x"), "x");
});

/** Cliente falso: cada `from(tabela)` devolve um construtor encadeável que resolve com a resposta da tabela. */
function fakeClient(responses: Record<string, { data: unknown; error: unknown; count?: number | null }>) {
  const calls: { table: string; filters: [string, unknown[]][] }[] = [];
  const client = {
    from(table: string) {
      const entry = { table, filters: [] as [string, unknown[]][] };
      calls.push(entry);
      const result = responses[table] ?? { data: [], error: null, count: 0 };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is", "not", "gte", "order", "limit", "in"]) {
        builder[method] = (...args: unknown[]) => {
          entry.filters.push([method, args]);
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => void) => resolve({ count: null, ...result });
      return builder;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

test("loadInbox: filtra pelo workspace, junta nomes e tolera tabela ausente", async () => {
  const { client, calls } = fakeClient({
    content_items: { data: [{ id: "c1", title: "T", product: null, version: 1, updated_at: "2026-11-28T10:00:00Z", agent_run_id: null, approved_version: null }], error: null, count: 1 },
    product_evidence: { data: [{ id: "e1", product_id: "p1", kind: "price", claim: "R$ 97", created_at: "2026-11-28T10:00:00Z" }], error: null, count: 1 },
    products: { data: [{ id: "p1", name: "Curso X" }], error: null },
    external_action_requests: { data: null, error: { code: "42P01" } },
    agent_missions: { data: [], error: null, count: 0 },
  });
  const inbox = await loadInbox(client, ORG, new Date("2026-11-28T12:00:00Z"));

  assert.equal(inbox.content.state, "ok");
  assert.equal(inbox.externalActions.state, "unavailable");
  assert.ok(inbox.evidence.state === "ok" && inbox.evidence.items[0].productName === "Curso X");
  // Toda consulta principal filtra pelo workspace.
  const mainQueries = calls.filter((c) => !c.filters.some(([m]) => m === "in"));
  assert.equal(mainQueries.length, 7);
  for (const call of mainQueries) {
    assert.ok(call.filters.some(([m, args]) => m === "eq" && args[0] === "organization_id" && args[1] === ORG), `${call.table} sem filtro de workspace`);
  }
  // Janela de 24 h nas falhas de agentes.
  const failures = calls.find((c) => c.table === "agent_runs" && c.filters.some(([m, a]) => m === "eq" && a[1] === "failed"));
  assert.ok(failures?.filters.some(([m, a]) => m === "gte" && a[0] === "finished_at" && a[1] === "2026-11-27T12:00:00.000Z"));
});

test("loadInbox: erro de permissão não é escondido", async () => {
  const { client } = fakeClient({ content_items: { data: null, error: { code: "42501", message: "permission denied" } } });
  await assert.rejects(loadInbox(client, ORG));
});
