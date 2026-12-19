# AUDIT_TRACKER — SMKON (E-commerce + Painel de Controle + OS-01 Central de Atendimento)

**Repositório:** `https://github.com/smklj/smkon` (`c:\Users\Loja Strong\Desktop\smkonlj`)  
**Stack auditada:** Next.js `16.5.0`, React `19.3.1`, TypeScript `5.9.3`, `vinext` `1.4.7`, `@vinext/cloudflare` `^1.5.0`, Cloudflare Workers (`worker: "smkon"`), Supabase (`@supabase/supabase-js` `2.120.0`, `@supabase/ssr` `0.12.7`), PostgreSQL 17 + RLS  
**Commit base auditado:** `21715d4` (branch `main`, 17 commits à frente de `origin/main`)  
**Fase atual:** `FASE 3 CONCLUÍDA — GATE FINAL DE PRODUÇÃO APROVADO`

---

## 1. Baseline Mecânico Real (Pré-Edição)

| Verificação | Comando executado | Exit Code | Resultado real |
|---|---|---|---|
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | **`2` (FALHOU)** | 4 erros `TS2305` em `.next/types/validator.ts:5` (`Module '"./routes.js"' has no exported member 'AppRoutes' \| 'LayoutRoutes' \| 'ParamMap' \| 'AppRouteHandlerRoutes'`) por artefatos `.next/types/` obsoletos após upgrade `next@16.5.0` sem `next typegen`. |
| Lint | `npm run lint` (`eslint .`) | **`0` (OK)** | Sem erros reportados (porém há 34 diretivas `eslint-disable` no código, sendo 11 para mascarar `as any` em rotas da loja/webhooks). |
| Testes unitários | `npm run test:unit` (`node --test "tests/unit/**/*.test.ts"`) | **`0` (OK)** | `812` testes executados, `812` aprovados, `0` falhas (`34.2s`). Inclui catraca `tests/unit/admin-inventory-ratchet.test.ts`. |
| Build Cloudflare/Vinext | `npm run build:vinext` (`vite build`) | **`0` (OK)** | Ambientes RSC (758 módulos), SSR (449 módulos) e Client compilados com sucesso. |
| Orçamento do Worker | `npm run check:worker` | **`0` (OK)** | `Worker: 401 arquivos, 0.94 MB gzip (orçamento 3.00 MB). Guarda do bundle do Worker: OK.` |
| Estado Git pré-existente | `git status --short` | **`0`** | `M package-lock.json` (10 inserções / 75 deleções pré-existentes), `?? supabase/.temp/`. Nenhum arquivo de código foi alterado na Fase 0/1. |

### Varredura Mecânica de Padrões e Anti-Padrões (`src/`)

| Indicador | Contagem | Localização principal / Diagnóstico |
|---|---:|---|
| `@ts-ignore` / `@ts-expect-error` | `0` | Limpo. |
| `as any` | `12` | `src/app/api/admin/store/products/route.ts:98,151`, `src/app/api/store/checkout/route.ts:399,422,471,511`, `src/app/api/webhooks/mercadopago/route.ts:159,180,204,214`, `src/lib/store/repository.ts:126`, `src/lib/actions/external.ts:56`. |
| `as unknown as` | `61` | Concentrado em `src/lib/store/repository.ts` e adaptadores Supabase por desalinhamento de `src/lib/supabase/database.types.ts`. |
| `eslint-disable` | `34` | 11 ocorrências `no-explicit-any` nas rotas de loja/admin/webhook; restantes em workers/canvas do Studio. |
| `catch` vazio / silencioso | `5` | `StoreAdminClient.tsx:105,122,231` (`.catch(() => {})` / comentários `// Ignora`), `src/app/api/store/support/route.ts:178-186` (retorna HTTP 200 mascarando falha), `src/lib/store/repository.ts:896`. |
| `window.alert()` | `5` | `src/app/(app)/admin/loja/StoreAdminClient.tsx:312,319,356,359,362`. |
| Classes CSS inexistentes (`className="btn ..."`) | `5` | `src/app/(app)/admin/loja/StoreAdminClient.tsx` (monitorado pela catraca `admin-inventory-ratchet.test.ts`). |
| `dangerouslySetInnerHTML` | `5` | Todos em previews SVG controlados de `src/components/studio/*` (nenhum na loja/admin). |
| `console.log` | `1` | `src/lib/observability/log.ts:44` (sink estruturado legítimo). |

