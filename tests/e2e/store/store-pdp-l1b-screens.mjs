// L1b — variações na PDP (seletor em botões, esgotado riscado, combinação inexistente, preço e
// foto da variação, URL compartilhável) em 1440 e 390 px.
// Uso (mesmo build do L1):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &
//   node tests/e2e/store/store-pdp-l1b-screens.mjs docs/loja/l1b
// O produto de demonstração "Teclado Apex 75%" tem Switch × Layout: Linear/ABNT2 (em estoque),
// Linear/ANSI (esgotado) e Tátil/ABNT2 (R$ 519,00, foto própria); Tátil/ANSI não existe.
// Demo nunca é comprável: aqui se verifica a escolha, não a compra (coberta por testes unitários e SQL).
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const DEMO = "http://localhost:3100";
const PDP = `${DEMO}/loja/produtos/teclado-mecanico-smkon-apex-75-wireless`;
const out = process.argv[2] || ".";
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
}

async function open(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Mesmo filtro do L1: prefetch do Painel sem Supabase local (não é da loja).
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 && failedResources.every((u) => /\/painel\?_rsc=/.test(u))) return;
    errors.push(m.text().slice(0, 160));
  });
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 160)));
  await page.goto(url, { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1200);
  return { page, errors };
}

const option = (page, axis, value) =>
  page.locator(".pdp-variant-axis").nth(axis).locator(".pdp-variant-option", { hasText: new RegExp(`^${value}$`) });

