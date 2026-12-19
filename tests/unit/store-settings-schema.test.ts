import assert from "node:assert/strict";
import test from "node:test";
import { parseStoreSettingsPatch } from "../../src/lib/commerce/store-settings.ts";

test("store_settings: valida e aceita patch parcial sem sobrescrever campos omitidos", () => {
  const res = parseStoreSettingsPatch({
    store_name: "  SMKON Oficial  ",
    shipping_origin_cep: "01001-000",
    max_interest_free_installments: 6,
    min_installment_cents: 1000,
    legal_business_name: "SMKON Tecnologia LTDA",
    legal_document: "12.345.678/0001-99",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.store_name, "SMKON Oficial");
    assert.equal(res.value.shipping_origin_cep, "01001000");
    assert.equal(res.value.max_interest_free_installments, 6);
    assert.equal(res.value.min_installment_cents, 1000);
    assert.equal(res.value.legal_business_name, "SMKON Tecnologia LTDA");
    assert.equal("hero_banners" in res.value, false, "campos não enviados não devem aparecer no patch");
  }
});

test("store_settings: rejeita campos desconhecidos, CEP inválido, URL javascript: e cores inválidas", () => {
  const unknown = parseStoreSettingsPatch({ organization_id: "hack", store_name: "X" });
  assert.equal(unknown.ok, false);

  const badCep = parseStoreSettingsPatch({ shipping_origin_cep: "123" });
  assert.equal(badCep.ok, false);

  const xssLogo = parseStoreSettingsPatch({ logo_url: "javascript:alert(1)" });
  assert.equal(xssLogo.ok, false);

  const badColor = parseStoreSettingsPatch({ primary_color: "red" });
  assert.equal(badColor.ok, false);

  const badInstallments = parseStoreSettingsPatch({ max_interest_free_installments: 1 });
  assert.equal(badInstallments.ok, false);
});

test("store_settings: valida categories_nav e hero_banners com segurança de URL e slug", () => {
  const ok = parseStoreSettingsPatch({
    categories_nav: [{ id: "cat-1", name: "Periféricos", slug: "perifericos" }],
    hero_banners: [
      {
        id: "b1",
        title: "Coleção Oficial",
        cta_text: "Ver catálogo",
        cta_href: "/loja/produtos",
        image_url: "https://cdn.example.com/hero.webp",
        active: true,
      },
    ],
  });
  assert.equal(ok.ok, true);

  const badSlug = parseStoreSettingsPatch({
    categories_nav: [{ id: "cat-1", name: "Periféricos", slug: "Slug Inválido!" }],
  });
  assert.equal(badSlug.ok, false);
});
