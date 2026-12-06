import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  STUDIO_ISOLATED_SOURCES,
  STUDIO_WORKER_SCRIPT_SOURCES,
  contentSecurityPolicy,
  isStudioIsolatedPath,
  securityHeaders,
  studioIsolationHeaders,
  workerScriptHeaders,
} from "../../src/lib/http/security-headers.ts";

// Fase 0 (ADR-003): COOP/COEP só no Content Studio; nunca na loja, no checkout ou no painel.

test("headers globais não carregam COOP nem COEP", () => {
  const keys = securityHeaders().map((h) => h.key.toLowerCase());
  assert.equal(keys.includes("cross-origin-opener-policy"), false);
  assert.equal(keys.includes("cross-origin-embedder-policy"), false);
});

test("Studio recebe COOP same-origin + COEP credentialless", () => {
  const map = new Map(studioIsolationHeaders().map((h) => [h.key, h.value]));
  assert.equal(map.get("Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(map.get("Cross-Origin-Embedder-Policy"), "credentialless");
});

test("scripts estáticos (workers) recebem COEP, mas nunca COOP", () => {
  const keys = workerScriptHeaders().map((h) => h.key);
  assert.ok(keys.includes("Cross-Origin-Embedder-Policy"));
  assert.equal(keys.includes("Cross-Origin-Opener-Policy"), false);
  assert.deepEqual([...STUDIO_WORKER_SCRIPT_SOURCES], ["/_next/static/:path*"]);
});

test("escopo de isolamento: só rotas do Studio", () => {
  for (const path of ["/studio", "/studio/", "/studio/referencias", "/admin/studio", "/admin/studio/x"]) {
    assert.equal(isStudioIsolatedPath(path), true, path);
  }
  for (const path of ["/", "/loja", "/loja/checkout", "/loja/carrinho", "/painel", "/admin", "/admin/loja", "/studiox", "/api/store/checkout"]) {
    assert.equal(isStudioIsolatedPath(path), false, path);
  }
  assert.deepEqual([...STUDIO_ISOLATED_SOURCES], ["/studio", "/studio/:path*", "/admin/studio", "/admin/studio/:path*"]);
});

test("public/_headers só adiciona COEP/CORP a /_next/static e nunca COOP", () => {
  const file = readFileSync(new URL("../../public/_headers", import.meta.url), "utf8");
  const rules = file.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
  assert.equal(rules.some((line) => /cross-origin-opener-policy/i.test(line)), false);
  const paths = rules.filter((line) => !/^\s/.test(line));
  assert.deepEqual(paths, ["/_next/static/*"]);
});

test("CSP não referencia mais a Vercel", () => {
  const csp = contentSecurityPolicy({ nonce: "AAAAAAAAAAAAAAAAAAAAAA==" });
  assert.equal(/vercel/i.test(csp), false);
});

test("vercel.json não existe mais (cron migrou para Cron Trigger do Worker)", () => {
  assert.throws(() => readFileSync(new URL("../../vercel.json", import.meta.url)), /ENOENT/);
});
