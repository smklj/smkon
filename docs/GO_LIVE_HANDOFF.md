# GO_LIVE_HANDOFF.md — Checklist Completo para Retomada e Go-Live da Loja SMKON

> **Última atualização:** 30/12/2026 · **Branch:** `main` · **URL atual:** `https://smkon.smkonlj.workers.dev` (Version ID `eeb70d8a-b830-4cb5-bf61-f8408ddd3a89`)
> **Qualidade validada antes deste push:** `npm run typecheck` (0 erros) · `npm run test:unit` (1.031/1.031 passando; todas as 10 catracas do painel em `0`) · `npm run lint` (0 erros) · `npm run build:vinext` + `npm run check:worker` (523 arquivos, 1,17 MB gzip / limite 3,00 MB).
> **Regra para a próxima IA:** Leia este arquivo inteiro + `docs/CONTINUITY_STATE.md` + `AGENTS.md` antes de qualquer ação. **Nunca** reescreva o que já está marcado como concluído abaixo sem evidência real de bug.

---

## 1. O que JÁ ESTÁ PRONTO no Código (Auditoria P0 + Design + Semana 1 100% Concluídos)

### 1.1 Correções Críticas (P0) & Pagamentos / Frete
- **Cupom no Mercado Pago Checkout Pro (Cartão/Boleto):** `buildMercadoPagoPreferenceItems` em `src/lib/integrations/mercado-pago/client.ts` distribui descontos proporcionalmente entre os itens com soma exata em centavos e zero itens negativos; `src/app/api/store/checkout/route.ts` repassa `discountAmountCents` e respeita `settings.is_store_active` (`503 store_paused` quando pausada).
- **Melhor Envio:** `src/lib/integrations/melhor-envio/client.ts` e `src/lib/integrations/connection-test.ts` respeitam `MELHOR_ENVIO_SANDBOX="true"` (padrão produção) e `MELHOR_ENVIO_USER_AGENT`.
- **Imagens externas no `<Image>`:** `next.config.ts` configurado com `images: { unoptimized: true }`.
- **Orçamentos (`/loja/orcamentos`):** `src/lib/store/quote-repository.ts` faz `upsert` garantindo linha em `store_settings` e assina tokens com `STORE_TOKEN_ENCRYPTION_KEY`/`SUPABASE_SECRET_KEY`; `src/lib/store/repository.ts` preserva `social_links.__quote_engine_v2` ao salvar configurações.
- **E-mails transacionais (Resend):** `src/lib/store/order-emails.ts` dispara e-mails em HTML Quiet Luxury + texto na criação do pedido (`checkout/route.ts`), na aprovação de pagamento de itens físicos (`webhooks/mercadopago/route.ts`) e no despacho/rastreio (`admin/store/orders/route.ts`).

### 1.2 Estética Quiet Architectural Luxury, SEO, Conformidade e Acessibilidade
- **Zero mascotes 3D:** removidos de `StoreSupportBot.tsx` e `src/app/loja/suporte/page.tsx` (substituídos por monograma dourado fosco e classes CSS padronizadas).
- **Páginas de estado e institucionais:** `src/app/loja/not-found.tsx`, `src/app/loja/error.tsx` e `src/app/loja/sobre/page.tsx` criados no tema claro da loja.
- **Hero, contraste WCAG AA e consistência:** hero dark luxury sem névoa cinza (`store.css`), `--text-muted` / `--text-secondary` com contraste AA, fim do logo duplicado no desktop quando a sidebar expande, `announcement_bar` e banner de loja pausada em `StoreShell.tsx`, links sociais dinâmicos em `StoreFooter.tsx`, página de pedido (`/loja/pedido/[code]`) sem cores hardcoded/fonte inexistente, `?tipo=afiliado` unificado, 3 seletores duplicados removidos em `store.css`.
- **LGPD & CDC (Decreto 7.962/2013):** texto de rascunho ("13 meses é apenas uma proposta...") removido de `privacidade/page.tsx` e `CookieConsent.tsx`; `privacidade`, `termos` e `trocas` leem dados legais reais da empresa via `getStoreSettings()` e padronizam "Achados da Shopee (link de afiliado)".
- **Open Graph & Sitemap:** imagem oficial `1200×630` em `public/brand/og-store.jpg` configurada em `src/lib/store/seo-metadata.ts`; `/loja/sobre` e `/loja/suporte` incluídos em `STATIC_SITEMAP_PATHS` (`src/lib/store/seo.ts`).

