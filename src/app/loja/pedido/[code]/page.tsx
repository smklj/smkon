import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getStoreOrderAccessMetadata, getStoreOrderByCode } from "@/lib/store/repository";
import { formatMoney } from "@/lib/store/format";
import { hasValidOrderAccessCookie, orderAccessCookieName, safeHttpUrl, safeOrderCode } from "@/lib/security/store-security";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { OrderAccessGate } from "./OrderAccessGate";
import { OrderPixBox } from "./OrderPixBox";
import { OrderStatusPoller } from "./OrderStatusPoller";
import { OrderItemReview } from "./OrderItemReview";
import { canReviewOrderItem, suggestedDisplayName } from "@/lib/commerce/reviews";
import {
  IconArrowUpRight,
  IconBarcode,
  IconCheck,
  IconClock,
  IconClose,
  IconCreditCard,
  IconPackage,
  IconQrCode,
  IconShield,
  IconTruck,
  IconZap,
} from "@/components/store/StoreIcons";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ code: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { code } = await params;
  return {
    title: `Pedido #${code} | SMKON Loja Oficial`,
  };
}

function getPaymentMethodLabel(method: string): string {
  switch (method) {
    case "pix":
      return "PIX Instantâneo";
    case "credit_card":
      return "Cartão de Crédito";
    case "boleto":
      return "Boleto Bancário";
    default:
      return "Checkout Mercado Pago";
  }
}

