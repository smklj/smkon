/**
 * L7 — recuperação de carrinho abandonado (regras puras, sem rede e sem banco).
 *
 * Quem entra: só quem marcou, no checkout, que quer um lembrete por e-mail (opt-in explícito,
 * desmarcado por padrão). Quantos: no máximo 2 lembretes por sacola — 1 h e 24 h depois da última
 * mudança —, nunca de madrugada (22 h às 8 h de Brasília), e nunca depois de 7 dias parada.
 * Quando para: pedido feito com o mesmo e-mail, pedido para sair, sacola restaurada pelo link,
 * sacola esvaziada ou nada mais disponível no catálogo.
 *
 * Testado em tests/unit/store-cart-recovery.test.ts.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { StoreProduct } from "../store/types";
import { buildCartLine } from "./cart-lines.ts";
import { MAX_CART_LINES } from "./cart.ts";

export const CART_RECOVERY_MAX_REMINDERS = 2;
/** Atrasos de cada lembrete contados da última mudança na sacola. */
export const CART_RECOVERY_SCHEDULE_MS = [60 * 60 * 1000, 24 * 60 * 60 * 1000] as const;
/** Sacola parada há mais que isso não recebe mais nada. */
export const CART_RECOVERY_ACTIVE_MS = 7 * 24 * 60 * 60 * 1000;
/** Registros encerrados (e ativos sem mudança) são apagados depois disso. */
export const CART_RECOVERY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** Brasília (sem horário de verão desde 2019). */
const BRT_OFFSET_MS = -3 * 60 * 60 * 1000;
const QUIET_START_HOUR = 22;
const QUIET_END_HOUR = 8;

export type CartRecoveryStatus = "active" | "recovered" | "converted" | "opted_out" | "expired" | "empty";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CLIENT_TOKEN_RE = /^[a-f0-9]{48}$/;

export type RecoveryLine = { productId: string; variantId: string | null; quantity: number };

// ---------------------------------------------------------------------------------------------
// Entrada do navegador