### 1.3 Painel Admin da Loja (`/admin/loja`) — Operação Completa
- **Produtos (Criar + Editar):** modal unificado com preços em Reais (`149,90`), dimensões/peso para Melhor Envio, campos digitais (`digital_delivery_type`, `digital_asset_path` validado com prefixo `${organizationId}/`, `digital_external_url`, `digital_instructions`, `digital_benefits`), revalidação via `revalidateStorefront({ slugs, includeSitemap: true })` e zero `window.alert()` (catraca `alert-nativo = 0`).
- **Upload direto de fotos do PC (auto WebP):** `src/lib/admin/image-compress.ts` redimensiona até 1200 px em WebP no navegador, envia para `POST /api/admin/store/products/upload` (bucket `content-media`, subpasta `<org>/store-products/`) e serve publicamente com cache imutável via `GET /api/store/media/[orgId]/[file]` sem expor arquivos privados do Studio.
- **Gestão de Variações (`product_variants`):** `src/components/admin/store/ProductVariantsDialog.tsx` + `/api/admin/store/variants` (até 3 eixos, criação/edição de estoque e preço por variação, sincronização automática do estoque pai via trigger).
- **Moderação de Avaliações (`product_reviews`):** `src/components/admin/store/ReviewsModerationPanel.tsx` + `/api/admin/store/reviews` (sub-aba "Avaliações" dentro de Produtos, filtros pendentes/aprovadas/rejeitadas, aprovação/rejeição via RLS).
- **Configurações completas (`store_settings`):** corrigido bug que enviava campos extras (`id`/`payment_terms`) rejeitados com HTTP 400; expõe todos os campos legais, frete grátis, parcelamento sem juros, barra de anúncio, pausa da loja, redes sociais, categorias e hero banners.

### 1.4 Cron Automático PIX, Rate Limit Persistente e Migrations no Git
- **Expiração automática de pedidos PIX:** `GET/POST /api/cron/expire-pix-orders` (protegido por `Authorization: Bearer <CRON_SECRET>`) consulta status real no Mercado Pago antes de cancelar e chama `store_confirm_payment(..., 'cancelled')` para devolver o estoque atomicamente após 45 min (`PIX_ORDER_EXPIRY_MINUTES`). Agendado em `cloudflare.config.ts` (`*/30 * * * *`) e roteado por `cloudflare/worker.ts`.
- **Rate limit persistente no Postgres:** `src/lib/security/store-rate-limit.ts` aplicado em `/api/store/checkout`, `/api/store/orders/[code]/verify` e `/api/store/support/tickets` (tenta RPC atômica `rate_limit_consume_store`, faz fallback para a tabela `rate_limit_buckets` existente e, se offline, para memória).
- **Headers:** `Permissions-Policy` ajustado para `payment=(self)` em `src/lib/http/security-headers.ts`.
- **Migrations no Git:** espelhadas `20261219193857_restore_audit_server_actor_and_support_grants.sql` e `20261219194114_harmonize_store_confirm_payment_and_order_audit.sql`, e criadas `20261228120000_store_public_rate_limit_rpc.sql` e `20261228183000_store_confirm_payment_card_retry_and_paid_at.sql`.

