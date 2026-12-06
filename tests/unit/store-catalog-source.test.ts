import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackCatalogSource, isDemoCatalogEnabled, isDemoProductId } from "../../src/lib/store/catalog-source.ts";
import { galleryImages, wrapIndex, zoomOrigin } from "../../src/lib/store/gallery.ts";

test("catálogo: demo nunca liga sozinho em produção", () => {
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "production" }), false);
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "production", SMKON_ENV: "production" }), false);
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "production", SMKON_ENV: "" }), false, "SMKON_ENV vazia não libera o demo");
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "production", STORE_DEMO_CATALOG: "1" }), true);
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "development" }), true);
  assert.equal(isDemoCatalogEnabled({ NODE_ENV: "development", STORE_DEMO_CATALOG: "0" }), false);
});

test("catálogo: sem demo, vazio é vazio e erro é indisponível", () => {
  assert.equal(fallbackCatalogSource("no_rows", false), "empty");
  assert.equal(fallbackCatalogSource("query_error", false), "unavailable");
  assert.equal(fallbackCatalogSource("no_client", false), "unavailable");
  assert.equal(fallbackCatalogSource("no_rows", true), "demo");
  assert.equal(isDemoProductId("demo-kb-01"), true);
  assert.equal(isDemoProductId("3f7c"), false);
});

test("galeria: índice circular, origem do zoom e lista limpa", () => {
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(2, 0), 0);
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.deepEqual(zoomOrigin(300, 150, rect), { x: 50, y: 50 });
  assert.deepEqual(zoomOrigin(0, 999, rect), { x: 0, y: 100 });
  assert.deepEqual(zoomOrigin(10, 10, { left: 0, top: 0, width: 0, height: 0 }), { x: 50, y: 50 });
  assert.deepEqual(galleryImages(["a.jpg", " ", "a.jpg", "b.jpg", ""]), ["a.jpg", "b.jpg"]);
});
