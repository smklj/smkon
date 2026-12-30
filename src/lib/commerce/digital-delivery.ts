// L4 — entrega automática do produto digital.
// Regras puras: quando o link vale, de onde vem o arquivo e o texto do e-mail.
// O link só existe depois do pagamento aprovado (RPC store_confirm_payment) e tem validade e
// limite de usos. O token cru nunca fica no banco: só o hash (sha256).

export const DIGITAL_DELIVERY_VALIDITY_DAYS = 30;
export const DIGITAL_DELIVERY_MAX_DOWNLOADS = 10;
/** URL assinada do Storage: curta, porque o acesso já foi contado. */
export const DIGITAL_SIGNED_URL_TTL_SECONDS = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

export type DeliveryRecord = {
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  download_count: number;
  max_downloads: number;
};

export type DeliveryOrderState = {
  status: string | null;
  payment_status: string | null;
};

export type DownloadDenial = {
  ok: false;
  code: "payment_required" | "revoked" | "expired" | "limit_reached" | "refunded";
  status: number;
  message: string;
};

export type DownloadDecision = { ok: true; remaining: number; expiresAt: string } | DownloadDenial;

/** Prazo calculado na aprovação do pagamento. */
export function deliveryExpiresAt(approvedAt: Date, validityDays = DIGITAL_DELIVERY_VALIDITY_DAYS): string {
  return new Date(approvedAt.getTime() + validityDays * DAY_MS).toISOString();
}

/** Validade efetiva: a gravada, ou criação + prazo padrão (entrega antiga sem expires_at não vale para sempre). */
export function effectiveExpiry(delivery: Pick<DeliveryRecord, "created_at" | "expires_at">): string {
  if (delivery.expires_at) return new Date(delivery.expires_at).toISOString();
  const created = new Date(delivery.created_at);
  const base = Number.isNaN(created.getTime()) ? new Date(0) : created;
  return deliveryExpiresAt(base);
}

/**
 * Pedido cancelado/reembolsado no painel (muda só `status`) também encerra a entrega.
 * Exceção: a RPC grava `status = 'cancelled'` quando o pagamento é recusado; o cliente ainda pode
 * pagar o mesmo pedido (outro cartão no Checkout Pro), então recusa não é encerramento (revisão L5).
 */
export function isOrderClosed(order: DeliveryOrderState): boolean {
  if (order.status === "cancelled" && order.payment_status === "rejected") return false;
  return (
    order.status === "cancelled" ||
    order.status === "refunded" ||
    order.payment_status === "refunded" ||
    order.payment_status === "cancelled"
  );
}

export function isOrderPaid(order: DeliveryOrderState): boolean {
  if (isOrderClosed(order)) return false;
  if (order.payment_status === "refunded" || order.payment_status === "cancelled" || order.payment_status === "rejected") {
    return false;
  }
  return order.payment_status === "approved";
}

export function evaluateDownloadAccess(
  delivery: DeliveryRecord,
  order: DeliveryOrderState,
  now: Date = new Date(),
): DownloadDecision {
  if (isOrderClosed(order)) {
    return { ok: false, code: "refunded", status: 403, message: "Este pedido foi cancelado ou reembolsado; o acesso foi encerrado." };
  }
  if (!isOrderPaid(order)) {
    return { ok: false, code: "payment_required", status: 403, message: "O download libera assim que o pagamento for confirmado." };
  }
  if (delivery.revoked_at) {
    return { ok: false, code: "revoked", status: 403, message: "Este acesso foi revogado. Fale com o atendimento." };
  }
  const expiresAt = effectiveExpiry(delivery);
  if (new Date(expiresAt).getTime() <= now.getTime()) {
    return {
      ok: false,
      code: "expired",
      status: 410,
      message: "O prazo deste link acabou. Fale com o atendimento informando o número do pedido.",
    };
  }
  const max = Math.max(1, Number(delivery.max_downloads) || DIGITAL_DELIVERY_MAX_DOWNLOADS);
  const used = Math.max(0, Number(delivery.download_count) || 0);
  if (used >= max) {
    return {
      ok: false,
      code: "limit_reached",
      status: 429,
      message: `Você já usou os ${max} acessos deste link. Fale com o atendimento se precisar de outro.`,
    };
  }
  return { ok: true, remaining: max - used - 1, expiresAt };
}

export type DigitalProductSource = {
  digital_delivery_type?: string | null;
  digital_asset_path?: string | null;
  digital_external_url?: string | null;
  digital_instructions?: string | null;
};

export type ResolvedDigitalSource =
  | { kind: "file"; path: string }
  | { kind: "link"; url: string }
  | { kind: "instructions"; text: string }
  | { kind: "missing" };

