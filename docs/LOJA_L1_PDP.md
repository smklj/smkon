# Loja — Marco L1: PDP e verdade comercial

Agendamento 1, rodada de 06/12/2026. Base: `feature/store-l0-pesquisa-auditoria` (PR #147). Itens da auditoria em `docs/LOJA_L0_PESQUISA_E_AUDITORIA.md`.

## Regras novas (código puro, com teste)
| Regra | Onde | Teste |
|---|---|---|
| Formatação BRL, "De/Por" arredondado para baixo, parcelamento sem juros só com configuração (parcela arredondada para cima, respeita mínimo), preço Pix só com desconto configurado | `src/lib/commerce/pricing.ts` | `tests/unit/store-pricing.test.ts` |
| Estoque sem número exato acima de 5; "Últimas N"; esgotado não compra; digital 1 unidade | `src/lib/commerce/stock.ts` | `tests/unit/store-stock.test.ts` |
| Frete: estimativa marcada sem token; frete grátis com prazo do serviço mais barato; quanto falta para o grátis | `src/lib/commerce/shipping.ts` | `tests/unit/store-pricing.test.ts` |
| Catálogo demo só por opt-in; vazio ≠ indisponível | `src/lib/store/catalog-source.ts` | `tests/unit/store-catalog-source.test.ts` |
| Galeria: índice circular, origem do zoom, lista sem vazios/repetidas | `src/lib/store/gallery.ts` | `tests/unit/store-catalog-source.test.ts` |
| `store_settings.max_interest_free_installments` (2–24 ou null) e `min_installment_cents` (≥ 100, padrão 500) | `supabase/migrations/20261206030000_store_payment_terms.sql` (só arquivo) | `supabase/tests/store_payment_terms.test.sql` |

## Auditoria L0 → o que mudou
- **P0-1** `listStoreProducts`/`getStoreProductBySlug` devolvem `source` (`live`/`demo`/`empty`/`unavailable`). Home, listagem e PDP mostram estado vazio ou erro com nova tentativa; o demo traz selo "Demonstração" e não pode ser comprado (PDP, card e quick view). Com catálogo real, a home nunca completa seção vazia com demo. Produto sem foto usa `/brand/sem-foto.svg` em todo lugar, nunca a foto de outro produto.
- **P0-3/P0-4** "12x sem juros" (card, quick view), "Até 6x sem juros" e a taxa de 2,49% a.m. (checkout), "Até 12x" (drawer) e "desconto no PIX" (PDP) saíram. Tudo passa por `pricing.ts` + `PaymentTermsProvider` (`src/lib/store/pricing-context.tsx`).
- **P0-5** `/api/store/shipping/calculate` responde `estimate` e `notice`; cada opção traz `isEstimate`. PDP, carrinho e checkout mostram o aviso.
- **P0-6 (PDP)** Aviso de comissão, link `rel="sponsored"`, sem "vendedores oficiais", "garantia" e "desconto". O card fica para o L2.
- **P1-1** Score fora do card, quick view e PDP. **P1-2** estoque por faixa. **P1-3** barra fixa só fora do CTA, espaço reservado, suporte fora da PDP mobile. **P1-4** galeria com miniaturas no mobile, lupa no hover, tela cheia com zoom por toque, pinça nativa, setas e Esc. **P1-5** troca em 7 dias no bloco de compra, especificações reais (SKU, peso, embalagem, entrega, categoria), sem texto público de "sem descrição". **P1-6** breadcrumb em `<ol>` com `aria-current`; canonical na PDP; demo com `noindex`. **P1-8** formatadores de moeda da PDP, card e quick view usam `pricing.ts`.

## Verificação visual
`tests/e2e/store/store-pdp-l1-screens.mjs` (dois `next start` do mesmo build: 3100 com demo, 3101 sem banco e sem demo). Confere textos proibidos, breadcrumb, demo não comprável, miniaturas, barra fixa, suporte fora da PDP mobile, estouro horizontal, estimativa de frete, tela cheia/zoom/Esc, aviso de afiliado, estados honestos, CLS < 0,1 e zero erro de console. Screenshots em `docs/loja/l1/`.

Ignorado de propósito no script: o prefetch de `/painel?_rsc=…` responde 503 sem Supabase local (não é da loja).

## Fora do L1 (com motivo)
- Variações e avaliações verificadas: sem schema → **L1b** (migration + PDP + carrinho/checkout).
- Desconto Pix: depende do checkout aplicar a mesma regra → **L4**.
- JSON-LD `Product`/`Offer`/`BreadcrumbList` e OpenGraph de produto → **L6**.
- Aviso de afiliado no card, contagem regressiva falsa, rodapé legal → **L2**.
