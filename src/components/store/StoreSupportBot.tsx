"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { IconClose } from "./StoreIcons";

type ChatMessage = {
  id: string;
  role: "assistant" | "user" | "error";
  text: string;
  timestamp: string;
  articles?: Array<{ id: string; slug: string; title: string }>;
};

type AvailabilityInfo = {
  humanAvailable: boolean;
  withinBusinessHours: boolean;
  headline: string;
  detail: string;
};

const QUICK_PROMPTS = [
  "Como rastreio meu pedido?",
  "Dúvida sobre pagamento PIX",
  "Preciso de ajuda com troca ou devolução",
  "Problema técnico no site",
];

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function StoreSupportBot({ storeName = "SMKON" }: { storeName?: string }) {
  const [open, setOpen] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Olá! Sou a triagem da Central de Suporte SMKON. Pesquise sua dúvida abaixo ou abra um protocolo oficial para atendimento humano com histórico salvo.",
      timestamp: nowTimeLabel(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || availability) return;
    let cancelled = false;
    fetch("/api/store/support", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.availability) {
          setAvailability(data.availability as AvailabilityInfo);
        }
      })
      .catch(() => {
        // Falha silenciosa apenas na carga do banner inicial; erro de envio é sempre exibido
      });
    return () => {
      cancelled = true;
    };
  }, [open, availability]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const sendMessage = async (textToSend?: string) => {
    const clean = (textToSend ?? input).trim();
    if (!clean || loading) return;

    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: "user", text: clean, timestamp: nowTimeLabel() },
    ]);
    setLoading(true);

    try {
      const res = await fetch("/api/store/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "error",
            text: data?.error || "Falha de comunicação com o servidor. Tente novamente ou abra um chamado na Central de Suporte.",
            timestamp: nowTimeLabel(),
          },
        ]);
        return;
      }

      if (data?.availability) setAvailability(data.availability as AvailabilityInfo);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          role: "assistant",
          text: String(data?.reply || "Recebemos sua mensagem. Abra um protocolo na Central de Suporte para acompanhamento humano."),
          timestamp: nowTimeLabel(),
          articles: Array.isArray(data?.articles) ? data.articles : undefined,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "error",
          text: "Sem conexão no momento. Verifique sua internet ou acesse a Central de Suporte para abrir um protocolo.",
          timestamp: nowTimeLabel(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Abrir Central de Suporte ${storeName}`}
          className="store-support-fab"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 12a8 8 0 0 1 16 0v5a2 2 0 0 1-2 2h-2v-6h4M4 12v5a2 2 0 0 0 2 2h2v-6H4" />
          </svg>
          <span className="store-support-fab-label">Suporte</span>
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Central de Suporte SMKON"
          style={{
            position: "fixed",
            right: "20px",
            bottom: "20px",
            width: "min(390px, calc(100vw - 24px))",
            height: "min(560px, calc(100vh - 96px))",
            background: "var(--store-surface)",
            border: "1px solid var(--store-border)",
            borderRadius: "16px",
            boxShadow: "0 24px 60px rgba(0,0,0,0.22)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            zIndex: 999,
          }}
        >
          <div
            style={{
              padding: "14px 16px",
              borderBottom: "1px solid var(--store-border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: "14px", color: "var(--store-text)" }}>
                Central de Suporte SMKON
              </div>
              <div style={{ fontSize: "11px", color: "var(--store-muted)", marginTop: "2px" }}>
                {availability ? availability.headline : "Verificando disponibilidade da equipe..."}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar suporte"
              style={{
                background: "transparent",
                border: "none",
                color: "var(--store-muted)",
                cursor: "pointer",
                padding: "4px",
              }}
            >
              <IconClose size={18} />
            </button>
          </div>

          <div
            style={{
              padding: "8px 14px",
              borderBottom: "1px solid var(--store-border)",
              display: "flex",
              gap: "8px",
              fontSize: "12px",
            }}
          >
            <Link
              href="/loja/suporte"
              onClick={() => setOpen(false)}
              className="store-btn store-btn-primary"
              style={{ flex: 1, padding: "7px 10px", fontSize: "12px", textAlign: "center" }}
            >
              Abrir Ticket / Protocolo
            </Link>
            <Link
              href="/loja/suporte?aba=consultar"
              onClick={() => setOpen(false)}
              className="store-btn store-btn-secondary"
              style={{ flex: 1, padding: "7px 10px", fontSize: "12px", textAlign: "center" }}
            >
              Meus Chamados
            </Link>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "88%",
                  padding: "10px 12px",
                  borderRadius: "12px",
                  fontSize: "13px",
                  lineHeight: 1.5,
                  background:
                    m.role === "user"
                      ? "var(--store-text)"
                      : m.role === "error"
                        ? "rgba(220, 38, 38, 0.1)"
                        : "var(--store-bg)",
                  color:
                    m.role === "user"
                      ? "var(--store-surface)"
                      : m.role === "error"
                        ? "#b91c1c"
                        : "var(--store-text)",
                  border: "1px solid var(--store-border)",
                }}
              >
                <div>{m.text}</div>
                {m.articles && m.articles.length > 0 ? (
                  <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {m.articles.map((art) => (
                      <Link
                        key={art.id}
                        href={`/loja/suporte?aba=ajuda&artigo=${encodeURIComponent(art.slug)}`}
                        onClick={() => setOpen(false)}
                        style={{ fontSize: "12px", textDecoration: "underline", color: "var(--store-accent)" }}
                      >
                        • {art.title}
                      </Link>
                    ))}
                  </div>
                ) : null}
                <div style={{ fontSize: "10px", opacity: 0.65, marginTop: "4px", textAlign: "right" }}>
                  {m.timestamp}
                </div>
              </div>
            ))}
            {loading ? (
              <div style={{ fontSize: "12px", color: "var(--store-muted)" }}>Consultando Central de Suporte...</div>
            ) : null}
            <div ref={endRef} />
          </div>

          <div
            style={{
              padding: "6px 12px",
              display: "flex",
              gap: "6px",
              overflowX: "auto",
              borderTop: "1px solid var(--store-border)",
            }}
          >
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                style={{
                  whiteSpace: "nowrap",
                  fontSize: "11px",
                  padding: "5px 9px",
                  borderRadius: "999px",
                  border: "1px solid var(--store-border)",
                  background: "var(--store-bg)",
                  color: "var(--store-text)",
                  cursor: "pointer",
                }}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            style={{
              padding: "10px 12px",
              borderTop: "1px solid var(--store-border)",
              display: "flex",
              gap: "8px",
            }}
          >
            <input
              type="text"
              placeholder="Escreva sua dúvida..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              style={{
                flex: 1,
                padding: "8px 12px",
                borderRadius: "10px",
                border: "1px solid var(--store-border)",
                background: "var(--store-bg)",
                color: "var(--store-text)",
                fontSize: "13px",
              }}
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Enviar mensagem"
              className="store-btn store-btn-primary"
              style={{ padding: "8px 12px" }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </>
  );
}
