import React, { useId } from "react";
import {
  formatAverage,
  reviewCountLabel,
  starFill,
  type ProductReview,
  type ReviewSummary,
} from "@/lib/commerce/reviews";

/** Estrelas só para leitura visual; o texto acessível vai no elemento pai. */
function Stars({ average, size = 16 }: { average: number; size?: number }) {
  const gradientId = `${useId()}-half`;
  return (
    <span className="pdp-stars" aria-hidden="true">
      {starFill(average).map((fill, i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 20 20" className={`pdp-star is-${fill}`}>
          {i === 0 && (
            <defs>
              <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="0">
                <stop offset="50%" stopColor="currentColor" />
                <stop offset="50%" stopColor="transparent" />
              </linearGradient>
            </defs>
          )}
          <path
            d="M10 1.8l2.47 5.01 5.53.8-4 3.9.94 5.5L10 14.42 5.06 17.01 6 11.51l-4-3.9 5.53-.8z"
            fill={fill === "full" ? "currentColor" : fill === "half" ? `url(#${gradientId})` : "none"}
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      ))}
    </span>
  );
}

/** Nota resumida abaixo do título, com âncora para a seção de avaliações. */
export function ReviewSummaryLink({ summary }: { summary: ReviewSummary }) {
  return (
    <a href="#pdp-reviews" className="pdp-rating-link">
      <Stars average={summary.average} size={15} />
      <span>
        <strong>{formatAverage(summary.average)}</strong>
        <span className="pdp-muted"> · {reviewCountLabel(summary.count)}</span>
      </span>
      <span className="pdp-sr-only">Nota média {formatAverage(summary.average)} de 5.</span>
    </a>
  );
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" });

/**
 * Avaliações de compra verificada (L1b). Só é renderizado com ao menos uma avaliação aprovada;
 * cada uma veio de um item de pedido pago e passou pela moderação da loja.
 */
export function ProductReviews({ summary, reviews }: { summary: ReviewSummary; reviews: ProductReview[] }) {
  const max = Math.max(...summary.distribution, 1);
  return (
    <section className="pdp-section pdp-reviews" id="pdp-reviews" aria-labelledby="pdp-reviews-title">
      <h2 id="pdp-reviews-title">Avaliações de quem comprou</h2>
      <div className="pdp-reviews-layout">
        <div className="pdp-reviews-summary">
          <p className="pdp-reviews-average">
            <strong>{formatAverage(summary.average)}</strong>
            <span className="pdp-muted"> de 5</span>
          </p>
          <Stars average={summary.average} />
          <p className="pdp-muted">{reviewCountLabel(summary.count)} de compras confirmadas na SMKON</p>
          <dl className="pdp-reviews-bars">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = summary.distribution[star - 1];
              return (
                <div key={star}>
                  <dt>{star} {star === 1 ? "estrela" : "estrelas"}</dt>
                  <dd>
                    <span className="pdp-reviews-bar" aria-hidden="true">
                      <span style={{ width: `${(count / max) * 100}%` }} />
                    </span>
                    <span className="pdp-reviews-count">{count}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>

        <ol className="pdp-reviews-list">
          {reviews.map((review) => (
            <li key={review.id} className="pdp-review">
              <p className="pdp-review-head">
                <Stars average={review.rating} size={14} />
                <span className="pdp-sr-only">Nota {review.rating} de 5.</span>
                {review.title && <strong className="pdp-review-title">{review.title}</strong>}
              </p>
              <p className="pdp-review-body">{review.body}</p>
              <p className="pdp-review-meta">
                {review.author_display_name}
                <span aria-hidden="true"> · </span>
                <time dateTime={review.created_at}>{dateFormat.format(new Date(review.created_at))}</time>
                {review.variant_label && (
                  <>
                    <span aria-hidden="true"> · </span>
                    {review.variant_label}
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span className="pdp-review-verified">Compra confirmada</span>
              </p>
            </li>
          ))}
        </ol>
      </div>
      {summary.count > reviews.length && (
        <p className="pdp-muted pdp-reviews-more">
          Mostrando as {reviews.length} mais recentes de {reviewCountLabel(summary.count)}.
        </p>
      )}
    </section>
  );
}
