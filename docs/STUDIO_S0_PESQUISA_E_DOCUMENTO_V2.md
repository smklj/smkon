# Content Studio — Marco S0: pesquisa medida e StudioDocument v2

Agendamento 3, rodada de 05/12/2026. Entrega: pesquisa de bibliotecas e modelos com licença e tamanho **medidos**, e o `StudioDocument v2` (tipos, validação, migração v1 → v2, projeção v2 → v1, abrir/salvar JSON) em `src/lib/studio/document/`, com testes. Nenhuma tela mudou nesta rodada.

## 1. Pesquisa (medida nesta rodada)

### Como foi medido
- Licença e versão: `npm view <pacote> version license` (registro npm) e API do Hugging Face (`/api/models/<repo>`, tag `license:*`).
- Tamanho de JS: cada pacote empacotado isolado com `esbuild --bundle --minify --format=esm --platform=browser` (React externo no `react-konva`), somando os chunks e comprimindo com `gzip -9`. É o custo que entra no navegador do Studio, não no Worker.
- Tamanho de WASM e modelos: arquivos do pacote (`ls -l`) e `content-length`/`x-linked-size` do Hugging Face.
- Não foi possível ler repositórios de terceiros no GitHub nesta sessão (acesso limitado a `smklj/smkon`); por isso MiniPaint, Filerobot, OmniClip, WebCut e OpenCut ficam como **referência de ideias**, sem código copiado (ver §1.4).

### 1.1 Motores de canvas e composição

| Pacote | Versão | Licença | JS min | JS gzip | Observação |
|---|---|---|---|---|---|
| `konva` (tudo) | 10.13.0 | MIT | 194 KB | 59 KB | Cena interativa, transformer, eventos, cache e filtros por nó |
| `konva` (Core + Image/Rect/Text/Transformer) | 10.13.0 | MIT | 147 KB | 44 KB | Importação seletiva reduz 25% |
| `react-konva` (+ konva + reconciler) | 19.3.2 | MIT | 335 KB | 103 KB | Bindings oficiais para React 19 |
| `fabric` | 7.4.0 | MIT | 291 KB | 90 KB | Pincéis e filtros embutidos; modelo de objetos próprio, pior encaixe com estado React |
| `pixi.js` | 8.23.0 | MIT | 964 KB | 275 KB | WebGL/WebGPU; pesado para o canvas de edição, bom para composição de vídeo/efeitos |

**Decisão S0:** o documento v2 é o dono do estado (puro, testável); o motor de desenho é substituível. Para o M1 a recomendação é **Canvas 2D próprio + Konva Core seletivo (44 KB gzip)** só para hit-test/transformer, com os ajustes do M3 em **WebGL2 próprio** (shaders pequenos, sem PixiJS). PixiJS fica reservado ao preview de vídeo do M4 se o Canvas 2D não aguentar 1080p a 30 fps — medir antes de adotar. Fabric não entra (duplicaria o modelo de objetos).

### 1.2 Inferência no navegador e vídeo

| Pacote/arquivo | Versão | Licença | Tamanho | Observação |
|---|---|---|---|---|
| `onnxruntime-web` (JS) | 1.31.1 | MIT | 407 KB min / 111 KB gzip | Já vem via transformers.js |
| `ort-wasm-simd-threaded.wasm` | 1.31.1 | MIT | 14,2 MiB | Cabe em `public/vendor` (≤ 25 MiB) |
| `ort-wasm-simd-threaded.jsep.wasm` (WebGPU) | 1.31.1 | MIT | 28,2 MiB | **Passa de 25 MiB** → R2 ou CDN |
| `ort-wasm-simd-threaded.asyncify.wasm` | 1.31.1 | MIT | 27,4 MiB | Idem (já é pendência da Fase 0) |
| `@huggingface/transformers` | 4.3.2 | Apache-2.0 | já em uso (R3) | |
| `@mediapipe/tasks-vision` (JS) | 1.3.0 | Apache-2.0 | 150 KB min / 44 KB gzip | Segmentação de pessoa leve |
| `vision_wasm_internal.wasm` | 1.3.0 | Apache-2.0 | 14,2 MiB | Cabe em `public/vendor` |
| `mediabunny` | 1.66.5 | MPL-2.0 | já em uso (F4/R6) | Mantido para demux/mux/encode |
| `@ffmpeg/ffmpeg` (JS) | 0.12.15 | MIT | 3 KB min | Só o carregador |
| `@ffmpeg/core` (`ffmpeg-core.wasm`) | 0.12.10 | **GPL-2.0-or-later** | 30,7 MiB | **Não usar**: GPL e acima de 25 MiB. WebCodecs + Mediabunny cobrem MP4/WebM |
| `@diffusionstudio/core` | 4.0.3 | MPL-2.0 | — | Referência; não entra (motor de terceiro, regra 8) |

### 1.3 Modelos ONNX (Hugging Face)

