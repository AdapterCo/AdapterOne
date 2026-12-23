#!/usr/bin/env bash
# Automated post-deploy validation. Read-only: inspects containers, networks, secrets and HTTP answers; the only
# command run in the shared gateway is `nginx -t` (configuration test, no reload).
# Usage: infra/scripts/verify.sh [--internal-only]     Exit code = number of failed checks (0 = all passed).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
export_current_tag
INTERNAL_ONLY=0; [[ "${1:-}" == --internal-only ]] && INTERNAL_ONLY=1
FAIL=0
pass() { ok "$*"; }
fail() { warn "FALHOU: $*"; FAIL=$((FAIL + 1)); }
check() { local d="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$d"; else fail "$d"; fi; }
IMG="adapter-one-api:$ADAPTER_ONE_TAG"

log "Contêineres ($ADAPTER_ONE_TAG)"
for s in db api admin; do
  st="$(health_of "$s")"
  if [[ "$st" == healthy ]]; then pass "$s: healthy"; else fail "$s: $st"; fi
done
mid="$(compose ps -a -q migrate | head -n1)"
if [[ -n "$mid" && "$(docker inspect -f '{{.State.ExitCode}}' "$mid")" == 0 ]]; then pass "migrate: concluído (0)"; else fail "migrate: não concluiu com sucesso"; fi
for s in api admin; do
  img="$(docker inspect -f '{{.Config.Image}}' "$(container_id "$s")" 2>/dev/null || true)"
  if [[ "$img" == *":$ADAPTER_ONE_TAG" ]]; then pass "$s usa a imagem $img"; else fail "$s usa '$img' (esperado tag $ADAPTER_ONE_TAG)"; fi
done

log "Portas e redes"
published="$(docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Names}} {{.Ports}}' | grep -- '->' || true)"
if [[ -z "$published" ]]; then pass "nenhuma porta publicada no host"; else fail "portas publicadas: $published"; fi
db_nets="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$(container_id db)")"
if [[ "$db_nets" != *"$PROXY_NETWORK"* ]]; then pass "PostgreSQL fora da $PROXY_NETWORK (redes: $db_nets)"; else fail "PostgreSQL ligado à $PROXY_NETWORK"; fi
if [[ "$(docker network inspect -f '{{.Internal}}' adapter-one-internal)" == true ]]; then
  pass "rede adapter-one-internal é interna (sem rota externa)"; else fail "rede adapter-one-internal não é interna"; fi
