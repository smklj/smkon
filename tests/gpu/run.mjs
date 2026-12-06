#!/usr/bin/env node
/**
 * Teste de GPU do compositor do Content Studio (M1) num Chromium de verdade.
 *
 *   npm run test:gpu                 → imagens douradas (16 modos × 2 espaços + grupo, rotação, xadrez, P3, JPEG)
 *   npm run test:gpu -- --bench      → também mede o motor completo (50 camadas, arrasto, exportação 4K/8K)
 *   npm run test:gpu -- --out <dir>  → grava medições (JSON) e capturas nessa pasta
 *
 * Empacota tests/gpu/harness com o Vite, serve com COOP/COEP (como /studio, ADR-003) e
 * compara a saída do WebGL2 com a folha dourada da referência em CPU. Precisa do pacote
 * `playwright` com Chromium (no CI: o mesmo passo de instalação do job de E2E).
 */
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const args = process.argv.slice(2);
const bench = args.includes("--bench");
const ui = args.includes("--ui");
const browserIndex = args.indexOf("--browser");
/** chromium (padrão; Chrome e Edge), firefox ou webkit (motor do Safari). */
const browserName = browserIndex >= 0 ? args[browserIndex + 1] : "chromium";
const outIndex = args.indexOf("--out");
const outDir = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : null;

/** Tolerância por canal (0–255): meio-float no acumulador + filtro do upload pré-multiplicado. */
const TOLERANCE = 3;
/**
 * Paridade com o SVG do editor v1 nos templates oficiais: só bordas antisserrilhadas podem
 * diferir (o SVG desenha a página de uma vez; o motor desenha camada por camada).
 */
const PARITY_MEAN = 0.5;
/**
 * % de pixels com diferença > 16 e diferença máxima permitidas. A máxima é de pixel isolado de
 * borda (cobertura do antisserrilhado que vira de lado); o que mede fidelidade é média e %.
 */
const PARITY_PCT = 0.05;
const PARITY_MAX = 96;

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright");
  } catch {
    const globalRoot = execSync("npm root -g").toString().trim();
    return require(path.join(globalRoot, "playwright"));
  }
}

