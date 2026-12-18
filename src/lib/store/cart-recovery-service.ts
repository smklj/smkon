// L7 — recuperação de carrinho abandonado no servidor (service_role). Regras puras em
// src/lib/commerce/cart-recovery.ts; aqui só leitura/escrita e a rodada agendada, com as
// dependências injetadas para testar sem banco (tests/unit/store-cart-recovery.test.ts).
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { log } from "../observability/log.ts";
import {
  availableRecoveryLines,
  buildRecoveryMessage,
  decideRecovery,
  getCartRecoveryReadiness,
  nextReminderAt,
  outsideQuietHours,
  parseRecoveryLinkToken,
  parseRecoveryLines,
  recoveryLinks,
  remindersAfterRegistration,
  recoverySubtotalCents,
  signRecoveryLinkToken,
  verifyRecoveryLinkToken,
  CART_RECOVERY_ACTIVE_MS,
  type AvailableRecoveryLine,
  type CartRecoveryStatus,
  type RecoveryLine,
  type RecoveryRegistration,
} from "../commerce/cart-recovery.ts";
import type { StoreProduct } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

const TABLE = "store_cart_recoveries";
const OPTOUTS = "store_cart_recovery_optouts";

export type RecoveryRow = {
  id: string;
  organization_id: string;
  email: string;
  customer_name: string | null;
  items: unknown;
  status: CartRecoveryStatus;
  last_activity_at: string;
  reminders_sent: number;
  next_reminder_at: string | null;
  last_reminder_at: string | null;
  created_at: string;
};

export type CatalogLoader = (productIds: string[]) => Promise<{ products: StoreProduct[]; available: boolean }>;

export function recoverySigningKey(env: Record<string, string | undefined> = process.env): string {
  return String(env.STORE_TOKEN_ENCRYPTION_KEY || "").trim();
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function closedPatch(status: Exclude<CartRecoveryStatus, "active">, now: Date) {
  return { status, next_reminder_at: null, closed_at: now.toISOString() };
}

// ---------------------------------------------------------------------------------------------
// Registro pelo checkout (opt-in) e sincronização da sacola

export type RegisterResult =
  | { ok: true; token: string | null; lines: number }
  | { ok: false; code: "empty" | "catalog_unavailable" | "storage_error" };

export async function registerCartRecovery(
  db: Db,
  reg: RecoveryRegistration,
  deps: { loadCatalog: CatalogLoader; now?: Date },
): Promise<RegisterResult> {
  const now = deps.now ?? new Date();
  const catalog = await deps.loadCatalog(reg.lines.map((l) => l.productId));
  if (!catalog.available) return { ok: false, code: "catalog_unavailable" };
  const lines = availableRecoveryLines(reg.lines, catalog.products);
  if (lines.length === 0) return { ok: false, code: "empty" };
  const orgId = lines[0].product.organization_id;

  // Quem pediu para sair não volta a ser guardado (o banco também recusa). Resposta igual à de
  // sucesso, sem token: o aparelho não tem o que sincronizar.
  const { data: optout, error: optoutError } = await db
    .from(OPTOUTS)
    .select("email")
    .eq("organization_id", orgId)
    .eq("email", reg.email)
    .maybeSingle();
  if (optoutError) return { ok: false, code: "storage_error" };
  if (optout) return { ok: true, token: null, lines: lines.length };

  const items = lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity }));
  const subtotal = recoverySubtotalCents(lines);
  const token = randomBytes(24).toString("hex");

  // O aparelho que já tem a linha (token) só atualiza: mantém a contagem de lembretes.
  let own: RecoveryRow | null = null;
  if (reg.clientToken) {
    const { data } = await db.from(TABLE).select("*").eq("client_token_hash", hashToken(reg.clientToken)).maybeSingle();
    own = (data as RecoveryRow | null) ?? null;
    if (own && (own.email !== reg.email || own.organization_id !== orgId)) {
      // Trocou o e-mail (ou a loja): a sacola antiga deixa de existir.
      await db.from(TABLE).delete().eq("id", own.id);
      own = null;
    }
  }

  const { data: existingData, error: readError } = own
    ? { data: own, error: null }
    : await db.from(TABLE).select("*").eq("organization_id", orgId).eq("email", reg.email).maybeSingle();
  if (readError) return { ok: false, code: "storage_error" };
  const existing = (existingData as RecoveryRow | null) ?? null;

  // Sacola viva de outro aparelho (ou de alguém digitando o e-mail alheio): não é sobrescrita.
  if (!own && existing && (existing.status === "active" || existing.status === "recovered")) {
    return { ok: true, token: null, lines: lines.length };
  }

  // Mesmo aparelho depois de restaurar/encerrar: atualiza os itens sem reabrir os lembretes
  // ("paramos se você voltar pelo link"). Só uma compra aprovada abre um ciclo novo.
  if (own && own.status !== "active" && own.status !== "converted") {
    const { error } = await db
      .from(TABLE)
      .update({ items, subtotal_cents: subtotal, client_token_hash: hashToken(token), last_activity_at: now.toISOString() })
      .eq("id", own.id);
    if (error) return { ok: false, code: "storage_error" };
    return { ok: true, token, lines: lines.length };
  }

  const remindersSent = remindersAfterRegistration(existing, { sameDevice: own !== null });
  const next = nextReminderAt(now, remindersSent);
  const payload = {
    organization_id: orgId,
    email: reg.email,
    customer_name: reg.name ?? existing?.customer_name ?? null,
    items,
    subtotal_cents: subtotal,
    client_token_hash: hashToken(token),
    status: "active" as const,
    last_activity_at: now.toISOString(),
    reminders_sent: remindersSent,
    next_reminder_at: next ? next.toISOString() : null,
    closed_at: null,
    recovered_at: null,
    converted_order_id: null,
    ...(own ? {} : { consent_at: now.toISOString() }),
  };

  const { error } = existing
    ? await db.from(TABLE).update(payload).eq("id", existing.id)
    : await db.from(TABLE).insert(payload);
  if (error) {
    // Dois envios simultâneos do mesmo e-mail: o outro já guardou.
    if (error.code === "23505") return { ok: true, token: null, lines: lines.length };
    log("warn", "store.cart_recovery.register_error", { code: error.code ?? null });
    return { ok: false, code: "storage_error" };
  }
  return { ok: true, token, lines: lines.length };
}

