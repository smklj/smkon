import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableRecoveryLines,
  buildRecoveryMessage,
  decideRecovery,
  getCartRecoveryReadiness,
  nextReminderAt,
  outsideQuietHours,
  parseRecoveryLinkToken,
  parseRecoveryLines,
  parseRecoveryRegistration,
  recoveryLinks,
  remindersAfterRegistration,
  safeFirstName,
  signRecoveryLinkToken,
  verifyRecoveryLinkToken,
  CART_RECOVERY_MAX_REMINDERS,
  type RecoveryRowState,
} from "../../src/lib/commerce/cart-recovery.ts";
import { upsertCartLine, buildCartLine } from "../../src/lib/commerce/cart-lines.ts";
import { runCartRecovery, type RecoveryRow, type RunDeps } from "../../src/lib/store/cart-recovery-service.ts";
import type { ProductVariant } from "../../src/lib/commerce/variants.ts";
import type { StoreProduct } from "../../src/lib/store/types.ts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const P3 = "33333333-3333-4333-8333-333333333333";
const V1 = "44444444-4444-4444-8444-444444444444";
const ROW = "55555555-5555-4555-8555-555555555555";
const KEY = "chave-de-teste-com-tamanho-suficiente";

function product(extra: Partial<StoreProduct> = {}): StoreProduct {
  return {
    id: P1,
    organization_id: "org-a",
    name: "Teclado",
    slug: "teclado",
    sku: null,
    short_description: null,
    description: null,
    category: "Periféricos",
    subcategory: null,
    price_cents: 25000,
    compare_at_price_cents: null,
    currency: "BRL",
    image_urls: ["/t.jpg"],
    fulfillment_mode: "internal_physical",
    is_published_in_store: true,
    is_featured: false,
    is_bestseller: false,
    is_new_arrival: false,
    stock_quantity: 3,
    track_inventory: true,
    weight_grams: 500,
    height_cm: 5,
    width_cm: 40,
    length_cm: 15,
    affiliate_url: null,
    source: "smkon_store",
    digital_delivery_type: null,
    digital_benefits: [],
    digital_instructions: null,
    score: null,
    updated_at: "2026-12-13T00:00:00Z",
    variant_option_names: [],
    ...extra,
  };
}

const variant: ProductVariant = {
  id: V1, option_values: ["Preta", "G"], sku: null, price_cents: 9000, compare_at_price_cents: null,
  stock_quantity: 1, image_url: "/c-g.jpg", position: 0, is_active: true,
};

// ---------------------------------------------------------------------------------------------

test("registro: sem consentimento explícito nada é guardado", () => {
  const base = { email: "Ana@Exemplo.com ", items: [{ productId: P1, quantity: 1 }] };
  assert.deepEqual(parseRecoveryRegistration(base), { ok: false, error: "consent_required" });
  assert.deepEqual(parseRecoveryRegistration({ ...base, consent: "true" }), { ok: false, error: "consent_required" });
  const ok = parseRecoveryRegistration({ ...base, consent: true, name: "  Ana   Souza ", token: "x" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.email, "ana@exemplo.com");
    assert.equal(ok.value.name, "Ana", "só o primeiro nome vai ao e-mail");
    assert.equal(ok.value.clientToken, null, "token fora do formato é ignorado");
  }
  assert.deepEqual(parseRecoveryRegistration({ ...base, consent: true, email: "ana@" }), { ok: false, error: "invalid_email" });
});

test("registro: linhas só com ids reais, quantidade 1–99, sem repetição", () => {
  assert.equal(parseRecoveryLines([{ productId: "demo-1", quantity: 1 }]), null, "item demo não é guardado");
  assert.equal(parseRecoveryLines([{ productId: P1, quantity: 0 }]), null);
  assert.equal(parseRecoveryLines([{ productId: P1, quantity: 100 }]), null);
  assert.equal(parseRecoveryLines([]), null);
  assert.equal(parseRecoveryLines(Array.from({ length: 31 }, () => ({ productId: P1, quantity: 1 }))), null);
  assert.deepEqual(
    parseRecoveryLines([
      { productId: P1, variantId: "", quantity: 2 },
      { productId: P1, variantId: null, quantity: 5 },
      { productId: P2, variantId: V1, quantity: 1.7 },
    ]),
    [
      { productId: P1, variantId: null, quantity: 2 },
      { productId: P2, variantId: V1, quantity: 1 },
    ],
  );
});

