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
 * Empacota tests/gpu/harness/editor.html com o Vite (o mesmo componente e CSS da rota
 * /studio/editor, sem login), serve com COOP/COEP (ADR-003) e roda no Playwright.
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

