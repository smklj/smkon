/**
 * Ajustes automáticos do documento de cena (F5): Planner → Executor → Verifier.
 *
 * Sem modelo de linguagem e sem custo: cada ação é uma regra conhecida e explicável.
 *   - Planner: a ação lê a peça e devolve operações (operations.ts) ou, quando o
 *     template da marca redesenha a peça inteira, o documento novo.
 *   - Executor: aplica as operações numa cópia; a peça aberta não muda.
 *   - Verifier (verify.ts): formato, travas, vínculos com o produto, idade da evidência.
 * O resultado é uma proposta com o diff (diff.ts). Só a pessoa aplica, e aplicar só
 * muda o rascunho: publicar continua exigindo aprovação da versão exata (content_hash).
 *
 * Ações: adaptar formato, atualizar dados do produto, área segura (F5) e cortes
 * automáticos do vídeo (Fábrica R4: silêncios, respiros, retakes e mudança de cena).
 *
 * O Planner é uma interface: um modelo de IA pode ser ligado depois como mais uma
 * ação, passando pelo mesmo Executor e Verifier. Hoje não há nenhum ligado.
 */
import { planAutoCuts, type AutoCutsAnalysis, type CutRange, type SceneSplit } from "../../factory/cuts.ts";
import { refreshBindings, type BindingData, type LatestEvidence } from "../bindings.ts";
import { BRAND_ELEMENTS } from "../elements.ts";
import { round1, sceneFormatOf, SCENE_FORMATS, type Box, type SceneFormat } from "../geometry.ts";
import { applyOperations, type SceneOperation } from "../operations.ts";
import { parseSceneDocument } from "../schema.ts";
import { reformatScene } from "../templates/index.ts";
import type { SceneDocument, SceneLayer } from "../types.ts";
import { diffScenes, type SceneChange } from "./diff.ts";
import { hasErrors, verifyScene, type SceneCheck } from "./verify.ts";

export { diffScenes, type SceneChange } from "./diff.ts";
export { hasErrors, PRICE_EVIDENCE_MAX_AGE_DAYS, verifyScene, type SceneCheck } from "./verify.ts";

export type AssistActionId = "reformat" | "refresh-product" | "safe-area" | "auto-cuts";

/** Entrada de cada ação (o que o editor já sabe ou mede). */
export type AssistInput =
  | { action: "reformat"; format: SceneFormat }
  | { action: "refresh-product"; data: BindingData; latest: LatestEvidence }
  /** Caixas medidas no SVG desenhado, por `${pageId}/${layerId}` (texto e marca não têm largura no documento). */
  | { action: "safe-area"; boxes: Record<string, Box> }
  /** Fábrica R4: medições do vídeo montado (energia do áudio e quadros amostrados), feitas no navegador. */
  | { action: "auto-cuts"; analysis: AutoCutsAnalysis };

/** Trechos da proposta de cortes (R4), para a lista de revisão e para ouvir cada um. */
export type AssistSegments = { cuts: CutRange[]; splits: SceneSplit[]; removedSeconds: number };

export type AssistContext = {
  allowBrand: boolean;
  bindingData?: BindingData;
  now?: Date;
};

/** Plano: operações (preferido) ou documento inteiro vindo do template da marca. */
export type AssistPlan = {
  operations?: SceneOperation[];
  doc?: SceneDocument;
  /** Observações do plano (o que ficou de fora e por quê). */
  notes: string[];
  segments?: AssistSegments;
};

export type AssistProposal = {
  action: AssistActionId;
  title: string;
  /** Documento proposto (igual ao atual se não houver mudança ou se o plano falhou). */
  doc: SceneDocument;
  operations: SceneOperation[] | null;
  changes: SceneChange[];
  checks: SceneCheck[];
  notes: string[];
  /** true = há mudança e nenhuma checagem com erro: o botão Aplicar fica liberado. */
  applicable: boolean;
  /** Só na proposta de cortes (R4). */
  segments?: AssistSegments;
};

