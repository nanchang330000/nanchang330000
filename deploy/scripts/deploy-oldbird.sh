#!/usr/bin/env bash
# Deploys 网上南昌 to a server under a sub-path (host Nginx + Docker Compose stack).
#
# Architecture: host Nginx serves static web/admin/world files and proxies API/WS
# to a Docker Compose stack (postgres + redis + migrate + api); see compose.oldbird.yaml.
#
# Local steps: build web/admin with OLDBIRD_PUBLIC_BASE, cross-compile the Go API
# for linux/amd64, wrap it in a scratch image, upload static files + runtime assets,
# load the API image on the server, compose up, install the host Nginx route, smoke.
#
# Usage:
#   cp deploy/.env.deploy.example deploy/.env.deploy   # fill in your server and domain
#   SSHPASS='...' bash deploy/scripts/deploy-oldbird.sh
# Env overrides: OLDBIRD_HOST (required), OLDBIRD_PORT, OLDBIRD_USER, OLDBIRD_DIR,
#   OLDBIRD_PUBLIC_BASE, PUBLIC_URL (required), OLDBIRD_NGINX_TARGET,
#   OLDBIRD_NGINX_OLD_TARGET, SKIP_BUILD=1, SKIP_IMAGES=1, SKIP_NGINX=1.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

