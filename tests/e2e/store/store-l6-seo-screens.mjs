// L6 — SEO técnico e performance da loja, em 1440 e 390 px.
// Uso (servidor do build atual, catálogo demo, sem banco; STORE_SITE = NEXT_PUBLIC_SITE_URL do build):
//   NEXT_PUBLIC_SITE_URL=https://loja.exemplo.com.br npm run build
//   STORE_DEMO_CATALOG=1 npx next start -p 3100 &
//   STORE_SITE=https://loja.exemplo.com.br node tests/e2e/store/store-l6-seo-screens.mjs docs/loja/l6
// Também roda no CI (workflow store-perf.yml): trava a volta do noindex herdado do layout raiz.
// Confere metadados (title, description, canonical, robots, Open Graph), JSON-LD, sitemap e robots,
// banner de cookies no HTML do servidor, miniaturas da PDP só depois da foto principal, CLS e
// erros de console. Não é spec do Playwright Test; Playwright vem do NODE_PATH.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const requireFromCwd = createRequire(`${process.cwd()}/noop.js`);
const { chromium } = requireFromCwd(
  requireFromCwd.resolve("playwright", { paths: [process.cwd(), ...(process.env.NODE_PATH || "").split(":").filter(Boolean)] }),
);
const BASE = process.env.STORE_BASE || "http://localhost:3100";
const SITE = process.env.STORE_SITE || "https://loja.exemplo.com.br";
const PDP = "/loja/produtos/teclado-mecanico-smkon-apex-75-wireless";
const out = process.argv[2] || ".";
mkdirSync(out, { recursive: true });
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
}

async function html(path, headers = {}) {
  const res = await fetch(`${BASE}${path}`, { headers });
  return { status: res.status, body: await res.text(), headers: res.headers };
}

function head(body) {
  const pick = (re) => body.match(re)?.[1] ?? null;
  return {
    title: pick(/<title>([^<]*)<\/title>/),
    description: pick(/<meta name="description" content="([^"]*)"/),
    canonical: pick(/<link rel="canonical" href="([^"]*)"/),
    robots: pick(/<meta name="robots" content="([^"]*)"/),
    ogUrl: pick(/<meta property="og:url" content="([^"]*)"/),
    ogSite: pick(/<meta property="og:site_name" content="([^"]*)"/),
    ogImage: pick(/<meta property="og:image" content="([^"]*)"/),
    jsonLd: [...body.matchAll(/<script\\b(?=[^>]*\\btype="application\\/ld\\+json")[^>]*>([\\s\\S]*?)<\\/script>/g)].map((m) => JSON.parse(m[1])),
  };
}

const amp = (s) => s?.replace(/&amp;/g, "&");

// ------------------------------------------------------------------ 1. Metadados no HTML
{
  const home = head((await html("/")).body);
  check(home.robots === "index, follow", `home indexável (antes herdava noindex do layout raiz): ${home.robots}`);
  check(home.canonical === SITE, `home com canonical ${home.canonical}`);
  check(Boolean(home.title) && !/Loja oficial — Loja oficial|\| SMKON$/.test(home.title), `título da home sem repetição: ${home.title}`);
  check(Boolean(home.description) && home.description.length <= 160, "home com description de até 160 caracteres");
  const types = home.jsonLd.map((j) => j["@type"]);
  check(types.includes("Organization") && types.includes("WebSite"), `home com JSON-LD Organization + WebSite (${types.join(", ")})`);
  const org = home.jsonLd.find((j) => j["@type"] === "Organization");
  check(!(org.sameAs ?? []).some((u) => /^https:\/\/[^/]+\/?$/.test(u)), "sameAs sem página inicial genérica de rede");

  const loja = head((await html("/loja")).body);
  check(loja.canonical === SITE, `/loja aponta para / (mesmo conteúdo): ${loja.canonical}`);
  check(loja.title === home.title, `/loja com o mesmo título da home: ${loja.title}`);

  const list = head((await html("/loja/produtos")).body);
  check(list.robots === "index, follow" && list.canonical === `${SITE}/loja/produtos`, "listagem base indexável com canonical próprio");
  check(list.jsonLd.some((j) => j["@type"] === "BreadcrumbList") === false, "listagem demo sem JSON-LD (catálogo fictício)");
  const sorted = head((await html("/loja/produtos?tipo=digital&ordem=price_asc")).body);
  check(amp(sorted.canonical) === `${SITE}/loja/produtos?tipo=digital`, `ordenação aponta para a versão sem ordem: ${amp(sorted.canonical)}`);
  const paged = head((await html("/loja/produtos?categoria=tecnologia&pagina=2")).body);
  check(paged.robots === "index, follow" && amp(paged.canonical) === `${SITE}/loja/produtos?categoria=tecnologia&pagina=2`, "página 2 indexável com canonical próprio");
  check(/página 2/.test(paged.title ?? ""), `título da página 2 diz a página: ${paged.title}`);
  for (const qs of ["q=teclado", "preco_max=300", "disponivel=1", "categoria=nao-existe"]) {
    const facet = head((await html(`/loja/produtos?${qs}`)).body);
    check(facet.robots === "noindex, follow" && facet.canonical === null, `faceta ${qs}: noindex, follow e sem canonical`);
  }

  const pdp = head((await html(PDP)).body);
  check(pdp.canonical === `${SITE}${PDP}`, "PDP com canonical sem parâmetros");
  check(pdp.robots === "noindex, follow", "PDP demo fora do índice");
  check(pdp.jsonLd.length === 0, "PDP demo sem JSON-LD (produto fictício não vira dado estruturado)");
  check(pdp.ogSite && pdp.ogUrl === `${SITE}${PDP}` && pdp.ogImage?.startsWith(SITE), "PDP com Open Graph completo (site, URL e foto absoluta)");
  check(/\| SMKON/.test(pdp.title ?? "") && !/Loja Oficial \| SMKON/.test(pdp.title ?? ""), `título da PDP com um sufixo só: ${pdp.title}`);
  const variant = head((await html(`${PDP}?variante=qualquer`)).body);
  check(variant.canonical === `${SITE}${PDP}`, "PDP com ?variante= mantém o canonical sem a variação");

  for (const path of ["/loja/carrinho", "/loja/checkout", "/loja/pedido/SMK-TESTE"]) {
    const page = head((await html(path)).body);
    check(page.robots === "noindex, nofollow", `${path}: noindex, nofollow`);
  }
  for (const path of ["/loja/trocas", "/loja/termos", "/loja/privacidade", "/loja/rastrear", "/loja/orcamentos"]) {
    const page = head((await html(path)).body);
    check(page.robots === "index, follow" && page.canonical === `${SITE}${path}`, `${path}: indexável com canonical`);
  }
}

