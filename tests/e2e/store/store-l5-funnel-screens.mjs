// L5 — consentimento LGPD, captura de UTM e eventos de funil, em 1440 e 390 px.
// Uso (dois servidores do mesmo build):
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &                    # demo, sem banco
//   MERCADO_PAGO_ACCESS_TOKEN=TEST-visual npx next start -p 3101 &   # sem banco, com "token"
//   node tests/e2e/store/store-l5-funnel-screens.mjs docs/loja/l5
// `/api/store/events` e o POST do checkout são interceptados para ler o que o navegador enviaria;
// a API de eventos real também é chamada direto (consentimento, contrato e purchase recusado).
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

const DIGITAL_ITEM = {
  productId: "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", variantId: null, variantLabel: null, name: "Guia de precificação (PDF)",
  slug: "guia-precificacao", priceCents: 7900, compareAtPriceCents: null, imageUrl: "/brand/sem-foto.svg",
  quantity: 1, fulfillmentMode: "internal_digital", maxStock: 1, trackInventory: false,
};
const PHYSICAL_ITEM = {
  ...DIGITAL_ITEM, productId: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", name: "Teclado mecânico 75%", slug: "teclado-mecanico-75",
  priceCents: 34900, fulfillmentMode: "internal_physical", maxStock: 25, trackInventory: true, weightGrams: 200,
  dimensions: { height: 5, width: 15, length: 20 },
};
const UTM_QUERY = "utm_source=Instagram&utm_medium=social&utm_campaign=natal-2026&utm_content=peca-123";

async function cls(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let total = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) total += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(total), 400);
  }));
}

function watch(page) {
  const errors = [];
  const failedResources = [];
  page.on("response", (r) => { if (r.status() >= 400) failedResources.push(r.url()); });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Sem Supabase local: prefetch do Painel, conferência da sacola e checkout respondem 503 (esperado).
    if (/Failed to load resource/.test(m.text()) && failedResources.length > 0 &&
        failedResources.every((u) => /\/painel\?_rsc=|\/api\/store\/(coupons\/validate|cart|checkout)$/.test(u))) return;
    errors.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  return errors;
}

/** Guarda o corpo de cada evento que o navegador mandaria (sendBeacon ou fetch). */
async function captureEvents(ctx) {
  const events = [];
  await ctx.route("**/api/store/events", async (route) => {
    try { events.push(JSON.parse(route.request().postData() || "{}")); } catch { events.push({ invalid: true }); }
    await route.fulfill({ status: 204, body: "" });
  });
  return events;
}

const consentCookie = async (ctx) => (await ctx.cookies()).find((c) => c.name === "smkon_consent")?.value ?? null;
const attribution = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("smkon_attr_v1") || "null"));

