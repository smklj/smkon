# Fábrica de Reels — R2: roteiro automático

Segunda etapa da Fábrica automática de Reels (plano do owner de 28/11/2026). Empilhada na R1 (PR #132): usa os padrões de gancho das referências.

## O que faz
No Content Studio, aba **Vídeo**, o painel **Roteiro automático**:
1. busca e escolhe o produto, o padrão do gancho ("pelas referências" ou um fixo) e o dia da publicação;
2. **Gerar roteiro** chama `POST /api/factory/script` (só leitura) e preenche gancho, chamada final e roteiro;
3. mostra os trechos com o tempo de cada um, o preço com fonte, data e **até quando vale**, a legenda sugerida do post (com botão de copiar) e as observações (o que ficou de fora e por quê);
4. **Montar vídeo** cria o documento no modelo `smkon-reels` com a legenda cronometrada por trecho e o **preço ligado à evidência** na tela.

Tudo continua editável. Gancho, chamada ou roteiro trocados pela pessoa substituem só aquele campo; o resto é recalculado na duração real dos clipes.

## Regras (sem modelo de linguagem, custo zero)
| Parte | Regra |
|---|---|
| Gancho (0–3 s) | Padrão mais usado nas referências ativas da R1 (as ligadas ao produto pesam 3, as outras 1). Só as **etiquetas** são lidas: nenhum texto de outro criador é reaproveitado. Sem referência: "ACHADO QUE VALE CADA CENTAVO". |
| Ganchos possíveis | achado, preço, pergunta, lista ("N MOTIVOS PARA TER ISSO", com N = benefícios que ficaram no vídeo), review (sem dizer "testei"), comparação, tutorial, prova social. Cada um tem pré-requisito (ex.: preço na tela, 2+ benefícios, avaliação ≥ 4,5 ou sinal de demanda). Sem o pré-requisito, passa para o próximo. |
| Nunca usados | **Urgência** (escassez sem prova) e **antes e depois** (a mídia própria precisaria provar). Aparecem nas observações quando as referências usam. |
| Meio | Por prioridade: preço, nome do produto, até 3 benefícios, avaliação (≥ 4), sinal de demanda, reembolso. Ritmo de 2,5 palavras/s, mínimo 1,5 s por trecho. O que não cabe sai, com o motivo; o nome do produto encurta antes de sair. |
| Chamada (últimos 3 s) | "LINK NA BIO". |
| Benefícios e prova | Só de **evidência verificada** do produto (texto da afirmação revisada, kind `other`, `rating`, `demand_signal`, `refund_policy`). Afirmação com link, com preço (moeda, "N reais" ou valor com centavos, como 49,90) ou com mais de 110 caracteres não vira fala. Avaliação e sinal de demanda vistos há mais de 90 dias do dia da publicação não são ditos. Pendente ou rejeitada não entra. |
| Preço | A evidência de preço **verificada** mais recente, se vista até **7 dias** antes do dia da publicação (mesma regra da fila `scene_evidence`). Fora disso, o vídeo sai sem preço e diz por quê. |
| Preço na tela, nunca na fala | O preço não entra na fala nem na legenda do vídeo. Aparece em camadas `price` e `price-source` ligadas à mesma evidência (`bind`), na janela do trecho "Olha o preço.". O servidor confere ao salvar (preço forjado devolve 400) e a fila confere os 7 dias ao agendar. Roteiro editado com preço digitado é recusado. |
| Legenda do post | Gancho falado, nome, preço com fonte e data (só se o preço está no vídeo), benefícios, "Link na bio." e, para produto de **afiliado**, "Link de afiliado: posso receber comissão pelas compras." |

## Template `smkon-reels` (compatível com vídeos já salvos)
- Parâmetro opcional `price: { productId, evidenceId, start, end }`. Sem ele, nada muda.
- Refazer a camada de cima (corte, formato, troca de texto) mantém o preço e seus vínculos. A janela fica entre o gancho e a chamada; se o vídeo encolher e não sobrar 1 s ali, o preço passa a cobrir o vídeo todo: **preço ligado nunca some por causa de um corte**.
- "Atualizar dados do produto" (F5) troca preço e fonte juntos pela evidência verificada mais recente. O vínculo das camadas é a fonte da verdade: depois de atualizar, cortar ou trocar texto mantém a evidência nova (o template acompanha).

## Arquivos
- `src/lib/factory/script.ts` (planejador puro: `planReelsScript`, `timeScript`, `scriptCaptions`, `scriptToReelsScene`), `src/lib/factory/schema.ts` (pedido da rota), `src/lib/factory/service.ts` (busca dados)
- `src/app/api/factory/script/route.ts` (POST, owner/admin, sem gravar nada)
- `src/lib/scene/templates/smkon-reels.ts` (preço ligado, `priceWindow`, `reelsDuration`), `src/lib/scene/assist/verify.ts` (`priceEvidenceLastDay` compartilhado)
- `src/lib/references/repository.ts` (`listReferenceHookTags`: sem a tabela da R1, lista vazia)
- `src/components/studio/video-editor/VideoStudio.tsx` e `src/styles/13-scene-editor.css`
- Testes: `tests/unit/factory-script.test.ts`, `tests/e2e/factory.spec.mjs`

## Decisões tomadas sem o owner
- Preço com prioridade sobre o nome do produto no meio do vídeo (é o centro da oferta e tem prova).
- Preço só na tela (camadas ligadas), nunca na fala: a legenda não passa pelas checagens de vínculo da fila.
- Urgência e antes e depois fora do roteiro automático.
- Sem migration: o roteiro não é gravado à parte; vive no documento da peça (gancho, chamada, legenda e vínculos) e a legenda do post é sugerida para copiar.
- Avaliação abaixo de 4 não é citada.

## Revisão independente (subagente revisor-smkon)
Sem bloqueio de merge. Corrigido nesta branch: depois do F5, refazer a camada de cima voltava o vínculo para a evidência antiga (salvar daria 400); preço escrito sem moeda ("49,90", "BRL 49.90") passava para a fala; prova antiga era dita como atual (agora 90 dias); com clipes trocados depois de gerar, o painel mostrava o roteiro da duração antiga (agora recalcula e atualiza os campos não editados); aviso de até quando vale o preço da legenda copiada; tempo extra de "lista" só quando lista é o primeiro padrão.
Aceitos por ora: trocar produto, padrão ou data descarta edições feitas depois de gerar; apagar as camadas de preço pela API deixa o template sem refazer a camada de cima (o editor já trata como editado à mão); a legenda do post (com o aviso de afiliado) depende de copiar.

## Limites conhecidos
- Preço exige vídeo de ao menos 7,5 s (3 s de gancho + 1,5 s + 3 s de chamada).
- O tempo das palavras é estimado pelo tamanho; a legenda exata virá da transcrição (R3).
- A legenda do post não é gravada na peça automaticamente (botão copiar); a R5/R7 cria a peça completa.

## Próxima etapa
**R3 — legenda automática grátis**: Whisper no navegador (transformers.js) sobre a mídia própria → `CaptionTrack` palavra a palavra; fallback é esta legenda do roteiro.