test("catálogo de agora: some o que saiu, esgotou ou é de afiliado; quantidade respeita estoque; uma loja só", () => {
  const products = [
    product({ id: P1, stock_quantity: 2 }),
    product({ id: P2, name: "Camiseta", variant_option_names: ["Cor", "Tamanho"], variants: [variant], stock_quantity: 1 }),
    product({ id: P3, fulfillment_mode: "external_affiliate", affiliate_url: "https://x" }),
  ];
  const lines = availableRecoveryLines(
    [
      { productId: P1, variantId: null, quantity: 5 },
      { productId: P2, variantId: V1, quantity: 1 },
      { productId: P3, variantId: null, quantity: 1 },
      { productId: "99999999-9999-4999-8999-999999999999", variantId: null, quantity: 1 },
    ],
    products,
  );
  assert.deepEqual(lines.map((l) => [l.productId, l.quantity, l.priceCents, l.variantLabel]), [
    [P1, 2, 25000, null],
    [P2, 1, 9000, "Cor: Preta · Tamanho: G"],
  ]);
  const otherOrg = availableRecoveryLines(
    [{ productId: P1, variantId: null, quantity: 1 }, { productId: P2, variantId: null, quantity: 1 }],
    [product({ id: P1 }), product({ id: P2, organization_id: "org-b" })],
  );
  assert.equal(otherOrg.length, 1, "item de outra organização fica de fora");
  const goneVariant = availableRecoveryLines(
    [{ productId: P2, variantId: V1, quantity: 1 }],
    [product({ id: P2, variant_option_names: ["Cor", "Tamanho"], variants: [] })],
  );
  assert.equal(goneVariant.length, 0, "variação desativada some");
});

test("horário: nunca de madrugada (22 h–8 h de Brasília)", () => {
  // 15:00 UTC = 12:00 BRT: mantém
  assert.equal(outsideQuietHours(new Date("2026-12-13T15:00:00Z")).toISOString(), "2026-12-13T15:00:00.000Z");
  // 02:00 UTC = 23:00 BRT do dia 12 → 08:00 BRT do dia 13 = 11:00 UTC
  assert.equal(outsideQuietHours(new Date("2026-12-13T02:00:00Z")).toISOString(), "2026-12-13T11:00:00.000Z");
  // 09:30 UTC = 06:30 BRT → 08:00 BRT do mesmo dia
  assert.equal(outsideQuietHours(new Date("2026-12-13T09:30:00Z")).toISOString(), "2026-12-13T11:00:00.000Z");
  // 01:00 UTC = 22:00 BRT em ponto: já é silêncio
  assert.equal(outsideQuietHours(new Date("2026-12-14T01:00:00Z")).toISOString(), "2026-12-14T11:00:00.000Z");
});

test("agenda: 1 h e 24 h depois da última mudança, no máximo 2", () => {
  const last = new Date("2026-12-13T14:00:00Z"); // 11:00 BRT
  assert.equal(nextReminderAt(last, 0)?.toISOString(), "2026-12-13T15:00:00.000Z");
  assert.equal(nextReminderAt(last, 1)?.toISOString(), "2026-12-14T14:00:00.000Z");
  assert.equal(nextReminderAt(last, CART_RECOVERY_MAX_REMINDERS), null);
  // Sacola mexida às 21:30 BRT: o 1º lembrete cairia 22:30 → vai para 8 h do dia seguinte
  assert.equal(nextReminderAt(new Date("2026-12-14T00:30:00Z"), 0)?.toISOString(), "2026-12-14T11:00:00.000Z");
});

