"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  IconArrowUpRight,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconCopy,
  IconLock,
  IconMessage,
  IconSearch,
  IconShield,
  IconStar,
  IconTruck,
} from "@/components/store/StoreIcons";
import {
  DEFAULT_SUPPORT_CATEGORIES,
  TICKET_STATUS_LABEL,
  type TicketStatus,
} from "@/lib/support/types";

type SupportMode = "open" | "track" | "kb";

type SupportMeta = {
  inBusinessHours: boolean;
  outOfHoursMessage: string;
  firstResponseTargetBusinessDays: number;
  standardResponseEstimateBusinessDays: number;
  categories: Array<{ slug: string; name: string; requires_order_code?: boolean }>;
  articles: Array<{ id: string; slug: string; category: string; title: string; summary: string; body: string }>;
};

type CustomerTicketView = {
  ticket: {
    protocol: string;
    subject: string;
    category_slug: string;
    order_code: string | null;
    status: TicketStatus;
    customer_name: string;
    created_at: string;
    updated_at: string;
    first_response_due_at: string | null;
    resolved_at: string | null;
    can_reopen: boolean;
  };
  messages: Array<{
    id: string;
    sender_type: "customer" | "agent" | "system";
    sender_name: string;
    body: string;
    created_at: string;
  }>;
  attachments: Array<{
    id: string;
    file_name: string;
    mime_type: string;
    size_bytes: number;
    signed_url: string | null;
    created_at: string;
  }>;
  satisfaction: { rating: number; resolved_confirmed: boolean; comment: string | null } | null;
};

const MODES: Array<{ id: SupportMode; label: string }> = [
  { id: "open", label: "Abrir Ticket" },
  { id: "track", label: "Consultar Protocolo" },
  { id: "kb", label: "Base de Conhecimento" },
];

function getStatusTone(status: TicketStatus): "open" | "waiting" | "resolved" | "closed" {
  if (status === "resolved") return "resolved";
  if (status === "closed") return "closed";
  if (status === "waiting_customer") return "waiting";
  return "open";
}

function formatSenderRole(senderType: "customer" | "agent" | "system"): string {
  if (senderType === "agent") return "Equipe SMKON";
  if (senderType === "system") return "Sistema";
  return "Você";
}

