"""Real-data coverage metrics for the built city pack.

These metrics describe the *real* building inventory kept from OpenStreetMap
and modelled into ``world-build/tiles``. Runtime procedural infill created by
``web/src/game/infill.ts:generateInfillBuildings`` is deliberately excluded
from every count below and reported separately as a provenance note.
"""
from __future__ import annotations

import json
import statistics
from pathlib import Path
from typing import Any

# Mirrors the default ``maxBuildings = 2200`` in
# ``web/src/game/infill.ts:generateInfillBuildings``. It is a cap, not a count.
RUNTIME_INFILL_DEFAULT_MAX = 2200

# Functional urban building groups (excludes residential / apartments / yes).
FUNCTIONAL_KIND_GROUPS: dict[str, tuple[str, ...]] = {
    "school": ("school", "university", "kindergarten", "dormitory"),
    "hospital": ("hospital",),
    "commercial_mall": ("commercial", "retail"),
    "station": ("train_station", "transportation"),
    "sports": ("grandstand", "sports"),
    "civic": ("civic", "government", "public"),
    "hotel": ("hotel",),
    "office": ("office",),
    "industrial": ("industrial", "warehouse", "shed"),
    "heritage": ("heritage", "church", "pavilion"),
}


def footprint_area_m2(foot: list[list[float]] | list[tuple[float, float]]) -> float:
    """Shoelace area in square metres for a world-space (x, z) ring."""
    n = len(foot)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        x0, z0 = foot[i]
        x1, z1 = foot[(i + 1) % n]
        total += float(x0) * float(z1) - float(x1) * float(z0)
    return abs(total) / 2.0


def _summarize_landuse(world_dir: Path) -> dict[str, Any]:
    """Dynamically summarize landuse.json kinds and area counts if present."""
    lu_path = world_dir / "landuse.json"
    if not lu_path.exists():
        return {"present": False, "kinds": [], "areas_total": 0, "areas_by_kind": {}}
    doc = json.loads(lu_path.read_text(encoding="utf-8"))
    kinds: list[str] = [str(k) for k in (doc.get("kinds") or [])]
    areas = doc.get("areas") or []
    counts: dict[str, int] = {k: 0 for k in kinds}
    for area in areas:
        kind_name: str | None = None
        if isinstance(area, (list, tuple)) and len(area) >= 1:
            head = area[0]
            if isinstance(head, int) and 0 <= head < len(kinds):
                kind_name = kinds[head]
            elif isinstance(head, str):
                kind_name = head
        elif isinstance(area, dict):
            raw_k = area.get("kind") if "kind" in area else area.get("k")
            if isinstance(raw_k, int) and 0 <= raw_k < len(kinds):
                kind_name = kinds[raw_k]
            elif raw_k is not None:
                kind_name = str(raw_k)
        if kind_name is not None:
            counts[kind_name] = counts.get(kind_name, 0) + 1
            if kind_name not in kinds:
                kinds.append(kind_name)
    return {
        "present": True,
        "kinds": kinds,
        "areas_total": len(areas),
        "areas_by_kind": counts,
    }