test("guardar de novo: só o aparelho da sacola recomeça, e só depois de uma compra", () => {
  const sent = { status: "expired" as const, reminders_sent: 2 };
  assert.equal(remindersAfterRegistration(null, { sameDevice: false }), 0);
  assert.equal(remindersAfterRegistration(sent, { sameDevice: false }), 2, "e-mail digitado por outra pessoa nunca zera (2 por mês no máximo)");
  assert.equal(remindersAfterRegistration({ ...sent, status: "converted" }, { sameDevice: false }), 2);
  assert.equal(remindersAfterRegistration({ ...sent, status: "converted" }, { sameDevice: true }), 0, "nova sacola depois de comprar");
  assert.equal(remindersAfterRegistration({ status: "active", reminders_sent: 1 }, { sameDevice: true }), 1);
  assert.equal(remindersAfterRegistration({ status: "active", reminders_sent: 9 }, { sameDevice: true }), 2);
});

test("nome que vai ao e-mail: só primeiro nome com letras; link e texto livre ficam de fora", () => {
  assert.equal(safeFirstName("  Ana Souza "), "Ana");
  assert.equal(safeFirstName("José"), "José");
  assert.equal(safeFirstName("Ana-Maria"), "Ana-Maria");
  assert.equal(safeFirstName("www.golpe-pix.com/loja"), null);
  assert.equal(safeFirstName("R$100"), null);
  assert.equal(safeFirstName(""), null);
  assert.equal(safeFirstName("a".repeat(41)), null);
});

test("decisão: saída e compra ganham de tudo; depois expiração, esgotado e relógio", () => {
  const now = new Date("2026-12-13T16:00:00Z");
  const row: RecoveryRowState = {
    status: "active",
    last_activity_at: "2026-12-13T14:00:00Z",
    reminders_sent: 0,
    next_reminder_at: "2026-12-13T15:00:00Z",
  };
  const ctx = { now, optedOut: false, orderedSinceActivity: false, availableLines: 2 };
  assert.deepEqual(decideRecovery(row, ctx), { action: "send", reminderNumber: 1 });
  assert.deepEqual(decideRecovery(row, { ...ctx, optedOut: true, orderedSinceActivity: true }), { action: "close", status: "opted_out" });
  assert.deepEqual(decideRecovery(row, { ...ctx, orderedSinceActivity: true }), { action: "close", status: "converted" });
  assert.deepEqual(decideRecovery(row, { ...ctx, availableLines: 0 }), { action: "close", status: "empty" });
  assert.deepEqual(decideRecovery({ ...row, next_reminder_at: "2026-12-13T17:00:00Z" }, ctx), { action: "wait" });
  assert.deepEqual(
    decideRecovery({ ...row, last_activity_at: "2026-12-05T14:00:00Z" }, ctx),
    { action: "close", status: "expired" },
    "parada há mais de 7 dias",
  );
  assert.deepEqual(decideRecovery({ ...row, reminders_sent: 2, next_reminder_at: null }, ctx), { action: "close", status: "expired" });
  assert.deepEqual(decideRecovery({ ...row, status: "recovered" }, ctx), { action: "wait" });
  assert.deepEqual(decideRecovery({ ...row, reminders_sent: 1 }, ctx), { action: "send", reminderNumber: 2 });
  // Vencido às 21:50, rodada das 22:23 de Brasília: espera as 8 h (revisão do L7).
  assert.deepEqual(
    decideRecovery({ ...row, next_reminder_at: "2026-12-14T00:50:00Z" }, { ...ctx, now: new Date("2026-12-14T01:23:00Z") }),
    { action: "wait" },
  );
});

