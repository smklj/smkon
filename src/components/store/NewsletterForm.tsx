"use client";

import React, { useState } from "react";

export function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || status === "loading") return;
    setStatus("loading");
    setMessage(null);
    try {
      const res = await fetch("/api/store/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), source: "footer" }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setStatus("error");
        setMessage(data.error || "Não foi possível confirmar sua inscrição.");
        return;
      }
      setStatus("ok");
      setEmail("");
      setMessage(data.message || "Inscrição confirmada!");
    } catch {
      setStatus("error");
      setMessage("Sem conexão no momento. Tente novamente.");
    }
  };

  return (
    <div className="store-newsletter">
      <div className="store-newsletter-copy">
        <strong>Receba lançamentos e ofertas selecionadas</strong>
        <span>Sem spam. Descadastre-se com 1 clique quando quiser (LGPD).</span>
      </div>
      <form onSubmit={handleSubmit} className="store-newsletter-form" noValidate>
        <label htmlFor="store-newsletter-email" className="sr-only">
          Seu e-mail para newsletter
        </label>
        <input
          id="store-newsletter-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="seu@email.com"
          className="store-v3-input"
          required
        />
        <button type="submit" disabled={status === "loading"} className="store-btn store-btn-primary store-btn-sm">
          {status === "loading" ? "Enviando…" : "Quero receber"}
        </button>
      </form>
      {message && (
        <p className={`store-newsletter-msg${status === "error" ? " is-error" : " is-ok"}`} role={status === "error" ? "alert" : "status"}>
          {message}
        </p>
      )}
    </div>
  );
}
