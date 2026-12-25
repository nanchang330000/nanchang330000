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
from typing import NoReturn
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "web" / "public" / "models"

GATES = {
    "max_bytes": 4_000_000,
    "max_tris": 400_000,
    "max_materials": 30,
    "max_images": 12,
    "max_textures": 12,
    "min_meshes": 12,
    "min_tris": 20_000,
}
ENVELOPES = {
    "lm_tengwangge.glb": {
        "width": (255.0, 285.0),
        "height": (55.0, 62.0),
        "depth": (590.0, 630.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_shengjinta.glb": {
        "width": (48.0, 58.0),
        "height": (48.0, 55.0),
        "depth": (46.0, 56.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_nc_star.glb": {
        "width": (145.0, 156.0),
        "height": (154.0, 166.0),
        "depth": (58.0, 72.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_qiushui_square.glb": {
        "width": (110.0, 124.0),
        "height": (122.0, 134.0),
        "depth": (108.0, 122.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_youmin_temple.glb": {
        "width": (48.0, 58.0),
        "height": (18.0, 24.0),
        "depth": (60.0, 72.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_bayi_square.glb": {
        "width": (224.0, 236.0),
        "height": (52.0, 56.0),
        "depth": (184.0, 196.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_bayi_memorial.glb": {
        "width": (88.0, 96.0),
        "height": (28.0, 34.0),
        "depth": (60.0, 68.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_zhongshan_arcade.glb": {
        "width": (106.0, 116.0),
        "height": (22.0, 27.0),
        "depth": (26.0, 34.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_jx_art_museum.glb": {
        "width": (90.0, 96.0),
        "height": (27.0, 32.0),
        "depth": (52.0, 60.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_jx_museum.glb": {
        "width": (84.0, 92.0),
        "height": (30.0, 36.0),
        "depth": (60.0, 68.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_greenland_303.glb": {
        "width": (102.0, 110.0),
        "height": (300.0, 307.0),
        "depth": (54.0, 62.0),
        "min_y": (-0.5, 0.5),
    },
    "lm_wanshougong.glb": {
        "width": (92.0, 100.0),
        "height": (12.0, 16.0),
        "depth": (76.0, 84.0),
        "min_y": (-0.5, 0.5),
    },
}


def fail(msg: str) -> NoReturn:
    print(f"FAIL {msg}", file=sys.stderr)
    raise SystemExit(1)


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def node_matrix(node: dict):
    t = node.get("translation", [0.0, 0.0, 0.0])
    s = node.get("scale", [1.0, 1.0, 1.0])
    x, y, z, w = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    r = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0.0],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0.0],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ]
    return [
        [r[0][0] * s[0], r[0][1] * s[1], r[0][2] * s[2], t[0]],
        [r[1][0] * s[0], r[1][1] * s[1], r[1][2] * s[2], t[1]],
        [r[2][0] * s[0], r[2][1] * s[1], r[2][2] * s[2], t[2]],
        [0.0, 0.0, 0.0, 1.0],
    ]


def apply_matrix(m, p):
    return (
        m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + m[0][3],
        m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + m[1][3],
        m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + m[2][3],
    )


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
    if not isinstance(doc, dict):
        fail(f"{path.name}: JSON chunk is not an object")
    return doc, len(data)


def check_model(path: Path) -> str:
    doc, size = parse_glb(path)
    if size > GATES["max_bytes"]:
        fail(f"{path.name}: {size} bytes exceeds {GATES['max_bytes']}")
    if "KHR_draco_mesh_compression" not in doc.get("extensionsUsed", []):
        fail(f"{path.name}: missing Draco compression")
    if len(doc.get("images", [])) > GATES["max_images"]:
        fail(f"{path.name}: {len(doc.get('images', []))} images exceeds {GATES['max_images']}")
    if len(doc.get("textures", [])) > GATES["max_textures"]:
        fail(f"{path.name}: {len(doc.get('textures', []))} textures exceeds {GATES['max_textures']}")
    nodes = doc.get("nodes", [])
    if not nodes:
        fail(f"{path.name}: no nodes")
    empty = [n.get("name", "?") for n in nodes if "mesh" not in n and not n.get("children")]
    if empty:
        fail(f"{path.name}: empty leaf nodes present (failed material build?): {empty[:6]}")
    for node in nodes:
        if "mesh" in node:
            continue
        kids = node.get("children", [])
        if len(kids) < 2:
            fail(f"{path.name}: transform node {node.get('name')} has too few children ({len(kids)})")
    meshes = doc.get("meshes", [])
    materials = doc.get("materials", [])
    if len(meshes) < GATES["min_meshes"]:
        fail(f"{path.name}: only {len(meshes)} meshes (< {GATES['min_meshes']})")
    if len(materials) > GATES["max_materials"]:
        fail(f"{path.name}: {len(materials)} materials exceeds {GATES['max_materials']}")
    accessors = doc.get("accessors", [])
    tris = 0
    verts = 0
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
    lo = [math.inf, math.inf, math.inf]
    hi = [-math.inf, -math.inf, -math.inf]
    scenes = doc.get("scenes", [])
    roots = scenes[doc.get("scene", 0)].get("nodes", []) if scenes else []
    visited = set()

    def visit(idx: int, parent) -> None:
        if idx in visited or idx < 0 or idx >= len(nodes):
            return
        visited.add(idx)
        node = nodes[idx]
        world = mat_mul(parent, node_matrix(node))
        if "mesh" in node:
            for prim in meshes[node["mesh"]].get("primitives", []):
                pos = accessors[prim["attributes"]["POSITION"]]
                for cx in (pos["min"][0], pos["max"][0]):
                    for cy in (pos["min"][1], pos["max"][1]):
                        for cz in (pos["min"][2], pos["max"][2]):
                            px, py, pz = apply_matrix(world, (cx, cy, cz))
                            if math.isfinite(px) and math.isfinite(py) and math.isfinite(pz):
                                lo[0], lo[1], lo[2] = min(lo[0], px), min(lo[1], py), min(lo[2], pz)
                                hi[0], hi[1], hi[2] = max(hi[0], px), max(hi[1], py), max(hi[2], pz)
        for child in node.get("children", []):
            visit(child, world)

    ident = [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]
    for root in roots:
        visit(root, ident)
    if not all(math.isfinite(v) for v in lo + hi):
        fail(f"{path.name}: non-finite bounds")
    if len(visited) != len(nodes):
        fail(f"{path.name}: {len(nodes) - len(visited)} nodes not reachable from scene")
    if tris < GATES["min_tris"]:
        fail(f"{path.name}: {tris} tris below detail floor {GATES['min_tris']}")
    if tris > GATES["max_tris"]:
        fail(f"{path.name}: {tris} tris exceeds {GATES['max_tris']}")
    width, height, depth = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
    if path.name == "lm_nc_star.glb":
        wheel = next((n for n in nodes if n.get("name") == "wheel"), None)
        if not wheel:
            fail(f"{path.name}: missing rotating 'wheel' node")
        if len(wheel.get("children", [])) < 4:
            fail(f"{path.name}: wheel node has too few mesh children")
        tr = wheel.get("translation", [0.0, 0.0, 0.0])
        if abs(tr[1] - 84.5) > 0.5 or abs(tr[0]) > 0.5 or abs(tr[2]) > 0.5:
            fail(f"{path.name}: wheel pivot unexpected: {tr}")
    env = ENVELOPES.get(path.name)
    if path.name == "lm_qiushui_square.glb":
        jets = next((n for n in nodes if n.get("name") == "fountainJets"), None)
        if not jets:
            fail(f"{path.name}: missing 'fountainJets' node")
        kids = jets.get("children", [])
        if len(kids) < 60:
            fail(f"{path.name}: fountainJets has only {len(kids)} jet children")
        names = {nodes[i].get("name"): nodes[i] for i in kids if 0 <= i < len(nodes)}
        main_jet = names.get("mainJet")
        if not main_jet or "mesh" not in main_jet:
            fail(f"{path.name}: fountainJets missing direct 'mainJet' mesh child")
        tr = main_jet.get("translation", [0.0, 0.0, 0.0])
        if abs(tr[1] - 1.1) > 0.2 or abs(tr[0]) > 0.2 or abs(tr[2]) > 0.2:
            fail(f"{path.name}: mainJet nozzle base unexpected: {tr}")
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
    required = [
        MODELS / "lm_tengwangge.glb", MODELS / "lm_shengjinta.glb",
        MODELS / "lm_nc_star.glb", MODELS / "lm_qiushui_square.glb",
        MODELS / "lm_youmin_temple.glb", MODELS / "lm_bayi_square.glb",
        MODELS / "lm_bayi_memorial.glb", MODELS / "lm_zhongshan_arcade.glb",
        MODELS / "lm_jx_art_museum.glb", MODELS / "lm_jx_museum.glb",
        MODELS / "lm_greenland_303.glb", MODELS / "lm_wanshougong.glb",
    ]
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