/** Desmarcou o lembrete ou esvaziou a sacola: apaga (minimização). */
export async function forgetCartRecovery(db: Db, clientToken: string): Promise<boolean> {
  const { error } = await db.from(TABLE).delete().eq("client_token_hash", hashToken(clientToken));
  return !error;
}

/** Pagamento aprovado (webhook): a sacola daquele e-mail naquela loja virou compra. Nunca derruba o webhook. */
export async function markCartRecoveryConverted(
  db: Db,
  params: { organizationId: string; email: string; orderId: string; now?: Date },
): Promise<void> {
  try {
    const now = params.now ?? new Date();
    const { error } = await db
      .from(TABLE)
      .update({ ...closedPatch("converted", now), converted_order_id: params.orderId })
      .eq("organization_id", params.organizationId)
      .eq("email", params.email.trim().toLowerCase())
      .in("status", ["active", "recovered"]);
    if (error) log("warn", "store.cart_recovery.convert_error", { code: error.code ?? null });
  } catch (err) {
    log("warn", "store.cart_recovery.convert_exception", { error: String(err) });
  }
}

// ---------------------------------------------------------------------------------------------
// Links do e-mail

export async function findRecoveryByLinkToken(db: Db, token: string, key = recoverySigningKey()): Promise<RecoveryRow | null> {
  const parsed = parseRecoveryLinkToken(token);
  if (!parsed || !key) return null;
  const { data, error } = await db.from(TABLE).select("*").eq("id", parsed.id).maybeSingle();
  if (error || !data) return null;
  const row = data as RecoveryRow;
  return verifyRecoveryLinkToken(token, row.email, key) ? row : null;
}

export type RestoreResult =
  | { ok: true; items: RecoveryLine[]; products: StoreProduct[]; removed: number; status: CartRecoveryStatus }
  | { ok: false; code: "not_found" | "catalog_unavailable" };

/**
 * "Voltar para a sacola": devolve as linhas que ainda existem no catálogo e para os lembretes
 * (a pessoa voltou). Sacola convertida ou de quem saiu também abre — só não muda de estado.
 */