test("link do e-mail: HMAC do id com o e-mail; outro e-mail, outra chave ou adulterado não abre", () => {
  const token = signRecoveryLinkToken(ROW, "ana@exemplo.com", KEY);
  assert.match(token, /^[0-9a-f-]{36}\.[a-f0-9]{48}$/);
  assert.deepEqual(parseRecoveryLinkToken(token)?.id, ROW);
  assert.equal(verifyRecoveryLinkToken(token, "ana@exemplo.com", KEY), true);
  assert.equal(verifyRecoveryLinkToken(token, "bia@exemplo.com", KEY), false);
  assert.equal(verifyRecoveryLinkToken(token, "ana@exemplo.com", "outra-chave"), false);
  assert.equal(verifyRecoveryLinkToken(token.slice(0, -1) + (token.endsWith("0") ? "1" : "0"), "ana@exemplo.com", KEY), false);
  assert.equal(verifyRecoveryLinkToken(token, "ana@exemplo.com", ""), false, "sem chave, nada abre");
  assert.equal(parseRecoveryLinkToken("nao-e-token"), null);
  assert.equal(parseRecoveryLinkToken(`${ROW}.zz`), null);

  const links = recoveryLinks("https://loja.exemplo.com/", token, 2);
  assert.ok(links.restoreUrl.startsWith(`https://loja.exemplo.com/loja/carrinho/recuperar?t=${token}&`));
  assert.ok(links.restoreUrl.includes("utm_medium=email") && links.restoreUrl.includes("utm_content=lembrete_2"));
  assert.ok(!links.restoreUrl.includes("ana"), "sem dado pessoal na URL");
  assert.equal(links.optOutUrl, `https://loja.exemplo.com/loja/carrinho/lembretes?t=${token}`);
  assert.equal(links.oneClickUrl, `https://loja.exemplo.com/api/store/cart-recovery/opt-out?t=${token}`);
});

test("mensagem: preço de agora, saída em 1 clique, sem urgência inventada e com HTML escapado", () => {
  const msg = buildRecoveryMessage({
    storeName: "Loja <SMKON>",
    customerName: "Ana Souza",
    reminderNumber: 1,
    lines: [
      { name: "Teclado <b>", variantLabel: null, quantity: 2, priceCents: 25000 },
      { name: "Camiseta", variantLabel: "Cor: Preta · Tamanho: G", quantity: 1, priceCents: 9000 },
    ],
    restoreUrl: "https://x/loja/carrinho/recuperar?t=a&utm_source=lembrete",
    optOutUrl: "https://x/loja/carrinho/lembretes?t=a",
    supportEmail: "sac@x.com",
  });
  assert.equal(msg.subject, "Sua sacola na Loja <SMKON> ficou guardada");
  assert.ok(msg.text.startsWith("Olá, Ana."));
  assert.ok(msg.text.includes("2× Teclado <b> — R$ 500,00"));
  assert.ok(msg.text.includes("Subtotal de agora: R$ 590,00"));
  assert.ok(msg.text.includes("Não quer mais lembretes: https://x/loja/carrinho/lembretes?t=a"));
  assert.ok(msg.html.includes("Teclado &lt;b&gt;") && !msg.html.includes("Teclado <b>"));
  assert.ok(msg.html.includes("recuperar?t=a&amp;utm_source=lembrete"));
  for (const banned of [/últimas? unidades/i, /corra/i, /só hoje/i, /desconto/i, /cupom/i, /expira em/i]) {
    assert.doesNotMatch(msg.text, banned);
  }
  const second = buildRecoveryMessage({
    storeName: "SMKON", customerName: null, reminderNumber: 2,
    lines: Array.from({ length: 7 }, (_, i) => ({ name: `Item ${i}`, variantLabel: null, quantity: 1, priceCents: 1000 })),
    restoreUrl: "https://x/r", optOutUrl: "https://x/o", supportEmail: null,
  });
  assert.equal(second.subject, "Ainda quer os itens da sua sacola na SMKON?");
  assert.ok(second.text.startsWith("Olá."));
  assert.ok(second.text.includes("e mais 2 itens"));
  assert.ok(second.text.includes("Este é o último lembrete"));
});

