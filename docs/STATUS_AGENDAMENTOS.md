# Status dos agendamentos — SMKON

Memória persistente das três frentes agendadas. Cada rodada começa do zero: **leia este arquivo e `docs/ARCHITECTURE_DECISIONS.md` antes de codar**, e atualize a seção da sua frente ao terminar (marco entregue, PR, testes reais, próximo passo exato). Pendências humanas vão só em `docs/PENDENCIAS_MANUAIS.md`.

Última atualização: 06/12/2026 20:10 BRT — Integrador (rodada das 19:57).

---

## Integrador — fila de merge e saúde da `main`
Atualizado a cada rodada do Agendamento 4. Nunca faz merge; a ordem abaixo é sugestão para o owner.

**Saúde da `main` (`5da16ef`, 06/12/2026):** CI ✅ · Database migrations ✅ · Cloudflare Deploy ✅ (mas **pula o deploy**: `CLOUDFLARE_API_TOKEN` ausente) · **Playwright · Build local ❌** desde 04/12/2026.
- Causa raiz do Playwright: o Supabase de **staging `xoyasrizivadxnpmzzno` está `INACTIVE` (pausado)**. Conferido pela API do Supabase em 06/12 às 17:10 UTC e de novo às 23:00 UTC (continua pausado). O login mapeava qualquer erro do Auth para "E-mail ou senha inválidos.", o que fez parecer senha errada da conta QA. PR **#153** (`fix/integracao-login-auth-indisponivel`) separa "serviço indisponível" de credencial inválida e deixa o `auth.setup.mjs` com mensagem acionável. O job só fica verde depois que o owner **reativar o staging** (PENDÊNCIAS).
- Consequência para as frentes: enquanto o staging estiver pausado, nenhuma rodada valida tela logada no E2E e nenhuma migration pode ir para staging. Não é motivo para bloquear PR de frente; o integrador avalia pelos outros checks.

**Fila sugerida de merge:**
| # | PR | Frente | Veredito | Depende de |
|---|---|---|---|---|
| 1 | #155 `feature/store-l2-listagem` (Loja L2: card, listagem, filtros) | Loja | ✅ Pode entrar (revisão de `e0dca1d`; typecheck, lint, 776 testes, build, build:vinext e check:worker 0,93 MB verdes) | — (base `main`, sem migration) |
| 2 | #153 `fix/integracao-login-auth-indisponivel` | Integrador | ✅ Pode entrar. O Playwright só fica verde quando o staging for reativado | — |
| 3 | PR deste status (`chore/integrador-status`) | Integrador | docs | — |

PRs de frente abertos: só o **#155** (Loja). Studio e Painel não têm PR aberto: S0, M1, M2, M2.2 e A0 já estão na `main`.

**PRs antigos fora das frentes (não retomados sem o owner):** #137 → #138 → #139 (pilha Fábrica R4→R5→R6, drafts parados desde 01/12), #135 (auditoria), #131, #126, #113. Sugestão: o owner decidir fechar ou retomar; o integrador não mexe.

**Saúde dos agendamentos (06/12, 23:00 UTC):** nenhum PR duplicado. A cadência foi mudada em 06/12 às 17:09 UTC: as frentes rodam a cada 3 h e o Integrador às 01:57, 07:57, 13:57 e 19:57. Mesmo assim, **a última rodada do Studio (18:07 BRT) e a do Painel (17:47 BRT) falharam por limite de uso** (`USAGE_LIMIT_REACHED`, cerca de 12 s depois de começar). A Loja (19:27 BRT) rodou normalmente e entregou o L2. Últimos commits: Studio às 09:55 BRT (M2.2) e Painel em 05/12 às 19:01 BRT (A0). Se as próximas rodadas do Studio e do Painel falharem de novo, a recomendação é intercalar as frentes, para que não rodem no mesmo bloco de 3 h, ou pausar uma delas até o limite renovar. A decisão é do owner.

---

## Reset de 05/12/2026
| Agendamento antigo | Situação |
|---|---|
| SMKON — Fábrica de Reels (madrugada) | **Pausado** em 05/12/2026 |
| SMKON — Relatório da manhã | **Pausado** em 05/12/2026 (autorizado pelo owner) |
| SMKON — Auditoria semanal | **Pausado** em 05/12/2026 (autorizado pelo owner) |
| SMKON — S4 camada de domínio e frentes S* antigas | Já estavam pausados desde 21/11/2026 |

Trabalho anterior **não retomado** sem autorização do owner: PRs abertos #137 (Fábrica R4), #138 (R5), #139 (R6), #135 (auditoria), #131, #126, #113, #142 (Dependabot). As frentes novas não mexem nesses PRs; se um marco depender de um deles, registra aqui e pede autorização.

## Cadência (America/Sao_Paulo) — de hora em hora desde 05/12/2026 (pedido do owner)
| Agendamento | Minuto de cada hora | Prefixo de branch | Prefixo de commit |
|---|---|---|---|
| 3 — Content Studio | :07 (a cada 3 h desde 06/12 17:09 UTC) | `feature/studio-*` | `feat(studio):` / `fix(studio):` |
| 1 — Loja Virtual | :27 (a cada 3 h) | `feature/store-*` | `feat(store):` / `fix(store):` |
| 2 — Painel de Controle | :47 (a cada 3 h) | `feature/admin-*` | `feat(admin):` / `fix(admin):` |
| 4 — Integrador | 01:57, 07:57, 13:57, 19:57 | `fix/integracao-*`, `chore/integrador-status` | `fix(integracao):` / `chore(integrador):` |

Escalonados 20 min para não disputarem o mesmo `main`. Com rodadas a cada hora, **uma rodada pode começar enquanto a anterior da mesma frente ainda está aberta**: antes de criar branch, confira se já existe `feature/<frente>-*` com commit há menos de 90 min e, se existir, continue nela (sem force-push) em vez de abrir outra; nunca abra dois PRs para o mesmo marco.

