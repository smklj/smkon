# Decisões de arquitetura (ADR) — SMKON

Fonte única das decisões estruturais que os três agendamentos (Loja, Painel, Content Studio) **não podem desfazer** sozinhos. Mudar uma decisão aceita exige um ADR novo que a substitua, com o motivo, e aviso ao owner.

Formato: contexto → decisão → consequências → como verificar. Status: `Aceita`, `Proposta` (aguarda o owner) ou `Substituída por ADR-NNN`.

---

## ADR-001 — Hospedagem: Cloudflare Workers (vinext); Vercel desativada
**Status:** Aceita (05/12/2026, diretriz do owner)

**Contexto.** O projeto saiu da Vercel. Já existia no repositório uma base Cloudflare: `vinext` (reimplementação da API do Next.js 16 sobre Vite, mantida pela Cloudflare, MIT, 1.0 em 28/09/2026), `cloudflare.config.ts` (CLI `cf`), `cloudflare/worker.ts` (fetch + `scheduled`) e o workflow `.github/workflows/cloudflare-deploy.yml`. O worker `smkon` existe na conta (criado em 02/12/2026, último deploy em 04/12/2026).

**Decisão.**
- Produção = Cloudflare Worker `smkon`, build `npm run build:vinext`, deploy `npx cf deploy --prebuilt` pelo workflow "Cloudflare Deploy" no push da `main`.
- `compatibilityDate: 2026-12-02`. Para datas ≥ 2026-08-04, `nodejs_compat` e `nodejs_compat_v2` já vêm ligados por padrão (changelog Cloudflare de 04/08/2026), então `node:crypto` (usado em `src/lib/agents/worker/auth.ts` e no rate limit) funciona sem flag.
- `next build` continua no CI como verificação de compatibilidade com o Next.js real (o código é escrito contra a API do Next 16), mas **não** é o artefato de produção.
- Cron diário do worker de agentes: Cron Trigger do Worker (`17 11 * * *`), não mais Vercel Cron. `vercel.json` removido.
- Logs: `console` estruturado (Workers Observability, `traces.headSamplingRate = 0.1`) + `LOG_DRAIN_URL` opcional; `waitUntil` vem do `ExecutionContext` publicado pelo vinext em `globalThis[Symbol.for("__cloudflare-context__")]`.
- IP do cliente: `CF-Connecting-IP` (definido pela borda) antes de `X-Forwarded-For`.

**Consequências.** Nada de `@vercel/*`, Vercel KV/Blob/Analytics/Speed Insights/Cron/Image Optimization. Bindings (R2/KV/D1) só entram por ADR. Limite do plano Free: 3 MB gzip por Worker (ver ADR-002).

**Verificar.** `npm run build:vinext && npm run check:worker`; `grep -ri vercel src` só pode achar o adaptador de modelo (ADR-005).

## ADR-002 — Bundle do servidor sem WASM/ONNX e sem libs de navegador do Studio
**Status:** Aceita (05/12/2026)

**Contexto.** Antes desta decisão o SSR do Worker levava o worker do Whisper (transformers.js + ONNX Runtime, ~536 KB) e o Mediabunny (~746 KB): 1,25 MB gzip. Não executavam no servidor, mas pesavam no upload e no limite do Worker.

**Decisão.**
1. Todo módulo do Content Studio que depende de API de navegador (WebCodecs, OffscreenCanvas, WebGPU, Web Workers, WASM) é carregado com `next/dynamic(..., { ssr: false })` a partir de um Client Component.
2. Como o Vite ainda compila o alvo do import dinâmico no ambiente de servidor, `vite.config.ts` (plugin `smkon:stub-client-only-studio-on-server`) troca esses módulos por stubs nos ambientes `rsc`/`ssr`. Lista em `CLIENT_ONLY_STUDIO_MODULES`. **Todo novo motor do Studio entra nessa lista.**
3. Modelos e WASM são baixados sob demanda pelo navegador: do próprio app (`public/vendor/*`, até 25 MiB por arquivo no Workers Assets), de R2 com CORS (`NEXT_PUBLIC_ORT_CDN_URL`) ou de CDN confiável (jsDelivr, Hugging Face) como fallback.
4. Guarda automático: `scripts/check-worker-bundle.mjs` (`npm run check:worker`), no CI e antes do deploy. Falha se houver `.wasm` no bundle do servidor, runtime ONNX, FFmpeg.wasm ou `@imgly/background-removal` no código do servidor, ou gzip acima de 3 MB (`WORKER_GZIP_BUDGET_BYTES`).

