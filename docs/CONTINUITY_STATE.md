# CONTINUITY_STATE.md — Estado de Continuidade da Sessão

> **Fonte ativa de memória persistente** para retomada em outro computador ou outra IA sem perda de contexto.
> **Para colocar a loja no ar hoje, leia também:** [`docs/GO_LIVE_HANDOFF.md`](GO_LIVE_HANDOFF.md).

## 1. Metadados da Sessão
- **Data/Hora:** 30/12/2026
- **Branch Git Atual:** `main`
- **Resumo do Objetivo Geral:**
  1. Concluir 100% da **Auditoria V1**, **Auditoria V2**, **Auditoria E-commerce V3** e **Auditoria Completa do Painel de Controles (Design, Estrutura, Funcionamento e Segurança)** — **CONCLUÍDO em código e aplicado em produção (Supabase + Cloudflare)**;
  2. Publicar o código em `origin/main` + Cloudflare Worker `smkon` e deixar checklist exato de configuração externa (Mercado Pago, Melhor Envio, Resend, Domínio Próprio e cadastro de catálogo) em `docs/GO_LIVE_HANDOFF.md`;
  3. Preservar as 3 frentes futuras (Content Studio v2, Agentes 24/7 e 17 Hubs de Integrações) para retomada posterior.

---

## 2. Progresso por Fase

