# Content Studio PRO — M2.3: imagens da biblioteca no Editor PRO

Complemento do M2/M2.2 no plano "Studio PRO" (Agendamento 3). Entregue em 06/12/2026 na branch `feature/studio-m2-3-midia`, a partir da `main` (S0, M1, M2 e M2.2 já integrados).

Até aqui o Editor PRO (`/studio/editor`) só criava texto e retângulo: camada de imagem existia no documento, mas aparecia como marcador tracejado. O M2.3 liga o editor à **biblioteca de mídia do workspace** (`media_assets`, bucket privado): inserir foto como camada, desenhar os pixels no motor WebGL2, exportar com elas e lidar com URL vencida, rede fora e mídia arquivada. Nenhuma migration nova: usa as tabelas e funções que a biblioteca já tem.

## O que existe agora

| Peça | Arquivo | Onde roda |
|---|---|---|
| Contratos (`MediaApi`, página da biblioteca, URLs assinadas com validade) | `src/lib/studio/media/types.ts` | puro |
| Regras puras: ids do documento (imagens + máscaras), lotes de assinatura, entrada do servidor, camada nova na proporção original, altura pela proporção | `src/lib/studio/media/assets.ts` | puro |
| Cache de bitmaps: lotes, URL renovada antes de vencer e de novo após recusa, novas tentativas com espera crescente, "ausente", teto de memória, `ensure` para exportar | `src/lib/studio/media/cache.ts` | puro (dependências injetadas) + `fetchImageBitmap` (navegador) |
| Serviço do servidor: listar imagens com licença e miniatura assinada; assinar só os ids pedidos | `src/lib/studio/media/service.ts` | servidor |
| Server Actions `listStudioMediaAction`, `signStudioMediaAction` (sessão e workspace lidos de novo a cada chamada) | `src/app/(app)/studio/editor/actions.ts` | servidor |
| Motor: revisão da mídia na chave do desenho + `refreshAssets` (textura antiga segue na tela até a nova chegar, sem piscar) | `src/lib/studio/render/plan.ts`, `engine.ts` | navegador |
| Seletor "Inserir imagem da biblioteca", estado da imagem nas Propriedades e aviso na camada | `MediaLibraryDialog.tsx`, `panels.tsx`, `StudioWorkspace.tsx`, `15-studio-workspace.css` | navegador (`dynamic(ssr:false)`) |
| Biblioteca em memória com as mesmas regras — **só testes** | `tests/support/memory-media.ts` | harness |

## Como funciona para quem usa

- **Inserir**: botão de imagem na barra de ferramentas, **Ctrl/⌘+Shift+K** (atalho do Figma para "inserir imagem"; personalizável) ou a paleta de comandos. O seletor mostra as imagens não arquivadas do workspace com miniatura e o estado da licença ("Licenciada", "Sem licença", "Licença vencida"…). Busca pelo nome vale para a biblioteca inteira (as páginas seguintes vêm sozinhas enquanto há texto). Teclado: Seta para baixo sai da busca para a grade, setas andam na grade, Enter insere, Esc fecha.
- **Camada nova**: proporção original, no máximo 80% do documento (sem ampliar foto pequena), centrada na área visível, encaixe "Conter". Entra como um passo do histórico (Ctrl+Z desfaz; refazer não baixa de novo).
- **Licença**: imagem sem licença comercial válida entra, com aviso para registrar a licença em Mídia antes de publicar a peça (mesma regra do editor v1; a fila de publicação continua sendo quem bloqueia).
- **Propriedades da camada de imagem**: nome do arquivo, selo da licença, tamanho original, estado ("Baixando a imagem…", "Nova tentativa em N s", erro com "Tentar de novo"), encaixe Cobrir/Conter e **Proporção da imagem** (ajusta a altura da caixa à proporção original).
- **Abrir projeto com imagens**: só os ids do documento são assinados, num pedido por lote (até 50 por pedido); enquanto baixa, o canvas mostra o marcador; quando chega, só aquela camada é rasterizada de novo.
- **URL vencida** (10 min) ou recusada pelo Storage: o editor assina de novo uma vez sem contar tentativa. Rede ou servidor fora: tenta de novo em 1 s, 3 s e 9 s e para com o motivo. Sessão vencida: para na hora com "entre de novo".
- **Mídia arquivada / de outro workspace**: a camada ganha um ícone de alerta no painel Camadas, as Propriedades explicam ("não está na biblioteca deste workspace") e o canvas mostra o marcador.
- **Exportar PNG** espera as imagens do documento; se alguma não está disponível, **recusa** dizendo qual camada ("imagem indisponível em “fundo-azul”") em vez de exportar o marcador.
- **Sem sessão**: o botão aparece desabilitado com o motivo ("entre na conta para usar a biblioteca").

## Regras (onde cada uma é garantida)

| Regra | Onde |
|---|---|
| Só membro do workspace ativo lista/assina | Server Action (sessão + `findWorkspace`) e RLS de `media_assets` |
| Assinar só ids do workspace, não arquivados | `signMediaUrls` → `findActiveMedia` (filtro por organização e `archived_at is null`) |
| Entrada: 1–50 uuids; cursor texto ≤ 512 | `parseSignRequest`, `parseCursor` (servidor e harness usam as mesmas) |
| Bucket privado, URL curta | `createSignedUrls(…, 600)`; o editor considera 15 s a menos e renova com 60 s de folga |
| Download compatível com COEP `credentialless` (ADR-003) | `fetch(url, { mode: "cors", credentials: "omit" })`; a miniatura `<img>` carrega sem CORP (credentialless) |
| Memória | bitmaps do documento nunca saem; os outros saem do mais antigo acima de 256 MiB e são fechados (`ImageBitmap.close`) |
| Foto acima de 8192 px no lado maior | reduzida na decodificação (limite do motor do M1); a proporção da camada usa o tamanho original |
| Publicação | intocada: o documento só guarda o id da mídia; `content_hash`/fila continuam no v1 |

