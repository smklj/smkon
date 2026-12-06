import { test } from "node:test";
import assert from "node:assert/strict";
import { LOW_STOCK_THRESHOLD, UNTRACKED_MAX_QUANTITY, describeStock } from "../../src/lib/commerce/stock.ts";

const physical = (stock_quantity: number, track_inventory = true) =>
  ({ fulfillment_mode: "internal_physical" as const, track_inventory, stock_quantity });

test("estoque: não mostra número exato acima do limite de últimas unidades", () => {
  const info = describeStock(physical(18));
  assert.equal(info.state, "available");
  assert.equal(info.label, "Em estoque");
  assert.doesNotMatch(info.label, /18/);
  assert.equal(info.maxQuantity, UNTRACKED_MAX_QUANTITY);
});

test("estoque: últimas unidades e esgotado", () => {
  assert.equal(describeStock(physical(LOW_STOCK_THRESHOLD)).label, `Últimas ${LOW_STOCK_THRESHOLD} unidades`);
  assert.equal(describeStock(physical(1)).label, "Última unidade");
  assert.equal(describeStock(physical(3)).maxQuantity, 3);
  const out = describeStock(physical(0));
  assert.equal(out.state, "out");
  assert.equal(out.purchasable, false);
  assert.equal(describeStock(physical(-4)).state, "out");
  assert.equal(describeStock(physical(Number.NaN)).state, "out");
});

test("estoque: sem controle, digital e afiliado", () => {
  assert.equal(describeStock(physical(0, false)).state, "untracked");
  assert.equal(describeStock(physical(0, false)).purchasable, true);
  const digital = describeStock({ fulfillment_mode: "internal_digital", track_inventory: false, stock_quantity: 0 });
  assert.equal(digital.state, "digital");
  assert.equal(digital.maxQuantity, 1);
  const affiliate = describeStock({ fulfillment_mode: "external_affiliate", track_inventory: false, stock_quantity: 0 });
  assert.equal(affiliate.purchasable, false);
});
