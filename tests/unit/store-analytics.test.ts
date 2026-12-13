import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ATTRIBUTION_WINDOW_DAYS,
  classifyTraffic,
  hostFromReferrer,
  mergeAttribution,
  parseStoredAttribution,
  readUtm,
  sanitizeOrderAttribution,
  sanitizeTouch,
  sanitizeUtmValue,
  touchFromLanding,
  type AttributionTouch,
} from "../../src/lib/analytics/attribution.ts";
import {
  CONSENT_MAX_AGE_DAYS,
  consentFromChoice,
  effectiveConsent,
  parseConsent,
  readCookie,
  serializeConsent,
  serverMayRecordMeasurement,
} from "../../src/lib/analytics/consent.ts";
import {
  SESSION_ID_PATTERN,
  attributionColumns,
  isUuid,
  parseClientEventRequest,
  purchaseEventIdFromHash,
  revenueChannelForFulfillment,
} from "../../src/lib/analytics/events.ts";
import { aggregateFunnel, type FunnelRow } from "../../src/lib/analytics/funnel.ts";

const NOW = new Date("2026-12-13T12:00:00.000Z");
const SITE = "loja.smkon.com.br";
const utm = (over: Partial<Record<string, string | null>> = {}) => ({
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  utm_content: null,
  ...over,
});

// ---------------------------------------------------------------- UTM e origem

test("UTM: saneada, source/medium em minúsculas, campanha preserva caixa, vazio vira null", () => {
  const params = new URLSearchParams("utm_source=Instagram&utm_medium=%20Social%20&utm_campaign=Natal%202026&utm_content=&x=1");
  assert.deepEqual(readUtm(params), {
    utm_source: "instagram",
    utm_medium: "social",
    utm_campaign: "Natal 2026",
    utm_content: null,
  });
  assert.equal(sanitizeUtmValue("a<script>b"), "a script b");
  assert.equal(sanitizeUtmValue("x".repeat(400))?.length, 150);
  assert.equal(sanitizeUtmValue(42), null);
});

test("origem: mídia paga, afiliado, e-mail, social, busca, referência e direto", () => {
  assert.equal(classifyTraffic({ utm: utm({ utm_medium: "cpc", utm_source: "google" }), referrerHost: null }), "paid_media");
  assert.equal(classifyTraffic({ utm: utm({ utm_medium: "paid_social" }), referrerHost: null }), "paid_media");
  assert.equal(classifyTraffic({ utm: utm(), referrerHost: "google.com.br", paidClickId: true }), "paid_media");
  assert.equal(classifyTraffic({ utm: utm({ utm_medium: "afiliado" }), referrerHost: null }), "affiliate");
  assert.equal(classifyTraffic({ utm: utm({ utm_medium: "newsletter" }), referrerHost: null }), "email");
  assert.equal(classifyTraffic({ utm: utm({ utm_medium: "social", utm_source: "instagram" }), referrerHost: null }), "social");
  assert.equal(classifyTraffic({ utm: utm({ utm_source: "tiktok" }), referrerHost: null }), "social");
  assert.equal(classifyTraffic({ utm: utm({ utm_source: "parceiro-x" }), referrerHost: null }), "referral");
  assert.equal(classifyTraffic({ utm: utm(), referrerHost: "google.com.br" }), "organic_search");
  assert.equal(classifyTraffic({ utm: utm(), referrerHost: "l.instagram.com" }), "social");
  assert.equal(classifyTraffic({ utm: utm(), referrerHost: "blog.exemplo.com" }), "referral");
  assert.equal(classifyTraffic({ utm: utm(), referrerHost: null }), "direct");
});

test("referrer: só http(s), sem www", () => {
  assert.equal(hostFromReferrer("https://www.Google.com.br/search?q=x"), "google.com.br");
  assert.equal(hostFromReferrer("android-app://com.instagram.android"), null);
  assert.equal(hostFromReferrer("lixo"), null);
});