export function normalizeRecoveryEmail(raw: unknown): string | null {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (email.length < 5 || email.length > 200 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function isClientToken(raw: unknown): raw is string {
  return typeof raw === "string" && CLIENT_TOKEN_RE.test(raw);
}

/** Linhas da sacola vindas do navegador: só ids reais (uuid), quantidade de 1 a 99, sem repetir linha. */
export function parseRecoveryLines(raw: unknown): RecoveryLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CART_LINES) return null;
  const seen = new Set<string>();
  const lines: RecoveryLine[] = [];
  for (const entry of raw) {
    const e = (entry ?? {}) as { productId?: unknown; variantId?: unknown; quantity?: unknown };
    const productId = String(e.productId ?? "");
    const variantId = e.variantId === null || e.variantId === undefined || e.variantId === "" ? null : String(e.variantId);
    const quantity = Math.floor(Number(e.quantity));
    if (!UUID_RE.test(productId) || (variantId !== null && !UUID_RE.test(variantId))) return null;
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) return null;
    const key = `${productId}::${variantId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ productId, variantId, quantity });
  }
  return lines;
}

/**
 * Só o primeiro nome, só letras (com acento), apóstrofo e hífen, até 40 caracteres. O nome vem de
 * fora e entra no e-mail da loja: nada de link, número ou texto livre (achado da revisão do L7).
 */
export function safeFirstName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const first = raw.trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}'-]{0,39}$/u.test(first) ? first : null;
}

export type RecoveryRegistration = {
  email: string;
  name: string | null;
  lines: RecoveryLine[];
  /** Token do aparelho, quando ele já tinha registrado esta sacola. */
  clientToken: string | null;
};

export type RegistrationError = "consent_required" | "invalid_email" | "invalid_items";

/** Sem `consent: true` nada é guardado: o checkbox do checkout é a base legal (consentimento). */
export function parseRecoveryRegistration(body: unknown): { ok: true; value: RecoveryRegistration } | { ok: false; error: RegistrationError } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.consent !== true) return { ok: false, error: "consent_required" };
  const email = normalizeRecoveryEmail(b.email);
  if (!email) return { ok: false, error: "invalid_email" };
  const lines = parseRecoveryLines(b.items);
  if (!lines) return { ok: false, error: "invalid_items" };
  return {
    ok: true,
    value: { email, name: safeFirstName(b.name), lines, clientToken: isClientToken(b.token) ? b.token : null },
  };
}

// ---------------------------------------------------------------------------------------------
// Catálogo de agora

export type AvailableRecoveryLine = RecoveryLine & {
  product: StoreProduct;
  name: string;
  variantLabel: string | null;
  priceCents: number;
  imageUrl: string;
  slug: string;
};

/**
 * Refaz as linhas com o catálogo de agora (preço, estoque, publicação, variação ativa). O que
 * saiu da loja, esgotou ou virou afiliado fica de fora; a quantidade respeita o estoque. Só uma
 * organização por sacola: a do primeiro item disponível.
 */
export function availableRecoveryLines(lines: RecoveryLine[], products: StoreProduct[]): AvailableRecoveryLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: AvailableRecoveryLine[] = [];
  let org: string | null = null;
  for (const line of lines) {
    const product = byId.get(line.productId);
    if (!product) continue;
    if (org && product.organization_id !== org) continue;
    const variant = line.variantId ? (product.variants ?? []).find((v) => v.id === line.variantId) ?? null : null;
    if (line.variantId && !variant) continue;
    const built = buildCartLine(product, variant, line.quantity);
    if (!built.ok) continue;
    org = product.organization_id;
    out.push({
      productId: product.id,
      variantId: variant?.id ?? null,
      quantity: built.item.quantity,
      product,
      name: product.name,
      variantLabel: built.item.variantLabel ?? null,
      priceCents: built.item.priceCents,
      imageUrl: built.item.imageUrl,
      slug: product.slug,
    });
  }
  return out;
}

export function recoverySubtotalCents(lines: Pick<AvailableRecoveryLine, "priceCents" | "quantity">[]): number {
  return lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
}

// ---------------------------------------------------------------------------------------------
// Horário

/** Empurra para 8 h de Brasília um horário que cairia entre 22 h e 8 h. */
export function outsideQuietHours(at: Date): Date {
  const local = new Date(at.getTime() + BRT_OFFSET_MS);
  const hour = local.getUTCHours();
  if (hour >= QUIET_END_HOUR && hour < QUIET_START_HOUR) return at;
  const target = new Date(local);
  if (hour >= QUIET_START_HOUR) target.setUTCDate(target.getUTCDate() + 1);
  target.setUTCHours(QUIET_END_HOUR, 0, 0, 0);
  return new Date(target.getTime() - BRT_OFFSET_MS);
}

export function isQuietHour(at: Date): boolean {
  return outsideQuietHours(at).getTime() !== at.getTime();
}

/** Quando sai o próximo lembrete; null quando já saíram os dois. */
export function nextReminderAt(lastActivityAt: Date, remindersSent: number): Date | null {
  if (remindersSent >= CART_RECOVERY_MAX_REMINDERS) return null;
  const delay = CART_RECOVERY_SCHEDULE_MS[Math.max(0, remindersSent)];
  return outsideQuietHours(new Date(lastActivityAt.getTime() + delay));
}

/**
 * Contagem de lembretes ao guardar a sacola de novo. Só o aparelho que tem o token da sacola pode
 * recomeçar (nova sacola depois de uma compra aprovada); qualquer outro pedido mantém a contagem
 * enquanto a linha existir (30 dias): digitar o e-mail de outra pessoa nunca gera mais que 2
 * lembretes por mês para ela.
 */
export function remindersAfterRegistration(
  existing: { status: CartRecoveryStatus; reminders_sent: number } | null,
  ctx: { sameDevice: boolean },
): number {
  if (!existing) return 0;
  const sent = Math.max(0, Math.min(CART_RECOVERY_MAX_REMINDERS, Math.floor(Number(existing.reminders_sent) || 0)));
  if (ctx.sameDevice && existing.status === "converted") return 0;
  return sent;
}

// ---------------------------------------------------------------------------------------------
// Decisão de cada sacola na rodada agendada

export type RecoveryRowState = {
  status: CartRecoveryStatus;
  last_activity_at: string;
  reminders_sent: number;
  next_reminder_at: string | null;
};

export type RecoveryDecision =
  | { action: "send"; reminderNumber: number }
  | { action: "wait" }
  | { action: "close"; status: Exclude<CartRecoveryStatus, "active" | "recovered"> };

/**
 * Ordem importa: quem pediu para sair ou já comprou nunca recebe; sacola parada demais expira;
 * esgotou tudo, encerra como "empty". Só depois disso o relógio decide.
 */
export function decideRecovery(
  row: RecoveryRowState,
  ctx: { now: Date; optedOut: boolean; orderedSinceActivity: boolean; availableLines: number },
): RecoveryDecision {
  if (row.status !== "active") return { action: "wait" };
  if (ctx.optedOut) return { action: "close", status: "opted_out" };
  if (ctx.orderedSinceActivity) return { action: "close", status: "converted" };
  const last = new Date(row.last_activity_at).getTime();
  if (!Number.isFinite(last) || ctx.now.getTime() - last > CART_RECOVERY_ACTIVE_MS) return { action: "close", status: "expired" };
  if (row.reminders_sent >= CART_RECOVERY_MAX_REMINDERS) return { action: "close", status: "expired" };
  if (ctx.availableLines === 0) return { action: "close", status: "empty" };
  const due = row.next_reminder_at ? new Date(row.next_reminder_at).getTime() : NaN;
  if (!Number.isFinite(due) || due > ctx.now.getTime()) return { action: "wait" };
  // Vencido de madrugada (agenda das 21 h, nova tentativa): espera as 8 h.
  if (isQuietHour(ctx.now)) return { action: "wait" };
  return { action: "send", reminderNumber: row.reminders_sent + 1 };
}

// ---------------------------------------------------------------------------------------------
// Link do e-mail (restaurar e sair): HMAC do id com o e-mail, sem guardar token no banco e sem
// expirar entre o 1º e o 2º lembrete.

function recoverySignature(id: string, email: string, key: string): string {
  return createHmac("sha256", key).update(`cart-recovery:v1:${id.toLowerCase()}:${email}`).digest("hex").slice(0, 48);
}

export function signRecoveryLinkToken(id: string, email: string, key: string): string {
  return `${id.toLowerCase()}.${recoverySignature(id, email, key)}`;
}

export function parseRecoveryLinkToken(raw: unknown): { id: string; signature: string } | null {
  if (typeof raw !== "string") return null;
  const m = /^([0-9a-f-]{36})\.([a-f0-9]{48})$/.exec(raw.trim().toLowerCase());
  if (!m || !UUID_RE.test(m[1])) return null;
  return { id: m[1], signature: m[2] };
}

export function verifyRecoveryLinkToken(raw: unknown, email: string, key: string): boolean {
  const parsed = parseRecoveryLinkToken(raw);
  if (!parsed || !key) return false;
  const expected = recoverySignature(parsed.id, email, key);
  return timingSafeEqual(Buffer.from(parsed.signature, "hex"), Buffer.from(expected, "hex"));
}

/** UTMs do link: a volta conta no funil como e-mail (L5), sem dado pessoal na URL. */
export function recoveryLinks(siteUrl: string, token: string, reminderNumber: number): { restoreUrl: string; optOutUrl: string; oneClickUrl: string } {
  const base = siteUrl.replace(/\/+$/, "");
  const t = encodeURIComponent(token);
  const utm = `utm_source=lembrete&utm_medium=email&utm_campaign=carrinho_abandonado&utm_content=lembrete_${reminderNumber}`;
  return {
    restoreUrl: `${base}/loja/carrinho/recuperar?t=${t}&${utm}`,
    optOutUrl: `${base}/loja/carrinho/lembretes?t=${t}`,
    oneClickUrl: `${base}/api/store/cart-recovery/opt-out?t=${t}`,
  };
}

// ---------------------------------------------------------------------------------------------
// Mensagem

export type RecoveryMessageInput = {
  storeName: string;
  customerName: string | null;
  reminderNumber: number;
  lines: Pick<AvailableRecoveryLine, "name" | "variantLabel" | "quantity" | "priceCents">[];
  restoreUrl: string;
  optOutUrl: string;
  supportEmail: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");
}

/**
 * Lembrete factual: o que ficou na sacola, com o preço de agora, um botão para voltar e a saída
 * em 1 clique. Sem urgência inventada, sem cupom que a loja não deu.
 */
export function buildRecoveryMessage(input: RecoveryMessageInput): { subject: string; text: string; html: string } {
  const store = input.storeName.trim() || "a loja";
  const firstName = (input.customerName ?? "").trim().split(/\s+/)[0] || "";
  const hello = firstName ? `Olá, ${firstName}.` : "Olá.";
  const shown = input.lines.slice(0, 5);
  const more = input.lines.length - shown.length;
  const subtotal = recoverySubtotalCents(input.lines);
  const subject =
    input.reminderNumber <= 1
      ? `Sua sacola na ${store} ficou guardada`
      : `Ainda quer os itens da sua sacola na ${store}?`;
  const intro =
    input.reminderNumber <= 1
      ? "Você começou uma compra e não chegou a concluir. Guardamos a sacola para você:"
      : "Último lembrete sobre a sua sacola. Os itens continuam disponíveis:";
  const lineText = (l: RecoveryMessageInput["lines"][number]) =>
    `${l.quantity}× ${l.name}${l.variantLabel ? ` (${l.variantLabel})` : ""} — ${formatBrl(l.priceCents * l.quantity)}`;

  const text = [
    hello,
    "",
    intro,
    ...shown.map((l) => `- ${lineText(l)}`),
    ...(more > 0 ? [`- e mais ${more} ${more === 1 ? "item" : "itens"}`] : []),
    "",
    `Subtotal de agora: ${formatBrl(subtotal)} (frete calculado no checkout).`,
    "Preço e estoque são conferidos de novo quando você abrir a sacola.",
    "",
    `Voltar para a sacola: ${input.restoreUrl}`,
    "",
    input.reminderNumber <= 1
      ? "Você marcou no checkout que queria este lembrete. Mandamos no máximo mais um."
      : "Este é o último lembrete desta sacola.",
    `Não quer mais lembretes: ${input.optOutUrl}`,
    ...(input.supportEmail ? [`Dúvidas: ${input.supportEmail}`] : []),
  ].join("\n");

  const rows = shown
    .map(
      (l) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e5e5">${l.quantity}× ${escapeHtml(l.name)}` +
        (l.variantLabel ? `<br><span style="color:#555;font-size:13px">${escapeHtml(l.variantLabel)}</span>` : "") +
        `</td><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;text-align:right;white-space:nowrap">${escapeHtml(formatBrl(l.priceCents * l.quantity))}</td></tr>`,
    )
    .join("");
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">` +
    `<p>${escapeHtml(hello)}</p>` +
    `<p>${escapeHtml(intro)}</p>` +
    `<table role="presentation" style="width:100%;border-collapse:collapse">${rows}</table>` +
    (more > 0 ? `<p style="color:#555;font-size:13px">e mais ${more} ${more === 1 ? "item" : "itens"}</p>` : "") +
    `<p><strong>Subtotal de agora: ${escapeHtml(formatBrl(subtotal))}</strong> <span style="color:#555">(frete calculado no checkout)</span></p>` +
    `<p><a href="${escapeHtml(input.restoreUrl)}" style="display:inline-block;background:#111;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Voltar para a sacola</a></p>` +
    `<p style="color:#555;font-size:13px">Preço e estoque são conferidos de novo quando você abrir a sacola.</p>` +
    `<p style="color:#555;font-size:13px">${
      input.reminderNumber <= 1
        ? "Você marcou no checkout que queria este lembrete. Mandamos no máximo mais um."
        : "Este é o último lembrete desta sacola."
    } <a href="${escapeHtml(input.optOutUrl)}" style="color:#555">Não quero mais lembretes</a>.` +
    (input.supportEmail ? ` Dúvidas: ${escapeHtml(input.supportEmail)}.` : "") +
    `</p></div>`;

  return { subject, text, html };
}

