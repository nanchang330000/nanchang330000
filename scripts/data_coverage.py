#!/usr/bin/env python3
"""Print the real city-inventory coverage of a built world pack.

Runtime procedural infill is excluded; see pipeline/data_coverage.py.

Run:
  python3 scripts/data_coverage.py [world-build] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))
from data_coverage import compute_coverage  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("world_dir", nargs="?", default=str(ROOT / "world-build"))
    parser.add_argument("--json", dest="json_out", default="")
    args = parser.parse_args()

    cov = compute_coverage(args.world_dir)
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(cov, ensure_ascii=False, indent=1), encoding="utf-8")

    height = cov["height"]
    tiles = cov["tiles"]
    print(
        "data coverage: "
        f"area={cov['area_km2']}km2 buildings={cov['buildings']} "
        f"density={cov['building_density_per_km2']}/km2 "
        f"footprint_area={cov['footprint_area_m2'] / 1e6:.2f}km2 "
        f"coverage={cov['footprint_coverage_ratio']:.1%} "
        f"mean_footprint={cov['mean_footprint_m2']}m2"
    )
    print(
        "height: "
        f"osm_real={height['real_tags']} ({height['real_ratio']:.1%}) "
        f"gba={height['gba_heights']} ({height['gba_ratio']:.1%}) "
        f"data_backed={height['data_backed']} ({height['data_backed_ratio']:.1%}) "
        f"estimated={height['estimated']} ({height['estimated_ratio']:.1%}) "
        f"override={height['manual_overrides']} range={height['min_m']}..{height['max_m']}m"
    )
    print(
        "tiles: "
        f"{tiles['with_buildings']}/{tiles['total']} with buildings, empty={tiles['empty']}, "
        f"<=5={tiles['le_5']}, <=10={tiles['le_10']}, <=50={tiles['le_50']}, "
        f"median={tiles['median_buildings']}, max={tiles['max_buildings']} ({tiles['max_tile']})"
    )
    print(
        "sources: "
        f"styles={len(cov['styles'])} roofs={len(cov['roofs'])} "
        f"pitched={cov['pitched_roof_ratio']:.1%} towers={cov['tower_ratio']:.1%}; "
        f"runtime infill excluded (default cap={cov['provenance']['runtime_infill_default_max_buildings']})"
    )
    func = cov["functional"]
    fb = func["buildings"]
    lu = func["landuse"]
    lu_note = f" landuse_areas={lu['areas_total']} ({len(lu['kinds'])} kinds)" if lu.get("present") else ""
    print(
        "functional: "
        f"total={func['total_functional_tagged']} ({func['functional_ratio']:.1%}) "
        f"school={fb['school']} hospital={fb['hospital']} "
        f"commercial_mall={fb['commercial_mall']} (mall_tagged={func['mall_tagged']}) "
        f"station={fb['station']} sports={fb['sports']} civic={fb['civic']} "
        f"hotel={fb['hotel']} office={fb['office']} "
        f"industrial={fb['industrial']} heritage={fb['heritage']}"
        f"{lu_note}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
