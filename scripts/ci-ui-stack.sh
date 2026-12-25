#!/usr/bin/env bash
# Native macOS stack for CI browser smoke.
# GitHub-hosted macOS arm64 runners are virtualized (kern.hv_support=0), so neither
# Docker-in-VM (Colima VZ/QEMU) nor Linux software WebGL works reliably here. This
# mirrors deploy/compose.yaml + deploy/Caddyfile with local PostgreSQL/Redis/Go/Caddy,
# keeping Metal-accelerated Chromium fast.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
WORK="${NC_CI_WORK:-${RUNNER_TEMP:-/tmp}/nc-ui-stack}"
mkdir -p "$WORK"
[[ -f deploy/.env ]] || cp deploy/.env.example deploy/.env
set -a
source deploy/.env
set +a

PGBIN="${PGBIN:-$(brew --prefix postgresql@15)/bin}"
PGHOST=127.0.0.1
PGPORT="${PGPORT:-5432}"
REDIS_HOST=127.0.0.1
REDIS_PORT="${REDIS_PORT:-6379}"
API_PORT="${API_PORT:-8080}"
GATEWAY_PORT="${GATEWAY_PORT:-8088}"

echo "[ci-stack] starting PostgreSQL"
if [[ ! -f "$WORK/pg/PG_VERSION" ]]; then
  printf '%s\n' "$POSTGRES_PASSWORD" > "$WORK/pg.pass"
  "$PGBIN/initdb" -D "$WORK/pg" -U "$POSTGRES_USER" \
    --auth-local=trust --auth-host=scram-sha-256 --pwfile="$WORK/pg.pass" > "$WORK/initdb.log" 2>&1
  rm -f "$WORK/pg.pass"
fi
"$PGBIN/pg_ctl" -D "$WORK/pg" -o "-h $PGHOST -p $PGPORT -k $WORK" -l "$WORK/pg.log" start
PGPASSWORD="$POSTGRES_PASSWORD" "$PGBIN/createdb" \
  -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER" "$POSTGRES_DB" 2>/dev/null || true

echo "[ci-stack] starting Redis"
redis-server --daemonize yes --bind "$REDIS_HOST" --port "$REDIS_PORT" \
  --requirepass "$REDIS_PASSWORD" --dir "$WORK" --save "" --appendonly no \
  --pidfile "$WORK/redis.pid" --logfile "$WORK/redis.log"
PONG=""
for _ in $(seq 1 20); do
  if [[ -n "$REDIS_PASSWORD" ]]; then
    PONG="$(redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" -a "$REDIS_PASSWORD" --no-auth-warning PING 2>/dev/null || true)"
  else
    PONG="$(redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" PING 2>/dev/null || true)"
  fi
  [[ "$PONG" == "PONG" ]] && break
  sleep 0.25
done
[[ "$PONG" == "PONG" ]] || { echo "redis did not become ready" >&2; exit 1; }

echo "[ci-stack] building and starting API"
export DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${PGHOST}:${PGPORT}/${POSTGRES_DB}?sslmode=disable"
export REDIS_ADDR="${REDIS_HOST}:${REDIS_PORT}"
export CONTENT_PATH="$ROOT/world-build/content.json"
export WORLD_MANIFEST_PATH="$ROOT/world-build/manifest.json"
export PORT="$API_PORT"
(cd server && go build -o "$WORK/nc-server" ./cmd/server)
"$WORK/nc-server" migrate up
"$WORK/nc-server" serve > "$WORK/api.log" 2>&1 &
echo $! > "$WORK/api.pid"
for _ in $(seq 1 40); do
  if curl -fsS -m 2 "http://127.0.0.1:${API_PORT}/healthz" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
curl -fsS "http://127.0.0.1:${API_PORT}/healthz" >/dev/null

echo "[ci-stack] building web and admin bundles"
(cd web && npm ci --no-audit --no-fund && npm run build)
(cd admin && npm ci --no-audit --no-fund && npm run build)

echo "[ci-stack] starting Caddy gateway on 127.0.0.1:${GATEWAY_PORT}"
sed -e "s|^:8080 {|http://127.0.0.1:${GATEWAY_PORT} {|" \
    -e "s|reverse_proxy api:8080|reverse_proxy 127.0.0.1:${API_PORT}|" \
    -e "s|root \* /srv/web|root * $ROOT/web/dist|" \
    -e "s|root \* /srv/admin|root * $ROOT/admin/dist|" \
    -e "s|root \* /srv/world|root * $ROOT/world-build|" \
    deploy/Caddyfile > "$WORK/Caddyfile"
caddy start --config "$WORK/Caddyfile" > "$WORK/caddy.log" 2>&1
for _ in $(seq 1 40); do
  if curl -fsS -m 2 "http://127.0.0.1:${GATEWAY_PORT}/healthz" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
curl -fsS "http://127.0.0.1:${GATEWAY_PORT}/healthz" >/dev/null
echo "[ci-stack] ready: http://127.0.0.1:${GATEWAY_PORT}"
