import assert from "node:assert/strict";
import test from "node:test";
import {
  affiliatePlatformMeta,
  isAffiliateProduct,
  resolveAffiliatePlatform,
  storefrontSectionFor,
} from "../../src/lib/commerce/affiliate.ts";

test("detecta afiliado por fulfillment_mode, source shopee, revenue_domain ou categoria Achados da Shopee", () => {
  assert.equal(isAffiliateProduct({ fulfillment_mode: "external_affiliate" }), true);
  assert.equal(isAffiliateProduct({ fulfillment_mode: "internal_physical", source: "shopee" }), true);
  assert.equal(isAffiliateProduct({ fulfillment_mode: "internal_physical", revenue_domain: "affiliate" }), true);
  assert.equal(isAffiliateProduct({ fulfillment_mode: "internal_physical", category: "Achados da Shopee" }), true);
  assert.equal(isAffiliateProduct({ fulfillment_mode: "internal_physical", source: "smkon_store", category: "Produtos Físicos" }), false);
  assert.equal(isAffiliateProduct({ fulfillment_mode: "internal_digital", source: "smkon_store", category: "Infoprodutos" }), false);
});

test("resolve plataforma e textos corretos para Shopee e outras plataformas", () => {
  const shopee = affiliatePlatformMeta({ fulfillment_mode: "external_affiliate", source: "shopee", affiliate_url: "https://s.shopee.com.br/xyz" });
  assert.equal(shopee.platform, "shopee");
  assert.equal(shopee.ctaLabel, "Ver na loja da Shopee");

  const hotmart = affiliatePlatformMeta({ fulfillment_mode: "external_affiliate", source: "hotmart", affiliate_url: "https://pay.hotmart.com/abc" });
  assert.equal(hotmart.platform, "hotmart");
  assert.equal(hotmart.ctaLabel, "Ver na loja oficial");

  assert.equal(resolveAffiliatePlatform({ affiliate_url: "https://shp.ee/abc" }), "shopee");
  assert.equal(resolveAffiliatePlatform({ source: "kiwify" }), "kiwify");
  assert.equal(resolveAffiliatePlatform({ source: "other" }), "external");
  assert.equal(affiliatePlatformMeta({ source: "other" }).ctaLabel, "Acessar oferta");
});

test("classifica corretamente nas 3 vitrines canônicas", () => {
  assert.equal(storefrontSectionFor({ fulfillment_mode: "internal_physical", source: "shopee" }), "afiliado");
  assert.equal(storefrontSectionFor({ fulfillment_mode: "internal_digital", source: "smkon_store" }), "digital");
  assert.equal(storefrontSectionFor({ fulfillment_mode: "internal_physical", source: "smkon_store" }), "fisico");
});
