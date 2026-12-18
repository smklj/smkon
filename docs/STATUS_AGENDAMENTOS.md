# Status dos agendamentos — SMKON

Memória persistente das três frentes agendadas. Cada rodada começa do zero: **leia este arquivo e `docs/ARCHITECTURE_DECISIONS.md` antes de codar**, e atualize a seção da sua frente ao terminar (marco entregue, PR, testes reais, próximo passo exato). Pendências humanas vão só em `docs/PENDENCIAS_MANUAIS.md`.

Última atualização: 05/12/2026 — Fase 0 (sessão manual com o owner); Agendamento 2: A0.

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
| 4 — Integrador | :57 | `fix/integracao-*`, `chore/integrador-status` | `fix(integracao):` / `chore(integrador):` |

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
**Estado:** L0–L6 integrados na `main` (L5 via PR #164/#166 e L6 via PR #166; merges em 18/12/2026). A migration `20261213043000_store_funnel_events.sql` foi aplicada e verificada em staging e produção; prazo de retenção não aprovado e sem rotina de purga. A3 do Painel foi integrado via PR #165 em 18/12/2026; migrations A3 e A3.1 aplicadas em staging e produção, com `refund_due_at` presente e acesso público negado. L7 — recuperação de carrinho está pronta em PR #167, rebaseada sobre `main`, mas mantida em draft: opt-in desmarcado por padrão; recurso permanece desligado até domínio Resend verificado, configuração de secrets e validação da base legal e retenção pelo responsável. `CRON_SECRET` e `STORE_TOKEN_ENCRYPTION_KEY` já existem no Worker; Resend ainda não tem domínio cadastrado. **Próximo passo exato:** Marco **L4b — desconto Pix no servidor** (pequeno, adiado de novo nesta rodada porque o prompt agendado manda seguir a lista L0–L10): coluna `store_settings.pix_discount_percent` (migration só em arquivo + teste SQL) aplicada pela RPC `store_create_order` quando `payment_method = 'pix'`; `pricing.ts` anuncia o preço Pix em PDP/card/checkout e no `Offer` do JSON-LD só com o desconto configurado. **L7 — recuperação de carrinho abandonado** está implementada em PR #167, mas permanece em draft e desligada. Não mesclar nem aplicar a migration enquanto a retenção de 30 dias e a base legal não forem aprovadas pelo responsável; o domínio Resend ainda não está verificado.

O L2b (rodapé legal, navegação duplicada, tokens do cabeçalho) segue na fila: precisa de migration + dados do owner e não bloqueia o funil. Lista completa (P0/P1/P2 com arquivo:linha) em `docs/LOJA_L0_PESQUISA_E_AUDITORIA.md`; L1 em `docs/LOJA_L1_PDP.md`; L2 em `docs/LOJA_L2_LISTAGEM.md`; L3 em `docs/LOJA_L3_CARRINHO.md`; L4 em `docs/LOJA_L4_CHECKOUT.md`.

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

Decisões do L3 (12/12/2026, detalhes em `docs/LOJA_L3_CARRINHO.md`):
- "Trava de estoque real" = a sacola nunca passa do estoque lido agora no banco (`POST /api/store/cart` + `reconcileCart`), conferida ao carregar, ao abrir o drawer e na página; o "+" trava no máximo e diz por quê. **Sem reserva no carrinho**: com 70% de abandono, reservar prenderia estoque de quem não compra; a baixa continua atômica no pedido (`store_create_order`).
- Toda mudança (saiu da loja, esgotou, opção desativada, estoque menor, preço novo) é avisada em `role="status"`; nada muda em silêncio. Sem banco, a sacola fica como está e diz que não conseguiu conferir.
- Frete grátis vem de `store_settings.free_shipping_min_cents` (antes: R$ 299 fixo no código, diferente dos R$ 249 do padrão e do checkout); subtotal dos itens, como o servidor.
- Frete escolhido guarda o pacote para o qual foi cotado (`smkon_cart_shipping_v2`): mudou quantidade/item, a cotação some e a página recalcula com o mesmo CEP; "frete grátis" cai abaixo do mínimo.
- Cupom recolhido atrás de link (Baymard), conferido de novo no servidor quando o subtotal muda; abaixo do mínimo fica guardado com "faltam R$ X" e não vai ao pedido. O checkout deixou de cobrar sem o desconto em silêncio: cupom inválido → 409 `coupon_invalid`.
- React #418 (P0-7) resolvido na raiz: `useCart`/`useWishlist` devolvem a visão do servidor durante a hidratação (`useSyncExternalStore`), porque o Suspense da loja hidrata depois do provedor (afetava badge do cabeçalho, coração do card, carrinho e checkout).
- Sugestões: até 3 da mesma categoria, sem afiliado, sem esgotado e sem item da sacola; o score interno não entra.

Decisões do L4 (12/12/2026, detalhes em `docs/LOJA_L4_CHECKOUT.md`):
- **Sem Mercado Pago, sem pedido; sem Melhor Envio, sem pedido físico** (o frete seria a tabela de estimativa). `GET /api/store/checkout` informa só sim/não; sem token a tela mostra "Pagamentos aguardando configuração" e a API recusa (`503 payment_not_configured`) antes de criar pedido. Acabou o QR Pix ilustrativo (checkout e página do pedido).
- Entrega digital consertada de ponta a ponta: token cru só no e-mail; hash no banco; validade de 30 dias e 10 acessos gravados na aprovação; download pela página do pedido (cookie de acesso) ou pelo link do e-mail; origem = arquivo no bucket privado `digital-products` (só no diretório da organização do produto, URL assinada de 5 min), link https ou instruções.
- CEP pelo servidor (`/api/store/cep/[cep]`): o ViaCEP direto no navegador estava bloqueado pela CSP em produção.
- Uma regra de validação para tela e API (`src/lib/commerce/checkout-form.ts`), erro no blur, resumo + foco no primeiro campo inválido no envio.
- E-mail transacional (Resend via `fetch`) opcional e desligado até o owner decidir (custo zero); o download não depende dele.
- Pedido cancelado no painel (só `status`) não entrega nem manda e-mail, mesmo se pago depois; erro passageiro da RPC de confirmação responde 503 para o Mercado Pago reenviar (revisão do integrador). A RPC recusar aprovar pedido cancelado fica com o Painel (#156).
- Link do e-mail: GET só mostra o botão; o POST conta o acesso (verificador de link não gasta os 10 acessos).
- Desconto Pix no servidor ficou para o L4b (precisa mudar a RPC). Risco conhecido para o L9: acesso ao pedido (e agora aos downloads) por código + e-mail, sem código enviado por e-mail.

Decisões do L5 (13/12/2026, detalhes em `docs/LOJA_L5_FUNIL.md` e na nota de implementação do ADR-008):
- `revenue_channel` (de quem é a receita: `own`/`affiliate`/`media`) separado de `traffic_type` (de onde veio o visitante: `paid_media`, `social`, `email`...). Venda própria vinda de anúncio = `own` + `paid_media`.
- Atribuição: primeiro toque + último não direto, 30 dias, no aparelho (`smkon_attr_v1`); vai junto do pedido e o servidor valida de novo (`store_order_attributions`).
- Consentimento prévio e explícito para toda medição própria e UTMs; sem escolha, recusa ou GPC sem aceite, não há sessão, captura de origem nem envio. Marketing de terceiros exige consentimento separado e fica desligado por padrão. O prazo de retenção segue pendente; 13 meses é apenas proposta, sem purga automática.
- Valor, organização e canal nunca vêm do navegador; `purchase` só no webhook, uma vez por pedido. Falha de medição nunca bloqueia compra.
- O pedido e o `purchase` nunca guardam a sessão de navegação (o pedido identifica a pessoa); o passo "compra" conta pedidos e o valor é venda aprovada bruta (estorno fica no financeiro, A6).
- Risco anotado para L4b/Painel: recusa devolve estoque e a aprovação posterior do mesmo pedido não volta a baixar (RPC `store_confirm_payment`).
- Tabelas só de acréscimo, com gatilho que confere a organização; apagar produto/pedido não é travado (FK vira null, a venda continua no funil).

Decisões do L6 (13/12/2026, detalhes e fontes em `docs/LOJA_L6_SEO_PERFORMANCE.md`):
- A loja inteira estava `noindex` (herdava o `noindex` do layout raiz pela fusão rasa de metadados). Agora é indexável por padrão; `STORE_NOINDEX=1` tira tudo do índice (meta, robots.txt, sitemap).
- JSON-LD: `Product`/`Offer` ou `ProductGroup` com uma `Offer` por variação (`?variante=`); sem `brand` (não há campo de marca), sem `shippingDetails` (frete depende do CEP), sem JSON-LD em afiliado, demo e produto com eixos sem variação ativa; `aggregateRating` só com avaliação aprovada; devolução de 7 dias só em físico, sem afirmar quem paga o frete de volta (a página não diz).
- Listagem: base/tipo/categoria e paginação indexáveis com canonical próprio (muda o L2, que tirava página > 1); ordenação → canonical sem `ordem`; busca e facetas `noindex, follow` sem canonical.
- Portão de performance = navegador real com rede/CPU do perfil mobile do Lighthouse aplicadas (`tests/perf/store-budget.mjs`, workflow `store-perf.yml`); Lighthouse simulado roda como relatório informativo. PDP: LCP 6,4 s → 2,0 s (portão) e nota 67 → 86 (Lighthouse). Listagem/home ficam em ~3,8 s no Lighthouse simulado por causa do JS do framework, e em 1,2–1,5 s no navegador real; registrado sem esconder.
- Miniaturas da PDP só baixam depois da foto principal; banner de cookies vem no HTML do servidor (deixou de ser o LCP tardio da home); `getStoreSettings` com `cache`; rodapé sem prefetch do painel; fotos demo/hero recomprimidas (530–620 KB → 35–64 KB).
- Fora do escopo e anotado: CSS global do app e pré-carga da fonte Space Grotesk na loja (layout raiz); redimensionamento de foto real no upload (Painel).

Pendência conhecida fora da Loja: o job "Playwright · Build local" falha na `main` desde a Fase 0 (`auth.setup.mjs`, login QA). É prioridade do Integrador; a Loja não mexe.

Marcos concluídos:
- L0 (05/12/2026): pesquisa + auditoria + screenshots de referência (`docs/loja/l0/`) + script de captura (`tests/e2e/store/store-audit-screens.mjs`). Verificação: `typecheck` ok, `lint` ok, `test:unit` 634/634, `build` ok, `build:vinext` ok, `check:worker` OK (0,89 MB gzip).
- L1 (06/12/2026): PDP + verdade comercial (P0-1, P0-3, P0-4, P0-5, P0-6 na PDP, P1-1…P1-6, P1-8). Verificação: `typecheck` ok, `lint` ok, `test:unit` 648/648, `test:db` 36 arquivos ok (inclui `store_payment_terms.test.sql`), `build` ok, `build:vinext` ok, `check:worker` OK (0,90 MB gzip), `tests/e2e/store/store-pdp-l1-screens.mjs` com 61 verificações passando em 1440 e 390 px (CLS 0,000, zero erro de console). Revisão independente (`revisor-smkon`) feita; achados corrigidos no mesmo PR. Screenshots em `docs/loja/l1/`.
- L1b (06/12/2026): variações de produto e avaliações de compra verificada — migration `20261206130000_store_variants_reviews.sql` (prefixo ajustado de `20261206120000` para evitar colisão com `studio_projects`) + testes SQL (`store_variants_reviews.test.sql`), `src/lib/commerce/{variants,reviews,cart-lines}.ts`, `ProductVariants.tsx`, `ProductReviews.tsx`, `POST /api/store/reviews`, `OrderItemReview.tsx` e validação Playwright (`tests/e2e/store/store-pdp-l1b-screens.mjs`, screenshots em `docs/loja/l1b/`). Branch `feature/store-l1b-variacoes`.
- L2 (06/12/2026): card de produto, listagem com filtros combináveis em drawer, ordenação, trilha, paginação, estado vazio útil e home sem urgência falsa (P0-2, P0-6, P1-1, P1-9, P2-3…P2-5, P2-7, P2-8). Verificação: `typecheck` ok, `lint` ok, `test:unit` 776/776, `build` ok, `build:vinext` ok, `check:worker` OK (0,93 MB gzip), `tests/e2e/store/store-l2-listing-screens.mjs` 78 verificações ok em 1440 e 390 px (CLS 0,000, zero erro de console), regressão L1 (61 ok) e L1b ok. Screenshots em `docs/loja/l2/`. Branch `feature/store-l2-listagem`.
- L3 (12/12/2026): sacola em drawer e página `/loja/carrinho` refeitas (P0-7, P2-2 nas duas telas): conferência de estoque/preço, teto real de quantidade, barra de frete grátis da loja, cupom funcional, salvar para depois (favoritos), sugestões discretas, foco preso no drawer. Verificação: `typecheck` ok, `lint` ok, `test:unit` 796/796, `build` ok, `build:vinext` ok, `check:worker` OK (0,93 MB gzip), `tests/e2e/store/store-l3-cart-screens.mjs` 86 verificações ok em 1440 e 390 px (CLS 0,000, zero erro de console/hidratação). Screenshots em `docs/loja/l3/`. Branch `feature/store-l3-carrinho` (empilhada no L2).
- L4 (12/12/2026): checkout em uma página com validação amigável, CEP pelo servidor, prontidão honesta do pagamento, entrega digital automática (validade, limite, e-mail quando configurado) e bucket `digital-products` (migration só em arquivo). Verificação: `typecheck` ok, `lint` ok, `test:unit` 816/816, `test:db` 39 arquivos ok, `build` ok, `build:vinext` ok, `check:worker` OK (0,94 MB gzip), `tests/e2e/store/store-l4-checkout-screens.mjs` 86 verificações ok em 1440 e 390 px (CLS 0,000, zero erro de console/hidratação), regressão L3 86 ok. Screenshots em `docs/loja/l4/`. Branch `feature/store-l4-checkout` (empilhada no L3).
- L5 (13/12/2026): contrato `src/lib/analytics` (eventos, atribuição, consentimento, leitura do funil para o Painel), `POST /api/store/events`, disparos na PDP/sacola/checkout, `purchase` no webhook, UTMs gravadas no pedido, banner e preferências de cookies, política de privacidade com base legal; migration `20261213043000_store_funnel_events.sql` (só arquivo) + `store_funnel_events.test.sql`. Verificação: `typecheck` ok, `lint` ok, `test:unit` 837/837, `test:db` 40 arquivos ok (Postgres 16 local; 32 asserções do L5), `build` ok, `build:vinext` ok, `check:worker` OK (0,95 MB gzip), `tests/e2e/store/store-l5-funnel-screens.mjs` 87 verificações ok em 1440 e 390 px + API (CLS < 0,1, zero erro de console/hidratação). Revisão independente (`revisor-smkon`): sem bloqueante; 9 achados corrigidos no mesmo PR (pedido não guarda sessão, venda paga após recusa conta, segunda trava de consentimento no checkout, cookie malformado, service_role sem DELETE, entre outros). Screenshots em `docs/loja/l5/`. Branch `feature/store-l5-funil` (empilhada no L4).
- L6 (13/12/2026): metadados por página (robots, canonical, OG, título com modelo), JSON-LD `Product`/`ProductGroup`/`Offer`/`BreadcrumbList`/`Organization`/`WebSite`, sitemap com categorias e paginação, robots dinâmico, miniaturas adiadas, banner de cookies no HTML, orçamento de performance no CI. Verificação: `typecheck` ok, `lint` ok, `test:unit` 858/858, `build` ok, `build:vinext` ok, `check:worker` OK (0,96 MB gzip), `tests/e2e/store/store-l6-seo-screens.mjs` 62 verificações ok em 1440 e 390 px (CLS < 0,1, zero erro de console/hidratação; roda também no CI), regressão L1 61 ok, `tests/perf/store-budget.mjs` dentro do orçamento (PDP 2.040 ms, listagem 1.184 ms, home 1.456 ms, CLS 0). Revisão independente (`revisor-smkon`): 1 bloqueante (Offer InStock em produto sem variação ativa) e 6 achados corrigidos no mesmo PR. Sem migration. Screenshots em `docs/loja/l6/`. Branch `feature/store-l6-seo-performance` (empilhada no L5).

## Agendamento 2 — Painel de Controle
**Estado:** A0 integrado (#145). **A0.1** (integridade de pedidos e produtos) em PR aberto `feature/admin-a01-integridade-pedidos` (#156), migration `20261206234700_store_admin_order_transitions.sql` **só em arquivo**. **A1 — Central de Integrações** em PR empilhado sobre o #156 (#160), sem migration. **A2 — papéis e auditoria** entregue em 12/12/2026 na branch `feature/admin-a2-papeis-auditoria`, **PR empilhado sobre o A1** (#160), migration `20261212234700_admin_roles_audit.sql` **só em arquivo** (aplicar depois da A0.1). Ordem de merge: #156 → #160 → A2. **Próximo passo exato:** Marco **A3 — padrão de tabela** (busca, filtros, ordenação e paginação consistentes; números à direita em pt-BR e R$; truncamento elegante), começando pela aba Pedidos de `/admin/loja` (hoje lista os 100 mais recentes sem filtro) e reaproveitando o que o A2 criou na Auditoria (filtros na URL, paginação por id, `audit-table` com cartões no mobile). Criar `feature/admin-a3-*` a partir do A2 se ele ainda não estiver na `main`.

O que o A2 resolveu (12/12/2026):
- **Papéis com permissão por ação.** Matriz única em `src/lib/admin/permissions.ts` (12 ações × 6 papéis) espelhada em `public.role_permissions` (seed da migration; `tests/unit/admin-permissions.test.ts` falha se divergirem). Papéis: **Dono** (`owner`), **Administrador** (`admin`, tudo menos mudar papel), **Editor** (`analyst` no banco: conteúdo, Studio e evidências, como já era — o valor não mudou para não quebrar Studio/IA; **não** ganhou o catálogo da loja: ampliar privilégio de papel existente fica para decisão do owner), **Atendente** (`support`, novo: lê e muda pedidos, vê cliente, não vê receita), **Financeiro** (`finance`, novo: lista de pedidos sem dados do cliente, receita, pagamentos e trilha financeira; não muda pedido), **Leitor** (`viewer`).
- **No banco:** a linha de `store_orders` (com nome, e-mail, telefone e endereço) só é lida direto com `store.customers.read` (dono, administrador, atendente); o painel lista pedidos por `store_admin_list_orders` (security definer, `store.orders.read`, dados do cliente só com `customers.read`) e o resumo virou security definer com a mesma checagem. `public.member_can(org, permissão)` também é usado pela RLS de itens, pagamentos, eventos de envio, entregas digitais, cupons e configurações, por `store_admin_update_order` (atendente muda status) e por `create_invitation`. O resumo de pedidos devolve receita **nula** (não zero) para quem não tem `store.revenue.read`. `user_can` (só service role) confere o autor de escrita do servidor. A matriz é só leitura fora de migration (gatilho).
- **No servidor:** toda rota `/api/admin/*` passa por `requirePanelPermission` (`src/lib/admin/access.ts`); a catraca do A0 agora exige isso e proíbe `role === "..."` na rota. `/admin/loja` mostra só as abas do papel (atendente: Pedidos; financeiro: Pedidos e Vendas) e não busca o resto; sem permissão nenhuma, mensagem em vez da tela. Financeiro recebe pedidos sem nome/e-mail do cliente.
- **Auditoria de quem fez o quê:** ação nova `CREDENTIAL` só com metadados (provedor, conectada/trocada/removida, **nomes** dos campos; nunca valor, hash ou cifra) para Metricool, credenciais da loja e Mercado Livre (só conectar/desconectar — a renovação automática não entra). Gatilhos novos em cupons, configurações da loja e variações. Escrita do servidor com service role (produtos, cupons, configurações) passa o autor pelo cabeçalho `x-smkon-actor` (`createServiceClientAs`), aceito pelo banco **só** quando a chamada é service role; antes o autor ficava nulo. A troca do token do Metricool vai por `admin_set_metricool_credentials` (confere a permissão do autor e grava a trilha na mesma transação; se o banco ainda não tem a migration, cai no caminho antigo e avisa no log).
- **Tela `/admin/auditoria`:** filtros de período (dias no fuso de Brasília, fim inclusivo), ação (criação, edição, exclusão, mudança de status, troca de credencial, aprovação), entidade, pessoa e ID do registro; filtros na URL; paginação por id ("Carregar mais", sem repetir); detalhe dos campos alterados (antes → depois, sem `updated_at`); skeleton, vazio com ação, erro com "Tentar de novo"; cartões no mobile. Dados pessoais e segredos redigidos no banco (`audit_redact`) e de novo no servidor (`redactAuditData`, mesmo padrão conferido por teste). Financeiro vê só a trilha financeira e o papel do autor, não o e-mail. Link no topo de Administração e matriz "Papéis e permissões" (recolhível) gerada da mesma fonte.
- Membros e convites oferecem os 6 papéis com os nomes novos; `MEMBER_ROLES`/`INVITABLE_ROLES` derivam da matriz.

Toque fora do escopo (mínimo, registrado no PR): `src/lib/studio/cloud/types.ts` ganhou `support | finance` no tipo do papel (só tipo; `canWriteCloud` continua negando — sem isso o typecheck quebra porque o workspace pode ter os papéis novos). `src/lib/store/repository.ts`: `saveStoreSettings` aceita um cliente opcional (retrocompatível) para levar o autor à trilha. `src/lib/tenancy/members.ts` e `src/lib/invitations/token.ts`: listas de papéis derivadas da matriz.

Revisão independente (`revisor-smkon`) achou 2 bloqueios, corrigidos no mesmo PR: Financeiro lia dados do cliente pela RLS (agora só pela função, sem esses campos; teste 3d) e o Analista ganhava o catálogo só no app (removido). Também corrigido: `content_hash` volta a aparecer na trilha (prova da aprovação) e a inserção direta de evento de envio segue só owner/admin. Limites conhecidos (próximos marcos): o Atendente vê o total de cada pedido na lista; Mercado Livre na trilha sem autor e sem reconexão (rotas fora de `/api/admin`); `actor_role` é o papel atual do autor; redação não entra em arrays; `audit_server_actor` depende do `role=service_role` no JWT da chave `sb_secret_…` (conferir em staging — se não vier, o autor fica nulo, falha segura); `audit-screens.mjs` gera capturas mas não roda no job Playwright. Rotas fora de `/api/admin` (ex.: `api/integrations/mercado-livre/*`, `api/audience/*`) e páginas de outras áreas continuam com a checagem antiga owner/admin. Produtos não têm DELETE físico (arquivar = edição de `status`).

Verificação do A2 (saída real, 12/12/2026): `typecheck` ok; `lint` ok; `test:unit` 813/813 → ver PR (novos `admin-permissions.test.ts` e `admin-audit.test.ts`; catraca de rotas atualizada); `test:db` 40 arquivos ok (novo `admin_roles_audit.test.sql`, 54 verificações; `store_admin_order_transitions.test.sql` 6c/6d agora esperam recusa, PostgreSQL 16 local); `build` ok; `build:vinext` ok; `check:worker` OK (0,95 MB gzip). Visual: `tests/e2e/admin/audit-screens.mjs` renderiza `AuditLog` e `RolesPanel` reais com o CSS do app num harness Vite e passa 46/46 verificações em 1440 e 390 px (sem rolagem horizontal, controles com 40 px, filtros, validação inline, paginação, vazio, erro com retry, escopo do Financeiro, zero erro de console); capturas em `docs/admin/a2/`. A página autenticada `/admin/auditoria` **não foi vista** no navegador: sem conta QA (PENDÊNCIAS).

O que o A1 resolveu (12/12/2026):
- **Central de Integrações** em `/admin/integracoes` (link no topo de Administração e na Prontidão): 22 conectores em 10 grupos (núcleo, pagamento, frete, modelo de IA, redes, marketplaces, APIs do Studio, e-mail, analytics, observabilidade), cada um com estado honesto — "Conectado", "Pendente de credencial", "Valor inválido", "Desligado", "Sem integração" (Stripe, e-mail transacional, funil, Shopee/Shein: não existem no código e a tela diz isso) ou "No navegador" (Whisper). Regra pura em `src/lib/integrations/center.ts`.
- **Credenciais mascaradas:** segredo nunca mostra caractere (nem o final), só "•••••••• definida" e onde cadastrar (Secret do Worker, variável de build/GitHub Secret, variável do Worker ou credencial do workspace). Valores públicos mostram origem/prefixo. Teste unitário garante que nenhum valor de segredo sai do catálogo.
- **"Testar conexão" real** (`POST /api/admin/integrations/test`, owner/admin, limite de 10/min por pessoa em cada instância do Worker — o contador é em memória) para Supabase (health com a chave publicável e consulta com a chave de servidor), Mercado Pago (`GET /users/me`, mostra produção/sandbox), Melhor Envio (`GET /api/v2/me` no mesmo host da cotação), Gemini (lista de modelos com a chave no cabeçalho), gateway OpenAI-compatível (`/credits`; se não existir, avisa que a chave só é conferida na primeira chamada, sem fingir validação), Metricool (lista as contas com a credencial cifrada do workspace) e destino de logs (registro de teste). Sem credencial, não há botão: aparece o motivo. Mercado Livre e Hotmart não têm teste avulso (OAuth/webhook de entrada) e mostram a última sincronização/evento.
- **Metricool conectável pela tela:** `PUT /api/admin/integrations/metricool` valida por campo, confere o token no Metricool antes de salvar (nada inválido é gravado), cifra em envelope AES-256-GCM amarrado ao workspace/blog, grava por `metricool_set_credentials` e sincroniza as contas. Token em campo de senha, nunca pré-preenchido nem devolvido.
- **ADR-005:** "Vercel AI Gateway" virou "gateway OpenAI-compatível" na Prontidão e na Central; `AGENT_MODEL_AUTH=oidc` agora é "Valor inválido" (antes contava como credencial pronta). Área 08 do modelo operacional cita Cloudflare, não Vercel.
- **Loja:** o "Status dos Provedores Integrados" com "Ativo" fixo saiu de `StoreAdminClient.tsx`; a aba mostra o estado real de Mercado Pago e Melhor Envio (calculado no servidor, só para owner/admin) com link para a Central. Catraca `status-de-provedor-fixo` 1→0.

Achados registrados para outras frentes (não alterados aqui):
- Loja: sem `MERCADO_PAGO_ACCESS_TOKEN`, `createPixPayment` devolve um Pix simulado com QR fictício e o checkout segue (`isSimulation`). A Central avisa; decidir no L4 se a loja deve recusar o checkout em produção sem token.
- Loja: `MELHOR_ENVIO_SANDBOX` está no `.env.example`, mas `calculateShipping` nunca recebe `isSandbox` (sempre produção).
- Loja/PENDÊNCIAS: a linha do Mercado Pago na seção da Loja cita `/api/webhooks/mercado-pago`; a rota real é `/api/webhooks/mercadopago`.

Verificação do A1 (saída real, 12/12/2026): `typecheck` ok; `lint` ok; `test:unit` 787/787 (novos `integration-center.test.ts` e `integration-connection-test.test.ts`, `readiness.test.ts` atualizado para o ADR-005); `build` ok; `build:vinext` ok; `check:worker` OK (0,94 MB gzip). `test:db`: não se aplica (sem migration). Visual: `tests/e2e/admin/integrations-center-screens.mjs` renderiza os componentes reais com o CSS do app num harness Vite e passa 32/32 verificações em 1440 e 390 px (sem rolagem horizontal, zero erro de console, botões e inputs com 40 px, teste com sucesso e com recusa, validação inline e erro do servidor no campo, estado de erro com "Tentar de novo"); capturas em `docs/admin/a1/`. A página autenticada `/admin/integracoes` **não foi vista** no navegador: sem conta QA (PENDÊNCIAS).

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
- **A0.1** (06/12/2026) — integridade de pedidos e produtos. Branch `feature/admin-a01-integridade-pedidos` (#156, aberto).
- **A1** (12/12/2026) — Central de Integrações & Contas. Branch `feature/admin-a1-integracoes` (empilhado sobre o #156).

## Agendamento 3 — Content Studio
**Estado:** S0 (#146), M1 (#150), M2 (#151) e M2.2 (#152) integrados na `main` em 06/12/2026 (migration do M2.2 **só em arquivo**; aplicar exige autorização do owner). **M2.3 — imagens da biblioteca no editor** na branch `feature/studio-m2-3-midia`, **PR #161** (aberto em 12/12/2026: a rodada de 06/12 fez o push mas não abriu o PR; a de 12/12 refez a bateria, passou pelo `revisor-smkon` e corrigiu os achados). Aguarda Integrador e merge pelo owner; sem migration. Plano em vigor: "Studio PRO" (M1 a M12) do plano v2.

**Próximo passo exato:** **M3 — camadas e máscaras pro**, em branch nova `feature/studio-m3-*` a partir da `main` (ou empilhada sobre `feature/studio-m2-3-midia`, PR #161, se o M2.3 ainda não tiver entrado — o M3 usa o cache de mídia para as máscaras). Ordem sugerida, entregando completo o que couber: (1) máscara de pixel (`LayerMask` já existe no v2: passe no shader do compositor + bitmap pelo `MediaBitmapCache`, que já inclui máscaras em `documentAssetIds`), com inverter/desligar e pintura em M5; (2) máscara de recorte (clipping) entre camadas vizinhas; (3) estilos de camada (sombra, contorno, brilho, sobreposição de cor) como passes; (4) travas por propriedade. Atualizar o aviso honesto do `plan.ts` ("Máscara … ainda não é aplicada") só quando o passe existir, com imagem dourada nova (ADR-009).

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
- **M2.3** (06/12/2026) — imagens da biblioteca no Editor PRO: seletor (Ctrl/⌘+Shift+K, busca, paginação, licença, teclado), camada na proporção original, Server Actions que listam e assinam só os ids do documento, cache de bitmaps (lotes, URL renovada, novas tentativas, ausente, teto de memória), motor redesenha só a camada quando a foto chega (revisão na chave de desenho, sem piscar), exportação recusa imagem indisponível. 15 testes unitários novos (761 no total) + `node tests/gpu/workspace.mjs` 53/53 no Chromium (19 de mídia com Storage de outra origem, pixels conferidos na tela e no PNG, foco/Tab do seletor). Foto 8K na tela em 355–559 ms; arrasto com ela mediana 59 quadros/s (software). Revisão de 12/12: escolher de novo após falha, só `kind = image` (filtro opcional em `src/lib/media/repository.ts`), foco do seletor, prévias do motor. Detalhes: `docs/STUDIO_M2_3_MIDIA.md`. Branch `feature/studio-m2-3-midia`, PR #161.


Nota de CI (18/12/2026): as instalações temporárias do Playwright/Lighthouse foram fixadas em `ws@^8.23.1` para corresponder ao override do projeto porque o registry retornou 404 para `ws@8.23.4`; os workflows serão reexecutados após esta atualização.