**Resultado medido (05/12/2026).** Worker de 1,25 MB → **0,90 MB gzip**, sem ONNX e sem Mediabunny no servidor; o cliente continua com o chunk do Mediabunny e o worker do Whisper.

**Verificar.** `npm run build:vinext && npm run check:worker` → "Guarda do bundle do Worker: OK."

## ADR-003 — Isolamento de origem (COOP/COEP) só no Content Studio
**Status:** Aceita (05/12/2026)

**Contexto.** `SharedArrayBuffer` (WASM multithread: ONNX com threads, FFmpeg.wasm `core-mt`) exige `crossOriginIsolated`. Antes, `Cross-Origin-Opener-Policy: same-origin` era aplicado **a todas as rotas**, inclusive loja e checkout, o que pode quebrar popups de pagamento (Mercado Pago/Stripe), login social e pixels.

**Decisão.**
- Global (`securityHeaders()`): **sem** COOP e **sem** COEP.
- `/studio`, `/studio/*`, `/admin/studio`, `/admin/studio/*`: `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: credentialless` (`studioIsolationHeaders()`, `STUDIO_ISOLATED_SOURCES`).
- `credentialless` e não `require-corp`: imagens e mídia de terceiros sem CORP continuam carregando (sem cookies); URLs assinadas do Supabase Storage não dependem de cookie.
- Scripts em `/_next/static/*` recebem `COEP: credentialless` + `CORP: same-origin` (`next.config.ts` e `public/_headers`, porque no Workers os estáticos saem direto do binding ASSETS). Um Web Worker criado por página isolada é recusado se o script dele não tiver COEP compatível. COEP não tem efeito em JS/CSS comum: nenhuma página da loja fica isolada por isso.
- CSP sem `vercel.live`; `frame-src 'none'`.

**Verificado no workerd (`vite preview`, 05/12/2026):** `/loja` e `/loja/checkout` sem COOP/COEP; `/studio` e `/admin/studio` com os dois; `/_next/static/workers/*.js` com COEP + CORP.

**Verificar.** `tests/unit/studio-isolation-headers.test.ts`; no navegador, em `/studio`: `crossOriginIsolated === true`; em `/loja`: `false`.

## ADR-004 — Content Studio: evoluir o motor próprio, não começar do zero
**Status:** Proposta (aguarda confirmação do owner)

**Contexto.** A diretriz de 05/12/2026 pede "reconstruir do zero arquiteturalmente". O repositório já tem, testado e em produção: documento de cena serializável (`SceneDocument v1`, `src/lib/scene/*`, F1), editor de camadas (F2), templates (F3), editor de vídeo com WebCodecs + Mediabunny 1.66.5 (F4), ajustes automáticos Planner → Executor → Verifier (F5) e a Fábrica R1–R6. As regras permanentes do projeto mandam preservar o que funciona.

**Proposta.** Tratar "do zero" como **refundação do núcleo**, não como descarte: o Marco 1 do Agendamento 3 define o `StudioDocument v2` (camadas com buffer, máscara, pilha de ajustes não destrutivos, grupos, keyframes; matriz única tela↔canvas; histórico por Command Pattern) com **migração automática v1 → v2** e testes de ida e volta. As telas atuais seguem funcionando até a v2 cobrir o mesmo escopo.

**Desenho entregue no Marco S0 (05/12/2026, segue Proposta).** `src/lib/studio/document/` define o `StudioDocument v2`: página como árvore de nós (camadas v1 inalteradas + grupos), `blendMode` real (16 modos CSS/Canvas), pilha de ajustes não destrutivos e máscara como bitmap da biblioteca. A validação reaproveita o `parseSceneDocument` do v1 (grupos abertos em ordem de pintura), então as regras do v1 continuam únicas. `migrateSceneToStudio` (v1 → v2, sem perda), `projectStudioToScene` (v2 → v1 só quando visualmente idêntico, senão lista os motivos), `openStudioDocument`/`parseStudioJson` (abre v1 ou v2) e `serializeStudioDocument` (texto canônico). Detalhes e o que fica para M1–M4: `docs/STUDIO_S0_PESQUISA_E_DOCUMENTO_V2.md`. A publicação continua recebendo a projeção v1 (`content_hash` inalterado).

