/**
 * Contratos canônicos da Central de Atendimento Profissional (OS-01).
 */

export const SUPPORT_STATUSES = [
  "open",
  "awaiting_agent",
  "in_analysis",
  "awaiting_customer",
  "in_progress",
  "resolved",
  "closed",
] as const;

export type SupportTicketStatus = (typeof SUPPORT_STATUSES)[number];

export const SUPPORT_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type SupportTicketPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_CHANNELS = ["web", "chat", "email", "whatsapp"] as const;
export type SupportChannel = (typeof SUPPORT_CHANNELS)[number];

export const SUPPORT_STATUS_LABEL: Record<SupportTicketStatus, string> = {
  open: "Aberto",
  awaiting_agent: "Aguardando atendimento",
  in_analysis: "Em análise",
  awaiting_customer: "Aguardando cliente",
  in_progress: "Em andamento",
  resolved: "Resolvido",
  closed: "Encerrado",
};

export const SUPPORT_PRIORITY_LABEL: Record<SupportTicketPriority, string> = {
  low: "Baixa",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};

export const SUPPORT_CHANNEL_LABEL: Record<SupportChannel, string> = {
  web: "Portal Web",
  chat: "Chat da Loja",
  email: "E-mail",
  whatsapp: "WhatsApp",
};

export const INITIAL_SUPPORT_CATEGORIES: ReadonlyArray<{
  slug: string;
  name: string;
  defaultPriority: SupportTicketPriority;
  requiresOrderCode: boolean;
  capturesDiagnostics: boolean;
}> = [
  { slug: "problemas-tecnicos", name: "Problemas técnicos no site", defaultPriority: "high", requiresOrderCode: false, capturesDiagnostics: true },
  { slug: "pedidos", name: "Pedidos", defaultPriority: "normal", requiresOrderCode: true, capturesDiagnostics: false },
  { slug: "pagamentos", name: "Pagamentos", defaultPriority: "high", requiresOrderCode: true, capturesDiagnostics: false },
  { slug: "entregas", name: "Entregas", defaultPriority: "normal", requiresOrderCode: true, capturesDiagnostics: false },
  { slug: "cadastro-login", name: "Cadastro e login", defaultPriority: "normal", requiresOrderCode: false, capturesDiagnostics: true },
  { slug: "duvidas-produtos", name: "Dúvidas sobre produtos", defaultPriority: "low", requiresOrderCode: false, capturesDiagnostics: false },
  { slug: "trocas-devolucoes", name: "Trocas e devoluções", defaultPriority: "high", requiresOrderCode: true, capturesDiagnostics: false },
  { slug: "outros", name: "Outros", defaultPriority: "normal", requiresOrderCode: false, capturesDiagnostics: false },
];

export function isSupportStatus(value: unknown): value is SupportTicketStatus {
  return typeof value === "string" && (SUPPORT_STATUSES as readonly string[]).includes(value);
}

export function isSupportPriority(value: unknown): value is SupportTicketPriority {
  return typeof value === "string" && (SUPPORT_PRIORITIES as readonly string[]).includes(value);
}

export function isSupportChannel(value: unknown): value is SupportChannel {
  return typeof value === "string" && (SUPPORT_CHANNELS as readonly string[]).includes(value);
}

export type SupportDashboardMetrics = {
  total: number;
  open: number;
  awaiting_agent: number;
  in_analysis: number;
  in_progress: number;
  awaiting_customer: number;
  resolved: number;
  closed: number;
  overdue: number;
  urgent: number;
  unassigned: number;
  reopened: number;
  avg_first_response_minutes: number | null;
  avg_resolution_minutes: number | null;
  sla_compliance_percent: number | null;
  csat_average: number | null;
  csat_count: number;
  volume_by_agent: Array<{ agent_id: string | null; label: string; count: number }>;
};
