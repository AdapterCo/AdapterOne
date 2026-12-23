#!/usr/bin/env bash
# Emergency recovery of a panel account (lost password or authenticator). Prints the new password and/or MFA key
# ONCE on this terminal; every reset ends all of the user's sessions and is recorded in security_events.
# Usage: infra/scripts/account.sh --email dono@empresa.com.br [--reset-password] [--reset-mfa]
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
load_env
export_current_tag
[[ "$(health_of db)" == healthy ]] || die "O banco (serviço db) não está saudável. Rode deploy.sh antes."
compose --profile tools run --rm --no-TTY --entrypoint node provision dist/src/platform/account-cli.js "$@"
