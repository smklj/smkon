/**
 * StudioDocument v2 — documento do editor profissional do Content Studio (ADR-004).
 *
 * Evolui o SceneDocument v1 (src/lib/scene/types.ts) sem descartá-lo:
 * - cada camada v1 continua válida dentro da v2, com os mesmos campos;
 * - a página vira uma árvore de nós (camadas e grupos), na ordem de pintura
 *   (o primeiro nó fica no fundo, como no v1);
 * - entram campos não destrutivos: modo de mesclagem real, pilha de ajustes e
 *   máscara (bitmap da biblioteca). Nada disso altera os pixels de origem.
 *
 * Um documento v1 abre como v2 por migração automática (migrate.ts) e um v2 que só
 * usa recursos do v1 projeta de volta para v1 sem perda (renderizador e publicação
 * atuais, cuja regra de content_hash não muda).
 */
import type {
  SceneKind,
  SceneLayer,
  SceneTemplateRef,
  VideoTimeline,
  LayerLock,
} from "../../scene/types.ts";

export const STUDIO_SCHEMA = 2 as const;

/**
 * Modos de mesclagem com o mesmo nome no CSS (`mix-blend-mode`) e no Canvas 2D
 * (`globalCompositeOperation`), exceto "normal", que no canvas é "source-over".
 */
export const BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;

export type BlendMode = (typeof BLEND_MODES)[number];

/**
 * Ajustes paramétricos (Marco 3 implementa o processamento). Faixas:
 * exposure em EV; os demais em -100..100, exceto sharpen e blur (0..100).
 */
export const ADJUSTMENT_RANGES = {
  exposure: [-5, 5],
  contrast: [-100, 100],
  highlights: [-100, 100],
  shadows: [-100, 100],
  saturation: [-100, 100],
  vibrance: [-100, 100],
  temperature: [-100, 100],
  tint: [-100, 100],
  sharpen: [0, 100],
  blur: [0, 100],
  vignette: [-100, 100],
} as const satisfies Record<string, readonly [number, number]>;

export type AdjustmentType = keyof typeof ADJUSTMENT_RANGES;

/** Um passo da pilha de ajustes; aplicados em ordem, de cima para baixo. */
export type Adjustment = {
  /** [a-z0-9-], único na pilha da camada. */
  id: string;
  type: AdjustmentType;
  value: number;
  /** Desligado = mantido no projeto, ignorado no render (comparar antes/depois). */
  enabled: boolean;
};

/**
 * Máscara de camada: bitmap em tons de cinza da biblioteca (media_assets), mesma
 * resolução lógica da camada. Branco mostra, preto esconde. O pincel do Marco 2
 * grava um asset novo; a camada de origem nunca é alterada.
 */
export type LayerMask = {
  assetId: string;
  inverted?: boolean;
  /** Máscara guardada mas sem efeito. */
  disabled?: boolean;
};

/** Campos que só existem na v2; ausentes = comportamento do v1. */
export type StudioLayerExtras = {
  blendMode?: BlendMode;
  adjustments?: Adjustment[];
  mask?: LayerMask;
};

/** Camada v2 = camada v1 (texto, forma, imagem, marca) + campos não destrutivos. */
export type StudioLayer = SceneLayer & StudioLayerExtras;

/**
 * Grupo: organiza e compõe os filhos como uma unidade. Opacidade e mesclagem do grupo
 * são aplicadas ao resultado composto (não multiplicadas nos filhos), como no Photoshop.
 */
export type StudioGroup = {
  type: "group";
  id: string;
  name?: string;
  hidden?: boolean;
  locked?: LayerLock;
  /** 0 a 1. */
  opacity?: number;
  blendMode?: BlendMode;
  children: StudioNode[];
};

export type StudioNode = StudioLayer | StudioGroup;

export type StudioPage = {
  id: string;
  nodes: StudioNode[];
};

export type StudioDocument = {
  schema: typeof STUDIO_SCHEMA;
  kind: SceneKind;
  width: number;
  height: number;
  template?: SceneTemplateRef;
  pages: StudioPage[];
  /** Mesma linha do tempo do v1; o Marco 4 a estende para multipista. */
  video?: VideoTimeline;
};

export function isGroup(node: StudioNode): node is StudioGroup {
  return node.type === "group";
}
