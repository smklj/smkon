/**
 * Painel A0.1 — máquina de estados do pedido vista pelo painel.
 * As mesmas regras estão em store_admin_update_order (supabase/tests/store_admin_order_transitions.test.sql).
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedNextStatuses,
  canEditTracking,
  normalizeOrderStatus,
  normalizeTrackingCode,
  orderStatusLabel,
  orderUpdateErrorMessage,
  paymentStatusLabel,
  validateOrderUpdate,
  type OrderSnapshot,
} from "../../src/lib/admin/order-status.ts";

const physical = (status: string, payment = "approved", tracking_code: string | null = null): OrderSnapshot => ({
  status,
  payment_status: payment,
  has_physical_items: true,
  tracking_code,
});
const digital = (status: string, payment = "approved"): OrderSnapshot => ({
  status,
  payment_status: payment,
  has_physical_items: false,
});
const req = (toStatus: string | null, extra: Partial<{ reason: string; trackingCode: string; trackingUrl: string }> = {}) => ({
  toStatus,
  reason: extra.reason ?? null,
  trackingCode: extra.trackingCode ?? null,
  trackingUrl: extra.trackingUrl ?? null,
});

function code(result: ReturnType<typeof validateOrderUpdate>) {
  return result.ok ? "ok" : result.code;
}

test("rótulos em pt-BR e valores antigos do painel normalizados", () => {
  assert.equal(orderStatusLabel("pending_payment"), "Aguardando pagamento");
  assert.equal(orderStatusLabel("awaiting_payment"), "Aguardando pagamento");
  assert.equal(orderStatusLabel("payment_confirmed"), "Pago");
  assert.equal(orderStatusLabel("qualquer"), "Status desconhecido");
  assert.equal(paymentStatusLabel("refunded"), "Estornado");
  assert.equal(paymentStatusLabel("rejected"), "Recusado");
  assert.equal(normalizeOrderStatus(42), null);
});

test("transições permitidas por estado e tipo de pedido", () => {
  assert.deepEqual(allowedNextStatuses(physical("pending_payment", "pending")), ["cancelled"]);
  assert.deepEqual(allowedNextStatuses(physical("pending_payment", "rejected")), ["cancelled"]);
  assert.deepEqual(allowedNextStatuses(physical("paid")), ["preparing", "shipped"]);
  assert.deepEqual(allowedNextStatuses(physical("preparing")), ["shipped"]);
  assert.deepEqual(allowedNextStatuses(physical("shipped")), ["delivered"]);
  assert.deepEqual(allowedNextStatuses(digital("paid")), ["delivered"]);
  assert.deepEqual(allowedNextStatuses(digital("preparing")), []);
  for (const terminal of ["delivered", "cancelled", "refunded"]) {
    assert.deepEqual(allowedNextStatuses(physical(terminal)), [], terminal);
  }
  assert.deepEqual(allowedNextStatuses({ status: "x", payment_status: "pending" }), []);
});

test("pagamento e reembolso nunca mudam pelo painel", () => {
  for (const to of ["paid", "refunded", "pending_payment"]) {
    assert.equal(code(validateOrderUpdate(physical("preparing"), req(to))), "order_payment_managed_by_provider", to);
  }
  assert.equal(code(validateOrderUpdate(physical("pending_payment", "pending"), req("payment_confirmed"))), "order_status_unknown");
  assert.equal(code(validateOrderUpdate(physical("paid"), req("cancelled", { reason: "Desistiu" }))), "order_cancel_after_payment");
});

test("cancelar exige motivo de 5 a 500 caracteres", () => {
  const pending = physical("pending_payment", "pending");
  assert.equal(code(validateOrderUpdate(pending, req("cancelled"))), "order_reason_required");
  assert.equal(code(validateOrderUpdate(pending, req("cancelled", { reason: " abc " }))), "order_reason_required");
  assert.equal(code(validateOrderUpdate(pending, req("cancelled", { reason: "x".repeat(501) }))), "order_reason_required");
  const ok = validateOrderUpdate(pending, req("cancelled", { reason: "  Cliente desistiu  " }));
  assert.equal(code(ok), "ok");
  assert.equal(ok.ok && ok.value.reason, "Cliente desistiu");
});

test("transição fora da máquina é recusada", () => {
  assert.equal(code(validateOrderUpdate(physical("pending_payment", "pending"), req("shipped", { trackingCode: "NL123456789BR" }))), "order_transition_invalid");
  assert.equal(code(validateOrderUpdate(physical("paid"), req("delivered"))), "order_transition_invalid");
  assert.equal(code(validateOrderUpdate(digital("paid"), req("preparing"))), "order_transition_invalid");
  assert.equal(code(validateOrderUpdate(physical("cancelled", "cancelled"), req("preparing"))), "order_transition_invalid");
});

test("enviado exige rastreio ou motivo; rastreio é normalizado", () => {
  assert.equal(code(validateOrderUpdate(physical("preparing"), req("shipped"))), "order_shipping_proof_required");
  const withCode = validateOrderUpdate(physical("preparing"), req("shipped", { trackingCode: " nl 123456789br " }));
  assert.equal(code(withCode), "ok");
  assert.equal(withCode.ok && withCode.value.trackingCode, "NL123456789BR");
  assert.equal(code(validateOrderUpdate(physical("preparing", "approved", "NL123456789BR"), req("shipped"))), "ok");
  assert.equal(code(validateOrderUpdate(physical("paid"), req("shipped", { reason: "Entrega própria no bairro" }))), "ok");
  assert.equal(normalizeTrackingCode("  ab-12  "), "AB-12");
  assert.equal(normalizeTrackingCode("   "), null);
});

test("rastreio: formato, https e só em físico pago não entregue", () => {
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null, { trackingCode: "N 1" }))), "order_tracking_invalid");
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null, { trackingCode: "NL<script>" }))), "order_tracking_invalid");
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null, { trackingUrl: "http://x.example/1" }))), "order_tracking_invalid");
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null, { trackingUrl: "javascript:alert(1)" }))), "order_tracking_invalid");
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null, { trackingUrl: "https://rastreio.example/NL1" }))), "ok");
  assert.equal(code(validateOrderUpdate(physical("delivered"), req(null, { trackingCode: "NL123456789BR" }))), "order_tracking_not_allowed");
  assert.equal(code(validateOrderUpdate(digital("paid"), req(null, { trackingCode: "NL123456789BR" }))), "order_tracking_not_allowed");
  assert.equal(code(validateOrderUpdate(physical("pending_payment", "pending"), req(null, { trackingCode: "NL123456789BR" }))), "order_tracking_not_allowed");
  assert.equal(canEditTracking(physical("shipped")), true);
  assert.equal(canEditTracking(physical("delivered")), false);
});

test("pedido sem mudança é recusado; mesmo status conta como sem mudança", () => {
  assert.equal(code(validateOrderUpdate(physical("paid"), req(null))), "order_nothing_to_update");
  assert.equal(code(validateOrderUpdate(physical("paid"), req("paid"))), "order_nothing_to_update");
  assert.equal(code(validateOrderUpdate(physical("paid"), req("  "))), "order_nothing_to_update");
});

test("códigos do banco viram mensagem segura; desconhecido não", () => {
  assert.match(orderUpdateErrorMessage("order_cancel_after_payment") ?? "", /estorno no provedor/);
  assert.equal(orderUpdateErrorMessage("syntax error at or near"), null);
});
