# S24 — Missões de agentes (execuções recorrentes por agenda)

**Branch:** `feature/s24-agent-missions` · **Base:** `main` em `22c24e0` · **Plano:** `PLANO_AUTONOMIA` (Centro de Comando Autônomo, fase 1)

## O que muda

Uma **missão** é um objetivo permanente de um agente com agenda própria: todo dia, toda semana ou a cada N horas, no horário de Brasília. Quando vence, o worker do servidor coloca **uma execução comum na fila**. Essa execução passa pelas mesmas barreiras de uma execução manual: kill switch, limite de 24 h, limite de passos, allowlist de ferramentas e Verifier.

Missões não publicam nada. Elas só criam execuções, e nenhum agente tem ferramenta de publicação.

| Área | Mudança |
|---|---|
| Banco | Migration `20261124100000_agent_missions.sql`: tabela `agent_missions` (RLS, leitura para membros, sem escrita direta, sem DELETE, auditoria); coluna anulável `agent_runs.mission_id`; funções `agent_mission_next_run`, `agent_create_mission`, `agent_set_mission_enabled`, `agent_archive_mission` (owner/admin) e `agent_enqueue_due_missions` (só `service_role`) |
| Worker | `tick` chama `agent_enqueue_due_missions` antes de expirar e reservar. Falha nas missões (por exemplo, migration ainda não aplicada) só é registrada; a fila existente continua. Resposta do worker ganha `missions: { enqueued, skipped, error }` |
| App | Seção **Missões** em `/agentes`: lista com agenda, próxima execução, última execução e motivo de pulo; criar, pausar, retomar e arquivar. Sem a migration, a seção mostra "migration pendente" e o restante da página funciona |

## Regras no banco

- **Responsável:** a execução é criada em nome de quem criou ou retomou a missão por último. Se essa pessoa deixar de ser owner/admin, a missão é pausada (`owner_not_allowed`) e nada roda em nome dela.
- **Sem acúmulo:** a próxima execução é calculada a partir de agora, nunca da hora perdida. Uma missão não cria execução nova enquanto a anterior está ativa (`previous_run_active`).
- **Pulos registrados:** `kill_switch`, `previous_run_active`, `run_limit_reached`, `max_steps_above_limit`. A agenda avança e o motivo aparece na tela.
- **Teto:** 20 missões ativas (não arquivadas) por workspace.
- **Erros novos:** `invalid_mission_name`, `invalid_mission_schedule`, `invalid_timezone`, `mission_limit_reached`, `mission_not_found`, `mission_archived`, `invalid_mission_state`.

## Testes executados (resultados reais, 24/11/2026)

| Verificação | Resultado |
|---|---|
| `npm run test:db` (PostgreSQL 16 + shim) | 33/33 arquivos; `022_agent_missions` com 55 checagens |
| `npm run test:unit` | 500/500 (13 novos em `agents-missions.test.ts`; 1 ajuste em `agents-worker.test.ts` para a nova chamada e o campo `missions`) |
| `npm run typecheck` · `lint` · `build` | sem erros; `/agentes` no build |
| E2E | teste novo em `agents.spec.mjs` (criar, pausar, retomar, arquivar). É pulado enquanto a migration não estiver no banco do Preview |

## Staging (28/11/2026, autorizado pelo Owner)

- Migration aplicada no staging (`xoyasrizivadxnpmzzno`). As 5 funções conferem por MD5 com um banco montado a partir do Git; RLS ligada com 1 política de leitura; `anon` sem acesso; `authenticated` não executa `agent_enqueue_due_missions` nem insere direto.
- E2E no preview contra o staging: 42/42, incluindo o teste das missões.
- Duas missões de teste ficaram pausadas no workspace QA, criadas pelas tentativas que falharam antes da correção do teste.

## Produção (28/11/2026, autorizado pelo Owner)

- PRs #124 (rotas → `/painel`) e #122 (missões) na `main` (`da82039`).
- Migration aplicada na produção (`hpplboyysmfcjsnjrdmw`), versão alinhada para `20261124100000`. As 5 funções conferem por MD5 com o staging e com o Git; RLS e privilégios iguais.
- **Agendamento (S23) pelo Supabase, escolhido pelo Owner:** `pg_cron` e `pg_net` instalados; job `smkon-agent-worker` a cada 15 min. Ele não está nas migrations porque depende de segredo e de chamada de rede no banco remoto. SQL aplicado:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule(
  'smkon-agent-worker',
  '*/15 * * * *',
  $job$
  select net.http_get(
    url := 'https://smkon.vercel.app/api/agents/worker',
    headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret),
    timeout_milliseconds := 290000
  )
  from vault.decrypted_secrets s
  where s.name = 'agent_worker_cron_secret' and length(s.decrypted_secret) >= 32;
  $job$
);
```

- **Segredo:** `CRON_SECRET` de Production rotacionado (o valor anterior era *sensitive* e não podia ser lido) e gravado também no Vault (`agent_worker_cron_secret`); produção publicada de novo (`dpl_Ap6iczzufXgmYV7mvPVbv13pyGbz`). Teste pelo próprio pg_net: o worker aceitou o Bearer e respondeu `503 service_not_configured`.
- `pg_net`: as funções `net.http_*` têm EXECUTE para PUBLIC concedido pelo `supabase_admin` (padrão da plataforma, não revogável pelo `postgres`). O schema `net` não é exposto pela API REST.
- O cron diário da Vercel (`17 11 * * *`) continua ativo e usa o mesmo `CRON_SECRET`.

## Pendências do Owner 🔐

1. **`SUPABASE_SECRET_KEY` em Production.** Não existe; é o que falta para o worker rodar. Hoje ele responde `503 service_not_configured` a cada 15 min.

## Próximo passo

S25: caixa de aprovação única (`docs/S25_CAIXA_APROVACAO.md`); depois gatilhos por evento e níveis de autonomia por missão.
