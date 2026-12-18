import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDeliveryEmail,
  deliveryExpiresAt,
  DIGITAL_DELIVERY_MAX_DOWNLOADS,
  downloadUrl,
  effectiveExpiry,
  evaluateDownloadAccess,
  resolveDigitalSource,
  safeAssetPath,
  type DeliveryRecord,
} from "../../src/lib/commerce/digital-delivery.ts";
import { getStoreEmailStatus, sendStoreEmail } from "../../src/lib/store/email.ts";
import { getCheckoutReadiness } from "../../src/lib/store/checkout-readiness.ts";

const NOW = new Date("2026-12-12T12:00:00Z");
const paid = { status: "paid", payment_status: "approved" };
const delivery = (extra: Partial<DeliveryRecord> = {}): DeliveryRecord => ({
  created_at: "2026-12-10T12:00:00Z",
  expires_at: "2027-01-09T12:00:00Z",
  revoked_at: null,
  download_count: 0,
  max_downloads: 10,
  ...extra,
});

test("validade: 30 dias da aprovação; sem data gravada, criação + 30 dias", () => {
  assert.equal(deliveryExpiresAt(NOW), "2027-01-11T12:00:00.000Z");
  assert.equal(effectiveExpiry({ created_at: "2026-12-01T00:00:00Z", expires_at: null }), "2026-12-31T00:00:00.000Z");
  assert.equal(effectiveExpiry({ created_at: "x", expires_at: "2027-01-01T00:00:00Z" }), "2027-01-01T00:00:00.000Z");
});

test("acesso liberado conta o uso que vai acontecer", () => {
  const ok = evaluateDownloadAccess(delivery({ download_count: 3 }), paid, NOW);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.remaining, 6);
});

test("sem pagamento aprovado não baixa, mesmo com status do pedido 'paid'", () => {
  const r = evaluateDownloadAccess(delivery(), { status: "paid", payment_status: "pending" }, NOW);
  assert.deepEqual([r.ok, !r.ok && r.code, !r.ok && r.status], [false, "payment_required", 403]);
});

test("reembolso, revogação, prazo e limite bloqueiam com o motivo certo", () => {
  const refunded = evaluateDownloadAccess(delivery(), { status: "paid", payment_status: "refunded" }, NOW);
  assert.equal(!refunded.ok && refunded.code, "refunded");
  const cancelledInPanel = evaluateDownloadAccess(delivery(), { status: "cancelled", payment_status: "approved" }, NOW);
  assert.equal(!cancelledInPanel.ok && cancelledInPanel.code, "refunded", "pedido cancelado no painel e pago depois não entrega");
  const refundedStatus = evaluateDownloadAccess(delivery(), { status: "refunded", payment_status: "approved" }, NOW);
  assert.equal(refundedStatus.ok, false);
  const revoked = evaluateDownloadAccess(delivery({ revoked_at: "2026-12-11T00:00:00Z" }), paid, NOW);
  assert.equal(!revoked.ok && revoked.code, "revoked");
  const expired = evaluateDownloadAccess(delivery({ expires_at: "2026-12-12T12:00:00Z" }), paid, NOW);
  assert.deepEqual([!expired.ok && expired.code, !expired.ok && expired.status], ["expired", 410]);
  const legacyExpired = evaluateDownloadAccess(delivery({ created_at: "2026-10-01T00:00:00Z", expires_at: null }), paid, NOW);
  assert.equal(!legacyExpired.ok && legacyExpired.code, "expired", "entrega antiga sem prazo não vale para sempre");
  const limit = evaluateDownloadAccess(delivery({ download_count: 10 }), paid, NOW);
  assert.deepEqual([!limit.ok && limit.code, !limit.ok && limit.status], ["limit_reached", 429]);
});

test("origem do produto: arquivo > link https > instruções > nada", () => {
  assert.deepEqual(resolveDigitalSource({ digital_asset_path: "org/ebook.pdf", digital_external_url: "https://x.com" }), {
    kind: "file",
    path: "org/ebook.pdf",
  });
  assert.deepEqual(resolveDigitalSource({ digital_external_url: "https://cursos.exemplo.com/acesso" }), {
    kind: "link",
    url: "https://cursos.exemplo.com/acesso",
  });
  assert.deepEqual(resolveDigitalSource({ digital_external_url: "http://inseguro.com" }), { kind: "missing" });
  assert.deepEqual(resolveDigitalSource({ digital_external_url: "javascript:alert(1)" }), { kind: "missing" });
  assert.deepEqual(resolveDigitalSource({ digital_instructions: "  Acesse com o e-mail da compra.  " }), {
    kind: "instructions",
    text: "Acesse com o e-mail da compra.",
  });
  assert.deepEqual(resolveDigitalSource({}), { kind: "missing" });
  // Arquivo fora do diretório da organização não sai; cai no link, se houver.
  assert.deepEqual(resolveDigitalSource({ digital_asset_path: "org-b/x.pdf" }, "org-a"), { kind: "missing" });
  assert.deepEqual(resolveDigitalSource({ digital_asset_path: "org-a/x.pdf" }, "org-a"), { kind: "file", path: "org-a/x.pdf" });
  assert.deepEqual(resolveDigitalSource({ digital_asset_path: "org-a/x.pdf" }, ""), { kind: "missing" }, "sem organização, sem arquivo");
  assert.deepEqual(resolveDigitalSource({ digital_asset_path: "org-b/x.pdf", digital_external_url: "https://a.com/" }, "org-a"), {
    kind: "link",
    url: "https://a.com/",
  });
  assert.deepEqual(resolveDigitalSource(null), { kind: "missing" });
});

