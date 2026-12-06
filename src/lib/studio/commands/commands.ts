/**
 * Comandos do editor (M2, Command Pattern): cada edição do StudioDocument v2 é um objeto
 * com `apply` e `revert` e guarda só o que mudou (não o documento inteiro), então o
 * histórico pode ser longo sem pesar. Arrastos e cutucadas seguidas da mesma camada se
 * fundem num passo só (`mergeKey`).
 */
import type { StudioDocument, StudioNode } from "../document/types.ts";
import { findNode, insertNode, locateNode, mapNode, pageNodes, removeNode, reorderNode, withPageNodes, type NodeLocation } from "../document/tree.ts";

/** Campos de um nó (camada ou grupo). `undefined` = o campo não existe (é apagado ao aplicar). */
export type NodeFields = Record<string, unknown>;

export type StudioCommand = {
  /** Tipo estável, para testes e telemetria. */
  type: "patch" | "insert" | "remove" | "reorder" | "replace";
  /** Rótulo do histórico, em português ("Mover Título"). */
  label: string;
  apply(doc: StudioDocument): StudioDocument;
  revert(doc: StudioDocument): StudioDocument;
  /** Comandos seguidos com a mesma chave (dentro da janela do histórico) viram um passo. */
  mergeKey?: string;
  /** Junta este comando (anterior) com o seguinte de mesma chave. */
  merge?(next: StudioCommand): StudioCommand | null;
  /** Estimativa de memória (bytes) do que o comando guarda. */
  bytes: number;
};

function estimate(value: unknown): number {
  try {
    return 64 + 2 * JSON.stringify(value ?? null).length;
  } catch {
    return 1024;
  }
}

function setFields(node: StudioNode, fields: NodeFields): StudioNode {
  const next: Record<string, unknown> = { ...node };
  for (const [key, value] of Object.entries(fields)) {
    if (key === "id" || key === "type" || key === "children") throw new RangeError(`Campo "${key}" não pode ser alterado por patch.`);
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as StudioNode;
}

/** Valores atuais (antes) dos campos que `after` vai mudar. */
export function captureFields(node: StudioNode, keys: readonly string[]): NodeFields {
  const out: NodeFields = {};
  const record = node as unknown as Record<string, unknown>;
  for (const key of keys) out[key] = record[key] === undefined ? undefined : structuredClone(record[key]);
  return out;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type PatchCommand = StudioCommand & { type: "patch"; nodeId: string; pageIndex: number; before: NodeFields; after: NodeFields };

export function patchNodeCommand(input: { pageIndex?: number; nodeId: string; before: NodeFields; after: NodeFields; label: string; mergeKey?: string }): PatchCommand {
  const pageIndex = input.pageIndex ?? 0;
  const run = (doc: StudioDocument, fields: NodeFields) => {
    const nodes = pageNodes(doc, pageIndex);
    if (!findNode(nodes, input.nodeId)) throw new RangeError(`Camada "${input.nodeId}" não existe.`);
    return withPageNodes(doc, pageIndex, mapNode(nodes, input.nodeId, (node) => setFields(node, fields)));
  };
  const command: PatchCommand = {
    type: "patch",
    label: input.label,
    nodeId: input.nodeId,
    pageIndex,
    before: input.before,
    after: input.after,
    mergeKey: input.mergeKey,
    bytes: estimate(input.before) + estimate(input.after),
    apply: (doc) => run(doc, input.after),
    revert: (doc) => run(doc, input.before),
    merge(next) {
      if (next.type !== "patch") return null;
      const other = next as PatchCommand;
      if (other.nodeId !== input.nodeId || other.pageIndex !== pageIndex) return null;
      const before: NodeFields = { ...input.before };
      for (const [key, value] of Object.entries(other.before)) if (!(key in before)) before[key] = value;
      return patchNodeCommand({ pageIndex, nodeId: input.nodeId, before, after: { ...input.after, ...other.after }, label: next.label, mergeKey: next.mergeKey });
    },
  };
  return command;
}

/** Patch a partir do documento atual: captura o "antes" sozinho. Null se nada muda. */
export function patchFromDoc(doc: StudioDocument, nodeId: string, after: NodeFields, label: string, options: { pageIndex?: number; mergeKey?: string } = {}): PatchCommand | null {
  const pageIndex = options.pageIndex ?? 0;
  const node = findNode(pageNodes(doc, pageIndex), nodeId);
  if (!node) throw new RangeError(`Camada "${nodeId}" não existe.`);
  const before = captureFields(node, Object.keys(after));
  if (Object.keys(after).every((key) => sameValue(before[key], after[key]))) return null;
  return patchNodeCommand({ pageIndex, nodeId, before, after, label, mergeKey: options.mergeKey });
}

export function insertNodeCommand(input: { pageIndex?: number; node: StudioNode; location: NodeLocation; label: string }): StudioCommand {
  const pageIndex = input.pageIndex ?? 0;
  const node = structuredClone(input.node);
  return {
    type: "insert",
    label: input.label,
    bytes: estimate(node),
    apply: (doc) => withPageNodes(doc, pageIndex, insertNode(pageNodes(doc, pageIndex), input.location, structuredClone(node))),
    revert: (doc) => withPageNodes(doc, pageIndex, removeNode(pageNodes(doc, pageIndex), node.id).nodes),
  };
}

export function removeNodeCommand(doc: StudioDocument, nodeId: string, label: string, pageIndex = 0): StudioCommand {
  const nodes = pageNodes(doc, pageIndex);
  const node = findNode(nodes, nodeId);
  const location = locateNode(nodes, nodeId);
  if (!node || !location) throw new RangeError(`Camada "${nodeId}" não existe.`);
  const saved = structuredClone(node);
  return {
    type: "remove",
    label,
    bytes: estimate(saved),
    apply: (current) => withPageNodes(current, pageIndex, removeNode(pageNodes(current, pageIndex), nodeId).nodes),
    revert: (current) => withPageNodes(current, pageIndex, insertNode(pageNodes(current, pageIndex), location, structuredClone(saved))),
  };
}

export function reorderNodeCommand(doc: StudioDocument, nodeId: string, toIndex: number, label: string, pageIndex = 0): StudioCommand | null {
  const location = locateNode(pageNodes(doc, pageIndex), nodeId);
  if (!location) throw new RangeError(`Camada "${nodeId}" não existe.`);
  if (location.index === toIndex) return null;
  return {
    type: "reorder",
    label,
    bytes: 96,
    apply: (current) => withPageNodes(current, pageIndex, reorderNode(pageNodes(current, pageIndex), nodeId, toIndex)),
    revert: (current) => withPageNodes(current, pageIndex, reorderNode(pageNodes(current, pageIndex), nodeId, location.index)),
  };
}

/** Troca o documento inteiro (abrir template, restaurar versão) como um passo desfazível. */
export function replaceDocumentCommand(before: StudioDocument, after: StudioDocument, label: string): StudioCommand {
  return {
    type: "replace",
    label,
    bytes: estimate(before) + estimate(after),
    apply: () => after,
    revert: () => before,
  };
}
