#!/usr/bin/env bash
# Smoke checks the gateway: web shell, admin shell, meta API, health, world manifest
# and that the presence WebSocket endpoint is routed (401 without a session).
set -euo pipefail
BASE="${1:-http://localhost:8088}"
EXPECT_BUILD="${2:-}"
BASE="${BASE%/}"
fail=0
check() {
  local name="$1" url="$2" expect="${3:-200}"
  local code
  code="$(curl -s -o /tmp/nc-smoke-body -w '%{http_code}' --max-time 10 "$url" || true)"
  if [[ "$code" == "$expect" ]]; then
    echo "ok   $name ($code)"
  else
    echo "FAIL $name (got $code, want $expect) $url"
    fail=1
  fi
}
check "web shell" "$BASE/" 200
check "admin shell" "$BASE/admin/" 200
check "meta api" "$BASE/api/v1/meta" 200
if ! grep -q '"world_version"' /tmp/nc-smoke-body; then echo "FAIL meta payload missing world_version"; fail=1; fi
if [[ -n "$EXPECT_BUILD" ]] && ! grep -q "\"app_build\":\"$EXPECT_BUILD\"" /tmp/nc-smoke-body; then
  echo "FAIL meta app_build mismatch (want $EXPECT_BUILD)"
  fail=1
fi
check "healthz via gateway" "$BASE/healthz" 200
check "world manifest" "$BASE/world/manifest.json" 200
check "sw.js" "$BASE/sw.js" 200
# Guard against stale 1-year immutable caching on unhashed model URLs.
model_cc="$(curl -sSLI --max-time 10 "$BASE/models/lm_tengwangge.glb" | tr -d '\r' | grep -i '^cache-control:' | tail -n 1 || true)"
if [[ -z "$model_cc" ]] || echo "$model_cc" | grep -qi 'immutable'; then
  echo "FAIL model cache-control unsafe: ${model_cc:-missing}"
  fail=1
else
  echo "ok   model cache-control ($model_cc)"
fi
ws_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  "$BASE/ws/v1/presence" || true)"
if [[ "$ws_code" == "401" || "$ws_code" == "403" || "$ws_code" == "101" ]]; then
  echo "ok   ws route ($ws_code)"
else
  echo "FAIL ws route (got $ws_code)"; fail=1
fi
exit $fail
