# Fábrica de Reels — R5: montagem automática

Quinta etapa da Fábrica automática de Reels (plano do owner de 28/11/2026). PR empilhado sobre a R4 (`feature/fabrica-r4-cortes`, PR #137), que ainda não está na `main`. Sem migration.

## O que faz
No Content Studio → aba **Vídeo**, depois de **Gerar roteiro** (R2):
1. **Vídeos do produto** procura na biblioteca os vídeos deste produto com licença comercial válida no dia da publicação e põe na lista (com o motivo de cada um). Os do produto que estão sem licença, com licença vencida, revogada, sem uso comercial ou que vence antes do dia da publicação ficam de fora, com o motivo.
2. Em **Montagem automática**, a pessoa escolhe a duração (automática = o roteiro inteiro, ou 15/30/45/60 s) e o som dos clipes (manter ou sem som).
3. **Montar automático** monta o vídeo completo no modelo `smkon-reels` e abre o editor. Tudo continua editável (legenda palavra por palavra, cortes da R4, clipes). Salvar cria versão nova; publicar exige a aprovação da versão exata, como sempre.

A escolha manual continua: **+ Vídeo** e **Montar vídeo** (cada clipe inteiro, na ordem) seguem iguais.

Custo zero: regras puras, nada sai do navegador, nenhum modelo é chamado.

## Regras (`src/lib/factory/assembly.ts`, puro e testado)
| Regra | Como decide |
|---|---|
| Vídeo do produto | O nome do arquivo traz o **código do produto** (8 primeiros caracteres do id) ou **todas** as palavras significativas do nome (3+ letras, ou 2+ com número; sem "para", "com", "kit"...), cada uma inteira: "mesa" não casa com "mesada", "250ml" não aceita "500ml". Palavras seguidas do nome podem vir coladas ("airfryer" = "air" + "fryer"). Nome com menos de 3 palavras significativas ("iPhone 15", "Copo Térmico") só pelo código, porque aceitaria variantes de outro produto. Sem acento e sem diferença de maiúsculas. Vídeo "parecido" **nunca** entra: mostrar outro produto engana quem compra |
| Licença | Só `Licenciada` (mesma regra do banco) e com prazo que cobre o **dia da publicação** (`licenseUntil` novo na rota `/api/media`). Até 8 vídeos, os mais recentes |
| Duração | A **natural do roteiro**: gancho 3 s + cada trecho no ritmo de fala (2,5 palavras/s, mínimo 1,5 s) + chamada 3 s (`scriptNaturalDuration`, R2). Ou a pedida. Limitada ao trecho utilizável dos vídeos e a 180 s; quando os vídeos não bastam, o roteiro é cronometrado no que coube (o que não cabe sai, com o motivo, como na R2) |
| Pontas | Arquivo com 2 s ou mais perde **0,3 s de cada ponta** (tremida de começar e parar de gravar) |
| Tomadas | Cada trecho do roteiro começa numa troca de tomada e vai até o começo do seguinte (entre 6 e ~7,5 s o meio não cabe e o gancho cobre o espaço até a chamada), dividido em tomadas iguais de **até 3,5 s**. Se passar de 40 clipes, as tomadas crescem de 0,5 em 0,5 s. Até 8 vídeos por montagem |
| Qual vídeo | 1) outro vídeo (nunca o da tomada anterior), o menos usado, com trecho novo do tamanho; 2) senão, a sobra (≥ 1 s) de outro vídeo, inteira se o resto da tomada ainda tiver 0,5 s (senão para antes e deixa 1 s); 3) senão, o mesmo vídeo de novo, **pulando até 1 s** da gravação (mínimo 0,2 s) com o trecho que sobra além do necessário, para a troca aparecer; sem sobra, segue contínuo; 4) acabou o trecho novo (só sobras de menos de 0,5 s): recomeça o vídeo mais longo, com aviso |
| Sem repetição | Cada vídeo é lido em ordem, sem repetir trecho enquanto houver trecho novo. Tomadas seguidas do mesmo trecho viram um clipe só |
| Quadro exato | Início, ponto de entrada e duração em quadros de 30/s; a duração de cada clipe fecha no início do próximo (sem buraco nem sobreposição) |
| Camada de cima | A mesma do modelo: **logo travado** (marca), gancho em [0, 3 s), chamada nos 3 s finais, legenda palavra a palavra do roteiro e **preço ligado** à evidência na janela do trecho do preço. Fala editada pela pessoa vira a legenda do vídeo inteiro; preço escrito na fala é recusado |
| Verifier | O vídeo montado passa pelo Verifier da F5 (formato, vínculos com os dados do produto, idade do preço **no dia da publicação**) e a montagem confere que o logo da marca está presente e travado (documento novo: não há versão anterior para comparar travas). Erro bloqueia a montagem; avisos aparecem nas observações. Vídeo sem licença válida na lista (posto à mão) bloqueia a montagem automática |
| Áudio | Exportação em 48 kHz (motor da F4, sem mudança). "Sem som" põe volume 0 em todos os clipes |

