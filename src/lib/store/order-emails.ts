// E-mails transacionais da loja: pedido criado, pagamento aprovado (físico) e pedido enviado (rastreio).
// Módulo puro para templates; o envio usa sendStoreEmail (Resend) sem jamais derrubar o fluxo principal.
import { formatBRL } from "../commerce/pricing.ts";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "cliente";
}

function orderLink(siteUrl: string, orderCode: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/loja/pedido/${encodeURIComponent(orderCode)}`;
}

function wrapHtml(storeName: string, bodyHtml: string): string {
  return (
    `<div style="font-family:Inter,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#26231D;max-width:560px;margin:0 auto;padding:24px;background:#FFFFFF;border:1px solid #E9E5DB;border-radius:12px">` +
    `<div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#80611F;font-weight:700;margin-bottom:16px">${escapeHtml(storeName)}</div>` +
    bodyHtml +
    `<hr style="border:0;border-top:1px solid #E9E5DB;margin:24px 0 14px" />` +
    `<p style="color:#666158;font-size:12px;margin:0">Este é um e-mail automático da ${escapeHtml(storeName)}. Em caso de dúvida, acesse a Central de Suporte na loja informando o código do seu pedido.</p>` +
    `</div>`
  );
}

const PAYMENT_LABEL: Record<string, string> = {
  pix: "PIX",
  credit_card: "Cartão de crédito",
  boleto: "Boleto bancário",
  checkout_pro: "Mercado Pago",
};

export function buildOrderCreatedEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  totalCents: number;
  paymentMethod: string;
  items: Array<{ name: string; quantity: number; subtotalCents: number }>;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = firstNameOf(input.customerName);
  const url = orderLink(input.siteUrl, input.orderCode);
  const payLabel = PAYMENT_LABEL[input.paymentMethod] ?? "Mercado Pago";
  const subject = `Pedido ${input.orderCode} recebido — ${input.storeName}`;

  const itemTextLines = input.items.map(
    (i) => `- ${i.quantity}x ${i.name} (${formatBRL(i.subtotalCents)})`,
  );
  const text = [
    `Olá, ${first}.`,
    "",
    `Recebemos o seu pedido ${input.orderCode} na ${input.storeName}.`,
    "",
    "Itens:",
    ...itemTextLines,
    "",
    `Total: ${formatBRL(input.totalCents)}`,
    `Forma de pagamento: ${payLabel}`,
    "",
    `Acompanhe o pagamento e o status do pedido em: ${url}`,
  ].join("\n");

  const itemsHtml = input.items
    .map(
      (i) =>
        `<li style="margin:0 0 6px">${i.quantity}x <strong>${escapeHtml(i.name)}</strong> — ${escapeHtml(formatBRL(i.subtotalCents))}</li>`,
    )
    .join("");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(first)}.</p>` +
      `<p style="margin:0 0 14px">Recebemos o seu pedido <strong>${escapeHtml(input.orderCode)}</strong>. Assim que o pagamento for confirmado, avançaremos com a liberação ou preparo do envio.</p>` +
      `<ul style="padding-left:18px;margin:0 0 14px">${itemsHtml}</ul>` +
      `<p style="margin:0 0 18px"><strong>Total:</strong> ${escapeHtml(formatBRL(input.totalCents))}<br /><strong>Pagamento:</strong> ${escapeHtml(payLabel)}</p>` +
      `<p style="margin:0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Acompanhar pedido</a></p>`,
  );

  return { subject, text, html };
}

export function buildPaymentApprovedEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  totalCents: number;
  hasPhysical: boolean;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = firstNameOf(input.customerName);
  const url = orderLink(input.siteUrl, input.orderCode);
  const subject = `Pagamento confirmado — Pedido ${input.orderCode}`;

  const nextStep = input.hasPhysical
    ? "Seu pedido entrou em preparação. Assim que for despachado, enviaremos o código de rastreio por e-mail."
    : "Seu pedido foi confirmado e você já pode acompanhar os detalhes pela página do pedido.";

  const text = [
    `Olá, ${first}.`,
    "",
    `O pagamento do pedido ${input.orderCode} (${formatBRL(input.totalCents)}) foi aprovado.`,
    nextStep,
    "",
    `Página do pedido: ${url}`,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(first)}.</p>` +
      `<p style="margin:0 0 12px">O pagamento do seu pedido <strong>${escapeHtml(input.orderCode)}</strong> (${escapeHtml(formatBRL(input.totalCents))}) foi aprovado com sucesso.</p>` +
      `<p style="margin:0 0 18px">${escapeHtml(nextStep)}</p>` +
      `<p style="margin:0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Ver detalhes do pedido</a></p>`,
  );

  return { subject, text, html };
}

export function buildOrderShippedEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = firstNameOf(input.customerName);
  const url = orderLink(input.siteUrl, input.orderCode);
  const subject = `Pedido ${input.orderCode} enviado — acompanhe sua entrega`;

  const trackingLines: string[] = [];
  if (input.trackingCode) trackingLines.push(`Código de rastreio: ${input.trackingCode}`);
  if (input.trackingUrl) trackingLines.push(`Rastrear na transportadora: ${input.trackingUrl}`);

  const text = [
    `Olá, ${first}.`,
    "",
    `Seu pedido ${input.orderCode} foi despachado.`,
    ...trackingLines,
    "",
    `Acompanhe também pela página do pedido: ${url}`,
  ].join("\n");

  const trackingHtml = input.trackingCode
    ? `<div style="background:#F8F7F2;border:1px solid #E9E5DB;border-radius:10px;padding:12px 14px;margin:0 0 16px">` +
      `<div style="font-size:12px;color:#666158">Código de rastreio</div>` +
      `<div style="font-size:16px;font-weight:700;color:#26231D;margin-top:2px">${escapeHtml(input.trackingCode)}</div>` +
      (input.trackingUrl
        ? `<div style="margin-top:8px"><a href="${escapeHtml(input.trackingUrl)}" style="color:#80611F;font-weight:600">Rastrear na transportadora →</a></div>`
        : "") +
      `</div>`
    : "";

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(first)}.</p>` +
      `<p style="margin:0 0 14px">Boas notícias! O seu pedido <strong>${escapeHtml(input.orderCode)}</strong> foi despachado.</p>` +
      trackingHtml +
      `<p style="margin:0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Acompanhar pedido</a></p>`,
  );

  return { subject, text, html };
}