test("toque: chegada com UTM grava caminho sem query; navegação interna não é toque", () => {
  const touch = touchFromLanding({
    url: `https://${SITE}/loja/produtos/teclado?utm_source=instagram&utm_medium=social&utm_content=peca-123&gclid=abc`,
    referrer: "https://l.instagram.com/",
    siteHost: SITE,
    now: NOW,
  });
  assert.equal(touch?.utm_content, "peca-123");
  assert.equal(touch?.landing_path, "/loja/produtos/teclado");
  assert.equal(touch?.referrer_host, "l.instagram.com");
  assert.equal(touch?.traffic_type, "social", "utm_medium social vence o gclid");

  assert.equal(
    touchFromLanding({ url: `https://${SITE}/loja/carrinho`, referrer: `https://${SITE}/loja`, siteHost: SITE, now: NOW }),
    null,
  );
  const direct = touchFromLanding({ url: `https://${SITE}/`, referrer: "", siteHost: SITE, now: NOW });
  assert.equal(direct?.traffic_type, "direct");
});

const touchOf = (traffic: AttributionTouch["traffic_type"], at: Date, over: Partial<AttributionTouch> = {}): AttributionTouch => ({
  ...utm(),
  traffic_type: traffic,
  landing_path: "/",
  referrer_host: null,
  touched_at: at.toISOString(),
  ...over,
});

test("atribuição: primeiro toque fica, último não direto vence, direto não apaga campanha", () => {
  const social = touchOf("social", new Date("2026-12-01T10:00:00Z"), { utm_source: "instagram" });
  const paid = touchOf("paid_media", new Date("2026-12-10T10:00:00Z"), { utm_source: "meta", utm_medium: "cpc" });
  const direct = touchOf("direct", NOW);
  let stored = mergeAttribution(null, social, NOW);
  assert.equal(stored?.first.utm_source, "instagram");
  stored = mergeAttribution(stored, paid, NOW);
  assert.equal(stored?.first.utm_source, "instagram");
  assert.equal(stored?.last.utm_source, "meta");
  stored = mergeAttribution(stored, direct, NOW);
  assert.equal(stored?.last.utm_source, "meta", "visita direta não apaga a campanha");
  assert.deepEqual(mergeAttribution(stored, null, NOW), stored, "navegação interna não muda nada");
});

test("atribuição: vence depois de 30 dias e o próximo toque recomeça do zero", () => {
  const old = touchOf("social", new Date(NOW.getTime() - (ATTRIBUTION_WINDOW_DAYS + 1) * 86_400_000), { utm_source: "instagram" });
  const stored = { v: 1 as const, first: old, last: old };
  assert.equal(parseStoredAttribution(JSON.stringify(stored), NOW), null);
  const fresh = touchOf("email", NOW, { utm_source: "news" });
  const merged = mergeAttribution(stored, fresh, NOW);
  assert.equal(merged?.first.utm_source, "news");
});

test("atribuição: armazenamento corrompido ou com campo inválido é descartado", () => {
  assert.equal(parseStoredAttribution("{nao json", NOW), null);
  assert.equal(parseStoredAttribution(JSON.stringify({ v: 2 }), NOW), null);
  assert.equal(sanitizeTouch({ traffic_type: "tv", touched_at: NOW.toISOString() }), null);
  const t = sanitizeTouch({ traffic_type: "social", touched_at: NOW.toISOString(), referrer_host: "evil.com/<x>", landing_path: "javascript:x" });
  assert.equal(t?.referrer_host, null);
  assert.equal(t?.landing_path, null);
});

test("pedido: sem medição permitida não leva origem nenhuma, mesmo se o navegador mandar", () => {
  const raw = { measurement: false, session_id: "abcdefghijklmnop", last: touchOf("paid_media", NOW) };
  assert.deepEqual(sanitizeOrderAttribution(raw, SESSION_ID_PATTERN), { session_id: null, first: null, last: null, measurement: false });
  const ok = sanitizeOrderAttribution({ measurement: true, session_id: "abcdefghijklmnop", last: touchOf("paid_media", NOW) }, SESSION_ID_PATTERN);
  assert.equal(ok.measurement, true);
  assert.equal(ok.last?.traffic_type, "paid_media");
  assert.equal(sanitizeOrderAttribution({ measurement: true, session_id: "joao@x.com" }, SESSION_ID_PATTERN).session_id, null);
  assert.deepEqual(attributionColumns(null).traffic_type, "unknown");
});