**Restrições que não mudam:** motor próprio (sem SDK licenciado, sem Remotion, sem CapCut como motor, CLAUDE.md regra 8); custo zero (regra 9); licenças só permissivas (MIT/Apache/BSD/MPL para dependência; AGPL e Elastic nunca).

## ADR-005 — Modelo de IA sem dependência de runtime da Vercel
**Status:** Aceita em parte (05/12/2026); remoção do adaptador fica para o Agendamento 2

**Contexto.** `src/lib/agents/executor/*` e `src/lib/ai/*` falam com o Vercel AI Gateway (`ai-gateway.vercel.sh`). Com `AGENT_MODEL_AUTH=oidc` dependiam do token OIDC que só a Vercel injeta (`x-vercel-oidc-token`): **isso não existe na Cloudflare**. Com `GEMINI_API_KEY`, o código já chama o Gemini direto na conta Google (decisão do owner de 22/11/2026).

**Decisão.** Na Cloudflare o caminho suportado é `GEMINI_API_KEY` (direto). O adaptador do AI Gateway continua só como cliente HTTP OpenAI-compatível com `AI_GATEWAY_API_KEY` (não é acoplamento de hospedagem), mas o modo OIDC está documentado como indisponível. O Agendamento 2 (Central de Integrações) troca o rótulo "Vercel AI Gateway" por "gateway OpenAI-compatível" e avalia o Cloudflare AI Gateway (tem camada grátis) como substituto, por ADR.

## ADR-006 — Contratos compartilhados entre as três frentes
**Status:** Aceita (05/12/2026)

| Contrato | Dono | Quem consome | Regra |
|---|---|---|---|
| Banco (`supabase/migrations`, RLS) | quem cria a tabela | todas | Migration nova só em arquivo + teste SQL; aplicar remoto só com autorização (skill `smkon-migration`) |
| Catálogo/estoque/pedidos/cupons (`src/lib/store/*`, `src/lib/commerce/*`) | Agendamento 1 (Loja) | Painel (CRUD), Studio (preço/produto no criativo) | Mudança de schema retrocompatível; o Painel não cria segunda fonte de dados |
| Integrações e segredos (`src/lib/integrations/*`, `src/lib/readiness/*`) | Agendamento 2 (Painel) | Loja e Studio | Toda integração nova aparece na Central de Integrações com status honesto e "Testar conexão" |
| Documento de cena/estúdio (`src/lib/scene/*`) | Agendamento 3 (Studio) | Fábrica, publicação | Versão no documento; migração automática entre versões |
| Publicação (`src/lib/publication/*`) | — (congelado) | Studio, agentes | Nunca publica sem aprovação da versão exata (`content_hash`) |
| Headers/CSP (`src/lib/http/security-headers.ts`) | Fase 0 | todas | COOP/COEP só via ADR-003 |
| `package.json`, `.env.example`, `next.config.ts`, `vite.config.ts` | compartilhado | todas | Mudanças mínimas e aditivas; `.env.example` sempre em dia com o que vai para Cloudflare Secrets |

## ADR-007 — Bibliotecas candidatas do Content Studio (pesquisa de 05/12/2026, medida no Marco S0)
**Status:** Proposta — cada uma é confirmada (licença, tamanho, desempenho medido) no marco em que entrar. Medições (npm + esbuild min/gzip, API do Hugging Face) e método em `docs/STUDIO_S0_PESQUISA_E_DOCUMENTO_V2.md`.

