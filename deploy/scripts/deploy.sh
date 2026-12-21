#!/usr/bin/env bash
# Idempotent server deploy: pull -> migrate -> switch api/gateway -> smoke.
# On smoke or health failure, roll back to the previous TAG. Usage: deploy.sh <env> <git-sha>
set -euo pipefail
if [[ $# -lt 2 ]]; then echo "usage: deploy.sh <beta|prod> <tag>" >&2; exit 2; fi
ENV_NAME="$1"; NEW_TAG="$2"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(dirname "$SCRIPT_DIR")"
cd "$DEPLOY_DIR"
# shellcheck disable=SC1091
set -a; source .env; set +a
COMPOSE=(docker compose -f compose.prod.yaml --env-file .env)
STATE_FILE=".last_tag_${ENV_NAME}"
PREV_TAG=""
[[ -f "$STATE_FILE" ]] && PREV_TAG="$(cat "$STATE_FILE")"

export TAG="$NEW_TAG"
echo "[deploy] env=$ENV_NAME tag=$NEW_TAG previous=${PREV_TAG:-none}"
"${COMPOSE[@]}" pull api gateway
"${COMPOSE[@]}" run --rm migrate

switch_and_verify() {
  local tag="$1"
  export TAG="$tag"
  "${COMPOSE[@]}" up -d --wait api gateway
  bash "$SCRIPT_DIR/smoke.sh" "https://${DOMAIN}"
}

if switch_and_verify "$NEW_TAG"; then
  echo "$NEW_TAG" > "$STATE_FILE"
  echo "[deploy] ok env=$ENV_NAME tag=$NEW_TAG"
  exit 0
fi

echo "[deploy] smoke failed for $NEW_TAG" >&2
if [[ -n "$PREV_TAG" && "$PREV_TAG" != "$NEW_TAG" ]]; then
  echo "[deploy] rolling back to $PREV_TAG" >&2
  switch_and_verify "$PREV_TAG" || true
  echo "$PREV_TAG" > "$STATE_FILE"
fi
exit 1