// ---------------------------------------------------------------- consentimento

test("consentimento: ida e volta pelo cookie, versão e validade de 12 meses", () => {
  const accepted = consentFromChoice("accept_all", NOW);
  const raw = serializeConsent(accepted);
  assert.match(raw, /^1\.m1\.k1\.\d+\.a$/);
  assert.deepEqual(parseConsent(raw, NOW), accepted);
  const prefs = consentFromChoice({ measurement: true, marketing: false }, NOW);
  assert.deepEqual(parseConsent(serializeConsent(prefs), NOW), prefs);
  const later = new Date(NOW.getTime() + (CONSENT_MAX_AGE_DAYS + 1) * 86_400_000);
  assert.equal(parseConsent(raw, later), null, "vencido: pergunta de novo");
  assert.equal(parseConsent(raw.replace(/^1/, "2"), NOW), null, "outra versão: pergunta de novo");
  assert.equal(parseConsent("1.m1.k1.abc.a", NOW), null);
});

test("consentimento: sem escolha mede só o próprio (salvo GPC) e nunca terceiros", () => {
  assert.deepEqual(effectiveConsent(null, { gpc: false }), { decided: false, measurement: true, marketing: false });
  assert.deepEqual(effectiveConsent(null, { gpc: true }), { decided: false, measurement: false, marketing: false });
  const rejected = consentFromChoice("reject_all", NOW);
  assert.deepEqual(effectiveConsent(rejected, { gpc: false }), { decided: true, measurement: false, marketing: false });
  const accepted = consentFromChoice("accept_all", NOW);
  assert.deepEqual(effectiveConsent(accepted, { gpc: true }), { decided: true, measurement: true, marketing: true }, "escolha explícita vale");
});

test("consentimento: servidor respeita cookie de recusa e GPC", () => {
  const rejected = serializeConsent(consentFromChoice("reject_all", NOW));
  assert.equal(readCookie(`a=1; smkon_consent=${rejected}; b=2`, "smkon_consent"), rejected);
  assert.equal(serverMayRecordMeasurement({ cookieHeader: `smkon_consent=${rejected}`, secGpc: null, now: NOW }), false);
  assert.equal(serverMayRecordMeasurement({ cookieHeader: null, secGpc: "1", now: NOW }), false);
  assert.equal(serverMayRecordMeasurement({ cookieHeader: null, secGpc: null, now: NOW }), true);
});

// ---------------------------------------------------------------- contrato de evento

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const VARIANT = "22222222-2222-4222-8222-222222222222";
const EVENT = "33333333-3333-4333-8333-333333333333";

test("evento: contrato aceita os três do navegador e recusa purchase vindo dele", () => {
  const ok = parseClientEventRequest({
    event_id: EVENT.toUpperCase(),
    event_name: "add_to_cart",
    session_id: "abcdefghijklmnop",
    items: [{ product_id: PRODUCT, variant_id: VARIANT, quantity: 2 }],
    touch: null,
  });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.event_id, EVENT);
    assert.equal(ok.value.items[0].quantity, 2);
  }
  const purchase = parseClientEventRequest({ event_id: EVENT, event_name: "purchase", session_id: "abcdefghijklmnop", items: [] });
  assert.equal(purchase.ok ? "" : purchase.code, "purchase_server_only");
});

