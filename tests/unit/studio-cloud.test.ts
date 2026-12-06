/**
 * M2.2 — nuvem do Editor PRO: entrada das ações, travas no servidor, rótulos, versões e a
 * fila de sincronização (offline, conflito, caixa de saída) contra a nuvem em memória.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { serializeStudioDocument } from "../../src/lib/studio/document/migrate.ts";
import { parseStudioDocument } from "../../src/lib/studio/document/schema.ts";
import type { StudioDocument } from "../../src/lib/studio/document/types.ts";
import { classifyDbError, parseCloudSave, parseCloudVersion, reactionTo } from "../../src/lib/studio/cloud/schema.ts";
import { checkCloudLocks } from "../../src/lib/studio/cloud/service.ts";
import { cloudLabel } from "../../src/lib/studio/cloud/status.ts";
import { CloudSync, isPending, lineageAfterSync, localWrite, retryDelay, type CloudLink, type OutboxEntry, type SyncRow, type SyncStatus, type SyncStore, type TabLineage } from "../../src/lib/studio/cloud/sync.ts";
import { canArchiveCloud, canWriteCloud, type CloudProject, type CloudSession } from "../../src/lib/studio/cloud/types.ts";
import { mergeVersions, type VersionMeta } from "../../src/lib/studio/workspace/versions.ts";
import { createMemoryCloud } from "../support/memory-cloud.ts";

const ORG = "0d000000-0000-4000-8000-0000000000aa";
const OTHER_ORG = "0d000000-0000-4000-8000-0000000000bb";
const USER = "0d000000-0000-4000-8000-000000000001";
const P1 = "5d000000-0000-4000-8000-000000000001";
const V1 = "7d000000-0000-4000-8000-000000000001";

function doc(title = "Oi", extra: Partial<StudioDocument> = {}): StudioDocument {
  return parseStudioDocument({
    schema: 2,
    kind: "image",
    width: 1080,
    height: 1080,
    pages: [
      {
        id: "p1",
        nodes: [
          { id: "logo", type: "rect", x: 10, y: 10, width: 100, height: 40, fill: "#FFFFFF", locked: "brand" },
          { id: "titulo", type: "text", text: title, font: "body", size: 40, color: "#FFFFFF", x: 100, y: 200 },
        ],
      },
    ],
    ...extra,
  });
}
const text = (value: StudioDocument) => serializeStudioDocument(value);

// ---- entrada das ações -------------------------------------------------------------------------

test("nuvem: entrada da gravação é revalidada (uuid, nome, base, documento canônico, tamanho)", () => {
  const ok = parseCloudSave({ id: P1.toUpperCase(), organizationId: ORG, name: "  Post   de  junho ", document: JSON.stringify(doc(), null, 2), guides: [{ id: "g", axis: "x", position: 10 }, { id: 5 }], baseVersion: 0 });
  assert.equal(ok.id, P1, "uuid normalizado em minúsculas");
  assert.equal(ok.name, "Post de junho");
  assert.equal(ok.canonical, text(doc()), "documento volta no texto canônico");
  assert.equal(ok.guides.length, 1, "guia inválida descartada");
  assert.throws(() => parseCloudSave({ ...ok, document: text(doc()), baseVersion: -1 }), /base/);
  assert.throws(() => parseCloudSave({ ...ok, document: text(doc()), baseVersion: 1.5 }), /base/);
  assert.throws(() => parseCloudSave({ ...ok, document: text(doc()), id: "x" }), /Projeto inválido/);
  assert.throws(() => parseCloudSave({ ...ok, document: text(doc()), name: "   " }), /vazio/);
  assert.throws(() => parseCloudSave({ ...ok, document: "{", baseVersion: 0 }), /JSON/);
  assert.throws(() => parseCloudSave({ ...ok, document: JSON.stringify({ schema: 9 }) }), /não suportada/);
  assert.throws(() => parseCloudSave({ ...ok, document: "x".repeat(600_000) }), /256 KB/);
  assert.throws(() => parseCloudSave({ ...ok, document: text(doc()), guides: Array.from({ length: 201 }, () => ({})) }), /Guias/);
  // Documento v1 é migrado (mesma porta de entrada do editor).
  assert.throws(() => parseCloudVersion({ id: V1, projectId: P1, kind: "inventada", label: "x", document: text(doc()) }), /Tipo/);
  assert.equal(parseCloudVersion({ id: V1, projectId: P1, kind: "conflito", label: "Da nuvem", document: text(doc()) }).kind, "conflito");
});

test("nuvem: erros do banco viram códigos e cada código tem reação", () => {
  assert.equal(classifyDbError({ message: "studio_version_conflict", code: "P0001" }), "conflito");
  assert.equal(classifyDbError({ message: "studio_project_archived" }), "arquivado");
  assert.equal(classifyDbError({ message: "studio_rate_limited" }), "taxa");
  assert.equal(classifyDbError({ message: "studio_limit_reached" }), "limite");
  assert.equal(classifyDbError({ message: "forbidden", code: "42501" }), "sem_permissao");
  assert.equal(classifyDbError({ message: "new row violates check constraint", code: "23514" }), "invalido");
  assert.equal(classifyDbError(new Error("fetch failed")), "erro");
  assert.equal(classifyDbError({ message: "Could not find the table 'public.studio_projects' in the schema cache", code: "PGRST205" }), "nao_configurado");
  assert.equal(classifyDbError({ message: "Could not find the function public.studio_save_project", code: "PGRST202" }), "nao_configurado");
  assert.equal(reactionTo("conflito"), "conflito");
  for (const code of ["erro", "taxa", "limite"] as const) assert.equal(reactionTo(code), "tentar_de_novo");
  for (const code of ["sem_permissao", "arquivado", "outro_workspace", "invalido", "travas", "sem_sessao", "nao_encontrado", "nao_configurado"] as const) assert.equal(reactionTo(code), "parar");
  assert.equal(canWriteCloud("analyst"), true);
  assert.equal(canWriteCloud("viewer"), false);
  assert.equal(canArchiveCloud("analyst", false), false);
  assert.equal(canArchiveCloud("analyst", true), true);
  assert.equal(canArchiveCloud("admin", false), true);
});

test("nuvem: travas da marca conferidas contra o que está na nuvem", () => {
  const before = doc();
  const movedTitle = doc("Novo título");
  const brandHidden = parseStudioDocument({ ...before, pages: [{ ...before.pages[0], nodes: before.pages[0].nodes.map((node) => (node.id === "logo" ? { ...node, hidden: true } : node)) }] });
  assert.equal(checkCloudLocks(before, movedTitle, "analyst").ok, true, "camada livre muda");
  const refused = checkCloudLocks(before, brandHidden, "analyst");
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.code, "travas");
  assert.equal(checkCloudLocks(before, brandHidden, "admin").ok, true, "owner/admin mexe na marca");
  assert.equal(checkCloudLocks(null, brandHidden, "analyst").ok, true, "projeto novo a partir de template é livre");
});

test("nuvem: rótulos do indicador e junção de versões local + nuvem", () => {
  assert.match(cloudLabel({ state: "sincronizado", at: Date.UTC(2026, 11, 6, 15, 4), version: 3, rev: 1 }).text, /^Salvo na nuvem · \d\d:\d\d$/);
  const offline = cloudLabel({ state: "offline", retryAt: 10_000, attempt: 2, message: "Sem conexão." }, 5_000);
  assert.equal(offline.tone, "alerta");
  assert.match(offline.detail, /Nova tentativa em 5 s/);
  assert.equal(cloudLabel({ state: "conflito", remote: {} as CloudProject }).tone, "erro");
  assert.equal(cloudLabel(null).tone, "andamento");

  const v = (uid: string, savedAt: number, local: boolean, cloud: boolean): VersionMeta => ({ uid, savedAt, kind: "manual", label: uid, bytes: 1, local, cloud });
  const merged = mergeVersions([v("a", 3, true, false), v("b", 2, true, false)], [v("b", 2, false, true), v("c", 5, false, true)]);
  assert.deepEqual(merged.map((item) => [item.uid, item.local, item.cloud]), [["c", false, true], ["a", true, false], ["b", true, true]]);
});

// ---- fila de sincronização -------------------------------------------------------------------

class MemoryStore implements SyncStore {
  rows = new Map<string, SyncRow>();
  outbox = new Map<string, OutboxEntry>();
  /** Simula o autosave (mesma regra do IndexedDB): grava o documento, sobe o rev e aplica a linhagem da aba. */
  write(id: string, value: StudioDocument, name = "Projeto", tab: TabLineage | null = null): number {
    return this.writeTab(id, value, tab, name).rev;
  }
  writeTab(id: string, value: StudioDocument, tab: TabLineage | null, name = "Projeto"): { rev: number; tab: TabLineage } {
    const row = this.rows.get(id);
    const next = localWrite(row ? { rev: row.rev, cloud: row.cloud } : undefined, tab);
    this.rows.set(id, { id, name, doc: text(value), guides: [], rev: next.rev, cloud: next.cloud, cloudStopped: row?.cloudStopped });
    return { rev: next.rev, tab: next.tab };
  }
  async loadForSync(id: string) {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }
  async setLink(id: string, link: CloudLink) {
    const row = this.rows.get(id);
    if (row) row.cloud = link;
  }
  async setStopped(id: string, reason: string | null) {
    const row = this.rows.get(id);
    if (row) row.cloudStopped = reason ?? undefined;
  }
  async listPending(organizationId: string) {
    return [...this.rows.values()].filter((row) => row.cloud?.organizationId === organizationId && !row.cloudStopped && isPending(row)).map((row) => row.id);
  }
  async outboxFor(projectId: string) {
    return [...this.outbox.values()].filter((entry) => entry.projectId === projectId);
  }
  async removeOutbox(uid: string) {
    this.outbox.delete(uid);
  }
}

