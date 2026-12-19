/**
 * Validação e sanitização estrita de entradas da Central de Suporte (OS 01).
 * Módulo puro: sem React, sem Supabase.
 */
import { safeOrderCode } from "../security/url-safety.ts";
import { sanitizeDiagnostics } from "./triage.ts";
import {
  ALLOWED_ATTACHMENT_MIMES,
  ARTICLE_STATUSES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  INCIDENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  SUPPORT_CHANNELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type AllowedAttachmentMime,
  type ArticleStatus,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
  type SupportChannel,
  type TechnicalDiagnostics,
  type TicketPriority,
  type TicketStatus,
} from "./types.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROTOCOL_RE = /^SUP-[0-9]{6}-[A-Z0-9]{6}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string; field?: string };

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

export function normalizeProtocol(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().toUpperCase();
  return PROTOCOL_RE.test(clean) ? clean : null;
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  if (clean.length > 254 || !EMAIL_RE.test(clean)) return null;
  return clean;
}

export function generateTicketProtocol(now = new Date(), randomHex?: string): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const suffix = (randomHex || Math.random().toString(36).slice(2, 8)).toUpperCase().replace(/[^A-Z0-9]/g, "X").padEnd(6, "0").slice(0, 6);
  return `SUP-${yy}${mm}${dd}-${suffix}`;
}

export type CreateCustomerTicketInput = {
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  category_slug: string;
  order_code: string | null;
  subject: string;
  description: string;
  channel: SupportChannel;
  idempotency_key: string | null;
  diagnostics: TechnicalDiagnostics;
};

/**
 * Valida abertura de ticket pelo cliente.
 * Regra de segurança: o cliente NUNCA define a própria prioridade.
 */
export function validateCreateCustomerTicket(raw: unknown): ValidationResult<CreateCustomerTicketInput> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Dados inválidos para abertura do ticket." };
  }
  const body = raw as Record<string, unknown>;

  const name = typeof body.customer_name === "string" ? body.customer_name.trim() : "";
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "Informe seu nome completo (entre 2 e 120 caracteres).", field: "customer_name" };
  }

  const email = normalizeEmail(body.customer_email);
  if (!email) {
    return { ok: false, error: "Informe um e-mail válido para acompanhamento do protocolo.", field: "customer_email" };
  }

  const rawPhone = typeof body.customer_phone === "string" ? body.customer_phone.trim() : "";
  const phone = rawPhone ? rawPhone.slice(0, 32) : null;

  const rawCategory = typeof body.category_slug === "string" ? body.category_slug.trim().toLowerCase() : "outros";
  const categorySlug = SLUG_RE.test(rawCategory) && rawCategory.length <= 60 ? rawCategory : "outros";

  let orderCode: string | null = null;
  if (typeof body.order_code === "string" && body.order_code.trim()) {
    const safe = safeOrderCode(body.order_code.trim());
    if (!safe) {
      return { ok: false, error: "Código do pedido inválido (ex.: SMK-261125-1234).", field: "order_code" };
    }
    orderCode = safe;
  }

  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  if (subject.length < 3 || subject.length > 180) {
    return { ok: false, error: "Informe um assunto entre 3 e 180 caracteres.", field: "subject" };
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 10 || description.length > 8000) {
    return { ok: false, error: "Descreva sua solicitação com pelo menos 10 caracteres (máx. 8.000).", field: "description" };
  }

  const rawChannel = typeof body.channel === "string" ? body.channel.trim() : "web_center";
  const channel: SupportChannel =
    rawChannel === "chat" ? "chat" : "web_center";

  const idempotencyKey =
    typeof body.idempotency_key === "string" && body.idempotency_key.trim().length >= 8
      ? body.idempotency_key.trim().slice(0, 120)
      : null;

  return {
    ok: true,
    value: {
      customer_name: name,
      customer_email: email,
      customer_phone: phone,
      category_slug: categorySlug,
      order_code: orderCode,
      subject,
      description,
      channel,
      idempotency_key: idempotencyKey,
      diagnostics: sanitizeDiagnostics(body.diagnostics),
    },
  };
}