export async function restoreCartRecovery(
  db: Db,
  token: string,
  deps: { loadCatalog: CatalogLoader; now?: Date; key?: string; confirm?: boolean },
): Promise<RestoreResult> {
  const now = deps.now ?? new Date();
  const row = await findRecoveryByLinkToken(db, token, deps.key);
  if (!row) return { ok: false, code: "not_found" };
  const stored = parseRecoveryLines(row.items) ?? [];
  const catalog = await deps.loadCatalog(stored.map((l) => l.productId));
  if (!catalog.available) return { ok: false, code: "catalog_unavailable" };
  const lines = availableRecoveryLines(stored, catalog.products);
  // Só um clique da pessoa ("Ir para o pagamento"/"Ver sacola") para os lembretes: sandbox de
  // link que executa JavaScript abre a página, mas não clica.
  let marked = false;
  if (deps.confirm && row.status === "active") {
    const { error } = await db
      .from(TABLE)
      .update({ ...closedPatch("recovered", now), recovered_at: now.toISOString() })
      .eq("id", row.id)
      .eq("status", "active");
    if (error) log("warn", "store.cart_recovery.restore_mark_error", { code: error.code ?? null });
    else marked = true;
  }
  const ids = new Set(lines.map((l) => l.productId));
  return {
    ok: true,
    items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })),
    products: catalog.products.filter((p) => ids.has(p.id)).map((p) => ({ ...p, score: null })),
    removed: stored.length - lines.length,
    status: marked ? "recovered" : row.status,
  };
}

