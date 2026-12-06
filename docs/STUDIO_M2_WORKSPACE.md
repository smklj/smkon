# Content Studio PRO — M2: workspace profissional (Editor PRO)

Marco 2 do plano "Studio PRO" (Agendamento 3). Entregue em 06/12/2026 na branch `feature/studio-m2-workspace`, **empilhada sobre o M1** (`feature/studio-m1-compositor`, PR #150), que por sua vez está sobre o S0 (PR #146): o workspace usa o `RenderEngine` do M1 e o `StudioDocument v2` do S0.

Rota nova: **`/studio/editor`** (link "Editor PRO" no topo do Content Studio). `/studio/motor` continua como tela de medição do motor.

## O que existe agora

| Peça | Arquivo | Onde roda |
|---|---|---|
| Matriz única tela ↔ canvas, zoom ancorado, degraus, enquadrar, limite do pan, posição do canvas alinhada ao pixel do monitor | `src/lib/studio/workspace/viewport.ts` | puro |
| Réguas (passo 1-2-5 por zoom, marcas) e guias (saneamento) | `src/lib/studio/workspace/rulers.ts` | puro |
| Encaixe inteligente (bordas/centro do documento, das camadas e guias) e medidas até as vizinhas | `src/lib/studio/workspace/snapping.ts` | puro |
| Atalhos: ações, padrões, evento → combinação (Windows/mac), personalização com conflito e teclas reservadas | `src/lib/studio/workspace/shortcuts.ts` | puro |
| Busca aproximada da paleta (sem acento, início de palavra primeiro) | `src/lib/studio/workspace/palette.ts` | puro |
| Docas de painéis (lado, ordem, recolhido) | `src/lib/studio/workspace/dock.ts` | puro |
| Política de versões (automática a cada 5 min com mudança, limpeza por tipo) | `src/lib/studio/workspace/versions.ts` | puro |
| Projetos e versões no IndexedDB (`smkon-studio`) | `src/lib/studio/workspace/storage.ts` | navegador |
| Origens de projeto (formatos sociais em branco, templates oficiais, cena de carga) | `src/lib/studio/workspace/sources.ts` | puro |
| Travas da v2 (mesma regra do v1: marca só owner/admin, trava de posição só owner/admin remove; grupos de marca incluídos) | `src/lib/studio/document/locks.ts` | puro |
| Árvore v2: localizar, inserir, remover, reordenar, duplicar com ids novos | `src/lib/studio/document/tree.ts` | puro |
| Comandos (Command Pattern: patch, inserir, remover, reordenar, trocar documento) | `src/lib/studio/commands/commands.ts` | puro |
| Histórico ilimitado com teto de memória, fusão de arrastos/cutucadas, pular para qualquer passo | `src/lib/studio/commands/history.ts` | puro |
| `RenderEngine.setPlacement`, `hitTestDoc`, `outlineDoc`, `layerBoxes`; buffer e texturas reaproveitados na interação | `src/lib/studio/render/engine.ts` (aditivo) | navegador |
| Tela do editor, réguas, sobreposição, paleta, menu de contexto, atalhos, projetos, painéis | `src/components/studio/workspace/*`, `src/styles/15-studio-workspace.css` | navegador (`dynamic(ssr:false)`) |

## Como usar (resumo do que o editor faz)

- **Zoom**: Ctrl/⌘/Alt + roda e pinça do trackpad (no Safari, gestos `gesture*`), pinça com dois dedos na tela, ferramenta Zoom (Z; Alt afasta), Ctrl+= / Ctrl+− em degraus, Ctrl+0 ajusta à tela, Ctrl+1 = 100%, campo de zoom aceita "150", "150%" ou "1,5x". Sempre ancorado no cursor (ou no centro, pelos atalhos).
- **Pan**: Espaço segurado + arrastar, botão do meio, roda (Shift = horizontal), ferramenta Mão (H). O documento nunca some da tela (48 px ficam visíveis).
- **Mover**: ferramenta Mover (V), clique seleciona a camada mais acima (respeita giro), arrastar move com encaixe (Ctrl/⌘ desliga na hora, Shift trava o eixo), setas movem 1 px (Shift 10 px). Camadas travadas não arrastam.
- **Criar**: Texto (T) cria uma camada de texto no clique; Retângulo (R) desenha arrastando (Shift = quadrado).
- **Réguas e guias**: arraste a partir da régua para criar guia; arraste a guia para mover; solte de volta na régua para apagar. Ctrl+R mostra/oculta réguas, Ctrl+; as guias, Ctrl+Shift+; liga/desliga o encaixe. As guias são do projeto (salvas com ele), não do documento: não mudam o `content_hash`.
- **Encaixe e medidas**: linhas rosa nas bordas/centro do documento e das camadas, ciano nas guias; durante o arrasto, distâncias até a vizinha mais próxima em cada lado (ou até a borda).
- **Histórico**: painel visual com todos os passos (clique volta a qualquer um; os desfeitos ficam esmaecidos), Ctrl+Z / Ctrl+Shift+Z (ou Ctrl+Y). Arrastar e cinco cutucadas seguidas viram um passo só. Teto de memória: 64 MiB estimados (os passos mais antigos saem e o painel avisa).
- **Paleta de comandos**: Ctrl+K (⌘K) — todas as ações, zoom e "Selecionar: <camada>".
- **Atalhos personalizáveis**: botão de teclado (Ctrl+/) → "Alterar" grava a próxima combinação, recusa conflito e teclas reservadas para as ferramentas dos próximos marcos (B, E, C, M, L, W, I, S, [ ]).
- **Menus de contexto**: clique direito (ou tecla Menu / Shift+F10) na camada e na área de trabalho, também nas linhas do painel de camadas.
- **Painéis encaixáveis**: Camadas, Histórico, Propriedades e Versões; arraste o título para outra doca/posição ou use o botão de encaixar; título recolhe. Layout salvo no navegador. Em ≤ 760 px os painéis viram folha embaixo.
- **Projetos**: autosave no IndexedDB 0,8 s depois de cada mudança e ao esconder a aba; versão automática a cada 5 min de edição; "Salvar versão" (Ctrl+S) com nome; "Restaurar" guarda antes uma versão "Antes de restaurar" e é desfazível. Projetos novos a partir de formatos sociais (4:5, 1:1, 9:16, 16:9), banners e posts oficiais; importar/baixar o JSON canônico do documento.
- **Exportar PNG** (Ctrl+Shift+E; 2× pela paleta) pelo motor do M1. O diálogo completo de exportação é o M11.

## Testes

- `npm run test:unit` → `tests/unit/studio-workspace.test.ts` (18 testes): viewport (ida e volta, zoom ancorado, roda, degraus, enquadrar, limite do pan, posição do canvas alinhada ao pixel, campo de zoom), réguas, encaixe e medidas, atalhos (canônico, evento Windows/mac, exibição, conflitos, reservas, saneamento), paleta, docas, versões, árvore, histórico (fazer/desfazer/refazer/pular com igualdade do JSON canônico, fusão, documento inválido recusado sem mexer no histórico, teto de memória, troca de documento) e a medição de 10 mil comandos.
- `node tests/gpu/workspace.mjs [--out <pasta>]` → empacota `tests/gpu/harness/editor.html` (mesmo componente e CSS da rota, sem login; `?marca=0` simula membro sem owner/admin), serve com COOP/COEP e roda **23 verificações** de interação num Chromium real: zoom ancorado, Ctrl+0, pan com Espaço, criar retângulo, encaixe no centro com linhas e medidas, desfazer/refazer, fusão das cutucadas, voltar pelo painel de histórico, paleta, menu de contexto, guia pela régua, autosave + recarregar a página (camadas, nome, guia e versão voltam do IndexedDB), atalho personalizado, troca de doca, exportação PNG, 390 px (folha de painéis, sem rolagem horizontal), membro sem owner/admin não oculta nem edita camada de marca, e console sem erro. Também mede pan, zoom e arrasto com eventos gerados na página (um por quadro).
- `npm run test:gpu` continua verde (o motor ganhou só caminhos de interação; exportação e compositor não mudaram).

## Medições (06/12/2026, saída real)

Ambiente: contêiner de nuvem **sem GPU**, Chromium 158 com **llvmpipe** (WebGL em software, na CPU). Em GPU de verdade os números sobem muito; a medição na máquina do owner é pendência manual.

| Medição | Resultado |
|---|---|
| 10.000 comandos no histórico (node) | 356 ms para executar, 457 ms para desfazer tudo, ~163 bytes por passo |
| Abrir o editor até o primeiro autosave | ~1,1 s |
| Autosave no IndexedDB | 5–8 ms (documento de 317 B); versão da cena de 50 camadas: 8,6 KiB |
| Exportar PNG 1080×1080 (Ctrl+Shift+E) | ~100 ms |
| Pan com 50 camadas (pior caso: 15 modos ≠ Normal, 4 grupos isolados), 60 eventos/s | mediana **44–47 quadros/s** (Worker; 2 execuções) |
| Arrastar camada com 50 camadas, 60 eventos/s | mediana **52–53 quadros/s** |
| Zoom contínuo (Ctrl + roda) com 50 camadas, ~50 eventos/s | mediana **26–32 quadros/s** (22 antes de reaproveitar buffer e texturas na interação) |
| Heap JS durante as medições | 10,7 MiB antes e depois (sem vazamento visível) |
| Bundle | chunk do editor 28,9 KB gzip (só cliente, sob demanda) + motor do M1; Worker da Cloudflare segue 0,90 MB gzip (`check:worker` OK) |

Por que o zoom é mais caro que o pan no software: o canvas cobre só a parte visível do documento, então com o documento inteiro na tela ele muda de tamanho a cada passo do zoom e as texturas mudam de densidade a cada √2. O motor agora reaproveita o buffer anterior (±25%, mesma proporção) e a textura um degrau abaixo durante a interação, e só rasteriza na densidade certa ao soltar.

## Compatibilidade

| Navegador | Situação |
|---|---|
| Chrome / Edge (Chromium) | 22/22 verificações de interação, medições acima |
| Safari | Gestos de pinça do trackpad (`gesturestart/gesturechange`) tratados; ⌘ como Mod nos atalhos. **Não verificado nesta rodada**: o contêiner só tem o Chromium do Playwright (WebKit não instalado) |
| Firefox | Não verificado (mesmo motivo; e o Firefox headless não tem WebGL — já registrado no M1) |

## Decisões desta rodada

- **Canvas só na parte visível do documento** (`canvasPlacement`): a mesa de trabalho fora do documento é CSS (sem custo de GPU), o canvas fica alinhado ao pixel do monitor e o motor recebe a região exata do documento (`view`). Nada mudou no compositor nem nos shaders.
- **Histórico por comandos que guardam só o que mudou** (não o documento inteiro como no v1): 10 mil passos ≈ 1,6 MB. Todo documento resultante passa por `parseStudioDocument`; um comando que geraria documento inválido é recusado e o histórico fica intacto.
- **Guias pertencem ao projeto, não ao documento**: não entram no `content_hash` nem na publicação.
- **Persistência local primeiro**: IndexedDB com autosave e versões, sem servidor. A sincronização com a nuvem (tabela de projetos/versões com RLS no Supabase) fica para a próxima rodada (M2.2): exige migration (só arquivo + teste SQL; aplicar remoto precisa de autorização do owner) e não cabia com qualidade nesta.
- **Teclas das ferramentas futuras reservadas** (B, E, C, M, L, W, I, S, [ ]): nenhuma ferramenta pela metade aparece na tela; as teclas não podem ser usadas em atalhos personalizados até a ferramenta existir.
- **Travas de marca valem no editor** (revisão independente do PR): a página lê o papel no workspace ativo no servidor; sem owner/admin, todo comando que mexe em camada/grupo `brand` ou remove trava de posição é recusado (`assertStudioLocksRespected`, mesma regra do `assertLocksRespected` do v1) e o painel fica desabilitado. Sem conseguir ler o papel, o editor abre travado (lado seguro).
- **Trocar de projeto nunca perde edição em silêncio**: se o autosave falhou, o editor pede confirmação antes de abrir/criar/importar outro projeto.
- **Fundo dos formatos em branco travado em posição** (como a camada "Fundo" do Photoshop): clicar no vazio não arrasta o fundo.

## Limites conscientes (o que não está neste marco)

- Nuvem e histórico de versões no servidor: M2.2 (próxima rodada).
- Seleção múltipla, alças de redimensionar/girar no palco e caixa de seleção (letreiro): entram com transformação livre (M5) e seleção (M4). Hoje tamanho e giro são editados no painel Propriedades.
- Mídia: o editor ainda não resolve fotos da biblioteca (`media_assets`); uma camada de imagem aparece com a moldura tracejada de reserva do renderizador v1 (a mesma do motor do M1). Ligar a biblioteca e importar fotos entra com a nuvem (M2.2).
- Exportação completa (formatos, escala, qualidade, vídeo): M11.
