/**
 * Quadro do compositor (M1): o que a GPU (ou a referência em CPU) desenha, já sem o
 * documento. Cada camada aponta para uma textura por chave; a textura sabe qual
 * região do espaço local ela cobre. Compartilhado por compositor WebGL2, Worker,
 * referência em CPU e testes.
 */
import type { BlendMode } from "../document/types.ts";
import type { Affine, Rect } from "./affine.ts";
import type { OutputColorSpace, Rgb, WorkingSpace } from "./color.ts";
import type { RenderItem } from "./plan.ts";

export type FrameLayer = { kind: "layer"; id: string; key: string; transform: Affine; opacity: number; blend: BlendMode };
export type FrameGroup = { kind: "group"; id: string; opacity: number; blend: BlendMode; items: FrameNode[] };
export type FrameNode = FrameLayer | FrameGroup;

export type Background = { kind: "transparent" } | { kind: "checker"; size: number } | { kind: "solid"; color: Rgb };

export type FrameSpec = {
  items: FrameNode[];
  /** Região do documento que vai para o destino inteiro. */
  view: Rect;
  /** Pixels do destino. */
  width: number;
  height: number;
  working: WorkingSpace;
  output: OutputColorSpace;
  background: Background;
  /**
   * Cache do fundo (interação): os primeiros `count` itens não mudaram desde o quadro
   * anterior. O compositor guarda a composição deles e, com o mesmo `token` (e nenhuma
   * textura trocada), começa do cache em vez de redesenhar. Arrastar a camada 30 de 50
   * redesenha só da 30 para cima.
   */
  cacheBelow?: { count: number; token: string };
};

/** Quantos itens do início são iguais nos dois quadros (mesma textura, matriz, opacidade, modo). */
export function unchangedPrefix(previous: readonly string[], current: readonly string[]): number {
  let n = 0;
  while (n < previous.length && n < current.length && previous[n] === current[n]) n++;
  return n;
}

/** Textura de camada: pixels sRGB em alfa reto e a região local que ela cobre. */
export type TextureRegion = { region: Rect; width: number; height: number };

/** Chave da textura = desenho + densidade (a mesma camada pode ter versões de prévia e de exportação). */
export function textureKey(contentKey: string, scale: number): string {
  return `${contentKey}@${Number(scale.toFixed(4))}`;
}

/** Plano → quadro, usando a chave de textura escolhida para cada camada. Camada sem textura fica de fora. */
export function planToFrame(items: readonly RenderItem[], keyFor: (contentKey: string, layerId: string) => string | null): FrameNode[] {
  const out: FrameNode[] = [];
  for (const item of items) {
    if (item.kind === "group") {
      const children = planToFrame(item.items, keyFor);
      if (children.length) out.push({ kind: "group", id: item.id, opacity: item.opacity, blend: item.blend, items: children });
      continue;
    }
    const key = keyFor(item.contentKey, item.id);
    if (key) out.push({ kind: "layer", id: item.id, key, transform: item.transform, opacity: item.opacity, blend: item.blend });
  }
  return out;
}

/** Profundidade máxima de grupos isolados (buffers simultâneos). */
export function groupDepth(items: readonly FrameNode[] | readonly RenderItem[]): number {
  let depth = 0;
  for (const item of items) if (item.kind === "group") depth = Math.max(depth, 1 + groupDepth(item.items as FrameNode[]));
  return depth;
}

