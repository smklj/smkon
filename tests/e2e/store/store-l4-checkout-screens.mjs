// L4 — captura e verifica o checkout em 1440 e 390 px.
// Uso (dois servidores do mesmo build):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &                                  # demo, sem Mercado Pago
//   MERCADO_PAGO_ACCESS_TOKEN=TEST-visual npx next start -p 3101 &                 # sem banco, com "token" (nenhuma chamada sai: sem banco o pedido para antes)
//   node tests/e2e/store/store-l4-checkout-screens.mjs docs/loja/l4
// A rota /api/store/cep é interceptada (resposta fixa), para o teste não depender da rede.
// Não é spec do Playwright Test (testMatch só pega *.spec.mjs); Playwright vem do NODE_PATH.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const DEMO = "http://localhost:3100";
const READY = "http://localhost:3101";
const out = process.argv[2] || ".";
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
}

const DEMO_CART = [
  {
    productId: "demo-ms-03", variantId: null, variantLabel: null, name: "Mouse Ultraleve SMKON Carbon Pro 26K DPI",
    slug: "mouse-ultraleve-smkon-carbon-pro", priceCents: 34900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
    quantity: 1, fulfillmentMode: "internal_physical", maxStock: 25, trackInventory: true, weightGrams: 200,
    dimensions: { height: 5, width: 15, length: 20 },
  },
  {
    productId: "demo-dig-05", variantId: null, variantLabel: null, name: "Pack de planilhas",
    slug: "pack-planilhas-automacao-ecommerce-pro", priceCents: 7900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
    quantity: 1, fulfillmentMode: "internal_digital", maxStock: 1, trackInventory: false,
  },
];
// Ids no formato real (uuid): sem banco a sacola fica como está ("não conseguimos conferir").
const REAL_CART = [
  { ...DEMO_CART[0], productId: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", name: "Teclado mecânico 75%", slug: "teclado-mecanico-75" },
  { ...DEMO_CART[1], productId: "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", name: "Guia de precificação (PDF)", slug: "guia-precificacao" },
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
    // Sem Supabase local: prefetch do Painel, conferência da sacola, cupom e o próprio checkout (503 esperados).
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 &&
        failedResources.every((u) => /\/painel\?_rsc=|\/api\/store\/(coupons\/validate|cart|checkout)$/.test(u))) return;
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

// O servidor consulta o ViaCEP (fora da rede do teste); aqui a resposta da nossa API é fixa.
async function mockViaCep(page) {
  await page.route(/\/api\/store\/cep\/(\d{8})$/, (route) => {
    const cep = route.request().url().match(/cep\/(\d{8})$/)[1];
    return cep === "01310100"
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, street: "Avenida Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" }) })
      : route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ ok: false, code: "not_found" }) });
  });
}