| Área | Candidata | Licença | Medido em 05/12/2026 | Situação |
|---|---|---|---|---|
| Canvas 2D / cena interativa | Konva 10.13 Core seletivo (+ `react-konva` 19.3) | MIT | 44 KB gzip seletivo; 59 KB completo; 103 KB com react-konva | M1: Canvas 2D próprio + Konva Core só para hit-test/transformer |
| Canvas / filtros | Fabric.js 7.4 | MIT | 90 KB gzip | **Não entra** (modelo de objetos duplicado) |
| Composição GPU | PixiJS 8.23 (WebGL/WebGPU) | MIT | 275 KB gzip | Só se o preview de vídeo do M4 exigir; ajustes do M3 em WebGL2 próprio |
| Vídeo (demux/mux/encode) | Mediabunny 1.66.5 + WebCodecs | MPL-2.0 | já em uso | **Mantido** |
| Vídeo (fallback) | FFmpeg.wasm (`@ffmpeg/core` 0.12.10) | **GPL-2.0-or-later** | WASM 30,7 MiB | **Não usar** (licença e > 25 MiB) |
| Runtime ONNX | onnxruntime-web 1.31.1 | MIT | JS 111 KB gzip; WASM 14,2 MiB (simd-threaded), 28,2 MiB (jsep/WebGPU) | jsep vai para R2/CDN |
| Segmentação leve | MediaPipe tasks-vision 1.3.0 | Apache-2.0 | JS 44 KB gzip; WASM 14,2 MiB | Alternativa ao MODNet para pessoa |
| Transcrição | transformers.js 4.3.2 + Whisper (ONNX) | Apache-2.0 | já em uso | **Mantido** (R3) |
| Recorte de fundo | MODNet (`Xenova/modnet`, quantizado) | Apache-2.0 | 6 MiB | **Candidato principal M2** |
| Recorte de fundo | BiRefNet lite (`onnx-community/BiRefNet_lite-ONNX`, fp16) | MIT | 109 MiB | Qualidade alta, só sob demanda do CDN |
| Recorte de fundo | `@imgly/background-removal`; ISNet ONNX; RMBG-1.4/2.0 (Bria) | AGPL-3.0; AGPL-3.0; não comercial | — | **Vetados** |
| Inpainting | Telea/PatchMatch próprios em TS (padrão); LaMa int4/int8 (`othytenk/lama-int4-int8`) | — ; Apache-2.0 | 0 ; 35 MiB | M2; LaMa fp32 (198 MiB) só opcional; `opencv/inpainting_lama` sem licença declarada → não usar |
| Seleção por clique | SlimSAM (`Xenova/slimsam-77-uniform`) | Apache-2.0 | — | Candidato M2 |
| Referência de arquitetura | OpenCut, OmniClip, WebCut, MiniPaint, Filerobot, DiffusionStudio | variadas | — | Só ideias; nenhum código copiado |

## ADR-008 — Contrato de funil e atribuição entre Loja, Studio e Painel
**Status:** Aceita (05/12/2026, plano v2 aprovado pelo owner)

**Decisão.**
- Módulo compartilhado `src/lib/analytics` (dono: Loja; consumidor: Painel). Eventos com nome fixo: `view_item`, `add_to_cart`, `begin_checkout`, `purchase`, cada um com `occurred_at`, `session_id`, `product_id`/`order_id` quando houver, `revenue_channel` ∈ {`own`, `affiliate`, `media`} e as UTMs da visita.
- UTMs (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) capturadas na primeira página, guardadas na sessão do visitante e gravadas no pedido. Peças do Studio usam `utm_medium=social` e `utm_content=<id da peça>`.
- Consentimento prévio e explícito antes de qualquer medição (inclusive analytics próprio) ou pixel/analytics de terceiros. A medição própria e o marketing de terceiros são categorias separadas; ambas ficam desligadas até autorização específica.
- Receita nunca mistura estados (prevista, aprovada, liquidada, cancelada, paga) nem canais (`own`, `affiliate`, `media`).
- Mudança de nome de evento ou de campo exige ADR novo e migração retrocompatível; o Integrador bloqueia PR que quebre o contrato.

