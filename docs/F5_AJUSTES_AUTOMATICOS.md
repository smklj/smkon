# F5 — Ajustes automáticos sobre o documento de cena

**Branch:** `feature/f5-ajustes-automaticos` · **Data:** 28/11/2026

## Decisão do owner
Nada com custo. A F5 não chama modelo de linguagem: cada ajuste é uma regra conhecida e explicável. Na tela aparece como **"Ajustes automáticos"**, não como IA generativa.

## Como funciona (Planner → Executor → Verifier)
1. **Planner** (`src/lib/scene/assist/index.ts`): a ação lê a peça e devolve operações (`operations.ts`). Quando o template da marca redesenha a peça inteira, devolve o documento novo.
2. **Executor:** aplica o plano numa cópia. A peça aberta não muda.
3. **Verifier** (`src/lib/scene/assist/verify.ts`): usa as mesmas regras do editor, da API e da fila.
   - formato do documento (`parseSceneDocument`);
   - travas de marca e de posição (`assertLocksRespected`);
   - vínculos com o produto: preço sempre com fonte e data; texto igual ao dado (`assertBindingsMatch`);
   - idade da evidência de preço: **7 dias**, regra igual à de `scene_evidence`. Passou do prazo, é erro; dentro do prazo, é aviso com a data limite;
   - preço digitado sem vínculo: aviso.
4. **Diff revisável** (`src/lib/scene/assist/diff.ts`): uma lista em português do que muda (tamanho da peça, páginas, camadas incluídas, removidas, reordenadas ou alteradas, com os campos), mais a prévia do depois.
5. **Aplicar:** só o clique da pessoa aplica. A proposta entra como um passo de desfazer e só muda o rascunho. Salvar cria versão nova, que precisa de aprovação da versão exata antes de publicar.

O Planner é uma interface. Um modelo de IA pode ser ligado depois como mais uma ação, passando pelo mesmo Executor e Verifier. Hoje não há nenhum ligado.

## Ações da v1
| Ação | O que faz |
|---|---|
| Adaptar formato | Muda para 1:1, 4:5 ou 9:16 pelo template da marca quando ele existe. Sem template, usa a adaptação genérica e diz isso na proposta |
| Atualizar dados do produto | Troca preço, fonte e avaliação ligados pela evidência verificada mais recente |
| Trazer para a área segura | Move textos e selos que vazam para dentro das margens (feed 54 px; 9:16 com topo 250 px, base 420 px e laterais 60 px). Selo com `fitText` acompanha o texto. Fundos, camadas travadas e camadas maiores que a área ficam no lugar e viram observação. **Camada da marca nunca é movida por regra**, nem para owner |

Margens em `SAFE_AREA`: ajustáveis num lugar só.

## Interface
Painel **Ajustes automáticos** no editor de camadas (`AssistPanel.tsx`): ações, proposta com "O que muda", prévia, erros (impedem aplicar) e avisos, e os botões Aplicar e Descartar. Se a peça mudar depois da proposta, o Aplicar trava e pede uma proposta nova.

## Fora desta versão
- Editor de vídeo: o painel está só no editor de camadas (imagem e carrossel).
- A área segura vale para a página aberta, porque só ela está desenhada para medir.
- Aplicar parte da proposta (hoje é tudo ou nada).
- Contraste de texto, texto estourando a caixa e legenda a partir do roteiro ficam para a próxima etapa.
- Os botões antigos (Formato e "Atualizar dados do produto" da barra) continuam aplicando direto. Unificar com o painel é decisão de UX para depois.

## Testes
- `tests/unit/scene-assist.test.ts`: 11 testes (área segura, travas, selo junto, evidência de 7 dias no fuso de Brasília, diff, formato, falha do plano sem documento inválido).
- `npm run test:unit`: **531/531**.
- `typecheck`, `lint` (0 erros) e `build`: ok.
- E2E (`tests/e2e/studio.spec.mjs`): o editor propõe, aplica e desfaz a área segura. Na oferta, mostra dados já atualizados, adapta para 4:5 com prazo do preço e descarta. Resultado: ver o CI do PR.
- Sem migration nova.
