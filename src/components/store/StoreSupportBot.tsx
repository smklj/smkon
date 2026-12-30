"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { Logo } from "@/components/brand/Logo";
import { IconArrowUpRight, IconClose, IconMessage, IconRefresh } from "./StoreIcons";
import { useOverlayDialog, useSheetDrag, useVisualViewportOffset } from "./useOverlayManager";

type BotMessage = {
  id: string;
  role: "bot" | "user";
  text: string;
  suggestions?: string[];
  links?: Array<{ label: string; href: string }>;
  isError?: boolean;
};

const STORAGE_KEY = "smkon_support_chat_v1";
const RETRY_SUGGESTION = "Tentar novamente";

function createInitialMessage(storeName: string): BotMessage {
  return {
    id: "welcome",
    role: "bot",
    text: `Olá! Sou o assistente virtual da ${storeName}. Posso ajudar com produtos, entrega digital, frete, pagamento ou orientar você a consultar um pedido.`,
    suggestions: [
      "Como funciona a entrega digital?",
      "Prazo e frete",
      "Rastrear meu pedido",
      "Falar com atendimento humano",
    ],
  };
}

function readStoredMessages(): BotMessage[] | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.filter(
      (m): m is BotMessage =>
        Boolean(m) &&
        typeof m.id === "string" &&
        (m.role === "bot" || m.role === "user") &&
        typeof m.text === "string",
    );
  } catch {
    return null;
  }
}

