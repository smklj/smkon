import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PRIVATE_PAGE_ROBOTS } from "@/lib/store/seo-metadata";
import { getStoreOrderAccessMetadata, getStoreOrderByCode } from "@/lib/store/repository";
import { formatMoney } from "@/lib/store/format";
import { hasValidOrderAccessCookie, orderAccessCookieName, safeHttpUrl, safeOrderCode } from "@/lib/security/store-security";
import { CheckoutStepper } from "@/components/store/CheckoutStepper";
import { OrderAccessGate } from "./OrderAccessGate";
import { OrderPixBox } from "./OrderPixBox";
import { OrderStatusPoller } from "./OrderStatusPoller";
import { OrderItemReview } from "./OrderItemReview";
import { OrderDigitalDeliveries } from "./OrderDigitalDeliveries";
import { OrderReturnRequest } from "./OrderReturnRequest";
import { getStoreEmailStatus } from "@/lib/store/email";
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
} from "@/components/store/StoreIcons";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ code: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { code } = await params;
  return {
    title: `Pedido #${code}`,
    robots: PRIVATE_PAGE_ROBOTS,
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

  // Sem QR real do Mercado Pago não existe "copia e cola": nada de código ilustrativo (L4).
  const isUnpayableOrder = order.payment_provider === "none";
  const pixCopyCode = isUnpayableOrder ? null : order.pix_payment?.qr_code || null;
  const emailReady = getStoreEmailStatus().configured;

  const statusTone = isCancelled ? "is-cancelled" : isPaid ? "is-paid" : "is-pending";

  return (
    <div className="order-page">
      <CheckoutStepper currentStep={isPaid ? 4 : 3} />

      {/* Banner de Status */}
      <div
        className={`store-flow-card order-status-banner ${
          isCancelled ? "is-status-cancelled" : isPaid ? "is-status-paid" : "is-status-pending"
        }`}
      >
        <div className="order-status-row">
          <div className="order-status-lead">
            <div className={`order-badge-icon ${statusTone}`} aria-hidden="true">
              {isCancelled ? <IconClose size={22} /> : isPaid ? <IconCheck size={22} /> : <IconClock size={22} />}
            </div>

            <div>
              <span className={`order-status-code ${statusTone}`}>
                PEDIDO {order.order_code}
              </span>
              <h1 className="order-status-title">
                {isCancelled
                  ? "Pedido Cancelado ou Recusado"
                  : isPaid
                    ? "Pagamento Confirmado com Sucesso!"
                    : "Pedido Registrado — Aguardando Pagamento"}
              </h1>
              <p className="order-status-meta">
                Realizado em {new Date(order.created_at).toLocaleDateString("pt-BR")} às{" "}
                {new Date(order.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ·{" "}
                {order.customer_name}
              </p>
            </div>
          </div>

          <div className="order-status-total">
            <span>Total do Pedido</span>
            <strong>{formatMoney(order.total_amount_cents)}</strong>
          </div>
        </div>
      </div>

      {/* Timeline do Pedido */}
      {!isCancelled && (
        <div className="store-order-timeline">
          <div className="store-timeline-step is-done">
            <strong>1. Pedido Criado</strong>
            <span>Estoque reservado com segurança</span>
          </div>
          <div className={`store-timeline-step ${isPaid ? "is-done" : "is-current"}`}>
            <strong>2. Pagamento</strong>
            <span>{isPaid ? "Confirmado via Mercado Pago" : "Aguardando compensação"}</span>
          </div>
          <div className={`store-timeline-step ${isShippedOrDelivered || isDelivered ? "is-done" : isPaid ? "is-current" : ""}`}>
            <strong>3. Logística / Digital</strong>
            <span>
              {isPaid
                ? isShippedOrDelivered
                  ? "Despachado / Liberado"
                  : "Em preparação imediata"
                : "Inicia após confirmação"}
            </span>
          </div>
          <div className={`store-timeline-step ${isDelivered ? "is-done" : ""}`}>
            <strong>4. Conclusão</strong>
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

      {/* Pedido criado antes do L4 sem meio de pagamento configurado: não há cobrança real. */}
      {!isPaid && !isCancelled && isUnpayableOrder && (
        <div className="store-flow-card order-unpayable" role="note">
          <h2>Este pedido não tem cobrança ativa</h2>
          <p>
            Ele foi registrado enquanto o pagamento da loja ainda não estava configurado, então nenhum Pix ou boleto
            foi gerado. Nada foi cobrado. Fale com o atendimento informando o número {order.order_code}.
          </p>
        </div>
      )}

      {/* PIX pendente */}
      {!isPaid && !isCancelled && isPix && pixCopyCode && (
        <OrderPixBox
          orderCode={order.order_code}
          totalAmountCents={order.total_amount_cents}
          qrCodeCopy={pixCopyCode}
          qrCodeBase64={order.pix_payment?.qr_code_base64}
          ticketUrl={safePixTicketUrl || undefined}
          expiresAt={order.pix_payment?.expires_at}
        />
      )}

      {/* Cartão / Boleto pendente com URL de checkout */}
      {!isPaid && !isCancelled && !isPix && !isUnpayableOrder && (
        <div className="store-flow-card is-status-pending order-resume-pay">
          <div className="order-resume-pay-lead">
            <div className="order-badge-icon is-pending" aria-hidden="true">
              {order.payment_method === "boleto" ? <IconBarcode size={20} /> : <IconCreditCard size={20} />}
            </div>
            <div>
              <h2 className="order-resume-pay-title">
                Concluir pagamento ({getPaymentMethodLabel(order.payment_method)})
              </h2>
              <p className="order-status-meta">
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
            >
              <span>Pagar no Mercado Pago</span>
              <IconArrowUpRight size={15} />
            </a>
          )}
        </div>
      )}

      {/* Entregas digitais (L4) */}
      {isPaid && (
        <OrderDigitalDeliveries
          deliveries={order.digital_deliveries ?? []}
          hasDigitalItems={Boolean(order.has_digital_items)}
          emailReady={emailReady}
        />
      )}

      {/* Nota Fiscal (NF-e / DANFE) quando anexada */}
      {isPaid && (order.invoice_url || order.invoice_key) && (
        <section className="store-flow-card order-invoice-card">
          <div className="order-rma-head">
            <div>
              <h2 className="store-flow-card-title">Nota Fiscal {order.invoice_number ? `nº ${order.invoice_number}` : ""}</h2>
              {order.invoice_key && (
                <p className="order-status-meta">
                  Chave de acesso: <code>{order.invoice_key}</code>
                </p>
              )}
            </div>
            {order.invoice_url && safeHttpUrl(order.invoice_url) && (
              <a
                href={safeHttpUrl(order.invoice_url)!}
                target="_blank"
                rel="noopener noreferrer"
                className="store-btn store-btn-primary store-btn-sm"
              >
                <span>Baixar DANFE / NF-e</span>
                <IconArrowUpRight size={14} />
              </a>
            )}
          </div>
        </section>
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

          <div className="order-items-list">
            {order.items.map((item) => {
              const isDigital = item.fulfillment_mode === "internal_digital";
              return (
                <div key={item.id} className="order-item-row">
                  <div className="order-item-thumb">
                    {item.image_url ? (
                      <Image src={item.image_url} alt={item.product_name} width={64} height={64} className="order-item-img" />
                    ) : (
                      <IconPackage size={20} />
                    )}
                  </div>
                  <div className="order-item-body">
                    <Link href={`/loja/produtos/${item.product_slug}`} className="order-item-name">
                      {item.product_name}
                    </Link>
                    <div className="order-item-meta-row">
                      <span className={`store-mode-pill ${isDigital ? "is-digital" : "is-physical"}`}>
                        {isDigital ? "Digital" : "Físico"}
                      </span>
                      <span className="order-item-qty">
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
                  <strong className="order-item-subtotal">
                    {formatMoney(item.subtotal_cents)}
                  </strong>
                </div>
              );
            })}
          </div>

          <div className="order-totals">
            <div className="order-total-row">
              <span>Subtotal dos itens</span>
              <span>{formatMoney(order.items_subtotal_cents)}</span>
            </div>
            {order.discount_amount_cents > 0 && (
              <div className="order-total-row is-discount">
                <span>Desconto aplicado</span>
                <span>−{formatMoney(order.discount_amount_cents)}</span>
              </div>
            )}
            <div className="order-total-row">
              <span>Frete e envio</span>
              <span>
                {order.shipping_amount_cents === 0 ? (
                  <strong className="order-free-label">Grátis</strong>
                ) : (
                  formatMoney(order.shipping_amount_cents)
                )}
              </span>
            </div>
            <div className="order-total-final">
              <strong>Total</strong>
              <strong>{formatMoney(order.total_amount_cents)}</strong>
            </div>
          </div>
        </section>

        {/* Coluna direita: Entrega, Pagamento & Eventos */}
        <aside className="order-aside">
          <section className="store-flow-card">
            <div className="store-flow-card-head">
              <h2 className="store-flow-card-title">
                <IconTruck size={18} />
                Entrega e Rastreio
              </h2>
            </div>

            {order.shipping_address ? (
              <div className="order-address">
                <p>
                  <strong>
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
                  <p className="order-carrier">
                    Transportadora: <strong>{order.shipping_carrier_name}</strong>
                    {order.shipping_service_name ? ` (${order.shipping_service_name})` : ""}
                    {order.shipping_estimated_days ? ` · ${order.shipping_estimated_days} dias úteis` : ""}
                  </p>
                )}
              </div>
            ) : (
              <p className="order-digital-badge">
                Entrega 100% digital vinculada ao e-mail {order.customer_email}.
              </p>
            )}

            {order.tracking_code && (
              <div className="order-tracking-box">
                <span>Código de rastreio: </span>
                <strong>{order.tracking_code}</strong>
                {safeTrackingUrl && (
                  <div className="order-tracking-link-wrap">
                    <a
                      href={safeTrackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="order-tracking-link"
                    >
                      <span>Rastrear na transportadora</span>
                      <IconArrowUpRight size={13} />
                    </a>
                  </div>
                )}
              </div>
            )}

            {order.shipment_events && order.shipment_events.length > 0 && (
              <div className="order-events">
                <strong className="order-events-title">Movimentações</strong>
                <div className="order-events-list">
                  {order.shipment_events.map((ev) => (
                    <div key={ev.id} className="order-event-row">
                      <strong>{ev.description}</strong>
                      <span>
                        {new Date(ev.occurred_at).toLocaleDateString("pt-BR")} às{" "}
                        {new Date(ev.occurred_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        {ev.location ? ` · ${ev.location}` : ""}
                      </span>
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

            <div className="order-pay-rows">
              <div className="order-pay-row">
                <span>Método</span>
                <strong>{getPaymentMethodLabel(order.payment_method)}</strong>
              </div>
              <div className="order-pay-row">
                <span>Status</span>
                <strong className={`order-pay-status ${statusTone}`}>
                  {isCancelled ? "Cancelado / Recusado" : isPaid ? "Aprovado" : "Aguardando"}
                </strong>
              </div>
              <div className="order-pay-row">
                <span>Comprovante</span>
                <span>{order.customer_email}</span>
              </div>
            </div>

            <div className="order-pay-actions">
              <Link href="/loja/rastrear" className="store-btn store-btn-secondary store-btn-block">
                <IconShield size={14} />
                <span>Consultar em Meus Pedidos</span>
              </Link>
              <Link href="/" className="order-back-link">
                Voltar à Vitrine SMKON
              </Link>
            </div>
          </section>
        </aside>
      </div>

      {/* Solicitação de Troca / Devolução (RMA — CDC 7 dias / garantia) */}
      {isPaid && !isCancelled && <OrderReturnRequest orderCode={order.order_code} />}
    </div>
  );
}
