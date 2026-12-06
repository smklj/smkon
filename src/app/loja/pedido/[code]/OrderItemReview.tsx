"use client";

import React, { useId, useState } from "react";
import { REVIEW_LIMITS, validateReviewDraft } from "@/lib/commerce/reviews";

type FieldErrors = Partial<Record<"rating" | "title" | "body" | "authorDisplayName", string>>;

type Status =
  | { kind: "closed" }
  | { kind: "open" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string };

/**
 * Avaliação de um item do pedido (L1b). Aparece só quando o item já pode ser avaliado (mesma
 * regra do banco). Enviada como pendente: a loja aprova antes de publicar na página do produto.
 */
export function OrderItemReview({
  orderCode,
  orderItemId,
  productName,
  suggestedName,
  alreadyReviewed,
}: {
  orderCode: string;
  orderItemId: string;
  productName: string;
  suggestedName: string;
  alreadyReviewed: boolean;
}) {
  const [status, setStatus] = useState<Status>(alreadyReviewed ? { kind: "sent" } : { kind: "closed" });
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [name, setName] = useState(suggestedName);
  const [errors, setErrors] = useState<FieldErrors>({});
  const uid = useId();

  if (status.kind === "sent") {
    return (
      <p className="order-review-done" role="status">
        Avaliação enviada. Ela aparece na página do produto depois de revisada pela loja.
      </p>
    );
  }

  if (status.kind === "closed") {
    return (
      <button type="button" className="order-review-open" onClick={() => setStatus({ kind: "open" })}>
        Avaliar este produto
      </button>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateReviewDraft({ rating, title, body, authorDisplayName: name });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setStatus({ kind: "sending" });
    try {
      const res = await fetch("/api/store/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderCode,
          orderItemId,
          rating: check.value.rating,
          title: check.value.title,
          body: check.value.body,
          authorDisplayName: check.value.authorDisplayName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; fields?: FieldErrors };
      if (res.ok || data.code === "review_already_submitted") {
        setStatus({ kind: "sent" });
        return;
      }
      if (data.fields) setErrors(data.fields);
      setStatus({ kind: "error", message: data.error || "Não conseguimos enviar agora. Tente de novo em instantes." });
    } catch {
      setStatus({ kind: "error", message: "Sem conexão. Verifique a internet e tente de novo." });
    }
  };

  const sending = status.kind === "sending";

  return (
    <form className="order-review-form" onSubmit={submit} noValidate aria-label={`Avaliar ${productName}`}>
      <fieldset className="order-review-stars" aria-describedby={errors.rating ? `${uid}-rating-error` : undefined}>
        <legend>Sua nota</legend>
        <div className="order-review-star-row">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={n <= rating ? "is-on" : undefined}>
              <input
                type="radio"
                name={`${uid}-rating`}
                value={n}
                checked={rating === n}
                onChange={() => setRating(n)}
              />
              <span aria-hidden="true">★</span>
              <span className="pdp-sr-only">
                {n} {n === 1 ? "estrela" : "estrelas"}
              </span>
            </label>
          ))}
        </div>
        {errors.rating && (
          <p id={`${uid}-rating-error`} className="order-review-error">
            {errors.rating}
          </p>
        )}
      </fieldset>

      <label htmlFor={`${uid}-title`}>Título (opcional)</label>
      <input
        id={`${uid}-title`}
        value={title}
        maxLength={REVIEW_LIMITS.titleMax}
        onChange={(e) => setTitle(e.target.value)}
        aria-invalid={errors.title ? true : undefined}
      />
      {errors.title && <p className="order-review-error">{errors.title}</p>}

      <label htmlFor={`${uid}-body`}>O que achou?</label>
      <textarea
        id={`${uid}-body`}
        rows={4}
        value={body}
        maxLength={REVIEW_LIMITS.bodyMax}
        onChange={(e) => setBody(e.target.value)}
        aria-invalid={errors.body ? true : undefined}
        aria-describedby={`${uid}-body-hint`}
      />
      <p id={`${uid}-body-hint`} className="order-review-hint">
        Conte sobre qualidade, tamanho, entrega. Mínimo de {REVIEW_LIMITS.bodyMin} caracteres.
      </p>
      {errors.body && <p className="order-review-error">{errors.body}</p>}

      <label htmlFor={`${uid}-name`}>Como seu nome aparece</label>
      <input
        id={`${uid}-name`}
        value={name}
        maxLength={REVIEW_LIMITS.nameMax}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
        aria-invalid={errors.authorDisplayName ? true : undefined}
      />
      {errors.authorDisplayName && <p className="order-review-error">{errors.authorDisplayName}</p>}

      {status.kind === "error" && (
        <p className="order-review-error" role="alert">
          {status.message}
        </p>
      )}

      <div className="order-review-actions">
        <button type="submit" className="pdp-btn pdp-btn-buy" disabled={sending}>
          {sending ? "Enviando…" : "Enviar avaliação"}
        </button>
        <button type="button" className="pdp-btn pdp-btn-ghost" onClick={() => setStatus({ kind: "closed" })} disabled={sending}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
