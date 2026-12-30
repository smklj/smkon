"use client";

import React, { useState } from "react";

const REASONS = [
  { value: "regret_7d", label: "Direito de arrependimento (até 7 dias — CDC art. 49)" },
  { value: "defect", label: "Defeito técnico / produto não funciona" },
  { value: "damaged_in_transit", label: "Avaria no transporte / embalagem danificada" },
  { value: "wrong_item", label: "Recebi item ou variação diferente do pedido" },
  { value: "other", label: "Outro motivo" },
];

export function OrderReturnRequest({ orderCode }: { orderCode: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("regret_7d");
  const [details, setDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/store/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderCode, reason, details }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Não foi possível registrar a solicitação." });
        return;
      }
      setFeedback({ type: "ok", text: data.message || "Solicitação registrada com sucesso!" });
      setDetails("");
      setOpen(false);
    } catch {
      setFeedback({ type: "error", text: "Sem conexão no momento. Tente novamente." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="store-flow-card order-rma-card">
      <div className="order-rma-head">
        <div>
          <h2 className="store-flow-card-title">Precisa trocar ou devolver?</h2>
          <p className="order-status-meta">
            Solicite devolução em até 7 dias corridos (CDC art. 49) ou acione a garantia legal diretamente por aqui.
          </p>
        </div>
        <button
          type="button"
          className="store-btn store-btn-secondary store-btn-sm"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Cancelar" : "Solicitar troca / devolução"}
        </button>
      </div>

      {feedback && (
        <p className={`store-v3-notice${feedback.type === "error" ? " is-error" : " is-ok"}`} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      )}

      {open && (
        <form onSubmit={handleSubmit} className="order-rma-form">
          <label className="store-flow-label" htmlFor="rma-reason">
            Motivo *
          </label>
          <select
            id="rma-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="store-flow-input"
          >
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>

          <label className="store-flow-label" htmlFor="rma-details">
            Descreva o ocorrido *
          </label>
          <textarea
            id="rma-details"
            rows={3}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Conte qual item deseja devolver/trocar e o motivo para agilizar o código de postagem reversa."
            className="store-flow-input"
            maxLength={2000}
            required
          />

          <button type="submit" disabled={loading} className="store-btn store-btn-primary">
            {loading ? "Enviando solicitação…" : "Enviar solicitação"}
          </button>
        </form>
      )}
    </section>
  );
}