export default async function OrderPage({ params }: Props) {
  const { code } = await params;
  if (code.toLowerCase() === "rastrear") {
    redirect("/loja/rastrear");
  }

  const cleanCode = safeOrderCode(code);
  if (!cleanCode) {
    notFound();
  }

  const meta = await getStoreOrderAccessMetadata(cleanCode);
  if (!meta) {
    notFound();
  }

  const cookieStore = await cookies();
  const tokenCookie = cookieStore.get(orderAccessCookieName(meta.order_code))?.value;
  const isAuthorized = hasValidOrderAccessCookie({
    orderCode: meta.order_code,
    accessTokenHash: meta.access_token_hash,
    customerEmail: meta.customer_email,
    cookieValue: tokenCookie,
  });

  if (!isAuthorized) {
    return <OrderAccessGate orderCode={meta.order_code} />;
  }

  const order = await getStoreOrderByCode(cleanCode);
  if (!order) {
    notFound();
  }

  const isCancelled =
    order.status === "cancelled" ||
    order.status === "refunded" ||
    order.payment_status === "cancelled" ||
    order.payment_status === "rejected" ||
    order.payment_status === "refunded";

  const isPaid =
    !isCancelled &&
    (order.payment_status === "approved" ||
      order.status === "paid" ||
      order.status === "payment_confirmed" ||
      order.status === "preparing" ||
      order.status === "shipped" ||
      order.status === "delivered" ||
      order.status === "completed");

  const isShippedOrDelivered =
    order.status === "shipped" ||
    order.status === "delivered" ||
    order.status === "completed" ||
    order.shipping_status === "posted" ||
    order.shipping_status === "in_transit" ||
    order.shipping_status === "delivered";

  const isDelivered =
    order.status === "delivered" ||
    order.status === "completed" ||
    order.shipping_status === "delivered" ||
    (isPaid && !order.has_physical_items && !order.shipping_address);

  const isPix = order.payment_method === "pix";
  const safeCheckoutUrl = safeHttpUrl(order.payment_checkout_url);
  const safePixTicketUrl = safeHttpUrl(order.pix_payment?.ticket_url || safeCheckoutUrl);
  const safeTrackingUrl = safeHttpUrl(order.tracking_url);
  const hasCheckoutUrl = Boolean(
    safeCheckoutUrl && !safeCheckoutUrl.includes(`/loja/pedido/${order.order_code}`),
  );

  const pixCopyCode =
    order.pix_payment?.qr_code ||
    `00020126580014br.gov.bcb.pix0136smkon-${order.order_code}520400005303986540${(
      order.total_amount_cents / 100
    ).toFixed(2)}5802BR5916SMKON LOJA OFICIAL6009SAO PAULO62070503***6304ABCD`;

  const isSimulationPix =
    !order.pix_payment?.qr_code ||
    pixCopyCode.includes(".sim.") ||
    order.payment_provider === "none";

  return (
    <div className="store-container" style={{ paddingTop: "2rem", paddingBottom: "4.5rem" }}>
      <CheckoutStepper currentStep={isPaid ? 4 : 3} />

      {/* Banner de Status */}
      <div
        className="store-flow-card"
        style={{
          marginBottom: "1.35rem",
          background: isCancelled
            ? "linear-gradient(135deg, #ffffff 0%, #fef2f2 100%)"
            : isPaid
              ? "linear-gradient(135deg, #ffffff 0%, #f0fdf4 100%)"
              : "linear-gradient(135deg, #ffffff 0%, #fcf8ea 100%)",
          borderColor: isCancelled
            ? "rgba(220, 38, 38, 0.3)"
            : isPaid
              ? "rgba(22, 163, 74, 0.32)"
              : "rgba(154, 110, 8, 0.32)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.95rem" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "14px",
                display: "grid",
                placeItems: "center",
                background: isCancelled
                  ? "rgba(220, 38, 38, 0.12)"
                  : isPaid
                    ? "rgba(22, 163, 74, 0.14)"
                    : "rgba(154, 110, 8, 0.12)",
                color: isCancelled ? "#b91c1c" : isPaid ? "#15803d" : "#9a6e08",
                flexShrink: 0,
              }}
            >
              {isCancelled ? <IconClose size={24} /> : isPaid ? <IconCheck size={24} /> : <IconClock size={24} />}
            </div>

            <div>
              <span
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: isCancelled ? "#b91c1c" : isPaid ? "#15803d" : "#9a6e08",
                }}
              >
                PEDIDO {order.order_code}
              </span>
              <h1 style={{ fontSize: "1.45rem", fontWeight: 800, color: "#09090b", margin: "0.15rem 0 0.2rem" }}>
                {isCancelled
                  ? "Pedido Cancelado ou Recusado"
                  : isPaid
                    ? "Pagamento Confirmado com Sucesso!"
                    : "Pedido Registrado — Aguardando Pagamento"}
              </h1>
              <p style={{ margin: 0, fontSize: "0.84rem", color: "#52525b" }}>
                Realizado em {new Date(order.created_at).toLocaleDateString("pt-BR")} às{" "}
                {new Date(order.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ·{" "}
                {order.customer_name}
              </p>
            </div>
          </div>

          <div style={{ textAlign: "right" }}>
            <span style={{ display: "block", fontSize: "0.75rem", color: "#52525b" }}>Total do Pedido</span>
            <strong style={{ fontSize: "1.5rem", color: "#09090b" }}>{formatMoney(order.total_amount_cents)}</strong>
          </div>
        </div>
      </div>

      {/* Timeline do Pedido */}
      {!isCancelled && (
        <div className="store-order-timeline">
          <div className="store-timeline-step is-done">
            <strong style={{ display: "block", marginBottom: "0.15rem" }}>1. Pedido Criado</strong>
            <span>Estoque reservado com segurança</span>
          </div>
          <div className={`store-timeline-step ${isPaid ? "is-done" : "is-current"}`}>
            <strong style={{ display: "block", marginBottom: "0.15rem" }}>2. Pagamento</strong>
            <span>{isPaid ? "Confirmado via Mercado Pago" : "Aguardando compensação"}</span>
          </div>
          <div className={`store-timeline-step ${isShippedOrDelivered || isDelivered ? "is-done" : isPaid ? "is-current" : ""}`}>
            <strong style={{ display: "block", marginBottom: "0.15rem" }}>3. Logística / Digital</strong>
            <span>
              {isPaid
                ? isShippedOrDelivered
                  ? "Despachado / Liberado"
                  : "Em preparação imediata"
                : "Inicia após confirmação"}
            </span>
          </div>
          <div className={`store-timeline-step ${isDelivered ? "is-done" : ""}`}>
            <strong style={{ display: "block", marginBottom: "0.15rem" }}>4. Conclusão</strong>
            <span>{isDelivered ? "Pedido entregue" : "Acompanhe pelo rastreio"}</span>
          </div>
        </div>
      )}

      {/* Poller automático enquanto aguarda pagamento */}
      {!isPaid && !isCancelled && (
        <OrderStatusPoller
          orderCode={order.order_code}
          initialPaymentStatus={order.payment_status}
        />
      )}

      {/* PIX pendente */}
      {!isPaid && !isCancelled && isPix && (
        <OrderPixBox
          orderCode={order.order_code}
          totalAmountCents={order.total_amount_cents}
          qrCodeCopy={pixCopyCode}
          qrCodeBase64={order.pix_payment?.qr_code_base64}
          ticketUrl={safePixTicketUrl || undefined}
          isSimulation={isSimulationPix}
        />
      )}

      {/* Cartão / Boleto pendente com URL de checkout */}
      {!isPaid && !isCancelled && !isPix && (
        <div
          className="store-flow-card"
          style={{
            marginBottom: "1.5rem",
            background: "linear-gradient(135deg, #ffffff 0%, #fcf8ea 100%)",
            borderColor: "rgba(154, 110, 8, 0.32)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: "rgba(154, 110, 8, 0.12)",
                color: "#9a6e08",
                display: "grid",
                placeItems: "center",
              }}
            >
              {order.payment_method === "boleto" ? <IconBarcode size={22} /> : <IconCreditCard size={22} />}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 800, color: "#09090b" }}>
                Concluir pagamento ({getPaymentMethodLabel(order.payment_method)})
              </h2>
              <p style={{ margin: "0.2rem 0 0", fontSize: "0.84rem", color: "#52525b" }}>
                {hasCheckoutUrl
                  ? "Se a janela do Mercado Pago não abriu ou foi fechada, retome sua cobrança abaixo."
                  : "Pedido aguardando processamento de pagamento no gateway."}
              </p>
            </div>
          </div>

          {hasCheckoutUrl && safeCheckoutUrl && (
            <a
              href={safeCheckoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="store-btn store-btn-primary"
              style={{ textDecoration: "none" }}
            >
              Pagar no Mercado Pago
              <IconArrowUpRight size={15} />
            </a>
          )}
        </div>
      )}

      {/* Entregas Digitais Liberadas */}
      {isPaid && order.digital_deliveries && order.digital_deliveries.length > 0 && (
        <div
          className="store-flow-card"
          style={{
            marginBottom: "1.5rem",
            background: "linear-gradient(135deg, #ffffff 0%, #f0fdf4 100%)",
            borderColor: "rgba(22, 163, 74, 0.3)",
          }}
        >
          <div className="store-flow-card-head">
            <h2 className="store-flow-card-title">
              <IconZap size={18} />
              Entregas Digitais Liberadas
            </h2>
            <span className="store-mode-pill is-digital">Disponível para download</span>
          </div>

          <div style={{ display: "grid", gap: "0.75rem" }}>
            {order.digital_deliveries.map((deliv) => (
              <div
                key={deliv.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "1rem",
                  flexWrap: "wrap",
                  padding: "0.95rem 1.1rem",
                  borderRadius: "12px",
                  background: "#ffffff",
                  border: "1px solid rgba(22, 163, 74, 0.2)",
                }}
              >
                <div>
                  <strong style={{ display: "block", fontSize: "0.95rem", color: "#09090b" }}>
                    {deliv.product_name}
                  </strong>
                  <span style={{ fontSize: "0.78rem", color: "#52525b" }}>
                    Downloads: {deliv.download_count} / {deliv.max_downloads}
                  </span>
                </div>
                <a
                  href={`/api/store/download/${deliv.access_token}`}
                  className="store-btn store-btn-primary"
                  style={{ textDecoration: "none", fontSize: "0.84rem" }}
                >
                  Baixar Arquivo
                  <IconArrowUpRight size={14} />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid Principal: Itens + Logística & Pagamento */}
      <div className="store-flow-grid">
        {/* Coluna esquerda: Itens & Resumo Financeiro */}
        <section className="store-flow-card">
          <div className="store-flow-card-head">
            <h2 className="store-flow-card-title">
              <IconPackage size={18} />
              Itens do Pedido ({order.items.length})
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
            {order.items.map((item) => {
              const isDigital = item.fulfillment_mode === "internal_digital";
              return (
                <div
                  key={item.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "64px minmax(0, 1fr) auto",
                    gap: "0.9rem",
                    alignItems: "center",
                    paddingBottom: "0.9rem",
                    borderBottom: "1px solid rgba(9, 9, 11, 0.07)",
                  }}
                >
                  <div
                    style={{
                      width: "64px",
                      height: "64px",
                      borderRadius: "10px",
                      background: "#f4f4f5",
                      border: "1px solid rgba(9, 9, 11, 0.08)",
                      overflow: "hidden",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {item.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.image_url} alt={item.product_name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <IconPackage size={20} />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <Link
                      href={`/loja/produtos/${item.product_slug}`}
                      style={{
                        fontSize: "0.95rem",
                        fontWeight: 700,
                        color: "#09090b",
                        textDecoration: "none",
                        display: "block",
                      }}
                    >
                      {item.product_name}
                    </Link>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
                      <span
                        className={`store-mode-pill ${isDigital ? "is-digital" : "is-physical"}`}
                        style={{ padding: "0.14rem 0.5rem", fontSize: "0.68rem" }}
                      >
                        {isDigital ? "Digital" : "Físico"}
                      </span>
                      <span style={{ fontSize: "0.8rem", color: "#52525b" }}>
                        {item.quantity}x {formatMoney(item.unit_price_cents)}
                      </span>
                    </div>
                    {item.variant_label && <p className="store-variant-label">{item.variant_label}</p>}
                    {canReviewOrderItem(order, item.fulfillment_mode) && (
                      <OrderItemReview
                        orderCode={order.order_code}
                        orderItemId={item.id}
                        productName={item.product_name}
                        suggestedName={suggestedDisplayName(order.customer_name)}
                        alreadyReviewed={item.reviewed}
                      />
                    )}
                  </div>
                  <strong style={{ color: "#09090b", fontSize: "0.98rem" }}>
                    {formatMoney(item.subtotal_cents)}
                  </strong>
                </div>
              );
            })}
          </div>

          <div
            style={{
              marginTop: "1rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.5rem",
              fontSize: "0.88rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Subtotal dos itens</span>
              <span>{formatMoney(order.items_subtotal_cents)}</span>
            </div>
            {order.discount_amount_cents > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", color: "#15803d", fontWeight: 600 }}>
                <span>Desconto aplicado</span>
                <span>-{formatMoney(order.discount_amount_cents)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", color: "#52525b" }}>
              <span>Frete e envio</span>
              <span>
                {order.shipping_amount_cents === 0 ? (
                  <strong style={{ color: "#15803d" }}>Grátis</strong>
                ) : (
                  formatMoney(order.shipping_amount_cents)
                )}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                paddingTop: "0.8rem",
                marginTop: "0.25rem",
                borderTop: "1px solid rgba(9, 9, 11, 0.1)",
              }}
            >
              <strong style={{ fontSize: "1rem", color: "#09090b" }}>Total</strong>
              <strong style={{ fontSize: "1.35rem", color: "#9a6e08" }}>
                {formatMoney(order.total_amount_cents)}
              </strong>
            </div>
          </div>
        </section>

        {/* Coluna direita: Entrega, Pagamento & Eventos */}
        <aside style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <IconTruck size={18} />
                Entrega e Rastreio
              </h2>
            </div>

            {order.shipping_address ? (
              <div style={{ fontSize: "0.86rem", color: "#3f3f46", lineHeight: 1.6 }}>
                <p style={{ margin: "0 0 0.5rem" }}>
                  <strong style={{ color: "#09090b" }}>
                    {order.shipping_address.street}, {order.shipping_address.number}
                  </strong>
                  {order.shipping_address.complement ? ` — ${order.shipping_address.complement}` : ""}
                  <br />
                  {order.shipping_address.neighborhood} · {order.shipping_address.city}/
                  {order.shipping_address.state}
                  <br />
                  CEP: {order.shipping_address.postalCode}
                </p>
                {order.shipping_carrier_name && (
                  <p style={{ margin: "0.65rem 0 0", color: "#52525b", fontSize: "0.82rem" }}>
                    Transportadora: <strong style={{ color: "#09090b" }}>{order.shipping_carrier_name}</strong>
                    {order.shipping_service_name ? ` (${order.shipping_service_name})` : ""}
                    {order.shipping_estimated_days ? ` · ${order.shipping_estimated_days} dias úteis` : ""}
                  </p>
                )}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.86rem", color: "#15803d", fontWeight: 600 }}>
                Entrega 100% digital vinculada ao e-mail {order.customer_email}.
              </p>
            )}

            {order.tracking_code && (
              <div
                style={{
                  marginTop: "0.95rem",
                  padding: "0.75rem 0.9rem",
                  borderRadius: "10px",
                  background: "#f8f8fa",
                  border: "1px solid rgba(9, 9, 11, 0.08)",
                  fontSize: "0.82rem",
                }}
              >
                Código de rastreio:{" "}
                <strong style={{ color: "#09090b" }}>{order.tracking_code}</strong>
                {safeTrackingUrl && (
                  <div style={{ marginTop: "0.35rem" }}>
                    <a
                      href={safeTrackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "#9a6e08", fontWeight: 700, textDecoration: "none" }}
                    >
                      Rastrear na transportadora ↗
                    </a>
                  </div>
                )}
              </div>
            )}

            {order.shipment_events && order.shipment_events.length > 0 && (
              <div style={{ marginTop: "1rem", paddingTop: "0.9rem", borderTop: "1px solid rgba(9, 9, 11, 0.08)" }}>
                <strong style={{ display: "block", fontSize: "0.78rem", color: "#52525b", textTransform: "uppercase", marginBottom: "0.6rem" }}>
                  Movimentações
                </strong>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  {order.shipment_events.map((ev) => (
                    <div key={ev.id} style={{ fontSize: "0.8rem", color: "#3f3f46" }}>
                      <strong style={{ color: "#09090b" }}>{ev.description}</strong>
                      <div style={{ fontSize: "0.74rem", color: "#71717a" }}>
                        {new Date(ev.occurred_at).toLocaleDateString("pt-BR")} às{" "}
                        {new Date(ev.occurred_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        {ev.location ? ` · ${ev.location}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                {isPix ? <IconQrCode size={18} /> : order.payment_method === "boleto" ? <IconBarcode size={18} /> : <IconCreditCard size={18} />}
                Dados do Pagamento
              </h2>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", fontSize: "0.85rem", color: "#3f3f46" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Método</span>
                <strong style={{ color: "#09090b" }}>{getPaymentMethodLabel(order.payment_method)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Status</span>
                <strong style={{ color: isCancelled ? "#b91c1c" : isPaid ? "#15803d" : "#9a6e08" }}>
                  {isCancelled ? "Cancelado / Recusado" : isPaid ? "Aprovado" : "Aguardando"}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Comprovante</span>
                <span>{order.customer_email}</span>
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.55rem", marginTop: "1.1rem" }}>
              <Link
                href="/loja/rastrear"
                className="store-btn store-btn-secondary"
                style={{ justifyContent: "center", textDecoration: "none", fontSize: "0.84rem" }}
              >
                <IconShield size={14} /> Consultar em Meus Pedidos
              </Link>
              <Link
                href="/loja"
                style={{
                  textAlign: "center",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  color: "#52525b",
                  textDecoration: "none",
                  paddingTop: "0.25rem",
                }}
              >
                Voltar à Vitrine SMKON
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
