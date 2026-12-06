/**
 * Validação estrita do StudioDocument v2.
 *
 * Estratégia: a árvore de nós é aberta (grupos achatados em ordem de pintura) e os
 * campos exclusivos da v2 são separados; o resultado passa pelo parser do v1
 * (parseSceneDocument), que continua sendo a única fonte das regras de camada, página,
 * vínculos de produto, linha do tempo e limites. Depois a árvore é remontada com as
 * camadas normalizadas e os campos v2 validados aqui. Assim uma regra nova do v1 vale
 * na v2 automaticamente, e nenhuma chave desconhecida é gravada.
 */
import { ValidationError } from "../../http/errors.ts";
import { isPlainObject, isUuid } from "../../validation/fields.ts";
import { parseSceneDocument, SCENE_ID_PATTERN, SCENE_LIMITS, utf8Bytes } from "../../scene/schema.ts";
import type { SceneLayer } from "../../scene/types.ts";
import {
  ADJUSTMENT_RANGES,
  BLEND_MODES,
  STUDIO_SCHEMA,
  type Adjustment,
  type AdjustmentType,
  type BlendMode,
  type LayerMask,
  type StudioDocument,
  type StudioGroup,
  type StudioLayer,
  type StudioLayerExtras,
  type StudioNode,
  type StudioPage,
} from "./types.ts";

export const STUDIO_LIMITS = {
  /** Mesmo teto do v1: o documento vai para a mesma coluna (content_items.scene). */
  maxBytes: SCENE_LIMITS.maxBytes,
  /** Grupo dentro de grupo, até esta profundidade (1 = grupo na raiz da página). */
  maxGroupDepth: 4,
  maxGroupsPerPage: 60,
  maxAdjustments: 24,
} as const;

const DOC_KEYS = ["schema", "kind", "width", "height", "template", "pages", "video"] as const;
const GROUP_KEYS = ["type", "id", "name", "hidden", "locked", "opacity", "blendMode", "children"] as const;
const EXTRA_KEYS = ["blendMode", "adjustments", "mask"] as const;
const LOCKS = ["brand", "position"] as const;
const ADJUSTMENT_TYPES = Object.keys(ADJUSTMENT_RANGES) as AdjustmentType[];

type Raw = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new ValidationError(`Documento do estúdio inválido em ${path}: ${message}`);
}

function object(value: unknown, path: string): Raw {
  if (!isPlainObject(value)) fail(path, "esperado um objeto.");
  return value as Raw;
}

function onlyKeys(raw: Raw, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) fail(path, `campo desconhecido "${key}".`);
  }
}

function nodeId(value: unknown, path: string): string {
  if (typeof value !== "string" || !SCENE_ID_PATTERN.test(value)) fail(path, "id deve usar a-z, 0-9 e hífen.");
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "esperado true ou false.");
  return value;
}

function blendMode(value: unknown, path: string): BlendMode {
  if (typeof value !== "string" || !(BLEND_MODES as readonly string[]).includes(value)) {
    fail(path, `modo de mesclagem desconhecido; use um de: ${BLEND_MODES.join(", ")}.`);
  }
  return value as BlendMode;
}

function adjustments(value: unknown, path: string): Adjustment[] {
  if (!Array.isArray(value)) fail(path, "esperada uma lista.");
  if (value.length > STUDIO_LIMITS.maxAdjustments) fail(path, `no máximo ${STUDIO_LIMITS.maxAdjustments} ajustes.`);
  const ids = new Set<string>();
  return value.map((item, index) => {
    const itemPath = `${path}[${index}]`;
    const raw = object(item, itemPath);
    onlyKeys(raw, ["id", "type", "value", "enabled"], itemPath);
    const id = nodeId(raw.id, `${itemPath}.id`);
    if (ids.has(id)) fail(path, `id de ajuste repetido "${id}".`);
    ids.add(id);
    if (typeof raw.type !== "string" || !(ADJUSTMENT_TYPES as string[]).includes(raw.type)) {
      fail(`${itemPath}.type`, `ajuste desconhecido; use um de: ${ADJUSTMENT_TYPES.join(", ")}.`);
    }
    const type = raw.type as AdjustmentType;
    const [min, max] = ADJUSTMENT_RANGES[type];
    if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) fail(`${itemPath}.value`, "esperado um número.");
    if (raw.value < min || raw.value > max) fail(`${itemPath}.value`, `fora do intervalo ${min}..${max}.`);
    return { id, type, value: Math.round(raw.value * 100) / 100, enabled: bool(raw.enabled, `${itemPath}.enabled`) };
  });
}

