#!/usr/bin/env bash
# Puts the API and the panel back on a previously deployed image (default: the previous deployment).
# Migrations are forward-only and additive: the older code runs on the newer schema; the database is NOT rolled
# back. To return the DATA to an earlier point, use restore.sh with the pre-deploy backup (pre-<tag>).
# Usage: infra/scripts/rollback.sh [tag]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
TARGET="${1:-$(previous_tag)}"
[[ -n "$TARGET" ]] || die "Nenhuma versão anterior registrada. Informe a tag (veja $STATE_DIR/history)."
for repo in adapter-one-api adapter-one-admin; do
  docker image inspect "$repo:$TARGET" >/dev/null 2>&1 || die "Imagem $repo:$TARGET não existe mais neste host."
done
CURRENT="$(current_tag)"
log "Rollback: ${CURRENT:-?} → $TARGET (banco de dados permanece no esquema atual)"
export ADAPTER_ONE_TAG="$TARGET"
# migrate re-runs with the older image: it only checks its own (already applied) files.
compose up -d --no-build db migrate api admin
wait_healthy db api admin || die "A versão $TARGET não ficou saudável. Avalie restore.sh com o backup pre-$CURRENT."
echo "$TARGET" > "$STATE_DIR/current_tag"
if [[ -n "$CURRENT" ]]; then echo "$CURRENT" > "$STATE_DIR/previous_tag"; fi
printf '%s %s rollback-from:%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$TARGET" "${CURRENT:-?}" >> "$STATE_DIR/history"
ok "Em execução: $TARGET"
"$INFRA_DIR/scripts/verify.sh" || true
