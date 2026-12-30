"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatDay } from "@/lib/admin/table";

export type AdminReviewRow = {
  id: string;
  product_id: string;
  product_name: string;
  product_slug: string | null;
  rating: number;
  title: string | null;
  body: string;
  author_display_name: string;
  status: "pending" | "approved" | "rejected";
  moderation_note: string | null;
  moderated_at: string | null;
  created_at: string;
};

type ReviewCounts = { pending: number; approved: number; rejected: number; total: number };
type FilterStatus = "pending" | "approved" | "rejected" | "all";

const STATUS_LABEL: Record<AdminReviewRow["status"], string> = {
  pending: "Pendente",
  approved: "Aprovada",
  rejected: "Rejeitada",
};

const STATUS_BADGE: Record<AdminReviewRow["status"], string> = {
  pending: "badge-warn",
  approved: "badge-ok",
  rejected: "badge-danger",
};

type ReviewsFetchResult =
  | { reviews: AdminReviewRow[]; counts?: ReviewCounts }
  | { error: string };

async function fetchStoreReviews(targetStatus: FilterStatus): Promise<ReviewsFetchResult> {
  try {
    const res = await fetch(`/api/admin/store/reviews?status=${encodeURIComponent(targetStatus)}`, {
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      reviews?: AdminReviewRow[];
      counts?: ReviewCounts;
    };
    if (!res.ok) {
      return { error: data.error || "Não foi possível carregar as avaliações." };
    }
    return {
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
      counts: data.counts,
    };
  } catch {
    return { error: "Sem conexão com o servidor ao carregar avaliações." };
  }
}

/** Moderação de avaliações de compra verificada (`product_reviews`). */
export function ReviewsModerationPanel({ onPendingCount }: { onPendingCount?: (count: number) => void }) {
  const [filter, setFilter] = useState<FilterStatus>("pending");
  const [reviews, setReviews] = useState<AdminReviewRow[]>([]);
  const [counts, setCounts] = useState<ReviewCounts>({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const applyReviewsResult = useCallback(
    (result: ReviewsFetchResult) => {
      if ("error" in result) {
        setError(result.error);
      } else {
        setError(null);
        setReviews(result.reviews);
        setNotes(Object.fromEntries(result.reviews.map((r) => [r.id, r.moderation_note ?? ""])));
        if (result.counts) {
          setCounts(result.counts);
          onPendingCount?.(result.counts.pending);
        }
      }
      setLoading(false);
    },
    [onPendingCount],
  );

  const load = useCallback(
    async (targetStatus: FilterStatus) => {
      setLoading(true);
      setError(null);
      const result = await fetchStoreReviews(targetStatus);
      applyReviewsResult(result);
    },
    [applyReviewsResult],
  );

  useEffect(() => {
    let active = true;
    void fetchStoreReviews(filter).then((result) => {
      if (active) applyReviewsResult(result);
    });
    return () => {
      active = false;
    };
  }, [applyReviewsResult, filter]);

  const moderate = async (review: AdminReviewRow, nextStatus: "approved" | "rejected" | "pending") => {
    if (pendingId) return;
    setPendingId(review.id);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/store/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: review.id,
          status: nextStatus,
          moderation_note: (notes[review.id] ?? "").trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Não foi possível atualizar a avaliação." });
        return;
      }
      setNotice({
        type: "ok",
        text: `Avaliação de ${review.author_display_name} marcada como ${STATUS_LABEL[nextStatus].toLowerCase()}.`,
      });
      await load(filter);
    } catch {
      setNotice({ type: "err", text: "Sem conexão com o servidor ao moderar avaliação." });
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div className="store-subtabs" role="group" aria-label="Filtrar avaliações por status">
        {(
          [
            ["pending", `Pendentes (${counts.pending})`],
            ["approved", `Aprovadas (${counts.approved})`],
            ["rejected", `Rejeitadas (${counts.rejected})`],
            ["all", `Todas (${counts.total})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`button button-small ${filter === key ? "button-primary" : "button-secondary"}`}
            onClick={() => {
              setLoading(true);
              setFilter(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {notice ? (
        <p className={`feedback ${notice.type === "ok" ? "feedback-ok" : "feedback-error"}`} role={notice.type === "ok" ? "status" : "alert"}>
          {notice.text}
        </p>
      ) : null}

      {error ? (
        <div className="feedback feedback-error dt-error" role="alert">
          <span>{error}</span>
          <button type="button" className="button button-secondary button-small" onClick={() => void load(filter)}>
            Tentar novamente
          </button>
        </div>
      ) : loading ? (
        <div className="skeleton-list" aria-busy="true" aria-label="Carregando avaliações">
          <span />
          <span />
          <span />
        </div>
      ) : reviews.length === 0 ? (
        <div className="store-admin-card">
          <p className="muted" style={{ margin: 0 }}>
            Nenhuma avaliação encontrada neste filtro. Avaliações enviadas por compradores verificados aparecem aqui para aprovação antes de irem para a página do produto.
          </p>
        </div>
      ) : (
        <div className="store-admin-list">
          {reviews.map((review) => (
            <article key={review.id} className="store-admin-card">
              <div className="store-admin-card-head">
                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                  <span className="store-review-stars" aria-label={`${review.rating} de 5 estrelas`}>
                    {"★".repeat(Math.max(1, Math.min(5, review.rating)))}
                    {"☆".repeat(Math.max(0, 5 - review.rating))}
                  </span>
                  <strong>{review.author_display_name}</strong>
                  <span className="muted" style={{ fontSize: "12px" }}>
                    {formatDay(review.created_at)}
                  </span>
                </div>
                <span className={`badge ${STATUS_BADGE[review.status]}`}>{STATUS_LABEL[review.status]}</span>
              </div>

              <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                Produto:{" "}
                {review.product_slug ? (
                  <a
                    href={`/loja/produtos/${review.product_slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link"
                  >
                    {review.product_name}
                  </a>
                ) : (
                  <strong>{review.product_name}</strong>
                )}
              </div>

              {review.title ? <h3 style={{ margin: 0, fontSize: 14, color: "var(--text)" }}>{review.title}</h3> : null}
              <p style={{ margin: 0, fontSize: "13px", color: "var(--text-2)", whiteSpace: "pre-wrap", lineHeight: 1.55 }}>
                {review.body}
              </p>

              <div className="form-grid" style={{ alignItems: "end" }}>
                <label className="field">
                  <span>Nota interna de moderação (opcional)</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={notes[review.id] ?? ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [review.id]: e.target.value }))}
                    placeholder="Motivo de aprovação/rejeição (fica só no painel)"
                    disabled={pendingId === review.id}
                  />
                </label>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                  {review.status !== "approved" && (
                    <button
                      type="button"
                      className="button button-primary button-small"
                      onClick={() => void moderate(review, "approved")}
                      disabled={pendingId === review.id}
                    >
                      {pendingId === review.id ? "Salvando…" : "Aprovar"}
                    </button>
                  )}
                  {review.status !== "rejected" && (
                    <button
                      type="button"
                      className="button button-danger button-small"
                      onClick={() => void moderate(review, "rejected")}
                      disabled={pendingId === review.id}
                    >
                      Rejeitar
                    </button>
                  )}
                  {review.status !== "pending" && (
                    <button
                      type="button"
                      className="button button-ghost button-small"
                      onClick={() => void moderate(review, "pending")}
                      disabled={pendingId === review.id}
                    >
                      Voltar p/ pendente
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
