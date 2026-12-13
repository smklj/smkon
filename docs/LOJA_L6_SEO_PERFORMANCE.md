# Loja L6 — SEO técnico e orçamento de performance

Data: 13/12/2026. Branch `feature/store-l6-seo-performance`, empilhada no L5 (`feature/store-l5-funil`).

## Achado principal

A loja inteira saía com `<meta name="robots" content="noindex, nofollow">`. O layout raiz do app
(`src/app/layout.tsx`) é `noindex` (painel, studio), e o Next funde metadados de forma rasa: o
layout da loja não declarava `robots` e herdava o `noindex`. A home em `/` (que importa o layout da
loja como componente) também. Ou seja: sitemap e robots.txt convidavam o robô, e cada página dizia
"não indexe". Corrigido no layout da loja (`storeBaseMetadata`) e em `src/app/page.tsx`.

## O que mudou

### Metadados (`src/lib/store/seo-metadata.ts`)
- Loja indexável por padrão; `STORE_NOINDEX=1` tira tudo do índice (meta, robots.txt e sitemap).
- `metadataBase`, título com modelo `%s | <nome da loja>` (antes: "X | SMKON Loja Oficial | SMKON"
  em algumas páginas), Open Graph com `siteName`/`locale` em toda página que define o seu.
- Home: título "nome — tecnologia, periféricos e produtos digitais", canonical `/`. `/loja` mostra a
  mesma home e aponta para `/`.
- PDP: canonical sem `?variante=`, description cortada na palavra (≤ 155), OG com foto absoluta,
  demo `noindex`.
- Listagem (`catalogIndexing`): base, tipo, categoria e páginas seguintes indexáveis com canonical
  próprio (orientação do Google para paginação: cada página aponta para si); ordenação aponta para a
  versão sem `ordem`; busca, preço, "disponível", destaque e mais vendidos com `noindex, follow` e
  sem canonical (os dois juntos são sinais conflitantes); categoria fora do menu também sai do índice (evita página vazia indexável). Muda a regra do L2, que tirava página > 1 do índice.
- Carrinho, checkout e pedido: `noindex, nofollow` (layouts novos; as duas primeiras são client
  components). Rastrear, orçamentos e páginas legais com canonical.

### Dados estruturados (`src/lib/store/seo.ts`, `src/components/store/JsonLd.tsx`)
- PDP: `Product` + `Offer` (preço da venda, BRL, disponibilidade pela mesma regra da vitrine,
  `NewCondition` e devolução em 7 dias só em produto físico — sem `returnFees`/`returnMethod`, porque `/loja/trocas` não diz quem paga o frete de volta, vendedor = loja). Com variação
  ativa: `ProductGroup` com `productGroupID`, `variesBy` (cor, tamanho, material, estampa) e uma
  `Product`/`Offer` por combinação com URL `?variante=`. `aggregateRating` só com avaliação
  aprovada de compra verificada (L1b).
- Fora de propósito: sem `brand` (o catálogo não tem campo de marca e a loja revende marcas de
  terceiros), sem `Offer` em produto com eixos de variação e nenhuma variação ativa (a PDP não deixa comprar), sem `shippingDetails` (frete depende do CEP e da cotação; a loja não promete frete
  grátis sem cotação), sem JSON-LD em afiliado (preço/estoque são da Shopee e ficariam velhos) e em demo.
- `BreadcrumbList` na PDP e na listagem indexável; `Organization` (logo, e-mail de suporte, perfis
  https com caminho) + `WebSite` na home.
- Serialização escapa `<`, `>`, `&`, U+2028/2029 (nome de produto não fecha a tag `script`).

### Sitemap e robots
- `buildStoreSitemap`: home, listagem, tipos, categorias do menu (slug normalizado), produtos reais
  paginados até 5.000, páginas institucionais; `lastModified` só com data real; nada de demo nem
  de transação. Banco fora do ar ou demo → sem URL de produto.
- `robots.ts` agora é dinâmico (antes era gerado no build e ignorava `STORE_NOINDEX` do Worker).
  Nem a listagem com filtros nem carrinho/checkout/pedido são bloqueados: o robô precisa ler o
  `noindex` da página (URL bloqueada pode aparecer no índice sem conteúdo, como link de pedido em e-mail).
- A URL pública continua lida como `process.env.NEXT_PUBLIC_SITE_URL` literal: o vinext só substitui
  o literal no build do Worker (é por onde o deploy passa a variável).

### Performance
| Medida (celular emulado, 4G lenta, CPU 4x; mediana de 3) | Antes (L5) | Depois |
|---|---|---|
| LCP PDP — portão (navegador real) | 6.436 ms | 2.020 ms |
| LCP listagem | 1.232 ms | 1.200 ms |
| LCP home | 1.632 ms (banner de cookies, 3.284 ms na carga fria) | 1.516 ms (foto do hero) |
| Bytes da PDP | 1.184 KB | 604 KB |
| CLS (PDP, listagem, home, com rolagem) | 0 | 0 |
| Lighthouse simulado PDP (nota / LCP) | 67 / 6.991 ms | 86 / 3.915 ms |
| Lighthouse simulado listagem / home (LCP) | 3.699 / 3.852 ms | 3.827 / 3.766 ms |