export function StoreSupportBot({ storeName }: { storeName: string }) {
  const displayStoreName = storeName.trim() || "SMKON";
  const pathname = usePathname();
  const { isCartOpen } = useCart();
  const { isWishlistOpen } = useWishlist();

  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [inBusinessHours, setInBusinessHours] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<BotMessage[]>(() => [createInitialMessage(displayStoreName)]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);
  const msgCounterRef = useRef(0);
  const lastFailedTextRef = useRef<string | null>(null);
  const hydratedRef = useRef(false);

  const isDedicatedSupportRoute = Boolean(pathname?.startsWith("/loja/suporte"));

  const hideLauncher = Boolean(
    isCartOpen ||
      isWishlistOpen ||
      isDedicatedSupportRoute ||
      pathname?.startsWith("/loja/checkout") ||
      (isMobileViewport && pathname?.startsWith("/loja/orcamentos")),
  );

  const effectiveOpen = Boolean(
    isOpen && !isCartOpen && !isWishlistOpen && !isDedicatedSupportRoute,
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/store/support/meta")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { inBusinessHours?: boolean } | null) => {
        if (alive && typeof data?.inBusinessHours === "boolean") {
          setInBusinessHours(data.inBusinessHours);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = readStoredMessages();
      if (saved) {
        msgCounterRef.current = saved.length;
        setMessages(saved);
      }
      hydratedRef.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      // sessionStorage indisponível ou cheio: segue apenas em memória
    }
  }, [messages]);

  useOverlayDialog({
    id: "support-chat",
    open: effectiveOpen,
    panelRef: dialogRef,
    onClose: () => setIsOpen(false),
    lockScroll: isMobileViewport,
    returnFocusRef: triggerRef,
  });

  useVisualViewportOffset(dialogRef, effectiveOpen && isMobileViewport);

  useSheetDrag({
    sheetRef: dialogRef,
    enabled: effectiveOpen && isMobileViewport,
    direction: "down",
    onClose: () => setIsOpen(false),
  });

  // Rolagem isolada no container interno (evita rolar o body no iOS Safari)
  useEffect(() => {
    if (!effectiveOpen) return;
    const node = messagesListRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [messages, loading, effectiveOpen]);

  const nextId = (prefix: string) => {
    msgCounterRef.current += 1;
    return `${prefix}-${msgCounterRef.current}`;
  };

  const resetChat = () => {
    lastFailedTextRef.current = null;
    setMessages([createInitialMessage(displayStoreName)]);
    setInput("");
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignora
    }
  };

  const sendMessage = async (textToSend: string) => {
    const isRetry = textToSend === RETRY_SUGGESTION && Boolean(lastFailedTextRef.current);
    const trimmed = (isRetry ? lastFailedTextRef.current || "" : textToSend).trim();
    if (!trimmed || loading) return;

    lastFailedTextRef.current = null;
    if (!isRetry) {
      const userMsg: BotMessage = {
        id: nextId("user"),
        role: "user",
        text: trimmed,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput("");
    }
    setLoading(true);

    try {
      const res = await fetch("/api/store/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });

      const data = (await res.json().catch(() => null)) as
        | {
            reply?: string;
            error?: string;
            suggestions?: string[];
            links?: Array<{ label: string; href: string }>;
          }
        | null;

      if (!res.ok) {
        const canRetry = res.status >= 500;
        if (canRetry) lastFailedTextRef.current = trimmed;
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(canRetry ? "bot-err" : "bot-status"),
            role: "bot",
            text: data?.reply || data?.error || "Não conseguimos processar sua solicitação agora.",
            suggestions: Array.isArray(data?.suggestions)
              ? data.suggestions
              : canRetry
                ? [RETRY_SUGGESTION]
                : undefined,
            links: Array.isArray(data?.links) ? data.links : undefined,
            isError: res.status !== 429,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: nextId("bot"),
          role: "bot",
          text: data?.reply || "Desculpe, não consegui processar sua pergunta agora.",
          suggestions: Array.isArray(data?.suggestions) ? data.suggestions : undefined,
          links: Array.isArray(data?.links) ? data.links : undefined,
        },
      ]);
    } catch {
      lastFailedTextRef.current = trimmed;
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("bot-err"),
          role: "bot",
          text: "Sem conexão no momento. Você pode tentar novamente ou abrir um ticket na Central de Suporte.",
          suggestions: [RETRY_SUGGESTION],
          links: [{ label: "Abrir ticket", href: "/loja/suporte" }],
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (hideLauncher && !effectiveOpen) {
    return null;
  }

  return (
    <div
      className={effectiveOpen ? "store-support-bot-wrap is-open" : "store-support-bot-wrap"}
      data-store-portal="true"
    >
      {effectiveOpen && (
        <>
          <div
            className="store-support-bot-backdrop"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={dialogRef}
            role="dialog"
            tabIndex={-1}
            data-autofocus={isMobileViewport ? "" : undefined}
            aria-modal={isMobileViewport ? "true" : undefined}
            aria-label={`Suporte ${displayStoreName}`}
            className="store-support-bot-dialog"
          >
            <div className="store-support-sheet-handle" data-sheet-drag-handle aria-hidden="true">
              <span />
            </div>

            <header className="store-support-head" data-sheet-drag-handle>
              <div className="store-support-head-info">
                <span className="store-support-avatar-ring" aria-hidden="true">
                  <Logo variant="symbol-matte" className="store-support-brand-symbol" title="SMKON" />
                </span>
                <div className="store-support-head-text">
                  <div className="store-support-head-title">Suporte {displayStoreName}</div>
                  <div className="store-support-head-sub">
                    {inBusinessHours === true
                      ? "Assistente virtual · equipe humana em expediente"
                      : "Assistente 24h · equipe humana via ticket"}
                  </div>
                </div>
              </div>

              <div className="store-support-head-actions">
                {messages.length > 1 && (
                  <button
                    type="button"
                    onClick={resetChat}
                    aria-label="Reiniciar conversa"
                    title="Reiniciar conversa"
                    className="store-support-icon-btn"
                  >
                    <IconRefresh size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Fechar suporte"
                  className="store-support-close"
                >
                  <IconClose size={18} />
                </button>
              </div>
            </header>

            <div
              ref={messagesListRef}
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-busy={loading}
              className="store-support-messages"
            >
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`store-support-msg ${msg.role === "user" ? "is-user" : "is-bot"}`}
                >
                  <div className="store-support-msg-row">
                    {msg.role === "bot" && (
                      <span className="store-support-msg-monogram" aria-hidden="true">
                        <Logo variant="symbol-matte" className="store-support-msg-symbol" title="SMKON" />
                      </span>
                    )}
                    <div
                      className={`store-support-bubble${msg.isError ? " is-error" : ""}`}
                      role={msg.isError ? "alert" : undefined}
                    >
                      {msg.text}
                    </div>
                  </div>

                  {msg.links && msg.links.length > 0 && (
                    <div className="store-support-links">
                      {msg.links.map((lk) => (
                        <Link
                          key={lk.href}
                          href={lk.href}
                          onClick={() => setIsOpen(false)}
                          className="store-support-link-chip"
                        >
                          <span>{lk.label}</span>
                          <IconArrowUpRight size={12} />
                        </Link>
                      ))}
                    </div>
                  )}

                  {msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="store-support-suggestions">
                      {msg.suggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => void sendMessage(sug)}
                          className="store-support-sug-chip"
                        >
                          <span>{sug}</span>
                          <span className="store-support-sug-arrow" aria-hidden="true">→</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="store-support-msg is-bot">
                  <div className="store-support-msg-row">
                    <span className="store-support-msg-monogram" aria-hidden="true">
                      <Logo variant="symbol-matte" className="store-support-msg-symbol" title="SMKON" />
                    </span>
                    <div className="store-support-bubble store-support-typing" aria-label="Digitando">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="store-support-foot">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="store-support-form"
              >
                <div className="store-support-composer">
                  <label htmlFor="smkon-support-input" className="sr-only">
                    Mensagem para o Suporte {displayStoreName}
                  </label>
                  <input
                    id="smkon-support-input"
                    type="text"
                    data-autofocus={!isMobileViewport ? "" : undefined}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Escreva sua dúvida ou nº do pedido…"
                    className="store-support-input"
                    maxLength={500}
                    autoComplete="off"
                  />
                  {input.length >= 400 && (
                    <span className="store-support-char-count" aria-live="off">
                      {input.length}/500
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={loading || !input.trim()}
                    className="store-btn store-btn-primary store-support-send"
                  >
                    Enviar
                  </button>
                </div>
              </form>

              <div className="store-support-ticket-bar">
                <span>Precisa de atendimento humano?</span>
                <Link
                  href="/loja/suporte"
                  onClick={() => setIsOpen(false)}
                  className="store-support-ticket-link"
                >
                  Abrir ticket
                  <IconArrowUpRight size={12} />
                </Link>
              </div>
            </div>
          </div>
        </>
      )}

      {!hideLauncher && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-label={effectiveOpen ? "Fechar Suporte SMKON" : "Abrir Suporte SMKON"}
          aria-expanded={effectiveOpen}
          className="store-support-bot-trigger"
        >
          <span className="store-support-trigger-icon" aria-hidden="true">
            {effectiveOpen ? <IconClose size={18} /> : <IconMessage size={18} />}
          </span>
          <span className="store-support-bot-label">
            {effectiveOpen ? "Fechar" : "Suporte"}
          </span>
        </button>
      )}
    </div>
  );
}