test("caminho do Storage: recusa travessia e caminho absoluto", () => {
  assert.equal(safeAssetPath("org-1/pack v2.zip"), "org-1/pack v2.zip");
  assert.equal(safeAssetPath("../segredo.pdf"), null);
  assert.equal(safeAssetPath("/etc/passwd"), null);
  assert.equal(safeAssetPath("a\\b.pdf"), null);
  assert.equal(safeAssetPath("a/b<script>.pdf"), null);
});

test("e-mail da entrega: link com token, prazo, limite e HTML escapado", () => {
  const token = "a".repeat(48);
  const mail = buildDeliveryEmail({
    orderCode: "SMK-ABC12",
    customerName: "Ana <b>Souza</b>",
    siteUrl: "https://loja.exemplo.com/",
    items: [{ productName: "Pack <Planilhas>", token }],
    expiresAt: "2027-01-11T12:00:00.000Z",
    maxDownloads: DIGITAL_DELIVERY_MAX_DOWNLOADS,
  });
  assert.equal(mail.subject, "Pedido SMK-ABC12: seu download está liberado");
  assert.ok(mail.text.includes(`https://loja.exemplo.com/api/store/download/${token}`));
  assert.ok(mail.text.includes("11/01/2027"));
  assert.ok(mail.text.includes("10 vezes"));
  assert.ok(mail.html.includes("Pack &lt;Planilhas&gt;"));
  assert.ok(!mail.html.includes("<b>Souza"));
  assert.equal(downloadUrl("https://x.com//", "t"), "https://x.com/api/store/download/t");
});

test("e-mail: sem chave fica 'aguardando configuração' e não chama o provedor", async () => {
  assert.deepEqual(getStoreEmailStatus({}), { configured: false, provider: null, missing: ["RESEND_API_KEY", "STORE_EMAIL_FROM"] });
  let called = false;
  const r = await sendStoreEmail(
    { to: "a@b.com", subject: "s", html: "h", text: "t" },
    { env: {}, fetchImpl: (async () => { called = true; return new Response("{}"); }) as typeof fetch },
  );
  assert.deepEqual(r, { sent: false, reason: "not_configured" });
  assert.equal(called, false);
});

test("e-mail: com chave chama a API do Resend e trata erro do provedor", async () => {
  const env = { RESEND_API_KEY: "re_test", STORE_EMAIL_FROM: "SMKON <loja@exemplo.com>" };
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
  const okFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).Authorization) });
    return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
  }) as unknown as typeof fetch;
  const ok = await sendStoreEmail({ to: "ana@exemplo.com", subject: "s", html: "h", text: "t" }, { env, fetchImpl: okFetch });
  assert.deepEqual(ok, { sent: true, id: "em_1" });
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].auth, "Bearer re_test");
  assert.deepEqual(calls[0].body.to, ["ana@exemplo.com"]);

  const badFetch = (async () => new Response("quota", { status: 429 })) as unknown as typeof fetch;
  const bad = await sendStoreEmail({ to: "ana@exemplo.com", subject: "s", html: "h", text: "t" }, { env, fetchImpl: badFetch });
  assert.deepEqual(bad, { sent: false, reason: "provider_error", detail: "HTTP 429" });

  const invalid = await sendStoreEmail({ to: "sem-arroba", subject: "s", html: "h", text: "t" }, { env, fetchImpl: okFetch });
  assert.deepEqual(invalid, { sent: false, reason: "invalid_recipient" });
});

test("prontidão do checkout: só sim/não, a partir das variáveis", () => {
  assert.deepEqual(getCheckoutReadiness({}), {
    payment: { ready: false },
    shipping: { live: false },
    email: { ready: false },
  });
  assert.deepEqual(
    getCheckoutReadiness({
      MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-x",
      MERCADO_PAGO_WEBHOOK_SECRET: "s",
      MELHOR_ENVIO_TOKEN: "t",
      RESEND_API_KEY: "re",
      STORE_EMAIL_FROM: "loja@x.com",
    }),
    { payment: { ready: true }, shipping: { live: true }, email: { ready: true } },
  );
  assert.equal(getCheckoutReadiness({ MERCADO_PAGO_ACCESS_TOKEN: "   " }).payment.ready, false);
});