export default function LojaSuportePage() {
  const [mode, setMode] = useState<SupportMode>("open");
  const [meta, setMeta] = useState<SupportMeta | null>(null);
  const [metaLoaded, setMetaLoaded] = useState(false);

  // Abrir ticket
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [categorySlug, setCategorySlug] = useState("pedidos");
  const [orderCode, setOrderCode] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(false);
  const [openLoading, setOpenLoading] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [createdProtocol, setCreatedProtocol] = useState<string | null>(null);
  const [copiedProto, setCopiedProto] = useState<string | null>(null);

  // Consultar protocolo
  const [trackProtocol, setTrackProtocol] = useState("");
  const [trackEmail, setTrackEmail] = useState("");
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [ticketView, setTicketView] = useState<CustomerTicketView | null>(null);
  const [fromUrlParam, setFromUrlParam] = useState(false);

  // Interações no ticket aberto
  const [replyBody, setReplyBody] = useState("");
  const [replyLoading, setReplyLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ kind: "info" | "ok" | "err"; text: string } | null>(null);
  const [csatRating, setCsatRating] = useState(5);
  const [csatResolved, setCsatResolved] = useState(true);
  const [csatComment, setCsatComment] = useState("");
  const [csatSent, setCsatSent] = useState(false);

  // Base de Conhecimento
  const [kbQuery, setKbQuery] = useState("");
  const [kbCategory, setKbCategory] = useState("all");

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/store/support/meta");
        if (res.ok) {
          const data = (await res.json()) as SupportMeta;
          setMeta(data);
        }
      } catch {
        setMeta(null);
      } finally {
        setMetaLoaded(true);
      }
    })();

    const t = window.setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        const proto = params.get("protocolo");
        if (proto) {
          setTrackProtocol(proto.trim().toUpperCase());
          setFromUrlParam(true);
          setMode("track");
        }
      } catch {
        // ignora URL inválida
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const categories = meta?.categories ?? DEFAULT_SUPPORT_CATEGORIES;
  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === categorySlug),
    [categories, categorySlug],
  );
  const requiresOrderCode = selectedCategory
    ? "requiresOrderCode" in selectedCategory
      ? Boolean(selectedCategory.requiresOrderCode)
      : Boolean(selectedCategory.requires_order_code)
    : false;

  const articles = useMemo(() => meta?.articles ?? [], [meta]);
  const kbCategories = useMemo(() => {
    const distinct = Array.from(new Set(articles.map((a) => a.category).filter(Boolean)));
    return distinct;
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (kbCategory !== "all" && art.category !== kbCategory) return false;
      if (!q) return true;
      return (
        art.title.toLowerCase().includes(q) ||
        art.summary.toLowerCase().includes(q) ||
        art.body.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q)
      );
    });
  }, [articles, kbCategory, kbQuery]);

  function switchMode(next: SupportMode) {
    setMode(next);
    setOpenError(null);
    setTrackError(null);
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + dir + MODES.length) % MODES.length;
    const nextMode = MODES[nextIdx].id;
    switchMode(nextMode);
    const btn = document.getElementById(`support-tab-${nextMode}`);
    btn?.focus();
  }

  async function copyProtocol(proto: string) {
    try {
      await navigator.clipboard.writeText(proto);
      setCopiedProto(proto);
      window.setTimeout(() => {
        setCopiedProto((curr) => (curr === proto ? null : curr));
      }, 2000);
    } catch {
      // clipboard indisponível
    }
  }

  async function handleOpenTicket(e: React.FormEvent) {
    e.preventDefault();
    setOpenError(null);
    setOpenLoading(true);
    try {
      const diagnostics = includeDiagnostics
        ? {
            page_url: window.location.pathname,
            reported_at: new Date().toISOString(),
            browser: navigator.userAgent.slice(0, 120),
          }
        : {};

      const res = await fetch("/api/store/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: customerName,
          customer_email: customerEmail,
          customer_phone: customerPhone || undefined,
          category_slug: categorySlug,
          order_code: orderCode.trim() || undefined,
          subject,
          description,
          channel: "web_center",
          idempotency_key: `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          diagnostics,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOpenError(data.error || "Não foi possível abrir o ticket.");
        return;
      }

      const proto = String(data.ticket.protocol);
      setCreatedProtocol(proto);
      setTrackProtocol(proto);
      setTrackEmail(customerEmail.trim().toLowerCase());
      setSubject("");
      setDescription("");
    } catch {
      setOpenError("Falha de conexão. Tente novamente em instantes.");
    } finally {
      setOpenLoading(false);
    }
  }

  async function loadProtocol(proto: string, email: string) {
    const normalizedProto = proto.trim().toUpperCase();
    const isSwitchingTicket = ticketView?.ticket.protocol !== normalizedProto;

    setTrackError(null);
    setTrackLoading(true);
    setFromUrlParam(false);

    if (isSwitchingTicket) {
      setCsatSent(false);
      setCsatRating(5);
      setCsatResolved(true);
      setCsatComment("");
      setUploadStatus(null);
      setReplyBody("");
    }

    try {
      const qs = email ? `?email=${encodeURIComponent(email.trim().toLowerCase())}` : "";
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(normalizedProto)}${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setTrackError(data.error || "Protocolo não encontrado ou e-mail não confere.");
        setTicketView(null);
        return;
      }
      setTicketView(data as CustomerTicketView);
    } catch {
      setTrackError("Erro ao consultar protocolo. Tente novamente.");
    } finally {
      setTrackLoading(false);
    }
  }

  async function handleCustomerReply(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketView || !replyBody.trim()) return;
    setReplyLoading(true);
    setTrackError(null);
    try {
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(ticketView.ticket.protocol)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reply",
          email: trackEmail || undefined,
          body: replyBody.trim(),
          idempotency_key: `cust-${ticketView.ticket.protocol}-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTrackError(data.error || "Não foi possível enviar sua mensagem.");
        return;
      }
      setReplyBody("");
      await loadProtocol(ticketView.ticket.protocol, trackEmail);
    } catch {
      setTrackError("Erro de rede ao enviar resposta.");
    } finally {
      setReplyLoading(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !ticketView) return;
    setUploadStatus({ kind: "info", text: "Enviando anexo com verificação de segurança..." });
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(
        `/api/store/support/tickets/${encodeURIComponent(ticketView.ticket.protocol)}/attachments`,
        { method: "POST", body: fd },
      );
      const data = await res.json();
      if (!res.ok) {
        setUploadStatus({ kind: "err", text: data.error || "Falha ao enviar anexo." });
        return;
      }
      setUploadStatus({ kind: "ok", text: "Anexo enviado com segurança." });
      await loadProtocol(ticketView.ticket.protocol, trackEmail);
    } catch {
      setUploadStatus({ kind: "err", text: "Falha de rede ao enviar anexo." });
    } finally {
      e.target.value = "";
    }
  }

  async function handleReopen() {
    if (!ticketView) return;
    setTrackError(null);
    setReplyLoading(true);
    try {
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(ticketView.ticket.protocol)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reopen", email: trackEmail || undefined }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setTrackError(data?.error || "Não foi possível reabrir este protocolo.");
        return;
      }
      await loadProtocol(ticketView.ticket.protocol, trackEmail);
    } catch {
      setTrackError("Falha de conexão ao reabrir o protocolo. Tente novamente.");
    } finally {
      setReplyLoading(false);
    }
  }

  async function handleCsat(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketView) return;
    setTrackError(null);
    setReplyLoading(true);
    try {
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(ticketView.ticket.protocol)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "csat",
          email: trackEmail || undefined,
          rating: csatRating,
          resolved_confirmed: csatResolved,
          comment: csatComment.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setTrackError(data?.error || "Não foi possível registrar sua avaliação. Tente novamente.");
        return;
      }
      setCsatSent(true);
      await loadProtocol(ticketView.ticket.protocol, trackEmail);
    } catch {
      setTrackError("Falha de conexão ao enviar sua avaliação. Tente novamente.");
    } finally {
      setReplyLoading(false);
    }
  }

  const firstRespDays = meta?.firstResponseTargetBusinessDays ?? 1;
  const stdEstDays = meta?.standardResponseEstimateBusinessDays ?? 3;

  return (
    <div className="store-ticket-shell">
      {/* Cabeçalho Editorial Estável (zero CLS) */}
      <header className="store-ticket-hero">
        <div className="store-ticket-head">
          <span className="store-ticket-brand-icon" aria-hidden="true">
            <IconMessage size={24} />
          </span>
          <div className="store-ticket-head-copy">
            <span className="store-section-kicker">Central de Suporte SMKON</span>
            <h1 className="store-ticket-title">Atendimento e Protocolos</h1>
            <p className="store-ticket-sub">
              Registre solicitações com protocolo rastreável, envie comprovantes com segurança ou acompanhe respostas da nossa equipe.
            </p>
          </div>
        </div>

        <div
          className={`store-ticket-hours-pill${
            !metaLoaded ? " is-loading" : meta?.inBusinessHours ? " is-online" : " is-offline"
          }`}
          role="status"
        >
          <span className="store-ticket-hours-dot" aria-hidden="true" />
          <span>
            {!metaLoaded
              ? "Verificando expediente..."
              : meta?.inBusinessHours
                ? `Expediente ativo · 1ª resposta em até ${firstRespDays} ${firstRespDays === 1 ? "dia útil" : "dias úteis"}`
                : "Fora do expediente · retorno no próximo dia útil"}
          </span>
        </div>
      </header>

      <div className="store-ticket-layout">
        {/* Coluna Principal */}
        <div className="store-ticket-card">
          {/* Segmented Control acessível (WAI-ARIA Tabs) */}
          <div className="store-ticket-tabs" role="tablist" aria-label="Ações da central de suporte">
            {MODES.map((item, idx) => {
              const isSelected = mode === item.id;
              return (
                <button
                  key={item.id}
                  id={`support-tab-${item.id}`}
                  type="button"
                  role="tab"
                  tabIndex={isSelected ? 0 : -1}
                  aria-selected={isSelected}
                  aria-controls={`support-panel-${item.id}`}
                  className={isSelected ? "store-ticket-tab is-active" : "store-ticket-tab"}
                  onClick={() => switchMode(item.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  <span>{item.label}</span>
                  {item.id === "kb" && articles.length > 0 ? (
                    <span className="store-ticket-tab-count">{articles.length}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* PAINEL 1: ABRIR TICKET */}
          {mode === "open" ? (
            <div
              id="support-panel-open"
              role="tabpanel"
              aria-labelledby="support-tab-open"
              className="store-ticket-tabpanel"
            >
              {meta && !meta.inBusinessHours && meta.outOfHoursMessage ? (
                <div className="store-ticket-notice">
                  <IconClock size={16} />
                  <p>{meta.outOfHoursMessage}</p>
                </div>
              ) : null}

              {createdProtocol ? (
                <div className="store-ticket-created" role="status">
                  <div className="store-ticket-created-head">
                    <div>
                      <span className="store-ticket-created-kicker">Solicitação registrada com sucesso</span>
                      <strong className="store-ticket-created-title">
                        Protocolo <code>{createdProtocol}</code>
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="store-btn store-btn-secondary store-btn-sm"
                      onClick={() => void copyProtocol(createdProtocol)}
                    >
                      {copiedProto === createdProtocol ? <IconCheck size={14} /> : <IconCopy size={14} />}
                      <span>{copiedProto === createdProtocol ? "Copiado" : "Copiar código"}</span>
                    </button>
                  </div>
                  <p className="store-ticket-muted">
                    Guarde este protocolo. Você já pode acompanhar o atendimento, complementar informações ou anexar comprovantes.
                  </p>
                  <div className="store-ticket-actions-row">
                    <button
                      type="button"
                      className="store-btn store-btn-primary"
                      onClick={() => {
                        switchMode("track");
                        void loadProtocol(createdProtocol, trackEmail);
                      }}
                    >
                      Acompanhar Protocolo
                    </button>
                    <button
                      type="button"
                      className="store-btn store-btn-secondary"
                      onClick={() => setCreatedProtocol(null)}
                    >
                      Abrir nova solicitação
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleOpenTicket} className="store-ticket-form">
                  <div className="store-ticket-grid-2">
                    <label className="store-ticket-field">
                      <span>Nome completo *</span>
                      <input
                        className="store-input"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        required
                        minLength={2}
                        maxLength={120}
                        autoComplete="name"
                        placeholder="Seu nome completo"
                      />
                    </label>
                    <label className="store-ticket-field">
                      <span>E-mail *</span>
                      <input
                        className="store-input"
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        required
                        maxLength={254}
                        autoComplete="email"
                        placeholder="seu@email.com"
                      />
                    </label>
                  </div>

                  <div className="store-ticket-grid-2">
                    <label className="store-ticket-field">
                      <span>WhatsApp / Telefone (opcional)</span>
                      <input
                        className="store-input"
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        maxLength={32}
                        autoComplete="tel"
                        placeholder="(11) 99999-9999"
                      />
                    </label>
                    <label className="store-ticket-field">
                      <span>Categoria do atendimento *</span>
                      <select
                        className="store-input"
                        value={categorySlug}
                        onChange={(e) => setCategorySlug(e.target.value)}
                      >
                        {categories.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="store-ticket-grid-subject">
                    <label className="store-ticket-field">
                      <span>{requiresOrderCode ? "Código do Pedido *" : "Código do Pedido (opcional)"}</span>
                      <input
                        className="store-input store-input-mono"
                        value={orderCode}
                        onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                        placeholder="SMK-261219-1234"
                        required={requiresOrderCode}
                      />
                    </label>
                    <label className="store-ticket-field">
                      <span>Assunto *</span>
                      <input
                        className="store-input"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        required
                        minLength={3}
                        maxLength={180}
                        placeholder="Resumo direto da sua dúvida ou ocorrência"
                      />
                    </label>
                  </div>

                  <label className="store-ticket-field">
                    <span>Descrição detalhada *</span>
                    <textarea
                      className="store-input store-textarea"
                      rows={5}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      required
                      minLength={10}
                      maxLength={8000}
                      placeholder="Descreva o ocorrido com os detalhes relevantes. Nunca informe senhas ou dados completos de cartão."
                    />
                  </label>

                  <label className="store-ticket-check">
                    <input
                      type="checkbox"
                      checked={includeDiagnostics}
                      onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                    />
                    <span>
                      Incluir diagnóstico técnico básico (página, data e navegador — nunca coleta senhas ou dados sensíveis).
                    </span>
                  </label>

                  {openError ? (
                    <p role="alert" className="store-ticket-error">
                      {openError}
                    </p>
                  ) : null}

                  <div className="store-ticket-submit-bar">
                    <span className="store-ticket-submit-hint">
                      <IconLock size={13} />
                      <span>Protocolo protegido por verificação de e-mail</span>
                    </span>
                    <button type="submit" className="store-btn store-btn-primary store-ticket-submit-btn" disabled={openLoading}>
                      {openLoading ? "Registrando solicitação..." : "Enviar Solicitação"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : null}

          {/* PAINEL 2: CONSULTAR PROTOCOLO */}
          {mode === "track" ? (
            <div
              id="support-panel-track"
              role="tabpanel"
              aria-labelledby="support-tab-track"
              className="store-ticket-tabpanel store-ticket-stack"
            >
              {fromUrlParam && !ticketView ? (
                <div className="store-ticket-notice">
                  <IconLock size={16} />
                  <p>
                    Confirme abaixo o e-mail utilizado na abertura do protocolo <strong>{trackProtocol}</strong> para visualizar o histórico.
                  </p>
                </div>
              ) : null}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadProtocol(trackProtocol, trackEmail);
                }}
                className="store-ticket-track-form"
              >
                <label className="store-ticket-field">
                  <span>Protocolo *</span>
                  <input
                    className="store-input store-input-mono"
                    value={trackProtocol}
                    onChange={(e) => setTrackProtocol(e.target.value.toUpperCase())}
                    placeholder="SUP-261219-A1B2C3"
                    required
                  />
                </label>
                <label className="store-ticket-field">
                  <span>E-mail usado na abertura *</span>
                  <input
                    className="store-input"
                    type="email"
                    value={trackEmail}
                    onChange={(e) => setTrackEmail(e.target.value)}
                    placeholder="seu@email.com"
                    autoComplete="email"
                    required
                  />
                </label>
                <button type="submit" className="store-btn store-btn-primary store-ticket-track-btn" disabled={trackLoading}>
                  {trackLoading ? "Consultando..." : "Consultar"}
                </button>
              </form>

              {trackError ? (
                <p role="alert" className="store-ticket-error">
                  {trackError}
                </p>
              ) : null}

              {ticketView ? (
                <div className="store-ticket-detail">
                  <div className="store-ticket-detail-head">
                    <div className="store-ticket-detail-meta-wrap">
                      <div className="store-ticket-proto-line">
                        <span className="store-ticket-proto-code">{ticketView.ticket.protocol}</span>
                        <button
                          type="button"
                          className="store-ticket-copy-inline"
                          onClick={() => void copyProtocol(ticketView.ticket.protocol)}
                          aria-label="Copiar protocolo"
                          title="Copiar protocolo"
                        >
                          {copiedProto === ticketView.ticket.protocol ? <IconCheck size={13} /> : <IconCopy size={13} />}
                        </button>
                        {ticketView.ticket.order_code ? (
                          <span className="store-ticket-order-ref">Pedido {ticketView.ticket.order_code}</span>
                        ) : null}
                      </div>
                      <h2 className="store-ticket-detail-title">{ticketView.ticket.subject}</h2>
                    </div>
                    <span className={`store-ticket-status-pill is-${getStatusTone(ticketView.ticket.status)}`}>
                      {TICKET_STATUS_LABEL[ticketView.ticket.status]}
                    </span>
                  </div>

                  {/* Histórico de mensagens com diferenciação direcional e suporte a 'system' */}
                  <div className="store-ticket-messages" aria-label="Histórico de mensagens do protocolo">
                    {ticketView.messages.map((m) => {
                      if (m.sender_type === "system") {
                        return (
                          <div key={m.id} className="store-ticket-msg is-system">
                            <span className="store-ticket-msg-system-meta">
                              {formatSenderRole(m.sender_type)} · {new Date(m.created_at).toLocaleString("pt-BR")}
                            </span>
                            <div className="store-ticket-msg-body">{m.body}</div>
                          </div>
                        );
                      }
                      const isAgent = m.sender_type === "agent";
                      return (
                        <div key={m.id} className={`store-ticket-msg ${isAgent ? "is-agent" : "is-customer"}`}>
                          <div className="store-ticket-msg-meta">
                            <strong>{m.sender_name}</strong>
                            <span className="store-ticket-msg-role">{formatSenderRole(m.sender_type)}</span>
                            <span>· {new Date(m.created_at).toLocaleString("pt-BR")}</span>
                          </div>
                          <div className="store-ticket-msg-body">{m.body}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Anexos */}
                  <div className="store-ticket-attachments">
                    <div className="store-ticket-att-header">
                      <div>
                        <div className="store-ticket-field-label">Anexos do chamado</div>
                        <p className="store-ticket-muted">Formatos aceitos: PNG, JPG, WEBP, PDF ou TXT (máx. 10 MB)</p>
                      </div>
                      {ticketView.ticket.status !== "closed" ? (
                        <label className="store-ticket-upload-btn store-btn store-btn-secondary store-btn-sm">
                          <IconShield size={14} />
                          <span>Anexar arquivo</span>
                          <input
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                            onChange={handleFileUpload}
                            className="sr-only"
                          />
                        </label>
                      ) : null}
                    </div>

                    {ticketView.attachments.length > 0 ? (
                      <ul className="store-ticket-att-list">
                        {ticketView.attachments.map((att) => (
                          <li key={att.id} className="store-ticket-att-chip">
                            {att.signed_url ? (
                              <a href={att.signed_url} target="_blank" rel="noopener noreferrer" className="cart-link">
                                {att.file_name}
                              </a>
                            ) : (
                              <span>{att.file_name}</span>
                            )}
                            <span className="store-ticket-muted">{Math.max(1, Math.round(att.size_bytes / 1024))} KB</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {uploadStatus ? (
                      <p
                        role={uploadStatus.kind === "err" ? "alert" : "status"}
                        className={uploadStatus.kind === "err" ? "store-ticket-error" : "store-ticket-muted"}
                      >
                        {uploadStatus.text}
                      </p>
                    ) : null}
                  </div>

                  {/* Responder ou Reabrir */}
                  {ticketView.ticket.status !== "closed" ? (
                    <form onSubmit={handleCustomerReply} className="store-ticket-reply-form">
                      <label className="store-ticket-field">
                        <span>Nova mensagem para a equipe</span>
                        <textarea
                          className="store-input store-textarea"
                          rows={3}
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          placeholder="Escreva uma resposta ou complemento para este protocolo..."
                          required
                        />
                      </label>
                      <div className="store-ticket-reply-actions">
                        <button
                          type="submit"
                          className="store-btn store-btn-primary"
                          disabled={replyLoading || !replyBody.trim()}
                        >
                          {replyLoading ? "Enviando..." : "Enviar Mensagem"}
                        </button>
                      </div>
                    </form>
                  ) : ticketView.ticket.can_reopen ? (
                    <div className="store-ticket-reply-actions">
                      <button
                        type="button"
                        className="store-btn store-btn-secondary"
                        disabled={replyLoading}
                        onClick={() => void handleReopen()}
                      >
                        Reabrir Protocolo
                      </button>
                    </div>
                  ) : null}

                  {/* Pesquisa de Satisfação (CSAT) */}
                  {(ticketView.ticket.status === "resolved" || ticketView.ticket.status === "closed") &&
                  !ticketView.satisfaction &&
                  !csatSent ? (
                    <form onSubmit={handleCsat} className="store-ticket-csat">
                      <div>
                        <strong className="store-ticket-csat-title">Avalie nosso atendimento</strong>
                        <p className="store-ticket-muted">Sua avaliação ajuda a calibrar a qualidade da equipe SMKON.</p>
                      </div>
                      <div className="store-ticket-csat-stars" role="group" aria-label="Nota de satisfação de 1 a 5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={
                              csatRating === n
                                ? "store-btn store-btn-primary store-btn-sm"
                                : "store-btn store-btn-secondary store-btn-sm"
                            }
                            onClick={() => setCsatRating(n)}
                            aria-label={`Nota ${n} de 5`}
                            aria-pressed={csatRating === n}
                          >
                            <IconStar size={12} />
                            <span>{n}</span>
                          </button>
                        ))}
                      </div>
                      <label className="store-ticket-check">
                        <input
                          type="checkbox"
                          checked={csatResolved}
                          onChange={(e) => setCsatResolved(e.target.checked)}
                        />
                        <span>Minha solicitação foi resolvida</span>
                      </label>
                      <textarea
                        className="store-input store-textarea"
                        rows={2}
                        value={csatComment}
                        onChange={(e) => setCsatComment(e.target.value)}
                        placeholder="Comentário opcional sobre o atendimento..."
                      />
                      <div className="store-ticket-reply-actions">
                        <button type="submit" className="store-btn store-btn-primary" disabled={replyLoading}>
                          Enviar Avaliação
                        </button>
                      </div>
                    </form>
                  ) : ticketView.satisfaction ? (
                    <div className="store-ticket-csat-done">
                      <IconStar size={14} />
                      <span>
                        Avaliação registrada: <strong>{ticketView.satisfaction.rating} / 5</strong>. Obrigado pelo seu feedback!
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* PAINEL 3: BASE DE CONHECIMENTO */}
          {mode === "kb" ? (
            <div
              id="support-panel-kb"
              role="tabpanel"
              aria-labelledby="support-tab-kb"
              className="store-ticket-tabpanel store-ticket-kb"
            >
              {articles.length === 0 ? (
                <div className="store-ticket-kb-empty">
                  <strong className="store-ticket-kb-empty-title">Base de conhecimento em atualização</strong>
                  <p className="store-ticket-muted">
                    Ainda não há artigos públicos cadastrados neste momento. Para atendimento direto com protocolo, utilize a aba &ldquo;Abrir Ticket&rdquo;.
                  </p>
                  <button
                    type="button"
                    className="store-btn store-btn-secondary store-btn-sm"
                    onClick={() => switchMode("open")}
                  >
                    Ir para Abrir Ticket
                  </button>
                </div>
              ) : (
                <>
                  <div className="store-ticket-kb-toolbar">
                    <div className="store-ticket-kb-search">
                      <IconSearch size={15} />
                      <input
                        type="search"
                        value={kbQuery}
                        onChange={(e) => setKbQuery(e.target.value)}
                        placeholder="Buscar dúvidas sobre pedidos, frete, PIX ou downloads..."
                        aria-label="Buscar na base de conhecimento"
                      />
                    </div>
                    {kbCategories.length > 1 ? (
                      <div className="store-ticket-kb-cats" role="group" aria-label="Filtrar por categoria">
                        <button
                          type="button"
                          className={kbCategory === "all" ? "store-ticket-kb-filter is-active" : "store-ticket-kb-filter"}
                          onClick={() => setKbCategory("all")}
                        >
                          Todas
                        </button>
                        {kbCategories.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            className={kbCategory === cat ? "store-ticket-kb-filter is-active" : "store-ticket-kb-filter"}
                            onClick={() => setKbCategory(cat)}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {filteredArticles.length === 0 ? (
                    <div className="store-ticket-kb-empty">
                      <p className="store-ticket-muted">
                        Nenhum artigo encontrado para &ldquo;{kbQuery}&rdquo;. Tente outro termo ou abra um chamado.
                      </p>
                    </div>
                  ) : (
                    <div className="store-ticket-kb-list">
                      {filteredArticles.map((art) => (
                        <details key={art.id} className="store-ticket-kb-item">
                          <summary className="store-ticket-kb-summary">
                            <div className="store-ticket-kb-summary-main">
                              <span className="store-ticket-kb-cat">{art.category}</span>
                              <span className="store-ticket-kb-title">{art.title}</span>
                            </div>
                            <span className="store-ticket-kb-chevron" aria-hidden="true">
                              <IconChevronRight size={16} />
                            </span>
                          </summary>
                          <div className="store-ticket-kb-content">
                            {art.summary ? <p className="store-ticket-kb-lead">{art.summary}</p> : null}
                            <div className="store-ticket-kb-body">{art.body}</div>
                          </div>
                        </details>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>

        {/* Coluna Lateral Arquitetônica (SLA, Atalhos & Segurança) */}
        <aside className="store-ticket-aside" aria-label="Prazos e atalhos úteis">
          <section className="store-ticket-side-card">
            <div className="store-ticket-side-head">
              <span className="store-ticket-side-icon" aria-hidden="true">
                <IconClock size={16} />
              </span>
              <h2 className="store-ticket-side-title">Prazos de Atendimento</h2>
            </div>
            <dl className="store-ticket-sla-list">
              <div>
                <dt>Primeira resposta humana</dt>
                <dd>Até {firstRespDays} {firstRespDays === 1 ? "dia útil" : "dias úteis"}</dd>
              </div>
              <div>
                <dt>Prazo estimado de solução</dt>
                <dd>Até {stdEstDays} {stdEstDays === 1 ? "dia útil" : "dias úteis"}</dd>
              </div>
              <div>
                <dt>Contagem de SLA</dt>
                <dd>Dias úteis (horário de Brasília)</dd>
              </div>
            </dl>
          </section>

          <section className="store-ticket-side-card">
            <h2 className="store-ticket-side-title">Autoatendimento Rápido</h2>
            <nav className="store-ticket-quick-links" aria-label="Atalhos de autoatendimento">
              <Link href="/loja/rastrear" className="store-ticket-quick-link">
                <span className="store-ticket-quick-link-left">
                  <IconTruck size={15} />
                  <span>Rastrear meu pedido</span>
                </span>
                <IconArrowUpRight size={13} />
              </Link>
              <Link href="/loja/trocas" className="store-ticket-quick-link">
                <span className="store-ticket-quick-link-left">
                  <IconShield size={15} />
                  <span>Trocas e devoluções</span>
                </span>
                <IconArrowUpRight size={13} />
              </Link>
              <Link href="/loja/privacidade" className="store-ticket-quick-link">
                <span className="store-ticket-quick-link-left">
                  <IconLock size={15} />
                  <span>Privacidade e dados</span>
                </span>
                <IconArrowUpRight size={13} />
              </Link>
            </nav>
          </section>

          <section className="store-ticket-side-card is-subtle">
            <div className="store-ticket-side-head">
              <span className="store-ticket-side-icon" aria-hidden="true">
                <IconShield size={16} />
              </span>
              <h2 className="store-ticket-side-title">Atendimento Seguro</h2>
            </div>
            <p className="store-ticket-muted">
              A equipe SMKON nunca solicita senhas, códigos de verificação por SMS ou dados completos de cartão de crédito.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