## Arquitetura
- `src/lib/factory/assembly.ts`: `selectProductMedia`, `matchProductFile`, `productNameTokens`, `productCode`, `planAssembly` (e as partes testáveis `shotGrid`, `fillShots`, `mergeShots`, `usableRange`).
- `src/lib/factory/script.ts`: `scriptNaturalDuration` (duração em que o roteiro inteiro cabe).
- `src/lib/scene/templates/smkon-reels.ts`: `reelsSceneFromClips` (o template com clipes já cortados); `reelsToScene` passou a usá-la, sem mudar o resultado.
- `src/lib/media/types.ts`: `licenseValidUntil`; `src/app/api/media/route.ts` devolve `licenseUntil` quando a licença é válida.
- `src/components/studio/video-editor/VideoStudio.tsx`: botões **Vídeos do produto** e **Montar automático**, duração e som dos clipes.

Para a R6 (render sem pessoa) e a R8 (missão diária): `selectProductMedia` → medir a duração (Mediabunny, `media-probe.ts`) → `planAssembly` → `exportVideo`. Tudo roda no Chromium headless, sem tela.

## Como foi testado (resultados reais desta sessão)
- Unitários: `tests/unit/factory-assembly.test.ts`, 15 testes (palavras e código do produto; arquivo do produto com nome parecido recusado; seleção por licença e pelo dia da publicação, teto e ordem; montagem com duração natural, tomadas alternadas e no quadro, um corte no começo de cada trecho, marca travada, preço ligado, legenda, Verifier; vídeos curtos; vídeo único com e sem trecho de sobra; 180 s em 40 clipes; som mudo; repetidos, sem duração e curtos; fala editada e preço na fala; divisão de tomada, recomeço com aviso, junção de tomadas e pontas; e, depois da revisão, os falsos positivos de outro produto, o buraco de 6–7,5 s com varredura de durações de 1 a 20 s e 70 vídeos curtos). Mais 1 teste de `licenseValidUntil` em `tests/unit/media.test.ts`. `npm run test:unit`: **657/657**.
- `typecheck`, `lint` (0 erros; 2 avisos antigos em outros arquivos) e `build`: ok.
- **Chromium headless com os mesmos módulos** (harness fora do repo: esbuild do `src` + servidor estático com Range + Playwright, `fetch` de `/api/media/signed-urls` simulado). Dois vídeos gerados no ffmpeg com o **número do quadro gravado em barras** (A: 12,5 s, B: 4 s). No navegador: duração medida pelo Mediabunny → `selectProductMedia` (o vídeo de outro produto ficou de fora) → `planAssembly` → `exportVideo` (motor da F4). Resultado: 12,3 s, 6 clipes alternando A e B, MP4 H.264 30 quadros/s com áudio Opus **48 kHz**, exportado em ~3,8 s. Lendo as barras de **cada um dos 369 quadros** do MP4: **369/369** mostram exatamente o quadro do arquivo que a montagem planejou (desvio 0). Com "sem som", todos os clipes saem com volume 0 e o MP4 sai sem trilha de áudio (comportamento da exportação da F4 quando nada soa).
- E2E `tests/e2e/assembly.spec.mjs`: produto com preço e benefício verificados, dois vídeos licenciados com o nome do produto e um sem licença; gera o roteiro, acha os vídeos (o sem licença fica de fora com o motivo), monta sem som, salva e confere no banco: modelo `smkon-reels`, 3 a 40 clipes dos dois vídeos, sem buraco, no quadro, sem a ponta inicial, volume 0, logo travado, gancho em 0–3 s, preço ligado dentro do meio, legenda sem preço. **Passou no CI**: Playwright · Staging 51/51 em `22f3e2b` e em `ddb8eaa` (E2E da R5 em ~55 s). O "Build local" só roda em PR para a `main`.

