"""Build 八一广场与八一起义纪念塔 (Bayi Square) as a compressed GLB inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_bayi.py

Game convention: metres, +y up, +z front. 230 x 190 m granite square, central circular
plaza and 53.6 m monument (stepped podium, relief frieze, tapered granite shaft with gold
inscription glyphs, red-star badges, red flag sculpture and antenna), four lawn quadrants
with 24 trees, cross paths, 8 benches, 16 lamp posts, 4 mall entrances, north flag
platform with 5 poles and south stele/flags, aligned with landmark_colliders.json.
"""

from __future__ import annotations

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "public", "models", "lm_bayi_square.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b))


MATERIALS: dict[str, bpy.types.Material] = {}


def material(
    name: str, color: int, *, roughness: float = 0.78, metallic: float = 0.0,
    emission: int | None = None, emission_strength: float = 1.0,
) -> bpy.types.Material:
    if name in MATERIALS:
        return MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*srgb(color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*srgb(emission), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    MATERIALS[name] = mat
    return mat


MAT_PLAZA = material("square_paving", 0xDAD2C1, roughness=0.92)
MAT_PLAZA_LIGHT = material("plaza_light", 0xE6DFD0, roughness=0.9)
MAT_PLAZA_TRIM = material("plaza_trim", 0xCFC4AE, roughness=0.9)
MAT_PATH = material("path_paving", 0xCFC5B1, roughness=0.9)
MAT_LAWN_CURB = material("lawn_curb", 0xCDC4B0, roughness=0.9)
MAT_LAWN = material("lawn_green", 0x7D9A68, roughness=0.9)
MAT_LAWN_DARK = material("lawn_stripe", 0x6E8D5B, roughness=0.9)
MAT_HEDGE = material("hedge_green", 0x4F7449, roughness=0.88)
MAT_GRANITE_L = material("granite_light", 0xC9C3B4, roughness=0.86)
MAT_GRANITE_M = material("granite_mid", 0xB3ADA0, roughness=0.88)
MAT_GRANITE_D = material("granite_dark", 0x8E8A7E, roughness=0.9)
MAT_RELIEF = material("relief_bronze", 0x8F8066, roughness=0.62, metallic=0.25)
MAT_RELIEF_D = material("relief_dark", 0x7D6F57, roughness=0.68, metallic=0.2)
MAT_RELIEF_L = material("relief_light", 0x9A8868, roughness=0.62, metallic=0.25)
MAT_MARBLE = material("marble_panel", 0xDCD6C6, roughness=0.62)
MAT_WHITE = material("rail_white", 0xEFE8DA, roughness=0.84)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.3)
MAT_GLYPH = material("glyph_gold", 0xB08A34, roughness=0.36, metallic=0.4)
MAT_FLAG = material("flag_red", 0xC43226, roughness=0.66)
MAT_FLAG_D = material("flag_red_dark", 0xB02A22, roughness=0.68)
MAT_FLAG_L = material("flag_red_light", 0xD0442F, roughness=0.62)
MAT_STEEL = material("steel", 0xBFC6CC, roughness=0.45, metallic=0.35)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.25)
MAT_WOOD = material("wood", 0x8A5A32, roughness=0.7)
MAT_SIGN = material("sign_navy", 0x27364A, roughness=0.5)
MAT_GLASS = material("glass_facade", 0x4B7892, roughness=0.28, emission=0x1B3040, emission_strength=0.35)
MAT_GLOW = material("lamp_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_LEAF = [material(f"leaf_{i}", c, roughness=0.85) for i, c in enumerate((0x3F744F, 0x5E9765))]

BMS: dict[str, bmesh.types.BMesh] = {}


def bm_for(mat: bpy.types.Material) -> bmesh.types.BMesh:
    if mat.name not in BMS:
        BMS[mat.name] = bmesh.new()
    return BMS[mat.name]


def to_bl(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def box(mat, w: float, h: float, d: float, x: float, y_bottom: float, z: float, yaw: float = 0.0) -> None:
    bm = bm_for(mat)
    m = (
        Matrix.Translation(to_bl(x, y_bottom + h / 2.0, z))
        @ Matrix.Rotation(yaw, 4, "Z")
        @ Matrix.Diagonal((w, d, h, 1.0))
    )
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def boxc(mat, w: float, h: float, d: float, x: float, y_center: float, z: float, yaw: float = 0.0) -> None:
    box(mat, w, h, d, x, y_center - h / 2.0, z, yaw)


def cyl(mat, rt: float, rb: float, h: float, seg: int, x: float, y_bottom: float, z: float) -> None:
    bm = bm_for(mat)
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=rb, radius2=rt, depth=h,
        matrix=Matrix.Translation(to_bl(x, y_bottom + h / 2.0, z)),
    )
    for v in res["verts"]:
        for f in v.link_faces:
            if len(f.verts) == 4:
                f.smooth = True


def sphere(mat, r: float, x: float, y: float, z: float, subdiv: int = 1, sx: float = 1.0, sy: float = 1.0, sz: float = 1.0) -> None:
    bm = bm_for(mat)
    m = Matrix.Translation(to_bl(x, y, z)) @ Matrix.Diagonal((sx, sz, sy, 1.0))
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.smooth = True


def beam(mat, a, b, radius: float, seg: int = 6) -> None:
    pa = to_bl(*a)
    pb = to_bl(*b)
    delta = pb - pa
    length = delta.length
    if length < 1e-4:
        return
    bm = bm_for(mat)
    m = Matrix.Translation((pa + pb) * 0.5) @ delta.to_track_quat("Z", "Y").to_matrix().to_4x4()
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=radius, radius2=radius, depth=length, matrix=m,
    )
    for v in res["verts"]:
        for f in v.link_faces:
            if len(f.verts) == 4:
                f.smooth = True