async function runViewport(browser, width, height, tag) {
  // ---------------------------------------------------------------- 1. Banner e preferências
  {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${DEMO}/loja`, { waitUntil: "networkidle" });
    const banner = page.getByTestId("consent-banner");
    await banner.waitFor({ state: "visible", timeout: 8000 });
    check(await banner.isVisible(), `${tag} banner de cookies aparece na primeira visita`);
    check((await cls(page)) < 0.1, `${tag} banner não desloca o layout (CLS < 0,1)`);
    const text = await banner.innerText();
    check(!/eleve|experiência|inovador|🍪/i.test(text), `${tag} texto factual, sem emoji nem copy genérica`);
    check(/Nenhum pixel de anúncio está ativo/.test(text), `${tag} banner diz que não há pixel de terceiros`);
    const refuse = page.getByRole("button", { name: "Recusar", exact: true });
    const accept = page.getByRole("button", { name: "Aceitar", exact: true });
    const [rb, ab] = await Promise.all([refuse.boundingBox(), accept.boundingBox()]);
    const [rs, as] = await Promise.all([
      refuse.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).color),
      accept.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).color),
    ]);
    check(rs === as && Math.abs(rb.height - ab.height) < 1, `${tag} "Recusar" e "Aceitar" com o mesmo peso visual`);
    check(rb.height >= 40, `${tag} botões com área de toque ≥ 40 px`);
    const box = await banner.boundingBox();
    check(box.x >= 0 && box.x + box.width <= width + 0.5, `${tag} banner cabe na largura (${Math.round(box.width)} px)`);
    await page.screenshot({ path: `${out}/l5-banner-${width}.png` });

    // Antes de escolher: medição própria ativa e origem guardada (legítimo interesse), terceiros não.
    check((await consentCookie(ctx)) === null, `${tag} nenhum cookie de consentimento antes da escolha`);
    const scripts = await page.evaluate(() => [...document.scripts].map((s) => s.src).filter((s) => s && !s.startsWith(location.origin)));
    check(scripts.length === 0, `${tag} nenhum script de terceiro carregado (${scripts.length})`);

    await page.getByRole("button", { name: "Preferências", exact: true }).click();
    const dialog = page.getByTestId("consent-preferences");
    await dialog.waitFor({ state: "visible" });
    check((await dialog.getAttribute("role")) === "dialog" && (await dialog.getAttribute("aria-modal")) === "true", `${tag} preferências é diálogo modal`);
    check(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Fechar preferências"), `${tag} foco vai para o diálogo`);
    const switches = dialog.getByRole("switch");
    check((await switches.count()) === 2, `${tag} duas opções (medição e marketing); necessários sem opção`);
    check(await switches.nth(0).isChecked() && !(await switches.nth(1).isChecked()), `${tag} padrão: medição própria ligada, marketing desligado`);
    await page.screenshot({ path: `${out}/l5-preferencias-${width}.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    check(await banner.isVisible(), `${tag} Esc fecha as preferências e o banner volta`);
    check(await page.evaluate(() => document.activeElement?.textContent?.trim() === "Preferências"), `${tag} foco volta para "Preferências" no banner`);

    // Salvar só medição.
    await page.getByRole("button", { name: "Preferências", exact: true }).click();
    await page.getByTestId("consent-preferences").getByRole("button", { name: "Salvar escolhas" }).click();
    check(/^1\.m1\.k0\.\d+\.p$/.test(decodeURIComponent((await consentCookie(ctx)) ?? "")), `${tag} preferências gravam medição sim, marketing não`);
    check(!(await page.getByTestId("consent-banner").isVisible().catch(() => false)), `${tag} banner some depois da escolha`);
    await page.reload({ waitUntil: "networkidle" });
    check((await page.getByTestId("consent-banner").count()) === 0, `${tag} escolha vale depois de recarregar`);

    // Rodapé reabre.
    await page.locator(".consent-footer-link").scrollIntoViewIfNeeded();
    await page.locator(".consent-footer-link").click();
    await page.getByTestId("consent-preferences").waitFor({ state: "visible" });
    check(true, `${tag} link "Cookies" do rodapé reabre as preferências`);
    await page.keyboard.press("Escape");
    check(errors.length === 0, `${tag} sem erro de console/hidratação no banner (${errors.join(" | ")})`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2. UTM → checkout → pedido (aceitou)
  {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const events = await captureEvents(ctx);
    const page = await ctx.newPage();
    const errors = watch(page);
    await page.goto(`${READY}/loja?${UTM_QUERY}&gclid=teste`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Aceitar", exact: true }).click();
    check(/^1\.m1\.k1\.\d+\.a$/.test(decodeURIComponent((await consentCookie(ctx)) ?? "")), `${tag} "Aceitar" grava medição e marketing`);
    let attr = await attribution(page);
    check(attr?.last?.utm_content === "peca-123" && attr?.last?.utm_source === "instagram", `${tag} UTM da chegada guardada (source normalizado)`);
    check(attr?.last?.traffic_type === "social" && attr?.last?.landing_path === "/loja", `${tag} origem social e caminho sem query`);

    // Navegação interna não troca a origem.
    await page.goto(`${READY}/loja/termos`, { waitUntil: "networkidle" });
    attr = await attribution(page);
    check(attr?.last?.utm_content === "peca-123", `${tag} navegação interna mantém a campanha`);

    await page.evaluate((c) => localStorage.setItem("smkon_cart_v1", JSON.stringify(c)), [DIGITAL_ITEM]);
    await page.route("**/api/store/checkout", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ payment: { ready: true }, shipping: { live: true }, email: { ready: false } }) })
        : route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Serviço temporariamente indisponível.", code: "service_unavailable" }) }),
    );
    await page.goto(`${READY}/loja/checkout`, { waitUntil: "load" });
    await page.locator(".chk-submit").waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(600);
    const begin = events.filter((e) => e.event_name === "begin_checkout");
    check(begin.length === 1, `${tag} begin_checkout enviado uma vez (${begin.length})`);
    check(begin[0]?.items?.[0]?.product_id === DIGITAL_ITEM.productId && begin[0]?.touch?.utm_content === "peca-123", `${tag} begin_checkout leva itens e a campanha`);
    check(/^[A-Za-z0-9_-]{16,64}$/.test(begin[0]?.session_id ?? "") && !("value_cents" in (begin[0] ?? {})), `${tag} sessão pseudônima; valor não vem do navegador`);

    await page.fill("#chk-name", "Maria Clara Oliveira");
    await page.fill("#chk-email", "maria@gmail.com");
    await page.fill("#chk-cpf", "52998224725");
    await page.fill("#chk-phone", "11912345678");
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith("/api/store/checkout") && r.method() === "POST", { timeout: 8000 }),
      page.locator(".chk-submit").click(),
    ]);
    const body = JSON.parse(req.postData() || "{}");
    check(body.attribution?.measurement === true && body.attribution?.last?.utm_campaign === "natal-2026", `${tag} pedido leva as UTMs da visita`);
    check(body.attribution?.first?.utm_content === "peca-123" && !("session_id" in (body.attribution ?? {})), `${tag} pedido leva primeiro toque e nunca a sessão de navegação`);
    check(!JSON.stringify(body.attribution).includes("maria"), `${tag} atribuição não carrega dado pessoal`);
    if (width === 390) await page.screenshot({ path: `${out}/l5-checkout-aceito-${width}.png` });
    check(errors.length === 0, `${tag} sem erro de console no fluxo aceito (${errors.join(" | ")})`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 3. Recusou: nada guardado, nada enviado
  {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const events = await captureEvents(ctx);
    const page = await ctx.newPage();
    await page.goto(`${READY}/loja?${UTM_QUERY}`, { waitUntil: "networkidle" });
    check((await attribution(page)) === null, `${tag} antes da escolha nenhuma UTM é armazenada`);
    check((await page.evaluate(() => localStorage.getItem("smkon_sid_v1"))) === null, `${tag} antes da escolha nenhuma sessão de medição é criada`);
    await page.getByRole("button", { name: "Recusar", exact: true }).click();
    check(/^1\.m0\.k0\.\d+\.r$/.test(decodeURIComponent((await consentCookie(ctx)) ?? "")), `${tag} "Recusar" grava medição e marketing não`);
    check((await attribution(page)) === null && (await page.evaluate(() => localStorage.getItem("smkon_sid_v1"))) === null, `${tag} recusar apaga origem e sessão do aparelho`);
    await page.evaluate((c) => localStorage.setItem("smkon_cart_v1", JSON.stringify(c)), [PHYSICAL_ITEM]);
    await page.goto(`${READY}/loja/checkout?${UTM_QUERY}`, { waitUntil: "load" });
    await page.locator("main").first().waitFor({ state: "visible" });
    await page.waitForTimeout(1200);
    check(events.length === 0, `${tag} com recusa nenhum evento sai (${events.length})`);
    check((await attribution(page)) === null, `${tag} com recusa UTM nova não é guardada`);
    check(await page.evaluate(() => localStorage.getItem("smkon_cart_v1") !== null), `${tag} sacola (necessário) continua funcionando`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 4. GPC sem escolha = recusa
  {
    const ctx = await browser.newContext({ viewport: { width, height } });
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
    const events = await captureEvents(ctx);
    const page = await ctx.newPage();
    await page.goto(`${READY}/loja?${UTM_QUERY}`, { waitUntil: "networkidle" });
    await page.evaluate((c) => localStorage.setItem("smkon_cart_v1", JSON.stringify(c)), [DIGITAL_ITEM]);
    await page.goto(`${READY}/loja/checkout`, { waitUntil: "load" });
    await page.locator("main").first().waitFor({ state: "visible" });
    await page.waitForTimeout(1200);
    check((await attribution(page)) === null && events.length === 0, `${tag} Global Privacy Control: sem origem e sem evento`);
    const switches = await (async () => {
      await page.locator(".consent-footer-link").scrollIntoViewIfNeeded();
      await page.locator(".consent-footer-link").click();
      return page.getByTestId("consent-preferences").getByRole("switch");
    })();
    check(!(await switches.nth(0).isChecked()), `${tag} com GPC a medição aparece desligada nas preferências`);
    await ctx.close();
  }
}

async function apiChecks() {
  const ctx = await chromium.launch().then((b) => b.newContext());
  const post = (data, headers = {}) => ctx.request.post(`${DEMO}/api/store/events`, { data, headers: { "user-agent": "Mozilla/5.0 L5", ...headers } });
  const valid = {
    event_id: "33333333-3333-4333-8333-333333333333",
    event_name: "view_item",
    session_id: "abcdefghijklmnop",
    items: [{ product_id: "11111111-1111-4111-8111-111111111111" }],
  };
  let r = await post({ ...valid, event_name: "purchase" });
  check(r.status() === 400 && (await r.json()).code === "purchase_server_only", "API: purchase vindo do navegador é recusado (400)");
  r = await post({ ...valid, event_name: "page_view" });
  check(r.status() === 400, "API: evento fora do contrato → 400");
  r = await post(valid, { cookie: `smkon_consent=1.m0.k0.${Math.floor(Date.now() / 1000)}.r` });
  check(r.status() === 204 && r.headers()["x-funnel-result"] === "consent_refused", "API: cookie de recusa → descartado (204)");
  r = await post(valid, { "sec-gpc": "1" });
  check(r.status() === 204 && r.headers()["x-funnel-result"] === "consent_refused", "API: GPC sem escolha → descartado (204)");
  r = await post(valid, { "user-agent": "Googlebot/2.1" });
  check(r.status() === 204 && r.headers()["x-funnel-result"] === "bot", "API: robô → descartado (204)");
  r = await post(valid);
  check(r.status() === 204 && r.headers()["x-funnel-result"] === "consent_refused", "API: sem escolha → descartado antes de acessar o banco");
  r = await post(valid, { cookie: `smkon_consent=1.m1.k0.${Math.floor(Date.now() / 1000)}.p` });
  check(r.status() === 503 && (await r.json()).code === "analytics_unavailable", "API: com consentimento e sem banco → 503 honesto (nada fingido)");
  r = await ctx.request.post(`${DEMO}/api/store/events`, { data: "x".repeat(9000), headers: { "content-type": "application/json" } });
  check(r.status() === 413, "API: corpo grande → 413");
  r = await post(valid, { cookie: "smkon_consent=%E0" });
  check(r.status() === 204 && r.headers()["x-funnel-result"] === "consent_refused", "API: cookie malformado equivale a sem escolha e não coleta");
  await ctx.close();
}

async function privacyCheck(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${DEMO}/loja/privacidade#cookies`, { waitUntil: "networkidle" });
  const section = await page.locator("#cookies").innerText();
  check(/legítimo interesse/.test(section) && /13 meses/.test(section) && /Global Privacy Control/.test(section), "privacidade: seção de cookies com base legal, retenção e GPC");
  await page.close();
}

const browser = await chromium.launch();
await runViewport(browser, 1440, 900, "[1440]");
await runViewport(browser, 390, 844, "[390]");
await apiChecks();
await privacyCheck(browser);
await browser.close();

console.log(`\n${failures.length === 0 ? "TODAS AS VERIFICAÇÕES PASSARAM" : `${failures.length} FALHA(S)`}`);
process.exit(failures.length === 0 ? 0 : 1);