test("evento: recusa fora do contrato (nome, id, sessão, itens, quantidade)", () => {
  const base = { event_id: EVENT, event_name: "view_item", session_id: "abcdefghijklmnop", items: [{ product_id: PRODUCT }] };
  const code = (raw: unknown) => {
    const r = parseClientEventRequest(raw);
    return r.ok ? "ok" : r.code;
  };
  assert.equal(code(base), "ok");
  assert.equal(code({ ...base, event_name: "page_view" }), "unknown_event");
  assert.equal(code({ ...base, event_id: "1" }), "invalid_event_id");
  assert.equal(code({ ...base, session_id: "joao@email.com" }), "invalid_session");
  assert.equal(code({ ...base, items: [{ product_id: PRODUCT }, { product_id: PRODUCT }] }), "invalid_items", "view_item é de 1 produto");
  assert.equal(code({ ...base, items: [{ product_id: "demo-1" }] }), "invalid_items");
  assert.equal(code({ ...base, event_name: "add_to_cart", items: [{ product_id: PRODUCT, quantity: 101 }] }), "invalid_items");
  assert.equal(code({ ...base, event_name: "begin_checkout", items: Array.from({ length: 31 }, () => ({ product_id: PRODUCT })) }), "invalid_items");
  assert.equal(code([]), "invalid_body");
});

test("evento: canal de receita separa venda própria de afiliado", () => {
  assert.equal(revenueChannelForFulfillment("internal_physical"), "own");
  assert.equal(revenueChannelForFulfillment("internal_digital"), "own");
  assert.equal(revenueChannelForFulfillment("external_affiliate"), "affiliate");
});

test("purchase: event_id derivado do pedido é UUID estável", () => {
  const a = purchaseEventIdFromHash("f".repeat(64));
  assert.ok(isUuid(a));
  assert.equal(a, purchaseEventIdFromHash("f".repeat(64)));
  assert.notEqual(a, purchaseEventIdFromHash("e".repeat(64)));
  assert.equal(a[14], "8");
});

// ---------------------------------------------------------------- leitura do funil (Painel)

const row = (over: Partial<FunnelRow>): FunnelRow => ({
  event_name: "view_item",
  session_id: "s1",
  value_cents: null,
  revenue_channel: "own",
  traffic_type: "direct",
  utm_campaign: null,
  order_id: null,
  ...over,
});

test("funil: conversão por sessão, receita só de purchase, separada por canal e origem", () => {
  const rows: FunnelRow[] = [
    row({ session_id: "s1", traffic_type: "social" }),
    row({ session_id: "s1", traffic_type: "social" }),
    row({ session_id: "s2" }),
    row({ session_id: "s3", revenue_channel: "affiliate" }),
    row({ event_name: "add_to_cart", session_id: "s1", value_cents: 25000, traffic_type: "social" }),
    row({ event_name: "begin_checkout", session_id: "s1", value_cents: 25000, traffic_type: "social" }),
    row({ event_name: "purchase", session_id: "s1", value_cents: 26500, order_id: "o1", traffic_type: "social", utm_campaign: "natal" }),
    row({ event_name: "purchase", session_id: "s1", value_cents: 26500, order_id: "o1", traffic_type: "social", utm_campaign: "natal" }),
    row({ event_name: "purchase", session_id: null, value_cents: 9000, order_id: "o2", traffic_type: "unknown" }),
  ];
  const report = aggregateFunnel(rows);
  assert.deepEqual(report.steps.map((s) => [s.name, s.events, s.sessions]), [
    ["view_item", 4, 3],
    ["add_to_cart", 1, 1],
    ["begin_checkout", 1, 1],
    ["purchase", 3, 1],
  ]);
  assert.equal(report.orders, 2, "pedido repetido conta uma vez");
  assert.deepEqual(report.revenueByChannel, { own: 35500, affiliate: 0, media: 0 });
  assert.equal(report.byTraffic.social.revenue_cents, 26500);
  assert.equal(report.byTraffic.unknown.orders, 1);
  assert.equal(report.conversion.view_to_cart, 1 / 3);
  assert.equal(report.conversion.checkout_to_purchase, 1);
  assert.deepEqual(report.topCampaigns, [{ utm_campaign: "natal", orders: 1, revenue_cents: 26500 }]);
});

test("funil: sem dados não divide por zero", () => {
  const report = aggregateFunnel([]);
  assert.equal(report.conversion.view_to_purchase, null);
  assert.equal(report.orders, 0);
});
