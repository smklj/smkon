/**
 * Projetos do editor no navegador: autosave e histórico de versões em IndexedDB (M2), e a
 * fila da nuvem (M2.2): cada projeto guarda `rev` (sobe a cada gravação local) e o vínculo
 * com a nuvem; as versões ganham `uid` (o mesmo na nuvem) e as que ainda não subiram ficam
 * na caixa de saída (`outbox`). Só roda no navegador (o editor entra por dynamic(ssr:false)).
 *
 * O documento é guardado no texto canônico (serializeStudioDocument) e validado de novo ao
 * abrir: um registro corrompido ou de outra versão não derruba o editor, só é recusado com motivo.
 */
import { localWrite, type CloudLink, type OutboxEntry, type SyncRow, type SyncStore, type TabLineage } from "../cloud/sync.ts";
import { parseStudioJson, serializeStudioDocument } from "../document/migrate.ts";
import type { StudioDocument } from "../document/types.ts";
import { sanitizeGuides, type Guide } from "./rulers.ts";
import { versionsToPrune, type VersionKind, type VersionMeta } from "./versions.ts";

const DB_NAME = "smkon-studio";
/** 1 = M2; 2 = M2.2 (uid nas versões, caixa de saída da nuvem). */
const DB_VERSION = 2;

export type ProjectSummary = {
  id: string;
  name: string;
  width: number;
  height: number;
  updatedAt: number;
  createdAt: number;
  /** Versão da nuvem a que este projeto está ligado (sem = só neste navegador). */
  cloudVersion: number | null;
  /** Há alteração local que ainda não subiu. */
  cloudPending: boolean;
  /** Versões na caixa de saída (ainda não subiram). */
  pendingVersions: number;
  cloudOrganizationId: string | null;
};
export type StoredProject = ProjectSummary & { doc: StudioDocument; guides: Guide[]; rev: number };

