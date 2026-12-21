#!/usr/bin/env python3
"""Build the world pack (manifest + 8x8 tiles + content copy) for 网上南昌.

The core area is a schematic 6x6 km frame around the Gan River (赣江).
Positions in content/content.json are world metres in this frame:
x east from the west edge, z south from the north edge.

Source note: public Overpass mirrors were unavailable when this pack was
built, so buildings, roads and water come from the deterministic schematic
generator below. The same output contract (manifest.json + tiles/*.json +
content.json under world-build/) is what an OSM-sourced pipeline must produce.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT_PATH = ROOT / "content" / "content.json"
OUT_DIR = ROOT / "world-build"

TILE_SIZE = 800
GRID_COLS = 8
GRID_ROWS = 8
WORLD_SPAN = 6000.0
BBOX = {"south": 28.6520, "west": 115.8520, "north": 28.7059, "east": 115.9134}
ORIGIN = {"lat": 28.7059, "lon": 115.8520, "corner": "NW"}
M_PER_DEG_LAT = 111194.9
M_PER_DEG_LON = 97574.0
GENERATED_AT = "2026-12-21T16:00:00+08:00"
SOURCE = "schematic-fallback"

# Gan River centreline from north (z=0) to south (z=6000).
RIVER_CENTRE = [
    (3600.0, 0.0), (3420.0, 700.0), (3180.0, 1500.0), (2980.0, 2200.0),
    (2760.0, 3000.0), (2450.0, 3800.0), (1950.0, 4600.0), (1450.0, 5400.0),
    (1000.0, 6000.0),
]
LAKES = [
    {"name": "东湖", "cx": 3950.0, "cz": 1900.0, "rx": 130.0, "rz": 85.0},
    {"name": "青山湖", "cx": 4950.0, "cz": 520.0, "rx": 170.0, "rz": 110.0},
    {"name": "象湖", "cx": 3250.0, "cz": 4750.0, "rx": 150.0, "rz": 90.0},
]
VERTICAL_ROADS_X = [600.0, 1200.0, 1800.0, 2400.0, 3000.0, 3600.0, 4200.0, 4800.0, 5400.0]
HORIZONTAL_ROADS_Z = [600.0, 1200.0, 1800.0, 2400.0, 3000.0, 3600.0, 4200.0, 4800.0, 5400.0]
CBD_CENTRES = [(2100.0, 1700.0, 620.0), (2650.0, 1150.0, 480.0)]
OLD_TOWN = (4050.0, 2600.0, 650.0)


def river_centre_x(z: float) -> float:
    for (x1, z1), (x2, z2) in zip(RIVER_CENTRE, RIVER_CENTRE[1:]):
        if z1 <= z <= z2:
            t = (z - z1) / (z2 - z1)
            return x1 + (x2 - x1) * t
    return RIVER_CENTRE[0][0] if z <= 0 else RIVER_CENTRE[-1][0]


def river_half(z: float) -> float:
    return 215.0 + 35.0 * math.sin(z / 900.0)


def in_river(x: float, z: float, margin: float = 0.0) -> bool:
    return abs(x - river_centre_x(z)) < river_half(z) + margin


def in_lake(x: float, z: float, margin: float = 0.0) -> bool:
    for lake in LAKES:
        dx = (x - lake["cx"]) / (lake["rx"] + margin)
        dz = (z - lake["cz"]) / (lake["rz"] + margin)
        if dx * dx + dz * dz < 1.0:
            return True
    return False


def in_water(x: float, z: float, margin: float = 0.0) -> bool:
    return in_river(x, z, margin) or in_lake(x, z, margin)


def point_in_polygon(x: float, z: float, poly: list[list[float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def det(seed: str) -> float:
    """Deterministic float in [0, 1) from a string key."""
    h = hashlib.sha256(seed.encode("utf-8")).digest()
    return int.from_bytes(h[:6], "big") / float(1 << 48)


def river_polygon() -> list[list[float]]:
    left, right = [], []
    for x, z in RIVER_CENTRE:
        half = river_half(z)
        left.append([round(x - half, 1), round(z, 1)])
        right.append([round(x + half, 1), round(z, 1)])
    return left + list(reversed(right))


def lake_polygon(lake: dict, steps: int = 18) -> list[list[float]]:
    pts = []
    for i in range(steps):
        a = 2 * math.pi * i / steps
        pts.append([round(lake["cx"] + lake["rx"] * math.cos(a), 1), round(lake["cz"] + lake["rz"] * math.sin(a), 1)])
    return pts


def split_polyline(points: list[list[float]]) -> list[list[list[float]]]:
    """Split a polyline into contiguous pieces that do not enter water."""
    pieces: list[list[list[float]]] = []
    current: list[list[float]] = []
    for x, z in points:
        if in_water(x, z, 4.0):
            if len(current) >= 2:
                pieces.append(current)
            current = []
        else:
            current.append([round(x, 1), round(z, 1)])
    if len(current) >= 2:
        pieces.append(current)
    return pieces


def build_roads(crossings: list[dict]) -> list[dict]:
    roads: list[dict] = []
    for x in VERTICAL_ROADS_X:
        pts = [[x, float(z)] for z in range(0, 6001, 50)]
        for piece in split_polyline(pts):
            roads.append({"class": "arterial", "width": 14.0, "points": piece})
    for z in HORIZONTAL_ROADS_Z:
        pts = [[float(x), z] for x in range(0, 6001, 50)]
        for piece in split_polyline(pts):
            roads.append({"class": "arterial", "width": 14.0, "points": piece})
    for crossing in crossings:
        t = crossing["trigger"]
        z = float(t["z1"])
        kind = crossing.get("kind", "bridge")
        roads.append({
            "class": "tunnel" if kind == "tunnel" else "bridge",
            "width": float(t["half_width"]) * 2.0,
            "crossing_id": crossing["id"],
            "points": [[float(t["x1"]), z], [float(t["x2"]), z]],
        })
    return roads


def near_road(x: float, z: float, half_w: float, half_d: float) -> bool:
    for rx in VERTICAL_ROADS_X:
        if abs(x - rx) < half_w + 10.0:
            return True
    for rz in HORIZONTAL_ROADS_Z:
        if abs(z - rz) < half_d + 10.0:
            return True
    return False


def build_buildings(content: dict) -> dict[str, list[dict]]:
    tiles: dict[str, list[dict]] = {}
    landmark_exclusions = [(lm["pos"]["x"], lm["pos"]["z"], lm["radius_m"] + 26.0) for lm in content["landmarks"]]
    poi_exclusions = []
    for group in ("early_stalls", "extra_pois", "foods", "streets"):
        for item in content[group]:
            poi_exclusions.append((item["pos"]["x"], item["pos"]["z"], 16.0))
    for st in content["metro"]["stations"]:
        poi_exclusions.append((st["pos"]["x"], st["pos"]["z"], 22.0))
    for apt in content["apartments"]:
        poi_exclusions.append((apt["spawn"]["x"], apt["spawn"]["z"], 38.0))
    for c in content["crossings"]:
        t = c["trigger"]
        poi_exclusions.append(((t["x1"] + t["x2"]) / 2.0, t["z1"], 0.0))
    zones = content["dignity_zones"]
    crossings = content["crossings"]
    step = 46.0
    for col in range(GRID_COLS):
        for row in range(GRID_ROWS):
            seed = f"nanchang-v1-{col}-{row}"
            x0, z0 = col * TILE_SIZE, row * TILE_SIZE
            buildings: list[dict] = []
            for ix in range(17):
                for iz in range(17):
                    cx = x0 + 18.0 + ix * step + (det(f"{seed}-jx-{ix}-{iz}") - 0.5) * 10.0
                    cz = z0 + 18.0 + iz * step + (det(f"{seed}-jz-{ix}-{iz}") - 0.5) * 10.0
                    if cx < 20 or cz < 20 or cx > WORLD_SPAN - 20 or cz > WORLD_SPAN - 20:
                        continue
                    if det(f"{seed}-keep-{ix}-{iz}") > 0.74:
                        continue
                    w = 18.0 + det(f"{seed}-w-{ix}-{iz}") * 22.0
                    d = 14.0 + det(f"{seed}-d-{ix}-{iz}") * 20.0
                    if cx - w / 2 < x0 + 4 or cx + w / 2 > x0 + TILE_SIZE - 4:
                        continue
                    if cz - d / 2 < z0 + 4 or cz + d / 2 > z0 + TILE_SIZE - 4:
                        continue
                    if in_water(cx, cz, 26.0 + max(w, d) / 2):
                        continue
                    if near_road(cx, cz, w / 2, d / 2):
                        continue
                    if any(abs(cz - float(c["trigger"]["z1"])) < float(c["trigger"]["half_width"]) + 26.0 for c in crossings):
                        continue
                    if any(math.hypot(cx - ex, cz - ez) < er for ex, ez, er in landmark_exclusions):
                        continue
                    if any(math.hypot(cx - ex, cz - ez) < er for ex, ez, er in poi_exclusions if er > 0):
                        continue
                    if any(point_in_polygon(cx, cz, z["polygon"]) for z in zones):
                        continue
                    r_h = det(f"{seed}-h-{ix}-{iz}")
                    h = 8.0 + r_h * 16.0
                    for gx, gz, gr in CBD_CENTRES:
                        if math.hypot(cx - gx, cz - gz) < gr:
                            h = 22.0 + r_h * 62.0
                            break
                    else:
                        if math.hypot(cx - OLD_TOWN[0], cz - OLD_TOWN[1]) < OLD_TOWN[2]:
                            h = 10.0 + r_h * 24.0
                    buildings.append({
                        "x": round(cx, 1), "z": round(cz, 1),
                        "w": round(w, 1), "d": round(d, 1), "h": round(h, 1),
                    })
            tiles[f"t_{col}_{row}"] = buildings
    return tiles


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
                  "early_stalls", "extra_pois", "titles"):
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
    return errors


def count_pois(content: dict) -> int:
    return (len(content["landmarks"]) + len(content["metro"]["stations"]) + len(content["streets"])
            + len(content["foods"]) + len(content["early_stalls"]) + len(content["crossings"])
            + len(content["apartments"]) + len(content["extra_pois"]) + 1)


def strip_content_version(content: dict) -> dict:
    c = copy.deepcopy(content)
    c["content_version"] = ""
    return c


def main() -> int:
    content = json.loads(CONTENT_PATH.read_text(encoding="utf-8"))
    errors = validate_content(content)
    if errors:
        for e in errors:
            print("content error:", e, file=sys.stderr)
        return 1

    content_canonical = json.dumps(strip_content_version(content), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    content_version = hashlib.sha256(content_canonical.encode("utf-8")).hexdigest()[:12]
    content["content_version"] = content_version

    tile_buildings = build_buildings(content)
    total_buildings = sum(len(v) for v in tile_buildings.values())
    if not (8000 <= total_buildings <= 12000):
        print(f"building count {total_buildings} outside target 8000..12000", file=sys.stderr)
        return 1
    pois = count_pois(content)
    if pois != 60:
        print(f"poi count {pois} != 60", file=sys.stderr)
        return 1

    roads = build_roads(content["crossings"])

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tiles_dir = OUT_DIR / "tiles"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    manifest_tiles = []
    for col in range(GRID_COLS):
        for row in range(GRID_ROWS):
            tid = f"t_{col}_{row}"
            buildings = tile_buildings[tid]
            tile_doc = {
                "schema_version": 1,
                "id": tid,
                "col": col,
                "row": row,
                "bounds": {"x0": col * TILE_SIZE, "z0": row * TILE_SIZE,
                           "x1": min((col + 1) * TILE_SIZE, WORLD_SPAN), "z1": min((row + 1) * TILE_SIZE, WORLD_SPAN)},
                "buildings": buildings,
            }
            rel = f"tiles/{tid}.json"
            (OUT_DIR / rel).write_text(json.dumps(tile_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            manifest_tiles.append({
                "id": tid, "col": col, "row": row, "file": rel,
                "buildings": len(buildings), "bytes": (OUT_DIR / rel).stat().st_size,
            })

    manifest = {
        "schema_version": 1,
        "world_version": "",
        "content_version": content_version,
        "generated_at": GENERATED_AT,
        "source": SOURCE,
        "bbox": BBOX,
        "origin": ORIGIN,
        "tile_size_m": TILE_SIZE,
        "grid": {"cols": GRID_COLS, "rows": GRID_ROWS},
        "world_span_m": WORLD_SPAN,
        "budgets": {
            "first_load_bytes": 3145728, "first_load_requests": 80,
            "first_screen_script_gzip_bytes": 1572864, "total_js_gzip_bytes": 5242880,
            "tile_max_triangles": 150000, "tile_max_textures": 2, "texture_max_size": 2048,
        },
        "stats": {"buildings": total_buildings, "road_segments": len(roads),
                  "water_bodies": 1 + len(LAKES), "pois": pois},
        "tiles": manifest_tiles,
        "roads": roads,
        "water": {
            "river": {"name": "赣江", "polygon": river_polygon(), "half_width": 215.0},
            "lakes": [{"name": l["name"], "polygon": lake_polygon(l)} for l in LAKES],
        },
        "bridges": [
            {"id": c["id"], "name": c["name"], "kind": c["kind"], "stamp_id": c["stamp_id"], **c["trigger"]}
            for c in content["crossings"]
        ],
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
    canon = json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    world_version = hashlib.sha256(canon.encode("utf-8")).hexdigest()[:12]
    manifest["world_version"] = world_version
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    (OUT_DIR / "content.json").write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"world_version={world_version} content_version={content_version} buildings={total_buildings} "
          f"roads={len(roads)} water={manifest['stats']['water_bodies']} pois={pois} source={SOURCE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