## Plano v2 (05/12/2026, aprovado pelo owner)
O owner considerou o Content Studio ainda amador e aprovou ampliar as quatro frentes. Os prompts dos agendamentos têm o plano completo; resumo:

**Agendamento 4 — Integrador (novo).** Revisa cada PR das frentes (veredito "✅ Pode entrar" / "❌ Não entra"), corrige o que é pequeno, mantém a `main` verde (prioridade atual: Playwright quebrado no login QA), mantém a fila de merge no topo deste arquivo, confere os contratos entre frentes e manda ao owner um resumo diário às 07:57. Nunca faz merge.

**Integração entre frentes (ADR-008).** Produto → Conteúdo → Aprovação → Venda → Métrica:
- Studio ↔ Loja: "Criar criativo" a partir do produto (fotos, nome, preço com evidência ≤ 7 dias, fundo removido, formatos sociais, marca travada).
- Loja → Painel: eventos de funil `view_item`, `add_to_cart`, `begin_checkout`, `purchase` em `src/lib/analytics`, com UTMs da visita persistidas até o pedido.
- Conteúdo → Venda: UTM em cada peça (`utm_content` = id da peça) e atribuição no Painel, separando venda própria, afiliados e mídia.

**Loja (novos marcos):** L4 inclui entrega automática do produto digital; L5 funil + UTMs + consentimento LGPD; L6 SEO + orçamento de performance no CI (LCP < 2,5 s, CLS < 0,1 na PDP mobile); L7 carrinho abandonado; depois busca, área do cliente e camadas de integração.

**Painel (novos marcos):** A2 papéis (dono, editor, atendente, financeiro) + auditoria; A5 funil e atribuição; A6 financeiro por estado de receita e canal, com conciliação; A7 alertas (estoque, pagamento, webhook, integração).

**Content Studio PRO (substitui M1–M5 anteriores):** M1 compositor WebGL2 (blend modes em shader, luz linear, sRGB/P3, tiles até 8K, OffscreenCanvas) · M2 workspace profissional (paleta de comandos, painéis, atalhos personalizáveis, autosave e versões) · M3 camadas/máscaras/clipping/estilos/objetos inteligentes · M4 seleções + selecionar objeto/remover fundo com refinamento de borda · M5 retoque (motor de pincel com pressão, carimbo, recuperação, preenchimento sensível ao conteúdo, liquefazer) · M6 cor com histograma, curvas, HSL, LUT .cube · M7 caneta Bézier, booleanas e tipografia OpenType · M8 timeline multipista com proxies, ripple/roll/slip, keyframes com curvas · M9 efeitos de vídeo, chroma key, máscaras animadas · M10 áudio (waveform, ducking) e legendas palavra a palavra estilo CapCut · M11 exportação MP4/WebM/AVIF até 4K/60 fps em Worker · M12 kit de marca, templates e geração em lote. Padrão em todo marco: desempenho medido no PR, testes de imagem dourada, Chrome/Edge/Safari/Firefox, nenhuma ferramenta pela metade.

**Ritmo:** 4 agendamentos de hora em hora. Se rodadas começarem a falhar por limite de uso, o Integrador registra aqui e a recomendação é passar as frentes para a cada 2 h, mantendo o Integrador.

## Boot sequence (obrigatório em toda rodada)
1. Ler este arquivo e `docs/ARCHITECTURE_DECISIONS.md`.
2. `git fetch --depth=50 origin main`, `git status`, PRs abertos (`gh api "repos/smklj/smkon/pulls?state=open"`), saúde do build (`npm ci && npm run typecheck && npm run build:vinext && npm run check:worker`).
3. Se existir PR aberto da sua frente com CI vermelho ou conflito: corrigir antes de qualquer marco novo.
4. Respeitar o escopo da frente (mapa abaixo). Arquivo compartilhado só com mudança mínima, aditiva e retrocompatível.
5. Escolher **1 marco atômico e verificável** e entregar 100% (Definition of Done abaixo).
6. Commits semânticos com o trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR via `gh api`; nunca force-push; nunca merge na `main`.

## Definition of Done (toda rodada)
- `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, `npm run build:vinext`, `npm run check:worker` verdes (saída real copiada no PR).
- `npm run test:db` quando houver migration (só arquivo; nunca aplicar remoto).
- Sem erro de console/hidratação na tela tocada; validação visual em 1440 px e 390 px (Playwright com screenshot quando a tela renderizar sem credenciais; senão, dizer no PR o que não pôde ser visto e por quê).
- **Zero botão fake**, zero `toast("em breve")`, zero `// TODO` em handler, zero dado mockado fingindo integração. Integração sem chave = cliente/UI/validação completos + status "Aguardando configuração" + linha em `PENDENCIAS_MANUAIS.md`.

## Mapa de escopo por frente
| Frente | Pode alterar | Só com mudança aditiva | Não toca |
|---|---|---|---|
| 1 Loja | `src/app/loja/**`, `src/components/store/**`, `src/lib/store/**`, `src/lib/commerce/**`, `src/app/api/store/**`, `src/app/sitemap.ts`, `src/app/robots.ts`, `tests/**/store*` | `src/lib/http/*`, `supabase/migrations` (novas), `.env.example`, `package.json` | `src/components/studio/**`, `src/lib/scene/**`, `src/app/(app)/admin/**` |
| 2 Painel | `src/app/(app)/painel/**`, `src/app/(app)/admin/**` (exceto `admin/studio`), `src/components/admin/**`, `src/lib/admin/**`, `src/lib/integrations/**`, `src/lib/readiness/**`, `src/app/api/admin/**` | `src/lib/store/**` (só contratos de leitura/escrita já existentes), migrations novas | `src/components/studio/**`, `src/app/loja/**` (visual) |
| 3 Studio | `src/app/(app)/studio/**`, `src/app/(app)/admin/studio/**`, `src/components/studio/**`, `src/lib/scene/**`, `src/lib/studio/**` (novo), `public/vendor/**`, `CLIENT_ONLY_STUDIO_MODULES` em `vite.config.ts` | `src/lib/http/security-headers.ts` (só via ADR-003), `package.json` | `src/app/loja/**`, `src/lib/publication/**` (regra do `content_hash` congelada) |

