#!/usr/bin/env node
/**
 * Teste de interação e medição do Editor PRO (Marco M2) num navegador de verdade.
 *
 *   node tests/gpu/workspace.mjs                 → roteiro completo (zoom ancorado, pan, encaixe, histórico,
 *                                                  nuvem do M2.2 contra a nuvem em memória: fila, offline, conflito,
 *                                                  paleta, menu de contexto, guias, autosave + recarga, versões,
 *                                                  atalho personalizado, exportação) e medições
 *   node tests/gpu/workspace.mjs --out <pasta>   → grava relatório JSON e capturas (1440 px e 390 px)
 *   node tests/gpu/workspace.mjs --browser webkit
 *
 * Mídia da biblioteca (M2.3): um "Storage" de teste em outra origem (CORS, sem CORP, recusa URL
 * vencida com HTTP 400) serve PNGs gerados aqui; a biblioteca em memória (tests/support/memory-media.ts)
 * assina as URLs.
 *
 * Empacota tests/gpu/harness/editor.html com o Vite (o mesmo componente e CSS da rota
 * /studio/editor, sem login), serve com COOP/COEP (ADR-003) e roda no Playwright.
 */
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const args = process.argv.slice(2);
const browserIndex = args.indexOf("--browser");
const browserName = browserIndex >= 0 ? args[browserIndex + 1] : "chromium";
const outIndex = args.indexOf("--out");
const outDir = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : null;

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright");
  } catch {
    return require(path.join(execSync("npm root -g").toString().trim(), "playwright"));
  }
}

async function bundle() {
  const dist = path.join(root, "test-results", "workspace-harness");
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
    build: { outDir: dist, emptyOutDir: true, minify: false, target: "es2022", rollupOptions: { input: { editor: path.join(here, "harness/editor.html") } } },
    worker: { format: "es" },
  });
  return dist;
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

function serve(dist) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const file = path.join(dist, url.pathname === "/" ? "editor.html" : decodeURIComponent(url.pathname));
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream",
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

// ---- PNG mínimo (gerar imagens de teste e ler a exportação sem dependência) ------------------

function encodePng(width, height, pixel) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
      raw[o++] = a;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Lê um PNG RGBA de 8 bits (o que o compositor exporta) e devolve o pixel pedido. */
function pngPixel(buffer, px, py) {
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!channels || buffer[24] !== 8) throw new Error(`PNG não suportado no teste (tipo ${colorType}, ${buffer[24]} bits)`);
  const parts = [];
  for (let o = 8; o < buffer.length; ) {
    const len = buffer.readUInt32BE(o);
    const type = buffer.toString("latin1", o + 4, o + 8);
    if (type === "IDAT") parts.push(buffer.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const prev = Buffer.alloc(stride);
  const line = Buffer.alloc(stride);
  for (let y = 0; y <= py; y++) {
    const base = y * (stride + 1);
    const filter = raw[base];
    for (let i = 0; i < stride; i++) {
      const x = raw[base + 1 + i];
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v = x;
      if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      line[i] = v & 255;
    }
    line.copy(prev);
  }
  return { width, height, rgba: [...line.subarray(px * channels, px * channels + channels)] };
}

const TEST_IMAGES = {
  // Retângulo 2:1 rosa (com borda branca para ver o encaixe), opaco.
  "produto-rosa.png": () => encodePng(2400, 1200, (x, y) => (x < 24 || y < 24 || x >= 2376 || y >= 1176 ? [255, 255, 255, 255] : [224, 48, 106, 255])),
  "fundo-azul.png": () => encodePng(1600, 1600, () => [32, 96, 224, 255]),
  // Círculo verde sobre transparência.
  "selo-transparente.png": () => encodePng(600, 600, (x, y) => ((x - 300) ** 2 + (y - 300) ** 2 < 250 ** 2 ? [40, 200, 90, 255] : [0, 0, 0, 0])),
  "foto-retrato.png": () => encodePng(900, 1600, () => [240, 192, 32, 255]),
  // Foto 8K (7680×4320) em degradê: mede download, decodificação e desenho no pior caso do motor.
  "foto-8k.png": () => encodePng(7680, 4320, (x, y) => [Math.round((x * 255) / 7679), Math.round((y * 255) / 4319), 128, 255]),
};

/** "Storage" de teste: outra origem, CORS liberado, sem CORP, URL vencida → 400 (como o Supabase). */
function serveStorage() {
  const files = new Map(Object.entries(TEST_IMAGES).map(([name, make]) => [name, make()]));
  const log = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const name = decodeURIComponent(url.pathname.slice(1));
    const headers = { "Access-Control-Allow-Origin": "*" };
    const exp = Number(url.searchParams.get("exp"));
    const status = !files.has(name) ? 404 : !exp || Date.now() > exp ? 400 : 200;
    log.push({ name, status, at: Date.now() });
    if (status !== 200) return res.writeHead(status, { ...headers, "Content-Type": "application/json" }).end(JSON.stringify({ error: status === 400 ? "InvalidJWT" : "not_found" }));
    res.writeHead(200, { ...headers, "Content-Type": "image/png", "Cache-Control": "private, max-age=600" });
    res.end(files.get(name));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, log, sizes: Object.fromEntries([...files].map(([name, data]) => [name, data.length])) })));
}

/** Cor do pixel da tela (o compositor desenha num canvas do Worker: lê pela captura). */
async function screenPixel(page, x, y) {
  const buffer = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return pngPixel(buffer, 0, 0).rgba;
}

const near = (rgb, target, tolerance = 24) => target.every((value, i) => Math.abs(rgb[i] - value) <= tolerance);

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Onde o documento inteiro está na tela (borda desenhada pela sobreposição, mesmo fora da área). */
async function docRect(page) {
  return page.evaluate(() => {
    const frame = document.querySelector(".ws-doc-frame");
    const area = document.querySelector(".ws-area").getBoundingClientRect();
    const n = (name) => Number(frame.getAttribute(name));
    return { x: area.x + n("x") + 0.5, y: area.y + n("y") + 0.5, width: n("width") - 1, height: n("height") - 1 };
  });
}

async function zoomValue(page) {
  return page.locator(".ws-zoom").inputValue();
}

async function fieldValue(page, label) {
  return Number(await page.locator(".ws-dock-right .ws-field", { hasText: new RegExp(`^${label}`) }).locator("input").first().inputValue());
}

