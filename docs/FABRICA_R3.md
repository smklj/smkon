# Fábrica de Reels — R3: legenda automática grátis

Terceira etapa da Fábrica automática de Reels (plano do owner de 28/11/2026). Empilhada na R2 (PR #133), que está empilhada na R1 (PR #132).

## O que faz
No editor de vídeo (Content Studio → aba **Vídeo** → **Montar vídeo**), o painel **Legenda** ganhou **Legenda automática**:
1. a pessoa escolhe o idioma da fala (Português por padrão, Inglês, Espanhol ou Detectar) e o modelo (Base, melhor para português; Tiny, mais rápido);
2. o áudio do **vídeo montado** é mixado a 16 kHz mono pelo mesmo código da exportação MP4 (cada clipe no seu lugar, com o volume de cada clipe; volume 0 fica de fora);
3. sem fala no áudio (menos de 2% do tempo acima de −40 dBFS), o modelo nem é baixado;
4. com fala, o **Whisper roda no navegador** (transformers.js 4.3.2, WASM, num Web Worker) e devolve cada palavra com início e fim **no tempo da linha do tempo**;
5. a transcrição é limpa e vira a `CaptionTrack` (um passo do histórico: Desfazer volta a legenda anterior). As observações explicam o que foi tirado e por quê.

Custo zero: o modelo (MIT, OpenAI; versão ONNX `onnx-community/whisper-*_timestamped`) é baixado do Hugging Face uma vez e fica no cache do navegador; o áudio **não sai do computador**. Nada de API paga.

## Regras da limpeza (`src/lib/factory/captions.ts`, puro e testado)
| Regra | Por quê |
|---|---|
| Marcas de não-fala saem: `[Música]`, `(risos)`, `♪`, inclusive quebradas em pedaços | não são fala |
| Pontuação solta gruda na palavra anterior | legenda por palavra |
| Fim ausente ou zerado vira 0,3 s, sem invadir a próxima palavra | o Whisper devolve fim zerado antes de cortes (visto no teste real) |
| Palavra com espaço vira duas; palavra > 40 caracteres é dividida (hífen primeiro) | limites da F4 |
| Créditos inventados ("Legendas pela comunidade Amara.org" e variantes) saem | alucinação conhecida do Whisper em trechos sem fala |
| Mesma palavra 5+ vezes seguidas vira 2 | laço do modelo; "não não não" fica |
| Palavra fora do vídeo sai; ordem crescente, sem sobreposição, duração mínima 40 ms | schema da cena |
| Palavra "ouvida" onde o áudio não passa de −45 dBFS sai | alucinação em silêncio |
| **Grafia do roteiro** (opção, ligada por padrão): alinhamento Needleman-Wunsch; onde a palavra ouvida é a do roteiro (semelhança ≥ 0,75) usa o texto do roteiro, sem mexer no tempo | nome de produto/marca e acento como foram escritos |
| Teto de 1500 palavras, com aviso | limite da F4 |
| **Preço dito na fala vira aviso** (não é apagado): nota "A fala cita preço em X s…", aviso fixo no editor enquanto a legenda tiver preço e `unboundPriceLayers` passa a contar a legenda (o Verifier da F5 avisa "Legenda") | regra em vigor: preço sem vínculo é aviso |
| Sem fala, ou nada sobra depois da limpeza: fica a legenda atual; sem legenda, a do roteiro (tempo estimado) | fallback pedido no plano |

## Arquitetura
- `src/lib/factory/captions.ts`: limpeza, energia, alinhamento, decisão (`buildAutoCaptions`).
- `src/lib/scene/audio-energy.ts`: RMS em dBFS por janelas de 20 ms (base da detecção de silêncio da R4).
- `src/lib/factory/whisper-models.ts`: modelos, idiomas, protocolo do worker e troca do CDN pelo runtime do app.
- `src/components/studio/video-editor/whisper.worker.ts`: pipeline `automatic-speech-recognition`, `return_timestamps: "word"`, `chunk_length_s: 30`, `stride_length_s: 5`, `device: "wasm"`, `dtype: q8`.
- `src/components/studio/video-editor/auto-captions.ts`: cliente do worker (mantém o modelo carregado; cancelar encerra o worker) e `runAutoCaptions`.
- `src/components/studio/video-editor/audio-mix.ts`: mixagem da linha do tempo, **compartilhada com a exportação MP4** (`export-video.ts` passou a usar).
- `scripts/copy-ort-wasm.mjs` (roda em `prebuild`/`predev`): copia o runtime ONNX (4 arquivos, ~41 MB) de `node_modules` para `public/vendor/ort/` (fora do git). O worker usa esses arquivos em vez do CDN jsdelivr: mesma versão do lockfile, sem terceiro em tempo de execução para o código.
- `src/proxy.ts`: `vendor/` fora do Proxy (arquivo público, sem sessão).

## Revisão independente (subagente revisor-smkon)
Sem bloqueio de merge. Corrigido nesta branch: transcrição aplicada sobre clipes que mudaram durante a espera (agora recusa e pede para gerar de novo, e confere o retorno da operação); clipe com volume baixo entrava com ganho cheio (agora usa o volume real: só o que se ouve); preço falado só aparecia numa nota que sumia ao fechar (agora aviso fixo no editor e no Verifier da F5); listener de cancelamento ficava pendurado e clique duplo abria duas execuções; o worker guardava os dois modelos na memória; avisos de licença (versão dev do ONNX Runtime, MPL-2.0 do Mediabunny).
Aceitos por ora: `/vendor/*` fica fora do Proxy (sem CSP com nonce nas respostas, que são arquivos estáticos; o worker em `/_next/static` também roda sem CSP, por isso não precisa liberar o Hugging Face no `connect-src`); banda do WASM (~27 MB por navegador novo) sai da Vercel; o E2E baixa o modelo do Hugging Face a cada execução; `splitLong` corta por unidade UTF-16 (emoji raro em transcrição).

## Como foi testado (resultados reais desta sessão)
- Unitários: `tests/unit/factory-captions.test.ts` (18 casos) e `tests/unit/media-probe.test.ts` (5). Suíte completa verde.
- **Whisper real no Chromium headless** (harness fora do repo, mesmos módulos): discurso de JFK (11 s, VP9/Opus) transcrito com tempo por palavra em ~6 s (Tiny, WASM); com um corte no meio da linha do tempo, as palavras saem no tempo do vídeo cortado; clipe com volume 0 → "sem áudio" → legenda do roteiro; tom de 2 s sem fala → o Whisper "ouviu" "E aí!" fora do vídeo e a limpeza descartou → legenda do roteiro.
- **Build de produção com a CSP do app** (`next build` + `next start`, página temporária removida antes do commit): worker do Turbopack, WASM de `/vendor/ort` e modelo do Hugging Face funcionando; transcrição completa.
- E2E `tests/e2e/captions.spec.mjs`: sobe o vídeo de fala, monta, roda a legenda automática (Inglês, Tiny), confere palavras e tempos salvos na peça. CI do PR #134: Playwright · Staging 45 passed, 1 skipped (o da R1, à espera da migration).

## Decisões tomadas sem o owner
- Transcrever o **áudio mixado da linha do tempo**, não cada arquivo: a legenda já sai no tempo do vídeo montado, com cortes, e só do que se ouve.
- Modelo padrão **Base** (português bem melhor que o Tiny; ~77 MB uma vez). Tiny disponível. Small ficou de fora (~250 MB).
- Só **WASM** (sem WebGPU): há issue conhecida de tempo por palavra no WebGPU (anotada no plano).
- Runtime ONNX servido pelo app (não pelo CDN). O modelo continua vindo do Hugging Face (gratuito, cache do navegador).
- Dependência nova `@huggingface/transformers` 4.3.2 (Apache-2.0, publicada em 27/10/2026). Ela traz `onnxruntime-node` (~550 MB em `node_modules`, só no build/CI; não vai para as funções da Vercel, conferido no `.next`). Aceito por ora; ver pendências.
- Preço falado vira aviso, não é apagado (apagar falsearia a fala).
- Recortar ou mover clipes **depois** da legenda automática mantém as palavras onde estavam (como antes, na F4); gere de novo. Remapear a legenda em cortes é da R4.
- Áudio de teste: discurso de posse de John F. Kennedy (1961), obra do governo dos EUA, domínio público.

## Limites conhecidos
- Primeira vez baixa o modelo (Base ~77 MB, Tiny ~41 MB). Em celular pode ser lento; o uso previsto é no computador.
- Vídeos de 180 s com o Base levam alguns minutos em máquina modesta (progresso na tela, com Cancelar).
- O arquivo inteiro de cada clipe é baixado para ler o áudio (igual à exportação).
- Sem `crossOriginIsolated` o WASM roda em uma thread.

## Pendências do owner
- A checagem do banco na fila (`scene_price_text`, migration `20261124010000`) ainda olha só camadas de texto: preço dito na legenda avisa no editor e no Verifier da F5, mas não na caixa de aprovação. Estender exige migration (fica para quando o owner autorizar).
- Merge na ordem R1 → R2 → R3 (empilhados). A R1 ainda depende da migration `creator_references` em staging/produção.
- Se o tamanho do `onnxruntime-node` incomodar no CI, dá para trocar por um `overrides` vazio (não usamos no servidor). Não fiz por ser mudança de dependência sem necessidade imediata.

## Próxima etapa
**R4 — cortes automáticos**: silêncio e respiros (a energia por janela já existe em `audio-energy.ts`), retakes (frases repetidas na transcrição desta etapa) e mudança de cena, como proposta da F5 (Planner → Executor → Verifier → diff).