const browser = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, "1440"], [390, 844, "390"]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });

  {
    const { page, errors } = await open(ctx, PDP);
    const cls = await page.evaluate(() => new Promise((resolve) => {
      let total = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) total += e.value; })
        .observe({ type: "layout-shift", buffered: true });
      setTimeout(() => resolve(total), 300);
    }));

    check(await page.locator(".pdp-variant-axis").count() === 2, `${tag} dois eixos (Switch e Layout) em botões`);
    check(await page.locator("select").count() === 0, `${tag} nenhum dropdown de variação`);
    check(await page.locator(".pdp-variant-option[aria-checked='true']").count() === 0, `${tag} nada pré-selecionado com várias combinações`);
    const fromText = await page.locator(".pdp-price-now").innerText();
    check(/a partir de/i.test(fromText) && /489/.test(fromText), `${tag} preço "a partir de R$ 489" antes da escolha`);
    check(/escolha switch e layout/i.test(await page.locator(".pdp-btn-buy").first().innerText()) === false,
      `${tag} demo mantém o rótulo de demonstração no botão (não comprável)`);
    check(await page.locator(".pdp-btn-buy").first().isDisabled(), `${tag} demo continua não comprável`);
    await page.screenshot({ path: `${out}/pdp-variacoes-${tag}.jpg`, type: "jpeg", quality: 72 });

    // Linear → ANSI fica riscado (esgotado)
    await option(page, 0, "Linear").click();
    check(/is-out/.test(await option(page, 1, "ANSI").getAttribute("class")), `${tag} Linear + ANSI aparece esgotado (riscado)`);
    check(/esgotado/.test(await option(page, 1, "ANSI").getAttribute("aria-label")), `${tag} esgotado anunciado ao leitor de tela`);
    await option(page, 1, "ABNT2").click();
    await page.waitForTimeout(200);
    check(new URL(page.url()).searchParams.get("variante") === "demo-kb-01-lin-abnt", `${tag} URL leva a variação escolhida`);
    check(/R\$\s*489/.test(await page.locator(".pdp-price-now").innerText()), `${tag} Linear/ABNT2 custa o preço do produto (R$ 489)`);
    check(/Em estoque|Últimas/.test(await page.locator(".pdp-stock").innerText()), `${tag} estoque da variação exibido sem número exato`);
    check(/SMK-KB-075-LA/.test(await page.locator(".pdp-variant-sku").innerText()), `${tag} SKU da variação nas opções`);

    // Tátil: ANSI não existe com Tátil; preço e foto mudam
    await option(page, 0, "Tátil").click();
    await page.waitForTimeout(200);
    check(/is-unavailable/.test(await option(page, 1, "ANSI").getAttribute("class")), `${tag} Tátil + ANSI marcado como inexistente`);
    const tatilPrice = await page.locator(".pdp-price").innerText();
    check(/R\$\s*519/.test(tatilPrice) && /629/.test(tatilPrice), `${tag} Tátil/ABNT2 mostra preço próprio (R$ 519, de R$ 629)`);
    const mainImg = await page.locator(".pdp-gallery-stage img").first().getAttribute("src");
    check(/brand-identity-board/.test(decodeURIComponent(mainImg || "")), `${tag} foto da variação vai para a frente da galeria`);
    await page.screenshot({ path: `${out}/pdp-variacao-tatil-${tag}.jpg`, type: "jpeg", quality: 72 });

    // Escolher ANSI com Tátil limpa o eixo incompatível em vez de travar
    await option(page, 1, "ANSI").click();
    await page.waitForTimeout(200);
    const checked = await page.locator(".pdp-variant-option[aria-checked='true']").allInnerTexts();
    check(checked.length === 1 && checked[0] === "ANSI", `${tag} escolha impossível limpa só o eixo conflitante (${checked.join(", ")})`);
    check(!new URL(page.url()).searchParams.has("variante"), `${tag} URL sem variação enquanto a escolha está incompleta`);

    const overflow = await page.evaluate(() => [...document.querySelectorAll(".pdp *")]
      .filter((el) => getComputedStyle(el).position !== "fixed" && el.getBoundingClientRect().right > window.innerWidth + 1)
      .map((el) => el.className).slice(0, 3));
    check(overflow.length === 0, `${tag} sem estouro horizontal (${overflow.join(", ")})`);
    const smallTargets = await page.locator(".pdp-variant-option").evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().height < 44).length);
    check(smallTargets === 0, `${tag} botões de variação com 44 px de altura`);
    check(!(await page.locator("#pdp-reviews").count()), `${tag} sem avaliação aprovada não há bloco nem estrela`);
    check(cls < 0.1, `${tag} CLS ${cls.toFixed(3)} < 0,1`);
    check(errors.length === 0, `${tag} zero erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // Link compartilhado abre na variação certa (SSR, sem salto)
  {
    const { page, errors } = await open(ctx, `${PDP}?variante=demo-kb-01-tat-abnt`);
    const checked = await page.locator(".pdp-variant-option[aria-checked='true']").allInnerTexts();
    check(checked.join("/") === "Tátil/ABNT2", `${tag} ?variante= abre com Tátil/ABNT2 marcado`);
    check(/R\$\s*519/.test(await page.locator(".pdp-price-now").innerText()), `${tag} ?variante= já renderiza o preço da variação`);
    check(errors.length === 0, `${tag} zero erro de console/hidratação com ?variante= (${errors.join(" | ")})`);
    await page.close();
  }

  // Produto sem variação continua igual (regressão)
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos/headset-studio-wireless-smkon-obsidian-anc`);
    check(await page.locator(".pdp-variants").count() === 0, `${tag} produto sem variação não mostra seletor`);
    check(!/a partir de/i.test(await page.locator(".pdp-price").innerText()), `${tag} produto sem variação sem "a partir de"`);
    check(errors.length === 0, `${tag} produto simples sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // Listagem continua carregando com o produto de variação (o card demo segue "Demonstração";
  // o "Escolher opções" do card real é coberto pela regra buildCartLine/variant_required).
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos`);
    check(await page.locator("a[href='/loja/produtos/teclado-mecanico-smkon-apex-75-wireless']").count() > 0, `${tag} listagem mostra o produto com variação`);
    check(errors.length === 0, `${tag} listagem sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  await ctx.close();
}
await browser.close();

console.log(failures.length === 0 ? "\nTodas as verificações passaram." : `\n${failures.length} falha(s).`);
process.exit(failures.length === 0 ? 0 : 1);
