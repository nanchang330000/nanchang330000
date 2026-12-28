#!/usr/bin/env python3
"""Unit tests for the building modeling pipeline (stdlib unittest).

Run: python3 -m unittest discover -s pipeline -p 'test_*.py'
"""
from __future__ import annotations

import json
import math
import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))

import glb_writer  # noqa: E402
import world_model as wm  # noqa: E402


L_SHAPE = [(0.0, 0.0), (20.0, 0.0), (20.0, 8.0), (8.0, 8.0), (8.0, 20.0), (0.0, 20.0)]


class FootprintTests(unittest.TestCase):
    def test_clean_ring_orients_and_drops_noise(self):
        raw = [(0, 0), (0.02, 0.01), (10, 0), (10, 5), (10, 10), (0, 10), (0, 0)]
        ring = wm.clean_ring(raw)
        self.assertLess(wm.signed_area(ring), 0)
        self.assertEqual(len(ring), 4)
        self.assertAlmostEqual(wm.polygon_area(ring), 100.0, delta=0.3)

    def test_l_shape_preserved_not_collapsed_to_box(self):
        ring = wm.footprint_ring(L_SHAPE)
        self.assertEqual(len(ring), 6)
        self.assertAlmostEqual(wm.polygon_area(ring), 20 * 8 + 8 * 12, delta=0.1)
        cx, cz, w, d, _ = wm.oriented_box(ring)
        self.assertGreater(w * d, wm.polygon_area(ring) * 1.4)

    def test_self_intersection_rejected(self):
        bowtie = [(0, 0), (10, 10), (10, 0), (0, 10)]
        self.assertEqual(wm.footprint_ring(bowtie), [])

    def test_zero_area_collinear_ring_rejected(self):
        self.assertEqual(wm.clean_ring([(0, 0), (10, 0), (20, 0)]), [])
        self.assertEqual(wm.footprint_ring([(0, 0), (10, 0), (20, 0)]), [])
        self.assertEqual(wm.footprint_ring([(0, 0), (5, 0), (10, 0), (0, 0)]), [])

    def test_simplify_keeps_corners_removes_midpoints(self):
        pts = [(0, 0), (0, 5), (0, 10), (5, 10), (10, 10), (10, 0)]
        ring = wm.simplify_ring(wm.clean_ring(pts), tol=0.2)
        self.assertEqual(len(ring), 4)

    def test_obb_ring_matches_box_dimensions(self):
        ring = wm.obb_ring(100.0, 200.0, 24.0, 12.0, 0.4)
        self.assertLess(wm.signed_area(ring), 0)
        self.assertAlmostEqual(wm.polygon_area(ring), 24.0 * 12.0, delta=0.01)
        cx, cz, w, d, yaw = wm.oriented_box(ring)
        self.assertAlmostEqual(cx, 100.0, delta=0.2)
        self.assertAlmostEqual(cz, 200.0, delta=0.2)
        self.assertAlmostEqual(w * d, 24.0 * 12.0, delta=0.5)
        self.assertAlmostEqual(sorted((w, d))[0], 12.0, delta=0.05)
        self.assertAlmostEqual(sorted((w, d))[1], 24.0, delta=0.05)
        self.assertTrue(min(abs(abs(yaw) - 0.4), abs(abs(yaw) - (math.pi / 2 - 0.4))) < 0.01)


class ModelTests(unittest.TestCase):
    def test_real_osm_height_and_levels_win(self):
        h, floors, src = wm.estimate_height({"id": 1, "height": 88.0}, "commercial", 500, 4000, 3500)
        self.assertEqual((h, src), (88.0, "height"))
        h, floors, src = wm.estimate_height({"id": 2, "levels": 12}, "residential", 500, 4000, 3500)
        self.assertEqual(src, "levels")
        self.assertEqual(floors, 12)
        self.assertAlmostEqual(h, 36.0)

    def test_west_bank_towers_taller_than_old_town(self):
        # Same building kind/area, different position in Nanchang.
        b = {"id": 4242, "type": "apartments"}
        west, _, src = wm.estimate_height(b, "apartments", 420, 1500, 1700)
        self.assertEqual(src, "estimate")
        east, _, _ = wm.estimate_height(b, "apartments", 420, 5900, 3600)
        self.assertGreater(west, east)
        self.assertGreaterEqual(west, 55.0)

    def test_name_keywords_refine_bare_building_classification(self):
        ring = wm.footprint_ring([(0, 0), (40, 0), (40, 20), (0, 20)])
        b = {"id": 7, "type": "yes", "name": "洪城国际大厦"}
        spec = wm.model_building(b, ring, wm.polygon_area(ring), 20, 10, 40, 20, 0.0)
        self.assertEqual(spec.kind, "commercial")
        self.assertIn(spec.style, ("glass", "office_stone"))

    def test_deep_concave_footprint_gets_parapet_not_fan_roof(self):
        u_shape = [(0, 0), (30, 0), (30, 24), (22, 24), (22, 8), (8, 8), (8, 24), (0, 24)]
        ring = wm.footprint_ring(u_shape)
        b = {"id": 99, "type": "yes"}
        spec = wm.model_building(b, ring, wm.polygon_area(ring), 15, 12, 30, 24, 0.0)
        self.assertNotIn(spec.roof, ("hip", "gable", "sawtooth"))

    def test_model_is_deterministic(self):
        ring = wm.footprint_ring([(0, 0), (18, 0), (18, 11), (0, 11)])
        b = {"id": 55, "type": "residential"}
        a = wm.model_building(b, ring, wm.polygon_area(ring), 9, 5.5, 18, 11, 0.0)
        c = wm.model_building(b, ring, wm.polygon_area(ring), 9, 5.5, 18, 11, 0.0)
        self.assertEqual(a, c)


