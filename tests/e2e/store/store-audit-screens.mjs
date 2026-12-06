// Captura as telas da loja em 1440 e 390 px e mede CLS, LCP e erros de console.
// Uso: npx next start -p 3100 & node tests/e2e/store/store-audit-screens.mjs docs/loja/l0 (pasta de saída)
// Não é um teste do Playwright Test (testMatch só pega *.spec.mjs e auth.setup.mjs).
import { createRequire } from "node:module";

// O Playwright não é dependência do projeto (o CI instala na hora). Aqui ele é
// resolvido pelo NODE_PATH, ou seja, uma instalação global.
const { chromium } = createRequire(import.meta.url)("playwright");
(async () => {
  const b = await chromium.launch();
  const pages = [
    ['home', '/'],
    ['listagem', '/loja/produtos'],
    ['pdp', '/loja/produtos/teclado-mecanico-smkon-apex-75-wireless'],
    ['carrinho', '/loja/carrinho'],
    ['checkout', '/loja/checkout'],
  ];
  const out = process.argv[2];
  for (const [w, h, tag] of [[1440, 900, '1440'], [390, 844, '390']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    for (const [name, path] of pages) {
      const p = await ctx.newPage();
      const errs = [];
      p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
      p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
      await p.goto('http://localhost:3100' + path, { waitUntil: 'load', timeout: 20000 });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${out}/${name}-${tag}.jpg`, type: "jpeg", quality: 72, fullPage: false });
      const cls = await p.evaluate(() => new Promise((r) => {
        let v = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v += e.value; })
          .observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => r(v), 300);
      }));
      const lcp = await p.evaluate(() => new Promise((r) => {
        new PerformanceObserver((l) => { const e = l.getEntries().at(-1); r(e ? `${Math.round(e.startTime)}ms ${e.element ? e.element.tagName : ''}` : 'n/a'); })
          .observe({ type: 'largest-contentful-paint', buffered: true });
        setTimeout(() => r('n/a'), 500);
      }));
      console.log(tag, name, 'CLS=' + cls.toFixed(3), 'LCP=' + lcp, 'erros=' + errs.length, errs.join(' | '));
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
})().catch((e) => { console.error('ERR', e); process.exit(1); });
