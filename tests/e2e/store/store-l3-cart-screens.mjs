// L3 — captura e verifica a sacola (drawer e /loja/carrinho) em 1440 e 390 px.
// Uso (dois servidores do mesmo build):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &   # catálogo de demonstração ligado
//   npx next start -p 3101 &                       # sem Supabase e sem demo (como produção sem banco)
//   node tests/e2e/store/store-l3-cart-screens.mjs docs/loja/l3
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

// Sacola salva no aparelho com dados velhos: preço antigo, quantidade acima do estoque (25)
// e um produto que não existe mais. A conferência tem de corrigir e avisar.
const STALE_CART = [
  {
    productId: "demo-ms-03", variantId: null, variantLabel: null, name: "Mouse Ultraleve SMKON Carbon Pro 26K DPI",
    slug: "mouse-ultraleve-smkon-carbon-pro", priceCents: 25900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
    quantity: 30, fulfillmentMode: "internal_physical", maxStock: 99, trackInventory: true, weightGrams: 200,
    dimensions: { height: 5, width: 15, length: 20 },
  },
  {
    productId: "demo-dig-05", variantId: null, variantLabel: null, name: "Pack de planilhas",
    slug: "pack-planilhas-automacao-ecommerce-pro", priceCents: 7900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
    quantity: 1, fulfillmentMode: "internal_digital", maxStock: 1, trackInventory: false,
  },
  {
    productId: "demo-removido", variantId: null, variantLabel: null, name: "Produto antigo",
    slug: "produto-antigo", priceCents: 1000, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
    quantity: 1, fulfillmentMode: "internal_physical", maxStock: 5, trackInventory: true,
  },
];

async function cls(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let total = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) total += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(total), 300);
  }));
}

function watch(page) {
  const errors = [];
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Sem Supabase local: prefetch do Painel (503), validação de cupom e conferência sem banco (503 esperados).
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 &&
        failedResources.every((u) => /\/painel\?_rsc=|\/api\/store\/(coupons\/validate|cart)$/.test(u))) return;
    errors.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  return errors;
}

async function seed(ctx, base, cart) {
  const page = await ctx.newPage();
  await page.goto(`${base}/loja/termos`, { waitUntil: "domcontentloaded" });
  await page.evaluate((c) => {
    localStorage.clear();
    localStorage.setItem("smkon_cart_v1", JSON.stringify(c));
  }, cart);
  await page.close();
}

async function openDrawer(page, mobile) {
  const bag = page.locator(".store-tool-bag").first();
  if (await bag.isVisible().catch(() => false)) {
    await bag.click();
  } else {
    // Celular: o botão da sacola fica no menu do cabeçalho.
    await page.locator("[aria-label='Abrir menu de navegação']").first().click();
    await page.getByText(/Ir para Sacola/).first().click();
  }
  await page.locator(".cart-drawer").waitFor({ state: "visible" });
  void mobile;
}