| Modelo | Licença (tag HF) | Arquivo | Tamanho | Situação |
|---|---|---|---|---|
| `Xenova/modnet` | apache-2.0 | `onnx/model_quantized.onnx` | 6 MiB | **Candidato principal M2** (retrato/produto, rápido) |
| `Xenova/modnet` | apache-2.0 | `onnx/model_fp16.onnx` | 12 MiB | Opção de qualidade |
| `onnx-community/BiRefNet_lite-ONNX` | mit | `onnx/model_fp16.onnx` | 109 MiB | Qualidade alta de borda; só sob demanda do CDN do HF, com aviso de download |
| `onnx-community/BiRefNet-ONNX` | mit | — | maior | Não entra (tamanho) |
| `othytenk/lama-int4-int8` | apache-2.0 | `lama_int4_int8.onnx` | 35 MiB | **Candidato M2 para inpainting** (validar qualidade/compatibilidade com ORT web) |
| `Carve/LaMa-ONNX` | apache-2.0 | `lama_fp32.onnx` | 198 MiB | Pesado demais para o padrão; só opcional |
| `opencv/inpainting_lama` | sem tag de licença | 88 MiB | — | **Não usar** até haver licença explícita |
| `onnx-community/ISNet-ONNX` | **agpl-3.0** | — | — | **Vetado** |
| `briaai/RMBG-1.4` | other (não comercial) | — | — | **Vetado** |
| `Xenova/slimsam-77-uniform` | apache-2.0 | — | — | Candidato para seleção por clique (M2) |

Inpainting padrão do M2 continua sendo **local em TypeScript** (Telea/PatchMatch próprios, sem download); o LaMa quantizado é a melhoria opcional e a API externa fica como conector desligado (custo zero).

### 1.4 Editores de referência (só ideias e arquitetura)
MiniPaint, Filerobot Image Editor (`filerobot-image-editor` 5.0.0-beta, MIT no npm), OmniClip, WebCut, OpenCut (versão clássica arquivada; reescrita em andamento) e DiffusionStudio. Nenhum código copiado; se no futuro algum trecho for reaproveitado, a licença do repositório será conferida na fonte e registrada em `THIRD_PARTY_NOTICES.md`.

## 2. StudioDocument v2

Arquivos: `src/lib/studio/document/types.ts`, `schema.ts`, `migrate.ts`. Testes: `tests/unit/studio-document.test.ts`.

### 2.1 Forma
```
StudioDocument { schema: 2, kind, width, height, template?, pages: StudioPage[], video? }
StudioPage     { id, nodes: StudioNode[] }            // ordem de pintura: 1º = fundo
StudioNode     = StudioLayer | StudioGroup
StudioLayer    = camada v1 (text | rect | image | brand) + { blendMode?, adjustments?, mask? }
StudioGroup    { type: "group", id, name?, hidden?, locked?, opacity?, blendMode?, children }
Adjustment     { id, type: exposure|contrast|highlights|shadows|saturation|vibrance|temperature|tint|sharpen|blur|vignette, value, enabled }
LayerMask      { assetId (media_assets), inverted?, disabled? }
```
- **Mesclagem real:** 16 modos com o mesmo nome em CSS e Canvas 2D (`normal` = `source-over`).
- **Ajustes não destrutivos:** pilha ordenada por camada; `enabled: false` guarda o ajuste para o antes/depois sem afetar o render.
- **Máscara:** bitmap da biblioteca (licença rastreada como toda mídia); o pincel do M2 grava um asset novo, a origem nunca muda.
- **Grupos:** até 4 níveis, 60 por página, nunca vazios; opacidade e mesclagem do grupo valem para o composto (como no Photoshop), por isso não são "achatadas" nos filhos.
- **Ids:** únicos na página inteira (camadas e grupos).
- **Forma canônica:** `blendMode: "normal"`, pilha vazia e flags `false` não são gravados; o parser devolve chaves em ordem fixa, então o mesmo documento sempre vira a mesma string (bom para `content_hash`).

### 2.2 Validação
`parseStudioDocument` abre os grupos em ordem de pintura, separa os campos v2 e passa o resultado pelo `parseSceneDocument` do v1 — que segue sendo a única fonte das regras de camada, vínculo de produto/evidência, `fitText`, linha do tempo, janelas de tempo e limite de 256 KB. Depois remonta a árvore com as camadas normalizadas e valida o que é só da v2. Regra nova no v1 passa a valer na v2 sem duplicação.

### 2.3 Versões
| Operação | Função | Garantia |
|---|---|---|
| v1 → v2 | `migrateSceneToStudio` | Sem perda; testado em todos os templates oficiais (banners, posts, reels) |
| v2 → v1 | `projectStudioToScene` | Só quando visualmente idêntico; senão devolve `issues` (grupo com opacidade/mesclagem/trava, camada com mesclagem, ajuste ligado ou máscara ativa). Grupo oculto oculta os filhos; ajuste/máscara desligados são omitidos |
| abrir | `openStudioDocument`, `parseStudioJson` | Aceita v1 ou v2; sempre devolve v2 validado; recusa outra versão e JSON quebrado com mensagem em português |
| salvar | `serializeStudioDocument` | Texto canônico e idempotente |

### 2.4 O que fica para os próximos marcos (aditivo dentro da v2)
- **M1:** matriz única tela↔canvas, histórico por Command Pattern (substitui o histórico de snapshots do v1 no editor novo), operações sobre a árvore (agrupar, desagrupar, reordenar por arrastar, duplicar), persistência da v2 (decidir entre a mesma coluna `content_items.scene` com check aceitando `schema` 1|2 — migration só em arquivo + teste — ou projeto separado; a publicação continua recebendo a projeção v1 até o renderizador v2 existir).
- **M2/M3:** curvas, HSL e LUT entram como tipos novos de ajuste com parâmetros estruturados (campo opcional, parser estrito).
- **M4:** `video` evolui para multipista (trilhas, velocidade 0,25×–4×, reverso, keyframes) com migração automática da trilha única atual.
