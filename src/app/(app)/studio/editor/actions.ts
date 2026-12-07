"use server";

/**
 * Server Actions da nuvem do Editor PRO (M2.2) e da mídia da biblioteca (M2.3). Cada chamada é uma entrada não confiável:
 * a sessão, o workspace ativo e o papel são lidos de novo aqui; a entrada é revalidada em
 * src/lib/studio/cloud (documento por parseStudioDocument, travas de marca, tamanho) e o
 * banco confere papel, organização, versão e limites (studio_save_project & cia.).
 *
 * Nenhuma ação lança para erro esperado: devolve { ok: false, code, message } e o editor
 * decide (tentar de novo, mostrar conflito, parar).
 */
import { cloudFailure } from "@/lib/studio/cloud/schema";
import {
  archiveCloudProject,
  getCloudProject,
  getCloudVersion,
  listCloudProjects,
  listCloudVersions,
  saveCloudProject,
  saveCloudVersion,
  type CloudContext,
} from "@/lib/studio/cloud/service";
import type { CloudProject, CloudProjectMeta, CloudResult, CloudVersionMeta } from "@/lib/studio/cloud/types";
import { listLibraryImages, signLibraryImages } from "@/lib/studio/media/service";
import { mediaFailure, type LibraryPage, type MediaResult, type SignedUrls } from "@/lib/studio/media/types";
import { errorFields, log } from "@/lib/observability/log";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";

type Db = Awaited<ReturnType<typeof createClient>>;

async function context(): Promise<{ db: Db; ctx: CloudContext } | null> {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (!data.user) return null;
  const workspace = await findWorkspace(db, data.user.id);
  if (!workspace) return null;
  return { db, ctx: { organizationId: workspace.organizationId, userId: data.user.id, role: workspace.role } };
}

async function withContext<T extends object>(scope: string, run: (db: Db, ctx: CloudContext) => Promise<CloudResult<T>>): Promise<CloudResult<T>> {
  try {
    const session = await context();
    if (!session) return cloudFailure("sem_sessao");
    return await run(session.db, session.ctx);
  } catch (error) {
    log("error", `studio.cloud.${scope}`, errorFields(error));
    return cloudFailure("erro");
  }
}

export async function listStudioProjectsAction(): Promise<CloudResult<{ projects: CloudProjectMeta[] }>> {
  return withContext("list", (db, ctx) => listCloudProjects(db, ctx));
}

export async function getStudioProjectAction(id: unknown, ifNewerThan?: unknown): Promise<CloudResult<{ project: CloudProject | null }>> {
  return withContext("get", (db, ctx) => getCloudProject(db, ctx, id, ifNewerThan));
}

export async function saveStudioProjectAction(input: unknown): Promise<CloudResult<{ version: number; updatedAt: string }>> {
  return withContext("save", (db, ctx) => saveCloudProject(db, ctx, input));
}

export async function saveStudioVersionAction(input: unknown): Promise<CloudResult> {
  return withContext("version", (db, ctx) => saveCloudVersion(db, ctx, input));
}

export async function listStudioVersionsAction(projectId: unknown): Promise<CloudResult<{ versions: CloudVersionMeta[] }>> {
  return withContext("versions", (db, ctx) => listCloudVersions(db, ctx, projectId));
}

export async function getStudioVersionAction(id: unknown): Promise<CloudResult<{ document: string }>> {
  return withContext("version.get", (db, ctx) => getCloudVersion(db, ctx, id));
}

export async function archiveStudioProjectAction(id: unknown): Promise<CloudResult> {
  return withContext("archive", (db, ctx) => archiveCloudProject(db, ctx, id));
}

// ---- Mídia da biblioteca (M2.3) ----------------------------------------------------------

async function withMedia<T extends object>(scope: string, run: (db: Db, organizationId: string) => Promise<MediaResult<T>>): Promise<MediaResult<T>> {
  try {
    const session = await context();
    if (!session) return mediaFailure("sem_sessao");
    return await run(session.db, session.ctx.organizationId);
  } catch (error) {
    log("error", `studio.media.${scope}`, errorFields(error));
    return mediaFailure("erro");
  }
}

/** Imagens da biblioteca do workspace ativo (seletor do editor), com licença e miniatura assinada. */
export async function listStudioMediaAction(cursor: unknown): Promise<MediaResult<LibraryPage>> {
  return withMedia("list", (db, organizationId) => listLibraryImages(db, organizationId, cursor));
}

/** URLs assinadas (10 min) só dos ids pedidos, do workspace ativo e não arquivados. */
export async function signStudioMediaAction(ids: unknown): Promise<MediaResult<SignedUrls>> {
  return withMedia("sign", (db, organizationId) => signLibraryImages(db, organizationId, ids));
}