export const ASSIST_ACTIONS: Record<AssistActionId, { title: string; description: string }> = {
  reformat: {
    title: "Adaptar formato",
    description: "Refaz a peça em outra proporção (pelo template da marca quando existe) e mostra o que muda antes de aplicar.",
  },
  "refresh-product": {
    title: "Atualizar dados do produto",
    description: "Troca preço, fonte e avaliação ligados pela evidência verificada mais recente de cada produto.",
  },
  "safe-area": {
    title: "Trazer para a área segura",
    description: "Move textos e selos que encostam na borda ou ficam sob a interface do app para dentro da área segura.",
  },
  "auto-cuts": {
    title: "Cortes automáticos",
    description: "Tira silêncios, respiros longos e retakes e divide os clipes nas mudanças de cena; legenda e textos acompanham o tempo novo.",
  },
};

/* ---------------- área segura ---------------- */

export type SafeArea = { top: number; right: number; bottom: number; left: number };

/**
 * Margens do SMKON, em pixels do documento no tamanho de referência (1080 de largura).
 * Feed: 5% em volta. Stories/Reels: topo e base maiores, onde ficam nome do perfil,
 * legenda e botões do app. Ajustáveis aqui sem mudar mais nada.
 */
export const SAFE_AREA: Record<SceneFormat, SafeArea> = {
  "1:1": { top: 54, right: 54, bottom: 54, left: 54 },
  "4:5": { top: 54, right: 54, bottom: 54, left: 54 },
  "9:16": { top: 250, right: 60, bottom: 420, left: 60 },
};

/** Área segura do documento (escala pela largura; proporção fora da lista usa 5%). */
export function safeAreaOf(doc: Pick<SceneDocument, "width" | "height">): Box {
  const format = sceneFormatOf(doc);
  const s = format ? doc.width / SCENE_FORMATS[format].width : 1;
  const margin = format
    ? SAFE_AREA[format]
    : { top: doc.height * 0.05, right: doc.width * 0.05, bottom: doc.height * 0.05, left: doc.width * 0.05 };
  const left = margin.left * s;
  const top = margin.top * s;
  return { x: left, y: top, width: doc.width - left - margin.right * s, height: doc.height - top - margin.bottom * s };
}

/** Fundo, foto ou forma que cobre a maior parte da peça: fica onde está (sangra de propósito). */
function isBackdrop(layer: SceneLayer, box: Box, doc: SceneDocument): boolean {
  if (layer.type === "brand" && BRAND_ELEMENTS[layer.element]?.fullBleed) return true;
  if (layer.type === "text") return false;
  return box.width * box.height >= doc.width * doc.height * 0.5;
}

function planSafeArea(doc: SceneDocument, boxes: Record<string, Box>): AssistPlan {
  const area = safeAreaOf(doc);
  const operations: SceneOperation[] = [];
  const notes: string[] = [];

  for (const page of doc.pages) {
    const moved = new Map<string, { dx: number; dy: number }>();
    for (const layer of page.layers) {
      const box = boxes[`${page.id}/${layer.id}`];
      if (!box || layer.hidden || isBackdrop(layer, box, doc)) continue;
      // Selo que acompanha um texto anda junto com ele (tratado abaixo).
      if (layer.type === "rect" && layer.fitText) continue;
      const outside = box.x < area.x || box.y < area.y || box.x + box.width > area.x + area.width || box.y + box.height > area.y + area.height;
      if (!outside) continue;
      const name = layer.name ?? layer.id;
      // Marca: a posição vem do template oficial; nem owner/admin tem a camada movida por regra automática.
      if (layer.locked) {
        notes.push(`“${name}” está fora da área segura, mas é travado (${layer.locked === "brand" ? "marca" : "posição"}): ficou como está.`);
        continue;
      }
      if (box.width > area.width || box.height > area.height) {
        notes.push(`“${name}” é maior que a área segura: diminua o tamanho e rode o ajuste de novo.`);
        continue;
      }
      // Cabe na área: empurra para dentro pelo lado que vazou (positivo à esquerda/topo, negativo à direita/base).
      const dx = Math.max(area.x - box.x, Math.min(0, area.x + area.width - (box.x + box.width)));
      const dy = Math.max(area.y - box.y, Math.min(0, area.y + area.height - (box.y + box.height)));
      const delta = { dx: round1(dx), dy: round1(dy) };
      if (delta.dx === 0 && delta.dy === 0) continue;
      moved.set(layer.id, delta);
      operations.push({ op: "layer.update", pageId: page.id, layerId: layer.id, patch: { x: round1(layer.x + delta.dx), y: round1(layer.y + delta.dy) } });
    }
    // Selos com largura pelo texto (fitText) acompanham o texto movido.
    for (const layer of page.layers) {
      if (layer.type !== "rect" || !layer.fitText) continue;
      const delta = moved.get(layer.fitText.layerId);
      if (!delta) continue;
      if (layer.locked) continue;
      operations.push({ op: "layer.update", pageId: page.id, layerId: layer.id, patch: { x: round1(layer.x + delta.dx), y: round1(layer.y + delta.dy) } });
    }
  }
  return { operations, notes };
}

