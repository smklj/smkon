#!/usr/bin/env bash
# Testa scripts/apply-migration.sh num banco descartável. Nunca aponte para o Supabase hospedado.
#
#   DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres bash scripts/test-apply-migration.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADMIN_URL="${DATABASE_ADMIN_URL:-postgres://postgres:postgres@localhost:5432/postgres}"
case "$ADMIN_URL" in
  *supabase.co*|*supabase.com*) echo "Recusado: DATABASE_ADMIN_URL aponta para Supabase hospedado." >&2; exit 2 ;;
esac

DB="smkon_apply_test_$(date +%s)_$$"
URL_PATH="${ADMIN_URL%%\?*}"
URL_QUERY="${ADMIN_URL#"$URL_PATH"}"
TEST_URL="${URL_PATH%/*}/$DB$URL_QUERY"
WORK="$(mktemp -d)"
cleanup() {
  rm -rf "$WORK"
  psql "$ADMIN_URL" -X -q -c "drop database if exists $DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

psql "$ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "create database $DB" >/dev/null
psql "$TEST_URL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
SQL

# O ref de teste é o nome do banco descartável (está na URL).
REF="$DB"
export MIGRATIONS_DIR="$WORK"
export SUPABASE_DB_URL="$TEST_URL"
APPLY="$ROOT/scripts/apply-migration.sh"
q() { psql "$TEST_URL" -X -q -t -A -v ON_ERROR_STOP=1 -c "$1"; }
ok() { echo "  ✓ $1"; }
die() { echo "  ✗ $1" >&2; exit 1; }
expect_fail() { # descrição, comando...
  local desc="$1"; shift
  if "$@" >/dev/null 2>&1; then die "$desc: devia falhar"; fi
  ok "$desc"
}

cat > "$WORK/20990101000000_teste_ok.sql" <<'SQL'
begin;
create table public.teste_ok (x int, nota text default ':version');
insert into public.teste_ok (x) values (1);
commit;
SQL
cat > "$WORK/20990101000001_teste_quebrado.sql" <<'SQL'
create table public.teste_quebrado (x int);
select * from tabela_que_nao_existe;
SQL
cat > "$WORK/20990101000002_teste_tx.sql" <<'SQL'
begin;
create table public.a (x int);
commit;
begin;
create table public.b (x int);
commit;
SQL

echo "apply-migration.sh"
expect_fail "nome fora do padrão é recusado" bash "$APPLY" "teste.sql" "$REF" dry-run
expect_fail "arquivo inexistente é recusado" bash "$APPLY" "20990101000099_nao_existe.sql" "$REF" dry-run
expect_fail "segredo de outro projeto é recusado" bash "$APPLY" "20990101000000_teste_ok.sql" "outro_ref" apply
expect_fail "modo inválido é recusado" bash "$APPLY" "20990101000000_teste_ok.sql" "$REF" force

bash "$APPLY" "20990101000000_teste_ok.sql" "$REF" dry-run >/dev/null
[ "$(q "select to_regclass('public.teste_ok') is null")" = "t" ] || die "dry-run deixou a tabela criada"
[ "$(q "select count(*) from supabase_migrations.schema_migrations")" = "0" ] || die "dry-run registrou a migration"
ok "dry-run executa e desfaz tudo"

bash "$APPLY" "20990101000000_teste_ok.sql" "$REF" apply >/dev/null
[ "$(q "select count(*) from public.teste_ok")" = "1" ] || die "apply não criou os dados"
[ "$(q "select nota from public.teste_ok")" = ":version" ] || die "o psql trocou :version dentro do SQL"
[ "$(q "select name from supabase_migrations.schema_migrations where version = '20990101000000'")" = "teste_ok" ] || die "apply não registrou"
ok "apply grava e registra versão e nome"

out="$(bash "$APPLY" "20990101000000_teste_ok.sql" "$REF" apply)"
[[ "$out" == *"já está registrada"* ]] || die "reaplicar devia ser ignorado"
[ "$(q "select count(*) from public.teste_ok")" = "1" ] || die "reaplicar duplicou dados"
ok "migration já registrada não roda de novo"

expect_fail "SQL com erro falha" bash "$APPLY" "20990101000001_teste_quebrado.sql" "$REF" apply
[ "$(q "select to_regclass('public.teste_quebrado') is null")" = "t" ] || die "falha deixou objeto parcial"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where name = 'teste_quebrado'")" = "0" ] || die "falha registrou"
ok "falha desfaz tudo e não registra"

expect_fail "vários blocos de transação no arquivo são recusados" bash "$APPLY" "20990101000002_teste_tx.sql" "$REF" apply
[ "$(q "select to_regclass('public.a') is null")" = "t" ] || die "arquivo recusado foi executado"

echo "✓ apply-migration.sh: todos os casos passaram."
