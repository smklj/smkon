# Fábrica de Reels — R4: cortes automáticos

Quarta etapa da Fábrica automática de Reels (plano do owner de 28/11/2026). Parte da `main` com R1, R2 e R3 já mescladas. Sem migration.

## O que faz
No editor de vídeo (Content Studio → aba **Vídeo** → **Montar vídeo**), o painel novo **Cortes automáticos**:
1. a pessoa escolhe as regras: **silêncios e respiros longos**, **retakes** (frases repetidas na legenda automática) e **dividir clipes nas mudanças de cena** (todas ligadas por padrão);
2. **Propor cortes** mede o vídeo montado no navegador: o áudio mixado da linha do tempo (o mesmo código da legenda e da exportação MP4) e quadros de cada clipe, 4 por segundo, reduzidos a 32×32;
3. as regras viram uma **proposta da F5** (Planner → Executor → Verifier → diff): lista de trechos (clicar leva o cursor da prévia até o trecho, para ouvir antes), o que muda no vídeo (clipes, duração, palavras da legenda, camadas) e as checagens;
4. **Aplicar cortes** troca o rascunho num passo só (Ctrl+Z desfaz). Salvar cria versão nova, que precisa de aprovação da versão exata antes de publicar. Se o vídeo mudar depois da proposta, o Aplicar trava.

Custo zero: nada sai do computador, nenhum modelo é chamado. As regras são números conhecidos e explicados nas observações da proposta.

## Regras (`src/lib/factory/cuts.ts`, puro e testado)
| Regra | Como decide |
|---|---|
| Limiar de silêncio | Adapta-se à gravação: ruído = percentil 10 da energia (RMS por 20 ms), fala = percentil 90; o limiar fica a 30% do caminho, entre −55 e −30 dBFS. Silêncio digital (trecho inserido, clipe mudo) não entra na estimativa do ruído |
| Silêncio / respiro | Pausa de **0,5 s ou mais** abaixo do limiar vira corte, deixando **0,15 s** de cada lado. No começo e no fim do vídeo corta até a borda (o gancho começa na fala). Até ruído + 6 dB é "silêncio"; acima, "respiro ou pausa" |
| Retake | Mesma frase (**3+ palavras**, semelhança ≥ 0,8, sem acento e pontuação) recomeçada até **12 s** depois, com até 6 palavras a mais na primeira tentativa e **hesitação antes do recomeço** (pausa ≥ 0,25 s ou pontuação). Corta da primeira tentativa até o recomeço; fica a última. Tentativas encadeadas saem todas |
| Não é retake | Repetição colada ("compra compra compra"); repetição de efeito sem pausa (caso real testado: "…can do for you, ask what you can do for your country" do discurso de JFK) |
| Legenda confiável | Retake só usa a legenda se no máximo 20% das palavras caírem em silêncio. Legenda do roteiro (tempo estimado) não passa: a proposta pede para gerar a legenda automática antes |
| Mudança de cena | Histograma de cor (16 faixas por canal) entre quadros seguidos do mesmo clipe; distância ≥ 0,35 é troca de cena. Trocas a menos de 1 s ficam só com a maior. A cena **divide o clipe** ali, nada é apagado. Troca dentro ou na borda de um corte não divide (o corte já separa) |
| Pedaço curto | Pedaço com menos de 0,25 s entre cortes sai junto (evita piscar) |
| Limites da F4 | Até 40 clipes: saem primeiro as divisões de cena menos marcadas, depois os cortes menores, com observação. Vídeo final com menos de 1 s: a proposta vira erro e nada muda |
| Legenda e camadas | Cada palavra vai para o tempo novo (a palavra dentro de um corte sai; a que atravessa a borda encolhe). Janelas das camadas também. No template `smkon-reels`, gancho e chamada final se refazem pela duração nova |

A R3 anotou que recortar clipes depois da legenda automática deixava as palavras no lugar antigo. Na proposta de cortes isso não acontece: a legenda é remapeada junto. (Os botões manuais de aparar/remover clipe continuam como antes.)

## Arquitetura
- `src/lib/factory/cuts.ts`: regras, montagem da linha do tempo nova e remapeamento (`planAutoCuts`, `applyCuts`, `detectSilences`, `detectRetakes`, `detectSceneChanges`, `frameHistogram`).
- `src/lib/scene/assist/index.ts`: ação `auto-cuts` no Planner da F5; a proposta traz `segments` (cortes, divisões, segundos removidos). Executor e Verifier são os da F5 (formato, travas da marca sem permissão de owner, vínculos, preço sem vínculo).
- `src/lib/scene/assist/diff.ts`: o diff do vídeo agora diz `clipes (1 → 5), duração (12,5 s → 9,0 s), legenda (22 → 19 palavras)`.
- `src/components/studio/video-editor/auto-cuts.ts`: medições no navegador (`analyzeTimeline`: `mixTimelineAudio` a 16 kHz mono + `frameEnergy`; `CanvasSink` do Mediabunny a 32×32 + `getImageData`).
- `src/components/studio/video-editor/AutoCutsPanel.tsx`: painel da proposta, ligado ao `VideoEditor`.

