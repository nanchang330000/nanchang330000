#!/usr/bin/env python3
"""Quality gate for the built world pack (world-build/).

Blocks regressions to "bounding-box buildings" and budget overruns before a
world pack ships. Run after `make world`:

  python3 scripts/verify-world.py [world_dir]

Checks:
  1. manifest/grid/tile/JSON schema consistency and building counts
  2. footprint fidelity: real polygons kept, OBB fallbacks rare
  3. architectural variety: pitched roofs, towers, facade styles in use
  4. height fidelity: real OSM height/levels used, plausible Nanchang ranges
  5. detail density: triangles per building far above a 10-triangle box
  6. GLB structure: 2 primitives, <=2 textures, triangle counts match manifest,
     positions finite and near the tile, normals/colors present
  7. budgets: per-tile triangles <= manifest budget, texture <= budget
  8. road clearance: no building footprint overlaps a rendered surface-road
     corridor (bridge/tunnel decks and crossing triggers are excluded)
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))
import world_model as wm  # noqa: E402
from data_coverage import compute_coverage  # noqa: E402

WORLD = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "world-build"

ALLOWED_STYLES = {
    "oldtown", "stucco", "residential", "highrise", "glass",
    "office_stone", "brick", "public", "industrial", "heritage", "qilou",
}
ALLOWED_ROOFS = {"parapet", "cornice", "gable", "hip", "sawtooth", "mech", "crown"}

# Quality thresholds. These sit with headroom under the current pack and far
# above the old "one box per building" model (10 tris, 0 pitched, 0 polygons).
# Updated 2026-12-25 at world_version 04c2f9bf198e after integrating legal
# GlobalBuildingAtlas LoD1 (heights + non-overlapping ours2 footprints) and
# OSM functional polygons (schools/hospitals/malls/stations/sports/civic):
# - 11,378 buildings / 63.36 km2 = 179.6 per km2 (was 8,446 / 133.3)
# - footprint area 9.08 km2 / 14.3% coverage (was 6.62 km2 / 10.4%)
# - height sources: 302 OSM height+levels (unchanged; 3.28% of 9,202 raw OSM),
#   8,130 GBA LoD1 (71.5%), 11 manual overrides, 2,935 rule estimates (25.8%;
#   was 96.3%). Data-backed height ratio jumped 3.7% -> 74.2%.
#   min_real_height_ratio (total-denominator) is replaced by two stricter checks:
#   min_osm_height_ratio_of_osm=0.03 (keeps OSM tag density locked even as real
#   non-OSM footprints expand) and min_data_backed_height_ratio=0.70.
# - tiles: 89/99 populated, 10 empty, 15 <=10 (was 88, 11, 21).
# - functional: 2,195 (19.3%, was 1,051): school=494 (was 114), hospital=102
#   (was 19), commercial_mall=1,050 (mall_tagged=303, was 29), station=8 (was 5),
#   sports=16 (was 5), civic=170 (was 43), hotel=94, office=64, industrial=163,
#   heritage=34; landuse_areas=2,814 across 15 kinds (was 2,504 across 10).
GATES = {
    "min_buildings": 11000, "max_buildings": 14000,
    "min_footprint_ratio": 0.95,
    "min_nonrect_ratio": 0.10,
    "max_obb_fallback_ratio": 0.02,
    "min_pitched_roof_ratio": 0.05,
    "min_tower_ratio": 0.05, "max_tower_ratio": 0.35,
    "min_styles_used": 8,
    "min_roof_kinds_used": 6,
    "min_real_height_count": 300,
    "min_osm_height_ratio_of_osm": 0.03,
    "min_gba_height_count": 7500,
    "min_data_backed_height_ratio": 0.70,
    "min_building_density_per_km2": 170.0,
    "min_footprint_area_m2": 8_500_000,
    "min_footprint_coverage_ratio": 0.13,
    "min_tiles_with_buildings": 89,
    "max_empty_building_tiles": 10,
    "max_tiles_le_10_buildings": 16,
    "min_functional_buildings": 2000,
    "min_school_buildings": 450,
    "min_hospital_buildings": 90,
    "min_station_buildings": 8,
    "min_sports_buildings": 15,
    "min_civic_buildings": 150,
    "min_mall_tagged_buildings": 250,
    "min_triangles_per_building": 80,
    "min_glb_primitives": 2,
    "max_images_per_tile": 2,
    "max_texture_dim": 2048,
    "max_road_overlaps": 0,
    "max_crossing_overlaps": 0,
    "max_river_center_overlaps": 0,
    "max_duplicate_water_polygons": 0,
    "max_slenderness_violations": 0,
    "max_coarse_parent_overlaps": 0,
}

errors: list[str] = []


def fail(msg: str) -> None:
    errors.append(msg)


def parse_glb(path: Path) -> tuple[dict, bytes]:
    raw = path.read_bytes()
    if len(raw) < 20:
        raise ValueError("file too small")
    magic, version, total = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError("not a glTF 2.0 binary")
    if total != len(raw):
        raise ValueError(f"declared length {total} != file size {len(raw)}")
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != 0x4E4F534A:
        raise ValueError("first chunk is not JSON")
    doc = json.loads(raw[20:20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_data = b""
    if bin_off + 8 <= len(raw):
        bin_len, bin_type = struct.unpack_from("<II", raw, bin_off)
        if bin_type == 0x004E4942:
            bin_data = raw[bin_off + 8:bin_off + 8 + bin_len]
    return doc, bin_data


def build_surface_road_index(roads: list[dict], cell: float = 80.0):
    """Spatial index of surface road segments: (x1, z1, x2, z2, hw)."""
    segs: list[tuple[float, float, float, float, float]] = []
    grid: dict[tuple[int, int], list[int]] = {}
    max_hw = 0.0
    for r in roads:
        if r.get("crossing_id") or r.get("class") == "tunnel":
            continue
        hw = float(r.get("width", 6.0)) / 2.0
        max_hw = max(max_hw, hw)
        pts = r.get("points", [])
        for i in range(len(pts) - 1):
            x1, z1 = pts[i]
            x2, z2 = pts[i + 1]
            if math.hypot(x2 - x1, z2 - z1) < 0.5:
                continue
            sid = len(segs)
            segs.append((float(x1), float(z1), float(x2), float(z2), hw))
            for cx in range(int(math.floor((min(x1, x2) - hw) / cell)), int(math.floor((max(x1, x2) + hw) / cell)) + 1):
                for cz in range(int(math.floor((min(z1, z2) - hw) / cell)), int(math.floor((max(z1, z2) + hw) / cell)) + 1):
                    grid.setdefault((cx, cz), []).append(sid)
    return segs, grid, cell, max_hw


def footprint_overlaps_road(foot: list, road_index) -> bool:
    segs, grid, cell, max_hw = road_index
    ring = [(float(p[0]), float(p[1])) for p in foot]
    if len(ring) < 3:
        return False
    min_x = min(p[0] for p in ring) - max_hw
    max_x = max(p[0] for p in ring) + max_hw
    min_z = min(p[1] for p in ring) - max_hw
    max_z = max(p[1] for p in ring) + max_hw
    ids: set[int] = set()
    for cx in range(int(math.floor(min_x / cell)), int(math.floor(max_x / cell)) + 1):
        for cz in range(int(math.floor(min_z / cell)), int(math.floor(max_z / cell)) + 1):
            for sid in grid.get((cx, cz), ()):
                ids.add(sid)
    if not ids:
        return False
    return wm.footprint_hits_road(ring, [segs[sid] for sid in sorted(ids)])


def footprint_overlaps_crossing(foot: list, zones: list[tuple[str, float, float, float, float, float, float]]) -> str | None:
    if len(foot) < 3:
        return None
    for cid, cx, cz, u_min, u_max, half_w, yaw in zones:
        c, s = math.cos(yaw), math.sin(yaw)
        local = []
        for px, pz in foot:
            rx, rz = float(px) - cx, float(pz) - cz
            # Inverse of build_world._box_corners: local +x along bridge deck.
            local.append((rx * c - rz * s, rx * s + rz * c))
        if wm.ring_hits_rect(local, u_min, -half_w, u_max, half_w):
            return cid
    return None


def main() -> int:
    if not WORLD.exists():
        print(f"verify-world: {WORLD} missing; run `make world`", file=sys.stderr)
        return 1
    manifest = json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))
    tiles = manifest.get("tiles", [])
    stats = manifest.get("stats", {})
    model = manifest.get("model")
    budgets = manifest.get("budgets", {})
    grid = manifest.get("grid", {})

    if not isinstance(model, dict) or model.get("schema_version", 0) < 2:
        fail("manifest.model missing or schema_version < 2 (old box-only world pack?)")
        model = model if isinstance(model, dict) else {}

    if len(tiles) != grid.get("cols", 0) * grid.get("rows", 0):
        fail(f"tile count {len(tiles)} != grid {grid}")

    total_buildings = 0
    total_tris = 0
    tile_max = budgets.get("tile_max_triangles", 150000)
    max_tex = budgets.get("tile_max_textures", 2)
    max_tile_tris = 0
    max_images = 0
    style_seen: dict[str, int] = {}
    roof_seen: dict[str, int] = {}
    hsrc_seen: dict[str, int] = {}
    nonrect = 0
    pitched = 0
    towers = 0
    height_min, height_max = 1e9, 0.0
    road_overlaps = 0
    road_overlap_examples: list[str] = []
    road_index = build_surface_road_index(manifest.get("roads", []))
    crossing_overlaps = 0
    crossing_overlap_examples: list[str] = []
    crossing_zones = wm.crossing_exclusion_zones(manifest.get("bridges", []), manifest.get("crossing_geometry"))
    river_rings = [
        ([(float(p[0]), float(p[1])) for p in rp],
         min(float(p[0]) for p in rp), max(float(p[0]) for p in rp),
         min(float(p[1]) for p in rp), max(float(p[1]) for p in rp))
        for rp in manifest.get("water", {}).get("river", {}).get("polygons", [])
    ]
    river_center_overlaps = 0
    river_examples: list[str] = []
    slenderness_violations = 0
    slenderness_examples: list[str] = []
    all_items: list[tuple[str, dict, list[tuple[float, float]], float]] = []

    water_seen: set[tuple] = set()
    dup_water = 0
    for is_river, poly in (
        [(True, rp) for rp in manifest.get("water", {}).get("river", {}).get("polygons", [])]
        + [(False, lk.get("polygon", [])) for lk in manifest.get("water", {}).get("lakes", [])]
    ):
        if not poly:
            continue
        xs = [float(p[0]) for p in poly]
        zs = [float(p[1]) for p in poly]
        key = (is_river, len(poly), round(min(xs), 1), round(min(zs), 1), round(max(xs), 1), round(max(zs), 1))
        if key in water_seen:
            dup_water += 1
        water_seen.add(key)

    for t in tiles:
        tid = t["id"]
        tile_doc = json.loads((WORLD / t["file"]).read_text(encoding="utf-8"))
        buildings = tile_doc.get("buildings", [])
        if len(buildings) != t.get("buildings"):
            fail(f"{tid}: manifest buildings {t.get('buildings')} != tile JSON {len(buildings)}")
        total_buildings += len(buildings)
        b = tile_doc.get("bounds") or {}
        if tile_doc.get("schema_version", 0) < 2:
            fail(f"{tid}: tile JSON schema_version < 2")
        cx0, cz0 = b.get("x0", 0), b.get("z0", 0)
        cx1, cz1 = b.get("x1", 0), b.get("z1", 0)
        for item in buildings:
            for key in ("id", "x", "z", "w", "d", "h", "yaw", "floors", "style", "roof", "foot"):
                if key not in item:
                    fail(f"{tid}: building missing field {key}")
                    break
            else:
                if item["h"] < 3.0 or item["h"] > 320.0:
                    fail(f"{tid}: building {item['id']} implausible height {item['h']}")
                if item["floors"] < 1:
                    fail(f"{tid}: building {item['id']} floors < 1")
                if item["style"] not in ALLOWED_STYLES:
                    fail(f"{tid}: building {item['id']} unknown style {item['style']}")
                if item["roof"] not in ALLOWED_ROOFS:
                    fail(f"{tid}: building {item['id']} unknown roof {item['roof']}")
                foot = item["foot"]
                if not isinstance(foot, list) or len(foot) < 3:
                    fail(f"{tid}: building {item['id']} footprint has <3 points")
                else:
                    if len(foot) > wm.MAX_FOOT_VERTS:
                        fail(f"{tid}: building {item['id']} footprint has {len(foot)} verts > {wm.MAX_FOOT_VERTS}")
                    if len(foot) > 4:
                        nonrect += 1
                    # polygon must have non-trivial area
                    s = 0.0
                    for i in range(len(foot)):
                        x0, z0 = foot[i]
                        x1, z1 = foot[(i + 1) % len(foot)]
                        s += x0 * z1 - x1 * z0
                    if abs(s) / 2 < 8.0:
                        fail(f"{tid}: building {item['id']} degenerate footprint area {abs(s) / 2:.2f}")
                    if footprint_overlaps_road(foot, road_index):
                        road_overlaps += 1
                        if len(road_overlap_examples) < 5:
                            road_overlap_examples.append(f"{tid}:{item['id']}@({item['x']},{item['z']})")
                    cid = footprint_overlaps_crossing(foot, crossing_zones)
                    if cid is not None:
                        crossing_overlaps += 1
                        if len(crossing_overlap_examples) < 5:
                            crossing_overlap_examples.append(f"{tid}:{item['id']}->{cid}@({item['x']},{item['z']})")
                    cx_i, cz_i = float(item["x"]), float(item["z"])
                    if any(x0 <= cx_i <= x1 and z0 <= cz_i <= z1 and wm.point_in_ring(cx_i, cz_i, rp)
                           for rp, x0, x1, z0, z1 in river_rings):
                        river_center_overlaps += 1
                        if len(river_examples) < 5:
                            river_examples.append(f"{tid}:{item['id']}@({item['x']},{item['z']})")
                    mn_dim = min(float(item["w"]), float(item["d"]))
                    if item.get("hsrc") not in ("height", "levels"):
                        # Allow 0.05 m rounding on serialized w/d before applying the slenderness cap.
                        mn_hi = mn_dim + 0.05
                        ratio = float(item["h"]) / max(mn_hi, 0.1)
                        bad_needle = (mn_dim < 7.0 and float(item["h"]) > round(max(10.0, mn_hi * 3.5), 1) + 0.05) or (
                            mn_dim >= 7.0 and ratio > wm.MAX_ESTIMATED_SLENDERNESS + 0.05
                        )
                        if bad_needle:
                            slenderness_violations += 1
                            if len(slenderness_examples) < 5:
                                slenderness_examples.append(f"{tid}:{item['id']}({item['w']}x{item['d']}xh={item['h']})")
                    ring_t = [(float(p[0]), float(p[1])) for p in foot]
                    all_items.append((tid, item, ring_t, abs(s) / 2.0))
                style_seen[item["style"]] = style_seen.get(item["style"], 0) + 1
                roof_seen[item["roof"]] = roof_seen.get(item["roof"], 0) + 1
                if item["roof"] in ("gable", "hip"):
                    pitched += 1
                if item.get("tower"):
                    towers += 1
                height_min = min(height_min, item["h"])
                height_max = max(height_max, item["h"])
                for key in ("x", "z", "w", "d", "h"):
                    if not math.isfinite(item[key]):
                        fail(f"{tid}: building {item['id']} non-finite {key}")

        glb_rel = t.get("glb")
        if not buildings:
            continue
        if not glb_rel:
            fail(f"{tid}: non-empty tile has no GLB")
            continue
        try:
            doc, bin_data = parse_glb(WORLD / glb_rel)
        except Exception as exc:  # noqa: BLE001
            fail(f"{tid}: unreadable GLB: {exc}")
            continue
        images = doc.get("images", [])
        buffer_views = doc.get("bufferViews", [])
        max_images = max(max_images, len(images))
        if len(images) > min(max_tex, GATES["max_images_per_tile"]):
            fail(f"{tid}: {len(images)} textures exceeds tile budget {max_tex}")
        for idx_img, img in enumerate(images):
            bv_idx = img.get("bufferView")
            if bv_idx is None or not (0 <= bv_idx < len(buffer_views)):
                fail(f"{tid}: image[{idx_img}] missing embedded bufferView")
                continue
            bv = buffer_views[bv_idx]
            start = bv.get("byteOffset", 0)
            blob = bin_data[start:start + bv["byteLength"]]
            if len(blob) < 24 or blob[:8] != b"\x89PNG\r\n\x1a\n":
                fail(f"{tid}: image[{idx_img}] is not an embedded PNG")
                continue
            img_w, img_h = struct.unpack_from(">II", blob, 16)
            if img_w > GATES["max_texture_dim"] or img_h > GATES["max_texture_dim"]:
                fail(f"{tid}: image[{idx_img}] {img_w}x{img_h} exceeds max_texture_dim {GATES['max_texture_dim']}")
        prims = doc.get("meshes", [{}])[0].get("primitives", [])
        if len(prims) < GATES["min_glb_primitives"]:
            fail(f"{tid}: GLB has {len(prims)} primitives, need walls + roof/detail")
        acc = doc.get("accessors", [])
        glb_tris = 0
        for prim in prims:
            attrs = prim.get("attributes", {})
            for name in ("POSITION", "NORMAL", "COLOR_0"):
                if name not in attrs:
                    fail(f"{tid}: primitive missing attribute {name}")
            if "NORMAL" in attrs:
                n_acc = acc[attrs["NORMAL"]]
                if n_acc.get("componentType") != 5120 or not n_acc.get("normalized"):
                    fail(f"{tid}: NORMAL must be normalized BYTE (componentType 5120), got {n_acc.get('componentType')}")
            if "COLOR_0" in attrs:
                c_acc = acc[attrs["COLOR_0"]]
                if c_acc.get("componentType") != 5121 or not c_acc.get("normalized"):
                    fail(f"{tid}: COLOR_0 must be normalized UBYTE (componentType 5121), got {c_acc.get('componentType')}")
            if "TEXCOORD_0" not in attrs and prim.get("material") == 0:
                fail(f"{tid}: wall primitive missing TEXCOORD_0")
            idx = prim.get("indices")
            if idx is None:
                fail(f"{tid}: primitive missing indices")
                continue
            glb_tris += acc[idx]["count"] // 3
            pos_acc = acc[attrs["POSITION"]]
            if not pos_acc.get("min") or not pos_acc.get("max"):
                fail(f"{tid}: POSITION accessor missing bounds")
            else:
                mn, mx = pos_acc["min"], pos_acc["max"]
                if not all(math.isfinite(v) for v in mn + mx):
                    fail(f"{tid}: non-finite POSITION bounds")
                # Large footprints (station halls, malls) may straddle a tile
                # edge because they are assigned by OBB centre; allow half the
                # largest footprint plus eaves, while still catching frame bugs.
                pad = max(60.0, max((max(bb["w"], bb["d"]) for bb in buildings), default=0.0) / 2 + 25.0)
                if mn[0] < cx0 - pad or mx[0] > cx1 + pad or mn[2] < cz0 - pad or mx[2] > cz1 + pad:
                    fail(f"{tid}: geometry bounds outside tile by >{pad:.0f} m: {mn} .. {mx} vs {b}")
                if mn[1] < -1.0 or mx[1] > 340.0:
                    fail(f"{tid}: vertical bounds implausible: {mn[1]} .. {mx[1]}")
        if t.get("triangles") != glb_tris:
            fail(f"{tid}: manifest triangles {t.get('triangles')} != decoded GLB {glb_tris}")
        if glb_tris > tile_max:
            fail(f"{tid}: {glb_tris} triangles exceeds per-tile budget {tile_max}")
        max_tile_tris = max(max_tile_tris, glb_tris)
        total_tris += glb_tris

    # --- population-level gates ---
    g = GATES
    coverage = compute_coverage(WORLD, manifest)
    if not (g["min_buildings"] <= total_buildings <= g["max_buildings"]):
        fail(f"building count {total_buildings} outside {g['min_buildings']}..{g['max_buildings']}")
    if total_buildings == 0:
        print("verify-world: no buildings", file=sys.stderr)
        return 1
    model = model or {}
    fp = model.get("footprint_polygons", 0)
    fallback = model.get("obb_fallbacks", 0)
    fp_ratio = fp / total_buildings
    fallback_ratio = fallback / total_buildings
    if fp_ratio < g["min_footprint_ratio"]:
        fail(f"footprint polygon ratio {fp_ratio:.3f} < {g['min_footprint_ratio']} (buildings collapsed?)")
    if fallback_ratio > g["max_obb_fallback_ratio"]:
        fail(f"OBB fallback ratio {fallback_ratio:.3f} > {g['max_obb_fallback_ratio']}")
    nonrect_ratio = nonrect / total_buildings
    if nonrect_ratio < g["min_nonrect_ratio"]:
        fail(f"non-rectangular footprint ratio {nonrect_ratio:.3f} < {g['min_nonrect_ratio']}")
    pitched_ratio = pitched / total_buildings
    if pitched_ratio < g["min_pitched_roof_ratio"]:
        fail(f"pitched-roof ratio {pitched_ratio:.3f} < {g['min_pitched_roof_ratio']}")
    tower_ratio = towers / total_buildings
    if not (g["min_tower_ratio"] <= tower_ratio <= g["max_tower_ratio"]):
        fail(f"tower ratio {tower_ratio:.3f} outside {g['min_tower_ratio']}..{g['max_tower_ratio']}")
    if len(style_seen) < g["min_styles_used"]:
        fail(f"facade styles in use {len(style_seen)} < {g['min_styles_used']}: {sorted(style_seen)}")
    if len(roof_seen) < g["min_roof_kinds_used"]:
        fail(f"roof kinds in use {len(roof_seen)} < {g['min_roof_kinds_used']}: {sorted(roof_seen)}")
    real_h = model.get("height_sources", {}).get("height", 0) + model.get("height_sources", {}).get("levels", 0)
    if real_h < g["min_real_height_count"]:
        fail(f"real OSM heights+levels used {real_h} < {g['min_real_height_count']}")
    cov_height = coverage["height"]
    if coverage["buildings"] != total_buildings:
        fail(f"data coverage buildings {coverage['buildings']} != tile total {total_buildings}")
    osm_raw_count = int(stats.get("osm_buildings", total_buildings)) or total_buildings
    osm_height_ratio = real_h / osm_raw_count
    if osm_height_ratio < g["min_osm_height_ratio_of_osm"]:
        fail(f"OSM height/levels ratio vs raw OSM {osm_height_ratio:.3f} < {g['min_osm_height_ratio_of_osm']}")
    gba_h = int(cov_height.get("gba_heights", 0))
    if gba_h < g["min_gba_height_count"]:
        fail(f"GBA LoD1 height count {gba_h} < {g['min_gba_height_count']}")
    data_backed_ratio = float(cov_height.get("data_backed_ratio", 0.0))
    if data_backed_ratio < g["min_data_backed_height_ratio"]:
        fail(f"data-backed height ratio {data_backed_ratio:.3f} < {g['min_data_backed_height_ratio']}")
    if coverage["building_density_per_km2"] < g["min_building_density_per_km2"]:
        fail(f"building density {coverage['building_density_per_km2']}/km2 < {g['min_building_density_per_km2']}")
    if coverage["footprint_area_m2"] < g["min_footprint_area_m2"]:
        fail(f"real footprint area {coverage['footprint_area_m2']:.0f} m2 < {g['min_footprint_area_m2']}")
    if coverage["footprint_coverage_ratio"] < g["min_footprint_coverage_ratio"]:
        fail(f"footprint coverage {coverage['footprint_coverage_ratio']:.3f} < {g['min_footprint_coverage_ratio']}")
    cov_tiles = coverage["tiles"]
    if cov_tiles["with_buildings"] < g["min_tiles_with_buildings"]:
        fail(f"tiles with buildings {cov_tiles['with_buildings']} < {g['min_tiles_with_buildings']}")
    if cov_tiles["empty"] > g["max_empty_building_tiles"]:
        fail(f"empty building tiles {cov_tiles['empty']} > {g['max_empty_building_tiles']}")
    if cov_tiles["le_10"] > g["max_tiles_le_10_buildings"]:
        fail(f"tiles with <=10 buildings {cov_tiles['le_10']} > {g['max_tiles_le_10_buildings']}")
    cov_func = coverage["functional"]
    fb = cov_func["buildings"]
    if cov_func["total_functional_tagged"] < g["min_functional_buildings"]:
        fail(f"functional buildings {cov_func['total_functional_tagged']} < {g['min_functional_buildings']}")
    if fb["school"] < g["min_school_buildings"]:
        fail(f"school buildings {fb['school']} < {g['min_school_buildings']}")
    if fb["hospital"] < g["min_hospital_buildings"]:
        fail(f"hospital buildings {fb['hospital']} < {g['min_hospital_buildings']}")
    if fb["station"] < g["min_station_buildings"]:
        fail(f"station buildings {fb['station']} < {g['min_station_buildings']}")
    if fb["sports"] < g["min_sports_buildings"]:
        fail(f"sports buildings {fb['sports']} < {g['min_sports_buildings']}")
    if fb["civic"] < g["min_civic_buildings"]:
        fail(f"civic buildings {fb['civic']} < {g['min_civic_buildings']}")
    if cov_func["mall_tagged"] < g["min_mall_tagged_buildings"]:
        fail(f"mall-tagged buildings {cov_func['mall_tagged']} < {g['min_mall_tagged_buildings']}")
    tpb = total_tris / total_buildings
    if tpb < g["min_triangles_per_building"]:
        fail(f"triangles per building {tpb:.1f} < {g['min_triangles_per_building']} (details missing?)")
    if abs(model.get("max_tile_triangles", -1) - max_tile_tris) > 0:
        fail(f"manifest model.max_tile_triangles {model.get('max_tile_triangles')} != decoded {max_tile_tris}")
    if abs(model.get("total_triangles", -1) - total_tris) > 0:
        fail(f"manifest model.total_triangles {model.get('total_triangles')} != decoded {total_tris}")
    if abs(stats.get("buildings", -1) - total_buildings) > 0:
        fail(f"manifest stats.buildings {stats.get('buildings')} != tile total {total_buildings}")
    if not (stats.get("glb_tiles", 0) > 0):
        fail("no GLB tiles in manifest stats")
    # Check coarse parent outlines enclosing >=2 smaller buildings (non-podium+tower).
    coarse_cell = 80.0
    coarse_grid: dict[tuple[int, int], list[int]] = {}
    coarse_boxes = [
        (min(x for x, _ in r), max(x for x, _ in r), min(z for _, z in r), max(z for _, z in r))
        for _, _, r, _ in all_items
    ]
    for idx, (x0, x1, z0, z1) in enumerate(coarse_boxes):
        for gx in range(int(x0 // coarse_cell), int(x1 // coarse_cell) + 1):
            for gz in range(int(z0 // coarse_cell), int(z1 // coarse_cell) + 1):
                coarse_grid.setdefault((gx, gz), []).append(idx)
    coarse_overlaps = 0
    coarse_examples: list[str] = []
    for i, (tid, parent, pf, pa) in enumerate(all_items):
        if pa < 200.0:
            continue
        x0, x1, z0, z1 = coarse_boxes[i]
        nearby: set[int] = set()
        for gx in range(int(x0 // coarse_cell), int(x1 // coarse_cell) + 1):
            for gz in range(int(z0 // coarse_cell), int(z1 // coarse_cell) + 1):
                nearby.update(coarse_grid.get((gx, gz), ()))
        sim_children = 0
        taller_children = 0
        for j in nearby:
            if j == i:
                continue
            _, child, _, ca = all_items[j]
            if ca >= pa * 0.75:
                continue
            if wm.point_in_ring(float(child["x"]), float(child["z"]), pf):
                ph, ch = float(parent["h"]), float(child["h"])
                if ph <= 32.0 and ch >= max(ph * 1.6, ph + 10.0):
                    taller_children += 1
                else:
                    sim_children += 1
        if sim_children >= 2 and taller_children == 0:
            coarse_overlaps += 1
            if len(coarse_examples) < 5:
                coarse_examples.append(f"{tid}:{parent['id']}({sim_children}ch)")

    if road_overlaps > g["max_road_overlaps"]:
        fail(f"buildings overlapping surface roads {road_overlaps} > {g['max_road_overlaps']}: {road_overlap_examples}")
    if crossing_overlaps > g["max_crossing_overlaps"]:
        fail(f"buildings overlapping bridge decks/tunnel portals {crossing_overlaps} > {g['max_crossing_overlaps']}: {crossing_overlap_examples}")
    if river_center_overlaps > g["max_river_center_overlaps"]:
        fail(f"buildings centered in Ganjiang river {river_center_overlaps} > {g['max_river_center_overlaps']}: {river_examples}")
    if dup_water > g["max_duplicate_water_polygons"]:
        fail(f"duplicate water polygons {dup_water} > {g['max_duplicate_water_polygons']}")
    if slenderness_violations > g["max_slenderness_violations"]:
        fail(f"estimated slender/needle buildings {slenderness_violations} > {g['max_slenderness_violations']}: {slenderness_examples}")
    if coarse_overlaps > g["max_coarse_parent_overlaps"]:
        fail(f"coarse parent building overlaps {coarse_overlaps} > {g['max_coarse_parent_overlaps']}: {coarse_examples}")

    if errors:
        for e in errors[:40]:
            print("FAIL", e, file=sys.stderr)
        print(f"verify-world failed: {len(errors)} issue(s)", file=sys.stderr)
        return 1
    print(
        "world model ok: "
        f"buildings={total_buildings} footprints={fp_ratio:.1%} nonrect={nonrect_ratio:.1%} "
        f"pitched={pitched_ratio:.1%} towers={tower_ratio:.1%} styles={len(style_seen)} roofs={len(roof_seen)} "
        f"real_height_tags={real_h} tris/bldg={tpb:.1f} max_tile_tris={max_tile_tris}/{tile_max} "
        f"glb_tiles={stats.get('glb_tiles')} max_textures={max_images} height={height_min}..{height_max}m "
        f"osm_real_ratio={osm_height_ratio:.1%} gba_heights={gba_h} data_backed={data_backed_ratio:.1%} "
        f"density={coverage['building_density_per_km2']}/km2 "
        f"footprint_coverage={coverage['footprint_coverage_ratio']:.1%} empty_tiles={cov_tiles['empty']} "
        f"tiles_le_10={cov_tiles['le_10']} "
        f"func={cov_func['total_functional_tagged']}({cov_func['functional_ratio']:.1%},"
        f"school={fb['school']},hospital={fb['hospital']},station={fb['station']},"
        f"sports={fb['sports']},civic={fb['civic']},mall={cov_func['mall_tagged']}) "
        f"runtime_infill=excluded "
        f"road_overlaps={road_overlaps} crossing_overlaps={crossing_overlaps} "
        f"river_overlaps={river_center_overlaps} dup_water={dup_water} "
        f"slender={slenderness_violations} coarse_parents={coarse_overlaps}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