---

## Fase 0 — Vercel → Cloudflare
**Estado:** implementada na branch `chore/cf-fase0-migracao` (PR #143, aguardando merge autorizado).

Encontrado no repositório (05/12/2026):
- `vercel.json` com Vercel Cron (`/api/agents/worker`, `17 11 * * *`) → **removido**; o Cron Trigger do Worker já fazia o mesmo (`cloudflare.config.ts` + `cloudflare/worker.ts`).
- Nenhum pacote `@vercel/*` instalado. A migração para vinext + `cf` já existia (commits até 04/12/2026); worker `smkon` ativo na conta.
- CSP liberava `https://vercel.live` (barra de Preview) → removido; `frame-src 'none'`.
- `Cross-Origin-Opener-Policy: same-origin` **global** (loja e checkout inclusos) → agora só no Studio, com COEP `credentialless` (ADR-003).
- SSR do Worker carregava Mediabunny e o worker do Whisper/ONNX (1,25 MB gzip) → `dynamic(ssr:false)` + stub de servidor no Vite → **0,90 MB gzip**, sem ONNX (ADR-002). Guarda `npm run check:worker` no CI e no deploy.
- Logs: `waitUntil` da Vercel → `ctx.waitUntil` do Workers; `VERCEL_ENV` → `SMKON_ENV`.
- Rate limit: `CF-Connecting-IP` antes de `X-Forwarded-For`.
- Textos de operação (Prontidão, `.env.example`, comentários) apontavam para a Vercel → Cloudflare.
- `build:vinext` não copiava o runtime ONNX → `prebuild:vinext` copia; o WASM de 14 MB vai para os assets; o asyncify de ~27 MB passa do limite de 25 MiB e depende de R2 (`NEXT_PUBLIC_ORT_CDN_URL`, pendência manual). Até lá o worker do Whisper cai no CDN padrão (jsDelivr) sozinho.

Ainda acoplado (consciente):
- Adaptador de modelo fala com o Vercel AI Gateway por HTTP; o modo OIDC não funciona na Cloudflare (ADR-005). Troca de rótulo/provedor fica no Agendamento 2.
- Job "Playwright · Staging" depende de Preview da Vercel (pendência manual: apontar para preview do Worker ou desligar).
- Documentos históricos em `docs/` citam a Vercel; não foram reescritos (registro histórico).

Verificado nesta rodada (saída real): `typecheck` ok; `lint` ok; `test:unit` 634/634; `build` (Next) ok; `build:vinext` ok; `check:worker` OK (0,90 MB gzip); headers conferidos no workerd (`vite preview`).

---

## Agendamento 1 — Loja Virtual
**Estado:** L0 (#147), L1 (#149) e L1b integrados na `main` em 06/12/2026; as migrations `20261206030000_store_payment_terms.sql` e `20261206130000_store_variants_reviews.sql` estão **só em arquivo** (aplicar remoto exige autorização do owner). **L2 — card, listagem e filtros** entregue em `feature/store-l2-listagem` (PR aberto, aguardando autorização de merge). **Próximo passo exato:** Marco **L2b — cabeçalho, rodapé e tokens**, em branch `feature/store-l2b-*` a partir da `main` (ou empilhada no L2 se ele ainda não tiver entrado):

1. Rodapé com dados legais ligados a `store_settings` (P0-8, Decreto 7.962/2013): migration só em arquivo com `legal_name`, `cnpj`, `address`, `sac_hours`; sem dado, a linha não aparece. Tirar "Criptografia SSL 256-bit ponta a ponta" e "PIX com confirmação em tempo real".
2. Navegação duplicada trilho lateral + menu superior (P1-7 no cabeçalho) e rótulos ("Sites & APIs", "Infoprodutos").
3. Tokens sem gradiente/blur no hero, barra de anúncio, cabeçalho e botões antigos (P2-1) e limpeza das regras `.store-card*` que o card novo deixou sem uso.

Depois: L3 (carrinho em drawer). Lista completa (P0/P1/P2 com arquivo:linha) em `docs/LOJA_L0_PESQUISA_E_AUDITORIA.md`; L1 em `docs/LOJA_L1_PDP.md`; L2 em `docs/LOJA_L2_LISTAGEM.md`.

Decisões de pesquisa (L0, fontes no doc):
- Abandono médio de 70,22%. A causa nº 1 é custo extra inesperado (40%), então frete e custo total ficam perto do CTA desde a PDP (Baymard).
- Pix em 42% das compras online de 2025. O desconto Pix é legal se estiver informado de forma visível (Lei 13.455/2017). Decreto 7.962/2013: CNPJ, endereço, SAC, custo total e prazo em destaque. Arrependimento de 7 dias (CDC art. 49).
- Merchant listing: `Offer` com `shippingDetails` e `hasMerchantReturnPolicy`. `aggregateRating` só com avaliação real. Variações em `ProductGroup`.
- Filtros em drawer, com chips aplicados e "Ver N resultados". Card com 2 ou mais imagens no hover. Busca tolerante a erro de digitação e "sem resultados" útil.
- Direção visual: cromo preto/grafite, superfície de produto em neutro claro, dourado só para foco/ativo e logo, sem gradiente nem blur decorativo, copy factual.

Decisões do L1 (06/12/2026):
- Catálogo demo é **opt-in** (`STORE_DEMO_CATALOG=1`, ou `next dev`), não `SMKON_ENV !== "production"`: a variável é opcional no Worker e, vazia, a regra antiga voltaria a mostrar o demo. Sem banco → "Não conseguimos carregar o catálogo" com "Tentar de novo"; banco sem produto → "Catálogo em preparação".
- Preço tem fonte única em `src/lib/commerce/pricing.ts`. "Nx sem juros" só com `store_settings.max_interest_free_installments` (migration nova, só arquivo). **Desconto Pix fica desligado até o L4**: o checkout (RPC `store_create_order`) não aplica desconto, e anunciar sem cobrar fere a Lei 13.455. A taxa de 2,49% a.m. inventada (`computeCardInstallments`) foi removida.
- O "Score SMKON" sai da vitrine: no banco ele é o score interno de oportunidade (0–100) da inteligência de produto, não avaliação de cliente.
- Frete sem `MELHOR_ENVIO_TOKEN` volta com `estimate: true` e aviso; o frete grátis usa o prazo do serviço mais barato (antes: 5 dias fixos), na simulação e no checkout (`src/lib/commerce/shipping.ts`).
- Barra fixa do mobile aparece só depois que o CTA principal sai da tela (scroll + rAF; o IntersectionObserver perdia arremessos rápidos). O botão de suporte some da PDP no mobile.
- Variações e avaliações não têm schema: ficaram para o L1b em vez de entrar pela metade.
- Produto sem foto usa `/brand/sem-foto.svg` (neutro) em card, carrinho, busca, favoritos e prateleira; nunca a foto de outro produto.
- Sem cotação da transportadora não existe mais "frete grátis" sozinho no checkout (antes era inserido mesmo sem nenhuma cotação): o pedido recebe `shipping_unavailable`.
- Os campos de parcelas ainda não estão na tela de configurações (escopo do Painel); até lá, configuração por SQL (PENDÊNCIAS).

Decisões do L2 (06/12/2026, detalhes em `docs/LOJA_L2_LISTAGEM.md`):
- Card com regra pura única (`src/lib/commerce/product-card.ts`): no máximo 2 selos (tipo + comercial), Pix/parcelas só com condição configurada, aviso de comissão no afiliado (`rel="sponsored"`), foto do hover só com 2ª foto real.
- Card de produto com variação não mostra "Últimas N" a partir do estoque somado; "A partir de" quando as variações têm preços diferentes (sem "De/Por" nem Pix). Resumo de variações numa consulta por página.
- Filtros numa leitura só da URL (`src/lib/commerce/catalog-filters.ts`) para página, API e chips; drawer com contagem ao vivo pela API pública; ordenação preserva filtros; `ordem=score` (nota interna) saiu.
- Busca e categoria saneadas antes do `or()`/`ilike` do PostgREST (antes, `q=x,status.eq.archived)` alterava o filtro).
- Contagem regressiva falsa removida da home; fatos verificáveis no lugar dos "selos de garantia"; bloco de serviço de software fora da vitrine; hero com 1 CTA e sem troca automática.
- L2 dividido: rodapé legal (precisa de migration + dados do owner), navegação duplicada e tokens do cabeçalho/hero ficam no L2b.

Pendência conhecida fora da Loja: o job "Playwright · Build local" falha na `main` desde a Fase 0 (`auth.setup.mjs`, login QA). É prioridade do Integrador; a Loja não mexe.

Marcos concluídos:
- L0 (05/12/2026): pesquisa + auditoria + screenshots de referência (`docs/loja/l0/`) + script de captura (`tests/e2e/store/store-audit-screens.mjs`). Verificação: `typecheck` ok, `lint` ok, `test:unit` 634/634, `build` ok, `build:vinext` ok, `check:worker` OK (0,89 MB gzip).
- L1 (06/12/2026): PDP + verdade comercial (P0-1, P0-3, P0-4, P0-5, P0-6 na PDP, P1-1…P1-6, P1-8). Verificação: `typecheck` ok, `lint` ok, `test:unit` 648/648, `test:db` 36 arquivos ok (inclui `store_payment_terms.test.sql`), `build` ok, `build:vinext` ok, `check:worker` OK (0,90 MB gzip), `tests/e2e/store/store-pdp-l1-screens.mjs` com 61 verificações passando em 1440 e 390 px (CLS 0,000, zero erro de console). Revisão independente (`revisor-smkon`) feita; achados corrigidos no mesmo PR. Screenshots em `docs/loja/l1/`.
- L1b (06/12/2026): variações de produto e avaliações de compra verificada — migration `20261206130000_store_variants_reviews.sql` (prefixo ajustado de `20261206120000` para evitar colisão com `studio_projects`) + testes SQL (`store_variants_reviews.test.sql`), `src/lib/commerce/{variants,reviews,cart-lines}.ts`, `ProductVariants.tsx`, `ProductReviews.tsx`, `POST /api/store/reviews`, `OrderItemReview.tsx` e validação Playwright (`tests/e2e/store/store-pdp-l1b-screens.mjs`, screenshots em `docs/loja/l1b/`). Branch `feature/store-l1b-variacoes`.
- L2 (06/12/2026): card de produto, listagem com filtros combináveis em drawer, ordenação, trilha, paginação, estado vazio útil e home sem urgência falsa (P0-2, P0-6, P1-1, P1-9, P2-3…P2-5, P2-7, P2-8). Verificação: `typecheck` ok, `lint` ok, `test:unit` 776/776, `build` ok, `build:vinext` ok, `check:worker` OK (0,93 MB gzip), `tests/e2e/store/store-l2-listing-screens.mjs` 78 verificações ok em 1440 e 390 px (CLS 0,000, zero erro de console), regressão L1 (61 ok) e L1b ok. Screenshots em `docs/loja/l2/`. Branch `feature/store-l2-listagem`.

## Agendamento 2 — Painel de Controle
**Estado:** A0 integrado (#145). **A0.1 — integridade dos pedidos e produtos no painel** entregue em 06/12/2026 na branch `feature/admin-a01-integridade-pedidos` (PR aberto, aguardando revisão/merge; a migration `20261206234700_store_admin_order_transitions.sql` está **só em arquivo**). **Próximo passo exato:** Marco **A1 — Central de Integrações & Contas** (lista no prompt da frente): status real "Conectado"/"Pendente de credencial" de cada conector, "Testar conexão" funcional, rótulo "gateway OpenAI-compatível" e OIDC indisponível (ADR-005), e trocar o "Status dos Provedores Integrados" fixo de `StoreAdminClient.tsx` (última linha da catraca de honestidade). Se o PR do A0.1 ainda não estiver na `main`, criar `feature/admin-a1-*` a partir dele só se o A1 tocar os mesmos arquivos; senão, da `main`.

O que o A0.1 resolveu (06/12/2026):
- **D1 resolvido pela fonte de verdade em Git:** duas migrations (`20261125120000`, `20261206130000`) e as RPCs da Loja escrevem `total_cents`/`pending_payment`/`shipping_carrier`; `test:db` aplica todas e confirma. O painel passou a ler colunas explícitas da migration (`src/lib/admin/store-orders.ts`), sem depender do bloco `store_orders` editado à mão em `database.types.ts` (regenerar: PENDÊNCIAS).
- **Status de pedido com máquina de estados** (`src/lib/admin/order-status.ts` + função `store_admin_update_order`, regras espelhadas e testadas dos dois lados): `pending_payment → cancelled` (motivo obrigatório, estoque volta à variação/produto, `payment_status` pendente vira cancelado); físico `paid → preparing → shipped → delivered` (enviado exige rastreio ou motivo); digital `paid → delivered`. **Pago e reembolsado nunca mudam pelo painel** — só `store_confirm_payment` (provedor), que mantém `sales_orders` e o razão; pedido pago não se cancela no painel (estorno no provedor). Evento em `store_shipment_events` com `organization_id`, `created_by` e motivo; `audit_store_orders` registra o autor.
- A rota de pedidos usa a **sessão** (RLS), não service role; o banco confere o papel de novo. A sessão perdeu `UPDATE` direto em `store_orders` (nenhum código do app usava; permitia trocar `payment_status` pela API REST).
- Métricas: "Faturamento" virou **"Receita aprovada"** (só `payment_status = 'approved'`), calculada sobre todos os pedidos por `store_admin_order_summary`, não sobre os 100 da lista.
- Produto: allowlist + validação (`src/lib/admin/product-input.ts`) no POST e no PATCH com service role (campo fora da lista = 400). Sem `score: 9.0`/"Verificado pela curadoria" (score só pelo banco, S9). Sem imagem da marca como foto. **Bug que impedia cadastrar produto pelo painel:** `revenue_domain: "ecommerce"` não existe no enum e `created_by` ficava nulo com service role — agora `owned_sales`/`affiliate` derivados do modo (regra 7) e autoria da sessão. Estoque de produto com variação não é editado no produto.
- Tela: diálogo de pedido acessível (`src/components/admin/store/OrderManageDialog.tsx`: `role="dialog"`, Esc, foco preso, confirmação explícita do cancelamento, erro real do servidor, sem duplo envio), status e pagamento em pt-BR (recusado/estornado não aparecem mais como "Pendente"), skeleton e erro com "Tentar de novo" na aba Pedidos.
- Catraca baixada: `alert` 7→5, catch silencioso 5→3, score fabricado/PATCH sem allowlist/status livre 1→0; nova linha "foto de marca como produto" (0) e invariante "pedidos sem service role".

Verificação (saída real, 06/12/2026): `typecheck` ok; `lint` ok; `test:unit` 765/765; `test:db` 39 arquivos ok (novo `store_admin_order_transitions.test.sql`, PostgreSQL 16 local); `build` ok; `build:vinext` ok; `check:worker` OK (0,93 MB gzip). Visual: diálogo renderizado isolado (harness com o CSS do app) em 1440 e 390 px, sem rolagem horizontal, sem erro de console, inputs e botões com 40 px (`docs/admin/a01/`). A tela `/admin/loja` autenticada **não foi vista**: sem conta QA (PENDÊNCIAS).

Riscos registrados para outras frentes (não alterados aqui, fora do escopo):
- `src/app/api/webhooks/mercadopago/route.ts` tem um "fallback" que, se a RPC falhar, marca o pedido como pago com `update` direto (sem `store_payments`, `sales_orders` e razão). Integrador/Loja.
- `store_confirm_payment` aprova pagamento de pedido já cancelado no painel (status fica `cancelled`, mas gera receita/razão). Loja: recusar ou sinalizar aprovação de pedido cancelado.

Decisões de pesquisa: (vazio)

### Inventário A0 (05/12/2026) — tela a tela
Método: leitura de cada arquivo do escopo, das rotas de API que ele chama e do schema em `supabase/migrations`; proteção de rota medida com `next dev` (Supabase de teste fictício) e `vite preview` (bundle do Worker, sem env). Telas autenticadas **não foram vistas no navegador**: não há credencial de teste nesta sessão. Trava automática: `tests/unit/admin-inventory-ratchet.test.ts` conta as dívidas abaixo e falha se aumentarem (cada correção baixa o número).

Proteção de rota (medido): anônimo em `/painel`, `/admin`, `/admin/loja` → 307 para `/login?next=...`; `/api/admin/store/*` → 401; sem env de Auth → 503 (fail-closed). Papel: as 4 rotas `api/admin/store/*` exigem owner/admin e filtram por `organization_id` da sessão (fixado no teste). As **páginas** não checam papel: o menu mostra "Segurança e admin" e "Loja Virtual" a qualquer membro (`src/lib/navigation.ts:29-30`).

**`/painel`** — `src/app/(app)/painel/page.tsx` (Server Component)
- [x] Loading: `(app)/loading.tsx` · Empty: fila, publicações, domínios e onboarding com ação primária · Error: `feedback-error` com `role="alert"`
- [ ] Erro sem retry (só texto "tente novamente", `page.tsx:221-225`)
- [ ] R2 "Vendas próprias" lê só `sales_orders` (conectores, `workspace_overview` em `20261119030000_workspace_overview_trends.sql:120-129`); pedidos da **loja própria** (`store_orders`) não entram — a loja não alimenta o painel (`store_orders.sales_order_id` existe mas não é preenchido no painel). Texto "A ingestão de pedidos chega com o primeiro conector (S11)" (`page.tsx:397`) está desatualizado
- [x] Sem botão fake; números com `Intl.NumberFormat("pt-BR")` e moeda de origem; domínios separados

**`/admin`** — `src/app/(app)/admin/page.tsx` + `src/components/admin/*`
- [x] Prontidão (`ReadinessPanel`): só owner/admin, mostra nomes de variáveis, nunca valores
- [ ] Prontidão marca o modelo como pronto com `AGENT_MODEL_AUTH=oidc` (`src/lib/readiness/checks.ts:162-164`), modo que não existe na Cloudflare (ADR-005); rótulo "Vercel AI Gateway" em `checks.ts:60-61` (A1)
- [ ] Prontidão não cobre Mercado Pago, Melhor Envio, Stripe, `STORE_TOKEN_ENCRYPTION_KEY`, e-mail e analytics (só núcleo, site-url, service, Metricool, Mercado Livre, Hotmart, agentes, IA, Kiwify) (A1)
- [ ] Nenhum "Testar conexão" no painel; Metricool não tem tela de credencial no admin (só `api/integrations/metricool/sync`), embora `PENDENCIAS_MANUAIS.md` aponte "tela Integrações → Metricool" (A1)
- [ ] Mercado Livre: rota `api/integrations/mercado-livre/disconnect` existe sem botão na UI (`MercadoLivreConnectCard.tsx`) (A1)
- [x] Membros: troca de papel e remoção com `useActionState`, `disabled` no envio, confirmação na remoção (`MemberControls.tsx:57`); Convites: revogar com confirmação (`InvitationsPanel.tsx:93`), skeleton, vazio e erro
- [ ] Ações externas (`ExternalActionsPanel.tsx`): "Cancelar" e "Recusar" sem confirmação (`:235`, `:247`); loading em texto simples (`:133`); 5 botões com `className="btn ..."`, classe inexistente no CSS → botões sem estilo (`:233-274`); textos com "↗" e "&"
- [ ] Conteúdos (`ContentList.tsx`): sem paginação/busca; data sem fuso do workspace (`:69`)
- [ ] "Modelo operacional" cita "Vercel" como escopo da área 08 (`src/lib/admin/constants.ts:29`, ADR-001)
- [ ] Página não exige papel: membro comum vê painéis que dizem "visível só para owner" (ok), mas a página inteira é anunciada no menu

**`/admin/loja`** — `src/app/(app)/admin/loja/page.tsx` + `StoreAdminClient.tsx` (1 403 linhas, 218 `style={{...}}` inline no escopo)
- [ ] **D1 — divergência de schema (P0, a confirmar):** a migration `20261125120000_storefront_commerce.sql:233-275` cria `store_orders` com `total_cents`, `shipping_carrier`, status `pending_payment|paid|...`; `database.types.ts` (editado à mão em 02/12) e o admin usam `total_amount_cents`, `shipping_carrier_name`, `awaiting_payment|payment_confirmed`. Se o banco seguir a migration: total vira `NaN` na lista, faturamento/ticket ficam sempre 0, "Aguardando pagamento" sempre 0, e salvar "Pagamento Confirmado"/"Aguardando Pagamento" viola o `check` (500). `store_shipment_events.organization_id` é `not null` e o insert de `orders/route.ts:114` não o envia (erro ignorado)
- [ ] **Status de pedido livre (P0):** `orders/route.ts:81` grava qualquer string; marcar "pago" à mão não mexe em `payment_status`, não registra quem/por quê e conta como faturamento (`:39`) — registro financeiro não auditável
- [ ] **Mass assignment (P0):** `products/route.ts:148-157` espalha o corpo no `update` com service role (permite trocar `organization_id`, `score`, `slug`, `revenue_domain`...)
- [ ] **Evidência fabricada (P0):** `products/route.ts:118-119` grava `score: 9.0` e "Verificado pela curadoria oficial SMKON" em todo produto novo; sem imagem, usa `/brand/brand-identity-board.jpg` como foto (`StoreAdminClient.tsx:323`)
- [ ] **Status de integração falso (P0 de honestidade):** Mercado Pago e Melhor Envio aparecem "Ativo" fixo, sem checar credencial (`StoreAdminClient.tsx:789-815`) (A1)
- [ ] Métricas "Faturamento Total" calculadas sobre os 100 pedidos mais recentes (`orders/route.ts:31`)
- [ ] Erros silenciosos: falha de API vira lista vazia ("Nenhum produto cadastrado") — `:108`, `:124`, `:234`, `:251`, `:276`; respostas não-OK ignoradas em publicar/ocultar (`:301`), atualizar pedido (`:363`) e salvar configurações (`:385`). Membro sem papel recebe 403 e vê catálogo "vazio"
- [ ] 7 `alert()` nativos como feedback (`:309-369`) (A3)
- [ ] Sem confirmação: excluir cupom (`:1078`), ocultar produto publicado (`:536`), mudar status de pedido/cancelar (`:1339-1394`)
- [ ] Sem prevenção de duplo clique: criar produto, salvar pedido, pausar/excluir cupom (só configurações e criar cupom têm `disabled`) (A3)
- [ ] Validação só no envio, sem erro por campo; preço digitado em centavos ("9990") (`:1188`); CEP/WhatsApp/cores sem validação no servidor (`settings/route.ts:37-38`) (A3)
- [ ] Tabelas de produtos/pedidos/cupons sem busca, filtro, ordenação e paginação; números alinhados à esquerda; status do pedido exibido cru em inglês (`:637`); "Pagamento" mostra "Pendente" para recusado/estornado (`:634`) (A2)
- [ ] Modais sem `role="dialog"`, `aria-modal`, Esc e foco preso (`:1096`, `:1306`); abas sem `role="tablist"` e fora da URL (`:400-440`)
- [ ] Loading em texto "Carregando..." em vez de skeleton (`:466`, `:585`, `:997`)
- [ ] Visual: usa classes da vitrine (`store-btn`, `store-search-input`) e cores fixas `#fff` em vez dos tokens do app; produtos sem edição (só criar e publicar/ocultar), sem variações, estoque só na criação
- [ ] Webhook exibido como `/api/webhooks/mercadopago` (rota real) — a linha do Mercado Pago em `PENDENCIAS_MANUAIS.md` (seção Loja) diz `/api/webhooks/mercado-pago`: aviso ao Agendamento 1

Marcos concluídos:
- **A0** (05/12/2026) — inventário acima + `tests/unit/admin-inventory-ratchet.test.ts` (7 catracas + 2 invariantes de autorização). Branch `feature/admin-a0-inventario`.

## Agendamento 3 — Content Studio
**Estado:** S0 (#146), M1 (#150), M2 (#151) e M2.2 (#152) integrados na `main` em 06/12/2026 (migration do M2.2 **só em arquivo**; aplicar exige autorização do owner). **M2.3 — imagens da biblioteca no editor** entregue em 06/12/2026 na branch `feature/studio-m2-3-midia` (PR aberto, aguarda revisão do Integrador e merge pelo owner; sem migration). Plano em vigor: "Studio PRO" (M1 a M12) do plano v2.

**Próximo passo exato:** **M3 — camadas e máscaras pro**, em branch nova `feature/studio-m3-*` a partir da `main` (ou empilhada sobre `feature/studio-m2-3-midia` se o M2.3 ainda não tiver entrado — o M3 usa o cache de mídia para as máscaras). Ordem sugerida, entregando completo o que couber: (1) máscara de pixel (`LayerMask` já existe no v2: passe no shader do compositor + bitmap pelo `MediaBitmapCache`, que já inclui máscaras em `documentAssetIds`), com inverter/desligar e pintura em M5; (2) máscara de recorte (clipping) entre camadas vizinhas; (3) estilos de camada (sombra, contorno, brilho, sobreposição de cor) como passes; (4) travas por propriedade. Atualizar o aviso honesto do `plan.ts` ("Máscara … ainda não é aplicada") só quando o passe existir, com imagem dourada nova (ADR-009).

Regras fixas da frente: todo motor novo entra por `dynamic(ssr:false)` e em `CLIENT_ONLY_STUDIO_MODULES`; `npm run check:worker` precisa continuar OK; COOP/COEP já ativos em `/studio` e `/admin/studio` (confira `crossOriginIsolated` no navegador antes de usar `SharedArrayBuffer`); `@imgly/background-removal`, ISNet (AGPL) e modelos RMBG da Bria vetados por licença; FFmpeg.wasm (`@ffmpeg/core`, GPL) fora. Mudança em `blend.ts`/`color.ts`/`shaders.ts` exige `npm run test:gpu` verde (ADR-009).

Decisões de pesquisa (S0, medidas em 05/12/2026 — detalhes em ADR-007 e `docs/STUDIO_S0_PESQUISA_E_DOCUMENTO_V2.md`):
- Estado do editor = `StudioDocument v2` puro; motor de desenho substituível.
- M4 (seleção/recorte): MODNet quantizado (Apache-2.0, 6 MiB) para recorte; BiRefNet lite fp16 (MIT, 109 MiB) opcional sob demanda; inpainting padrão em TS (Telea/PatchMatch), LaMa int4/int8 (Apache-2.0, 35 MiB) opcional.
- WASM do ORT: `simd-threaded` (14,2 MiB) cabe em `public/vendor`; `jsep` WebGPU (28,2 MiB) e `asyncify` (27,4 MiB) exigem R2/CDN.

Decisões do M1 (ADR-009, `docs/STUDIO_M1_MOTOR_DE_RENDER.md`):
- Compositor WebGL2 **próprio** (sem PixiJS): 23,6 KB gzip + Worker 7,4 KB gzip; fórmulas W3C em CPU (referência) e GLSL espelhados.
- Mesclagem padrão em sRGB (paridade com o editor v1); luz linear opcional com acumulador meio-float.
- Medido sem GPU (llvmpipe): 50 camadas no pior caso = 46 quadros/s no Worker; 8K PNG em 8,9 s. A meta de 60 fps em notebook comum depende da medição do owner em `/studio/motor` (pendência manual).
- Firefox não verificado (headless do contêiner sem WebGL); Chromium e WebKit verificados.

Decisões do M2 (`docs/STUDIO_M2_WORKSPACE.md`, ADR-010):
- Canvas do motor só na parte visível do documento (`canvasPlacement`, alinhado ao pixel do monitor); compositor e shaders intocados.
- Histórico por Command Pattern guardando só o que mudou; todo resultado validado por `parseStudioDocument`.
- Guias são do projeto (não do documento): fora do `content_hash`.
- Travas de marca da v2 em `src/lib/studio/document/locks.ts` (reusa o `assertLocksRespected` do v1); o M2.2 deve chamar a mesma função no servidor ao salvar.
- Persistência local primeiro (IndexedDB `smkon-studio`); nuvem no M2.2 com migration só em arquivo.
- Teclas B, E, C, M, L, W, I, S, [ ] reservadas até a ferramenta existir (sem botão pela metade).
- Verificação de interação do editor: `node tests/gpu/workspace.mjs` (Chromium do contêiner; WebKit/Firefox não instalados aqui).

Decisões do M2.2 (`docs/STUDIO_M2_2_NUVEM.md`, ADR-011):
- Local primeiro: IndexedDB grava em ms; a nuvem espelha 2,5 s depois com versão otimista. A fila é o próprio IndexedDB (`rev` ≠ `syncedRev`), então offline/recarga não perdem nada.
- Escrita na nuvem só por funções security definer (papel owner/admin/analyst, organização, versão, taxa, limites); viewer só lê. Server Action revalida documento e travas de marca contra o que está na nuvem.
- Duas abas do mesmo navegador: linhagem por aba (`TabLineage`) faz a segunda gravação virar conflito em vez de sobrescrever (achado da revisão). Marca também conferida dentro da função do banco.
- Conflito: painel com as duas versões no canvas; "manter a minha", "usar a da nuvem" (desfazível) ou "manter as duas"; a que sai vira versão "conflito".
- Sem a migration aplicada, o editor mostra "Nuvem pausada" (tabela inexistente = `nao_configurado`) e segue local.
- Mídia da biblioteca nas camadas de imagem adiada para o M2.3 (não cabia inteira nesta rodada).

Decisões do M2.3 (`docs/STUDIO_M2_3_MIDIA.md`):
- Mídia pelo editor só via Server Actions (`listStudioMediaAction`, `signStudioMediaAction`); a rota `/api/media/signed-urls` continua para o editor v1.
- Só os ids do documento são assinados, em lote; download com `fetch` CORS sem credenciais (compatível com COEP `credentialless`).
- Motor: `assetRevision` na chave de desenho das camadas de imagem + `RenderEngine.refreshAssets(ids)`; revisão 0 = chave idêntica (imagens douradas intactas).
- Exportar com imagem indisponível é recusado com o nome da camada; sem miniatura redimensionada no servidor (transformação do Supabase é paga).

Marcos concluídos:
- **S0** (05/12/2026) — pesquisa medida (ADR-007) + `StudioDocument v2` com migração v1 → v2, projeção v2 → v1 estrita, abrir/salvar JSON canônico; 9 testes novos em `tests/unit/studio-document.test.ts`. Branch `feature/studio-s0-documento-v2`.
- **M1** (05/12/2026) — motor de render: compositor WebGL2 (16 modos em shader, luz linear, sRGB/P3, grupos isolados, cache do fundo, resolução adaptativa), Worker com OffscreenCanvas e queda para a thread principal, exportação em blocos até 8K (PNG/JPG/WEBP), fotos até 8K, tela `/studio/motor` com medição na máquina do usuário; 22 testes unitários + `npm run test:gpu` (72 cenas douradas, paridade com 10 templates oficiais). Branch `feature/studio-m1-compositor`.
- **M2** (06/12/2026) — workspace profissional em `/studio/editor`: matriz única tela ↔ canvas (`src/lib/studio/workspace/viewport.ts`), zoom ancorado (Ctrl/⌘/Alt + roda, pinça, gestos do Safari), pan (Espaço, botão do meio, roda, Mão), réguas, guias, encaixe com medidas, painéis encaixáveis, paleta de comandos (Ctrl+K), atalhos personalizáveis (teclas das ferramentas futuras reservadas), menus de contexto, histórico visual ilimitado por comandos (`src/lib/studio/commands/*`, teto de 64 MiB), autosave e versões no IndexedDB. 18 testes unitários + `node tests/gpu/workspace.mjs` (23/23 no Chromium, inclui travas de marca para quem não é owner/admin). Medido em software (llvmpipe), 50 camadas: pan 44–51, arrasto 50–53, zoom 26–33 quadros/s; 10 mil comandos em 356 ms. Nuvem ficou para o M2.2. Detalhes: `docs/STUDIO_M2_WORKSPACE.md`. Branch `feature/studio-m2-workspace`, PR #151.
- **M2.2** (06/12/2026) — nuvem do editor: migration em arquivo `20261206120000_studio_projects.sql` (`studio_projects`, `studio_project_versions`, 3 funções, RLS) + `024_studio_projects.test.sql` (49 verificações); Server Actions; fila de sincronização pura com offline, espera crescente, conflito por versão e caixa de saída de versões; indicador "Salvo na nuvem · hh:mm", painel de conflito com comparação no canvas, aba "Na nuvem", selos e marcas de versão. 18 testes unitários novos (701 no total) + `node tests/gpu/workspace.mjs` 34/34 no Chromium (11 da nuvem). Detalhes: `docs/STUDIO_M2_2_NUVEM.md`. Branch `feature/studio-m2-2-nuvem`.
- **M2.3** (06/12/2026) — imagens da biblioteca no Editor PRO: seletor (Ctrl/⌘+Shift+K, busca, paginação, licença, teclado), camada na proporção original, Server Actions que listam e assinam só os ids do documento, cache de bitmaps (lotes, URL renovada, novas tentativas, ausente, teto de memória), motor redesenha só a camada quando a foto chega (revisão na chave de desenho, sem piscar), exportação recusa imagem indisponível. 14 testes unitários novos (760 no total) + `node tests/gpu/workspace.mjs` 51/51 no Chromium (17 de mídia com Storage de outra origem e pixels conferidos na tela e no PNG). Foto 8K na tela em 378–559 ms; arrasto com ela 59–60 quadros/s (software). Detalhes: `docs/STUDIO_M2_3_MIDIA.md`. Branch `feature/studio-m2-3-midia`.
