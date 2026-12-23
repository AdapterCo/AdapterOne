#!/usr/bin/env bash
# Logical backup of the Adapter One database: pg_dump custom format (-Fc) + SHA-256, verified with pg_restore --list.
# Secrets are NOT included (keep the encrypted off-site copy of infra/secrets/ from init-secrets.sh).
# Old dumps beyond BACKUP_RETENTION_DAYS are removed from BACKUP_DIR (only adapter-one-*.dump files).
# Usage: infra/scripts/backup.sh [--label name]        Cron example in docs/11-implantacao-vps.md.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
# Only the db service is used; any recorded tag satisfies compose interpolation.
export ADAPTER_ONE_TAG="${ADAPTER_ONE_TAG:-$(current_tag)}"; export ADAPTER_ONE_TAG="${ADAPTER_ONE_TAG:-none}"
LABEL=""
while (( $# )); do
  case "$1" in
    --label) LABEL="-${2//[^A-Za-z0-9_.-]/}"; shift 2 ;;
    *) die "Opção desconhecida: $1" ;;
  esac
done
[[ "$(health_of db)" == healthy ]] || die "O banco (serviço db) não está saudável; backup não realizado."

umask 077
install -d -m 0700 "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/adapter-one-$STAMP$LABEL.dump"
PART="$FILE.partial"
trap 'rm -f "$PART"' EXIT

log "Gerando $FILE"
compose exec -T -u postgres db pg_dump -U postgres -d adapter -Fc --no-password > "$PART"
[[ -s "$PART" ]] || die "Dump vazio."
compose exec -T -u postgres db pg_restore --list < "$PART" > /dev/null || die "Dump ilegível (pg_restore --list falhou)."
mv "$PART" "$FILE"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$FILE")" > "$(basename "$FILE").sha256" )
ok "Backup: $(basename "$FILE") ($(du -h "$FILE" | cut -f1))"

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'adapter-one-*.dump' -o -name 'adapter-one-*.dump.sha256' \) \
  -mtime +"$BACKUP_RETENTION_DAYS" -print -delete | sed 's/^/  removido (retenção): /'
warn "Copie os backups para fora do servidor (o disco da VPS não é backup)."
