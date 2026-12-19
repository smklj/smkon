# INTEGRATIONS_AUDIT.md — Auditoria Mecânica e Matriz da Verdade (Fase 0)

> Gerado por inspeção real de `src/lib/integrations/registry.ts`, `src/lib/integrations/center.ts`, `src/lib/integrations/shared/token-envelope.ts` e `src/app/api/**`.
> **Data:** 2026-12-19 | **Branch:** `integration/audit-onto-main`

## 1. Infraestrutura Já Existente no Repositório
- **Criptografia em repouso:** `src/lib/integrations/shared/token-envelope.ts` já implementa **AES-256-GCM** com IV de 12 bytes, auth tag de 16 bytes, `kid` (suporte a rotação de chave) e AAD vinculado a `organizationId:provider:externalAccountId`.
- **Catálogo de Conectores:** `src/lib/integrations/registry.ts` define `SOCIAL_NETWORKS` (8 redes) e `REVENUE_PROVIDERS` (9 provedores).
- **Central de Integrações & Diagnóstico:** `src/lib/integrations/center.ts` + `src/app/(app)/admin/integracoes/page.tsx` + `src/app/(app)/admin/page.tsx` (`ReadinessPanel`, `ConnectionsPanel`, `IntegrationHubPanel`, `ExternalActionsPanel`).
- **Provedores ativos/implementados além dos 17 do escopo:**
  - `mercado_pago` (`/api/webhooks/mercadopago`) — Pix/cartão, checkout atômico, fail-closed.
  - `melhor_envio` — cotação de frete server-side.
  - `hotmart` (`/api/webhooks/hotmart`) — vendas/comissões por webhook.
  - `kiwify` (`/api/webhooks/kiwify`) — receptor de webhook (desligado via `KIWIFY_WEBHOOK_ENABLED` até homologação).
  - `metricool` (`/api/admin/integrations/metricool`, `/api/integrations/metricool/sync`) — proxy de publicação/métricas para 7 redes.

## 2. Achado Crítico sobre "Cakto / Káto"
A varredura em `src/lib/integrations/` e `src/app/api/webhooks/` confirmou que **não existe implementação nem registro de `cakto` nem de `kato` no repositório**. Os provedores de infoproduto/checkout existentes são **`hotmart`** e **`kiwify`**.
- **Ação objetiva:** Confirmar com o proprietário se o provedor desejado para o slot #11 é **Cakto** (API/webhook de checkout) antes de criar o adapter.

---

## 3. Matriz Completa das 17 Integrações

