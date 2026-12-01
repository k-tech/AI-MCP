#!/usr/bin/env bash
# Deploy the latest main to the staging service, which runs from this project folder.
#   scripts/deploy.sh
# The service runs dist/ of this checkout, so it refuses to deploy with local changes or from another branch.
set -euo pipefail

cd "$(dirname "$0")/.."
SERVICE="${TALLY_SERVICE:-tally-staging.service}"
PORT="${TALLY_PORT:-8787}"
BRANCH="${TALLY_DEPLOY_BRANCH:-main}"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "working tree has uncommitted changes; commit or discard them before deploying" >&2
  exit 1
fi
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
SHA="$(git rev-parse HEAD)"
echo "deploying $BRANCH ($SHA)"

npm ci --no-audit --no-fund
npm test   # builds dist/ and runs the suite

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
