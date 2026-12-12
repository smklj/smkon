/**
 * Validação visual da Central de Integrações (Agendamento 2 · A1), sem login.
 *
 * Renderiza os componentes reais (IntegrationCenter, TestConnectionButton, MetricoolCredentialsForm,
 * StoreProviderStatus) com o CSS do app num harness Vite; os dados vêm de integrationCenter() real.
 * A tela autenticada /admin/integracoes não é vista aqui (sem conta QA): ver PENDENCIAS_MANUAIS.md.
 *
 * Uso: node tests/e2e/admin/integrations-center-screens.mjs (regera integrations-harness/data.json antes;
 * o data.json fica versionado porque o harness é checado pelo typecheck).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
// Mesmo padrão dos scripts da Loja: o Playwright não é dependência do projeto (CI usa a instalação global).
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const HARNESS = fileURLToPath(new URL("./integrations-harness/", import.meta.url));
const OUT_DIR = `${ROOT}docs/admin/a1`;
const DIST = `${ROOT}node_modules/.cache/admin-a1-harness`;
mkdirSync(OUT_DIR, { recursive: true });
execFileSync(process.execPath, [`${HARNESS}gen-data.ts`], { stdio: "inherit" });

const config = {
  configFile: false,
  root: HARNESS,
  logLevel: "warn",
  resolve: {
    alias: [
      { find: "next/navigation", replacement: `${HARNESS}next-navigation.ts` },
      { find: "next/link", replacement: `${HARNESS}next-link.tsx` },
      { find: /^@\//, replacement: `${ROOT}src/` },
    ],
  },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: { outDir: DIST, emptyOutDir: true },
  preview: { port: 4317, strictPort: true },
};

await build(config);
const server = await preview(config);
const base = "http://localhost:4317/";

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
    await page.waitForSelector(".integrations");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${label}px: sem rolagem horizontal`, overflow <= 0, `excesso ${overflow}px`);

    const groups = await page.locator(".integrations > section.panel h2").allTextContents();
    check(`${label}px: grupos exibidos`, groups.length >= 9, groups.join(", "));

    const badges = await page.locator(".integration-head .badge").allTextContents();
    check(`${label}px: badge honesto em todo conector`, badges.length === 22 && badges.every(Boolean), `${badges.length} badges`);
    check(`${label}px: sem "Vercel AI Gateway" na tela`, !(await page.content()).includes("Vercel AI Gateway"));
    check(`${label}px: loja sem "Ativo" fixo`, !(await page.locator(".store-provider-status").textContent()).includes("Ativo"));

    const heights = await page.evaluate(() =>
      [...document.querySelectorAll(".integration-side .button")].map((el) => Math.round(el.getBoundingClientRect().height)),
    );
    check(`${label}px: botões de teste com 40px`, heights.length > 0 && heights.every((h) => h === 40), heights.join(","));

    await page.screenshot({ path: `${OUT_DIR}/central-parcial-${label}.jpg`, fullPage: true, type: "jpeg", quality: 80 });

    // Testar conexão: sucesso (Mercado Pago, sandbox) e recusa (Melhor Envio).
    const mp = page.locator("li.integration-row", { has: page.getByText("Mercado Pago (Pix e cartão)") });
    await mp.getByRole("button", { name: "Testar conexão" }).click();
    await mp.getByRole("button", { name: "Testando…" }).waitFor();
    check(`${label}px: botão desabilitado durante o teste`, await mp.getByRole("button", { name: "Testando…" }).isDisabled());
    await mp.locator(".integration-test-ok").waitFor();
    check(`${label}px: resultado do teste com modo sandbox`, (await mp.locator(".integration-test-result").textContent()).includes("sandbox"));

    const me = page.locator("li.integration-row", { has: page.getByText("Melhor Envio", { exact: true }) });
    await me.getByRole("button", { name: "Testar conexão" }).click();
    await me.locator(".integration-test-fail").waitFor();
    check(`${label}px: recusa do provedor aparece com HTTP 401`, (await me.locator(".integration-test-result").textContent()).includes("HTTP 401"));
    await mp.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT_DIR}/teste-conexao-${label}.jpg`, type: "jpeg", quality: 80 });

    // Metricool: validação inline por campo, depois erro do servidor no campo certo.
    const mc = page.locator("li.integration-row", { has: page.getByText("Metricool", { exact: true }) });
    await mc.scrollIntoViewIfNeeded();
    await mc.getByRole("button", { name: "Salvar e conectar" }).click();
    check(`${label}px: validação inline do blog`, (await mc.locator("input[name=blogId]").getAttribute("aria-invalid")) === "true");
    check(`${label}px: token em campo de senha`, (await mc.locator("input[name=userToken]").getAttribute("type")) === "password");
    await mc.locator("input[name=blogId]").fill("123456");
    await mc.locator("input[name=userToken]").fill("A".repeat(32));
    await mc.getByRole("button", { name: "Salvar e conectar" }).click();
    await mc.getByText("Token recusado pelo Metricool.").waitFor();
    check(`${label}px: erro do servidor no campo do token`, true);
    const inputHeights = await mc.evaluate((el) => [...el.querySelectorAll("input, .form-actions .button")].map((n) => Math.round(n.getBoundingClientRect().height)));
    check(`${label}px: inputs e botão do formulário com 40px`, inputHeights.every((h) => h === 40), inputHeights.join(","));
    await page.screenshot({ path: `${OUT_DIR}/metricool-form-${label}.jpg`, type: "jpeg", quality: 80 });

    await page.goto(`${base}?cenario=vazio`, { waitUntil: "networkidle" });
    await page.waitForSelector(".integrations");
    check(`${label}px: cenário vazio mostra erro com "Tentar de novo"`, await page.getByRole("button", { name: "Tentar de novo" }).isVisible());
    check(`${label}px: cenário vazio sem botão de teste`, (await page.locator(".integration-side .button").count()) === 0);
    await page.screenshot({ path: `${OUT_DIR}/central-vazia-${label}.jpg`, fullPage: true, type: "jpeg", quality: 80 });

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
