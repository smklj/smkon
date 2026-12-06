/**
 * Operações puras na árvore de nós de uma página do StudioDocument v2 (M2).
 * Imutáveis: devolvem listas novas e compartilham os nós que não mudaram (o memo do plano
 * de render, indexado pelo objeto da camada, continua valendo para elas).
 */
import { SCENE_ID_PATTERN } from "../../scene/schema.ts";
import type { StudioDocument, StudioNode } from "./types.ts";

/** Onde o nó está: id do grupo pai (null = raiz da página) e índice entre os irmãos. */
export type NodeLocation = { parentId: string | null; index: number };

export function findNode(nodes: readonly StudioNode[], id: string): StudioNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.type === "group") {
      const found = findNode(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function locateNode(nodes: readonly StudioNode[], id: string, parentId: string | null = null): NodeLocation | null {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (node.id === id) return { parentId, index };
    if (node.type === "group") {
      const found = locateNode(node.children, id, node.id);
      if (found) return found;
    }
  }
  return null;
}

/** Irmãos do nó (lista do pai), ou null. */
export function siblingsOf(nodes: readonly StudioNode[], parentId: string | null): readonly StudioNode[] | null {
  if (parentId === null) return nodes;
  const parent = findNode(nodes, parentId);
  return parent && parent.type === "group" ? parent.children : null;
}

export function mapNode(nodes: readonly StudioNode[], id: string, update: (node: StudioNode) => StudioNode): StudioNode[] {
  let changed = false;
  const out = nodes.map((node) => {
    if (node.id === id) {
      changed = true;
      return update(node);
    }
    if (node.type === "group") {
      const children = mapNode(node.children, id, update);
      if (children !== node.children) {
        changed = true;
        return { ...node, children };
      }
    }
    return node;
  });
  return changed ? out : (nodes as StudioNode[]);
}

function mapChildren(nodes: readonly StudioNode[], parentId: string | null, update: (children: StudioNode[]) => StudioNode[]): StudioNode[] {
  if (parentId === null) return update([...nodes]);
  const result = mapNode(nodes, parentId, (node) => {
    if (node.type !== "group") throw new RangeError(`"${parentId}" não é um grupo.`);
    return { ...node, children: update([...node.children]) };
  });
  if (result === nodes) throw new RangeError(`Grupo "${parentId}" não existe.`);
  return result;
}

export function insertNode(nodes: readonly StudioNode[], location: NodeLocation, node: StudioNode): StudioNode[] {
  return mapChildren(nodes, location.parentId, (children) => {
    const index = Math.max(0, Math.min(children.length, location.index));
    children.splice(index, 0, node);
    return children;
  });
}

export function removeNode(nodes: readonly StudioNode[], id: string): { nodes: StudioNode[]; node: StudioNode; location: NodeLocation } {
  const location = locateNode(nodes, id);
  if (!location) throw new RangeError(`Camada "${id}" não existe.`);
  let removed: StudioNode | null = null;
  const next = mapChildren(nodes, location.parentId, (children) => {
    removed = children.splice(location.index, 1)[0];
    return children;
  });
  return { nodes: next, node: removed!, location };
}

/** Move o nó para `toIndex` entre os mesmos irmãos (ordem de pintura: 0 = fundo). */
export function reorderNode(nodes: readonly StudioNode[], id: string, toIndex: number): StudioNode[] {
  const location = locateNode(nodes, id);
  if (!location) throw new RangeError(`Camada "${id}" não existe.`);
  return mapChildren(nodes, location.parentId, (children) => {
    const [node] = children.splice(location.index, 1);
    children.splice(Math.max(0, Math.min(children.length, toIndex)), 0, node);
    return children;
  });
}

/** Todos os ids de camada e de grupo da página (inclui filhos). */
export function collectIds(nodes: readonly StudioNode[], into = new Set<string>()): Set<string> {
  for (const node of nodes) {
    into.add(node.id);
    if (node.type === "group") collectIds(node.children, into);
  }
  return into;
}

/** Id novo e válido ([a-z0-9-], até 48) a partir de uma base, sem colidir com a página. */
export function uniqueNodeId(nodes: readonly StudioNode[], base: string): string {
  return uniqueIdIn(collectIds(nodes), base);
}

export function uniqueIdIn(used: ReadonlySet<string>, base: string): string {
  const clean =
    base
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "camada";
  if (!used.has(clean) && SCENE_ID_PATTERN.test(clean)) return clean;
  const stem = clean.replace(/-\d+$/, "");
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${stem || "camada"}-${n}`;
    if (!used.has(candidate) && SCENE_ID_PATTERN.test(candidate)) return candidate;
  }
  throw new RangeError("Não há id livre para a camada.");
}

/** Cópia profunda de um nó com ids novos (camada duplicada ou grupo inteiro). */
export function cloneWithNewIds(node: StudioNode, nodes: readonly StudioNode[]): StudioNode {
  const taken = collectIds(nodes);
  const fresh = (id: string) => {
    const next = uniqueIdIn(taken, `${id.replace(/-copia(-\d+)?$/, "").slice(0, 40)}-copia`);
    taken.add(next);
    return next;
  };
  const walk = (current: StudioNode): StudioNode => {
    const copy = structuredClone(current);
    copy.id = fresh(current.id);
    if (copy.type === "group" && current.type === "group") copy.children = current.children.map(walk);
    return copy;
  };
  return walk(node);
}

export function pageNodes(doc: StudioDocument, pageIndex: number): readonly StudioNode[] {
  const page = doc.pages[pageIndex];
  if (!page) throw new RangeError(`Página ${pageIndex} não existe.`);
  return page.nodes;
}

export function withPageNodes(doc: StudioDocument, pageIndex: number, nodes: StudioNode[]): StudioDocument {
  return { ...doc, pages: doc.pages.map((page, index) => (index === pageIndex ? { ...page, nodes } : page)) };
}