**Implementação (Loja L5, 13/12/2026 — detalha sem mudar nomes).** Código em `src/lib/analytics/` (`events.ts` contrato, `attribution.ts`, `consent.ts`, `funnel.ts` leitura pura para o Painel, `server.ts` gravação/leitura, `browser.ts` navegador); tabelas `store_funnel_events` e `store_order_attributions` (migration `20261213043000`, só em arquivo). Definições:
- `revenue_channel` é a **natureza da receita** (`own` = produto vendido pela loja; `affiliate` = produto externo/comissão; `media` reservado, a loja não produz). A **origem do visitante** é outra coluna, `traffic_type` ∈ {`paid_media`, `social`, `email`, `affiliate`, `organic_search`, `referral`, `direct`, `unknown`}: venda própria vinda de anúncio = `own` + `paid_media`.
- Atribuição: primeiro toque + último toque não direto, janela de 30 dias; navegação interna não é toque. O pedido grava os dois (`store_order_attributions`, **sem `session_id`**); `purchase` herda o último e também não tem sessão (o pedido identifica a pessoa). O passo "compra" do funil conta pedidos; valor = vendas aprovadas, bruto (estorno fica no financeiro).
- `view_item`, `add_to_cart`, `begin_checkout` vêm do navegador por `POST /api/store/events`, mas organização, valor e canal são lidos do catálogo no servidor. `purchase` só nasce no webhook, na aprovação, uma vez por pedido (`event_id` derivado do pedido + índice único); `value_cents` = total pago.
- Consentimento: medição própria e UTMs só após consentimento prévio e explícito. Marketing de terceiros exige consentimento separado e permanece desligado por padrão. Sem escolha, recusa ou GPC sem autorização explícita, nenhuma sessão, UTM ou evento de medição é coletado; `purchase` só é registrado se o pedido tiver `measurement_consent = true`. Retenção: 13 meses é apenas proposta pendente de validação; não há prazo aprovado nem rotina de purga ativa.
- Leitura do Painel: `readFunnelRows` (cliente da sessão, RLS owner/admin/analyst) + `aggregateFunnel`.

## ADR-009 — Motor de render do Studio: compositor WebGL2 próprio
**Status:** Aceita (05/12/2026, Marco M1 do Studio PRO; decisão de rodada agendada, registrada no PR)

**Contexto.** O plano "Studio PRO" pede compositor WebGL2 (PixiJS 8 ou próprio) com camadas em textura, os 16 modos de mesclagem em shader, luz linear, sRGB/Display P3, blocos até 8K e OffscreenCanvas em Worker. O S0 mediu o PixiJS 8 em 275 KB gzip e propunha Canvas 2D + Konva para o M1 (plano anterior, substituído pelo plano v2).

**Decisão.**
- Compositor **próprio** em WebGL2 (`src/lib/studio/render/*`), sem dependência nova: os 16 modos não existem prontos no PixiJS (só via filtros extras) e a composição pré-multiplicada, o cache do fundo e a exportação em blocos precisam de controle fino. Custo: 23,6 KB gzip + Worker 7,4 KB gzip, só no cliente.
- **Uma fonte de verdade das fórmulas**: `blend.ts`/`color.ts` (referência em CPU) e `shaders.ts` (GLSL) espelhados; a folha dourada sai da referência e o teste de GPU (`npm run test:gpu`) compara o WebGL2 com ela.
- Camadas rasterizadas pelo **mesmo SVG do editor v1** (`renderPageSvg` com `viewBox`/`pixelSize` aditivos): paridade medida com os templates oficiais.
- Espaço de trabalho padrão **sRGB** (paridade com CSS/editor v1/Photoshop); luz linear opcional (exige `EXT_color_buffer_float`).
- Worker + `OffscreenCanvas` quando houver; senão thread principal, mesma interface. Entra por `dynamic(ssr:false)` e `CLIENT_ONLY_STUDIO_MODULES` (ADR-002).

**Consequências.** M2 (workspace) usa `RenderEngine` e a matriz de `affine.ts`; M3 (máscaras) e M6 (ajustes) entram como passes no mesmo shader/plano — até lá o plano emite aviso honesto. Mudança de fórmula exige regravar a folha (`node tests/golden/studio/generate.ts`) e explicar no PR.

**Verificar.** `npm run test:unit` (folha dourada na CPU) e `npm run test:gpu` (WebGL2 num navegador real: 72 cenas, paridade com os templates oficiais).

## ADR-010 — Workspace do Studio: histórico por comandos e persistência local primeiro
**Status:** Aceita (06/12/2026, Marco M2 do Studio PRO; decisão de rodada agendada, registrada no PR)