// ------------------------------------------------------------------ 2. robots.txt e sitemap
{
  const robots = (await html("/robots.txt")).body;
  check(robots.includes(`Sitemap: ${SITE}/sitemap.xml`), "robots.txt aponta o sitemap da URL pública");
  check(/Disallow: \/api\//.test(robots) && /Disallow: \/painel/.test(robots), "robots.txt bloqueia API e painel");
  check(!/Disallow: \/loja\/(checkout|carrinho|pedido)/.test(robots), "robots.txt deixa ler o noindex de checkout, sacola e pedido");
  check(!/Disallow: \/loja\/produtos/.test(robots), "robots.txt não bloqueia a listagem (o robô precisa ler o noindex das facetas)");
  const sitemap = await html("/sitemap.xml");
  check(sitemap.status === 200, "sitemap.xml responde 200");
  const urls = [...sitemap.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => amp(m[1]));
  check(urls.includes(`${SITE}/`) && urls.includes(`${SITE}/loja/produtos?tipo=digital`), `sitemap com home e tipos (${urls.length} URLs)`);
  check(urls.some((u) => /categoria=/.test(u)), "sitemap com categorias do menu");
  check(!urls.some((u) => /\/loja\/produtos\/[^?]+/.test(u)), "sitemap sem produto demo");
  check(!urls.some((u) => /checkout|carrinho|pedido/.test(u)), "sitemap sem páginas de transação");
}

// ------------------------------------------------------------------ 3. Banner de cookies no HTML
{
  const fresh = (await html("/")).body;
  check(/data-testid="consent-banner"/.test(fresh), "banner de cookies já vem no HTML para quem não escolheu");
  const decided = (await html("/", { cookie: `smkon_consent=${encodeURIComponent(`1.m1.k0.${Math.floor(Date.now() / 1000)}.p`)}` })).body;
  check(!/data-testid="consent-banner"/.test(decided), "quem já escolheu não recebe o banner no HTML");
}

// ------------------------------------------------------------------ 4. Navegador: CLS, console, miniaturas
const browser = await chromium.launch();
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const tag = `[${width}]`;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  const failed = [];
  const thumbRequests = [];
  let mainDoneAt = null;
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(r.url());
  });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  page.on("requestfinished", (r) => {
    if (r.url().endsWith("/brand/demo-keyboard.jpg") && mainDoneAt === null) mainDoneAt = Date.now();
  });
  page.on("request", (r) => {
    if (r.url().endsWith("/brand/brand-identity-board.jpg")) thumbRequests.push(Date.now());
  });
  await page.addInitScript(() => {
    /** @type {any} */ (window).__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!(/** @type {any} */ (e)).hadRecentInput) /** @type {any} */ (window).__cls += /** @type {any} */ (e).value;
    }).observe({ type: "layout-shift", buffered: true });
  });

  await page.goto(`${BASE}${PDP}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const thumbs = page.locator(".pdp-gallery-thumb img");
  check((await thumbs.count()) >= 2, `${tag} miniaturas aparecem depois da foto principal`);
  check(thumbRequests.length > 0 && mainDoneAt !== null && thumbRequests[0] >= mainDoneAt, `${tag} miniatura só é pedida depois da foto principal terminar`);
  const stage = page.locator(".pdp-gallery-image");
  check((await stage.getAttribute("fetchpriority")) === "high", `${tag} foto principal com fetchpriority="high"`);
  check((await stage.getAttribute("loading")) !== "lazy", `${tag} foto principal sem loading="lazy"`);
  await page.screenshot({ path: `${out}/l6-pdp-${width}.png` });
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  const relatedLazy = await page.evaluate(() =>
    [...document.querySelectorAll(".pdp-related img")].every((img) => img.getAttribute("loading") === "lazy"),
  );
  check(relatedLazy, `${tag} fotos da prateleira de relacionados com loading="lazy"`);
  check((await page.evaluate(() => /** @type {any} */ (window).__cls)) < 0.1, `${tag} PDP: CLS < 0,1 com rolagem`);

  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  check(await page.getByTestId("consent-banner").isVisible(), `${tag} banner visível na home`);
  check((await page.evaluate(() => /** @type {any} */ (window).__cls)) < 0.1, `${tag} home: CLS < 0,1`);
  await page.screenshot({ path: `${out}/l6-home-${width}.png` });

  check(!failed.some((u) => /\/painel\?_rsc=/.test(u)), `${tag} rodapé não faz prefetch do painel`);
  check(errors.length === 0, `${tag} sem erro de console/hidratação${errors.length ? ": " + errors.join(" | ") : ""}`);
  await ctx.close();
}
await browser.close();

console.log(failures.length ? `\n${failures.length} falha(s)` : "\nL6: todas as verificações passaram");
process.exit(failures.length ? 1 : 0);
