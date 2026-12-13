// Orçamento de performance da loja (L6) — portão do CI. Mede LCP e CLS no navegador real
// (PerformanceObserver), em celular emulado com a rede e a CPU do perfil mobile do Lighthouse
// aplicadas pelo DevTools: 412x823 @1,75, 150 ms de RTT, 1,6 Mbit/s de descida (×0,9),
// 750 kbit/s de subida (×0,9), CPU 4x mais lenta. Mediana de N cargas frias, sem cache.
// Falha (exit 1) se alguma página passar do limite de tests/perf/store-budget.json.
// Grátis: Chromium do Playwright, sem serviço externo. O relatório Lighthouse (simulado,
// informativo) fica em tests/perf/store-lighthouse.mjs.
//
// Uso (servidor já rodando; catálogo demo porque o CI não tem banco):
//   npm run build && STORE_DEMO_CATALOG=1 npx next start -p 3100 &
//   node tests/perf/store-budget.mjs [resultado.json]
//   STORE_PERF_BASE=http://localhost:3000 node tests/perf/store-budget.mjs
//
// Playwright vem do NODE_PATH (contêiner) ou de `npm install --no-save playwright` (CI).
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "noop.js"));
const { chromium } = require(
  require.resolve("playwright", { paths: [process.cwd(), ...(process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean)] }),
);

const here = path.dirname(fileURLToPath(import.meta.url));
const budget = JSON.parse(readFileSync(path.join(here, "store-budget.json"), "utf8"));
const BASE = (process.env.STORE_PERF_BASE || "http://localhost:3100").replace(/\/+$/, "");
const outFile = process.argv[2] || null;

const DEVICE = {
  viewport: { width: 412, height: 823 },
  deviceScaleFactor: 1.75,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  locale: "pt-BR",
};
const NETWORK = {
  offline: false,
  latency: 150,
  downloadThroughput: Math.round(((1.6 * 1024 * 1024) / 8) * 0.9),
  uploadThroughput: Math.round(((750 * 1024) / 8) * 0.9),
};
const CPU_SLOWDOWN = 4;

// Observadores instalados antes de qualquer script da página.
function installObservers() {
  const perf = { lcp: 0, lcpElement: null, shifts: [] };
  /** @type {any} */ (window).__storePerf = perf;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      perf.lcp = entry.startTime;
      const el = /** @type {any} */ (entry).element;
      perf.lcpElement = el ? `${el.tagName.toLowerCase()}${el.classList?.[0] ? "." + el.classList[0] : ""}` : null;
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const shift = /** @type {any} */ (entry);
      if (!shift.hadRecentInput) perf.shifts.push({ t: shift.startTime, v: shift.value });
    }
  }).observe({ type: "layout-shift", buffered: true });
}

/** CLS do Core Web Vitals: maior janela de sessão (intervalo < 1 s, janela ≤ 5 s). */
function sessionCls(shifts) {
  let max = 0;
  let current = 0;
  let start = -Infinity;
  let last = -Infinity;
  for (const { t, v } of [...shifts].sort((a, b) => a.t - b.t)) {
    if (t - last > 1000 || t - start > 5000) {
      start = t;
      current = 0;
    }
    current += v;
    last = t;
    max = Math.max(max, current);
  }
  return max;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function measure(browser, url) {
  const context = await browser.newContext(DEVICE);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", NETWORK);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });

  const types = new Map();
  let jsBytes = 0;
  let totalBytes = 0;
  cdp.on("Network.responseReceived", (e) => types.set(e.requestId, e.type));
  cdp.on("Network.loadingFinished", (e) => {
    totalBytes += e.encodedDataLength;
    if (types.get(e.requestId) === "Script") jsBytes += e.encodedDataLength;
  });
  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  await page.addInitScript(installObservers);
  const response = await page.goto(url, { waitUntil: "load", timeout: 90_000 });
  if (!response || !response.ok()) throw new Error(`${url} respondeu ${response?.status()}`);
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const { lcp, lcpElement } = await page.evaluate(() => {
    const perf = /** @type {any} */ (window).__storePerf;
    return { lcp: perf.lcp, lcpElement: perf.lcpElement };
  });

  // Rola até o fim e volta: pega deslocamento de conteúdo que chega tarde (imagem lazy, prateleira).
  await page.evaluate(async () => {
    const step = Math.round(innerHeight * 0.8);
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 250));
    }
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 400));
  });
  const shifts = await page.evaluate(() => /** @type {any} */ (window).__storePerf.shifts);
  await context.close();
  return { lcp, lcpElement, cls: sessionCls(shifts), jsKb: jsBytes / 1024, totalKb: totalBytes / 1024, consoleErrors };
}

const browser = await chromium.launch();
const results = [];
let failures = 0;

try {
  for (const target of budget.pages) {
    const url = `${BASE}${target.path}`;
    // Aquecimento: a primeira requisição de cada rota abre conexões e caches do servidor.
    await (await fetch(url)).text();
    const runs = [];
    for (let i = 0; i < (budget.runs || 3); i++) runs.push(await measure(browser, url));

    const row = {
      name: target.name,
      path: target.path,
      lcpMs: Math.round(median(runs.map((r) => r.lcp))),
      lcpRunsMs: runs.map((r) => Math.round(r.lcp)),
      cls: Number(median(runs.map((r) => r.cls)).toFixed(4)),
      jsKb: Math.round(median(runs.map((r) => r.jsKb))),
      totalKb: Math.round(median(runs.map((r) => r.totalKb))),
      lcpElement: runs[runs.length - 1].lcpElement,
      consoleErrors: [...new Set(runs.flatMap((r) => r.consoleErrors))],
    };
    const checks = [
      [row.lcpMs > 0, `LCP medido (${row.lcpRunsMs.join(", ")} ms)`],
      [row.lcpMs <= target.lcpMs, `LCP ${row.lcpMs} ms ≤ ${target.lcpMs} ms`],
      [row.cls <= target.cls, `CLS ${row.cls} ≤ ${target.cls}`],
      [!target.maxJsKb || row.jsKb <= target.maxJsKb, `JS ${row.jsKb} KB ≤ ${target.maxJsKb || "∞"} KB`],
      [!target.maxTotalKb || row.totalKb <= target.maxTotalKb, `total ${row.totalKb} KB ≤ ${target.maxTotalKb || "∞"} KB`],
      [row.consoleErrors.length === 0, `sem erro de console${row.consoleErrors.length ? ": " + row.consoleErrors.join(" | ").slice(0, 300) : ""}`],
    ];
    console.log(`\n${target.name} — ${target.path} (LCP em ${row.lcpElement ?? "?"})`);
    for (const [ok, msg] of checks) {
      console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`);
      if (!ok) failures++;
    }
    results.push(row);
  }
} finally {
  await browser.close();
}

if (outFile) writeFileSync(outFile, JSON.stringify({ base: BASE, measuredAt: new Date().toISOString(), results }, null, 2) + "\n");
console.log(failures ? `\n${failures} verificação(ões) fora do orçamento.` : "\nOrçamento de performance respeitado.");
process.exit(failures ? 1 : 0);
