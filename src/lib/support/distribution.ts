/**
 * Distribuição inteligente de tickets por fila, especialidade, disponibilidade e menor carga (OS-01).
 * Módulo puro, testável via node:test.
 */

export type DistributableAgent = {
  userId: string;
  displayName: string;
  availabilityStatus: "online" | "busy" | "away" | "offline";
  isActive: boolean;
  departmentSlugs: readonly string[];
  specialties: readonly string[];
  maxConcurrentTickets: number;
  activeTicketCount: number;
};

export function selectBestAgentForTicket(
  agents: readonly DistributableAgent[],
  criteria: { departmentSlug?: string | null; categorySlug: string },
): DistributableAgent | null {
  const eligible = agents.filter(
    (a) =>
      a.isActive &&
      a.availabilityStatus === "online" &&
      a.activeTicketCount < a.maxConcurrentTickets,
  );

  if (eligible.length === 0) return null;

  const scored = eligible.map((agent) => {
    const matchesSpecialty = agent.specialties.includes(criteria.categorySlug) ? 2 : 0;
    const matchesDept =
      criteria.departmentSlug && agent.departmentSlugs.includes(criteria.departmentSlug) ? 1 : 0;
    const loadRatio = agent.activeTicketCount / Math.max(1, agent.maxConcurrentTickets);
    return { agent, matchScore: matchesSpecialty + matchesDept, loadRatio };
  });

  scored.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (a.loadRatio !== b.loadRatio) return a.loadRatio - b.loadRatio;
    return a.agent.activeTicketCount - b.agent.activeTicketCount;
  });

  return scored[0]?.agent ?? null;
}
