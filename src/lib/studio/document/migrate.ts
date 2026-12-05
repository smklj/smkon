/**
 * Versões do documento do estúdio (ADR-004).
 *
 * - v1 → v2: automática e sem perda (cada camada vira um nó da página).
 * - v2 → v1: projeção para o renderizador e a publicação atuais. Só acontece quando
 *   o resultado é visualmente idêntico; caso contrário devolve a lista do que o v1
 *   não sabe desenhar (nunca descarta efeito em silêncio). O projeto salvo continua v2.
 * - JSON: abrir aceita v1 ou v2 e sempre devolve v2 validado; salvar serializa a forma
 *   canônica (mesmo documento → mesma string).
 */
import { ValidationError } from "../../http/errors.ts";
import { isPlainObject } from "../../validation/fields.ts";
import { parseSceneDocument } from "../../scene/schema.ts";
import { SCENE_SCHEMA, type SceneDocument, type SceneLayer } from "../../scene/types.ts";
import { parseStudioDocument } from "./schema.ts";
import { STUDIO_SCHEMA, type StudioDocument, type StudioNode } from "./types.ts";

/** Converte um SceneDocument v1 (já validado ou não) em StudioDocument v2 validado. */
export function migrateSceneToStudio(value: unknown): StudioDocument {
  const v1 = parseSceneDocument(value);
  return parseStudioDocument({
    schema: STUDIO_SCHEMA,
    kind: v1.kind,
    width: v1.width,
    height: v1.height,
    ...(v1.template ? { template: v1.template } : {}),
    pages: v1.pages.map((page) => ({ id: page.id, nodes: page.layers.map((layer) => ({ ...layer })) })),
    ...(v1.video ? { video: v1.video } : {}),
  });
}

export type ProjectionResult = { ok: true; doc: SceneDocument } | { ok: false; issues: string[] };

const EPSILON = 1e-9;

/**
 * Projeta um v2 em v1. Regras para não mudar nenhum pixel:
 * - grupo só some se não tiver opacidade < 1, mesclagem ou trava (são efeitos do
 *   composto do grupo, não dos filhos); grupo oculto oculta os filhos;
 * - camada com mesclagem diferente de "normal", ajuste ligado ou máscara ativa bloqueia;
 * - ajuste desligado e máscara desligada não aparecem no render e são omitidos.
 */
export function projectStudioToScene(value: unknown): ProjectionResult {
  const doc = parseStudioDocument(value);
  const issues: string[] = [];

  const flatten = (nodes: readonly StudioNode[], pageId: string, hiddenByGroup: boolean, out: SceneLayer[]) => {
    for (const node of nodes) {
      if (node.type === "group") {
        const where = `página "${pageId}", grupo "${node.id}"`;
        if (node.opacity !== undefined && node.opacity < 1 - EPSILON) issues.push(`${where}: opacidade do grupo.`);
        if (node.blendMode) issues.push(`${where}: mesclagem "${node.blendMode}".`);
        if (node.locked) issues.push(`${where}: trava "${node.locked}" no grupo.`);
        flatten(node.children, pageId, hiddenByGroup || node.hidden === true, out);
        continue;
      }
      const { blendMode, adjustments, mask, ...layer } = node;
      const where = `página "${pageId}", camada "${node.id}"`;
      if (blendMode) issues.push(`${where}: mesclagem "${blendMode}".`);
      const active = (adjustments ?? []).filter((item) => item.enabled);
      if (active.length > 0) issues.push(`${where}: ${active.length} ajuste(s) ligado(s).`);
      if (mask && !mask.disabled) issues.push(`${where}: máscara ativa.`);
      out.push(hiddenByGroup ? ({ ...layer, hidden: true } as SceneLayer) : (layer as SceneLayer));
    }
  };

  const pages = doc.pages.map((page) => {
    const layers: SceneLayer[] = [];
    flatten(page.nodes, page.id, false, layers);
    return { id: page.id, layers };
  });
  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    doc: parseSceneDocument({
      schema: SCENE_SCHEMA,
      kind: doc.kind,
      width: doc.width,
      height: doc.height,
      ...(doc.template ? { template: doc.template } : {}),
      pages,
      ...(doc.video ? { video: doc.video } : {}),
    }),
  };
}

/** Abre um documento de qualquer versão suportada e devolve v2 validado. */
export function openStudioDocument(value: unknown): StudioDocument {
  if (!isPlainObject(value)) throw new ValidationError("Projeto inválido: esperado um objeto JSON.");
  const schema = (value as Record<string, unknown>).schema;
  if (schema === SCENE_SCHEMA) return migrateSceneToStudio(value);
  if (schema === STUDIO_SCHEMA) return parseStudioDocument(value);
  throw new ValidationError(`Projeto inválido: versão ${JSON.stringify(schema)} não suportada (aceitas: 1 e 2).`);
}

/** Lê o texto de um arquivo de projeto (.json). */
export function parseStudioJson(text: string): StudioDocument {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ValidationError("Projeto inválido: o arquivo não é um JSON válido.");
  }
  return openStudioDocument(value);
}

/** Forma canônica em texto: validar antes garante chaves conhecidas e ordem estável. */
export function serializeStudioDocument(doc: StudioDocument): string {
  return JSON.stringify(parseStudioDocument(doc));
}