**Contexto.** O M2 pede matriz única tela ↔ canvas, histórico visual ilimitado (Command Pattern) e autosave em IndexedDB + nuvem com histórico de versões. O histórico do editor v1 (`src/lib/scene/history.ts`) guarda o documento inteiro por passo, limitado a 100 passos.

**Decisão.**
- Vista: `src/lib/studio/workspace/viewport.ts` é a única conversão tela ↔ documento (`tela = documento · zoom + (x, y)`); o canvas do motor cobre só a interseção do documento com a área, alinhada ao pixel do monitor (`RenderEngine.setPlacement`). Compositor e shaders não mudam.
- Histórico: comandos (`src/lib/studio/commands/*`) com `apply`/`revert` que guardam só os campos/nós alterados; sem limite de passos, teto de memória de 64 MiB estimados; todo documento resultante passa por `parseStudioDocument` (comando inválido é recusado sem alterar o histórico).
- Guias, layout de painéis e atalhos são do projeto/navegador, não do documento: não entram no `content_hash`.
- Travas: `assertStudioLocksRespected` (v2) reusa a regra do v1; o editor confere cada comando com o papel lido no servidor, e a nuvem (M2.2) confere de novo ao salvar.
- Persistência: IndexedDB (`smkon-studio`: `projects`, `versions`) com autosave e versões automáticas/manuais/de restauração. A nuvem (tabelas com RLS por organização) entra no M2.2 por migration em arquivo; aplicar remoto segue exigindo autorização do owner.

**Verificar.** `npm run test:unit` (`tests/unit/studio-workspace.test.ts`) e `node tests/gpu/workspace.mjs` (23 verificações de interação num Chromium real).

## ADR-011 — Nuvem do Editor PRO: local primeiro, espelho com versão otimista
**Status:** Aceita (06/12/2026, Marco M2.2 do Studio PRO; decisão de rodada agendada, registrada no PR)

**Contexto.** O M2 grava projetos e versões só no IndexedDB. O plano pede nuvem com histórico de versões, fila offline e conflito entre abas/dispositivos resolvido por versão, sem perder a resposta imediata do autosave local e sem serviço pago.

**Decisão.**
- O IndexedDB continua sendo a fonte imediata. Cada gravação local sobe `rev`; o vínculo com a nuvem guarda `version` (da nuvem) e `syncedRev`. Há o que enviar enquanto `rev ≠ syncedRev`: a fila sobrevive a recarga, offline e fechamento da aba sem estrutura extra.
- Nuvem no Supabase (`studio_projects`, `studio_project_versions`, migration `20261206120000`), RLS de leitura por membro e **escrita só por funções security definer** que conferem papel (owner/admin/analyst), organização, versão otimista (`studio_version_conflict`), taxa e limites.
- A Server Action revalida o documento inteiro (`parseStudioDocument`, texto canônico ≤ 256 KiB) e as travas de marca contra o documento que está na nuvem; organização e papel vêm da sessão.
- Conflito nunca é mesclado automaticamente: o editor mostra as duas versões no canvas e o usuário escolhe; a que sai vira versão "conflito".
- Versões têm `uid` gerado no navegador, igual nos dois lados (reenvio idempotente); limpeza por tipo igual no navegador e no banco.
- IndexedDB compartilhado entre abas: cada aba guarda a linhagem do próprio documento (`TabLineage`); gravação com outra aba no meio volta a base para a versão que a aba conhecia, e o envio vira conflito.
- Marca conferida também na função do banco (`studio_brand_nodes`), para quem não é owner/admin.
- A fila (`src/lib/studio/cloud/sync.ts`) é pura, com transporte, armazenamento e relógio injetados; testada contra uma nuvem em memória que imita o banco (`tests/support/memory-cloud.ts`, só testes).

**Consequências.** Autosave segue em milissegundos; a nuvem atrasa ~2,5 s por design (debounce). Sem edição simultânea em tempo real (exigiria CRDT/Realtime; fora do custo zero e do escopo). Migration aplicada só com autorização do owner; sem ela o editor para a nuvem com aviso claro e segue local.

**Verificar.** `npm run test:db` (`024_studio_projects.test.sql`), `npm run test:unit` (`tests/unit/studio-cloud.test.ts`) e `node tests/gpu/workspace.mjs` (11 verificações de nuvem).