type ProjectRow = Omit<ProjectSummary, "cloudVersion" | "cloudPending" | "cloudOrganizationId" | "pendingVersions"> & {
  doc: string;
  guides: Guide[];
  rev?: number;
  cloud?: CloudLink;
  cloudStopped?: string;
};
type VersionRow = { id?: number; uid: string; projectId: string; savedAt: number; kind: VersionKind; label: string; bytes: number; doc: string };

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Falha no IndexedDB."));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Transação do IndexedDB abortada."));
    tx.onerror = () => reject(tx.error ?? new Error("Falha no IndexedDB."));
  });
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Este navegador não oferece IndexedDB (janela privada?)."));
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction!;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      const versions = db.objectStoreNames.contains("versions")
        ? tx.objectStore("versions")
        : db.createObjectStore("versions", { keyPath: "id", autoIncrement: true });
      if (!versions.indexNames.contains("projectId")) versions.createIndex("projectId", "projectId");
      if (!versions.indexNames.contains("uid")) versions.createIndex("uid", "uid", { unique: true });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "uid" }).createIndex("projectId", "projectId");
      if (event.oldVersion > 0 && event.oldVersion < 2) {
        // Versões do M2 não tinham uid: cada uma ganha o seu (fica só neste navegador até subir).
        versions.openCursor().onsuccess = (cursorEvent) => {
          const cursor = (cursorEvent.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (!cursor) return;
          const value = cursor.value as VersionRow;
          if (!value.uid) cursor.update({ ...value, uid: crypto.randomUUID() });
          cursor.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Outra aba abriu uma versão mais nova do banco local: fecha esta conexão para não travá-la.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error("Não foi possível abrir o IndexedDB."));
    req.onblocked = () => reject(new Error("O banco local do Studio está bloqueado por outra aba (feche-a e tente de novo)."));
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

function summary(row: ProjectRow, pendingVersions = 0): ProjectSummary {
  const rev = row.rev ?? 0;
  return {
    id: row.id,
    name: row.name,
    width: row.width,
    height: row.height,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    cloudVersion: row.cloud?.version ?? null,
    cloudPending: !row.cloud || row.cloud.syncedRev !== rev,
    cloudOrganizationId: row.cloud?.organizationId ?? null,
    pendingVersions,
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await open();
  const tx = db.transaction(["projects", "outbox"]);
  const [rows, outbox] = await Promise.all([
    request(tx.objectStore("projects").getAll() as IDBRequest<ProjectRow[]>),
    request(tx.objectStore("outbox").getAll() as IDBRequest<OutboxEntry[]>),
  ]);
  const pending = new Map<string, number>();
  for (const entry of outbox) pending.set(entry.projectId, (pending.get(entry.projectId) ?? 0) + 1);
  return rows.map((row) => summary(row, pending.get(row.id) ?? 0)).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProject(id: string): Promise<StoredProject | null> {
  const db = await open();
  const row = await request(db.transaction("projects").objectStore("projects").get(id) as IDBRequest<ProjectRow | undefined>);
  if (!row) return null;
  return { ...summary(row), doc: parseStudioJson(row.doc), guides: sanitizeGuides(row.guides), rev: row.rev ?? 0 };
}

/**
 * Grava o estado atual (autosave) e sobe o `rev`.
 * - `tab`: linhagem do documento desta aba (ver `localWrite`): se outra aba gravou no meio,
 *   o vínculo passa a apontar para a versão da nuvem que esta aba conhecia (conflito em vez
 *   de sobrescrever).
 * - `link`: grava o vínculo junto, na mesma transação, já sincronizado (projeto baixado da
 *   nuvem ou versão dela adotada).
 */
export async function saveProject(
  project: { id: string; name: string; doc: StudioDocument; guides: Guide[]; createdAt?: number },
  options: { tab?: TabLineage | null; link?: Omit<CloudLink, "syncedRev"> } = {},
): Promise<{ bytes: number; updatedAt: number; rev: number; tab: TabLineage }> {
  const db = await open();
  const text = serializeStudioDocument(project.doc);
  const now = Date.now();
  const tx = db.transaction("projects", "readwrite");
  const store = tx.objectStore("projects");
  const existing = await request(store.get(project.id) as IDBRequest<ProjectRow | undefined>);
  const write = localWrite(existing ? { rev: existing.rev ?? 0, cloud: existing.cloud } : undefined, options.tab ?? null);
  const rev = write.rev;
  const cloud = options.link ? { ...options.link, syncedRev: rev } : write.cloud;
  const tab: TabLineage = options.link ? { from: rev, rev, cloudVersion: options.link.version } : write.tab;
  const row: ProjectRow = {
    id: project.id,
    name: project.name.slice(0, 80) || "Sem título",
    width: project.doc.width,
    height: project.doc.height,
    createdAt: existing?.createdAt ?? project.createdAt ?? now,
    updatedAt: now,
    doc: text,
    guides: sanitizeGuides(project.guides),
    rev,
    cloud,
    cloudStopped: options.link ? undefined : existing?.cloudStopped,
  };
  store.put(row);
  await done(tx);
  return { bytes: new Blob([text]).size, updatedAt: now, rev, tab };
}

export async function deleteProject(id: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(["projects", "versions", "outbox"], "readwrite");
  tx.objectStore("projects").delete(id);
  const versionKeys = await request(tx.objectStore("versions").index("projectId").getAllKeys(id));
  for (const key of versionKeys) tx.objectStore("versions").delete(key);
  const outboxKeys = await request(tx.objectStore("outbox").index("projectId").getAllKeys(id));
  for (const key of outboxKeys) tx.objectStore("outbox").delete(key);
  await done(tx);
}

export async function listVersions(projectId: string): Promise<VersionMeta[]> {
  const db = await open();
  const rows = await request(db.transaction("versions").objectStore("versions").index("projectId").getAll(projectId) as IDBRequest<VersionRow[]>);
  return rows
    .map(({ uid, savedAt, kind, label, bytes }) => ({ uid, savedAt, kind, label, bytes, local: true, cloud: false }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Grava uma versão neste navegador. Com `enqueue`, ela também entra na caixa de saída para
 * subir para a nuvem com o mesmo uid.
 */
export async function saveVersion(projectId: string, doc: StudioDocument, kind: VersionKind, label: string, options: { uid?: string; enqueue?: boolean } = {}): Promise<VersionMeta> {
  const db = await open();
  const text = serializeStudioDocument(doc);
  const row: VersionRow = { uid: options.uid ?? crypto.randomUUID(), projectId, savedAt: Date.now(), kind, label: label.slice(0, 80) || "Versão", bytes: new Blob([text]).size, doc: text };
  const tx = db.transaction(["versions", "outbox"], "readwrite");
  const store = tx.objectStore("versions");
  store.add(row);
  if (options.enqueue) {
    const entry: OutboxEntry = { uid: row.uid, projectId, kind, label: row.label, doc: text, createdAt: row.savedAt };
    tx.objectStore("outbox").put(entry);
  }
  const all = await request(store.index("projectId").getAll(projectId) as IDBRequest<VersionRow[]>);
  const drop = new Set(versionsToPrune([...all.filter((item) => item.uid !== row.uid), row]));
  for (const item of all) if (drop.has(item.uid) && item.id !== undefined) store.delete(item.id);
  await done(tx);
  return { uid: row.uid, savedAt: row.savedAt, kind, label: row.label, bytes: row.bytes, local: true, cloud: false };
}

export async function loadVersion(uid: string): Promise<StudioDocument | null> {
  const db = await open();
  const row = await request(db.transaction("versions").objectStore("versions").index("uid").get(uid) as IDBRequest<VersionRow | undefined>);
  return row ? parseStudioJson(row.doc) : null;
}

/** Espaço usado/disponível na origem (quando o navegador informa). */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  const { usage, quota } = await navigator.storage.estimate();
  return usage !== undefined && quota !== undefined ? { usage, quota } : null;
}

async function updateRow(id: string, change: (row: ProjectRow) => void): Promise<void> {
  const db = await open();
  const tx = db.transaction("projects", "readwrite");
  const store = tx.objectStore("projects");
  const row = await request(store.get(id) as IDBRequest<ProjectRow | undefined>);
  if (row) {
    change(row);
    store.put(row);
  }
  await done(tx);
}

/** A fila da nuvem (src/lib/studio/cloud/sync.ts) lendo e escrevendo neste IndexedDB. */
export const syncStore: SyncStore = {
  async loadForSync(id: string): Promise<SyncRow | null> {
    const db = await open();
    const row = await request(db.transaction("projects").objectStore("projects").get(id) as IDBRequest<ProjectRow | undefined>);
    if (!row) return null;
    return { id: row.id, name: row.name, doc: row.doc, guides: row.guides, rev: row.rev ?? 0, cloud: row.cloud, cloudStopped: row.cloudStopped };
  },
  async setLink(id: string, link: CloudLink): Promise<void> {
    await updateRow(id, (row) => {
      row.cloud = link;
    });
  },
  async setStopped(id: string, reason: string | null): Promise<void> {
    await updateRow(id, (row) => {
      if (reason) row.cloudStopped = reason;
      else delete row.cloudStopped;
    });
  },
  async listPending(organizationId: string): Promise<string[]> {
    const db = await open();
    const rows = await request(db.transaction("projects").objectStore("projects").getAll() as IDBRequest<ProjectRow[]>);
    // Só os que já estão ligados a este workspace: projeto nunca enviado só sobe quando aberto.
    return rows.filter((row) => row.cloud?.organizationId === organizationId && !row.cloudStopped && row.cloud.syncedRev !== (row.rev ?? 0)).map((row) => row.id);
  },
  async outboxFor(projectId: string): Promise<OutboxEntry[]> {
    const db = await open();
    return request(db.transaction("outbox").objectStore("outbox").index("projectId").getAll(projectId) as IDBRequest<OutboxEntry[]>);
  },
  async removeOutbox(uid: string): Promise<void> {
    const db = await open();
    const tx = db.transaction("outbox", "readwrite");
    tx.objectStore("outbox").delete(uid);
    await done(tx);
  },
};

/** Versões ainda na caixa de saída (para o painel marcar "aguardando envio"). */
export async function pendingVersionUids(projectId: string): Promise<Set<string>> {
  return new Set((await syncStore.outboxFor(projectId)).map((entry) => entry.uid));
}
