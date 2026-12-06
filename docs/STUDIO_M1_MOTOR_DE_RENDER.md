# Content Studio PRO — M1: motor de render (compositor WebGL2)

Marco 1 do plano "Studio PRO" (Agendamento 3). Entregue em 05/12/2026 na branch `feature/studio-m1-compositor`, empilhada sobre o S0 (`feature/studio-s0-documento-v2`, PR #146), porque o motor lê o `StudioDocument v2` (grupos, `blendMode`).

## O que existe agora

| Peça | Arquivo | Onde roda |
|---|---|---|
| Matriz afim única (compor, inverter, caixa girada, clique em camada girada, quad → espaço de recorte) | `src/lib/studio/render/affine.ts` | puro |
| Gestão de cor: curva sRGB, matrizes linear sRGB ↔ linear Display P3, codificar/decodificar por espaço | `src/lib/studio/render/color.ts` | puro |
| 16 modos de mesclagem (W3C Compositing and Blending Level 1) + composição pré-multiplicada | `src/lib/studio/render/blend.ts` | puro (referência) |
| Mesmas fórmulas em GLSL ES 3.00 (camada, grupo, apresentação) | `src/lib/studio/render/shaders.ts` | GPU |
| Plano de render: árvore v2 → itens com matriz local → documento, caixa local, chave de desenho, grupos isolados | `src/lib/studio/render/plan.ts` | puro |
| Quadro (o que a GPU desenha), cache do fundo | `src/lib/studio/render/frame.ts` | puro |
| Exportação em blocos até 8K, memória estimada | `src/lib/studio/render/tiles.ts` | puro |
| Compositor de referência em CPU (fonte das imagens douradas) | `src/lib/studio/render/reference.ts` | puro |
| Compositor WebGL2 | `src/lib/studio/render/webgl2/compositor.ts` | navegador |
| Worker com OffscreenCanvas + protocolo | `src/lib/studio/render/worker/*` | Worker |
| Worker ou thread principal (mesma interface) | `src/lib/studio/render/backend.ts` | navegador |
| Rasterização de camada (SVG do editor v1 ou foto decodificada) | `src/lib/studio/render/rasterize.ts` | navegador |
| Orquestração: cache de texturas, fila de rasterização, contrapressão, resolução adaptativa, exportação | `src/lib/studio/render/engine.ts` | navegador |
| Cena de carga determinística (10–120 camadas, 16 modos, grupos) | `src/lib/studio/render/stress.ts` | puro |
| Tela `/studio/motor` | `src/app/(app)/studio/motor/page.tsx`, `src/components/studio/compositor-lab/*`, `src/styles/14-studio-motor.css` | navegador (`dynamic(ssr:false)`) |

## Como o motor funciona

1. **Camada = textura no espaço local.** Cada camada é rasterizada na pose neutra (x = y = 0, sem giro, opacidade 1) pelo mesmo renderizador SVG da prévia e da exportação atuais (`src/lib/scene/render.ts`, que ganhou as opções aditivas `viewBox` e `pixelSize`). Mover, girar, mudar opacidade ou modo só muda a matriz e os uniforms — nada é rasterizado de novo. A chave de desenho (`contentKey`) muda apenas quando o desenho muda (inclui a largura de `fitText` e o tamanho do documento nas marcas).
2. **Composição na GPU.** Acumulador RGBA16F (meio-float) quando o navegador permite renderizar nele; senão RGBA8 e só o espaço sRGB. *Normal* usa a mesclagem do hardware (`ONE, ONE_MINUS_SRC_ALPHA`). Os outros 15 modos copiam **só a área da camada** do acumulador para um buffer de fundo (`blitFramebuffer`) e resolvem a fórmula no shader. Grupos que não são "Normal 100% com filhos Normal" ganham buffer próprio (pool) e entram no pai como uma camada (isolados, como no Photoshop).
3. **Cor.** Mesclar em **sRGB** (padrão: igual a CSS, Canvas 2D, Figma e ao padrão do Photoshop; mantém a paridade com o editor v1) ou em **luz linear** (gama 1,0). Tela em sRGB ou **Display P3** (`drawingBufferColorSpace`), com a conversão linear sRGB → linear P3 no shader. Arquivo exportado sempre sRGB.
4. **Fora da thread da interface.** O compositor roda num Worker com `OffscreenCanvas` (`transferControlToOffscreen`); sem suporte, cai sozinho para a thread principal com a mesma interface. A rasterização SVG fica na thread principal (o navegador só decodifica SVG como imagem no DOM) e o `ImageBitmap` vai para o Worker sem cópia.
5. **Interação.** Um quadro por vez em voo (contrapressão): se a GPU atrasa, quadros intermediários são descartados, não enfileirados. Durante o arrasto a resolução cai em degraus (100% → 75% → 50%, com histerese) se o quadro passar de ~20 ms; ao soltar, quadro em resolução cheia. O **cache do fundo** guarda a composição do início inalterado da pilha: arrastar a camada 30 de 50 redesenha só da 30 para cima (invalida sozinho se qualquer textura mudar).
6. **Exportação em blocos até 8K.** A saída (lado maior até 8192 px) é dividida em blocos de até 2048 px (limitado pelo `MAX_TEXTURE_SIZE`/1,5). Em cada bloco, o vetor é rasterizado de novo, nítido, na escala final, só na região do bloco, alinhado à grade de pixels quando a camada não está girada (sem reamostragem). Os blocos são montados num `OffscreenCanvas` 2D e codificados no próprio Worker (`convertToBlob`): PNG, JPG ou WEBP. Cancelável.
7. **Fotos até 8K.** Imagem decodificada (`ImageBitmap`) é desenhada direto, sem SVG/base64, só na região e na densidade pedidas; a textura nunca passa do limite da GPU, mesmo com a foto inteira maior que ele.

## Testes

- `npm run test:unit` → `tests/unit/studio-render.test.ts` (22 testes): matriz, cor (256 níveis ida e volta, ponto P3 conhecido), as fórmulas da W3C, composição pré-multiplicada, plano (templates oficiais, grupos, chave de desenho, memo, giro igual ao SVG, janela de tempo, avisos), blocos 8K, cena de carga, rasterização (parte pura) e a **folha dourada** (37 cenas) reproduzida bit a bit pela referência em CPU.
- `npm run test:gpu` → `tests/gpu/run.mjs`: empacota `tests/gpu/harness` com o Vite, serve com COOP/COEP e roda num navegador de verdade:
  - **imagens douradas**: WebGL2 contra a folha da referência (16 modos × sRGB/linear, grupo isolado, giro de 90°, xadrez, P3 + linear, fundo do JPG), tolerância 3/255 por canal;
  - **cache do fundo**: bit a bit igual ao quadro desenhado inteiro (35 cenas);
  - **paridade com o editor v1**: cada template oficial composto pelo motor (1×) contra o mesmo documento desenhado pelo SVG atual;
  - `--bench`: cena de 50 camadas (Worker e thread principal), arrasto de 5 s, exportação 4K/8K PNG/JPG e foto 8K;
  - `--ui --out <pasta>`: capturas da tela em 1440 px e 390 px; `--browser firefox|webkit` troca o navegador.
- Regravar a folha dourada (só quando a mudança de resultado for intencional): `node tests/golden/studio/generate.ts`.

## Medições (05/12/2026, saída real do `npm run test:gpu -- --bench`)

Ambiente: contêiner de nuvem **sem GPU**. O Chromium usou **llvmpipe** (rasterizador de software do Mesa, na CPU) e o WebKit, o renderizador de software dele. Em GPU de verdade os números são outra ordem de grandeza; por isso a tela `/studio/motor` tem o botão **"Medir arrasto (5 s)"**, que mede na máquina de quem usa (pendência do owner em `PENDENCIAS_MANUAIS.md`).

| Medição | Chromium 158 (llvmpipe, CPU) | WebKit 26.6 (software) |
|---|---|---|
| Imagens douradas | 72/72 (máx. 3/255) | 72/72 |
| Paridade com o editor v1 (10 templates) | média ≤ 0,29/255, 0% de pixels > 16 | média ≤ 0,02/255, ≤ 0,011% > 16 |
| Abrir cena de 50 camadas (720×900) | 270 ms, 50 texturas, 6,6 MiB | — |
| Arrasto 50 camadas, Worker | **46 quadros/s** entregues (rAF 60), GPU p50 10,6 ms, resolução mín. 50%, cache do fundo 20/37 itens | Worker sem WebGL2 nesse build → thread principal |
| Arrasto 50 camadas, thread principal | 22 quadros/s, GPU p50 39 ms (100%) | 55 quadros/s (resolução mín. 50%) |
| Exportar 4K PNG (3072×3840, 4 blocos) | 2,56 s (raster 0,46 · composição 1,85 · PNG 0,23) | 3,33 s |
| Exportar 8K PNG (6554×8192, 16 blocos) | 8,85 s (raster 1,20 · composição 6,60 · PNG 0,85), 28,5 MiB | 8,72 s |
| Exportar 8K JPG | 7,84 s, 1,2 MiB | — |
| Foto 7680×4320 como camada → 8K PNG | abrir 124 ms; exportar 3,8 s; cor do centro (127, 0, 127) ✓ | cor do centro (128, 0, 128) ✓ |
| Bundle | chunk do motor 23,6 KB gzip + Worker 7,4 KB gzip (só cliente) | — |
| Servidor (Worker da Cloudflare) | 0,90 MB gzip, sem nada do motor (`check:worker` OK) | — |

A meta "60 fps arrastando 50 camadas em notebook comum" **não pôde ser confirmada aqui** (sem GPU). No software, o Worker entrega 46 quadros/s com a cena de carga, que é o pior caso (15 de 16 camadas com modo diferente de Normal, 4 grupos isolados).

## Compatibilidade

| Navegador | Situação verificada |
|---|---|
| Chrome / Edge (Chromium) | Douradas, paridade, desempenho, Worker com OffscreenCanvas, Display P3, tempo de GPU, `crossOriginIsolated` |
| Safari (WebKit 26.6 no Linux) | Douradas e paridade OK; caiu para a thread principal (sem WebGL2 em Worker nesse build); WEBP: se o navegador não codificar, a tela avisa o formato que saiu |
| Firefox | **Não verificado**: o Firefox headless do contêiner não tem WebGL (nem com `webgl.force-enabled`). O código usa só WebGL2 padrão e `EXT_color_buffer_float`, suportados pelo Firefox; precisa de conferência manual |

## Limites conscientes (o que não está neste marco)

- Máscaras e pilha de ajustes do v2 **não** são aplicadas pelo motor: a tela mostra aviso por camada (máscara = M3, ajustes = M6). Nada é escondido.
- `/studio/motor` é a tela do motor (documentos oficiais, cena de carga, foto local). O editor completo sobre ele (zoom/pan, réguas, guias, histórico, salvar no projeto) é o M2.
- Fotos adicionadas na tela ficam só na sessão (não vão para a biblioteca de mídia).
- AVIF e vídeo são do M11.
