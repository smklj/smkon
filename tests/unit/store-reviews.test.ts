import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canReviewOrderItem,
  formatAverage,
  reviewCountLabel,
  reviewErrorMessage,
  starFill,
  suggestedDisplayName,
  summarizeReviews,
  validateReviewDraft,
} from "../../src/lib/commerce/reviews.ts";

test("avaliações: sem aprovada não há resumo (nada de nota zero)", () => {
  assert.equal(summarizeReviews([]), null);
  assert.equal(summarizeReviews([{ rating: 5, status: "pending" }, { rating: 1, status: "rejected" }]), null);
});

test("avaliações: média só das aprovadas, com uma casa", () => {
  const summary = summarizeReviews([
    { rating: 5, status: "approved" },
    { rating: 4, status: "approved" },
    { rating: 5, status: "approved" },
    { rating: 1, status: "pending" },
    { rating: 7, status: "approved" },
  ]);
  assert.ok(summary);
  assert.equal(summary.count, 3);
  assert.equal(summary.average, 4.7);
  assert.deepEqual(summary.distribution, [0, 0, 0, 1, 2]);
  assert.equal(formatAverage(summary.average), "4,7");
  assert.equal(formatAverage(5), "5,0");
});

test("avaliações: rótulos e estrelas", () => {
  assert.equal(reviewCountLabel(1), "1 avaliação");
  assert.equal(reviewCountLabel(1200), "1.200 avaliações");
  assert.deepEqual(starFill(4.7), ["full", "full", "full", "full", "half"]);
  assert.deepEqual(starFill(4.2), ["full", "full", "full", "full", "empty"]);
  assert.deepEqual(starFill(1), ["full", "empty", "empty", "empty", "empty"]);
});

test("avaliações: validação amigável com os limites do banco", () => {
  const bad = validateReviewDraft({ rating: 0, body: "curto", authorDisplayName: "A", title: "x".repeat(121) });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.errors.rating && bad.errors.body && bad.errors.authorDisplayName && bad.errors.title);
  }
  const good = validateReviewDraft({ rating: "4", body: "  Chegou bem embalado e no prazo.  ", authorDisplayName: " Ana S. ", title: "  " });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.deepEqual(good.value, { rating: 4, title: null, body: "Chegou bem embalado e no prazo.", authorDisplayName: "Ana S." });
  }
  assert.equal(validateReviewDraft({ rating: 4.5, body: "Texto suficiente.", authorDisplayName: "Ana" }).ok, false);
});

test("avaliações: nome público não expõe o nome completo", () => {
  assert.equal(suggestedDisplayName("ana maria souza"), "ana S.");
  assert.equal(suggestedDisplayName("Bruno"), "Bruno");
  assert.equal(suggestedDisplayName("   "), "");
});

test("avaliações: quem pode avaliar (mesma regra do banco)", () => {
  const paid = { payment_status: "approved", status: "paid", shipping_status: "pending_dispatch" };
  assert.equal(canReviewOrderItem(paid, "internal_digital"), true);
  assert.equal(canReviewOrderItem(paid, "internal_physical"), false);
  assert.equal(canReviewOrderItem({ ...paid, status: "delivered" }, "internal_physical"), true);
  assert.equal(canReviewOrderItem({ ...paid, shipping_status: "delivered" }, "internal_physical"), true);
  assert.equal(canReviewOrderItem({ ...paid, payment_status: "pending" }, "internal_digital"), false);
  assert.equal(canReviewOrderItem({ ...paid, status: "refunded" }, "internal_digital"), false);
  assert.equal(canReviewOrderItem({ ...paid, status: "delivered" }, "external_affiliate"), false);
});

test("avaliações: erros do banco viram mensagem do cliente", () => {
  assert.match(reviewErrorMessage("review_already_submitted"), /já avaliou/);
  assert.match(reviewErrorMessage("review_not_allowed_yet"), /depois da entrega/);
  assert.match(reviewErrorMessage("qualquer"), /Tente de novo/);
});
