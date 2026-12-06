/**
 * Avaliações de compra verificada (L1b). A vitrine só mostra nota e estrelas quando existe
 * avaliação aprovada; nunca nota inventada, estrela vazia ou "0 avaliações".
 *
 * Regras puras (tests/unit/store-reviews.test.ts). O banco valida o mesmo no envio
 * (`store_submit_review`) e guarda a moderação.
 */

export type ReviewStatus = "pending" | "approved" | "rejected";

export type ProductReview = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  author_display_name: string;
  status: ReviewStatus;
  created_at: string;
  /** Rótulo da variação comprada ("Cor: Preto · Tamanho: G"), quando houver. */
  variant_label: string | null;
};

export type ReviewSummary = {
  count: number;
  /** Média com uma casa decimal (4,6). */
  average: number;
  /** Quantidade por nota, índice 0 = 1 estrela … índice 4 = 5 estrelas. */
  distribution: [number, number, number, number, number];
};

export const REVIEW_LIMITS = Object.freeze({
  bodyMin: 10,
  bodyMax: 2000,
  titleMax: 120,
  nameMin: 2,
  nameMax: 60,
});

function validRating(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5;
}

/** Resumo só com avaliações aprovadas e nota válida; null quando não há nenhuma. */
export function summarizeReviews(reviews: Array<Pick<ProductReview, "rating" | "status">>): ReviewSummary | null {
  const approved = reviews.filter((r) => r.status === "approved" && validRating(r.rating));
  if (approved.length === 0) return null;
  const distribution: ReviewSummary["distribution"] = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const r of approved) {
    distribution[r.rating - 1] += 1;
    sum += r.rating;
  }
  return {
    count: approved.length,
    average: Math.round((sum / approved.length) * 10) / 10,
    distribution,
  };
}

export function formatAverage(average: number): string {
  return average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function reviewCountLabel(count: number): string {
  return count === 1 ? "1 avaliação" : `${count.toLocaleString("pt-BR")} avaliações`;
}

/** Estrelas cheias para exibir (arredondada para a meia mais próxima, para baixo). */
export function starFill(average: number): Array<"full" | "half" | "empty"> {
  const halfSteps = Math.floor(average * 2);
  return [1, 2, 3, 4, 5].map((star) =>
    halfSteps >= star * 2 ? "full" : halfSteps === star * 2 - 1 ? "half" : "empty",
  );
}

export type ReviewDraft = {
  rating: unknown;
  title?: unknown;
  body: unknown;
  authorDisplayName: unknown;
};

export type ReviewDraftResult =
  | { ok: true; value: { rating: number; title: string | null; body: string; authorDisplayName: string } }
  | { ok: false; errors: Partial<Record<"rating" | "title" | "body" | "authorDisplayName", string>> };

/** Validação amigável antes de enviar (mesmos limites do banco). */
export function validateReviewDraft(draft: ReviewDraft): ReviewDraftResult {
  const errors: Partial<Record<"rating" | "title" | "body" | "authorDisplayName", string>> = {};
  const rating = typeof draft.rating === "string" ? Number(draft.rating) : draft.rating;
  if (!validRating(rating)) errors.rating = "Escolha uma nota de 1 a 5 estrelas.";

  const title = typeof draft.title === "string" ? draft.title.trim() : "";
  if (title.length > REVIEW_LIMITS.titleMax) errors.title = `O título pode ter até ${REVIEW_LIMITS.titleMax} caracteres.`;

  const body = typeof draft.body === "string" ? draft.body.trim() : "";
  if (body.length < REVIEW_LIMITS.bodyMin) errors.body = `Conte um pouco mais: pelo menos ${REVIEW_LIMITS.bodyMin} caracteres.`;
  else if (body.length > REVIEW_LIMITS.bodyMax) errors.body = `O texto pode ter até ${REVIEW_LIMITS.bodyMax} caracteres.`;

  const name = typeof draft.authorDisplayName === "string" ? draft.authorDisplayName.trim() : "";
  if (name.length < REVIEW_LIMITS.nameMin || name.length > REVIEW_LIMITS.nameMax) {
    errors.authorDisplayName = `Informe como quer aparecer (${REVIEW_LIMITS.nameMin} a ${REVIEW_LIMITS.nameMax} caracteres).`;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { rating: rating as number, title: title || null, body, authorDisplayName: name },
  };
}

/** Nome público: primeiro nome + inicial do sobrenome ("Ana S."), nunca o nome completo do pedido. */
export function suggestedDisplayName(customerName: string): string {
  const parts = customerName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0].slice(0, 40);
  const last = parts.length > 1 ? ` ${parts[parts.length - 1].charAt(0).toUpperCase()}.` : "";
  return `${first}${last}`;
}

type OrderForReview = {
  payment_status: string;
  status: string;
  shipping_status?: string | null;
};

/** Mesma regra do banco: digital depois do pagamento; físico depois da entrega. */
export function canReviewOrderItem(
  order: OrderForReview,
  fulfillmentMode: "internal_physical" | "internal_digital" | "external_affiliate",
): boolean {
  if (order.payment_status !== "approved") return false;
  if (order.status === "cancelled" || order.status === "refunded") return false;
  if (fulfillmentMode === "internal_digital") return true;
  if (fulfillmentMode === "internal_physical") {
    return order.status === "delivered" || order.shipping_status === "delivered";
  }
  return false;
}

/** Mensagem do erro devolvido pelo banco, em português do cliente. */
export function reviewErrorMessage(code: string): string {
  switch (code) {
    case "review_already_submitted":
      return "Você já avaliou este item. Obrigado!";
    case "review_not_allowed_yet":
      return "Este item poderá ser avaliado depois da entrega.";
    case "review_invalid":
      return "Confira a nota e o texto da avaliação.";
    case "order_not_found":
    case "order_item_not_found":
      return "Não encontramos este item no seu pedido. Abra o link do pedido de novo.";
    default:
      return "Não conseguimos enviar sua avaliação agora. Tente de novo em instantes.";
  }
}
