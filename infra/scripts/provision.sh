#!/usr/bin/env bash
# Creates a tenant and its first OWNER (password + mandatory TOTP). The initial password and the otpauth URI are
# printed ONCE on this terminal and never stored: register the URI in an authenticator app immediately.
# Usage: infra/scripts/provision.sh --tenant "Empresa" --email dono@empresa.com.br --name "Nome do responsável"
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
export_current_tag
[[ "$(health_of db)" == healthy ]] || die "O banco (serviço db) não está saudável. Rode deploy.sh antes."
compose --profile tools run --rm --no-TTY provision "$@"
