#!/usr/bin/env bash
# Deploy a git ref of this repository to the staging service.
#   scripts/deploy.sh [ref]        (default: current branch HEAD)
# The service runs from a separate worktree so the development checkout can change freely.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
REF="${1:-HEAD}"
DEPLOY_DIR="${TALLY_DEPLOY_DIR:-/home/ubuntu/deploy/tally}"
SERVICE="${TALLY_SERVICE:-tally-staging.service}"
PORT="${TALLY_PORT:-8787}"

SHA="$(git -C "$REPO" rev-parse --verify "$REF^{commit}")"
echo "deploying $REF ($SHA) to $DEPLOY_DIR"

if [ ! -e "$DEPLOY_DIR/.git" ]; then
  mkdir -p "$(dirname "$DEPLOY_DIR")"
  git -C "$REPO" worktree add --detach "$DEPLOY_DIR" "$SHA"
else
  git -C "$DEPLOY_DIR" checkout --detach --force "$SHA"
fi

cd "$DEPLOY_DIR"
npm ci --no-audit --no-fund
npm test
echo "$SHA" > DEPLOYED_COMMIT

sudo systemctl restart "$SERVICE"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null; then
    echo "healthy: $SERVICE at $SHA"
    exit 0
  fi
  sleep 1
done
echo "health check failed; recent logs:" >&2
sudo journalctl -u "$SERVICE" -n 50 --no-pager >&2
exit 1
