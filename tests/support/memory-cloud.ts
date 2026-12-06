/**
 * Nuvem do Editor PRO em memória — SÓ PARA TESTES (unitários e harness do navegador).
 * Imita as regras do banco (supabase/migrations/20261206120000_studio_projects.sql):
 * concorrência otimista por versão, versões idempotentes pelo id, limpeza por tipo,
 * papel viewer só lê, arquivado não grava. O documento passa pelo mesmo parseCloudSave
 * do servidor, então documento inválido é recusado igual.
 */
import { checkCloudLocks } from "../../src/lib/studio/cloud/locks.ts";
import { cloudFailure, parseCloudSave, parseCloudVersion } from "../../src/lib/studio/cloud/schema.ts";
import { parseStudioJson } from "../../src/lib/studio/document/migrate.ts";
import { canWriteCloud, type CloudApi, type CloudProject, type CloudResult, type CloudSession, type CloudVersionMeta } from "../../src/lib/studio/cloud/types.ts";
import { VERSION_LIMITS } from "../../src/lib/studio/workspace/versions.ts";

type Row = CloudProject & { archived: boolean; createdBy: string; organizationId: string };
type VersionRow = CloudVersionMeta & { projectId: string; document: string; createdBy: string };

export type MemoryCloud = CloudApi & {
  rows: Map<string, Row>;
  versions: Map<string, VersionRow>;
  calls: string[];
  /** Próximas chamadas falham como rede fora (rejeitam a Promise). */
  offline: boolean;
  /** Grava "por outro dispositivo" (sobe a versão, como outra aba faria). */
  remoteEdit(id: string, change: { name?: string; document?: string }, byOther?: boolean): CloudProject;
};

export function createMemoryCloud(session: CloudSession, options: { clock?: () => number } = {}): MemoryCloud {
  const rows = new Map<string, Row>();
  const versions = new Map<string, VersionRow>();
  const calls: string[] = [];
  let tick = 0;
  const clock = options.clock ?? (() => Date.UTC(2026, 11, 6, 12, 0, 0) + tick++ * 1000);
  const iso = () => new Date(clock()).toISOString();
  const cloud = {} as MemoryCloud;

  const gate = async () => {
    await Promise.resolve();
    if (cloud.offline) throw new Error("Failed to fetch");
  };
  const meta = (row: Row) => ({
    id: row.id,
    name: row.name,
    width: row.width,
    height: row.height,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    updatedByMe: row.updatedByMe,
    createdByMe: row.createdBy === session.userId,
  });
  const view = (row: Row): CloudProject => ({ ...meta(row), document: row.document, guides: row.guides });

  Object.assign(cloud, {
    session,
    rows,
    versions,
    calls,
    offline: false,
    async list() {
      calls.push("list");
      await gate();
      const projects = [...rows.values()]
        .filter((row) => !row.archived && row.organizationId === session.organizationId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(meta);
      return { ok: true, projects };
    },
    async get(id: string, ifNewerThan?: number) {
      calls.push(`get:${id}`);
      await gate();
      const row = rows.get(id);
      if (!row || row.organizationId !== session.organizationId) return cloudFailure("nao_encontrado");
      if (row.archived) return cloudFailure("arquivado");
      if (ifNewerThan !== undefined && row.version <= ifNewerThan) return { ok: true, project: null };
      return { ok: true, project: view(row) };
    },
    async save(raw: unknown): Promise<CloudResult<{ version: number; updatedAt: string }>> {
      calls.push("save");
      await gate();
      let input: ReturnType<typeof parseCloudSave>;
      try {
        input = parseCloudSave(raw);
      } catch (error) {
        return cloudFailure("invalido", (error as Error).message);
      }
      if (input.organizationId !== session.organizationId) return cloudFailure("outro_workspace");
      if (!canWriteCloud(session.role)) return cloudFailure("sem_permissao");
      const row = rows.get(input.id);
      if (!row) {
        if (input.baseVersion !== 0) return cloudFailure("nao_encontrado");
        const at = iso();
        rows.set(input.id, {
          id: input.id,
          organizationId: session.organizationId,
          name: input.name,
          width: input.doc.width,
          height: input.doc.height,
          version: 1,
          createdAt: at,
          updatedAt: at,
          updatedByMe: true,
          createdByMe: true,
          createdBy: session.userId,
          document: input.canonical,
          guides: input.guides,
          archived: false,
        });
        return { ok: true, version: 1, updatedAt: at };
      }
      if (row.organizationId !== session.organizationId) return cloudFailure("nao_encontrado");
      if (row.archived) return cloudFailure("arquivado");
      if (row.version !== input.baseVersion) return cloudFailure("conflito");
      const locks = checkCloudLocks(parseStudioJson(row.document), input.doc, session.role);
      if (!locks.ok) return locks;
      const at = iso();
      Object.assign(row, { name: input.name, document: input.canonical, guides: input.guides, version: row.version + 1, updatedAt: at, updatedByMe: true, width: input.doc.width, height: input.doc.height });
      return { ok: true, version: row.version, updatedAt: at };
    },
    async saveVersion(raw: unknown): Promise<CloudResult> {
      calls.push("saveVersion");
      await gate();
      let input: ReturnType<typeof parseCloudVersion>;
      try {
        input = parseCloudVersion(raw);
      } catch (error) {
        return cloudFailure("invalido", (error as Error).message);
      }
      if (!canWriteCloud(session.role)) return cloudFailure("sem_permissao");
      const row = rows.get(input.projectId);
      if (!row || row.organizationId !== session.organizationId) return cloudFailure("nao_encontrado");
      if (row.archived) return cloudFailure("arquivado");
      const known = versions.get(input.id);
      if (known) return known.projectId === input.projectId ? { ok: true } : cloudFailure("nao_encontrado");
      versions.set(input.id, { id: input.id, projectId: input.projectId, kind: input.kind, label: input.label, bytes: input.bytes, createdAt: iso(), byMe: true, document: input.canonical, createdBy: session.userId });
      const ofKind = [...versions.values()].filter((item) => item.projectId === input.projectId && item.kind === input.kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const old of ofKind.slice(VERSION_LIMITS[input.kind])) versions.delete(old.id);
      return { ok: true };
    },
    async listVersions(projectId: string) {
      calls.push("listVersions");
      await gate();
      const list = [...versions.values()]
        .filter((item) => item.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((item): CloudVersionMeta => ({ id: item.id, kind: item.kind, label: item.label, bytes: item.bytes, createdAt: item.createdAt, byMe: item.byMe }));
      return { ok: true, versions: list };
    },
    async getVersion(id: string) {
      calls.push("getVersion");
      await gate();
      const item = versions.get(id);
      return item ? { ok: true, document: item.document } : cloudFailure("nao_encontrado");
    },
    async archive(id: string) {
      calls.push("archive");
      await gate();
      const row = rows.get(id);
      if (!row) return cloudFailure("nao_encontrado");
      row.archived = true;
      return { ok: true };
    },
    remoteEdit(id: string, change: { name?: string; document?: string }, byOther = true): CloudProject {
      const row = rows.get(id);
      if (!row) throw new Error(`projeto ${id} não está na nuvem de teste`);
      Object.assign(row, { ...change, version: row.version + 1, updatedAt: iso(), updatedByMe: !byOther });
      return view(row);
    },
  } satisfies Partial<MemoryCloud>);
  return cloud;
}
