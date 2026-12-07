/**
 * Máquina de estados do pedido da Loja vista pelo Painel (Agendamento 2 · Marco A0.1).
 *
 * Fonte única das regras em TypeScript; a função do banco `store_admin_update_order`
 * (migration 20261206234700) aplica as MESMAS regras e é quem decide de verdade. Este módulo
 * serve para a tela oferecer só o que é permitido e para o servidor recusar cedo, com mensagem
 * clara, antes de ir ao banco.
 *
 * Regra financeira: os estados de pagamento (`paid`, `refunded`) e o `payment_status` só mudam
 * pelo provedor de pagamento (`store_confirm_payment`, chamado pelo webhook), que mantém
 * estoque, `sales_orders` e o razão financeiro coerentes. O painel nunca marca "pago" nem
 * "reembolsado" à mão: isso criaria receita sem transação no provedor.
 */

export const ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "approved", "rejected", "refunded", "cancelled"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: "Aguardando pagamento",
  paid: "Pago",
  preparing: "Em separação",
  shipped: "Enviado",
  delivered: "Entregue",
  cancelled: "Cancelado",
  refunded: "Reembolsado",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "Pendente",
  approved: "Aprovado",
  rejected: "Recusado",
  refunded: "Estornado",
  cancelled: "Cancelado",
};

/** Tom visual do selo de pagamento (classes `pill-*` já existentes no app). */
export const PAYMENT_STATUS_TONE: Record<PaymentStatus, "ok" | "warn" | "danger" | "muted"> = {
  pending: "warn",
  approved: "ok",
  rejected: "danger",
  refunded: "muted",
  cancelled: "muted",
};

/**
 * Valores antigos que o painel gravava antes do A0.1 e que o `check` do banco nunca aceitou.
 * Lidos só para exibir algo coerente caso apareçam em dados de teste/importação.
 */
const LEGACY_STATUS: Record<string, OrderStatus> = {
  awaiting_payment: "pending_payment",
  payment_confirmed: "paid",
};

export function normalizeOrderStatus(raw: unknown): OrderStatus | null {
  if (typeof raw !== "string") return null;
  if ((ORDER_STATUSES as readonly string[]).includes(raw)) return raw as OrderStatus;
  return LEGACY_STATUS[raw] ?? null;
}

export function normalizePaymentStatus(raw: unknown): PaymentStatus | null {
  if (typeof raw !== "string") return null;
  return (PAYMENT_STATUSES as readonly string[]).includes(raw) ? (raw as PaymentStatus) : null;
}

export function orderStatusLabel(raw: unknown): string {
  const status = normalizeOrderStatus(raw);
  return status ? ORDER_STATUS_LABEL[status] : "Status desconhecido";
}

export function paymentStatusLabel(raw: unknown): string {
  const status = normalizePaymentStatus(raw);
  return status ? PAYMENT_STATUS_LABEL[status] : "Desconhecido";
}

export type OrderSnapshot = {
  status: unknown;
  payment_status: unknown;
  has_physical_items?: boolean | null;
  tracking_code?: string | null;
};

/** Estados finais: nada muda depois deles pelo painel. */
const TERMINAL: ReadonlySet<OrderStatus> = new Set(["delivered", "cancelled", "refunded"]);

/** Motivo: 5 a 500 caracteres depois de aparar espaços (igual ao banco). */
export const REASON_MIN = 5;
export const REASON_MAX = 500;
/** Código de rastreio: letras/números/hífen, 4 a 40 caracteres (cobre Correios e transportadoras). */
const TRACKING_CODE_RE = /^[A-Z0-9-]{4,40}$/;

export type OrderUpdateErrorCode =
  | "order_status_unknown"
  | "order_payment_managed_by_provider"
  | "order_transition_invalid"
  | "order_cancel_after_payment"
  | "order_reason_required"
  | "order_tracking_invalid"
  | "order_tracking_not_allowed"
  | "order_shipping_proof_required"
  | "order_nothing_to_update";

export const ORDER_UPDATE_ERROR_MESSAGE: Record<OrderUpdateErrorCode, string> = {
  order_status_unknown: "Status de pedido desconhecido.",
  order_payment_managed_by_provider:
    "Pagamento e reembolso só mudam pelo provedor de pagamento (Mercado Pago/Stripe), para manter estoque e financeiro coerentes.",
  order_transition_invalid: "Esta mudança de status não é permitida a partir do status atual do pedido.",
  order_cancel_after_payment:
    "Pedido com pagamento aprovado não é cancelado pelo painel: faça o estorno no provedor de pagamento.",
  order_reason_required: `Informe o motivo (${REASON_MIN} a ${REASON_MAX} caracteres).`,
  order_tracking_invalid:
    "Código de rastreio inválido: use de 4 a 40 letras, números ou hífen. O link de rastreio precisa começar com https://.",
  order_tracking_not_allowed: "Rastreio só vale para pedido com item físico já pago e ainda não entregue.",
  order_shipping_proof_required:
    "Para marcar como enviado, informe o código de rastreio ou, em entrega própria, o motivo.",
  order_nothing_to_update: "Nada para atualizar: escolha um novo status ou informe o rastreio.",
};