async function bundle() {
  const dist = path.join(root, "test-results", "gpu-harness");
  await rm(dist, { recursive: true, force: true });
  await build({
    configFile: false,
    logLevel: "warn",
    root: path.join(here, "harness"),
    base: "./",
    plugins: [react()],
    resolve: {
      alias: [
        { find: /^next\/link$/, replacement: path.join(here, "harness/next-link.tsx") },
        { find: /^@\//, replacement: `${path.join(root, "src")}/` },
      ],
    },
    build: {
      outDir: dist,
      emptyOutDir: true,
      minify: false,
      target: "es2022",
      rollupOptions: { input: { index: path.join(here, "harness/index.html"), lab: path.join(here, "harness/lab.html") } },
    },
    worker: { format: "es" },
  });
  return dist;
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

function serve(dist) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const file = path.join(dist, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname));
    if (!file.startsWith(dist)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream",
        // Mesmo isolamento de /studio (ADR-003).
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "credentialless",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function compareGolden(page) {
  const { decodePng } = await import(path.join(root, "tests/helpers/png.ts"));
  const { sceneFromSheet } = await import(path.join(root, "tests/golden/studio/scenes.ts"));
  const sheet = decodePng(await readFile(path.join(root, "tests/golden/studio/studio-compositor.png")));
  const result = await page.evaluate(() => window.smkonGpu.golden());
  const rows = [];
  let failed = 0;
  result.scenes.forEach((scene, index) => {
    const expected = sceneFromSheet(sheet, index);
    let maxDiff = 0;
    let over = 0;
    for (let i = 0; i < expected.length; i += 4) {
      let px = 0;
      for (let c = 0; c < 4; c++) px = Math.max(px, Math.abs(expected[i + c] - scene.pixels[i + c]));
      maxDiff = Math.max(maxDiff, px);
      if (px > TOLERANCE) over++;
    }
    const pass = over === 0 && scene.working === (scene.name.startsWith("linear") || scene.name === "p3-linear" ? "linear" : "srgb");
    if (!pass) failed++;
    rows.push({ scene: scene.name, maxDiff, pixelsOver: over, pass });
  });
  // Cache do fundo tem de ser bit a bit igual ao quadro desenhado inteiro.
  for (const row of result.cache) {
    const pass = row.maxDiff === 0 && row.hitUsedCache && !row.missUsedCache;
    if (!pass) failed++;
    rows.push({ scene: `cache/${row.name}`, maxDiff: row.maxDiff, pixelsOver: row.maxDiff, pass });
  }
  return { capabilities: result.capabilities, tolerance: TOLERANCE, failed, rows };
}

async function main() {
  if (outDir) await mkdir(outDir, { recursive: true });
  const dist = await bundle();
  const server = await serve(dist);
  const { port } = server.address();
  const playwright = loadPlaywright();
  if (!["chromium", "firefox", "webkit"].includes(browserName)) throw new Error(`Navegador desconhecido: ${browserName}`);
  // Firefox sem GPU (CI/headless) desliga o WebGL por lista de bloqueio; força o renderizador de software.
  const launchOptions = browserName === "firefox" ? { firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.disabled": false } } : {};
  const browser = await playwright[browserName].launch(launchOptions);
  const report = { date: new Date().toISOString(), browser: browserName, version: browser.version() };
  let exitCode = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    page.on("pageerror", (err) => errors.push(String(err)));
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector("body[data-ready='1']", { state: "attached" });

    report.golden = await compareGolden(page);
    console.log(`${browserName} ${report.version} · GPU: ${report.golden.capabilities.renderer} · meio-float: ${report.golden.capabilities.floatTargets}`);
    for (const row of report.golden.rows) console.log(`${row.pass ? "ok  " : "FAIL"} ${row.scene.padEnd(22)} máx. diferença ${row.maxDiff} (pixels acima de ${TOLERANCE}: ${row.pixelsOver})`);
    console.log(`Imagens douradas: ${report.golden.rows.length - report.golden.failed}/${report.golden.rows.length} dentro da tolerância.`);
    if (report.golden.failed) exitCode = 1;

    report.parity = await page.evaluate(() => window.smkonGpu.parity());
    for (const row of report.parity) {
      const pass = row.meanDiff <= PARITY_MEAN && row.pctOver16 <= PARITY_PCT && row.maxDiff <= PARITY_MAX;
      row.pass = pass;
      if (!pass) exitCode = 1;
      console.log(`${pass ? "ok  " : "FAIL"} paridade ${row.name.padEnd(36)} ${row.size}  diferença média ${row.meanDiff.toFixed(3)}  pixels > 16: ${row.pctOver16.toFixed(3)}%  máx. ${row.maxDiff}`);
    }

    if (bench) {
      report.bench = [];
      for (const worker of [true, false]) {
        const opened = await page.evaluate((o) => window.smkonGpu.open(o), { layers: 50, worker, cssWidth: 720, dpr: 1 });
        const drag = await page.evaluate(() => window.smkonGpu.drag(5));
        const entry = { opened, drag };
        if (worker) {
          if (outDir) await page.locator("#host").screenshot({ path: path.join(outDir, "motor-50-camadas.png") });
          entry.export4k = await page.evaluate(() => window.smkonGpu.exportImage(3840, "png"));
          entry.export8k = await page.evaluate(() => window.smkonGpu.exportImage(8192, "png"));
          entry.export8kJpeg = await page.evaluate(() => window.smkonGpu.exportImage(8192, "jpeg"));
        }
        report.bench.push(entry);
        console.log(JSON.stringify(entry, null, 2));
      }
      await page.evaluate(() => window.smkonGpu.close());
      report.photo8k = await page.evaluate(() => window.smkonGpu.photo8k());
      console.log(JSON.stringify(report.photo8k));
      // Gradiente vermelho → azul: o centro da foto (cover) é ~(128, 0, 127).
      const [r, g, b] = report.photo8k.center;
      if (Math.abs(r - 128) > 4 || g > 2 || Math.abs(b - 127) > 4) {
        console.log("FAIL foto 8K: cor do centro inesperada", report.photo8k.center);
        exitCode = 1;
      }
    }
    if (ui && outDir) {
      // Tela real do motor (mesmo componente e CSS) em 1440 px e 390 px.
      for (const [label, viewport] of [["1440", { width: 1440, height: 1100 }], ["390", { width: 390, height: 844 }]]) {
        const lab = await browser.newPage({ viewport, deviceScaleFactor: 1 });
        lab.on("console", (msg) => msg.type() === "error" && errors.push(`[lab ${label}] ${msg.text()}`));
        lab.on("pageerror", (err) => errors.push(`[lab ${label}] ${String(err)}`));
        await lab.goto(`http://127.0.0.1:${port}/lab.html`);
        await lab.waitForSelector(".motor-caps .badge-ok", { timeout: 30_000 });
        await lab.waitForFunction(() => document.querySelector(".motor-stats dd")?.textContent !== "—", null, { timeout: 30_000 });
        await lab.waitForTimeout(1500);
        // Seleciona a camada do meio pelo painel e mostra o contorno.
        await lab.locator(".motor-layer-name").nth(20).click();
        await lab.waitForTimeout(400);
        await lab.screenshot({ path: path.join(outDir, `motor-${label}.png`), fullPage: true });
        await lab.close();
      }
    }
    report.consoleErrors = errors;
    if (errors.length) {
      console.log("Erros no console:", errors);
      exitCode = 1;
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (outDir) {
    await writeFile(path.join(outDir, `gpu-report-${browserName}.json`), JSON.stringify(report, null, 2));
  }
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
