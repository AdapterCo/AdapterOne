#!/usr/bin/env bash
# Fast-forwards /root/AdapterOne to origin/<branch> (no merges, no local changes) and deploys it.
# Usage: infra/scripts/update.sh [branch]   (default: main)
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_root
BRANCH="${1:-main}"
if ! git -C "$REPO_DIR" diff --quiet || ! git -C "$REPO_DIR" diff --cached --quiet; then die "Há alterações locais não commitadas."; fi
git -C "$REPO_DIR" fetch --prune origin
log "Commits que serão implantados:"
git -C "$REPO_DIR" log --oneline "HEAD..origin/$BRANCH" || true
git -C "$REPO_DIR" checkout -q "$BRANCH"
git -C "$REPO_DIR" pull --ff-only origin "$BRANCH"
exec "$INFRA_DIR/scripts/deploy.sh"
