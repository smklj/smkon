"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge, SectionHeading } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toaster";
import {
  allowedNextStatuses,
  canEditTracking,
  orderStatusLabel,
  paymentStatusLabel,
} from "@/lib/admin/order-status";
import { EMPTY_ORDER_SUMMARY, type AdminOrderSummary, type AdminStoreOrder } from "@/lib/admin/store-orders";
import { formatBRL } from "@/lib/commerce/pricing";
import { AdminModal } from "./AdminModal";

function statusTone(status: string | null): "ok" | "warn" | "danger" | "info" | "neutral" {
  if (status === "paid" || status === "delivered") return "ok";
  if (status === "preparing" || status === "shipped") return "info";
  if (status === "pending_payment") return "warn";
  if (status === "cancelled" || status === "refunded") return "danger";
  return "neutral";
}

export function OrdersManager({ canWrite }: { canWrite: boolean }) {
  const [orders, setOrders] = useState<AdminStoreOrder[]>([]);
  const [summary, setSummary] = useState<AdminOrderSummary>(EMPTY_ORDER_SUMMARY);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<AdminStoreOrder | null>(null);
  const [nextStatus, setNextStatus] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [reason, setReason] = useState("");
  const [updating, setUpdating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const pageSize = 20;

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search.trim()) params.set("q", search.trim());
      if (statusFilter) params.set("status", statusFilter);

      const res = await fetch(`/api/admin/store/orders?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Falha ao carregar pedidos da loja.");
        return;
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      if (data.summary) setSummary(data.summary);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setError("Erro de rede ao consultar pedidos.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadOrders();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadOrders]);

  const openOrderModal = (order: AdminStoreOrder) => {
    const allowed = allowedNextStatuses(order);
    setSelectedOrder(order);
    setNextStatus(allowed[0] ?? "");
    setTrackingCode(order.tracking_code ?? "");
    setTrackingUrl(order.tracking_url ?? "");
    setReason("");
    setModalError(null);
  };

  const handleUpdateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setModalError(null);
    setUpdating(true);
    try {
      const res = await fetch("/api/admin/store/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          status: nextStatus || null,
          reason: reason.trim() || null,
          trackingCode: trackingCode.trim() || null,
          trackingUrl: trackingUrl.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(data?.error || "Não foi possível atualizar o pedido.");
        return;
      }
      toast(`Pedido ${selectedOrder.order_code} atualizado com sucesso.`, "ok");
      setSelectedOrder(null);
      await loadOrders();
    } catch {
      setModalError("Erro de rede ao atualizar pedido.");
    } finally {
      setUpdating(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const nextOptions = selectedOrder ? allowedNextStatuses(selectedOrder) : [];
  const allowTracking = selectedOrder ? canEditTracking(selectedOrder) : false;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <section className="metrics" aria-label="Resumo financeiro e operacional de pedidos">
        <div className="metric">
          <span>Receita aprovada</span>
          <strong>{formatBRL(summary.approvedRevenueCents)}</strong>
          <small className="metric-hint">{summary.approvedOrders} pedido(s) aprovado(s)</small>
        </div>
        <div className="metric">
          <span>Aguardando despacho</span>
          <strong>{summary.awaitingDispatchOrders}</strong>
          <small className="metric-hint">físicos pagos para separar/enviar</small>
        </div>
        <div className="metric">
          <span>Aguardando pagamento</span>
          <strong>{summary.pendingPaymentOrders}</strong>
          <small className="metric-hint">{summary.totalOrders} pedidos no total</small>
        </div>
        <div className="metric">
          <span>Ticket médio aprovado</span>
          <strong>{formatBRL(summary.approvedAverageTicketCents)}</strong>
          <small className="metric-hint">
            {summary.cancelledOrders} cancelado(s) · {summary.refundedOrders} estornado(s)
          </small>
        </div>
      </section>

      <section className="panel" aria-labelledby="pedidos-loja-titulo">
        <SectionHeading id="pedidos-loja-titulo" title="Pedidos da Loja" />

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" }}>
          <input
            type="search"
            placeholder="Buscar por código (SMK-...), cliente ou e-mail..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            style={{ flex: "1 1 240px" }}
          />
          <select
            aria-label="Filtrar por status do pedido"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="">Todos os status</option>
            <option value="pending_payment">Aguardando pagamento</option>
            <option value="paid">Pago</option>
            <option value="preparing">Em separação</option>
            <option value="shipped">Enviado</option>
            <option value="delivered">Entregue</option>
            <option value="cancelled">Cancelado</option>
            <option value="refunded">Estornado</option>
          </select>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadOrders()}>
            Atualizar
          </button>
        </div>

        {error ? (
          <div className="feedback feedback-error" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{error}</span>
            <button type="button" className="button button-secondary button-small" onClick={() => void loadOrders()}>
              Tentar novamente
            </button>
          </div>
        ) : null}

        {loading ? (
          <p className="row-meta">Carregando pedidos...</p>
        ) : orders.length === 0 ? (
          <div className="empty">
            <p className="empty-title">Nenhum pedido encontrado</p>
            <p>Quando clientes finalizarem compras na loja, os pedidos aparecerão aqui em tempo real.</p>
          </div>
        ) : (
          <ul className="rows">
            {orders.map((order) => (
              <li key={order.id} className="row">
                <div className="row-main">
                  <p className="row-title">
                    {order.order_code} · {order.customer_name}{" "}
                    <Badge tone={statusTone(order.status)}>{orderStatusLabel(order.raw_status)}</Badge>
                  </p>
                  <p className="row-meta">
                    {order.customer_email} · <strong>{formatBRL(order.total_cents)}</strong> · Pagamento:{" "}
                    {paymentStatusLabel(order.payment_status)}
                    {order.tracking_code ? ` · Rastreio: ${order.tracking_code}` : ""} ·{" "}
                    {new Date(order.created_at).toLocaleString("pt-BR")}
                  </p>
                </div>
                {canWrite ? (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => openOrderModal(order)}
                  >
                    Gerenciar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {total > pageSize ? (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "14px" }}>
            <span className="row-meta">
              Página {page} de {totalPages} ({total} pedidos)
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </button>
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Próxima
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <AdminModal
        open={Boolean(selectedOrder)}
        title={selectedOrder ? `Gerenciar pedido ${selectedOrder.order_code}` : "Gerenciar pedido"}
        description="Transições seguem a máquina de estados no Postgres. Pagamento e reembolso são exclusivos do provedor."
        onClose={() => setSelectedOrder(null)}
      >
        {selectedOrder ? (
          <form onSubmit={handleUpdateOrder} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {modalError ? <p className="feedback feedback-error" role="alert">{modalError}</p> : null}

            <p className="row-meta">
              Status atual: <strong>{orderStatusLabel(selectedOrder.raw_status)}</strong> · Pagamento:{" "}
              <strong>{paymentStatusLabel(selectedOrder.payment_status)}</strong>
            </p>

            {nextOptions.length > 0 ? (
              <label className="field">
                <span>Próximo status</span>
                <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                  <option value="">Manter status atual</option>
                  {nextOptions.map((st) => (
                    <option key={st} value={st}>
                      {orderStatusLabel(st)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="row-meta">Este pedido está em estado terminal ou aguarda confirmação do gateway.</p>
            )}

            {allowTracking ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <label className="field">
                  <span>Código de rastreio</span>
                  <input
                    placeholder="Ex.: NL123456789BR"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>URL de rastreio (https://)</span>
                  <input
                    type="url"
                    placeholder="https://..."
                    value={trackingUrl}
                    onChange={(e) => setTrackingUrl(e.target.value)}
                  />
                </label>
              </div>
            ) : null}

            <label className="field">
              <span>Motivo / observação operacional {nextStatus === "cancelled" ? "(obrigatório)" : "(opcional)"}</span>
              <textarea
                rows={2}
                required={nextStatus === "cancelled"}
                placeholder="Ex.: Desistência solicitada pelo cliente antes do pagamento"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" className="button button-secondary" onClick={() => setSelectedOrder(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={updating || (nextOptions.length === 0 && !allowTracking)}
              >
                {updating ? "Salvando..." : "Aplicar atualização"}
              </button>
            </div>
          </form>
        ) : null}
      </AdminModal>
    </div>
  );
}
