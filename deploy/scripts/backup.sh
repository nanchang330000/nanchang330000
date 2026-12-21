#!/usr/bin/env bash
# Daily PostgreSQL backup. Keeps 14 days. Usage: backup.sh [backup-dir]
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(dirname "$SCRIPT_DIR")"
cd "$DEPLOY_DIR"
# shellcheck disable=SC1091
set -a; source .env; set +a
OUT_DIR="${1:-/var/backups/online-nanchang}"
mkdir -p "$OUT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$OUT_DIR/nanchang-${STAMP}.sql.gz"
docker compose -f compose.prod.yaml --env-file .env exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-nanchang}" -d "${POSTGRES_DB:-nanchang}" | gzip > "$FILE"
find "$OUT_DIR" -name 'nanchang-*.sql.gz' -mtime +14 -delete
echo "backup written: $FILE"