class RichnessTests(unittest.TestCase):
    def test_neighborhood_profiles_cover_the_pilot_and_cbd(self):
        self.assertEqual(wm.neighborhood_profile(4900.0, 3100.0), "wanshougong_zhongshan")
        self.assertEqual(wm.neighborhood_profile(1500.0, 1700.0), "honggutan_cbd")
        self.assertEqual(wm.neighborhood_profile(100.0, 100.0), "")

    def test_choose_form_only_returns_named_forms(self):
        allowed = {"single", "row", "courtyard", "podium_tower"}
        forms = set()
        for i in range(300):
            f = wm.choose_form("residential", 18.0, 900.0, 40.0, 22.0, True, False, {"id": i})
            self.assertIn(f, allowed)
            forms.add(f)
        self.assertIn("single", forms)
        self.assertTrue(forms & {"row", "courtyard", "podium_tower"})
        self.assertEqual(wm.choose_form("glass", 80.0, 2000.0, 40.0, 30.0, True, True, {"id": 7}), "single")
        self.assertEqual(wm.choose_form("heritage", 18.0, 900.0, 40.0, 22.0, True, False, {"id": 7}), "single")
        self.assertEqual(wm.choose_form("brick", 19.0, 1095.0, 38.3, 28.6, True, False,
                                        {"id": 1020203781}), "single")
        self.assertEqual(wm.choose_form("brick", 19.0, 1095.0, 38.3, 28.6, True, False,
                                        {"id": 1020203781}, "wanshougong_zhongshan"), "courtyard")

    def test_building_volume_parts_stay_inside_the_original_box(self):
        ring = wm.footprint_ring([(0, 0), (40, 0), (40, 20), (0, 20)])
        spec = wm.model_building({"id": 1001, "type": "residential"}, ring, 800.0,
                                 4800.0, 3100.0, 40.0, 20.0, 0.0)
        self.assertEqual(spec.form, "podium_tower")
        parts = wm.building_volume_parts(spec, 4800.0, 3100.0, 40.0, 20.0, 0.0)
        self.assertEqual(len(parts), 2)
        self.assertAlmostEqual(max(p["h"] for p in parts), spec.h, places=3)
        for p in parts:
            self.assertGreater(p["w"], 0.0)
            self.assertGreater(p["d"], 0.0)
            self.assertTrue(p["ground"] in (True, False))
        row = wm.BuildingSpec(**{**spec.__dict__, "form": "row"})
        self.assertEqual(len(wm.building_volume_parts(row, 4800.0, 3100.0, 40.0, 20.0, 0.0)), 3)
        one = wm.BuildingSpec(**{**spec.__dict__, "form": "single"})
        self.assertEqual(wm.building_volume_parts(one, 4800.0, 3100.0, 40.0, 20.0, 0.0), [])

    def test_roof_detail_names_are_derived_from_use(self):
        details = {wm.choose_roof_detail("commercial", "office_stone", "parapet", 16.0, 500.0,
                                          "", {"id": i}) for i in range(40)}
        self.assertIn("billboard", details)
        self.assertNotIn("solar", details)
        self.assertEqual(wm.choose_roof_detail("commercial", "office_stone", "gable", 16.0, 500.0,
                                               "", {"id": 1}), "")

    def test_glb_renders_multi_volume_parts_and_named_roof_details(self):
        ring = wm.obb_ring(100.0, 100.0, 30.0, 20.0, 0.0)
        b = {"id": 11, "x": 100.0, "z": 100.0, "w": 30.0, "d": 20.0, "h": 18.0, "yaw": 0.0,
             "floors": 6, "style": "residential", "roof": "gable", "ground": True,
             "foot": [[round(x, 1), round(z, 1)] for x, z in ring], "near": True,
             "rd": "solar"}
        single, s1 = glb_writer.build_tile_glb("t_rich_single", [b])
        multi = dict(b, form="row", parts=[
            {"x": 92.5, "z": 100.0, "w": 15.0, "d": 20.0, "h": 15.5, "yaw": 0.0,
             "roof": "gable", "ground": True},
            {"x": 107.5, "z": 100.0, "w": 15.0, "d": 20.0, "h": 18.0, "yaw": 0.0,
             "roof": "gable", "ground": True},
        ])
        glb, s2 = glb_writer.build_tile_glb("t_rich_multi", [multi])
        self.assertIsNotNone(single)
        self.assertIsNotNone(glb)
        self.assertGreater(s2["triangles"], s1["triangles"])
        self.assertEqual(s2["buildings"], 1)


class TriangulationTests(unittest.TestCase):
    def test_concave_triangles_cover_polygon_area_facing_up(self):
        ring = wm.footprint_ring(L_SHAPE)
        tris = glb_writer.triangulate(ring)
        self.assertEqual(len(tris), len(ring) - 2)
        area = 0.0
        for a, b, c in tris:
            cross_z = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            self.assertLess(cross_z, 0, "triangle must face +y for area<0 ring")
            area += abs(cross_z) / 2
        self.assertAlmostEqual(area, wm.polygon_area(ring), delta=0.01)


class RoofGeometryTests(unittest.TestCase):
    def test_hip_roof_bounds_and_normals(self):
        b = {"x": 0.0, "z": 0.0, "w": 40.0, "d": 24.0, "yaw": 0.0}
        ring = wm.obb_ring(0.0, 0.0, 40.0, 24.0, 0.0)
        mesh = glb_writer._Mesh()
        glb_writer._emit_hip_roof(mesh, ring, b, 10.0, 17.0, (0.2, 0.4, 0.3))
        pos = [tuple(mesh.s_pos[i:i + 3]) for i in range(0, len(mesh.s_pos), 3)]
        self.assertGreaterEqual(len(pos), 18)
        xs = [p[0] for p in pos]
        ys = [p[1] for p in pos]
        self.assertAlmostEqual(max(xs) - min(xs), 40.0 + 0.9, delta=0.5)
        self.assertAlmostEqual(max(ys), 17.0, delta=0.01)
        corner_y = max(p[1] for p in pos if abs(p[0]) > 19.5 and abs(p[2]) > 11.5)
        self.assertAlmostEqual(corner_y, 10.0, delta=0.11)
        self.assertEqual(len(mesh.s_nor), len(mesh.s_pos))
        self.assertGreater(len(mesh.s_idx), 0)


