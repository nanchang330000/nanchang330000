#!/usr/bin/env python3
"""Merge legal supplementary city datasets into the building inventory.

Inputs under pipeline/data/ (optional; degrades gracefully to pure OSM):
  gba_buildings.json   GlobalBuildingAtlas LoD1 (CC BY-NC 4.0 heights/LoD1,
                       ODbL OSM polygons) from pipeline/fetch_gba.py
  osm_functional.json  OSM school/hospital/mall/station/sports/civic/gov/hotel/
                       heritage polygons & POIs (ODbL-1.0)

Rules:
  - Real OSM footprints, heights, levels, and manual overrides ALWAYS win.
  - GBA heights fill buildings lacking OSM height/levels (tagged as gba_height).
  - Non-overlapping GBA ours2 footprints (area >= min_area_m2) are appended with
    stable negative integer ids and source="gba_lod1".
  - Functional polygons tag buildings via centroid containment (most-specific
    category / smallest polygon wins).
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any, Callable

import world_model as wm

FUNC_PRIORITY = {
    "sports": 0,
    "station": 1,
    "hospital": 2,
    "mall": 3,
    "school": 4,
    "civic": 5,
    "government": 6,
    "hotel": 7,
    "heritage": 8,
}

# Landuse area kinds exported to landuse.json in addition to legacy OSM kinds.
EXTRA_LANDUSE_FUNC_MAP = {
    "school": "school",
    "hospital": "hospital",
    "mall": "mall",
    "station": "station",
    "sports": "sports",
}


def _ring_bbox(pts: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return min(xs), min(zs), max(xs), max(zs)


def _stable_gba_id(raw_id: str) -> int:
    digest = hashlib.sha256(f"gba:{raw_id}".encode("utf-8")).digest()
    val = int.from_bytes(digest[:4], "big") % 900_000_000
    return -(100_000_000 + val)


def _bbox_overlaps(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
    ratio: float = 0.20,
) -> bool:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iz = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iz
    if inter <= 0.0:
        return False
    aa = max(1e-6, (a[2] - a[0]) * (a[3] - a[1]))
    ab = max(1e-6, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / min(aa, ab) > ratio


def merge_supplementary_buildings(
    osm_buildings: list[dict],
    data_dir: Path,
    to_world: Callable[[float, float], tuple[float, float]],
    span_x: float,
    span_z: float,
    min_extra_area_m2: float = 60.0,
) -> tuple[list[dict], dict[str, Any]]:
    """Return (combined_buildings, merge_stats). Never mutates caller's list."""
    merged: list[dict] = [dict(b) for b in osm_buildings]
    stats: dict[str, Any] = {
        "gba_loaded": False,
        "gba_osm_id_heights_applied": 0,
        "gba_spatial_heights_applied": 0,
        "gba_extra_buildings_added": 0,
        "gba_extra_skipped_overlap": 0,
        "gba_extra_skipped_area": 0,
        "functional_loaded": False,
        "functional_buildings_tagged": 0,
        "functional_tags_by_cat": {},
    }

    # Build spatial index of existing OSM building bboxes.
    cell = 25.0
    osm_boxes: list[tuple[float, float, float, float]] = []
    osm_grid: dict[tuple[int, int], list[int]] = {}
    osm_centroids: list[tuple[float, float]] = []
    for b in merged:
        pts = [to_world(lon, lat) for lon, lat in b["ring"]]
        bb = _ring_bbox(pts)
        idx = len(osm_boxes)
        osm_boxes.append(bb)
        osm_centroids.append(((bb[0] + bb[2]) * 0.5, (bb[1] + bb[3]) * 0.5))
        for cx in range(int(bb[0] // cell), int(bb[2] // cell) + 1):
            for cz in range(int(bb[1] // cell), int(bb[3] // cell) + 1):
                osm_grid.setdefault((cx, cz), []).append(idx)

    # 1. GlobalBuildingAtlas LoD1 heights + non-overlapping ours2 footprints.
    gba_path = data_dir / "gba_buildings.json"
    if gba_path.exists():
        gba_doc = json.loads(gba_path.read_text(encoding="utf-8"))
        stats["gba_loaded"] = True
        osm_heights: dict[str, float] = gba_doc.get("osm_heights") or {}

        # Spatial index of GBA height points for OSM buildings whose IDs differ.
        hp_cell = 20.0
        hp_grid: dict[tuple[int, int], list[tuple[float, float, float]]] = {}
        for hp in gba_doc.get("height_points") or []:
            wx, wz = to_world(float(hp["cx"]), float(hp["cy"]))
            h_val = float(hp["h"])
            if 3.2 <= h_val <= 220.0:
                hp_grid.setdefault((int(wx // hp_cell), int(wz // hp_cell)), []).append((wx, wz, h_val))

        for idx, b in enumerate(merged):
            if b.get("height") or b.get("levels"):
                continue
            direct = osm_heights.get(str(b.get("id")))
            if isinstance(direct, (int, float)) and 3.2 <= float(direct) <= 220.0:
                b["gba_height"] = round(float(direct), 1)
                stats["gba_osm_id_heights_applied"] += 1
                continue
            cx, cz = osm_centroids[idx]
            gx, gz = int(cx // hp_cell), int(cz // hp_cell)
            best_d = 14.0
            best_h = None
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for px, pz, ph in hp_grid.get((gx + dx, gz + dz), ()):
                        d = math.hypot(px - cx, pz - cz)
                        if d < best_d:
                            best_d = d
                            best_h = ph
            if best_h is not None:
                b["gba_height"] = round(best_h, 1)
                stats["gba_spatial_heights_applied"] += 1

        # Append non-overlapping ours2 footprints.
        seen_ids = {int(b["id"]) for b in merged if isinstance(b.get("id"), int)}
        extra_boxes: list[tuple[float, float, float, float]] = []
        extra_grid: dict[tuple[int, int], list[int]] = {}
        for item in gba_doc.get("extra_buildings") or []:
            ring_ll = item.get("ring") or []
            if len(ring_ll) < 4:
                continue
            pts = [to_world(float(lon), float(lat)) for lon, lat in ring_ll]
            area = wm.polygon_area(pts)
            if area < min_extra_area_m2 or area > 40000.0:
                stats["gba_extra_skipped_area"] += 1
                continue
            bb = _ring_bbox(pts)
            if bb[2] < 4.0 or bb[0] > span_x - 4.0 or bb[3] < 4.0 or bb[1] > span_z - 4.0:
                continue
            overlaps = False
            for cx in range(int(bb[0] // cell), int(bb[2] // cell) + 1):
                if overlaps:
                    break
                for cz in range(int(bb[1] // cell), int(bb[3] // cell) + 1):
                    for oi in osm_grid.get((cx, cz), ()):
                        if _bbox_overlaps(bb, osm_boxes[oi], 0.20):
                            overlaps = True
                            break
                    if overlaps:
                        break
                    for ei in extra_grid.get((cx, cz), ()):
                        if _bbox_overlaps(bb, extra_boxes[ei], 0.35):
                            overlaps = True
                            break
                    if overlaps:
                        break
            if overlaps:
                stats["gba_extra_skipped_overlap"] += 1
                continue
            bid = _stable_gba_id(str(item.get("id", "")))
            while bid in seen_ids:
                bid -= 1
            seen_ids.add(bid)
            eidx = len(extra_boxes)
            extra_boxes.append(bb)
            for cx in range(int(bb[0] // cell), int(bb[2] // cell) + 1):
                for cz in range(int(bb[1] // cell), int(bb[3] // cell) + 1):
                    extra_grid.setdefault((cx, cz), []).append(eidx)
            rec: dict[str, Any] = {
                "id": bid,
                "type": "yes",
                "ring": ring_ll,
                "source": "gba_lod1",
            }
            h_val = item.get("height")
            if isinstance(h_val, (int, float)) and 3.2 <= float(h_val) <= 220.0:
                rec["gba_height"] = round(float(h_val), 1)
            merged.append(rec)
            stats["gba_extra_buildings_added"] += 1

    # 2. OSM functional polygon containment tagging (school/hospital/mall/station/sports/...).
    func_path = data_dir / "osm_functional.json"
    if func_path.exists():
        func_doc = json.loads(func_path.read_text(encoding="utf-8"))
        stats["functional_loaded"] = True
        polys: list[tuple[int, float, str, str, list[tuple[float, float]], tuple[float, float, float, float]]] = []
        for a in func_doc.get("areas") or []:
            cat = str(a.get("cat") or "")
            if cat not in FUNC_PRIORITY:
                continue
            ring_ll = a.get("ring") or []
            if len(ring_ll) < 4:
                continue
            pts = [to_world(float(lon), float(lat)) for lon, lat in ring_ll]
            area = wm.polygon_area(pts)
            if area < 50.0 or area > 4_000_000.0:
                continue
            bb = _ring_bbox(pts)
            polys.append((FUNC_PRIORITY[cat], area, cat, str(a.get("name") or ""), pts, bb))
        # Most specific category first; smallest polygon breaks ties.
        polys.sort(key=lambda item: (item[0], item[1]))

        fcell = 80.0
        fgrid: dict[tuple[int, int], list[int]] = {}
        for pidx, item in enumerate(polys):
            x0, z0, x1, z1 = item[5]
            for cx in range(int(x0 // fcell), int(x1 // fcell) + 1):
                for cz in range(int(z0 // fcell), int(z1 // fcell) + 1):
                    fgrid.setdefault((cx, cz), []).append(pidx)

        cat_counts: dict[str, int] = {}
        for b in merged:
            pts = [to_world(lon, lat) for lon, lat in b["ring"]]
            cx, cz = wm.centroid(pts)
            cands = fgrid.get((int(cx // fcell), int(cz // fcell)))
            if not cands:
                continue
            best: int | None = None
            for pidx in cands:
                _, _, _, _, poly_pts, (x0, z0, x1, z1) = polys[pidx]
                if not (x0 <= cx <= x1 and z0 <= cz <= z1):
                    continue
                if wm.point_in_ring(cx, cz, poly_pts):
                    best = pidx
                    break  # polys already sorted by (priority, area)
            if best is not None:
                cat = polys[best][2]
                b["func"] = cat
                if not b.get("name") and polys[best][3] and cat in ("mall", "station", "sports", "civic"):
                    b["func_name"] = polys[best][3]
                cat_counts[cat] = cat_counts.get(cat, 0) + 1
                stats["functional_buildings_tagged"] += 1
        stats["functional_tags_by_cat"] = dict(sorted(cat_counts.items()))

    return merged, stats


def load_extra_functional_landuse(
    data_dir: Path,
    to_world: Callable[[float, float], tuple[float, float]],
    span_x: float,
    span_z: float,
) -> list[tuple[str, list[int]]]:
    """Return [(kind_name, flat_world_coords)] for school/hospital/mall/station/sports."""
    func_path = data_dir / "osm_functional.json"
    if not func_path.exists():
        return []
    doc = json.loads(func_path.read_text(encoding="utf-8"))
    out: list[tuple[str, list[int]]] = []
    for a in doc.get("areas") or []:
        kind = EXTRA_LANDUSE_FUNC_MAP.get(str(a.get("cat") or ""))
        if not kind:
            continue
        flat: list[int] = []
        for lon, lat in a.get("ring") or []:
            x, z = to_world(float(lon), float(lat))
            flat.append(int(round(min(max(x, 0.0), span_x))))
            flat.append(int(round(min(max(z, 0.0), span_z))))
        if len(flat) >= 6:
            out.append((kind, flat))
    return out