### 1.5 Auditoria Completa V2 — Loja & Painel de Controles (10 P0 + 31 P1 + P2 Concluídos)
- **Cron & 404 real:** `/api/cron/expire-pix-orders` incluído em `MACHINE_API_PATHS` (`src/lib/supabase/machine-routes.ts`), deixando o cron da Cloudflare passar pelo proxy; removido `<Suspense>` de topo em `src/app/loja/layout.tsx` + `StoreShell.tsx` e removido `produtos/[slug]/loading.tsx` para HTTP 404 real em slugs inexistentes.
- **Checkout, MP & Cron blindados:** `checkout/route.ts` exige produto `active`, organização única, bloqueia afiliado, limita digital a qty 1, valida alteração de frete (`409 shipping_quote_changed`), valor mínimo (`>= R\$ 1,00`), e faz rollback atômico do estoque quando a API do Mercado Pago falha; `createPixPayment` envia `date_of_expiration` e o cron cancela o PIX pendente no MP antes de cancelar localmente, reconcilia pagos e também expira cartão/Checkout Pro (24h) e boleto (5d); `webhooks/mercadopago/route.ts` extrai `fee_cents` real, mapeia `ticket` → `boleto` e dispara e-mail duplo em carrinho misto; `store_confirm_payment` grava `paid_at` e preserva `pending_payment` em cartão recusado no Checkout Pro para permitir retentativa sem `refund_due`.
- **Rastreio, Poller, Frete & Segurança da Loja:** `/loja/rastrear` migrou para `POST /verify` (sem `?email=` na URL), `GET /api/store/orders/[code]` uniforme `401` e cota separada para `?mode=status`, `OrderStatusPoller` em `10s`, `variantId` propagado nas 3 cotações de frete, catálogo público filtrando `.eq("status", "active")`, `JsonLd` com nonce CSP em `/loja/sobre`, segredo efêmero em `quote-repository.ts`, rate limit em `GET /api/store/quotes`, hidratação limpa em `/loja/orcamentos` e impressão sem `<style>` bloqueado por CSP.
- **Painel de Controles (P0 + P1):** escape de HTML nos e-mails de resposta do suporte (`tickets/[id]/route.ts`), redirecionamento pós-convite para `/painel?convite=aceito`, `QuotesAdminPanel` e `ExternalActionsPanel` padronizados (catraca `classe-btn-inexistente = 0`), contraste corrigido no modo claro em `01-tokens-base.css`..`15-studio-workspace.css`, RBAC `store.revenue.read` em `/financeiro` e `/api/integrations/mercado-livre/reconciliation`, `integrations.manage` no diagnóstico de `/painel`, destaque exclusivo da sidebar + tecla `Escape` + link `/conta/senha`, recuperação de senha em `/login`, botão "Desconectar" no card Mercado Livre, Central de Integrações (`center.ts`) atualizada com Resend e Analytics próprios, e `SupportAdminClient` com abas acessíveis, feedback real e resumo de filas/equipe/SLA.
- **Polimento P2 da Loja:** `src/app/loja/suporte/layout.tsx` com título/canonical/OG, `storeOpenGraph` preservando `og-store.jpg` padrão, `/loja/preview-pdv` sem sufixo duplicado, `score` interno omitido em `/api/store/products`, página de download digital em tema claro Quiet Luxury, `QuickViewModal` com preço de variação e sem stepper em digitais, `WishlistDrawer` bloqueando esgotados/demo, e CSS limpo (`.store-legal-crumb`, `.consent-btn`, sem classes mortas/duplicadas).

### 1.6 Auditoria Completa V3 (Maturidade E-commerce End-to-End) & Hardening do Painel
- **Migrations em Produção (`hpplboyysmfcjsnjrdmw`):** aplicadas `20261229100000_panel_security_audit_hardening.sql` (RLS/RBAC financeiro, cupons, audiência, suporte OS-01 e `audit_redact`) e `20261229120000_store_v3_commerce_completeness.sql` (CPF/CNPJ, desconto PIX, NF-e, etiqueta Melhor Envio, feeds Shopping/Meta, pixels + CAPI, RMA, OTP, Q&A, newsletter, carrinho abandonado e avise-me).
- **Operação Admin (`/admin/loja`):** `OrderDetailDialog` (romaneio/declaração de conteúdo imprimível, NF-e/DANFE, compra/impressão de etiqueta Melhor Envio v2 e estorno real Mercado Pago), upload direto de arquivo digital para o bucket `digital-products`, arquivamento de produtos, moderação de Q&A e painel `StoreAnalyticsPanel` (funil, mix de pagamento, estoque baixo e exportação CSV).
- **Storefront, Logística, Marketing & Retenção:** CPF/CNPJ + observação no checkout, desconto real no PIX configurável, webhook Melhor Envio (`/api/webhooks/melhor-envio`, com `MELHOR_ENVIO_WEBHOOK_SECRET`), cron de ciclo de vida (`/api/cron/store-lifecycle`), healthcheck (`/api/health`), feeds `/api/store/feeds/google-merchant.xml` e `/api/store/feeds/meta-catalog.csv`, pixels LGPD-safe + Meta CAPI server-side, portal **Meus Pedidos por código OTP** em `/loja/rastrear`, solicitação de devolução/troca (RMA) + DANFE em `/loja/pedido/[code]`, Q&A e "Avise-me" na PDP e newsletter no rodapé.

