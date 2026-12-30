/**
 * Trilha de auditoria do Painel (Marco A2). Regra pura: filtros, redação e descrição das
 * linhas de `public.audit_log` devolvidas por `public.admin_list_audit`.
 *
 * O banco já redige os campos sensíveis (`public.audit_redact`); a redação daqui é a segunda
 * camada, com o mesmo padrão (o teste confere o texto contra a migration).
 */

import { orderStatusLabel } from "./order-status.ts";

/** Mesmo padrão de `public.audit_redact` (migration 20261212234700_admin_roles_audit.sql). */
export const AUDIT_SENSITIVE_KEY_PATTERN =
  "(email|phone|cpf|cnpj|document|address|token|secret|password|hash|encrypt|cipher|_key$|^key$|postal|^ip$|ip_address|customer_name|full_name|birth)";

const SENSITIVE_KEY = new RegExp(AUDIT_SENSITIVE_KEY_PATTERN, "i");
export const REDACTED = "[oculto]";

export const AUDIT_PAGE_SIZE = 50;

/** Fuso do workspace (o mesmo da fila de publicação). Sem horário de verão desde 2019: UTC−3. */
export const AUDIT_TIME_ZONE = "America/Sao_Paulo";
export const AUDIT_UTC_OFFSET_MINUTES = 180;

const DATE_TIME = new Intl.DateTimeFormat("pt-BR", { timeZone: AUDIT_TIME_ZONE, dateStyle: "short", timeStyle: "medium" });

/** Data e hora no fuso do workspace, ex.: "12/12/2026, 20:47:03". */
export function formatAuditDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME.format(date);
}

export const AUDIT_KINDS = ["create", "update", "delete", "status", "credential", "approve"] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  create: "Criação",
  update: "Edição",
  delete: "Exclusão",
  status: "Mudança de status",
  credential: "Troca de credencial",
  approve: "Aprovação",
};

/** Nome legível das tabelas que aparecem na trilha. Tabela fora da lista mostra o nome técnico. */
export const AUDIT_ENTITY_LABEL: Record<string, string> = {
  products: "Produtos",
  product_variants: "Variações de produto",
  store_orders: "Pedidos da loja",
  store_coupons: "Cupons",
  store_settings: "Configurações da loja",
  organization_members: "Membros",
  organization_invitations: "Convites",
  organizations: "Workspace",
  metricool_credentials: "Credencial do Metricool",
  store_integration_secrets: "Credenciais da loja",
  mercado_livre_credentials: "Credencial do Mercado Livre",
  source_connections: "Conexões de origem",
  content_items: "Conteúdos",
  publication_jobs: "Fila de publicação",
  media_assets: "Mídia",
  media_licenses: "Licenças de mídia",
  product_evidence: "Evidências de produto",
  sales_orders: "Vendas (conectores)",
  sales_order_adjustments: "Ajustes de venda",
  affiliate_conversions: "Comissões de afiliado",
  affiliate_clicks: "Cliques de afiliado",
  financial_ledger_entries: "Razão financeiro",
  ad_campaign_daily_metrics: "Mídia paga (diário)",
  external_events: "Eventos externos",
  external_action_requests: "Ações externas",
  agent_settings: "Agentes · configurações",
  agent_tool_grants: "Agentes · ferramentas",
  agent_runs: "Agentes · execuções",
  agent_missions: "Agentes · missões",
  contacts: "Contatos",
  consent_events: "Consentimentos",
  data_subject_requests: "Pedidos de titular (LGPD)",
  creator_references: "Referências de criadores",
};

/** Entidades oferecidas no filtro (as que o Painel opera). */
export const AUDIT_ENTITY_FILTERS: readonly string[] = [
  "products",
  "product_variants",
  "store_orders",
  "store_coupons",
  "store_settings",
  "organization_members",
  "organization_invitations",
  "metricool_credentials",
  "store_integration_secrets",
  "mercado_livre_credentials",
  "content_items",
  "sales_orders",
  "financial_ledger_entries",
];

/** Tabelas que o papel Financeiro vê (`audit.read_finance`), igual à migration. */
export const FINANCE_AUDIT_TABLES: readonly string[] = [
  "sales_orders",
  "sales_order_adjustments",
  "affiliate_conversions",
  "financial_ledger_entries",
  "store_orders",
];

export const CREDENTIAL_PROVIDER_LABEL: Record<string, string> = {
  metricool: "Metricool",
  store_provider: "Provedor da loja",
  mercado_livre: "Mercado Livre",
};