test("prontidão: só oferece com e-mail, rodada ligada, CRON_SECRET forte e chave", () => {
  assert.deepEqual(getCartRecoveryReadiness({}).missing, [
    "RESEND_API_KEY", "STORE_EMAIL_FROM", "STORE_CART_RECOVERY_ENABLED", "CRON_SECRET", "STORE_TOKEN_ENCRYPTION_KEY",
  ]);
  const full = {
    RESEND_API_KEY: "re_x", STORE_EMAIL_FROM: "loja@x.com", STORE_CART_RECOVERY_ENABLED: "true",
    CRON_SECRET: "c".repeat(32), STORE_TOKEN_ENCRYPTION_KEY: "k",
  };
  assert.equal(getCartRecoveryReadiness(full).ready, true);
  assert.equal(getCartRecoveryReadiness({ ...full, STORE_CART_RECOVERY_ENABLED: "1" }).ready, false);
  assert.equal(getCartRecoveryReadiness({ ...full, CRON_SECRET: "curto" }).ready, false);
  assert.equal(
    getCartRecoveryReadiness({ ...full, STORE_TOKEN_ENCRYPTION_KEY: "", SUPABASE_SECRET_KEY: "s" }).ready,
    false,
    "chave própria: a do Supabase não assina links",
  );
});

test("sacola restaurada: abrir o link duas vezes não dobra a quantidade", () => {
  const p = product({ id: P1, stock_quantity: 5 });
  const built = buildCartLine(p, null, 2);
  assert.ok(built.ok);
  if (!built.ok) return;
  const once = upsertCartLine([], built.item);
  const twice = upsertCartLine(once, built.item);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].quantity, 2);
  const withMore = upsertCartLine([{ ...built.item, quantity: 4 }], built.item);
  assert.equal(withMore[0].quantity, 4, "fica a maior das duas, sem somar");
});

// ---------------------------------------------------------------------------------------------
// Rodada agendada (dependências falsas)

const ENV = {
  RESEND_API_KEY: "re_x", STORE_EMAIL_FROM: "loja@x.com", STORE_CART_RECOVERY_ENABLED: "true",
  CRON_SECRET: "c".repeat(32), STORE_TOKEN_ENCRYPTION_KEY: KEY,
};

function row(extra: Partial<RecoveryRow> = {}): RecoveryRow {
  return {
    id: ROW,
    organization_id: "org-a",
    email: "ana@exemplo.com",
    customer_name: "Ana",
    items: [{ productId: P1, variantId: null, quantity: 1 }],
    status: "active",
    last_activity_at: "2026-12-13T14:00:00Z",
    reminders_sent: 0,
    next_reminder_at: "2026-12-13T15:00:00Z",
    last_reminder_at: null,
    created_at: "2026-12-13T14:00:00Z",
    ...extra,
  };
}

function deps(rows: RecoveryRow[], extra: Partial<RunDeps> = {}) {
  const updates: { id: string; patch: Record<string, unknown> }[] = [];
  const sent: { to: string; subject: string; headers: Record<string, string>; text: string }[] = [];
  const d: RunDeps = {
    now: new Date("2026-12-13T16:00:00Z"),
    env: ENV,
    siteUrl: "https://loja.exemplo.com",
    listDue: async () => rows,
    loadCatalog: async () => ({ products: [product()], available: true }),
    isOptedOut: async () => false,
    hasOrderSince: async () => false,
    storeInfo: async () => ({ storeName: "SMKON", supportEmail: null }),
    send: async (m) => {
      sent.push(m);
      return { sent: true };
    },
    update: async (id, patch) => {
      updates.push({ id, patch });
      return true;
    },
    purge: async () => 0,
    ...extra,
  };
  return { d, updates, sent };
}

test("rodada: sem configuração não lê nem manda nada", async () => {
  let listed = false;
  const { d, sent } = deps([row()], { env: {}, listDue: async () => { listed = true; return []; } });
  const summary = await runCartRecovery(d);
  assert.equal(summary.status, "not_configured");
  assert.equal(listed, false);
  assert.equal(sent.length, 0);
});