function mask(value: unknown, path: string): LayerMask {
  const raw = object(value, path);
  onlyKeys(raw, ["assetId", "inverted", "disabled"], path);
  if (!isUuid(raw.assetId)) fail(`${path}.assetId`, "máscara da biblioteca inválida.");
  const result: LayerMask = { assetId: raw.assetId };
  if (raw.inverted !== undefined && bool(raw.inverted, `${path}.inverted`)) result.inverted = true;
  if (raw.disabled !== undefined && bool(raw.disabled, `${path}.disabled`)) result.disabled = true;
  return result;
}

/** Forma canônica: "normal" e pilha vazia equivalem a ausentes e não são gravados. */
function extras(raw: Raw, path: string): StudioLayerExtras {
  const result: StudioLayerExtras = {};
  if (raw.blendMode !== undefined) {
    const mode = blendMode(raw.blendMode, `${path}.blendMode`);
    if (mode !== "normal") result.blendMode = mode;
  }
  if (raw.adjustments !== undefined) {
    const list = adjustments(raw.adjustments, `${path}.adjustments`);
    if (list.length > 0) result.adjustments = list;
  }
  if (raw.mask !== undefined) result.mask = mask(raw.mask, `${path}.mask`);
  return result;
}

/** Esqueleto da árvore com as camadas substituídas por índices da lista achatada. */
type Skeleton =
  | { kind: "layer"; index: number; extras: StudioLayerExtras }
  | { kind: "group"; group: Omit<StudioGroup, "children">; children: Skeleton[] };

type PageScan = { id: unknown; flat: Raw[]; tree: Skeleton[]; groupIds: string[] };

function scanNodes(value: unknown, path: string, depth: number, scan: PageScan): Skeleton[] {
  if (!Array.isArray(value)) fail(path, "esperada uma lista.");
  return value.map((item, index): Skeleton => {
    const itemPath = `${path}[${index}]`;
    const raw = object(item, itemPath);
    if (raw.type === "group") {
      if (depth >= STUDIO_LIMITS.maxGroupDepth) fail(itemPath, `grupos aninhados além de ${STUDIO_LIMITS.maxGroupDepth} níveis.`);
      onlyKeys(raw, GROUP_KEYS, itemPath);
      const group: Omit<StudioGroup, "children"> = { type: "group", id: nodeId(raw.id, `${itemPath}.id`) };
      if (raw.name !== undefined) {
        if (typeof raw.name !== "string" || raw.name.length > 80) fail(`${itemPath}.name`, "texto de até 80 caracteres.");
        group.name = raw.name;
      }
      if (raw.hidden !== undefined) group.hidden = bool(raw.hidden, `${itemPath}.hidden`);
      if (raw.locked !== undefined) {
        if (typeof raw.locked !== "string" || !(LOCKS as readonly string[]).includes(raw.locked)) {
          fail(`${itemPath}.locked`, `use um de: ${LOCKS.join(", ")}.`);
        }
        group.locked = raw.locked as StudioGroup["locked"];
      }
      if (raw.opacity !== undefined) {
        if (typeof raw.opacity !== "number" || !Number.isFinite(raw.opacity) || raw.opacity < 0 || raw.opacity > 1) {
          fail(`${itemPath}.opacity`, "fora do intervalo 0..1.");
        }
        group.opacity = raw.opacity;
      }
      if (raw.blendMode !== undefined) {
        const mode = blendMode(raw.blendMode, `${itemPath}.blendMode`);
        if (mode !== "normal") group.blendMode = mode;
      }
      if (!Array.isArray(raw.children) || raw.children.length === 0) fail(`${itemPath}.children`, "grupo precisa de ao menos um item.");
      scan.groupIds.push(group.id);
      if (scan.groupIds.length > STUDIO_LIMITS.maxGroupsPerPage) fail(path, `no máximo ${STUDIO_LIMITS.maxGroupsPerPage} grupos por página.`);
      return { kind: "group", group, children: scanNodes(raw.children, `${itemPath}.children`, depth + 1, scan) };
    }
    const layer: Raw = { ...raw };
    for (const key of EXTRA_KEYS) delete layer[key];
    scan.flat.push(layer);
    return { kind: "layer", index: scan.flat.length - 1, extras: extras(raw, itemPath) };
  });
}

