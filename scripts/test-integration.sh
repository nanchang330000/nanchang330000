#!/usr/bin/env bash
# Starts ephemeral PostgreSQL + Redis, runs tagged integration tests, tears down.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose -f deploy/compose.test.yaml up -d --wait
status=0
docker compose -f deploy/compose.test.yaml run --rm -T tools bash -lc 'cd server && go test -race -tags=integration -v ./internal/server' || status=$?
docker compose -f deploy/compose.test.yaml down -v >/dev/null 2>&1 || true
exit $status