---

## 2. O que FALTA FAZER para Vender em Produção (Passo a Passo Exato)

> **Estado verificado do Supabase Produção (`hpplboyysmfcjsnjrdmw`) e Worker `smkon` em 28/12/2026:**
> - `/api/store/checkout` retorna `{"payment":{"ready":false},"shipping":{"live":false},"email":{"ready":false}}` até os secrets abaixo serem salvos.
> - Banco produção está com `0` produtos, `0` `store_settings`, `0` artigos de KB e sem o bucket `digital-products`.

### Passo 1 — Configurar os Secrets no Cloudflare Worker `smkon`
No terminal autenticado na Cloudflare (ou via Dashboard Cloudflare → Workers & Pages → `smkon` → Settings → Variables and Secrets):

```powershell
# 1. Mercado Pago (Produção — obrigatório para vender)
npx cf secret put MERCADO_PAGO_ACCESS_TOKEN
npx cf secret put MERCADO_PAGO_PUBLIC_KEY
npx cf secret put MERCADO_PAGO_WEBHOOK_SECRET

# 2. Melhor Envio (Produção — obrigatório para produtos físicos)
npx cf secret put MELHOR_ENVIO_TOKEN
npx cf secret put MELHOR_ENVIO_SANDBOX          # valor: false
npx cf secret put MELHOR_ENVIO_USER_AGENT       # ex.: SMKON Loja Oficial (suporte@seudominio.com.br)
npx cf secret put MELHOR_ENVIO_WEBHOOK_SECRET   # opcional/recomendado para /api/webhooks/melhor-envio

# 3. Resend (E-mails de pedido, pagamento, rastreio, OTP e entrega digital)
npx cf secret put RESEND_API_KEY
npx cf secret put STORE_EMAIL_FROM              # ex.: SMKON Loja <pedidos@seudominio.com.br>

# 4. Ambiente de produção e Meta CAPI (opcional)
npx cf secret put SMKON_ENV                     # valor: production
npx cf secret put META_CAPI_ACCESS_TOKEN        # opcional: server-side Conversions API quando meta_pixel_id estiver ativo
```
*(Se usar Wrangler em vez de `cf`, o comando equivalente é `npx wrangler secret put <NOME> --name smkon`.)*

### Passo 2 — Configurar Webhook no Painel do Mercado Pago
1. Acesse **Mercado Pago Developers → Suas integrações → Webhooks → Modo Produção**.
2. URL de produção: `https://smkon.smkonlj.workers.dev/api/webhooks/mercadopago` *(ou `https://<seu-dominio>/api/webhooks/mercadopago` após apontar domínio próprio)*.
3. Evento: **Pagamentos (`payment`)**.
4. Copie a **Assinatura Secreta** gerada e salve em `MERCADO_PAGO_WEBHOOK_SECRET` no Passo 1.

### Passo 3 — Supabase Produção (`hpplboyysmfcjsnjrdmw`) — QUASE TUDO JÁ APLICADO
- `[x]` **`20261212160000_store_digital_products_bucket.sql`** — **APLICADA em produção** (bucket privado `digital-products` ativo).
- `[x]` **`20261228120000_store_public_rate_limit_rpc.sql`** — **APLICADA em produção** (RPC atômica `rate_limit_consume_store` ativa).
- `[x]` **`20261228183000_store_confirm_payment_card_retry_and_paid_at.sql`** — **APLICADA em produção** (`paid_at` automático e retentativa de cartão no Checkout Pro sem `refund_due`).
- `[x]` **`20261229100000_panel_security_audit_hardening.sql`** — **APLICADA em produção** (hardening RLS/RBAC do painel, `ensure_workspace` e `audit_redact`).
- `[x]` **`20261229120000_store_v3_commerce_completeness.sql`** — **APLICADA em produção** (schema completo V3, tabelas de retenção/RMA/OTP/Q&A e RPC unificada `store_create_order`).
- `[x]` **Base de Conhecimento (`/loja/suporte`)** — **6 artigos públicos publicados em produção** (`pagamentos`, `entregas`, `produtos-digitais`, `trocas`, `pedidos`, `atendimento`).
- `[ ]` **Supabase Dashboard → Authentication → Settings:** ativar **Leaked Password Protection** (1 clique).
- `[ ]` *(Opcional — somente para o Content Studio)* `supabase/migrations/20261206120000_studio_projects.sql`.

