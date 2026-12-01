# Fábrica de Reels — R6: render sem pessoa

Sexta etapa da Fábrica automática de Reels (plano do owner de 28/11/2026). PR empilhado sobre a R5 (`feature/fabrica-r5-montagem`, PR #138), que está empilhada sobre a R4 (#137). **Tem migration** (`20261130064100_content_renders.sql`), testada só no banco descartável: **não foi aplicada em staging nem em produção**.

## O que faz
No editor de vídeo, com o vídeo salvo, o painel **Render no servidor** pede o MP4 da **versão salva** (o `content_hash` que o editor abriu). Um worker no GitHub Actions gera o MP4 sem ninguém com o editor aberto, com o **mesmo motor** do botão "Exportar MP4" (WebCodecs + Mediabunny 1.66.5, em Chromium headless), confere o arquivo e guarda no bucket privado `content-renders` do workspace. O painel mostra a fila (atualiza a cada 15 s), o resultado (duração, H.264 + AAC, tamanho) e o link **Baixar MP4** (10 min).

Nada é publicado aqui. Publicar continua exigindo a aprovação da versão exata; a R7 liga o MP4 renderizado à fila de publicação.

## Fluxo
1. `request_content_render(peça, hash)`: owner/admin, peça de vídeo, hash igual ao atual (senão `stale_version`). Pedido repetido para a mesma versão devolve o pedido ativo ou pronto. Até 30 pedidos por workspace em 24 h.
2. `.github/workflows/render.yml` roda a cada 30 min (e sob demanda) para staging e produção. Sem pedido na fila, termina na checagem (um `curl`, sem instalar nada). Com pedido: `npm ci`, Chromium do Playwright, fontes da marca (Inter e Sora, OFL) e `node scripts/render/worker.ts`.
3. `claim_content_render` reserva o pedido mais antigo (`FOR UPDATE SKIP LOCKED`) e devolve a cena do **snapshot da versão** em `content_versions` (append-only): é a versão pedida, mesmo que a peça seja editada depois. Render preso além de 30 min volta à fila; na 3ª tentativa falha com `worker_timeout`.
4. O worker confere as mídias (ativas e do workspace do pedido), assina as URLs (1 h), renderiza, lê o MP4 no Node (Mediabunny, sem confiar no relato da página) e confere: H.264, AAC 48 kHz quando há som, tamanho do documento, número exato de quadros, duração, até 50 MB.
5. Envia para `<org>/<peça>/<hash>.mp4` e chama `complete_content_render`, que **confere o Storage** (objeto existe no caminho da versão, é `video/mp4`, tem o tamanho declarado) antes de marcar pronto.
6. Erro de documento (mídia arquivada ou de outro workspace, cena inválida, MP4 fora do padrão) falha de vez; erro passageiro (rede, Storage) volta à fila, até 3 tentativas. Tudo fica no `audit_log` (gatilho padrão).

## Limites do plano gratuito (conferidos em 30/11/2026)
| Serviço | Limite | Como a R6 respeita |
|---|---|---|
| GitHub Actions | Repositório **público**: runners padrão gratuitos e sem limite de minutos (4 CPU, 16 GB). Privado no Free: US$ 12/mês de crédito (~2.000 min). | Sem pedido, o job termina em segundos. Render de 180 s levou ~204 s no teste local. |
| Supabase Storage (Free) | Arquivo até **50 MB**; 1 GB no total; 5 GB de egress | Bitrate calculado para o arquivo ficar em até 44 MB (8 Mb/s em vídeo curto; ~1,9 Mb/s em 180 s; mínimo 1 Mb/s). Se o codificador passar de 50 MB, uma nova tentativa a 70%. Bucket limitado a 50 MB e `video/mp4`. Um MP4 por versão. |

Fontes: [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [Supabase upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits), [Supabase pricing](https://supabase.com/pricing).

## H.264 no Linux (correção de 30/11/2026)
O primeiro CI deste PR falhou na fumaça: `avc1.64001f ... is not supported in this environment`. Causa: o Chromium baixado pelo Playwright 1.56.1 (build 141, código aberto) **não codifica H.264** no WebCodecs no Linux; localmente o teste usava o Chrome 158, que codifica (OpenH264, software). Correção:
- `scripts/render/renderer.ts`: `SMKON_RENDER_BROWSER=chrome` abre o **Google Chrome estável** (`channel: "chrome"`), que já vem nos runners `ubuntu-24.04` (custo zero; se faltar, `npx playwright install --with-deps chrome`). Valor desconhecido falha.
- Checagem prévia ao abrir o navegador: sem H.264 1080×1920 (perfis alto, principal ou base, nível 4.0), o render para com mensagem clara em vez de falhar no meio.
- `ci.yml` (fumaça) e `render.yml` (worker) usam o Chrome. Teste unitário novo: `tests/unit/render-browser.test.ts` (4).

## AAC no Linux
Nem o Chromium nem o Chrome no Linux têm AAC no WebCodecs (conferido: `AudioEncoder.isConfigSupported` falso no Chromium 158 e no Chrome for Testing 153; só Opus). Instagram e TikTok pedem AAC. A exportação ganhou a opção `aacFallback`, que registra `@mediabunny/aac-encoder` 1.66.5 (mesma versão do Mediabunny; MPL-2.0, codificador AAC do FFmpeg em WASM) quando o navegador não tem AAC. O render sem pessoa sempre liga a opção; **no app ela continua desligada** (o codificador roda em worker `blob:` e precisa de WASM; a CSP do app não tem `'wasm-unsafe-eval'`, então ligar no app fica para outra etapa, com teste na tela).

## Arquivos
- `supabase/migrations/20261130064100_content_renders.sql`: bucket `content-renders`, tabela `content_renders` (RLS de leitura por membro, escrita só por função), `request_content_render`, `cancel_content_render`, `claim_content_render`, `complete_content_render`, `fail_content_render`.
- `supabase/tests/024_content_renders.test.sql`: 43 verificações.
- `src/lib/factory/render.ts` (puro): `prepareRenderJob`, `renderStoragePath`, `renderVideoBitrate`, `checkRenderOutput`, `classifyRenderError`.
- `src/lib/factory/render-service.ts` e `src/app/api/factory/render/route.ts`: GET (lista com link), POST (pedido), DELETE (cancela na fila). Ambiente sem a migration responde 503 `render_unavailable`.
- `src/components/studio/video-editor/ServerRenderPanel.tsx` (+ CSS) no editor de vídeo.
- `src/components/studio/video-editor/export-video.ts`: opções `videoBitrate`, `audioBitrate`, `aacFallback` (sem elas, nada muda no app).
- `scripts/render/`: `renderer.ts` (servidor local + Chromium headless; o motor pede `/api/media/signed-urls` como no app e recebe só as URLs do pedido), `page-entry.ts` (página empacotada com esbuild), `probe.ts`, `worker.ts`, `smoke.ts` e `smoke-entry.ts` (teste de fumaça), `worker-check.ts` (worker contra Supabase falso).
- `.github/workflows/render.yml` (novo) e job **Render sem pessoa (fumaça)** no `ci.yml`.
- `package.json`: `@mediabunny/aac-encoder` 1.66.5 e `esbuild` 0.28.2 (dev). Playwright segue fora do lockfile, como no E2E.

## Como foi testado (resultados reais desta sessão)
- `npm run test:unit`: **663/663** (6 novos em `tests/unit/factory-render.test.ts`).
- `npm run test:db` (Postgres 16 descartável, shim do Supabase): **36 arquivos**, com os **43** testes novos da R6 (pedido por papel e versão, RLS de tabela e bucket, snapshot da versão pedida, conclusão só com arquivo no Storage e tamanho certo, cancelamento, novas tentativas, lease vencido, cota de 30/24 h).
- `typecheck` ok; `lint` 0 erros (2 avisos antigos em outros arquivos); `build` ok (rota `/api/factory/render`).
- **Fumaça** (`node scripts/render/smoke.ts`, Chromium 158 headless): dois vídeos gerados no navegador com o número do quadro em barras (A com tom de 440 Hz, B sem áudio), vídeo `smkon-reels` de 3,7 s com três clipes cortados → MP4 H.264 + **AAC 48 kHz** (fallback WASM), 1080×1920, 111 quadros, ~0,7 MB em ~2 s; **111/111 quadros exatos**; som de A nos trechos de A (RMS 0,21) e silêncio no trecho de B (0).
- **Worker contra Supabase falso** (`node scripts/render/worker-check.ts`): o processo real reserva 3 pedidos; 1 renderizado, enviado ao caminho da versão e concluído com tamanho e sha256 do arquivo enviado (conferidos); clipe arquivado e clipe de outro workspace falham com `media_missing` sem nova tentativa; nenhuma URL assinada fora do workspace; nenhuma chamada sem a chave.
- **Vídeo de 180 s com 40 clipes**, no bitrate do limite gratuito: 25,6 MB em ~204 s, `checkRenderOutput` sem problemas.
- E2E: `tests/e2e/assembly.spec.mjs` ganhou o passo do painel. Em ambiente **sem** a migration (staging hoje), confere o aviso e o botão desligado; **com** a migration, pede o render da versão 2 e cancela (para não deixar pedido do teste na fila).

## Decisões tomadas sem o owner
- **Worker no GitHub Actions com `SUPABASE_SECRET_KEY` por ambiente** (`render-staging` e `render-production`, ambientes novos, separados dos de migration para o agendamento não esbarrar na aprovação de produção). O job só roda a partir da `main`. Sem o segredo, avisa e termina verde.
- **Página própria servida por um servidor local** (esbuild do `src`), em vez de subir o app Next no runner ou abrir uma rota de render no app em produção: menos superfície, mesmo motor.
- **Agendamento a cada 30 min** em vez de disparo imediato pelo app (disparar exigiria um token do GitHub na Vercel: credencial nova). Melhoria possível: `workflow_dispatch` pelo app com token só de Actions.
- **AAC por WASM** no render sem pessoa; app sem mudança.
- **Sem checagem de licença no render**: o MP4 é privado e não é publicado; a fila de publicação continua conferindo a licença de cada mídia no dia da publicação.
- Fontes Inter e Sora (OFL) instaladas no runner; sem elas, a camada de cima cai na sans do sistema.

## Limites conhecidos
- O MP4 fica no Storage até alguém apagar (sem retenção automática). Com 1 GB no Free, cabem ~40 vídeos de 25 MB. Sugestão para a R8: apagar renders de versões substituídas.
- A espera é de até 30 min (agendamento do GitHub, que pode atrasar em horário de pico).
- Agendamentos de repositório público são desligados pelo GitHub depois de 60 dias sem atividade.
- O texto da camada de cima depende das fontes do runner; pode diferir alguns pixels da exportação no navegador da pessoa.

## Pendências do owner
1. Aplicar a migration `20261130064100_content_renders.sql` em **staging** (workflow "Migration remota", dry-run e depois apply) e, depois de conferir, em **produção**.
2. Criar os ambientes `render-staging` e `render-production` (Settings → Environments), restritos à `main`, com o segredo `SUPABASE_SECRET_KEY` (chave service_role de cada projeto). Sem isso o worker não roda.
3. Merge na ordem: R4 (#137) → R5 (#138) → R6 (este PR); cada um passa a ter a `main` como base depois do anterior.

## Próxima etapa
**R7 — fila + 1 toque**: a fábrica agenda o conteúdo com o MP4 renderizado da versão exata, sugere horário e o owner aprova num toque no celular (caixa de aprovação da S25a); a fila publica pelo Metricool usando o `storage_path` do render pronto.
