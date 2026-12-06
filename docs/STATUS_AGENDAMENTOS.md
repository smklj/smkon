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
**Estado:** não iniciado. **Próximo passo exato:** Marco L0 — pesquisa de CRO/UX de e-commerce BR (PDP, checkout, PIX/parcelamento/frete, SEO técnico) registrada nesta seção + auditoria "anti-cara-de-IA" de `src/app/loja/**` com lista priorizada (arquivo:linha). Depois, um marco por rodada nesta ordem sugerida: L1 PDP (galeria com zoom, variações ligadas a estoque/preço/imagem, frete por CEP, CTA fixo no mobile) → L2 card de produto e listagem com filtros combináveis em drawer → L3 carrinho em drawer (trava de estoque, barra de frete grátis, cupom) → L4 checkout enxuto → L5 SEO (metadata, OG, canonical, JSON-LD `Product`/`Offer`/`BreadcrumbList`, sitemap) → L6 busca com sugestões e histórico local → L7 área do cliente e rastreio → L8 camadas de e-mail transacional e analytics (status honesto sem chave).

Decisões de pesquisa: (vazio)
Decisões do M2.2 (`docs/STUDIO_M2_2_NUVEM.md`, ADR-011):
- Local primeiro: IndexedDB grava em ms; a nuvem espelha 2,5 s depois com versão otimista. A fila é o próprio IndexedDB (`rev` ≠ `syncedRev`), então offline/recarga não perdem nada.
- Escrita na nuvem só por funções security definer (papel owner/admin/analyst, organização, versão, taxa, limites); viewer só lê. Server Action revalida documento e travas de marca contra o que está na nuvem.
- Duas abas do mesmo navegador: linhagem por aba (`TabLineage`) faz a segunda gravação virar conflito em vez de sobrescrever (achado da revisão). Marca também conferida dentro da função do banco.
- Conflito: painel com as duas versões no canvas; "manter a minha", "usar a da nuvem" (desfazível) ou "manter as duas"; a que sai vira versão "conflito".
- Sem a migration aplicada, o editor mostra "Nuvem pausada" (tabela inexistente = `nao_configurado`) e segue local.
- Mídia da biblioteca nas camadas de imagem adiada para o M2.3 (não cabia inteira nesta rodada).

Marcos concluídos: (vazio)

## Agendamento 2 — Painel de Controle
**Estado:** não iniciado. **Próximo passo exato:** Marco A0 — inventário tela a tela de `src/app/(app)/painel/**` e `src/app/(app)/admin/**` (rota, estados loading/empty/error presentes ou não, ações destrutivas sem confirmação, botões sem handler real, dados mockados) registrado nesta seção como checklist. Depois: A1 Central de Integrações & Contas (status real por conector, "Testar conexão", indicação da variável da Cloudflare; inclui trocar o rótulo "Vercel AI Gateway", ADR-005) → A2 padronização de tabela (busca, filtro, ordenação, paginação, números à direita em `pt-BR`/R$) → A3 formulários com validação inline e prevenção de duplo clique → CRUDs ligados à mesma fonte da loja (produtos/variações/estoque, pedidos/status, clientes, cupons, banners, configurações), um por rodada.

Decisões de pesquisa: (vazio)
Marcos concluídos: (vazio)

## Agendamento 3 — Content Studio
**Estado:** S0 (PR #146), M1 (PR #150), M2 (PR #151) e **M2.2 — nuvem do editor** (`feature/studio-m2-2-nuvem`, PR empilhado no #151) entregues, aguardando merge; a migration do M2.2 está **só em arquivo** (aplicar exige autorização do owner). Plano em vigor: "Studio PRO" (M1 a M12) do plano v2.

**Próximo passo exato:** **M2.3 — mídia da biblioteca no editor**, em branch empilhada sobre `feature/studio-m2-2-nuvem` enquanto ela não estiver na `main`: (1) seletor de mídia do workspace (`media_assets` não arquivadas, licença válida) no editor para inserir camada de imagem; (2) Server Action que assina as URLs (`signMediaUrls`, 10 min) só dos ids presentes no documento; (3) baixar com `fetch` (CORS, compatível com COEP) → `createImageBitmap` → `resolveBitmap` do `RenderEngine`, com cache por id, renovação antes de expirar e re-rasterização quando o bitmap chega; (4) estender `tests/gpu/workspace.mjs` com mídia servida pelo harness. Depois: **M3 — camadas e máscaras pro**. Pendente do owner para a nuvem funcionar fora do harness: autorizar a migration `20261206120000_studio_projects.sql` (staging → produção).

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

Marcos concluídos:
- **S0** (05/12/2026) — pesquisa medida (ADR-007) + `StudioDocument v2` com migração v1 → v2, projeção v2 → v1 estrita, abrir/salvar JSON canônico; 9 testes novos em `tests/unit/studio-document.test.ts`. Branch `feature/studio-s0-documento-v2`.
- **M1** (05/12/2026) — motor de render: compositor WebGL2 (16 modos em shader, luz linear, sRGB/P3, grupos isolados, cache do fundo, resolução adaptativa), Worker com OffscreenCanvas e queda para a thread principal, exportação em blocos até 8K (PNG/JPG/WEBP), fotos até 8K, tela `/studio/motor` com medição na máquina do usuário; 22 testes unitários + `npm run test:gpu` (72 cenas douradas, paridade com 10 templates oficiais). Branch `feature/studio-m1-compositor`.
- **M2** (06/12/2026) — workspace profissional em `/studio/editor`: matriz única tela ↔ canvas (`src/lib/studio/workspace/viewport.ts`), zoom ancorado (Ctrl/⌘/Alt + roda, pinça, gestos do Safari), pan (Espaço, botão do meio, roda, Mão), réguas, guias, encaixe com medidas, painéis encaixáveis, paleta de comandos (Ctrl+K), atalhos personalizáveis (teclas das ferramentas futuras reservadas), menus de contexto, histórico visual ilimitado por comandos (`src/lib/studio/commands/*`, teto de 64 MiB), autosave e versões no IndexedDB. 18 testes unitários + `node tests/gpu/workspace.mjs` (23/23 no Chromium, inclui travas de marca para quem não é owner/admin). Medido em software (llvmpipe), 50 camadas: pan 44–51, arrasto 50–53, zoom 26–33 quadros/s; 10 mil comandos em 356 ms. Nuvem ficou para o M2.2. Detalhes: `docs/STUDIO_M2_WORKSPACE.md`. Branch `feature/studio-m2-workspace`, PR #151.
- **M2.2** (06/12/2026) — nuvem do editor: migration em arquivo `20261206120000_studio_projects.sql` (`studio_projects`, `studio_project_versions`, 3 funções, RLS) + `024_studio_projects.test.sql` (49 verificações); Server Actions; fila de sincronização pura com offline, espera crescente, conflito por versão e caixa de saída de versões; indicador "Salvo na nuvem · hh:mm", painel de conflito com comparação no canvas, aba "Na nuvem", selos e marcas de versão. 18 testes unitários novos (701 no total) + `node tests/gpu/workspace.mjs` 34/34 no Chromium (11 da nuvem). Detalhes: `docs/STUDIO_M2_2_NUVEM.md`. Branch `feature/studio-m2-2-nuvem`.
