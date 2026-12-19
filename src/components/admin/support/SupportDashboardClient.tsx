"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge, SectionHeading } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toaster";
import { formatBRL } from "@/lib/commerce/pricing";
import { renderCannedTemplate } from "@/lib/support/templates";
import {
  INITIAL_SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_PRIORITY_LABEL,
  SUPPORT_STATUSES,
  SUPPORT_STATUS_LABEL,
  type SupportDashboardMetrics,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from "@/lib/support/types";

type MainSection = "tickets" | "canned" | "kb" | "incidents" | "config";
type QueueFilter = "all" | "mine" | "unassigned" | "urgent" | "overdue";

type TicketRow = {
  id: string;
  protocol: string;
  customer_name: string;
  customer_email: string;
  category_slug: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  order_code: string | null;
  assigned_agent_id: string | null;
  assigned_agent_name: string | null;
  incident_id: string | null;
  version: number;
  sla_health: string;
  sla_first_response_due_at: string;
  sla_resolution_due_at: string;
  created_at: string;
  updated_at: string;
};

type AgentRow = {
  user_id: string;
  display_name: string;
  support_role: string;
  availability_status: string;
  is_active: boolean;
};

type CannedRow = { id: string; title: string; shortcut: string | null; body: string; category_slug: string | null };
type KbRow = { id: string; slug: string; title: string; body: string; visibility: string; category_slug: string; is_published: boolean };
type IncidentRow = { id: string; title: string; description: string; severity: string; status: string; show_public_banner: boolean; public_notice: string | null };

type TicketDetailPayload = {
  ticket: TicketRow;
  messages: Array<{ id: string; sender_type: string; sender_name: string; body: string; is_internal_note: boolean; created_at: string }>;
  events: Array<{ id: number; event_type: string; actor_name: string; created_at: string }>;
  presence: Array<{ user_id: string; agent_name: string; mode: string }>;
  csat: { rating: number; comment: string | null } | null;
  qaReviews: Array<{ id: string; score: number; notes: string | null; created_at: string }>;
  customerContext: {
    orders: Array<{ id: string; order_code: string; status: string; payment_status: string; total_cents: number; tracking_code: string | null }>;
    previousTickets: Array<{ id: string; protocol: string; status: string; subject: string }>;
  };
  aiAssist: {
    triage: { suggestedCategory: string; suggestedPriority: string; confidence: string; rationale: string; suggestedReplyDraft: string };
    summary: string;
    similarTickets: Array<{ id: string; protocol: string; subject: string; similarity: number }>;
  };
};

function priorityTone(p: string): "danger" | "warn" | "info" | "neutral" {
  if (p === "urgent") return "danger";
  if (p === "high") return "warn";
  if (p === "normal") return "info";
  return "neutral";
}

function slaTone(s: string): "ok" | "warn" | "danger" | "neutral" {
  if (s === "overdue") return "danger";
  if (s === "at_risk") return "warn";
  if (s === "on_track" || s === "completed") return "ok";
  return "neutral";
}

export function SupportDashboardClient({ isSupervisor }: { userRole: string; isSupervisor: boolean }) {
  const [section, setSection] = useState<MainSection>("tickets");
  const [queue, setQueue] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [metrics, setMetrics] = useState<SupportDashboardMetrics | null>(null);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Detalhe do ticket selecionado
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [savingTicket, setSavingTicket] = useState(false);
  const [qaScore, setQaScore] = useState(5);
  const [qaNotes, setQaNotes] = useState("");

  // Recursos (Respostas Prontas, KB, Incidentes, SLA)
  const [canned, setCanned] = useState<CannedRow[]>([]);
  const [kbArticles, setKbArticles] = useState<KbRow[]>([]);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [myAvailability, setMyAvailability] = useState("online");

  // Formulários de recursos
  const [cannedTitle, setCannedTitle] = useState("");
  const [cannedBody, setCannedBody] = useState("");
  const [kbTitle, setKbTitle] = useState("");
  const [kbBody, setKbBody] = useState("");
  const [kbVis, setKbVis] = useState<"public" | "internal">("public");
  const [incTitle, setIncTitle] = useState("");
  const [incDesc, setIncDesc] = useState("");
  const [incNotice, setIncNotice] = useState("");
  const [incBanner, setIncBanner] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ queue });
      if (search.trim()) params.set("q", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (priorityFilter) params.set("priority", priorityFilter);

      const res = await fetch(`/api/admin/support/tickets?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Falha ao carregar tickets.");
        return;
      }
      setTickets(Array.isArray(data.tickets) ? data.tickets : []);
      if (data.metrics) setMetrics(data.metrics);
      if (Array.isArray(data.agents)) setAgents(data.agents);
      if (typeof data.currentUserId === "string") setCurrentUserId(data.currentUserId);
    } catch {
      setError("Erro de rede ao consultar Central de Suporte.");
    } finally {
      setLoading(false);
    }
  }, [queue, search, statusFilter, priorityFilter]);

  const loadResources = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/support/resources", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) return;
      if (Array.isArray(data.cannedResponses)) setCanned(data.cannedResponses);
      if (Array.isArray(data.kbArticles)) setKbArticles(data.kbArticles);
      if (Array.isArray(data.incidents)) setIncidents(data.incidents);
    } catch {
      toast("Não foi possível carregar recursos auxiliares de suporte.", "error");
    }
  }, []);

  const loadTicketDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao abrir chamado.", "error");
        return;
      }
      setDetail(data as TicketDetailPayload);
    } catch {
      toast("Erro de rede ao carregar chamado.", "error");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadTickets();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadTickets]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadResources();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadResources]);

  const patchTicket = async (payload: Record<string, unknown>, successMsg: string) => {
    if (!detail) return;
    setSavingTicket(true);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(detail.ticket.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, expectedVersion: detail.ticket.version }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Não foi possível atualizar o chamado.", "error");
        if (res.status === 409) await loadTicketDetail(detail.ticket.id);
        return;
      }
      toast(successMsg, "ok");
      await Promise.all([loadTicketDetail(detail.ticket.id), loadTickets()]);
    } catch {
      toast("Erro de rede ao atualizar chamado.", "error");
    } finally {
      setSavingTicket(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyBody.trim() || !detail) return;
    await patchTicket(
      {
        messageBody: replyBody.trim(),
        isInternalNote,
        ...(!isInternalNote && detail.ticket.status === "open" ? { status: "in_progress" } : {}),
      },
      isInternalNote ? "Nota interna registrada (invisível ao cliente)." : "Resposta enviada ao cliente.",
    );
    setReplyBody("");
  };

  const handleSetAvailability = async (status: string) => {
    setMyAvailability(status);
    try {
      const res = await fetch("/api/admin/support/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "agent_presence", availability_status: status }),
      });
      if (res.ok) toast(`Disponibilidade atualizada para: ${status}.`, "ok");
    } catch {
      toast("Falha ao atualizar disponibilidade.", "error");
    }
  };

  const handleCreateCanned = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/support/resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "canned", title: cannedTitle, body: cannedBody }),
    });
    if (res.ok) {
      toast("Resposta pronta criada.", "ok");
      setCannedTitle("");
      setCannedBody("");
      await loadResources();
    } else {
      toast("Erro ao criar resposta pronta.", "error");
    }
  };

  const handleCreateKb = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/support/resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "kb", title: kbTitle, body: kbBody, visibility: kbVis }),
    });
    if (res.ok) {
      toast("Artigo publicado na Base de Conhecimento.", "ok");
      setKbTitle("");
      setKbBody("");
      await loadResources();
    } else {
      toast("Erro ao criar artigo.", "error");
    }
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/support/resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "incident",
        title: incTitle,
        description: incDesc,
        public_notice: incNotice,
        show_public_banner: incBanner,
      }),
    });
    if (res.ok) {
      toast("Incidente registrado.", "ok");
      setIncTitle("");
      setIncDesc("");
      setIncNotice("");
      setIncBanner(false);
      await loadResources();
    } else {
      toast("Erro ao registrar incidente.", "error");
    }
  };

  const handleResolveIncident = async (id: string) => {
    const res = await fetch("/api/admin/support/resources", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "incident", id, status: "resolved", resolveLinkedTickets: true }),
    });
    if (res.ok) {
      toast("Incidente encerrado e tickets vinculados resolvidos.", "ok");
      await Promise.all([loadResources(), loadTickets()]);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Barra superior: Navegação da Central + Disponibilidade do Atendente */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <div role="tablist" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {(
            [
              ["tickets", "Atendimentos & Dashboard"],
              ["canned", `Respostas Prontas (${canned.length})`],
              ["kb", `Base de Conhecimento (${kbArticles.length})`],
              ["incidents", `Incidentes (${incidents.filter((i) => i.status !== "resolved").length})`],
              ["config", "Equipe & SLA"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              className={section === id ? "button button-primary button-small" : "button button-secondary button-small"}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "0.85rem" }}>
          <span className="muted">Meu status:</span>
          <select value={myAvailability} onChange={(e) => void handleSetAvailability(e.target.value)}>
            <option value="online">Online (recebendo fila)</option>
            <option value="busy">Ocupado</option>
            <option value="away">Ausente</option>
            <option value="offline">Offline</option>
          </select>
        </label>
      </div>

      {/* Dashboard Operacional Real (17 Indicadores OS-01 §5) */}
      {metrics ? (
        <section className="metrics" aria-label="Indicadores reais da Central de Suporte">
          <div className="metric">
            <span>Total / Abertos</span>
            <strong>{metrics.total}</strong>
            <small className="metric-hint">
              {metrics.open} novos · {metrics.awaiting_agent} aguardando · {metrics.in_progress} em andamento
            </small>
          </div>
          <div className="metric">
            <span>Atrasados / Urgentes</span>
            <strong>{metrics.overdue} / {metrics.urgent}</strong>
            <small className="metric-hint">{metrics.unassigned} sem responsável · {metrics.reopened} reabertos</small>
          </div>
          <div className="metric">
            <span>Cumprimento de SLA</span>
            <strong>{metrics.sla_compliance_percent !== null ? `${metrics.sla_compliance_percent}%` : "—"}</strong>
            <small className="metric-hint">
              1ª resp.: {metrics.avg_first_response_minutes !== null ? `${metrics.avg_first_response_minutes} min` : "—"} · Resol.:{" "}
              {metrics.avg_resolution_minutes !== null ? `${metrics.avg_resolution_minutes} min` : "—"}
            </small>
          </div>
          <div className="metric">
            <span>Satisfação (CSAT)</span>
            <strong>{metrics.csat_average !== null ? `${metrics.csat_average} / 5` : "—"}</strong>
            <small className="metric-hint">
              {metrics.csat_count} avaliação(ões) · {metrics.resolved + metrics.closed} resolvidos/encerrados
            </small>
          </div>
        </section>
      ) : null}

      {section === "tickets" ? (
        <div className="split" style={{ alignItems: "start" }}>
          {/* Coluna esquerda: Filas e Lista de Tickets */}
          <section className="panel" aria-labelledby="filas-suporte-titulo">
            <SectionHeading id="filas-suporte-titulo" title="Filas de atendimento" />

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
              {(
                [
                  ["all", "Todos"],
                  ["mine", "Minha fila"],
                  ["unassigned", "Sem responsável"],
                  ["urgent", "Urgentes"],
                  ["overdue", "Em atraso"],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  className={queue === q ? "button button-primary button-small" : "button button-secondary button-small"}
                  onClick={() => setQueue(q)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
              <input
                type="search"
                placeholder="Protocolo, cliente, pedido..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ flex: "1 1 160px" }}
              />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filtrar status">
                <option value="">Status</option>
                {SUPPORT_STATUSES.map((s) => (
                  <option key={s} value={s}>{SUPPORT_STATUS_LABEL[s]}</option>
                ))}
              </select>
              <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Filtrar prioridade">
                <option value="">Prioridade</option>
                {SUPPORT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>{SUPPORT_PRIORITY_LABEL[p]}</option>
                ))}
              </select>
            </div>

            {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}

            {loading ? (
              <p className="row-meta">Carregando chamados...</p>
            ) : tickets.length === 0 ? (
              <div className="empty">
                <p className="empty-title">Nenhum chamado nesta fila</p>
                <p>Os tickets abertos pelo Portal do Cliente ou Chat da Loja aparecem aqui em tempo real.</p>
              </div>
            ) : (
              <ul className="rows">
                {tickets.map((t) => (
                  <li
                    key={t.id}
                    className="row"
                    style={{
                      cursor: "pointer",
                      background: selectedId === t.id ? "rgba(255,255,255,0.06)" : undefined,
                      borderRadius: "8px",
                    }}
                    onClick={() => void loadTicketDetail(t.id)}
                  >
                    <div className="row-main">
                      <p className="row-title">
                        <code>{t.protocol}</code> · {t.subject}
                      </p>
                      <p className="row-meta">
                        {t.customer_name} · {SUPPORT_STATUS_LABEL[t.status]} ·{" "}
                        {t.assigned_agent_name ?? "Sem responsável"}
                        {t.order_code ? ` · Pedido ${t.order_code}` : ""}
                      </p>
                    </div>
                    <div style={{ display: "flex", gap: "4px", flexDirection: "column", alignItems: "flex-end" }}>
                      <Badge tone={priorityTone(t.priority)}>{SUPPORT_PRIORITY_LABEL[t.priority]}</Badge>
                      <Badge tone={slaTone(t.sla_health)}>SLA: {t.sla_health}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Coluna direita: Atendimento Completo + Contexto do Cliente + IA Assistiva */}
          <section className="panel" aria-labelledby="detalhe-ticket-titulo">
            <SectionHeading id="detalhe-ticket-titulo" title={detail ? `Atendimento · ${detail.ticket.protocol}` : "Selecione um chamado"} />

            {detailLoading ? (
              <p className="row-meta">Carregando conversa e contexto do cliente...</p>
            ) : !detail ? (
              <p className="row-meta">Clique em um chamado na fila ao lado para visualizar o histórico, pedidos do cliente, notas internas e responder.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {/* Alerta de presença simultânea anti-colisão */}
                {detail.presence.filter((p) => p.user_id !== currentUserId).length > 0 ? (
                  <p className="feedback feedback-info" role="status">
                    Atenção (anti-colisão):{" "}
                    {detail.presence
                      .filter((p) => p.user_id !== currentUserId)
                      .map((p) => p.agent_name)
                      .join(", ")}{" "}
                    também está visualizando este chamado agora.
                  </p>
                ) : null}

                {/* Controles rápidos: Status, Prioridade, Atribuição */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" }}>
                  <label className="field">
                    <span>Status</span>
                    <select
                      value={detail.ticket.status}
                      disabled={savingTicket}
                      onChange={(e) => void patchTicket({ status: e.target.value }, "Status atualizado.")}
                    >
                      {SUPPORT_STATUSES.map((s) => (
                        <option key={s} value={s}>{SUPPORT_STATUS_LABEL[s]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Prioridade</span>
                    <select
                      value={detail.ticket.priority}
                      disabled={savingTicket}
                      onChange={(e) => void patchTicket({ priority: e.target.value }, "Prioridade atualizada.")}
                    >
                      {SUPPORT_PRIORITIES.map((p) => (
                        <option key={p} value={p}>{SUPPORT_PRIORITY_LABEL[p]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Responsável</span>
                    <select
                      value={detail.ticket.assigned_agent_id ?? ""}
                      disabled={savingTicket}
                      onChange={(e) =>
                        void patchTicket({ assignedAgentId: e.target.value || null }, "Responsável atualizado.")
                      }
                    >
                      <option value="">Sem responsável</option>
                      {currentUserId ? <option value={currentUserId}>Atribuir para mim</option> : null}
                      {agents
                        .filter((a) => a.user_id !== currentUserId)
                        .map((a) => (
                          <option key={a.user_id} value={a.user_id}>{a.display_name}</option>
                        ))}
                    </select>
                  </label>
                </div>

                {/* Painel de IA Assistiva (revisão humana obrigatória) */}
                <details style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "10px" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "0.9rem" }}>
                    IA Assistiva · Resumo, Triagem e Similares (revisão humana obrigatória)
                  </summary>
                  <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.85rem" }}>
                    <p style={{ margin: 0 }}>{detail.aiAssist.summary}</p>
                    <p className="row-meta" style={{ margin: 0 }}>
                      Triagem sugerida: <strong>{detail.aiAssist.triage.suggestedCategory}</strong> · Prioridade:{" "}
                      <strong>{detail.aiAssist.triage.suggestedPriority}</strong> ({detail.aiAssist.triage.rationale})
                    </p>
                    {detail.aiAssist.similarTickets.length > 0 ? (
                      <p className="row-meta" style={{ margin: 0 }}>
                        Tickets similares:{" "}
                        {detail.aiAssist.similarTickets.map((s) => `${s.protocol} (${Math.round(s.similarity * 100)}%)`).join(", ")}
                      </p>
                    ) : null}
                    <div>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => {
                          setIsInternalNote(false);
                          setReplyBody(
                            renderCannedTemplate(detail.aiAssist.triage.suggestedReplyDraft, {
                              cliente_nome: detail.ticket.customer_name,
                              protocolo: detail.ticket.protocol,
                              pedido_codigo: detail.ticket.order_code,
                            }),
                          );
                        }}
                      >
                        Carregar rascunho sugerido para revisão
                      </button>
                    </div>
                  </div>
                </details>

                {/* Contexto Completo do Cliente (Pedidos reais em store_orders + Chamados) */}
                <details style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "10px" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "0.9rem" }}>
                    Contexto do Cliente ({detail.customerContext.orders.length} pedido(s) · {detail.customerContext.previousTickets.length} chamado(s) anterior(es))
                  </summary>
                  <div style={{ marginTop: "8px", fontSize: "0.85rem", display: "flex", flexDirection: "column", gap: "6px" }}>
                    <p className="row-meta" style={{ margin: 0 }}>
                      {detail.ticket.customer_name} · {detail.ticket.customer_email}
                    </p>
                    {detail.customerContext.orders.map((ord) => (
                      <div key={ord.id} className="row-meta">
                        Pedido <strong>{ord.order_code}</strong> · {formatBRL(ord.total_cents)} · {ord.status} ({ord.payment_status})
                        {ord.tracking_code ? ` · Rastreio: ${ord.tracking_code}` : ""}
                      </div>
                    ))}
                    {detail.csat ? (
                      <div className="row-meta">
                        CSAT deste ticket: <strong>{detail.csat.rating}/5</strong> {detail.csat.comment ? `— "${detail.csat.comment}"` : ""}
                      </div>
                    ) : null}
                  </div>
                </details>

                {/* Conversa e Notas Internas */}
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "320px", overflowY: "auto" }}>
                  {detail.messages.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: m.is_internal_note ? "1px dashed #F5B547" : "1px solid var(--border)",
                        background: m.is_internal_note ? "rgba(245, 181, 71, 0.08)" : "rgba(255,255,255,0.02)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", marginBottom: "4px" }}>
                        <strong>
                          {m.is_internal_note ? "NOTA INTERNA (oculta do cliente)" : m.sender_type === "agent" ? `Equipe (${m.sender_name})` : m.sender_name}
                        </strong>
                        <span className="muted">{new Date(m.created_at).toLocaleString("pt-BR")}</span>
                      </div>
                      <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "0.9rem" }}>{m.body}</p>
                    </div>
                  ))}
                </div>

                {/* Formulário de Resposta / Nota Interna + Respostas Prontas */}
                <form onSubmit={handleSendReply} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.85rem" }}>
                      <input type="checkbox" checked={isInternalNote} onChange={(e) => setIsInternalNote(e.target.checked)} />
                      Nota interna (invisível ao cliente)
                    </label>
                    {canned.length > 0 ? (
                      <select
                        aria-label="Inserir resposta pronta"
                        defaultValue=""
                        onChange={(e) => {
                          const found = canned.find((c) => c.id === e.target.value);
                          if (found) {
                            setReplyBody(
                              renderCannedTemplate(found.body, {
                                cliente_nome: detail.ticket.customer_name,
                                protocolo: detail.ticket.protocol,
                                pedido_codigo: detail.ticket.order_code,
                              }),
                            );
                          }
                          e.target.value = "";
                        }}
                      >
                        <option value="">Inserir resposta pronta...</option>
                        {canned.map((c) => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                  <textarea
                    rows={3}
                    required
                    placeholder={isInternalNote ? "Escreva uma nota interna para a equipe..." : "Escreva a resposta para o cliente..."}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                  />
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button type="submit" className="button button-primary button-small" disabled={savingTicket}>
                      {savingTicket ? "Enviando..." : isInternalNote ? "Salvar nota interna" : "Enviar resposta ao cliente"}
                    </button>
                  </div>
                </form>

                {/* Avaliação QA Interna */}
                {isSupervisor ? (
                  <details style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "10px" }}>
                    <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "0.85rem" }}>
                      Avaliação de Qualidade (QA) · {detail.qaReviews.length} registro(s)
                    </summary>
                    <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
                      <select value={qaScore} onChange={(e) => setQaScore(Number(e.target.value))}>
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>Nota QA: {n}/5</option>
                        ))}
                      </select>
                      <input
                        placeholder="Observação de qualidade..."
                        value={qaNotes}
                        onChange={(e) => setQaNotes(e.target.value)}
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => void patchTicket({ action: "qa_review", score: qaScore, notes: qaNotes }, "Avaliação QA registrada.")}
                      >
                        Registrar QA
                      </button>
                    </div>
                  </details>
                ) : null}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {section === "canned" ? (
        <section className="panel">
          <SectionHeading id="canned-titulo" title="Biblioteca de Respostas Prontas" />
          <form onSubmit={handleCreateCanned} style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
            <input required placeholder="Título do modelo" value={cannedTitle} onChange={(e) => setCannedTitle(e.target.value)} />
            <textarea
              required
              rows={3}
              placeholder="Texto com variáveis seguras: {{cliente_nome}}, {{protocolo}}, {{pedido_codigo}}"
              value={cannedBody}
              onChange={(e) => setCannedBody(e.target.value)}
            />
            <div>
              <button type="submit" className="button button-primary button-small">+ Salvar resposta pronta</button>
            </div>
          </form>
          <ul className="rows">
            {canned.map((c) => (
              <li key={c.id} className="row">
                <div className="row-main">
                  <p className="row-title">{c.title}</p>
                  <p className="row-meta">{c.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {section === "kb" ? (
        <section className="panel">
          <SectionHeading id="kb-titulo" title="Base de Conhecimento (Pública e Interna)" />
          <form onSubmit={handleCreateKb} style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input required placeholder="Título do artigo" value={kbTitle} onChange={(e) => setKbTitle(e.target.value)} style={{ flex: 1 }} />
              <select value={kbVis} onChange={(e) => setKbVis(e.target.value as "public" | "internal")}>
                <option value="public">Público (visível na loja)</option>
                <option value="internal">Interno (apenas equipe)</option>
              </select>
            </div>
            <textarea required rows={4} placeholder="Conteúdo detalhado do artigo..." value={kbBody} onChange={(e) => setKbBody(e.target.value)} />
            <div>
              <button type="submit" className="button button-primary button-small">+ Publicar artigo</button>
            </div>
          </form>
          <ul className="rows">
            {kbArticles.map((a) => (
              <li key={a.id} className="row">
                <div className="row-main">
                  <p className="row-title">
                    {a.title} <Badge tone={a.visibility === "public" ? "ok" : "neutral"}>{a.visibility === "public" ? "Público" : "Interno"}</Badge>
                  </p>
                  <p className="row-meta">/{a.slug} · {a.body.slice(0, 140)}...</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {section === "incidents" ? (
        <section className="panel">
          <SectionHeading id="incidents-titulo" title="Gestão de Incidentes" />
          {isSupervisor ? (
            <form onSubmit={handleCreateIncident} style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
              <input required placeholder="Título do incidente" value={incTitle} onChange={(e) => setIncTitle(e.target.value)} />
              <textarea required rows={2} placeholder="Descrição técnica e impacto" value={incDesc} onChange={(e) => setIncDesc(e.target.value)} />
              <input placeholder="Aviso público opcional na Central de Suporte" value={incNotice} onChange={(e) => setIncNotice(e.target.value)} />
              <label style={{ display: "inline-flex", gap: "8px", alignItems: "center", fontSize: "0.85rem" }}>
                <input type="checkbox" checked={incBanner} onChange={(e) => setIncBanner(e.target.checked)} />
                Exibir aviso na Central de Suporte da loja
              </label>
              <div>
                <button type="submit" className="button button-primary button-small">+ Registrar incidente</button>
              </div>
            </form>
          ) : null}
          <ul className="rows">
            {incidents.map((inc) => (
              <li key={inc.id} className="row">
                <div className="row-main">
                  <p className="row-title">
                    {inc.title} <Badge tone={inc.status === "resolved" ? "ok" : "warn"}>{inc.status}</Badge>
                  </p>
                  <p className="row-meta">{inc.description}</p>
                </div>
                {isSupervisor && inc.status !== "resolved" ? (
                  <button type="button" className="button button-secondary button-small" onClick={() => void handleResolveIncident(inc.id)}>
                    Resolver + encerrar tickets vinculados
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {section === "config" ? (
        <section className="panel">
          <SectionHeading id="config-suporte-titulo" title="Categorias, Equipe e SLA Comercial" />
          <p className="row-meta" style={{ marginBottom: "12px" }}>
            Política padrão OS-01 ativa: Horário comercial Seg–Sex 09h às 18h (Brasília) · Meta de 1ª resposta humana em 1 dia útil · Estimativa de resolução em 3 dias úteis · Pausa automática em &ldquo;Aguardando cliente&rdquo;.
          </p>
          <ul className="rows">
            {INITIAL_SUPPORT_CATEGORIES.map((c) => (
              <li key={c.slug} className="row">
                <div className="row-main">
                  <p className="row-title">{c.name}</p>
                  <p className="row-meta">
                    Slug: <code>{c.slug}</code> · Prioridade padrão: {SUPPORT_PRIORITY_LABEL[c.defaultPriority]}
                    {c.capturesDiagnostics ? " · Captura diagnóstico técnico sanitizado" : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
