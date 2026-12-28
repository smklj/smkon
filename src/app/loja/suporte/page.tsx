"use client";

import React, { useEffect, useState } from "react";
import { IconMessage, IconShield, IconStar } from "@/components/store/StoreIcons";
import {
  DEFAULT_SUPPORT_CATEGORIES,
  TICKET_STATUS_LABEL,
  type TicketStatus,
} from "@/lib/support/types";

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

export default function LojaSuportePage() {
  const [mode, setMode] = useState<"open" | "track" | "kb">("open");
  const [meta, setMeta] = useState<SupportMeta | null>(null);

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

  // Consultar protocolo
  const [trackProtocol, setTrackProtocol] = useState("");
  const [trackEmail, setTrackEmail] = useState("");
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [ticketView, setTicketView] = useState<CustomerTicketView | null>(null);

  // Interações no ticket aberto
  const [replyBody, setReplyBody] = useState("");
  const [replyLoading, setReplyLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [csatRating, setCsatRating] = useState(5);
  const [csatResolved, setCsatResolved] = useState(true);
  const [csatComment, setCsatComment] = useState("");
  const [csatSent, setCsatSent] = useState(false);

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
      }
    })();

    const t = window.setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        const proto = params.get("protocolo");
        if (proto) {
          setTrackProtocol(proto.trim().toUpperCase());
          setMode("track");
        }
      } catch {
        // ignora URL inválida
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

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
          order_code: orderCode || undefined,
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
    setTrackError(null);
    setTrackLoading(true);
    try {
      const qs = email ? `?email=${encodeURIComponent(email.trim().toLowerCase())}` : "";
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(proto.trim().toUpperCase())}${qs}`);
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
    setUploadStatus("Enviando anexo...");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(
        `/api/store/support/tickets/${encodeURIComponent(ticketView.ticket.protocol)}/attachments`,
        { method: "POST", body: fd },
      );
      const data = await res.json();
      if (!res.ok) {
        setUploadStatus(data.error || "Falha ao enviar anexo.");
        return;
      }
      setUploadStatus("Anexo enviado com segurança.");
      await loadProtocol(ticketView.ticket.protocol, trackEmail);
    } catch {
      setUploadStatus("Falha de rede ao enviar anexo.");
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

  const categories = meta?.categories ?? DEFAULT_SUPPORT_CATEGORIES;

  return (
    <div className="store-ticket-shell">
      <div className="store-ticket-card">
        <header className="store-ticket-head">
          <span className="store-ticket-brand-icon" aria-hidden="true">
            <IconMessage size={24} />
          </span>
          <div>
            <span className="store-section-kicker">
              Central de Suporte SMKON
            </span>

            <h1 className="store-ticket-title">
              Atendimento e Tickets
            </h1>

            <p className="store-ticket-sub">
              {meta
                ? !meta.inBusinessHours
                  ? meta.outOfHoursMessage
                  : `Abra um chamado com protocolo único ou acompanhe uma solicitação em andamento. Meta de primeira resposta humana: até ${meta.firstResponseTargetBusinessDays} dia útil (prazo estimado padrão: até ${meta.standardResponseEstimateBusinessDays} dias úteis).`
                : "Abra um chamado com protocolo único ou acompanhe uma solicitação. O prazo de resposta será informado pela equipe ao registrar o protocolo."}
            </p>
          </div>
        </header>

        {/* Seletor de modo */}
        <div className="store-ticket-mode-switch" role="group" aria-label="Ações da central de suporte">
          <button
            type="button"
            className={mode === "open" ? "store-btn store-btn-primary" : "store-btn store-btn-secondary"}
            aria-pressed={mode === "open"}
            onClick={() => setMode("open")}
          >
            Abrir Ticket
          </button>
          <button
            type="button"
            className={mode === "track" ? "store-btn store-btn-primary" : "store-btn store-btn-secondary"}
            aria-pressed={mode === "track"}
            onClick={() => setMode("track")}
          >
            Consultar Protocolo
          </button>
          <button
            type="button"
            className={mode === "kb" ? "store-btn store-btn-primary" : "store-btn store-btn-secondary"}
            aria-pressed={mode === "kb"}
            onClick={() => setMode("kb")}
          >
            Base de Conhecimento
          </button>
        </div>

        {/* MODO 1: ABRIR TICKET */}
        {mode === "open" ? (
          createdProtocol ? (
            <div className="store-ticket-created" role="status">
              <strong className="store-ticket-created-title">
                Solicitação registrada · Protocolo <code>{createdProtocol}</code>
              </strong>
              <p className="store-ticket-muted">
                Guarde este código. Você já pode acompanhar o atendimento, enviar mensagens ou anexar comprovantes.
              </p>
              <div className="store-ticket-actions-row">
                <button
                  type="button"
                  className="store-btn store-btn-primary"
                  onClick={() => {
                    setMode("track");
                    void loadProtocol(createdProtocol, trackEmail);
                  }}
                >
                  Acompanhar Protocolo {createdProtocol}
                </button>
                <button
                  type="button"
                  className="store-btn store-btn-secondary"
                  onClick={() => setCreatedProtocol(null)}
                >
                  Abrir outra solicitação
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleOpenTicket} className="store-ticket-form">
              <div className="store-ticket-grid-2">
                <label className="store-ticket-field">
                  <span>Nome completo *</span>
                  <input className="store-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required minLength={2} maxLength={120} autoComplete="name" />
                </label>
                <label className="store-ticket-field">
                  <span>E-mail *</span>
                  <input className="store-input" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} required maxLength={254} autoComplete="email" />
                </label>
              </div>

              <div className="store-ticket-grid-2">
                <label className="store-ticket-field">
                  <span>Categoria *</span>
                  <select className="store-input" value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}>
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <label className="store-ticket-field">
                  <span>Código do Pedido (opcional)</span>
                  <input className="store-input" value={orderCode} onChange={(e) => setOrderCode(e.target.value.toUpperCase())} placeholder="SMK-261219-1234" />
                </label>
              </div>

              <label className="store-ticket-field">
                <span>WhatsApp / Telefone (opcional)</span>
                <input className="store-input" type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} maxLength={32} autoComplete="tel" placeholder="(11) 99999-9999" />
              </label>

              <label className="store-ticket-field">
                <span>Assunto *</span>
                <input className="store-input" value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={180} placeholder="Resumo curto da sua dúvida ou ocorrência" />
              </label>

              <label className="store-ticket-field">
                <span>Descrição detalhada *</span>
                <textarea className="store-input store-textarea" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} required minLength={10} maxLength={8000} placeholder="Conte o que aconteceu. Não informe senhas ou dados de cartão." />
              </label>

              <label className="store-ticket-check">
                <input type="checkbox" checked={includeDiagnostics} onChange={(e) => setIncludeDiagnostics(e.target.checked)} />
                <span>Incluir diagnóstico técnico básico (página, data e navegador — nunca coleta senhas ou dados sensíveis).</span>
              </label>

              {openError ? (
                <p role="alert" className="store-ticket-error">{openError}</p>
              ) : null}

              <button type="submit" className="store-btn store-btn-primary" disabled={openLoading}>
                {openLoading ? "Registrando solicitação..." : "Enviar Solicitação"}
              </button>
            </form>
          )
        ) : null}

        {/* MODO 2: CONSULTAR PROTOCOLO */}
        {mode === "track" ? (
          <div className="store-ticket-stack">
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
                  className="store-input"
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
                  required
                />
              </label>
              <button type="submit" className="store-btn store-btn-primary" disabled={trackLoading}>
                {trackLoading ? "Consultando..." : "Consultar"}
              </button>
            </form>

            {trackError ? (
              <p role="alert" className="store-ticket-error">{trackError}</p>
            ) : null}

            {ticketView ? (
              <div className="store-ticket-detail">
                <div className="store-ticket-detail-head">
                  <div>
                    <div className="store-ticket-muted">
                      Protocolo <strong>{ticketView.ticket.protocol}</strong>
                      {ticketView.ticket.order_code ? ` · Pedido ${ticketView.ticket.order_code}` : ""}
                    </div>
                    <h2 className="store-ticket-detail-title">{ticketView.ticket.subject}</h2>
                  </div>
                  <span className="store-ticket-status-pill">
                    {TICKET_STATUS_LABEL[ticketView.ticket.status]}
                  </span>
                </div>

                {/* Histórico de mensagens */}
                <div className="store-ticket-messages">
                  {ticketView.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`store-ticket-msg ${m.sender_type === "agent" ? "is-agent" : "is-customer"}`}
                    >
                      <div className="store-ticket-msg-meta">
                        <strong>{m.sender_name}</strong> ({m.sender_type === "agent" ? "Equipe SMKON" : "Você"}) ·{" "}
                        {new Date(m.created_at).toLocaleString("pt-BR")}
                      </div>
                      <div className="store-ticket-msg-body">{m.body}</div>
                    </div>
                  ))}
                </div>

                {/* Anexos */}
                <div className="store-ticket-attachments">
                  <div className="store-ticket-field-label">Anexos (PNG, JPG, WEBP, PDF ou TXT — máx. 10 MB)</div>
                  {ticketView.attachments.length > 0 ? (
                    <ul className="store-ticket-att-list">
                      {ticketView.attachments.map((att) => (
                        <li key={att.id}>
                          {att.signed_url ? (
                            <a href={att.signed_url} target="_blank" rel="noopener noreferrer" className="cart-link">
                              {att.file_name}
                            </a>
                          ) : (
                            att.file_name
                          )}{" "}
                          <span className="store-ticket-muted">({Math.round(att.size_bytes / 1024)} KB)</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {ticketView.ticket.status !== "closed" ? (
                    <label className="store-ticket-upload-btn store-btn store-btn-secondary store-btn-sm">
                      <IconShield size={14} />
                      <span>Anexar arquivo</span>
                      <input type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.txt" onChange={handleFileUpload} className="sr-only" />
                    </label>
                  ) : null}
                  {uploadStatus ? <p className="store-ticket-muted">{uploadStatus}</p> : null}
                </div>

                {/* Responder ou Reabrir */}
                {ticketView.ticket.status !== "closed" ? (
                  <form onSubmit={handleCustomerReply} className="store-ticket-form">
                    <textarea
                      className="store-input store-textarea"
                      rows={3}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Escreva uma resposta ou complemento para a equipe..."
                      required
                    />
                    <button type="submit" className="store-btn store-btn-primary" disabled={replyLoading || !replyBody.trim()}>
                      {replyLoading ? "Enviando..." : "Enviar Mensagem"}
                    </button>
                  </form>
                ) : ticketView.ticket.can_reopen ? (
                  <button type="button" className="store-btn store-btn-secondary" disabled={replyLoading} onClick={() => void handleReopen()}>
                    Reabrir Protocolo
                  </button>
                ) : null}

                {/* Pesquisa de Satisfação (CSAT) */}
                {(ticketView.ticket.status === "resolved" || ticketView.ticket.status === "closed") && !ticketView.satisfaction && !csatSent ? (
                  <form onSubmit={handleCsat} className="store-ticket-csat">
                    <strong className="store-ticket-csat-title">Avalie nosso atendimento</strong>
                    <div className="store-ticket-csat-stars">
                      <span className="store-ticket-muted">Nota (1 a 5):</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={csatRating === n ? "store-btn store-btn-primary store-btn-sm" : "store-btn store-btn-secondary store-btn-sm"}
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
                      <input type="checkbox" checked={csatResolved} onChange={(e) => setCsatResolved(e.target.checked)} />
                      <span>Minha solicitação foi resolvida</span>
                    </label>
                    <textarea
                      className="store-input store-textarea"
                      rows={2}
                      value={csatComment}
                      onChange={(e) => setCsatComment(e.target.value)}
                      placeholder="Comentário opcional..."
                    />
                    <button type="submit" className="store-btn store-btn-primary" disabled={replyLoading}>
                      Enviar Avaliação
                    </button>
                  </form>
                ) : ticketView.satisfaction ? (
                  <p className="store-ticket-muted">
                    Avaliação registrada: <strong>{ticketView.satisfaction.rating} / 5</strong>. Obrigado pelo seu feedback!
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* MODO 3: BASE DE CONHECIMENTO */}
        {mode === "kb" ? (
          <div className="store-ticket-kb">
            {(meta?.articles ?? []).length === 0 ? (
              <div className="store-ticket-kb-empty">
                <p className="store-ticket-muted">
                  Ainda não há artigos publicados na base de conhecimento. Se precisar de ajuda, abra um ticket na aba &ldquo;Abrir Ticket&rdquo;.
                </p>
              </div>
            ) : (
              (meta?.articles ?? []).map((art) => (
                <details key={art.id} className="store-ticket-kb-item">
                  <summary className="store-ticket-kb-summary">
                    <span className="store-ticket-kb-cat">{art.category}</span>
                    <span>{art.title}</span>
                  </summary>
                  {art.summary ? <p className="store-ticket-kb-lead">{art.summary}</p> : null}
                  <div className="store-ticket-kb-body">{art.body}</div>
                </details>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

