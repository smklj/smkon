/**
 * Operações do documento de cena: o único jeito de mudá-lo.
 *
 * O editor e o agente de IA emitem operações; cada uma produz um documento novo
 * (o anterior não é alterado), revalidado inteiro por parseSceneDocument. Isso dá
 * desfazer/refazer (history.ts), um diff revisável para a IA e as travas:
 *   - camada `locked: "brand"`: só com `allowBrand` (owner/admin);
 *   - camada `locked: "position"`: texto e cores editáveis, posição e tamanho fixos.
 */
import { ValidationError } from "../http/errors.ts";
import { parseSceneDocument, parseSceneLayer } from "./schema.ts";
import type { CaptionTrack, FieldBinding, LayerLock, SceneDocument, SceneLayer, ScenePage, VideoClip, VideoTimeline } from "./types.ts";

export type ClipPatch = Partial<Pick<VideoClip, "start" | "in" | "duration" | "fit" | "volume">>;

/** Campos que uma atualização pode trocar (id e type nunca mudam). */
export type LayerPatch = { [key: string]: unknown };

export type SceneOperation =
  | { op: "layer.update"; pageId: string; layerId: string; patch: LayerPatch }
  | { op: "layer.add"; pageId: string; layer: SceneLayer; index?: number }
  | { op: "layer.remove"; pageId: string; layerId: string }
  | { op: "layer.move"; pageId: string; layerId: string; toIndex: number }
  | { op: "layer.lock"; pageId: string; layerId: string; locked: LayerLock | null }
  /** Liga (ou troca o vínculo de) uma camada de texto a um dado do produto, com o texto já formatado. */
  | { op: "layer.rebind"; pageId: string; layerId: string; bind: FieldBinding; text: string }
  | { op: "page.add"; page: ScenePage; index?: number }
  | { op: "page.remove"; pageId: string }
  | { op: "page.move"; pageId: string; toIndex: number }
  /** Vídeo (F4): linha do tempo. */
  | { op: "video.clip.add"; clip: VideoClip }
  | { op: "video.clip.update"; clipId: string; patch: ClipPatch }
  | { op: "video.clip.remove"; clipId: string }
  /** Troca a trilha inteira (cortar com a tesoura, juntar os clipes). */
  | { op: "video.clips.set"; clips: VideoClip[] }
  | { op: "video.update"; patch: { duration?: number; captions?: CaptionTrack | null } };

export type OperationOptions = {
  /** Permite mexer em camadas travadas como marca (owner/admin). */
  allowBrand?: boolean;
};

export class SceneOperationError extends ValidationError {
  constructor(message: string) {
    super(message);
    this.name = "SceneOperationError";
  }
}

const GEOMETRY_KEYS = new Set(["x", "y", "rotation", "width", "height", "scale"]);
const IMMUTABLE_KEYS = new Set(["id", "type", "locked", "bind"]);

function clone<T>(value: T): T {
  return structuredClone(value);
}

function findPage(doc: SceneDocument, pageId: string): ScenePage {
  const page = doc.pages.find((item) => item.id === pageId);
  if (!page) throw new SceneOperationError(`Página "${pageId}" não existe.`);
  return page;
}

function findLayerIndex(page: ScenePage, layerId: string): number {
  const index = page.layers.findIndex((item) => item.id === layerId);
  if (index < 0) throw new SceneOperationError(`Camada "${layerId}" não existe.`);
  return index;
}

function timelineOf(doc: SceneDocument): VideoTimeline {
  if (!doc.video) throw new SceneOperationError("Esta peça não é um vídeo.");
  return doc.video;
}

const CLIP_PATCH_KEYS = new Set(["start", "in", "duration", "fit", "volume"]);

function assertEditable(layer: SceneLayer, options: OperationOptions, action: string): void {
  if (layer.locked === "brand" && !options.allowBrand) {
    throw new SceneOperationError(`A camada "${layer.name ?? layer.id}" é da marca e está travada: ${action} exige owner ou admin.`);
  }
}

function clampIndex(index: number | undefined, length: number): number {
  if (index === undefined) return length;
  if (!Number.isInteger(index)) throw new SceneOperationError("Posição inválida.");
  return Math.max(0, Math.min(length, index));
}

function moveItem<T>(items: T[], from: number, to: number): void {
  const [item] = items.splice(from, 1);
  items.splice(Math.max(0, Math.min(items.length, to)), 0, item);
}

