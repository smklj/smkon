/**
 * Referências · validação de entrada (funções puras, testáveis com node --test).
 * Lançam ValidationError com mensagem segura para o usuário.
 */
import { ValidationError } from "../http/errors.ts";
import { isUuidShape, optionalText, readString, type Raw } from "../validation/fields.ts";
import { parseReferenceUrl, type ParsedReferenceUrl } from "./platform.ts";

export const HOOK_TEXT_MAX = 300;
export const NOTES_MAX = 2000;
export const MANUAL_TITLE_MAX = 500;
export const MANUAL_AUTHOR_MAX = 200;

export type ReferenceNotesInput = {
  productId: string | null;
  hookText: string | null;
  structureNotes: string | null;
  notes: string | null;
};

export type ReferenceCreateInput = ReferenceNotesInput & {
  link: ParsedReferenceUrl;
  /** Preenchidos à mão quando a plataforma não tem oEmbed público (ou ele falhar). */
  manualTitle: string | null;
  manualAuthor: string | null;
};

function readProductId(raw: Raw): string | null {
  const value = readString(raw, "product_id");
  if (!value) return null;
  if (!isUuidShape(value)) throw new ValidationError("Produto inválido.");
  return value;
}

function readNotes(raw: Raw): ReferenceNotesInput {
  return {
    productId: readProductId(raw),
    hookText: optionalText(readString(raw, "hook_text"), HOOK_TEXT_MAX, `Descreva o gancho em até ${HOOK_TEXT_MAX} caracteres.`),
    structureNotes: optionalText(readString(raw, "structure_notes"), NOTES_MAX, `Estrutura com até ${NOTES_MAX} caracteres.`),
    notes: optionalText(readString(raw, "notes"), NOTES_MAX, `Observações com até ${NOTES_MAX} caracteres.`),
  };
}

export function parseReferenceCreate(raw: Raw): ReferenceCreateInput {
  return {
    link: parseReferenceUrl(readString(raw, "url")),
    ...readNotes(raw),
    manualTitle: optionalText(readString(raw, "title"), MANUAL_TITLE_MAX, `Título com até ${MANUAL_TITLE_MAX} caracteres.`),
    manualAuthor: optionalText(readString(raw, "author_name"), MANUAL_AUTHOR_MAX, `Autor com até ${MANUAL_AUTHOR_MAX} caracteres.`),
  };
}

export function parseReferenceUpdate(raw: Raw): ReferenceNotesInput {
  return readNotes(raw);
}

export function parseReferenceId(value: unknown): string {
  if (!isUuidShape(value)) throw new ValidationError("Referência inválida.");
  return value;
}
