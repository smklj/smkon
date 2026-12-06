/**
 * Entrada das ações da nuvem (M2.2), pura: tudo que chega do navegador é revalidado aqui
 * antes de qualquer acesso ao banco. O documento é aberto por parseStudioJson (mesmo
 * validador do editor) e devolvido no texto canônico, com o teto de 256 KiB do v1.
 */
import { ValidationError } from "../../http/errors.ts";
import { utf8Bytes } from "../../scene/schema.ts";
import { isPlainObject, isUuidShape } from "../../validation/fields.ts";
import { parseStudioJson, serializeStudioDocument } from "../document/migrate.ts";
import { STUDIO_LIMITS } from "../document/schema.ts";
import type { StudioDocument } from "../document/types.ts";
import { MAX_GUIDES, sanitizeGuides, type Guide } from "../workspace/rulers.ts";
import { VERSION_KINDS, type VersionKind } from "../workspace/versions.ts";
import type { CloudErrorCode, CloudFailure, CloudSaveInput, CloudVersionInput } from "./types.ts";

export const CLOUD_LIMITS = {
  nameMax: 80,
  labelMax: 80,
  /** Texto recebido antes de abrir o JSON (folga para espaços de um JSON não canônico). */
  rawDocumentMax: STUDIO_LIMITS.maxBytes * 2,
  listMax: 100,
  versionsMax: 200,
} as const;

function uuid(value: unknown, what: string): string {
  if (!isUuidShape(value)) throw new ValidationError(`${what} inválido.`);
  return value.toLowerCase();
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== "string") throw new ValidationError(`${what} inválido.`);
  const clean = value.replace(/\s+/g, " ").trim().slice(0, max);
  if (!clean) throw new ValidationError(`${what} não pode ficar vazio.`);
  return clean;
}

/** Abre o documento recebido e devolve o objeto validado e o texto canônico (o que vai para o banco). */
export function parseCloudDocument(value: unknown): { doc: StudioDocument; canonical: string; bytes: number } {
  if (typeof value !== "string") throw new ValidationError("Documento inválido: esperado o texto do projeto.");
  if (value.length > CLOUD_LIMITS.rawDocumentMax) throw new ValidationError("Documento maior que 256 KB.");
  const doc = parseStudioJson(value);
  const canonical = serializeStudioDocument(doc);
  const bytes = utf8Bytes(canonical);
  if (bytes > STUDIO_LIMITS.maxBytes) throw new ValidationError("Documento maior que 256 KB.");
  return { doc, canonical, bytes };
}

export function parseGuides(value: unknown): Guide[] {
  if (!Array.isArray(value) || value.length > MAX_GUIDES) throw new ValidationError("Guias inválidas.");
  return sanitizeGuides(value);
}

export type ParsedSave = Omit<CloudSaveInput, "document"> & { doc: StudioDocument; canonical: string; bytes: number };

export function parseCloudSave(value: unknown): ParsedSave {
  if (!isPlainObject(value)) throw new ValidationError("Gravação inválida.");
  const raw = value as Record<string, unknown>;
  const baseVersion = raw.baseVersion;
  if (typeof baseVersion !== "number" || !Number.isInteger(baseVersion) || baseVersion < 0 || baseVersion > 2_000_000_000) {
    throw new ValidationError("Versão de base inválida.");
  }
  return {
    id: uuid(raw.id, "Projeto"),
    organizationId: uuid(raw.organizationId, "Workspace"),
    name: text(raw.name, "Nome do projeto", CLOUD_LIMITS.nameMax),
    guides: parseGuides(raw.guides),
    baseVersion,
    ...parseCloudDocument(raw.document),
  };
}

export type ParsedVersion = Omit<CloudVersionInput, "document"> & { doc: StudioDocument; canonical: string; bytes: number };

export function parseCloudVersion(value: unknown): ParsedVersion {
  if (!isPlainObject(value)) throw new ValidationError("Versão inválida.");
  const raw = value as Record<string, unknown>;
  if (!VERSION_KINDS.includes(raw.kind as VersionKind)) throw new ValidationError("Tipo de versão inválido.");
  return {
    id: uuid(raw.id, "Versão"),
    projectId: uuid(raw.projectId, "Projeto"),
    kind: raw.kind as VersionKind,
    label: text(raw.label, "Nome da versão", CLOUD_LIMITS.labelMax),
    ...parseCloudDocument(raw.document),
  };
}

export function parseCloudId(value: unknown, what = "Projeto"): string {
  return uuid(value, what);
}

export function parseIfNewerThan(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new ValidationError("Versão inválida.");
  return value;
}

const MESSAGES: Record<CloudErrorCode, string> = {
  conflito: "Outra aba ou dispositivo salvou este projeto na nuvem antes.",
  sem_sessao: "Sua sessão expirou. Entre de novo para salvar na nuvem.",
  sem_permissao: "Seu papel neste workspace só permite ver projetos na nuvem.",
  outro_workspace: "O workspace ativo mudou desde que o editor abriu. Recarregue a página para salvar no workspace certo.",
  nao_encontrado: "Projeto não encontrado na nuvem deste workspace.",
  arquivado: "Este projeto foi arquivado na nuvem. Ele continua neste navegador.",
  limite: "Limite de projetos ou versões na nuvem atingido por agora. Tentaremos de novo mais tarde.",
  taxa: "Muitas gravações seguidas. A próxima sai em instantes.",
  invalido: "O documento não passou na validação do servidor.",
  travas: "A gravação mexe em camadas da marca, que só owner ou admin alteram.",
  nao_configurado: "A nuvem do Studio ainda não está ativa neste ambiente (falta aplicar a migration). Os projetos ficam neste navegador.",
  erro: "A nuvem não respondeu agora. Tentaremos de novo.",
};

export function cloudFailure(code: CloudErrorCode, message?: string): CloudFailure {
  return { ok: false, code, message: message ?? MESSAGES[code] };
}

/** Traduz o erro do banco (mensagens das funções studio_*) para o código que o editor trata. */
export function classifyDbError(error: unknown): CloudErrorCode {
  const record = (error ?? {}) as { message?: unknown; code?: unknown };
  const message = typeof record.message === "string" ? record.message : "";
  const code = typeof record.code === "string" ? record.code : "";
  if (message.includes("studio_version_conflict")) return "conflito";
  if (message.includes("studio_project_not_found")) return "nao_encontrado";
  if (message.includes("studio_project_archived")) return "arquivado";
  if (message.includes("studio_limit_reached")) return "limite";
  if (message.includes("studio_rate_limited")) return "taxa";
  if (message.includes("studio_brand_locked")) return "travas";
  if (message.includes("not_authenticated")) return "sem_sessao";
  // Tabela ou função inexistente: migration do M2.2 ainda não aplicada neste ambiente.
  if (code === "PGRST202" || code === "PGRST205" || code === "42P01" || code === "42883") return "nao_configurado";
  if (message.includes("forbidden") || code === "42501") return "sem_permissao";
  if (code === "23514" || code === "22023" || code === "22P02") return "invalido";
  return "erro";
}

/** O que a fila faz com cada recusa: tentar de novo depois, pedir decisão ao usuário ou parar. */
export function reactionTo(code: CloudErrorCode): "tentar_de_novo" | "conflito" | "parar" {
  if (code === "conflito") return "conflito";
  if (code === "erro" || code === "taxa" || code === "limite") return "tentar_de_novo";
  return "parar";
}