def add_mesh(mat, verts, faces, smooth: bool = False) -> None:
    if not faces:
        return
    bm = bm_for(mat)
    bv = [bm.verts.new(to_bl(*v)) for v in verts]
    for face in faces:
        try:
            f = bm.faces.new([bv[i] for i in face])
            f.smooth = smooth
        except ValueError:
            pass


def flat_ring(mat, r_inner: float, r_outer: float, y: float, segments: int = 64) -> None:
    verts, faces = [], []
    for k in range(segments):
        a = (k / segments) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        verts.append((ca * r_inner, y, sa * r_inner))
        verts.append((ca * r_outer, y, sa * r_outer))
    for k in range(segments):
        i0 = k * 2
        i1 = i0 + 1
        j0 = ((k + 1) % segments) * 2
        j1 = j0 + 1
        faces.append((i0, j0, i1))
        faces.append((i1, j0, j1))
    add_mesh(mat, verts, faces)


def prism4(mat, r_bottom: float, r_top: float, y_bottom: float, height: float, x0: float = 0.0, z0: float = 0.0, rot: float = math.pi / 4.0) -> None:
    verts, faces = [], []
    step = math.pi / 2.0
    for k in range(4):
        a0 = rot + k * step
        a1 = a0 + step
        xb0, zb0 = x0 + math.cos(a0) * r_bottom, z0 + math.sin(a0) * r_bottom
        xb1, zb1 = x0 + math.cos(a1) * r_bottom, z0 + math.sin(a1) * r_bottom
        xt0, zt0 = x0 + math.cos(a0) * r_top, z0 + math.sin(a0) * r_top
        xt1, zt1 = x0 + math.cos(a1) * r_top, z0 + math.sin(a1) * r_top
        base = len(verts)
        verts += [(xb0, y_bottom, zb0), (xb1, y_bottom, zb1), (xt1, y_bottom + height, zt1), (xt0, y_bottom + height, zt0)]
        faces += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
    # caps
    for y, r in ((y_bottom, r_bottom), (y_bottom + height, r_top)):
        base = len(verts)
        verts.append((x0, y, z0))
        for k in range(4):
            a = rot + k * step
            verts.append((x0 + math.cos(a) * r, y, z0 + math.sin(a) * r))
        for k in range(4):
            a_i = base + 1 + k
            b_i = base + 1 + (k + 1) % 4
            faces.append((base, a_i, b_i) if y > y_bottom else (base, b_i, a_i))
    add_mesh(mat, verts, faces)


