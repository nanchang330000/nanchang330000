#!/usr/bin/env python3
"""Check that every route registered in server/internal/server/router.go is documented in api/openapi.yaml."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
router = (ROOT / "server" / "internal" / "server" / "router.go").read_text(encoding="utf-8")
spec = (ROOT / "api" / "openapi.yaml").read_text(encoding="utf-8")

routes = set()
for m in re.finditer(r'\b(api|admin)\.(GET|POST|PUT|PATCH|DELETE)\("([^"]+)"', router):
    prefix = "/api/v1" if m.group(1) == "api" else "/admin/api/v1"
    path = prefix + m.group(3)
    path = re.sub(r":([a-zA-Z_]+)", r"{\1}", path)
    routes.add((m.group(2).lower(), path))
for m in re.finditer(r'\br\.(GET|POST|PUT|PATCH|DELETE)\("(/[^"]+)"', router):
    routes.add((m.group(1).lower(), m.group(2)))

# extract documented paths and methods from openapi.yaml (simple indentation parser)
docs = set()
current = None
for line in spec.splitlines():
    m = re.match(r'^  (/[^:]+):\s*$', line)
    if m:
        current = m.group(1)
        continue
    m = re.match(r'^    (get|post|put|patch|delete):\s*$', line)
    if m and current:
        docs.add((m.group(1), current))
    if line and not line.startswith(" "):
        current = None

missing = sorted(routes - docs)
extra = sorted(docs - routes)
if missing:
    print("routes missing from openapi.yaml:", missing)
if extra:
    print("openapi.yaml documents unknown routes:", extra)
if missing or extra:
    sys.exit(1)
print(f"openapi ok: {len(routes)} routes documented")