async function waitSaved(page) {
  await page.waitForFunction(() => document.querySelector(".ws-save")?.className.includes("ws-save-salvo"), null, { timeout: 15_000 });
}

async function layerCount(page) {
  return page.locator(".ws-dock-left .ws-layer").count();
}

async function openSource(page, label) {
  await page.getByRole("button", { name: "Projetos" }).click();
  await page.locator(".ws-source-grid button", { hasText: label }).first().click();
  await page.waitForFunction(() => document.querySelector(".ws-canvas-host canvas")?.style.width, null, { timeout: 15_000 });
  await page.waitForTimeout(600);
}

/** Pan (botão do meio), zoom (Ctrl + roda) ou arrasto de camada por `seconds` s, com a taxa de quadros do status. */
async function benchInPage(page, kind, seconds) {
  return page.evaluate(
    async ({ kind, seconds }) => {
      const area = document.querySelector(".ws-area");
      const surface = document.querySelector(".ws-surface");
      const r = area.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const status = () => Number(document.querySelector(".ws-status-right")?.textContent?.match(/(\d+) quadros/)?.[1] ?? NaN);
      const opts = (x, y, extra = {}) => ({ clientX: x, clientY: y, pointerId: 7, pointerType: "mouse", isPrimary: true, bubbles: true, cancelable: true, ...extra });
      if (kind === "pan") surface.dispatchEvent(new PointerEvent("pointerdown", opts(cx, cy, { button: 1, buttons: 4 })));
      if (kind === "drag") surface.dispatchEvent(new PointerEvent("pointerdown", opts(cx, cy, { button: 0, buttons: 1 })));
      const samples = [];
      let events = 0;
      const t0 = performance.now();
      let lastSample = t0;
      await new Promise((resolve) => {
        const step = (now) => {
          const t = (now - t0) / 1000;
          if (t >= seconds) return resolve();
          if (kind === "zoom") area.dispatchEvent(new WheelEvent("wheel", { clientX: cx, clientY: cy, deltaY: t < seconds / 2 ? -6 : 6, ctrlKey: true, bubbles: true, cancelable: true }));
          else window.dispatchEvent(new PointerEvent("pointermove", opts(cx + 160 * Math.cos(t * 3), cy + 120 * Math.sin(t * 3), { buttons: kind === "pan" ? 4 : 1 })));
          events++;
          if (t > 1 && now - lastSample >= 500) {
            samples.push(status());
            lastSample = now;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      if (kind !== "zoom") window.dispatchEvent(new PointerEvent("pointerup", opts(cx, cy, { button: kind === "pan" ? 1 : 0 })));
      const sorted = [...samples].sort((a, b) => a - b);
      return { seconds, eventosPorSegundo: Math.round(events / seconds), quadrosPorSegundo: { amostras: samples, mediana: sorted[Math.floor(sorted.length / 2)], minimo: sorted[0] } };
    },
    { kind, seconds },
  );
}

async function cloudState(page) {
  return page.locator(".ws-cloud").first().getAttribute("data-state");
}

async function waitCloud(page, state, timeout = 20_000) {
  await page.waitForFunction((wanted) => document.querySelector(".ws-cloud")?.getAttribute("data-state") === wanted, state, { timeout });
}

/** Projeto aberto no editor (o id fica no localStorage do editor), como está na nuvem de teste. */
async function cloudRow(page) {
  return page.evaluate(() => {
    const row = window.__nuvem.rows.get(JSON.parse(localStorage.getItem("smkon.studio.ultimoProjeto")));
    return row ? { id: row.id, version: row.version, nodes: JSON.parse(row.document).pages[0].nodes.length, name: row.name } : null;
  });
}

/** Grava "por outra aba/dispositivo" na nuvem de teste: tira a última camada da página 1. */
async function remoteDrop(page) {
  return page.evaluate(() => {
    const row = window.__nuvem.rows.get(JSON.parse(localStorage.getItem("smkon.studio.ultimoProjeto")));
    const doc = JSON.parse(row.document);
    doc.pages[0].nodes = doc.pages[0].nodes.slice(0, -1);
    return window.__nuvem.remoteEdit(row.id, { document: JSON.stringify(doc) }).version;
  });
}

async function drawRect(page, at) {
  const r = await docRect(page);
  const z = r.width / 1080;
  await page.keyboard.press("r");
  await page.mouse.move(r.x + at * z, r.y + at * z);
  await page.mouse.down();
  await page.mouse.move(r.x + (at + 120) * z, r.y + (at + 90) * z, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press("v");
}

async function cloudChecks(browser, port, errors, shot) {
  const measures = {};
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("console", (msg) => msg.type() === "error" && errors.push(`[nuvem] ${msg.text()}`));
  page.on("pageerror", (err) => errors.push(`[nuvem] ${String(err)}`));
  await page.goto(`http://127.0.0.1:${port}/editor.html?nuvem=analyst`);
  await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
  await openSource(page, "Post quadrado 1:1");
  await waitCloud(page, "sincronizado");
  let row = await cloudRow(page);
  const label = (await page.locator(".ws-cloud").textContent()) ?? "";
  check("nuvem: projeto aberto sobe sozinho e o indicador mostra a hora", row?.version >= 1 && /Salvo na nuvem · \d\d:\d\d/.test(label), `${label} · v${row?.version}`);

  // Edição → autosave local → envio (espera de 2,5 s para juntar rajadas).
  const t0 = Date.now();
  await drawRect(page, 100);
  await page.waitForFunction((v) => window.__nuvem.rows.get(JSON.parse(localStorage.getItem("smkon.studio.ultimoProjeto"))).version > v, row.version, { timeout: 20_000 });
  await waitCloud(page, "sincronizado");
  measures.edicaoAteNuvemMs = Date.now() - t0;
  const after = await cloudRow(page);
  check("nuvem: edição chega à nuvem com versão nova", after.version === row.version + 1 && after.nodes === row.nodes + 1, `v${row.version} → v${after.version} em ${measures.edicaoAteNuvemMs} ms (inclui a espera de 2,5 s)`);
  row = after;

  // Versão manual sobe com o mesmo uid e o painel marca onde ela está.
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => window.__nuvem.versions.size >= 1, null, { timeout: 15_000 });
  await page.waitForFunction(() => document.querySelector(".ws-version-list li")?.textContent?.includes("aqui e na nuvem"), null, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  const versionRow = (await page.locator(".ws-version-list li").first().textContent()) ?? "";
  check("nuvem: versão salva (Ctrl+S) sobe e o painel mostra “aqui e na nuvem”", versionRow.includes("aqui e na nuvem"), versionRow);

  // Navegador offline: nada sai; volta a conexão: sobe sozinho.
  await context.setOffline(true);
  await drawRect(page, 420);
  await waitCloud(page, "offline");
  const offlineLabel = (await page.locator(".ws-cloud").textContent()) ?? "";
  await shot(page, "editor-nuvem-offline-1440.png");
  const duringOffline = await cloudRow(page);
  await context.setOffline(false);
  await page.waitForFunction((v) => window.__nuvem.rows.get(JSON.parse(localStorage.getItem("smkon.studio.ultimoProjeto"))).version > v, row.version, { timeout: 20_000 });
  await waitCloud(page, "sincronizado");
  row = await cloudRow(page);
  check("nuvem: offline fica na fila e sobe quando a conexão volta", duringOffline.version === after.version && row.nodes === after.nodes + 1, `${offlineLabel} → v${row.version}`);

  // Servidor fora (rede ok): tenta de novo com espera crescente.
  await page.evaluate(() => (window.__nuvem.offline = true));
  await drawRect(page, 600);
  await waitCloud(page, "offline");
  const retryTitle = (await page.locator(".ws-cloud").getAttribute("title")) ?? "";
  await page.evaluate(() => (window.__nuvem.offline = false));
  await waitCloud(page, "sincronizado", 30_000);
  const afterRetry = await cloudRow(page);
  check("nuvem: servidor fora → nova tentativa automática", afterRetry.version === row.version + 1, retryTitle);
  row = afterRetry;

  // Conflito: outra aba grava antes; compara no canvas; "Manter a minha".
  await remoteDrop(page);
  await drawRect(page, 760);
  await page.waitForSelector(".ws-conflict", { timeout: 20_000 });
  const chip = await cloudState(page);
  await page.getByRole("radio", { name: /Da nuvem/ }).click();
  await page.waitForTimeout(400);
  const showingCloud = await page.getByRole("radio", { name: /Da nuvem/ }).getAttribute("aria-checked");
  await shot(page, "editor-nuvem-conflito-1440.png");
  const localLayers = await layerCount(page);
  await page.getByRole("button", { name: "Manter a minha" }).click();
  await waitCloud(page, "sincronizado");
  const kept = await cloudRow(page);
  const conflictVersions = await page.evaluate(() => [...window.__nuvem.versions.values()].filter((v) => v.kind === "conflito").length);
  check("nuvem: conflito abre a comparação; “Manter a minha” regrava e guarda a da nuvem como versão", chip === "conflito" && showingCloud === "true" && kept.nodes === localLayers && conflictVersions === 1 && (await page.locator(".ws-conflict").count()) === 0, `camadas na nuvem ${kept.nodes} = locais ${localLayers}; versões de conflito ${conflictVersions}`);

  // Conflito de novo: "Usar a da nuvem" troca o documento (desfazível) e não reenvia nada.
  await remoteDrop(page);
  const remoteNodes = (await cloudRow(page)).nodes;
  await drawRect(page, 840);
  await page.waitForSelector(".ws-conflict", { timeout: 20_000 });
  await page.getByRole("button", { name: "Usar a da nuvem" }).click();
  await waitCloud(page, "sincronizado");
  await page.waitForTimeout(300);
  const usedCloud = await layerCount(page);
  const historyText = (await page.locator(".ws-history-list").textContent()) ?? "";
  check("nuvem: “Usar a da nuvem” abre a versão remota como passo do histórico", usedCloud === remoteNodes && historyText.includes("Usar a versão da nuvem"), `${usedCloud} camadas`);

  // Atualização vinda de outro membro sem nada pendente aqui: aplica ao voltar para a aba.
  const pages = [page, await context.newPage()];
  await pages[1].goto("about:blank");
  await remoteDrop(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction((n) => document.querySelectorAll(".ws-dock-left .ws-layer").length === n, remoteNodes - 1, { timeout: 15_000 });
  await page.waitForFunction(() => /atualizado com a versão/.test(document.querySelector(".ws-toast")?.textContent ?? ""), null, { timeout: 10_000 });
  const toast = (await page.locator(".ws-toast").textContent()) ?? "";
  check("nuvem: versão nova de outro membro entra ao voltar para a aba (sem conflito)", (await page.locator(".ws-conflict").count()) === 0, toast);
  await pages[1].close();

  // Lista da organização.
  await page.getByRole("button", { name: "Projetos" }).click();
  await page.getByRole("tab", { name: "Na nuvem" }).click();
  await page.waitForSelector(".ws-project-list li", { timeout: 10_000 });
  const listed = await page.locator(".ws-project-list li").count();
  await shot(page, "editor-nuvem-projetos-1440.png");
  await page.getByRole("tab", { name: "Neste navegador" }).click();
  const badge = (await page.locator(".ws-project-list .ws-badge").first().textContent()) ?? "";
  await page.getByRole("button", { name: "Fechar" }).first().click();
  check("nuvem: aba “Na nuvem” lista os projetos do workspace e a local mostra o selo", listed >= 1 && /nuvem/.test(badge), `${listed} na nuvem · selo “${badge}”`);
  await context.close();

  // Viewer: edita só no navegador e o indicador explica.
  const viewer = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const vpage = await viewer.newPage();
  vpage.on("pageerror", (err) => errors.push(`[viewer] ${String(err)}`));
  await vpage.goto(`http://127.0.0.1:${port}/editor.html?nuvem=viewer`);
  await vpage.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
  await waitSaved(vpage);
  await waitCloud(vpage, "local");
  const viewerSaves = await vpage.evaluate(() => window.__nuvem.calls.filter((c) => c === "save").length);
  check("nuvem: viewer fica só no navegador (nenhuma gravação na nuvem)", viewerSaves === 0, (await vpage.locator(".ws-cloud").getAttribute("title")) ?? "");
  await viewer.close();

  // 390 px com a nuvem: indicador cabe e não cria rolagem horizontal.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const phone = await mobile.newPage();
  phone.on("pageerror", (err) => errors.push(`[nuvem 390] ${String(err)}`));
  await phone.goto(`http://127.0.0.1:${port}/editor.html?nuvem=analyst`);
  await phone.waitForSelector(".ws-sheet-tabs", { timeout: 30_000 });
  await waitCloud(phone, "sincronizado");
  await shot(phone, "editor-nuvem-390.png");
  const scrollW = await phone.evaluate(() => document.documentElement.scrollWidth);
  if (scrollW > 390) console.log("transborda:", await phone.evaluate(() => [...document.querySelectorAll(".ws-topbar *")].filter((el) => el.getBoundingClientRect().right > 390).map((el) => `${el.className || el.tagName}:${Math.round(el.getBoundingClientRect().right)}`).slice(0, 8).join(", ")));
  check("nuvem 390 px: indicador visível e sem rolagem horizontal", scrollW <= 390 && (await phone.locator(".ws-cloud").isVisible()), `scrollWidth ${scrollW}`);
  await mobile.close();
  return measures;
}

async function main() {
  if (outDir) await mkdir(outDir, { recursive: true });
  const dist = await bundle();
  const server = await serve(dist);
  const { port } = server.address();
  const playwright = loadPlaywright();
  const launchOptions = browserName === "firefox" ? { firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.disabled": false } } : {};
  const browser = await playwright[browserName].launch(launchOptions);
  const report = { date: new Date().toISOString(), browser: browserName, version: browser.version(), measures: {} };
  const errors = [];
  const shot = async (page, name) => outDir && page.screenshot({ path: path.join(outDir, name) });
  // --so-midia: só o roteiro do M2.3 (iteração rápida); a suíte completa roda sem a opção.
  if (args.includes("--so-midia")) {
    try {
      report.measures.midia = await mediaChecks(browser, port, errors, shot);
      check("sem erros no console", errors.length === 0, errors.slice(0, 5).join(" | "));
    } finally {
      await browser.close();
      server.close();
    }
    const failedOnly = results.filter((item) => !item.ok).length;
    console.log(JSON.stringify(report.measures.midia, null, 2));
    console.log(`\n${results.length - failedOnly}/${results.length} verificações de mídia passaram (${browserName} ${report.version}).`);
    process.exit(failedOnly ? 1 : 0);
  }
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
    const page = await context.newPage();
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    page.on("pageerror", (err) => errors.push(String(err)));
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await waitSaved(page);
    report.measures.openMs = Date.now() - t0;
    check("abre o último projeto ou cria um do post oficial e salva sozinho", (await layerCount(page)) > 0, `${report.measures.openMs} ms até salvar`);
    check("página isolada (COOP/COEP)", await page.evaluate(() => crossOriginIsolated));
    report.mode = (await page.locator(".ws-status-right").textContent())?.trim();

    // ---- documento em branco, quadrado ------------------------------------------------------
    await openSource(page, "Post quadrado 1:1");
    await waitSaved(page);
    let r = await docRect(page);
    const zoom0 = r.width / 1080;
    check("enquadra o documento na área ao abrir", r.width > 300 && Math.abs(r.width - r.height) < 1.5, `zoom ${(await zoomValue(page))}`);

    // ---- zoom ancorado no cursor (Ctrl + roda) ---------------------------------------------
    const anchor = { x: r.x + r.width * 0.3, y: r.y + r.height * 0.6 };
    const docAt = (rect, p, z) => ({ x: (p.x - rect.x) / z, y: (p.y - rect.y) / z });
    const before = docAt(r, anchor, zoom0);
    await page.mouse.move(anchor.x, anchor.y);
    await page.keyboard.down("Control");
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await page.waitForTimeout(400);
    const zoomText = await zoomValue(page);
    r = await docRect(page);
    const zoom1 = r.width / 1080;
    const after = docAt(r, anchor, zoom1);
    check("Ctrl + roda aproxima ancorado no cursor", zoom1 > zoom0 * 1.6 && Math.abs(after.x - before.x) < 0.5 && Math.abs(after.y - before.y) < 0.5, `${(zoom0 * 100).toFixed(1)}% → ${zoomText}; ponto do documento sob o cursor ${before.x.toFixed(2)},${before.y.toFixed(2)} → ${after.x.toFixed(2)},${after.y.toFixed(2)}`);
    await page.keyboard.press("Control+0");
    await page.waitForTimeout(300);
    r = await docRect(page);
    check("Ctrl+0 ajusta à tela", Math.abs(r.width / 1080 - zoom0) < 0.01);

    // ---- pan com Espaço -------------------------------------------------------------------
    await page.mouse.move(r.x + 50, r.y + 50);
    await page.keyboard.down("Space");
    await page.mouse.down();
    await page.mouse.move(r.x + 130, r.y + 90, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up("Space");
    await page.waitForTimeout(200);
    const r2 = await docRect(page);
    check("Espaço + arrastar faz pan", Math.abs(r2.x - r.x - 80) < 1.5 && Math.abs(r2.y - r.y - 40) < 1.5, `Δ ${(r2.x - r.x).toFixed(1)}, ${(r2.y - r.y).toFixed(1)}`);
    await page.keyboard.press("Control+0");
    await page.waitForTimeout(300);
    r = await docRect(page);
    const z = r.width / 1080;
    const toScreen = (x, y) => ({ x: r.x + x * z, y: r.y + y * z });

    // ---- retângulo, mover com encaixe, desfazer/refazer -----------------------------------
    await page.keyboard.press("r");
    let p = toScreen(100, 100);
    let q = toScreen(300, 250);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(q.x, q.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const rx = await fieldValue(page, "X");
    const rw = await fieldValue(page, "Largura");
    check("ferramenta Retângulo cria a camada onde foi desenhada", Math.abs(rx - 100) <= 1 && Math.abs(rw - 200) <= 1, `x=${rx}, largura=${rw}`);
    const rh = await fieldValue(page, "Altura");
    const ry = await fieldValue(page, "Y");
    // Arrasta o centro do retângulo para 3 px do centro do documento: tem de encaixar.
    const from = toScreen(rx + rw / 2, ry + rh / 2);
    const to = toScreen(540 + 3, 540 - 2);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.waitForTimeout(150);
    const snapLines = await page.locator(".ws-snap").count();
    const measures = await page.locator(".ws-measure").count();
    await shot(page, "editor-encaixe-1440.png");
    await page.mouse.up();
    await page.waitForTimeout(300);
    const mx = await fieldValue(page, "X");
    const my = await fieldValue(page, "Y");
    check("encaixe no centro do documento com linhas e medidas", Math.abs(mx - (540 - rw / 2)) < 0.01 && Math.abs(my - (540 - rh / 2)) < 0.01 && snapLines >= 2 && measures >= 2, `x=${mx}, y=${my}, ${snapLines} linhas, ${measures} medidas`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(200);
    check("Ctrl+Z desfaz o movimento", Math.abs((await fieldValue(page, "X")) - rx) < 0.01);
    await page.keyboard.press("Control+Shift+Z");
    await page.waitForTimeout(200);
    check("Ctrl+Shift+Z refaz", Math.abs((await fieldValue(page, "X")) - mx) < 0.01);
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    const historyRows = await page.locator(".ws-history-list li").allTextContents();
    check("setas cutucam e cinco cutucadas viram um passo do histórico", Math.abs((await fieldValue(page, "X")) - (mx + 5)) < 0.01 && historyRows.filter((row) => row.startsWith("Mover")).length === 2, historyRows.join(" | "));
    await page.locator(".ws-history-list button", { hasText: "Criar retângulo" }).click();
    await page.waitForTimeout(200);
    check("clicar num passo do histórico volta a ele", Math.abs((await fieldValue(page, "X")) - rx) < 0.01 && (await page.locator(".ws-history-desfeito").count()) === 2);
    await page.keyboard.press("Control+Shift+Z");
    await page.keyboard.press("Control+Shift+Z");

    // ---- paleta de comandos -----------------------------------------------------------------
    const layersBefore = await layerCount(page);
    await page.keyboard.press("Control+k");
    await page.locator(".ws-palette-input").fill("duplic");
    await shot(page, "editor-paleta-1440.png");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    check("Ctrl+K → “duplic” → Enter duplica a camada", (await layerCount(page)) === layersBefore + 1);

    // ---- menu de contexto -------------------------------------------------------------------
    const sel = toScreen(540, 540);
    await page.mouse.click(sel.x + 20 * z, sel.y + 20 * z, { button: "right" });
    await page.waitForSelector(".ws-menu");
    const menuItems = await page.locator(".ws-menu button").allTextContents();
    await page.locator(".ws-menu button", { hasText: "Excluir" }).click();
    await page.waitForTimeout(200);
    check("menu de contexto da camada → Excluir", (await layerCount(page)) === layersBefore && menuItems.length >= 8, menuItems.map((t) => t.replace(/(Ctrl|Del|⌫).*/, "")).join(", "));

    // ---- guias -----------------------------------------------------------------------------
    const ruler = await page.locator(".ws-ruler-top").boundingBox();
    const guideY = toScreen(0, 200).y;
    await page.mouse.move(ruler.x + 300, ruler.y + 10);
    await page.mouse.down();
    await page.mouse.move(ruler.x + 300, guideY, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const guideText = await page.locator(".ws-facts div", { hasText: "Guias" }).textContent();
    check("arrastar da régua cria guia", (await page.locator(".ws-guide-line").count()) === 1 && guideText?.includes("1"), guideText ?? "");

    // ---- versão, autosave e recarga --------------------------------------------------------
    await page.keyboard.press("Control+s");
    await page.waitForSelector(".ws-version-list li", { timeout: 10_000 });
    await waitSaved(page);
    const saveTitle = await page.locator(".ws-save").getAttribute("title");
    report.measures.autosave = saveTitle;
    const name = "Teste M2 " + Date.now().toString(36);
    await page.locator(".ws-project-name").fill(name);
    await page.locator(".ws-project-name").press("Enter");
    await page.waitForTimeout(1200);
    await waitSaved(page);
    const countBeforeReload = await layerCount(page);
    await page.reload();
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await page.waitForTimeout(500);
    check(
      "recarregar abre o mesmo projeto do IndexedDB (camadas, nome, guia, versão)",
      (await layerCount(page)) === countBeforeReload && (await page.locator(".ws-project-name").inputValue()) === name && (await page.locator(".ws-guide-line").count()) === 1 && (await page.locator(".ws-version-list li").count()) >= 1,
      `autosave: ${saveTitle}`,
    );

    // ---- atalho personalizado --------------------------------------------------------------
    await page.getByRole("button", { name: "Atalhos de teclado" }).click();
    await page.getByRole("button", { name: "Alterar atalho de Paleta de comandos" }).click();
    await page.keyboard.press("Alt+p");
    await page.waitForTimeout(150);
    await shot(page, "editor-atalhos-1440.png");
    await page.getByRole("button", { name: "Fechar" }).first().click();
    await page.keyboard.press("Alt+p");
    const opened = await page.locator(".ws-palette").count();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    const oldStill = await page.locator(".ws-palette").count();
    check("atalho personalizado (Alt+P) abre a paleta e o antigo deixa de valer", opened === 1 && oldStill === 0);

    // ---- painel encaixável ------------------------------------------------------------------
    await page.getByRole("button", { name: "Mover Histórico para a direita" }).click();
    await page.waitForTimeout(150);
    check("painel muda de doca", (await page.locator(".ws-dock-right [data-panel='historico']").count()) === 1);
    await page.getByRole("button", { name: "Mover Histórico para a esquerda" }).click();

    // ---- exportação --------------------------------------------------------------------------
    const downloadPromise = page.waitForEvent("download", { timeout: 60_000 });
    const exportStart = Date.now();
    await page.keyboard.press("Control+Shift+E");
    const download = await downloadPromise;
    const exportMs = Date.now() - exportStart;
    const file = await download.path();
    const size = file ? (await readFile(file)).length : 0;
    check("Ctrl+Shift+E exporta PNG", size > 1000 && download.suggestedFilename().endsWith("1080x1080.png"), `${download.suggestedFilename()} · ${size} bytes · ${exportMs} ms`);
    report.measures.exportPng1080 = { ms: exportMs, bytes: size };

    // ---- medições com a cena de carga (50 camadas) ------------------------------------------
    await openSource(page, "Cena de carga (50 camadas)");
    await waitSaved(page);
    await page.waitForTimeout(1500);
    r = await docRect(page);
    const heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    // Eventos gerados dentro da página, um por quadro de tela (o Playwright sozinho limita a ~30 eventos/s).
    for (const kind of ["pan", "zoom", "drag"]) {
      report.measures[kind] = await benchInPage(page, kind, 5);
      await page.keyboard.press("Control+0");
      await page.waitForTimeout(800);
    }
    const heap1 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    report.measures.heapMiB = heap0 && heap1 ? { antes: +(heap0 / 2 ** 20).toFixed(1), depois: +(heap1 / 2 ** 20).toFixed(1) } : null;
    report.measures.history = await page.locator(".ws-history .ws-panel-foot").textContent();
    console.log(JSON.stringify(report.measures, null, 2));
    await page.waitForTimeout(400);
    await shot(page, "editor-50-camadas-1440.png");
    await context.close();

    // ---- 390 px ------------------------------------------------------------------------------
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: browserName !== "firefox" });
    const phone = await mobile.newPage();
    phone.on("console", (msg) => msg.type() === "error" && errors.push(`[390] ${msg.text()}`));
    phone.on("pageerror", (err) => errors.push(`[390] ${String(err)}`));
    await phone.goto(`http://127.0.0.1:${port}/`);
    await phone.waitForSelector(".ws-sheet-tabs", { timeout: 30_000 });
    await waitSaved(phone);
    await phone.waitForTimeout(800);
    await shot(phone, "editor-390.png");
    await phone.getByRole("button", { name: "Camadas" }).click();
    await phone.waitForTimeout(300);
    check("390 px: painéis abrem em folha", (await phone.locator(".ws-sheet .ws-layer").count()) > 0);
    await shot(phone, "editor-390-camadas.png");
    const scrollW = await phone.evaluate(() => document.documentElement.scrollWidth);
    check("390 px: sem rolagem horizontal da página", scrollW <= 390, `scrollWidth ${scrollW}`);
    await mobile.close();

    // ---- travas de marca para quem não é owner/admin ------------------------------------------
    const member = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const mpage = await member.newPage();
    mpage.on("pageerror", (err) => errors.push(`[membro] ${String(err)}`));
    await mpage.goto(`http://127.0.0.1:${port}/editor.html?marca=0`);
    await mpage.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    const logoEye = mpage.getByRole("button", { name: "Ocultar Logo SMKON" });
    await logoEye.click();
    await mpage.waitForTimeout(300);
    const toast = (await mpage.locator(".ws-toast").textContent()) ?? "";
    await mpage.locator(".ws-layer-name", { hasText: "Logo SMKON" }).click();
    const propsDisabled = await mpage.locator(".ws-dock-right .ws-props select").first().isDisabled();
    const pressed = await logoEye.getAttribute("aria-pressed");
    check("membro sem owner/admin não oculta nem edita camada de marca", pressed === "true" && /marca/.test(toast) && propsDisabled, `${toast} · olho=${pressed} · propriedades desabilitadas=${propsDisabled}`);
    await member.close();

    // ---- nuvem do workspace (M2.2), contra a nuvem em memória com as regras do banco ----------
    report.measures.nuvem = await cloudChecks(browser, port, errors, shot);

    // ---- mídia da biblioteca (M2.3), contra a biblioteca em memória e um Storage de outra origem -
    report.measures.midia = await mediaChecks(browser, port, errors, shot);

    check("sem erros no console", errors.length === 0, errors.slice(0, 5).join(" | "));
  } finally {
    await browser.close();
    server.close();
  }
  report.results = results;
  if (outDir) await writeFile(path.join(outDir, `workspace-report-${browserName}.json`), JSON.stringify(report, null, 2));
  const failed = results.filter((item) => !item.ok).length;
  console.log(`\n${results.length - failed}/${results.length} verificações do editor passaram (${browserName} ${report.version}).`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});


async function mediaChecks(browser, port, errors, shot) {
  const measures = {};
  const storage = await serveStorage();
  const storagePort = storage.server.address().port;
  const ids = {
    rosa: "2d000000-0000-4000-8000-000000000001",
    azul: "2d000000-0000-4000-8000-000000000002",
    selo: "2d000000-0000-4000-8000-000000000003",
  };
  const requests = (name, status = 200) => storage.log.filter((item) => item.name === name && item.status === status).length;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await context.newPage();
  page.on("console", (msg) => msg.type() === "error" && !/status of 400/.test(msg.text()) && errors.push(`[mídia] ${msg.text()}`));
  page.on("pageerror", (err) => errors.push(`[mídia] ${String(err)}`));
  try {
    await page.goto(`http://127.0.0.1:${port}/editor.html?nuvem=owner&midia=${storagePort}`);
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await openSource(page, "Post quadrado 1:1");
    await waitSaved(page);
    const placeButton = page.locator(".ws-tools:not(.ws-tools-compact) button[aria-label^='Inserir imagem da biblioteca']");
    check("mídia: botão Inserir imagem habilitado com biblioteca", await placeButton.isEnabled());

    // Seletor: Ctrl+Shift+K, paginação, licença, busca.
    await page.keyboard.press("Control+Shift+K");
    await page.waitForSelector(".ws-media-item", { timeout: 10_000 });
    const firstPage = await page.locator(".ws-media-item").count();
    await page.waitForFunction(() => [...document.querySelectorAll(".ws-media-thumb img")].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15_000 });
    await page.evaluate(() => Promise.all([...document.querySelectorAll(".ws-media-thumb img")].map((img) => img.decode())));
    await page.waitForTimeout(300);
    await shot(page, "editor-midia-seletor-1440.png");
    await page.getByRole("button", { name: "Carregar mais" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".ws-media-item").length === 5, null, { timeout: 10_000 });
    const badges = await page.locator(".ws-media-item .ws-badge").allTextContents();
    check("mídia: Ctrl+Shift+K abre o seletor; miniaturas de outra origem carregam (COEP); “Carregar mais” pagina", firstPage === 3 && badges.length === 5, `${firstPage} + 2 · ${badges.join(", ")}`);
    await page.locator(".ws-media-search input").fill("rosa");
    const filtered = await page.locator(".ws-media-item").count();
    check("mídia: busca pelo nome filtra a grade", filtered === 1, `${filtered} resultado(s)`);

    // Inserir: baixa a imagem inteira (fetch CORS) e cria a camada na proporção original.
    const t0 = Date.now();
    await page.locator(".ws-media-item").first().click();
    await page.waitForSelector(".ws-media", { state: "detached", timeout: 20_000 });
    measures.escolherAteCamadaMs = Date.now() - t0;
    await page.waitForFunction(() => document.querySelector(".ws-media-status")?.textContent?.includes("Original"), null, { timeout: 10_000 });
    {
      const box = await docRect(page);
      const k = box.width / 1080;
      for (let i = 0; i < 200 && !near(await screenPixel(page, box.x + 540 * k, box.y + 540 * k), [224, 48, 106]); i++) await page.waitForTimeout(25);
    }
    measures.escolherAteDesenhoMs = Date.now() - t0;
    const geometry = { x: await fieldValue(page, "X"), y: await fieldValue(page, "Y"), w: await fieldValue(page, "Largura"), h: await fieldValue(page, "Altura") };
    const status = (await page.locator(".ws-media-status").textContent()) ?? "";
    check("mídia: imagem escolhida vira camada 2:1 centralizada em até 80% do documento", geometry.w === 864 && geometry.h === 432 && geometry.x === 108 && geometry.y === 324, JSON.stringify(geometry));
    check("mídia: propriedades mostram nome, licença e tamanho original", /produto-rosa\.png/.test(status) && /Licenciada/.test(status) && /2400 × 1200/.test(status), status);
    let r = await docRect(page);
    let z = r.width / 1080;
    const center = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    const outside = await screenPixel(page, r.x + 40 * z, r.y + 40 * z);
    check("mídia: o motor desenha os pixels da imagem (rosa no centro, fundo fora)", near(center, [224, 48, 106]) && near(outside, [11, 11, 11]), `centro rgb(${center.slice(0, 3)}) · fora rgb(${outside.slice(0, 3)})`);
    await shot(page, "editor-midia-camada-1440.png");

    // Sem licença: entra, com aviso honesto. Teclado: Seta para baixo + Enter.
    await placeButton.click();
    await page.waitForSelector(".ws-media-item", { timeout: 10_000 });
    await page.locator(".ws-media-search input").fill("azul");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    // Durante o download o foco continua na miniatura (aria-disabled, não disabled).
    const focusWhileBusy = await page.evaluate(() => !!document.activeElement?.closest(".ws-media"));
    await page.waitForSelector(".ws-media", { state: "detached", timeout: 20_000 });
    const focusAfter = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName ?? "");
    check("mídia: foco fica no diálogo enquanto baixa e volta ao botão que abriu", focusWhileBusy && /^Inserir imagem da biblioteca/.test(focusAfter), `durante=${focusWhileBusy} · depois=${focusAfter}`);
    // Tab circula dentro do diálogo (aria-modal).
    await placeButton.click();
    await page.waitForSelector(".ws-media-item", { timeout: 10_000 });
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    const trapped = await page.evaluate(() => !!document.activeElement?.closest(".ws-media"));
    await page.keyboard.press("Escape");
    await page.waitForSelector(".ws-media", { state: "detached", timeout: 5_000 });
    check("mídia: Tab não sai do diálogo do seletor", trapped, `foco dentro=${trapped}`);
    const toast = (await page.locator(".ws-toast").last().textContent()) ?? "";
    check("mídia: teclado (Seta + Enter) insere; sem licença entra com aviso para registrar", /Sem licença/.test(toast) && /registre a licença/.test(toast), toast);
    await page.waitForFunction(() => document.querySelector(".ws-media-status")?.textContent?.includes("Original"), null, { timeout: 10_000 });
    await page.waitForTimeout(500);
    const blue = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    check("mídia: camada de cima (azul) cobre a de baixo", near(blue, [32, 96, 224]), `rgb(${blue.slice(0, 3)})`);

    // Desfazer/refazer não baixa de novo.
    const downloads = requests("fundo-azul.png");
    const layersBefore = await layerCount(page);
    await page.locator(".ws-area").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const afterUndo = await layerCount(page);
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(500);
    const blueAgain = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    check("mídia: desfazer/refazer a inserção sem baixar a imagem de novo", afterUndo === layersBefore - 1 && (await layerCount(page)) === layersBefore && requests("fundo-azul.png") === downloads && near(blueAgain, [32, 96, 224]), `${layersBefore} → ${afterUndo} → ${await layerCount(page)} camadas; downloads ${downloads} → ${requests("fundo-azul.png")}`);

    // Exportação com as imagens (PNG lido aqui, pixel a pixel). Espera o autosave (0,8 s) do refazer:
    // recarregar antes dele perderia a última edição (o indicador ainda mostra o "salvo" anterior).
    await page.waitForTimeout(1200);
    await waitSaved(page);
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.keyboard.press("Control+Shift+E")]);
    const exported = await readFile(await download.path());
    const exportCenter = pngPixel(exported, 540, 540);
    const exportEdge = pngPixel(exported, 540, 1000);
    check("mídia: PNG exportado traz os pixels das imagens da biblioteca", exportCenter.width === 1080 && near(exportCenter.rgba, [32, 96, 224], 3) && near(exportEdge.rgba, [11, 11, 11], 3), `${exportCenter.width}×${exportCenter.height} · centro rgba(${exportCenter.rgba}) · borda rgba(${exportEdge.rgba})`);

    // Recarregar: o documento volta do IndexedDB e as imagens são assinadas e baixadas de novo.
    const t1 = Date.now();
    await page.reload();
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await page.waitForFunction(() => window.__midia.calls.some((call) => call.startsWith("sign:")), null, { timeout: 15_000 });
    await page.waitForTimeout(150);
    r = await docRect(page);
    z = r.width / 1080;
    let reloaded = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    for (let i = 0; i < 200 && !near(reloaded, [32, 96, 224]); i++) {
      await page.waitForTimeout(25);
      reloaded = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    }
    measures.recarregarAteImagemMs = Date.now() - t1;
    const signCalls = await page.evaluate(() => window.__midia.calls.filter((call) => call.startsWith("sign:")));
    check("mídia: ao recarregar, só os ids do documento são assinados (1 pedido) e a imagem volta", near(reloaded, [32, 96, 224]) && signCalls.length === 1 && signCalls[0] === "sign:2", `${signCalls.join(", ")} · rgb(${reloaded.slice(0, 3)})`);

    // URL vencida no Storage (relógio adiantado): 400 → assina de novo uma vez → desenha.
    const before400 = storage.log.filter((item) => item.status === 400).length;
    await page.goto(`http://127.0.0.1:${port}/editor.html?nuvem=owner&midia=${storagePort}&vencidas=2`);
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await page.waitForFunction(() => window.__midia.calls.filter((call) => call.startsWith("sign:")).length >= 2, null, { timeout: 15_000 });
    await page.waitForTimeout(1200);
    r = await docRect(page);
    z = r.width / 1080;
    const renewed = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    const refused = storage.log.filter((item) => item.status === 400).length - before400;
    const renewCalls = await page.evaluate(() => window.__midia.calls.filter((call) => call.startsWith("sign:")));
    check("mídia: Storage recusa URL vencida (400) → editor assina de novo e desenha", refused === 2 && renewCalls.length >= 2 && near(renewed, [32, 96, 224]), `${refused} recusa(s) · ${renewCalls.join(", ")} · rgb(${renewed.slice(0, 3)})`);

    // Mídia arquivada depois de entrar no documento: aviso na camada, nas propriedades e na exportação.
    await page.goto(`http://127.0.0.1:${port}/editor.html?nuvem=owner&midia=${storagePort}&arquivadas=${ids.azul}`);
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    await page.waitForSelector(".ws-layer-alert", { timeout: 15_000 });
    await page.locator(".ws-layer-name", { hasText: "fundo-azul" }).click();
    const missing = (await page.locator(".ws-media-status").textContent()) ?? "";
    await page.waitForTimeout(800);
    r = await docRect(page);
    z = r.width / 1080;
    const placeholder = await screenPixel(page, r.x + 540 * z, r.y + 540 * z);
    await shot(page, "editor-midia-ausente-1440.png");
    await page.keyboard.press("Control+Shift+E");
    await page.waitForFunction(() => /Exportação falhou/.test(document.querySelector(".ws-toast-region")?.textContent ?? ""), null, { timeout: 20_000 });
    const refusal = (await page.locator(".ws-toast").last().textContent()) ?? "";
    check("mídia: arquivada vira aviso na camada e nas propriedades, marcador no canvas e exportação recusada com o nome da camada", /não está na biblioteca/.test(missing) && near(placeholder, [17, 22, 31], 12) && /indisponível em “fundo-azul”/.test(refusal), `${missing.trim()} · rgb(${placeholder.slice(0, 3)}) · ${refusal}`);

    // Foto 8K: tempo até aparecer, arrasto e exportação com ela.
    await openSource(page, "Paisagem 16:9");
    await waitSaved(page);
    await page.keyboard.press("Control+Shift+K");
    await page.waitForSelector(".ws-media-item", { timeout: 10_000 });
    await page.locator(".ws-media-search input").fill("8k");
    const tBig = Date.now();
    await page.locator(".ws-media-item").first().click();
    await page.waitForSelector(".ws-media", { state: "detached", timeout: 60_000 });
    await page.waitForFunction(() => document.querySelector(".ws-media-status")?.textContent?.includes("Original"), null, { timeout: 30_000 });
    r = await docRect(page);
    z = r.width / 1920;
    const mid = [128, 128, 128];
    let bigPixel = await screenPixel(page, r.x + 960 * z, r.y + 540 * z);
    for (let i = 0; i < 100 && !near(bigPixel, mid, 14); i++) {
      await page.waitForTimeout(50);
      bigPixel = await screenPixel(page, r.x + 960 * z, r.y + 540 * z);
    }
    measures.foto8kAteDesenhoMs = Date.now() - tBig;
    const bigGeometry = { w: await fieldValue(page, "Largura"), h: await fieldValue(page, "Altura") };
    check("mídia: foto 8K (7680×4320) entra em 80% do documento e aparece", bigGeometry.w === 1536 && bigGeometry.h === 864 && near(bigPixel, mid, 14), `${JSON.stringify(bigGeometry)} · rgb(${bigPixel.slice(0, 3)}) em ${measures.foto8kAteDesenhoMs} ms`);
    measures.arrastoFoto8k = await benchInPage(page, "drag", 4);
    // Desfaz o arrasto: a foto volta ao centro para conferir o pixel exportado.
    await page.keyboard.press("Control+z");
    await waitSaved(page);
    const [bigDownload] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.keyboard.press("Control+Shift+E")]);
    const bigExport = await readFile(await bigDownload.path());
    const exportToast = (await page.locator(".ws-toast").last().textContent()) ?? "";
    measures.exportar1920ComFoto8k = exportToast;
    const bigCenter = pngPixel(bigExport, 960, 540);
    check("mídia: exportação 1920×1080 com a foto 8K", bigCenter.width === 1920 && near(bigCenter.rgba, mid, 6), `${exportToast} · centro rgba(${bigCenter.rgba})`);

    // Sem sessão (sem biblioteca): o botão fica desabilitado com o motivo.
    await page.goto(`http://127.0.0.1:${port}/editor.html`);
    await page.waitForSelector(".ws-dock-left .ws-layer", { timeout: 30_000 });
    const offButton = page.locator(".ws-tools:not(.ws-tools-compact) button[aria-label^='Inserir imagem da biblioteca']");
    check("mídia: sem sessão o botão fica desabilitado e explica", (await offButton.isDisabled()) && /entre na conta/.test((await offButton.getAttribute("title")) ?? ""));
    await context.close();

    // 390 px: seletor em tela de celular, sem rolagem horizontal.
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: browserName !== "firefox" });
    const phone = await mobile.newPage();
    phone.on("pageerror", (err) => errors.push(`[mídia 390] ${String(err)}`));
    await phone.goto(`http://127.0.0.1:${port}/editor.html?nuvem=owner&midia=${storagePort}`);
    await phone.waitForSelector(".ws-sheet-tabs", { timeout: 30_000 });
    await phone.locator(".ws-tools-compact button[aria-label='Inserir imagem da biblioteca']").click();
    await phone.waitForSelector(".ws-media-item", { timeout: 10_000 });
    await phone.waitForFunction(() => [...document.querySelectorAll(".ws-media-thumb img")].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15_000 });
    await phone.evaluate(() => Promise.all([...document.querySelectorAll(".ws-media-thumb img")].map((img) => img.decode())));
    await phone.waitForTimeout(300);
    await shot(phone, "editor-midia-390.png");
    const scrollW = await phone.evaluate(() => document.documentElement.scrollWidth);
    check("mídia 390 px: seletor cabe na tela, sem rolagem horizontal", scrollW <= 390, `scrollWidth ${scrollW}`);
    await mobile.close();
  } finally {
    storage.server.close();
  }
  measures.bytesDasImagens = storage.sizes;
  return measures;
}
