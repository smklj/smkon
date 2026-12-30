"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { DataTable, type DataColumn } from "@/components/admin/table/DataTable";
import { SectionHeading } from "@/components/ui/PageHeader";
import { renderSupportTemplate } from "@/lib/support/triage";
import { useModalA11y } from "@/lib/ui/use-modal-a11y";
import {
  INCIDENT_STATUS_LABEL,
  INCIDENT_TYPE_LABEL,
  SUPPORT_CHANNEL_LABEL,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABEL,
  TICKET_STATUSES,
  TICKET_STATUS_LABEL,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
  type SupportAttachment,
  type SupportChannel,
  type SupportDashboardMetrics,
  type SupportEvent,
  type SupportInternalNote,
  type SupportMessage,
  type SupportSettings,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support/types";

type AdminTab =
  | "overview"
  | "tickets"
  | "templates"
  | "articles"
  | "incidents"
  | "config";

type TicketView = "all" | "mine" | "unassigned" | "urgent" | "overdue";

type TicketRow = SupportTicket & {
  sla: { firstResponse: string; resolution: string; isOverdue: boolean };
};

type TicketDetailResponse = {
  ticket: SupportTicket;
  sla: { firstResponse: string; resolution: string; isOverdue: boolean };
  otherViewerActive: boolean;
  messages: SupportMessage[];
  internalNotes: SupportInternalNote[];
  attachments: SupportAttachment[];
  events: SupportEvent[];
  satisfaction: { rating: number; resolved_confirmed: boolean; comment: string | null; created_at: string } | null;
  customerProfile: {
    name: string;
    email: string;
    phone: string | null;
    ticketHistory: Array<{ id: string; protocol: string; subject: string; status: TicketStatus; created_at: string }>;
    recentOrders: Array<{ order_code: string; status: string; payment_status: string; created_at: string }>;
  };
  assistive: {
    triage: { suggestedCategorySlug: string; suggestedPriority: TicketPriority; confidence: string; reasons: string[] };
    duplicates: Array<{ id: string; protocol: string; reason: string }>;
    escalation: { shouldEscalate: boolean; targetLevel: number; reason: string | null };
  };
};

type ResourcesResponse = {
  settings: SupportSettings;
  queues: Array<{ id: string; slug: string; name: string; description: string; is_default: boolean }>;
  categories: Array<{ id: string; slug: string; name: string; default_priority: TicketPriority }>;
  agents: Array<{ user_id: string; display_name: string; is_active: boolean; is_available: boolean; is_supervisor: boolean; max_concurrent_tickets: number }>;
  templates: Array<{ id: string; category: string; title: string; body: string }>;
  articles: Array<{ id: string; slug: string; category: string; title: string; summary: string; body: string; status: string; view_count: number; helpful_count: number }>;
  incidents: Array<{ id: string; code: string; title: string; summary: string; incident_type: IncidentType; severity: IncidentSeverity; status: IncidentStatus; root_cause: string; resolution_notes: string; started_at: string }>;
  slaRules: Array<{ id: string; name: string; priority: TicketPriority; first_response_minutes: number; resolution_minutes: number }>;
  notifications: Array<{ id: string; recipient_type: string; recipient_address: string | null; event_type: string; status: string; error_detail: string | null; created_at: string }>;
};

async function readJsonSafe<T = Record<string, unknown>>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
}

