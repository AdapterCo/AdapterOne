#!/usr/bin/env bash
# Builds and (re)starts Adapter One from the checked-out commit. Order:
#   preflight → build images tagged with the commit → pre-migration backup (if a database exists)
#   → `up` (db → migrate → api → admin, each gated by healthchecks) → record state → verify.sh
# Never touches the gateway, other projects or host ports. Usage: infra/scripts/deploy.sh [--skip-verify]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
SKIP_VERIFY=0
for a in "$@"; do
  case "$a" in
    --skip-verify) SKIP_VERIFY=1 ;;
    *) die "Opção desconhecida: $a" ;;
  esac
done

log "Pré-verificações"
command -v docker >/dev/null || die "Docker não encontrado."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 não encontrado."
if ! git -C "$REPO_DIR" diff --quiet || ! git -C "$REPO_DIR" diff --cached --quiet; then
  die "Há alterações locais não commitadas em $REPO_DIR. Implantação só a partir de um commit."
fi
check_secret_files || die "Corrija os segredos (infra/scripts/init-secrets.sh e docs/11-implantacao-vps.md)."
ok "Segredos presentes com dono/modo corretos"
docker network inspect "$PROXY_NETWORK" >/dev/null 2>&1 || die "Rede $PROXY_NETWORK não existe (é criada pelo gateway)."
ok "Rede $PROXY_NETWORK existe"
if [[ "$(docker inspect -f '{{.State.Running}}' "$GATEWAY_CONTAINER" 2>/dev/null)" != true ]]; then
  warn "Gateway $GATEWAY_CONTAINER não está em execução; a aplicação sobe, mas não ficará acessível pelos domínios."
fi
free_gb=$(( $(df --output=avail -k / | tail -1) / 1024 / 1024 ))
(( free_gb >= MIN_FREE_DISK_GB )) || die "Espaço livre em / insuficiente: ${free_gb} GB (mínimo ${MIN_FREE_DISK_GB} GB)."
ok "Disco livre: ${free_gb} GB"

TAG="$(git -C "$REPO_DIR" rev-parse --short=12 HEAD)"
COMMIT="$(git -C "$REPO_DIR" rev-parse HEAD)"
export ADAPTER_ONE_TAG="$TAG"
compose config --quiet || die "docker-compose.gateway.yml inválido."
log "Construindo imagens adapter-one-{api,admin}:$TAG"
compose build --pull api admin

mkdir -p "$STATE_DIR"; chmod 0700 "$STATE_DIR"
if [[ "$(health_of db)" == healthy ]]; then
  log "Backup antes das migrations"
  "$INFRA_DIR/scripts/backup.sh" --label "pre-$TAG"
fi

log "Subindo serviços (db → migrate → api → admin)"
# compose itself fails when migrate exits non-zero; report through the explicit check below instead.
compose up -d --no-build --remove-orphans db migrate api admin || warn "docker compose up retornou erro; verificando…"
migrate_id="$(compose ps -a -q migrate | head -n1)"
if [[ -n "$migrate_id" ]]; then
  docker wait "$migrate_id" >/dev/null
  code="$(docker inspect -f '{{.State.ExitCode}}' "$migrate_id")"
  if [[ "$code" != 0 ]]; then
    compose logs --no-color --tail 60 migrate >&2 || true
    die "Migrations falharam (código $code). API e painel não foram trocados. Veja docs/11-implantacao-vps.md (Rollback)."
  fi
  ok "Migrations aplicadas"
fi
if ! wait_healthy db api admin; then
  die "Serviços não ficaram saudáveis. Para voltar à versão anterior: infra/scripts/rollback.sh"
fi
ok "db, api e admin saudáveis"

prev="$(current_tag)"
if [[ -n "$prev" && "$prev" != "$TAG" ]]; then echo "$prev" > "$STATE_DIR/previous_tag"; fi
echo "$TAG" > "$STATE_DIR/current_tag"
printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$TAG" "$COMMIT" >> "$STATE_DIR/history"
ok "Implantado $TAG (anterior: ${prev:-nenhum})"

# Keep the images of the last 3 deployments for rollback; remove older Adapter One images only.
keep="$(tail -n 3 "$STATE_DIR/history" | awk '{print $2}' | sort -u)"
for repo in adapter-one-api adapter-one-admin; do
  docker image ls "$repo" --format '{{.Tag}}' | while read -r t; do
    if ! grep -qx "$t" <<<"$keep"; then docker image rm "$repo:$t" >/dev/null 2>&1 || true; fi
  done
done

if (( SKIP_VERIFY == 0 )); then "$INFRA_DIR/scripts/verify.sh"; fi
