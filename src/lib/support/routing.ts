/**
 * Distribuição inteligente de tickets e regras de escalonamento (OS 01).
 * Módulo puro: sem React, sem Supabase.
 */
import type { SupportAgent, TicketPriority } from "./types.ts";

export type RoutingCandidate = SupportAgent & {
  active_ticket_count: number;
};

export type RoutingResult = {
  assignedTo: string | null;
  reason: string;
};

/**
 * Seleciona o melhor atendente disponível respeitando:
 * 1. Ativo e disponível (`is_active && is_available`).
 * 2. Abaixo da capacidade máxima (`active_ticket_count < max_concurrent_tickets`).
 * 3. Preferência por quem pertence à fila do ticket e/ou tem a categoria como especialidade.
 * 4. Balanceamento de carga (menor quantidade de tickets ativos primeiro).
 */
export function selectBestAgent(
  candidates: readonly RoutingCandidate[],
  ticket: {
    queueId: string | null;
    categorySlug: string;
    priority: TicketPriority;
  },
): RoutingResult {
  const eligible = candidates.filter(
    (agent) =>
      agent.is_active &&
      agent.is_available &&
      agent.active_ticket_count < agent.max_concurrent_tickets,
  );

  if (eligible.length === 0) {
    return { assignedTo: null, reason: "no_available_agent" };
  }

  const scored = eligible.map((agent) => {
    const matchesQueue = Boolean(ticket.queueId && agent.queue_ids.includes(ticket.queueId));
    const matchesSpecialty = agent.specialties.includes(ticket.categorySlug);
    const loadRatio = agent.active_ticket_count / Math.max(1, agent.max_concurrent_tickets);
    // Pontuação maior = melhor encaixe
    let score = 0;
    if (matchesQueue) score += 50;
    if (matchesSpecialty) score += 30;
    if (ticket.priority === "urgent" && agent.is_supervisor) score += 15;
    score -= loadRatio * 40;
    score -= agent.active_ticket_count * 2;
    return { agent, score, matchesQueue, matchesSpecialty };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.agent.active_ticket_count !== b.agent.active_ticket_count) {
      return a.agent.active_ticket_count - b.agent.active_ticket_count;
    }
    return a.agent.user_id.localeCompare(b.agent.user_id);
  });

  const best = scored[0];
  const reasonParts = [];
  if (best.matchesQueue) reasonParts.push("queue_match");
  if (best.matchesSpecialty) reasonParts.push("specialty_match");
  reasonParts.push("load_balanced");

  return {
    assignedTo: best.agent.user_id,
    reason: reasonParts.join("+"),
  };
}

/**
 * Avalia se um ticket deve ser escalonado para supervisor (nível 1) ou administrador (nível 2).
 */
export function evaluateEscalationRecommendation(ticket: {
  priority: TicketPriority;
  escalated_level: number;
  reopened_count: number;
  isOverdue: boolean;
  unassignedMinutes: number;
}): { shouldEscalate: boolean; targetLevel: 0 | 1 | 2; reason: string | null } {
  if (ticket.escalated_level >= 2) {
    return { shouldEscalate: false, targetLevel: 2, reason: null };
  }

  if (ticket.priority === "urgent" && ticket.isOverdue && ticket.escalated_level < 2) {
    return { shouldEscalate: true, targetLevel: 2, reason: "urgent_sla_breached" };
  }

  if (ticket.reopened_count >= 2 && ticket.escalated_level < 2) {
    return { shouldEscalate: true, targetLevel: 2, reason: "recurrent_reopenings" };
  }

  if (ticket.isOverdue && ticket.escalated_level < 1) {
    return { shouldEscalate: true, targetLevel: 1, reason: "sla_breached" };
  }

  if (ticket.priority === "urgent" && ticket.unassignedMinutes >= 60 && ticket.escalated_level < 1) {
    return { shouldEscalate: true, targetLevel: 1, reason: "urgent_unassigned" };
  }

  return { shouldEscalate: false, targetLevel: ticket.escalated_level as 0 | 1 | 2, reason: null };
}

