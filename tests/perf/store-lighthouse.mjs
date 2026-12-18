// Relatório Lighthouse da loja (L6, informativo — não reprova o build). Perfil mobile padrão:
// Moto G Power, 4G lenta, CPU 4x, throttling SIMULADO (Lantern, o mesmo do PageSpeed Insights).
// O portão do CI é tests/perf/store-budget.mjs (navegador real com rede e CPU limitadas); este
// relatório mostra a nota e o LCP que o PageSpeed daria, para acompanhar a distância da meta.
// Por que não é o portão: o modelo pessimista do Lantern soma todo JS pedido antes do LCP
// (~210 KB do framework), mesmo quando a foto já foi pintada no navegador real.
//
// Uso (servidor já rodando; catálogo demo porque o CI não tem banco):
//   npm run build && STORE_DEMO_CATALOG=1 npx next start -p 3100 &
//   npm install --no-save --no-package-lock lighthouse@12.8.2   # se não estiver no NODE_PATH
//   node tests/perf/store-lighthouse.mjs [resultado.json]
//
// Chromium: o do Playwright (NODE_PATH ou `npm install --no-save playwright`) ou CHROME_PATH.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "noop.js"));
const here = path.dirname(fileURLToPath(import.meta.url));
const budget = JSON.parse(readFileSync(path.join(here, "store-budget.json"), "utf8"));
const BASE = (process.env.STORE_PERF_BASE || "http://localhost:3100").replace(/\/+$/, "");
const outFile = process.argv[2] || null;

async function load(name) {
  // ESM do lighthouse/chrome-launcher, achado pelo node_modules do projeto ou pelo NODE_PATH.
  const resolved = require.resolve(name, { paths: [process.cwd(), ...(process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean)] });
  return import(pathToFileURL(resolved).href);
}

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    const { chromium } = require(require.resolve("playwright", { paths: [process.cwd(), ...(process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean)] }));
    return chromium.executablePath();
  } catch {
    throw new Error("Chromium não encontrado: instale playwright (npm install --no-save playwright) ou defina CHROME_PATH.");
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const { default: lighthouse } = await load("lighthouse");
const chromeLauncher = await load("chrome-launcher");

const chrome = await chromeLauncher.launch({
  chromePath: chromePath(),
  chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});

const results = [];
let failures = 0;

try {
  for (const target of budget.pages) {
    const url = `${BASE}${target.path}`;
    // Aquecimento: a primeira requisição de cada rota abre conexões e caches do servidor.
    await (await fetch(url)).text();

    const runs = [];
    for (let i = 0; i < (budget.runs || 3); i++) {
      const { lhr } = await lighthouse(url, {
        port: chrome.port,
        output: "json",
        logLevel: "error",
        onlyCategories: ["performance"],
        // Perfil mobile padrão do Lighthouse (emulação + throttling simulado); só o idioma muda.
        locale: "pt-BR",
      });
      if (lhr.runtimeError) throw new Error(`${url}: ${lhr.runtimeError.code} ${lhr.runtimeError.message}`);
      const items = lhr.audits["resource-summary"]?.details?.items ?? [];
      const bytes = (type) => (items.find((it) => it.resourceType === type)?.transferSize ?? 0) / 1024;
      runs.push({
        lcp: lhr.audits["largest-contentful-paint"].numericValue,
        cls: lhr.audits["cumulative-layout-shift"].numericValue,
        tbt: lhr.audits["total-blocking-time"].numericValue,
        score: Math.round((lhr.categories.performance.score ?? 0) * 100),
        jsKb: bytes("script"),
        totalKb: bytes("total"),
        lcpElement:
          lhr.audits["largest-contentful-paint-element"]?.details?.items?.[0]?.items?.[0]?.node?.selector ??
          lhr.audits["largest-contentful-paint-element"]?.details?.items?.[0]?.node?.selector ??
          null,
        errors: (lhr.audits["errors-in-console"]?.details?.items ?? []).map((it) => `${it.source}: ${it.description}`),
      });
    }

    const row = {
      name: target.name,
      path: target.path,
      lcpMs: Math.round(median(runs.map((r) => r.lcp))),
      cls: Number(median(runs.map((r) => r.cls)).toFixed(4)),
      tbtMs: Math.round(median(runs.map((r) => r.tbt))),
      score: median(runs.map((r) => r.score)),
      jsKb: Math.round(median(runs.map((r) => r.jsKb))),
      totalKb: Math.round(median(runs.map((r) => r.totalKb))),
      lcpElement: runs[runs.length - 1].lcpElement,
      consoleErrors: [...new Set(runs.flatMap((r) => r.errors))],
    };
    const checks = [
      [row.lcpMs > 0, `LCP medido (${row.lcpMs} ms)`],
      [row.lcpMs <= target.lcpMs, `LCP ${row.lcpMs} ms ≤ ${target.lcpMs} ms`],
      [row.cls <= target.cls, `CLS ${row.cls} ≤ ${target.cls}`],
      [!target.maxJsKb || row.jsKb <= target.maxJsKb, `JS ${row.jsKb} KB ≤ ${target.maxJsKb || "∞"} KB`],
      [!target.maxTotalKb || row.totalKb <= target.maxTotalKb, `total ${row.totalKb} KB ≤ ${target.maxTotalKb || "∞"} KB`],
      [row.consoleErrors.length === 0, `sem erro de console${row.consoleErrors.length ? ": " + row.consoleErrors.join(" | ").slice(0, 300) : ""}`],
    ];
    console.log(`\n${target.name} — ${target.path}  (nota ${row.score}, TBT ${row.tbtMs} ms, LCP em ${row.lcpElement ?? "?"})`);
    for (const [ok, msg] of checks) {
      console.log(`  ${ok ? "ok   " : "ACIMA"} ${msg}`);
      if (!ok) failures++;
    }
    results.push(row);
  }
} finally {
  await chrome.kill();
}

if (outFile) writeFileSync(outFile, JSON.stringify({ base: BASE, measuredAt: new Date().toISOString(), results }, null, 2) + "\n");
console.log(
  failures
    ? `\n${failures} item(ns) acima da meta no Lighthouse simulado (informativo; o portão é store-budget.mjs).`
    : "\nLighthouse simulado dentro da meta.",
);
process.exit(0);
