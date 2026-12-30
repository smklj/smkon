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

export function buildOwnerNewSaleEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  customerEmail: string;
  totalCents: number;
  paymentMethod: string;
  hasPhysical: boolean;
  hasDigital: boolean;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const payLabel = PAYMENT_LABEL[input.paymentMethod] ?? input.paymentMethod;
  const adminUrl = `${input.siteUrl.replace(/\/+$/, "")}/admin/loja?aba=pedidos`;
  const kind = input.hasPhysical && input.hasDigital ? "Físico + Digital" : input.hasPhysical ? "Físico (separar e despachar)" : "Digital (liberado automaticamente)";
  const subject = `Nova venda paga ${input.orderCode} (${formatBRL(input.totalCents)}) — ${input.storeName}`;
  const text = [
    `Nova venda aprovada na ${input.storeName}!`,
    "",
    `Pedido: ${input.orderCode}`,
    `Cliente: ${input.customerName} (${input.customerEmail})`,
    `Valor: ${formatBRL(input.totalCents)} (${payLabel})`,
    `Tipo: ${kind}`,
    "",
    `Abrir painel de pedidos: ${adminUrl}`,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px;font-weight:700;font-size:17px">Nova venda confirmada!</p>` +
      `<div style="background:#F8F7F2;border:1px solid #E9E5DB;border-radius:10px;padding:14px 16px;margin:0 0 18px">` +
      `<p style="margin:0 0 6px"><strong>Pedido:</strong> ${escapeHtml(input.orderCode)}</p>` +
      `<p style="margin:0 0 6px"><strong>Cliente:</strong> ${escapeHtml(input.customerName)} (${escapeHtml(input.customerEmail)})</p>` +
      `<p style="margin:0 0 6px"><strong>Valor aprovado:</strong> ${escapeHtml(formatBRL(input.totalCents))} (${escapeHtml(payLabel)})</p>` +
      `<p style="margin:0"><strong>Tipo:</strong> ${escapeHtml(kind)}</p>` +
      `</div>` +
      `<p style="margin:0"><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Gerenciar no Painel</a></p>`,
  );

  return { subject, text, html };
}

export function buildOwnerRefundDueEmail(input: {
  storeName: string;
  orderCode: string;
  amountCents: number;
  externalPaymentId: string;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const adminUrl = `${input.siteUrl.replace(/\/+$/, "")}/admin/loja?aba=pedidos&q=${encodeURIComponent(input.orderCode)}`;
  const subject = `[ATENÇÃO] Estorno necessário — Pedido ${input.orderCode}`;
  const text = [
    `O pedido ${input.orderCode} já estava cancelado, mas o Mercado Pago confirmou um pagamento tardio (${formatBRL(input.amountCents)}, ID ${input.externalPaymentId}).`,
    "Nenhum item foi entregue e nenhuma receita foi lançada. Acesse o painel para acionar o estorno.",
    "",
    `Abrir pedido no painel: ${adminUrl}`,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px;color:#C53030;font-weight:700">Ação urgente: estorno necessário</p>` +
      `<p style="margin:0 0 14px">O pedido <strong>${escapeHtml(input.orderCode)}</strong> recebeu pagamento tardio de <strong>${escapeHtml(formatBRL(input.amountCents))}</strong> (ID MP: <code>${escapeHtml(input.externalPaymentId)}</code>) após o cancelamento. O sistema não liberou a entrega.</p>` +
      `<p style="margin:0"><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C53030;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Estornar no Painel</a></p>`,
  );

  return { subject, text, html };
}

export function buildPixReminderEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  totalCents: number;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = firstNameOf(input.customerName);
  const url = orderLink(input.siteUrl, input.orderCode);
  const subject = `Seu PIX do pedido ${input.orderCode} expira em breve — ${input.storeName}`;
  const text = [
    `Olá, ${first}.`,
    "",
    `Seu pedido ${input.orderCode} (${formatBRL(input.totalCents)}) está com o estoque reservado aguardando o pagamento do PIX.`,
    "Para garantir o seu item antes do cancelamento automático, conclua o pagamento no link abaixo:",
    url,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(first)}.</p>` +
      `<p style="margin:0 0 14px">Seu pedido <strong>${escapeHtml(input.orderCode)}</strong> (${escapeHtml(formatBRL(input.totalCents))}) ainda está reservado, mas o QR Code PIX expira em breve.</p>` +
      `<p style="margin:0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Abrir QR Code PIX</a></p>`,
  );

  return { subject, text, html };
}

