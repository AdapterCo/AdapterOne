#!/usr/bin/env bash
# Shared helpers for the Adapter One VPS scripts. Sourced, never executed directly.
set -Eeuo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INFRA_DIR="$REPO_DIR/infra"
COMPOSE_FILE="$INFRA_DIR/docker-compose.gateway.yml"
ENV_FILE="${ADAPTER_ONE_ENV_FILE:-$INFRA_DIR/.env}"
SECRETS_DIR="$INFRA_DIR/secrets"
STATE_DIR="$REPO_DIR/.deploy"
PROJECT=adapter-one
PROXY_NETWORK=proxy_network

# UIDs that read the secret files inside the containers (official images).
PG_UID=999      # postgres:18-bookworm "postgres"
NODE_UID=1000   # node:24-alpine "node"

PG_SECRETS=(pg_superuser_password pg_owner_password pg_app_password)
NODE_SECRETS=(database_url database_migration_url adapter_data_key catalog_signing_key.pem)

log()  { printf '\033[1;34m[adapter-one]\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m  ✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m  !\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[adapter-one] ERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# Non-secret settings from infra/.env (values only used by scripts; compose reads the same file).
load_env() {
  [[ -f "$ENV_FILE" ]] || die "Arquivo $ENV_FILE não existe. Rode infra/scripts/init-secrets.sh (copia o .env.example)."
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
  GATEWAY_CONTAINER="${GATEWAY_CONTAINER:-vitdoor-gateway-1}"
  BACKUP_DIR="${BACKUP_DIR:-$REPO_DIR/backups}"
  BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
  MIN_FREE_DISK_GB="${MIN_FREE_DISK_GB:-5}"
  HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-240}"
}

compose() {
  docker compose -p "$PROJECT" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

require_root() { [[ "$(id -u)" == 0 ]] || die "Execute como root (os segredos pertencem a UIDs de contêiner)."; }

current_tag()  { if [[ -f "$STATE_DIR/current_tag" ]]; then cat "$STATE_DIR/current_tag"; fi; }
previous_tag() { if [[ -f "$STATE_DIR/previous_tag" ]]; then cat "$STATE_DIR/previous_tag"; fi; }

# Tag used by compose for images; commands that only touch running services reuse the deployed tag.
export_current_tag() {
  local t; t="$(current_tag)"
  [[ -n "$t" ]] || die "Nenhuma implantação registrada em $STATE_DIR/current_tag. Rode infra/scripts/deploy.sh."
  export ADAPTER_ONE_TAG="$t"
}

container_id() { compose ps -q "$1" 2>/dev/null | head -n1; }

health_of() {
  local id; id="$(container_id "$1")"
  if [[ -z "$id" ]]; then echo missing; return; fi
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id"
}

# Waits until every named service reports "healthy"; prints the last log lines of the services on timeout.
wait_healthy() {
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT_SECONDS )) s st
  local -a pending
  while :; do
    pending=()
    for s in "$@"; do
      st="$(health_of "$s")"
      [[ "$st" == healthy ]] || pending+=("$s:$st")
    done
    [[ ${#pending[@]} -eq 0 ]] && return 0
    if (( $(date +%s) > deadline )); then
      warn "Tempo esgotado aguardando: ${pending[*]}"
      for s in "$@"; do compose logs --no-color --tail 40 "$s" >&2 || true; done
      return 1
    fi
    sleep 5
  done
}

# Secrets must exist, be regular files, mode 0400 and owned by the UID that reads them in the container.
check_secret_files() {
  local f bad=0
  [[ -d "$SECRETS_DIR" ]] || die "Diretório $SECRETS_DIR não existe. Rode infra/scripts/init-secrets.sh."
  for f in "${PG_SECRETS[@]}"; do check_one "$f" "$PG_UID" || bad=1; done
  for f in "${NODE_SECRETS[@]}"; do check_one "$f" "$NODE_UID" || bad=1; done
  return $bad
}
check_one() {
  local path="$SECRETS_DIR/$1" want="$2" uid mode
  if [[ ! -f "$path" || -L "$path" ]]; then warn "Segredo ausente ou inválido: infra/secrets/$1"; return 1; fi
  uid="$(stat -c %u "$path")"; mode="$(stat -c %a "$path")"
  if [[ "$uid" != "$want" || "$mode" != 400 ]]; then
    warn "infra/secrets/$1: dono $uid modo $mode (esperado dono $want modo 400)"; return 1
  fi
  if [[ ! -s "$path" ]]; then warn "infra/secrets/$1 está vazio"; return 1; fi
}
