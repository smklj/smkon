/**
 * Diff revisável entre duas versões do documento de cena (F5).
 *
 * A pessoa vê, em português, o que o ajuste automático mudaria: tamanho da peça,
 * páginas e camadas incluídas, removidas, reordenadas ou alteradas (com os campos).
 * Função pura: o editor mostra a lista e os testes conferem sem navegador.
 */
import type { SceneDocument, SceneLayer } from "../types.ts";

export type SceneChangeKind =
  | "doc.resize"
  | "page.add"
  | "page.remove"
  | "page.move"
  | "layer.add"
  | "layer.remove"
  | "layer.move"
  | "layer.update"
  | "video.update";

export type SceneChange = {
  kind: SceneChangeKind;
  pageId?: string;
  layerId?: string;
  /** Campos alterados (layer.update / video.update), em ordem alfabética. */
  fields?: string[];
  /** Frase pronta para a lista de revisão. */
  label: string;
};

const LAYER_TYPE_LABEL: Record<SceneLayer["type"], string> = {
  text: "Texto",
  rect: "Forma",
  image: "Imagem",
  brand: "Elemento da marca",
};

const FIELD_LABEL: Record<string, string> = {
  x: "posição",
  y: "posição",
  rotation: "rotação",
  width: "tamanho",
  height: "tamanho",
  scale: "tamanho",
  size: "tamanho da fonte",
  text: "texto",
  bind: "dado do produto",
  color: "cor",
  fill: "cor",
  stroke: "contorno",
  opacity: "opacidade",
  hidden: "visibilidade",
  locked: "trava",
  props: "ajustes da marca",
  fitText: "ajuste ao texto",
  time: "tempo na tela",
};

/** JSON estável (chaves ordenadas) para comparar sem depender da ordem das chaves. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function layerName(layer: SceneLayer): string {
  const short = (text: string) => (text.length > 24 ? `${text.slice(0, 24).trimEnd()}…` : text);
  const name = layer.name?.trim() || (layer.type === "text" ? short(layer.text) : layer.id);
  return `${LAYER_TYPE_LABEL[layer.type]} “${name}”`;
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => stable(before[key]) !== stable(after[key])).sort();
}

function describeFields(fields: string[]): string {
  const labels = [...new Set(fields.map((field) => FIELD_LABEL[field] ?? field))];
  return labels.join(", ");
}

/** Posições que formam a maior subsequência crescente (O(n²); páginas têm até 120 camadas). */
function longestIncreasing(values: number[]): Set<number> {
  const length = values.map(() => 1);
  const previous = values.map(() => -1);
  let best = -1;
  for (let i = 0; i < values.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (values[j] < values[i] && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        previous[i] = j;
      }
    }
    if (best < 0 || length[i] > length[best]) best = i;
  }
  const out = new Set<number>();
  for (let i = best; i >= 0; i = previous[i]) out.add(i);
  return out;
}

/** Lista de mudanças de `before` para `after`. Vazia = nada muda. */
export function diffScenes(before: SceneDocument, after: SceneDocument): SceneChange[] {
  const changes: SceneChange[] = [];
  const multiPage = before.pages.length > 1 || after.pages.length > 1;

  if (before.width !== after.width || before.height !== after.height) {
    changes.push({
      kind: "doc.resize",
      label: `Tamanho da peça: ${before.width}×${before.height} → ${after.width}×${after.height}`,
    });
  }

  const beforePages = new Map(before.pages.map((page, index) => [page.id, { page, index }]));
  const afterPages = new Map(after.pages.map((page, index) => [page.id, { page, index }]));

  for (const [id, { index }] of afterPages) {
    if (!beforePages.has(id)) changes.push({ kind: "page.add", pageId: id, label: `Página ${index + 1} incluída` });
  }
  for (const [id, { index }] of beforePages) {
    if (!afterPages.has(id)) changes.push({ kind: "page.remove", pageId: id, label: `Página ${index + 1} removida` });
  }

  for (const [id, { page: oldPage, index: oldIndex }] of beforePages) {
    const current = afterPages.get(id);
    if (!current) continue;
    const { page: newPage, index: newIndex } = current;
    const where = multiPage ? ` (página ${newIndex + 1})` : "";
    if (oldIndex !== newIndex) {
      changes.push({ kind: "page.move", pageId: id, label: `Página ${oldIndex + 1} passa a ser a ${newIndex + 1}` });
    }

    const oldLayers = new Map(oldPage.layers.map((layer, index) => [layer.id, { layer, index }]));
    const newLayers = new Map(newPage.layers.map((layer, index) => [layer.id, { layer, index }]));

    for (const [layerId, { layer }] of newLayers) {
      if (!oldLayers.has(layerId)) {
        changes.push({ kind: "layer.add", pageId: id, layerId, label: `${layerName(layer)} incluído${where}` });
      }
    }
    for (const [layerId, { layer }] of oldLayers) {
      if (!newLayers.has(layerId)) {
        changes.push({ kind: "layer.remove", pageId: id, layerId, label: `${layerName(layer)} removido${where}` });
      }
    }

    // Ordem relativa das camadas que continuam (frente/trás): só as que saíram da maior
    // sequência em comum contam como movidas, para uma troca não marcar a página inteira.
    const keptOld = oldPage.layers.filter((layer) => newLayers.has(layer.id)).map((layer) => layer.id);
    const keptNew = newPage.layers.filter((layer) => oldLayers.has(layer.id)).map((layer) => layer.id);
    const stay = longestIncreasing(keptNew.map((layerId) => keptOld.indexOf(layerId)));
    keptNew.forEach((layerId, position) => {
      if (stay.has(position)) return;
      const layer = newLayers.get(layerId)!.layer;
      changes.push({ kind: "layer.move", pageId: id, layerId, label: `${layerName(layer)} muda de camada (frente/trás)${where}` });
    });

    for (const [layerId, { layer: oldLayer }] of oldLayers) {
      const next = newLayers.get(layerId);
      if (!next) continue;
      const fields = changedFields(oldLayer as unknown as Record<string, unknown>, next.layer as unknown as Record<string, unknown>);
      if (fields.length === 0) continue;
      changes.push({
        kind: "layer.update",
        pageId: id,
        layerId,
        fields,
        label: `${layerName(next.layer)}: ${describeFields(fields)}${where}`,
      });
    }
  }

  if (before.video || after.video) {
    const fields = changedFields(
      (before.video ?? {}) as unknown as Record<string, unknown>,
      (after.video ?? {}) as unknown as Record<string, unknown>,
    );
    if (fields.length > 0) {
      const seconds = (value: number | undefined) => `${(value ?? 0).toFixed(1).replace(".", ",")} s`;
      const describe = (field: string): string => {
        if (field === "clips") return `clipes (${before.video?.clips.length ?? 0} → ${after.video?.clips.length ?? 0})`;
        if (field === "duration") return `duração (${seconds(before.video?.duration)} → ${seconds(after.video?.duration)})`;
        if (field === "captions") {
          const from = before.video?.captions?.words.length ?? 0;
          const to = after.video?.captions?.words.length ?? 0;
          return from === to ? "legenda (tempo das palavras)" : `legenda (${from} → ${to} palavras)`;
        }
        return field;
      };
      changes.push({
        kind: "video.update",
        fields,
        label: `Vídeo: ${fields.map(describe).join(", ")}`,
      });
    }
  }

  return changes;
}
