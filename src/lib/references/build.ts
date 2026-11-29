/**
 * Referências · montagem da linha a gravar (função pura, testável com node --test).
 * Metadados do oEmbed oficial têm prioridade; sem ele, valem os campos manuais.
 */
import { detectHookTags } from "./hooks.ts";
import type { OEmbedMetadata } from "./oembed.ts";
import { profileUrl } from "./platform.ts";
import type { ReferenceCreateInput } from "./schema.ts";
import type { HookTag, MetadataSource, ReferencePlatform } from "./types.ts";

export type NewReferenceRow = {
  url: string;
  platform: ReferencePlatform;
  external_id: string | null;
  title: string | null;
  author_name: string | null;
  author_url: string | null;
  provider_name: string | null;
  metadata_source: MetadataSource;
  metadata_fetched_at: string | null;
  product_id: string | null;
  hook_text: string | null;
  hook_tags: HookTag[];
  structure_notes: string | null;
  notes: string | null;
};

/**
 * Autor: oEmbed → digitado → @ que já está no próprio link (TikTok e Instagram).
 * O oEmbed do TikTok pode devolver só o player, sem título nem autor (visto em 29/11/2026).
 */
export function buildReferenceRow(input: ReferenceCreateInput, metadata: OEmbedMetadata | null, now: Date): NewReferenceRow {
  const title = metadata?.title ?? input.manualTitle;
  const handle = input.link.authorHandle;
  return {
    url: input.link.url,
    platform: input.link.platform,
    external_id: input.link.externalId,
    title,
    author_name: metadata?.authorName ?? input.manualAuthor ?? (handle ? `@${handle}` : null),
    author_url: metadata?.authorUrl ?? (handle ? profileUrl(input.link.platform, handle) : null),
    provider_name: metadata?.providerName ?? null,
    metadata_source: metadata ? "oembed" : "manual",
    metadata_fetched_at: metadata ? now.toISOString() : null,
    product_id: input.productId,
    hook_text: input.hookText,
    hook_tags: detectHookTags(title, input.hookText),
    structure_notes: input.structureNotes,
    notes: input.notes,
  };
}
