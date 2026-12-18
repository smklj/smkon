// L7 — lembrete de sacola: checkout (opt-in), páginas dos links do e-mail e API, em 1440 e 390 px.
// Uso (dois servidores do mesmo build, sem banco):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &                              # lembrete NÃO configurado
//   RESEND_API_KEY=re_visual STORE_EMAIL_FROM=loja@exemplo.com STORE_CART_RECOVERY_ENABLED=true \
//     CRON_SECRET=$(printf 'c%.0s' {1..40}) STORE_TOKEN_ENCRYPTION_KEY=visual MERCADO_PAGO_ACCESS_TOKEN=TEST-visual \
//     npx next start -p 3101 &                                                  # lembrete "configurado" (nenhum e-mail sai: sem banco)
//   node tests/e2e/store/store-l7-recovery-screens.mjs docs/loja/l7
// Rode com servidores recém-iniciados: o limite de taxa da API (20 por 5 min por IP) é em memória.
// Onde a tela depende do banco (sacola guardada, sacola restaurada, saída registrada), a resposta da
// NOSSA API é fixada pelo teste (page.route) — está marcado em cada passo. A API real é exercitada
// à parte (consentimento, prontidão, autorização da rodada, token inválido).
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const OFF = "http://localhost:3100";
const ON = "http://localhost:3101";
const out = process.argv[2] || ".";
const failures = [];
const CRON = "c".repeat(40);
const TOKEN = "55555555-5555-4555-8555-555555555555." + "ab".repeat(24);
const P1 = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

function check(cond, msg) {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
}

const REAL_CART = [
  {
    productId: P1, variantId: null, variantLabel: null, name: "Teclado mecânico 75%", slug: "teclado-mecanico-75",
    priceCents: 34900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg", quantity: 1,
    fulfillmentMode: "internal_physical", maxStock: 25, trackInventory: true, weightGrams: 200,
    dimensions: { height: 5, width: 15, length: 20 },
  },
];

const PRODUCT = {
  id: P1, organization_id: "org", name: "Teclado mecânico 75%", slug: "teclado-mecanico-75", sku: null,
  short_description: null, description: null, category: "Periféricos", subcategory: null, price_cents: 34900,
  compare_at_price_cents: null, currency: "BRL", image_urls: ["/brand/sem-foto.svg"], fulfillment_mode: "internal_physical",
  is_published_in_store: true, is_featured: false, is_bestseller: false, is_new_arrival: false, stock_quantity: 3,
  track_inventory: true, weight_grams: 800, height_cm: 5, width_cm: 35, length_cm: 15, affiliate_url: null,
  source: "smkon_store", digital_delivery_type: null, digital_benefits: [], digital_instructions: null, score: null,
  updated_at: "2026-12-13T00:00:00Z", variant_option_names: [],
};

async function cls(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let total = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) total += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(total), 300);
  }));
}

function watch(page, allowed = /\/painel\?_rsc=|\/api\/store\/(coupons\/validate|cart|checkout|cart-recovery(\/restore)?)$/) {
  const errors = [];
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Sem Supabase local: conferência da sacola e guardar a sacola respondem 503 (esperado).
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 && failedResources.every((u) => allowed.test(u))) return;
    errors.push(`${m.text().slice(0, 160)} [${failedResources.filter((u) => !allowed.test(u)).join(", ")}]`);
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

