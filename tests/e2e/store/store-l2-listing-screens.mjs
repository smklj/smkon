// L2 — captura e verifica card, listagem, filtros em drawer e home em 1440 e 390 px.
// Uso (dois servidores do mesmo build):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &   # catálogo de demonstração ligado
//   npx next start -p 3101 &                       # sem Supabase e sem demo (como produção sem banco)
//   node tests/e2e/store/store-l2-listing-screens.mjs docs/loja/l2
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

async function cls(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let total = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) total += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(total), 300);
  }));
}

async function open(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Sem Supabase local, o prefetch do link do Painel responde 503. Não é da loja.
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 && failedResources.every((u) => /\/painel\?_rsc=/.test(u))) return;
    errors.push(m.text().slice(0, 160));
  });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(url, { waitUntil: "networkidle" });
  return { page, errors };
}

const browser = await chromium.launch();
for (const [tag, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  const mobile = tag === "390";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, locale: "pt-BR" });

  // Home: sem contagem regressiva falsa, aviso de afiliado, fatos verificáveis, sem bloco de serviço.
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja`);
    const text = await page.locator("main, body").first().innerText();
    check(!/ciclo termina|Ofertas do dia/i.test(text), `${tag} home sem contagem regressiva falsa`);
    check(/a SMKON pode receber comissão/.test(text), `${tag} home declara comissão de afiliado`);
    check(!/Simular Orçamento Agora|curadoria verificada|garantia SMKON|Rastrado/i.test(text), `${tag} home sem copy inflada`);
    check(await page.locator(".home-facts a[href='/loja/trocas']").count() === 1, `${tag} home liga a devolução à política`);
    check(await page.locator(".store-hero-actions a").count() === 1, `${tag} hero com um CTA`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} home CLS < 0,1 (${shift.toFixed(3)})`);
    check(errors.length === 0, `${tag} home sem erro de console (${errors.join(" | ")})`);
    await page.screenshot({ path: `${out}/home-${tag}.jpg`, quality: 80 });
    await page.close();
  }

  // Listagem: cards, selos, preço, afiliado, trilha.
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos`);
    const cards = page.locator(".pcard");
    const n = await cards.count();
    check(n >= 8, `${tag} listagem com cards (${n})`);
    let maxBadges = 0;
    for (let i = 0; i < n; i += 1) maxBadges = Math.max(maxBadges, await cards.nth(i).locator(".pcard-badge").count());
    check(maxBadges <= 2, `${tag} no máximo 2 selos por card (${maxBadges})`);
    const kb = page.locator(".pcard", { hasText: "Teclado Mecânico" });
    check(/A partir de/.test(await kb.innerText()), `${tag} card com variações de preço mostra "A partir de"`);
    check(/Escolha switch e layout|Demonstração/.test(await kb.innerText()), `${tag} card com variação não mostra estoque somado`);
    const aff = page.locator(".pcard", { hasText: "Vendido e entregue pela Shopee" }).first();
    check(/a SMKON pode receber comissão/.test(await aff.innerText()), `${tag} card de afiliado declara comissão`);
    check((await aff.locator("a[rel~='sponsored']").count()) === 1, `${tag} link de afiliado com rel=sponsored`);
    const buy = page.locator(".pcard button.pcard-btn");
    let enabled = 0;
    for (let i = 0; i < (await buy.count()); i += 1) if (await buy.nth(i).isEnabled()) enabled += 1;
    check(enabled === 0, `${tag} cards demo com compra bloqueada (${enabled} ativos)`);
    check(await page.locator(".store-crumbs [aria-current='page']").innerText() === "Produtos", `${tag} trilha termina em Produtos`);
    check(!(await page.locator("option[value='score']").count()), `${tag} sem ordenação por nota interna`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} listagem CLS < 0,1 (${shift.toFixed(3)})`);
    check(errors.length === 0, `${tag} listagem sem erro de console (${errors.join(" | ")})`);
    await page.screenshot({ path: `${out}/listagem-${tag}.jpg`, quality: 80 });

    if (!mobile) {
      // Troca de foto no hover (o teclado tem duas fotos).
      const alt = kb.locator(".pcard-img-alt");
      check(await alt.count() === 1, `${tag} card com 2 fotos tem foto de hover`);
      await kb.hover({ position: { x: 60, y: 60 } });
      await page.waitForTimeout(400);
      const opacity = await alt.evaluate((el) => getComputedStyle(el).opacity);
      check(opacity === "1", `${tag} hover mostra a segunda foto (opacity ${opacity})`);
      await kb.screenshot({ path: `${out}/card-hover-${tag}.jpg`, quality: 85 });
    }

    // Drawer: escolher tipo + preço, contagem ao vivo, aplicar.
    await page.getByRole("button", { name: /^Filtros/ }).click();
    const dialog = page.getByRole("dialog", { name: "Filtros" });
    check(await dialog.isVisible(), `${tag} drawer de filtros abre`);
    await dialog.getByLabel("Produtos físicos").check();
    await page.waitForTimeout(700);
    const apply = dialog.locator(".cdrawer-apply");
    const label1 = await apply.innerText();
    check(/^Ver \d+ produtos?$/.test(label1), `${tag} contagem ao vivo após escolher tipo ("${label1}")`);
    await dialog.getByRole("button", { name: "Até R$ 100" }).click();
    await page.waitForTimeout(700);
    const label2 = await apply.innerText();
    check(label2 !== label1, `${tag} contagem muda com a faixa de preço ("${label2}")`);
    await page.screenshot({ path: `${out}/drawer-${tag}.jpg`, quality: 80 });
    // Volta para uma combinação com resultado e aplica.
    await dialog.getByRole("button", { name: "Até R$ 100" }).click();
    await dialog.getByLabel("Só produtos com estoque").check();
    await page.waitForTimeout(700);
    await apply.click();
    await page.waitForURL(/tipo=fisico/);
    await page.waitForLoadState("networkidle");
    check(/tipo=fisico&disponivel=1/.test(page.url()), `${tag} filtros combinados na URL (${page.url().split("?")[1]})`);
    const chips = await page.locator(".catalog-chip").allInnerTexts();
    check(chips.length === 2, `${tag} chips dos filtros aplicados (${chips.map((c) => c.replace(/\s+/g, " ")).join(" | ")})`);
    // Ordenação preserva os filtros.
    await page.locator(".catalog-sort select").selectOption("price_asc");
    await page.waitForURL(/ordem=price_asc/);
    check(/tipo=fisico/.test(page.url()) && /disponivel=1/.test(page.url()), `${tag} ordenar mantém os filtros`);
    // Remover um chip tira só aquele filtro.
    await page.locator(".catalog-chip", { hasText: "Com estoque" }).click();
    await page.waitForURL((u) => !/disponivel/.test(u.toString()));
    check(/tipo=fisico/.test(page.url()), `${tag} remover chip mantém o resto`);
    check(errors.length === 0, `${tag} fluxo de filtros sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // Estado vazio útil.
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos?tipo=fisico&preco_max=50`);
    const text = await page.locator(".catalog-empty").innerText();
    check(/Nenhum produto com esses filtros/.test(text), `${tag} vazio explica o motivo`);
    check(await page.locator(".catalog-empty-suggestions a").count() >= 1, `${tag} vazio sugere tirar um filtro com contagem real`);
    check(await page.getByRole("link", { name: "Limpar filtros" }).count() === 1, `${tag} vazio oferece limpar filtros`);
    check(errors.length === 0, `${tag} vazio sem erro de console (${errors.join(" | ")})`);
    await page.screenshot({ path: `${out}/vazio-${tag}.jpg`, quality: 80 });
    await page.close();
  }

  // Busca hostil não quebra a consulta.
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos?q=${encodeURIComponent("mouse,(status.eq.x)")}`);
    check(await page.locator("h1").innerText() === "Resultados para “mouse status.eq.x”", `${tag} busca saneada no título`);
    check(errors.length === 0, `${tag} busca hostil sem erro de console`);
    await page.close();
  }

  // Página além do fim vai para a última que existe; busca vazia após saneamento não mostra tudo.
  {
    const { page, errors } = await open(ctx, `${DEMO}/loja/produtos?tipo=fisico&pagina=7`);
    check(!/pagina=7/.test(page.url()) && (await page.locator(".pcard").count()) > 0, `${tag} página fora do intervalo redireciona (${page.url().split("?")[1]})`);
    await page.goto(`${DEMO}/loja/produtos?q=((`, { waitUntil: "networkidle" });
    check((await page.locator(".pcard").count()) === 0 && /Nada encontrado para essa busca/.test(await page.locator("body").innerText()), `${tag} busca "((" não lista tudo`);
    await page.goto(`${DEMO}/loja/produtos/teclado-mecanico-smkon-apex-75-wireless`, { waitUntil: "networkidle" });
    const crumb = await page.locator(".pdp-breadcrumb a", { hasText: "Tecnologia & Setup" }).getAttribute("href");
    check(crumb === "/loja/produtos?categoria=tecnologia", `${tag} trilha da PDP filtra pela categoria (${crumb})`);
    check(errors.length === 0, `${tag} redirecionamento e busca sem erro de console (${errors.join(" | ")})`);
    await page.close();
  }

  // Sem banco e sem demo: estado honesto, sem card.
  {
    const { page } = await open(ctx, `${BARE}/loja/produtos`);
    check(await page.locator(".pcard").count() === 0, `${tag} sem catálogo não mostra card`);
    check(/Não conseguimos carregar o catálogo/.test(await page.locator("body").innerText()), `${tag} sem catálogo mostra o aviso`);
    await page.close();
  }

  await ctx.close();
}
await browser.close();

console.log(failures.length === 0 ? "\nTUDO OK" : `\n${failures.length} FALHA(S)`);
process.exit(failures.length === 0 ? 0 : 1);