const CREDENTIAL_OPERATION_LABEL: Record<string, string> = {
  connected: "conectada",
  rotated: "trocada",
  removed: "removida",
};

/** Campos que mudam em toda escrita e não dizem nada a quem audita. */
const NOISE_FIELDS = new Set(["updated_at", "created_at"]);

export type AuditFilters = {
  from: string | null;
  to: string | null;
  kind: AuditKind | null;
  entity: string | null;
  actorId: string | null;
  recordId: string | null;
  beforeId: number | null;
};

export type AuditFilterResult = { ok: true; value: AuditFilters } | { ok: false; field: keyof AuditFilters; message: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTITY_RE = /^[a-z_]{1,63}$/;

function text(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function validDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Converte os parâmetros da URL em filtros validados. Datas são dias (AAAA-MM-DD). */
export function parseAuditFilters(params: URLSearchParams): AuditFilterResult {
  const from = text(params.get("from"));
  const to = text(params.get("to"));
  const kind = text(params.get("kind"));
  const entity = text(params.get("entity"));
  const actorId = text(params.get("actor"));
  const recordId = text(params.get("record"));
  const before = text(params.get("before"));

  if (from && !validDate(from)) return { ok: false, field: "from", message: "Data inicial inválida." };
  if (to && !validDate(to)) return { ok: false, field: "to", message: "Data final inválida." };
  if (from && to && from > to) return { ok: false, field: "to", message: "A data final vem antes da inicial." };
  if (kind && !(AUDIT_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, field: "kind", message: "Tipo de ação inválido." };
  }
  if (entity && !ENTITY_RE.test(entity)) return { ok: false, field: "entity", message: "Entidade inválida." };
  if (actorId && !UUID_RE.test(actorId)) return { ok: false, field: "actorId", message: "Pessoa inválida." };
  if (recordId && recordId.length > 200) return { ok: false, field: "recordId", message: "ID do registro muito longo." };
  let beforeId: number | null = null;
  if (before) {
    if (!/^\d{1,18}$/.test(before)) return { ok: false, field: "beforeId", message: "Página inválida." };
    beforeId = Number(before);
  }

  return {
    ok: true,
    value: { from, to, kind: kind as AuditKind | null, entity, actorId, recordId, beforeId },
  };
}

/** Limites do período em UTC para a função do banco (dias no fuso do workspace): `to` inclui o dia inteiro. */
export function auditRange(filters: Pick<AuditFilters, "from" | "to">, offsetMinutes = AUDIT_UTC_OFFSET_MINUTES): { from: string | null; to: string | null } {
  const shift = (day: string, addDays: number) => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + addDays);
    date.setUTCMinutes(date.getUTCMinutes() + offsetMinutes);
    return date.toISOString();
  };
  return {
    from: filters.from ? shift(filters.from, 0) : null,
    to: filters.to ? shift(filters.to, 1) : null,
  };
}

/** Querystring com os filtros (sem os vazios), para o fetch e para a URL da tela. */
export function auditQuery(filters: Partial<AuditFilters>): string {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.entity) params.set("entity", filters.entity);
  if (filters.actorId) params.set("actor", filters.actorId);
  if (filters.recordId) params.set("record", filters.recordId);
  if (filters.beforeId) params.set("before", String(filters.beforeId));
  return params.toString();
}

/** `content_hash` fica visível: é a prova da versão aprovada (regra 3), não segredo. */
export function isSensitiveKey(key: string): boolean {
  return key !== "content_hash" && SENSITIVE_KEY.test(key);
}

function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditValue(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSensitiveKey(key) ? REDACTED : redactAuditValue(entry);
    }
    return out;
  }
  return value;
}

/** Segunda camada de redação (o banco já redige). Objetos e arrays aninhados também. */
export function redactAuditData(data: unknown): Record<string, unknown> | null {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  return redactAuditValue(data) as Record<string, unknown>;
}

export type AuditRow = {
  id: number;
  occurred_at: string;
  action: string;
  table_name: string;
  record_id: string | null;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  old_data: unknown;
  new_data: unknown;
};

export type AuditChange = { field: string; before: unknown; after: unknown };

export type AuditEntry = {
  id: number;
  occurredAt: string;
  kind: AuditKind;
  kindLabel: string;
  entity: string;
  entityLabel: string;
  recordId: string | null;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  summary: string;
  changes: AuditChange[];
};

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function kindOf(action: string, oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null): AuditKind {
  switch (action) {
    case "INSERT":
      return "create";
    case "DELETE":
      return "delete";
    case "APPROVE":
      return "approve";
    case "CREDENTIAL":
      return "credential";
    default:
      return oldData && newData && "status" in newData && !same(oldData.status, newData.status) ? "status" : "update";
  }
}

