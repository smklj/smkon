/**
 * Travas do StudioDocument v2 — mesma regra do v1 (src/lib/scene/locks.ts), sem duplicá-la:
 * as camadas de cada página são abertas em ordem de pintura e conferidas por
 * `assertLocksRespected`. Os campos novos da v2 (mesclagem, ajustes, máscara) entram na
 * comparação de camadas de marca, e grupos `locked: "brand"` também ficam intocáveis.
 *
 * O editor (M2) confere cada comando antes de aplicar; a nuvem (M2.2) usa a mesma função
 * no servidor.
 */
import { assertLocksRespected, canEditBrand } from "../../scene/locks.ts";
import { SceneOperationError } from "../../scene/operations.ts";
import type { SceneDocument } from "../../scene/types.ts";
import { flattenLayers } from "./schema.ts";
import type { StudioDocument, StudioGroup, StudioNode } from "./types.ts";

export { canEditBrand };

function asScene(doc: StudioDocument | null): SceneDocument | null {
  if (!doc) return null;
  return { ...(doc as unknown as SceneDocument), schema: 1, pages: doc.pages.map((page) => ({ id: page.id, layers: flattenLayers(page.nodes) })) };
}

function brandGroups(doc: StudioDocument | null): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (pageId: string, nodes: readonly StudioNode[]) => {
    for (const node of nodes) {
      if (node.type !== "group") continue;
      if (node.locked === "brand") out.set(`${pageId}/${node.id}`, JSON.stringify(node satisfies StudioGroup));
      walk(pageId, node.children);
    }
  };
  for (const page of doc?.pages ?? []) walk(page.id, page.nodes);
  return out;
}

/** Lança SceneOperationError se `next` mexe em travas que o papel não pode mexer. */
export function assertStudioLocksRespected(previous: StudioDocument | null, next: StudioDocument | null, options: { allowBrand: boolean }): void {
  if (options.allowBrand) return;
  assertLocksRespected(asScene(previous), asScene(next), options);
  const before = brandGroups(previous);
  const after = brandGroups(next);
  for (const [key, value] of before) {
    if (after.get(key) !== value) throw new SceneOperationError(`O grupo "${key.split("/")[1]}" é da marca: só owner ou admin altera ou remove.`);
  }
  for (const key of after.keys()) {
    if (!before.has(key)) throw new SceneOperationError(`Só owner ou admin adiciona grupos da marca ("${key.split("/")[1]}").`);
  }
}
