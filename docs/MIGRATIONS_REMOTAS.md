# Migrations remotas pelo GitHub Actions

Workflow: `.github/workflows/migrations.yml` ("Migration remota"). Script: `scripts/apply-migration.sh`.

## Por que existe
O MCP do Supabase pede uma confirmação própria para SQL "destrutivo" (ex.: `drop constraint if exists`),
e essa janela nem sempre aparece no app. Resultado: migrations autorizadas pelo owner ficavam paradas.
O workflow aplica a migration direto no Postgres, com as mesmas regras do projeto.

## Regras
- Disparo só manual (`workflow_dispatch`) e só a partir da `main`. Branch qualquer é recusada.
- Uma migration por vez, pelo nome do arquivo em `supabase/migrations`.
- `dry-run` (padrão) executa tudo e desfaz no fim. Use antes do `apply` para validar contra o banco real.
- `apply` executa e registra em `supabase_migrations.schema_migrations` com a versão do arquivo.
- Tudo numa transação só: se algo falha, nada fica no banco e nada é registrado.
- Migration já registrada (mesmo nome ou mesma versão) não roda de novo.
- A URL do banco precisa conter o ref do projeto escolhido; segredo trocado é recusado.
- `begin;`/`commit;` soltos no arquivo são retirados (a transação é do script). Mais de um bloco: recusado.
- Ordem: staging antes de produção. Produção só com autorização explícita do owner.
- O hook `.claude/hooks/guard.mjs` pede autorização quando um agente dispara o workflow em modo `apply`.

Por que não `supabase db push`: as versões registradas nos bancos hospedados não batem com os prefixos
dos arquivos (foram aplicadas pelo MCP com o horário da aplicação). O `db push` trataria tudo como pendente.

## Configuração (uma vez, só o owner)
1. GitHub → Settings → Environments: criar `staging` e `production`.
2. Em cada um, secret `SUPABASE_DB_URL` com a connection string do projeto certo:
   Supabase → Project → Connect → **Session pooler** (IPv4; o host direto `db.<ref>.supabase.co` é só IPv6
   e o runner do GitHub não alcança). Formato: `postgresql://postgres.<ref>:<senha>@aws-...pooler.supabase.com:5432/postgres`.
   - staging: ref `xoyasrizivadxnpmzzno`
   - production: ref `hpplboyysmfcjsnjrdmw`
3. Recomendado: em `production`, ligar **Required reviewers** com o owner. Assim, mesmo disparado, o job
   espera o clique do owner no GitHub.

## Como usar
Actions → "Migration remota" → Run workflow (branch `main`) → ambiente, arquivo e modo.
Depois do `apply`, conferir os objetos criados (tabelas, policies, funções) e registrar no doc da fase.

## Testes
`bash scripts/test-apply-migration.sh` (roda no job "Database migrations and SQL tests" do CI):
nome inválido, arquivo inexistente, segredo de outro projeto, modo inválido, dry-run sem efeito,
apply com registro, reaplicação ignorada, falha sem efeito parcial, `:variavel` preservada no SQL,
arquivo com vários blocos de transação recusado.