### Passo 4 — Domínio Próprio (Fortemente Recomendado antes de divulgar)
1. Adicionar o domínio definitivo na Cloudflare e vincular como Custom Domain do Worker `smkon`.
2. Atualizar `NEXT_PUBLIC_SITE_URL` em:
   - Secrets/vars do Worker `smkon`;
   - `.github/workflows/cloudflare-deploy.yml` (linha 54, atualmente `https://smkon.smkonlj.workers.dev`).
3. Adicionar `https://<seu-dominio>/auth/callback` nas **Redirect URLs** do Supabase Auth (`hpplboyysmfcjsnjrdmw`).
4. Submeter `https://<seu-dominio>/sitemap.xml` no Google Search Console.

### Passo 5 — Cadastrar Dados Reais no Painel (`/admin/loja` e `/admin/suporte`)
1. Abrir `/admin/loja` → aba **Aparência e integrações**:
   - Preencher Razão Social, CNPJ/CPF, Endereço físico, **CEP real do seu CD (8 dígitos)**, E-mail de suporte, WhatsApp (DDI+DDD+número), Horário de atendimento, redes sociais reais, frete grátis mínimo (se houver) e **parcelas sem juros** (idêntico ao configurado na sua conta do Mercado Pago).
   - Salvar e conferir na seção de status que Mercado Pago, Melhor Envio e Resend aparecem prontos.
2. Abrir `/admin/loja` → aba **Produtos**:
   - Cadastrar os produtos reais (usando o novo botão **"Enviar fotos do PC (auto WebP)"**).
   - **Atenção:** os arquivos locais não rastreados `public/products/pdv-smkon-win10-11.png` (2,35 MB) e `public/products/pdv-smkon-win7-8.png` (889 KB) têm texto distorcido de IA e **não foram commitados** — substitua por capturas reais do PDV.
   - Para produtos físicos, preencher peso (g) e dimensões (altura, largura, comprimento em cm) reais da embalagem para a cotação do Melhor Envio.
   - Para produtos digitais, preencher link externo `https://` ou subir o arquivo no bucket `digital-products` em `<organization_id>/<arquivo>` e preencher as instruções.
3. Abrir `/admin/suporte` e publicar **5–8 artigos na Base de Conhecimento** (prazos de envio, PIX/cartão/boleto, acesso a produto digital, trocas em 7 dias, garantia, achados da Shopee).

### Passo 6 — Smoke Test Real End-to-End (Antes de abrir anúncios)
1. Abrir `https://smkon.smkonlj.workers.dev/api/store/checkout` e confirmar `{"payment":{"ready":true},"shipping":{"live":true},"email":{"ready":true}}`.
2. Fazer uma compra real de teste via **PIX** (ex.: produto teste de R\$ 1–5 ou cupom) e pagar no banco:
   - Confirmar que o webhook muda o pedido para **Pago** automaticamente;
   - Confirmar chegada dos e-mails (pedido criado + pagamento aprovado / entrega digital);
   - Confirmar baixa de estoque e registro em `/admin/loja` → Pedidos e `/painel`.
3. Testar 1 cotação de frete real na PDP/Carrinho com CEP real para confirmar retorno das transportadoras do Melhor Envio.

---

## 3. Pendências Opcionais de Engenharia (Não travam vendas)
- **Modularizar `src/app/loja/store.css`** (~8.500 linhas; os 3 seletores duplicados já foram limpos, restando apenas divisão futura em arquivos menores se desejado).
- **Cache CDN de borda na vitrine:** `src/app/layout.tsx` usa `await connection()` para CSP nonce dinâmico, gerando `Cache-Control: no-store`. Para tráfego alto futuro, avaliar estratégia de cache seletivo.
- **Frentes futuras do projeto (ver `docs/CONTINUITY_STATE.md`):** Content Studio v2, Motor Autônomo de Agentes 24/7 e evolução dos 17 Hubs de Integrações.
