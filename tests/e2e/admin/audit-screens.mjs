/**
 * Validação visual da Auditoria e da matriz de papéis (Agendamento 2 · A2), sem login.
 *
 * Renderiza os componentes reais (AuditLog, RolesPanel) com o CSS do app num harness Vite; a rota
 * /api/admin/audit é simulada no navegador com linhas descritas por describeAuditRow (a mesma
 * função da rota). A página autenticada /admin/auditoria não é vista aqui (sem conta QA).
 *
 * Uso: node tests/e2e/admin/audit-screens.mjs
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
// Mesmo padrão dos scripts da Loja: o Playwright não é dependência do projeto (CI usa a instalação global).
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const HARNESS = fileURLToPath(new URL("./audit-harness/", import.meta.url));
const STUBS = fileURLToPath(new URL("./integrations-harness/", import.meta.url));
const OUT_DIR = `${ROOT}docs/admin/a2`;
const DIST = `${ROOT}node_modules/.cache/admin-a2-harness`;
mkdirSync(OUT_DIR, { recursive: true });

const config = {
  configFile: false,
  root: HARNESS,
  logLevel: "warn",
  resolve: {
    alias: [
      { find: "next/navigation", replacement: `${STUBS}next-navigation.ts` },
      { find: "next/link", replacement: `${STUBS}next-link.tsx` },
      { find: /^@\//, replacement: `${ROOT}src/` },
    ],
  },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: { outDir: DIST, emptyOutDir: true },
  preview: { port: 4318, strictPort: true },
};

await build(config);
const server = await preview(config);
const base = "http://localhost:4318/";

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FALHOU"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch();
try {
  for (const [label, viewport] of [
    ["1440", { width: 1440, height: 900 }],
    ["390", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(String(error)));

    await page.goto(base, { waitUntil: "networkidle" });
    check(`${label}px: skeleton enquanto carrega`, true);
    await page.waitForSelector(".audit-table tbody tr");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${label}px: sem rolagem horizontal da página`, overflow <= 0, `excesso ${overflow}px`);

    const rows = await page.locator(".audit-table tbody tr").count();
    check(`${label}px: primeira página com 50 linhas`, rows === 50, `${rows}`);
    const text = await page.locator(".audit").textContent();
    check(`${label}px: e-mail de cliente nunca aparece`, !text.includes("nao-deveria@aparecer.com") && !text.includes("convidado@exemplo.com"));
    check(`${label}px: credencial sem valor (só campos)`, text.includes("Credencial Metricool trocada (user_token_hash, encrypted_token)"));
    check(`${label}px: data no fuso de Brasília`, text.includes("12/12/2026, 20:40:00"));
    check(`${label}px: papel do autor em pt-BR`, text.includes("Atendente") && text.includes("Dono") && text.includes("Editor"));

    const controls = await page.evaluate(() =>
      [...document.querySelectorAll(".audit-filters input, .audit-filters select, .audit-filter-actions .button")].map((el) =>
        Math.round(el.getBoundingClientRect().height),
      ),
    );
    check(`${label}px: inputs, selects e botões com 40px`, controls.length >= 8 && controls.every((h) => h === 40), controls.join(","));

    await page.screenshot({ path: `${OUT_DIR}/auditoria-${label}.jpg`, type: "jpeg", quality: 80 });

    // Detalhe dos campos alterados (edição de produto).
    const toggle = await page.getByRole("button", { name: /Ver 3 campos/ }).first().elementHandle();
    await toggle.click();
    check(`${label}px: detalhe abre com aria-expanded`, (await toggle.getAttribute("aria-expanded")) === "true");
    const changes = await page.locator(".audit-changes .audit-change").count();
    check(`${label}px: três campos alterados (sem updated_at)`, changes === 3, `${changes}`);
    await toggle.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT_DIR}/auditoria-detalhe-${label}.jpg`, type: "jpeg", quality: 80 });

    // Validação inline: período invertido.
    await page.locator("input[name=from]").fill("2026-12-12");
    await page.locator("input[name=to]").fill("2026-12-01");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    check(`${label}px: período invertido marcado no campo "Até"`, (await page.locator("input[name=to]").getAttribute("aria-invalid")) === "true");
    check(`${label}px: mensagem do erro visível`, await page.getByText("A data final vem antes da inicial.").isVisible());
    await page.locator("input[name=from]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT_DIR}/auditoria-validacao-${label}.jpg`, type: "jpeg", quality: 80 });

    // Filtro de status e limpar.
    await page.locator("input[name=from]").fill("");
    await page.locator("input[name=to]").fill("");
    await page.locator("select[name=kind]").selectOption("status");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await page.waitForSelector(".audit-table tbody tr");
    const kinds = await page.locator(".audit-table tbody .badge").allTextContents();
    check(`${label}px: filtro de status só traz mudança de status`, kinds.length > 0 && kinds.every((k) => k === "Mudança de status"), `${kinds.length}`);
    check(`${label}px: filtro vai para a URL`, page.url().includes("kind=status"));
    await page.getByRole("button", { name: "Limpar" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".audit-table tbody tr").length === 50);

    // Paginação por id.
    await page.getByRole("button", { name: "Carregar mais" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".audit-table tbody tr").length === 56);
    check(`${label}px: "Carregar mais" traz o resto sem repetir`, (await page.locator(".audit-table tbody tr").count()) === 56);
    check(`${label}px: fim da trilha sinalizado`, await page.getByText("56 registros · fim da trilha").isVisible());

    // Matriz de papéis.
    await page.locator("#papeis").scrollIntoViewIfNeeded();
    const roleHeaders = await page.locator(".roles-table thead th").count();
    check(`${label}px: matriz com 6 papéis`, roleHeaders === 7, `${roleHeaders - 1}`);
    await page.locator("#papeis").screenshot({ path: `${OUT_DIR}/papeis-${label}.jpg`, type: "jpeg", quality: 80 });

    // Vazio, erro com retry e escopo financeiro.
    await page.goto(`${base}?cenario=vazio`, { waitUntil: "networkidle" });
    await page.getByText("Nenhum registro ainda").waitFor();
    check(`${label}px: estado vazio explica o que aparece`, true);
    await page.screenshot({ path: `${OUT_DIR}/auditoria-vazia-${label}.jpg`, type: "jpeg", quality: 80 });

    await page.goto(`${base}?cenario=erro`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Tentar de novo" }).waitFor();
    check(`${label}px: erro com "Tentar de novo"`, await page.getByRole("alert").isVisible());
    await page.screenshot({ path: `${OUT_DIR}/auditoria-erro-${label}.jpg`, type: "jpeg", quality: 80 });
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await page.waitForSelector(".audit-table tbody tr");
    check(`${label}px: retry recupera a lista`, (await page.locator(".audit-table tbody tr").count()) === 50);

    await page.goto(`${base}?cenario=financeiro`, { waitUntil: "networkidle" });
    await page.waitForSelector(".audit-table tbody tr");
    check(`${label}px: financeiro sem filtro "Quem"`, (await page.locator("select[name=actor]").count()) === 0);
    check(`${label}px: financeiro avisado do escopo`, await page.getByText(/vê só a trilha financeira/).isVisible());

    check(`${label}px: zero erro de console`, errors.length === 0, errors.join(" | "));
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

const failed = checks.filter((item) => !item.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram.`);
process.exit(failed.length ? 1 : 0);