def _parse_glb(glb: bytes) -> dict:
    magic, version, total = struct.unpack_from("<III", glb, 0)
    assert magic == 0x46546C67 and version == 2 and total == len(glb)
    json_len, json_type = struct.unpack_from("<II", glb, 12)
    assert json_type == 0x4E4F534A
    return json.loads(glb[20:20 + json_len].decode("utf-8"))


class TileGlbTests(unittest.TestCase):
    def _sample_buildings(self):
        specs = [
            {"id": 1, "x": 100.0, "z": 100.0, "w": 20.0, "d": 12.0, "h": 18.0, "yaw": 0.0,
             "floors": 6, "style": "residential", "roof": "parapet", "ground": True,
             "foot": wm.obb_ring(100.0, 100.0, 20.0, 12.0, 0.0)},
            {"id": 2, "x": 160.0, "z": 120.0, "w": 40.0, "d": 14.0, "h": 82.0, "yaw": 0.3,
             "floors": 26, "style": "highrise", "roof": "mech", "tower": True,
             "foot": wm.obb_ring(160.0, 120.0, 40.0, 14.0, 0.3)},
            {"id": 3, "x": 220.0, "z": 160.0, "w": 16.0, "d": 10.0, "h": 7.0, "yaw": 0.0,
             "floors": 2, "style": "oldtown", "roof": "gable",
             "foot": wm.obb_ring(220.0, 160.0, 16.0, 10.0, 0.0)},
            {"id": 4, "x": 260.0, "z": 100.0, "w": 22.0, "d": 18.0, "h": 40.0, "yaw": 0.1,
             "floors": 9, "style": "glass", "roof": "crown", "tower": True, "spire": True,
             "foot": wm.obb_ring(260.0, 100.0, 22.0, 18.0, 0.1)},
        ]
        for s in specs:
            s["foot"] = [[round(x, 1), round(z, 1)] for x, z in s["foot"]]
        return specs

    def test_glb_has_walls_roof_primitives_and_details(self):
        glb, stats = glb_writer.build_tile_glb("t_test", self._sample_buildings())
        self.assertIsNotNone(glb)
        doc = _parse_glb(glb)
        self.assertEqual(len(doc["meshes"][0]["primitives"]), 2)
        self.assertEqual(len(doc.get("images", [])), 2)
        facade_mat = doc["materials"][0]
        self.assertEqual(facade_mat["emissiveTexture"]["index"], 1)
        self.assertEqual(facade_mat["emissiveFactor"], [1.0, 1.0, 1.0])
        self.assertGreater(stats["triangles"], 400)  # boxes-only would be ~40
        self.assertEqual(stats["buildings"], 4)
        for prim in doc["meshes"][0]["primitives"]:
            attrs = prim["attributes"]
            self.assertIn("NORMAL", attrs)
            self.assertIn("COLOR_0", attrs)
        self.assertIn("TEXCOORD_0", doc["meshes"][0]["primitives"][0]["attributes"])
        # normals are unit-length normalized bytes -> decoded within tolerance
        self.assertEqual(doc["accessors"][doc["meshes"][0]["primitives"][0]["attributes"]["NORMAL"]]["componentType"], 5120)

    def test_glb_is_deterministic(self):
        b1 = self._sample_buildings()
        b2 = self._sample_buildings()
        g1, s1 = glb_writer.build_tile_glb("t_test", b1)
        g2, s2 = glb_writer.build_tile_glb("t_test", b2)
        self.assertEqual(g1, g2)
        self.assertEqual(s1, s2)

    def test_all_styles_and_roofs_build_without_errors(self):
        styles = list(wm.FACADE_STYLES)
        roofs = ["parapet", "cornice", "gable", "hip", "sawtooth", "mech", "crown"]
        buildings = []
        for i, style in enumerate(styles):
            roof = roofs[i % len(roofs)]
            cx = 60.0 + (i % 4) * 50.0
            cz = 60.0 + (i // 4) * 50.0
            spec = wm.model_building({"id": 100 + i, "type": "yes"}, wm.obb_ring(cx, cz, 18, 12, 0.2),
                                     216.0, cx, cz, 18, 12, 0.2)
            buildings.append({
                "id": 100 + i, "x": cx, "z": cz, "w": 18.0, "d": 12.0, "h": spec.h, "yaw": 0.2,
                "floors": spec.floors, "style": style, "roof": roof,
                "foot": [[round(x, 1), round(z, 1)] for x, z in wm.obb_ring(cx, cz, 18, 12, 0.2)],
            })
        glb, stats = glb_writer.build_tile_glb("t_styles", buildings)
        self.assertIsNotNone(glb)
        self.assertEqual(stats["buildings"], len(styles))
        self.assertGreater(stats["triangles"], len(styles) * 40)
        for b in buildings:
            for x, z in b["foot"]:
                self.assertTrue(math.isfinite(x) and math.isfinite(z))

    def test_atlas_only_contains_requested_cells(self):
        png, mapping, cols, rows = glb_writer.facade_atlas_png(["glass", "residential"])
        self.assertTrue(png.startswith(b"\x89PNG"))
        self.assertEqual(set(mapping), {"glass", "residential"})
        self.assertEqual(cols, 4)
        self.assertEqual(rows, 1)

    def test_empty_tile_returns_none(self):
        glb, stats = glb_writer.build_tile_glb("t_empty", [])
        self.assertIsNone(glb)
        self.assertEqual(stats["buildings"], 0)


class CollisionExclusionTests(unittest.TestCase):
    def test_collision_table_covers_landmarks_and_blocks_overlapping_osm_buildings(self):
        import build_world as bw
        content = json.loads((ROOT / "content" / "content.json").read_text(encoding="utf-8"))
        table = json.loads((ROOT / "content" / "landmark_colliders.json").read_text(encoding="utf-8"))
        self.assertEqual(table.get("schema_version"), 1)
        for lm in content["landmarks"]:
            spec = table["landmarks"].get(lm["id"])
            self.assertIsNotNone(spec, f"missing collision spec for {lm['id']}")
            self.assertTrue(spec["shapes"], f"empty collision spec for {lm['id']}")
            self.assertEqual(len(spec["approach"]), 2)
        shapes = bw.load_landmark_shapes(content)
        self.assertEqual(len(shapes), len(content["landmarks"]))
        lm_id, lm_shapes = shapes[0]
        box_shapes = [s for s in lm_shapes if s["kind"] == "box"]
        self.assertTrue(box_shapes, lm_id)
        first = box_shapes[0]
        hit = bw.landmark_shape_hit((first["x"], first["z"], first["w"], first["d"], first["yaw"]), lm_shapes)
        self.assertTrue(hit)
        far = bw.landmark_shape_hit((first["x"] + 2000.0, first["z"] + 2000.0, 10.0, 10.0, 0.0), lm_shapes)
        self.assertFalse(far)

    def test_underground_station_and_bridge_shell_filter(self):
        import build_world as bw
        segs = [(0.0, 100.0, 400.0, 100.0, 7.0)]
        grid = {(cx, cz): [0] for cx in range(0, 11) for cz in (2, 3)}
        road_grid = (segs, grid, 40.0)
        # Footbridge building shell is always skipped.
        self.assertTrue(bw.is_underground_or_bridge_shell(
            {"type": "bridge"}, 200.0, 300.0, [(195.0, 295.0), (205.0, 305.0)], road_grid,
        ))
        # Underground metro box crossing a surface arterial is skipped.
        self.assertTrue(bw.is_underground_or_bridge_shell(
            {"type": "train_station", "name": "绿茵路"}, 200.0, 102.0, [(150.0, 90.0), (250.0, 110.0)], road_grid,
        ))
        # Real off-road railway station building is kept.
        self.assertFalse(bw.is_underground_or_bridge_shell(
            {"type": "train_station", "name": "南昌站"}, 200.0, 300.0, [(160.0, 260.0), (240.0, 340.0)], road_grid,
        ))


class RoadOverlapTests(unittest.TestCase):
    RING = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)]

    def test_point_in_ring(self):
        self.assertTrue(wm.point_in_ring(5.0, 5.0, self.RING))
        self.assertFalse(wm.point_in_ring(15.0, 5.0, self.RING))
        self.assertFalse(wm.point_in_ring(-1.0, -1.0, self.RING))
        concave = [(0, 0), (20, 0), (20, 8), (8, 8), (8, 20), (0, 20)]
        self.assertTrue(wm.point_in_ring(4.0, 4.0, concave))
        self.assertFalse(wm.point_in_ring(15.0, 15.0, concave))

    def test_segments_intersect_crossing_touching_collinear(self):
        self.assertTrue(wm.segments_intersect(0, 0, 10, 10, 0, 10, 10, 0))
        self.assertFalse(wm.segments_intersect(0, 0, 10, 0, 0, 5, 10, 5))
        # Touching at an endpoint.
        self.assertTrue(wm.segments_intersect(0, 0, 10, 0, 10, 0, 10, 5))
        # Collinear overlap.
        self.assertTrue(wm.segments_intersect(0, 0, 10, 0, 5, 0, 15, 0))
        self.assertFalse(wm.segments_intersect(0, 0, 10, 0, 11, 0, 15, 0))

    def test_point_to_segment_distance(self):
        self.assertAlmostEqual(wm.point_to_segment_distance(5.0, 3.0, 0.0, 0.0, 10.0, 0.0), 3.0)
        self.assertAlmostEqual(wm.point_to_segment_distance(-3.0, 4.0, 0.0, 0.0, 10.0, 0.0), 5.0)
        self.assertAlmostEqual(wm.point_to_segment_distance(2.0, 2.0, 1.0, 1.0, 1.0, 1.0), math.hypot(1, 1))

    def test_footprint_hits_road_cases(self):
        # No roads: clear.
        self.assertFalse(wm.footprint_hits_road(self.RING, []))
        # Road passing through the footprint: rejected.
        self.assertTrue(wm.footprint_hits_road(self.RING, [(-5.0, 5.0, 15.0, 5.0, 2.0)]))
        # Road centreline endpoint inside the footprint: rejected.
        self.assertTrue(wm.footprint_hits_road(self.RING, [(5.0, 5.0, 25.0, 5.0, 0.5)]))
        # Parallel road corridor clipping a wall (centreline outside, corridor overlaps).
        self.assertTrue(wm.footprint_hits_road(self.RING, [(-5.0, -1.5, 15.0, -1.5, 2.0)]))
        # Building just outside corridor: kept.
        self.assertFalse(wm.footprint_hits_road(self.RING, [(-5.0, -3.1, 15.0, -3.1, 2.0)]))
        self.assertFalse(wm.footprint_hits_road(self.RING, [(-5.0, 15.0, 15.0, 15.0, 3.0)]))
        # Concave ring with a road crossing an edge only.
        l_ring = [(0.0, 0.0), (20.0, 0.0), (20.0, 8.0), (8.0, 8.0), (8.0, 20.0), (0.0, 20.0)]
        self.assertTrue(wm.footprint_hits_road(l_ring, [(12.0, 2.0, 12.0, 6.0, 0.5)]))
        self.assertFalse(wm.footprint_hits_road(l_ring, [(12.0, 12.0, 18.0, 12.0, 0.5)]))

    def test_ring_hits_surface_road_rejects_on_road_and_keeps_off_road(self):
        import build_world as bw
        segs = [(100.0, 100.0, 300.0, 100.0, 3.0)]
        grid: dict[tuple[int, int], list[int]] = {}
        for cx in range(int((100.0 - 3.0) // 40.0), int((300.0 + 3.0) // 40.0) + 1):
            for cz in range(int((100.0 - 3.0) // 40.0), int((100.0 + 3.0) // 40.0) + 1):
                grid.setdefault((cx, cz), []).append(0)
        road_grid = (segs, grid, 40.0)
        on_road = [(150.0, 96.0), (170.0, 96.0), (170.0, 104.0), (150.0, 104.0)]
        off_road = [(150.0, 130.0), (170.0, 130.0), (170.0, 145.0), (150.0, 145.0)]
        far_away = [(500.0, 500.0), (520.0, 500.0), (520.0, 515.0), (500.0, 515.0)]
        self.assertTrue(bw.ring_hits_surface_road(on_road, road_grid))
        self.assertFalse(bw.ring_hits_surface_road(off_road, road_grid))
        self.assertFalse(bw.ring_hits_surface_road(far_away, road_grid))

    def test_crossing_exclusion_blocks_bridge_deck_and_tunnel_portals(self):
        import build_world as bw
        content = {
            "crossings": [
                {
                    "id": "br_test",
                    "kind": "bridge",
                    "trigger": {"x1": 100.0, "z1": 100.0, "x2": 300.0, "z2": 100.0, "half_width": 20.0},
                },
                {
                    "id": "tn_test",
                    "kind": "tunnel",
                    "trigger": {"x1": 100.0, "z1": 500.0, "x2": 500.0, "z2": 500.0, "half_width": 20.0},
                },
            ]
        }
        shapes = dict(bw.load_crossing_exclusion_shapes(content, margin=1.0))
        # On bridge deck and on the 40 m approach extension.
        self.assertTrue(bw.landmark_shape_hit((200.0, 118.0, 10.0, 10.0, 0.0), shapes["br_test"]))
        self.assertTrue(bw.landmark_shape_hit((330.0, 100.0, 10.0, 10.0, 0.0), shapes["br_test"]))
        # Clear of bridge deck.
        self.assertFalse(bw.landmark_shape_hit((200.0, 140.0, 10.0, 10.0, 0.0), shapes["br_test"]))
        # On tunnel portal ramp (outside x2 by 30 m), but underground middle stays allowed.
        self.assertTrue(bw.landmark_shape_hit((530.0, 500.0, 10.0, 10.0, 0.0), shapes["tn_test"]))
        self.assertFalse(bw.landmark_shape_hit((300.0, 500.0, 10.0, 10.0, 0.0), shapes["tn_test"]))

    def test_surface_road_grid_includes_osm_bridge_roads(self):
        import build_world as bw
        roads = [
            {"class": "primary", "name": "test_bridge", "bridge": True,
             "pts": [(bw.LON0, bw.LAT0), (bw.LON0 + 0.005, bw.LAT0)]},
            {"class": "primary", "name": "test_tunnel", "tunnel": True,
             "pts": [(bw.LON0, bw.LAT0 - 0.005), (bw.LON0 + 0.005, bw.LAT0 - 0.005)]},
        ]
        segs, _grid, _cell = bw.build_surface_road_grid(roads, set())
        self.assertEqual(len(segs), 1)
        # Preserves real primary road width (14.0 m -> half 7.0 m) instead of forcing 8.0 m.
        self.assertAlmostEqual(segs[0][4], 7.0)

    def test_road_clip_splits_reentry_and_simplify_keeps_pins(self):
        import build_world as bw
        pts = [(bw.SPAN_X - 100.0, 100.0), (bw.SPAN_X + 200.0, 100.0), (bw.SPAN_X - 50.0, 100.0)]
        pieces = bw.clip_polyline_to_span(pts)
        self.assertEqual(len(pieces), 2)
        self.assertAlmostEqual(pieces[0][-1][0], bw.SPAN_X)
        self.assertAlmostEqual(pieces[1][0][0], bw.SPAN_X)
        line = [[0.0, 0.0], [50.0, 0.2], [100.0, 0.0], [150.0, 40.0], [200.0, 0.0]]
        simplified = bw.simplify_road_polyline(line, pinned=frozenset({2}), tol=0.5)
        self.assertEqual(simplified, [[0.0, 0.0], [100.0, 0.0], [150.0, 40.0], [200.0, 0.0]])

    def test_road_regularization_snaps_shared_vertices_and_drops_duplicates(self):
        import build_world as bw
        def wpt(x, z):
            return (bw.LON0 + x / bw.M_PER_DEG_LON, bw.LAT0 - z / bw.M_PER_DEG_LAT)
        # The same junction vertex differs by 0.6 m between two ways.
        a = {"class": "primary", "name": "A", "pts": [wpt(100, 500), wpt(500, 500)]}
        b = {"class": "secondary", "name": "B", "pts": [wpt(500.6, 500.3), wpt(500.6, 900)]}
        entries = bw.regularize_osm_roads([a, b], set(), set())
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]["points"][-1], entries[1]["points"][0])
        self.assertAlmostEqual(entries[0]["points"][-1][0], 500.3, delta=0.2)
        self.assertAlmostEqual(entries[0]["points"][-1][1], 500.15, delta=0.2)

    def test_continuous_same_profile_ways_merge_into_one_road(self):
        import build_world as bw
        def wpt(x, z):
            return (bw.LON0 + x / bw.M_PER_DEG_LON, bw.LAT0 - z / bw.M_PER_DEG_LAT)
        a = {"class": "primary", "name": "合并大道", "pts": [wpt(100, 500), wpt(500, 500)]}
        b = {"class": "primary", "name": "合并大道", "pts": [wpt(500, 500), wpt(900, 500)]}
        entries = bw.regularize_osm_roads([a, b], set(), set())
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["points"], [[100.0, 500.0], [900.0, 500.0]])

    def test_dual_carriageway_detection_and_explicit_oneway(self):
        import build_world as bw
        roads = [
            {"class": "primary", "name": "测试大道", "pts": [(bw.LON0, bw.LAT0), (bw.LON0 + 0.004, bw.LAT0)]},
            {"class": "primary", "name": "测试大道", "pts": [(bw.LON0 + 0.004, bw.LAT0 - 0.00012), (bw.LON0, bw.LAT0 - 0.00012)]},
            {"class": "secondary", "name": "单行路", "oneway": "-1",
             "pts": [(bw.LON0, bw.LAT0 - 0.002), (bw.LON0 + 0.003, bw.LAT0 - 0.002)]},
            {"class": "primary", "name": "普通路", "pts": [(bw.LON0, bw.LAT0 - 0.004), (bw.LON0 + 0.003, bw.LAT0 - 0.004)]},
        ]
        dual = bw.detect_dual_carriageways(roads, set())
        self.assertEqual(dual, {0, 1})
        self.assertEqual(bw.resolve_road_spec(roads[0], True), ("arterial", 8.5, True, False))
        self.assertEqual(bw.resolve_road_spec(roads[2], False), ("arterial", 7.0, True, True))
        self.assertEqual(bw.resolve_road_spec(roads[3], False), ("arterial", 14.0, False, False))
        ramp = {"class": "trunk", "name": "火车站东广场匝道", "bridge": True, "pts": roads[0]["pts"]}
        self.assertEqual(bw.resolve_road_spec(ramp, False), ("bridge", 7.0, False, False))

    def test_non_building_boardwalk_and_pavilion_classification(self):
        self.assertTrue(wm.is_non_building({"type": "yes", "name": "亲水栈道"}))
        self.assertFalse(wm.is_non_building({"type": "yes", "name": "牡丹亭"}))
        for nm in ("牡丹亭", "赏荷亭", "西门连廊", "元碑亭", "杏花楼", "临江轩", "环漪楼"):
            kind = wm.classify_kind("yes", nm, 120.0)
            self.assertEqual(kind, "pavilion", nm)
            h, _floors, src = wm.estimate_height({"id": 1, "name": nm}, kind, 120.0, 4000.0, 2000.0)
            self.assertEqual(src, "estimate")
            self.assertLessEqual(h, 8.5, nm)
        # Residential tower containing "轩" must stay residential.
        self.assertEqual(wm.classify_kind("yes", "苏宁檀悦云语轩1号楼", 400.0), "residential")

    def test_large_malls_and_markets_stay_low_and_slenderness_capped(self):
        for nm in ("万象天地", "王府井购物中心A馆", "有菜市集铁路二村菜场", "大润发"):
            kind = wm.classify_kind("yes", nm, 15000.0)
            h, _f, src = wm.estimate_height({"id": 2, "name": nm}, kind, 15000.0, 1500.0, 1500.0)
            self.assertEqual(src, "estimate")
            self.assertLessEqual(h, 30.0, nm)
        # Thin estimated slab capped by MAX_ESTIMATED_SLENDERNESS.
        h, _f, src = wm.estimate_height({"id": 395924021}, "apartments", 1300.0, 2500.0, 260.0, min_dim=8.9)
        self.assertEqual(src, "estimate")
        self.assertLessEqual(h, 8.9 * wm.MAX_ESTIMATED_SLENDERNESS + 0.01)
        # Tiny construction shed stays low.
        h, _f, _src = wm.estimate_height({"id": 1322058405}, "construction", 34.0, 5700.0, 3800.0, min_dim=5.6)
        self.assertLessEqual(h, 12.0)
        # Real OSM height tag is never overridden by the slenderness cap.
        h, _f, src = wm.estimate_height({"id": 1020259279, "height": 31.0}, "yes", 72.0, 4800.0, 3000.0, min_dim=5.5)
        self.assertEqual((h, src), (31.0, "height"))

    def test_real_height_tag_accepts_303m_towers(self):
        h, _floors, src = wm.estimate_height({"id": 11, "height": 303.0}, "commercial", 1600.0, 1400.0, 1800.0)
        self.assertEqual((h, src), (303.0, "height"))

    def test_morphology_keeps_east_bank_old_town_low_and_cbd_tall(self):
        b = {"id": 21, "type": "yes", "name": "洪城大厦"}
        west, _, _ = wm.estimate_height(b, "commercial", 900.0, 1500.0, 1600.0, min_dim=22.0)
        east, _, _ = wm.estimate_height(b, "commercial", 900.0, 5000.0, 3200.0, min_dim=22.0)
        self.assertGreaterEqual(west, 45.0)
        self.assertLess(east, west + 25.0)  # east-bank tower is allowed but lower than CBD peers
        mall, _, _ = wm.estimate_height({"id": 23, "name": "老城百货商场"}, "commercial", 6000.0, 5000.0, 3200.0)
        self.assertLessEqual(mall, 28.0)
        hotel, _, _ = wm.estimate_height({"id": 24, "name": "七天优品酒店"}, "hotel", 600.0, 4000.0, 4200.0)
        self.assertLessEqual(hotel, 28.0)
        tower, _, _ = wm.estimate_height({"id": 25, "name": "红谷金融大厦"}, "office", 900.0, 1500.0, 1600.0, min_dim=22.0)
        self.assertGreaterEqual(tower, 60.0)

    def test_curated_overrides_match_real_osm_buildings(self):
        data = json.loads((ROOT / "pipeline" / "data" / "osm_buildings.json").read_text(encoding="utf-8"))
        by_id = {int(b["id"]): b for b in data["buildings"]}
        self.assertGreaterEqual(len(wm.BUILDING_OVERRIDES), 120)
        for bid, ov in wm.BUILDING_OVERRIDES.items():
            self.assertIn(bid, by_id, bid)
            self.assertEqual(by_id[bid].get("name"), ov["name"], bid)
            self.assertIn(ov["arch"], wm.ARCHETYPES, bid)

    def test_overrides_fix_misclassified_landmarks_and_showrooms(self):
        def spec(name, bid):
            ring = wm.obb_ring(10.0, 10.0, 30.0, 20.0, 0.0)
            return wm.model_building({"id": bid, "type": "yes", "name": name}, ring,
                                     wm.polygon_area(ring), 10.0, 10.0, 30.0, 20.0, 0.0)
        he_long = spec("贺龙指挥部", 1297687110)
        self.assertEqual((he_long.kind, he_long.style, he_long.h), ("heritage", "brick", 10.0))
        honda = spec("Honda", 1409279815)
        self.assertEqual((honda.style, honda.h), ("industrial", 12.0))
        old_town = spec("老城旧楼", 700)
        self.assertNotEqual(old_town.style, "qilou")

    def test_qilou_follows_real_zhongshan_and_shengli_frontages(self):
        self.assertTrue(wm.in_qilou_corridor(5200.0, 2975.0))
        self.assertTrue(wm.in_qilou_corridor(4570.0, 1980.0))
        self.assertFalse(wm.in_qilou_corridor(4700.0, 1980.0))
        ring = wm.obb_ring(5200.0, 2975.0, 16.0, 10.0, 0.0)
        spec = wm.model_building({"id": 700, "type": "yes"}, ring, wm.polygon_area(ring),
                                 5200.0, 2975.0, 16.0, 10.0, 0.0)
        self.assertEqual((spec.style, spec.palette, spec.ground_shop), ("qilou", "qilou", True))
        self.assertIn(spec.roof, ("gable", "hip", "parapet"))

    def test_bridge_layers_survive_regularization_and_block_merging(self):
        import build_world as bw
        a = {"class": "trunk", "name": "测试高架", "bridge": True, "layer": 1,
             "pts": [(bw.LON0, bw.LAT0), (bw.LON0 + 0.004, bw.LAT0)]}
        b = {"class": "trunk", "name": "测试高架", "bridge": True, "layer": 2,
             "pts": [(bw.LON0 + 0.004, bw.LAT0), (bw.LON0 + 0.008, bw.LAT0)]}
        c = {"class": "trunk", "name": "无层桥", "bridge": True,
             "pts": [(bw.LON0, bw.LAT0 - 0.002), (bw.LON0 + 0.004, bw.LAT0 - 0.002)]}
        entries = bw.regularize_osm_roads([a, b, c], set(), set())
        got = sorted(((e["name"], e.get("layer")) for e in entries), key=lambda x: (x[0], x[1] or 0))
        self.assertEqual(got, [("无层桥", None), ("测试高架", 1), ("测试高架", 2)])

    def test_derive_crossings_uses_each_end_latitude_in_lon_lat_order(self):
        import fetch_osm
        # Opposite carriageways at each end; west and east latitudes differ by 0.01 deg.
        roads = [
            {"name": "八一大桥", "bridge": True, "pts": [(115.84, 28.69), (115.86, 28.70)]},
            {"name": "八一大桥", "bridge": True, "pts": [(115.84, 28.6901), (115.86, 28.7001)]},
        ]
        got = fetch_osm.derive_crossings(roads)["八一大桥"]
        self.assertAlmostEqual(got["a"][0], 115.84, places=4)
        self.assertAlmostEqual(got["a"][1], 28.69005, places=4)
        self.assertAlmostEqual(got["b"][0], 115.86, places=4)
        self.assertAlmostEqual(got["b"][1], 28.70005, places=4)

    def test_crossing_approach_ways_kept_and_deck_covered_part_clipped(self):
        import build_world as bw
        def wpt(x, z):
            return (bw.LON0 + x / bw.M_PER_DEG_LON, bw.LAT0 - z / bw.M_PER_DEG_LAT)
        bridge = {"class": "trunk", "name": "测试大桥", "bridge": True, "layer": 1,
                  "pts": [wpt(1000, 500), wpt(2000, 500)]}
        approach = {"class": "primary", "name": "测试大桥",
                    "pts": [wpt(0, 500), wpt(1300, 500)]}
        zones = [(0, 1500, 500, -600, 600, 32, 0.0)]
        entries = bw.regularize_osm_roads([bridge, approach], {"测试大桥"}, set(), zones)
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["points"], [[0.0, 500.0], [900.0, 500.0]])

    def test_close_collinear_road_gaps_without_bridging_water(self):
        import build_world as bw
        def wpt(x, z):
            return (bw.LON0 + x / bw.M_PER_DEG_LON, bw.LAT0 - z / bw.M_PER_DEG_LAT)
        a = {"class": "local", "name": "A", "pts": [wpt(0, 500), wpt(100, 500)]}
        b = {"class": "local", "name": "B", "pts": [wpt(110, 500), wpt(210, 500)]}
        c = {"class": "local", "name": "C", "pts": [wpt(310, 500), wpt(410, 500)]}
        lake = [[280.0, 480.0], [340.0, 480.0], [340.0, 520.0], [280.0, 520.0]]
        entries = bw.regularize_osm_roads(
            [a, b, c], set(), set(), water_rings=[lake],
        )
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]["points"], [[0.0, 500.0], [210.0, 500.0]])
        self.assertEqual(entries[1]["points"], [[310.0, 500.0], [410.0, 500.0]])

    def test_dedupe_water_and_drop_coarse_parents(self):
        import build_world as bw
        water, removed = bw.dedupe_water_polygons([
            {"kind": "water", "name": "贤士湖", "ring": [[115.9, 28.69], [115.91, 28.69], [115.91, 28.70], [115.9, 28.69]]},
            {"kind": "lake", "name": "", "ring": [[115.9, 28.69], [115.91, 28.69], [115.91, 28.70], [115.9, 28.69]]},
        ])
        self.assertEqual((len(water), removed), (1, 1))

        def mk(bid, x, z, w, d, h):
            ring = wm.obb_ring(x, z, w, d, 0.0)
            return {
                "spec": wm.BuildingSpec(bid, "residential", "residential", "parapet", h, 5, "estimate", False, False, False),
                "ring": ring, "foot": ring, "used_obb": False, "cx": x, "cz": z, "w": w, "d": d, "yaw": 0.0,
            }

        # Coarse parent enclosing 2 same-height children -> parent dropped.
        kept, dropped = bw.drop_coarse_parent_buildings([
            mk(1, 100, 100, 40, 20, 18.0),
            mk(2, 90, 100, 10, 10, 19.0),
            mk(3, 110, 100, 10, 10, 17.5),
        ])
        self.assertEqual(dropped, 1)
        self.assertEqual({c["spec"].id for c in kept}, {2, 3})

        # Low podium enclosing 2 much taller towers -> all 3 kept.
        kept2, dropped2 = bw.drop_coarse_parent_buildings([
            mk(10, 200, 200, 60, 40, 14.0),
            mk(11, 185, 200, 14, 14, 80.0),
            mk(12, 215, 200, 14, 14, 90.0),
        ])
        self.assertEqual(dropped2, 0)
        self.assertEqual(len(kept2), 3)

    def test_fetch_osm_stitch_rings_supports_inner_roles(self):
        import fetch_osm as fo
        members = [
            {"type": "way", "role": "outer", "geometry": [{"lon": 0, "lat": 0}, {"lon": 1, "lat": 0}, {"lon": 1, "lat": 1}, {"lon": 0, "lat": 0}]},
            {"type": "way", "role": "inner", "geometry": [{"lon": 0.2, "lat": 0.2}, {"lon": 0.4, "lat": 0.2}, {"lon": 0.4, "lat": 0.4}, {"lon": 0.2, "lat": 0.2}]},
        ]
        self.assertEqual(len(fo.stitch_rings(members, roles=("outer", "", None))), 1)
        self.assertEqual(len(fo.stitch_rings(members, roles=("inner",))), 1)


