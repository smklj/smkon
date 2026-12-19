# MANUAL_CREDENTIALS_GUIDE.md — Guia de Ativação das Credenciais Manuais

> Checklist objetivo do que depende **apenas de ação manual do proprietário** para colocar os hubs no verde.
> **Nunca** commite valores reais de chaves ou tokens neste repositório.

## 1. Chaves Mestras de Criptografia (Obrigatório)
- `INTEGRATION_TOKEN_ENCRYPTION_KEY` (base64 de 32 bytes — AES-256-GCM)
- `MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY` (base64 de 32 bytes — AES-256-GCM)

## 2. Redes Sociais
| Plataforma | Variáveis de Ambiente | App Review Externo? |
|---|---|---|
| Instagram / Facebook | `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `META_WEBHOOK_VERIFY_TOKEN` | Sim (Meta App Review) |
| Threads | `THREADS_APP_ID`, `THREADS_APP_SECRET`, `THREADS_REDIRECT_URI` | Sim (Meta App Review) |
| TikTok (Social) | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | Sim (TikTok Audit para Direct Post) |
| YouTube | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Sim (OAuth Google) |
| Pinterest | `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET`, `PINTEREST_REDIRECT_URI` | Sim (Standard Access) |
| LinkedIn | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI` | Sim (Partner Program) |
| X / Twitter | `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REDIRECT_URI` | Não (tier pago para escrita) |

## 3. Marketplaces, E-commerce & Afiliados
| Plataforma | Variáveis de Ambiente | App Review Externo? |
|---|---|---|
| Mercado Livre | `MERCADO_LIVRE_CLIENT_ID`, `MERCADO_LIVRE_CLIENT_SECRET`, `MERCADO_LIVRE_REDIRECT_URI`, `MERCADO_LIVRE_TOKEN_ENCRYPTION_KEY` | Não |
| Shopify | `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_REDIRECT_URI`, `SHOPIFY_WEBHOOK_SECRET`, `SHOPIFY_SHOP_DOMAIN` | Não |
| TikTok Shop (Seller) | `TIKTOK_SHOP_APP_KEY`, `TIKTOK_SHOP_APP_SECRET`, `TIKTOK_SHOP_REDIRECT_URI`, `TIKTOK_SHOP_WEBHOOK_SECRET` | Sim (Partner Center) |
| TikTok Shop (Affiliate) | `TIKTOK_SHOP_AFFILIATE_APP_KEY`, `TIKTOK_SHOP_AFFILIATE_APP_SECRET`, `TIKTOK_SHOP_AFFILIATE_REDIRECT_URI` | Sim (Partner Center) |
| Amazon Associados | `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY`, `AMAZON_PARTNER_TAG` | Sim (vendas qualificáveis) |
| Cakto / Káto | Confirmar se será adicionado como novo adapter ou se o uso é via `Kiwify`/`Hotmart` já existentes | Não |

## 4. Pagamentos & Tráfego Pago
| Plataforma | Variáveis de Ambiente | App Review Externo? |
|---|---|---|
| Stripe | `STRIPE_SECRET_KEY` (`sk_test_` / `sk_live_`), `STRIPE_WEBHOOK_SECRET` | Não |
| Meta Ads | `META_ADS_APP_ID`, `META_ADS_APP_SECRET`, `META_ADS_REDIRECT_URI` | Sim (Meta App Review) |
| Google Ads | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN` | Sim (Developer Token) |
