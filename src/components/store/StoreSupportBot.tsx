"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCart } from "@/lib/store/cart-context";
import { useWishlist } from "@/lib/store/wishlist-context";
import { IconArrowUpRight, IconClose } from "./StoreIcons";
import { useOverlayDialog, useVisualViewportOffset } from "./useOverlayManager";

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

const INITIAL_MESSAGE: BotMessage = {
  id: "welcome",
  role: "bot",
  text: "Olá! Sou o assistente do Suporte SMKON. Como posso ajudar hoje? Você pode tirar dúvidas sobre produtos, infoprodutos digitais, frete, PIX ou consultar um pedido (SMK-...).",
  suggestions: [
    "Como funciona a entrega digital?",
    "Prazo e frete",
    "Rastrear meu pedido",
    "Falar com atendimento humano",
  ],
};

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

export function StoreSupportBot({ storeName: _storeName }: { storeName: string }) {
  void _storeName;
  const pathname = usePathname();
  const { isCartOpen } = useCart();
  const { isWishlistOpen } = useWishlist();

  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [messages, setMessages] = useState<BotMessage[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const msgCounterRef = useRef(0);
  const lastFailedTextRef = useRef<string | null>(null);
  const hydratedRef = useRef(false);

  const hideLauncher = Boolean(
    isCartOpen || isWishlistOpen || pathname?.startsWith("/loja/checkout"),
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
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
    open: isOpen,
    panelRef: dialogRef,
    onClose: () => setIsOpen(false),
    lockScroll: isMobileViewport,
    returnFocusRef: triggerRef,
  });

  useVisualViewportOffset(dialogRef, isOpen && isMobileViewport);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [messages, isOpen]);

  const nextId = (prefix: string) => {
    msgCounterRef.current += 1;
    return `${prefix}-${msgCounterRef.current}`;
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

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("bot"),
          role: "bot",
          text: data.reply || "Desculpe, não consegui processar sua pergunta agora.",
          suggestions: Array.isArray(data.suggestions) ? data.suggestions : undefined,
          links: Array.isArray(data.links) ? data.links : undefined,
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

  if (hideLauncher && !isOpen) {
    return null;
  }

  return (
    <div className="store-support-bot-wrap" data-store-portal="true">
      {isOpen && (
        <>
          <div
            className="store-support-bot-backdrop"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal={isMobileViewport ? "true" : undefined}
            aria-label="Suporte SMKON"
            className="store-support-bot-dialog"
          >
            <header className="store-support-head">
              <div className="store-support-head-info">
                <Image
                  src="/brand/mascote-suporte.webp"
                  alt="Mascote de atendimento Suporte SMKON"
                  width={38}
                  height={38}
                  className="store-support-bot-mascot"
                />
                <div>
                  <div className="store-support-head-title">Suporte SMKON</div>
                  <div className="store-support-head-sub">
                    Assistente virtual · Tickets 24h
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar suporte"
                className="store-support-close"
                data-autofocus
              >
                <IconClose size={18} />
              </button>
            </header>

            <div className="store-support-messages" aria-live="polite">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`store-support-msg ${msg.role === "user" ? "is-user" : "is-bot"}`}
                >
                  <div className="store-support-bubble" role={msg.isError ? "alert" : undefined}>
                    {msg.text}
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
                          {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="store-support-msg is-bot">
                  <div className="store-support-bubble">Digitando…</div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="store-support-form"
            >
              <label htmlFor="smkon-support-input" className="sr-only">
                Mensagem para o Suporte SMKON
              </label>
              <input
                id="smkon-support-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Pergunte sobre produtos, frete ou pedido…"
                className="store-support-input"
                autoComplete="off"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="store-btn store-btn-primary store-support-send"
              >
                Enviar
              </button>
            </form>
          </div>
        </>
      )}

      {!hideLauncher && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-label={isOpen ? "Fechar Suporte SMKON" : "Abrir Suporte SMKON"}
          aria-expanded={isOpen}
          className="store-support-bot-trigger"
        >
          <Image
            src="/brand/mascote-suporte.webp"
            alt=""
            width={38}
            height={38}
            className="store-support-bot-mascot"
            aria-hidden="true"
          />
          <span className="store-support-bot-label">
            {isOpen ? "Fechar" : "Suporte SMKON"}
          </span>
        </button>
      )}
    </div>
  );
}
