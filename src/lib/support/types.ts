/**
 * Tipos e constantes da Central de Atendimento Profissional SMKON (OS 01).
 * Módulo puro: sem React, sem Supabase.
 */

export const TICKET_STATUSES = [
  "open",
  "waiting_support",
  "in_analysis",
  "waiting_customer",
  "in_progress",
  "resolved",
  "closed",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: "Aberto",
  waiting_support: "Aguardando atendimento",
  in_analysis: "Em análise",
  waiting_customer: "Aguardando cliente",
  in_progress: "Em andamento",
  resolved: "Resolvido",
  closed: "Encerrado",
};

export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: "Baixa",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};

export const SUPPORT_CHANNELS = ["web_center", "chat", "email", "whatsapp"] as const;
export type SupportChannel = (typeof SUPPORT_CHANNELS)[number];

export const SUPPORT_CHANNEL_LABEL: Record<SupportChannel, string> = {
  web_center: "Central do Site",
  chat: "Chat da Loja",
  email: "E-mail",
  whatsapp: "WhatsApp Business",
};

export const INCIDENT_TYPES = [
  "instability",
  "payment_failure",
  "access_issue",
  "integration_error",
  "order_processing",
  "other",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_TYPE_LABEL: Record<IncidentType, string> = {
  instability: "Instabilidade",
  payment_failure: "Falha de pagamento",
  access_issue: "Problema de acesso",
  integration_error: "Erro de integração",
  order_processing: "Processamento de pedidos",
  other: "Outro",
};

export const INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
  "closed",
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  investigating: "Em investigação",
  identified: "Causa identificada",
  monitoring: "Monitorando",
  resolved: "Resolvido",
  closed: "Encerrado",
};

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const ARTICLE_STATUSES = ["draft", "published", "archived"] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export const ALLOWED_ATTACHMENT_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
] as const;
export type AllowedAttachmentMime = (typeof ALLOWED_ATTACHMENT_MIMES)[number];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export const DEFAULT_SUPPORT_CATEGORIES = [
  { slug: "tecnico", name: "Problemas técnicos no site", defaultPriority: "high" as TicketPriority, requiresOrderCode: false },
  { slug: "pedidos", name: "Pedidos", defaultPriority: "normal" as TicketPriority, requiresOrderCode: true },
  { slug: "pagamentos", name: "Pagamentos", defaultPriority: "high" as TicketPriority, requiresOrderCode: true },
  { slug: "entregas", name: "Entregas", defaultPriority: "normal" as TicketPriority, requiresOrderCode: true },
  { slug: "cadastro-login", name: "Cadastro e login", defaultPriority: "normal" as TicketPriority, requiresOrderCode: false },
  { slug: "produtos", name: "Dúvidas sobre produtos", defaultPriority: "normal" as TicketPriority, requiresOrderCode: false },
  { slug: "trocas-devolucoes", name: "Trocas e devoluções", defaultPriority: "high" as TicketPriority, requiresOrderCode: true },
  { slug: "outros", name: "Outros", defaultPriority: "low" as TicketPriority, requiresOrderCode: false },
] as const;

export type DaySchedule = {
  enabled: boolean;
  start: string; // HH:MM
  end: string; // HH:MM
};

export type WeekdayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export type BusinessHoursMap = Record<WeekdayKey, DaySchedule>;

export type HolidayEntry = {
  date: string; // YYYY-MM-DD
  label: string;
};

export type SupportSettings = {
  organization_id: string;
  timezone: string;
  business_hours: BusinessHoursMap;
  holidays: HolidayEntry[];
  out_of_hours_message: string;
  auto_routing_enabled: boolean;
  first_response_target_business_days: number;
  standard_response_estimate_business_days: number;
  allow_customer_reopen_days: number;
  retention_days: number;
};

export const DEFAULT_BUSINESS_HOURS: BusinessHoursMap = {
  mon: { enabled: true, start: "09:00", end: "18:00" },
  tue: { enabled: true, start: "09:00", end: "18:00" },
  wed: { enabled: true, start: "09:00", end: "18:00" },
  thu: { enabled: true, start: "09:00", end: "18:00" },
  fri: { enabled: true, start: "09:00", end: "18:00" },
  sat: { enabled: false, start: "09:00", end: "13:00" },
  sun: { enabled: false, start: "09:00", end: "13:00" },
};

export const DEFAULT_OUT_OF_HOURS_MESSAGE =
  "Nosso atendimento humano funciona em dias úteis, das 09h às 18h (horário de Brasília). Você pode abrir seu ticket normalmente agora; nossa meta de primeira resposta humana é de até 1 dia útil (prazo estimado padrão de até 3 dias úteis).";

export type TechnicalDiagnostics = {
  page_url?: string;
  reported_at?: string;
  browser?: string;
  os?: string;
  device?: string;
  error_code?: string;
};

export type SupportTicket = {
  id: string;
  organization_id: string;
  protocol: string;
  channel: SupportChannel;
  customer_user_id: string | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  order_code: string | null;
  category_id: string | null;
  category_slug: string;
  queue_id: string | null;
  incident_id: string | null;
  assigned_to: string | null;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  version: number;
  active_viewer_id: string | null;
  active_viewer_at: string | null;
  first_response_due_at: string | null;
  resolution_due_at: string | null;
  first_responded_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  reopened_count: number;
  escalated_level: number;
  diagnostics: TechnicalDiagnostics;
  related_ticket_ids: string[];
  created_at: string;
  updated_at: string;
};

export type SupportMessage = {
  id: string;
  ticket_id: string;
  sender_type: "customer" | "agent" | "system";
  sender_user_id: string | null;
  sender_name: string;
  channel: SupportChannel;
  body: string;
  created_at: string;
};

export type SupportInternalNote = {
  id: string;
  ticket_id: string;
  author_user_id: string;
  author_name: string;
  note_type: "internal" | "qa_review" | "escalation";
  body: string;
  created_at: string;
};

export type SupportAttachment = {
  id: string;
  ticket_id: string;
  message_id: string | null;
  storage_path: string;
  file_name: string;
  mime_type: AllowedAttachmentMime;
  size_bytes: number;
  uploaded_by_type: "customer" | "agent";
  created_at: string;
  signed_url?: string | null;
};

export type SupportEvent = {
  id: string;
  ticket_id: string;
  event_type: string;
  actor_type: "customer" | "agent" | "system";
  actor_id: string | null;
  actor_name: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export type SupportAgent = {
  organization_id: string;
  user_id: string;
  display_name: string;
  is_active: boolean;
  is_available: boolean;
  is_supervisor: boolean;
  max_concurrent_tickets: number;
  specialties: string[];
  queue_ids: string[];
};

export type SupportDashboardMetrics = {
  total: number;
  open: number;
  waiting_support: number;
  in_analysis: number;
  in_progress: number;
  waiting_customer: number;
  resolved: number;
  closed: number;
  overdue: number;
  urgent: number;
  unassigned: number;
  reopened: number;
  avg_first_response_minutes: number | null;
  avg_resolution_minutes: number | null;
  sla_compliance_percent: number | null;
  avg_csat: number | null;
  csat_count: number;
  csat_resolved_percent: number | null;
  by_agent: Array<{ agent_id: string; open_count: number; resolved_count: number }>;
  by_category: Array<{ category_slug: string; count: number }>;
  by_channel: Array<{ channel: SupportChannel; count: number }>;
};