const browser = await chromium.launch();
for (const [tag, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  const mobile = tag === "390";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, locale: "pt-BR" });

  // 1. Sem Mercado Pago: o checkout diz que o pagamento aguarda configuração e não deixa criar pedido.
  {
    await seed(ctx, DEMO, DEMO_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    await mockViaCep(page);
    await page.goto(`${DEMO}/loja/checkout`, { waitUntil: "networkidle" });
    await page.locator(".chk-blocked").waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const main = await page.locator("main").first().innerText();
    check(/Pagamentos aguardando configuração/.test(main), `${tag} sem Mercado Pago avisa "aguardando configuração"`);
    check(/Nenhum pedido é criado e nada é cobrado/.test(main), `${tag} diz que nada é criado nem cobrado`);
    check(await page.locator(".chk-submit").isDisabled(), `${tag} botão de pagar desligado sem meio de pagamento`);
    check(await page.locator("fieldset.chk-pay input[type=radio]").first().isDisabled(), `${tag} formas de pagamento desligadas`);
    check(!/CRIPTOGRAFADO|antifraude|Reserva garantida|Eleve|inovador|100% protegid/i.test(main), `${tag} sem copy inflada nem promessa falsa`);
    check(/vale 30 dias e\s+abre até 10 vezes/.test(main), `${tag} regra do download digital explícita`);
    check(await page.locator("style[data-inline], [style*='rgba(184, 134, 11']").count() === 0, `${tag} sem estilo inline herdado`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} checkout CLS < 0,1 (${shift.toFixed(3)})`);
    await page.screenshot({ path: `${out}/checkout-sem-pagamento-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });
    check(errors.length === 0, `${tag} sem erro de console/hidratação ${errors.join(" | ")}`);
    await page.close();
  }

  // 2. Com Mercado Pago (sem banco): validação amigável, CEP preenche o endereço, erro do servidor legível.
  {
    // 2a. Sem Melhor Envio: item físico não vira pedido (o frete seria a tabela de estimativa).
    {
      await seed(ctx, READY, REAL_CART);
      const page = await ctx.newPage();
      const errors = watch(page);
      await page.goto(`${READY}/loja/checkout`, { waitUntil: "load" });
      await page.locator(".chk-blocked").waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
      check(/Frete aguardando configuração/.test(await page.locator("main").first().innerText()), `${tag} sem transportadora avisa "frete aguardando configuração"`);
      check(await page.locator(".chk-submit").isDisabled(), `${tag} sem transportadora não deixa pagar item físico`);
      check(errors.length === 0, `${tag} sem erro de console ${errors.join(" | ")}`);
      await page.close();
    }

    // 2b. Fluxo do formulário: aqui a prontidão do frete é simulada como ligada (só no teste),
    // para exercitar validação, CEP e cotação; o servidor continua recusando de verdade no envio.
    await seed(ctx, READY, REAL_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    await mockViaCep(page);
    await page.route(/\/api\/store\/checkout$/, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ payment: { ready: true }, shipping: { live: true }, email: { ready: false } }) })
        : route.continue());
    await page.goto(`${READY}/loja/checkout`, { waitUntil: "load" });
    await page.locator(".chk-submit").waitFor({ state: "visible" });
    await page.waitForResponse((r) => r.url().endsWith("/api/store/checkout"), { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    check(await page.locator(".chk-blocked").count() === 0, `${tag} com token não mostra o bloqueio`);
    check(!(await page.locator(".chk-submit").isDisabled()), `${tag} botão de pagar ligado`);
    check((await page.locator(".chk-submit").innerText()).trim() === "Gerar Pix", `${tag} botão diz a ação (o valor fica no total, que o servidor recalcula)`);

    // Erro só depois do blur, não enquanto digita.
    await page.fill("#chk-name", "Maria");
    check(await page.locator("#chk-name-error").count() === 0, `${tag} sem erro enquanto digita`);
    await page.locator("#chk-email").focus();
    check(/sobrenome/.test(await page.locator("#chk-name-error").innerText().catch(() => "")), `${tag} nome sem sobrenome avisado no blur`);
    check((await page.getAttribute("#chk-name", "aria-invalid")) === "true", `${tag} aria-invalid no campo com erro`);
    check((await page.getAttribute("#chk-name", "aria-describedby"))?.includes("chk-name-error"), `${tag} erro ligado por aria-describedby`);

    await page.fill("#chk-email", "maria@gmail.con");
    await page.locator("#chk-phone").focus();
    check(/Você quis dizer/.test(await page.locator("#chk-email-hint").innerText().catch(() => "")), `${tag} sugere domínio do e-mail`);
    await page.locator("#chk-email-hint button").click();
    check((await page.inputValue("#chk-email")) === "maria@gmail.com", `${tag} sugestão aplicada com um toque`);

    await page.fill("#chk-cpf", "52998224724");
    check((await page.inputValue("#chk-cpf")) === "529.982.247-24", `${tag} CPF com máscara`);
    await page.locator("#chk-phone").focus();
    check(/não é válido/.test(await page.locator("#chk-cpf-error").innerText().catch(() => "")), `${tag} CPF com dígito errado recusado`);

    // Envio com campos faltando: resumo dos erros e foco no primeiro.
    await page.locator(".chk-submit").click();
    check(/Confira \d+ campos/.test(await page.locator(".chk-submit-error").innerText().catch(() => "")), `${tag} resumo dos campos com erro`);
    check(await page.evaluate(() => document.activeElement?.id) === "chk-name", `${tag} foco vai para o primeiro campo com erro`);
    await page.screenshot({ path: `${out}/checkout-erros-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });

    // Corrige tudo; CEP preenche rua, bairro, cidade e UF e leva o foco ao número.
    await page.fill("#chk-name", "Maria Clara Oliveira");
    await page.fill("#chk-cpf", "52998224725");
    await page.fill("#chk-phone", "11912345678");
    check((await page.inputValue("#chk-phone")) === "(11) 91234-5678", `${tag} celular com máscara`);
    await page.fill("#chk-cep", "01310100");
    await page.waitForFunction(() => document.querySelector("#chk-city")?.value === "São Paulo", null, { timeout: 5000 }).catch(() => {});
    check((await page.inputValue("#chk-street")) === "Avenida Paulista", `${tag} CEP preenche a rua`);
    check((await page.inputValue("#chk-state")) === "SP", `${tag} CEP preenche a UF`);
    check(await page.evaluate(() => document.activeElement?.id) === "chk-number", `${tag} foco vai para o número depois do CEP`);
    await page.fill("#chk-number", "1000");
    check(await page.locator(".chk-submit-error").count() === 0, `${tag} resumo de erros some quando tudo foi corrigido`);
    await page.locator(".chk-quotes .cart-quote").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const quotes = await page.locator(".chk-quotes .cart-quote").count();
    check(quotes >= 1, `${tag} frete calculado pelo CEP (${quotes} opções)`);
    if (quotes > 0) check(/estimad/i.test(await page.locator(".chk-quotes").innerText()), `${tag} frete sem transportadora sinalizado como estimativa`);

    await page.locator(".chk-pay-option", { hasText: "Cartão de crédito" }).click();
    check(/Continuar para o cartão/.test(await page.locator(".chk-submit").innerText()), `${tag} botão muda com a forma de pagamento`);
    await page.locator(".chk-pay-option", { hasText: "Pix" }).click();

    if (mobile) {
      await page.locator(".chk-mobile-summary-toggle").click();
      check(await page.locator("#chk-mobile-items .chk-item").count() === 2, `${tag} resumo recolhível mostra os itens`);
    }
    const shift = await cls(page);
    check(shift < 0.1, `${tag} checkout preenchido CLS < 0,1 (${shift.toFixed(3)})`);
    await page.screenshot({ path: `${out}/checkout-preenchido-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });

    // Sem banco o servidor recusa com mensagem legível (e a página não perde os dados).
    await page.locator(".chk-submit").click();
    await page.locator(".chk-submit-error").waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    check(/indisponível/i.test(await page.locator(".chk-submit-error").innerText().catch(() => "")), `${tag} erro do servidor aparece no resumo`);
    check((await page.inputValue("#chk-name")) === "Maria Clara Oliveira", `${tag} dados continuam no formulário`);
    check(errors.length === 0, `${tag} sem erro de console/hidratação ${errors.join(" | ")}`);
    await page.close();
  }

  await ctx.close();
}

