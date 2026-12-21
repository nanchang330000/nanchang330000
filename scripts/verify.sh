#!/usr/bin/env bash
# Runs inside the tools container (repo mounted at /src). One command for CI and local checks.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== verify-content"
python3 scripts/verify-content.py
echo "== verify_openapi"
python3 scripts/verify_openapi.py
echo "== gofmt"
bad="$(gofmt -l server)"
if [[ -n "$bad" ]]; then echo "gofmt needed: $bad"; exit 1; fi
echo "== go vet + test"
(cd server && go vet ./... && go test -race ./...)
echo "== web build + test"
(cd web && npm install --no-audit --no-fund --silent && npm run build && npm run test -- --run)
echo "== admin build"
(cd admin && npm install --no-audit --no-fund --silent && npm run build)
echo "== budget"
node scripts/budget-check.mjs
echo "verify ok"
