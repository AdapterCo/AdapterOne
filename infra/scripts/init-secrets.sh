#!/usr/bin/env bash
# Generates the Adapter One production secrets ONCE, on the VPS, as root.
#   - Refuses to run if ANY secret already exists (no partial regeneration: database passwords, URLs and the
#     initialized PostgreSQL volume must stay consistent). Nothing is ever overwritten.
#   - Files are mode 0400, owned by the UID that reads them inside the containers
#     (postgres = 999 for pg_*; node = 1000 for the API/migration files). The directory is 0700 root.
#   - Prints only file names and SHA-256 fingerprints, never the values.
#
# Back up infra/secrets/ encrypted and off-site right after running this: losing adapter_data_key makes every MFA
# secret unreadable (all users must be re-provisioned); replacing catalog_signing_key.pem forces terminal
# re-activation (ADR 0005).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
command -v openssl >/dev/null || die "openssl não encontrado (apt-get install openssl)."

ALL=("${PG_SECRETS[@]}" "${NODE_SECRETS[@]}")
existing=()
for f in "${ALL[@]}"; do
  if [[ -e "$SECRETS_DIR/$f" || -L "$SECRETS_DIR/$f" ]]; then existing+=("$f"); fi
done
if (( ${#existing[@]} )); then
  die "Já existem segredos em infra/secrets/ (${existing[*]}). Nada foi alterado. Para recriar do zero, mova o diretório para fora do repositório SOMENTE se o volume adapter-one-pgdata ainda não foi inicializado com eles."
fi

umask 077
install -d -m 0700 -o root -g root "$SECRETS_DIR"
tmp="$(mktemp -d "$SECRETS_DIR/.tmp.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

# Hex passwords: safe inside postgres:// URLs without escaping.
openssl rand -hex 24 | tr -d '\n' > "$tmp/pg_superuser_password"
openssl rand -hex 24 | tr -d '\n' > "$tmp/pg_owner_password"
openssl rand -hex 24 | tr -d '\n' > "$tmp/pg_app_password"
openssl rand -base64 32 | tr -d '\n' > "$tmp/adapter_data_key"
openssl genpkey -algorithm ed25519 -out "$tmp/catalog_signing_key.pem" 2>/dev/null
printf 'postgres://adapter_app:%s@adapter-one-db:5432/adapter' "$(cat "$tmp/pg_app_password")" > "$tmp/database_url"
printf 'postgres://adapter_owner:%s@adapter-one-db:5432/adapter' "$(cat "$tmp/pg_owner_password")" > "$tmp/database_migration_url"

# Self-checks before anything becomes visible.
[[ "$(base64 -d < "$tmp/adapter_data_key" | wc -c)" == 32 ]] || die "adapter_data_key inválida"
grep -qi ed25519 <<<"$(openssl pkey -in "$tmp/catalog_signing_key.pem" -noout -text 2>/dev/null)" || die "chave Ed25519 inválida"

for f in "${PG_SECRETS[@]}"; do chown "$PG_UID:$PG_UID" "$tmp/$f"; chmod 0400 "$tmp/$f"; done
for f in "${NODE_SECRETS[@]}"; do chown "$NODE_UID:$NODE_UID" "$tmp/$f"; chmod 0400 "$tmp/$f"; done
# -n never replaces an existing file, even under a race.
for f in "${ALL[@]}"; do
  mv -n "$tmp/$f" "$SECRETS_DIR/$f"
  if [[ -e "$tmp/$f" ]]; then die "Corrida detectada em $f: arquivo já existia; nada sobrescrito."; fi
done

log "Segredos criados em infra/secrets/ (valores não exibidos):"
for f in "${ALL[@]}"; do printf '  %-28s sha256:%s\n' "$f" "$(sha256sum "$SECRETS_DIR/$f" | cut -c1-16)"; done

if [[ ! -f "$ENV_FILE" ]]; then
  install -m 0640 "$INFRA_DIR/.env.example" "$ENV_FILE"
  log "Criado infra/.env a partir de infra/.env.example (sem segredos). Revise os valores."
fi
check_secret_files && ok "Permissões conferidas (0400; pg_* → UID $PG_UID, demais → UID $NODE_UID)."
warn "Faça agora uma cópia CRIPTOGRAFADA e fora do servidor de infra/secrets/ (ex.: tar + gpg -c)."
