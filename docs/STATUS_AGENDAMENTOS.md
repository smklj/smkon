# Status dos agendamentos — SMKON

Memória persistente das três frentes agendadas. Cada rodada começa do zero: **leia este arquivo e `docs/ARCHITECTURE_DECISIONS.md` antes de codar**, e atualize a seção da sua frente ao terminar (marco entregue, PR, testes reais, próximo passo exato). Pendências humanas vão só em `docs/PENDENCIAS_MANUAIS.md`.

Última atualização: 05/12/2026 — Fase 0 (sessão manual com o owner).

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
| 3 — Content Studio | :07 | `feature/studio-*` | `feat(studio):` / `fix(studio):` |
| 1 — Loja Virtual | :27 | `feature/store-*` | `feat(store):` / `fix(store):` |
| 2 — Painel de Controle | :47 | `feature/admin-*` | `feat(admin):` / `fix(admin):` |

Escalonados 20 min para não disputarem o mesmo `main`. Com rodadas a cada hora, **uma rodada pode começar enquanto a anterior da mesma frente ainda está aberta**: antes de criar branch, confira se já existe `feature/<frente>-*` com commit há menos de 90 min e, se existir, continue nela (sem force-push) em vez de abrir outra; nunca abra dois PRs para o mesmo marco.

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
**Estado:** L1 entregue em 06/12/2026 (branch `feature/store-l1-pdp`, PR empilhado sobre o L0 #147, aguardando revisão). **Próximo passo exato:** Marco **L1b — variações e avaliações verificadas**, em `feature/store-l1b-variacoes` (a partir da L1 enquanto ela não for mergeada). Ordem:
1. Migration só em arquivo: `product_variants` (produto, opções tipo cor/tamanho, SKU próprio, preço, estoque, imagem; RLS por `organization_members`) e `product_reviews` (só de pedido pago: `order_item_id` obrigatório, nota 1–5, texto, moderação `pending/approved/rejected`), com testes SQL.
2. Repositório + regras puras (`src/lib/commerce/variants.ts`: combinação válida, estoque/preço/imagem por variante; `src/lib/commerce/reviews.ts`: média só com avaliação aprovada) com testes.
3. PDP: seletor de variação como botões (não dropdown), indisponível riscado, foto troca com a variante; bloco de avaliações só quando houver avaliação aprovada (sem estrela vazia nem nota inventada). Carrinho e checkout levando o `variant_id`.
Depois: L2 (cards, listagem e home: P0-2, P0-6 no card, P0-8, P1-7, P1-9, P2-*).

Lista completa (P0/P1/P2 com arquivo:linha) e plano por marco em `docs/LOJA_L0_PESQUISA_E_AUDITORIA.md`. O que o L1 resolveu: `docs/LOJA_L1_PDP.md`.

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

Pendência conhecida fora da Loja: o job "Playwright · Build local" falha na `main` desde a Fase 0 (`auth.setup.mjs`, login QA). É prioridade do Integrador; a Loja não mexe.

Marcos concluídos:
- L0 (05/12/2026): pesquisa + auditoria + screenshots de referência (`docs/loja/l0/`) + script de captura (`tests/e2e/store/store-audit-screens.mjs`). Verificação: `typecheck` ok, `lint` ok, `test:unit` 634/634, `build` ok, `build:vinext` ok, `check:worker` OK (0,89 MB gzip).
- L1 (06/12/2026): PDP + verdade comercial (P0-1, P0-3, P0-4, P0-5, P0-6 na PDP, P1-1…P1-6, P1-8). Verificação: `typecheck` ok, `lint` ok, `test:unit` 648/648, `test:db` 36 arquivos ok (inclui `store_payment_terms.test.sql`), `build` ok, `build:vinext` ok, `check:worker` OK (0,90 MB gzip), `tests/e2e/store/store-pdp-l1-screens.mjs` com 61 verificações passando em 1440 e 390 px (CLS 0,000, zero erro de console). Revisão independente (`revisor-smkon`) feita; achados corrigidos no mesmo PR. Screenshots em `docs/loja/l1/`.

## Agendamento 2 — Painel de Controle
**Estado:** não iniciado. **Próximo passo exato:** Marco A0 — inventário tela a tela de `src/app/(app)/painel/**` e `src/app/(app)/admin/**` (rota, estados loading/empty/error presentes ou não, ações destrutivas sem confirmação, botões sem handler real, dados mockados) registrado nesta seção como checklist. Depois: A1 Central de Integrações & Contas (status real por conector, "Testar conexão", indicação da variável da Cloudflare; inclui trocar o rótulo "Vercel AI Gateway", ADR-005) → A2 padronização de tabela (busca, filtro, ordenação, paginação, números à direita em `pt-BR`/R$) → A3 formulários com validação inline e prevenção de duplo clique → CRUDs ligados à mesma fonte da loja (produtos/variações/estoque, pedidos/status, clientes, cupons, banners, configurações), um por rodada.

Decisões de pesquisa: (vazio)
Marcos concluídos: (vazio)

## Agendamento 3 — Content Studio
**Estado:** não iniciado. **Próximo passo exato:** Marco S0 — pesquisa registrada (Web + GitHub) confirmando ADR-007 com medições (tamanho de bundle cliente, licença de cada modelo ONNX), e desenho do `StudioDocument v2` com migração v1 → v2 (ADR-004, aguardando confirmação do owner; enquanto não vier, seguir a proposta sem apagar o editor atual). Depois os 5 marcos da diretriz, nesta ordem, um por vez e 100% testado antes do próximo: M1 motor core + workspace → M2 recorte/borracha/limpeza/seleções/crop → M3 cor, efeitos e tipografia → M4 timeline multipista → M5 áudio, legendas, presets sociais e exportação MP4/WebM.

Regras fixas da frente: todo motor novo entra por `dynamic(ssr:false)` e em `CLIENT_ONLY_STUDIO_MODULES`; `npm run check:worker` precisa continuar OK; COOP/COEP já ativos em `/studio` e `/admin/studio` (confira `crossOriginIsolated` no navegador antes de usar `SharedArrayBuffer`); `@imgly/background-removal` e modelos RMBG da Bria vetados por licença.

Decisões de pesquisa: ver ADR-007.
Marcos concluídos: (vazio)