### A) Loja Virtual SMKON — Auditoria Completa (P0 + Design + Admin + Semana 1)
- `[x]` **P0 Checkout & Integrações:** cupom descontado proporcionalmente no Mercado Pago Checkout Pro (Cartão/Boleto); `next.config.ts` com `images: { unoptimized: true }`; Melhor Envio lendo `MELHOR_ENVIO_SANDBOX` e `MELHOR_ENVIO_USER_AGENT`; `is_store_active` respeitado no checkout (`503`) e na vitrine.
- `[x]` **P0 Orçamentos (`/loja/orcamentos`):** `upsert` seguro em `store_settings`, preservação de `__quote_engine_v2` ao salvar configurações e assinatura de token com `STORE_TOKEN_ENCRYPTION_KEY`/`SUPABASE_SECRET_KEY`.
- `[x]` **E-mails Transacionais:** templates Quiet Luxury (`src/lib/store/order-emails.ts`) disparados via Resend na criação do pedido, aprovação de pagamento (físicos) e despacho/rastreio.
- `[x]` **Design 100% Quiet Luxury & Acessibilidade:** remoção total dos mascotes 3D em suporte/bot, hero dark luxury sem névoa cinza, contraste WCAG AA (`--text-muted`, `--text-secondary`), `loja/not-found.tsx`, `loja/error.tsx`, `loja/sobre/page.tsx`, imagem OG `1200×630` (`public/brand/og-store.jpg`), limpeza de `/loja/pedido/[code]`, `store.css` sem seletores duplicados, páginas legais (`privacidade`, `termos`, `trocas`) dinâmicas e sem texto de rascunho.
- `[x]` **Painel Admin (`/admin/loja`):** modal unificado Criar/Editar produto em Reais, upload direto de fotos do PC com compressão WebP automática (`/api/admin/store/products/upload` + `/api/store/media/[orgId]/[file]`), gestão de variações (`ProductVariantsDialog` + `/api/admin/store/variants`), moderação de avaliações (`ReviewsModerationPanel` + `/api/admin/store/reviews`), configuração completa de `store_settings` (corrigindo HTTP 400 silencioso), zero `window.alert()` (catraca `alert-nativo = 0`).
- `[x]` **Segurança & Infra Semana 1:** cron automático de expiração PIX (`/api/cron/expire-pix-orders` + trigger `*/30 * * * *` em `cloudflare.config.ts`/`cloudflare/worker.ts`), rate limit persistente no Postgres (`src/lib/security/store-rate-limit.ts` + migration `20261228120000_store_public_rate_limit_rpc.sql`), `Permissions-Policy: payment=(self)` e espelho no Git das 2 migrations aplicadas apenas em produção (`20261219193857` e `20261219194114`).
- `[x]` **Auditoria V2 (Loja + Painel de Controles):** 10 P0 + 31 P1 + P2 resolvidos — cron liberado no proxy (`machine-routes.ts`), HTTP 404 real em produtos inexistentes, rollback atômico no checkout + expiração real no MP + migration `20261228183000_store_confirm_payment_card_retry_and_paid_at.sql` aplicada em produção, rastreio sem `?email=`, escape HTML em e-mails do suporte, RBAC em `/financeiro` e reconciliação ML, reset de senha em `/login`, modo claro do painel corrigido, `classe-btn-inexistente = 0` na catraca, SEO/OG/CSS P2 polidos.
- `[x]` **Auditoria Completa V3 (Maturidade E-commerce End-to-End):**
  - **Migration V3 (`supabase/migrations/20261229120000_store_v3_commerce_completeness.sql`):** **APLICADA em produção** (`customer_document` CPF/CNPJ, `pix_discount_cents`, NF-e, Melhor Envio, atributos fiscais/Shopping em `products`, `pix_discount_percent` + pixels em `store_settings`, cupons com `free_shipping`/`one_per_customer`, e tabelas de retenção/pós-venda).
  - **Operação & Admin (`/admin/loja`):** modal completo de **Detalhe do Pedido (`OrderDetailDialog`)** com itens, variações, SKU, endereço, link WhatsApp, impressão de **Romaneio / Declaração de Conteúdo**, anexo de **NF-e/DANFE**, compra/impressão real de **Etiqueta Melhor Envio v2** (`/api/admin/store/orders/[id]/label`) e **Estorno real via Mercado Pago** (`/api/admin/store/orders/[id]/refund`); **Upload direto de arquivo digital** para o bucket `digital-products` (`/api/admin/store/products/upload-digital`); arquivamento de produto (`DELETE /api/admin/store/products`); painel real de **BI, Funil de Conversão, Alertas de Estoque Baixo e Exportação CSV** (`StoreAnalyticsPanel` + `/api/admin/store/analytics`).
  - **Checkout, Pagamentos, Logística & Alertas:** suporte a **CPF e CNPJ** com validação matemática + observação de entrega, **desconto real no PIX** configurável, `statement_descriptor` dinâmico, webhook fail-closed do Melhor Envio (`/api/webhooks/melhor-envio`), alertas operacionais por e-mail ao lojista (nova venda paga + `refund_due`), cron de ciclo de vida (`/api/cron/store-lifecycle`: lembrete PIX 15 min, carrinho abandonado 2h e convite de avaliação pós-entrega), healthcheck `/api/health` e rate limit persistente em todas as rotas públicas.
  - **Storefront, Marketing & Experiência do Cliente:** feeds **Google Merchant Center XML** (`/api/store/feeds/google-merchant.xml`) e **Meta Catalog CSV** (`/api/store/feeds/meta-catalog.csv`), **MarketingPixels** (GA4, Google Ads, Meta Pixel, TikTok) + **Meta CAPI server-side** estritamente condicionados ao consentimento LGPD, **Portal Meus Pedidos por código OTP de 6 dígitos** em `/loja/rastrear`, **Solicitação de Troca/Devolução (RMA)** e download de DANFE em `/loja/pedido/[code]`, **Perguntas & Respostas (Q&A)**, **"Avise-me quando chegar"**, vídeo e compartilhamento na PDP, estrelas de avaliação no `ProductCard`, navegação exclusiva pela sidebar vertical conforme preferência de layout, `mobile_image_url` + autoplay acessível no `HeroBanner`, **Newsletter** no rodapé e limpeza dos 4 assets obsoletos de mascote em `public/brand/`.