Causas atacadas:
1. Miniaturas da galeria baixavam o arquivo inteiro de cada foto junto com a foto principal (LCP).
   Agora só são pedidas depois que a principal termina (espaço reservado, sem CLS).
2. Fotos demo e do hero tinham 530–620 KB; recomprimidas para 35–64 KB (mesmo enquadramento).
3. Banner de cookies era desenhado só depois do JavaScript e virava o LCP da home. O servidor lê o
   mesmo cookie (e o Sec-GPC) e já manda o banner no HTML para quem não escolheu.
4. `getStoreSettings` com `cache` do React: uma ida ao banco por página em vez de três.
5. Link do painel no rodapé sem prefetch (era uma requisição a mais por página, 503 sem banco).

### Orçamento no CI
- SEO no CI: `tests/e2e/store/store-l6-seo-screens.mjs` roda no mesmo workflow e reprova se a loja
  voltar a `noindex`, se faceta ganhar canonical, se checkout ficar indexável etc.
- Portão: `tests/perf/store-budget.mjs` + `tests/perf/store-budget.json`, workflow
  `.github/workflows/store-perf.yml` ("Loja · LCP/CLS mobile"). Chromium do Playwright, rede e CPU
  do perfil mobile do Lighthouse aplicadas pelo DevTools, LCP/CLS lidos no navegador. Reprova se
  LCP > 2.500 ms, CLS > 0,1, JS ou bytes acima do medido + ~15%, ou erro de console.
- Informativo: `tests/perf/store-lighthouse.mjs` (Lighthouse 12.8.2, throttling simulado, o mesmo do
  PageSpeed). Não reprova. Diferença honesta: o modelo pessimista do Lantern soma os ~210 KB de JS
  do framework pedidos antes do LCP, mesmo quando a foto já foi pintada; por isso a listagem e a
  home ficam em ~3,8 s ali e ~1,2–1,5 s no navegador real. Reduzir esse número exige cortar JS do
  framework/CSS global (próximo item).
- Tudo grátis, sem serviço externo; usa o catálogo demo porque o CI não tem banco.

## Revisão independente (`revisor-smkon`)
Corrigido no mesmo PR: `Offer` "InStock" em produto com eixos e sem variação ativa (bloqueante);
URL pública lida de forma dinâmica (o vinext não substituiria no build); política de devolução mais
forte que a página; `?categoria=` inexistente indexável; nenhum teste automático contra a volta do
`noindex` (agora no CI); categoria fora do menu na trilha estruturada; `Disallow` que impedia ler o
`noindex` do pedido. Aceito e anotado: listagem com catálogo demo sai `index` (o demo é opt-in e
proibido em produção, PENDÊNCIAS); páginas legais herdam o Open Graph da home (cosmético); o
Lighthouse instalado sem lockfile no CI (mesmo padrão do `e2e.yml`, job sem segredo).

## Limites conhecidos e próximos passos
- O CSS global do app (estúdio, painel) vai junto para a loja: o Lighthouse aponta ~36 KB sem uso
  e 370 ms de bloqueio de renderização. Separar exige mexer no layout raiz (fora do escopo da Loja).
- A fonte Space Grotesk é pré-carregada em toda página e a loja não a usa (~48 KB). Mesmo motivo.
- Fotos reais: sem redimensionamento no servidor (o binding de Images do Workers é pago). A regra de
  envio está em PENDÊNCIAS; compressão no upload é melhoria do Painel.
- JSON-LD da PDP com produto real não foi visto renderizado nesta rodada (sem banco local): o
  construtor tem 20 testes unitários e a página só o chama; conferir no Rich Results Test depois do
  merge com o catálogo real.

## Fontes
- Dados de produto para comerciante: https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
- Variantes (`ProductGroup`): https://developers.google.com/search/docs/appearance/structured-data/product-variants?hl=pt
- Breadcrumb: https://developers.google.com/search/docs/appearance/structured-data/breadcrumb?hl=pt-br
- Navegação facetada: https://developers.google.com/crawling/docs/faceted-navigation
- Paginação em e-commerce: https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading
- Core Web Vitals: https://web.dev/articles/vitals · LCP sem lazy e com `fetchpriority`: https://developer.chrome.com/docs/modern-web-guidance/guides/performance/optimize-image-priority · CLS: https://web.dev/articles/optimize-cls
- JSON-LD no Next 16: `node_modules/next/dist/docs/01-app/02-guides/json-ld.md`; fusão de metadados: `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md` (seção Merging)
- CDC art. 49 (arrependimento, devolução integral): https://www.tjdft.jus.br/institucional/imprensa/campanhas-e-produtos/direito-facil/edicao-semanal/direito-ao-arrependimento-de-compra

## Verificação
`npm run typecheck` ok · `npm run lint` ok · `npm run test:unit` 858/858 · `npm run build` ok ·
`npm run build:vinext` ok · `npm run check:worker` OK (0,96 MB gzip) ·
`node tests/e2e/store/store-l6-seo-screens.mjs` 62 verificações ok em 1440 e 390 px ·
regressão `store-pdp-l1-screens.mjs` 61 ok · `node tests/perf/store-budget.mjs` dentro do orçamento.
Sem migration nesta rodada.
