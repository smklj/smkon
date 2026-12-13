import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EMPTY_ORDER_SUMMARY,
  isRefundDue,
  mapAdminOrderRow,
  mapOrderSummary,
} from "../../src/lib/admin/store-orders.ts";

const base = {
  id: "o1",
  order_code: "SMK-1",
  status: "cancelled",
  payment_status: "cancelled",
  total_cents: 12990,
  created_at: "2026-12-13T12:00:00Z",
};

test("refund_due_at ausente vira null e o pedido não pede estorno", () => {
  const order = mapAdminOrderRow(base);
  assert.equal(order.refund_due_at, null);
  assert.equal(isRefundDue(order), false);
});

test("pedido cancelado pago depois pede estorno no provedor", () => {
  const order = mapAdminOrderRow({ ...base, refund_due_at: "2026-12-13T13:00:00Z" });
  assert.equal(order.refund_due_at, "2026-12-13T13:00:00Z");
  assert.equal(isRefundDue(order), true);
});

test("depois do estorno confirmado pelo provedor o aviso some, a data fica como histórico", () => {
  const order = mapAdminOrderRow({
    ...base,
    status: "refunded",
    payment_status: "refunded",
    refund_due_at: "2026-12-13T13:00:00Z",
  });
  assert.equal(order.refund_due_at, "2026-12-13T13:00:00Z");
  assert.equal(isRefundDue(order), false);
});

test("resumo lê estornos pendentes (bigint como texto) e não mistura com a receita aprovada", () => {
  const summary = mapOrderSummary({
    total_orders: "5",
    approved_orders: "2",
    approved_revenue_cents: "20000",
    cancelled_orders: "2",
    refund_due_orders: "1",
  });
  assert.equal(summary.refundDueOrders, 1);
  assert.equal(summary.approvedRevenueCents, 20000);
  assert.equal(summary.approvedAverageTicketCents, 10000);
});

test("resumo sem a coluna (banco antigo) ou vazio dá zero estornos pendentes", () => {
  assert.equal(mapOrderSummary({ total_orders: 3 }).refundDueOrders, 0);
  assert.deepEqual(mapOrderSummary(null), EMPTY_ORDER_SUMMARY);
});
