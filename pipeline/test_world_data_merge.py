#!/usr/bin/env python3
"""Unit tests for supplementary city data merging and midground typing."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))

import world_data_merge as wdm  # noqa: E402
import world_model as wm  # noqa: E402


def _to_world(lon: float, lat: float) -> tuple[float, float]:
    return (lon - 115.8350) * 97549.0, (28.7059 - lat) * 111194.9


class WorldDataMergeTests(unittest.TestCase):
    def test_height_priority_osm_beats_gba_beats_estimate(self):
        h, _, src = wm.estimate_height({"id": 1, "height": 50.0, "gba_height": 22.0}, "commercial", 400, 4000, 3000)
        self.assertEqual((h, src), (50.0, "height"))

        h, _, src = wm.estimate_height({"id": 2, "levels": 10, "gba_height": 22.0}, "residential", 400, 4000, 3000)
        self.assertEqual((h, src), (30.0, "levels"))

        h, floors, src = wm.estimate_height({"id": 3, "gba_height": 24.5}, "residential", 400, 4000, 3000, min_dim=14.0)
        self.assertEqual((h, src), (24.5, "gba"))
        self.assertGreaterEqual(floors, 1)

        h, _, src = wm.estimate_height({"id": 4}, "residential", 400, 4000, 3000)
        self.assertEqual(src, "estimate")
        self.assertGreater(h, 3.0)

    def test_func_hint_refines_bare_yes_building_and_palette(self):
        ring = wm.footprint_ring([(0, 0), (30, 0), (30, 16), (0, 16)])
        area = wm.polygon_area(ring)
        hosp = wm.model_building({"id": 10, "type": "yes", "func": "hospital"}, ring, area, 4000, 3000, 30, 16, 0.0)
        self.assertEqual(hosp.kind, "hospital")
        self.assertEqual(hosp.palette, "hospital")

        sports = wm.model_building({"id": 11, "type": "yes", "func": "sports"}, ring, area, 4000, 3000, 30, 16, 0.0)
        self.assertEqual(sports.kind, "grandstand")
        self.assertEqual(sports.palette, "sports")

        mall = wm.model_building({"id": 12, "type": "yes", "func": "mall"}, ring, area, 4000, 3000, 30, 16, 0.0)
        self.assertEqual(mall.kind, "commercial")
        self.assertEqual(mall.palette, "mall")

    def test_merge_appends_non_overlapping_gba_and_tags_functional_zones(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            osm = [
                {
                    "id": 101,
                    "type": "yes",
                    "ring": [[115.8500, 28.6800], [115.8503, 28.6800], [115.8503, 28.6802], [115.8500, 28.6802], [115.8500, 28.6800]],
                },
                {
                    "id": 102,
                    "type": "yes",
                    "height": 42.0,
                    "ring": [[115.8520, 28.6800], [115.8523, 28.6800], [115.8523, 28.6802], [115.8520, 28.6802], [115.8520, 28.6800]],
                },
            ]
            gba = {
                "osm_heights": {"101": 19.5, "102": 15.0},
                "height_points": [],
                "extra_buildings": [
                    # Overlaps OSM 101 -> skipped
                    {
                        "id": "dup1",
                        "ring": [[115.8500, 28.6800], [115.8503, 28.6800], [115.8503, 28.6802], [115.8500, 28.6802], [115.8500, 28.6800]],
                        "height": 18.0,
                    },
                    # Clean new building inside hospital polygon -> kept & tagged
                    {
                        "id": "new1",
                        "ring": [[115.8550, 28.6800], [115.8553, 28.6800], [115.8553, 28.6802], [115.8550, 28.6802], [115.8550, 28.6800]],
                        "height": 27.0,
                    },
                    # Tiny noise -> skipped
                    {
                        "id": "tiny1",
                        "ring": [[115.8570, 28.6800], [115.85702, 28.6800], [115.85702, 28.68002], [115.8570, 28.68002], [115.8570, 28.6800]],
                        "height": 6.0,
                    },
                ],
            }
            func = {
                "areas": [
                    {
                        "id": 9001,
                        "cat": "school",
                        "name": "测试中学",
                        "ring": [[115.8540, 28.6790], [115.8565, 28.6790], [115.8565, 28.6815], [115.8540, 28.6815], [115.8540, 28.6790]],
                    },
                    {
                        "id": 9002,
                        "cat": "hospital",
                        "name": "测试医院",
                        "ring": [[115.8545, 28.6795], [115.8560, 28.6795], [115.8560, 28.6810], [115.8545, 28.6810], [115.8545, 28.6795]],
                    },
                ]
            }
            (data_dir / "gba_buildings.json").write_text(json.dumps(gba), encoding="utf-8")
            (data_dir / "osm_functional.json").write_text(json.dumps(func), encoding="utf-8")

            merged, stats = wdm.merge_supplementary_buildings(osm, data_dir, _to_world, 8800.0, 7200.0, min_extra_area_m2=60.0)
            self.assertEqual(len(merged), 3)
            self.assertEqual(merged[0]["gba_height"], 19.5)
            self.assertNotIn("gba_height", merged[1])  # OSM height already exists
            self.assertEqual(merged[2]["source"], "gba_lod1")
            self.assertLess(merged[2]["id"], 0)
            self.assertEqual(merged[2]["func"], "hospital")  # higher priority than school
            self.assertEqual(stats["gba_extra_buildings_added"], 1)
            self.assertEqual(stats["gba_extra_skipped_overlap"], 1)
            self.assertEqual(stats["gba_extra_skipped_area"], 1)


if __name__ == "__main__":
    unittest.main()
