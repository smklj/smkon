/**
 * Referências de outros criadores (Fábrica de Reels R1) · tipos e rótulos.
 *
 * Decisão do owner (28/11/2026): link de outro criador é SÓ referência. Guardamos
 * URL, plataforma, autor e título (oEmbed oficial quando existe) e notas de gancho
 * e estrutura. O vídeo de terceiros nunca é baixado, cortado nem reaproveitado.
 */

export const REFERENCE_PLATFORMS = ["tiktok", "instagram", "youtube", "shopee", "mercado_livre"] as const;
export type ReferencePlatform = (typeof REFERENCE_PLATFORMS)[number];

export const PLATFORM_LABEL: Record<ReferencePlatform, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube Shorts",
  shopee: "Shopee",
  mercado_livre: "Mercado Livre",
};

/** Padrões de gancho reconhecidos por regra (sem modelo). A ordem é a de exibição. */
export const HOOK_TAGS = [
  "achado",
  "preco",
  "pergunta",
  "lista",
  "review",
  "comparacao",
  "tutorial",
  "antes_depois",
  "urgencia",
  "prova_social",
] as const;
export type HookTag = (typeof HOOK_TAGS)[number];

export const HOOK_TAG_LABEL: Record<HookTag, string> = {
  achado: "Achado",
  preco: "Preço",
  pergunta: "Pergunta",
  lista: "Lista",
  review: "Review",
  comparacao: "Comparação",
  tutorial: "Tutorial",
  antes_depois: "Antes e depois",
  urgencia: "Urgência",
  prova_social: "Prova social",
};

export type MetadataSource = "oembed" | "manual";

/** Aviso fixo exibido junto de toda referência. */
export const REFERENCE_ONLY_NOTICE = "Referência: não usar como mídia";

export type ReferenceRow = {
  id: string;
  url: string;
  platform: ReferencePlatform;
  external_id: string | null;
  usage: "reference_only";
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
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
