---
name: smkon-verificacao
description: Bateria de checagens do SMKON antes de dizer que algo está pronto (unitários, SQL, typecheck, lint, build, E2E, CI). Use antes de abrir PR, antes de relatar conclusão e ao revisar um PR.
---

# Verificação antes de dizer "pronto"

Rode e copie o resultado real de cada linha. Nada de "deve passar".

| Checagem | Comando | O que vale |
|---|---|---|
| Unitários | `npm run test:unit` | `# fail 0`; anote o total (`# tests N`) |
| SQL | `npm run test:db` | todos os arquivos ok (quando há migration ou função nova) |
| Tipos | `npm run typecheck` | sem erros |
| Lint | `npm run lint` | sem erros |
| Build | `npm run build` | conclui; rotas novas aparecem na lista |
| E2E | `npx playwright test` local ou o job "Playwright · Build local" do PR | verde; passos novos cobrindo a tela alterada |
| CI do PR | `gh api repos/smklj/smkon/commits/<sha>/check-runs --jq '.check_runs[] | "\(.name) \(.status) \(.conclusion)"'` | tudo `success`; `cancelled` substituído por nova execução não é falha, mas diga isso |

Também confira:
- Regras do domínio: travas de marca, evidência de preço ≤ 7 dias, separação vendas/afiliados/mídia, aprovação por `content_hash` intacta.
- Segurança: RLS em tabela nova, nenhum segredo no diff (`git diff origin/main | grep -iE "key|secret|token"` e revise o que aparecer).
- Interface: estados de carregamento, erro e vazio; acessibilidade básica (rótulos, foco, contraste).

Se algo falhar: causa raiz, correção e nova rodada. Nunca pule, desligue ou marque teste como ignorado para ficar verde.