def star_prism(mat, cx: float, cy: float, z_center: float, thickness: float, r_outer: float, r_inner: float) -> None:
    verts = []
    zf = z_center + thickness / 2.0
    zb = z_center - thickness / 2.0
    for z in (zf, zb):
        for i in range(10):
            a = math.pi / 2.0 + i * math.pi / 5.0
            r = r_outer if i % 2 == 0 else r_inner
            verts.append((cx + math.cos(a) * r, cy + math.sin(a) * r, z))
    faces = []
    for i in range(10):
        j = (i + 1) % 10
        faces.append((i, j, 10 + j))
        faces.append((i, 10 + j, 10 + i))
    fc = len(verts)
    verts.append((cx, cy, zf))
    bc = len(verts)
    verts.append((cx, cy, zb))
    for i in range(10):
        j = (i + 1) % 10
        faces.append((fc, i, j))
        faces.append((bc, 10 + j, 10 + i))
    add_mesh(mat, verts, faces)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.4) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD, MAT_LEAF)


def planter(px: float, pz: float, yaw: float, mat_flower, base_y: float = 0.4) -> None:
    box(MAT_GRANITE_D, 2.8, 0.6, 1.4, px, base_y, pz, yaw)
    box(MAT_HEDGE, 2.4, 0.4, 1.0, px, base_y + 0.6, pz, yaw)
    c, s = math.cos(yaw), math.sin(yaw)
    for k in (-1, 0, 1):
        fx = px + k * 0.72 * c
        fz = pz - k * 0.72 * s
        sphere(MAT_HEDGE, 0.36, fx, base_y + 1.04, fz, 2, 1.18, 0.56, 1.12)
        for ox, oz in ((-0.16, 0.08), (0.16, -0.06), (0.0, 0.16)):
            bx = fx + ox * c - oz * s
            bz = fz - ox * s - oz * c
            sphere(mat_flower if k % 2 == 0 else MAT_GOLD, 0.10, bx, base_y + 1.24, bz, 2)


def bench(bx: float, bz: float, side: float) -> None:
    box(MAT_WOOD, 1.0, 0.16, 3.0, bx, 0.82, bz)
    box(MAT_WOOD, 0.16, 0.7, 3.0, bx + side * 0.36, 0.98, bz)
    for lz in (-1.15, 1.15):
        box(MAT_INK, 0.8, 0.45, 0.16, bx, 0.4, bz + lz)


def lantern(x: float, y: float, z: float, r: float = 0.3) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.12, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.1, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.025, 0.025, 0.5, 4, x, y + r * 1.35, z)


def flag_wave(mat, x0: float, y_bottom: float, z: float, width: float, height: float, direction: float = 1.0) -> None:
    verts, faces = [], []
    for i in range(5):
        u = i / 4.0
        x = x0 + direction * u * width
        wave = math.sin(u * math.pi * 1.7) * 0.28
        verts.append((x, y_bottom + height, z + wave))
        verts.append((x, y_bottom, z + wave))
    for i in range(4):
        a = i * 2
        b = a + 1
        c = a + 2
        d = c + 1
        faces.append((a, c, b) if direction > 0 else (a, b, c))
        faces.append((b, c, d) if direction > 0 else (b, d, c))
    add_mesh(mat, verts, faces, smooth=True)


def balustrade_rect(w: float, d: float, y: float, x0: float = 0.0, z0: float = 0.0, h: float = 0.78, skip_front: bool = False) -> None:
    edges = [
        (x0 - w / 2, z0 - d / 2, x0 + w / 2, z0 - d / 2, True),
        (x0 - w / 2, z0 + d / 2, x0 + w / 2, z0 + d / 2, not skip_front),
        (x0 - w / 2, z0 - d / 2, x0 - w / 2, z0 + d / 2, True),
        (x0 + w / 2, z0 - d / 2, x0 + w / 2, z0 + d / 2, True),
    ]
    for xa, za, xb, zb, keep in edges:
        if not keep:
            continue
        length = math.hypot(xb - xa, zb - za)
        horizontal = abs(zb - za) < 1e-4
        cx, cz = (xa + xb) / 2.0, (za + zb) / 2.0
        for ry, thick, deep in ((h - 0.08, 0.14, 0.24), (0.2, 0.12, 0.18)):
            if horizontal:
                boxc(MAT_WHITE, length, thick, deep, cx, y + ry, cz)
            else:
                boxc(MAT_WHITE, deep, thick, length, cx, y + ry, cz)
        posts = max(2, int(round(length / 2.7)) + 1)
        for i in range(posts):
            t = i / (posts - 1)
            px, pz = xa + (xb - xa) * t, za + (zb - za) * t
            box(MAT_WHITE, 0.26, h, 0.26, px, y, pz)
            box(MAT_GRANITE_L, 0.36, 0.12, 0.36, px, y + h, pz)
            sphere(MAT_GOLD, 0.09, px, y + h + 0.2, pz, 1)
        slats = max(3, int(round(length / 0.72)))
        for i in range(1, slats):
            t = i / slats
            px, pz = xa + (xb - xa) * t, za + (zb - za) * t
            if horizontal:
                box(MAT_WHITE, 0.12, h - 0.2, 0.14, px, y + 0.22, pz)
            else:
                box(MAT_WHITE, 0.14, h - 0.2, 0.12, px, y + 0.22, pz)


