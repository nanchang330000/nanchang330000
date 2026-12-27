#!/usr/bin/env python3
"""Build the world pack (manifest + 11x9 tiles + content copy) for 网上南昌.

Inputs:
  content/content.json           POIs, landmarks, stamps, events, economy (world metres)
  pipeline/data/osm_*.json       OpenStreetMap extract produced by pipeline/fetch_osm.py

World frame: origin at north-west corner (lat 28.7059, lon 115.8350),
x east, z south, metres. Tiles are 800 m; 11 columns x 9 rows cover 8800 x 7200 m.

Outputs under world-build/:
  manifest.json   version hashes, grid, stats, roads, water, bridges, landmarks, spawn
  tiles/t_{col}_{row}.json   buildings: OBB {x,z,w,d,h,yaw} for collision/fallback
                             + real footprint polygon, floors, facade/roof style
  tiles/t_{col}_{row}.glb    extruded footprint walls, facade atlas, roofs,
                             rooftop/entrance details (Draco compressed)
  content.json    content pack stamped with content_version

Building modeling lives in world_model.py (classification, heights, footprints)
and glb_writer.py (facade atlas + mesh generation). Verify with
scripts/verify-world.py after building.

OSM data © OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import concurrent.futures
import copy
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import glb_writer
import world_data_merge as wdm
import world_model as wm
from data_coverage import compute_coverage

ROOT = Path(__file__).resolve().parents[1]
CONTENT_PATH = ROOT / "content" / "content.json"
DATA_DIR = ROOT / "pipeline" / "data"
OUT_DIR = ROOT / "world-build"

TILE_SIZE = 800
LAT0 = 28.7059
LON0 = 115.8350
M_PER_DEG_LAT = 111194.9
M_PER_DEG_LON = 97549.0
SPAN_X = 8800.0
SPAN_Z = 7200.0
GRID_COLS = int(SPAN_X // TILE_SIZE)  # 11
GRID_ROWS = int(SPAN_Z // TILE_SIZE)  # 9
BBOX = {
    "south": round(LAT0 - SPAN_Z / M_PER_DEG_LAT, 4),
    "west": LON0,
    "north": LAT0,
    "east": round(LON0 + SPAN_X / M_PER_DEG_LON, 4),
}
ORIGIN = {"lat": LAT0, "lon": LON0, "corner": "NW"}
GENERATED_AT = "2026-12-21T16:30:00+08:00"

ROAD_STYLE = {
    "motorway": ("arterial", 18.0), "trunk": ("arterial", 18.0), "primary": ("arterial", 14.0),
    "secondary": ("arterial", 10.5), "tertiary": ("local", 8.0), "residential": ("local", 6.0),
    "unclassified": ("local", 6.0), "motorway_link": ("local", 7.0), "trunk_link": ("local", 7.0),
    "primary_link": ("local", 7.0), "secondary_link": ("local", 7.0),
}
ONEWAY_CARRIAGEWAY_WIDTH = {
    "motorway": 10.5, "trunk": 10.5, "primary": 8.5, "secondary": 7.0,
}
HEIGHT_BY_TYPE = {
    "apartments": (18.0, 16.0), "residential": (9.0, 9.0), "commercial": (14.0, 18.0),
    "train_station": (12.0, 4.0), "school": (10.0, 6.0), "university": (12.0, 8.0),
    "industrial": (10.0, 8.0), "hospital": (16.0, 10.0), "hotel": (20.0, 16.0),
    "retail": (9.0, 8.0), "office": (18.0, 22.0), "public": (12.0, 10.0), "civic": (12.0, 10.0),
}


def h01(key: str) -> float:
    return wm.h01(key)


def to_world(lon: float, lat: float) -> tuple[float, float]:
    return (lon - LON0) * M_PER_DEG_LON, (LAT0 - lat) * M_PER_DEG_LAT


def clip_polygon(pts: list[tuple[float, float]], x0: float, z0: float, x1: float, z1: float) -> list[tuple[float, float]]:
    def clip(pts_, inside, intersect):
        out = []
        if not pts_:
            return out
        prev = pts_[-1]
        for cur in pts_:
            ci, pi = inside(cur), inside(prev)
            if ci:
                if not pi:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif pi:
                out.append(intersect(prev, cur))
            prev = cur
        return out

    def ix(xv):
        return lambda a, b: (xv, a[1] + (b[1] - a[1]) * (xv - a[0]) / (b[0] - a[0] + 1e-12))

    def iz(zv):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (zv - a[1]) / (b[1] - a[1] + 1e-12), zv)

    pts = list(pts)
    pts = clip(pts, lambda p: p[0] >= x0, ix(x0))
    pts = clip(pts, lambda p: p[0] <= x1, ix(x1))
    pts = clip(pts, lambda p: p[1] >= z0, iz(z0))
    pts = clip(pts, lambda p: p[1] <= z1, iz(z1))
    return pts


polygon_area = wm.polygon_area


def _box_corners(x: float, z: float, w: float, d: float, yaw: float) -> list[tuple[float, float]]:
    c, s = math.cos(yaw), math.sin(yaw)
    out = []
    for lx, lz in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)):
        out.append((x + lx * c + lz * s, z - lx * s + lz * c))
    return out


def _box_axes(yaw: float) -> list[tuple[float, float]]:
    c, s = math.cos(yaw), math.sin(yaw)
    return [(c, -s), (s, c)]


def _box_box_overlap(a: tuple[float, float, float, float, float], b: tuple[float, float, float, float, float]) -> bool:
    ca = _box_corners(*a)
    cb = _box_corners(*b)
    for ax, az in _box_axes(a[4]) + _box_axes(b[4]):
        pa = [px * ax + pz * az for px, pz in ca]
        pb = [px * ax + pz * az for px, pz in cb]
        if max(pa) <= min(pb) + 1e-6 or max(pb) <= min(pa) + 1e-6:
            return False
    return True


def _box_circle_overlap(box: tuple[float, float, float, float, float], shape: dict) -> bool:
    x, z, w, d, yaw = box
    c, s = math.cos(yaw), math.sin(yaw)
    dx, dz = shape["x"] - x, shape["z"] - z
    lx = dx * c - dz * s
    lz = dx * s + dz * c
    nx = max(-w / 2, min(lx, w / 2))
    nz = max(-d / 2, min(lz, d / 2))
    return (lx - nx) ** 2 + (lz - nz) ** 2 < shape["r"] ** 2 - 1e-6


def load_prop_exclusion_shapes(content: dict, margin: float = 1.0) -> list[tuple[str, list[dict]]]:
    """World-space footprints for night-market stalls and docks that should not share ground with OSM buildings."""
    out: list[tuple[str, list[dict]]] = []
    for nm in content.get("night_markets", []):
        out.append((nm["id"], [{"kind": "box", "x": nm["pos"]["x"] + 1.6, "z": nm["pos"]["z"],
                                "w": 8.4 + margin * 2, "d": 4.2 + margin * 2, "yaw": 0.0}]))
    for cr in content.get("cruises", []):
        for dock in cr.get("docks", []):
            out.append((dock["id"], [{"kind": "box", "x": dock["pos"]["x"], "z": dock["pos"]["z"],
                                      "w": 8.4 + margin * 2, "d": 3.4 + margin * 2, "yaw": 0.0}]))
    return out


def load_crossing_exclusion_shapes(content: dict, margin: float = 1.0) -> list[tuple[str, list[dict]]]:
    """World-space footprints from the shared crossing geometry contract in world_model."""
    out: list[tuple[str, list[dict]]] = []
    for cid, cx, cz, u_min, u_max, half_w, yaw in wm.crossing_exclusion_zones(content.get("crossings", []), margin=margin):
        lu = (u_min + u_max) / 2.0
        cos, sin = math.cos(yaw), math.sin(yaw)
        out.append((cid, [{
            "kind": "box",
            "x": cx + lu * cos,
            "z": cz - lu * sin,
            "w": u_max - u_min,
            "d": half_w * 2.0,
            "yaw": yaw,
        }]))
    return out


def dedupe_water_polygons(polygons: list[dict]) -> tuple[list[dict], int]:
    """Drop duplicate water polygons with identical rounded vertex count and bbox."""
    seen: set[tuple] = set()
    kept: list[dict] = []
    removed = 0
    for p in polygons:
        ring = p.get("ring") or p.get("polygon") or []
        if not ring:
            continue
        xs = [c[0] for c in ring]
        zs = [c[1] for c in ring]
        key = (p.get("kind") == "river", len(ring), round(min(xs), 4), round(min(zs), 4),
               round(max(xs), 4), round(max(zs), 4))
        if key in seen:
            removed += 1
            continue
        seen.add(key)
        kept.append(p)
    return kept, removed


def drop_coarse_parent_buildings(candidates: list[dict]) -> tuple[list[dict], int]:
    """Remove coarse parent outlines enclosing >=2 smaller child buildings unless podium+tower.

    Preserves legitimate Honggutan podiums (<=25 m) beneath significantly taller towers.
    """
    if len(candidates) < 3:
        return candidates, 0
    cell = 80.0
    grid: dict[tuple[int, int], list[int]] = {}
    areas = [wm.polygon_area(c["ring"]) for c in candidates]
    bboxes = [
        (min(x for x, _ in c["ring"]), max(x for x, _ in c["ring"]),
         min(z for _, z in c["ring"]), max(z for _, z in c["ring"]))
        for c in candidates
    ]
    for idx, (x0, x1, z0, z1) in enumerate(bboxes):
        for gx in range(int(x0 // cell), int(x1 // cell) + 1):
            for gz in range(int(z0 // cell), int(z1 // cell) + 1):
                grid.setdefault((gx, gz), []).append(idx)

    drop: set[int] = set()
    for i, parent in enumerate(candidates):
        pa = areas[i]
        if pa < 200.0:
            continue
        x0, x1, z0, z1 = bboxes[i]
        nearby: set[int] = set()
        for gx in range(int(x0 // cell), int(x1 // cell) + 1):
            for gz in range(int(z0 // cell), int(z1 // cell) + 1):
                nearby.update(grid.get((gx, gz), ()))
        sim_children = 0
        taller_children = 0
        for j in nearby:
            if j == i:
                continue
            ca = areas[j]
            if ca >= pa * 0.75:
                continue
            child = candidates[j]
            if wm.point_in_ring(child["cx"], child["cz"], parent["ring"]):
                if parent["spec"].h <= 32.0 and child["spec"].h >= max(parent["spec"].h * 1.6, parent["spec"].h + 10.0):
                    taller_children += 1
                else:
                    sim_children += 1
        if sim_children >= 2 and taller_children == 0:
            drop.add(i)

    # Also eliminate 1-to-1 nested same-height duplicate footprints causing roof/wall Z-fighting
    # (preserves legitimate tower-on-podium pairs where heights differ significantly).
    for i, parent in enumerate(candidates):
        if i in drop:
            continue
        pa = areas[i]
        if pa < 40.0:
            continue
        x0, x1, z0, z1 = bboxes[i]
        nearby: set[int] = set()
        for gx in range(int(x0 // cell), int(x1 // cell) + 1):
            for gz in range(int(z0 // cell), int(z1 // cell) + 1):
                nearby.update(grid.get((gx, gz), ()))
        for j in nearby:
            if j == i or j in drop:
                continue
            child = candidates[j]
            ca = areas[j]
            if ca > pa:
                continue
            if ca == pa and j < i:
                continue
            if abs(parent["spec"].h - child["spec"].h) > max(3.5, parent["spec"].h * 0.16):
                continue
            if wm.point_in_ring(child["cx"], child["cz"], parent["ring"]):
                drop.add(j)

    return [c for i, c in enumerate(candidates) if i not in drop], len(drop)


def load_landmark_shapes(content: dict, margin: float = 1.0) -> list[tuple[str, list[dict]]]:
    """World-space landmark solids (from the shared collision table) used to keep OSM buildings out."""
    table_path = ROOT / "content" / "landmark_colliders.json"
    if not table_path.exists():
        return []
    table = json.loads(table_path.read_text(encoding="utf-8")).get("landmarks", {})
    out: list[tuple[str, list[dict]]] = []
    for lm in content["landmarks"]:
        spec = table.get(lm["id"])
        if not spec:
            continue
        ox, oz = lm["pos"]["x"], lm["pos"]["z"]
        shapes = []
        for sh in spec.get("shapes", []):
            if sh.get("camera_only"):
                continue
            if sh.get("shape") == "circle":
                shapes.append({"kind": "circle", "x": ox + sh["x"], "z": oz + sh["z"], "r": sh["r"] + margin})
            else:
                shapes.append({"kind": "box", "x": ox + sh["x"], "z": oz + sh["z"],
                               "w": sh["w"] + margin * 2, "d": sh["d"] + margin * 2, "yaw": sh.get("yaw", 0.0)})
        out.append((lm["id"], shapes))
    return out


def load_landmark_footbridges(content: dict) -> list[dict]:
    """Walkable bridge decks (local polylines in the shared collision table) in world space."""
    table_path = ROOT / "content" / "landmark_colliders.json"
    if not table_path.exists():
        return []
    table = json.loads(table_path.read_text(encoding="utf-8"))
    pos = {lm["id"]: lm["pos"] for lm in content["landmarks"]}
    out: list[dict] = []
    for fb in table.get("footbridges", []):
        lm = pos.get(fb.get("landmark_id", ""))
        if not lm:
            continue
        out.append({
            "id": fb.get("id", ""),
            "width": round(float(fb.get("width", 3.0)), 2),
            "points": [[round(lm["x"] + x, 2), round(lm["z"] + z, 2)] for x, z in fb.get("points", [])],
        })
    return out


def landmark_shape_hit(obb: tuple[float, float, float, float, float], shapes: list[dict]) -> bool:
    for sh in shapes:
        if sh["kind"] == "circle":
            if _box_circle_overlap(obb, sh):
                return True
        elif _box_box_overlap(obb, (sh["x"], sh["z"], sh["w"], sh["d"], sh["yaw"])):
            return True
    return False


def _point_to_seg_dist(px: float, pz: float, x1: float, z1: float, x2: float, z2: float) -> float:
    dx, dz = x2 - x1, z2 - z1
    l2 = dx * dx + dz * dz
    if l2 <= 1e-12:
        return math.hypot(px - x1, pz - z1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (pz - z1) * dz) / l2))
    return math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz))


def detect_dual_carriageways(roads_raw: list[dict], crossing_names: set[str]) -> set[int]:
    """Identify parallel opposite-direction same-name arterial carriageways when OSM oneway tags are absent."""
    by_key: dict[tuple[str, str], list[tuple[int, list[tuple[float, float]], tuple[float, float], tuple[float, float]]]] = {}
    for idx, r in enumerate(roads_raw):
        if r.get("oneway") is not None or r.get("bridge") or r.get("tunnel"):
            continue
        name = (r.get("name") or "").strip()
        if not name or name in crossing_names or name.endswith("辅路"):
            continue
        hw = r.get("class", "residential")
        if hw not in ONEWAY_CARRIAGEWAY_WIDTH:
            continue
        pts_raw = r.get("pts") or []
        if len(pts_raw) < 2:
            continue
        pts = [to_world(lon, lat) for lon, lat in pts_raw]
        dx = pts[-1][0] - pts[0][0]
        dz = pts[-1][1] - pts[0][1]
        length = math.hypot(dx, dz)
        if length < 8.0:
            continue
        mid = pts[len(pts) // 2]
        by_key.setdefault((name, hw), []).append((idx, pts, mid, (dx / length, dz / length)))
    dual: set[int] = set()
    for items in by_key.values():
        if len(items) < 2:
            continue
        for i in range(len(items)):
            ia, _pa, ma, da = items[i]
            for j in range(i + 1, len(items)):
                ib, pb, _mb, db = items[j]
                if da[0] * db[0] + da[1] * db[1] > -0.94:
                    continue
                md = min(_point_to_seg_dist(ma[0], ma[1], pb[k][0], pb[k][1], pb[k + 1][0], pb[k + 1][1])
                         for k in range(len(pb) - 1))
                if 3.0 < md < 28.0:
                    dual.add(ia)
                    dual.add(ib)
    return dual


def resolve_road_spec(r: dict, is_dual: bool) -> tuple[str, float, bool, bool]:
    """Return (class, width_m, oneway, reverse_pts) preserving real road widths on bridges/tunnels."""
    hw = r.get("class", "residential")
    cls, width = ROAD_STYLE.get(hw, ("local", 6.0))
    raw_ow = r.get("oneway")
    reverse_pts = False
    if raw_ow in ("yes", "1", "true", True):
        oneway = True
    elif raw_ow == "-1":
        oneway = True
        reverse_pts = True
    elif raw_ow in ("no", "0", "false", False):
        oneway = False
    else:
        oneway = is_dual
    if oneway and hw in ONEWAY_CARRIAGEWAY_WIDTH:
        width = ONEWAY_CARRIAGEWAY_WIDTH[hw]
    name = (r.get("name") or "").strip()
    if "匝道" in name or name.endswith("辅路"):
        width = min(width, 7.0)
    if r.get("bridge"):
        cls = "bridge"
    elif r.get("tunnel"):
        cls = "tunnel"
    return cls, width, oneway, reverse_pts


ROAD_SIMPLIFY_TOL_M = 0.5
ROAD_MIN_LENGTH_M = 8.0


def _road_node_key(x: float, z: float) -> tuple[int, int]:
    """2 m vertex bucket shared with web/src/game/roadNetwork.ts (half-up rounding)."""
    return (int(math.floor(x / 2.0 + 0.5)), int(math.floor(z / 2.0 + 0.5)))


def _clip_segment_to_span(x0: float, z0: float, x1: float, z1: float):
    """Liang-Barsky clip of one segment to the world rectangle."""
    dx, dz = x1 - x0, z1 - z0
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, x0), (dx, SPAN_X - x0), (-dz, z0), (dz, SPAN_Z - z0)):
        if abs(p) < 1e-12:
            if q < 0.0:
                return None
            continue
        r = q / p
        if p < 0.0:
            if r > t1:
                return None
            if r > t0:
                t0 = r
        else:
            if r < t0:
                return None
            if r < t1:
                t1 = r
    if t1 - t0 <= 1e-9:
        return None
    a = (x0 + dx * t0, z0 + dz * t0)
    b = (x0 + dx * t1, z0 + dz * t1)
    if math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6:
        return None
    return a, b


def clip_polyline_to_span(points: list[tuple[float, float]]) -> list[list[tuple[float, float]]]:
    """Clip a world-space polyline to the world rectangle, splitting pieces that leave and re-enter."""
    pieces: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []

    def flush() -> None:
        nonlocal cur
        if len(cur) >= 2:
            pieces.append(cur)
        cur = []

    for i in range(len(points) - 1):
        p0, p1 = points[i], points[i + 1]
        seg = _clip_segment_to_span(p0[0], p0[1], p1[0], p1[1])
        if seg is None:
            flush()
            continue
        a, b = seg
        entered = math.hypot(a[0] - p0[0], a[1] - p0[1]) > 1e-6
        exited = math.hypot(b[0] - p1[0], b[1] - p1[1]) > 1e-6
        if entered or not cur:
            flush()
            cur = [a, b]
        elif math.hypot(b[0] - cur[-1][0], b[1] - cur[-1][1]) > 1e-6:
            cur.append(b)
        if exited:
            flush()
    flush()
    return pieces


def _round_road_points(points) -> list[list[float]]:
    out: list[list[float]] = []
    for x, z in points:
        p = [round(x, 1), round(z, 1)]
        if not out or p != out[-1]:
            out.append(p)
    return out


def polyline_length(points: list[list[float]]) -> float:
    return sum(math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1])
               for i in range(len(points) - 1))


def simplify_road_polyline(points: list[list[float]], pinned: set[int] | frozenset[int] = frozenset(),
                           tol: float = ROAD_SIMPLIFY_TOL_M) -> list[list[float]]:
    """Ramer-Douglas-Peucker simplification that keeps endpoints and pinned junction vertices."""
    n = len(points)
    if n <= 2:
        return [list(p) for p in points]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        ax, az = points[i]
        bx, bz = points[j]
        dx, dz = bx - ax, bz - az
        seg_len = math.hypot(dx, dz)
        best = -1.0
        bi = -1
        for k in range(i + 1, j):
            px, pz = points[k]
            if seg_len < 1e-9:
                d = math.hypot(px - ax, pz - az)
            else:
                d = abs(dz * px - dx * pz + bx * az - bz * ax) / seg_len
            if d > best:
                best = d
                bi = k
        pin = next((k for k in range(i + 1, j) if k in pinned), None)
        if best > tol:
            idx = bi
        elif pin is not None:
            idx = pin
        else:
            continue
        keep[idx] = True
        stack.append((i, idx))
        stack.append((idx, j))
    return [list(points[k]) for k in range(n) if keep[k]]


def clip_polyline_outside_rect(
    points: list[tuple[float, float]], cx: float, cz: float,
    u_min: float, u_max: float, half_w: float, yaw: float,
) -> list[list[tuple[float, float]]]:
    """Split a polyline around an oriented crossing deck/ramp rectangle, keeping only the outside parts."""
    cos, sin = math.cos(yaw), math.sin(yaw)

    def to_local(p: tuple[float, float]) -> tuple[float, float]:
        rx, rz = p[0] - cx, p[1] - cz
        return rx * cos - rz * sin, rx * sin + rz * cos

    def to_world_uv(u: float, v: float) -> tuple[float, float]:
        return cx + u * cos + v * sin, cz - u * sin + v * cos

    pieces: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    for i in range(len(points) - 1):
        p0, p1 = points[i], points[i + 1]
        u0, v0 = to_local(p0)
        u1, v1 = to_local(p1)
        du, dv = u1 - u0, v1 - v0
        t0, t1 = 0.0, 1.0
        inside = True
        for p, q in ((-du, u0 - u_min), (du, u_max - u0), (-dv, v0 + half_w), (dv, half_w - v0)):
            if abs(p) < 1e-12:
                if q < 0.0:
                    inside = False
                    break
                continue
            r = q / p
            if p < 0.0:
                if r > t1:
                    inside = False
                    break
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    inside = False
                    break
                if r < t1:
                    t1 = r
        if not inside or t1 <= t0:
            if not cur or math.hypot(cur[-1][0] - p0[0], cur[-1][1] - p0[1]) > 1e-6:
                if len(cur) >= 2:
                    pieces.append(cur)
                cur = [p0, p1]
            else:
                cur.append(p1)
            continue
        if t0 > 1e-6:
            exit_pt = to_world_uv(u0 + du * t0, v0 + dv * t0)
            if not cur or math.hypot(cur[-1][0] - p0[0], cur[-1][1] - p0[1]) > 1e-6:
                if len(cur) >= 2:
                    pieces.append(cur)
                cur = [p0, exit_pt]
            else:
                cur.append(exit_pt)
        if len(cur) >= 2:
            pieces.append(cur)
        cur = []
        if t1 < 1.0 - 1e-6:
            cur = [to_world_uv(u0 + du * t1, v0 + dv * t1), p1]
    if len(cur) >= 2:
        pieces.append(cur)
    return pieces


def close_road_gaps(entries: list[dict], water_rings: list[list[list[float]]],
                    crossing_zones: list[tuple], max_gap_m: float = 36.0,
                    building_obbs: list[tuple[float, float, float, float, float]] = ()) -> int:
    """Join near-miss collinear road ends left by OSM digitisation / rounding."""
    cell = max_gap_m + 4.0
    bgrid: dict[tuple[int, int], list[tuple[float, float, float, float, float]]] = {}
    for obb in building_obbs:
        cx, cz, w, d, _yaw = obb
        rad = math.hypot(w, d) / 2 + 2.0
        for gx in range(int(math.floor((cx - rad) / 50)), int(math.floor((cx + rad) / 50)) + 1):
            for gz in range(int(math.floor((cz - rad) / 50)), int(math.floor((cz + rad) / 50)) + 1):
                bgrid.setdefault((gx, gz), []).append(obb)
    ends: list[tuple[float, float, int, int, float, float, str, int | None]] = []
    degree: dict[tuple[float, float], set[int]] = {}
    for ei, e in enumerate(entries):
        pts = e["points"]
        if len(pts) < 2:
            continue
        p0, p1 = pts[0], pts[-1]
        q0, q1 = pts[1], pts[-2]
        for vi, p, q in ((0, p0, q0), (-1, p1, q1)):
            coord = (p[0], p[1])
            degree.setdefault(coord, set()).add(ei)
            dx, dz = p[0] - q[0], p[1] - q[1]
            ln = math.hypot(dx, dz)
            ends.append((p[0], p[1], ei, vi, dx / ln, dz / ln, e["class"], e.get("layer")))
    grid: dict[tuple[int, int], list[int]] = {}
    for i, (x, z, *_rest) in enumerate(ends):
        grid.setdefault((int(math.floor(x / cell)), int(math.floor(z / cell))), []).append(i)

    def blocked(x: float, z: float) -> bool:
        if any(wm.point_in_ring(x, z, ring) for ring in water_rings):
            return True
        for _cid, cx, cz, u_min, u_max, half_w, yaw in crossing_zones:
            cos, sin = math.cos(yaw), math.sin(yaw)
            rx, rz = x - cx, z - cz
            u = rx * cos - rz * sin
            v = rx * sin + rz * cos
            if u_min - 2.0 <= u <= u_max + 2.0 and abs(v) <= half_w + 2.0:
                return True
        for bx, bz, bw, bd, byaw in bgrid.get((int(math.floor(x / 50)), int(math.floor(z / 50))), ()):
            if _box_circle_overlap((bx, bz, bw, bd, byaw), {"x": x, "z": z, "r": 1.5}):
                return True
        return False

    candidates: list[tuple[float, int, int, float, float]] = []
    for i, (x, z, ei, _vi, dx, dz, cls, layer) in enumerate(ends):
        if len(degree[(x, z)]) > 1:
            continue
        cx, cz = int(math.floor(x / cell)), int(math.floor(z / cell))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for j in grid.get((cx + ox, cz + oz), []):
                    if j <= i:
                        continue
                    x2, z2, ej, _vj, dx2, dz2, cls2, layer2 = ends[j]
                    if ei == ej or len(degree[(x2, z2)]) > 1:
                        continue
                    if layer != layer2 or cls == "tunnel" or cls2 == "tunnel":
                        continue
                    if (cls == "bridge") != (cls2 == "bridge"):
                        continue
                    d = math.hypot(x2 - x, z2 - z)
                    if d < 1.0 or d > max_gap_m:
                        continue
                    ux, uz = (x2 - x) / d, (z2 - z) / d
                    if dx * ux + dz * uz < 0.82 or dx2 * (-ux) + dz2 * (-uz) < 0.82:
                        continue
                    if any(blocked(x + (x2 - x) * k / 4, z + (z2 - z) * k / 4) for k in range(5)):
                        continue
                    candidates.append((d, i, j))
    candidates.sort(key=lambda c: c[0])
    used: set[int] = set()
    joined = 0
    for _d, i, j in candidates:
        if i in used or j in used:
            continue
        used.add(i)
        used.add(j)
        snap = [round((ends[i][0] + ends[j][0]) / 2, 1), round((ends[i][1] + ends[j][1]) / 2, 1)]
        entries[ends[i][2]]["points"][ends[i][3]] = snap
        entries[ends[j][2]]["points"][ends[j][3]] = snap
        joined += 1
    return joined


def regularize_osm_roads(roads_raw: list[dict], crossing_names: set[str],
                         dual_carriageways: set[int],
                         crossing_zones: list[tuple] = (),
                         water_rings: list[list[list[float]]] = (),
                         building_obbs: list[tuple[float, float, float, float, float]] = ()) -> list[dict]:
    """Clip, snap and simplify OSM road ways into a clean road network."""
    entries: list[dict] = []
    for idx, r in enumerate(roads_raw):
        name = (r.get("name") or "").strip()
        cls, width, oneway, reverse_pts = resolve_road_spec(r, idx in dual_carriageways)
        raw_pts = [to_world(lon, lat) for lon, lat in (reversed(r["pts"]) if reverse_pts else r["pts"])]
        layer = None
        if cls == "bridge" and isinstance(r.get("layer"), int):
            layer = int(r["layer"])
        pieces = clip_polyline_to_span(raw_pts)
        if name in crossing_names:
            # The procedural bridge deck / tunnel ramp replaces the named carriageways.
            # Landward ground approaches named after the crossing are kept, minus the
            # stretch covered by the deck so no duplicate raised road overlaps it.
            if r.get("bridge") or r.get("tunnel"):
                continue
            for _cid, cx, cz, u_min, u_max, half_w, yaw in crossing_zones:
                pieces = [part for piece in pieces
                          for part in clip_polyline_outside_rect(piece, cx, cz, u_min, u_max, half_w, yaw)]
        for piece in pieces:
            pts = _round_road_points(piece)
            if len(pts) < 2 or polyline_length(pts) < ROAD_MIN_LENGTH_M:
                continue
            entry = {"class": cls, "width": width, "name": name, "points": pts, "oneway": oneway}
            if layer is not None:
                entry["layer"] = layer
            entries.append(entry)

    buckets: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for ei, e in enumerate(entries):
        for vi, (x, z) in enumerate(e["points"]):
            buckets.setdefault(_road_node_key(x, z), []).append((ei, vi))
    shared_coords: set[tuple[float, float]] = set()
    for items in buckets.values():
        if len({ei for ei, _ in items}) < 2:
            continue
        sx = sum(entries[ei]["points"][vi][0] for ei, vi in items) / len(items)
        sz = sum(entries[ei]["points"][vi][1] for ei, vi in items) / len(items)
        snapped = [round(sx, 1), round(sz, 1)]
        shared_coords.add((snapped[0], snapped[1]))
        for ei, vi in items:
            entries[ei]["points"][vi] = snapped
    for e in entries:
        pts: list[list[float]] = []
        for p in e["points"]:
            if not pts or p != pts[-1]:
                pts.append(p)
        e["points"] = pts

    close_road_gaps(entries, water_rings, crossing_zones, building_obbs=building_obbs)

    for e in entries:
        pts = []
        for p in e["points"]:
            if not pts or p != pts[-1]:
                pts.append(p)
        e["points"] = pts

    out: list[dict] = []
    for e in entries:
        pts = e["points"]
        pins = {i for i, (x, z) in enumerate(pts) if (x, z) in shared_coords}
        simple = simplify_road_polyline(pts, pins)
        if len(simple) < 2 or polyline_length(simple) < ROAD_MIN_LENGTH_M:
            continue
        out.append({**e, "points": simple})
    return merge_road_chains(out)


def merge_road_chains(entries: list[dict], max_bend_deg: float = 20.0) -> list[dict]:
    """Join OSM ways that continue straight end-to-end with the same profile."""
    if not entries:
        return entries
    starts: dict[tuple[float, float], list[int]] = {}
    visits: dict[tuple[float, float], set[int]] = {}
    for ei, e in enumerate(entries):
        for x, z in e["points"]:
            visits.setdefault((x, z), set()).add(ei)
        p = e["points"][0]
        starts.setdefault((p[0], p[1]), []).append(ei)
    alive = [True] * len(entries)
    cos_limit = math.cos(math.radians(max_bend_deg))
    for i, a in enumerate(entries):
        if not alive[i]:
            continue
        while len(a["points"]) >= 2:
            end = a["points"][-1]
            key = (end[0], end[1])
            if len(visits.get(key, ())) != 2:
                break
            ax, az = a["points"][-2]
            bx, bz = a["points"][-1]
            va = (bx - ax, bz - az)
            la = math.hypot(va[0], va[1])
            if la < 1e-6:
                break
            partner = -1
            for j in starts.get(key, []):
                if j == i or not alive[j]:
                    continue
                b = entries[j]
                if (b["class"] != a["class"] or abs(b["width"] - a["width"]) > 0.01
                        or b["oneway"] != a["oneway"] or b.get("layer") != a.get("layer")):
                    continue
                cx, cz = b["points"][0]
                dx, dz = b["points"][1]
                vb = (dx - cx, dz - cz)
                lb = math.hypot(vb[0], vb[1])
                if lb < 1e-6:
                    continue
                if (va[0] * vb[0] + va[1] * vb[1]) / (la * lb) < cos_limit:
                    continue
                partner = j
                break
            if partner < 0:
                break
            b = entries[partner]
            a["points"] = a["points"] + b["points"][1:]
            if not a["name"] and b["name"]:
                a["name"] = b["name"]
            alive[partner] = False

    merged = [e for i, e in enumerate(entries) if alive[i]]
    buckets: dict[tuple[float, float], set[int]] = {}
    for ei, e in enumerate(merged):
        for x, z in e["points"]:
            buckets.setdefault((x, z), set()).add(ei)
    shared = {coord for coord, ids in buckets.items() if len(ids) >= 2}
    out: list[dict] = []
    for e in merged:
        pins = {i for i, (x, z) in enumerate(e["points"]) if (x, z) in shared}
        simple = simplify_road_polyline(e["points"], pins)
        if len(simple) >= 2 and polyline_length(simple) >= ROAD_MIN_LENGTH_M:
            out.append({**e, "points": simple})
    return out


def build_surface_road_grid_from_entries(entries: list[dict], cell: float = 40.0):
    """Surface road corridors from regularized road entries (includes ground bridges, excludes tunnels)."""
    segs: list[tuple[float, float, float, float, float]] = []
    grid: dict[tuple[int, int], list[int]] = {}
    for e in entries:
        if e.get("crossing_id") or e["class"] == "tunnel":
            continue
        hw = e["width"] / 2.0
        pts = e["points"]
        for i in range(len(pts) - 1):
            x1, z1 = pts[i]
            x2, z2 = pts[i + 1]
            if math.hypot(x2 - x1, z2 - z1) < 0.5:
                continue
            sid = len(segs)
            segs.append((x1, z1, x2, z2, hw))
            for cx in range(int(math.floor((min(x1, x2) - hw) / cell)), int(math.floor((max(x1, x2) + hw) / cell)) + 1):
                for cz in range(int(math.floor((min(z1, z2) - hw) / cell)), int(math.floor((max(z1, z2) + hw) / cell)) + 1):
                    grid.setdefault((cx, cz), []).append(sid)
    return segs, grid, cell


def build_surface_road_grid(roads_raw: list[dict], crossing_names: set[str], cell: float = 40.0,
                            dual_carriageways: set[int] | None = None):
    """Surface road corridors as drawn in the manifest (includes ground-rendered OSM bridges, excludes tunnels)."""
    dual = dual_carriageways if dual_carriageways is not None else detect_dual_carriageways(roads_raw, crossing_names)
    entries = regularize_osm_roads(roads_raw, crossing_names, dual)
    return build_surface_road_grid_from_entries(entries, cell)


def point_on_surface_road(px: float, pz: float, road_grid) -> bool:
    segs, grid, cell = road_grid
    for sid in grid.get((int(math.floor(px / cell)), int(math.floor(pz / cell))), ()):
        x1, z1, x2, z2, hw = segs[sid]
        if _point_to_seg_dist(px, pz, x1, z1, x2, z2) < hw:
            return True
    return False


def ring_hits_surface_road(ring_w: list[tuple[float, float]], road_grid, pad: float = 12.0) -> bool:
    """True when the footprint overlaps any surface road corridor in `road_grid`."""
    segs, grid, cell = road_grid
    if len(ring_w) < 3:
        return False
    min_x = min(x for x, _ in ring_w) - pad
    max_x = max(x for x, _ in ring_w) + pad
    min_z = min(z for _, z in ring_w) - pad
    max_z = max(z for _, z in ring_w) + pad
    ids: set[int] = set()
    for cx in range(int(math.floor(min_x / cell)), int(math.floor(max_x / cell)) + 1):
        for cz in range(int(math.floor(min_z / cell)), int(math.floor(max_z / cell)) + 1):
            for sid in grid.get((cx, cz), ()):
                ids.add(sid)
    if not ids:
        return False
    return wm.footprint_hits_road(ring_w, [segs[sid] for sid in sorted(ids)])


def ring_near_surface_road(ring_w: list[tuple[float, float]], road_grid,
                           margin: float = 16.0) -> bool:
    """True when a footprint is within `margin` metres of a surface road."""
    segs, grid, cell = road_grid
    if len(ring_w) < 3:
        return False
    min_x = min(x for x, _ in ring_w) - margin
    max_x = max(x for x, _ in ring_w) + margin
    min_z = min(z for _, z in ring_w) - margin
    max_z = max(z for _, z in ring_w) + margin
    ids: set[int] = set()
    for cx in range(int(math.floor(min_x / cell)), int(math.floor(max_x / cell)) + 1):
        for cz in range(int(math.floor(min_z / cell)), int(math.floor(max_z / cell)) + 1):
            ids.update(grid.get((cx, cz), ()))
    if not ids:
        return False
    widened = [(segs[sid][0], segs[sid][1], segs[sid][2], segs[sid][3],
                segs[sid][4] + margin) for sid in sorted(ids)]
    return wm.footprint_hits_road(ring_w, widened)


def is_underground_or_bridge_shell(b: dict, cx: float, cz: float, ring_w: list[tuple[float, float]], road_grid) -> bool:
    """Filter OSM non-building shells extruded across streets: footbridges, boardwalks and underground metro boxes."""
    if wm.is_non_building(b):
        return True
    btype = b.get("type", "")
    if btype == "train_station":
        if point_on_surface_road(cx, cz, road_grid):
            return True
        if any(point_on_surface_road(x, z, road_grid) for x, z in ring_w):
            return True
    return False


def build_osm(content: dict) -> tuple[dict[str, list[dict]], list[dict], dict, dict, dict]:
    buildings_doc = json.loads((DATA_DIR / "osm_buildings.json").read_text(encoding="utf-8"))
    roads_doc = json.loads((DATA_DIR / "osm_roads.json").read_text(encoding="utf-8"))
    water_doc = json.loads((DATA_DIR / "osm_water.json").read_text(encoding="utf-8"))
    meta = json.loads((DATA_DIR / "osm_meta.json").read_text(encoding="utf-8"))

    deduped_water_raw, dup_water_removed = dedupe_water_polygons(water_doc["polygons"])
    river_polys: list[list[list[float]]] = []
    lakes: list[dict] = []
    for p in deduped_water_raw:
        if p["kind"] == "reservoir":
            continue  # fountain basin and small garden reservoirs are not blocking water
        pts = [to_world(lon, lat) for lon, lat in p["ring"]]
        pts = clip_polygon(pts, 0.0, 0.0, SPAN_X, SPAN_Z)
        if len(pts) < 3 or polygon_area(pts) < 300.0:
            continue
        poly = [[round(x, 1), round(z, 1)] for x, z in pts]
        if p["kind"] == "river":
            river_polys.append(poly)
        else:
            lakes.append({"name": p.get("name", ""), "kind": p.get("kind", "water"), "polygon": poly})
    river_polys.sort(key=lambda poly: -polygon_area([(x, z) for x, z in poly]))
    river_rings = [([(x, z) for x, z in rp], min(x for x, _ in rp), max(x for x, _ in rp),
                    min(z for _, z in rp), max(z for _, z in rp)) for rp in river_polys]

    crossing_names = {c["name"] for c in content["crossings"]}
    dual_carriageways = detect_dual_carriageways(roads_doc["roads"], crossing_names)
    crossing_zones = wm.crossing_exclusion_zones(content["crossings"], wm.crossing_geometry_spec(), margin=-2.0)
    raw_osm_buildings = buildings_doc["buildings"]
    combined_buildings, merge_stats = wdm.merge_supplementary_buildings(
        raw_osm_buildings, DATA_DIR, to_world, SPAN_X, SPAN_Z, min_extra_area_m2=60.0,
    )
    building_obbs: list[tuple[float, float, float, float, float]] = []
    for b in raw_osm_buildings:
        ring_w = [to_world(lon, lat) for lon, lat in b["ring"]]
        ring_w = clip_polygon(ring_w, 2.0, 2.0, SPAN_X - 2.0, SPAN_Z - 2.0)
        if len(ring_w) < 3 or polygon_area(ring_w) < 20.0:
            continue
        try:
            obb = wm.oriented_box(ring_w)
        except (AssertionError, ValueError):
            continue
        if obb[2] >= 3.0 and obb[3] >= 3.0:
            building_obbs.append(obb)

    water_rings = river_polys + [lk["polygon"] for lk in lakes]
    osm_road_entries = regularize_osm_roads(roads_doc["roads"], crossing_names, dual_carriageways,
                                            crossing_zones, water_rings, building_obbs)
    road_grid = build_surface_road_grid_from_entries(osm_road_entries)

    landmark_shapes = (
        load_landmark_shapes(content, margin=1.0)
        + load_prop_exclusion_shapes(content, margin=1.0)
        + load_crossing_exclusion_shapes(content, margin=1.0)
    )
    exclusions: list[tuple[float, float, float]] = []
    # Also exclude satellite-only gba_lod1 footprints from curated hero-landmark
    # park lawns defined in web/src/game/greenery.ts (single source of truth).
    gba_lawn_ovals: list[tuple[float, float, float, float]] = []
    greenery_ts = ROOT / "web" / "src" / "game" / "greenery.ts"
    if greenery_ts.exists():
        g_src = greenery_ts.read_text(encoding="utf-8")
        m_lawns = re.search(r"export const LAWNS:\s*LawnSpec\[\]\s*=\s*\[(.*?)\];", g_src, re.S)
        if m_lawns:
            for ml in re.finditer(
                r"x:\s*([\d.]+)\s*,\s*z:\s*([\d.]+)\s*,\s*rx:\s*([\d.]+)\s*,\s*rz:\s*([\d.]+)",
                m_lawns.group(1),
            ):
                gba_lawn_ovals.append((float(ml.group(1)), float(ml.group(2)), float(ml.group(3)), float(ml.group(4))))
    lm_colliders = {}
    lc_path = ROOT / "content" / "landmark_colliders.json"
    if lc_path.exists():
        lm_colliders = json.loads(lc_path.read_text(encoding="utf-8")).get("landmarks", {})
    for lm in content["landmarks"]:
        # positive circle keeps larger reserved plazas clear (square/plazas use radius_m*0.8)
        exclusions.append((lm["pos"]["x"], lm["pos"]["z"], max(12.0, lm["radius_m"] * 0.8)))
        # Keep landmark front approach plazas clear of OSM blocks crowding the entrance sightline.
        ap = lm_colliders.get(lm["id"], {}).get("approach")
        if ap:
            exclusions.append((lm["pos"]["x"] + float(ap[0]), lm["pos"]["z"] + float(ap[1]), 18.0))
    for st in content["metro"]["stations"]:
        exclusions.append((st["pos"]["x"], st["pos"]["z"], 14.0))
    for st in content["early_stalls"]:
        exclusions.append((st["pos"]["x"], st["pos"]["z"], 9.0))
    for f in content["foods"]:
        exclusions.append((f["pos"]["x"], f["pos"]["z"], 5.0))
    for p in content["extra_pois"]:
        exclusions.append((p["pos"]["x"], p["pos"]["z"], 8.0))
    spawn = content["apartments"][0]["spawn"]
    exclusions.append((spawn["x"], spawn["z"], 24.0))

    tiles: dict[str, list[dict]] = {f"t_{c}_{r}": [] for c in range(GRID_COLS) for r in range(GRID_ROWS)}
    road_rejected = 0
    river_rejected = 0
    non_building_rejected = 0
    candidates: list[dict] = []
    for b in combined_buildings:
        ring_w = [to_world(lon, lat) for lon, lat in b["ring"]]
        ring_w = clip_polygon(ring_w, 2.0, 2.0, SPAN_X - 2.0, SPAN_Z - 2.0)
        if len(ring_w) < 3:
            continue
        raw_area = polygon_area(ring_w)
        if raw_area < 20.0 or raw_area > 40000.0:
            continue
        try:
            cx, cz, w, d, yaw = wm.oriented_box(ring_w)
        except (AssertionError, ValueError):
            continue
        if w < 3.0 or d < 3.0:
            continue
        if is_underground_or_bridge_shell(b, cx, cz, ring_w, road_grid):
            non_building_rejected += 1
            continue
        if b.get("name") in ("八一起义纪念塔", "南昌绿地·中央广场A1", "南昌绿地·中央广场A2"):
            # Modeled inside lm_bayi_square / lm_greenland_303 Blender landmarks; the OSM
            # copies (A1/A2 carry a 303 m tag) would duplicate the landmark twin towers.
            non_building_rejected += 1
            continue
        if wm.is_non_building(b):
            non_building_rejected += 1
            continue
        # Keep the real footprint polygon. If OSM's ring is degenerate,
        # self-intersecting or too noisy, fall back to the OBB rectangle.
        ring = wm.footprint_ring(ring_w)
        used_obb = not ring
        if used_obb:
            ring = wm.obb_ring(cx, cz, w, d, yaw)
        foot = [(round(x, 1), round(z, 1)) for x, z in ring]
        if ring_hits_surface_road(foot, road_grid):
            road_rejected += 1
            continue
        if any(x0 <= cx <= x1 and z0 <= cz <= z1 and wm.point_in_ring(cx, cz, rp)
               for rp, x0, x1, z0, z1 in river_rings):
            river_rejected += 1
            continue
        skip = False
        building_obb = (cx, cz, w, d, yaw)
        for _lm_id, shapes in landmark_shapes:
            if landmark_shape_hit(building_obb, shapes):
                skip = True
                break
        if not skip:
            for ex, ez, er in exclusions:
                if math.hypot(cx - ex, cz - ez) < er + max(w, d) * 0.25:
                    skip = True
                    break
        if not skip and b.get("source") == "gba_lod1" and gba_lawn_ovals:
            for lx, lz, rx, rz in gba_lawn_ovals:
                pad_x, pad_z = rx + 2.0, rz + 2.0
                for px, pz in [(cx, cz)] + foot:
                    if ((px - lx) / pad_x) ** 2 + ((pz - lz) / pad_z) ** 2 <= 1.0:
                        skip = True
                        break
                if skip:
                    break
        if skip:
            continue
        spec = wm.model_building(b, ring, polygon_area(ring), cx, cz, w, d, yaw)
        candidates.append({
            "spec": spec, "ring": ring, "foot": foot, "used_obb": used_obb,
            "cx": cx, "cz": cz, "w": w, "d": d, "yaw": yaw,
            "source": b.get("source"), "func": b.get("func"),
            "near": ring_near_surface_road(foot, road_grid, 16.0),
        })

    candidates, coarse_parents_removed = drop_coarse_parent_buildings(candidates)
    kept = 0
    model_counts = {
        "footprint_polygons": 0, "obb_fallbacks": 0, "pitched_roofs": 0, "towers": 0,
        "ground_shopfronts": 0, "rectangular": 0,
        "styles": {}, "roofs": {}, "height_sources": {}, "kinds": {},
        "forms": {}, "roof_details": {}, "districts": {},
        "near_buildings": 0, "volume_parts": 0, "distinct_silhouettes": 0,
    }
    silhouette_signatures: set[tuple] = set()
    for cand in candidates:
        spec = cand["spec"]
        ring = cand["ring"]
        foot = cand["foot"]
        cx, cz, w, d, yaw = cand["cx"], cand["cz"], cand["w"], cand["d"], cand["yaw"]
        used_obb = cand["used_obb"]
        col = min(GRID_COLS - 1, max(0, int(cx // TILE_SIZE)))
        row = min(GRID_ROWS - 1, max(0, int(cz // TILE_SIZE)))
        rec = {
            "id": spec.id,
            "x": round(cx, 1), "z": round(cz, 1), "w": round(w, 1), "d": round(d, 1),
            "h": spec.h, "yaw": yaw,
            "floors": spec.floors, "style": spec.style, "roof": spec.roof,
            "foot": [[x, z] for x, z in foot],
        }
        if spec.h_src in ("height", "levels", "gba"):
            rec["hsrc"] = spec.h_src
        if cand.get("source"):
            rec["src"] = cand["source"]
        if cand.get("func"):
            rec["func"] = cand["func"]
        if spec.ground_shop:
            rec["ground"] = True
        if spec.tower:
            rec["tower"] = True
        if spec.spire:
            rec["spire"] = True
        if spec.palette and spec.palette != "default":
            rec["pal"] = spec.palette
        rec["form"] = spec.form
        if spec.form != "single":
            parts = wm.building_volume_parts(spec, cx, cz, w, d, yaw)
            if parts:
                rec["parts"] = parts
        if spec.roof_detail:
            rec["rd"] = spec.roof_detail
        if spec.district:
            rec["district"] = spec.district
        if cand.get("near"):
            rec["near"] = True
        tiles[f"t_{col}_{row}"].append(rec)
        kept += 1
        model_counts["obb_fallbacks" if used_obb else "footprint_polygons"] += 1
        if len(ring) <= 4:
            model_counts["rectangular"] += 1
        if spec.roof in ("gable", "hip"):
            model_counts["pitched_roofs"] += 1
        if spec.tower:
            model_counts["towers"] += 1
        if spec.ground_shop:
            model_counts["ground_shopfronts"] += 1
        for bucket, value in (("styles", spec.style), ("roofs", spec.roof),
                              ("height_sources", spec.h_src), ("kinds", spec.kind)):
            model_counts[bucket][value] = model_counts[bucket].get(value, 0) + 1
        model_counts["forms"][spec.form] = model_counts["forms"].get(spec.form, 0) + 1
        if spec.roof_detail:
            model_counts["roof_details"][spec.roof_detail] = (
                model_counts["roof_details"].get(spec.roof_detail, 0) + 1)
        district = spec.district or "unassigned"
        model_counts["districts"][district] = model_counts["districts"].get(district, 0) + 1
        if cand.get("near"):
            model_counts["near_buildings"] += 1
        model_counts["volume_parts"] += max(1, len(rec.get("parts", [])))
        silhouette_signatures.add((spec.style, spec.roof, spec.form,
                                   spec.roof_detail, int(round(spec.h / 4.0))))

    model_counts["distinct_silhouettes"] = len(silhouette_signatures)

    roads: list[dict] = []
    oneway_count = 0
    for e in osm_road_entries:
        entry = {"class": e["class"], "width": e["width"], "name": e["name"], "points": e["points"]}
        if e["oneway"]:
            entry["oneway"] = True
            oneway_count += 1
        if e.get("layer") is not None:
            entry["layer"] = e["layer"]
        roads.append(entry)
    for c in content["crossings"]:
        t = c["trigger"]
        roads.append({
            "class": "tunnel" if c.get("kind") == "tunnel" else "bridge",
            "width": float(t["half_width"]) * 2.0,
            "name": c["name"],
            "crossing_id": c["id"],
            "points": [[t["x1"], t["z1"]], [t["x2"], t["z2"]]],
        })

    viaducts = [r for r in roads
                if r.get("class") == "bridge" and not r.get("crossing_id") and int(r.get("layer", 0)) >= 1]
    viaduct_length = sum(polyline_length(r["points"]) for r in viaducts)
    water = {"river": {"name": "赣江", "polygons": river_polys}, "lakes": lakes}
    stats = {"buildings": kept, "road_segments": len(roads),
             "viaduct_roads": len(viaducts), "viaduct_length_m": round(viaduct_length, 1),
             "water_bodies": len(river_polys) + len(lakes),
             "river_polygons": len(river_polys), "lake_polygons": len(lakes), "osm_buildings": len(raw_osm_buildings),
             "osm_roads": len(roads_doc["roads"]), "road_overlaps_removed": road_rejected,
             "river_overlaps_removed": river_rejected, "non_buildings_removed": non_building_rejected,
             "coarse_parents_removed": coarse_parents_removed, "duplicate_water_removed": dup_water_removed,
             "oneway_roads": oneway_count,
             "osm_fetched_at": meta.get("fetched_at"),
             "merge": merge_stats}
    return tiles, roads, water, stats, model_counts



def draco_compress_tiles(manifest_tiles: list[dict], out_dir: Path) -> None:
    """Compress tile GLBs with gltf-transform (Draco) when npx is available.

    The uncompressed GLB stays in place if the tool is missing or offline, and
    each manifest entry records glb_draco so the result is inspectable.
    """
    tiles = [t for t in manifest_tiles if t.get("glb")]
    if not tiles:
        return
    if os.environ.get("NC_SKIP_DRACO") == "1" or not (shutil.which("gltf-transform") or shutil.which("npx")):
        print("draco: skipped (npx unavailable or NC_SKIP_DRACO=1)")
        for t in tiles:
            t["glb_draco"] = False
        return

    def run(t: dict) -> bool:
        src = out_dir / t["glb"]
        tmp = out_dir / (t["id"] + ".draco.glb")
        try:
            tool = ["gltf-transform"] if shutil.which("gltf-transform") else ["npx", "--yes", "@gltf-transform/cli@4.5.1"]
            proc = subprocess.run(
                tool + ["draco", str(src), str(tmp)],
                capture_output=True, text=True, timeout=180,
            )
            if proc.returncode == 0 and tmp.exists() and tmp.stat().st_size > 0:
                os.replace(tmp, src)
                t["glb_draco"] = True
                t["glb_bytes"] = src.stat().st_size
                return True
        except Exception:
            pass
        if tmp.exists():
            tmp.unlink()
        t["glb_draco"] = False
        return False

    # first tile warms the npx cache; abort the pass if the tool cannot run
    if not run(tiles[0]):
        print("draco: first tile failed, keeping uncompressed GLBs")
        for t in tiles[1:]:
            t["glb_draco"] = False
        return
    ok = 1
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for good in pool.map(run, tiles[1:]):
            ok += 1 if good else 0
    total_kb = sum(t.get("glb_bytes", 0) for t in tiles) / 1024.0
    print(f"draco: compressed {ok}/{len(tiles)} tiles, total {total_kb:.0f} KB")


def validate_content(content: dict) -> list[str]:
    errors: list[str] = []
    ids: set[str] = set()

    def add_id(value: str, where: str) -> None:
        if not value or not isinstance(value, str):
            errors.append(f"{where}: missing id")
            return
        if value in ids:
            errors.append(f"duplicate id {value}")
        ids.add(value)

    for group in ("landmarks", "crossings", "stamps", "streets", "foods", "uniforms", "voices",
                  "vehicles", "apartments", "quests", "events", "dignity_zones", "dignity_content",
                  "early_stalls", "night_markets", "extra_pois", "titles"):
        if group not in content or not content[group]:
            errors.append(f"missing group {group}")
            continue
        for item in content[group]:
            add_id(item.get("id"), group)
    for st in content["metro"]["stations"]:
        add_id(st["id"], "metro.stations")
    for task in content["landmark_tasks"]:
        add_id(task["id"], "landmark_tasks")
        if not task.get("questions") or task.get("pass_correct", 99) > len(task["questions"]):
            errors.append(f"{task['id']}: invalid questions")
    landmark_ids = {lm["id"] for lm in content["landmarks"]}
    stamp_ids = {s["id"] for s in content["stamps"]}
    for c in content["crossings"]:
        if c["stamp_id"] not in stamp_ids:
            errors.append(f"{c['id']}: unknown stamp {c['stamp_id']}")
    for st in content["metro"]["stations"]:
        if st["line"] not in {l["id"] for l in content["metro"]["lines"]}:
            errors.append(f"{st['id']}: unknown line")
    station_ids = {s["id"] for s in content["metro"]["stations"]}
    for seg in content["metro"]["rideable_segments"]:
        if seg["from"] not in station_ids or seg["to"] not in station_ids:
            errors.append(f"segment {seg}: unknown station")
    for task in content["landmark_tasks"]:
        if task["landmark_id"] not in landmark_ids:
            errors.append(f"{task['id']}: unknown landmark")
        if task["stamp_id"] not in stamp_ids:
            errors.append(f"{task['id']}: unknown stamp")
    for ev in content["events"]:
        if ev["landmark_id"] not in landmark_ids:
            errors.append(f"{ev['id']}: unknown landmark")
    for dc in content["dignity_content"]:
        if not dc.get("reviewed_by") or not dc.get("reviewed_at"):
            errors.append(f"{dc.get('id')}: missing reviewed_by or reviewed_at")
        if dc["zone_id"] not in {z["id"] for z in content["dignity_zones"]}:
            errors.append(f"{dc['id']}: unknown zone")
    for f in content["foods"]:
        if f.get("street_id") and f["street_id"] not in {s["id"] for s in content["streets"]}:
            errors.append(f"{f['id']}: unknown street")
    street_ids = {s["id"] for s in content["streets"]}
    voice_ids = {v["id"] for v in content["voices"]}
    food_ids = {f["id"] for f in content["foods"]}
    for m in content.get("night_markets", []):
        if m.get("street_id") not in street_ids:
            errors.append(f"night market {m.get('id')}: unknown street {m.get('street_id')}")
        if m.get("voice_id") and m["voice_id"] not in voice_ids:
            errors.append(f"night market {m.get('id')}: unknown voice {m.get('voice_id')}")
    clock_re = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
    for gid, mg in content.get("minigames", {}).items():
        if not mg.get("duration_s") or not mg.get("reward_bands") or mg.get("daily_rewarded_rounds", -1) < 0:
            errors.append(f"minigame {gid}: invalid timing or reward bands")
        for fid in mg.get("foods", []):
            if fid not in food_ids:
                errors.append(f"minigame {gid}: unknown food {fid}")
        hs = mg.get("hotspot")
        if hs and (not clock_re.match(str(hs.get("start", ""))) or not clock_re.match(str(hs.get("end", ""))) or hs.get("multiplier", 0) < 1):
            errors.append(f"minigame {gid}: invalid hotspot config")
        if gid not in content.get("economy", {}).get("minigame", {}):
            errors.append(f"minigame {gid}: missing economy entry")
    for ev in content.get("events", []):
        if ev.get("kind") not in ("fountain", "flag", "fireworks"):
            errors.append(f"event {ev.get('id')}: unknown kind {ev.get('kind')}")
    title_ids = {t.get("id") for t in content.get("titles", [])}
    journal = content.get("journal")
    if not isinstance(journal, dict):
        errors.append("missing group journal")
    else:
        reward = journal.get("reward")
        if not isinstance(reward, int) or reward < 0:
            errors.append("journal.reward must be a non-negative integer")
        milestones = journal.get("milestones")
        if not isinstance(milestones, list) or not milestones:
            errors.append("journal.milestones must be a non-empty list")
        else:
            for m in milestones:
                if not isinstance(m, dict) or m.get("title_id") not in title_ids:
                    errors.append(f"journal milestone {m}: unknown title_id")
                    continue
                count_val = m.get("count")
                has_count = isinstance(count_val, int) and count_val > 0
                if has_count == (m.get("all") is True):
                    errors.append(f"journal milestone {m.get('title_id')}: needs exactly one of count > 0 or all=true")
    for cr in content.get("cruises", []):
        add_id(cr.get("id"), "cruises")
        if cr.get("min_complete_after_s", 0) <= 0 or cr.get("daily_reward", -1) < 0:
            errors.append(f"cruise {cr.get('id')}: invalid timing or reward")
        docks = cr.get("docks", [])
        dock_ids = {d.get("id") for d in docks}
        if len(docks) < 2 or not cr.get("segments"):
            errors.append(f"cruise {cr.get('id')}: needs two docks and segments")
        for d in docks:
            add_id(d.get("id"), "cruise docks")
            if d.get("landmark_id") and d["landmark_id"] not in {x["id"] for x in content["landmarks"]}:
                errors.append(f"dock {d.get('id')}: unknown landmark {d.get('landmark_id')}")
            if d.get("voice_id") and d["voice_id"] not in voice_ids:
                errors.append(f"dock {d.get('id')}: unknown voice {d.get('voice_id')}")
        for seg in cr.get("segments", []):
            if seg.get("from") not in dock_ids or seg.get("to") not in dock_ids or seg.get("from") == seg.get("to") or seg.get("duration_s", 0) <= 0:
                errors.append(f"cruise {cr.get('id')}: bad segment {seg.get('from')}->{seg.get('to')}")
            if seg.get("audio_id") and seg["audio_id"] not in voice_ids:
                errors.append(f"cruise {cr.get('id')}: unknown voice {seg.get('audio_id')}")
    coupon_ids = {x.get("id") for x in content.get("merchant_coupons", [])}
    seen_coupons = set()
    for cp in content.get("merchant_coupons", []):
        cid = cp.get("id")
        if not cid or cid in seen_coupons:
            errors.append(f"coupon {cid}: missing or duplicate id")
        seen_coupons.add(cid)
        if cp.get("reward", 0) <= 0:
            errors.append(f"coupon {cid}: reward must be > 0")
    seen_routes = set()
    for sr in content.get("suburban_routes", []):
        rid = sr.get("id")
        if not rid or rid in seen_routes:
            errors.append(f"suburban route {rid}: missing or duplicate id")
        seen_routes.add(rid)
        q = sr.get("question", {})
        if sr.get("reward", -1) < 0 or len(q.get("options", [])) < 2 or not (0 <= q.get("answer_index", -1) < len(q.get("options", []))):
            errors.append(f"suburban route {rid}: invalid reward or question")
    seen_passes = set()
    for tp in content.get("tourism_passes", []):
        pid = tp.get("id")
        if not pid or pid in seen_passes:
            errors.append(f"pass {pid}: missing or duplicate id")
        seen_passes.add(pid)
        if tp.get("price", -1) < 0 or not tp.get("coupons"):
            errors.append(f"pass {pid}: needs non-negative price and coupons")
        for cid in tp.get("coupons", []):
            if cid not in coupon_ids:
                errors.append(f"pass {pid}: unknown coupon {cid}")
    return errors


def count_pois(content: dict) -> int:
    return (len(content["landmarks"]) + len(content["metro"]["stations"]) + len(content["streets"])
            + len(content["foods"]) + len(content["early_stalls"]) + len(content["crossings"])
            + len(content["apartments"]) + len(content["extra_pois"]) + 1)


def strip_content_version(content: dict) -> dict:
    c = copy.deepcopy(content)
    c["content_version"] = ""
    return c


LANDUSE_KINDS = [
    "residential", "commercial", "industrial", "construction",
    "campus", "parking", "beach", "park", "wood", "pitch",
    "school", "hospital", "mall", "station", "sports",
]
LANDUSE_KIND_CODE = {k: i for i, k in enumerate(LANDUSE_KINDS)}
PATH_CLASSES = ["service", "living_street", "pedestrian", "footway", "path"]
PATH_CLASS_CODE = {k: i for i, k in enumerate(PATH_CLASSES)}


def build_landuse_doc(tile_buildings: dict[str, list[dict]]) -> dict | None:
    src = DATA_DIR / "osm_landuse.json"
    if not src.exists():
        return None
    raw = json.loads(src.read_text(encoding="utf-8"))
    areas: list[list] = []
    for a in raw.get("areas", []):
        code = LANDUSE_KIND_CODE.get(a.get("kind"))
        if code is None:
            continue
        flat: list[int] = []
        for lon, lat in a.get("ring", []):
            x, z = to_world(lon, lat)
            flat.append(int(round(min(max(x, 0.0), SPAN_X))))
            flat.append(int(round(min(max(z, 0.0), SPAN_Z))))
        if len(flat) >= 6:
            areas.append([code, flat])
    # Layer enriched functional polygons (school, hospital, mall, station, sports)
    # on top of legacy broad landuse areas for sharper midground ground context.
    for kind_name, flat in wdm.load_extra_functional_landuse(DATA_DIR, to_world, SPAN_X, SPAN_Z):
        code = LANDUSE_KIND_CODE.get(kind_name)
        if code is not None:
            areas.append([code, flat])
    paths: list[list] = []
    for p in raw.get("paths", []):
        code = PATH_CLASS_CODE.get(p.get("cls"))
        if code is None:
            continue
        flat: list[int] = []
        for lon, lat in p.get("pts", []):
            x, z = to_world(lon, lat)
            flat.append(int(round(min(max(x, 0.0), SPAN_X))))
            flat.append(int(round(min(max(z, 0.0), SPAN_Z))))
        if len(flat) >= 4:
            paths.append([code, flat])
    trees: list[int] = []
    for lon, lat in raw.get("trees", []):
        x, z = to_world(lon, lat)
        if 6.0 <= x <= SPAN_X - 6.0 and 6.0 <= z <= SPAN_Z - 6.0:
            trees.append(int(round(x)))
            trees.append(int(round(z)))
    pads: list[int] = []
    for b_list in tile_buildings.values():
        for b in b_list:
            pads.extend([
                int(round(b["x"])), int(round(b["z"])),
                int(round(b["w"])), int(round(b["d"])),
                int(round(b.get("yaw", 0.0) * 100)),
            ])
    return {
        "schema_version": 1,
        "kinds": LANDUSE_KINDS,
        "path_classes": PATH_CLASSES,
        "areas": areas,
        "paths": paths,
        "trees": trees,
        "pads": pads,
    }


def main() -> int:
    content = json.loads(CONTENT_PATH.read_text(encoding="utf-8"))
    errors = validate_content(content)
    if errors:
        for e in errors:
            print("content error:", e, file=sys.stderr)
        return 1
    for name in ("osm_buildings.json", "osm_roads.json", "osm_water.json", "osm_meta.json"):
        if not (DATA_DIR / name).exists():
            print(f"missing pipeline/data/{name}; run python3 pipeline/fetch_osm.py first", file=sys.stderr)
            return 1

    content_canonical = json.dumps(strip_content_version(content), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    content_version = hashlib.sha256(content_canonical.encode("utf-8")).hexdigest()[:12]
    content["content_version"] = content_version

    tile_buildings, roads, water, stats, model_counts = build_osm(content)
    total_buildings = sum(len(v) for v in tile_buildings.values())
    if not (8000 <= total_buildings <= 16000):
        print(f"building count {total_buildings} outside target 8000..16000", file=sys.stderr)
        return 1
    pois = count_pois(content)
    if pois != 61:
        print(f"poi count {pois} != 61", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tiles_dir = OUT_DIR / "tiles"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    for old in list(tiles_dir.glob("t_*.json")) + list(tiles_dir.glob("t_*.glb")):
        old.unlink()
    manifest_tiles = []
    max_tile_tris = 0
    max_tile_verts = 0
    total_tris = 0
    for col in range(GRID_COLS):
        for row in range(GRID_ROWS):
            tid = f"t_{col}_{row}"
            buildings = tile_buildings[tid]
            tile_doc = {
                "schema_version": 2, "id": tid, "col": col, "row": row,
                "bounds": {"x0": col * TILE_SIZE, "z0": row * TILE_SIZE,
                           "x1": min((col + 1) * TILE_SIZE, SPAN_X), "z1": min((row + 1) * TILE_SIZE, SPAN_Z)},
                "buildings": buildings,
            }
            rel = f"tiles/{tid}.json"
            (OUT_DIR / rel).write_text(json.dumps(tile_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            entry = {
                "id": tid, "col": col, "row": row, "file": rel,
                "buildings": len(buildings), "bytes": (OUT_DIR / rel).stat().st_size,
            }
            glb, glb_stats = glb_writer.build_tile_glb(tid, buildings)
            if glb is not None:
                rel_glb = f"tiles/{tid}.glb"
                (OUT_DIR / rel_glb).write_bytes(glb)
                entry["glb"] = rel_glb
                entry["glb_bytes"] = len(glb)
                entry["triangles"] = glb_stats["triangles"]
                entry["vertices"] = glb_stats["vertices"]
                entry["texture_bytes"] = glb_stats.get("texture_bytes", 0)
                max_tile_tris = max(max_tile_tris, glb_stats["triangles"])
                max_tile_verts = max(max_tile_verts, glb_stats["vertices"])
                total_tris += glb_stats["triangles"]
            manifest_tiles.append(entry)

    manifest = {
        "schema_version": 1,
        "world_version": "",
        "content_version": content_version,
        "generated_at": GENERATED_AT,
        "source": "openstreetmap+gba_lod1+content",
        "bbox": BBOX,
        "origin": ORIGIN,
        "tile_size_m": TILE_SIZE,
        "grid": {"cols": GRID_COLS, "rows": GRID_ROWS},
        "world_span_m": SPAN_X,
        "world_span_x_m": SPAN_X,
        "world_span_z_m": SPAN_Z,
        "budgets": {
            "first_load_bytes": 3145728, "first_load_requests": 80,
            "first_screen_script_gzip_bytes": 1572864, "total_js_gzip_bytes": 5242880,
            "tile_max_triangles": 150000, "tile_max_textures": 2, "texture_max_size": 2048,
        },
        "stats": {**stats, "pois": pois},
        "model": {
            "schema_version": 2,
            **model_counts,
            "max_tile_triangles": max_tile_tris,
            "max_tile_vertices": max_tile_verts,
            "total_triangles": total_tris,
        },
        "tiles": manifest_tiles,
        "roads": roads,
        "water": water,
        "crossing_geometry": wm.crossing_geometry_spec(),
        "bridges": [
            {"id": c["id"], "name": c["name"], "kind": c["kind"], "stamp_id": c["stamp_id"], **c["trigger"]}
            for c in content["crossings"]
        ],
        "footbridges": load_landmark_footbridges(content),
        "landmarks": [
            {"id": lm["id"], "name": lm["name"], "side": lm["side"], "level": lm["level"],
             "interaction": lm.get("interaction"), "pos": lm["pos"], "radius_m": lm["radius_m"]}
            for lm in content["landmarks"]
        ],
        "spawn": {"id": "apt_1802_door", **content["apartments"][0]["spawn"]},
        "attribution": content["attribution"],
        "allowed_ids": sorted({lm["id"] for lm in content["landmarks"]}
                              | {c["id"] for c in content["crossings"]}
                              | {s["id"] for s in content["stamps"]}
                              | {st["id"] for st in content["metro"]["stations"]}),
    }
    draco_compress_tiles(manifest_tiles, OUT_DIR)
    manifest["stats"]["glb_tiles"] = sum(1 for t in manifest_tiles if t.get("glb"))
    manifest["stats"]["glb_bytes"] = sum(t.get("glb_bytes", 0) for t in manifest_tiles)
    # Inventory truth for midground review: real OSM footprints only. Runtime
    # procedural infill is reported separately and never counted here.
    manifest["data_coverage"] = compute_coverage(OUT_DIR, manifest)

    canon = json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    world_version = hashlib.sha256(canon.encode("utf-8")).hexdigest()[:12]
    manifest["world_version"] = world_version
    landuse_doc = build_landuse_doc(tile_buildings)
    if landuse_doc is not None:
        (OUT_DIR / "landuse.json").write_text(
            json.dumps(landuse_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8",
        )
        print(f"landuse: areas={len(landuse_doc['areas'])} paths={len(landuse_doc['paths'])} "
              f"trees={len(landuse_doc['trees']) // 2} bytes={(OUT_DIR / 'landuse.json').stat().st_size}")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    (OUT_DIR / "content.json").write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"world_version={world_version} content_version={content_version} buildings={total_buildings} "
          f"roads={len(roads)} water={manifest['stats']['water_bodies']} "
          f"(river={stats['river_polygons']}, lakes={stats['lake_polygons']}) pois={pois} grid={GRID_COLS}x{GRID_ROWS}")
    print(f"model: footprints={model_counts['footprint_polygons']} obb_fallback={model_counts['obb_fallbacks']} "
          f"pitched={model_counts['pitched_roofs']} towers={model_counts['towers']} "
          f"max_tile_triangles={max_tile_tris} total_triangles={total_tris} glb_bytes={manifest['stats']['glb_bytes']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
