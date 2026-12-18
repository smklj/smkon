/**
 * Regras puras da mídia no documento (M2.3): quais ids o documento usa, como pedir a
 * assinatura deles e como uma imagem escolhida vira camada.
 */
import { isUuid } from "../../validation/fields.ts";
import type { StudioDocument, StudioLayer, StudioNode } from "../document/types.ts";
import { uniqueNodeId } from "../document/tree.ts";
import { SIGN_BATCH_MAX } from "./types.ts";

function walk(nodes: readonly StudioNode[], into: Set<string>): void {
  for (const node of nodes) {
    if (node.type === "group") {
      walk(node.children, into);
      continue;
    }
    if (node.type === "image") into.add(node.assetId);
    if (node.mask) into.add(node.mask.assetId);
  }
}

/** Ids da biblioteca usados pelo documento (camadas de imagem e máscaras), sem repetição, em ordem de aparição. */
export function documentAssetIds(doc: StudioDocument): string[] {
  const ids = new Set<string>();
  for (const page of doc.pages) walk(page.nodes, ids);
  return [...ids];
}

/** Camadas de imagem de uma página, para relatar a qual camada pertence um id com problema. */
export function imageLayersUsing(doc: StudioDocument, assetId: string): StudioLayer[] {
  const out: StudioLayer[] = [];
  const visit = (nodes: readonly StudioNode[]) => {
    for (const node of nodes) {
      if (node.type === "group") visit(node.children);
      else if ((node.type === "image" && node.assetId === assetId) || node.mask?.assetId === assetId) out.push(node);
    }
  };
  for (const page of doc.pages) visit(page.nodes);
  return out;
}

/**
 * Pedido de assinatura: só ids com forma de uuid (o servidor recusa o resto), sem
 * repetição, em lotes do tamanho aceito pelo servidor.
 */
export function signBatches(ids: Iterable<string>, max = SIGN_BATCH_MAX): string[][] {
  const unique = [...new Set([...ids].filter((id) => isUuid(id)))];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += max) batches.push(unique.slice(i, i + max));
  return batches;
}

/** Valida a entrada do servidor: lista de 1..max uuids. Devolve null se inválida. */
export function parseSignRequest(input: unknown, max = SIGN_BATCH_MAX): string[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > max) return null;
  if (!input.every((id) => typeof id === "string" && isUuid(id))) return null;
  return [...new Set(input as string[])];
}

/** Cursor da listagem: texto curto opaco (o keyset valida o conteúdo). */
export function parseCursor(input: unknown): string | null | undefined {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input !== "string" || input.length > 512) return undefined;
  return input;
}

/** Fração do documento que uma imagem recém-inserida ocupa no máximo (como o "Inserir" do Figma/Photoshop). */
export const INSERT_MAX_FRACTION = 0.8;

/**
 * Camada de imagem para a mídia escolhida: proporção original, cabe em 80% do documento
 * (sem ampliar além do tamanho natural), centralizada, encaixe "contain" (nada cortado).
 */
export function imageLayerFor(
  doc: StudioDocument,
  pageIndex: number,
  asset: { id: string; name: string; width: number; height: number },
  at?: { x: number; y: number },
): Extract<StudioNode, { type: "image" }> {
  const page = doc.pages[pageIndex];
  if (!page) throw new RangeError(`Página ${pageIndex} não existe.`);
  if (!(asset.width > 0 && asset.height > 0)) throw new RangeError("Imagem sem tamanho.");
  const scale = Math.min(1, (doc.width * INSERT_MAX_FRACTION) / asset.width, (doc.height * INSERT_MAX_FRACTION) / asset.height);
  const width = Math.max(1, Math.round(asset.width * scale));
  const height = Math.max(1, Math.round(asset.height * scale));
  const cx = at?.x ?? doc.width / 2;
  const cy = at?.y ?? doc.height / 2;
  const name = asset.name.replace(/\.[a-z0-9]{2,5}$/i, "").trim().slice(0, 80) || "Imagem";
  return {
    id: uniqueNodeId(page.nodes, `imagem-${name}`),
    type: "image",
    name,
    assetId: asset.id,
    x: Math.round(cx - width / 2),
    y: Math.round(cy - height / 2),
    width,
    height,
    fit: "contain",
  };
}

/** Altura que devolve à camada a proporção da imagem, mantendo a largura (botão "Proporção da imagem"). */
export function heightForAspect(width: number, natural: { width: number; height: number }): number {
  return Math.max(1, Math.round((width * natural.height) / natural.width));
}