| # | Integração | Slug | Estado Atual no Código | Auth / Assinatura | Webhooks | Lacunas de Código | Credenciais Manuais Necessárias | Exige App Review Externo? |
|---|---|---|---|---|---|---|---|---|
| 1 | Instagram | `instagram` | Parcial via `metricool` (`registry.ts`) | Metricool token; falta OAuth Meta nativo | Não implementado | Adapter nativo Graph API (publicação, carrossel, Reels, insights) | `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` | Sim (Meta App Review) |
| 2 | Facebook | `facebook` | Parcial via `metricool` (`registry.ts`) | Metricool token; falta OAuth Meta nativo | Não implementado | Adapter nativo Pages Graph API | `META_APP_ID`, `META_APP_SECRET` | Sim (Meta App Review) |
| 3 | TikTok (Social) | `tiktok` | Parcial via `metricool` (`registry.ts`) | Metricool token; falta OAuth2 TikTok nativo | Não implementado | Adapter nativo Content Posting API (Direct Post + Creator Inbox Draft) | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | Sim (TikTok Audit para Direct Post) |
| 4 | YouTube | `youtube` | Parcial via `metricool` (`registry.ts`) | Falta Google OAuth2 nativo | Não implementado | Adapter nativo YouTube Data API v3 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sim (verificação OAuth Google) |
| 5 | Pinterest | `pinterest` | Parcial via `metricool` (`registry.ts`) | Falta OAuth2 Pinterest v5 | Não implementado | Adapter nativo Pinterest API v5 | `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` | Sim (acesso Standard) |
| 6 | LinkedIn | `linkedin` | Parcial via `metricool` (`registry.ts`) | Falta OAuth2 LinkedIn | Não implementado | Adapter nativo Community Management API | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | Sim (Partner Program) |
| 7 | X / Twitter | `x` | Apenas catalogado (`registry.ts`, `via: ["native"]`) | Falta OAuth 2.0 PKCE | Não implementado | Adapter nativo API v2 | `X_CLIENT_ID`, `X_CLIENT_SECRET` | Não (tier pago para escrita) |
| 8 | Threads | `threads` | Parcial via `metricool` (`registry.ts`) | Falta OAuth Meta Threads | Não implementado | Adapter nativo Threads API | `THREADS_APP_ID`, `THREADS_APP_SECRET` | Sim (Meta App Review) |
| 9 | Mercado Livre | `mercado_livre` | **Implementado** (`src/lib/integrations/mercado-livre/`, rotas `/api/integrations/mercado-livre/*`) | OAuth2 + refresh + AES-256-GCM | Não há `/api/webhooks/mercado-livre` | Adicionar receptor de notificações/webhooks e testes de contrato | `MERCADO_LIVRE_CLIENT_ID`, `MERCADO_LIVRE_CLIENT_SECRET`, `MERCADO_LIVRE_REDIRECT_URI`, `MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY` | Não |
| 10 | Shopify | `shopify` | Apenas catalogado (`phase: "planned"`) | Falta OAuth2 + HMAC | Não implementado | Adapter Admin API + webhook HMAC | `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET` | Não (app custom/público) |
| 11 | Cakto / Káto | *a confirmar* | **Ausente no código** | A confirmar (API Key + webhook secret) | Não implementado | Confirmar provedor real (`cakto` vs `kiwify`/`hotmart`) e criar adapter | `CAKTO_API_KEY`, `CAKTO_WEBHOOK_SECRET` (se confirmado) | Não |
| 12 | TikTok Shop (Seller) | `tiktok_shop_seller` | Apenas catalogado (`phase: "planned"`) | Falta OAuth + HMAC-SHA256 (`app_key`/`timestamp`/`sign`) | Não implementado | Adapter Seller API separado do Social/Affiliate | `TIKTOK_SHOP_APP_KEY`, `TIKTOK_SHOP_APP_SECRET` | Sim (Partner Center) |
| 13 | TikTok Shop (Affiliate) | `tiktok_shop_affiliate` | Apenas catalogado (`phase: "planned"`) | Falta OAuth Creator/Affiliate | Não implementado | Adapter Affiliate separado do Social/Seller | `TIKTOK_SHOP_AFFILIATE_APP_KEY`, `TIKTOK_SHOP_AFFILIATE_APP_SECRET` | Sim (Partner Center) |
| 14 | Amazon Associados | `amazon_associates` | Apenas catalogado (`phase: "planned"`) | Falta AWS SigV4 (PA-API 5.0 / Creators API) | N/A | Adapter SigV4 + cache/rate-limit | `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY`, `AMAZON_PARTNER_TAG` | Sim (vendas qualificáveis) |
| 15 | Stripe | `stripe` | `not_implemented` em `center.ts` | Falta `STRIPE_SECRET_KEY` + `Stripe-Signature` | Não implementado | Adapter Checkout/PaymentIntents + `/api/webhooks/stripe` com idempotência | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Não |
| 16 | Meta Ads | `meta_ads` | Apenas catalogado (`phase: "planned"`) | Falta OAuth Meta Marketing API | N/A | Adapter Ad Account / campanhas / insights | `META_ADS_APP_ID`, `META_ADS_APP_SECRET` | Sim (Meta App Review) |
| 17 | Google Ads | `google_ads` | Apenas catalogado (`phase: "planned"`) | Falta Google OAuth2 + Developer Token | N/A | Adapter leitura campanhas/métricas + MCC | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN` | Sim (Developer Token) |

## 4. Próximo Passo Recomendado
1. Confirmar com o usuário:
   - Se o slot #11 é **Cakto** (novo adapter) ou se refere a **Kiwify/Hotmart** já existentes.
   - Qual frente executar em seguida: **Fase 1 dos Hubs (`integrations/core/`)**, **Fase 0 do Content Studio v2**, ou **Fase 0 dos Agentes 24/7**.
