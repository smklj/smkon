/**
 * Travas de marca na nuvem (M2.2), puro: usado pelo servidor (service.ts) e pela nuvem em
 * memória dos testes, com a mesma regra do editor (assertStudioLocksRespected).
 */
import { ValidationError } from "../../http/errors.ts";
import { assertStudioLocksRespected, canEditBrand } from "../document/locks.ts";
import type { StudioDocument } from "../document/types.ts";
import { cloudFailure } from "./schema.ts";
import type { CloudResult, CloudSession } from "./types.ts";

/**
 * Regra de travas na nuvem: quem não é owner/admin não pode mexer em camadas/grupos da marca
 * nem remover trava de posição em relação ao que JÁ está na nuvem. Criar projeto (base 0) a
 * partir de um template oficial é permitido, como abrir um template no editor.
 */
export function checkCloudLocks(previous: StudioDocument | null, next: StudioDocument, role: CloudSession["role"]): CloudResult {
  if (!previous) return { ok: true };
  try {
    assertStudioLocksRespected(previous, next, { allowBrand: canEditBrand(role) });
    return { ok: true };
  } catch (error) {
    if (error instanceof ValidationError) return cloudFailure("travas", error.message);
    throw error;
  }
}