// ---------------------------------------------------------------------------------------------
// API real (sem navegador)
{
  const post = (base, path, body, headers = {}) =>
    fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), redirect: "manual" });
  const items = [{ productId: P1, variantId: null, quantity: 1 }];

  const off = await post(OFF, "/api/store/cart-recovery", { consent: true, email: "ana@exemplo.com", items });
  check(off.status === 503 && (await off.json()).code === "not_configured", "API sem configuração recusa guardar (503 not_configured)");

  const noConsent = await post(ON, "/api/store/cart-recovery", { email: "ana@exemplo.com", items });
  check(noConsent.status === 400 && (await noConsent.json()).code === "consent_required", "API sem consentimento não guarda (400)");
  const badEmail = await post(ON, "/api/store/cart-recovery", { consent: true, email: "ana@", items });
  check(badEmail.status === 400 && (await badEmail.json()).code === "invalid_email", "API recusa e-mail inválido");
  const demo = await post(ON, "/api/store/cart-recovery", { consent: true, email: "ana@exemplo.com", items: [{ productId: "demo-1", quantity: 1 }] });
  check(demo.status === 400 && (await demo.json()).code === "invalid_items", "API não guarda item de demonstração");
  const noDb = await post(ON, "/api/store/cart-recovery", { consent: true, email: "ana@exemplo.com", items });
  check(noDb.status === 503, `API sem banco responde 503 (${noDb.status})`);

  const runNoAuth = await post(ON, "/api/store/cart-recovery/run", {});
  check(runNoAuth.status === 401, "rodada sem CRON_SECRET: 401");
  const runWrong = await post(ON, "/api/store/cart-recovery/run", {}, { authorization: "Bearer errado" });
  check(runWrong.status === 401, "rodada com segredo errado: 401");
  const runOff = await post(OFF, "/api/store/cart-recovery/run", {}, { authorization: `Bearer ${CRON}` });
  check(runOff.status === 401, "rodada no servidor sem CRON_SECRET configurado: 401");
  const runOn = await post(ON, "/api/store/cart-recovery/run", {}, { authorization: `Bearer ${CRON}` });
  check(runOn.status === 503, `rodada configurada sem banco: 503 (${runOn.status})`);

  const restoreBad = await post(ON, "/api/store/cart-recovery/restore", { token: "x" });
  check(restoreBad.status === 400 && (await restoreBad.json()).code === "invalid_token", "restaurar com token inválido: 400");
  const optBad = await post(ON, "/api/store/cart-recovery/opt-out", { token: "x" });
  check(optBad.status === 400, "sair com token inválido: 400");
  const optGet = await fetch(`${ON}/api/store/cart-recovery/opt-out?t=${TOKEN}`, { redirect: "manual" });
  check(optGet.status === 303 && (optGet.headers.get("location") ?? "").includes(`/loja/carrinho/lembretes?t=${TOKEN}`),
    "GET do link de saída não age: leva à página com o botão (303)");
  const del = await fetch(`${ON}/api/store/cart-recovery`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "x" }) });
  check(del.status === 400, "apagar com token inválido: 400");

  const readyOff = await (await fetch(`${OFF}/api/store/checkout`)).json();
  const readyOn = await (await fetch(`${ON}/api/store/checkout`)).json();
  check(readyOff.cartRecovery?.ready === false && readyOn.cartRecovery?.ready === true, "prontidão do checkout informa o lembrete só como sim/não");
  check(!JSON.stringify(readyOn).includes("re_visual") && !JSON.stringify(readyOn).includes(CRON), "prontidão não expõe chave nenhuma");

  for (const path of ["/loja/carrinho/recuperar", "/loja/carrinho/lembretes"]) {
    const html = await (await fetch(`${ON}${path}?t=${TOKEN}`)).text();
    check(/<meta name="robots" content="noindex/.test(html), `${path} fora do índice`);
  }
}

