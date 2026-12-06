// L1 — captura e verifica a PDP e os estados honestos do catálogo em 1440 e 390 px.
// Uso (dois servidores do mesmo build):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &   # catálogo de demonstração ligado
//   npx next start -p 3101 &                       # sem Supabase e sem demo (como produção sem banco)
//   node tests/e2e/store/store-pdp-l1-screens.mjs docs/loja/l1
// Não é spec do Playwright Test (testMatch só pega *.spec.mjs); Playwright vem do NODE_PATH.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const DEMO = "http://localhost:3100";
const BARE = "http://localhost:3101";
const out = process.argv[2] || ".";
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
}

async function measure(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(cls), 300);
  }));
}

async function open(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  // Sem Supabase local, o prefetch do link do Painel (/painel?_rsc=…) responde 503. Não é da loja:
  // ignorado aqui e só aqui. Qualquer outro recurso com erro conta.
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 && failedResources.every((u) => /\/painel\?_rsc=/.test(u))) return;
    errors.push(m.text().slice(0, 160));
  });
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 160)));
  await page.goto(url, { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1200);
  return { page, errors };
}

const browser = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, "1440"], [390, 844, "390"]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });

  // PDP física com 2 fotos
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos/teclado-mecanico-smkon-apex-75-wireless`);
    const cls = await measure(page);
    await page.screenshot({ path: `${out}/pdp-fisico-${tag}.jpg`, type: "jpeg", quality: 72 });
    const overflow = await page.evaluate(() => [...document.querySelectorAll(".pdp *")]
      .filter((el) => getComputedStyle(el).position !== "fixed" && el.getBoundingClientRect().right > window.innerWidth + 1)
      .map((el) => el.className).slice(0, 3));
    check(overflow.length === 0, `${tag} PDP sem estouro horizontal (${overflow.join(", ")})`);
    const text = await page.locator("main, body").first().innerText();
    check(!/sem juros/i.test(text), `${tag} PDP sem "sem juros" quando a loja não configurou parcelas`);
    check(!/desconto no pix/i.test(text), `${tag} PDP sem "desconto no PIX" inexistente`);
    check(!/unidades em estoque|\(\d+ unidades\)/i.test(text), `${tag} PDP sem número exato de estoque`);
    check(!/★|Score SMKON/.test(text), `${tag} PDP sem estrela/score como avaliação`);
    check(await page.locator("nav[aria-label='Trilha de navegação'] ol li").count() === 4, `${tag} breadcrumb em <ol> com 4 itens`);
    check(await page.locator(".pdp-demo-banner").isVisible(), `${tag} selo de demonstração visível`);
    check(await page.locator(".pdp-btn-buy").first().isDisabled(), `${tag} produto demo não pode ser comprado`);
    check(await page.locator(".pdp-gallery-thumb").count() === 2, `${tag} miniaturas visíveis (2 fotos)`);
    if (tag === "390") {
      check(!(await page.locator(".pdp-sticky").evaluate((el) => el.classList.contains("is-visible"))), "390 barra fixa escondida com o CTA na tela");
      // L1b: o seletor de variação desce o CTA; 2000 px garante que ele saiu da tela.
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(600);
      check(await page.locator(".pdp-sticky").evaluate((el) => el.classList.contains("is-visible")), "390 barra fixa aparece quando o CTA sai da tela");
      check(!(await page.locator(".store-support-bot-wrap").isVisible().catch(() => false)), "390 botão de suporte fora da PDP");
      await page.screenshot({ path: `${out}/pdp-fisico-${tag}-rolado.jpg`, type: "jpeg", quality: 72 });
      await page.mouse.wheel(0, -3000);
      await page.waitForTimeout(400);
    }
    // Frete por CEP (sem token: estimativa sinalizada)
    await page.locator(".pdp-input").fill("01310100");
    await page.locator(".pdp-shipping-form button[type=submit]").click();
    await page.locator(".pdp-shipping-result li").first().waitFor({ timeout: 10000 });
    const overflowAfter = await page.evaluate(() => [...document.querySelectorAll(".pdp *")]
      .filter((el) => getComputedStyle(el).position !== "fixed" && el.getBoundingClientRect().right > window.innerWidth + 1).length);
    check(overflowAfter === 0, `${tag} resultado do frete sem estouro horizontal`);
    check(await page.locator(".pdp-shipping-notice").isVisible(), `${tag} frete sem token aparece como estimativa`);
    await page.locator(".pdp-shipping").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/pdp-frete-${tag}.jpg`, type: "jpeg", quality: 72 });
    // Tela cheia com zoom
    await page.locator(".pdp-gallery-open").click();
    await page.waitForTimeout(300);
    check(await page.locator("dialog.pdp-lightbox[open]").count() === 1, `${tag} foto abre em tela cheia`);
    await page.locator(".pdp-lightbox-zoom").click();
    await page.waitForTimeout(300);
    check(await page.locator(".pdp-lightbox-stage.is-zoomed").count() === 1, `${tag} toque amplia a foto`);
    await page.screenshot({ path: `${out}/pdp-zoom-${tag}.jpg`, type: "jpeg", quality: 72 });
    await page.locator(".pdp-lightbox-zoom").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    check(await page.locator(".pdp-lightbox-stage.is-zoomed").count() === 0, `${tag} Enter no teclado reduz a foto (zoom acessível)`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    check(await page.locator("dialog.pdp-lightbox[open]").count() === 0, `${tag} Esc fecha a tela cheia`);
    console.log(`${tag} pdp-fisico CLS=${cls.toFixed(3)} erros=${errors.length} ${errors.join(" | ")}`);
    check(cls < 0.1, `${tag} PDP CLS < 0,1`);
    check(errors.length === 0, `${tag} PDP sem erro de console/hidratação`);
    await page.close();
  }

  // Home e listagem com demo: card de produto demo não vai para o carrinho
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos`);
    const buttons = page.locator(".store-card button.store-card-btn");
    const n = await buttons.count();
    let enabled = 0;
    for (let i = 0; i < n; i += 1) if (await buttons.nth(i).isEnabled()) enabled += 1;
    check(n > 0 && enabled === 0, `${tag} cards demo com compra bloqueada (${n} botões, ${enabled} ativos)`);
    check(errors.length === 0, `${tag} listagem demo sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // PDP digital e de afiliado
  for (const [name, slug] of [["pdp-digital", "sistema-pdv-gestao-comercial-smkon-retail"], ["pdp-afiliado", "luminaria-barra-led-monitor-achado-shopee"]]) {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos/${slug}`);
    await page.screenshot({ path: `${out}/${name}-${tag}.jpg`, type: "jpeg", quality: 72 });
    const text = await page.locator("body").innerText();
    if (name === "pdp-afiliado") {
      check(/pode receber comiss/i.test(text), `${tag} aviso de comissão do afiliado`);
      check(!/vendedores oficiais|com desconto/i.test(text), `${tag} afiliado sem "oficial"/"desconto" sem evidência`);
    }
    check(errors.length === 0, `${tag} ${name} sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // Sem banco e sem demo: estados honestos
  {
    const { page, errors } = await open(ctx, `${BARE}/loja/produtos`);
    await page.screenshot({ path: `${out}/listagem-indisponivel-${tag}.jpg`, type: "jpeg", quality: 72 });
    const text = await page.locator("body").innerText();
    check(/Não conseguimos carregar o catálogo/.test(text), `${tag} listagem sem banco mostra erro honesto`);
    check(!/\/loja\/produtos\/[a-z0-9-]+|demo-kb-01|Apex 75/i.test(await page.locator("main").first().innerHTML()), `${tag} listagem sem banco não mostra produto demo`);
    check(errors.length === 0, `${tag} listagem sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }
  {
    const { page, errors } = await open(ctx, `${BARE}/loja/produtos/teclado-mecanico-smkon-apex-75-wireless`);
    await page.screenshot({ path: `${out}/pdp-indisponivel-${tag}.jpg`, type: "jpeg", quality: 72 });
    check(/Não conseguimos carregar este produto/.test(await page.locator("body").innerText()), `${tag} PDP sem banco mostra erro com nova tentativa`);
    check(errors.length === 0, `${tag} PDP indisponível sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }
  {
    const { page } = await open(ctx, `${BARE}/`);
    check(/Não conseguimos carregar o catálogo/.test(await page.locator("body").innerText()), `${tag} home sem banco mostra erro honesto`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(failures.length ? `\n${failures.length} falha(s)` : "\nTodas as verificações passaram.");
process.exit(failures.length ? 1 : 0);
