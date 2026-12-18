/**
 * Validação visual do padrão de tabela (Agendamento 2 · A3) nas abas Pedidos, Produtos e Cupons
 * da Gestão da Loja, sem login.
 *
 * Renderiza o StoreAdminClient real com o CSS do app num harness Vite; as rotas da loja são
 * simuladas no navegador (pedidos validados pelo mesmo parseTableState da rota). A página
 * autenticada /admin/loja não é vista aqui (sem conta QA).
 *
 * Uso: node tests/e2e/admin/store-tables-screens.mjs
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const HARNESS = fileURLToPath(new URL("./store-harness/", import.meta.url));
const STUBS = fileURLToPath(new URL("./integrations-harness/", import.meta.url));
const OUT_DIR = `${ROOT}docs/admin/a3`;
const DIST = `${ROOT}node_modules/.cache/admin-a3-harness`;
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
  preview: { port: 4319, strictPort: true },
};

await build(config);
const server = await preview(config);
const base = "http://localhost:4319/";

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FALHOU"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const ORDERS = "section[aria-labelledby=store-tab-pedidos]";
const rowsOf = (scope) => `${scope} .dt tbody tr`;
// 1366 px só guarda as três telas principais (os estados de erro/vazio/validação são os mesmos de 1440).
const shot = (page, name) =>
  name.endsWith("-1366") && !/^(pedidos|produtos|cupons)-1366$/.test(name)
    ? Promise.resolve()
    : page.screenshot({ path: `${OUT_DIR}/${name}.jpg`, type: "jpeg", quality: 80 });

async function noOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** No celular os filtros ficam atrás do botão "Filtros". */
async function openFilters(page, scope) {
  const toggle = page.locator(`${scope} .dt-filters-toggle`);
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

async function rangeText(page, scope) {
  return (await page.locator(`${scope} .dt-range`).textContent())?.trim();
}

const browser = await chromium.launch();
try {
  for (const [label, viewport] of [
    ["1440", { width: 1440, height: 900 }],
    ["1366", { width: 1366, height: 768 }],
    ["390", { width: 390, height: 844 }],
  ]) {
    const mobile = label === "390";
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(String(error)));

    // ---------------- Pedidos ----------------
    await page.goto(`${base}?aba=pedidos`);
    const skeleton = await page.locator(`${ORDERS} .dt-skeleton-row`).count();
    check(`${label}px: skeleton com as colunas da tabela enquanto carrega`, skeleton > 0, `${skeleton} linhas`);
    await page.waitForSelector(`${rowsOf(ORDERS)}:not(.dt-skeleton-row)`);
    check(`${label}px: pedidos — 25 por página`, (await page.locator(rowsOf(ORDERS)).count()) === 25);
    check(`${label}px: faixa "1–25 de 63"`, (await rangeText(page, ORDERS)) === "1–25 de 63", await rangeText(page, ORDERS));
    check(`${label}px: sem rolagem horizontal`, (await noOverflow(page)) <= 0, `${await noOverflow(page)}px`);
    const text = await page.locator(ORDERS).textContent();
    check(`${label}px: dinheiro em R$ pt-BR`, /R\$ \d{1,3}(\.\d{3})*,\d{2}/.test(text));
    check(`${label}px: data no fuso de Brasília`, text.includes("12/12/2026 23:30"), "02:30 UTC = 23:30 BRT");
    check(`${label}px: contagem da aba vem do resumo (todos os pedidos)`, (await page.locator("#store-tab-pedidos .tab-count").textContent()) === "63");
    if (!mobile) {
      const align = await page.locator(`${ORDERS} .dt tbody tr:first-child td.dt-num`).first().evaluate((el) => getComputedStyle(el).textAlign);
      check(`${label}px: total alinhado à direita`, align === "right", align);
      const nums = await page.locator(`${ORDERS} .dt tbody tr:first-child td.dt-num`).first().evaluate((el) => getComputedStyle(el).fontVariantNumeric);
      check(`${label}px: algarismos tabulares`, nums.includes("tabular-nums"), nums);
      const truncated = await page.locator(`${ORDERS} .dt-sub[title*="@"]`).first().evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis");
      check(`${label}px: e-mail longo truncado com o valor inteiro no title`, truncated);
    } else {
      const display = await page.locator(`${ORDERS} .dt tbody tr`).first().evaluate((el) => getComputedStyle(el).display);
      check(`${label}px: linhas viram cartões`, display === "block", display);
      const labelBefore = await page.locator(`${ORDERS} .dt tbody td`).first().evaluate((el) => getComputedStyle(el, "::before").content);
      check(`${label}px: cada campo do cartão tem rótulo`, labelBefore.includes("Pedido"), labelBefore);
    }
    const heights = await page.evaluate((scope) =>
      [...document.querySelectorAll(`${scope} .dt-toolbar input, ${scope} .dt-toolbar select, ${scope} .dt-toolbar .button, ${scope} .dt-pagination .button, ${scope} .dt-pagination select`)].filter((el) => el.getClientRects().length > 0).map((el) =>
        Math.round(el.getBoundingClientRect().height),
      ), ORDERS);
    check(`${label}px: controles com 40px`, heights.length >= (mobile ? 6 : 9) && heights.every((h) => h === 40), heights.join(","));
    if (mobile) {
      const hidden = await page.locator(`${ORDERS} .dt-filters`).isHidden();
      check(`${label}px: filtros recolhidos atrás do botão "Filtros"`, hidden);
    }
    await shot(page, `pedidos-${label}`);

    // Ordenação por total (clique na coluna) — maior primeiro, aria-sort e URL.
    if (mobile) {
      check(`${label}px: cabeçalho escondido, seletor "Ordenar por" visível`, await page.locator(`${ORDERS} .dt-mobile-sort select`).isVisible());
      await page.locator(`${ORDERS} .dt-mobile-sort select`).selectOption("total:desc");
    } else {
      check(`${label}px: seletor de ordem só no celular`, !(await page.locator(`${ORDERS} .dt-mobile-sort`).isVisible()));
      await page.locator(`${ORDERS} th button`, { hasText: "Total" }).first().click();
    }
    await page.waitForFunction((scope) => document.querySelector(`${scope} th[aria-sort=descending]`)?.textContent?.includes("Total"), ORDERS);
    await page.waitForFunction((scope) => !document.querySelector(`${scope} .dt-wrap.is-refreshing`), ORDERS);
    const totals = await page.locator(`${ORDERS} .dt tbody td.dt-num .dt-primary`).allTextContents();
    const cents = totals.map((t) => Number(t.replace(/[^\d]/g, "")));
    check(`${label}px: ordenar por total (maior primeiro)`, cents.every((v, i) => i === 0 || cents[i - 1] >= v), totals.slice(0, 3).join(" · "));
    check(`${label}px: ordem vai para a URL`, page.url().includes("ordem=total"));

    // Próxima página.
    await page.getByRole("button", { name: "Próxima página" }).first().click();
    await page.waitForFunction((scope) => document.querySelector(`${scope} .dt-range`)?.textContent?.trim() === "26–50 de 63", ORDERS);
    check(`${label}px: próxima página "26–50 de 63"`, page.url().includes("pagina=2"));

    // Busca (volta à página 1) e filtro.
    await page.locator(`${ORDERS} input[type=search]`).fill("maria");
    await page.waitForFunction(() => location.search.includes("q=maria"));
    await page.waitForFunction((scope) => !document.querySelector(`${scope} .dt-wrap.is-refreshing`), ORDERS);
    const found = await page.locator(`${ORDERS} .dt tbody tr`).allTextContents();
    check(`${label}px: busca por nome volta à página 1 e só traz Maria`, found.length === 9 && found.every((t) => t.includes("Maria")) && !page.url().includes("pagina="), `${found.length}`);
    await openFilters(page, ORDERS);
    await page.locator(`${ORDERS} .dt-toolbar select`).first().selectOption("paid");
    if (mobile) check(`${label}px: botão mostra quantos filtros estão ativos`, (await page.locator(`${ORDERS} .dt-filters-toggle`).textContent()) === "Filtros (1)");
    await page.waitForFunction(() => location.search.includes("status=paid"));
    await page.waitForFunction((scope) => !document.querySelector(`${scope} .dt-wrap.is-refreshing`), ORDERS);
    const statuses = await page.locator(`${ORDERS} .dt tbody td:nth-child(6) .badge`).allTextContents();
    check(`${label}px: filtro de status combinado com a busca`, statuses.length > 0 && statuses.every((s) => s === "Pago"), statuses.join(","));
    await page.locator(`${ORDERS} input[type=search]`).fill("ninguem-com-esse-nome");
    await page.getByText("Nenhum pedido com esses filtros").waitFor();
    check(`${label}px: vazio com filtros oferece "Limpar filtros"`, (await page.locator(`${ORDERS} .dt-empty button`).textContent()) === "Limpar filtros");
    await shot(page, `pedidos-vazio-filtrado-${label}`);
    await page.locator(`${ORDERS} .dt-empty button`).click();
    await page.waitForFunction((scope) => document.querySelector(`${scope} .dt-range`)?.textContent?.includes("de 63"), ORDERS);
    check(`${label}px: limpar mantém a ordenação e zera filtros`, page.url().includes("ordem=total") && !page.url().includes("status=") && !page.url().includes("q="));

    // Período invertido: erro no campo, sem chamada ao servidor.
    await openFilters(page, ORDERS);
    const dateInputs = page.locator(`${ORDERS} input[type=date]`);
    await dateInputs.nth(0).fill("2026-12-10");
    await dateInputs.nth(1).fill("2026-12-01");
    await page.getByText("A data final vem antes da inicial.").waitFor();
    check(`${label}px: período invertido marcado no campo "Até"`, (await dateInputs.nth(1).getAttribute("aria-invalid")) === "true");
    await page.locator(`${ORDERS} .dt-toolbar`).scrollIntoViewIfNeeded();
    await shot(page, `pedidos-validacao-${label}`);
    await dateInputs.nth(1).fill("2026-12-12");
    await page.waitForFunction(() => location.search.includes("ate=2026-12-12"));
    await page.waitForFunction((scope) => !document.querySelector(`${scope} .dt-wrap.is-refreshing`), ORDERS);
    check(`${label}px: período válido aplica (de/até na URL)`, page.url().includes("de=2026-12-10"));

    // Recarregar mantém o estado da URL.
    await page.reload();
    await page.waitForSelector(`${rowsOf(ORDERS)}:not(.dt-skeleton-row)`);
    await openFilters(page, ORDERS);
    check(`${label}px: recarregar mantém aba, filtros e ordem`, (await dateInputs.nth(0).inputValue()) === "2026-12-10" && (mobile ? (await page.locator(`${ORDERS} .dt-mobile-sort select`).inputValue()) === "total:desc" : (await page.locator(`${ORDERS} th[aria-sort=descending]`).textContent()).includes("Total")));

    // ---------------- Produtos ----------------
    await page.goto(base);
    await page.waitForSelector("section[aria-labelledby=store-tab-produtos] .dt tbody tr:not(.dt-skeleton-row)");
    const P = "section[aria-labelledby=store-tab-produtos]";
    check(`${label}px: produtos — faixa "1–25 de 31"`, (await rangeText(page, P)) === "1–25 de 31");
    await page.locator(`${P} input[type=search]`).fill("caneca termica");
    await page.waitForFunction((scope) => document.querySelector(`${scope} .dt-range`)?.textContent?.includes("de 7"), P);
    check(`${label}px: busca de produto sem acento`, (await page.locator(`${P} .dt tbody tr`).count()) === 7);
    await page.locator(`${P} input[type=search]`).fill("");
    await page.waitForFunction((scope) => document.querySelector(`${scope} .dt-range`)?.textContent?.includes("de 31"), P);
    if (mobile) await page.locator(`${P} .dt-mobile-sort select`).selectOption("preco:desc");
    else await page.locator(`${P} th button`, { hasText: "Preço" }).first().click();
    const prices = (await page.locator(`${P} .dt tbody td.dt-num .dt-primary`).allTextContents()).map((t) => Number(t.replace(/[^\d]/g, "")));
    check(`${label}px: produtos ordenados por preço (maior primeiro)`, prices.every((v, i) => i === 0 || prices[i - 1] >= v));
    check(`${label}px: sem rolagem horizontal (produtos)`, (await noOverflow(page)) <= 0);
    if (mobile) await page.locator(`${P} .dt-mobile-sort select`).selectOption("nome:asc");
    else await page.locator(`${P} th button`, { hasText: "Produto" }).first().click();
    await shot(page, `produtos-${label}`);

    // ---------------- Cupons ----------------
    await page.goto(`${base}?aba=cupons`);
    const C = "section[aria-labelledby=store-tab-cupons]";
    await page.waitForSelector(`${C} .dt tbody tr:not(.dt-skeleton-row)`);
    const situations = await page.locator(`${C} .dt tbody .badge`).allTextContents();
    check(`${label}px: cupom vencido aparece "Expirado" mesmo ativo`, situations.includes("Expirado") && situations.includes("Pausado"), situations.join(","));
    check(`${label}px: usos com milhar ("1.204 / ∞")`, (await page.locator(C).textContent()).includes("1.204 / ∞"));
    await openFilters(page, C);
    await page.locator(`${C} .dt-toolbar select`).first().selectOption("expirado");
    check(`${label}px: filtro de situação`, (await page.locator(`${C} .dt tbody tr`).count()) === 1);
    await page.locator(`${C} .dt-toolbar select`).first().selectOption("");
    check(`${label}px: sem rolagem horizontal (cupons)`, (await noOverflow(page)) <= 0);
    await page.locator(`${C} .dt`).scrollIntoViewIfNeeded();
    await shot(page, `cupons-${label}`);

    // ---------------- Cenários ----------------
    await page.goto(`${base}?aba=pedidos&cenario=financeiro`);
    await page.waitForSelector(`${rowsOf(ORDERS)}:not(.dt-skeleton-row)`);
    const headers = await page.locator(`${ORDERS} thead th`).allTextContents();
    check(`${label}px: financeiro sem coluna Cliente e sem Ações`, !headers.includes("Cliente") && !headers.includes("Ações"), headers.join("|"));
    check(`${label}px: financeiro busca só por código`, (await page.locator(`${ORDERS} input[type=search]`).getAttribute("placeholder")) === "Código do pedido");

    await page.goto(`${base}?aba=pedidos&cenario=vazio`);
    await page.getByText("Nenhum pedido ainda").waitFor();
    check(`${label}px: vazio sem filtros com ação "Abrir a loja"`, await page.getByRole("link", { name: "Abrir a loja" }).isVisible());
    await shot(page, `pedidos-vazio-${label}`);

    await page.goto(`${base}?aba=pedidos&cenario=erro`);
    await page.getByRole("button", { name: "Tentar de novo" }).waitFor();
    check(`${label}px: erro útil com "Tentar de novo"`, (await page.locator(`${ORDERS} [role=alert]`).textContent()).includes("Falha ao consultar pedidos"));
    await shot(page, `pedidos-erro-${label}`);
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await page.waitForSelector(`${rowsOf(ORDERS)}:not(.dt-skeleton-row)`);
    check(`${label}px: retry recupera a lista`, (await page.locator(rowsOf(ORDERS)).count()) === 25);

    await page.goto(`${base}?aba=pedidos&cenario=degradado`);
    await page.waitForSelector(`${rowsOf(ORDERS)}:not(.dt-skeleton-row)`);
    check(`${label}px: sem a migration, aviso honesto e sem busca/paginação fingida`, (await page.locator(`${ORDERS} .feedback-info`).isVisible()) && (await page.locator(`${ORDERS} input[type=search]`).count()) === 0 && (await page.locator(`${ORDERS} .dt-pagination`).count()) === 0);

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
