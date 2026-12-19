"use client";

import React, { useEffect, useState } from "react";
import { INITIAL_SUPPORT_CATEGORIES, SUPPORT_STATUS_LABEL, type SupportTicketStatus } from "@/lib/support/types";

type Tab = "abrir" | "consultar" | "ajuda";

type Availability = {
  humanAvailable: boolean;
  withinBusinessHours: boolean;
  headline: string;
  detail: string;
};

type Incident = {
  id: string;
  title: string;
  severity: string;
  status: string;
  public_notice: string | null;
};

type KbArticle = {
  id: string;
  slug: string;
  title: string;
  category_slug: string;
  body: string;
};

type TicketDetail = {
  protocol: string;
  status: SupportTicketStatus;
  category_slug: string;
  subject: string;
  order_code: string | null;
  customer_name: string;
  sla_first_response_due_at: string;
  sla_resolution_due_at: string;
  created_at: string;
};

type TicketMessage = {
  id: string;
  sender_type: string;
  sender_name: string;
  body: string;
  created_at: string;
};

export function StoreSupportPortalClient() {
  const [tab, setTab] = useState<Tab>("abrir");
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [kbQuery, setKbQuery] = useState("");

  // Abertura de ticket
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [categorySlug, setCategorySlug] = useState("pedidos");
  const [orderCode, setOrderCode] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdProtocol, setCreatedProtocol] = useState<string | null>(null);

  // Consulta de protocolo
  const [lookupProtocol, setLookupProtocol] = useState("");
  const [lookupEmail, setLookupEmail] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [replyText, setReplyText] = useState("");
  const [replySending, setReplySending] = useState(false);
  const [csatRating, setCsatRating] = useState<number>(5);
  const [csatComment, setCsatComment] = useState("");
  const [csatSent, setCsatSent] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const aba = params.get("aba");
    const tabTimer =
      aba === "consultar" || aba === "ajuda"
        ? window.setTimeout(() => setTab(aba), 0)
        : null;

    fetch("/api/store/support", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.availability) setAvailability(data.availability);
        if (Array.isArray(data.incidents)) setIncidents(data.incidents);
        if (Array.isArray(data.articles)) setArticles(data.articles);
      })
      .catch(() => {
        // Mantém interface utilizável mesmo se consulta inicial falhar
      });
    return () => {
      if (tabTimer !== null) window.clearTimeout(tabTimer);
    };
  }, []);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setSubmitting(true);
    try {
      const diagnostics =
        categorySlug === "problemas-tecnicos" || categorySlug === "cadastro-login"
          ? {
              pagePath: window.location.pathname,
              action: "support_portal_submit",
              viewport: `${window.innerWidth}x${window.innerHeight}`,
              userAgentSummary: navigator.userAgent.slice(0, 140),
            }
          : undefined;

      const res = await fetch("/api/store/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          categorySlug,
          orderCode: orderCode.trim() || undefined,
          subject,
          description,
          channel: "web",
          diagnostics,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data?.error || "Não foi possível abrir o chamado.");
        return;
      }
      const proto = String(data.ticket.protocol);
      setCreatedProtocol(proto);
      setLookupProtocol(proto);
      setLookupEmail(customerEmail);
      setSubject("");
      setDescription("");
    } catch {
      setCreateError("Falha de conexão ao abrir o chamado. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookup = async (e?: React.FormEvent, protoOverride?: string, emailOverride?: string) => {
    if (e) e.preventDefault();
    const proto = (protoOverride ?? lookupProtocol).trim().toUpperCase();
    const mail = (emailOverride ?? lookupEmail).trim().toLowerCase();
    if (!proto) return;

    setLookupLoading(true);
    setLookupError(null);
    try {
      const qs = mail ? `?email=${encodeURIComponent(mail)}` : "";
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(proto)}${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data?.error || "Não foi possível localizar o protocolo.");
        setTicket(null);
        setMessages([]);
        return;
      }
      setTicket(data.ticket);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setCsatSent(Boolean(data.csat));
    } catch {
      setLookupError("Erro de rede ao consultar o protocolo.");
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCustomerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket || !replyText.trim()) return;
    setReplySending(true);
    try {
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(ticket.protocol)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: replyText.trim(), email: lookupEmail || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data?.error || "Não foi possível enviar sua mensagem.");
        return;
      }
      setReplyText("");
      await handleLookup(undefined, ticket.protocol, lookupEmail);
    } catch {
      setLookupError("Erro de rede ao enviar resposta.");
    } finally {
      setReplySending(false);
    }
  };

  const handleCsatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    try {
      const res = await fetch(`/api/store/support/tickets/${encodeURIComponent(ticket.protocol)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "csat", rating: csatRating, comment: csatComment, email: lookupEmail || undefined }),
      });
      if (res.ok) setCsatSent(true);
    } catch {
      setLookupError("Não foi possível registrar sua avaliação agora.");
    }
  };

  const filteredArticles = kbQuery.trim()
    ? articles.filter(
        (a) =>
          a.title.toLowerCase().includes(kbQuery.toLowerCase()) ||
          a.body.toLowerCase().includes(kbQuery.toLowerCase()),
      )
    : articles;

  const cardStyle: React.CSSProperties = {
    background: "var(--store-surface)",
    border: "1px solid var(--store-border)",
    borderRadius: "14px",
    padding: "20px",
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "10px 12px",
    borderRadius: "10px",
    border: "1px solid var(--store-border)",
    background: "var(--store-bg)",
    color: "var(--store-text)",
    fontSize: "14px",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {availability ? (
        <div style={{ ...cardStyle, display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <strong style={{ color: "var(--store-text)", fontSize: "14px" }}>{availability.headline}</strong>
            <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--store-muted)" }}>{availability.detail}</p>
          </div>
          <span
            style={{
              padding: "5px 10px",
              borderRadius: "999px",
              fontSize: "12px",
              fontWeight: 600,
              background: availability.humanAvailable ? "rgba(16,185,129,0.14)" : "rgba(100,116,139,0.14)",
              color: availability.humanAvailable ? "#059669" : "var(--store-muted)",
            }}
          >
            {availability.humanAvailable ? "Equipe online" : "Protocolo 24h · Fila comercial"}
          </span>
        </div>
      ) : null}

      {incidents.map((inc) => (
        <div
          key={inc.id}
          role="status"
          style={{
            padding: "14px 16px",
            borderRadius: "12px",
            border: "1px solid rgba(245, 158, 11, 0.45)",
            background: "rgba(245, 158, 11, 0.08)",
            fontSize: "13px",
          }}
        >
          <strong>Aviso operacional: {inc.title}</strong>
          {inc.public_notice ? <p style={{ margin: "4px 0 0" }}>{inc.public_notice}</p> : null}
        </div>
      ))}

      <div role="tablist" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {(
          [
            ["abrir", "Abrir novo chamado"],
            ["consultar", "Consultar protocolo"],
            ["ajuda", "Base de ajuda"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={tab === id ? "store-btn store-btn-primary" : "store-btn store-btn-secondary"}
            style={{ padding: "9px 16px", fontSize: "13px" }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "abrir" ? (
        <div style={cardStyle}>
          {createdProtocol ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <h2 style={{ margin: 0, fontSize: "1.2rem" }}>Chamado registrado com sucesso</h2>
              <p style={{ margin: 0, color: "var(--store-muted)" }}>
                Seu protocolo único é <strong style={{ color: "var(--store-text)" }}>{createdProtocol}</strong>.
                Guarde este código para acompanhar as respostas da nossa equipe.
              </p>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="store-btn store-btn-primary"
                  onClick={() => {
                    setTab("consultar");
                    void handleLookup(undefined, createdProtocol, lookupEmail);
                  }}
                >
                  Acompanhar este protocolo agora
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
            <form onSubmit={handleCreateTicket} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {createError ? (
                <p role="alert" style={{ color: "#b91c1c", margin: 0, fontSize: "13px" }}>
                  {createError}
                </p>
              ) : null}

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                  <span>Seu nome *</span>
                  <input required style={inputStyle} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                  <span>Seu e-mail *</span>
                  <input required type="email" style={inputStyle} value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                  <span>WhatsApp / Telefone (opcional)</span>
                  <input style={inputStyle} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
                </label>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                  <span>Categoria *</span>
                  <select style={inputStyle} value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}>
                    {INITIAL_SUPPORT_CATEGORIES.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                  <span>Número do pedido (opcional, ex.: SMK-...)</span>
                  <input style={inputStyle} placeholder="SMK-..." value={orderCode} onChange={(e) => setOrderCode(e.target.value.toUpperCase())} />
                </label>
              </div>

              <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                <span>Assunto *</span>
                <input required minLength={3} maxLength={200} style={inputStyle} value={subject} onChange={(e) => setSubject(e.target.value)} />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
                <span>Descreva o que aconteceu *</span>
                <textarea required minLength={5} rows={5} style={inputStyle} value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>

              <div>
                <button type="submit" disabled={submitting} className="store-btn store-btn-primary">
                  {submitting ? "Registrando protocolo..." : "Enviar solicitação"}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : null}

      {tab === "consultar" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <form onSubmit={(e) => void handleLookup(e)} style={{ ...cardStyle, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", alignItems: "end" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
              <span>Protocolo *</span>
              <input required placeholder="SMK-SUP-20261219-..." style={inputStyle} value={lookupProtocol} onChange={(e) => setLookupProtocol(e.target.value.toUpperCase())} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "13px" }}>
              <span>E-mail cadastrado no chamado</span>
              <input type="email" placeholder="seu@email.com" style={inputStyle} value={lookupEmail} onChange={(e) => setLookupEmail(e.target.value)} />
            </label>
            <button type="submit" disabled={lookupLoading} className="store-btn store-btn-primary" style={{ height: "42px" }}>
              {lookupLoading ? "Consultando..." : "Consultar protocolo"}
            </button>
          </form>

          {lookupError ? (
            <p role="alert" style={{ color: "#b91c1c", margin: 0, fontSize: "13px" }}>
              {lookupError}
            </p>
          ) : null}

          {ticket ? (
            <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <strong style={{ fontSize: "16px" }}>{ticket.protocol} — {ticket.subject}</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--store-muted)" }}>
                    Status: <strong>{SUPPORT_STATUS_LABEL[ticket.status] ?? ticket.status}</strong>
                    {ticket.order_code ? ` · Pedido: ${ticket.order_code}` : ""} · Aberto em{" "}
                    {new Date(ticket.created_at).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      border: "1px solid var(--store-border)",
                      background: m.sender_type === "agent" ? "rgba(37, 99, 255, 0.06)" : "var(--store-bg)",
                    }}
                  >
                    <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      {m.sender_type === "agent" ? `Equipe SMKON (${m.sender_name})` : m.sender_name}{" "}
                      <span style={{ fontWeight: 400, color: "var(--store-muted)" }}>
                        · {new Date(m.created_at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                    <div style={{ fontSize: "14px", whiteSpace: "pre-wrap" }}>{m.body}</div>
                  </div>
                ))}
              </div>

              {ticket.status !== "closed" ? (
                <form onSubmit={handleCustomerReply} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <textarea
                    rows={3}
                    required
                    placeholder="Escreva sua resposta ou informe mais detalhes..."
                    style={inputStyle}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  <div>
                    <button type="submit" disabled={replySending} className="store-btn store-btn-primary">
                      {replySending ? "Enviando..." : ticket.status === "resolved" ? "Reabrir e enviar resposta" : "Enviar resposta"}
                    </button>
                  </div>
                </form>
              ) : null}

              {(ticket.status === "resolved" || ticket.status === "closed") && !csatSent ? (
                <form onSubmit={handleCsatSubmit} style={{ borderTop: "1px solid var(--store-border)", paddingTop: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <strong style={{ fontSize: "14px" }}>Avalie nosso atendimento (1 a 5)</strong>
                  <div style={{ display: "flex", gap: "8px" }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCsatRating(n)}
                        className={csatRating === n ? "store-btn store-btn-primary" : "store-btn store-btn-secondary"}
                        style={{ padding: "6px 12px" }}
                      >
                        {n} ★
                      </button>
                    ))}
                  </div>
                  <input
                    placeholder="Comentário opcional sobre o atendimento..."
                    style={inputStyle}
                    value={csatComment}
                    onChange={(e) => setCsatComment(e.target.value)}
                  />
                  <div>
                    <button type="submit" className="store-btn store-btn-primary">
                      Enviar avaliação
                    </button>
                  </div>
                </form>
              ) : csatSent ? (
                <p style={{ margin: 0, fontSize: "13px", color: "#059669" }}>
                  Obrigado! Sua avaliação de atendimento foi registrada.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "ajuda" ? (
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "14px" }}>
          <input
            type="search"
            placeholder="Pesquisar na Base de Conhecimento..."
            style={inputStyle}
            value={kbQuery}
            onChange={(e) => setKbQuery(e.target.value)}
          />
          {filteredArticles.length === 0 ? (
            <p style={{ margin: 0, color: "var(--store-muted)", fontSize: "14px" }}>
              Nenhum artigo publicado corresponde à busca. Você pode abrir um chamado na aba &ldquo;Abrir novo chamado&rdquo;.
            </p>
          ) : (
            filteredArticles.map((art) => (
              <details key={art.id} style={{ border: "1px solid var(--store-border)", borderRadius: "10px", padding: "12px 14px" }}>
                <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "14px" }}>{art.title}</summary>
                <p style={{ marginTop: "10px", whiteSpace: "pre-wrap", fontSize: "13px", lineHeight: 1.6, color: "var(--store-muted)" }}>
                  {art.body}
                </p>
              </details>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