## Como foi testado (resultados reais desta sessão)
- Unitários: `tests/unit/factory-cuts.test.ts`, 16 testes (limiar adaptativo e silêncio digital, silêncio/respiro, retakes simples, encadeados, falsos positivos e o caso real de JFK, legenda do roteiro, histogramas, cena, montagem com o mesmo quadro de origem antes e depois, pedaço curto, buraco entre clipes, teto de 40 clipes, proposta da F5 sem permissão de marca, vídeo zerado). `npm run test:unit`: **637/637**.
- `typecheck`, `lint` (0 erros; 2 avisos antigos em outros arquivos) e `build`: ok.
- **Chromium headless com os mesmos módulos** (harness fora do repo, `fetch` da API simulado): vídeo de teste de 12,5 s → análise em ~0,45 s (625 janelas de áudio, 50 quadros); proposta com silêncio de 2,7 s, 2 respiros e divisão de cena em 8,0 s; 1 → 5 clipes, 12,5 → 9,0 s; Verifier sem erros. O MP4 exportado da proposta (mesmo motor da F4) tem 9,01 s, nenhuma pausa ≥ 0,4 s abaixo de −45 dB (ffmpeg `silencedetect`) e a troca azul → laranja em 4,84 s, onde o clipe novo começa.
- **Retake em fala real**: áudio com "And so, my fellow" + recomeço, transcrito pelo Whisper Base (transformers.js em Node, mesmo modelo da R3) → `buildAutoCaptions` → `planAutoCuts`: o retake sai inteiro (0,47–3,03 s) e a repetição de efeito do discurso fica. A primeira versão da regra cortava essa repetição; a exigência de hesitação antes do recomeço nasceu desse teste. Observação: o Whisper **Tiny** "limpou" o retake e transcreveu só uma vez; o Base (padrão da R3) transcreve as duas.
- E2E `tests/e2e/cuts.spec.mjs`: sobe o vídeo de teste, monta, propõe, confere silêncio, divisão em 8,0 s e o aviso da legenda do roteiro, ouve um trecho, aplica, desfaz, refaz, salva e confere no banco: mais curto, sem buracos, cena laranja num clipe próprio, o trecho do silêncio fora de todos os clipes, legenda em ordem. Resultado: ver o CI do PR.
- Vídeo de teste `tests/e2e/assets/cuts-jfk-vp9.mp4` (88 KB): fala de John F. Kennedy (1961, domínio público, a mesma da R3) com 1,5 s de silêncio inserido e fundo de cor sólida gerado no ffmpeg.

## Decisões tomadas sem o owner
- Silêncio e retake viram **remoção**; mudança de cena vira **divisão** (nada é apagado por cena). O plano dizia "→ `video.clips.set`"; a proposta troca a trilha inteira de clipes e ajusta duração, legenda e template num documento só, pelo mesmo Executor/Verifier da F5.
- Limiar **adaptativo** em vez de fixo (o ruído da sala do vídeo de teste fica perto de −40 dBFS, o mesmo valor que a R3 usa como "som ativo").
- Retake usa a **legenda atual** (não roda o Whisper de novo): quem quiser retakes gera a legenda automática antes. A proposta explica quando a legenda não serve.
- Painel próprio no editor de vídeo, com o mesmo formato do painel de ajustes do editor de camadas (o painel da F5 não existia no vídeo).
- Aplicar é tudo ou nada (como na F5). Aplicar só parte dos trechos fica para depois.

## Limites conhecidos
- Os arquivos dos clipes são baixados inteiros para ler o áudio e os quadros (igual à legenda e à exportação).
- Respiro muito alto (perto da fala) não é detectado; pausa curta (< 0,5 s) fica.
- A mudança de cena compara cor; corte entre duas cenas de cores muito parecidas pode passar.
- Retake depende da qualidade da transcrição (o Tiny pode omitir a primeira tentativa).

## Pendências do owner
- Nenhuma nova. Sem migration, sem credencial, sem custo.
- Merge deste PR (base `main`).

## Próxima etapa
**R5 — montagem automática**: produto + biblioteca de mídia própria/licenciada → timeline completa no `smkon-reels` (≤ 180 s, ≤ 40 clipes, 30 fps, 48 kHz), logo travado, legenda e CTA, reaproveitando `planReelsScript` (R2), `buildAutoCaptions` (R3) e `planAutoCuts` (R4).