function rebuild(tree: Skeleton[], layers: SceneLayer[]): StudioNode[] {
  return tree.map((node): StudioNode => {
    if (node.kind === "group") return { ...node.group, children: rebuild(node.children, layers) };
    return { ...layers[node.index], ...node.extras } as StudioLayer;
  });
}

/** Camadas da página em ordem de pintura (grupos abertos), sem os grupos. */
export function flattenLayers(nodes: readonly StudioNode[]): StudioLayer[] {
  const out: StudioLayer[] = [];
  const walk = (list: readonly StudioNode[]) => {
    for (const node of list) {
      if (node.type === "group") walk(node.children);
      else out.push(node);
    }
  };
  walk(nodes);
  return out;
}

/** Valida e normaliza um StudioDocument v2. */
export function parseStudioDocument(value: unknown): StudioDocument {
  const raw = object(value, "documento");
  onlyKeys(raw, DOC_KEYS, "documento");
  if (raw.schema !== STUDIO_SCHEMA) fail("documento.schema", `versão esperada: ${STUDIO_SCHEMA}.`);
  if (!Array.isArray(raw.pages)) fail("documento.pages", "esperada uma lista.");
  if (raw.pages.length > SCENE_LIMITS.maxPages) fail("documento.pages", `no máximo ${SCENE_LIMITS.maxPages} páginas.`);

  const scans: PageScan[] = raw.pages.map((item, index) => {
    const path = `documento.pages[${index}]`;
    const page = object(item, path);
    onlyKeys(page, ["id", "nodes"], path);
    const scan: PageScan = { id: page.id, flat: [], tree: [], groupIds: [] };
    scan.tree = scanNodes(page.nodes, `${path}.nodes`, 0, scan);
    return scan;
  });

  // Regras do v1 (camadas, ids, fitText, vínculos, tempo, vídeo, template, tamanho).
  const candidate: Raw = { schema: 1, kind: raw.kind, width: raw.width, height: raw.height };
  if (raw.template !== undefined) candidate.template = raw.template;
  candidate.pages = scans.map((scan) => ({ id: scan.id, layers: scan.flat }));
  if (raw.video !== undefined) candidate.video = raw.video;
  let v1;
  try {
    v1 = parseSceneDocument(candidate);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    // O índice de "layers[n]" conta as camadas com os grupos abertos, em ordem de pintura.
    throw new ValidationError(`${error.message} (camadas contadas em ordem de pintura, com os grupos abertos)`);
  }

  const pages: StudioPage[] = v1.pages.map((page, index) => {
    const scan = scans[index];
    const layerIds = new Set(page.layers.map((layer) => layer.id));
    const seen = new Set<string>();
    for (const id of scan.groupIds) {
      if (layerIds.has(id) || seen.has(id)) fail(`documento.pages[${index}].nodes`, `id repetido "${id}".`);
      seen.add(id);
    }
    return { id: page.id, nodes: rebuild(scan.tree, page.layers) };
  });

  const doc: StudioDocument = {
    schema: STUDIO_SCHEMA,
    kind: v1.kind,
    width: v1.width,
    height: v1.height,
    ...(v1.template ? { template: v1.template } : {}),
    pages,
    ...(v1.video ? { video: v1.video } : {}),
  };
  if (utf8Bytes(JSON.stringify(doc)) > STUDIO_LIMITS.maxBytes) fail("documento", "maior que 256 KB.");
  return doc;
}