function fmtMinutes(min: number | null): string {
  if (min === null) return "—";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function statusBadgeClass(status: TicketStatus): string {
  if (status === "resolved") return "badge badge-ok";
  if (status === "waiting_customer") return "badge badge-warn";
  if (status === "open" || status === "waiting_support") return "badge badge-info";
  return "badge";
}

function priorityBadgeClass(priority: TicketPriority): string {
  if (priority === "urgent") return "badge badge-danger";
  if (priority === "high") return "badge badge-warn";
  return "badge";
}

function senderRoleLabel(senderType: SupportMessage["sender_type"]): string {
  if (senderType === "agent") return "Equipe";
  if (senderType === "system") return "Sistema";
  return "Cliente";
}

export function SupportAdminClient({
  currentUserId,
  canWrite,
  canManage,
}: {
  currentUserId: string;
  canWrite: boolean;
  canManage: boolean;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Dashboard state
  const [metrics, setMetrics] = useState<SupportDashboardMetrics | null>(null);
  const [incidentSuggestion, setIncidentSuggestion] = useState<{ suggested: boolean; categorySlug: string | null; distinctCustomers: number } | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  // Tickets list state
  const [view, setView] = useState<TicketView>("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [page, setPage] = useState(1);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [ticketsStatus, setTicketsStatus] = useState<"loading" | "error" | "ready">("loading");
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  // Ticket detail drawer state
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyNextStatus, setReplyNextStatus] = useState<TicketStatus>("waiting_customer");
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<"internal" | "qa_review" | "escalation">("internal");
  const [busyAction, setBusyAction] = useState(false);

  // Resources state
  const [resources, setResources] = useState<ResourcesResponse | null>(null);

  // Forms for resources
  const [newTplTitle, setNewTplTitle] = useState("");
  const [newTplCat, setNewTplCat] = useState("pedidos");
  const [newTplBody, setNewTplBody] = useState("");

  const [newArtTitle, setNewArtTitle] = useState("");
  const [newArtCat, setNewArtCat] = useState("pedidos");
  const [newArtSummary, setNewArtSummary] = useState("");
  const [newArtBody, setNewArtBody] = useState("");

  const [newIncTitle, setNewIncTitle] = useState("");
  const [newIncType, setNewIncType] = useState<IncidentType>("instability");
  const [newIncSeverity, setNewIncSeverity] = useState<IncidentSeverity>("high");
  const [newIncSummary, setNewIncSummary] = useState("");

  const [outOfHoursMsg, setOutOfHoursMsg] = useState("");
  const [autoRouting, setAutoRouting] = useState(true);
  const [firstRespDays, setFirstRespDays] = useState(1);
  const [stdEstDays, setStdEstDays] = useState(3);
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

  const drawerRef = useRef<HTMLElement>(null);
  const ticketsAbortRef = useRef<AbortController | null>(null);
  const detailSeqRef = useRef(0);

  const closeDrawer = useCallback(() => {
    detailSeqRef.current += 1;
    setSelectedTicketId(null);
    setDetail(null);
    setReplyText("");
    setNoteText("");
  }, []);

  // Acessibilidade do drawer lateral: Escape, focus trap, restauração de foco e bloqueio de scroll.
  useModalA11y(drawerRef, Boolean(selectedTicketId), closeDrawer);

  const loadDashboard = useCallback(async () => {
    setDashboardError(null);
    try {
      const res = await fetch("/api/admin/support/dashboard");
      const data = await readJsonSafe<{
        error?: string;
        metrics?: SupportDashboardMetrics;
        incidentSuggestion?: { suggested: boolean; categorySlug: string | null; distinctCustomers: number } | null;
      }>(res);
      if (!res.ok || !data) {
        setDashboardError(data?.error || "Não foi possível carregar indicadores.");
        return;
      }
      if (data.metrics) setMetrics(data.metrics);
      setIncidentSuggestion(data.incidentSuggestion ?? null);
    } catch {
      setDashboardError("Falha de rede ao carregar o dashboard de suporte.");
    }
  }, []);

  const loadResources = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/support/resources");
      const data = await readJsonSafe<ResourcesResponse & { error?: string }>(res);
      if (!res.ok || !data) {
        setFeedback({ kind: "err", text: data?.error || "Não foi possível carregar configurações e recursos de suporte." });
        return;
      }
      setResources(data);
      if (data.settings) {
        setOutOfHoursMsg(data.settings.out_of_hours_message || "");
        setAutoRouting(Boolean(data.settings.auto_routing_enabled));
        setFirstRespDays(Number(data.settings.first_response_target_business_days || 1));
        setStdEstDays(Number(data.settings.standard_response_estimate_business_days || 3));
      }
    } catch {
      setFeedback({ kind: "err", text: "Falha ao carregar configurações e recursos de suporte." });
    }
  }, []);

  const loadTickets = useCallback(async () => {
    ticketsAbortRef.current?.abort();
    const controller = new AbortController();
    ticketsAbortRef.current = controller;
    setTicketsStatus("loading");
    setTicketsError(null);
    try {
      const qs = new URLSearchParams({
        view,
        page: String(page),
        pageSize: "20",
      });
      if (search.trim()) qs.set("q", search.trim());
      if (statusFilter) qs.set("status", statusFilter);
      if (priorityFilter) qs.set("priority", priorityFilter);
      if (categoryFilter) qs.set("category", categoryFilter);

      const res = await fetch(`/api/admin/support/tickets?${qs.toString()}`, { signal: controller.signal });
      const data = await readJsonSafe<{ error?: string; items?: TicketRow[]; total?: number }>(res);
      if (controller.signal.aborted) return;
      if (!res.ok || !data) {
        setTicketsStatus("error");
        setTicketsError(data?.error || "Erro ao carregar fila de tickets.");
        return;
      }
      setTickets(data.items ?? []);
      setTicketsTotal(Number(data.total ?? 0));
      setTicketsStatus("ready");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setTicketsStatus("error");
      setTicketsError("Falha de rede ao listar tickets.");
    }
  }, [view, page, search, statusFilter, priorityFilter, categoryFilter]);

  const loadTicketDetail = useCallback(async (id: string) => {
    const seq = ++detailSeqRef.current;
    setSelectedTicketId(id);
    setDetailLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(id)}`);
      const data = await readJsonSafe<TicketDetailResponse & { error?: string }>(res);
      if (seq !== detailSeqRef.current) return;
      if (!res.ok || !data) {
        setFeedback({ kind: "err", text: data?.error || "Não foi possível abrir o ticket." });
        setDetailLoading(false);
        return;
      }
      setDetail(data);
    } catch {
      if (seq !== detailSeqRef.current) return;
      setFeedback({ kind: "err", text: "Erro de rede ao carregar detalhes do ticket." });
    } finally {
      if (seq === detailSeqRef.current) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadDashboard();
      void loadResources();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadDashboard, loadResources]);

  useEffect(() => {
    if (tab !== "tickets") return;
    const delay = search.trim() ? 300 : 0;
    const t = window.setTimeout(() => {
      void loadTickets();
    }, delay);
    return () => {
      window.clearTimeout(t);
      ticketsAbortRef.current?.abort();
    };
  }, [tab, loadTickets, search]);

  function openQueueFilter(targetView: TicketView, targetStatus = "") {
    setView(targetView);
    setStatusFilter(targetStatus);
    setPriorityFilter("");
    setCategoryFilter("");
    setPage(1);
    setTab("tickets");
  }

  async function patchSelectedTicket(patch: Record<string, unknown>) {
    if (!detail || !canWrite) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(detail.ticket.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_version: detail.ticket.version,
          ...patch,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Erro ao atualizar ticket." });
        return;
      }
      setFeedback({ kind: "ok", text: "Ticket atualizado com sucesso." });
      await Promise.all([loadTicketDetail(detail.ticket.id), loadTickets(), loadDashboard()]);
    } catch {
      setFeedback({ kind: "err", text: "Falha de comunicação ao atualizar o ticket." });
    } finally {
      setBusyAction(false);
    }
  }

  async function sendAgentReply(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !replyText.trim() || !canWrite) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(detail.ticket.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reply",
          body: replyText.trim(),
          next_status: replyNextStatus,
          idempotency_key: `reply-${detail.ticket.id}-${Date.now()}`,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Não foi possível enviar a resposta." });
        return;
      }
      setReplyText("");
      setFeedback({ kind: "ok", text: "Resposta enviada ao cliente e registrada na linha do tempo." });
      await Promise.all([loadTicketDetail(detail.ticket.id), loadTickets(), loadDashboard()]);
    } catch {
      setFeedback({ kind: "err", text: "Erro de rede ao enviar resposta." });
    } finally {
      setBusyAction(false);
    }
  }

  async function sendInternalNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !noteText.trim() || !canWrite) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${encodeURIComponent(detail.ticket.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "internal_note",
          body: noteText.trim(),
          note_type: noteType,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Não foi possível salvar a nota interna." });
        return;
      }
      setNoteText("");
      setFeedback({ kind: "ok", text: "Nota interna registrada (invisível ao cliente)." });
      await loadTicketDetail(detail.ticket.id);
    } catch {
      setFeedback({ kind: "err", text: "Erro de rede ao salvar nota interna." });
    } finally {
      setBusyAction(false);
    }
  }

  async function createResource(payload: Record<string, unknown>, onSuccess: () => void) {
    if (!canManage) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/support/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Erro ao salvar registro." });
        return;
      }
      onSuccess();
      setFeedback({ kind: "ok", text: "Registro salvo com sucesso." });
      await loadResources();
    } catch {
      setFeedback({ kind: "err", text: "Erro de rede ao salvar registro." });
    } finally {
      setBusyAction(false);
    }
  }

  async function patchResource(payload: Record<string, unknown>, successText: string) {
    if (!canManage) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/support/resources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Erro ao atualizar registro." });
        return;
      }
      setFeedback({ kind: "ok", text: successText });
      await loadResources();
    } catch {
      setFeedback({ kind: "err", text: "Erro de rede ao atualizar registro." });
    } finally {
      setBusyAction(false);
    }
  }

  async function deleteResource(resource: string, id: string) {
    if (!canManage) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/admin/support/resources?resource=${encodeURIComponent(resource)}&id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        setFeedback({ kind: "err", text: data?.error || "Falha ao excluir." });
        return;
      }
      setConfirmDeleteTplId(null);
      setFeedback({ kind: "ok", text: "Item excluído." });
      await loadResources();
    } catch {
      setFeedback({ kind: "err", text: "Erro de rede ao excluir." });
    } finally {
      setBusyAction(false);
    }
  }

  const columns: DataColumn<TicketRow>[] = [
    {
      id: "protocol",
      header: "Protocolo",
      width: "165px",
      render: (row) => (
        <button
          type="button"
          className={selectedTicketId === row.id ? "support-proto-btn is-selected" : "support-proto-btn"}
          aria-pressed={selectedTicketId === row.id}
          onClick={() => void loadTicketDetail(row.id)}
        >
          {row.protocol}
        </button>
      ),
    },
    {
      id: "subject",
      header: "Assunto & Cliente",
      render: (row) => (
        <div>
          <div className="support-subject-title">{row.subject}</div>
          <div className="row-meta">
            {row.customer_name} · {row.customer_email}
            {row.order_code ? ` · Pedido ${row.order_code}` : ""}
          </div>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      width: "160px",
      render: (row) => (
        <span className={statusBadgeClass(row.status)}>
          {TICKET_STATUS_LABEL[row.status]}
        </span>
      ),
    },
    {
      id: "priority",
      header: "Prioridade",
      width: "115px",
      render: (row) => (
        <span className={priorityBadgeClass(row.priority)}>
          {TICKET_PRIORITY_LABEL[row.priority]}
        </span>
      ),
    },
    {
      id: "sla",
      header: "SLA",
      width: "115px",
      hideOnMobile: true,
      render: (row) => (
        <span
          className={
            row.sla.isOverdue
              ? "support-sla-label is-overdue"
              : row.sla.firstResponse === "at_risk"
                ? "support-sla-label is-risk"
                : "support-sla-label"
          }
        >
          {row.sla.isOverdue ? "Em atraso" : row.sla.firstResponse === "at_risk" ? "Risco SLA" : "No prazo"}
        </span>
      ),
    },
    {
      id: "updated",
      header: "Atualizado",
      width: "140px",
      align: "end",
      hideOnMobile: true,
      render: (row) => <span className="row-meta dt-nowrap">{fmtDate(row.updated_at)}</span>,
    },
  ];

  const tabs: Array<[AdminTab, string]> = [
    ["overview", "Visão geral & Relatórios"],
    ["tickets", "Tickets & Filas"],
    ["templates", "Respostas prontas"],
    ["articles", "Base de conhecimento"],
    ["incidents", "Incidentes"],
    ["config", "Equipe, SLA & Horários"],
  ];

  return (
    <div className="support-admin">
      {/* Navegação interna acessível */}
      <div className="support-admin-tabs" role="tablist" aria-label="Seções da Central de Suporte">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            id={`support-tab-${key}`}
            type="button"
            role="tab"
            aria-controls={`support-panel-${key}`}
            aria-selected={tab === key}
            className={tab === key ? "support-admin-tab is-active" : "support-admin-tab"}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && !selectedTicketId ? (
        <p
          className={feedback.kind === "err" ? "feedback feedback-error" : "feedback feedback-ok"}
          role={feedback.kind === "err" ? "alert" : "status"}
        >
          {feedback.text}
        </p>
      ) : null}

      {/* ABA 1: VISÃO GERAL & DASHBOARD REAL (3 Faixas Hierárquicas) */}
      {tab === "overview" ? (
        <div id="support-panel-overview" role="tabpanel" aria-labelledby="support-tab-overview" className="support-admin-stack">
          {dashboardError ? (
            <div className="panel support-admin-stack">
              <p className="feedback feedback-error" role="alert">
                {dashboardError}
              </p>
              <div>
                <button type="button" className="button button-secondary" onClick={() => void loadDashboard()}>
                  Tentar novamente
                </button>
              </div>
            </div>
          ) : null}

          {incidentSuggestion?.suggested ? (
            <section className="panel support-admin-incident-alert">
              <SectionHeading
                id="alerta-incidente"
                title="Sugestão assistiva de incidente"
                aside={<span className="badge badge-warn">requer confirmação humana</span>}
              />
              <p className="row-meta">
                Foram detectados <strong>{incidentSuggestion.distinctCustomers}</strong> clientes distintos relatando ocorrências na categoria{" "}
                <strong>{incidentSuggestion.categorySlug}</strong> nas últimas 2 horas.
              </p>
              <div className="support-admin-form-actions">
                <button type="button" className="button button-primary" onClick={() => setTab("incidents")}>
                  Avaliar e abrir incidente
                </button>
              </div>
            </section>
          ) : null}

          <section className="panel support-admin-stack" aria-labelledby="kpis-suporte">
            <SectionHeading
              id="kpis-suporte"
              title="Indicadores operacionais (dados reais)"
              aside={
                <button type="button" className="button button-secondary" onClick={() => void loadDashboard()}>
                  Atualizar
                </button>
              }
            />

            {metrics ? (
              <>
                {/* Faixa 1: Atenção Imediata (clicável para abrir a fila filtrada) */}
                <div className="support-kpi-alert-grid">
                  <button
                    type="button"
                    className={`support-kpi-card${metrics.overdue > 0 ? " is-danger" : ""}`}
                    onClick={() => openQueueFilter("overdue")}
                  >
                    <span className="support-kpi-card-label">Em atraso (SLA)</span>
                    <strong className="support-kpi-card-value">{metrics.overdue}</strong>
                    <span className="support-kpi-card-hint">Abrir fila em atraso →</span>
                  </button>

                  <button
                    type="button"
                    className={`support-kpi-card${metrics.urgent > 0 ? " is-warn" : ""}`}
                    onClick={() => openQueueFilter("urgent")}
                  >
                    <span className="support-kpi-card-label">Urgentes ativos</span>
                    <strong className="support-kpi-card-value">{metrics.urgent}</strong>
                    <span className="support-kpi-card-hint">Filtrar urgentes →</span>
                  </button>

                  <button
                    type="button"
                    className={`support-kpi-card${metrics.unassigned > 0 ? " is-gold" : ""}`}
                    onClick={() => openQueueFilter("unassigned")}
                  >
                    <span className="support-kpi-card-label">Sem responsável</span>
                    <strong className="support-kpi-card-value">{metrics.unassigned}</strong>
                    <span className="support-kpi-card-hint">Assumir tickets →</span>
                  </button>

                  <button
                    type="button"
                    className="support-kpi-card"
                    onClick={() => openQueueFilter("all", "waiting_support")}
                  >
                    <span className="support-kpi-card-label">Aguardando suporte</span>
                    <strong className="support-kpi-card-value">{metrics.waiting_support}</strong>
                    <span className="support-kpi-card-hint">Ver pendentes →</span>
                  </button>
                </div>

                {/* Faixa 2: Performance & Qualidade (componente .metrics nativo) */}
                <div className="metrics">
                  <div className="metric">
                    <span>Cumprimento SLA</span>
                    <strong>{metrics.sla_compliance_percent !== null ? `${metrics.sla_compliance_percent}%` : "—"}</strong>
                  </div>
                  <div className="metric">
                    <span>Média 1ª resposta</span>
                    <strong>{fmtMinutes(metrics.avg_first_response_minutes)}</strong>
                  </div>
                  <div className="metric">
                    <span>Média resolução</span>
                    <strong>{fmtMinutes(metrics.avg_resolution_minutes)}</strong>
                  </div>
                  <div className="metric">
                    <span>Satisfação (CSAT)</span>
                    <strong>{metrics.avg_csat !== null ? `${metrics.avg_csat}/5 (${metrics.csat_count})` : "—"}</strong>
                  </div>
                </div>

                {/* Faixa 3: Funil completo por status */}
                <div className="support-kpi-funnel">
                  {[
                    ["Total", metrics.total],
                    ["Abertos", metrics.open],
                    ["Em análise", metrics.in_analysis],
                    ["Em andamento", metrics.in_progress],
                    ["Aguard. cliente", metrics.waiting_customer],
                    ["Resolvidos", metrics.resolved],
                    ["Encerrados", metrics.closed],
                    ["Reabertos", metrics.reopened],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="support-kpi-mini">
                      <span>{label}</span>
                      <strong>{val}</strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="skeleton-list" aria-label="Carregando indicadores">
                <span />
                <span />
              </div>
            )}
          </section>

          {metrics ? (
            <div className="support-admin-grid-2">
              <section className="panel">
                <SectionHeading id="vol-cat" title="Volume por categoria" />
                {metrics.by_category.length === 0 ? (
                  <p className="muted">Nenhum ticket registrado ainda.</p>
                ) : (
                  <ul className="rows">
                    {metrics.by_category.map((c) => (
                      <li key={c.category_slug} className="support-admin-volume-row">
                        <span>{c.category_slug}</span>
                        <strong>{c.count}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="panel">
                <SectionHeading id="vol-canal" title="Volume por canal" />
                {metrics.by_channel.length === 0 ? (
                  <p className="muted">Nenhum ticket registrado ainda.</p>
                ) : (
                  <ul className="rows">
                    {metrics.by_channel.map((c) => (
                      <li key={c.channel} className="support-admin-volume-row">
                        <span>{SUPPORT_CHANNEL_LABEL[c.channel as SupportChannel] || c.channel}</span>
                        <strong>{c.count}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ABA 2: TICKETS & FILAS (com Drawer lateral de detalhe) */}
      {tab === "tickets" ? (
        <div id="support-panel-tickets" role="tabpanel" aria-labelledby="support-tab-tickets" className="support-admin-stack">
          <section className="panel">
            <div className="support-admin-views" role="group" aria-label="Filas rápidas">
              {(
                [
                  ["all", "Todos os tickets"],
                  ["mine", "Minha fila"],
                  ["unassigned", "Sem responsável"],
                  ["urgent", "Urgentes"],
                  ["overdue", "Em atraso"],
                ] as Array<[TicketView, string]>
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  className={view === v ? "button button-primary" : "button button-secondary"}
                  onClick={() => {
                    setView(v);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="support-admin-toolbar">
              <input
                type="search"
                className="support-admin-input support-admin-search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar protocolo, cliente, e-mail ou pedido..."
                aria-label="Buscar tickets"
              />
              <select
                className="support-admin-select"
                aria-label="Filtrar por status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Todos os status</option>
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>
                ))}
              </select>
              <select
                className="support-admin-select"
                aria-label="Filtrar por prioridade"
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Todas prioridades</option>
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>{TICKET_PRIORITY_LABEL[p]}</option>
                ))}
              </select>
              <select
                className="support-admin-select"
                aria-label="Filtrar por categoria"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Todas categorias</option>
                {(resources?.categories ?? []).map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
            </div>

            <DataTable
              caption="Fila de tickets da Central de Suporte"
              columns={columns}
              rows={tickets}
              rowKey={(r) => r.id}
              status={ticketsStatus}
              errorMessage={ticketsError}
              onRetry={() => void loadTickets()}
              empty={{
                title: "Nenhum ticket encontrado neste filtro",
                description: "Quando um cliente abrir um chamado na Central de Suporte da loja, ele aparecerá aqui imediatamente.",
              }}
              footer={
                ticketsTotal > 20 ? (
                  <div className="support-pagination">
                    <span className="row-meta">Total: {ticketsTotal} ticket(s)</span>
                    <div className="support-pagination-actions">
                      <button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                        Anterior
                      </button>
                      <button type="button" className="button button-secondary" disabled={page * 20 >= ticketsTotal} onClick={() => setPage((p) => p + 1)}>
                        Próxima
                      </button>
                    </div>
                  </div>
                ) : null
              }
            />
          </section>
        </div>
      ) : null}

      {/* ABA 3: RESPOSTAS PRONTAS */}
      {tab === "templates" ? (
        <section id="support-panel-templates" role="tabpanel" aria-labelledby="support-tab-templates" className="panel">
          <SectionHeading
            id="tpl-titulo"
            title="Biblioteca de respostas prontas"
            aside={<span className="muted">variáveis seguras: &#123;&#123;cliente&#125;&#125;, &#123;&#123;protocolo&#125;&#125;, &#123;&#123;pedido&#125;&#125;</span>}
          />
          {canManage ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void createResource(
                  { resource: "template", title: newTplTitle, category: newTplCat, body: newTplBody },
                  () => {
                    setNewTplTitle("");
                    setNewTplBody("");
                  },
                );
              }}
              className="support-admin-form"
            >
              <div className="support-admin-form-row">
                <input
                  className="support-admin-input"
                  aria-label="Título do modelo de resposta pronta"
                  value={newTplTitle}
                  onChange={(e) => setNewTplTitle(e.target.value)}
                  placeholder="Título do modelo"
                  required
                />
                <input
                  className="support-admin-input"
                  aria-label="Categoria da resposta pronta"
                  value={newTplCat}
                  onChange={(e) => setNewTplCat(e.target.value)}
                  placeholder="Categoria (ex.: pedidos)"
                  required
                />
              </div>
              <textarea
                className="support-admin-textarea"
                aria-label="Texto da resposta pronta"
                rows={3}
                value={newTplBody}
                onChange={(e) => setNewTplBody(e.target.value)}
                placeholder="Olá, {{cliente}}! Recebemos seu protocolo {{protocolo}} referente ao pedido {{pedido}}..."
                required
              />
              <div className="support-admin-form-actions">
                <button type="submit" className="button button-primary" disabled={busyAction}>
                  Criar resposta pronta
                </button>
              </div>
            </form>
          ) : null}

          <div className="support-admin-list">
            {(resources?.templates ?? []).length === 0 ? (
              <p className="muted">Nenhuma resposta pronta cadastrada ainda.</p>
            ) : (
              (resources?.templates ?? []).map((t) => (
                <div key={t.id} className="support-admin-card">
                  <div className="support-admin-card-head">
                    <div>
                      <span className="badge">{t.category}</span>{" "}
                      <strong>{t.title}</strong>
                    </div>
                    {canManage ? (
                      confirmDeleteTplId === t.id ? (
                        <div className="support-admin-form-actions">
                          <button
                            type="button"
                            className="button button-danger button-small"
                            disabled={busyAction}
                            onClick={() => void deleteResource("template", t.id)}
                          >
                            Confirmar exclusão
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={busyAction}
                            onClick={() => setConfirmDeleteTplId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={busyAction}
                          onClick={() => setConfirmDeleteTplId(t.id)}
                        >
                          Excluir
                        </button>
                      )
                    ) : null}
                  </div>
                  <p className="support-admin-card-body">{t.body}</p>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {/* ABA 4: BASE DE CONHECIMENTO */}
      {tab === "articles" ? (
        <section id="support-panel-articles" role="tabpanel" aria-labelledby="support-tab-articles" className="panel">
          <SectionHeading
            id="kb-titulo"
            title="Base de conhecimento"
            aside={<span className="muted">somente publicados aparecem na loja</span>}
          />
          {canManage ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void createResource(
                  { resource: "article", title: newArtTitle, category: newArtCat, summary: newArtSummary, body: newArtBody, status: "published" },
                  () => {
                    setNewArtTitle("");
                    setNewArtSummary("");
                    setNewArtBody("");
                  },
                );
              }}
              className="support-admin-form"
            >
              <div className="support-admin-form-row">
                <input
                  className="support-admin-input"
                  aria-label="Título do artigo"
                  value={newArtTitle}
                  onChange={(e) => setNewArtTitle(e.target.value)}
                  placeholder="Título do artigo"
                  required
                />
                <input
                  className="support-admin-input"
                  aria-label="Categoria do artigo"
                  value={newArtCat}
                  onChange={(e) => setNewArtCat(e.target.value)}
                  placeholder="Categoria"
                  required
                />
              </div>
              <input
                className="support-admin-input"
                aria-label="Resumo curto do artigo"
                value={newArtSummary}
                onChange={(e) => setNewArtSummary(e.target.value)}
                placeholder="Resumo curto (opcional)"
              />
              <textarea
                className="support-admin-textarea"
                aria-label="Conteúdo do artigo"
                rows={4}
                value={newArtBody}
                onChange={(e) => setNewArtBody(e.target.value)}
                placeholder="Conteúdo aprovado do artigo..."
                required
              />
              <div className="support-admin-form-actions">
                <button type="submit" className="button button-primary" disabled={busyAction}>
                  Publicar artigo aprovado
                </button>
              </div>
            </form>
          ) : null}

          <div className="support-admin-list">
            {(resources?.articles ?? []).length === 0 ? (
              <p className="muted">Nenhum artigo cadastrado na base de conhecimento.</p>
            ) : (
              (resources?.articles ?? []).map((a) => (
                <div key={a.id} className="support-admin-card">
                  <div className="support-admin-card-head">
                    <div>
                      <strong>{a.title}</strong>{" "}
                      <span className={a.status === "published" ? "badge badge-ok" : "badge"}>
                        {a.status === "published" ? "Publicado" : a.status}
                      </span>
                      <div className="row-meta">Categoria: {a.category}</div>
                    </div>
                    {canManage ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={busyAction}
                        onClick={() =>
                          void patchResource(
                            { resource: "article", id: a.id, status: a.status === "published" ? "archived" : "published" },
                            "Status do artigo atualizado.",
                          )
                        }
                      >
                        {a.status === "published" ? "Despublicar" : "Publicar"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {/* ABA 5: GESTÃO DE INCIDENTES */}
      {tab === "incidents" ? (
        <section id="support-panel-incidents" role="tabpanel" aria-labelledby="support-tab-incidents" className="panel">
          <SectionHeading
            id="inc-titulo"
            title="Gestão de incidentes"
            aside={<span className="muted">confirmação humana obrigatória</span>}
          />
          {canManage ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void createResource(
                  { resource: "incident", title: newIncTitle, incident_type: newIncType, severity: newIncSeverity, summary: newIncSummary },
                  () => {
                    setNewIncTitle("");
                    setNewIncSummary("");
                  },
                );
              }}
              className="support-admin-form"
            >
              <input
                className="support-admin-input"
                aria-label="Título do incidente"
                value={newIncTitle}
                onChange={(e) => setNewIncTitle(e.target.value)}
                placeholder="Título do incidente (ex.: Instabilidade no checkout PIX)"
                required
              />
              <div className="support-admin-form-row">
                <select
                  className="support-admin-select"
                  aria-label="Tipo de incidente"
                  value={newIncType}
                  onChange={(e) => setNewIncType(e.target.value as IncidentType)}
                >
                  {Object.entries(INCIDENT_TYPE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                <select
                  className="support-admin-select"
                  aria-label="Severidade do incidente"
                  value={newIncSeverity}
                  onChange={(e) => setNewIncSeverity(e.target.value as IncidentSeverity)}
                >
                  <option value="low">Severidade: Baixa</option>
                  <option value="medium">Severidade: Média</option>
                  <option value="high">Severidade: Alta</option>
                  <option value="critical">Severidade: Crítica</option>
                </select>
              </div>
              <textarea
                className="support-admin-textarea"
                aria-label="Descrição do impacto e sintomas do incidente"
                rows={3}
                value={newIncSummary}
                onChange={(e) => setNewIncSummary(e.target.value)}
                placeholder="Descrição do impacto e sintomas..."
              />
              <div className="support-admin-form-actions">
                <button type="submit" className="button button-primary" disabled={busyAction}>
                  Registrar incidente confirmado
                </button>
              </div>
            </form>
          ) : null}

          <div className="support-admin-list">
            {(resources?.incidents ?? []).length === 0 ? (
              <p className="muted">Nenhum incidente registrado.</p>
            ) : (
              (resources?.incidents ?? []).map((inc) => (
                <div key={inc.id} className="support-admin-card">
                  <div className="support-admin-card-head">
                    <div>
                      <strong>{inc.code} — {inc.title}</strong>
                      <div className="row-meta">
                        {INCIDENT_TYPE_LABEL[inc.incident_type]} · Severidade: {inc.severity} · Status: {INCIDENT_STATUS_LABEL[inc.status]}
                      </div>
                    </div>
                    {canManage && inc.status !== "closed" ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={busyAction}
                        onClick={() =>
                          void patchResource(
                            { resource: "incident", id: inc.id, status: inc.status === "resolved" ? "closed" : "resolved" },
                            "Incidente atualizado.",
                          )
                        }
                      >
                        {inc.status === "resolved" ? "Encerrar" : "Marcar resolvido"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {/* ABA 6: EQUIPE, HORÁRIOS, SLA E NOTIFICAÇÕES */}
      {tab === "config" ? (
        <div id="support-panel-config" role="tabpanel" aria-labelledby="support-tab-config" className="support-admin-stack">
          <section className="panel">
            <SectionHeading id="cfg-horarios" title="Horário de atendimento, prazos e roteamento" />
            <div className="support-admin-stack">
              <label className="support-check-row">
                <input
                  type="checkbox"
                  checked={autoRouting}
                  onChange={(e) => setAutoRouting(e.target.checked)}
                  disabled={!canManage}
                />
                <span>Ativar distribuição automática de tickets para atendentes disponíveis</span>
              </label>

              <div className="support-admin-form-row">
                <label className="support-admin-field">
                  <span>Meta de 1ª resposta humana (dias úteis)</span>
                  <input
                    type="number"
                    className="support-admin-input"
                    min={1}
                    max={10}
                    value={firstRespDays}
                    onChange={(e) => setFirstRespDays(Number(e.target.value))}
                    disabled={!canManage}
                  />
                </label>
                <label className="support-admin-field">
                  <span>Prazo estimado padrão (dias úteis)</span>
                  <input
                    type="number"
                    className="support-admin-input"
                    min={1}
                    max={30}
                    value={stdEstDays}
                    onChange={(e) => setStdEstDays(Number(e.target.value))}
                    disabled={!canManage}
                  />
                </label>
              </div>

              <label className="support-admin-field">
                <span>Mensagem fora do expediente</span>
                <textarea
                  className="support-admin-textarea"
                  rows={3}
                  value={outOfHoursMsg}
                  onChange={(e) => setOutOfHoursMsg(e.target.value)}
                  disabled={!canManage}
                />
              </label>

              {canManage ? (
                <div className="support-admin-form-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={busyAction}
                    onClick={() =>
                      void patchResource(
                        {
                          resource: "settings",
                          auto_routing_enabled: autoRouting,
                          first_response_target_business_days: firstRespDays,
                          standard_response_estimate_business_days: stdEstDays,
                          out_of_hours_message: outOfHoursMsg,
                        },
                        "Configurações de horário e roteamento salvas.",
                      )
                    }
                  >
                    Salvar configurações
                  </button>
                </div>
              ) : null}
            </div>
          </section>

          <div className="split">
            <section className="panel">
              <SectionHeading id="cfg-equipe" title="Equipe de suporte" aside={<span className="muted">{resources?.agents?.length ?? 0} atendente(s)</span>} />
              {(resources?.agents ?? []).length === 0 ? (
                <p className="muted">Nenhum atendente configurado neste workspace.</p>
              ) : (
                <ul className="rows">
                  {(resources?.agents ?? []).map((ag) => (
                    <li key={ag.user_id} className="row">
                      <div className="row-main">
                        <p className="row-title">{ag.display_name}</p>
                        <p className="row-meta">
                          {ag.is_supervisor ? "Supervisor" : "Atendente"} · limite {ag.max_concurrent_tickets} tickets simultâneos
                        </p>
                      </div>
                      <span className={ag.is_active && ag.is_available ? "badge badge-ok" : "badge"}>
                        {!ag.is_active ? "Inativo" : ag.is_available ? "Disponível" : "Ocupado"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel">
              <SectionHeading id="cfg-sla" title="Regras de SLA e filas" aside={<span className="muted">{resources?.slaRules?.length ?? 0} regra(s) · {resources?.queues?.length ?? 0} fila(s)</span>} />
              {(resources?.slaRules ?? []).length === 0 ? (
                <p className="muted">Usando prazos padrão das configurações acima.</p>
              ) : (
                <ul className="rows">
                  {(resources?.slaRules ?? []).map((rule) => (
                    <li key={rule.id} className="row">
                      <div className="row-main">
                        <p className="row-title">{rule.name}</p>
                        <p className="row-meta">
                          1ª resposta: {fmtMinutes(rule.first_response_minutes)} · Resolução: {fmtMinutes(rule.resolution_minutes)}
                        </p>
                      </div>
                      <span className={priorityBadgeClass(rule.priority)}>{TICKET_PRIORITY_LABEL[rule.priority]}</span>
                    </li>
                  ))}
                </ul>
              )}
              {(resources?.queues ?? []).length > 0 ? (
                <div className="chips" aria-label="Filas ativas">
                  {(resources?.queues ?? []).map((q) => (
                    <span key={q.id} className="chip">{q.name}{q.is_default ? " (padrão)" : ""}</span>
                  ))}
                </div>
              ) : null}
            </section>
          </div>

          <section className="panel">
            <SectionHeading id="cfg-notif" title="Histórico recente de notificações" aside={<span className="muted">últimos 15 envios</span>} />
            {(resources?.notifications ?? []).length === 0 ? (
              <p className="muted">Nenhuma notificação registrada ainda.</p>
            ) : (
              <ul className="rows">
                {(resources?.notifications ?? []).slice(0, 15).map((n) => (
                  <li key={n.id} className="row-meta support-timeline-item">
                    {fmtDate(n.created_at)} · <strong>{n.event_type}</strong> · {n.recipient_type} ({n.status})
                    {n.error_detail ? ` · ${n.error_detail}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {/* DRAWER LATERAL DESLIZANTE — DETALHE DO TICKET */}
      {selectedTicketId ? (
        <div
          className="support-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDrawer();
          }}
        >
          <aside
            ref={drawerRef}
            tabIndex={-1}
            className="support-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ticket-detalhe-titulo"
          >
            <header className="support-drawer-head">
              <div className="support-drawer-head-copy">
                {detail ? (
                  <>
                    <div className="row-meta">
                      <strong>{detail.ticket.protocol}</strong> · Canal: {SUPPORT_CHANNEL_LABEL[detail.ticket.channel]} · v{detail.ticket.version}
                    </div>
                    <h2 id="ticket-detalhe-titulo" className="support-drawer-title">
                      {detail.ticket.subject}
                    </h2>
                    <div className="row-meta">
                      Cliente: <strong>{detail.customerProfile.name}</strong> ({detail.customerProfile.email})
                      {detail.ticket.order_code ? ` · Pedido ${detail.ticket.order_code}` : ""}
                    </div>
                  </>
                ) : (
                  <h2 id="ticket-detalhe-titulo" className="support-drawer-title">
                    Carregando ticket...
                  </h2>
                )}
              </div>
              <button
                type="button"
                className="admin-modal-close"
                onClick={closeDrawer}
                aria-label="Fechar detalhe do ticket"
                title="Fechar (Esc)"
              >
                ✕
              </button>
            </header>

            <div className="support-drawer-body">
              {feedback ? (
                <p
                  className={feedback.kind === "err" ? "feedback feedback-error" : "feedback feedback-ok"}
                  role={feedback.kind === "err" ? "alert" : "status"}
                >
                  {feedback.text}
                </p>
              ) : null}
              {detailLoading || !detail ? (
                <div className="skeleton-list" aria-label="Carregando conversa e histórico">
                  <span />
                  <span />
                  <span />
                </div>
              ) : (
                <>
                  {detail.otherViewerActive ? (
                    <p className="feedback feedback-error" role="alert">
                      Atenção: outro atendente visualizou este ticket nos últimos 5 minutos. O controle de concorrência otimista protege contra sobrescrita.
                    </p>
                  ) : null}

                  {/* Controles rápidos de gestão */}
                  {canWrite ? (
                    <div className="support-drawer-controls">
                      <label className="support-admin-field">
                        <span>Status</span>
                        <select
                          className="support-admin-select"
                          disabled={busyAction}
                          value={detail.ticket.status}
                          onChange={(e) => void patchSelectedTicket({ status: e.target.value })}
                        >
                          {TICKET_STATUSES.map((s) => (
                            <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>
                          ))}
                        </select>
                      </label>

                      <label className="support-admin-field">
                        <span>Prioridade</span>
                        <select
                          className="support-admin-select"
                          disabled={busyAction}
                          value={detail.ticket.priority}
                          onChange={(e) => void patchSelectedTicket({ priority: e.target.value })}
                        >
                          {TICKET_PRIORITIES.map((p) => (
                            <option key={p} value={p}>{TICKET_PRIORITY_LABEL[p]}</option>
                          ))}
                        </select>
                      </label>

                      <label className="support-admin-field">
                        <span>Escalonamento</span>
                        <select
                          className="support-admin-select"
                          disabled={busyAction}
                          value={String(detail.ticket.escalated_level)}
                          onChange={(e) => void patchSelectedTicket({ escalated_level: Number(e.target.value) })}
                        >
                          <option value="0">Nível 0 — Atendente</option>
                          <option value="1">Nível 1 — Supervisor</option>
                          <option value="2">Nível 2 — Administrador</option>
                        </select>
                      </label>

                      {(resources?.agents ?? []).length > 0 ? (
                        <label className="support-admin-field">
                          <span>Responsável</span>
                          <select
                            className="support-admin-select"
                            disabled={busyAction}
                            value={detail.ticket.assigned_to ?? ""}
                            onChange={(e) => void patchSelectedTicket({ assigned_to: e.target.value || null })}
                          >
                            <option value="">Sem responsável</option>
                            {(resources?.agents ?? []).map((ag) => (
                              <option key={ag.user_id} value={ag.user_id}>{ag.display_name}</option>
                            ))}
                          </select>
                        </label>
                      ) : null}

                      {detail.ticket.assigned_to !== currentUserId ? (
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={busyAction}
                          onClick={() => void patchSelectedTicket({ assigned_to: currentUserId })}
                        >
                          Assumir ticket
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Triagem assistiva + Perfil do Cliente */}
                  <div className="support-drawer-context-grid">
                    <div className="support-admin-card">
                      <strong>Triagem assistiva (revisão humana)</strong>
                      <p className="row-meta">
                        Sugestão: categoria <strong>{detail.assistive.triage.suggestedCategorySlug}</strong> · prioridade{" "}
                        <strong>{TICKET_PRIORITY_LABEL[detail.assistive.triage.suggestedPriority]}</strong> ({detail.assistive.triage.confidence})
                      </p>
                      <p className="row-meta">{detail.assistive.triage.reasons.join("; ")}</p>
                      {detail.assistive.duplicates.length > 0 ? (
                        <p className="support-drawer-warn-text">
                          Possível duplicidade: {detail.assistive.duplicates.map((d) => `${d.protocol} (${d.reason})`).join(", ")}
                        </p>
                      ) : null}
                      {detail.assistive.escalation.shouldEscalate ? (
                        <p className="support-drawer-danger-text">
                          Recomendação de escalonamento: nível {detail.assistive.escalation.targetLevel} ({detail.assistive.escalation.reason})
                        </p>
                      ) : null}
                    </div>

                    <div className="support-admin-card">
                      <strong>Perfil &amp; Histórico do Cliente</strong>
                      <p className="row-meta">
                        Tickets anteriores: {detail.customerProfile.ticketHistory.length} · Pedidos recentes: {detail.customerProfile.recentOrders.length}
                      </p>
                      {detail.customerProfile.recentOrders.slice(0, 3).map((o) => (
                        <div key={o.order_code} className="row-meta">
                          Pedido {o.order_code} — {o.status} ({o.payment_status})
                        </div>
                      ))}
                      {detail.satisfaction ? (
                        <p className="row-meta">
                          Satisfação (CSAT): <strong>{detail.satisfaction.rating}/5</strong>
                          {detail.satisfaction.resolved_confirmed ? " · resolvido" : " · não resolvido"}
                          {detail.satisfaction.comment ? ` — "${detail.satisfaction.comment}"` : ""}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Conversa pública */}
                  <div>
                    <h3 className="support-drawer-section-title">Conversa com o cliente</h3>
                    <div className="support-thread">
                      {detail.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`support-msg ${
                            m.sender_type === "agent"
                              ? "is-agent"
                              : m.sender_type === "system"
                                ? "is-system"
                                : "is-customer"
                          }`}
                        >
                          <div className="support-msg-meta">
                            <strong>{m.sender_name}</strong> ({senderRoleLabel(m.sender_type)}) · {fmtDate(m.created_at)}
                          </div>
                          <div className="support-msg-body">{m.body}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Anexos privados */}
                  {detail.attachments.length > 0 ? (
                    <div>
                      <h3 className="support-drawer-section-title">Anexos privados</h3>
                      <div className="support-att-row">
                        {detail.attachments.map((att) => (
                          <div key={att.id} className="support-att-chip">
                            <span>{att.file_name} ({Math.max(1, Math.round(att.size_bytes / 1024))} KB)</span>
                            {att.signed_url ? (
                              <>
                                {" · "}
                                <a className="link" href={att.signed_url} target="_blank" rel="noopener noreferrer">
                                  Abrir (link 5 min)
                                </a>
                              </>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Formulário de resposta oficial */}
                  {canWrite ? (
                    <form onSubmit={sendAgentReply} className="support-admin-stack">
                      <div className="support-admin-card-head">
                        <strong className="support-drawer-section-title">Responder cliente</strong>
                        {(resources?.templates ?? []).length > 0 ? (
                          <select
                            className="support-admin-select"
                            defaultValue=""
                            aria-label="Inserir resposta pronta"
                            onChange={(e) => {
                              const tpl = resources?.templates.find((t) => t.id === e.target.value);
                              if (!tpl) return;
                              const days = resources?.settings.first_response_target_business_days ?? 1;
                              const rendered = renderSupportTemplate(tpl.body, {
                                cliente: detail.ticket.customer_name,
                                protocolo: detail.ticket.protocol,
                                pedido: detail.ticket.order_code,
                                prazo_estimado: `${days} ${days === 1 ? "dia útil" : "dias úteis"}`,
                              });
                              setReplyText((prev) => (prev ? `${prev}\n\n${rendered}` : rendered));
                              e.target.value = "";
                            }}
                          >
                            <option value="">Inserir resposta pronta...</option>
                            {(resources?.templates ?? []).map((t) => (
                              <option key={t.id} value={t.id}>[{t.category}] {t.title}</option>
                            ))}
                          </select>
                        ) : null}
                      </div>
                      <textarea
                        className="support-admin-textarea"
                        rows={4}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Escreva a resposta oficial para o cliente..."
                        required
                      />
                      <div className="support-admin-form-actions">
                        <select
                          className="support-admin-select"
                          aria-label="Próximo status após envio"
                          value={replyNextStatus}
                          onChange={(e) => setReplyNextStatus(e.target.value as TicketStatus)}
                        >
                          <option value="waiting_customer">Após envio: Aguardando cliente</option>
                          <option value="in_progress">Após envio: Em andamento</option>
                          <option value="resolved">Após envio: Marcar como Resolvido</option>
                        </select>
                        <button type="submit" className="button button-primary" disabled={busyAction || !replyText.trim()}>
                          Enviar resposta ao cliente
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {/* Notas internas */}
                  <div className="support-notes-box">
                    <h3 className="support-drawer-section-title">Notas internas & Controle de qualidade (invisível ao cliente)</h3>
                    {detail.internalNotes.length === 0 ? (
                      <p className="row-meta">Nenhuma nota interna registrada.</p>
                    ) : (
                      <div className="support-admin-list">
                        {detail.internalNotes.map((n) => (
                          <div key={n.id} className="support-note-item">
                            <div className="row-meta">
                              <strong>{n.author_name}</strong> [{n.note_type}] · {fmtDate(n.created_at)}
                            </div>
                            <div className="support-msg-body">{n.body}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    {canWrite ? (
                      <form onSubmit={sendInternalNote} className="support-admin-stack">
                        <div className="support-admin-form-actions">
                          <select
                            className="support-admin-select"
                            aria-label="Tipo de nota interna"
                            value={noteType}
                            onChange={(e) => setNoteType(e.target.value as "internal" | "qa_review" | "escalation")}
                          >
                            <option value="internal">Nota interna</option>
                            <option value="qa_review">Revisão de qualidade (QA)</option>
                            <option value="escalation">Justificativa de escalonamento</option>
                          </select>
                        </div>
                        <textarea
                          className="support-admin-textarea"
                          rows={2}
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Observação interna para a equipe ou supervisão..."
                        />
                        <div className="support-admin-form-actions">
                          <button type="submit" className="button button-secondary" disabled={busyAction || !noteText.trim()}>
                            Adicionar nota interna
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </div>

                  {/* Linha do tempo imutável */}
                  <details>
                    <summary className="support-timeline-summary">
                      Linha do tempo e auditoria ({detail.events.length} eventos imutáveis)
                    </summary>
                    <ul className="rows support-timeline-list">
                      {detail.events.map((ev) => (
                        <li key={ev.id} className="row-meta support-timeline-item">
                          {fmtDate(ev.created_at)} · <strong>{ev.event_type}</strong> · {ev.actor_name} ({ev.actor_type})
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