export function buildAbandonedCartEmail(input: {
  storeName: string;
  customerName: string | null;
  subtotalCents: number;
  items: Array<{ name: string; quantity: number }>;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = input.customerName ? firstNameOf(input.customerName) : "olá";
  const cartUrl = `${input.siteUrl.replace(/\/+$/, "")}/loja/carrinho`;
  const subject = `Você deixou itens na sua sacola — ${input.storeName}`;
  const text = [
    `Olá${input.customerName ? `, ${first}` : ""}.`,
    "",
    `Notamos que você deixou ${input.items.length} item(ns) na sua sacola (${formatBRL(input.subtotalCents)}):`,
    ...input.items.slice(0, 5).map((i) => `- ${i.quantity}x ${i.name}`),
    "",
    `Volte quando quiser para concluir sua compra: ${cartUrl}`,
  ].join("\n");

  const itemsHtml = input.items
    .slice(0, 5)
    .map((i) => `<li style="margin:0 0 6px">${i.quantity}x <strong>${escapeHtml(i.name)}</strong></li>`)
    .join("");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá${input.customerName ? `, ${escapeHtml(first)}` : ""}.</p>` +
      `<p style="margin:0 0 12px">Os itens abaixo continuam esperando por você na sua sacola (${escapeHtml(formatBRL(input.subtotalCents))}):</p>` +
      `<ul style="padding-left:18px;margin:0 0 16px">${itemsHtml}</ul>` +
      `<p style="margin:0"><a href="${escapeHtml(cartUrl)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Voltar para minha sacola</a></p>`,
  );

  return { subject, text, html };
}

export function buildReviewInviteEmail(input: {
  storeName: string;
  orderCode: string;
  customerName: string;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const first = firstNameOf(input.customerName);
  const url = orderLink(input.siteUrl, input.orderCode);
  const subject = `O que achou do seu pedido ${input.orderCode}? — ${input.storeName}`;
  const text = [
    `Olá, ${first}.`,
    "",
    `Seu pedido ${input.orderCode} já foi entregue! Conte para outros clientes o que você achou do produto.`,
    `Leva menos de 1 minuto pela página do seu pedido: ${url}`,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(first)}.</p>` +
      `<p style="margin:0 0 16px">Esperamos que esteja aproveitando seu pedido <strong>${escapeHtml(input.orderCode)}</strong>. Sua avaliação verificada ajuda muito outros clientes a escolherem melhor.</p>` +
      `<p style="margin:0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Avaliar minha compra</a></p>`,
  );

  return { subject, text, html };
}

export function buildBackInStockEmail(input: {
  storeName: string;
  productName: string;
  productSlug: string;
  priceCents: number;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const productUrl = `${input.siteUrl.replace(/\/+$/, "")}/loja/produtos/${encodeURIComponent(input.productSlug)}`;
  const subject = `Voltou ao estoque: ${input.productName} — ${input.storeName}`;
  const text = [
    `Boa notícia! O produto "${input.productName}" (${formatBRL(input.priceCents)}) voltou ao estoque da ${input.storeName}.`,
    `Garanta o seu antes que acabe: ${productUrl}`,
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Boa notícia!</p>` +
      `<p style="margin:0 0 16px">O produto <strong>${escapeHtml(input.productName)}</strong> (${escapeHtml(formatBRL(input.priceCents))}) voltou ao estoque e já está disponível para compra.</p>` +
      `<p style="margin:0"><a href="${escapeHtml(productUrl)}" style="display:inline-block;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px">Ver produto agora</a></p>`,
  );

  return { subject, text, html };
}

export function buildCustomerOtpEmail(input: {
  storeName: string;
  code: string;
}): { subject: string; text: string; html: string } {
  const subject = `Seu código de acesso (${input.code}) — ${input.storeName}`;
  const text = [
    `Use o código abaixo para consultar todos os seus pedidos na ${input.storeName}:`,
    "",
    input.code,
    "",
    "Este código vale por 15 minutos. Se você não solicitou, ignore este e-mail.",
  ].join("\n");

  const html = wrapHtml(
    input.storeName,
    `<p style="margin:0 0 12px">Use o código abaixo para acessar o histórico completo dos seus pedidos e downloads:</p>` +
      `<div style="background:#F8F7F2;border:1px solid #DFD2B2;border-radius:10px;padding:16px;text-align:center;font-size:28px;font-weight:700;letter-spacing:0.22em;color:#26231D;margin:0 0 16px">${escapeHtml(input.code)}</div>` +
      `<p style="margin:0;color:#666158;font-size:13px">Válido por 15 minutos. Se não foi você quem solicitou, basta ignorar esta mensagem.</p>`,
  );

  return { subject, text, html };
}
