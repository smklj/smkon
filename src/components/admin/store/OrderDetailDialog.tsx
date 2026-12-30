"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { orderStatusLabel, paymentStatusLabel } from "@/lib/admin/order-status";

type OrderDetailPayload = {
  order: {
    id: string;
    order_code: string;
    status: string;
    payment_status: string;
    payment_provider: string;
    payment_method: string | null;
    external_payment_id: string | null;
    has_physical_items: boolean;
    has_digital_items: boolean;
    customer_name: string;
    customer_email: string;
    customer_phone: string;
    customer_document: string | null;
    customer_document_type: string | null;
    shipping_address: {
      street?: string;
      number?: string;
      complement?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
      postalCode?: string;
    } | null;
    coupon_code: string | null;
    subtotal_cents: number | null;
    discount_cents: number | null;
    pix_discount_cents: number | null;
    shipping_cents: number | null;
    total_cents: number | null;
    shipping_carrier: string | null;
    shipping_service_name: string | null;
    shipping_delivery_days: number | null;
    tracking_code: string | null;
    tracking_url: string | null;
    melhor_envio_order_id: string | null;
    melhor_envio_label_url: string | null;
    invoice_number: string | null;
    invoice_key: string | null;
    invoice_url: string | null;
    notes: string | null;
    refund_due_at: string | null;
    paid_at: string | null;
    created_at: string;
  };
  items: Array<{
    id: string;
    product_name: string;
    variant_label: string | null;
    sku: string | null;
    fulfillment_mode: string;
    quantity: number;
    unit_price_cents: number | null;
    total_cents: number | null;
  }>;
  events: Array<{
    id: string;
    status: string;
    description: string;
    location: string | null;
    occurred_at: string;
  }>;
  sender: {
    store_name: string;
    legal_business_name: string;
    legal_document: string;
    legal_address: string;
    shipping_origin_cep: string;
    support_email: string;
  };
  capabilities: {
    canRefund: boolean;
    canUpdate: boolean;
    canGenerateLabel: boolean;
  };
};