test("rodada: manda o 1º lembrete com List-Unsubscribe e agenda o 2º para 24 h", async () => {
  const { d, updates, sent } = deps([row()]);
  const summary = await runCartRecovery(d);
  assert.equal(summary.status, "ok");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "ana@exemplo.com");
  assert.match(sent[0].headers["List-Unsubscribe"], /^<https:\/\/loja\.exemplo\.com\/api\/store\/cart-recovery\/opt-out\?t=/);
  assert.equal(sent[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  const token = /recuperar\?t=([^&\s]+)/.exec(sent[0].text)?.[1] ?? "";
  assert.equal(verifyRecoveryLinkToken(decodeURIComponent(token), "ana@exemplo.com", KEY), true);
  assert.deepEqual(updates[0].patch, {
    reminders_sent: 1,
    last_reminder_at: "2026-12-13T16:00:00.000Z",
    last_send_result: "sent",
    next_reminder_at: "2026-12-14T14:00:00.000Z",
  });
});

test("rodada: 2º lembrete encerra o ciclo", async () => {
  const { d, updates, sent } = deps([row({ reminders_sent: 1, next_reminder_at: "2026-12-13T15:30:00Z" })]);
  await runCartRecovery(d);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Ainda quer/);
  assert.equal(updates[0].patch.status, "expired");
  assert.equal(updates[0].patch.next_reminder_at, null);
  assert.equal(updates[0].patch.reminders_sent, 2);
});

test("rodada: quem comprou ou saiu não recebe; sacola esgotada encerra", async () => {
  const bought = deps([row()], { hasOrderSince: async () => true });
  await runCartRecovery(bought.d);
  assert.equal(bought.sent.length, 0);
  assert.equal(bought.updates[0].patch.status, "converted");

  const out = deps([row()], { isOptedOut: async () => true });
  const s = await runCartRecovery(out.d);
  assert.equal(out.sent.length, 0);
  assert.equal(out.updates[0].patch.status, "opted_out");
  assert.ok(s.status === "ok" && s.closed.opted_out === 1);

  const empty = deps([row()], { loadCatalog: async () => ({ products: [product({ stock_quantity: 0 })], available: true }) });
  await runCartRecovery(empty.d);
  assert.equal(empty.sent.length, 0);
  assert.equal(empty.updates[0].patch.status, "empty");
});

test("rodada: catálogo fora do ar não manda nem encerra; falha do provedor tenta de novo em 1 h", async () => {
  const down = deps([row(), row({ id: "66666666-6666-4666-8666-666666666666" })], { loadCatalog: async () => ({ products: [], available: false }) });
  const s1 = await runCartRecovery(down.d);
  assert.equal(down.sent.length, 0);
  assert.equal(down.updates.length, 0);
  assert.ok(s1.status === "ok" && s1.waiting === 2, "catálogo fora do ar encerra a rodada sem mexer em nada");

  const failing = deps([row()], { send: async () => ({ sent: false, reason: "provider_error" }) });
  const s2 = await runCartRecovery(failing.d);
  assert.ok(s2.status === "ok" && s2.failed === 1 && s2.sent === 0);
  assert.deepEqual(failing.updates[0].patch, { last_send_result: "provider_error", next_reminder_at: "2026-12-13T17:00:00.000Z" });

  // Falha às 21:23 de Brasília: a nova tentativa não cai às 22:23, vai para 8 h.
  const late = deps([row({ next_reminder_at: "2026-12-14T00:00:00Z" })], {
    now: new Date("2026-12-14T00:23:00Z"),
    send: async () => ({ sent: false, reason: "provider_error" }),
  });
  await runCartRecovery(late.d);
  assert.equal(late.updates[0].patch.next_reminder_at, "2026-12-14T11:00:00.000Z");

  const bad = deps([row()], { send: async () => ({ sent: false, reason: "invalid_recipient" }) });
  await runCartRecovery(bad.d);
  assert.equal(bad.updates[0].patch.status, "expired");
});