/** Status para onde o pedido pode ir pelo painel, a partir do estado atual. */
export function allowedNextStatuses(order: OrderSnapshot): OrderStatus[] {
  const status = normalizeOrderStatus(order.status);
  const payment = normalizePaymentStatus(order.payment_status);
  if (!status || !payment || TERMINAL.has(status)) return [];
  const physical = order.has_physical_items === true;

  switch (status) {
    case "pending_payment":
      return payment === "approved" ? [] : ["cancelled"];
    case "paid":
      return physical ? ["preparing", "shipped"] : ["delivered"];
    case "preparing":
      return physical ? ["shipped"] : [];
    case "shipped":
      return physical ? ["delivered"] : [];
    default:
      return [];
  }
}

export function canEditTracking(order: OrderSnapshot): boolean {
  const status = normalizeOrderStatus(order.status);
  return (
    order.has_physical_items === true &&
    (status === "paid" || status === "preparing" || status === "shipped")
  );
}

export type OrderUpdateRequest = {
  toStatus: string | null;
  reason: string | null;
  trackingCode: string | null;
  trackingUrl: string | null;
};

export type NormalizedOrderUpdate = {
  toStatus: OrderStatus | null;
  reason: string | null;
  trackingCode: string | null;
  trackingUrl: string | null;
};

export type OrderUpdateCheck =
  | { ok: true; value: NormalizedOrderUpdate }
  | { ok: false; code: OrderUpdateErrorCode; message: string };

function fail(code: OrderUpdateErrorCode): OrderUpdateCheck {
  return { ok: false, code, message: ORDER_UPDATE_ERROR_MESSAGE[code] };
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Normaliza o código de rastreio do jeito que o banco guarda (maiúsculas, sem espaços). */
export function normalizeTrackingCode(value: string | null | undefined): string | null {
  const cleaned = cleanText(value);
  return cleaned ? cleaned.replace(/\s+/g, "").toUpperCase() : null;
}

/**
 * Valida um pedido de mudança vindo do painel contra o estado atual do pedido.
 * Mesmas regras de `store_admin_update_order` no banco.
 */
export function validateOrderUpdate(order: OrderSnapshot, request: OrderUpdateRequest): OrderUpdateCheck {
  const reason = cleanText(request.reason);
  const trackingCode = normalizeTrackingCode(request.trackingCode);
  const trackingUrl = cleanText(request.trackingUrl);
  const requested = cleanText(request.toStatus);

  let toStatus: OrderStatus | null = null;
  if (requested) {
    const parsed = normalizeOrderStatus(requested);
    if (!parsed || parsed !== requested) return fail("order_status_unknown");
    toStatus = parsed;
  }
  const current = normalizeOrderStatus(order.status);
  if (toStatus && toStatus === current) toStatus = null;

  if (!toStatus && !trackingCode && !trackingUrl) return fail("order_nothing_to_update");

  if (reason && (reason.length < REASON_MIN || reason.length > REASON_MAX)) return fail("order_reason_required");
  if (trackingCode && !TRACKING_CODE_RE.test(trackingCode)) return fail("order_tracking_invalid");
  if (trackingUrl && (!/^https:\/\/\S+$/.test(trackingUrl) || trackingUrl.length > 500)) {
    return fail("order_tracking_invalid");
  }

  if (toStatus) {
    if (toStatus === "paid" || toStatus === "refunded" || toStatus === "pending_payment") {
      return fail("order_payment_managed_by_provider");
    }
    if (toStatus === "cancelled" && normalizePaymentStatus(order.payment_status) === "approved") {
      return fail("order_cancel_after_payment");
    }
    if (!allowedNextStatuses(order).includes(toStatus)) return fail("order_transition_invalid");
    if (toStatus === "cancelled" && !reason) return fail("order_reason_required");
  }

  if (trackingCode || trackingUrl) {
    // O rastreio vale para o estado de destino quando há mudança (ex.: pago → enviado).
    const target = { ...order, status: toStatus ?? order.status };
    const allowedNow = canEditTracking(order) || (toStatus === "shipped" && canEditTracking(target));
    if (!allowedNow) return fail("order_tracking_not_allowed");
  }

  if (toStatus === "shipped") {
    const hasCode = Boolean(trackingCode) || Boolean(cleanText(order.tracking_code));
    if (!hasCode && !reason) return fail("order_shipping_proof_required");
  }

  return { ok: true, value: { toStatus, reason, trackingCode, trackingUrl } };
}

/** Mensagem segura para um código levantado pelo banco (`raise exception '<code>'`). */
export function orderUpdateErrorMessage(code: string): string | null {
  return code in ORDER_UPDATE_ERROR_MESSAGE ? ORDER_UPDATE_ERROR_MESSAGE[code as OrderUpdateErrorCode] : null;
}