---

## 2. Mapa de Interligação Bidirecional (Painel ↔ Loja)

| Domínio / Fluxo | Direção | Estado Atual | Evidência (`arquivo:linha`) | Lote Alvo |
|---|---|---|---|---|
| Criar produto + publicar/ocultar na vitrine | Painel → Loja | **PARCIAL** (cria e alterna `is_published_in_store`, mas não edita preço/estoque/fotos/descrição na UI e não invalida `/loja/produtos/[slug]`) | `StoreAdminClient.tsx:293-364`, `src/app/api/admin/store/products/route.ts:50-54,117-168` | Lote 3 & 4 |
| Variações de produto (`product_variants`) | Painel ↔ Loja | **DESCONECTADO NO PAINEL** (banco + PDP + checkout suportam `product_variants`, mas o Painel não lista, cria nem edita variações/estoque por variação) | `supabase/migrations/20261206130000_store_variants_reviews.sql:18-90`, `StoreAdminClient.tsx:480-556` | Lote 4 |
| Transição de status e rastreio de pedidos | Painel → Loja | **CONECTADO (via RPC)**, porém sem busca/filtro/paginação server-side e sem revalidar cache nem notificar suporte | `src/app/api/admin/store/orders/route.ts:96-143`, `20261206234700_store_admin_order_transitions.sql:25-178` | Lote 3 & 4 |
| Checkout / Reserva de estoque / Cupom | Loja → Painel | **QUEBRADO EM FALLBACK (P0)**: se `store_create_order` falhar por erro não mapeado, rota faz `insert` direto sem lock, sem baixar `stock_quantity` e sem incrementar `used_count` | `src/app/api/store/checkout/route.ts:369-428` | Lote 2 |
| Webhook Mercado Pago → Pagamento / Ledger / Painel | Loja → Painel | **CRÍTICO (P0)**: (1) `validator.ts` retorna `true` sem `MERCADO_PAGO_WEBHOOK_SECRET`; (2) fallback grava `paid` sem `sales_orders`/`financial_ledger_entries`/`store_digital_deliveries`; (3) `store_confirm_payment` aceita pagamento em pedido `cancelled` cujo estoque já foi devolvido | `src/lib/integrations/mercado-pago/validator.ts:25-28`, `src/app/api/webhooks/mercadopago/route.ts:189-217`, `20261125120000_storefront_commerce.sql:771-847` | Lote 2 |
| Indicadores da Loja em `/painel` (Visão Geral) | Loja → Painel | **DESCONECTADO / INCOMPLETO**: `/painel` lê apenas `sales_orders` (ignora pedidos `pending_payment`, `preparing`, `shipped`, funil da loja e alertas de atendimento) | `src/app/(app)/painel/page.tsx:236-260`, `20261119030000_workspace_overview_trends.sql:120-129` | Lote 3 |
| Configurações da Loja (`store_settings`) | Painel → Loja | **PARCIAL / SEM VALIDAÇÃO**: UI só expõe 4 campos (`store_name`, `store_tagline`, `shipping_origin_cep`, `support_whatsapp`). Banners, barra de anúncio, `categories_nav`, `free_shipping_min_cents`, cores, `support_email`, `max_interest_free_installments`, `min_installment_cents`, `is_store_active` e dados legais (CNPJ/endereço) não têm controle no Painel; `PUT` não valida schema nem audita | `StoreAdminClient.tsx:738-838`, `src/app/api/admin/store/settings/route.ts:37-46`, `src/lib/store/repository.ts:97-136` | Lote 3 |
| Menu de Categorias e Rodapé Legal da Loja | Painel → Loja | **HARDCODED NA LOJA**: `StoreHeader.tsx` usa `HEADER_NAV_ITEMS`/`QUICK_CATEGORIES` fixos ignorando `settings.categories_nav`; `StoreFooter.tsx` exibe promessas fixas ("PIX com confirmação em tempo real", "SSL 256-bit") sem checar integração nem exibir razão social/CNPJ/endereço | `src/components/store/StoreHeader.tsx:35-56`, `src/components/store/StoreFooter.tsx:62-70,98-103` | Lote 3 |
| Status dos Provedores (Mercado Pago / Melhor Envio) | Ambiente → Painel | **DECORATIVO / FALSO**: `StoreAdminClient.tsx` exibe selo verde `"Ativo"` hardcoded mesmo quando `MERCADO_PAGO_ACCESS_TOKEN` e `MELHOR_ENVIO_TOKEN` estão vazios | `StoreAdminClient.tsx:799-823` | Lote 3 |
| Cupons (`store_coupons`) | Painel ↔ Loja | **SEM AUDITORIA E SEM REVALIDAÇÃO**: criar/ativar/excluir cupom não grava `audit_log`, não pede confirmação ao excluir e não revalida cache | `src/app/api/admin/store/coupons/route.ts:60-209`, `StoreAdminClient.tsx:204-220` | Lote 3 & 4 |
| Central de Atendimento / Suporte / Tickets / Chat (OS-01) | Loja ↔ Painel | **INEXISTENTE / SIMULADO**: `StoreSupportBot.tsx` anuncia `"Atendimento online 24h"` sem persistência, sem protocolo, sem tickets, sem fila humana, sem SLA e `/api/store/support` retorna HTTP 200 em `catch` | `src/components/store/StoreSupportBot.tsx:125`, `src/app/api/store/support/route.ts:16-186` | Lotes 5, 6 & 7 |

