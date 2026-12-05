# Loja — Marco L0: pesquisa de conversão e auditoria da vitrine

Agendamento 1 (Loja Virtual), rodada de 05/12/2026. Este documento orienta os marcos L1–L8. Ele não muda código de produção. Traz:
1. As boas práticas que valem para a loja, cada uma com a fonte.
2. Uma auditoria da loja atual (`src/app/loja/**`, `src/components/store/**`, `src/lib/store/**`), em ordem de prioridade e com arquivo:linha.
3. As decisões de direção visual e o plano revisado dos marcos.

Base do código auditado: `main` em `083668f` (PR #143 já mergeado). Screenshots de referência ("antes") estão em `docs/loja/l0/`. Foram feitos com `next start` local, sem Supabase, que é o mesmo estado que a produção mostra hoje (ver P0-1).

---

## 1. Pesquisa: o que importa para a loja

Só entra aqui o que foi lido na fonte. Quando a fonte não sustenta o dado, aparece **[não confirmado]**.

### 1.1 Carrinho e checkout (contexto)
- O abandono médio de carrinho é de **70,22%** (média de 50 estudos). Entre quem desistiu por um motivo real, os motivos foram: custos extras inesperados **40%**, entrega lenta 20%, desconfiança com dados de cartão 19%, conta obrigatória 18%, checkout longo 17% e erros no site 17%. Fonte: [Baymard — cart abandonment](https://baymard.com/blog/average-cart-abandonment-rate).
- Deixe a compra como convidado como a opção mais visível. Mire em 12 a 14 campos de formulário (a média dos EUA passa de 19). Valide cada campo quando o usuário sai dele, não a cada tecla, e escreva mensagens de erro específicas, já que 98% dos sites usam mensagens genéricas. Preencha o endereço a partir do CEP. Fonte: [Baymard — checkout UX](https://baymard.com/learn/checkout-flow-ux-optimization).
- O campo de cupom fica recolhido atrás de um link e é validado quando o usuário sai dele. A mudança de preço precisa ficar evidente. Fonte: [Baymard — apply buttons](https://baymard.com/blog/checkout-usability-apply-buttons).
- Frete grátis aparece **perto do bloco de compra**, com a regra explícita ("faltam R$ X") e sem asteriscos. 64% dos usuários já pensam no frete na PDP. Fonte: [Baymard — free shipping](https://baymard.com/blog/avoid-banners-only-free-shipping). Não há estudo público que meça o ganho de uma "barra de progresso" **[não confirmado]**. Vamos usá-la como informação, não como truque.
- CEP: ViaCEP como fonte principal, com fallback para BrasilAPI e cache. Esse é um padrão da comunidade, não uma norma. Fonte: [TabNews](https://www.tabnews.com.br/vitoramaral10/busca-de-cep-no-flutter-que-nao-cai-quando-a-viacep-sai-do-ar).

### 1.2 PDP
- Tenha de 3 a 5 imagens por produto e use miniaturas também no mobile (só 34% dos sites usam). Aceite pinch e double-tap, carregue a imagem em alta resolução no zoom e não bloqueie o zoom no viewport. Fontes: [Baymard — 35 práticas](https://baymard.com/learn/ecommerce-best-practices), [Baymard — miniaturas](https://baymard.com/blog/always-use-thumbnails-additional-images), [Baymard — gestos](https://baymard.com/blog/mobile-image-gestures).
- Mostre as variações como botões, não como dropdown (57% dos sites erram nisso). A política de troca fica visível ou com link no conteúdo principal: 60% dos usuários a procuram e 44% dos sites não mostram. O custo total, com o frete pelo CEP, fica perto do CTA (67% não mostram). Fonte: [Baymard — estado da PDP](https://baymard.com/blog/current-state-ecommerce-product-page-ux).
- CTA fixo no mobile: não há fonte pública com dado sobre isso **[não confirmado]**. Mantemos porque o polegar alcança, mas ele não pode cobrir o preço (ver P1-3).

### 1.3 Listagem
- Mostre os filtros aplicados como chips com "x" e "Limpar tudo". No mobile, use um drawer ou bottom sheet com o botão "Ver N resultados", a contagem em cada opção e alvos de 44 pt. Evite combinações que dão zero resultado e, se acontecer, sugira qual filtro remover. Fontes: [Baymard — filtros aplicados](https://baymard.com/research-articles/how-to-design-applied-filters), [Baymard — UI de filtro](https://baymard.com/blog/ecommerce-filter-ui).
- No card, use pelo menos 3 imagens, que trocam no hover do desktop e têm indicador no mobile. Fonte: [Baymard — hover](https://baymard.com/blog/secondary-hover-information).
- Ordenação: Relevância (padrão), Preço, Avaliação, Mais vendidos e Novidades. "Promoção" entra como filtro de primeiro nível. Fonte: [Baymard — 35 práticas](https://baymard.com/learn/ecommerce-best-practices).

### 1.4 Padrão brasileiro e obrigações legais
- O Pix já está em **42%** das compras online em 2025, contra 41% do cartão. Fonte: [IstoÉ Dinheiro / Ebanx-PCMI](https://istoedinheiro.com.br/pix-supera-cartoes-de-credito-commerce). Aparece em 100% dos checkouts analisados, e o boleto, em 32,2%: [E-Commerce Brasil](https://www.ecommercebrasil.com.br/noticias/cinco-anos-apos-o-lancamento-pix-domina-o-e-commerce-brasileiro).
- 52% dos lojistas dão desconto no Pix e 43% parcelam sem juros. O dado é só do ecossistema Nuvemshop: [E-Commerce Brasil](https://www.ecommercebrasil.com.br/noticias/pix-ou-cartao-dados-mostram-como-o-brasileiro-paga-no-comercio-eletronico).
- Preço diferente por forma de pagamento é permitido, **desde que o desconto esteja informado em local e formato visíveis**. Fonte: [Lei 13.455/2017](https://planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13455.htm), que alterou a Lei 10.962/2004.
- O **Decreto 7.962/2013** exige, em destaque: nome empresarial, **CNPJ**, endereço físico e eletrônico, características essenciais do produto, despesas adicionais (frete), formas de pagamento, disponibilidade e prazo. Também exige resumo do contrato antes da compra, correção de erros antes de finalizar, confirmação imediata, SAC eletrônico com resposta em até 5 dias e instruções sobre o arrependimento. Fonte: [Planalto](https://planalto.gov.br/ccivil_03/_Ato2011-2014/2013/Decreto/D7962.htm).
- Direito de arrependimento: **7 dias** a partir do recebimento (CDC art. 49). Fonte: [TJDFT](https://www.tjdft.jus.br/institucional/imprensa/campanhas-e-produtos/direito-facil/edicao-semanal/direito-ao-arrependimento-de-compra).
- Não há regra nem estudo sobre o formato de exibição "12x de R$ X sem juros" **[não confirmado]**. A regra que adotamos é: **só exibir o que o meio de pagamento de fato cobra** (ver P0-3).

### 1.5 SEO técnico e performance
- Dados de merchant listing: `Product` com `offers` do tipo `Offer` (não `AggregateOffer`), `price`, `priceCurrency`, `availability`, `shippingDetails` e `hasMerchantReturnPolicy`. A política padrão fica em `Organization`. Recomendados: GTIN, `brand` e `aggregateRating` (este **só com avaliação real**). Fonte: [Google — merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing).
- Variações: `ProductGroup` com `hasVariant`, `variesBy` e `productGroupID`. Cada variante tem SKU próprio, e a página única usa um canonical sem variante pré-selecionada. Fonte: [Google — variantes](https://developers.google.com/search/docs/appearance/structured-data/product-variants?hl=pt).
- `BreadcrumbList` segue o caminho do usuário, com pelo menos 2 itens: [Google — breadcrumb](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb?hl=pt-br). Facetas não indexáveis levam canonical para a lista sem filtro: [Google — faceted navigation](https://developers.google.com/crawling/docs/faceted-navigation).
- Core Web Vitals no p75: LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 ([web.dev](https://web.dev/articles/vitals)). A imagem do LCP leva `fetchpriority="high"`, nunca `loading="lazy"` ([Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/optimize-image-priority)). Toda mídia leva `width`/`height` ou `aspect-ratio` ([web.dev — CLS](https://web.dev/articles/optimize-cls)).

### 1.6 Acessibilidade e mobile
- Alvos de toque de pelo menos 24×24 CSS px (WCAG 2.2, 2.5.8 AA). Nos controles principais, 44×44: [W3C](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), [NN/g](https://www.nngroup.com/articles/touch-target-size/).
- Contraste de 4,5:1 para texto normal e 3:1 para texto grande: [W3C](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

### 1.7 Busca
- O autocomplete precisa tolerar erros de digitação (69% dos sites falham nisso). A sugestão ativa vai para o campo e a busca do usuário é preservada: [Baymard — erros de digitação](https://baymard.com/blog/offer-autocomplete-suggestions-for-misspellings), [Baymard — benchmark](https://baymard.com/blog/ecommerce-search-report-and-benchmark).
- Na tela "sem resultados", mostre categorias relacionadas, buscas alternativas com prévia, mais vendidos e um contato. Uma dica de busca sozinha não basta: [Baymard — no results](https://baymard.com/blog/no-results-page).

### 1.8 "Cara de IA"
- Uma análise de 500 lançamentos ("Show HN") lista o que se repete: gradientes em excesso (28%), shadcn padrão (23,5%), grade de cards com ícone idêntico (20,1%), glassmorphism (17,1%), faixa de estatística (12,2%) e CTA roxo. Fonte: [GIGAZINE](https://www.gigazine.net/gsc_news/en/20260423-design-slop). A Built In soma a isso a copy vaga e o erro educado que não explica nada: [Built In](https://builtin.com/articles/ai-design-slop-era).
- **Não há fonte que meça a perda de conversão**. Tratamos isso como diretriz de estilo. O que tem dado é a mensagem de erro genérica (98% dos sites, Baymard).

---

## 2. Auditoria da loja atual

Medido localmente (Playwright, `next start`, 1440×900 e 390×844):

| Tela | CLS | LCP (local, sem rede) | Erros de console |
|---|---|---|---|
| `/` | 0,000 | 828 ms (1440) / 184 ms (390) | 0 |
| `/loja/produtos` | 0,000 | 200 / 168 ms | 0 |
| PDP | 0,000 | 228 / 456 ms | 0 |
| `/loja/carrinho` | 0,000 | 140 / 184 ms | **React #418 (hidratação)** |
| `/loja/checkout` | 0,000 | 296 / 84 ms | **React #418 (hidratação)** |

Build da `main`: `typecheck`, `lint`, `test:unit` (634/634), `build`, `build:vinext` e `check:worker` (0,89 MB gzip) verdes.

### P0: verdade comercial (corrigir antes de qualquer polimento)
| # | Problema | Onde | Por que é P0 | Marco |
|---|---|---|---|---|
| P0-1 | **A produção mostra um catálogo fictício.** Sem Supabase, com erro ou com 0 produtos publicados, o repositório devolve `DEMO_STORE_PRODUCTS`: 12 itens inventados, com "De R$ 629 por R$ 489", estoque, "Score 9,8" e "Destaque". Isso foi confirmado em `https://smkon.smkonlj.workers.dev/loja/produtos` em 05/12/2026 (ids `demo-kb-01`, `demo-hs-02`…). O cliente coloca o item no carrinho e só é barrado no checkout | `src/lib/store/repository.ts:245,313,317,326` (lista), `:334-341,365-369,394-399` (PDP); `src/lib/store/demo-catalog.ts:5`; barrado só em `src/app/api/store/checkout/route.ts:59` | Dado de produto inventado e desconto fictício (regra 4 do projeto; publicidade enganosa) | **L1, passo 1**: o demo só aparece fora de produção (`SMKON_ENV !== "production"`) e com selo "Demonstração". Em produção, um estado vazio honesto ("Catálogo em preparação") e um estado de erro com nova tentativa |
| P0-2 | **Contagem regressiva falsa.** "Ofertas do dia · ciclo termina em HH:MM:SS" conta até a meia-noite de cada dia, sem nenhuma oferta com prazo por trás. "Ver ofertas" leva para `ordem=price_asc` | `src/components/store/FlashDealsBar.tsx:7-17,33-55`; uso em `src/app/loja/page.tsx:64` | Urgência falsa (dark pattern) | L2: remover. Só volta ligada a uma promoção real com `ends_at` no banco |
| P0-3 | **Parcelamento contraditório e taxa inventada.** O card diz "12x sem juros" (`price/12`). A PDP diz "em até 12x". O checkout diz "até 6x sem juros" e calcula juros de 2,49% a.m. inventados ("c/ juros MP") | `src/components/store/ProductCard.tsx:60,143-147`; `src/app/loja/produtos/[slug]/page.tsx:139-141`; `src/lib/store/format.ts:39-66`; `src/app/loja/checkout/page.tsx:78,707,713` | O preço anunciado precisa bater com o cobrado (Decreto 7.962) | **L1**: regra única em `src/lib/commerce/pricing.ts` (parcelas sem juros e valor mínimo da parcela vindos de `store_settings`), com testes. Acima do limite sem juros: "ou em até Nx no cartão (juros do Mercado Pago)", sem número inventado |
| P0-4 | **"Desconto no PIX" anunciado sem existir.** Não há regra de desconto Pix no código nem em `store_settings` | `src/app/loja/produtos/[slug]/page.tsx:140`; `src/components/store/FlashDealsBar.tsx:44` | Lei 13.455: o desconto precisa estar informado e precisa existir | **L1**: `pix_discount_percent` opcional (migration nova, só arquivo). Sem valor configurado, nada de "desconto no PIX". Decisão do owner em PENDÊNCIAS |
| P0-5 | **Frete inventado sem token.** Sem `MELHOR_ENVIO_TOKEN`, o cliente devolve PAC, SEDEX e "Jadlog Package" com preço e prazo calculados por faixa de CEP, apresentados como cotação real. O checkout **cobra** esse valor | `src/lib/integrations/melhor-envio/client.ts:22-66` (escopo do Painel, ADR-006); consumido em `src/app/api/store/shipping/calculate/route.ts` e `src/app/api/store/checkout/route.ts:161-205` | Valor cobrado sem base | **L1**: a loja marca a resposta como `estimativa` e mostra "Frete estimado; o valor final é confirmado no envio" ou "Aguardando configuração". A troca no cliente da integração é combinada com o Agendamento 2 |
| P0-6 | **Afiliado sem aviso de comissão.** "Achados Shopee" não diz que a SMKON recebe comissão. A PDP afirma "vendido por vendedores oficiais com garantia" e "Comprar com desconto" sem evidência | `src/app/loja/page.tsx:112-133`; `src/app/loja/produtos/[slug]/page.tsx:174,183`; `src/components/store/ProductCard.tsx:170-179` | Transparência de publicidade (CONAR) e regra 7 (afiliados separados) | L2: selo "Link de afiliado: a SMKON pode receber comissão" no card e na PDP; tirar "oficial", "garantia" e "desconto" sem evidência |
| P0-7 | **Erro de hidratação** (React #418) em `/loja/carrinho` e `/loja/checkout`, mesmo com o carrinho vazio | `src/app/loja/carrinho/page.tsx`, `src/app/loja/checkout/page.tsx` (causa a isolar em modo dev; `cart-context` já adia a leitura do `localStorage`) | Viola a DoD e pode quebrar o estado do checkout | L3 (carrinho) |
| P0-8 | **Informações obrigatórias ausentes.** O rodapé não tem CNPJ, endereço físico nem SAC com prazo. O WhatsApp padrão é o placeholder `5511999999999` | `src/components/store/StoreFooter.tsx:81-114`; `src/lib/store/defaults.ts:56-57` | Decreto 7.962, art. 2º | L2, com dados do owner (PENDÊNCIAS). Sem dado real, o link não aparece |

### P1: confiança e conversão
| # | Problema | Onde | Marco |
|---|---|---|---|
| P1-1 | "Score SMKON 9,8" com estrela aparece como avaliação, mas é nota interna de curadoria. Ordenar por "Maior avaliação" usa essa nota | `src/components/store/ProductCard.tsx:114-119`; `src/app/loja/produtos/[slug]/page.tsx:104-108`; `src/components/store/QuickViewModal.tsx:64`; `src/components/store/SmartDiscoveryShelf.tsx:116-117,220` | L1/L2: sem estrela e sem a palavra "avaliação". Avaliação de cliente só com pedido verificado (L1 estrutura, sem inventar) |
| P1-2 | Estoque exato na PDP ("18 unidades") e o selo "Destaque" em todo card de físico | `src/app/loja/produtos/[slug]/page.tsx:151-155`; `src/components/store/ProductCard.tsx:81-83` | L1: "Em estoque" / "Últimas N" (N ≤ 5) / "Esgotado + avise-me" |
| P1-3 | No mobile, o CTA fixo da PDP cobre o bloco de preço: o preço aparece duas vezes, sobreposto. O botão de suporte flutuante também fica por cima do conteúdo e do CTA | `src/app/loja/produtos/[slug]/ProductDetailActions.tsx:238-267`; `src/components/store/StoreSupportBot.tsx:292`; screenshot `docs/loja/l0/pdp-390.jpg` | L1: espaço reservado (`padding-bottom` = altura da barra + safe-area). O suporte sai da PDP no mobile |
| P1-4 | Galeria sem zoom (nem pinch, nem lupa). Usa `<img>` cru, sem `fetchpriority`, com o fallback para `/brand/demo-keyboard.jpg` quando o produto não tem foto | `src/components/store/ProductGallery.tsx:13,52-63` | L1 |
| P1-5 | PDP sem variações, sem política de troca no bloco de compra e sem "Especificações" de verdade (a tabela repete categoria, SKU e modalidade). A descrição usa "Sem descrição detalhada cadastrada." como texto público | `src/app/loja/produtos/[slug]/page.tsx:214-249` | L1 |
| P1-6 | Breadcrumb sem `<ol>`, sem `aria-label` e sem JSON-LD. A PDP não tem JSON-LD `Product`/`Offer`. A OG usa `type: website` | `src/app/loja/produtos/[slug]/page.tsx:36-53,70-80` | L5 (o breadcrumb semântico já entra no L1) |
| P1-7 | Navegação duplicada no desktop: o trilho lateral (`store-sidebar`) e o menu superior levam aos mesmos destinos. A listagem tem duas fileiras de chips (tipo e categoria) com "Achados Shopee" repetido e rótulos cortados ("Reviews Apro…") | `src/components/store/StoreShell.tsx:111-123`; `src/app/loja/produtos/page.tsx:85-90`; `src/lib/store/defaults.ts:47-53` | L2 |
| P1-8 | Formatadores de moeda duplicados (`formatBRL` em 3+ arquivos além de `formatMoney`) | `src/app/loja/produtos/[slug]/page.tsx:10`; `src/components/store/ProductCard.tsx:13-27`; `src/app/api/store/shipping/calculate/route.ts:10`; `src/lib/store/format.ts:24` | L1 (fonte única em `src/lib/commerce/pricing.ts`) |
| P1-9 | A barra de anúncio e o hero prometem "garantia SMKON", "curadoria verificada" e "Envio rápido" sem política correspondente | `src/lib/store/defaults.ts:14,44`; `src/app/loja/page.tsx:56`; `src/components/store/TrustFeatures.tsx:18-24` | L2 |

### P2: "cara de IA" e acabamento
| # | Problema | Onde | Marco |
|---|---|---|---|
| P2-1 | Gradiente dourado em CTA, chip, selo e fundo (30+ ocorrências). O "Black & Gold" vira decoração, não função. Há 13 `backdrop-filter: blur` (glassmorphism) | `src/app/loja/store.css:29,47,165,184,191,711,817,875,1031,1959,1974,2016…` e `:70,281,315,972,1087,1105,1379,1542,2578,3198,3436,3584` | L2 (tokens novos) |
| P2-2 | `store.css` com 3.646 linhas: um tema escuro antigo e um tema claro sobrepostos, 43 `!important`, mais 300+ `style={{…}}` inline nas páginas (87 no checkout, 71 no carrinho, 71 no pedido, 46 em orçamentos, 42 na PDP) | `src/app/loja/store.css`; contagens via `grep -c "style={{"` | L1–L4, por tela tocada (cada marco migra a própria tela para classes/tokens) |
| P2-3 | Copy genérica ou inflada: "Engenharia de Alto Padrão", "COLEÇÃO BLACK & GOLD", "Ambiente Blindado", "Sua Trilha", "Relevância SMKON", "Vitrine Completa", "Simular Orçamento Agora" | `src/lib/store/defaults.ts:13-15`; `src/components/store/TrustFeatures.tsx:23`; `src/components/store/SmartDiscoveryShelf.tsx:196,218` | L2 |
| P2-4 | Grade de 4 cards iguais com ícone (`TrustFeatures`) e faixa de 4 ícones + frase na home | `src/components/store/TrustFeatures.tsx:4-40`; `src/app/loja/page.tsx:41-58` | L2: uma linha factual só com o que existe (Pix, prazo real, troca em 7 dias com link) |
| P2-5 | Erros de digitação: "Envio Rastrado" e "Logística Rastrada" | `src/app/loja/page.tsx:68`; `src/components/store/TrustFeatures.tsx:14` | L2 |
| P2-6 | Emojis e símbolos usados como ícone em texto e botão: "✅ Proposta gerada!", "✓" em lista, "★" em selo, "●" como indicador de estoque, "↗" em CTA | `src/app/loja/orcamentos/page.tsx:363,403`; `src/app/loja/produtos/[slug]/page.tsx:106,148,183` | L1 (PDP) e L2 |
| P2-7 | O hero tem 3 CTAs concorrendo (primário + 2 secundários), carrossel automático e um `h1` com o texto do banner | `src/components/store/HeroBanner.tsx:99-118` | L2 |
| P2-8 | Seção "SMKON Engineering Studio" (venda de serviço de software) no meio da loja de produtos, com `style` inline | `src/app/loja/page.tsx:137-158` | L2: mover para o rodapé/menu como link discreto |

### Já está bom (preservar)
- O checkout recalcula frete, cupom e preço no servidor e não confia no navegador (`src/app/api/store/checkout/route.ts:161`).
- O item demo é barrado no checkout (o problema é ele ser exibido).
- A PDP tem o simulador de frete por CEP, que lembra o último CEP (`ProductDetailActions.tsx:11-113`).
- CLS 0 em todas as telas medidas. `next/image` com dimensões nos cards. O hero tem `priority`.
- O sitemap já exclui `demo-*` (`src/app/sitemap.ts:27`). O robots bloqueia painel, admin e API.
- O preço vem em centavos (inteiros) em todo o domínio.

---

## 3. Direção visual (decisões desta rodada)
1. **Paleta:** a marca é escura (preto, branco e neutros), mas a foto do produto precisa de um fundo neutro para não distorcer a cor. Decisão: o cromo da loja (cabeçalho, rodapé, drawers e barra fixa) fica preto/grafite. As superfícies de produto ficam em neutro claro (`#f5f5f4`) com texto quase preto. O dourado sai da decoração e fica só no estado de foco/ativo e no logotipo. O verde é reservado para "em estoque/Pix", o vermelho para erro/esgotado e o laranja da Shopee só no selo de afiliado. Sem gradiente e sem blur decorativo.
2. **Tipografia:** uma família só, numa escala fixa de 12, 14, 16, 20, 28 e 40 px. O preço é o elemento mais forte do bloco de compra. O nome do produto fica em 20–28 px e não compete com o preço.
3. **Mobile primeiro:** o CTA principal fica na zona do polegar. Toda barra fixa reserva o próprio espaço. Alvos de 44 px nos controles de compra. Drawers para filtro, carrinho e busca.
4. **Copy:** frase factual e verificável ("Entrega em 3 a 7 dias úteis para 01310-100") no lugar de adjetivo ("Envio rápido"). Nada de promessa sem uma regra no sistema por trás.

## 4. Plano revisado dos marcos
A ordem do STATUS se mantém. Os P0 entram no primeiro marco que toca o mesmo código:
- **L1 — PDP + verdade comercial:** P0-1 (demo fora de produção), P0-3/P0-4 (`src/lib/commerce/pricing.ts` com Pix e parcelas vindos da configuração, com testes), P0-5 (frete marcado como estimativa), P1-1…P1-6 e P1-8, além de galeria com zoom e miniaturas, variações (se o schema já tiver; senão, a migration nova vai só como arquivo), troca/garantia no bloco de compra e CTA fixo sem sobreposição.
- **L2 — Cards, listagem e home:** P0-2, P0-6, P0-8, P1-7, P1-9 e P2-1…P2-8, com tokens novos.
- **L3 — Carrinho em drawer:** P0-7 e os demais itens do STATUS.
- **L4–L8:** sem mudança.

## 5. Reprodução
```bash
npm ci && npm run build && npx next start -p 3100
# em outro terminal (precisa do `playwright` instalado globalmente, resolvido pelo `NODE_PATH`):
node tests/e2e/store/store-audit-screens.mjs docs/loja/l0   # 5 telas × 1440/390, mede CLS/LCP e erros de console
curl -s https://smkon.smkonlj.workers.dev/loja/produtos | grep -o 'demo-[a-z]*-[0-9]*' | sort -u   # P0-1 em produção
```