const browser = await chromium.launch();
for (const [tag, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  const mobile = tag === "390";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, locale: "pt-BR" });

  // 1. Sem configuração: o checkout não oferece lembrete (nenhuma promessa que não sai).
  {
    await seed(ctx, OFF, REAL_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${OFF}/loja/checkout`, { waitUntil: "load" });
    await page.locator("#chk-email").waitFor({ state: "visible" });
    await page.waitForTimeout(1500);
    check(await page.locator(".chk-recovery").count() === 0, `${tag} sem e-mail/rodada configurados, o checkout não oferece lembrete`);
    check(errors.length === 0, `${tag} sem erro de console ${errors.join(" | ")}`);
    await page.close();
  }

  // 2. Configurado: opt-in desmarcado; marcar sem e-mail pede o e-mail; sem banco mostra o erro real.
  {
    await seed(ctx, ON, REAL_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${ON}/loja/checkout`, { waitUntil: "load" });
    const box = page.locator(".chk-recovery input[type=checkbox]");
    await box.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    check(await box.count() === 1, `${tag} checkout oferece o lembrete quando configurado`);
    check(!(await box.isChecked()), `${tag} lembrete desmarcado por padrão (consentimento explícito)`);
    const text = await page.locator(".chk-recovery").innerText();
    check(/No máximo 2 e-mails/.test(text) && /saída em 1 clique/.test(text) && /30\s+dias/.test(text), `${tag} regra do lembrete explícita (quantos, saída, retenção)`);
    check(!/Eleve|inovador|imperdível|corra|últimas unidades/i.test(text), `${tag} sem copy genérica nem urgência`);
    await box.check();
    check(/Preencha o e-mail/.test(await page.locator(".chk-recovery-status").innerText()), `${tag} marcado sem e-mail pede o e-mail`);
    const reqs = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/store/cart-recovery") && r.method() === "POST") reqs.push(r.postDataJSON()); });
    await page.fill("#chk-name", "Maria Clara Oliveira");
    await page.fill("#chk-email", "maria@exemplo.com");
    await page.locator(".chk-recovery-status.is-error").waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    check(reqs.length >= 1 && reqs[0].consent === true && reqs[0].email === "maria@exemplo.com", `${tag} guarda a sacola com consentimento quando o e-mail fica válido`);
    check(reqs.length >= 1 && reqs[0].items?.[0]?.productId === P1 && !("priceCents" in reqs[0].items[0]), `${tag} envia só ids e quantidade (o preço vem do catálogo)`);
    check(/Não conseguimos guardar|indisponível/.test(await page.locator(".chk-recovery-status").innerText().catch(() => "")), `${tag} sem banco, o erro real aparece (nada fingido)`);
    await page.screenshot({ path: `${out}/checkout-lembrete-erro-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: false });
    check(errors.length === 0, `${tag} sem erro de console/hidratação ${errors.join(" | ")}`);
    await page.close();
  }

  // 3. Sacola guardada (resposta da API fixada: sem banco local) e desmarcar apaga.
  {
    await seed(ctx, ON, REAL_CART);
    const page = await ctx.newPage();
    const errors = watch(page);
    let deleted = false;
    await page.route(/\/api\/store\/cart-recovery$/, (route) => {
      if (route.request().method() === "DELETE") {
        deleted = true;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, token: "a".repeat(48) }) });
    });
    await page.goto(`${ON}/loja/checkout`, { waitUntil: "load" });
    await page.fill("#chk-name", "Maria Clara Oliveira");
    await page.fill("#chk-email", "maria@exemplo.com");
    await page.locator(".chk-recovery input[type=checkbox]").check();
    await page.waitForFunction(() => /Guardada/.test(document.querySelector(".chk-recovery-status")?.textContent ?? ""), null, { timeout: 6000 }).catch(() => {});
    check(/Guardada\. Se o pedido não for concluído/.test(await page.locator(".chk-recovery-status").innerText()), `${tag} confirma que guardou e quando o lembrete sai`);
    const stored = await page.evaluate(() => localStorage.getItem("smkon_cart_recovery_v1"));
    check(Boolean(stored) && JSON.parse(stored).token === "a".repeat(48) && !/Maria/.test(stored), `${tag} aparelho guarda só o token e o e-mail autorizado`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} checkout com lembrete CLS < 0,1 (${shift.toFixed(3)})`);
    await page.locator(".chk-recovery").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/checkout-lembrete-guardado-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });

    // Recarregar mantém marcado; desmarcar apaga no servidor e no aparelho.
    await page.reload({ waitUntil: "load" });
    await page.locator(".chk-recovery input[type=checkbox]").waitFor({ state: "visible" });
    await page.waitForTimeout(200);
    check(await page.locator(".chk-recovery input[type=checkbox]").isChecked(), `${tag} volta ao checkout com o lembrete marcado`);
    await page.locator(".chk-recovery input[type=checkbox]").uncheck();
    await page.waitForTimeout(400);
    check(deleted, `${tag} desmarcar apaga a sacola guardada`);
    check(await page.evaluate(() => localStorage.getItem("smkon_cart_recovery_v1")) === null, `${tag} desmarcar esquece o token no aparelho`);
    check(errors.length === 0, `${tag} sem erro de console ${errors.join(" | ")}`);
    await page.close();
  }

  // 4. Link "Voltar para a sacola": sem token, token inválido (API real) e sucesso (resposta fixada).
  {
    const page = await ctx.newPage();
    const errors = watch(page, /\/painel\?_rsc=|\/api\/store\/(cart|cart-recovery\/restore)$/);
    await page.goto(`${ON}/loja/carrinho/recuperar`, { waitUntil: "load" });
    await page.locator(".recovery-card:visible h1").first().waitFor({ state: "visible" });
    check(/Este link está incompleto/.test(await page.locator(".recovery-card:visible").last().innerText()), `${tag} restaurar sem token explica o problema`);

    await page.goto(`${ON}/loja/carrinho/recuperar?t=abc`, { waitUntil: "load" });
    await page.locator(".recovery-error:visible").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    check(/Link inválido/.test(await page.locator(".recovery-card:visible").last().innerText()), `${tag} token inválido: mensagem da API real`);
    await page.screenshot({ path: `${out}/recuperar-link-invalido-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: false });

    await page.evaluate(() => localStorage.clear());
    let calls = 0;
    const confirms = [];
    await page.route(/\/api\/store\/cart-recovery\/restore$/, (route) => {
      calls += 1;
      confirms.push(route.request().postDataJSON()?.confirm);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, items: [{ productId: P1, variantId: null, quantity: 2 }], products: [PRODUCT], removed: 1, status: "recovered" }),
      });
    });
    await page.goto(`${ON}/loja/carrinho/recuperar?t=${TOKEN}&utm_source=lembrete&utm_medium=email&utm_campaign=carrinho_abandonado`, { waitUntil: "load" });
    await page.locator(".recovery-lines:visible").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    const main = await page.locator(".recovery-card:visible").last().innerText();
    check(/Sua sacola está de volta/.test(main), `${tag} sacola restaurada`);
    check(/R\$\s?698,00/.test(main), `${tag} subtotal com o preço de agora`);
    check(/1 item saiu da loja ou esgotou/.test(main), `${tag} avisa o que ficou de fora`);
    check(/os lembretes desta sacola param/.test(main), `${tag} diz quando os lembretes param`);
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("smkon_cart_v1") || "[]"));
    check(cart.length === 1 && cart[0].quantity === 2, `${tag} itens voltaram para a sacola do aparelho`);
    check(calls === 1 && confirms[0] === false, `${tag} abrir a página não encerra os lembretes (só traz os itens)`);
    const shift = await cls(page);
    check(shift < 0.1, `${tag} página de restauração CLS < 0,1 (${shift.toFixed(3)})`);
    await page.screenshot({ path: `${out}/recuperar-sacola-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: true });

    await page.reload({ waitUntil: "load" });
    await page.locator(".recovery-lines:visible").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    const again = await page.evaluate(() => JSON.parse(localStorage.getItem("smkon_cart_v1") || "[]"));
    check(again.length === 1 && again[0].quantity === 2, `${tag} abrir o link de novo não dobra a sacola`);
    await page.locator("a:visible", { hasText: "Ir para o pagamento" }).click();
    await page.waitForURL(/\/loja\/checkout$/, { timeout: 8000 }).catch(() => {});
    check(confirms.includes(true), `${tag} clicar em "Ir para o pagamento" encerra os lembretes`);
    check(/\/loja\/checkout$/.test(page.url()), `${tag} "Ir para o pagamento" leva ao checkout`);
    check(errors.length === 0, `${tag} sem erro de console ${errors.join(" | ")}`);
    await page.close();
  }

  // 5. "Não quero mais lembretes": sem token, abrir não age, botão registra (resposta fixada).
  {
    const page = await ctx.newPage();
    const errors = watch(page, /\/painel\?_rsc=|\/api\/store\/cart$/);
    await page.goto(`${ON}/loja/carrinho/lembretes`, { waitUntil: "load" });
    await page.locator(".recovery-card:visible h1").first().waitFor({ state: "visible" });
    check(/Link incompleto/.test(await page.locator(".recovery-card:visible").last().innerText()), `${tag} saída sem token explica o problema`);

    let posted = 0;
    await page.route(/\/api\/store\/cart-recovery\/opt-out$/, (route) => {
      posted += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    await page.goto(`${ON}/loja/carrinho/lembretes?t=${TOKEN}`, { waitUntil: "load" });
    await page.locator("button:visible", { hasText: "Parar os lembretes" }).waitFor({ state: "visible" });
    check(posted === 0, `${tag} abrir a página não registra a saída`);
    check(/Parar os lembretes de sacola\?/.test(await page.locator(".recovery-card:visible").last().innerText()), `${tag} página explica o que a saída faz`);
    await page.screenshot({ path: `${out}/lembretes-sair-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: false });
    await page.locator("button:visible", { hasText: "Parar os lembretes" }).click();
    await page.locator("h1:visible", { hasText: "Pronto, sem mais lembretes" }).waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    const done = await page.locator(".recovery-card:visible").last().innerText();
    check(posted === 1 && /Pronto, sem mais lembretes/.test(done), `${tag} botão registra a saída`);
    check(/E-mails de pedidos que você fizer/.test(done), `${tag} deixa claro que e-mail de pedido continua`);
    await page.screenshot({ path: `${out}/lembretes-saiu-${tag}.jpg`, type: "jpeg", quality: 80, fullPage: false });
    check(errors.length === 0, `${tag} sem erro de console ${errors.join(" | ")}`);
    await page.close();
  }

  await ctx.close();
}
await browser.close();

console.log(`\n${failures.length === 0 ? "TODAS AS VERIFICAÇÕES PASSARAM" : `${failures.length} FALHA(S)`}`);
if (failures.length > 0) process.exit(1);