---

## 3. Inventário Priorizado de Achados

| ID | Sev. | Domínio | Evidência (`arquivo:linha`) | Resumo do Achado | Lote | Status |
|---|---|---|---|---|---|---|
| `AUD-P0-01` | **P0** | Segurança / Pagamentos | `src/lib/integrations/mercado-pago/validator.ts:25-28` | Bypass fail-open de assinatura HMAC no webhook do Mercado Pago quando `MERCADO_PAGO_WEBHOOK_SECRET` está ausente (`return true`). | Lote 2 | `RESOLVED` |
| `AUD-P0-02` | **P0** | Integridade Financeira / Estoque | `src/app/api/store/checkout/route.ts:369-428` | Fallback não transacional no checkout insere `store_orders` diretamente quando `store_create_order` falha, sem `FOR UPDATE`, sem abater `stock_quantity` (overselling) e sem contabilizar uso de cupom. | Lote 2 | `RESOLVED` |
| `AUD-P0-03` | **P0** | Integridade Financeira / Ledger | `src/app/api/webhooks/mercadopago/route.ts:189-217` | Fallback não atômico no webhook marca pedido como `paid`/`approved` direto em `store_orders` quando `store_confirm_payment` falha, omitindo `store_payments`, `sales_orders`, `financial_ledger_entries` e `store_digital_deliveries`. | Lote 2 | `RESOLVED` |
| `AUD-P0-04` | **P0** | Máquina de Estados / Estoque | `supabase/migrations/20261125120000_storefront_commerce.sql:771-847` | `store_confirm_payment` aceita `approved` em pedido já `cancelled` (cujo estoque já foi devolvido por `store_admin_update_order`), registrando receita no ledger com pedido permanecendo `cancelled` e sem reservar estoque. | Lote 2 | `RESOLVED` |
| `AUD-P0-05` | **P0** | Build / Typecheck | `.next/types/validator.ts:5` e `package.json:12` | `npm run typecheck` falha com exit code `2` (`TS2305`) por falta de `next typegen` antes de `tsc --noEmit` após atualização para Next.js `16.5.0`. | Lote 1 | `RESOLVED` |
| `AUD-P0-06` | **P0** | Painel ↔ Loja / Verdade Operacional | `src/app/(app)/admin/loja/StoreAdminClient.tsx:799-823` | Painel exibe `"Status dos Provedores Integrados: Mercado Pago Ativo / Melhor Envio Ativo"` hardcoded, enganando o operador mesmo sem credenciais configuradas. | Lote 3 | `RESOLVED` |
| `AUD-P0-07` | **P0** | Atendimento / Conformidade OS-01 | `src/components/store/StoreSupportBot.tsx:125` e `src/app/api/store/support/route.ts:178-186` | Bot público promete `"Atendimento online 24h"` sem equipe/persistência/tickets/protocolo (violação direta da OS-01 §8 e §10) e mascara falhas internas retornando HTTP `200`. | Lote 5 | `RESOLVED` |
| `AUD-P1-01` | **P1** | Painel → Loja / Cache | `src/app/api/admin/store/products/route.ts:50-54`, `coupons/route.ts:60-209`, `orders/route.ts:135-143` | Invalidação incompleta: alterações de produto não revalidam `/loja/produtos/[slug]` nem `/sitemap.xml`; cupons e baixa de estoque por pedido/webhook não revalidam páginas afetadas. | Lote 3 | `RESOLVED` |
| `AUD-P1-02` | **P1** | Painel → Loja / Catálogo | `src/app/(app)/admin/loja/StoreAdminClient.tsx:480-556` | Painel não permite editar produtos existentes (preço, preço "de", estoque, SKU, categoria, descrição, fotos, modo digital/afiliado) nem gerenciar `product_variants`. | Lote 4 | `RESOLVED` |
| `AUD-P1-03` | **P1** | Painel → Loja / Settings SSOT | `src/app/(app)/admin/loja/StoreAdminClient.tsx:738-838`, `src/app/api/admin/store/settings/route.ts:37-46` | Tela de configurações da loja omite banners, barra de aviso, `categories_nav`, frete grátis mínimo, cores, parcelamento sem juros, desconto Pix, status ativo da loja e dados legais (Decreto 7.962/2013); `PUT` aceita JSON sem validação de schema e sem `audit_log`. | Lote 3 | `RESOLVED` |
| `AUD-P1-04` | **P1** | Loja Hardcoded | `src/components/store/StoreHeader.tsx:35-56`, `src/components/store/StoreFooter.tsx:62-70,98-103` | Cabeçalho ignora `settings.categories_nav` usando listas fixas (`HEADER_NAV_ITEMS`, `QUICK_CATEGORIES`); rodapé exibe selos fixos de pagamento/segurança e não renderiza dados legais configuráveis da empresa. | Lote 3 | `RESOLVED` |
| `AUD-P1-05` | **P1** | Loja → Painel / `/painel` | `src/app/(app)/painel/page.tsx:236-260`, `20261119030000_workspace_overview_trends.sql:120-129` | Visão geral `/painel` não consolida métricas operacionais em tempo real de `store_orders` (pedidos aguardando pagamento, aguardando envio, estoque crítico e fila de suporte). | Lote 3 | `RESOLVED` |
| `AUD-P1-06` | **P1** | Segurança / Privacidade de Pedido | `src/app/api/store/orders/[code]/route.ts:41-49` | Endpoint `?mode=status` expõe `status` e `payment_status` do pedido sem exigir cookie/token de acesso `verifyOrderAccessCookie`. | Lote 2 | `RESOLVED` |
| `AUD-P1-07` | **P1** | Segurança / Cotação de Frete | `src/app/api/store/shipping/calculate/route.ts:38-83` | Rota pública confia em `priceCents`, `weightGrams` e `dimensions` enviados pelo cliente em vez de buscar dimensões/preço reais de `products` no banco, permitindo manipular simulação de frete grátis na vitrine. | Lote 2 | `RESOLVED` |
| `AUD-P1-08` | **P1** | Auditoria Persistida | `src/app/api/admin/store/products/route.ts`, `coupons/route.ts`, `settings/route.ts` | Mutações críticas do Painel da Loja (preço, estoque, publicação, cupons, configurações) usam `createServiceClient()` sem gravar trilha antes → depois em `audit_log`. | Lote 3 & 4 | `RESOLVED` |
| `AUD-P2-01` | **P2** | Arquitetura / God File & UX | `src/app/(app)/admin/loja/StoreAdminClient.tsx:1-1326` | God File de 1.326 linhas com >200 `style={{}}` inline, 5 `alert()`, 3 `catch` silenciosos, 5 `className="btn ..."`, entrada de preço em centavos crus (`9990`), ausência de busca/paginação/filtros, exclusão de cupom sem confirmação e modal sem `role="dialog"`/`aria-modal`/`Escape`. | Lote 4 | `RESOLVED` |
| `AUD-P2-02` | **P2** | Tipagem Estrita | `src/lib/supabase/database.types.ts` + 5 arquivos de rota/repositório | Tipos do banco desatualizados em relação às migrations `20261125120000`, `20261206030000`, `20261206130000` e `20261206234700`, forçando 11 `as any` + `eslint-disable` e dezenas de `as unknown as`. | Lote 1 | `RESOLVED` |
| `AUD-P2-03` | **P2** | RBAC / Navegação | `src/lib/navigation.ts:29-30`, `src/app/(app)/admin/loja/page.tsx` | Menu lateral exibe itens administrativos para papéis sem permissão (`viewer`/`analyst`), e `/admin/loja` não bloqueia nem orienta no Server Component antes de disparar chamadas `403` no cliente. | Lote 4 | `RESOLVED` |
| `AUD-P2-04` | **P2** | OS-01 Central de Atendimento | `supabase/migrations/`, `src/app/(app)/admin/`, `src/app/loja/` | Ausência completa da Central de Suporte profissional exigida pela OS-01 (tickets, protocolos, chat persistente, filas, SLA comercial, concorrência, anexos privados, base de conhecimento, incidentes, CSAT, QA e IA assistiva). | Lotes 5–7 | `RESOLVED` |
| `AUD-P3-01` | **P3** | SEO / Storefront & Observabilidade | `src/app/sitemap.ts`, `src/app/loja/produtos/[slug]/page.tsx`, `src/lib/observability/log.ts` | Revalidação determinística de `sitemap.ts`, metadados canônicos/JSON-LD sincronizados com `store_settings` e `x-request-id` padronizado em todas as respostas de API da loja/suporte. | Lote 3 & 7 | `RESOLVED` |

