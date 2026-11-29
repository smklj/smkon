/**
 * Referências · acesso a dados. Só consultas, inserts, updates e RPC; permissões
 * no service, validação no schema. O isolamento por workspace vem da RLS e é
 * reforçado pelo filtro organization_id em toda consulta.
 */
import { applyKeyset, decodeCursor, DEFAULT_PAGE_SIZE, toPage, type KeysetSpec, type Page } from "@/lib/pagination/keyset";
import type { createClient } from "@/lib/supabase/server";
import type { NewReferenceRow } from "./build";
import type { ReferenceRow } from "./types";

export type { NewReferenceRow };

export type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

const REFERENCE_COLUMNS =
  "id,url,platform,external_id,usage,title,author_name,author_url,provider_name,metadata_source,metadata_fetched_at,product_id,hook_text,hook_tags,structure_notes,notes,created_at,updated_at,archived_at";

/** Mais recente primeiro; índice creator_references_org_created_idx. */
export const REFERENCES_KEYSET: KeysetSpec = {
  id: "creator-references:v1",
  direction: "desc",
  keys: [
    { column: "created_at", type: "timestamp" },
    { column: "id", type: "uuid" },
  ],
};

export type ListReferencesOptions = { productId?: string | null; cursor?: string | null; pageSize?: number };

/** Referências ativas do workspace (opcionalmente de um produto). Cursor inválido lança InvalidCursorError. */
export async function listReferences(
  supabase: SupabaseClient,
  organizationId: string,
  { productId = null, cursor = null, pageSize = DEFAULT_PAGE_SIZE }: ListReferencesOptions = {},
): Promise<Page<ReferenceRow>> {
  const after = decodeCursor(REFERENCES_KEYSET, cursor);
  let query = supabase
    .from("creator_references")
    .select(REFERENCE_COLUMNS)
    .eq("organization_id", organizationId)
    .is("archived_at", null);
  if (productId) query = query.eq("product_id", productId);
  const { data, error } = await applyKeyset(query, REFERENCES_KEYSET, after, pageSize);
  if (error) throw error;
  return toPage(REFERENCES_KEYSET, (data ?? []) as unknown as ReferenceRow[], pageSize);
}


export async function insertReference(supabase: SupabaseClient, organizationId: string, row: NewReferenceRow): Promise<string> {
  const { data, error } = await supabase
    .from("creator_references")
    .insert({ organization_id: organizationId, ...row })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export type ReferenceNotesRow = Pick<NewReferenceRow, "product_id" | "hook_text" | "hook_tags" | "structure_notes" | "notes">;

/** Atualiza notas e produto. Sem linha afetada (outro workspace, arquivada ou sem papel) lança. */
export async function updateReferenceNotes(
  supabase: SupabaseClient,
  organizationId: string,
  id: string,
  row: ReferenceNotesRow,
): Promise<void> {
  const { data, error } = await supabase
    .from("creator_references")
    .update(row)
    .eq("organization_id", organizationId)
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw Object.assign(new Error("reference_not_found"), { message: "reference_not_found" });
}

export async function getReferenceTitleSource(
  supabase: SupabaseClient,
  organizationId: string,
  id: string,
): Promise<{ title: string | null } | null> {
  const { data, error } = await supabase
    .from("creator_references")
    .select("title")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function archiveReference(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.rpc("archive_creator_reference", { p_reference_id: id });
  if (error) throw error;
}

/** A tabela ainda não existe no banco deste ambiente (migration R1 não aplicada). */
export function isMissingReferencesTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST205" || code === "42P01";
}

/** Quantas referências o roteiro automático (R2) lê, das mais recentes. */
export const SCRIPT_REFERENCES_LIMIT = 200;

/**
 * Padrões de gancho das referências ativas (só etiquetas e produto ligado), das mais
 * recentes. Sem a tabela neste ambiente (migration R1 pendente), devolve lista vazia.
 */
export async function listReferenceHookTags(
  supabase: SupabaseClient,
  organizationId: string,
  limit = SCRIPT_REFERENCES_LIMIT,
): Promise<{ productId: string | null; tags: string[] }[]> {
  const { data, error } = await supabase
    .from("creator_references")
    .select("product_id,hook_tags")
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingReferencesTable(error)) return [];
    throw error;
  }
  return (data ?? []).map((row) => ({
    productId: (row.product_id as string | null) ?? null,
    tags: Array.isArray(row.hook_tags) ? (row.hook_tags as unknown[]).filter((tag): tag is string => typeof tag === "string") : [],
  }));
}
