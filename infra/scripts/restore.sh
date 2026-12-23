#!/usr/bin/env bash
# Restores a backup produced by backup.sh into the "adapter" database. DESTRUCTIVE for the current data:
#   1. checks the SHA-256 file and that pg_restore can read the dump;
#   2. takes a safety backup of the current database (label pre-restore);
#   3. stops api and admin, recreates the database (owner adapter_owner, CONNECT for adapter_app only);
#   4. restores as adapter_owner (RLS policies and grants come from the dump), then starts migrate → api → admin.
# Usage: infra/scripts/restore.sh /root/AdapterOne/backups/adapter-one-<stamp>.dump [--yes]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
export_current_tag
FILE="${1:-}"; CONFIRMED="${2:-}"
[[ -n "$FILE" && -f "$FILE" ]] || die "Informe o arquivo .dump a restaurar."
if [[ -f "$FILE.sha256" ]]; then
  ( cd "$(dirname "$FILE")" && sha256sum -c --quiet "$(basename "$FILE").sha256" ) || die "SHA-256 não confere."
  ok "SHA-256 conferido"
else
  warn "Sem arquivo .sha256 ao lado do dump; integridade não verificada por hash."
fi
[[ "$(health_of db)" == healthy ]] || die "O banco (serviço db) não está saudável."
compose exec -T -u postgres db pg_restore --list < "$FILE" > /dev/null || die "Dump ilegível."

if [[ "$CONFIRMED" != --yes ]]; then
  printf 'Isto SUBSTITUI todos os dados atuais do Adapter One por %s.\nDigite RESTAURAR para continuar: ' "$(basename "$FILE")"
  read -r answer
  [[ "$answer" == RESTAURAR ]] || die "Cancelado."
fi

"$INFRA_DIR/scripts/backup.sh" --label pre-restore
log "Parando api e admin"
compose stop admin api
log "Recriando o banco adapter"
compose exec -T -u postgres db dropdb -U postgres --force --if-exists adapter
compose exec -T -u postgres db createdb -U postgres -O adapter_owner adapter
compose exec -T -u postgres db psql -U postgres -v ON_ERROR_STOP=1 -d adapter -q \
  -c 'REVOKE ALL ON DATABASE adapter FROM PUBLIC' -c 'GRANT CONNECT ON DATABASE adapter TO adapter_app'
log "Restaurando"
compose exec -T -u postgres db pg_restore -U postgres -d adapter --no-owner --role=adapter_owner --exit-on-error < "$FILE"
log "Subindo migrate → api → admin"
compose up -d --no-build migrate api admin
wait_healthy db api admin || die "Serviços não ficaram saudáveis após a restauração."
ok "Restauração concluída a partir de $(basename "$FILE")"
"$INFRA_DIR/scripts/verify.sh" || true
