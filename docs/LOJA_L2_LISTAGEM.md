# Loja — L2: card de produto, listagem e filtros

Branch `feature/store-l2-listagem` (06/12/2026). Base: `main` com L0, L1 e L1b integrados.

## O que entrou

### Card de produto (`src/components/store/ProductCard.tsx`, regra em `src/lib/commerce/product-card.ts`)
- Regra única e pura `describeProductCard`: selos, preço, Pix, parcelas, disponibilidade, CTA e foto do hover. A home, a listagem e a prateleira usam o mesmo card.
- **Selos discretos, no máximo dois**: um de tipo (Digital / Shopee) e um comercial (Esgotado > -N% > Novo > Destaque). "-N%" só com "De/Por" real, arredondado para baixo.
- **Preço hierarquizado**: "De" riscado → preço principal (reais + centavos) → linha do Pix → "ou Nx de R$ X sem juros". Pix e parcelas só aparecem com a condição configurada pela loja (mesma fonte do L1, `pricing.ts`); hoje o desconto Pix fica desligado até o L4 (o checkout ainda não cobra com desconto). Leitor de tela recebe o preço inteiro numa frase (`aria-label`).
- **Variações (L1b)**: o card não mostra mais "Últimas N unidades" a partir do estoque somado pelo gatilho (uma cor pode estar esgotada e outra não). Mostra "Escolha cor e tamanho" e leva à PDP. Com preços diferentes entre variações, "A partir de" o menor preço, sem "De/Por" nem Pix (que não valeriam para todas). Esgotado só quando nenhuma variação ativa tem estoque. O repositório monta o resumo (`attachVariantSummaries`) numa consulta só para a página inteira.
- **Afiliado**: "Link de afiliado: a SMKON pode receber comissão" no card (P0-6), `rel="sponsored"` no link, "Vendido e entregue pela Shopee", sem Pix nem parcelas. Link inválido vira "Link indisponível" (nunca `href="#"`).
- **Troca de imagem no hover** (desktop com mouse): segunda foto em `opacity`, só quando ela existe e é diferente da primeira; carregamento preguiçoso. No toque, não há hover nem botão de visualização rápida.
- Card inteiro clicável pelo título (`::after`), sem aninhar links; favoritos com `aria-pressed`. Imagem com `fill` + `sizes` reais da grade e `aspect-ratio: 1/1` (zero CLS medido).

### Listagem (`src/app/loja/produtos/page.tsx`, regra em `src/lib/commerce/catalog-filters.ts`)
- Uma leitura da URL (`parseCatalogFilters`) para a página, a API pública e os chips. URL canônica (`serializeCatalogFilters`): a mesma combinação gera a mesma URL.
- **Filtros combináveis em drawer** (`CatalogFiltersDrawer.tsx`): tipo, categoria, faixa de preço (atalhos + mínimo/máximo) e "só com estoque". **"Ver N produtos" ao vivo** pela mesma API (`/api/store/products?...&limite=1`), com espera de 250 ms e cancelamento; combinação sem resultado desabilita o botão ("Nenhum produto com esses filtros"). Esc fecha, Tab circula dentro, o fundo não rola, o foco volta ao botão.
- **Chips** do que está aplicado, cada um remove só o seu filtro; "Limpar tudo" mantém a ordenação.
- **Ordenação** que preserva os filtros (antes, trocar a ordem apagava a categoria). "Melhor avaliação SMKON" saiu (era a nota interna, L0 P1-1); `ordem=score` antigo cai em "Mais recentes".
- **Trilha**: Início / Produtos / tipo / categoria; título da página segue o filtro.
- **Paginação** (24 por página, até 50 páginas) com "Mostrando 25–48 de 60".
- **Estado vazio útil**: explica o motivo, para cada filtro aplicado mostra quantos produtos aparecem sem ele (consulta real, só quando traz resultado), "Limpar filtros", "Ver todos" e as categorias.
- `generateMetadata`: título por filtro; busca, preço, estoque e páginas > 1 com `noindex, follow` (o L6 completa canonical e JSON-LD).
- Tipo em abas de link (servidor, sem JS), no lugar da barra com duas fileiras de chips (L0 P1-7 na listagem).

### Segurança
- O termo de busca e a categoria entravam crus no `or()`/`ilike` do PostgREST: vírgula, parênteses e curingas mudavam o filtro (ex.: `q=x,status.eq.archived)`). Agora passam por `sanitizeSearchTerm` (tira `, ( ) " ' \ % _ * :` e caracteres de controle, corta em 80) na página, na API e no catálogo demo. Teste unitário + verificação no navegador.
- Preço da URL aceita só número em reais (até R$ 1 milhão); mínimo > máximo é trocado.

