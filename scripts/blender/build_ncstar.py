"""Build 南昌之星 (Nanchang Star Ferris Wheel) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_ncstar.py

Game convention: metres, +y up, +z front. Wheel plane lies in XY, hub at y=84.5 m, wheel
radius 73 m, total height about 160 m, 60 colourful cabins. Rotating geometry is parented
under a single glTF node named ``wheel`` (hub pivot); the engine binds it to
``userData.wheel`` and spins ``rotation.z`` as before.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_nc_star.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

HUB_Y = 84.5
RADIUS = 73.0


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b))


MATERIALS: dict[str, bpy.types.Material] = {}


def material(
    name: str, color: int, *, roughness: float = 0.75, metallic: float = 0.0,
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


MAT_PLAZA = material("plaza_stone", 0xE0D8C8, roughness=0.92)
MAT_STONE_TRIM = material("stone_trim", 0xC9C0AD, roughness=0.9)
MAT_STONE_LIGHT = material("stone_light", 0xD3C9B5, roughness=0.88)
MAT_STONE_DARK = material("stone_dark", 0xBDB4A0, roughness=0.9)
MAT_WALL = material("terminal_wall", 0xECE6D8, roughness=0.85)
MAT_CANOPY = material("canopy_white", 0xF3EFE3, roughness=0.8)
MAT_GLASS_FACADE = material("glass_facade", 0x5A86A0, roughness=0.3, emission=0x223544, emission_strength=0.35)
MAT_GLASS_DARK = material("glass_dark", 0x2F4F63, roughness=0.35, emission=0x142330, emission_strength=0.3)
MAT_GLASS_PALE = material("glass_pale", 0x9FC0D8, roughness=0.3, emission=0x3A5668, emission_strength=0.55)
MAT_WINDOW_WARM = material("window_warm", 0xF0C878, roughness=0.45, emission=0xD9A94E, emission_strength=0.7)
MAT_STEEL = material("steel", 0xC9D1D8, roughness=0.42, metallic=0.35)
MAT_STEEL_DARK = material("steel_dark", 0x5C646C, roughness=0.5, metallic=0.35)
MAT_RED = material("accent_red", 0xC8402E, roughness=0.55, emission=0x7A2A20, emission_strength=0.35)
MAT_RED_DARK = material("accent_red_dark", 0x9C3527, roughness=0.62)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.4, emission=0x6A5216, emission_strength=0.3)
MAT_JADE = material("cabin_jade", 0x0F7A6A, roughness=0.55, emission=0x1C4A42, emission_strength=0.35)
MAT_CREAM = material("cabin_cream", 0xF1ECE0, roughness=0.55, emission=0x4A4A3A, emission_strength=0.22)
MAT_CABIN_TRIM = material("cabin_trim", 0x3A4249, roughness=0.55)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.2)
MAT_WOOD = material("wood", 0x8A5A32, roughness=0.7)
MAT_LEAF = material("leaf_green", 0x4F865C, roughness=0.85)
MAT_BULB_WARM = material("bulb_warm", 0xFFF0C8, roughness=0.4, emission=0xE8B24A, emission_strength=1.0)
MAT_BULB_WHITE = material("bulb_white", 0xFFFFFF, roughness=0.4, emission=0xBFD8FF, emission_strength=0.95)
MAT_BULB_RED = material("bulb_red", 0xFF6B5A, roughness=0.4, emission=0xC8382C, emission_strength=1.0)
MAT_SIGN = material("sign_navy", 0x27364A, roughness=0.5)
MAT_PLAZA_GLOW = material("plaza_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.85)

SCOPE = "base"
BMS: dict[str, bmesh.types.BMesh] = {}
BM_INFO: dict[str, tuple[bpy.types.Material, str]] = {}


def use_scope(scope: str) -> None:
    global SCOPE
    SCOPE = scope


def bm_for(mat: bpy.types.Material) -> bmesh.types.BMesh:
    key = f"{SCOPE}:{mat.name}"
    if key not in BMS:
        BMS[key] = bmesh.new()
        BM_INFO[key] = (mat, SCOPE)
    return BMS[key]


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


def sphere(mat, r: float, x: float, y: float, z: float, subdiv: int = 1) -> None:
    bm = bm_for(mat)
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r, matrix=Matrix.Translation(to_bl(x, y, z)))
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


def torus(mat, major: float, minor: float, z: float = 0.0, *, y0: float = 0.0, seg_major: int = 96, seg_minor: int = 8) -> None:
    verts = []
    faces = []
    for i in range(seg_major):
        a = (i / seg_major) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        for j in range(seg_minor):
            b = (j / seg_minor) * math.pi * 2.0
            rr = major + minor * math.cos(b)
            verts.append((ca * rr, y0 + sa * rr, z + minor * math.sin(b)))
    for i in range(seg_major):
        ni = (i + 1) % seg_major
        for j in range(seg_minor):
            nj = (j + 1) % seg_minor
            a = i * seg_minor + j
            b = ni * seg_minor + j
            c = ni * seg_minor + nj
            d = i * seg_minor + nj
            faces.append((a, b, c))
            faces.append((a, c, d))
    add_mesh(mat, verts, faces, smooth=True)


def flat_ring(mat, r_inner: float, r_outer: float, y: float, segments: int = 48) -> None:
    verts = []
    faces = []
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


def star_prism(mat, cx: float, cy: float, z_front: float, z_back: float, r_outer: float, r_inner: float) -> None:
    verts = []
    for z in (z_front, z_back):
        for i in range(10):
            a = math.pi / 2.0 + i * math.pi / 5.0
            r = r_outer if i % 2 == 0 else r_inner
            verts.append((cx + math.cos(a) * r, cy + math.sin(a) * r, z))
    faces = []
    for i in range(10):
        j = (i + 1) % 10
        faces.append((i, j, 10 + j))
        faces.append((i, 10 + j, 10 + i))
    # front/back fans
    front_c = len(verts)
    verts.append((cx, cy, z_front))
    back_c = len(verts)
    verts.append((cx, cy, z_back))
    for i in range(10):
        j = (i + 1) % 10
        faces.append((front_c, i, j))
        faces.append((back_c, 10 + j, 10 + i))
    add_mesh(mat, verts, faces)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.4) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD, [MAT_LEAF])


def lantern_post(x: float, z: float, base_y: float = 0.4) -> None:
    cyl(MAT_INK, 0.14, 0.22, 4.6, 8, x, base_y, z)
    cyl(MAT_INK, 0.28, 0.20, 0.22, 8, x, base_y + 4.48, z)
    sphere(MAT_PLAZA_GLOW, 0.34, x, base_y + 4.92, z, 2)
    cyl(MAT_GOLD, 0.08, 0.38, 0.18, 10, x, base_y + 5.20, z)


def local_pt(ox: float, oz: float, yaw: float, lx: float, lz: float) -> tuple[float, float]:
    c, s = math.cos(yaw), math.sin(yaw)
    return (ox + lx * c + lz * s, oz - lx * s + lz * c)


def build_base() -> None:
    use_scope("base")
    # ---------- plaza ----------
    cyl(MAT_PLAZA, 30.0, 30.0, 0.4, 48, 0.0, 0.0, 0.0)
    for ri, ro, mat in ((21.0, 24.0, MAT_STONE_TRIM), (15.0, 16.2, MAT_STONE_LIGHT), (10.0, 11.4, MAT_STONE_TRIM)):
        flat_ring(mat, ri, ro, 0.405, 48)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 8.0
        box(MAT_STONE_LIGHT, 0.8, 0.06, 9.6, math.cos(a) * 16.2, 0.41, math.sin(a) * 16.2, yaw=-a + math.pi / 2.0)

    # ---------- terminal building (collider box 32 x 11 x 7.6 at z=25) ----------
    box(MAT_WALL, 32.0, 6.4, 11.0, 0.0, 0.4, 25.0)
    box(MAT_GLASS_FACADE, 28.0, 3.0, 0.3, 0.0, 1.8, 19.45)
    for i in range(-6, 7):
        box(MAT_STEEL, 0.18, 3.1, 0.36, i * 2.2, 1.75, 19.42)
    box(MAT_WALL, 28.2, 0.32, 0.4, 0.0, 4.8, 19.42)
    box(MAT_WALL, 32.6, 0.5, 11.6, 0.0, 6.8, 25.0)
    # layered arched canopy
    box(MAT_CANOPY, 34.0, 0.5, 9.8, 0.0, 7.15, 24.6)
    box(MAT_CANOPY, 18.0, 0.6, 10.2, 0.0, 7.55, 25.2)
    for sx in (-1, 1):
        box(MAT_CANOPY, 10.0, 0.42, 9.6, sx * 12.6, 7.38, 24.9)
    box(MAT_GLASS_FACADE, 26.0, 0.25, 5.5, 0.0, 8.1, 26.5)
    box(MAT_PLAZA_GLOW, 33.6, 0.1, 0.16, 0.0, 7.05, 19.8)
    for sx in (-1, 1):
        box(MAT_PLAZA_GLOW, 0.16, 0.1, 9.6, sx * 17.05, 7.05, 24.6)
    for px in (-15.0, -5.0, 5.0, 15.0):
        cyl(MAT_WALL, 0.32, 0.38, 6.4, 10, px, 0.4, 19.8)
    box(MAT_GLASS_DARK, 12.0, 4.2, 0.4, 0.0, 1.5, 19.5)
    box(MAT_GLASS_FACADE, 10.6, 3.4, 0.14, 0.0, 1.9, 19.26)
    for gx in (-3.4, -1.7, 0.0, 1.7, 3.4):
        box(MAT_STEEL, 0.12, 3.4, 0.16, gx, 1.9, 19.2)
    box(MAT_SIGN, 8.4, 1.5, 0.3, 0.0, 6.2, 19.35)
    # red-gold ticket arch
    for sx in (-1, 1):
        box(MAT_RED, 0.5, 5.0, 0.6, sx * 7.2, 0.4, 19.1)
        box(MAT_STONE_LIGHT, 0.8, 0.35, 0.9, sx * 7.2, 0.4, 19.1)
    box(MAT_GOLD, 15.4, 0.5, 0.7, 0.0, 5.3, 19.1)
    # mirrored ticket kiosks
    for sx in (-1, 1):
        box(MAT_WALL, 4.4, 2.9, 3.2, sx * 19.0, 0.4, 17.5)
        box(MAT_RED, 5.4, 0.4, 4.2, sx * 19.0, 3.3, 17.5)
        box(MAT_SIGN, 3.0, 1.6, 0.2, sx * 19.0, 1.2, 15.8)
        for i in (-1, 0, 1):
            box(MAT_GOLD, 0.5, 0.6, 0.24, sx * 19.0 + i * 0.8, 1.4, 15.75)
    # waiting canopies and queue railings (posts match collider circles)
    for sx in (-1, 1):
        cx = sx * 11.5
        for ox in (-1.5, 1.5):
            for oz in (-1.2, 1.2):
                cyl(MAT_STEEL, 0.07, 0.09, 2.6, 6, cx + ox, 0.4, 15.4 + oz)
        box(MAT_RED if sx > 0 else MAT_JADE, 3.8, 0.22, 3.2, cx, 3.0, 15.4)
        box(MAT_CANOPY, 3.9, 0.1, 0.16, cx, 3.22, 15.4)
    for rz in (16.2, 14.7):
        for k in range(-5, 6):
            cyl(MAT_STEEL, 0.08, 0.08, 1.0, 5, k * 1.1, 0.4, rz)
        box(MAT_STEEL, 11.4, 0.09, 0.09, 0.0, 1.35, rz)

    # ---------- east riverside boardwalk (collider box x=37.5, w=10, d=50) ----------
    box(MAT_STONE_LIGHT, 10.0, 0.4, 50.0, 37.5, 0.0, 0.0)
    box(MAT_STONE_TRIM, 2.4, 0.22, 22.0, 31.8, 0.2, 0.0)
    # railing along x=42.4
    for rz0 in range(-24, 25, 2):
        box(MAT_CANOPY, 0.16, 1.0, 0.16, 42.4, 0.4, rz0)
        if rz0 % 4 == 0:
            sphere(MAT_GOLD, 0.1, 42.4, 1.52, rz0, 1)
    for ry in (0.86, 1.34):
        box(MAT_CANOPY, 0.16, 0.12, 49.0, 42.4, ry, 0.0)
    for bz in (-20, -10, 0, 10, 20):
        cyl(MAT_INK, 0.14, 0.22, 5.0, 8, 40.8, 0.4, bz)
        sphere(MAT_GOLD, 0.42, 40.8, 5.7, bz, 2)
    for bz in (-15, -5, 5, 15):
        box(MAT_WOOD, 2.8, 0.18, 0.8, 36.6, 0.62, bz)
        for lx in (-1.1, 1.1):
            box(MAT_INK, 0.16, 0.48, 0.7, 36.6 + lx, 0.4, bz)
    for i in range(12):
        sphere(MAT_PLAZA_GLOW, 0.16, 42.4, 1.55, -22 + i * 4, 1)

    # ---------- south entrance gateway at z=33 ----------
    box(MAT_STONE_LIGHT, 28.0, 0.3, 8.0, 0.0, 0.0, 33.0)
    for sx in (-1, 1):
        px = sx * 9.2
        box(MAT_CANOPY, 2.4, 8.4, 2.4, px, 0.35, 33.0)
        box(MAT_STONE_LIGHT, 2.8, 1.2, 2.8, px, 0.35, 33.0)
        box(MAT_STONE_LIGHT, 2.8, 0.55, 2.8, px, 8.2, 33.0)
        sphere(MAT_GOLD, 0.4, px, 9.15, 33.0, 2)
        cyl(MAT_STEEL, 0.08, 0.12, 10.0, 6, px, 1.55, 33.0)
        box(MAT_RED, 1.5, 3.6, 0.12, px, 2.9, 34.28)
        for k in range(3):
            box(MAT_GOLD, 0.85, 0.62, 0.16, px, 3.55 + k * 0.92, 34.3)
    box(MAT_WALL, 20.6, 1.5, 2.6, 0.0, 8.3, 33.0)
    box(MAT_SIGN, 11.5, 1.7, 0.3, 0.0, 8.2, 34.35)
    # gateway flower beds and info boards
    for sx in (-1, 1):
        box(MAT_STONE_DARK, 3.4, 0.55, 2.0, sx * 14.5, 0.35, 30.5)
        box(MAT_LEAF, 3.0, 0.45, 1.6, sx * 14.5, 0.9, 30.5)
        for ox in (-0.75, 0.0, 0.75):
            sphere(MAT_LEAF, 0.42, sx * 14.5 + ox, 1.38, 30.5, 2)
            sphere(MAT_RED if ox == 0 else MAT_GOLD, 0.10, sx * 14.5 + ox, 1.80, 30.5, 2)
        box(MAT_STONE_DARK, 3.2, 0.55, 2.2, sx * 5.6, 0.35, 29.5)
        box(MAT_LEAF, 2.8, 0.45, 1.8, sx * 5.6, 0.9, 29.5)
        for ox in (-0.72, 0.0, 0.72):
            sphere(MAT_LEAF, 0.42, sx * 5.6 + ox, 1.38, 29.5, 2)
            sphere(MAT_GOLD if ox == 0 else MAT_RED, 0.10, sx * 5.6 + ox, 1.80, 29.5, 2)
        # Framed park guide signboard with cream map/text panel and gold header
        box(MAT_SIGN, 2.8, 1.5, 0.2, sx * 4.4, 1.7, 31.5)
        box(MAT_GOLD, 2.9, 0.08, 0.24, sx * 4.4, 3.16, 31.5)
        box(MAT_GOLD, 2.9, 0.08, 0.24, sx * 4.4, 1.66, 31.5)
        box(MAT_STONE_LIGHT, 2.38, 1.04, 0.06, sx * 4.4, 1.94, 31.60)
        box(MAT_GOLD, 2.1, 0.14, 0.08, sx * 4.4, 2.74, 31.62)
        for ry in (2.52, 2.34, 2.16):
            box(MAT_STONE_DARK, 1.85, 0.06, 0.08, sx * 4.4, ry, 31.62)
        for k in (-1.1, 1.1):
            box(MAT_STEEL_DARK, 0.16, 1.7, 0.16, sx * 4.4 + k, 0.35, 31.5)
    # standing 南昌之星 sign
    box(MAT_SIGN, 7.2, 1.8, 0.4, 13.0, 0.4, 20.5)
    for i in (-1, 0, 1):
        box(MAT_GOLD, 1.4, 1.05, 0.45, 13.0 + i * 2.0, 0.8, 20.53)
    cyl(MAT_INK, 0.16, 0.24, 4.6, 8, 10.2, 0.4, 20.5)
    cyl(MAT_INK, 0.16, 0.24, 4.6, 8, 15.8, 0.4, 20.5)
    # terminal roof flag poles (waving PRC flag planes added in landmarkSignage.ts)
    for sx in (-1, 1):
        cyl(MAT_STEEL, 0.08, 0.14, 6.5, 6, sx * 15.5, 7.5, 26.5)

    # ---------- four flower urns and four benches ----------
    for k in range(4):
        a = math.pi / 4.0 + k * math.pi / 2.0
        ux, uz = math.cos(a) * 23.5, math.sin(a) * 23.5
        yaw = -a + math.pi / 2.0
        box(MAT_STONE_DARK, 2.0, 0.45, 2.0, ux, 0.42, uz, yaw)
        cyl(MAT_STONE_LIGHT, 0.72, 0.52, 0.9, 10, ux, 0.87, uz)
        cyl(MAT_STONE_LIGHT, 0.80, 0.74, 0.12, 10, ux, 1.70, uz)
        # Layered multi-lobe shrub instead of single lollipop sphere + egg
        sphere(MAT_LEAF, 0.48, ux, 1.92, uz, 1)
        for ox, oz, sc in ((-0.30, 0.22, 0.30), (0.30, -0.20, 0.28), (0.06, 0.28, 0.26), (-0.18, -0.26, 0.27)):
            sphere(MAT_LEAF, sc, ux + ox, 2.04, uz + oz, 1)
        sphere(MAT_RED if k % 2 else MAT_GOLD, 0.10, ux + 0.20, 2.26, uz + 0.14, 1)
        sphere(MAT_GOLD if k % 2 else MAT_RED, 0.085, ux - 0.18, 2.22, uz - 0.14, 1)
    for a in (0.55, math.pi - 0.55, math.pi + 0.55, 2.0 * math.pi - 0.55):
        bx, bz = math.cos(a) * 20.5, math.sin(a) * 20.5
        ry = -a + math.pi / 2.0
        box(MAT_WOOD, 2.8, 0.18, 0.85, bx, 0.75, bz, ry)
        sx, sz = local_pt(bx, bz, ry, 0.0, -0.4)
        box(MAT_WOOD, 2.8, 0.66, 0.15, sx, 0.92, sz, ry)
        for lx in (-1.1, 1.1):
            px, pz = local_pt(bx, bz, ry, lx, 0.0)
            box(MAT_INK, 0.16, 0.55, 0.75, px, 0.4, pz, ry)

    # ---------- eight trees, ten lamp posts, ground lights ----------
    for tx, tz in ((-24.0, 8.0), (24.0, 8.0), (-26.0, -8.0), (26.0, -8.0), (-12.0, 27.0), (12.0, 27.0), (-26.0, 18.0), (26.0, 18.0)):
        tree(tx, tz, 0.82, 0.4)
    for i in range(10):
        a = (i / 10.0) * math.pi * 2.0 + math.pi / 10.0
        lantern_post(math.cos(a) * 28.5, math.sin(a) * 28.5, 0.4)
    for i in range(20):
        a = (i / 20.0) * math.pi * 2.0 + math.pi / 20.0
        sphere(MAT_PLAZA_GLOW, 0.22, math.cos(a) * 28.8, 0.62, math.sin(a) * 28.8, 1)

    # ---------- boarding deck & steel frame ----------
    # raised deck and glass/steel balustrades matching the 36 x 10.4 collider ring
    box(MAT_STONE_DARK, 36.0, 0.42, 10.4, 0.0, 0.0, 0.0)
    for zf in (-1, 1):
        z = zf * 5.2
        box(MAT_STEEL_DARK, 36.0, 0.22, 0.3, 0.0, 1.72, z)
        box(MAT_GLASS_DARK, 35.2, 0.92, 0.12, 0.0, 0.72, z)
        for k in range(-6, 7):
            box(MAT_STEEL, 0.16, 1.38, 0.2, k * 3.0, 0.42, z)
    for sx in (-1, 1):
        x = sx * 18.0
        box(MAT_STEEL_DARK, 0.3, 0.22, 10.4, x, 1.72, 0.0)
        box(MAT_GLASS_DARK, 0.12, 0.92, 9.6, x, 0.72, 0.0)
        for k in (-2, 0, 2):
            box(MAT_STEEL, 0.2, 1.38, 0.16, x, 0.42, k * 2.4)
    # A-frame supports at z=+-5.2, concrete footings 4.6 x 4.0
    for sz in (-5.2, 5.2):
        for sx in (-1, 1):
            box(MAT_STONE_DARK, 4.6, 1.3, 4.0, sx * 18.0, 0.4, sz)
            box(MAT_STONE_TRIM, 4.9, 0.22, 4.3, sx * 18.0, 1.7, sz)
            beam(MAT_STEEL, (sx * 18.0, 1.9, sz), (0.0, HUB_Y, sz), 1.0, 12)
        for yy in (26.0, 52.0, 66.0):
            half = 18.0 * (1.0 - yy / HUB_Y)
            beam(MAT_STEEL, (-half, yy, sz), (half, yy, sz), 0.45, 8)
        beam(MAT_STEEL, (-18.0, 1.4, sz), (18.0, 1.4, sz), 0.5, 8)
        for sx in (-1, 1):
            h1 = 18.0 * (1.0 - 28.0 / HUB_Y)
            h2 = 18.0 * (1.0 - 44.0 / HUB_Y)
            beam(MAT_STEEL, (sx * h1, 28.0, sz), (-sx * h2, 44.0, sz), 0.26, 6)
            # cross ties between the two A-frames
        for yx in (1.4, 31.0, 52.0):
            hx = 18.0 * (1.0 - yx / HUB_Y)
            beam(MAT_STEEL, (-hx, yx, -5.2), (-hx, yx, 5.2), 0.34 if yx > 1.5 else 0.5, 7)
            beam(MAT_STEEL, (hx, yx, -5.2), (hx, yx, 5.2), 0.34 if yx > 1.5 else 0.5, 7)
    # floodlights at footings
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(MAT_STEEL_DARK, 0.7, 0.5, 0.7, sx * 18.0, 1.75, sz * 5.2)
            sphere(MAT_BULB_WARM if sz > 0 else MAT_BULB_WHITE, 0.26, sx * 18.0, 2.32, sz * 5.2, 1)
    # fixed hub axle, caps and gold stars
    beam(MAT_STEEL_DARK, (0.0, HUB_Y, -7.5), (0.0, HUB_Y, 7.5), 4.4, 20)
    torus(MAT_STEEL, 5.6, 0.28, z=0.0, y0=HUB_Y, seg_major=40, seg_minor=6)
    for sz in (-1, 1):
        beam(MAT_RED, (0.0, HUB_Y, sz * 6.85), (0.0, HUB_Y, sz * 7.55), 3.1, 20)
        star_prism(MAT_GOLD, 0.0, HUB_Y, sz * 7.64 if sz > 0 else sz * 7.64 - 0.16, sz * 7.64 + 0.16 if sz > 0 else sz * 7.64, 1.7, 0.7)
        sphere(MAT_BULB_RED, 0.36, 0.0, HUB_Y, sz * 7.7, 1)


def build_wheel() -> None:
    use_scope("wheel")
    # wheel-local coordinates: hub centre at (0, 0, 0), plane XY, depth along z
    for zz in (-2.4, 2.4):
        torus(MAT_STEEL, RADIUS, 1.0, z=zz, seg_major=120, seg_minor=8)
        torus(MAT_STEEL, RADIUS * 0.87, 0.52, z=zz * 0.55, seg_major=100, seg_minor=6)
    # circumferential ties and diagonal bracing
    for i in range(60):
        a = (i / 60.0) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        beam(MAT_STEEL, (ca * RADIUS, sa * RADIUS, -2.4), (ca * RADIUS, sa * RADIUS, 2.4), 0.22, 5)
        a2 = a + 0.09
        beam(MAT_STEEL, (math.cos(a) * RADIUS * 0.87, math.sin(a) * RADIUS * 0.87, -1.32), (math.cos(a2) * RADIUS, math.sin(a2) * RADIUS, 2.4), 0.09, 4)
    # 60 radial spokes with light beads
    for i in range(60):
        a = (i / 60.0) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        beam(MAT_STEEL, (0.0, 0.0, 0.0), (ca * RADIUS, sa * RADIUS, 0.0), 0.13, 4)
        spoke_bulb = MAT_BULB_WHITE if i % 3 == 0 else MAT_BULB_WARM
        for rr in (0.28, 0.5, 0.72):
            sphere(spoke_bulb, 0.26, ca * RADIUS * rr, sa * RADIUS * rr, 2.7, 1)
            sphere(spoke_bulb, 0.26, ca * RADIUS * rr, sa * RADIUS * rr, -2.7, 1)
    # outer rim LEDs on both faces
    for i in range(72):
        a = (i / 72.0) * math.pi * 2.0
        mat0 = MAT_BULB_RED if i % 6 == 0 else MAT_BULB_WHITE if i % 2 == 0 else MAT_BULB_WARM
        ca, sa = math.cos(a), math.sin(a)
        for zz in (3.05, -3.05):
            sphere(mat0, 0.46, ca * RADIUS, sa * RADIUS, zz, 1)
        if i % 2 == 0:
            for zz in (1.6, -1.6):
                sphere(MAT_BULB_WHITE, 0.34, ca * RADIUS * 0.87, sa * RADIUS * 0.87, zz, 1)
    # rotating hub light rings
    for zz in (7.65, -7.65):
        torus(MAT_BULB_WARM, 2.4, 0.22, z=zz, seg_major=32, seg_minor=6)
    # 60 sleek octagonal glazed sightseeing pods cleanly OUTSIDE the rim on hanger struts (zero clipping!)
    cabin_mats = [MAT_RED, MAT_GOLD, MAT_CREAM, MAT_JADE]
    cabin_r = RADIUS + 2.95
    for i in range(60):
        a = (i / 60.0) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        cx, cy = ca * cabin_r, sa * cabin_r
        # Twin steel suspension hanger arms connecting rim outer face to pod collar
        for sz in (-1.2, 1.2):
            beam(MAT_CABIN_TRIM, (ca * (RADIUS + 0.65), sa * (RADIUS + 0.65), sz), (ca * (cabin_r - 1.35), sa * (cabin_r - 1.35), sz), 0.14, 6)
        body = cabin_mats[i % 4]
        # Rounded cylindrical/octagonal lower hull + panoramic glass band + domed roof cap
        beam(body, (cx, cy - 1.55, 0.0), (cx, cy - 0.50, 0.0), 1.50, 10)
        beam(MAT_GLASS_PALE, (cx, cy - 0.50, 0.0), (cx, cy + 0.70, 0.0), 1.44, 10)
        beam(MAT_CABIN_TRIM, (cx, cy - 0.56, 0.0), (cx, cy - 0.44, 0.0), 1.56, 10)
        beam(MAT_CABIN_TRIM, (cx, cy + 0.64, 0.0), (cx, cy + 0.76, 0.0), 1.54, 10)
        beam(body, (cx, cy + 0.76, 0.0), (cx, cy + 1.42, 0.0), 1.36, 10)
        sphere(MAT_CABIN_TRIM, 1.02, cx, cy + 1.40, 0.0, 1)
        sphere(MAT_BULB_WARM, 0.22, cx, cy - 1.68, 0.0, 1)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    build_base()
    build_wheel()

    wheel_empty = bpy.data.objects.new("wheel", None)
    wheel_empty.empty_display_type = "PLAIN_AXES"
    wheel_empty.location = to_bl(0.0, HUB_Y, 0.0)
    scene.collection.objects.link(wheel_empty)

    import pbr_textures
    uv_tiles = {
        "plaza_stone": 9.0,
        "terminal_wall": 6.5,
    }
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(218, 212, 198), tag="ncs_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MATERIALS["terminal_wall"],
        pbr_textures.make_panel_facade_maps(128, base_rgb=(226, 222, 212), tag="ncs_wall", rows_n=4, cols_n=4, include_norm=False),
    )

    total_tris = 0
    total_verts = 0
    mesh_objects = []
    for key, bm in BMS.items():
        mat, scope = BM_INFO[key]
        bm.normal_update()
        if mat.name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[mat.name])
        me = bpy.data.meshes.new(f"ncstar_{scope}_{mat.name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        total_verts += len(me.vertices)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"{scope}_{mat.name}", me)
        scene.collection.objects.link(ob)
        if scope == "wheel":
            ob.parent = wheel_empty
            ob.matrix_parent_inverse = Matrix.Identity(4)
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
        "asset": "lm_nc_star",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len({BM_INFO[k][0].name for k in BMS}),
        "meshes": len(mesh_objects),
        "verts": total_verts,
        "tris": total_tris,
        "wheel_parent": wheel_empty.name,
    }
    print("NCSTAR_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
