/**
 * Referências · casos de uso (Fábrica de Reels R1).
 *
 * Salvar um link: normaliza, lê o oEmbed oficial quando existe (TikTok, YouTube),
 * marca os padrões de gancho por regra e grava como "só referência". O vídeo do
 * outro criador nunca é baixado; não há caminho daqui para a biblioteca de mídia.
 */
import { detectHookTags } from "./hooks";
import { buildReferenceRow } from "./build";
import { fetchOEmbed, type FetchLike } from "./oembed";
import {
  archiveReference,
  getReferenceTitleSource,
  insertReference,
  updateReferenceNotes,
  type SupabaseClient,
} from "./repository";
import { parseReferenceCreate, parseReferenceUpdate } from "./schema";
import type { Raw } from "@/lib/validation/fields";

/** Salvar, editar e arquivar referências: owner ou admin (mesma regra do conteúdo). */
export { canEditContent as canManageReferences } from "@/lib/tenancy/service";

export type CreateReferenceResult = { id: string; metadataSource: "oembed" | "manual"; oembedTried: boolean };

export async function createReference(
  supabase: SupabaseClient,
  organizationId: string,
  raw: Raw,
  fetchImpl?: FetchLike,
): Promise<CreateReferenceResult> {
  const input = parseReferenceCreate(raw);
  const metadata = input.link.oembed ? await fetchOEmbed(input.link.platform, input.link.url, fetchImpl) : null;
  const row = buildReferenceRow(input, metadata, new Date());
  const id = await insertReference(supabase, organizationId, row);
  return { id, metadataSource: row.metadata_source, oembedTried: input.link.oembed };
}

/** Edita produto e notas; os padrões de gancho são recalculados com o título guardado. */
export async function editReference(supabase: SupabaseClient, organizationId: string, id: string, raw: Raw): Promise<void> {
  const input = parseReferenceUpdate(raw);
  const current = await getReferenceTitleSource(supabase, organizationId, id);
  if (!current) throw Object.assign(new Error("reference_not_found"), { message: "reference_not_found" });
  await updateReferenceNotes(supabase, organizationId, id, {
    product_id: input.productId,
    hook_text: input.hookText,
    hook_tags: detectHookTags(current.title, input.hookText),
    structure_notes: input.structureNotes,
    notes: input.notes,
  });
}

export { archiveReference };