/** Caminho no bucket privado `digital-products`: sem `..`, sem barra inicial, só caracteres seguros. */
export function safeAssetPath(path: string | null | undefined): string | null {
  const p = String(path ?? "").trim();
  if (!p || p.length > 500 || p.startsWith("/") || p.includes("..") || p.includes("\\")) return null;
  return /^[A-Za-z0-9._\-/ ]+$/.test(p) ? p : null;
}

function safeHttpsUrl(url: string | null | undefined): string | null {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * De onde sai o produto: arquivo no Storage tem prioridade sobre link externo;
 * sem nenhum dos dois, as instruções do produto (ex.: acesso a curso). Nada disso = "missing",
 * e a tela diz que o material está sendo preparado em vez de mostrar um botão que não baixa nada.
 */
export function resolveDigitalSource(
  product: DigitalProductSource | null | undefined,
  organizationId?: string | null,
): ResolvedDigitalSource {
  if (!product) return { kind: "missing" };
  const path = safeAssetPath(product.digital_asset_path);
  // O arquivo tem de estar no diretório da organização dona do produto (bucket por organização).
  // Sem organização conhecida (organizationId === "") o arquivo não sai.
  if (path && (organizationId === undefined || (organizationId !== "" && organizationId !== null && path.startsWith(`${organizationId}/`)))) {
    return { kind: "file", path };
  }
  const url = safeHttpsUrl(product.digital_external_url);
  if (url) return { kind: "link", url };
  const text = String(product.digital_instructions ?? "").trim();
  if (text) return { kind: "instructions", text: text.slice(0, 4000) };
  return { kind: "missing" };
}

export function formatDeliveryDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
}

export type DeliveryEmailInput = {
  orderCode: string;
  customerName: string;
  siteUrl: string;
  items: Array<{ productName: string; token: string }>;
  expiresAt: string;
  maxDownloads: number;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function downloadUrl(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/api/store/download/${encodeURIComponent(token)}`;
}

/** E-mail transacional da entrega. Texto direto: o que comprou, onde baixar, até quando. */
export function buildDeliveryEmail(input: DeliveryEmailInput): { subject: string; text: string; html: string } {
  const firstName = input.customerName.trim().split(/\s+/)[0] || "cliente";
  const until = formatDeliveryDate(input.expiresAt);
  const orderUrl = `${input.siteUrl.replace(/\/+$/, "")}/loja/pedido/${encodeURIComponent(input.orderCode)}`;
  const subject = `Pedido ${input.orderCode}: seu download está liberado`;

  const lines = input.items.map((i) => `- ${i.productName}: ${downloadUrl(input.siteUrl, i.token)}`);
  const text = [
    `Olá, ${firstName}.`,
    "",
    `O pagamento do pedido ${input.orderCode} foi confirmado. Seus arquivos:`,
    ...lines,
    "",
    `Cada link vale até ${until} e pode ser aberto ${input.maxDownloads} vezes.`,
    `Você também encontra os downloads na página do pedido: ${orderUrl}`,
    "",
    "Não compartilhe estes links: eles são pessoais.",
  ].join("\n");

  const itemsHtml = input.items
    .map(
      (i) =>
        `<li style="margin:0 0 12px"><strong>${escapeHtml(i.productName)}</strong><br>` +
        `<a href="${escapeHtml(downloadUrl(input.siteUrl, i.token))}" style="display:inline-block;margin-top:6px;background:#80611F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:9px 16px;border-radius:999px;font-size:13px">Baixar arquivo</a></li>`,
    )
    .join("");
  const html =
    `<div style="font-family:Inter,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#26231D;max-width:560px;margin:0 auto;padding:24px;background:#FFFFFF;border:1px solid #E9E5DB;border-radius:12px">` +
    `<div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#80611F;font-weight:700;margin-bottom:16px">SMKON · ENTREGA DIGITAL</div>` +
    `<p style="margin:0 0 12px">Olá, ${escapeHtml(firstName)}.</p>` +
    `<p style="margin:0 0 14px">O pagamento do pedido <strong>${escapeHtml(input.orderCode)}</strong> foi confirmado. Seus arquivos estão prontos:</p>` +
    `<ul style="padding-left:18px;margin:0 0 16px">${itemsHtml}</ul>` +
    `<p style="margin:0 0 10px">Cada link vale até <strong>${escapeHtml(until)}</strong> e pode ser aberto ${input.maxDownloads} vezes.</p>` +
    `<p style="margin:0 0 18px">Os downloads também ficam na <a href="${escapeHtml(orderUrl)}" style="color:#80611F;font-weight:600">página do pedido</a>.</p>` +
    `<hr style="border:0;border-top:1px solid #E9E5DB;margin:18px 0 12px" />` +
    `<p style="color:#666158;font-size:12px;margin:0">Não compartilhe estes links: eles são pessoais.</p>` +
    `</div>`;

  return { subject, text, html };
}
