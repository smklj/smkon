# S25a — Caixa de aprovação única

**Branch:** `feature/s25-approval-inbox` · **Base:** `main` em `da82039` · **Plano:** `PLANO_AUTONOMIA` (Centro de Comando Autônomo, fase 2)

## O que muda

Nova página **`/aprovacoes`** ("O que espera você"), aberta pelo link "Caixa de aprovação" da fila no painel. Ela junta, num lugar só, tudo o que espera uma decisão humana no workspace:

| Seção | Fonte | Leva para |
|---|---|---|
| Conteúdos para aprovar | `content_items` em rascunho; marca os propostos por agente e os editados depois de aprovados | Studio (aprovação da versão exata) |
| Evidências para verificar | `product_evidence` com `review_status = 'pending'` | página do produto |
| Ações externas | `external_action_requests` em `pending_approval` | Admin → Integrações |
| Publicações que falharam no teste | `publication_jobs` em `dry_run_failed` (desde 24 h atrás) | Calendário |
| Agentes com falha (24 h) | `agent_runs` com `status = 'failed'` | detalhe da execução |
| Missões puladas (24 h) | `agent_missions` com `last_skip_reason` | Agentes |

No topo, um resumo das últimas 24 horas: quantas decisões esperam, quantos alertas há e quantas execuções de agentes terminaram ou falharam.

## Decisões

- **Só leitura.** A caixa não aprova, publica nem gasta: cada item leva ao módulo de origem, onde as regras (hash exato, papéis, RLS) já valem. Sem migration.
- **RLS de cada tabela.** Consultas com o cliente da sessão, sempre filtradas pelo workspace.
- **Falha isolada.** Tabela ausente num ambiente → seção "indisponível"; erro de permissão sobe e aparece como erro da página (não é escondido).
- **Totais reais.** Cada seção mostra até 10 itens e o total vindo do banco.

## Arquivos

- `src/lib/inbox/types.ts`, `src/lib/inbox/repository.ts`
- `src/app/(app)/aprovacoes/page.tsx`
- `src/app/(app)/painel/page.tsx` (link da fila)
- `tests/unit/inbox.test.ts` (7 testes), `tests/e2e/navigation.spec.mjs` (rota e teste da caixa)

## Testes executados (28/11/2026)

| Verificação | Resultado |
|---|---|
| `npm run test:unit` | 527/527 (7 novos) |
| `npm run typecheck` · `lint` · `build` | sem erros (2 avisos já existentes em arquivos da loja); `/aprovacoes` no build |
| E2E | no CI do PR |

## Próximo passo

S25b: gatilhos por evento nas missões (venda na Hotmart, evidência nova, conteúdo aprovado) e níveis de autonomia por missão.