def stairs(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        top = top_y - rise * i
        box(MAT_GRANITE_M if width <= 12 else MAT_GRANITE_L, width, top - base_y, run + 0.02, 0.0, base_y, z_edge + run * (i + 0.5))


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- square paving & circular plaza ----------
    box(MAT_PLAZA, 230.0, 0.4, 190.0, 0.0, 0.0, 0.0)
    cyl(MAT_PLAZA_LIGHT, 46.0, 46.0, 0.12, 72, 0.0, 0.4, 0.0)
    for ri, ro in ((30.0, 32.5), (17.0, 19.0), (34.0, 35.2), (43.8, 45.0)):
        flat_ring(MAT_PLAZA_TRIM, ri, ro, 0.545, 72)
    box(MAT_PATH, 9.0, 0.08, 180.0, 0.0, 0.4, 0.0)
    box(MAT_PATH, 220.0, 0.08, 9.0, 0.0, 0.4, 0.0)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 8.0
        box(MAT_PLAZA_TRIM, 0.9, 0.055, 13.0, math.cos(a) * 25.5, 0.535, math.sin(a) * 25.5, yaw=-a + math.pi / 2.0)
    # subtle outer paving joints
    for i in range(16):
        a = (i / 16.0) * math.pi * 2.0
        box(MAT_PLAZA_TRIM, 0.25, 0.025, 34.0, math.cos(a) * 62.0, 0.405, math.sin(a) * 62.0, yaw=-a + math.pi / 2.0)

    # ---------- four lawn parterres ----------
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * 62.0, sz * 48.0
            box(MAT_LAWN_CURB, 46.0, 0.28, 30.0, px, 0.4, pz)
            box(MAT_GRANITE_L, 46.4, 0.12, 30.4, px, 0.68, pz)
            box(MAT_LAWN, 42.0, 0.22, 26.0, px, 0.76, pz)
            # mowing stripes
            for k in range(-3, 4):
                if k % 2 == 0:
                    box(MAT_LAWN_DARK, 42.0, 0.025, 2.4, px, 0.98, pz + k * 3.0)
            for hx, hz, hw, hd in ((0.0, 12.4, 42.0, 1.2), (0.0, -12.4, 42.0, 1.2), (20.4, 0.0, 1.2, 26.0), (-20.4, 0.0, 1.2, 26.0)):
                box(MAT_HEDGE, hw, 0.72, hd, px + hx, 0.98, pz + hz)
            for i in range(-2, 3):
                cx = px + i * 7.0
                sphere(MAT_HEDGE, 0.96, cx, 1.02, pz, 2, 1.28, 0.52, 1.12)
                for ox, oz in ((-0.48, 0.24), (0.48, -0.2), (0.0, -0.44), (0.08, 0.38)):
                    sphere(MAT_FLAG if i % 2 else MAT_GOLD, 0.16, cx + ox, 1.42, pz + oz, 2)
            for k in range(-3, 4):
                for zf in (-1, 1):
                    cx = px + k * 5.6
                    cz = pz + zf * 5.4
                    sphere(MAT_HEDGE, 0.58, cx, 0.98, cz, 2, 1.22, 0.50, 1.08)
                    for ox, oz in ((-0.22, 0.10), (0.22, -0.08)):
                        sphere(MAT_FLAG if k % 2 else MAT_GOLD, 0.12, cx + ox, 1.24, cz + oz, 2)
            tree(px + sx * 17.0, pz, 0.85, 0.9)
            tree(px - sx * 17.0, pz + sz * 10.0, 0.8, 0.9)
            tree(px + sx * 10.0, pz - sz * 10.0, 0.8, 0.9)
    for tx, tz in ((-36.0, 30.0), (36.0, 30.0), (-36.0, -30.0), (36.0, -30.0)):
        tree(tx, tz, 0.85, 0.4)

    # ---------- stepped podium with relief frieze and stairs ----------
    box(MAT_GRANITE_D, 42.0, 1.2, 30.0, 0.0, 0.4, 0.0)
    box(MAT_GRANITE_M, 36.0, 1.4, 24.0, 0.0, 1.6, 0.0)
    box(MAT_GRANITE_L, 26.0, 2.2, 14.0, 0.0, 3.0, 0.0)
    box(MAT_GRANITE_M, 26.3, 0.2, 14.3, 0.0, 5.0, 0.0)
    stairs(12.0, 8, 0.4, 1.6, 15.0, 0.8)
    stairs(20.0, 7, 1.6, 3.0, 12.0, 0.8)
    balustrade_rect(41.4, 29.4, 1.6, 0.0, 0.0, 0.72, skip_front=True)
    balustrade_rect(35.4, 23.4, 3.0, 0.0, 0.0, 0.85, skip_front=True)
    for sx in (-1, 1):
        for px in (10.8, 13.8, 16.8):
            box(MAT_WHITE, 0.22, 0.88, 0.22, sx * px, 3.0, 11.65)
            sphere(MAT_GOLD, 0.08, sx * px, 4.0, 11.65, 1)
        for ry in (0.34, 0.85):
            box(MAT_WHITE, 7.0, 0.13, 0.2, sx * 13.8, 3.0 + ry, 11.65)
    # Dignified framed bronze relief frieze band around upper podium front/back and sides
    for zf in (1, -1):
        box(MAT_RELIEF_D, 23.4, 1.82, 0.24, 0.0, 3.28, zf * 7.06)
        box(MAT_GOLD, 23.5, 0.10, 0.28, 0.0, 5.02, zf * 7.09)
        box(MAT_GOLD, 23.5, 0.10, 0.28, 0.0, 3.26, zf * 7.09)
        for i in range(-4, 5):
            px = i * 2.5
            box(MAT_RELIEF if i % 2 else MAT_RELIEF_L, 1.92, 1.24, 0.12, px, 3.57, zf * 7.16)
            box(MAT_GOLD, 2.02, 0.07, 0.16, px, 4.78, zf * 7.18)
            box(MAT_GOLD, 2.02, 0.07, 0.16, px, 3.54, zf * 7.18)
            # Low-relief horizontal base band + rhythmic figure silhouettes (no polka-dot spheres)
            box(MAT_RELIEF_D, 1.72, 0.14, 0.15, px, 3.68, zf * 7.20)
            for fx, fh in ((-0.52, 0.62), (-0.18, 0.78), (0.16, 0.72), (0.48, 0.58)):
                box(MAT_RELIEF_D if i % 2 else MAT_RELIEF, 0.20, fh, 0.15, px + fx, 3.82, zf * 7.21)
                sphere(MAT_RELIEF_D if i % 2 else MAT_RELIEF, 0.095, px + fx, 3.82 + fh + 0.09, zf * 7.21, 1, 0.9, 1.0, 0.45)
            # Divider pilaster
            if i < 4:
                box(MAT_GRANITE_M, 0.28, 1.56, 0.20, px + 1.25, 3.42, zf * 7.16)
    for sx in (-1, 1):
        box(MAT_RELIEF_D, 0.24, 1.82, 10.2, sx * 13.06, 3.28, 0.0)
        box(MAT_GOLD, 0.28, 0.10, 10.3, sx * 13.09, 5.02, 0.0)
        box(MAT_GOLD, 0.28, 0.10, 10.3, sx * 13.09, 3.26, 0.0)
        for i in range(-3, 4):
            pz = i * 1.32
            box(MAT_RELIEF if i % 2 else MAT_RELIEF_L, 0.12, 1.24, 1.08, sx * 13.16, 3.57, pz)
            box(MAT_RELIEF_D, 0.15, 0.14, 0.92, sx * 13.20, 3.68, pz)
            for fz, fh in ((-0.26, 0.66), (0.04, 0.76), (0.30, 0.60)):
                box(MAT_RELIEF_D, 0.15, fh, 0.16, sx * 13.21, 3.82, pz + fz)

    # ---------- pedestal blocks & bronze relief panels ----------
    box(MAT_GRANITE_L, 9.0, 3.2, 7.0, 0.0, 5.2, 0.0)
    box(MAT_GRANITE_M, 9.3, 0.24, 7.3, 0.0, 8.2, 0.0)
    box(MAT_GRANITE_M, 6.0, 3.6, 5.2, 0.0, 8.4, 0.0)
    box(MAT_GRANITE_L, 6.28, 0.2, 5.48, 0.0, 11.8, 0.0)
    for zf in (1, -1):
        for i in range(-2, 3):
            box(MAT_GRANITE_M, 0.9, 2.4, 0.2, i * 1.6, 5.6, zf * 3.52)
        box(MAT_RELIEF_D, 5.3, 2.0, 0.2, 0.0, 9.2, zf * 2.62)
        for i in range(-2, 3):
            box(MAT_RELIEF if i % 2 else MAT_RELIEF_L, 0.78, 1.38, 0.14, i * 1.0, 9.5, zf * 2.74)
            sphere(MAT_RELIEF_D, 0.24, i * 1.0, 10.0, zf * 2.76, 1, 1.0, 0.85, 0.4)
            box(MAT_RELIEF_D, 0.36, 0.42, 0.12, i * 1.0 + 0.28, 9.6, zf * 2.76)
    for sx in (-1, 1):
        box(MAT_RELIEF_D, 0.2, 2.0, 4.3, sx * 3.02, 9.2, 0.0)
        for i in range(-1, 2):
            box(MAT_RELIEF if i % 2 else MAT_RELIEF_L, 0.14, 1.38, 1.05, sx * 3.12, 9.5, i * 1.25)
            sphere(MAT_RELIEF_D, 0.22, sx * 3.14, 9.98, i * 1.25, 1, 0.4, 0.85, 1.0)

    # ---------- tapered granite shaft ----------
    sections = ((5.4, 9.6, 12.0), (5.0, 9.0, 21.6), (4.6, 8.4, 30.6))
    for idx, (w, h, sy) in enumerate(sections):
        box(MAT_GRANITE_L, w, h, w, 0.0, sy, 0.0)
        box(MAT_GRANITE_M, w + 0.16, 0.26, w + 0.16, 0.0, sy + 0.12, 0.0)
        box(MAT_GRANITE_M, w + 0.25, 0.26, w + 0.25, 0.0, sy + h - 0.26, 0.0)
        for sx in (-1, 1):
            for off in (-w * 0.26, 0.0, w * 0.26):
                box(MAT_GRANITE_M, 0.14, h - 1.2, 0.42, sx * (w / 2.0 + 0.03), sy + 0.6, off)
        for zf in (1, -1):
            box(MAT_MARBLE, w * 0.56, h - 1.8, 0.2, 0.0, sy + 0.9, zf * (w / 2.0 + 0.1))
            box(MAT_GRANITE_M, w * 0.58, 0.14, 0.24, 0.0, sy + 0.86, zf * (w / 2.0 + 0.12))
            box(MAT_GRANITE_M, w * 0.58, 0.14, 0.24, 0.0, sy + h - 1.04, zf * (w / 2.0 + 0.12))
        # corner pilasters
        for sx in (-1, 1):
            for sz in (-1, 1):
                box(MAT_GRANITE_M, 0.34, h, 0.34, sx * (w / 2.0 - 0.17), sy, sz * (w / 2.0 - 0.17))
    # vertical marble inscription panel (real calligraphy texture applied in landmarkSignage.ts)
    # red-star badges on front and back
    for zf in (1, -1):
        box(MAT_GRANITE_M, 3.3, 3.0, 0.3, 0.0, 36.0, zf * 2.46)
        star_prism(MAT_GOLD, 0.0, 37.5, zf * 2.76, 0.22, 1.15, 0.48)

    # ---------- capital, top sculpture, flag and antenna ----------
    box(MAT_GRANITE_M, 6.0, 0.9, 6.0, 0.0, 39.0, 0.0)
    box(MAT_GRANITE_L, 5.2, 0.8, 5.2, 0.0, 39.9, 0.0)
    for zf in (1, -1):
        for i in range(-1, 2):
            box(MAT_GRANITE_D, 1.1, 0.45, 0.3, i * 1.6, 39.15, zf * 3.02)
    box(MAT_GRANITE_L, 3.8, 3.0, 3.8, 0.0, 40.7, 0.0)
    box(MAT_GRANITE_M, 2.8, 2.0, 2.8, 0.0, 43.7, 0.0)
    prism4(MAT_GRANITE_L, 2.0, 0.8, 45.7, 2.0)
    box(MAT_GRANITE_M, 0.82, 0.16, 0.82, 0.0, 47.72, 0.0)
    for zf in (1, -1):
        for bx in (-1.1, 1.1):
            box(MAT_GRANITE_M, 0.7, 0.5, 0.3, bx, 41.4, zf * 1.95)
        box(MAT_GRANITE_M, 1.2, 0.4, 0.34, 0.0, 41.6, zf * 1.95)
    # folded red flag sculpture on the upper side (four layered curved panels)
    flag_cols = [MAT_FLAG, MAT_FLAG_D, MAT_FLAG_L, MAT_FLAG]
    for k in range(4):
        w = 1.5 - k * 0.14
        h = 4.6 - k * 0.4
        # custom slanted panel
        cx = 1.0 + k * 0.26
        cy = 42.4 + k * 0.18 + h / 2.0
        cz = -0.34 + k * 0.28
        shear = 0.45 + k * 0.08
        verts = [
            (cx - w / 2.0, cy - h / 2.0, cz), (cx + w / 2.0, cy - h / 2.0, cz),
            (cx + w / 2.0 + shear, cy + h / 2.0, cz), (cx - w / 2.0 + shear, cy + h / 2.0, cz),
        ]
        verts_b = [(x, y, z - 0.18) for x, y, z in verts]
        allv = verts + verts_b
        faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        add_mesh(flag_cols[k], allv, faces)
    cyl(MAT_INK, 0.06, 0.11, 5.9, 8, 0.0, 47.7, 0.0)
    sphere(MAT_GOLD, 0.16, 0.0, 53.6, 0.0, 2)
    star_prism(MAT_GOLD, 1.55, 44.2, 0.76, 0.1, 0.52, 0.22)
    for fx in (-0.28, 0.28):
        box(MAT_GOLD, 0.42, 0.14, 0.14, 1.55 + fx, 45.35, 0.76)

    # ---------- north flag platform (z=-86) with five poles ----------
    box(MAT_GRANITE_L, 48.0, 0.8, 8.0, 0.0, 0.4, -86.0)
    box(MAT_GRANITE_M, 48.3, 0.16, 8.3, 0.0, 1.2, -86.0)
    stairs(16.0, 2, 0.4, 1.2, -82.0, 1.0)
    balustrade_rect(47.0, 7.4, 1.2, 0.0, -86.0, 0.7, skip_front=True)
    for i in range(-2, 3):
        fx = i * 9.0
        cyl(MAT_STEEL, 0.1, 0.15, 14.0, 8, fx, 1.2, -86.0)
        sphere(MAT_GOLD, 0.18, fx, 15.35, -86.0, 1)

    # ---------- underground mall entrances ----------
    for sx in (-1, 1):
        for sz in (-1, 1):
            ex, ez = sx * 42.0, sz * 30.0
            box(MAT_GLASS, 8.4, 2.8, 5.2, ex, 0.4, ez)
            for k in range(-2, 3):
                box(MAT_STEEL, 0.14, 2.8, 0.18, ex + k * 1.7, 0.4, ez + 2.64)
            for ry in (1.2, 2.0, 2.8):
                box(MAT_STEEL, 8.5, 0.12, 0.2, ex, 0.4 + ry, ez + 2.64)
            box(MAT_GRANITE_M, 10.4, 0.45, 7.2, ex, 3.1, ez)
            box(MAT_GRANITE_L, 10.6, 0.16, 7.4, ex, 3.55, ez)
            box(MAT_SIGN, 4.2, 0.55, 0.22, ex, 2.55, ez + 2.7)
            for k in (-1, 0, 1):
                box(MAT_GOLD, 0.7, 0.35, 0.26, ex + k * 1.2, 2.65, ez + 2.74)
            for px in (-4.6, 4.6):
                for pz in (-2.8, 2.8):
                    cyl(MAT_GRANITE_M, 0.18, 0.22, 2.8, 6, ex + px, 0.4, ez + pz)

    # ---------- outer ring planters ----------
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0
        planter(math.cos(a) * 50.2, math.sin(a) * 50.2, -a + math.pi / 2.0, MAT_FLAG, 0.4)

    # ---------- south entrance stele & honour flags ----------
    box(MAT_INK, 14.0, 2.6, 1.4, 0.0, 0.4, 88.0)
    box(MAT_GRANITE_M, 14.3, 0.2, 1.7, 0.0, 0.3, 88.0)
    box(MAT_SIGN, 11.5, 1.6, 0.26, 0.0, 1.1, 88.76)
    for sx in (-1, 1):
        cyl(MAT_STEEL, 0.12, 0.18, 12.5, 8, sx * 24.0, 0.4, 80.0)
        sphere(MAT_GOLD, 0.22, sx * 24.0, 12.95, 80.0, 1)
    for fx in (-17.0, -9.0, 9.0, 17.0):
        cyl(MAT_STEEL, 0.09, 0.14, 10.5, 8, fx, 0.4, 83.0)
        sphere(MAT_GOLD, 0.18, fx, 10.9, 83.0, 1)

    # ---------- inner/outer lamp posts ----------
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 8.0
        lx, lz = math.cos(a) * 41.0, math.sin(a) * 41.0
        cyl(MAT_GRANITE_D, 0.3, 0.4, 0.22, 8, lx, 0.5, lz)
        cyl(MAT_INK, 0.16, 0.24, 5.2, 8, lx, 0.5, lz)
        sphere(MAT_GLOW, 0.52, lx, 5.9, lz, 2)
        lantern(lx - math.cos(a) * 0.75, 5.15, lz - math.sin(a) * 0.75, 0.3)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0
        lx, lz = math.cos(a) * 55.0, math.sin(a) * 55.0
        cyl(MAT_INK, 0.14, 0.2, 4.2, 8, lx, 0.5, lz)
        sphere(MAT_GLOW, 0.42, lx, 5.15, lz, 2)

    # ---------- cross path trees, benches ----------
    for tx, tz in ((-11.0, -56.0), (11.0, -56.0), (-11.0, 56.0), (11.0, 56.0), (-46.0, -11.0), (46.0, -11.0), (-46.0, 11.0), (46.0, 11.0)):
        tree(tx, tz, 0.85, 0.4)
    for bx in (-11.5, 11.5):
        side = 1.0 if bx < 0 else -1.0
        for bz in (-42.0, -22.0, 22.0, 42.0):
            bench(bx, bz, side)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "square_paving": 9.0,
        "plaza_light": 8.0,
        "granite_light": 6.5,
        "granite_dark": 5.5,
    }
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(216, 208, 192), tag="by_plaza", rows_n=6, cols_n=6, include_norm=True),
        normal_strength=0.62,
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA_LIGHT,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(230, 223, 208), tag="by_light", rows_n=6, cols_n=6, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_GRANITE_L,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(202, 196, 182), tag="by_shaft", rows_n=8, cols_n=4, include_norm=True),
        normal_strength=0.72,
    )
    pbr_textures.wire_pbr_maps(
        MAT_GRANITE_D,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(142, 138, 128), tag="by_plinth", rows_n=6, cols_n=4, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"bayi_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"bayi_{name}", me)
        scene.collection.objects.link(ob)
        mesh_objects.append(ob)
    bpy.context.view_layer.update()

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_tangents=False,
        export_normals=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        use_selection=False,
    )
    summary = {
        "asset": "lm_bayi_square",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("BAYI_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