// ---------------------------------------------------------------------------------------------
// Prontidão

export type CartRecoveryReadiness = {
  /** Lembrete só é oferecido no checkout quando tudo abaixo está pronto (nada de promessa vazia). */
  ready: boolean;
  email: boolean;
  scheduler: boolean;
  signingKey: boolean;
  missing: string[];
};

export function getCartRecoveryReadiness(env: Record<string, string | undefined>): CartRecoveryReadiness {
  const email = Boolean((env.RESEND_API_KEY || "").trim() && (env.STORE_EMAIL_FROM || "").trim());
  const scheduler = (env.STORE_CART_RECOVERY_ENABLED || "").trim() === "true" && (env.CRON_SECRET || "").trim().length >= 32;
  // Chave própria: reaproveitar a do Supabase quebraria os links "sair" já enviados numa troca dela.
  const signingKey = Boolean((env.STORE_TOKEN_ENCRYPTION_KEY || "").trim());
  const missing = [
    !(env.RESEND_API_KEY || "").trim() ? "RESEND_API_KEY" : null,
    !(env.STORE_EMAIL_FROM || "").trim() ? "STORE_EMAIL_FROM" : null,
    (env.STORE_CART_RECOVERY_ENABLED || "").trim() !== "true" ? "STORE_CART_RECOVERY_ENABLED" : null,
    (env.CRON_SECRET || "").trim().length < 32 ? "CRON_SECRET" : null,
    !signingKey ? "STORE_TOKEN_ENCRYPTION_KEY" : null,
  ].filter(Boolean) as string[];
  return { ready: email && scheduler && signingKey, email, scheduler, signingKey, missing };
}