// 3. Rotas de download: link mal formado recusa; rota do pedido sem acesso volta para a página do pedido.
{
  const ctx = await browser.newContext();
  const req = ctx.request;
  const badCep = await req.get(`${READY}/api/store/cep/123`);
  check(badCep.status() === 400, `CEP mal formado → 400 (${badCep.status()})`);
  const bad = await req.get(`${READY}/api/store/download/abc`, { maxRedirects: 0 });
  check(bad.status() === 400, `download com token mal formado → 400 (${bad.status()})`);
  const confirm = await req.get(`${READY}/api/store/download/${"a".repeat(48)}`, { maxRedirects: 0 });
  const confirmHtml = await confirm.text();
  check(confirm.status() === 200 && /method="post"/.test(confirmHtml), "link do e-mail com GET só mostra o botão (não gasta acesso)");
  {
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${READY}/api/store/download/${"a".repeat(48)}`);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check(bg === "rgb(11, 11, 12)", `página do link respeita a CSP e fica legível (${bg})`);
    await page.setViewportSize({ width: 390, height: 640 });
    await page.screenshot({ path: `${out}/download-confirmar-390.jpg`, type: "jpeg", quality: 80 });
    check(errors.length === 0, `página do link sem erro de console/CSP ${errors.join(" | ")}`);
    await page.close();
  }
  const noAccess = await req.get(`${READY}/api/store/orders/SMK-ABC12/downloads/6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b`, { maxRedirects: 0 });
  check(noAccess.status() === 303 && /\/loja\/pedido\/SMK-ABC12$/.test(noAccess.headers().location || ""), `download sem acesso volta ao pedido (${noAccess.status()})`);
  const ready = await req.get(`${READY}/api/store/checkout`);
  const readyJson = await ready.json();
  check(readyJson.payment?.ready === true && readyJson.email?.ready === false && readyJson.shipping?.live === false, "prontidão: pagamento sim, frete e e-mail aguardando");
  check(!("webhookSigned" in (readyJson.payment || {})), "prontidão pública não diz nada sobre o webhook");
  check(!JSON.stringify(readyJson).includes("TEST-visual"), "prontidão não expõe o token");
  const blocked = await req.post(`${DEMO}/api/store/checkout`, {
    data: { items: [{ productId: "x", quantity: 1 }], customer: { name: "Maria Oliveira", email: "m@gmail.com", document: "52998224725", phone: "11912345678" } },
  });
  const blockedJson = await blocked.json();
  check(blocked.status() === 503 && blockedJson.code === "payment_not_configured", `checkout sem Mercado Pago não cria pedido (${blocked.status()} ${blockedJson.code})`);
  const invalid = await req.post(`${READY}/api/store/checkout`, {
    data: { items: [{ productId: "x", quantity: 1 }], customer: { name: "Maria", email: "m@gmail", document: "11111111111", phone: "123" } },
  });
  const invalidJson = await invalid.json();
  check(invalid.status() === 400 && invalidJson.fieldErrors?.document && invalidJson.fieldErrors?.name, "servidor devolve erro por campo (mesma regra da tela)");
  await ctx.close();
}
await browser.close();

if (failures.length > 0) {
  console.error(`\n${failures.length} falha(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nTodas as verificações passaram.");