def compute_coverage(world_dir: str | Path, manifest: dict[str, Any] | None = None) -> dict[str, Any]:
    """Compute real-inventory coverage from the tile JSON and manifest model counts."""
    world_dir = Path(world_dir)
    if manifest is None:
        manifest = json.loads((world_dir / "manifest.json").read_text(encoding="utf-8"))

    tiles = manifest.get("tiles") or []
    model = manifest.get("model") or {}
    span_x = float(manifest.get("world_span_x_m") or manifest.get("world_span_m") or 0.0)
    span_z = float(manifest.get("world_span_z_m") or manifest.get("world_span_m") or 0.0)
    area_km2 = span_x * span_z / 1_000_000.0 if span_x > 0 and span_z > 0 else 0.0

    tile_counts: list[dict[str, Any]] = []
    buildings = 0
    footprint_area = 0.0
    heights: list[float] = []
    styles: dict[str, int] = {}
    roofs: dict[str, int] = {}
    tile_kinds: dict[str, int] = {}
    mall_tagged = 0
    pitched = 0
    towers = 0
    real_height = 0
    gba_height = 0
    estimated_height = 0
    override_height = 0

    for tile in tiles:
        doc = json.loads((world_dir / tile["file"]).read_text(encoding="utf-8"))
        rows = doc.get("buildings") or []
        tile_counts.append({"id": tile["id"], "buildings": len(rows)})
        buildings += len(rows)
        for row in rows:
            foot = row.get("foot") or []
            if len(foot) >= 3:
                footprint_area += footprint_area_m2(foot)
            heights.append(float(row.get("h", 0.0)))
            style = str(row.get("style", "unknown"))
            roof = str(row.get("roof", "unknown"))
            styles[style] = styles.get(style, 0) + 1
            roofs[roof] = roofs.get(roof, 0) + 1
            kind = row.get("kind")
            if kind is not None and str(kind):
                k_str = str(kind)
                tile_kinds[k_str] = tile_kinds.get(k_str, 0) + 1
            if (
                row.get("palette") == "mall"
                or row.get("pal") == "mall"
                or row.get("func") == "mall"
            ):
                mall_tagged += 1
            if roof in ("gable", "hip"):
                pitched += 1
            if row.get("tower"):
                towers += 1
            source = row.get("hsrc")
            if source in ("height", "levels"):
                real_height += 1
            elif source == "gba":
                gba_height += 1
            elif source == "override":
                override_height += 1
            else:
                estimated_height += 1

    # The model bucket is authoritative and also carries "override" (manual) heights.
    height_sources = model.get("height_sources") or {}
    if height_sources:
        real_height = int(height_sources.get("height", 0)) + int(height_sources.get("levels", 0))
        gba_height = int(height_sources.get("gba", 0))
        override_height = int(height_sources.get("override", 0))
        estimated_height = int(height_sources.get("estimate", 0))

    model_kinds = model.get("kinds") or {}
    raw_kinds = {str(k): int(v) for k, v in (model_kinds or tile_kinds).items()}
    functional_buildings: dict[str, int] = {
        group: sum(raw_kinds.get(k, 0) for k in keys)
        for group, keys in FUNCTIONAL_KIND_GROUPS.items()
    }
    total_functional_tagged = sum(functional_buildings.values())
    landuse_summary = _summarize_landuse(world_dir)

    counts = sorted(item["buildings"] for item in tile_counts)
    max_tile = max(tile_counts, key=lambda item: item["buildings"], default={"id": None, "buildings": 0})
    fp_real = int(model.get("footprint_polygons", 0))
    obb_fallback = int(model.get("obb_fallbacks", 0))
    total_with_override = real_height + gba_height + estimated_height + override_height or buildings
    data_backed_heights = real_height + gba_height + override_height
    merge_stats = (manifest.get("stats") or {}).get("merge") or {}

    return {
        "schema_version": 2,
        "provenance": {
            "buildings_included": (
                "OpenStreetMap + GlobalBuildingAtlas LoD1 footprints kept by pipeline/world_model.py"
                if merge_stats.get("gba_loaded")
                else "OpenStreetMap footprints kept by pipeline/world_model.py"
            ),
            "gba_extra_candidates_added": int(merge_stats.get("gba_extra_buildings_added", 0)),
            "gba_license": "CC BY-NC 4.0 (heights/LoD1/ours2 footprints); ODbL-1.0 (OSM polygons)" if merge_stats.get("gba_loaded") else None,
            "real_footprint_polygons": fp_real,
            "obb_fallback_footprints": obb_fallback,
            "runtime_infill_included": False,
            "runtime_infill_generator": "web/src/game/infill.ts:generateInfillBuildings",
            "runtime_infill_default_max_buildings": RUNTIME_INFILL_DEFAULT_MAX,
            "note": "Runtime procedural infill is not real building data and is excluded from all counts in this block.",
        },
        "area_km2": round(area_km2, 2),
        "buildings": buildings,
        "real_footprint_polygons": fp_real,
        "obb_fallback_footprints": obb_fallback,
        "footprint_polygon_ratio": round(fp_real / buildings, 4) if buildings else 0.0,
        "building_density_per_km2": round(buildings / area_km2, 1) if area_km2 else 0.0,
        "footprint_area_m2": round(footprint_area, 1),
        "footprint_coverage_ratio": round(footprint_area / (area_km2 * 1e6), 4) if area_km2 else 0.0,
        "mean_footprint_m2": round(footprint_area / buildings, 1) if buildings else 0.0,
        "height": {
            "real_tags": real_height,
            "real_ratio": round(real_height / total_with_override, 4) if total_with_override else 0.0,
            "gba_heights": gba_height,
            "gba_ratio": round(gba_height / total_with_override, 4) if total_with_override else 0.0,
            "data_backed": data_backed_heights,
            "data_backed_ratio": round(data_backed_heights / total_with_override, 4) if total_with_override else 0.0,
            "estimated": estimated_height,
            "estimated_ratio": round(estimated_height / total_with_override, 4) if total_with_override else 0.0,
            "manual_overrides": override_height,
            "sources": height_sources,
            "min_m": round(min(heights), 1) if heights else 0.0,
            "max_m": round(max(heights), 1) if heights else 0.0,
        },
        "tiles": {
            "total": len(tiles),
            "with_buildings": sum(1 for item in tile_counts if item["buildings"] > 0),
            "empty": sum(1 for item in tile_counts if item["buildings"] == 0),
            "le_5": sum(1 for item in tile_counts if item["buildings"] <= 5),
            "le_10": sum(1 for item in tile_counts if item["buildings"] <= 10),
            "le_50": sum(1 for item in tile_counts if item["buildings"] <= 50),
            "median_buildings": statistics.median(counts) if counts else 0,
            "max_buildings": max_tile["buildings"],
            "max_tile": max_tile["id"],
        },
        "styles": dict(sorted(styles.items(), key=lambda kv: -kv[1])),
        "roofs": dict(sorted(roofs.items(), key=lambda kv: -kv[1])),
        "pitched_roof_ratio": round(pitched / buildings, 4) if buildings else 0.0,
        "tower_ratio": round(towers / buildings, 4) if buildings else 0.0,
        "functional": {
            "buildings": functional_buildings,
            "mall_tagged": mall_tagged,
            "total_functional_tagged": total_functional_tagged,
            "functional_ratio": round(total_functional_tagged / buildings, 4) if buildings else 0.0,
            "raw_kinds": dict(sorted(raw_kinds.items(), key=lambda kv: -kv[1])),
            "landuse": landuse_summary,
        },
    }