export function validateMessageBody(raw: unknown): ValidationResult<{ body: string; idempotency_key: string | null }> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Mensagem inválida." };
  }
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.body === "string" ? obj.body.trim() : "";
  if (text.length < 1 || text.length > 8000) {
    return { ok: false, error: "A mensagem deve ter entre 1 e 8.000 caracteres.", field: "body" };
  }
  const idempotencyKey =
    typeof obj.idempotency_key === "string" && obj.idempotency_key.trim().length >= 8
      ? obj.idempotency_key.trim().slice(0, 120)
      : null;
  return { ok: true, value: { body: text, idempotency_key: idempotencyKey } };
}

export type AdminTicketPatch = {
  expected_version?: number;
  status?: TicketStatus;
  priority?: TicketPriority;
  assigned_to?: string | null;
  queue_id?: string | null;
  category_slug?: string;
  incident_id?: string | null;
  escalated_level?: 0 | 1 | 2;
  related_ticket_ids?: string[];
};

const ALLOWED_PATCH_KEYS = new Set([
  "expected_version",
  "status",
  "priority",
  "assigned_to",
  "queue_id",
  "category_slug",
  "incident_id",
  "escalated_level",
  "related_ticket_ids",
]);

export function validateAdminTicketPatch(raw: unknown): ValidationResult<AdminTicketPatch> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Payload de atualização inválido." };
  }
  const body = raw as Record<string, unknown>;

  for (const key of Object.keys(body)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) {
      return { ok: false, error: `Campo não permitido: ${key}.`, field: key };
    }
  }

  const out: AdminTicketPatch = {};

  if (body.expected_version !== undefined) {
    const v = Number(body.expected_version);
    if (!Number.isInteger(v) || v < 1) {
      return { ok: false, error: "Versão de concorrência inválida.", field: "expected_version" };
    }
    out.expected_version = v;
  }

  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !(TICKET_STATUSES as readonly string[]).includes(body.status)) {
      return { ok: false, error: "Status inválido.", field: "status" };
    }
    out.status = body.status as TicketStatus;
  }

  if (body.priority !== undefined) {
    if (typeof body.priority !== "string" || !(TICKET_PRIORITIES as readonly string[]).includes(body.priority)) {
      return { ok: false, error: "Prioridade inválida.", field: "priority" };
    }
    out.priority = body.priority as TicketPriority;
  }

  if (body.assigned_to !== undefined) {
    if (body.assigned_to !== null && !isValidUuid(body.assigned_to)) {
      return { ok: false, error: "Responsável inválido.", field: "assigned_to" };
    }
    out.assigned_to = body.assigned_to;
  }

  if (body.queue_id !== undefined) {
    if (body.queue_id !== null && !isValidUuid(body.queue_id)) {
      return { ok: false, error: "Fila inválida.", field: "queue_id" };
    }
    out.queue_id = body.queue_id;
  }

  if (body.category_slug !== undefined) {
    if (typeof body.category_slug !== "string" || !SLUG_RE.test(body.category_slug.trim())) {
      return { ok: false, error: "Categoria inválida.", field: "category_slug" };
    }
    out.category_slug = body.category_slug.trim();
  }

  if (body.incident_id !== undefined) {
    if (body.incident_id !== null && !isValidUuid(body.incident_id)) {
      return { ok: false, error: "Incidente inválido.", field: "incident_id" };
    }
    out.incident_id = body.incident_id;
  }

  if (body.escalated_level !== undefined) {
    const lvl = Number(body.escalated_level);
    if (lvl !== 0 && lvl !== 1 && lvl !== 2) {
      return { ok: false, error: "Nível de escalonamento inválido (0, 1 ou 2).", field: "escalated_level" };
    }
    out.escalated_level = lvl;
  }

  if (body.related_ticket_ids !== undefined) {
    if (!Array.isArray(body.related_ticket_ids) || body.related_ticket_ids.some((id) => !isValidUuid(id))) {
      return { ok: false, error: "Lista de tickets relacionados inválida.", field: "related_ticket_ids" };
    }
    out.related_ticket_ids = [...new Set(body.related_ticket_ids as string[])].slice(0, 20);
  }

  return { ok: true, value: out };
}

