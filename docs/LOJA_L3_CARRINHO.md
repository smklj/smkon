# Loja — Marco L3: sacola em drawer

Data: 12/12/2026 · Branch `feature/store-l3-carrinho` (empilhada sobre `feature/store-l2-listagem`, PR #155).

## O que estava errado (medido antes)
| Problema | Onde | Efeito |
|---|---|---|
| React #418 (hidratação) em `/loja/carrinho` e `/loja/checkout` (L0 P0-7) e no badge do cabeçalho com sacola cheia | Suspense da `StoreShell` hidrata depois do `CartProvider`; a página lia `hydrated=true` no 1º render | HTML descartado e redesenhado no cliente; erro de console |
| Barra de frete grátis com R$ 299 fixo no código | `CartDrawer.tsx`, `carrinho/page.tsx` | Prometia valor diferente do padrão (R$ 249) e do checkout, que usa `store_settings` |
| Teto de quantidade vinha do momento em que o item entrou na sacola | `cart-lines.ts` (`maxStock` salvo no aparelho) | Sacola antiga passava do estoque; o erro só aparecia no checkout |
| Preço salvo no aparelho nunca era atualizado | `cart-context.tsx` | Total da sacola diferente do cobrado |
| Cupom: desconto recalculado no cliente sem o mínimo; checkout descartava cupom inválido em silêncio | `cart-context.tsx`, `api/store/checkout/route.ts` | Sacola mostrava desconto que o pedido não dava |
| Frete escolhido continuava valendo após mudar a sacola (inclusive "frete grátis" abaixo do mínimo) | `cart-context.tsx` | Total errado no drawer |
| Drawer sem foco preso nem devolução de foco; `role="dialog"` no fundo | `CartDrawer.tsx` | Teclado e leitor de tela saíam do diálogo |
| 140+ `style={{}}` inline, copy inflada ("Compra 100% protegida e rastreada", "compensação oficial") | drawer e página | P2-2 e anti-"cara de IA" |

## O que mudou
- `src/lib/commerce/cart.ts` (puro, testado): `reconcileCart`, `describeCartChange`, `couponDiscountCents`/`couponMissingCents`, `cartTotals`, `freeShippingProgress`, `physicalSignature`/`shippingStillValid`, `rankCrossSell`/`canQuickAdd`, `parseCartCheckBody`. `lineMaxQuantity` em `cart-lines.ts`.
- `POST /api/store/cart`: recebe só ids (produto + variação, até 30), devolve os produtos como estão no banco (com variações ativas) e até 3 sugestões. `no-store`, rate limit 60/min, 503 honesto sem banco. `getCartCatalog` em `repository.ts`.
- `cart-context.tsx`: conferência ao carregar a sacola, ao abrir o drawer e na página (no máximo a cada 20 s para o mesmo conjunto); revalidação do cupom no servidor quando o subtotal muda; frete atrelado ao pacote cotado; `useCart`/`useWishlist` devolvem a visão do servidor durante a hidratação.
- `validateCoupon` usa a mesma conta da sacola e devolve `minOrderCents`; o checkout responde 409 `coupon_invalid` em vez de cobrar sem o desconto, e não envia cupom abaixo do mínimo.
- Componentes: `CartLine.tsx`, `CartParts.tsx` (`FreeShippingBar`, `CartNotices`, `CartTotalsList`, `CartCrossSell`), `CouponBox.tsx` (recolhido), `CartDrawer.tsx` e `/loja/carrinho` reescritos com classes `cart-*` (seção L3 do `store.css`, tokens do L1/L2).

## Decisões
- Limite por linha: o menor entre o estoque real e 10 unidades por pedido, igual ao seletor da PDP.
- **Sem reserva de estoque no carrinho.** Com ~70% de abandono (Baymard), reservar prenderia unidades de quem não compra e exigiria expiração/limpeza no banco. A sacola limita ao estoque lido agora e o pedido baixa o estoque de forma atômica (`store_create_order`).
- A página do carrinho espera a primeira conferência (até 1,5 s) para desenhar: os avisos chegam junto com as linhas, sem empurrar o layout (CLS medido 0,000).
- "Salvar para depois" usa os favoritos que já existem (aparelho) e avisa com link para a lista; nada some sem rastro. "Esvaziar sacola" pede confirmação.
- Sugestão de produto com variação leva à PDP ("Escolher"); sem variação entra com um toque, sem toast por cima do drawer.
- Frete sem transportadora configurada continua como estimativa sinalizada (decisão do L1).

## Correções da revisão do Integrador (12/12/2026)
- A conferência refaz só as linhas enviadas (`reconcileCart(..., checkedIds)`): item adicionado enquanto ela ia não some mais com "saiu da loja".
- `getCartCatalog` lê as variações numa consulta só; falha nessa leitura responde `unavailable` (sacola mantida) em vez de remover linhas com variação.
- Limite por linha igual ao da PDP (10 por pedido, abaixo dele o estoque real); o aviso diz "limite por pedido" em vez de "restam N" quando o teto não é o estoque. O `aria-describedby` só aponta para o aviso quando ele existe.
- `/api/store/cart` não devolve o `score` interno.
- Regra do cupom no pedido extraída para `resolveOrderCoupon` (testada): inválido → 409 `coupon_invalid`.

## Verificação (saída real em 12/12/2026)
- `npm run typecheck` ok · `npm run lint` ok · `npm run test:unit` 796/796 (22 novos em `tests/unit/store-cart.test.ts`) · `npm run build` ok · `npm run build:vinext` ok · `npm run check:worker` OK (0,93 MB gzip).
- `tests/e2e/store/store-l3-cart-screens.mjs`: 86 verificações em 1440 e 390 px contra `next start` (com e sem catálogo de demonstração): conferência e avisos, "+" travado, frete grátis, cupom sem serviço sem desconto, frete por CEP, salvar para depois, drawer modal com foco preso/Esc/devolução de foco, sugestão com um toque, esvaziar com confirmação, vazio útil, sem banco sem inventar estoque; CLS 0,000; zero erro de console/hidratação.
- Screenshots: `docs/loja/l3/`.

## Fica para depois
- L4: checkout enxuto usando as mesmas peças, tratamento do 409 `coupon_invalid` com "Remover cupom", entrega digital.
- Favoritos ainda ficam só no aparelho; sincronizar com o cliente identificado entra na área do cliente (L9) e no carrinho abandonado (L7).
