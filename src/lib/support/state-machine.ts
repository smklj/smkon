/**
 * Máquina de estados dos tickets (OS-01 §7) e regras de reabertura/permissão.
 * Módulo puro, testável via node:test.
 */
import type { SupportTicketStatus } from "./types.ts";

const AGENT_TRANSITIONS: Record<SupportTicketStatus, readonly SupportTicketStatus[]> = {
  open: ["awaiting_agent", "in_analysis", "in_progress", "awaiting_customer", "resolved", "closed"],
  awaiting_agent: ["in_analysis", "in_progress", "awaiting_customer", "resolved", "closed"],
  in_analysis: ["in_progress", "awaiting_customer", "awaiting_agent", "resolved", "closed"],
  awaiting_customer: ["in_analysis", "in_progress", "resolved", "closed"],
  in_progress: ["in_analysis", "awaiting_customer", "resolved", "closed"],
  resolved: ["closed", "in_progress", "awaiting_agent"],
  closed: ["in_progress", "awaiting_agent"],
};

export function allowedAgentNextStatuses(current: SupportTicketStatus): readonly SupportTicketStatus[] {
  return AGENT_TRANSITIONS[current] ?? [];
}

export function canTransitionTicketStatus(
  from: SupportTicketStatus,
  to: SupportTicketStatus,
  actor: "agent" | "customer",
  options: { resolvedAt?: string | null; reopenWindowDays?: number; now?: Date } = {},
): { ok: true } | { ok: false; code: string; message: string } {
  if (from === to) {
    return { ok: true };
  }

  if (actor === "customer") {
    if (to === "awaiting_agent" && (from === "resolved" || from === "awaiting_customer")) {
      if (from === "resolved") {
        const windowDays = options.reopenWindowDays ?? 7;
        if (windowDays <= 0) {
          return { ok: false, code: "reopen_disabled", message: "Reabertura pelo cliente não está habilitada." };
        }
        if (options.resolvedAt) {
          const resolvedMs = new Date(options.resolvedAt).getTime();
          const nowMs = (options.now ?? new Date()).getTime();
          const elapsedDays = (nowMs - resolvedMs) / (1000 * 60 * 60 * 24);
          if (Number.isFinite(elapsedDays) && elapsedDays > windowDays) {
            return {
              ok: false,
              code: "reopen_window_expired",
              message: `Prazo de ${windowDays} dias para reabertura encerrado. Abra uma nova solicitação.`,
            };
          }
        }
      }
      return { ok: true };
    }
    return { ok: false, code: "customer_transition_forbidden", message: "Operação não permitida para o cliente." };
  }

  if (!AGENT_TRANSITIONS[from]?.includes(to)) {
    return { ok: false, code: "invalid_status_transition", message: `Transição inválida de "${from}" para "${to}".` };
  }

  return { ok: true };
}
