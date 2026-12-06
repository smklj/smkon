/**
 * De onde nasce um projeto do editor (M2): formatos sociais em branco e os templates
 * oficiais (banners e posts da SMKON), já migrados para o StudioDocument v2.
 */
import { OFFICIAL_SMKON_PRESETS } from "../../media/smart-banner-engine.ts";
import { OFFICIAL_POST_PRESETS } from "../../content/smart-post-generator.ts";
import { bannerConfigToScene } from "../../scene/templates/smkon-banner.ts";
import { postPackageToScene } from "../../scene/templates/smkon-post.ts";
import { migrateSceneToStudio } from "../document/migrate.ts";
import { parseStudioDocument } from "../document/schema.ts";
import type { StudioDocument } from "../document/types.ts";
import { buildStressDocument } from "../render/stress.ts";

export type SourceOption = { id: string; label: string; detail: string; group: "Formatos" | "Banners oficiais" | "Posts oficiais" | "Medição" };

export const BLANK_FORMATS = [
  { id: "feed-4x5", label: "Post retrato 4:5", width: 1080, height: 1350 },
  { id: "quadrado", label: "Post quadrado 1:1", width: 1080, height: 1080 },
  { id: "stories", label: "Stories / Reels 9:16", width: 1080, height: 1920 },
  { id: "paisagem", label: "Paisagem 16:9", width: 1920, height: 1080 },
] as const;

export function sourceOptions(): SourceOption[] {
  return [
    ...BLANK_FORMATS.map((format) => ({ id: `branco:${format.id}`, label: format.label, detail: `${format.width}×${format.height} · fundo escuro`, group: "Formatos" as const })),
    ...Object.keys(OFFICIAL_SMKON_PRESETS).map((key) => ({ id: `banner:${key}`, label: key, detail: "Banner oficial SMKON", group: "Banners oficiais" as const })),
    ...Object.keys(OFFICIAL_POST_PRESETS).map((key) => ({ id: `post:${key}`, label: key, detail: "Post oficial SMKON", group: "Posts oficiais" as const })),
    { id: "carga:50", label: "Cena de carga (50 camadas)", detail: "Pior caso do motor: 16 modos de mesclagem e grupos", group: "Medição" },
  ];
}

export function blankDocument(width: number, height: number): StudioDocument {
  return parseStudioDocument({
    schema: 2,
    kind: "image",
    width,
    height,
    pages: [{ id: "p1", nodes: [{ id: "fundo", type: "rect", name: "Fundo", x: 0, y: 0, width, height, fill: "#0B0B0B", locked: "position" }] }],
  });
}

/** Documento da opção escolhida (lança erro para id desconhecido). */
export function documentFromSource(id: string): StudioDocument {
  const [kind, key] = id.split(":") as [string, string];
  if (kind === "branco") {
    const format = BLANK_FORMATS.find((item) => item.id === key);
    if (!format) throw new RangeError(`Formato desconhecido: ${key}`);
    return blankDocument(format.width, format.height);
  }
  if (kind === "banner" && OFFICIAL_SMKON_PRESETS[key]) return migrateSceneToStudio(bannerConfigToScene(OFFICIAL_SMKON_PRESETS[key]));
  if (kind === "post" && OFFICIAL_POST_PRESETS[key]) return migrateSceneToStudio(postPackageToScene(OFFICIAL_POST_PRESETS[key]));
  if (kind === "carga") return buildStressDocument(Number(key) || 50);
  throw new RangeError(`Origem desconhecida: ${id}`);
}

export function sourceLabel(id: string): string {
  return sourceOptions().find((option) => option.id === id)?.label ?? "Sem título";
}