## Testes e medições (06/12/2026, saída real)

- `npm run test:unit` → **760 testes, 0 falhas**; `tests/unit/studio-media.test.ts` com 14 testes (ids do documento, lotes, entrada do servidor, camada nova validada pelo histórico, chave de desenho por revisão sem mexer nas outras camadas, e o cache: lote único, ausente sem nova tentativa, servidor fora 1 s → 3 s → 9 s → parada → "Tentar de novo", sessão vencida, URL recusada → nova assinatura, URL perto de vencer renovada e a da miniatura aproveitada, arquivo que não decodifica/404 sem nova tentativa, `ensure` com tempo-limite, teto de memória, `dispose`).
- `node tests/gpu/workspace.mjs` → **51/51** no Chromium 158 (34 anteriores + 17 de mídia contra a biblioteca em memória e um "Storage" em **outra origem**, com CORS e sem CORP, que recusa URL vencida com HTTP 400, como o Supabase). Os pixels são conferidos na tela e no PNG exportado (lido pelo próprio teste).
- `npm run test:gpu` → 72/72 imagens douradas (a revisão 0 não muda nenhuma chave de desenho).

| Medição (Chromium headless, GPU em software, Storage local) | Resultado |
|---|---|
| Clique na miniatura → camada criada (download + decodificação de 2400×1200) | 86–277 ms |
| Clique → pixels da foto na tela | 258–433 ms |
| Recarregar a página → foto de volta na tela (assina + baixa + desenha) | 468–509 ms |
| Foto 8K (7680×4320, PNG de degradê) → na tela | 378–559 ms |
| Arrastar a camada com a foto 8K (4 s) | mediana 59–60 quadros/s (mín. 53–56) |
| Exportar 1920×1080 com a foto 8K | 0,19–0,24 s |
| Memória de um bitmap 8K | 7680 × 4320 × 4 = 126,6 MiB (calculado; fora do heap JS) |

Em produção o tempo até a foto depende da rede até o Supabase Storage (não medido aqui: a rodada não tem sessão real).

## Compatibilidade

| Navegador | Situação |
|---|---|
| Chrome / Edge | 51/51 verificações |
| Safari, Firefox | Não verificados nesta rodada (o contêiner só tem o Chromium do Playwright). APIs usadas: `fetch` CORS, `createImageBitmap`, `ImageBitmap.close`; `createImageBitmap` com `resizeWidth` só para fotos acima de 8192 px. Conferência na pendência do owner |

## Decisões desta rodada

- **Server Actions, não a rota `/api/media/signed-urls`**: mesmo padrão da nuvem (M2.2), entrada revalidada no servidor e harness injetável. A rota antiga continua para o editor v1.
- **Assinatura só do que o documento usa**, em lote no mesmo tique: abrir um projeto com N imagens custa 1 pedido (até 50 ids).
- **Revisão da mídia na chave de desenho**: em vez de esvaziar o cache do motor, só as camadas daquela mídia mudam de chave; a textura anterior serve de prévia até a nova chegar (sem piscar). Com revisão 0 a chave é idêntica à do M1 (imagens douradas intactas).
- **Exportar recusa imagem indisponível** com o nome da camada: exportar o marcador tracejado seria entregar peça errada.
- **Sem miniatura redimensionada no servidor**: a transformação de imagem do Supabase é recurso pago (regra 9, custo zero); a miniatura usa a própria URL assinada, com `loading="lazy"`.
- **Teste à prova de autosave**: recarregar a página menos de 0,8 s depois da última edição perde essa edição (debounce do autosave do M2; documentado no M2). O roteiro espera o autosave antes de recarregar; avisar ao fechar a aba com edição pendente fica como melhoria para um marco de workspace.

## Próximo

**M3 — camadas e máscaras pro** (grupos já existem): máscara de pixel e vetorial, máscara de recorte (clipping), camadas de ajuste, estilos de camada (sombra, contorno, brilho, sobreposição de cor/gradiente), objetos inteligentes com transformação não destrutiva e travas por propriedade. As máscaras são bitmaps da biblioteca (`LayerMask.assetId`) e já passam por este cache (`documentAssetIds` inclui máscaras).

## Capturas (harness do editor, Chromium)

- `docs/studio/m2-3/editor-midia-seletor-1440.png` — seletor com miniaturas de outra origem e selos de licença.
- `docs/studio/m2-3/editor-midia-camada-1440.png` — foto inserida, Propriedades com nome, licença e tamanho original.
- `docs/studio/m2-3/editor-midia-ausente-1440.png` — mídia arquivada: alerta na camada, motivo nas Propriedades, marcador no canvas.
- `docs/studio/m2-3/editor-midia-390.png` — seletor em 390 px.

A rota real `/studio/editor` exige login; sem credencial de teste na rodada, as capturas são do harness (mesmo componente e CSS, sem o shell do app).
