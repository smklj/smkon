# STORE_REDESIGN_V2_AUDIT.md — Auditoria Técnica e Comercial (Fase 0)

> **Data:** 2026-12-19  
> **Branch:** `main` (working tree limpo; 2 commits à frente de `origin/main` antes desta execução)  
> **Baseline verificada:** `npm run typecheck` PASS · `npm test` 1001/1001 PASS · Playwright `1.66.1` · Pillow `13.0.0`

## 1. Arquitetura e Mapa de Rotas

- **Framework:** Next.js `16.5.1` (App Router) + React `19.3.1` + TypeScript `5.9.3`
- **Banco/Auth:** Supabase (`@supabase/ssr`, `@supabase/supabase-js`)
- **Edge/Deploy:** Cloudflare Workers via `vinext` / `@vinext/cloudflare`
- **Animação:** GSAP `^3.15.1` + CSS transitions
- **Segurança:** CSP estrita com nonce por requisição (`src/lib/http/security-headers.ts` e `src/lib/supabase/proxy.ts`). `style-src` exige `'self'` + nonce (`style-src-attr 'unsafe-inline'` permite `style={...}`, mas `<style>` sem nonce é bloqueado). Todos os estilos da loja permanecem em `src/app/loja/store.css`.

### Rotas da Loja Virtual
- `/` (`src/app/page.tsx`) e `/loja` (`src/app/loja/page.tsx`) — Home e vitrine
- `/loja/produtos` (`src/app/loja/produtos/page.tsx`) — Catálogo com filtros, ordenação e paginação
- `/loja/produtos/[slug]` (`src/app/loja/produtos/[slug]/page.tsx`) — Página de produto (PDP)
- `/loja/carrinho` (`src/app/loja/carrinho/page.tsx`) — Sacola / carrinho completo
- `/loja/checkout` (`src/app/loja/checkout/page.tsx`) — Checkout em página única
- `/loja/pedido/[code]` (`src/app/loja/pedido/[code]/page.tsx`) — Confirmação, PIX, polling e downloads digitais
- `/loja/rastrear` (`src/app/loja/rastrear/page.tsx`) — Consulta de pedido com validação por e-mail
- `/loja/suporte` (`src/app/loja/suporte/page.tsx`) — Central de tickets, protocolos e base de conhecimento
- `/loja/orcamentos` (`src/app/loja/orcamentos/page.tsx`) — Simulador de orçamentos de software (Sites & APIs)
- `/loja/trocas`, `/loja/termos`, `/loja/privacidade` — Páginas institucionais / legais

### Componentes Principais da Loja
- Shell e navegação: `StoreShell.tsx`, `StoreHeader.tsx`, `StoreFooter.tsx`, `Logo.tsx`, `SlidingPill.tsx`, `StoreIcons.tsx`
- Descoberta e catálogo: `HeroBanner.tsx`, `SmartDiscoveryShelf.tsx`, `ProductCard.tsx`, `CatalogFiltersDrawer.tsx`, `CatalogSortSelect.tsx`, `CatalogStatusNotice.tsx`, `QuickViewModal.tsx`, `StoreBreadcrumbs.tsx`
- PDP: `ProductGallery.tsx`, `ProductVariants.tsx`, `ProductReviews.tsx`, `ProductDetailActions.tsx`
- Carrinho e favoritos: `CartDrawer.tsx`, `CartLine.tsx`, `CartParts.tsx`, `CartToast.tsx`, `CouponBox.tsx`, `WishlistDrawer.tsx`, `cart-context.tsx`, `wishlist-context.tsx`
- Suporte: `StoreSupportBot.tsx`, `src/app/loja/suporte/page.tsx`
- Checkout e pedido: `CheckoutField.tsx`, `CheckoutStepper.tsx`, `OrderAccessGate.tsx`, `OrderDigitalDeliveries.tsx`, `OrderItemReview.tsx`, `OrderPixBox.tsx`, `OrderStatusPoller.tsx`

## 2. Problemas Identificados na Auditoria (12 Itens do Redesign)