members="$(docker network inspect "$PROXY_NETWORK" -f '{{range .Containers}}{{.Name}} {{end}}')"
for alias in adapter-one-api adapter-one-admin; do
  n=0
  for c in $members; do
    aliases="$(docker inspect -f "{{range \$a := (index .NetworkSettings.Networks \"$PROXY_NETWORK\").Aliases}}{{\$a}} {{end}}" "$c" 2>/dev/null || true)"
    if grep -qx "$alias" <<<"$(tr ' ' '\n' <<<"$aliases")"; then n=$((n + 1)); fi
  done
  if [[ "$n" == 1 ]]; then pass "alias $alias único na $PROXY_NETWORK"; else fail "alias $alias aparece $n vez(es) na $PROXY_NETWORK"; fi
done

log "Segredos (dono/modo no host e leitura por usuário não root nos contêineres)"
if check_secret_files; then pass "infra/secrets: modo 0400 com UIDs $PG_UID/$NODE_UID"; else fail "infra/secrets: dono/modo incorretos"; fi
check "api roda como UID $NODE_UID e lê seus segredos" compose exec -T api sh -c \
  "[ \"\$(id -u)\" = $NODE_UID ] && test -r /run/secrets/database_url && test -r /run/secrets/adapter_data_key && test -r /run/secrets/catalog_signing_key"
check "postgres (UID $PG_UID) lê seus segredos" compose exec -T -u postgres db sh -c \
  "test -r /run/secrets/pg_superuser_password && test -r /run/secrets/pg_owner_password && test -r /run/secrets/pg_app_password"
check "api não recebe segredos do PostgreSQL" compose exec -T api sh -c "! test -e /run/secrets/pg_superuser_password"
check "sistema de arquivos da api é somente leitura" compose exec -T api sh -c "! touch /app/.w 2>/dev/null"

log "Aplicação (rede interna)"
health_json="$(compose exec -T api wget -q -O - http://127.0.0.1:3000/health 2>/dev/null || true)"
if grep -q '"paymentProvider":"NONE"' <<<"$health_json"; then pass "provedor de pagamento: NONE (desativado)"; else fail "provedor de pagamento não é NONE"; fi
if grep -q '"simulation":false' <<<"$health_json"; then pass "simulação desligada"; else fail "simulação não está desligada"; fi
check "readiness 200 (/health/ready)" compose exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready
key="$(openssl genpkey -algorithm ed25519 2>/dev/null)"
sim_err="$(docker run --rm --network none -e ADAPTER_ENV=production -e PAYMENT_PROVIDER=simulator \
  -e DATABASE_URL=postgres://x@127.0.0.1/x -e "ADAPTER_DATA_KEY=$(head -c 32 /dev/zero | base64)" -e "CATALOG_SIGNING_KEY=$key" \
  "$IMG" node -e "import('./dist/src/config.js').then(m => m.loadConfig())" 2>&1 || true)"
if grep -q 'simulator is forbidden in production' <<<"$sim_err"; then pass "produção recusa PAYMENT_PROVIDER=simulator"; else fail "produção não recusou o simulador"; fi
check "imagem da API não contém o simulador" bash -c \
  "! docker run --rm --network none --entrypoint sh $IMG -c 'test -e node_modules/@adapter/payment-simulator'"
# Through proxy_network, as the gateway sees it (probe container from our own image: no extra pulls).
check "alcance adapter-one-api:3000 pela $PROXY_NETWORK" docker run --rm --network "$PROXY_NETWORK" --entrypoint wget \
  "$IMG" -q -O /dev/null http://adapter-one-api:3000/health/ready
check "alcance adapter-one-admin:3001 pela $PROXY_NETWORK" docker run --rm --network "$PROXY_NETWORK" --entrypoint wget \
  "$IMG" -q -O /dev/null http://adapter-one-admin:3001/login
check "PostgreSQL inalcançável pela $PROXY_NETWORK" bash -c "! docker run --rm --network $PROXY_NETWORK --entrypoint node $IMG -e \
  \"require('net').connect(5432,'adapter-one-db').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))\""

log "Gateway compartilhado ($GATEWAY_CONTAINER)"
if [[ "$(docker inspect -f '{{.State.Running}}' "$GATEWAY_CONTAINER" 2>/dev/null)" == true ]]; then
  check "nginx -t no gateway (somente teste)" docker exec "$GATEWAY_CONTAINER" nginx -t
else
  fail "gateway $GATEWAY_CONTAINER não está em execução"
fi

if (( INTERNAL_ONLY == 0 )); then
  log "Domínios públicos (Cloudflare → gateway)"
  hdr="$(curl -sS -o /dev/null -D - "https://$ADAPTER_ONE_DOMAIN_API/health/ready" 2>/dev/null || true)"
  if grep -q '^HTTP/[0-9.]* 200' <<<"$hdr"; then pass "https://$ADAPTER_ONE_DOMAIN_API/health/ready → 200"; else fail "https://$ADAPTER_ONE_DOMAIN_API/health/ready não respondeu 200"; fi
  if grep -qi '^strict-transport-security' <<<"$hdr"; then pass "API envia HSTS"; else fail "API sem HSTS"; fi
  code="$(curl -s -o /dev/null -w '%{http_code}' "https://$ADAPTER_ONE_DOMAIN_API/v1/admin/branches" || true)"
  if [[ "$code" == 401 ]]; then pass "rota administrativa sem token → 401"; else fail "rota administrativa sem token → $code (esperado 401)"; fi
  hdr="$(curl -sS -o /dev/null -D - "https://$ADAPTER_ONE_DOMAIN_ADMIN/login" 2>/dev/null || true)"
  if grep -q '^HTTP/[0-9.]* 200' <<<"$hdr"; then pass "https://$ADAPTER_ONE_DOMAIN_ADMIN/login → 200"; else fail "https://$ADAPTER_ONE_DOMAIN_ADMIN/login não respondeu 200"; fi
  if grep -qi '^content-security-policy' <<<"$hdr"; then pass "painel envia CSP"; else fail "painel sem CSP"; fi
  body="$(curl -sS "https://$ADAPTER_ONE_DOMAIN_STATUS/" 2>/dev/null || true)"
  if grep -q '"status":"ready"' <<<"$body"; then pass "https://$ADAPTER_ONE_DOMAIN_STATUS/ → ready"; else fail "https://$ADAPTER_ONE_DOMAIN_STATUS/ (esperado JSON de readiness)"; fi
  for h in "$ADAPTER_ONE_DOMAIN_KIOSK" "$ADAPTER_ONE_DOMAIN_PDV"; do
    code="$(curl -s -o /dev/null -w '%{http_code}' "https://$h/" || true)"
    if [[ "$code" == 404 ]]; then pass "https://$h/ → 404 reservado (terminal é aplicativo nativo)"; else fail "https://$h/ → $code (esperado 404 reservado)"; fi
  done
fi

log "Recursos"
# shellcheck disable=SC2046
docker stats --no-stream --format '  {{.Name}}: CPU {{.CPUPerc}} · memória {{.MemUsage}}' $(compose ps -q) || true
avail_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
if (( avail_mb >= 1024 )); then pass "memória disponível no host: ${avail_mb} MB"; else fail "memória disponível baixa: ${avail_mb} MB"; fi
free_gb=$(( $(df --output=avail -k / | tail -1) / 1024 / 1024 ))
if (( free_gb >= MIN_FREE_DISK_GB )); then pass "disco livre em /: ${free_gb} GB"; else fail "disco livre em /: ${free_gb} GB"; fi
vol="$(docker volume inspect -f '{{.Mountpoint}}' adapter-one-pgdata 2>/dev/null || true)"
if [[ -n "$vol" ]]; then printf '  volume adapter-one-pgdata: %s\n' "$(du -sh "$vol" 2>/dev/null | cut -f1)"; fi
if [[ -d "$BACKUP_DIR" ]]; then printf '  backups em %s: %s\n' "$BACKUP_DIR" "$(du -sh "$BACKUP_DIR" | cut -f1)"; fi

if (( FAIL == 0 )); then log "Validação concluída: tudo certo."; else log "Validação concluída com $FAIL falha(s)."; fi
exit "$FAIL"