## Revisão independente (subagente revisor-smkon)
Dois bloqueios encontrados e corrigidos nesta branch, com teste que falhava antes:
- **clipe além do fim do arquivo**: com 6 a ~7,5 s o meio do roteiro não cabe e sobra um espaço entre gancho e chamada; o clipe do gancho era esticado até a chamada, além do trecho planejado (caso real: dois takes de 4,044 e 4,434 s → clipe até 4,567 s num arquivo de 4,044 s). Agora as tomadas cobrem o vídeo inteiro e a montagem confere que nenhuma passa do arquivo;
- **falso positivo de outro produto**: o casamento por pedaço de palavra e só pelas 4 primeiras palavras aceitava "lapiseira" para "Lápis", "mesada" para "Mesa", o "500ml" para o "250ml" e "iphone-15-pro-max" para "iPhone 15". Agora: todas as palavras, inteiras, e nome curto só pelo código.

Melhorias aplicadas: trocar produto ou data tira da lista os vídeos achados automaticamente; vídeo sem licença posto à mão bloqueia a montagem automática; Verifier no dia da publicação e conferência do logo travado; até 8 vídeos por montagem (70 vídeos curtos estouravam 40 clipes); erro anterior some ao montar; observações e busca anunciadas por leitor de tela; sobra de vídeo usada inteira para não deixar farelo.
Aceitos por ora: o E2E envia 3 arquivos por execução e não apaga (mesmo padrão dos outros testes; a biblioteca não tem exclusão); item sem URL assinada some sem aviso.

## Decisões tomadas sem o owner
- **Vídeo do produto pelo nome do arquivo** (código ou todas as palavras), sem migration. Uma tabela de vínculo mídia ↔ produto seria mais forte, mas exige migration remota; fica como sugestão para a R8. Vídeo "parecido" nunca entra sozinho: a pessoa pode pôr à mão com **+ Vídeo**.
- **Modo B-roll**: a montagem cobre o roteiro com tomadas dos vídeos do produto e a legenda do roteiro (não há locução: voz sintética paga está fora do custo zero). Gravação falada continua pelo caminho R3 (legenda pelo Whisper) + R4 (cortes) no editor; a R5 não roda os cortes da R4 sobre B-roll.
- **Duração padrão = roteiro inteiro** (nada sai por falta de tempo, nada fica esticado). A pessoa pode pedir 15/30/45/60 s.
- **Som dos clipes mantido por padrão**; "sem som" é opção (a biblioteca não tem trilha licenciada para pôr no lugar).
- Saltos de até 1 s quando o mesmo vídeo segue em outra tomada, só com trecho de sobra.
- PR empilhado sobre a R4 (as duas mexem no editor de vídeo e no estúdio); base = `feature/fabrica-r4-cortes`.

## Limites conhecidos
- O nome do arquivo decide o que é do produto. Arquivo sem o código nem as palavras não é achado (a observação explica como nomear).
- A montagem não olha o conteúdo do vídeo (cena, foco, rosto): escolhe trechos em ordem. Trocas de cena dentro de uma tomada não são evitadas (dá para dividir depois com os cortes da R4).
- A legenda é a do roteiro, com tempo estimado (como na R2).
- A biblioteca é lida até 1000 arquivos (5 páginas da rota).

## Pendências do owner
- Nenhuma nova: sem migration, sem credencial, sem custo.
- Merge da R4 (#137) antes deste PR; depois, este PR passa a ter a `main` como base.
- Decidir se a R8 deve ganhar o vínculo mídia ↔ produto (migration) em vez do nome do arquivo.

## Próxima etapa
**R6 — render sem pessoa**: o mesmo motor (WebCodecs + Mediabunny 1.66.5) em Chromium headless no GitHub Actions, dentro da cota gratuita (conferir a cota antes), enviando o MP4 para o Storage. O harness desta etapa já mostra a cadeia `selectProductMedia` → `planAssembly` → `exportVideo` rodando headless.
