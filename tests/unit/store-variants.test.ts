import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOptionAxes,
  findVariant,
  galleryForVariant,
  hasVariants,
  initialSelection,
  missingAxes,
  selectOption,
  variantInStock,
  variantLabel,
  variantPriceRange,
  variantPricing,
  type ProductVariant,
} from "../../src/lib/commerce/variants.ts";

const names = ["Cor", "Tamanho"];

function v(id: string, values: string[], stock: number, extra: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id,
    option_values: values,
    sku: `SKU-${id}`,
    price_cents: null,
    compare_at_price_cents: null,
    stock_quantity: stock,
    image_url: null,
    position: Number(id.replace(/\D/g, "")) || 0,
    is_active: true,
    ...extra,
  };
}

const variants: ProductVariant[] = [
  v("v1", ["Preto", "P"], 0),
  v("v2", ["Preto", "M"], 3),
  v("v3", ["Preto", "G"], 1, { price_cents: 8500, compare_at_price_cents: 9900 }),
  v("v4", ["Branco", "M"], 2, { image_url: "/img/branco.jpg" }),
  v("v5", ["Branco", "G"], 0),
  v("v6", ["Azul", "M"], 9, { is_active: false }),
];

test("variações: produto sem eixos não tem variação", () => {
  assert.equal(hasVariants([]), false);
  assert.equal(hasVariants(null), false);
  assert.equal(hasVariants(names), true);
});

test("variações: combinação exata, incompleta e inativa", () => {
  assert.equal(findVariant(variants, names, ["Preto", "M"])?.id, "v2");
  assert.equal(findVariant(variants, names, ["Preto", null]), null);
  assert.equal(findVariant(variants, names, ["Azul", "M"]), null, "variação inativa não vende");
  assert.equal(findVariant(variants, names, ["Branco", "P"]), null, "combinação inexistente");
});

test("variações: eixos na ordem de cadastro, inativa some", () => {
  const axes = buildOptionAxes(names, variants, [null, null], true);
  assert.deepEqual(axes.map((a) => a.name), names);
  assert.deepEqual(axes[0].values.map((x) => x.value), ["Preto", "Branco"]);
  assert.deepEqual(axes[1].values.map((x) => x.value), ["P", "M", "G"]);
});

test("variações: esgotado riscado e inexistente indisponível conforme a outra escolha", () => {
  const afterPreto = buildOptionAxes(names, variants, ["Preto", null], true)[1].values;
  assert.deepEqual(
    afterPreto.map((x) => [x.value, x.state]),
    [["P", "out"], ["M", "available"], ["G", "available"]],
  );
  const afterBranco = buildOptionAxes(names, variants, ["Branco", null], true)[1].values;
  assert.deepEqual(
    afterBranco.map((x) => [x.value, x.state]),
    [["P", "unavailable"], ["M", "available"], ["G", "out"]],
  );
  // Sem controle de estoque, nenhuma combinação existente aparece esgotada.
  const untracked = buildOptionAxes(names, variants, ["Branco", null], false)[1].values;
  assert.equal(untracked.find((x) => x.value === "G")?.state, "available");
});

test("variações: valor do eixo fica esgotado só quando todas as combinações dele esgotaram", () => {
  const onlyOut = [v("a1", ["Verde", "P"], 0), v("a2", ["Verde", "M"], 0), v("a3", ["Rosa", "P"], 4)];
  const colors = buildOptionAxes(names, onlyOut, [null, null], true)[0].values;
  assert.deepEqual(colors.map((x) => [x.value, x.state]), [["Verde", "out"], ["Rosa", "available"]]);
});

test("variações: escolha inicial pela URL, variação única ou nenhuma", () => {
  assert.deepEqual(initialSelection(names, variants, "v4"), ["Branco", "M"]);
  assert.deepEqual(initialSelection(names, variants, "v6"), [null, null], "inativa na URL é ignorada");
  assert.deepEqual(initialSelection(names, variants, "nao-existe"), [null, null]);
  assert.deepEqual(initialSelection(names, [v("u1", ["Preto", "M"], 1)]), ["Preto", "M"]);
});

test("variações: trocar um eixo limpa só o que ficou impossível", () => {
  assert.deepEqual(selectOption(names, variants, ["Preto", "M"], 0, "Branco"), ["Branco", "M"]);
  assert.deepEqual(selectOption(names, variants, ["Preto", "P"], 0, "Branco"), ["Branco", null]);
  assert.deepEqual(selectOption(names, variants, ["Preto", "G"], 1, null), ["Preto", null]);
});

test("variações: preço da variação, faixa e rótulo", () => {
  const product = { price_cents: 8000, compare_at_price_cents: null };
  assert.deepEqual(variantPricing(product, variants[1]), product, "sem preço próprio usa o do produto");
  assert.deepEqual(variantPricing(product, variants[2]), { price_cents: 8500, compare_at_price_cents: 9900 });
  assert.deepEqual(variantPricing(product, null), product);
  assert.deepEqual(variantPriceRange(product, variants, 2), { minCents: 8000, maxCents: 8500 });
  assert.deepEqual(variantPriceRange(product, [], 2), { minCents: 8000, maxCents: 8000 });
  assert.equal(variantLabel(names, ["Preto", "G"]), "Cor: Preto · Tamanho: G");
  assert.deepEqual(missingAxes(names, ["Preto", null]), ["Tamanho"]);
});

test("variações: estoque e foto da variação", () => {
  assert.equal(variantInStock(variants[0], true), false);
  assert.equal(variantInStock(variants[0], false), true);
  assert.equal(variantInStock({ ...variants[1], stock_quantity: Number.NaN }, true), false);
  assert.deepEqual(galleryForVariant(["/a.jpg", "/img/branco.jpg"], variants[3]), ["/img/branco.jpg", "/a.jpg"]);
  assert.deepEqual(galleryForVariant(["/a.jpg"], variants[1]), ["/a.jpg"]);
  assert.deepEqual(galleryForVariant(["/a.jpg"], null), ["/a.jpg"]);
});