### Home (`src/app/loja/page.tsx`)
- Removida a contagem regressiva falsa "Ofertas do dia · ciclo termina em" (`FlashDealsBar`, L0 P0-2). Volta só ligada a promoção real com prazo no banco.
- Faixa de "garantias" com ícones (PIX instantâneo, curadoria verificada…) trocada por fatos verificáveis: frete grátis acima do valor configurado (só se configurado), devolução em 7 dias com link para a política e rastreio com link (P1-9, P2-4). `TrustFeatures` (grade de 4 cards com ícone, sem uso) removido.
- Seção de afiliados: "Achados da Shopee" com aviso de comissão e de que preço, estoque, entrega e troca são da Shopee.
- Copy factual nas seções ("Vendido e entregue pela SMKON", "Acesso liberado após o pagamento"); erro "Envio Rastrado" corrigido (P2-3, P2-5).
- Bloco "SMKON Engineering Studio" saiu do meio da loja (P2-8); o link para orçamentos continua no rodapé e no menu.
- Hero com um CTA e sem troca automática (P2-7). Banners e barra de anúncio padrão (só quando o banco não responde) sem "garantia SMKON", "curadoria verificada" e "COLEÇÃO BLACK & GOLD".
- Prateleira da home: "Maior avaliação" (nota interna) virou "Maior preço"; rótulos "Vitrine Completa", "Sua Trilha", "Relevância SMKON" trocados por "Tudo", "Favoritos e vistos", "Ordem da loja".
- WhatsApp placeholder `5511999999999` removido do padrão: sem número real, o link não aparece (parte do P0-8).

## Decisões
- **L2 dividido em L2 e L2b.** Este PR fecha card + listagem + filtros + a parte da home que era falsa ou enganosa (P0-2, P0-6, P1-1, P1-9, P2-3…P2-5, P2-7, P2-8). Ficam para o **L2b**: rodapé com dados legais (P0-8 completo: precisa de colunas novas em `store_settings` e dos dados do owner), navegação duplicada trilho lateral + menu (P1-7 no cabeçalho), tokens visuais sem gradiente/blur no cabeçalho, hero, barra de anúncio e botões antigos (P2-1), e as frases do rodapé ("Criptografia SSL 256-bit ponta a ponta", "PIX com confirmação em tempo real"). Motivo: cada um mexe em `StoreShell`/`StoreHeader`/`StoreFooter` (681 + 178 + 138 linhas) e numa migration; juntos, o PR ficaria grande demais para revisar com segurança.
- Classes novas (`pcard-*`, `catalog-*`, `cdrawer-*`, `home-*`) com os tokens da PDP, em vez de remendar as ~40 regras sobrepostas de `.store-card*`. As regras antigas ficam até o L2b limpar o CSS (QuickView ainda usa duas).
- Filtro "com desconto" ficou fora do drawer: o PostgREST não compara duas colunas (`compare_at_price_cents > price_cents`) sem view/RPC; entra junto com uma migration futura se o owner quiser.
- Contagem ao vivo usa a API pública existente em vez de rota nova; a resposta tem `Cache-Control: public, max-age=30, s-maxage=60`.

## Revisão independente (`revisor-smkon`) e correções no mesmo PR
- **Preço falso com variações de preço igual entre si e diferente do base** (bloqueava): o card mostrava o preço base com "-N%". Agora, com resumo de variações, o preço é o das variações e o "De/Por" só vale se ele for o próprio preço base. Testes novos.
- **Trilha da PDP** mandava o nome da categoria (`?categoria=Tecnologia%20%26%20Setup`), que o filtro novo rejeita: agora usa o slug do menu (`categoryHrefFor`) e, sem categoria no menu, uma busca pelo nome.
- **Página além do fim** mostrava "Catálogo em preparação": agora redireciona para a última página existente.
- **Busca que some no saneamento** (`((`, `%%`) listava tudo: agora é "Nada encontrado para essa busca" na página e lista vazia na API.
- Drawer devolve o foco ao botão "Filtros" ao aplicar; leitor de tela anuncia só a contagem final (não cada "Contando…").
- API só põe em cache resposta de catálogo real (falha do banco = `no-store`).
- Teste que trava interpolação de busca/categoria sem saneamento no repositório.

Limitações conhecidas (não bloqueiam): a faixa de preço filtra pelo preço base do produto, não pelo das variações; o script E2E da loja é manual (o CI só roda `*.spec.mjs`); a combinação de dois `or()` (estoque + busca) foi verificada no código do postgrest-js, não contra um PostgREST real. `npm run typecheck` acusa `.next/types/validator.ts` quando roda depois do `build:vinext` (sobra local do build, fora do git); com `.next` limpo passa.

## Verificação (saída real, 06/12/2026)
- `npm run typecheck` ok · `npm run lint` ok · `npm run test:unit` **776/776** (25 novos em `store-catalog-filters.test.ts` e `store-product-card.test.ts`) · `npm run build` ok · `npm run build:vinext` ok · `npm run check:worker` **OK (0,93 MB gzip, orçamento 3,00 MB)**.
- `node tests/e2e/store/store-l2-listing-screens.mjs docs/loja/l2` (dois `next start`, com e sem demo): **78 verificações ok** em 1440 e 390 px — home sem contagem falsa e com aviso de comissão, CLS 0,000 em home e listagem, ≤ 2 selos por card, "A partir de" no card com variações de preço, `rel=sponsored`, hover troca a foto, drawer com contagem ao vivo, filtros combinados na URL, chips, ordenação preservando filtros, estado vazio com sugestão real, busca hostil saneada, estado "sem catálogo" sem card, zero erro de console/hidratação.
- Regressão: `store-pdp-l1-screens.mjs` 61 ok (seletor do card atualizado para `.pcard`) e `store-pdp-l1b-screens.mjs` ok.
- Screenshots em `docs/loja/l2/`.
- Sem migration neste marco (nada de `test:db`).
