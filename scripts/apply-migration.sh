#!/usr/bin/env bash
# Aplica UMA migration do Git em um banco Supabase remoto, numa transação só.
# Usado pelo workflow .github/workflows/migrations.yml (disparo manual, com autorização do owner).
#
#   SUPABASE_DB_URL=postgres://... bash scripts/apply-migration.sh <arquivo.sql> <project-ref> [dry-run|apply]
#
# - <arquivo.sql>: nome do arquivo em supabase/migrations (ex.: 20261125120000_storefront_commerce.sql).
# - <project-ref>: o ref do projeto de destino. A URL do banco precisa conter esse ref
#   (evita aplicar em produção com o segredo de staging, ou o contrário).
# - dry-run (padrão): executa tudo e desfaz no fim (ROLLBACK). Valida o SQL contra o banco real.
# - apply: executa e confirma (COMMIT), registrando em supabase_migrations.schema_migrations.
#
# Por que não `supabase db push`: as versões já registradas nos bancos hospedados não batem com
# os prefixos dos arquivos (foram aplicadas pelo MCP com o horário da aplicação). O db push
# acharia que tudo está pendente. Aqui a checagem é pelo NOME da migration, como no histórico.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FILE_NAME="${1:-}"
PROJECT_REF="${2:-}"
MODE="${3:-dry-run}"

fail() { echo "✗ $*" >&2; exit 2; }

command -v psql >/dev/null || fail "psql não encontrado no PATH."
[ -n "${SUPABASE_DB_URL:-}" ] || fail "SUPABASE_DB_URL não definido."
[ -n "$PROJECT_REF" ] || fail "Informe o project ref de destino."
case "$MODE" in dry-run|apply) ;; *) fail "Modo inválido: '$MODE' (use dry-run ou apply)." ;; esac

[[ "$FILE_NAME" =~ ^([0-9]{14})_([a-z0-9_]+)\.sql$ ]] || fail "Nome inválido: '$FILE_NAME' (esperado AAAAMMDDHHMMSS_nome.sql)."
VERSION="${BASH_REMATCH[1]}"
NAME="${BASH_REMATCH[2]}"
# MIGRATIONS_DIR só é trocado pelo teste (scripts/test-apply-migration.sh).
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$ROOT/supabase/migrations}"
FILE="$MIGRATIONS_DIR/$FILE_NAME"
[ -f "$FILE" ] || fail "Arquivo não existe em supabase/migrations: $FILE_NAME"

# O segredo precisa ser do projeto escolhido.
case "$SUPABASE_DB_URL" in
  *"$PROJECT_REF"*) ;;
  *) fail "A URL do banco não é do projeto '$PROJECT_REF'. Confira o segredo do ambiente." ;;
esac

# A transação é deste script. `begin;`/`commit;` soltos no arquivo (linha inteira) são retirados;
# qualquer outro controle de transação no arquivo faz o script recusar.
TX_LINES="$(grep -ciE '^[[:space:]]*(begin|commit|rollback|start[[:space:]]+transaction)[[:space:]]*;[[:space:]]*$' "$FILE" || true)"
if [ "$TX_LINES" -gt 2 ]; then
  fail "O arquivo tem $TX_LINES linhas de controle de transação. Esperado no máximo begin + commit."
fi

psql_q() { psql "$SUPABASE_DB_URL" -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }

# Já aplicada? (pelo nome ou pela versão do arquivo)
APPLIED="$(psql_q -v name="$NAME" -v version="$VERSION" <<'SQL'
select count(*) from supabase_migrations.schema_migrations
where name = :'name' or version = :'version';
SQL
)"
if [ "${APPLIED//[[:space:]]/}" != "0" ]; then
  echo "• $FILE_NAME já está registrada neste banco. Nada a fazer."
  exit 0
fi

END_TX="rollback"
[ "$MODE" = "apply" ] && END_TX="commit"

SCRIPT="$(mktemp)"
trap 'rm -f "$SCRIPT"' EXIT
{
  echo "\\set ON_ERROR_STOP on"
  echo "begin;"
  grep -viE '^[[:space:]]*(begin|commit|start[[:space:]]+transaction)[[:space:]]*;[[:space:]]*$' "$FILE"
  echo ""
  # VERSION e NAME já passaram pela regex (só dígitos e [a-z0-9_]): seguros como literais.
  # Sem variáveis do psql aqui, para que `:algo` dentro do SQL da migration nunca seja trocado.
  echo "insert into supabase_migrations.schema_migrations (version, name) values ('$VERSION', '$NAME');"
  echo "$END_TX;"
} > "$SCRIPT"

echo "→ $FILE_NAME em $PROJECT_REF ($MODE)"
psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$SCRIPT" >/dev/null

if [ "$MODE" = "apply" ]; then
  echo "✓ Aplicada e registrada: versão $VERSION, nome $NAME."
else
  echo "✓ Dry-run ok: o SQL roda sem erro neste banco. Nada foi gravado (rollback)."
fi