/** Aplica uma operação e devolve o documento novo, já validado. */
export function applyOperation(doc: SceneDocument, operation: SceneOperation, options: OperationOptions = {}): SceneDocument {
  const next = clone(doc);

  switch (operation.op) {
    case "layer.update": {
      const page = findPage(next, operation.pageId);
      const index = findLayerIndex(page, operation.layerId);
      const current = page.layers[index];
      assertEditable(current, options, "editar");
      const patch = operation.patch ?? {};
      for (const key of Object.keys(patch)) {
        if (IMMUTABLE_KEYS.has(key)) throw new SceneOperationError(`"${key}" não pode ser alterado por atualização.`);
        if (key === "text" && current.type === "text" && current.bind) {
          throw new SceneOperationError(`O texto de "${current.name ?? current.id}" vem dos dados do produto: atualize pelo produto em vez de digitar.`);
        }
        if (current.locked === "position" && GEOMETRY_KEYS.has(key) && !options.allowBrand) {
          throw new SceneOperationError(`A camada "${current.name ?? current.id}" tem posição travada.`);
        }
      }
      const merged: Record<string, unknown> = { ...current, ...clone(patch) };
      for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key];
      page.layers[index] = parseSceneLayer(merged, `camada ${current.id}`);
      break;
    }
    case "layer.add": {
      const page = findPage(next, operation.pageId);
      const layer = parseSceneLayer(clone(operation.layer), "nova camada");
      if (layer.locked === "brand" && !options.allowBrand) {
        throw new SceneOperationError("Só owner ou admin adiciona camadas travadas como marca.");
      }
      page.layers.splice(clampIndex(operation.index, page.layers.length), 0, layer);
      break;
    }
    case "layer.remove": {
      const page = findPage(next, operation.pageId);
      const index = findLayerIndex(page, operation.layerId);
      assertEditable(page.layers[index], options, "remover");
      const follower = page.layers.find((item) => item.type === "rect" && item.fitText?.layerId === operation.layerId);
      if (follower) {
        const target = page.layers[index];
        throw new SceneOperationError(
          `"${follower.name ?? follower.id}" acompanha o texto "${target.name ?? target.id}": remova "${follower.name ?? follower.id}" primeiro.`,
        );
      }
      page.layers.splice(index, 1);
      break;
    }
    case "layer.move": {
      const page = findPage(next, operation.pageId);
      const index = findLayerIndex(page, operation.layerId);
      assertEditable(page.layers[index], options, "reordenar");
      moveItem(page.layers, index, clampIndex(operation.toIndex, page.layers.length - 1));
      break;
    }
    case "layer.lock": {
      const page = findPage(next, operation.pageId);
      const index = findLayerIndex(page, operation.layerId);
      const layer = page.layers[index];
      if ((layer.locked === "brand" || operation.locked === "brand") && !options.allowBrand) {
        throw new SceneOperationError("Só owner ou admin trava ou destrava camadas da marca.");
      }
      // Mesma regra do servidor (locks.ts): qualquer um trava a posição; só owner/admin destrava.
      if (layer.locked === "position" && operation.locked !== "position" && !options.allowBrand) {
        throw new SceneOperationError(`A trava da camada "${layer.name ?? layer.id}" só pode ser removida por owner ou admin.`);
      }
      if (operation.locked === null) delete layer.locked;
      else layer.locked = operation.locked;
      break;
    }
    case "layer.rebind": {
      const page = findPage(next, operation.pageId);
      const index = findLayerIndex(page, operation.layerId);
      const current = page.layers[index];
      assertEditable(current, options, "ligar a dados");
      if (current.type !== "text") throw new SceneOperationError("Só camadas de texto se ligam a dados do produto.");
      page.layers[index] = parseSceneLayer({ ...current, bind: clone(operation.bind), text: operation.text }, `camada ${current.id}`);
      break;
    }
    case "video.clip.add": {
      const timeline = timelineOf(next);
      if (timeline.clips.some((clip) => clip.id === operation.clip.id)) throw new SceneOperationError(`Clipe "${operation.clip.id}" já existe.`);
      timeline.clips.push(clone(operation.clip));
      break;
    }
    case "video.clip.update": {
      const timeline = timelineOf(next);
      const clip = timeline.clips.find((item) => item.id === operation.clipId);
      if (!clip) throw new SceneOperationError(`Clipe "${operation.clipId}" não existe.`);
      for (const [key, value] of Object.entries(operation.patch)) {
        if (!CLIP_PATCH_KEYS.has(key)) throw new SceneOperationError(`"${key}" não pode ser alterado no clipe.`);
        if (value === undefined) delete (clip as Record<string, unknown>)[key];
        else (clip as Record<string, unknown>)[key] = value;
      }
      break;
    }
    case "video.clip.remove": {
      const timeline = timelineOf(next);
      const index = timeline.clips.findIndex((item) => item.id === operation.clipId);
      if (index < 0) throw new SceneOperationError(`Clipe "${operation.clipId}" não existe.`);
      timeline.clips.splice(index, 1);
      break;
    }
    case "video.clips.set": {
      timelineOf(next).clips = clone(operation.clips);
      break;
    }
    case "video.update": {
      const timeline = timelineOf(next);
      if (operation.patch.duration !== undefined) timeline.duration = operation.patch.duration;
      if (operation.patch.captions === null) delete timeline.captions;
      else if (operation.patch.captions !== undefined) timeline.captions = clone(operation.patch.captions);
      break;
    }
    case "page.add": {
      next.pages.splice(clampIndex(operation.index, next.pages.length), 0, clone(operation.page));
      break;
    }
    case "page.remove": {
      const index = next.pages.findIndex((item) => item.id === operation.pageId);
      if (index < 0) throw new SceneOperationError(`Página "${operation.pageId}" não existe.`);
      if (!options.allowBrand && next.pages[index].layers.some((layer) => layer.locked === "brand")) {
        throw new SceneOperationError("A página tem camadas da marca: remover exige owner ou admin.");
      }
      next.pages.splice(index, 1);
      break;
    }
    case "page.move": {
      const index = next.pages.findIndex((item) => item.id === operation.pageId);
      if (index < 0) throw new SceneOperationError(`Página "${operation.pageId}" não existe.`);
      moveItem(next.pages, index, clampIndex(operation.toIndex, next.pages.length - 1));
      break;
    }
    default:
      throw new SceneOperationError("Operação desconhecida.");
  }

  // Editado à mão: as camadas passam a ser a verdade, não os parâmetros do template.
  if (next.template && !operation.op.startsWith("video.")) next.template.detached = true;
  return parseSceneDocument(next);
}

/** Aplica várias operações em ordem; se uma falhar, nada é aplicado. */
export function applyOperations(doc: SceneDocument, operations: readonly SceneOperation[], options: OperationOptions = {}): SceneDocument {
  return operations.reduce((current, operation) => applyOperation(current, operation, options), doc);
}
