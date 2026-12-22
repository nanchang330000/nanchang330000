#!/usr/bin/env python3
"""Validate Blender-authored hero landmark GLBs under web/public/models.

Checks container integrity, Draco compression, empty-node regressions (e.g. a material mesh
that failed to build), triangle/size budgets and the Tengwangge envelope against its collider.
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "web" / "public" / "models"

GATES = {
    "max_bytes": 1_500_000,
    "max_tris": 150_000,
    "max_materials": 30,
    "min_meshes": 12,
    "min_tris": 30_000,
}
ENVELOPES = {
    "lm_tengwangge.glb": {
        "width": (70.0, 90.0),
        "height": (55.0, 62.0),
        "depth": (55.0, 72.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_shengjinta.glb": {
        "width": (48.0, 58.0),
        "height": (48.0, 55.0),
        "depth": (46.0, 56.0),
        "min_y": (-0.5, 0.5),
    },
}


def fail(msg: str) -> None:
    print(f"FAIL {msg}", file=sys.stderr)
    raise SystemExit(1)


def parse_glb(path: Path) -> tuple[dict, int]:
    data = path.read_bytes()
    if len(data) < 20:
        fail(f"{path.name}: file too small")
    magic, version, total = struct.unpack("<III", data[:12])
    if magic != 0x46546C67 or version != 2:
        fail(f"{path.name}: not a glTF 2.0 binary")
    if total != len(data):
        fail(f"{path.name}: header length {total} != file size {len(data)}")
    json_len, json_type = struct.unpack("<II", data[12:20])
    if json_type != 0x4E4F534A:
        fail(f"{path.name}: first chunk is not JSON")
    try:
        doc = json.loads(data[20:20 + json_len].decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        fail(f"{path.name}: invalid JSON chunk: {exc}")
    return doc, len(data)


def check_model(path: Path) -> str:
    doc, size = parse_glb(path)
    if size > GATES["max_bytes"]:
        fail(f"{path.name}: {size} bytes exceeds {GATES['max_bytes']}")
    if "KHR_draco_mesh_compression" not in doc.get("extensionsUsed", []):
        fail(f"{path.name}: missing Draco compression")
    if doc.get("images") or doc.get("textures"):
        fail(f"{path.name}: unexpected embedded textures (keep hero assets material/vertex based)")
    nodes = doc.get("nodes", [])
    if not nodes:
        fail(f"{path.name}: no nodes")
    empty = [n.get("name", "?") for n in nodes if "mesh" not in n]
    if empty:
        fail(f"{path.name}: mesh-less nodes present (failed material build?): {empty[:6]}")
    meshes = doc.get("meshes", [])
    materials = doc.get("materials", [])
    if len(meshes) < GATES["min_meshes"]:
        fail(f"{path.name}: only {len(meshes)} meshes (< {GATES['min_meshes']})")
    if len(materials) > GATES["max_materials"]:
        fail(f"{path.name}: {len(materials)} materials exceeds {GATES['max_materials']}")
    accessors = doc.get("accessors", [])
    tris = 0
    verts = 0
    lo = [math.inf, math.inf, math.inf]
    hi = [-math.inf, -math.inf, -math.inf]
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            if prim.get("mode", 4) != 4:
                fail(f"{path.name}: non-triangle primitive mode {prim.get('mode')}")
            if "indices" not in prim:
                fail(f"{path.name}: primitive without indices")
            tris += accessors[prim["indices"]]["count"] // 3
            pos = accessors[prim["attributes"]["POSITION"]]
            verts += pos["count"]
            if "min" not in pos or "max" not in pos:
                fail(f"{path.name}: POSITION accessor lacks min/max")
            for i in range(3):
                lo[i] = min(lo[i], pos["min"][i])
                hi[i] = max(hi[i], pos["max"][i])
    if not all(math.isfinite(v) for v in lo + hi):
        fail(f"{path.name}: non-finite bounds")
    if tris < GATES["min_tris"]:
        fail(f"{path.name}: {tris} tris below detail floor {GATES['min_tris']}")
    if tris > GATES["max_tris"]:
        fail(f"{path.name}: {tris} tris exceeds {GATES['max_tris']}")
    width, height, depth = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
    env = ENVELOPES.get(path.name)
    if env:
        for label, actual, (low, high) in (
            ("width", width, env["width"]),
            ("height", height, env["height"]),
            ("depth", depth, env["depth"]),
            ("min_y", lo[1], env["min_y"]),
        ):
            if not (low <= actual <= high):
                fail(f"{path.name}: {label}={actual:.2f} outside [{low}, {high}]")
    return (
        f"{path.name}: {size} bytes, meshes={len(meshes)}, materials={len(materials)}, "
        f"verts={verts}, tris={tris}, bounds={width:.1f}x{height:.1f}x{depth:.1f}"
    )


def main() -> int:
    if not MODELS.is_dir():
        fail(f"missing {MODELS}")
    files = sorted(MODELS.glob("*.glb"))
    if not files:
        fail("no .glb hero assets found")
    required = [MODELS / "lm_tengwangge.glb", MODELS / "lm_shengjinta.glb"]
    for path in required:
        if not path.exists():
            fail(f"{path.name} is missing")
    summaries = [check_model(p) for p in files]
    for line in summaries:
        print(f"ok   {line}")
    print(f"models ok: files={len(files)} total_bytes={sum(p.stat().st_size for p in files)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