function harness(options: { role?: CloudSession["role"]; online?: () => boolean; api?: ReturnType<typeof createMemoryCloud>; store?: MemoryStore } = {}) {
  const session: CloudSession = { organizationId: ORG, userId: USER, role: options.role ?? "analyst" };
  const api = options.api ?? createMemoryCloud(session);
  const store = options.store ?? new MemoryStore();
  const statuses: SyncStatus[] = [];
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  let now = 1_000_000;
  const remoteNewer: CloudProject[] = [];
  const sync = new CloudSync({
    api,
    store,
    organizationId: ORG,
    canWrite: canWriteCloud(session.role),
    now: () => now,
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
    isOnline: options.online ?? (() => true),
    onStatus: (_id, status) => statuses.push(status),
    onRemoteNewer: (_id, project) => remoteNewer.push(project),
  });
  const fire = async () => {
    const live = timers.filter((timer) => !timer.cleared);
    timers.length = 0;
    for (const timer of live) timer.fn();
    await settle();
  };
  const settle = async () => {
    for (let i = 0; i < 30; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  return { api, store, sync, statuses, timers, fire, settle, remoteNewer, last: () => statuses.at(-1), advance: (ms: number) => (now += ms) };
}

test("fila: autosave junta rajadas, cria na nuvem (base 0) e depois grava sobre a versão", async () => {
  const h = harness();
  h.store.write(P1, doc("a"));
  h.sync.request(P1);
  h.store.write(P1, doc("b"));
  h.sync.request(P1);
  assert.equal(h.last()?.state, "pendente");
  assert.equal(h.timers.filter((timer) => !timer.cleared).length, 1, "um envio agendado para a rajada");
  await h.fire();
  assert.equal(h.api.calls.filter((call) => call === "save").length, 1);
  assert.deepEqual(h.last(), { state: "sincronizado", at: 1_000_000, version: 1, rev: 2 });
  assert.equal(h.api.rows.get(P1)?.document, text(doc("b")));
  assert.equal(h.store.rows.get(P1)?.cloud?.syncedRev, 2);

  h.store.write(P1, doc("c"));
  h.sync.request(P1, true);
  await h.settle();
  assert.equal(h.api.rows.get(P1)?.version, 2);
  assert.equal(h.last()?.state, "sincronizado");
  // Nada pendente: não reenvia.
  await h.sync.flush(P1);
  assert.equal(h.api.calls.filter((call) => call === "save").length, 2);
});

test("fila: sem rede fica na fila com espera crescente e sobe quando a conexão volta", async () => {
  const h = harness();
  h.store.write(P1, doc("a"));
  h.api.offline = true;
  h.sync.request(P1, true);
  await h.settle();
  const first = h.last();
  assert.equal(first?.state, "offline");
  assert.equal(first?.state === "offline" && first.attempt, 1);
  assert.equal(h.timers.at(-1)?.ms, retryDelay(1));
  await h.fire();
  assert.equal(h.timers.at(-1)?.ms, retryDelay(2), "segunda espera dobra");
  assert.equal(retryDelay(10), 60_000, "teto de 60 s");
  h.api.offline = false;
  await h.fire();
  assert.equal(h.last()?.state, "sincronizado");
  assert.equal(h.api.rows.get(P1)?.version, 1);
});

test("fila: navegador offline não tenta; resumeAll envia os pendentes do workspace", async () => {
  let online = false;
  const h = harness({ online: () => online });
  h.store.write(P1, doc("a"));
  h.sync.request(P1, true);
  await h.settle();
  assert.equal(h.last()?.state, "offline");
  assert.equal(h.api.calls.length, 0, "nenhuma chamada sem rede");
  online = true;
  await h.sync.request(P1, true);
  await h.settle();
  assert.equal(h.last()?.state, "sincronizado");
  // Outro projeto ligado ao workspace, editado offline e com a página recarregada.
  const P2 = "5d000000-0000-4000-8000-000000000002";
  h.store.write(P2, doc("x"));
  await h.sync.flush(P2);
  h.store.write(P2, doc("y"));
  await h.sync.resumeAll();
  assert.equal(h.api.rows.get(P2)?.document, text(doc("y")));
});

test("fila: conflito com outra aba mostra a remota; 'manter a minha' guarda a remota como versão e regrava", async () => {
  const h = harness();
  h.store.write(P1, doc("minha 1"));
  await h.sync.flush(P1);
  h.api.remoteEdit(P1, { document: text(doc("da outra aba")) }, false);
  h.store.write(P1, doc("minha 2"));
  await h.sync.flush(P1);
  const status = h.last();
  assert.equal(status?.state, "conflito");
  assert.equal(status?.state === "conflito" && status.remote.version, 2);
  // Enquanto o conflito está aberto, novas gravações não disparam envio.
  h.store.write(P1, doc("minha 3"));
  h.sync.request(P1, true);
  await h.settle();
  assert.equal(h.api.rows.get(P1)?.version, 2);

  await h.sync.keepMine(P1, (status as { remote: CloudProject }).remote, V1, "Da nuvem v2");
  assert.equal(h.api.rows.get(P1)?.document, text(doc("minha 3")));
  assert.equal(h.api.rows.get(P1)?.version, 3);
  assert.equal(h.api.versions.get(V1)?.document, text(doc("da outra aba")), "a remota ficou guardada como versão de conflito");
  assert.equal(h.api.versions.get(V1)?.kind, "conflito");
  assert.equal(h.last()?.state, "sincronizado");
});

test("fila: 'usar a da nuvem' adota a versão remota sem reenviar", async () => {
  const h = harness();
  h.store.write(P1, doc("minha"));
  await h.sync.flush(P1);
  const remote = h.api.remoteEdit(P1, { document: text(doc("remota")) });
  h.store.write(P1, doc("minha 2"));
  await h.sync.flush(P1);
  assert.equal(h.last()?.state, "conflito");
  const rev = h.store.write(P1, doc("remota"));
  await h.sync.adoptRemote(P1, remote, rev);
  await h.settle();
  assert.equal(h.api.calls.filter((call) => call === "save").length, 2, "nenhum envio novo: o documento já é o da nuvem");
  assert.deepEqual(h.last(), { state: "sincronizado", at: 1_000_000, version: 2, rev });
});

test("fila: ao voltar para a aba, versão nova da nuvem chega ao editor só se não há pendência", async () => {
  const h = harness();
  h.store.write(P1, doc("a"));
  await h.sync.flush(P1);
  await h.sync.checkRemote(P1);
  assert.equal(h.remoteNewer.length, 0, "mesma versão: nada a aplicar");
  h.api.remoteEdit(P1, { document: text(doc("de outro membro")) });
  await h.sync.checkRemote(P1);
  assert.equal(h.remoteNewer.length, 1);
  assert.equal(h.remoteNewer[0].version, 2);
  // Com edição local pendente, não aplica: envia e o conflito aparece.
  h.api.remoteEdit(P1, { document: text(doc("de novo")) });
  h.store.write(P1, doc("local"));
  await h.sync.checkRemote(P1);
  assert.equal(h.remoteNewer.length, 1);
  assert.equal(h.last()?.state, "conflito");
});

test("fila: versões da caixa de saída sobem depois do projeto, com o mesmo uid, uma vez só", async () => {
  const h = harness();
  h.store.write(P1, doc("a"));
  h.store.outbox.set(V1, { uid: V1, projectId: P1, kind: "manual", label: "Aprovada", doc: text(doc("a")), createdAt: 1 });
  await h.sync.flush(P1);
  assert.equal(h.api.versions.get(V1)?.label, "Aprovada");
  assert.equal(h.store.outbox.size, 0);
  assert.deepEqual(h.api.calls.slice(0, 2), ["save", "saveVersion"], "projeto antes da versão");
  // Reenvio (ex.: a resposta se perdeu) é idempotente na nuvem.
  assert.deepEqual(await h.api.saveVersion({ id: V1, projectId: P1, kind: "manual", label: "Outra", document: text(doc("a")) }), { ok: true });
  assert.equal(h.api.versions.size, 1);
});

test("fila: viewer fica só no navegador; projeto de outro workspace não sobe; arquivado para e explica", async () => {
  const viewer = harness({ role: "viewer" });
  viewer.store.write(P1, doc());
  viewer.sync.request(P1, true);
  await viewer.settle();
  assert.equal(viewer.last()?.state, "local");
  assert.equal(viewer.api.calls.length, 0);

  const h = harness();
  h.store.write(P1, doc());
  await h.store.setLink(P1, { organizationId: OTHER_ORG, version: 4, syncedRev: 0, syncedAt: 0 });
  await h.sync.flush(P1);
  assert.equal(h.last()?.state, "local");
  assert.equal(h.api.calls.length, 0);

  const g = harness();
  g.store.write(P1, doc());
  await g.sync.flush(P1);
  await g.api.archive(P1);
  g.store.write(P1, doc("depois"));
  await g.sync.flush(P1);
  const stopped = g.last();
  assert.equal(stopped?.state, "parado");
  assert.match(stopped?.state === "parado" ? stopped.message : "", /arquivado/);
  assert.ok(g.store.rows.get(P1)?.cloudStopped, "parada fica gravada (não insiste a cada autosave)");
  g.sync.request(P1, true);
  await g.settle();
  assert.equal(g.api.calls.filter((call) => call === "save").length, 2, "nenhuma tentativa nova sozinha");
});

test("fila: gravação local durante o envio dispara outro envio no fim", async () => {
  const h = harness();
  h.store.write(P1, doc("a"));
  const sending = h.sync.flush(P1);
  h.store.write(P1, doc("b"));
  await sending;
  await h.settle();
  assert.equal(h.api.rows.get(P1)?.document, text(doc("b")));
  assert.equal(h.api.rows.get(P1)?.version, 2);
  assert.equal(h.last()?.state, "sincronizado");
});

// ---- correções da revisão independente --------------------------------------------------------

test("linhagem da aba: gravação sem outra aba no meio mantém o vínculo; com outra aba, volta para a base desta", () => {
  const link: CloudLink = { organizationId: ORG, version: 2, syncedRev: 4, syncedAt: 0 };
  const same = localWrite({ rev: 4, cloud: link }, { from: 3, rev: 4, cloudVersion: 2 });
  assert.deepEqual(same, { rev: 5, cloud: link, tab: { from: 3, rev: 5, cloudVersion: 2 } });
  const other = localWrite({ rev: 6, cloud: { ...link, version: 3, syncedRev: 6 } }, { from: 3, rev: 4, cloudVersion: 2 });
  assert.deepEqual(other.cloud, { ...link, version: 2, syncedRev: -1 }, "base volta para a v2 que esta aba conhecia; fica pendente");
  assert.deepEqual(other.tab, { from: 7, rev: 7, cloudVersion: 2 });
  const fresh = localWrite(undefined, null);
  assert.deepEqual(fresh, { rev: 1, cloud: undefined, tab: { from: 1, rev: 1, cloudVersion: null } });
  const tab: TabLineage = { from: 5, rev: 7, cloudVersion: 2 };
  assert.equal(lineageAfterSync(tab, 6, 4).cloudVersion, 4, "rev desta aba confirmado: base avança");
  assert.equal(lineageAfterSync(tab, 4, 4).cloudVersion, 2, "rev de antes (ou de outra aba) não mexe");
});

test("duas abas no mesmo navegador: a segunda gravação vira conflito, não sobrescreve (revisão #1)", async () => {
  const api = createMemoryCloud({ organizationId: ORG, userId: USER, role: "analyst" });
  const store = new MemoryStore();
  const A = harness({ api, store });
  const B = harness({ api, store });
  let a = store.writeTab(P1, doc("base"), null);
  await A.sync.flush(P1);
  a = { ...a, tab: lineageAfterSync(a.tab, a.rev, 1) };
  let b = { rev: a.rev, tab: { from: a.rev, rev: a.rev, cloudVersion: 1 } as TabLineage }; // B abriu o mesmo projeto
  a = store.writeTab(P1, doc("edição da aba A"), a.tab);
  await A.sync.flush(P1);
  assert.equal(api.rows.get(P1)?.version, 2);
  b = store.writeTab(P1, doc("edição da aba B"), b.tab);
  await B.sync.flush(P1);
  assert.equal(api.rows.get(P1)?.version, 2, "a nuvem não aceitou a gravação de B por cima");
  assert.equal(api.rows.get(P1)?.document, text(doc("edição da aba A")));
  const status = B.last();
  assert.equal(status?.state, "conflito");
  assert.equal(status?.state === "conflito" && status.remote.document, text(doc("edição da aba A")), "B vê a de A para escolher");
  void b;
});

test("conflito de um projeto deixado de lado reaparece ao voltar a ele (revisão #2)", async () => {
  const h = harness();
  h.store.write(P1, doc("1"));
  await h.sync.flush(P1);
  h.api.remoteEdit(P1, { document: text(doc("remota")) });
  h.store.write(P1, doc("2"));
  const sending = h.sync.flush(P1);
  h.sync.forget(P1); // trocou de projeto durante o envio
  await sending;
  assert.equal(h.sync.status(P1)?.state, "conflito");
  const before = h.statuses.length;
  h.sync.request(P1, true); // reabriu e editou
  await h.settle();
  assert.equal(h.statuses.slice(before)[0]?.state, "conflito", "o conflito é mostrado de novo, não fica invisível");
});

test("parada passageira não fica gravada; arquivado fica (revisão #3)", async () => {
  const h = harness();
  h.store.write(P1, doc());
  const realSave = h.api.save;
  h.api.save = async () => ({ ok: false, code: "nao_configurado", message: "A nuvem do Studio ainda não está ativa." });
  await h.sync.flush(P1);
  assert.equal(h.last()?.state, "parado");
  assert.equal(h.store.rows.get(P1)?.cloudStopped, undefined, "migration ausente não grava pausa permanente");
  h.api.save = realSave;
  await h.sync.retry(P1);
  assert.equal(h.last()?.state, "sincronizado");
  await h.api.archive(P1);
  h.store.write(P1, doc("x"));
  await h.sync.flush(P1);
  assert.ok(h.store.rows.get(P1)?.cloudStopped, "arquivado continua gravado");
});

test("'manter a minha' recusada pela marca volta ao conflito com o motivo (revisão #4)", async () => {
  const h = harness();
  h.store.write(P1, doc("1"));
  await h.sync.flush(P1);
  const base = doc("1");
  const brandChanged = parseStudioDocument({ ...base, pages: [{ ...base.pages[0], nodes: base.pages[0].nodes.map((node) => (node.id === "logo" ? { ...node, x: 500 } : node)) }] });
  const remote = h.api.remoteEdit(P1, { document: text(brandChanged) }); // admin mudou a marca
  h.store.write(P1, doc("minha"));
  await h.sync.flush(P1);
  assert.equal(h.last()?.state, "conflito");
  await assert.rejects(h.sync.keepMine(P1, remote, V1, "Da nuvem"), /marca[\s\S]*Usar a da nuvem/);
  assert.equal(h.last()?.state, "conflito", "painel volta, com outras saídas");
  assert.equal(h.api.rows.get(P1)?.document, text(brandChanged), "a marca do admin ficou");
  const rev = h.store.write(P1, brandChanged);
  await h.sync.adoptRemote(P1, remote, rev);
  assert.equal(h.last()?.state, "sincronizado");
});