/**
 * Campos que mudaram numa edição (sem `updated_at`), em ordem alfabética. Só compara chaves
 * presentes nos dois lados: a trilha de pedidos guarda no "antes" só status/pagamento/envio/
 * rastreio e no "depois" também código e total — isso não é mudança.
 */
export function changedFields(oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null): AuditChange[] {
  if (!oldData || !newData) return [];
  const keys = Object.keys(oldData).filter((key) => key in newData);
  return keys
    .filter((key) => !NOISE_FIELDS.has(key) && !same(oldData[key], newData[key]))
    .sort()
    .map((field) => ({ field, before: oldData[field] ?? null, after: newData[field] ?? null }));
}

/** Valor curto para a tabela: texto até 80 caracteres, objeto como JSON truncado. */
export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "sim" : "não";
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  return raw.length > 80 ? `${raw.slice(0, 79)}…` : raw;
}

function credentialSummary(newData: Record<string, unknown> | null): string {
  const provider = typeof newData?.provider === "string" ? newData.provider : "";
  const operation = typeof newData?.operation === "string" ? newData.operation : "";
  const fields = Array.isArray(newData?.fields) ? (newData?.fields as unknown[]).filter((f) => typeof f === "string") : [];
  const name = CREDENTIAL_PROVIDER_LABEL[provider] ?? (provider || "Integração");
  const verb = CREDENTIAL_OPERATION_LABEL[operation] ?? "alterada";
  return fields.length > 0 && operation === "rotated"
    ? `Credencial ${name} ${verb} (${fields.join(", ")})`
    : `Credencial ${name} ${verb}`;
}

function recordName(data: Record<string, unknown> | null): string | null {
  if (!data) return null;
  for (const key of ["order_code", "code", "name", "title", "slug", "store_name"]) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** Converte a linha do banco no que a tela mostra. Sempre redige de novo. */
export function describeAuditRow(row: AuditRow): AuditEntry {
  const oldData = redactAuditData(row.old_data);
  const newData = redactAuditData(row.new_data);
  const kind = kindOf(row.action, oldData, newData);
  const entityLabel = AUDIT_ENTITY_LABEL[row.table_name] ?? row.table_name;
  const name = recordName(newData) ?? recordName(oldData);
  const changes = kind === "update" || kind === "status" ? changedFields(oldData, newData) : [];

  let summary: string;
  switch (kind) {
    case "credential":
      summary = credentialSummary(newData);
      break;
    case "status": {
      // Pedido da loja: status em pt-BR (mesmo rótulo da aba Pedidos).
      const label = (value: unknown) =>
        row.table_name === "store_orders" && typeof value === "string" ? orderStatusLabel(value) : formatAuditValue(value);
      summary = `Status: ${label(oldData?.status)} → ${label(newData?.status)}`;
      break;
    }
    case "create":
      summary = name ? `Criou ${name}` : "Criou o registro";
      break;
    case "delete":
      summary = name ? `Excluiu ${name}` : "Excluiu o registro";
      break;
    case "approve":
      summary = name ? `Aprovou ${name}` : "Aprovou a versão";
      break;
    default:
      summary = changes.length > 0
        ? `Alterou ${changes.slice(0, 3).map((change) => change.field).join(", ")}${changes.length > 3 ? ` e mais ${changes.length - 3}` : ""}`
        : "Alterou o registro";
  }

  return {
    id: row.id,
    occurredAt: row.occurred_at,
    kind,
    kindLabel: AUDIT_KIND_LABEL[kind],
    entity: row.table_name,
    entityLabel,
    recordId: row.record_id,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    actorRole: row.actor_role,
    summary,
    changes,
  };
}

/** Pede `limit + 1` ao banco: a linha extra só diz se existe próxima página. */
export function paginateAudit<T extends { id: number }>(rows: T[], limit = AUDIT_PAGE_SIZE): { items: T[]; nextBeforeId: number | null } {
  const items = rows.slice(0, limit);
  const nextBeforeId = rows.length > limit && items.length > 0 ? items[items.length - 1].id : null;
  return { items, nextBeforeId };
}

export function auditErrorMessage(code: string): string | null {
  switch (code) {
    case "audit_filter_invalid":
      return "Filtro inválido. Confira as datas e os campos.";
    case "forbidden":
      return "Seu papel não permite consultar a auditoria.";
    default:
      return null;
  }
}