function fmtBrl(cents: number | null | undefined): string {
  if (typeof cents !== "number") return "—";
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Detalhe operacional completo do pedido: itens, variações, SKU, endereço, telefone WhatsApp,
 * Declaração de Conteúdo para impressão, emissão de etiqueta Melhor Envio, NF-e e estorno Mercado Pago.
 */
export function OrderDetailDialog({
  orderId,
  onClose,
  onUpdated,
}: {
  orderId: string;
  onClose: () => void;
  onUpdated: (message: string) => void;
}) {
  const titleId = useId();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OrderDetailPayload | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceKey, setInvoiceKey] = useState("");
  const [invoiceUrl, setInvoiceUrl] = useState("");
  const [savingInvoice, setSavingInvoice] = useState(false);

  const [labelBusy, setLabelBusy] = useState(false);

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundBusy, setRefundBusy] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/store/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as OrderDetailPayload & { error?: string };
      if (!res.ok || !payload.order) {
        setError(payload.error || "Não foi possível carregar os detalhes do pedido.");
        return;
      }
      setData(payload);
      setInvoiceNumber(payload.order.invoice_number ?? "");
      setInvoiceKey(payload.order.invoice_key ?? "");
      setInvoiceUrl(payload.order.invoice_url ?? "");
    } catch {
      setError("Sem conexão ao carregar os detalhes do pedido.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadDetail();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadDetail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleCopyAddress = async () => {
    if (!data?.order.shipping_address) return;
    const a = data.order.shipping_address;
    const lines = [
      data.order.customer_name,
      `${a.street || ""}, ${a.number || "S/N"}${a.complement ? ` - ${a.complement}` : ""}`,
      `${a.neighborhood || ""} - ${a.city || ""}/${a.state || ""}`,
      `CEP: ${a.postalCode || ""}`,
      data.order.customer_phone ? `Tel: ${data.order.customer_phone}` : "",
      data.order.customer_document ? `${data.order.customer_document_type || "CPF"}: ${data.order.customer_document}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      setFeedback({ type: "error", text: "Não foi possível copiar para a área de transferência." });
    }
  };

  const handlePrintDeclaration = () => {
    if (!data) return;
    const { order, items, sender } = data;
    const a = order.shipping_address;
    const win = window.open("", "_blank", "noopener,noreferrer,width=820,height=920");
    if (!win) {
      setFeedback({ type: "error", text: "Libere pop-ups para imprimir o romaneio / declaração de conteúdo." });
      return;
    }
    const rowsHtml = items
      .map(
        (it, idx) =>
          `<tr><td>${idx + 1}</td><td>${escapeHtml(it.product_name)}${it.variant_label ? ` (${escapeHtml(it.variant_label)})` : ""}${it.sku ? ` · SKU ${escapeHtml(it.sku)}` : ""}</td><td style="text-align:center">${it.quantity}</td><td style="text-align:right">${escapeHtml(fmtBrl(it.total_cents))}</td></tr>`,
      )
      .join("");

    win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Romaneio e Declaração — ${escapeHtml(order.order_code)}</title>
      <style>body{font-family:Inter,Arial,sans-serif;color:#111;margin:24px;font-size:13px}h1{font-size:18px;margin:0 0 4px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0}.box{border:1px solid #ccc;padding:12px;border-radius:6px}
      table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #ccc;padding:8px;text-align:left}
      th{background:#f5f5f5}.foot{margin-top:20px;font-size:11px;color:#444;border-top:1px solid #ccc;padding-top:12px}
      @media print{button{display:none}}</style></head><body>
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div><h1>DECLARAÇÃO DE CONTEÚDO / ROMANEIO</h1><div>Pedido <strong>${escapeHtml(order.order_code)}</strong> · ${new Date(order.created_at).toLocaleDateString("pt-BR")}</div></div>
        <button onclick="window.print()">Imprimir</button>
      </div>
      <div class="grid">
        <div class="box"><strong>REMETENTE</strong><br>${escapeHtml(sender.legal_business_name)}<br>${sender.legal_document ? `Doc: ${escapeHtml(sender.legal_document)}<br>` : ""}${escapeHtml(sender.legal_address)}<br>CEP: ${escapeHtml(sender.shipping_origin_cep)}</div>
        <div class="box"><strong>DESTINATÁRIO</strong><br>${escapeHtml(order.customer_name)}<br>${order.customer_document ? `${escapeHtml(order.customer_document_type || "CPF")}: ${escapeHtml(order.customer_document)}<br>` : ""}${a ? `${escapeHtml(a.street || "")}, ${escapeHtml(a.number || "S/N")}${a.complement ? ` — ${escapeHtml(a.complement)}` : ""}<br>${escapeHtml(a.neighborhood || "")} · ${escapeHtml(a.city || "")}/${escapeHtml(a.state || "")}<br>CEP: ${escapeHtml(a.postalCode || "")}` : "Entrega digital"}<br>Tel: ${escapeHtml(order.customer_phone)}</div>
      </div>
      <table><thead><tr><th>#</th><th>Conteúdo / Produto</th><th style="text-align:center">Qtd</th><th style="text-align:right">Valor</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot><tr><td colspan="3" style="text-align:right"><strong>Total Declarado</strong></td><td style="text-align:right"><strong>${escapeHtml(fmtBrl(order.subtotal_cents))}</strong></td></tr></tfoot></table>
      <div class="foot">Declaro que não me enquadro no conceito de contribuinte previsto no art. 4º da Lei Complementar nº 87/1996 ou que a mercadoria segue acompanhada do documento fiscal aplicável, assumindo responsabilidade pelas informações prestadas.<br><br>Data: ____/____/________ &nbsp;&nbsp;&nbsp;&nbsp; Assinatura do Remetente: ____________________________________</div>
    </body></html>`);
    win.document.close();
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInvoice(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/store/orders/${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceNumber, invoiceKey, invoiceUrl }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: payload.error || "Não foi possível salvar os dados fiscais." });
        return;
      }
      setFeedback({ type: "ok", text: "Dados da Nota Fiscal salvos no pedido." });
      await loadDetail();
    } catch {
      setFeedback({ type: "error", text: "Sem conexão ao salvar NF-e." });
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleGenerateLabel = async () => {
    setLabelBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/store/orders/${encodeURIComponent(orderId)}/label`, { method: "POST" });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; trackingCode?: string; labelUrl?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: payload.error || "Não foi possível gerar a etiqueta." });
        return;
      }
      setFeedback({ type: "ok", text: `Etiqueta gerada no Melhor Envio${payload.trackingCode ? ` (rastreio ${payload.trackingCode})` : ""}.` });
      onUpdated(`Etiqueta gerada para o pedido ${data?.order.order_code ?? ""}.`);
      await loadDetail();
    } catch {
      setFeedback({ type: "error", text: "Sem conexão ao gerar etiqueta." });
    } finally {
      setLabelBusy(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (refundReason.trim().length < 5) {
      setFeedback({ type: "error", text: "Informe o motivo do estorno (mínimo 5 caracteres)." });
      return;
    }
    setRefundBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/store/orders/${encodeURIComponent(orderId)}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: refundReason.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; refundId?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: payload.error || "O estorno não pôde ser concluído." });
        return;
      }
      setRefundOpen(false);
      setRefundReason("");
      onUpdated(`Estorno integral confirmado no Mercado Pago para ${data?.order.order_code ?? ""}.`);
      await loadDetail();
    } catch {
      setFeedback({ type: "error", text: "Sem conexão ao acionar o estorno." });
    } finally {
      setRefundBusy(false);
    }
  };

  return (
    <div
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 65,
        display: "grid",
        placeItems: "center",
        padding: 16,
        background: "rgba(0, 0, 0, 0.72)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          width: "100%",
          maxWidth: 780,
          maxHeight: "calc(100dvh - 32px)",
          overflowY: "auto",
          background: "var(--surface)",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius)",
          padding: 24,
          display: "grid",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <h3 id={titleId} style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
              {data ? `Detalhes do Pedido ${data.order.order_code}` : "Carregando pedido…"}
            </h3>
            {data ? (
              <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                {orderStatusLabel(data.order.status)} · Pagamento: {paymentStatusLabel(data.order.payment_status)} ·{" "}
                {new Date(data.order.created_at).toLocaleString("pt-BR")}
              </p>
            ) : null}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {data ? (
              <button type="button" className="button button-secondary button-small" onClick={handlePrintDeclaration}>
                Imprimir Romaneio / Declaração
              </button>
            ) : null}
            <button type="button" className="button button-secondary button-small" onClick={onClose}>
              Fechar
            </button>
          </div>
        </div>

        {loading ? <p className="muted">Carregando itens, endereço e eventos…</p> : null}
        {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
        {feedback ? (
          <p className={`feedback ${feedback.type === "ok" ? "feedback-ok" : "feedback-error"}`} role={feedback.type === "ok" ? "status" : "alert"}>
            {feedback.text}
          </p>
        ) : null}

        {data ? (
          <>
            {/* Cliente & Endereço */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
              <section className="panel" style={{ padding: 14 }}>
                <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Comprador</h4>
                <p style={{ fontSize: 13, lineHeight: 1.55 }}>
                  <strong>{data.order.customer_name}</strong>
                  <br />
                  {data.order.customer_email}
                  {data.order.customer_phone ? (
                    <>
                      <br />
                      <a
                        href={`https://wa.me/55${data.order.customer_phone.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ textDecoration: "underline" }}
                      >
                        WhatsApp: {data.order.customer_phone}
                      </a>
                    </>
                  ) : null}
                  {data.order.customer_document ? (
                    <>
                      <br />
                      {data.order.customer_document_type || "CPF"}: <code>{data.order.customer_document}</code>
                    </>
                  ) : null}
                </p>
                {data.order.notes ? (
                  <p style={{ fontSize: 12, marginTop: 8, padding: 8, borderRadius: 6, background: "var(--surface-2)" }}>
                    <strong>Obs. cliente:</strong> {data.order.notes}
                  </p>
                ) : null}
              </section>

              <section className="panel" style={{ padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <h4 style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>Entrega & Expedição</h4>
                  {data.order.shipping_address ? (
                    <button type="button" className="button button-secondary button-small" onClick={() => void handleCopyAddress()}>
                      {copiedAddr ? "Copiado!" : "Copiar endereço"}
                    </button>
                  ) : null}
                </div>
                {data.order.shipping_address ? (
                  <p style={{ fontSize: 13, lineHeight: 1.55 }}>
                    {data.order.shipping_address.street}, {data.order.shipping_address.number}
                    {data.order.shipping_address.complement ? ` — ${data.order.shipping_address.complement}` : ""}
                    <br />
                    {data.order.shipping_address.neighborhood} · {data.order.shipping_address.city}/{data.order.shipping_address.state}
                    <br />
                    CEP: <strong>{data.order.shipping_address.postalCode}</strong>
                    {data.order.shipping_carrier ? (
                      <>
                        <br />
                        {data.order.shipping_carrier} ({data.order.shipping_service_name || "Frete"})
                      </>
                    ) : null}
                  </p>
                ) : (
                  <p className="muted" style={{ fontSize: 13 }}>Pedido 100% digital (sem endereço físico).</p>
                )}

                {data.order.has_physical_items && data.capabilities.canUpdate ? (
                  <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {data.order.melhor_envio_label_url ? (
                      <a
                        href={data.order.melhor_envio_label_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="button button-primary button-small"
                      >
                        Imprimir Etiqueta Melhor Envio
                      </a>
                    ) : data.capabilities.canGenerateLabel && data.order.payment_status === "approved" ? (
                      <button
                        type="button"
                        className="button button-primary button-small"
                        disabled={labelBusy}
                        onClick={() => void handleGenerateLabel()}
                      >
                        {labelBusy ? "Gerando etiqueta…" : "Comprar Etiqueta Melhor Envio"}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </section>
            </div>

            {/* Itens do Pedido */}
            <section className="panel" style={{ padding: 14 }}>
              <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Itens para Separação ({data.items.length})</h4>
              <div style={{ display: "grid", gap: 8 }}>
                {data.items.map((it) => (
                  <div
                    key={it.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      paddingBottom: 8,
                      borderBottom: "1px solid var(--line)",
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <strong>{it.quantity}x {it.product_name}</strong>
                      {it.variant_label ? <div className="muted" style={{ fontSize: 12 }}>{it.variant_label}</div> : null}
                      <div className="muted" style={{ fontSize: 12 }}>
                        {it.fulfillment_mode === "internal_digital" ? "Digital" : "Físico"}
                        {it.sku ? ` · SKU: ${it.sku}` : ""}
                      </div>
                    </div>
                    <strong>{fmtBrl(it.total_cents)}</strong>
                  </div>
                ))}
              </div>
              <div style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Subtotal</span>
                  <span>{fmtBrl(data.order.subtotal_cents)}</span>
                </div>
                {(data.order.discount_cents ?? 0) > 0 ? (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span className="muted">
                      Desconto{data.order.coupon_code ? ` (cupom ${data.order.coupon_code})` : ""}
                      {(data.order.pix_discount_cents ?? 0) > 0 ? " + PIX" : ""}
                    </span>
                    <span>−{fmtBrl(data.order.discount_cents)}</span>
                  </div>
                ) : null}
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Frete</span>
                  <span>{data.order.shipping_cents === 0 ? "Grátis" : fmtBrl(data.order.shipping_cents)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, paddingTop: 4 }}>
                  <span>Total</span>
                  <span>{fmtBrl(data.order.total_cents)}</span>
                </div>
              </div>
            </section>

            {/* Nota Fiscal (NF-e / DANFE) */}
            {data.capabilities.canUpdate ? (
              <section className="panel" style={{ padding: 14 }}>
                <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Nota Fiscal (NF-e / NFS-e)</h4>
                <form onSubmit={handleSaveInvoice} style={{ display: "grid", gap: 10 }}>
                  <div className="form-grid">
                    <label className="field">
                      <span>Número da Nota</span>
                      <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Ex.: 000124" maxLength={60} />
                    </label>
                    <label className="field">
                      <span>Chave de acesso (44 dígitos)</span>
                      <input value={invoiceKey} onChange={(e) => setInvoiceKey(e.target.value.replace(/\D/g, "").slice(0, 44))} placeholder="44 números" maxLength={44} />
                    </label>
                    <label className="field field-wide">
                      <span>Link público da DANFE / PDF (https://)</span>
                      <input value={invoiceUrl} onChange={(e) => setInvoiceUrl(e.target.value)} placeholder="https://..." inputMode="url" />
                    </label>
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button type="submit" className="button button-secondary button-small" disabled={savingInvoice}>
                      {savingInvoice ? "Salvando…" : "Salvar Nota Fiscal"}
                    </button>
                  </div>
                </form>
              </section>
            ) : null}

            {/* Estorno Real no Mercado Pago */}
            {data.capabilities.canRefund &&
            data.order.payment_provider === "mercado_pago" &&
            data.order.external_payment_id &&
            data.order.payment_status !== "refunded" &&
            (data.order.payment_status === "approved" || Boolean(data.order.refund_due_at)) ? (
              <section className="panel" style={{ padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div>
                    <h4 style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>Estorno via Mercado Pago</h4>
                    <p className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      Devolve integralmente {fmtBrl(data.order.total_cents)} na conta/fatura do comprador e devolve estoque.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button button-danger button-small"
                    onClick={() => setRefundOpen((v) => !v)}
                  >
                    {refundOpen ? "Cancelar" : "Estornar pedido"}
                  </button>
                </div>
                {refundOpen ? (
                  <form onSubmit={handleRefund} style={{ display: "grid", gap: 10, marginTop: 12 }}>
                    <label className="field">
                      <span>Motivo do estorno (registrado na auditoria)</span>
                      <input
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        placeholder="Ex.: Devolução dentro dos 7 dias (CDC art. 49)"
                        required
                      />
                    </label>
                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button type="submit" className="button button-danger button-small" disabled={refundBusy}>
                        {refundBusy ? "Processando estorno…" : "Confirmar Estorno no Mercado Pago"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </section>
            ) : null}

            {/* Timeline de eventos */}
            {data.events.length > 0 ? (
              <section className="panel" style={{ padding: 14 }}>
                <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Histórico de Eventos</h4>
                <div style={{ display: "grid", gap: 6, fontSize: 12 }}>
                  {data.events.map((ev) => (
                    <div key={ev.id} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <span>
                        <strong>{ev.description}</strong>
                        {ev.location ? ` · ${ev.location}` : ""}
                      </span>
                      <span className="muted">{new Date(ev.occurred_at).toLocaleString("pt-BR")}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