const browser = await chromium.launch();
for (const [tag, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  const mobile = tag === "390";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, locale: "pt-BR" });

  // 1. Página do carrinho com sacola velha: sem erro de hidratação, conferência corrige e avisa.
  {
    await seed(ctx, DEMO, STALE_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${DEMO}/loja/carrinho`, { waitUntil: "networkidle" });
    await page.locator(".cart-notice").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const notice = await page.locator(".cart-notices").innerText().catch(() => "");
    check(/Atualizamos sua sacola/.test(notice), `${tag} carrinho avisa a conferência`);
    check(/Produto antigo saiu da loja/.test(notice), `${tag} produto que saiu da loja é retirado e avisado`);
    check(/limite é de 10 unidades por pedido/.test(notice), `${tag} quantidade acima do limite desce ao limite por pedido (igual à PDP)`);
    check(/mudou de preço/.test(notice), `${tag} preço novo do catálogo é avisado`);
    check(await page.locator(".cart-page .cart-line").count() === 2, `${tag} carrinho com 2 linhas depois da conferência`);
    const qty = await page.locator(".cart-page .cart-line .cart-qty output").first().innerText();
    check(qty.trim() === "10", `${tag} quantidade do mouse = 10 (${qty.trim()})`);
    check(await page.locator(".cart-page .cart-line .cart-qty button[aria-label^='Aumentar']").first().isDisabled(), `${tag} "+" travado no limite`);
    check(/Limite de 10 unidades por pedido/.test(await page.locator(".cart-page").innerText()), `${tag} diz por que o "+" travou`);
    check(await page.locator(".cart-page .cart-free").count() === 1, `${tag} barra de frete grátis com o mínimo da loja`);
    check(await page.locator(".cart-page .cart-xsell-item").count() >= 1, `${tag} sugestões discretas da mesma categoria`);
    const xsellText = await page.locator(".cart-page .cart-xsell").innerText().catch(() => "");
    check(!/Shopee/i.test(xsellText), `${tag} sugestão sem produto de afiliado`);
    check(!/Mouse Ultraleve/.test(xsellText), `${tag} sugestão sem item que já está na sacola`);
    check(!/100% protegida|compensação oficial|Eleve|inovador/i.test(await page.locator("main").first().innerText()), `${tag} sem copy inflada`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} carrinho CLS < 0,1 (${shift.toFixed(3)})`);
    await page.screenshot({ path: `${out}/carrinho-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });
    check(errors.length === 0, `${tag} carrinho sem erro de console/hidratação ${errors.join(" | ")}`);

    // Cupom recolhido; sem banco a validação responde com erro honesto.
    await page.locator(".cart-summary .cart-coupon-toggle").click();
    const input = page.locator(".cart-summary .cart-coupon-row input");
    check(await input.evaluate((el) => el === document.activeElement), `${tag} cupom abre com foco no campo`);
    await input.fill("teste10");
    check((await input.inputValue()) === "TESTE10", `${tag} cupom em maiúsculas`);
    await page.locator(".cart-summary .cart-coupon-row button").click();
    await page.locator(".cart-summary .cart-coupon-error").waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    check(await page.locator(".cart-summary .cart-coupon-error").count() === 1, `${tag} cupom sem serviço mostra erro (sem desconto inventado)`);
    check(await page.locator(".cart-totals .is-discount").count() === 0, `${tag} nenhum desconto aplicado sem validação`);

    // CEP: sem Melhor Envio a cotação volta como estimativa sinalizada.
    await page.locator(".cart-cep input").fill("01310100");
    await page.locator(".cart-quote").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const quotes = await page.locator(".cart-quote").count();
    check(quotes >= 1, `${tag} frete calculado pelo CEP (${quotes} opções)`);
    if (quotes > 0) {
      check(/estimad/i.test(await page.locator(".cart-quotes").innerText()), `${tag} frete sem transportadora é sinalizado como estimativa`);
      check(/Frete/.test(await page.locator(".cart-summary .cart-totals").innerText()), `${tag} frete entra no resumo`);
    }

    // Salvar para depois: vai para os favoritos e sai da sacola.
    await page.locator(".cart-page .cart-line").first().getByRole("button", { name: "Salvar para depois" }).click();
    check(await page.locator(".cart-page .cart-line").count() === 1, `${tag} salvar para depois tira a linha`);
    check(/foi para os favoritos/.test(await page.locator(".cart-page").innerText()), `${tag} avisa que foi para os favoritos`);
    const favs = await page.evaluate(() => JSON.parse(localStorage.getItem("smkon_wishlist_v1") || "[]"));
    check(favs.includes("demo-ms-03"), `${tag} item entrou nos favoritos`);
    if (mobile) check(await page.locator(".cart-mobile-bar").isVisible(), `${tag} barra fixa com total no celular`);
    await page.close();
  }

  // 2. Drawer: diálogo com foco preso, Esc fecha e devolve o foco, sugestão entra com um toque.
  {
    await seed(ctx, DEMO, [STALE_CART[0]]);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${DEMO}/loja/produtos`, { waitUntil: "networkidle" });
    await openDrawer(page, mobile);
    const dialog = page.locator(".cart-drawer[role='dialog'][aria-modal='true']");
    check(await dialog.count() === 1, `${tag} drawer é diálogo modal`);
    check(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Fechar sacola"), `${tag} foco vai para o fechar`);
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    check(await page.evaluate(() => Boolean(document.activeElement?.closest(".cart-drawer"))), `${tag} Tab não sai do drawer`);
    await page.locator(".cart-drawer .cart-xsell-item").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    check(await page.locator(".cart-drawer .cart-free").count() === 1, `${tag} drawer com barra de frete grátis`);
    check(await page.locator(".cart-drawer .cart-coupon-toggle").count() === 1, `${tag} drawer com cupom recolhido`);
    const linesBefore = await page.locator(".cart-drawer .cart-line").count();
    const add = page.locator(".cart-drawer .cart-xsell-item button.cart-xsell-add").first();
    if (await add.count()) {
      await add.click();
      check(await page.locator(".cart-drawer .cart-line").count() === linesBefore + 1, `${tag} sugestão entra na sacola com um toque`);
      check(await page.locator(".store-cart-toast, .cart-toast").count() === 0, `${tag} sem toast por cima do drawer`);
      // A conferência que volta depois não pode remover o item recém-adicionado (revisão do #159).
      await page.waitForTimeout(1500);
      check(await page.locator(".cart-drawer .cart-line").count() === linesBefore + 1, `${tag} item adicionado continua depois da conferência`);
      check(!/saiu da loja/.test(await page.locator(".cart-drawer").innerText()), `${tag} sem aviso falso de "saiu da loja"`);
    } else {
      check(false, `${tag} drawer sem sugestão com "Adicionar"`);
    }
    await page.screenshot({ path: `${out}/drawer-${tag}.jpg`, type: "jpeg", quality: 80 });
    await page.keyboard.press("Escape");
    check(await page.locator(".cart-drawer").count() === 0, `${tag} Esc fecha o drawer`);
    if (!mobile) {
      check(await page.evaluate(() => document.activeElement?.classList.contains("store-tool-bag")), `${tag} foco volta ao botão da sacola`);
    }
    check(errors.length === 0, `${tag} drawer sem erro de console ${errors.join(" | ")}`);

    // Esvaziar pede confirmação; vazio mostra o caminho de volta.
    await page.goto(`${DEMO}/loja/carrinho`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Esvaziar sacola" }).click();
    check(await page.locator(".cart-page .cart-line").count() > 0, `${tag} esvaziar pede confirmação antes`);
    await page.locator(".cart-confirm").getByRole("button", { name: "Esvaziar" }).click();
    check(/Sua sacola está vazia/.test(await page.locator("main").first().innerText()), `${tag} estado vazio útil`);
    check(await page.locator(".cart-page-empty a[href='/loja/produtos']").count() === 1, `${tag} vazio leva aos produtos`);
    await page.screenshot({ path: `${out}/vazio-${tag}.jpg`, type: "jpeg", quality: 80 });
    await page.close();
  }

  // 3. Sem banco (produção sem Supabase): não inventa estoque, avisa e mantém a sacola.
  {
    await seed(ctx, BARE, [STALE_CART[0]]);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${BARE}/loja/carrinho`, { waitUntil: "load" });
    await page.locator(".cart-notice.is-muted").waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    check(/Não conseguimos conferir estoque e preço agora/.test(await page.locator("main").first().innerText()), `${tag} sem banco avisa que não conferiu`);
    check(await page.locator(".cart-page .cart-line").count() === 1, `${tag} sem banco mantém a sacola`);
    await page.screenshot({ path: `${out}/sem-banco-${tag}.jpg`, type: "jpeg", quality: 80 });
    check(errors.length === 0, `${tag} sem banco sem erro de console ${errors.join(" | ")}`);
    await page.close();
  }

  await ctx.close();
}
await browser.close();

if (failures.length > 0) {
  console.error(`\n${failures.length} falha(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nTodas as verificações passaram.");