- `[x]` **Auditoria Completa do Painel de Controles (Design, Estrutura, Funcionamento & Segurança):**
  - **Segurança, Tenancy & Migrations (`20261229100000_panel_security_audit_hardening.sql` — APLICADA em produção):** `ensure_workspace()` travado para bootstrap único, `audit_redact()` recursivo em arrays JSONB (`proposals[]`), RLS financeiro (`store.revenue.read`), `store_coupons`, audiência/LGPD (`owner`/`admin`) e 9 tabelas OS-01 de suporte (`support.tickets.read`), triggers de auditoria em `product_reviews` e recursos de suporte; `STORE_ORGANIZATION_ID` fixado no Worker `smkon`; PKCE `recovery`/`invite` corrigido em `/auth/callback`; validação estrita de schema em `PUT /api/admin/store/quotes`; magic bytes + rate limit persistente no upload de fotos; `Cache-Control: private, no-store` em `/api/*` autenticadas; escape HTML no e-mail de ticket; `createServiceClientAs` no disconnect ML e orçamentos; RBAC em `/painel`, `/audiencia`, `/admin/studio` e `GET /api/actions/external`.
  - **Design, Modo Claro & Acessibilidade WCAG AA:** `store.css` escopado sem vazamento de `:root`; `.toast` usando `var(--surface)`; tema sem FOUC via cookie SSR + cleanup no unmount; `--gold-ink: #80611f` e tokens AA no claro; superfícies do Studio e gráficos corrigidos no modo claro; `useModalA11y` compartilhado em todos os modais/drawers + sidebar mobile com `visibility: hidden` quando fechada.
  - **Funcionamento & Estrutura:** sidebar agrupada em 4 seções com `/calendario` e filtro por `role`; `ReelsPreviewPlayer` corrigido; abas/labels/modal do `BannerMockupInspector`, `CreativeInspector`, `PostCarouselStudio` e `studio-client.tsx` corrigidos; `SupportAdminClient` com debounce/AbortController, feedback no drawer, confirmação inline, 11 inputs rotulados, equipe/SLA/CSAT e `role="tabpanel"`; `StoreAdminClient` (auto-slug, fuso `-03:00` de cupom, sem flicker de URL), `CouponsTable` (sem "Ativar" em expirados), `QuotesAdminPanel` (`data-label` mobile + centavos), exportação CSV em `AuditLog` e skeletons `loading.tsx`.
- `[ ]` **Go-Live Externo (Owner):** configurar secrets no Worker `smkon` (Mercado Pago, Melhor Envio, Resend), cadastrar catálogo/dados legais em `/admin/loja` e rodar compra teste PIX. **Ver passo a passo completo em [`docs/GO_LIVE_HANDOFF.md`](GO_LIVE_HANDOFF.md).**

### B) Frentes Futuras Preservadas (Pós Go-Live da Loja)
- **17 Hubs de Integrações:** estrutura inicial já integrada em `main` (`2663991`); evolução detalhada por hub segue pendente de Fase 0 conforme priorização do owner.
- **Content Studio Unificado v2:** pendente de Fase 0 (documentação prévia em `docs/STUDIO_*.md` e `docs/F*_*.md`).
- **Motor Autônomo de Agentes 24/7:** pendente de Fase 0 (documentação prévia em `docs/S14_*.md`, `docs/S24_MISSOES.md`, `docs/S25_CAIXA_APROVACAO.md`).

---

## 3. Decisões Arquiteturais Travadas (NÃO REVERTER)
- **Stack principal:** Next.js `16.5.1` + React `19.3.1` + Supabase (`@supabase/ssr`, `@supabase/supabase-js`) + Cloudflare Workers via `vinext` / `@vinext/cloudflare` (`cf` CLI).
- **Node:** `>=22.18 <23`, projeto ESM (`"type": "module"`).
- **Regras Next.js:** Manter o bloco `<!-- BEGIN:nextjs-agent-rules -->` em `AGENTS.md`.
- **Segurança:** zero segredos no Git, webhooks fail-closed, escrita de status de pedidos somente via RPC `store_admin_update_order` / `store_confirm_payment`, migrations remotas somente com autorização explícita do owner.
- **Catraca de qualidade:** `tests/unit/admin-inventory-ratchet.test.ts` agora trava **todas as 10 catracas em `0`** (incluindo `alert-nativo <= 0` e `classe-btn-inexistente <= 0`).

---

## 4. Baseline Técnica Validada (30/12/2026)
- `npm run typecheck` (`next typegen && tsc --noEmit`): **0 erros**
- `npm run test:unit` (`node --test "tests/unit/**/*.test.ts"`): **1.031 / 1.031 passando**
- `npx eslint` nos arquivos modificados/criados: **0 erros**
- `npm run build:vinext` + `npm run check:worker`: **523 arquivos, 1,17 MB gzip** (limite 3,00 MB)

---

## 5. Próximo Passo Exato de Retomada
1. Abrir [`docs/GO_LIVE_HANDOFF.md`](GO_LIVE_HANDOFF.md) e executar os Passos 1 a 6 com o owner para ativar **Mercado Pago + Melhor Envio + Resend** em produção e fazer a primeira compra teste PIX.
2. Só após a loja estar vendendo em produção, escolher qual das 3 frentes futuras retomar (Content Studio v2, Agentes 24/7 ou aprofundamento dos 17 Hubs).