/* ---------------- Planner ---------------- */

export function planAdjustment(doc: SceneDocument, input: AssistInput): AssistPlan {
  switch (input.action) {
    case "reformat": {
      if (sceneFormatOf(doc) === input.format) return { operations: [], notes: [`A peça já está em ${input.format}.`] };
      const result = reformatScene(doc, input.format);
      return {
        doc: result.doc,
        notes: [
          result.via === "template"
            ? `Formato ${input.format} redesenhado pelo template da marca.`
            : `Formato ${input.format} por adaptação genérica (sem template para esta proporção): confira posições e tamanhos.`,
        ],
      };
    }
    case "refresh-product": {
      const result = refreshBindings(doc, input.data, input.latest);
      return {
        doc: result.doc,
        notes: [result.changed === 0 ? "Os dados do produto já estão atualizados." : `${result.changed} campo(s) com a evidência verificada mais recente.`],
      };
    }
    case "safe-area":
      return planSafeArea(doc, input.boxes);
    case "auto-cuts": {
      const plan = planAutoCuts(doc, input.analysis);
      if (!plan.doc) return { operations: [], notes: plan.notes };
      return { doc: plan.doc, notes: plan.notes, segments: { cuts: plan.cuts, splits: plan.splits, removedSeconds: plan.removedSeconds } };
    }
  }
}

/* ---------------- Executor + Verifier ---------------- */

/** Executa o plano numa cópia e confere. Nunca altera `doc`. */
export function proposeAdjustment(doc: SceneDocument, input: AssistInput, context: AssistContext): AssistProposal {
  const action = input.action;
  const title = ASSIST_ACTIONS[action].title;
  const failed = (message: string, notes: string[] = []): AssistProposal => ({
    action,
    title,
    doc,
    operations: null,
    changes: [],
    checks: [{ id: "schema", severity: "error", message }],
    notes,
    applicable: false,
  });

  let plan: AssistPlan;
  try {
    plan = planAdjustment(doc, input);
  } catch (error) {
    return failed(error instanceof Error ? error.message : "Não foi possível montar o ajuste.");
  }

  let next: SceneDocument;
  try {
    next = plan.operations
      ? applyOperations(doc, plan.operations, { allowBrand: context.allowBrand })
      : parseSceneDocument(plan.doc);
  } catch (error) {
    return failed(error instanceof Error ? error.message : "O ajuste gerou um documento inválido.", plan.notes);
  }

  const changes = diffScenes(doc, next);
  const checks = changes.length > 0 ? verifyScene(doc, next, context) : [];
  return {
    action,
    title,
    doc: next,
    operations: plan.operations ?? null,
    changes,
    checks,
    notes: changes.length === 0 && plan.notes.length === 0 ? ["Nada a ajustar nesta peça."] : plan.notes,
    applicable: changes.length > 0 && !hasErrors(checks),
    ...(plan.segments && changes.length > 0 ? { segments: plan.segments } : {}),
  };
}
