"""Unit tests for pipeline/data_coverage.py."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from data_coverage import compute_coverage, footprint_area_m2  # noqa: E402


def _rect_foot(x: float, z: float, w: float, d: float) -> list[list[float]]:
    return [[x, z], [x + w, z], [x + w, z + d], [x, z + d]]


class TestDataCoverage(unittest.TestCase):
    def test_footprint_area_m2(self) -> None:
        self.assertAlmostEqual(footprint_area_m2(_rect_foot(0, 0, 10, 20)), 200.0)
        self.assertEqual(footprint_area_m2([[0, 0], [10, 0]]), 0.0)

    def test_compute_coverage_functional_and_dynamic_landuse(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            world = Path(tmp)
            (world / "tiles").mkdir()
            tile_rows = [
                {"id": 1, "h": 18.0, "style": "residential", "roof": "parapet", "hsrc": "height", "foot": _rect_foot(0, 0, 10, 10)},
                {"id": 2, "h": 15.0, "style": "public", "roof": "gable", "hsrc": "levels", "foot": _rect_foot(20, 0, 10, 20)},
                {"id": 3, "h": 24.0, "style": "glass", "roof": "parapet", "pal": "mall", "foot": _rect_foot(40, 0, 20, 20)},
                {"id": 4, "h": 12.0, "style": "glass", "roof": "parapet", "palette": "mall", "foot": _rect_foot(70, 0, 10, 10)},
                {"id": 5, "h": 16.0, "style": "public", "roof": "hip", "func": "mall", "tower": True, "foot": _rect_foot(90, 0, 10, 10)},
            ]
            (world / "tiles" / "t_0_0.json").write_text(
                json.dumps({"id": "t_0_0", "buildings": tile_rows}),
                encoding="utf-8",
            )
            (world / "tiles" / "t_1_0.json").write_text(
                json.dumps({"id": "t_1_0", "buildings": []}),
                encoding="utf-8",
            )
            manifest = {
                "world_span_x_m": 2000,
                "world_span_z_m": 1000,
                "tiles": [
                    {"id": "t_0_0", "file": "tiles/t_0_0.json"},
                    {"id": "t_1_0", "file": "tiles/t_1_0.json"},
                ],
                "model": {
                    "footprint_polygons": 5,
                    "obb_fallbacks": 0,
                    "height_sources": {"height": 1, "levels": 1, "estimate": 3, "override": 0},
                    "kinds": {
                        "residential": 1,
                        "apartments": 1,
                        "yes": 1,
                        "school": 2,
                        "university": 1,
                        "kindergarten": 1,
                        "dormitory": 1,
                        "hospital": 2,
                        "commercial": 3,
                        "retail": 1,
                        "train_station": 1,
                        "transportation": 1,
                        "grandstand": 1,
                        "sports": 1,
                        "civic": 1,
                        "government": 1,
                        "public": 1,
                        "hotel": 2,
                        "office": 3,
                        "industrial": 1,
                        "warehouse": 1,
                        "shed": 2,
                        "heritage": 1,
                        "church": 1,
                        "pavilion": 1,
                    },
                },
            }
            (world / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            # Include both legacy kinds and future functional kinds dynamically.
            landuse = {
                "schema_version": 1,
                "kinds": ["residential", "park", "school", "hospital", "mall", "station", "stadium"],
                "areas": [
                    [0, [0, 0, 10, 0, 10, 10]],
                    [2, [0, 0, 10, 0, 10, 10]],
                    [2, [0, 0, 10, 0, 10, 10]],
                    [3, [0, 0, 10, 0, 10, 10]],
                    [4, [0, 0, 10, 0, 10, 10]],
                    [6, [0, 0, 10, 0, 10, 10]],
                ],
            }
            (world / "landuse.json").write_text(json.dumps(landuse), encoding="utf-8")

            cov = compute_coverage(world)
            self.assertFalse(cov["provenance"]["runtime_infill_included"])
            self.assertEqual(cov["buildings"], 5)
            self.assertEqual(cov["tiles"]["with_buildings"], 1)
            self.assertEqual(cov["tiles"]["empty"], 1)

            func = cov["functional"]
            fb = func["buildings"]
            self.assertEqual(fb["school"], 5)
            self.assertEqual(fb["hospital"], 2)
            self.assertEqual(fb["commercial_mall"], 4)
            self.assertEqual(fb["station"], 2)
            self.assertEqual(fb["sports"], 2)
            self.assertEqual(fb["civic"], 3)
            self.assertEqual(fb["hotel"], 2)
            self.assertEqual(fb["office"], 3)
            self.assertEqual(fb["industrial"], 4)
            self.assertEqual(fb["heritage"], 3)
            self.assertEqual(func["mall_tagged"], 3)
            # Excludes residential, apartments, yes.
            self.assertEqual(func["total_functional_tagged"], 30)

            lu = func["landuse"]
            self.assertTrue(lu["present"])
            self.assertEqual(lu["areas_total"], 6)
            self.assertEqual(lu["areas_by_kind"]["school"], 2)
            self.assertEqual(lu["areas_by_kind"]["hospital"], 1)
            self.assertEqual(lu["areas_by_kind"]["mall"], 1)
            self.assertEqual(lu["areas_by_kind"]["station"], 0)
            self.assertEqual(lu["areas_by_kind"]["stadium"], 1)

    def test_compute_coverage_tile_kind_fallback_without_landuse(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            world = Path(tmp)
            (world / "tiles").mkdir()
            tile_rows = [
                {"id": 1, "h": 12.0, "style": "residential", "roof": "parapet", "kind": "residential", "foot": _rect_foot(0, 0, 10, 10)},
                {"id": 2, "h": 18.0, "style": "public", "roof": "parapet", "kind": "hospital", "foot": _rect_foot(20, 0, 10, 10)},
                {"id": 3, "h": 20.0, "style": "public", "roof": "parapet", "kind": "school", "foot": _rect_foot(40, 0, 10, 10)},
                {"id": 4, "h": 15.0, "style": "glass", "roof": "parapet", "kind": "retail", "pal": "mall", "foot": _rect_foot(60, 0, 10, 10)},
            ]
            (world / "tiles" / "t_0_0.json").write_text(
                json.dumps({"id": "t_0_0", "buildings": tile_rows}),
                encoding="utf-8",
            )
            manifest = {
                "world_span_m": 1000,
                "tiles": [{"id": "t_0_0", "file": "tiles/t_0_0.json"}],
                "model": {"footprint_polygons": 4, "obb_fallbacks": 0},
            }
            (world / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

            cov = compute_coverage(world)
            func = cov["functional"]
            self.assertEqual(func["buildings"]["hospital"], 1)
            self.assertEqual(func["buildings"]["school"], 1)
            self.assertEqual(func["buildings"]["commercial_mall"], 1)
            self.assertEqual(func["mall_tagged"], 1)
            self.assertEqual(func["total_functional_tagged"], 3)
            self.assertAlmostEqual(func["functional_ratio"], 0.75)
            self.assertFalse(func["landuse"]["present"])
            self.assertEqual(func["landuse"]["areas_total"], 0)


if __name__ == "__main__":
    unittest.main()