export function validateCsatPayload(raw: unknown): ValidationResult<{
  rating: number;
  resolved_confirmed: boolean;
  comment: string | null;
}> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Dados de avaliação inválidos." };
  }
  const obj = raw as Record<string, unknown>;
  const rating = Number(obj.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: "Informe uma nota inteira entre 1 e 5.", field: "rating" };
  }
  if (typeof obj.resolved_confirmed !== "boolean") {
    return { ok: false, error: "Informe se sua solicitação foi resolvida.", field: "resolved_confirmed" };
  }
  const rawComment = typeof obj.comment === "string" ? obj.comment.trim() : "";
  if (rawComment.length > 2000) {
    return { ok: false, error: "Comentário excede o limite de 2.000 caracteres.", field: "comment" };
  }
  return {
    ok: true,
    value: {
      rating,
      resolved_confirmed: obj.resolved_confirmed,
      comment: rawComment || null,
    },
  };
}

/**
 * Validação real de anexo: extensão, MIME permitido, limite de tamanho e assinatura de bytes (magic bytes).
 */
export function validateAttachmentUpload(
  fileName: string,
  declaredMime: string,
  bytes: Uint8Array,
): ValidationResult<{ safeFileName: string; mimeType: AllowedAttachmentMime; sizeBytes: number }> {
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "O anexo deve ter entre 1 byte e 10 MB." };
  }

  const mime = declaredMime.trim().toLowerCase();
  if (!(ALLOWED_ATTACHMENT_MIMES as readonly string[]).includes(mime)) {
    return { ok: false, error: "Formato não permitido. Envie PNG, JPG, WEBP, PDF ou TXT." };
  }

  // Validação real por magic bytes para impedir spoofing de MIME
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  const isPdf = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;

  if (mime === "image/png" && !isPng) return { ok: false, error: "Arquivo PNG inválido ou corrompido." };
  if (mime === "image/jpeg" && !isJpg) return { ok: false, error: "Arquivo JPEG inválido ou corrompido." };
  if (mime === "image/webp" && !isWebp) return { ok: false, error: "Arquivo WEBP inválido ou corrompido." };
  if (mime === "application/pdf" && !isPdf) return { ok: false, error: "Arquivo PDF inválido ou corrompido." };
  if (mime === "text/plain") {
    // Rejeita bytes nulos (binário disfarçado de texto)
    for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
      if (bytes[i] === 0x00) return { ok: false, error: "Arquivo de texto inválido." };
    }
  }

  const base = fileName.replace(/[^A-Za-z0-9._-]/g, "_").replace(/_{2,}/g, "_").slice(0, 120) || "anexo";
  return {
    ok: true,
    value: {
      safeFileName: base,
      mimeType: mime as AllowedAttachmentMime,
      sizeBytes: bytes.byteLength,
    },
  };
}

export function isValidChannel(value: unknown): value is SupportChannel {
  return typeof value === "string" && (SUPPORT_CHANNELS as readonly string[]).includes(value);
}

export function isValidArticleStatus(value: unknown): value is ArticleStatus {
  return typeof value === "string" && (ARTICLE_STATUSES as readonly string[]).includes(value);
}

export function isValidIncidentType(value: unknown): value is IncidentType {
  return typeof value === "string" && (INCIDENT_TYPES as readonly string[]).includes(value);
}

export function isValidIncidentSeverity(value: unknown): value is IncidentSeverity {
  return typeof value === "string" && (INCIDENT_SEVERITIES as readonly string[]).includes(value);
}

export function isValidIncidentStatus(value: unknown): value is IncidentStatus {
  return typeof value === "string" && (INCIDENT_STATUSES as readonly string[]).includes(value);
}