/** Saída permanente daquela loja; a sacola encerra e a lista de saída impede qualquer novo envio. */
export async function optOutCartRecovery(db: Db, token: string, deps: { now?: Date; key?: string } = {}): Promise<boolean> {
  const now = deps.now ?? new Date();
  const row = await findRecoveryByLinkToken(db, token, deps.key);
  if (!row) return false;
  const { error } = await db
    .from(OPTOUTS)
    .upsert({ organization_id: row.organization_id, email: row.email }, { onConflict: "organization_id,email", ignoreDuplicates: true });
  if (error) {
    log("warn", "store.cart_recovery.optout_error", { code: error.code ?? null });
    return false;
  }
  if (row.status === "active" || row.status === "recovered") {
    const { error: closeError } = await db.from(TABLE).update(closedPatch("opted_out", now)).eq("id", row.id);
    // A saída já está na lista (é ela que bloqueia envios); a sacola encerra na próxima rodada.
    if (closeError) log("warn", "store.cart_recovery.optout_close_error", { code: closeError.code ?? null });
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Rodada agendada

export type RunDeps = {
  now: Date;
  env: Record<string, string | undefined>;
  siteUrl: string;
  listDue: (now: Date, limit: number) => Promise<RecoveryRow[]>;
  loadCatalog: CatalogLoader;
  isOptedOut: (orgId: string, email: string) => Promise<boolean>;
  hasOrderSince: (orgId: string, email: string, since: string) => Promise<boolean>;
  storeInfo: (orgId: string) => Promise<{ storeName: string; supportEmail: string | null }>;
  send: (message: {
    to: string;
    subject: string;
    html: string;
    text: string;
    headers: Record<string, string>;
  }) => Promise<{ sent: true } | { sent: false; reason: string }>;
  update: (id: string, patch: Record<string, unknown>) => Promise<boolean>;
  purge: () => Promise<number>;
};

export type RunSummary =
  | { status: "not_configured"; missing: string[] }
  | {
      status: "ok";
      checked: number;
      sent: number;
      failed: number;
      waiting: number;
      closed: Partial<Record<CartRecoveryStatus, number>>;
      purged: number;
    };

export async function runCartRecovery(deps: RunDeps, limit = 50): Promise<RunSummary> {
  const readiness = getCartRecoveryReadiness(deps.env);
  if (!readiness.ready) return { status: "not_configured", missing: readiness.missing };
  const key = recoverySigningKey(deps.env);

  const rows = await deps.listDue(deps.now, limit);
  const summary = { status: "ok" as const, checked: rows.length, sent: 0, failed: 0, waiting: 0, closed: {} as Partial<Record<CartRecoveryStatus, number>>, purged: 0 };

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    try {
      const optedOut = await deps.isOptedOut(row.organization_id, row.email);
      const ordered = optedOut ? false : await deps.hasOrderSince(row.organization_id, row.email, row.last_activity_at);
      const stored = parseRecoveryLines(row.items) ?? [];
      let lines: AvailableRecoveryLine[] = [];
      if (!optedOut && !ordered) {
        const catalog = await deps.loadCatalog(stored.map((l) => l.productId));
        if (!catalog.available) {
          // Sem catálogo confiável não se manda nem se encerra; o catálogo é um só, então a rodada
          // para aqui (as linhas vencidas não ocupam o limite rodada após rodada) e a próxima tenta.
          summary.waiting += rows.length - i;
          break;
        }
        lines = availableRecoveryLines(stored, catalog.products);
      }

      const decision = decideRecovery(row, { now: deps.now, optedOut, orderedSinceActivity: ordered, availableLines: lines.length });
      if (decision.action === "wait") {
        summary.waiting += 1;
        continue;
      }
      if (decision.action === "close") {
        await deps.update(row.id, closedPatch(decision.status, deps.now));
        summary.closed[decision.status] = (summary.closed[decision.status] ?? 0) + 1;
        continue;
      }

      const info = await deps.storeInfo(row.organization_id);
      const token = signRecoveryLinkToken(row.id, row.email, key);
      const links = recoveryLinks(deps.siteUrl, token, decision.reminderNumber);
      const message = buildRecoveryMessage({
        storeName: info.storeName,
        customerName: row.customer_name,
        reminderNumber: decision.reminderNumber,
        lines,
        restoreUrl: links.restoreUrl,
        optOutUrl: links.optOutUrl,
        supportEmail: info.supportEmail,
      });
      const result = await deps.send({
        to: row.email,
        ...message,
        // Saída em 1 clique no próprio cliente de e-mail (RFC 8058).
        headers: { "List-Unsubscribe": `<${links.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });

      if (result.sent) {
        const sentCount = decision.reminderNumber;
        const next = nextReminderAt(new Date(row.last_activity_at), sentCount);
        // Pelo menos 1 h entre um lembrete e outro, mesmo se o primeiro atrasou (madrugada, falha).
        const minNext = deps.now.getTime() + 60 * 60 * 1000;
        await deps.update(row.id, {
          reminders_sent: sentCount,
          last_reminder_at: deps.now.toISOString(),
          last_send_result: "sent",
          // Depois do último lembrete o ciclo encerra (nada mais sai desta sacola).
          ...(next
            ? { next_reminder_at: outsideQuietHours(new Date(Math.max(next.getTime(), minNext))).toISOString() }
            : closedPatch("expired", deps.now)),
        });
        summary.sent += 1;
      } else if (result.reason === "invalid_recipient") {
        await deps.update(row.id, { ...closedPatch("expired", deps.now), last_send_result: "invalid_recipient" });
        summary.closed.expired = (summary.closed.expired ?? 0) + 1;
      } else {
        // Falha do provedor: tenta de novo daqui a 1 h, sem contar como enviado.
        await deps.update(row.id, {
          last_send_result: "provider_error",
          next_reminder_at: outsideQuietHours(new Date(deps.now.getTime() + 60 * 60 * 1000)).toISOString(),
        });
        summary.failed += 1;
      }
    } catch (err) {
      summary.failed += 1;
      log("warn", "store.cart_recovery.row_error", { error: String(err) });
    }
  }

  summary.purged = await deps.purge().catch(() => 0);
  return summary;
}

/** Implementação real das dependências da rodada (service_role). */
export function supabaseRunDeps(db: Db): Pick<RunDeps, "listDue" | "isOptedOut" | "hasOrderSince" | "update" | "purge"> {
  return {
    async listDue(now, limit) {
      const iso = now.toISOString();
      const stale = new Date(now.getTime() - CART_RECOVERY_ACTIVE_MS).toISOString();
      const { data, error } = await db
        .from(TABLE)
        .select("id, organization_id, email, customer_name, items, status, last_activity_at, reminders_sent, next_reminder_at, last_reminder_at, created_at")
        .eq("status", "active")
        .or(`next_reminder_at.lte.${iso},next_reminder_at.is.null,last_activity_at.lt.${stale}`)
        .order("next_reminder_at", { ascending: true, nullsFirst: true })
        .limit(limit);
      if (error) throw new Error(`listDue: ${error.code ?? error.message}`);
      return (data ?? []) as RecoveryRow[];
    },
    async isOptedOut(orgId, email) {
      const { data, error } = await db.from(OPTOUTS).select("email").eq("organization_id", orgId).eq("email", email).maybeSingle();
      if (error) throw new Error(`isOptedOut: ${error.code ?? error.message}`);
      return Boolean(data);
    },
    async hasOrderSince(orgId, email, since) {
      const { data, error } = await db
        .from("store_orders")
        .select("id")
        .eq("organization_id", orgId)
        .eq("customer_email", email)
        // Compra = pagamento aprovado. Pix gerado e não pago continua sendo sacola abandonada.
        .eq("payment_status", "approved")
        .gte("created_at", since)
        .limit(1);
      if (error) throw new Error(`hasOrderSince: ${error.code ?? error.message}`);
      return (data ?? []).length > 0;
    },
    async update(id, patch) {
      const { error } = await db.from(TABLE).update(patch).eq("id", id);
      if (error) log("warn", "store.cart_recovery.update_error", { code: error.code ?? null });
      return !error;
    },
    async purge() {
      const { data, error } = await db.rpc("store_cart_recovery_purge" as never);
      if (error) {
        log("warn", "store.cart_recovery.purge_error", { code: error.code ?? null });
        return 0;
      }
      return Number(data) || 0;
    },
  };
}