class ContractGuardrailTests(unittest.TestCase):
    def test_pipeline_modules_avoid_nondeterministic_apis(self):
        import ast
        for name in ("build_world.py", "world_model.py", "glb_writer.py"):
            src = (ROOT / "pipeline" / name).read_text(encoding="utf-8")
            tree = ast.parse(src, filename=name)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        self.assertNotEqual(
                            alias.name, "random",
                            f"{name}: avoid `random`; use deterministic world_model.h01()",
                        )
                elif isinstance(node, ast.ImportFrom):
                    self.assertNotEqual(
                        node.module, "random",
                        f"{name}: avoid `random`; use deterministic world_model.h01()",
                    )
                elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                    pair = (
                        node.func.value.id if isinstance(node.func.value, ast.Name) else "",
                        node.func.attr,
                    )
                    self.assertNotIn(
                        pair, {("time", "time"), ("datetime", "now"), ("datetime", "utcnow"), ("uuid", "uuid4"), ("os", "urandom")},
                        f"{name}: avoid {pair[0]}.{pair[1]}(); keep world generation deterministic",
                    )

    def test_osm_buildings_retain_required_tags(self):
        data = json.loads((ROOT / "pipeline" / "data" / "osm_buildings.json").read_text(encoding="utf-8"))
        buildings = data.get("buildings", [])
        self.assertGreater(len(buildings), 8000)
        for key in ("ring", "type", "height", "levels", "name", "roof_shape"):
            present = sum(1 for b in buildings if b.get(key))
            self.assertGreater(present, 0, f"osm_buildings.json dropped tag {key!r}")

    def test_footprint_ring_enforces_vertex_cap(self):
        # 40-vertex circle with slight radial jitter must stay <= MAX_FOOT_VERTS.
        raw = [
            (math.cos(i * 2 * math.pi / 40) * (20.0 + (i % 3) * 0.6),
             math.sin(i * 2 * math.pi / 40) * (20.0 + (i % 3) * 0.6))
            for i in range(40)
        ]
        ring = wm.footprint_ring(raw)
        self.assertGreaterEqual(len(ring), 3)
        self.assertLessEqual(len(ring), wm.MAX_FOOT_VERTS)

    def test_gable_ridge_cap_follows_ridge_axis(self):
        for bw, bd in ((20.0, 8.0), (8.0, 20.0)):
            mesh = glb_writer._Mesh()
            b = {"x": 0.0, "z": 0.0, "w": bw, "d": bd, "h": 12.0, "yaw": 0.0}
            glb_writer._emit_gable_roof(mesh, b, 9.5, 12.0, (0.2, 0.2, 0.2), (0.8, 0.8, 0.8))
            xs = [mesh.s_pos[i] for i in range(0, len(mesh.s_pos), 3) if mesh.s_pos[i + 1] > 11.8]
            zs = [mesh.s_pos[i + 2] for i in range(0, len(mesh.s_pos), 3) if mesh.s_pos[i + 1] > 11.8]
            span_x = max(xs) - min(xs)
            span_z = max(zs) - min(zs)
            if bw >= bd:
                self.assertGreater(span_x, 20.0)
                self.assertLess(span_z, 1.0)
            else:
                self.assertGreater(span_z, 20.0)
                self.assertLess(span_x, 1.0)

    def test_box_normals_face_outward_when_rotated_pi(self):
        mesh = glb_writer._Mesh()
        mesh.box(0.0, 0.0, 0.0, 4.0, 2.0, 6.0, math.pi, (0.5, 0.5, 0.5))
        for i in range(0, len(mesh.s_pos), 3):
            px, py, pz = mesh.s_pos[i], mesh.s_pos[i + 1], mesh.s_pos[i + 2]
            nx, ny, nz = mesh.s_nor[i], mesh.s_nor[i + 1], mesh.s_nor[i + 2]
            dot = px * nx + (py - 1.0) * ny + pz * nz
            self.assertGreater(dot, 0.0, f"inward normal at ({px},{py},{pz}) -> ({nx},{ny},{nz})")


if __name__ == "__main__":
    unittest.main()
