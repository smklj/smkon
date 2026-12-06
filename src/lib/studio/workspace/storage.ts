/**
 * Projetos do editor no navegador (M2): autosave e histórico de versões em IndexedDB.
 * Só roda no navegador (o editor entra por dynamic(ssr:false)). O documento é guardado
 * no texto canônico (serializeStudioDocument) e validado de novo ao abrir: um registro
 * corrompido ou de outra versão não derruba o editor, só é recusado com motivo.
 */
import { parseStudioJson, serializeStudioDocument } from "../document/migrate.ts";
import type { StudioDocument } from "../document/types.ts";
import { sanitizeGuides, type Guide } from "./rulers.ts";
import { versionsToPrune, type VersionKind, type VersionMeta } from "./versions.ts";

const DB_NAME = "smkon-studio";
const DB_VERSION = 1;

export type ProjectSummary = { id: string; name: string; width: number; height: number; updatedAt: number; createdAt: number };
export type StoredProject = ProjectSummary & { doc: StudioDocument; guides: Guide[] };

type ProjectRow = ProjectSummary & { doc: string; guides: Guide[] };
type VersionRow = { id?: number; projectId: string; savedAt: number; kind: VersionKind; label: string; bytes: number; doc: string };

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
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("versions")) {
        const versions = db.createObjectStore("versions", { keyPath: "id", autoIncrement: true });
        versions.createIndex("projectId", "projectId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Não foi possível abrir o IndexedDB."));
    req.onblocked = () => reject(new Error("O banco local do Studio está bloqueado por outra aba (feche-a e tente de novo)."));
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await open();
  const rows = await request(db.transaction("projects").objectStore("projects").getAll() as IDBRequest<ProjectRow[]>);
  return rows.map(({ id, name, width, height, updatedAt, createdAt }) => ({ id, name, width, height, updatedAt, createdAt })).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProject(id: string): Promise<StoredProject | null> {
  const db = await open();
  const row = await request(db.transaction("projects").objectStore("projects").get(id) as IDBRequest<ProjectRow | undefined>);
  if (!row) return null;
  return { ...row, doc: parseStudioJson(row.doc), guides: sanitizeGuides(row.guides) };
}

/** Grava o estado atual (autosave). Devolve os bytes gravados do documento. */
export async function saveProject(project: { id: string; name: string; doc: StudioDocument; guides: Guide[]; createdAt?: number }): Promise<{ bytes: number; updatedAt: number }> {
  const db = await open();
  const text = serializeStudioDocument(project.doc);
  const now = Date.now();
  const row: ProjectRow = {
    id: project.id,
    name: project.name.slice(0, 80) || "Sem título",
    width: project.doc.width,
    height: project.doc.height,
    createdAt: project.createdAt ?? now,
    updatedAt: now,
    doc: text,
    guides: sanitizeGuides(project.guides),
  };
  const tx = db.transaction("projects", "readwrite");
  const store = tx.objectStore("projects");
  const existing = await request(store.get(project.id) as IDBRequest<ProjectRow | undefined>);
  if (existing) row.createdAt = existing.createdAt;
  store.put(row);
  await done(tx);
  return { bytes: new Blob([text]).size, updatedAt: now };
}

export async function deleteProject(id: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(["projects", "versions"], "readwrite");
  tx.objectStore("projects").delete(id);
  const index = tx.objectStore("versions").index("projectId");
  const keys = await request(index.getAllKeys(id));
  for (const key of keys) tx.objectStore("versions").delete(key);
  await done(tx);
}

export async function listVersions(projectId: string): Promise<VersionMeta[]> {
  const db = await open();
  const rows = await request(db.transaction("versions").objectStore("versions").index("projectId").getAll(projectId) as IDBRequest<VersionRow[]>);
  return rows.map(({ id, savedAt, kind, label, bytes }) => ({ id: id!, savedAt, kind, label, bytes })).sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
}

export async function saveVersion(projectId: string, doc: StudioDocument, kind: VersionKind, label: string): Promise<VersionMeta> {
  const db = await open();
  const text = serializeStudioDocument(doc);
  const row: VersionRow = { projectId, savedAt: Date.now(), kind, label: label.slice(0, 80), bytes: new Blob([text]).size, doc: text };
  const tx = db.transaction("versions", "readwrite");
  const store = tx.objectStore("versions");
  const id = (await request(store.add(row))) as number;
  const all = await request(store.index("projectId").getAll(projectId) as IDBRequest<VersionRow[]>);
  const metas = all.map((item) => ({ id: item.id!, savedAt: item.savedAt, kind: item.kind, label: item.label, bytes: item.bytes }));
  for (const drop of versionsToPrune(metas)) store.delete(drop);
  await done(tx);
  return { id, savedAt: row.savedAt, kind, label: row.label, bytes: row.bytes };
}

export async function loadVersion(id: number): Promise<StudioDocument> {
  const db = await open();
  const row = await request(db.transaction("versions").objectStore("versions").get(id) as IDBRequest<VersionRow | undefined>);
  if (!row) throw new Error("Versão não encontrada (pode ter sido apagada pela limpeza automática).");
  return parseStudioJson(row.doc);
}

/** Espaço usado/disponível na origem (quando o navegador informa). */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  const { usage, quota } = await navigator.storage.estimate();
  return usage !== undefined && quota !== undefined ? { usage, quota } : null;
}
