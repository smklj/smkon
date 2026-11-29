import { EVIDENCE_KIND_META, EVIDENCE_KINDS, type EvidenceKind } from "../products/types.ts";

/**
 * S25 — Caixa de aprovação única: tudo o que espera uma decisão humana no workspace, num lugar só.
 * Só leitura (RLS de cada tabela); as decisões continuam nos módulos de origem (Studio, Produtos, Admin...).
 */

/** Seção da caixa: itens mais recentes + total real, ou indisponível (tabela ausente neste banco). */
export type InboxSection<T> = { state: "ok"; items: T[]; total: number } | { state: "unavailable" };

export type InboxContent = {
  id: string;
  title: string;
  product: string | null;
  version: number;
  updatedAt: string;
  /** Rascunho proposto por um agente (agent_run_id preenchido). */
  fromAgent: boolean;
  agentRunId: string | null;
  /** Já teve uma versão aprovada e foi editado depois: a aprovação anterior caiu. */
  reapproval: boolean;
};

export type InboxEvidence = {
  id: string;
  productId: string;
  productName: string | null;
  kind: string;
  claim: string;
  createdAt: string;
};

export type InboxExternalAction = {
  id: string;
  action: string;
  requestedAt: string;
};

export type InboxPublicationFailure = {
  id: string;
  contentItemId: string;
  title: string | null;
  channel: string;
  scheduledFor: string;
};

export type InboxRunFailure = {
  id: string;
  agent: string;
  goal: string;
  finishedAt: string | null;
  errorCode: string | null;
};

export type InboxMissionSkip = {
  id: string;
  name: string;
  reason: string;
  skippedAt: string;
};

/** Execuções de agentes nas últimas 24 h, por desfecho. */
export type RunsLastDay = { completed: number; failed: number; active: number; cancelled: number };

export type Inbox = {
  content: InboxSection<InboxContent>;
  evidence: InboxSection<InboxEvidence>;
  externalActions: InboxSection<InboxExternalAction>;
  publicationFailures: InboxSection<InboxPublicationFailure>;
  runFailures: InboxSection<InboxRunFailure>;
  missionSkips: InboxSection<InboxMissionSkip>;
  runsLastDay: RunsLastDay | null;
};

/** Itens mostrados por seção (o total vem do banco). */
export const INBOX_SECTION_LIMIT = 10;

export function sectionTotal(section: InboxSection<unknown>): number {
  return section.state === "ok" ? section.total : 0;
}

/**
 * Resumo do briefing: o que espera uma decisão sua (aprovar/verificar) e o que pede atenção
 * (falhas e pulos). Seções indisponíveis contam zero e são listadas à parte.
 */
export function summarizeInbox(inbox: Inbox): { decisions: number; attention: number; unavailable: number } {
  const decisionSections = [inbox.content, inbox.evidence, inbox.externalActions];
  const attentionSections = [inbox.publicationFailures, inbox.runFailures, inbox.missionSkips];
  const all = [...decisionSections, ...attentionSections];
  return {
    decisions: decisionSections.reduce((sum, section) => sum + sectionTotal(section), 0),
    attention: attentionSections.reduce((sum, section) => sum + sectionTotal(section), 0),
    unavailable: all.filter((section) => section.state === "unavailable").length,
  };
}

/** Rótulos das ações externas (mesmos valores da constraint de external_action_requests.action). */
export const EXTERNAL_ACTION_LABEL: Record<string, string> = {
  publish_post: "Publicar post",
  update_bio: "Atualizar bio",
  update_photo: "Trocar foto de perfil",
  update_link: "Atualizar link",
};

export function externalActionLabel(action: string): string {
  return EXTERNAL_ACTION_LABEL[action] ?? action;
}

/** Rótulo do tipo de evidência, reaproveitando o catálogo de Produtos. */
export function evidenceKindLabel(kind: string): string {
  return (EVIDENCE_KINDS as readonly string[]).includes(kind) ? EVIDENCE_KIND_META[kind as EvidenceKind].label : kind;
}
