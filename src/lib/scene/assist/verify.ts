/**
 * Verifier dos ajustes automáticos (F5).
 *
 * Confere a versão proposta com as mesmas regras do editor, da API e da fila, antes
 * de a pessoa ver o diff. Erro = a proposta não pode ser aplicada; aviso = pode, mas
 * a pessoa precisa saber (ex.: a evidência de preço vence antes de publicar).
 */
import { assertBindingsMatch, assertBindingStructure, boundLayers, formatDateBr, unboundPriceLayers, type BindingData } from "../bindings.ts";
import { assertLocksRespected } from "../locks.ts";
import { parseSceneDocument } from "../schema.ts";
import type { SceneDocument } from "../types.ts";

export type CheckSeverity = "error" | "warning";

export type SceneCheck = {
  id: "schema" | "locks" | "bindings" | "evidence_age" | "unbound_price";
  severity: CheckSeverity;
  message: string;
};

export type VerifyContext = {
  /** Owner/admin: pode mexer em camadas da marca. */
  allowBrand: boolean;
  /** Dados dos produtos ligados; sem eles, só a estrutura dos vínculos é conferida. */
  bindingData?: BindingData;
  /** Relógio (testes); padrão agora. */
  now?: Date;
};

/** Mesma regra da fila (scene_evidence): preço observado até 7 dias antes do dia da publicação. */
export const PRICE_EVIDENCE_MAX_AGE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Dia (meia-noite UTC daquele dia) no fuso de Brasília. */
export function brtDay(time: number): number {
  const day = new Date(time - BRT_OFFSET_MS).toISOString().slice(0, 10);
  return Date.parse(`${day}T00:00:00Z`);
}

/**
 * Último dia (no fuso de Brasília, meia-noite UTC daquele dia) em que um preço visto em
 * `observedAt` ainda vale para publicar. NaN se a data for inválida.
 */
export function priceEvidenceLastDay(observedAt: string): number {
  const observed = Date.parse(observedAt);
  return Number.isNaN(observed) ? Number.NaN : brtDay(observed) + PRICE_EVIDENCE_MAX_AGE_DAYS * DAY_MS;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checagens da proposta `after` em relação à versão atual `before`.
 * `after` precisa ser um documento válido; se não for, volta só o erro de formato.
 */
export function verifyScene(before: SceneDocument, after: SceneDocument, context: VerifyContext): SceneCheck[] {
  const checks: SceneCheck[] = [];

  try {
    parseSceneDocument(after);
  } catch (error) {
    return [{ id: "schema", severity: "error", message: `Documento inválido: ${messageOf(error)}` }];
  }

  try {
    assertLocksRespected(before, after, { allowBrand: context.allowBrand });
  } catch (error) {
    checks.push({ id: "locks", severity: "error", message: messageOf(error) });
  }

  try {
    if (context.bindingData) assertBindingsMatch(after, context.bindingData);
    else assertBindingStructure(after);
  } catch (error) {
    checks.push({ id: "bindings", severity: "error", message: messageOf(error) });
  }

  if (context.bindingData) {
    const today = brtDay((context.now ?? new Date()).getTime());
    const seen = new Set<string>();
    for (const { layer } of boundLayers(after)) {
      if (layer.bind.field !== "price.value" || !layer.bind.evidenceId || seen.has(layer.bind.evidenceId)) continue;
      seen.add(layer.bind.evidenceId);
      const evidence = context.bindingData.evidence[layer.bind.evidenceId];
      const lastDay = evidence ? priceEvidenceLastDay(evidence.observedAt) : Number.NaN;
      if (Number.isNaN(lastDay)) continue; // já reprovado em "bindings"
      const lastDayLabel = formatDateBr(new Date(lastDay + 12 * 60 * 60 * 1000).toISOString());
      if (today > lastDay) {
        checks.push({
          id: "evidence_age",
          severity: "error",
          message: `O preço foi visto em ${formatDateBr(evidence.observedAt)}, há mais de ${PRICE_EVIDENCE_MAX_AGE_DAYS} dias: a fila recusa. Registre uma evidência nova e atualize os dados do produto.`,
        });
      } else {
        checks.push({
          id: "evidence_age",
          severity: "warning",
          message: `O preço vale para publicações até ${lastDayLabel} (evidência de ${formatDateBr(evidence.observedAt)}).`,
        });
      }
    }
  }

  const typed = unboundPriceLayers(after);
  if (typed.length > 0) {
    checks.push({
      id: "unbound_price",
      severity: "warning",
      message: `Preço digitado sem vínculo a evidência: ${typed.join(", ")}. A fila avisa; prefira ligar ao produto.`,
    });
  }

  return checks;
}

export function hasErrors(checks: readonly SceneCheck[]): boolean {
  return checks.some((check) => check.severity === "error");
}
