#!/usr/bin/env bash
# Runs inside the tools container (repo mounted at /src). One command for CI and local checks.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== verify-content"
python3 scripts/verify-content.py
echo "== pipeline unit tests"
python3 -m unittest discover -s pipeline -p 'test_*.py'
if [[ -f world-build/manifest.json ]]; then
  echo "== verify-world"
  python3 scripts/verify-world.py
else
  echo "== verify-world skipped (world-build/ not present; run make world)"
fi
echo "== verify_openapi"
python3 scripts/verify_openapi.py
echo "== verify Blender models"
python3 scripts/verify-models.py
echo "== gofmt"
bad="$(gofmt -l server)"
if [[ -n "$bad" ]]; then echo "gofmt needed: $bad"; exit 1; fi
echo "== go vet + test"
(cd server && go vet ./... && go test -race ./...)
echo "== web typecheck + build + test"
(cd web && npm install --no-audit --no-fund --silent && npm run typecheck && npm run build && npm run test -- --run)
echo "== admin typecheck + build"
(cd admin && npm install --no-audit --no-fund --silent && npm run typecheck && npm run build)
echo "== budget"
node scripts/budget-check.mjs
echo "verify ok"
