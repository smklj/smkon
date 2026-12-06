/**
 * Nuvem do Editor PRO (M2.2), lado do servidor. Recebe o cliente Supabase da sessão (RLS
 * ativo) e o contexto do workspace já resolvido pela Server Action. Nada aqui confia no
 * navegador: organização e papel vêm da sessão; documento e guias são revalidados.
 *
 * Erros esperados voltam como CloudFailure (o editor reage a cada código); só falhas
 * inesperadas são registradas no log.
 */
import type { SupabaseClient } from "../../tenancy/repository.ts";
import { errorFields, log } from "../../observability/log.ts";
import { ValidationError } from "../../http/errors.ts";
import { parseStudioDocument } from "../document/schema.ts";
import { serializeStudioDocument } from "../document/migrate.ts";
import { assertStudioLocksRespected, canEditBrand } from "../document/locks.ts";
import type { StudioDocument } from "../document/types.ts";
import { sanitizeGuides } from "../workspace/rulers.ts";
import type { VersionKind } from "../workspace/versions.ts";
import {
  classifyDbError,
  cloudFailure,
  CLOUD_LIMITS,
  parseCloudId,
  parseCloudSave,
  parseCloudVersion,
  parseIfNewerThan,
} from "./schema.ts";
import { canWriteCloud, type CloudProject, type CloudProjectMeta, type CloudResult, type CloudSession, type CloudVersionMeta } from "./types.ts";

export type CloudContext = CloudSession;

type ProjectRow = {
  id: string;
  name: string;
  width: number;
  height: number;
  version: number;
  created_at: string;
  updated_at: string;
  created_by: string;
  updated_by: string;
};

const META_COLUMNS = "id,name,width,height,version,created_at,updated_at,created_by,updated_by";

function meta(row: ProjectRow, ctx: CloudContext): CloudProjectMeta {
  return {
    id: row.id,
    name: row.name,
    width: row.width,
    height: row.height,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedByMe: row.updated_by === ctx.userId,
    createdByMe: row.created_by === ctx.userId,
  };
}

function invalid(error: unknown): CloudResult<never> {
  if (error instanceof ValidationError) return cloudFailure("invalido", error.message);
  throw error;
}

function failed(scope: string, error: unknown): CloudResult<never> {
  const code = classifyDbError(error);
  if (code === "erro" || code === "nao_configurado") log("error", `studio.cloud.${scope}`, { code, ...errorFields(error) });
  return cloudFailure(code);
}

/**
 * Regra de travas na nuvem: quem não é owner/admin não pode mexer em camadas/grupos da marca
 * nem remover trava de posição em relação ao que JÁ está na nuvem. Criar projeto (base 0) a
 * partir de um template oficial é permitido, como abrir um template no editor.
 */
export function checkCloudLocks(previous: StudioDocument | null, next: StudioDocument, role: CloudSession["role"]): CloudResult {
  if (!previous) return { ok: true };
  try {
    assertStudioLocksRespected(previous, next, { allowBrand: canEditBrand(role) });
    return { ok: true };
  } catch (error) {
    if (error instanceof ValidationError) return cloudFailure("travas", error.message);
    throw error;
  }
}

export async function listCloudProjects(db: SupabaseClient, ctx: CloudContext): Promise<CloudResult<{ projects: CloudProjectMeta[] }>> {
  const { data, error } = await db
    .from("studio_projects")
    .select(META_COLUMNS)
    .eq("organization_id", ctx.organizationId)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CLOUD_LIMITS.listMax);
  if (error) return failed("list", error);
  return { ok: true, projects: ((data ?? []) as ProjectRow[]).map((row) => meta(row, ctx)) };
}

export async function getCloudProject(db: SupabaseClient, ctx: CloudContext, rawId: unknown, rawIfNewer?: unknown): Promise<CloudResult<{ project: CloudProject | null }>> {
  let id: string;
  let ifNewerThan: number | undefined;
  try {
    id = parseCloudId(rawId);
    ifNewerThan = parseIfNewerThan(rawIfNewer);
  } catch (error) {
    return invalid(error);
  }
  const { data, error } = await db
    .from("studio_projects")
    .select(`${META_COLUMNS},document,guides,archived_at`)
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) return failed("get", error);
  const row = data as (ProjectRow & { document: unknown; guides: unknown; archived_at: string | null }) | null;
  if (!row) return cloudFailure("nao_encontrado");
  if (row.archived_at) return cloudFailure("arquivado");
  if (ifNewerThan !== undefined && row.version <= ifNewerThan) return { ok: true, project: null };
  let document: string;
  try {
    document = serializeStudioDocument(parseStudioDocument(row.document));
  } catch (error) {
    log("error", "studio.cloud.get.document", { id, ...errorFields(error) });
    return cloudFailure("invalido", "O documento guardado na nuvem não abre nesta versão do editor.");
  }
  return { ok: true, project: { ...meta(row, ctx), document, guides: sanitizeGuides(row.guides) } };
}

