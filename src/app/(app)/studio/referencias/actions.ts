"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbErrorMessage, ValidationError } from "@/lib/http/errors";
import { errorFields, log } from "@/lib/observability/log";
import { parseReferenceCreate, parseReferenceId, parseReferenceUpdate } from "@/lib/references/schema";
import { archiveReference, canManageReferences, createReference, editReference } from "@/lib/references/service";
import { PLATFORM_LABEL } from "@/lib/references/types";
import { createClient } from "@/lib/supabase/server";
import { findWorkspace } from "@/lib/tenancy/service";
import { formDataToRaw as fields } from "@/lib/validation/fields";

export type ReferenceState = { error?: string; ok?: string; at?: number } | null;

const PATH = "/studio/referencias";

async function editor() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(PATH)}`);
  const workspace = await findWorkspace(supabase, user.id);
  return { supabase, workspace: workspace && canManageReferences(workspace.role) ? workspace : null };
}

function invalidInput(error: unknown): ReferenceState {
  if (error instanceof ValidationError) return { error: error.message };
  throw error;
}

function saveError(error: unknown, fallback: string): string {
  if ((error as { code?: string } | null)?.code === "23505") return "Este link já está nas referências.";
  return dbErrorMessage(error, fallback);
}

export async function createReferenceAction(_prev: ReferenceState, formData: FormData): Promise<ReferenceState> {
  const raw = fields(formData);
  let platformLabel: string;
  try {
    // Validação barata antes de autenticar e de qualquer chamada externa.
    platformLabel = PLATFORM_LABEL[parseReferenceCreate(raw).link.platform];
  } catch (error) {
    return invalidInput(error);
  }
  const { supabase, workspace } = await editor();
  if (!workspace) return { error: "Apenas owner ou admin salvam referências." };
  try {
    const result = await createReference(supabase, workspace.organizationId, raw);
    log("info", "references.create", { platform: platformLabel, metadataSource: result.metadataSource });
    revalidatePath(PATH);
    const detail = result.metadataSource === "oembed"
      ? `Título e autor lidos do ${platformLabel} (oEmbed oficial).`
      : result.oembedTried
        ? `O ${platformLabel} não respondeu agora; ficaram os dados digitados.`
        : `${platformLabel} não tem leitura pública de metadados; ficaram os dados digitados.`;
    return { ok: `Referência salva. ${detail}`, at: Date.now() };
  } catch (error) {
    log("warn", "references.create", errorFields(error));
    return { error: saveError(error, "Não foi possível salvar a referência.") };
  }
}

export async function updateReferenceAction(_prev: ReferenceState, formData: FormData): Promise<ReferenceState> {
  const raw = fields(formData);
  let id: string;
  try {
    id = parseReferenceId(formData.get("reference_id"));
    parseReferenceUpdate(raw);
  } catch (error) {
    return invalidInput(error);
  }
  const { supabase, workspace } = await editor();
  if (!workspace) return { error: "Apenas owner ou admin editam referências." };
  try {
    await editReference(supabase, workspace.organizationId, id, raw);
  } catch (error) {
    log("warn", "references.update", errorFields(error));
    return { error: saveError(error, "Não foi possível salvar as notas.") };
  }
  revalidatePath(PATH);
  return { ok: "Notas salvas.", at: Date.now() };
}

export async function archiveReferenceAction(_prev: ReferenceState, formData: FormData): Promise<ReferenceState> {
  let id: string;
  try {
    id = parseReferenceId(formData.get("reference_id"));
  } catch (error) {
    return invalidInput(error);
  }
  const { supabase, workspace } = await editor();
  if (!workspace) return { error: "Apenas owner ou admin arquivam referências." };
  try {
    await archiveReference(supabase, id);
  } catch (error) {
    log("warn", "references.archive", errorFields(error));
    return { error: dbErrorMessage(error, "Não foi possível arquivar.") };
  }
  revalidatePath(PATH);
  return { ok: "Referência arquivada.", at: Date.now() };
}
