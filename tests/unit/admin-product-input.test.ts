/**
 * Painel A0.1 — allowlist e validação da entrada de produto (POST/PATCH com service role).
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  derivedProductFields,
  firstError,
  parseProductCreate,
  parseProductPatch,
  productSlug,
} from "../../src/lib/admin/product-input.ts";

test("PATCH recusa campos fora da allowlist (mass assignment)", () => {
  for (const field of ["organization_id", "score", "score_reasons", "slug", "revenue_domain", "created_by", "status", "evidence"]) {
    const result = parseProductPatch({ id: "x", [field]: "qualquer" });
    assert.equal(result.ok, false, field);
    assert.match(!result.ok ? result.errors._form : "", new RegExp(field), field);
  }
});

test("PATCH permite reorganizar vitrine (fulfillment_mode), fonte e tipo com validação", () => {
  const missingLink = parseProductPatch({ id: "x", fulfillment_mode: "external_affiliate", source: "shopee" });
  assert.equal(missingLink.ok, false);
  assert.ok(!missingLink.ok && missingLink.errors.affiliate_url);

  const ok = parseProductPatch({
    id: "x",
    fulfillment_mode: "external_affiliate",
    source: "shopee",
    type: "physical",
    affiliate_url: "https://s.shopee.com.br/abc123",
    category: "Achados da Shopee",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.fulfillment_mode, "external_affiliate");
  assert.equal(ok.ok && ok.value.source, "shopee");

  const invalidSource = parseProductPatch({ id: "x", source: "desconhecida" });
  assert.equal(invalidSource.ok, false);
  assert.ok(!invalidSource.ok && invalidSource.errors.source);
});

test("PATCH aceita só o que veio, validado", () => {
  const result = parseProductPatch({ id: "x", is_published_in_store: false });
  assert.deepEqual(result, { ok: true, value: { is_published_in_store: false } });

  const price = parseProductPatch({ id: "x", price_cents: 9990, name: "  Mouse  " });
  assert.deepEqual(price, { ok: true, value: { price_cents: 9990, name: "Mouse" } });

  assert.equal(parseProductPatch({ id: "x" }).ok, false);
  assert.equal(parseProductPatch(null).ok, false);
  assert.equal(parseProductPatch([1, 2]).ok, false);
});

test("PATCH valida tipos e faixas iguais ao banco", () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ is_published_in_store: "true" }, "is_published_in_store"],
    [{ price_cents: 99.5 }, "price_cents"],
    [{ price_cents: 0 }, "price_cents"],
    [{ price_cents: -1 }, "price_cents"],
    [{ price_cents: 100_000_001 }, "price_cents"],
    [{ stock_quantity: -3 }, "stock_quantity"],
    [{ stock_quantity: null }, "stock_quantity"],
    [{ name: "   " }, "name"],
    [{ name: "x".repeat(201) }, "name"],
    [{ short_description: "x".repeat(321) }, "short_description"],
    [{ affiliate_url: "http://shopee.com.br/x" }, "affiliate_url"],
    [{ affiliate_url: "javascript:alert(1)" }, "affiliate_url"],
    [{ image_urls: "https://x.example/a.jpg" }, "image_urls"],
    [{ image_urls: ["/brand/brand-identity-board.jpg"] }, "image_urls"],
    [{ image_urls: ["//evil.example/a.jpg"] }, "image_urls"],
    [{ image_urls: ["/../etc/passwd"] }, "image_urls"],
    [{ image_urls: ["data:image/png;base64,AAAA"] }, "image_urls"],
    [{ image_urls: Array.from({ length: 13 }, (_, i) => `https://x.example/${i}.jpg`) }, "image_urls"],
    [{ digital_delivery_type: "email" }, "digital_delivery_type"],
    [{ digital_asset_path: "/etc/passwd" }, "digital_asset_path"],
    [{ digital_asset_path: "../secret/file.zip" }, "digital_asset_path"],
    [{ digital_asset_path: "org\\file.zip" }, "digital_asset_path"],
    [{ digital_external_url: "http://example.com/file" }, "digital_external_url"],
    [{ digital_external_url: "javascript:alert(1)" }, "digital_external_url"],
    [{ digital_benefits: [1, 2] }, "digital_benefits"],
    [{ height_cm: 0.0 - 1 }, "height_cm"],
    [{ weight_grams: 1.5 }, "weight_grams"],
  ];
  for (const [body, field] of cases) {
    const result = parseProductPatch({ id: "x", ...body });
    assert.equal(result.ok, false, JSON.stringify(body));
    assert.ok(!result.ok && result.errors[field], `${JSON.stringify(body)} → erro em ${field}`);
  }
});

test("preço “de” precisa ser maior que o preço (considera o atual)", () => {
  assert.equal(parseProductPatch({ id: "x", compare_at_price_cents: 5000 }, { price_cents: 5000, compare_at_price_cents: null }).ok, false);
  assert.equal(parseProductPatch({ id: "x", price_cents: 8000 }, { price_cents: 5000, compare_at_price_cents: 7000 }).ok, false);
  assert.equal(parseProductPatch({ id: "x", compare_at_price_cents: 7000 }, { price_cents: 5000, compare_at_price_cents: null }).ok, true);
  assert.deepEqual(parseProductPatch({ id: "x", compare_at_price_cents: 0 }), { ok: true, value: { compare_at_price_cents: null } });
});

test("fotos: https e caminhos do site; duplicadas saem", () => {
  const result = parseProductPatch({ id: "x", image_urls: [" https://cdn.example/a.jpg ", "/uploads/b.webp", "https://cdn.example/a.jpg"] });
  assert.deepEqual(result, { ok: true, value: { image_urls: ["https://cdn.example/a.jpg", "/uploads/b.webp"] } });
  assert.deepEqual(parseProductPatch({ id: "x", image_urls: [] }), { ok: true, value: { image_urls: [] } });
});

test("entrega digital: aceita caminho relativo seguro no Storage e URL https externa", () => {
  const ok = parseProductPatch({
    id: "x",
    digital_delivery_type: "file",
    digital_asset_path: "org-123/pacote-pdv-v2.zip",
    digital_external_url: "https://downloads.example.com/acesso",
  });
  assert.deepEqual(ok, {
    ok: true,
    value: {
      digital_delivery_type: "file",
      digital_asset_path: "org-123/pacote-pdv-v2.zip",
      digital_external_url: "https://downloads.example.com/acesso",
    },
  });
});

test("cadastro: obrigatórios, modo válido, afiliado com link", () => {
  const missing = parseProductCreate({});
  assert.equal(missing.ok, false);
  assert.ok(!missing.ok && missing.errors.name && missing.errors.price_cents);

  assert.equal(parseProductCreate({ name: "A", price_cents: 100, fulfillment_mode: "dropship" }).ok, false);
  const aff = parseProductCreate({ name: "Achado", price_cents: 1990, fulfillment_mode: "external_affiliate" });
  assert.ok(!aff.ok && aff.errors.affiliate_url);
  assert.equal(parseProductCreate({ name: "A", price_cents: 100, score: 9 }).ok, false);
  assert.equal(parseProductCreate({ name: "A", price_cents: 100, image_url: "x" }).ok, false);

  const ok = parseProductCreate({ name: "Mouse gamer", price_cents: 12990, stock_quantity: 5, image_urls: [] });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.fulfillment_mode, "internal_physical");
  assert.match(firstError({ name: "Nome: obrigatório." }), /Nome/);
});

test("domínio de receita derivado do modo (afiliado nunca vira venda própria)", () => {
  assert.equal(derivedProductFields("external_affiliate").revenue_domain, "affiliate");
  assert.equal(derivedProductFields("internal_physical").revenue_domain, "owned_sales");
  assert.equal(derivedProductFields("internal_digital").revenue_domain, "owned_sales");
  assert.equal(derivedProductFields("internal_digital").type, "digital");
  // Valores do enum smkon_revenue_domain (migration 20261117183000).
  for (const mode of ["external_affiliate", "internal_physical", "internal_digital"] as const) {
    assert.ok(["paid_media", "owned_sales", "affiliate"].includes(derivedProductFields(mode).revenue_domain));
  }
});

test("slug legível com sufixo seguro", () => {
  assert.equal(productSlug("Mouse Gamer Ação!", "AB12CD-ZZ"), "mouse-gamer-acao-ab12cd");
  assert.equal(productSlug("!!!", "x"), "produto-x");
  assert.ok(productSlug("a".repeat(200), "123456").length <= 87);
});
