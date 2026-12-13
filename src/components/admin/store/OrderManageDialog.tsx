"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ORDER_STATUS_LABEL,
  allowedNextStatuses,
  canEditTracking,
  orderStatusLabel,
  paymentStatusLabel,
  validateOrderUpdate,
  type OrderStatus,
} from "@/lib/admin/order-status";
import { isRefundDue, type AdminStoreOrder } from "@/lib/admin/store-orders";

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Gestão de um pedido no painel (A0.1): só oferece as transições que a máquina de estados
 * permite, pede motivo para cancelar, confirma ações destrutivas e mostra o erro real do servidor.
 * Pagamento e reembolso não aparecem: mudam só pelo provedor.
 */
export function OrderManageDialog({
  order,
  onClose,
  onSaved,
}: {
  order: AdminStoreOrder;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [toStatus, setToStatus] = useState<OrderStatus | "">("");
  const [reason, setReason] = useState("");
  const [trackingCode, setTrackingCode] = useState(order.tracking_code ?? "");
  const [trackingUrl, setTrackingUrl] = useState(order.tracking_url ?? "");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const snapshot = {
    status: order.status ?? order.raw_status,
    payment_status: order.payment_status,
    has_physical_items: order.has_physical_items,
    tracking_code: order.tracking_code,
  };
  const options = allowedNextStatuses(snapshot);
  const trackingEditable = canEditTracking(snapshot) || (toStatus === "shipped" && order.has_physical_items);
  const isCancel = toStatus === "cancelled";

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("select, input, textarea, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>("select, input, textarea, button:not([disabled])"),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose, saving]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const request = {
      toStatus: toStatus || null,
      reason: reason || null,
      trackingCode: trackingEditable && trackingCode !== (order.tracking_code ?? "") ? trackingCode : null,
      trackingUrl: trackingEditable && trackingUrl !== (order.tracking_url ?? "") ? trackingUrl : null,
    };
    const check = validateOrderUpdate(snapshot, request);
    if (!check.ok) {
      setError(check.message);
      return;
    }
    if (isCancel && !confirmCancel) {
      setConfirmCancel(true);
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/admin/store/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          status: request.toStatus,
          reason: request.reason,
          trackingCode: request.trackingCode,
          trackingUrl: request.trackingUrl,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? `Não foi possível salvar (erro ${response.status}).`);
        setConfirmCancel(false);
        return;
      }
      onSaved(
        request.toStatus
          ? `Pedido ${order.order_code}: ${ORDER_STATUS_LABEL[request.toStatus as OrderStatus].toLowerCase()}.`
          : `Pedido ${order.order_code}: rastreio atualizado.`,
      );
    } catch {
      setError("Sem conexão com o servidor. Confira a internet e tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onPointerDown={(event) => event.target === event.currentTarget && !saving && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        display: "grid",
        placeItems: "center",
        padding: 16,
        background: "rgba(0, 0, 0, 0.72)",
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          width: "100%",
          maxWidth: 520,
          maxHeight: "calc(100dvh - 32px)",
          overflowY: "auto",
          background: "var(--surface)",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius)",
          padding: 24,
        }}
      >
        <h3 id={titleId} style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>
          Pedido {order.order_code}
        </h3>
        <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>
          {order.customer_name} · {formatBRL(order.total_cents)} · Status: {orderStatusLabel(order.raw_status)} ·
          Pagamento: {paymentStatusLabel(order.payment_status)}
        </p>
        {isRefundDue(order) ? (
          <p className="feedback feedback-error" role="alert" style={{ marginBottom: 16 }}>
            O provedor aprovou o pagamento depois que este pedido foi fechado. O SMKON não aprovou o pedido, não
            entregou nada e não lançou receita. Estorne o valor no provedor de pagamento; o pedido vira reembolsado
            quando o estorno for confirmado.
          </p>
        ) : null}

        <form onSubmit={submit} style={{ display: "grid", gap: 14 }} noValidate>
          <label className="field">
            <span>Próximo status</span>
            <select
              value={toStatus}
              onChange={(event) => {
                setToStatus(event.target.value as OrderStatus | "");
                setConfirmCancel(false);
                setError(null);
              }}
              disabled={options.length === 0 || saving}
            >
              <option value="">
                {options.length === 0 ? "Sem mudança disponível neste status" : "Manter status atual"}
              </option>
              {options.map((status) => (
                <option key={status} value={status}>
                  {ORDER_STATUS_LABEL[status]}
                </option>
              ))}
            </select>
            <small>
              Pagamento e reembolso mudam só pelo provedor (Mercado Pago/Stripe), para manter estoque e financeiro coerentes.
            </small>
          </label>

          {trackingEditable ? (
            <>
              <label className="field">
                <span>Código de rastreio</span>
                <input
                  value={trackingCode}
                  onChange={(event) => setTrackingCode(event.target.value.toUpperCase())}
                  placeholder="Ex.: NL123456789BR"
                  maxLength={60}
                  autoComplete="off"
                  disabled={saving}
                />
              </label>
              <label className="field">
                <span>Link de rastreio (opcional)</span>
                <input
                  value={trackingUrl}
                  onChange={(event) => setTrackingUrl(event.target.value)}
                  placeholder="https://"
                  inputMode="url"
                  maxLength={500}
                  disabled={saving}
                />
              </label>
            </>
          ) : null}

          {isCancel || toStatus === "shipped" ? (
            <label className="field">
              <span>{isCancel ? "Motivo do cancelamento (obrigatório)" : "Observação (obrigatória sem código de rastreio)"}</span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder={isCancel ? "Ex.: cliente pediu cancelamento pelo WhatsApp" : "Ex.: entrega própria no bairro"}
                disabled={saving}
              />
              <small>Fica no histórico do pedido com seu nome e a data.</small>
            </label>
          ) : null}

          {confirmCancel ? (
            <p className="feedback feedback-error" role="alert">
              Confirme: o pedido {order.order_code} será cancelado e o estoque reservado volta para a loja. Esta ação não pode
              ser desfeita pelo painel.
            </p>
          ) : null}
          {error ? (
            <p className="feedback feedback-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="form-actions" style={{ justifyContent: "flex-end", marginTop: 4 }}>
            <button type="button" className="button button-secondary" style={{ height: 40 }} onClick={onClose} disabled={saving}>
              Fechar
            </button>
            <button
              type="submit"
              className={isCancel ? "button button-danger" : "button button-primary"}
              style={{ height: 40 }}
              disabled={saving || (options.length === 0 && !trackingEditable)}
              aria-busy={saving}
            >
              {saving ? "Salvando…" : confirmCancel ? "Confirmar cancelamento" : isCancel ? "Cancelar pedido" : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