export async function saveCloudProject(db: SupabaseClient, ctx: CloudContext, raw: unknown): Promise<CloudResult<{ version: number; updatedAt: string }>> {
  let input: ReturnType<typeof parseCloudSave>;
  try {
    input = parseCloudSave(raw);
  } catch (error) {
    return invalid(error);
  }
  if (input.organizationId !== ctx.organizationId) return cloudFailure("outro_workspace");
  if (!canWriteCloud(ctx.role)) return cloudFailure("sem_permissao");

  if (input.baseVersion > 0) {
    // Travas comparadas com o que está na nuvem. Versão diferente já é conflito (nem compara).
    const { data, error } = await db
      .from("studio_projects")
      .select("version,document,archived_at")
      .eq("organization_id", ctx.organizationId)
      .eq("id", input.id)
      .maybeSingle();
    if (error) return failed("save.read", error);
    const current = data as { version: number; document: unknown; archived_at: string | null } | null;
    if (!current) return cloudFailure("nao_encontrado");
    if (current.archived_at) return cloudFailure("arquivado");
    if (current.version !== input.baseVersion) return cloudFailure("conflito");
    let previous: StudioDocument | null = null;
    try {
      previous = parseStudioDocument(current.document);
    } catch {
      // Documento antigo que não abre mais: não há o que proteger nele; a gravação o substitui.
      previous = null;
    }
    const locks = checkCloudLocks(previous, input.doc, ctx.role);
    if (!locks.ok) return locks;
  }

  const { data, error } = await db.rpc("studio_save_project", {
    p_id: input.id,
    p_organization_id: ctx.organizationId,
    p_name: input.name,
    p_document: JSON.parse(input.canonical),
    p_guides: input.guides,
    p_base_version: input.baseVersion,
  });
  if (error) return failed("save", error);
  const row = (Array.isArray(data) ? data[0] : data) as { version: number; updated_at: string } | undefined;
  if (!row) return cloudFailure("erro");
  return { ok: true, version: row.version, updatedAt: row.updated_at };
}

export async function saveCloudVersion(db: SupabaseClient, ctx: CloudContext, raw: unknown): Promise<CloudResult> {
  let input: ReturnType<typeof parseCloudVersion>;
  try {
    input = parseCloudVersion(raw);
  } catch (error) {
    return invalid(error);
  }
  if (!canWriteCloud(ctx.role)) return cloudFailure("sem_permissao");
  const { error } = await db.rpc("studio_save_version", {
    p_id: input.id,
    p_project_id: input.projectId,
    p_kind: input.kind,
    p_label: input.label,
    p_document: JSON.parse(input.canonical),
  });
  if (error) return failed("version", error);
  return { ok: true };
}

export async function listCloudVersions(db: SupabaseClient, ctx: CloudContext, rawProjectId: unknown): Promise<CloudResult<{ versions: CloudVersionMeta[] }>> {
  let projectId: string;
  try {
    projectId = parseCloudId(rawProjectId);
  } catch (error) {
    return invalid(error);
  }
  const { data, error } = await db
    .from("studio_project_versions")
    .select("id,kind,label,bytes,created_at,created_by")
    .eq("organization_id", ctx.organizationId)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CLOUD_LIMITS.versionsMax);
  if (error) return failed("versions", error);
  const rows = (data ?? []) as Array<{ id: string; kind: VersionKind; label: string; bytes: number; created_at: string; created_by: string }>;
  return {
    ok: true,
    versions: rows.map((row) => ({ id: row.id, kind: row.kind, label: row.label, bytes: row.bytes, createdAt: row.created_at, byMe: row.created_by === ctx.userId })),
  };
}

export async function getCloudVersion(db: SupabaseClient, ctx: CloudContext, rawId: unknown): Promise<CloudResult<{ document: string }>> {
  let id: string;
  try {
    id = parseCloudId(rawId, "Versão");
  } catch (error) {
    return invalid(error);
  }
  const { data, error } = await db
    .from("studio_project_versions")
    .select("document")
    .eq("organization_id", ctx.organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) return failed("version.get", error);
  if (!data) return cloudFailure("nao_encontrado", "Versão não encontrada (pode ter saído pela limpeza automática).");
  try {
    return { ok: true, document: serializeStudioDocument(parseStudioDocument((data as { document: unknown }).document)) };
  } catch {
    return cloudFailure("invalido", "Esta versão não abre nesta versão do editor.");
  }
}

export async function archiveCloudProject(db: SupabaseClient, ctx: CloudContext, rawId: unknown): Promise<CloudResult> {
  let id: string;
  try {
    id = parseCloudId(rawId);
  } catch (error) {
    return invalid(error);
  }
  // Só projetos do workspace ativo (o banco confere o papel dentro do workspace do projeto).
  const { data, error: readError } = await db.from("studio_projects").select("id").eq("organization_id", ctx.organizationId).eq("id", id).maybeSingle();
  if (readError) return failed("archive.read", readError);
  if (!data) return cloudFailure("nao_encontrado");
  const { error } = await db.rpc("studio_archive_project", { p_id: id });
  if (error) return failed("archive", error);
  return { ok: true };
}
