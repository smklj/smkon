import assert from "node:assert/strict";
import test from "node:test";
import { centsToBRLInput, parseBRLToCents } from "../../src/components/admin/store/money.ts";

test("parseBRLToCents converte valores BRL para centavos inteiros exatos sem float", () => {
  assert.equal(parseBRLToCents("149,90"), 14990);
  assert.equal(parseBRLToCents("1.299,99"), 129999);
  assert.equal(parseBRLToCents("R$ 19,90"), 1990);
  assert.equal(parseBRLToCents("50"), 5000);
  assert.equal(parseBRLToCents("19.90"), 1990);
  assert.equal(parseBRLToCents("0,05"), 5);
  assert.equal(parseBRLToCents("-10,00"), null);
  assert.equal(parseBRLToCents("abc"), null);
  assert.equal(parseBRLToCents(""), null);
});

test("centsToBRLInput formata centavos inteiros para input BRL", () => {
  assert.equal(centsToBRLInput(14990), "149,90");
  assert.equal(centsToBRLInput(129999), "1.299,99");
  assert.equal(centsToBRLInput(0), "");
  assert.equal(centsToBRLInput(null), "");
});