1. **Navegação duplicada no desktop:** `StoreHeader.tsx` renderiza `HEADER_NAV_ITEMS` horizontalmente enquanto `StoreShell.tsx` renderiza `SIDEBAR_ITEMS` verticalmente ao mesmo tempo.
2. **Monograma repetido no cabeçalho:** `StoreShell.tsx` exibe `<Logo variant="symbol-gold" />` na barra vertical e `StoreHeader.tsx` exibe `<Logo variant="horizontal-gold" />` (que também inclui `<Symbol />`, além de `WORDMARK` com traço `#FFFFFF` invisível sobre o header branco).
3. **Dourado excessivamente brilhante:** Gradientes metálicos (`#FFF0B8` → `#F3D37A` → `#D4AF37` → `#9A7218`), `drop-shadow` com glow dourado e tons antigos (`#b8860b`, `#9a6e08`, `#d4af37`, `#f3d37a`) espalhados em `Logo.tsx`, `store.css`, `StoreSupportBot.tsx`, `orcamentos/page.tsx` e `pedido/[code]/page.tsx`.
4. **Busca pouco acessível:** No desktop, a busca fica escondida atrás de um botão de lupa de 36×36px. No mobile, o gatilho exige um toque extra e não trata erro de rede de forma explícita.
5. **Navegação mobile insuficiente:** Botão hambúrguer com 36×36px (< 44×44px), drawer sem atalhos de Favoritos e Suporte SMKON, sem gestor unificado de scroll lock e sem gesto de fechar por arraste.
6. **Interface de suporte genérica e título incorreto:** `StoreSupportBot.tsx` renderiza `Suporte ${storeName}` (resultando em `Suporte SMKON Loja Oficial`), usa `/brand/smkon-icon-light.jpg` em vez do mascote oficial de atendimento, aplica gradiente brilhante inline, não adapta ao teclado virtual (`visualViewport`) no mobile e `/loja/suporte` não exibe o mascote oficial de tickets.
7. **PDP pouco otimizada para mobile:** `ProductDetailActions.tsx` usa listener contínuo de `window.scroll` em vez de `IntersectionObserver`; a barra fixa `.pdp-sticky` não mostra a variação selecionada; `ProductGallery.tsx` não usa carrossel nativo com `scroll-snap-type: x mandatory` no mobile.
8. **Carrinho e favoritos sem Bottom Sheet mobile:** `CartDrawer.tsx` e `WishlistDrawer.tsx` abrem como gavetas laterais em `100vw` no mobile em vez de Bottom Sheets com alça, safe-area e arraste controlado; botões de `.cart-qty` têm 40×38px (< 44×44px).
9. **Filtros mobile pouco ergonômicos:** `CatalogFiltersDrawer.tsx` abre lateralmente em `100vw` no mobile em vez de Bottom Sheet com alça, corpo rolável independente, rodapé fixo com safe-area e gesto controlado.
10. **Motion e performance:**
    - `StoreShell.tsx` executa `gsap.fromTo(mainRef, { opacity: 0, y: 8, scale: 0.995 }, ...)` a cada navegação, atrasando a percepção de velocidade.
    - `store.css` anima `padding-left` em `.store-shell` e `width` em `.store-sidebar`, causando layout recalculation.
    - Ocorrências de `transition: all`, `100vh`, `backdrop-filter: blur(18px–22px)` e `useState(dragX)` em cada `pointermove` no `HeroBanner.tsx`.
11. **Espaçamento, hierarquia e consistência visual:** CSS legado de tema escuro coexistindo com estilos L1–L4 e múltiplos estilos inline em `StoreSupportBot.tsx`, `OrderPixBox.tsx`, `pedido/[code]/page.tsx` e `orcamentos/page.tsx`.
12. **Acessibilidade e contraste:** Alvos de toque abaixo de 44×44px em controles do header, cards e carrinho; bolha de mensagem do usuário no bot com texto branco sobre dourado; ausência de lock de scroll empilhável e retorno consistente de foco em alguns overlays.

## 3. Limites de Segurança e Preservação Comercial (NÃO ALTERAR)

Contratos, rotas financeiras, banco e painel administrativo preservados integralmente:
- `src/app/api/store/checkout/route.ts`
- `src/app/api/webhooks/mercadopago/route.ts`, `hotmart/route.ts`, `kiwify/route.ts`
- `src/app/api/store/cart/route.ts`
- `src/app/api/store/coupons/validate/route.ts`
- `src/app/api/store/shipping/calculate/route.ts`
- `src/app/api/store/orders/[code]/**` e `src/app/api/store/download/[token]/route.ts`
- `src/app/api/store/support/tickets/**`
- `src/app/api/admin/**`, `src/app/(app)/**` e `src/styles/01-tokens-base.css` (tema escuro do Painel/Studio)
- `src/lib/commerce/**`, `src/lib/integrations/**`, `supabase/**`

## 4. Plano de Execução e Estratégia de Testes

- **Pré-Fase 1:** Extrair e otimizar os dois mascotes oficiais (`mascote-suporte.png` e `mascote-ticket.png`) da imagem anexada e adicionar variantes Matte Gold em `Logo.tsx` (incluindo `wordmark-matte` exclusivo para o header desktop).
- **Fundação Mobile/Overlays:** Criar `src/components/store/useOverlayManager.ts` (scroll lock empilhável com restauração de posição, trap/retorno de foco, `Escape`, `useVisualViewportOffset` e `useBottomSheetDrag` via refs sem `useState` por frame).
- **Fase 1:** Design System Matte Gold em `store.css`, header desktop sem menu duplicado e com busca ampla permanente, sidebar vertical aprimorada (mantida por solicitação explícita do usuário), header mobile em 2 linhas, drawer mobile e refinamento da Home.
- **Fase 2:** `Suporte SMKON` com mascotes oficiais e teclado virtual, cards e skeletons dimensionados, filtros em Bottom Sheet, PDP reordenada com galeria `scroll-snap`, variações Matte Gold, Sticky Add-to-Cart via `IntersectionObserver`, View Transitions progressivo e favoritos otimistas com rollback e Undo.
- **Fase 3:** Carrinho em slide-over (desktop) / Bottom Sheet (mobile) com controles 44×44px, frete grátis condicional às configurações reais da loja, checkout mobile com acordeão de resumo completo e proteção financeira, e tela de pedido/PIX com estados explícitos e sem confundir cópia com pagamento aprovado.
- **Validação:** `typecheck`, `test`, `lint`, `build`, suítes E2E existentes (`tests/e2e/store/*.mjs`) e matriz responsiva (`1440×900`, `1280×720`, `390×844`, `360×800`, `430×932`, `768×1024`) em Chromium headless (com declaração honesta sobre emulação vs. aparelhos físicos).
