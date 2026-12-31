"use client";

import React, { useEffect, useState } from "react";

type QuestionItem = {
  id: string;
  author_name: string;
  question: string;
  answer: string;
  created_at: string;
  answered_at: string | null;
};

export function ProductQuestions({ productId, productName }: { productId: string; productName: string }) {
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [openForm, setOpenForm] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [question, setQuestion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!productId || productId.startsWith("demo-")) return;
    let alive = true;
    fetch(`/api/store/questions?productId=${encodeURIComponent(productId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { questions?: QuestionItem[] } | null) => {
        if (alive && Array.isArray(data?.questions)) setQuestions(data.questions);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [productId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/store/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, name, email, question }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Não foi possível enviar sua pergunta." });
        return;
      }
      setFeedback({ type: "ok", text: data.message || "Pergunta enviada com sucesso!" });
      setQuestion("");
      setOpenForm(false);
    } catch {
      setFeedback({ type: "error", text: "Sem conexão no momento. Tente novamente." });
    } finally {
      setSubmitting(false);
    }
  };

  if (productId.startsWith("demo-")) return null;

  return (
    <section className="pdp-section pdp-qa" aria-labelledby="pdp-qa-title">
      <div className="pdp-qa-head">
        <div>
          <h2 id="pdp-qa-title">Perguntas e respostas</h2>
          <p className="pdp-muted">Tem alguma dúvida técnica sobre {productName}? Pergunte diretamente à equipe.</p>
        </div>
        <button
          type="button"
          className="pdp-btn pdp-btn-ghost"
          onClick={() => setOpenForm((v) => !v)}
        >
          {openForm ? "Fechar" : "Fazer uma pergunta"}
        </button>
      </div>

      {feedback && (
        <p className={`store-v3-notice${feedback.type === "error" ? " is-error" : " is-ok"}`} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      )}

      {openForm && (
        <form onSubmit={handleSubmit} className="pdp-qa-form" noValidate>
          <div className="pdp-qa-row">
            <input
              type="text"
              aria-label="Seu nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Seu nome"
              className="store-v3-input"
              required
            />
            <input
              type="email"
              aria-label="Seu e-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Seu e-mail (não será exibido)"
              className="store-v3-input"
              required
            />
          </div>
          <textarea
            rows={3}
            aria-label="Sua dúvida sobre o produto"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Escreva sua dúvida sobre compatibilidade, dimensões, garantia ou uso…"
            className="store-v3-input"
            maxLength={800}
            required
          />
          <div>
            <button type="submit" disabled={submitting} className="pdp-btn pdp-btn-buy">
              {submitting ? "Enviando…" : "Enviar pergunta"}
            </button>
          </div>
        </form>
      )}

      {questions.length > 0 ? (
        <ol className="pdp-qa-list">
          {questions.map((item) => (
            <li key={item.id} className="pdp-qa-item">
              <p className="pdp-qa-q">
                <strong>{item.question}</strong>
                <span className="pdp-muted"> · por {item.author_name}</span>
              </p>
              <p className="pdp-qa-a">
                <strong>Resposta da loja:</strong> {item.answer}
              </p>
            </li>
          ))}
        </ol>
      ) : !openForm ? (
        <p className="pdp-muted">Nenhuma pergunta publicada ainda. Seja o primeiro a perguntar!</p>
      ) : null}
    </section>
  );
}