# Optional local deployment config (gitignored).
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-$ROOT/deploy/.env.deploy}"
if [[ -f "$DEPLOY_ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; source "$DEPLOY_ENV_FILE"; set +a
fi

: "${OLDBIRD_HOST:?set OLDBIRD_HOST in deploy/.env.deploy or environment}"
: "${PUBLIC_URL:?set PUBLIC_URL in deploy/.env.deploy or environment}"

HOST="$OLDBIRD_HOST"
PORT="${OLDBIRD_PORT:-22}"
USER_NAME="${OLDBIRD_USER:-ubuntu}"
REMOTE_DIR="${OLDBIRD_DIR:-/opt/nanchang333000}"
COMPOSE_FILE="compose.oldbird.yaml"
PUBLIC_BASE="${OLDBIRD_PUBLIC_BASE:-/}"
STALE_PUBLIC_BASE="${OLDBIRD_STALE_PUBLIC_BASE:-}"
NGINX_CONF="${OLDBIRD_NGINX_CONF:-deploy/nginx/nanchang330000.conf}"
NGINX_TARGET="${OLDBIRD_NGINX_TARGET:-}"
NGINX_OLD_TARGET="${OLDBIRD_NGINX_OLD_TARGET:-}"
TAG="${TAG:-$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}"

SSH_BASE=(ssh)
if [[ -n "${SSHPASS:-}" ]]; then
  command -v sshpass >/dev/null 2>&1 || { echo "sshpass is required when SSHPASS is set" >&2; exit 1; }
  SSH_BASE=(sshpass -e ssh)
fi
SSH_OPTS=(-p "$PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
ssh_run() { "${SSH_BASE[@]}" "${SSH_OPTS[@]}" "$USER_NAME@$HOST" "$@"; }

[[ -f world-build/manifest.json ]] || { echo "world-build/manifest.json missing; run make world first" >&2; exit 1; }
[[ -f content/content.json ]] || { echo "content/content.json missing" >&2; exit 1; }

echo "[deploy] host=$USER_NAME@$HOST:$PORT dir=$REMOTE_DIR tag=$TAG"

# 1. Build web + admin bundles for the configured sub-path.
if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  echo "[deploy] building web + admin (OLDBIRD_PUBLIC_BASE=$PUBLIC_BASE)"
  (cd web && [[ -d node_modules ]] || npm ci --no-audit --no-fund)
  (cd web && VITE_PUBLIC_BASE="$PUBLIC_BASE" npm run build)
  (cd admin && [[ -d node_modules ]] || npm ci --no-audit --no-fund)
  (cd admin && VITE_PUBLIC_BASE="$PUBLIC_BASE" npm run build)

  # 2. Cross-compile the Go API for linux/amd64 and wrap it in a scratch image.
  echo "[deploy] building API binary (linux/amd64)"
  mkdir -p server/bin
  if command -v go >/dev/null 2>&1; then
    (cd server && GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOPROXY=https://goproxy.cn,direct \
      go build -trimpath -ldflags='-s -w' -o bin/server-linux-amd64 ./cmd/server)
  else
    docker run --rm -v "$ROOT/server:/src" -w /src \
      -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 -e GOPROXY=https://goproxy.cn,direct \
      golang:1.24-bookworm go build -trimpath -ldflags='-s -w' -o bin/server-linux-amd64 ./cmd/server
  fi
  echo "[deploy] building scratch API image (linux/amd64)"
  docker buildx build --platform linux/amd64 --load \
    -f deploy/Dockerfile.api.scratch -t nanchang333000/api:local server/bin
fi

# Verify uploaded bundles always match PUBLIC_BASE (even when SKIP_BUILD=1).
grep -q "${PUBLIC_BASE}assets/" web/dist/index.html || { echo "web build is missing ${PUBLIC_BASE}assets/ base" >&2; exit 1; }
grep -q "${PUBLIC_BASE}admin/assets/" admin/dist/index.html || { echo "admin build is missing ${PUBLIC_BASE}admin/assets/ base" >&2; exit 1; }
if [[ -n "$STALE_PUBLIC_BASE" ]]; then
  ! grep -q "$STALE_PUBLIC_BASE" web/dist/index.html admin/dist/index.html || { echo "dist contains stale $STALE_PUBLIC_BASE prefix" >&2; exit 1; }
fi

# 3. Sync runtime assets and deploy config to the server.
echo "[deploy] syncing runtime assets and config"
COPYFILE_DISABLE=1 tar --exclude='._*' --exclude='.DS_Store' -C "$ROOT" -czf - \
  content world-build \
  deploy/compose.oldbird.yaml deploy/scripts/oldbird-env-init.sh deploy/scripts/smoke.sh \
  "$NGINX_CONF" \
  | ssh_run "sudo -n install -d -o '$USER_NAME' -g '$USER_NAME' -m 0755 '$REMOTE_DIR' && tar -xzf - -C '$REMOTE_DIR'"

# 4. Upload static bundles into a staging dir, then swap atomically.
# Sub-path deployments (e.g. /nanchang330000/) live under www/<sub-path>/ so the
# host Nginx config can keep a single root for /<sub-path>/... routes.
PUBLIC_PATH="${PUBLIC_BASE#/}"
PUBLIC_PATH="${PUBLIC_PATH%/}"
WWW_TARGET="$REMOTE_DIR/www${PUBLIC_PATH:+/$PUBLIC_PATH}"
echo "[deploy] uploading web/admin bundles to $WWW_TARGET"
ssh_run "rm -rf '$REMOTE_DIR/www.new' && mkdir -p '$REMOTE_DIR/www.new${PUBLIC_PATH:+/$PUBLIC_PATH}/admin'"
COPYFILE_DISABLE=1 tar --exclude='._*' --exclude='.DS_Store' -C web/dist -czf - . | ssh_run "tar -xzf - -C '$REMOTE_DIR/www.new${PUBLIC_PATH:+/$PUBLIC_PATH}'"
COPYFILE_DISABLE=1 tar --exclude='._*' --exclude='.DS_Store' -C admin/dist -czf - . | ssh_run "tar -xzf - -C '$REMOTE_DIR/www.new${PUBLIC_PATH:+/$PUBLIC_PATH}/admin'"
ssh_run "set -e; rm -rf '$REMOTE_DIR/www.old'; [ -d '$REMOTE_DIR/www' ] && mv '$REMOTE_DIR/www' '$REMOTE_DIR/www.old' || true; \
  mv '$REMOTE_DIR/www.new' '$REMOTE_DIR/www'; rm -rf '$REMOTE_DIR/www.old'; \
  chmod -R a+rX '$REMOTE_DIR/www' '$REMOTE_DIR/world-build' '$REMOTE_DIR/content'; \
  cd '$REMOTE_DIR/deploy'; bash scripts/oldbird-env-init.sh '$TAG'; \
  sed -i 's/^APP_BUILD=.*/APP_BUILD=$TAG/' .env; chmod 600 .env"

# 5. Stream the API image to the server and load it.
if [[ "${SKIP_IMAGES:-0}" != "1" ]]; then
  echo "[deploy] streaming API image to server"
  docker save nanchang333000/api:local | gzip -1 | ssh_run "sudo -n docker load"
fi

# 6. Run migrations and start/refresh the compose stack.
echo "[deploy] migrating and starting compose stack"
ssh_run "cd '$REMOTE_DIR/deploy' && sudo -n docker compose -f '$COMPOSE_FILE' --env-file .env run --rm migrate \
  && sudo -n docker compose -f '$COMPOSE_FILE' --env-file .env up -d --wait --force-recreate api"

# 7. Install the Nginx route and reload the host Nginx.
if [[ "${SKIP_NGINX:-0}" != "1" ]]; then
  : "${NGINX_TARGET:?set OLDBIRD_NGINX_TARGET in deploy/.env.deploy, or pass SKIP_NGINX=1}"
  echo "[deploy] installing Nginx route and reloading"
  ssh_run "set -e; sudo -n install -d -m 0755 \"\$(dirname '$NGINX_TARGET')\"; \
    if ! sudo -n cmp -s '$REMOTE_DIR/$NGINX_CONF' '$NGINX_TARGET' || { [[ -n '$NGINX_OLD_TARGET' ]] && sudo -n test -e '$NGINX_OLD_TARGET'; }; then \
      sudo -n install -m 0644 '$REMOTE_DIR/$NGINX_CONF' '$NGINX_TARGET'; \
      ${NGINX_OLD_TARGET:+sudo -n rm -f '$NGINX_OLD_TARGET';} \
      sudo -n nginx -t; sudo -n nginx -s reload; echo '[deploy] nginx reloaded'; \
    else echo '[deploy] nginx config unchanged'; fi"
fi

# 8. Wait for the reloaded Nginx/API to serve the route, then smoke test.
echo "[deploy] waiting for $PUBLIC_URL/healthz"
for _ in $(seq 1 30); do
  if curl -fsS -m 3 "$PUBLIC_URL/healthz" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
echo "[deploy] smoke testing $PUBLIC_URL"
bash deploy/scripts/smoke.sh "$PUBLIC_URL"
echo "[deploy] ok: $PUBLIC_URL/"