---

## 4. Rastreador dos Lotes de Execução (Pós-Stop-Gate)

| Lote | Escopo | Status | Commit Checkpoint |
|---|---|---|---|
| **Lote 1** | Build, `next typegen`, sincronização completa de `database.types.ts` (zero `as any` nas rotas de loja/admin/webhook), contratos SSOT e prontidão de ambiente | `DONE` | `0cf823c` |
| **Lote 2** | Segurança P0 & Integridade Financeira: webhook Mercado Pago fail-closed, remoção de fallbacks não atômicos em checkout/webhook, proteção de pedido cancelado em `store_confirm_payment`, frete server-side por `productId` e guarda de token em `/api/store/orders/[code]` | `DONE` | `821c4ac` |
| **Lote 3** | Interligação Bidirecional 100% Painel ↔ Loja: schema completo de `store_settings` (+ campos legais Decreto 7.962 e desconto Pix), `StoreHeader`/`StoreFooter` conectados ao banco, invalidação determinística de cache, status real de provedores, trilha `audit_log` e métricas da loja integradas em `/painel` | `DONE` | `8d7bb29` |
| **Lote 4** | Refatoração estrutural do Painel da Loja (`StoreAdminClient.tsx` → módulos coesos): CRUD completo de produtos + `product_variants`, paginação/busca/filtros server-side, modais acessíveis, confirmações destrutivas, toasts (catraca `admin-inventory-ratchet` zerada) e RBAC server-side | `DONE` | `511850a` |
| **Lote 5** | **OS-01 Fase 1 (Fundação de Suporte)**: migration `support_*` + RLS estrito + testes SQL, geração de protocolo único, APIs de tickets/mensagens/notas internas, anexos privados no Supabase Storage, `/loja/suporte` + evolução honesta do `StoreSupportBot` (sem alterar design da loja) e `/admin/suporte` (visão geral, filas, timeline e notas internas) | `DONE` | Checkpoint Lotes 5–7 |
| **Lote 6** | **OS-01 Fase 2 (Operação Profissional)**: motor de horário comercial/feriados e SLA (1 dia útil 1ª resposta / 3 dias úteis estimativa + escalonamento), distribuição inteligente por fila/carga, presença e lock otimista anti-colisão entre atendentes, respostas prontas com variáveis seguras, contexto completo do cliente/pedidos, pesquisa CSAT (1–5), QA e dashboard operacional SQL real | `DONE` | Checkpoint Lotes 5–7 |
| **Lote 7** | **OS-01 Fase 3 & 4 (Inteligência, Base de Conhecimento, Incidentes & Gate Final)**: CRUD de Base de Conhecimento, Gestão de Incidentes multi-ticket, captura sanitizada de diagnóstico técnico, IA assistiva (resumo, classificação, sugestão e detecção de duplicidade com teto de orçamento `src/lib/ai/assist.ts`), adaptador multicanal (`web`, `chat`, `email`), suíte completa de testes E2E/unitários, `check:worker` e `MANUAL_ACTIONS.md` | `DONE` | Checkpoint Lotes 5–7 |
