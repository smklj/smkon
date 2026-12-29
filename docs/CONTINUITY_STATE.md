# CONTINUITY_STATE.md — Estado de Continuidade da Sessão

> **Fonte ativa de memória persistente** para retomada em outro computador ou outra IA sem perda de contexto.
> **Para colocar a loja no ar hoje, leia também:** [`docs/GO_LIVE_HANDOFF.md`](GO_LIVE_HANDOFF.md).

## 1. Metadados da Sessão
- **Data/Hora:** 29/12/2026
- **Branch Git Atual:** `main`
- **Resumo do Objetivo Geral:**
  1. Concluir 100% da **Auditoria V1** e da **Auditoria V2 (Loja + Painel de Controles)** — **CONCLUÍDO em código e aplicado em produção (Supabase + Cloudflare)**;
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

## 4. Baseline Técnica Validada (29/12/2026)
- `npm run typecheck` (`next typegen && tsc --noEmit`): **0 erros**
- `npm run test:unit` (`node --test "tests/unit/**/*.test.ts"`): **1.018 / 1.018 passando**
- `npx eslint` nos arquivos modificados/criados: **0 erros, 0 avisos**
- `npm run build:vinext` + `npm run check:worker`: **494 arquivos, 1,12 MB gzip** (limite 3,00 MB)

---

## 5. Próximo Passo Exato de Retomada
1. Abrir [`docs/GO_LIVE_HANDOFF.md`](GO_LIVE_HANDOFF.md) e executar os Passos 1 a 6 com o owner para ativar **Mercado Pago + Melhor Envio + Resend** em produção e fazer a primeira compra teste PIX.
2. Só após a loja estar vendendo em produção, escolher qual das 3 frentes futuras retomar (Content Studio v2, Agentes 24/7 ou aprofundamento dos 17 Hubs).
