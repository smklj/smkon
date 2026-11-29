---
name: smkon-migration
description: Escreve, testa e aplica (só com autorização) migrations do Supabase do SMKON, sempre staging antes de produção. Use ao criar ou alterar tabela, função, RLS ou trigger, ou quando o owner autorizar aplicar uma migration.
---

# Migration no SMKON

## Escrever
- Arquivo `supabase/migrations/<AAAAMMDDHHMMSS>_<nome>.sql`, idempotente onde der (`if not exists`, `create or replace`).
- Toda tabela nova: `enable row level security`, `revoke all ... from public, anon, authenticated`, grants mínimos e policies por `organization_members`.
- Escrita sensível só por função `security definer` com `set search_path = ''`, validação de papel e auditoria (`audit_log`).
- Nada de `drop` de dados; mudanças destrutivas exigem plano e autorização à parte.
- Teste em `supabase/tests/NNN_<nome>.test.sql` cobrindo RLS, papéis e casos de erro.

## Testar (sempre)
- `npm run test:db` (ou `bash scripts/test-db.sh shim`, como no CI) e confira o arquivo novo passando.

## Aplicar (somente com autorização explícita do owner nesta conversa)
1. Confira o estado: `list_migrations` em staging (`xoyasrizivadxnpmzzno`) e produção (`hpplboyysmfcjsnjrdmw`). Anote divergências.
2. Confira se os dados atuais respeitam constraints novas (select de contagem por valor) antes de aplicar.
3. Aplique em **staging** com o conteúdo exato do arquivo da `main` (sem `begin`/`commit` externos; a ferramenta já usa transação). O hook pede confirmação: o owner precisa aprovar o card.
4. Verifique: `list_migrations`, objetos criados e, para funções, compare `md5(pg_get_functiondef(...))` com um banco local montado do Git.
5. Rode o E2E de staging, se existir.
6. Só então **produção**, com a mesma verificação.
7. Registre no doc da fase e no projeto: versão, horário (UTC), ambiente e resultado.

Se a confirmação não for respondida, não insista em loop: avise o owner e deixe pendente.
