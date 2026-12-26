"""Build 江西省美术馆 (Jiangxi Art Museum) as a compressed GLB inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_jx_art_museum.py

Game convention: metres, +y up, +z front. 84 x 56 m paved forecourt, 72 x 34 m podium,
58 x 24 m warm-yellow-stone main block, 34 m recessed glazed portico behind seven tall
square piers, 38 m entablature with dentils, twin 18 m side wings with triple glazing
bays and roof flags, flanking 20.5 m square pylons with red-brown glowing lantern
pavilions, rooftop red-banner reliefs / gold cloud band / gold rayed disc / large red
five-point star, entrance plaque/steps/urns, flagpoles, planters, lamps and trees,
aligned with landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_jx_art_museum.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

BASE_Y = 1.75
FRONT_Z = 6.0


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


MAT_PLAZA = material("plaza_paving", 0xD9D1C0, roughness=0.92)
MAT_PLAZA_LINE = material("plaza_joint", 0xCBC4B6, roughness=0.9)
MAT_STONE_C = material("podium_stone", 0xC9C0AD, roughness=0.88)
MAT_GRANITE = material("granite", 0xD6CFC0, roughness=0.86)
MAT_GRANITE_D = material("granite_dark", 0xA69E8D, roughness=0.9)
MAT_STONE_W = material("stone_warm", 0xDCC98F, roughness=0.84)
MAT_STONE_L = material("stone_light", 0xE6D7A6, roughness=0.82)
MAT_STONE_D = material("stone_shadow", 0xBFA46C, roughness=0.86)
MAT_BROWN = material("brown_red", 0x8B3A2C, roughness=0.68)
MAT_BROWN_D = material("brown_dark", 0x6A2A20, roughness=0.7)
MAT_ROOF_DARK = material("lantern_dark", 0x2F383C, roughness=0.55)
MAT_GLASS = material("facade_glass", 0x4D7A94, roughness=0.3, emission=0x233A48, emission_strength=0.4)
MAT_GLASS_D = material("glass_dark", 0x27343C, roughness=0.32, emission=0x101a22, emission_strength=0.3)
MAT_GLASS_PALE = material("glass_pale", 0x7FA3B8, roughness=0.3, emission=0x3d5666, emission_strength=0.45)
MAT_GLOW = material("warm_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.35)
MAT_RED = material("banner_red", 0xC33127, roughness=0.62)
MAT_WHITE = material("banner_white", 0xF3EFE2, roughness=0.78)
MAT_STEEL = material("steel", 0xBFC6CC, roughness=0.45, metallic=0.35)
MAT_INK = material("ink_iron", 0x4A4F55, roughness=0.55, metallic=0.25)
MAT_LEAF = [material(f"leaf_{i}", c, roughness=0.85) for i, c in enumerate((0x3F744F, 0x5E9765))]
MAT_ROOF_BODY = material("roof_grey", 0x8F8A7C, roughness=0.85)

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
    zf = z_center + thickness / 2.0
    zb = z_center - thickness / 2.0
    verts = []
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


def hip_roof(W: float, D: float, H: float, x0: float, y0: float, z0: float, *, lift: float = 0.6, curve: float = 1.18, tile=MAT_BROWN, fascia=MAT_BROWN_D) -> None:
    if D > W:
        W, D = D, W
    faces_spec = ("front", "back", "left", "right")
    N, M = 7, 8
    verts, faces = [], []
    for face in faces_spec:
        base = len(verts)
        for i in range(N + 1):
            t = i / N
            for j in range(M + 1):
                s = (j / M) * 2.0 - 1.0
                hw, hd = W / 2.0, D / 2.0
                rl = max(0.05, hw - hd)
                xh = hw + (rl - hw) * t
                y = H * (t ** curve) + lift * ((1.0 - t) ** 2) * (abs(s) ** 3)
                if face == "front":
                    px, pz = s * xh, -hd * (1.0 - t)
                elif face == "back":
                    px, pz = s * xh, hd * (1.0 - t)
                elif face == "left":
                    px, pz = -xh, s * hd * (1.0 - t)
                else:
                    px, pz = xh, s * hd * (1.0 - t)
                verts.append((x0 + px, y0 + y, z0 + pz))
        for i in range(N):
            for j in range(M):
                a = base + i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b))
                faces.append((b, c, d))
    add_mesh(tile, verts, faces, smooth=True)
    # fascia band
    fv, ff = [], []
    for face in faces_spec:
        base = len(fv)
        hw, hd = W / 2.0, D / 2.0
        for j in range(M + 1):
            s = (j / M) * 2.0 - 1.0
            if face == "front":
                px, pz = s * hw, -hd
            elif face == "back":
                px, pz = s * hw, hd
            elif face == "left":
                px, pz = -hw, s * hd
            else:
                px, pz = hw, s * hd
            y_e = lift * (abs(s) ** 3)
            fv.append((x0 + px * 1.01, y0 + y_e + 0.04, z0 + pz * 1.01))
            fv.append((x0 + px * 1.01, y0 + y_e - 0.22, z0 + pz * 1.01))
        for j in range(M):
            a = base + j * 2
            b = a + 1
            c = a + 2
            d = c + 1
            ff.append((a, c, b))
            ff.append((b, c, d))
    add_mesh(fascia, fv, ff)
    sphere(MAT_GOLD, 0.26, x0, y0 + H + 0.2, z0, 1)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.35) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_BROWN_D, MAT_LEAF)


def flag_wave(mat, x0: float, y_bottom: float, z: float, width: float, height: float, direction: float = 1.0) -> None:
    verts, faces = [], []
    for i in range(5):
        u = i / 4.0
        x = x0 + direction * u * width
        wave = math.sin(u * math.pi * 1.7) * 0.26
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


def lantern(x: float, y: float, z: float, r: float = 0.34) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.12, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.1, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.03, 0.03, 0.5, 4, x, y + r * 1.4, z)



def balustrade_line(x0: float, x1: float, z: float, y: float, h: float = 0.86) -> None:
    length = x1 - x0
    if length <= 0.2:
        return
    cx = (x0 + x1) / 2.0
    boxc(MAT_STONE_L, length, 0.13, 0.24, cx, y + h, z)
    boxc(MAT_STONE_L, length, 0.13, 0.2, cx, y + 0.26, z)
    posts = max(2, int(round(length / 2.6)) + 1)
    for i in range(posts):
        px = x0 + length * i / (posts - 1)
        box(MAT_STONE_L, 0.28, h + 0.12, 0.32, px, y, z)
        box(MAT_STONE_C, 0.38, 0.12, 0.4, px, y + h + 0.12, z)
        sphere(MAT_GOLD, 0.09, px, y + h + 0.34, z, 1)
    slats = max(3, int(round(length / 0.7)))
    for i in range(1, slats):
        px = x0 + length * i / slats
        box(MAT_STONE_L, 0.12, h - 0.2, 0.14, px, y + 0.28, z)


def balustrade_side(z0: float, z1: float, x: float, y: float, h: float = 0.86) -> None:
    length = z1 - z0
    if length <= 0.2:
        return
    cz = (z0 + z1) / 2.0
    boxc(MAT_STONE_L, 0.24, 0.13, length, x, y + h, cz)
    boxc(MAT_STONE_L, 0.2, 0.13, length, x, y + 0.26, cz)
    posts = max(2, int(round(length / 2.6)) + 1)
    for i in range(posts):
        pz = z0 + length * i / (posts - 1)
        box(MAT_STONE_L, 0.32, h + 0.12, 0.28, x, y, pz)
        box(MAT_STONE_C, 0.4, 0.12, 0.38, x, y + h + 0.12, pz)
        sphere(MAT_GOLD, 0.09, x, y + h + 0.34, pz, 1)
    slats = max(3, int(round(length / 0.7)))
    for i in range(1, slats):
        pz = z0 + length * i / slats
        box(MAT_STONE_L, 0.14, h - 0.2, 0.12, x, y + 0.28, pz)


def planter(px: float, pz: float, pw: float, base_y: float = 0.35) -> None:
    box(MAT_STONE_C, pw, 0.55, 1.8, px, base_y, pz)
    box(MAT_LEAF[0], pw - 0.4, 0.5, 1.4, px, base_y + 0.55, pz)
    for k in (-1, 0, 1):
        fx = px + k * (pw * 0.24)
        sphere(MAT_LEAF[0], 0.38, fx, base_y + 1.02, pz, 2, 1.18, 0.52, 1.1)
        for ox, oz in ((-0.16, 0.08), (0.16, -0.06), (0.0, 0.14)):
            sphere(MAT_LANTERN if k % 2 else MAT_GOLD, 0.095, fx + ox, base_y + 1.22, pz + oz, 2)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- plaza & podium ----------
    box(MAT_PLAZA, 84.0, 0.35, 56.0, 0.0, 0.0, 0.0)
    for i in range(-6, 7):
        box(MAT_PLAZA_LINE, 0.16, 0.03, 54.0, i * 6.0, 0.345, 0.0)
    for j in range(-3, 4):
        box(MAT_PLAZA_LINE, 82.0, 0.03, 0.16, 0.0, 0.345, j * 7.0)
    box(MAT_STONE_C, 72.0, 1.4, 34.0, 0.0, 0.35, -4.0)
    box(MAT_STONE_L, 72.3, 0.16, 34.3, 0.0, 1.75, -4.0)
    # broad front stairs (width 26, z 13.5..18)
    for i in range(5):
        top = BASE_Y - (BASE_Y - 0.35) * i / 5.0
        box(MAT_GRANITE, 26.0, top - 0.35, 0.92, 0.0, 0.35, 13.5 + 0.9 * (i + 0.5))
    # front stair cheeks
    for sx in (-1, 1):
        x = sx * 13.45
        box(MAT_STONE_C, 0.7, 1.1, 4.6, x, 0.35, 15.75)
        for zz in (13.6, 15.75, 17.9):
            box(MAT_GRANITE, 0.86, 0.38, 0.86, x, 1.45, zz)
            sphere(MAT_GOLD, 0.15, x, 1.95, zz, 1)

    # ---------- main building body ----------
    box(MAT_STONE_W, 58.0, 13.5, 24.0, 0.0, BASE_Y, -6.0)
    box(MAT_BROWN, 58.3, 2.2, 24.3, 0.0, BASE_Y, -6.0)
    box(MAT_BROWN_D, 58.35, 0.14, 24.35, 0.0, BASE_Y + 2.2, -6.0)
    box(MAT_STONE_L, 59.2, 0.7, 25.2, 0.0, BASE_Y + 12.8, -6.0)
    box(MAT_ROOF_BODY, 56.0, 0.4, 22.0, 0.0, BASE_Y + 13.4, -6.0)
    # rear facade pilasters and windows
    for i in range(-5, 6):
        px = i * 5.2
        box(MAT_STONE_L, 1.0, 12.4, 0.35, px, BASE_Y + 0.4, -18.1)
    for i in range(-4, 5):
        px = i * 5.8
        for ry in (3.0, 6.5, 10.0):
            box(MAT_GLASS_D, 2.1, 2.3, 0.16, px, BASE_Y + ry, -18.16)
            box(MAT_STONE_L, 2.5, 0.18, 0.3, px, BASE_Y + ry - 0.15, -18.18)
            box(MAT_STONE_D, 0.18, 2.2, 0.22, px, BASE_Y + ry, -18.2)

    # ---------- central glazed portico & seven piers ----------
    # recessed curtain wall
    box(MAT_GLASS, 34.0, 12.0, 0.45, 0.0, BASE_Y + 1.2, FRONT_Z - 2.3)
    for i in range(-4, 5):
        box(MAT_STONE_D, 0.3, 12.0, 0.5, i * 4.2, BASE_Y + 1.2, FRONT_Z - 2.02)
    for fy in (2.4, 6.0, 9.6, 13.0):
        box(MAT_STONE_D, 34.0, 0.22, 0.5, 0.0, BASE_Y + fy, FRONT_Z - 2.02)
    # warm interior glow behind some glazing bays
    for ix in (-3, -1, 1, 3):
        for iy in (3.4, 7.2, 10.4):
            box(MAT_GLOW, 2.6, 1.4, 0.1, ix * 4.2, BASE_Y + iy, FRONT_Z - 1.72)
    # seven tall square piers
    for i in range(7):
        px = -15.0 + i * 5.0
        box(MAT_STONE_L, 1.15, 11.4, 1.8, px, BASE_Y + 0.6, FRONT_Z + 0.7)
        box(MAT_STONE_D, 1.5, 0.6, 2.2, px, BASE_Y + 0.1, FRONT_Z + 0.7)
        box(MAT_STONE_D, 1.5, 0.55, 2.2, px, BASE_Y + 11.4, FRONT_Z + 0.7)
        box(MAT_GOLD, 1.17, 0.12, 1.82, px, BASE_Y + 1.05, FRONT_Z + 0.7)
        for gx in (-0.28, 0.0, 0.28):
            box(MAT_STONE_D, 0.09, 9.6, 0.12, px + gx, BASE_Y + 1.6, FRONT_Z + 1.62)
    # entablature + frieze + dentils
    box(MAT_STONE_W, 38.0, 2.2, 3.4, 0.0, BASE_Y + 11.9, FRONT_Z + 0.2)
    box(MAT_STONE_D, 36.0, 0.5, 0.3, 0.0, BASE_Y + 12.3, FRONT_Z + 1.75)
    box(MAT_BROWN, 34.0, 0.5, 0.34, 0.0, BASE_Y + 12.9, FRONT_Z + 1.7)
    box(MAT_GOLD, 34.0, 0.12, 0.38, 0.0, BASE_Y + 12.9, FRONT_Z + 1.74)
    for i in range(-12, 13):
        box(MAT_STONE_L, 0.62, 0.42, 0.42, i * 1.45, BASE_Y + 13.5, FRONT_Z + 1.92)
    # entrance plaque and banners
    box(MAT_BROWN_D, 14.0, 1.6, 0.3, 0.0, BASE_Y + 10.2, FRONT_Z + 1.9)
    for i in range(-2, 3):
        box(MAT_GOLD, 1.5, 0.85, 0.36, i * 2.4, BASE_Y + 10.6, FRONT_Z + 1.95)
    for sx in (-1, 1):
        box(MAT_RED, 2.4, 4.2, 0.18, sx * 9.0, BASE_Y + 1.0, FRONT_Z + 0.1)
        for k in range(3):
            box(MAT_GOLD, 0.7, 0.55, 0.22, sx * 9.0, BASE_Y + 1.5 + k * 1.0, FRONT_Z + 0.16)
    # entrance landing + steps + urns
    box(MAT_GRANITE, 18.0, 0.9, 2.2, 0.0, BASE_Y, FRONT_Z + 2.2)
    for i in range(3):
        top = BASE_Y + 0.9 - i * 0.3
        box(MAT_GRANITE, 18.0, top - BASE_Y, 0.94, 0.0, BASE_Y, FRONT_Z + 3.2 + 0.9 * (i + 0.5))
    for sx in (-1, 1):
        box(MAT_GRANITE, 0.32, 1.0, 3.4, sx * 9.25, 0.35, FRONT_Z + 2.1)
        box(MAT_GRANITE_D, 1.2, 1.1, 1.2, sx * 9.8, 0.35, FRONT_Z + 3.8)
        cyl(MAT_GRANITE, 0.55, 0.4, 0.8, 10, sx * 9.8, 1.45, FRONT_Z + 3.8)
        sphere(MAT_GOLD, 0.55, sx * 9.8, 2.45, FRONT_Z + 3.8, 2)
        lantern_pole = (sx * 11.2, 0.35, FRONT_Z + 4.2)
        cyl(MAT_INK, 0.12, 0.16, 3.6, 6, *lantern_pole)
        sphere(MAT_GLOW, 0.32, lantern_pole[0], 4.1, lantern_pole[2], 1)

    # ---------- side wings ----------
    for sx in (-1, 1):
        wx = sx * 37.0
        box(MAT_STONE_W, 18.0, 11.5, 22.0, wx, BASE_Y, -6.0)
        box(MAT_BROWN, 18.3, 2.1, 22.3, wx, BASE_Y, -6.0)
        box(MAT_BROWN_D, 18.35, 0.14, 22.35, wx, BASE_Y + 2.1, -6.0)
        box(MAT_STONE_L, 19.0, 0.6, 23.0, wx, BASE_Y + 10.9, -6.0)
        for k in range(3):
            gx = wx + (k - 1) * 5.2
            box(MAT_GLASS, 3.4, 8.2, 0.4, gx, BASE_Y + 1.6, -6.0 + 11.1)
            for mx in (-0.85, 0.0, 0.85):
                box(MAT_STONE_D, 0.15, 8.2, 0.46, gx + mx, BASE_Y + 1.6, -6.0 + 11.16)
            for my in (3.6, 6.2, 8.8):
                box(MAT_STONE_D, 3.4, 0.15, 0.46, gx, BASE_Y + my, -6.0 + 11.16)
            if k == 1:
                box(MAT_GLOW, 2.3, 3.4, 0.1, gx, BASE_Y + 3.9, -6.0 + 11.0)
            if k < 2:
                box(MAT_STONE_L, 0.9, 10.8, 1.0, gx + 2.6, BASE_Y, -6.0 + 11.3)
        # roof flagpole and flag
        cyl(MAT_STEEL, 0.1, 0.16, 8.0, 8, wx, BASE_Y + 11.5, -8.0)
        sphere(MAT_GOLD, 0.18, wx, BASE_Y + 19.55, -8.0, 1)
        flag_wave(MAT_RED, wx + sx * 0.08, BASE_Y + 17.4, -8.0, 3.6, 2.2, sx)

    # ---------- flanking pylons with glowing lantern pavilions ----------
    for sx in (-1, 1):
        px, pz = sx * 25.5, FRONT_Z - 1.2
        box(MAT_STONE_W, 5.2, 20.5, 5.2, px, BASE_Y, pz)
        box(MAT_BROWN, 5.6, 2.2, 5.6, px, BASE_Y, pz)
        box(MAT_BROWN_D, 5.65, 0.14, 5.65, px, BASE_Y + 2.2, pz)
        box(MAT_STONE_L, 5.8, 0.6, 5.8, px, BASE_Y + 19.6, pz)
        for gx in (-1.4, 1.4):
            for gz in (-1.4, 1.4):
                box(MAT_STONE_D, 0.35, 17.0, 0.22, px + gx, BASE_Y + 2.4, pz + gz * 1.86)
        for cy in (6.8, 12.2, 17.4):
            box(MAT_STONE_D, 5.5, 0.4, 5.5, px, BASE_Y + cy, pz)
        box(MAT_RED, 3.2, 1.1, 0.2, px, BASE_Y + 2.5, pz + 2.63)
        for k in (-1, 0, 1):
            box(MAT_GOLD, 0.5, 0.6, 0.24, px + k * 0.85, BASE_Y + 2.75, pz + 2.66)
        star_prism(MAT_GOLD, px, BASE_Y + 21.8, pz + 1.9, 0.24, 0.72, 0.3)
        # lantern pavilion: four posts, dark core, glowing amber slots
        for cx in (-2.0, 2.0):
            for cz in (-2.0, 2.0):
                box(MAT_BROWN_D, 0.5, 2.8, 0.5, px + cx, BASE_Y + 20.2, pz + cz)
        box(MAT_ROOF_DARK, 3.6, 1.6, 3.6, px, BASE_Y + 21.0, pz)
        for gx in (-1.82, 1.82):
            for gy in (21.35, 22.25):
                box(MAT_GLOW, 0.12, 0.55, 2.4, px + gx, BASE_Y + gy, pz)
        for gz in (-1.82, 1.82):
            for gy in (21.35, 22.25):
                box(MAT_GLOW, 2.4, 0.55, 0.12, px, BASE_Y + gy, pz + gz)
        box(MAT_BROWN_D, 5.8, 0.5, 5.8, px, BASE_Y + 23.0, pz)
        hip_roof(6.6, 6.6, 1.5, px, BASE_Y + 24.2, pz, lift=0.55, curve=1.2, tile=MAT_BROWN, fascia=MAT_BROWN_D)
        cyl(MAT_GOLD, 0.12, 0.28, 1.8, 8, px, BASE_Y + 25.3, pz)
        lantern(px, BASE_Y + 22.0, pz + 2.3, 0.36)

    # ---------- rooftop icon: red banner relief, gold clouds, disc and star ----------
    icon_y = BASE_Y + 15.6
    box(MAT_STONE_W, 36.0, 1.8, 9.0, 0.0, BASE_Y + 13.8, FRONT_Z - 4.5)
    box(MAT_STONE_D, 36.3, 0.24, 9.3, 0.0, BASE_Y + 15.6, FRONT_Z - 4.5)
    red_parts = ((7.0, 4.6, 8.2), (5.2, 5.4, 12.8), (3.4, 4.0, 16.5))
    for sx in (-1, 1):
        for bw, bh, cx_abs in red_parts:
            cxp = sx * cx_abs
            box(MAT_RED, bw, bh, 1.2, cxp, icon_y, FRONT_Z - 3.2)
            box(MAT_BROWN, bw, 0.34, 1.3, cxp, icon_y + bh - 0.2, FRONT_Z - 3.15)
            # pleated relief ribs
            for k in (-1, 1):
                box(MAT_BROWN_D, 0.22, bh - 0.5, 1.26, cxp + k * bw * 0.24, icon_y + 0.2, FRONT_Z - 3.16)
            for k in (-1, 0, 1):
                tip_x = cxp + k * bw * 0.28
                box(MAT_WHITE, 0.3, 0.85, 0.32, tip_x, icon_y + bh + 0.1, FRONT_Z - 2.5)
                cyl(MAT_WHITE, 0.02, 0.2, 0.62, 4, tip_x, icon_y + bh + 0.95, FRONT_Z - 2.5)
    for i in range(-6, 7):
        sphere(MAT_GOLD, 0.78, i * 2.0, icon_y + 0.75, FRONT_Z - 2.4, 2, 1.0, 0.86, 0.55)
        if abs(i) <= 5:
            sphere(MAT_GOLD, 0.5, i * 2.0 + 1.0, icon_y + 1.4, FRONT_Z - 2.38, 1, 1.0, 0.8, 0.5)
    for sx in (-1, 1):
        # gold banner stalks (slanted)
        verts = [
            (sx * 4.4 - 0.24, icon_y - 1.4, FRONT_Z - 1.45), (sx * 4.4 + 0.24, icon_y - 1.4, FRONT_Z - 1.45),
            (sx * 4.4 + 0.24 + sx * 1.0, icon_y + 1.8, FRONT_Z - 1.45), (sx * 4.4 - 0.24 + sx * 1.0, icon_y + 1.8, FRONT_Z - 1.45),
        ]
        add_mesh(MAT_GOLD, verts + [(vx, vy, vz - 0.4) for vx, vy, vz in verts], [
            (0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
        ])
    disc_y = icon_y + 4.3
    for i in range(16):
        a = (i / 16.0) * math.pi * 2.0
        rx, ry = math.cos(a) * 6.55, disc_y + math.sin(a) * 6.55
        # ray quads radiating outwards
        rad = 0.42
        tang = (-math.sin(a), math.cos(a))
        inner_x, inner_y = math.cos(a) * 5.4, disc_y + math.sin(a) * 5.4
        outer_x, outer_y = math.cos(a) * 7.6, disc_y + math.sin(a) * 7.6
        verts = [
            (inner_x + tang[0] * rad, inner_y + tang[1] * rad, FRONT_Z - 1.35),
            (outer_x, outer_y, FRONT_Z - 1.35),
            (inner_x - tang[0] * rad, inner_y - tang[1] * rad, FRONT_Z - 1.35),
            (inner_x + tang[0] * rad, inner_y + tang[1] * rad, FRONT_Z - 1.75),
            (outer_x, outer_y, FRONT_Z - 1.75),
            (inner_x - tang[0] * rad, inner_y - tang[1] * rad, FRONT_Z - 1.75),
        ]
        add_mesh(MAT_GOLD, verts, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)])
    # gold disc: cylinder along z
    beam(MAT_GOLD, (0.0, disc_y, FRONT_Z - 1.95), (0.0, disc_y, FRONT_Z - 1.05), 5.6, 32)
    # inner rim and red five-point star
    for k in range(32):
        a0 = k / 32.0 * math.pi * 2.0
        a1 = (k + 1) / 32.0 * math.pi * 2.0
        beam(MAT_GOLD, (math.cos(a0) * 5.35, disc_y + math.sin(a0) * 5.35, FRONT_Z - 1.0),
             (math.cos(a1) * 5.35, disc_y + math.sin(a1) * 5.35, FRONT_Z - 1.0), 0.12, 4)
    star_prism(MAT_RED, 0.0, disc_y, FRONT_Z - 0.86, 0.55, 4.3, 1.76)

    # ---------- forecourt: flagpoles, planters, lamps, trees ----------
    for fx in (-22.0, 22.0):
        cyl(MAT_STEEL, 0.12, 0.18, 13.0, 8, fx, 0.35, 18.0)
        sphere(MAT_GOLD, 0.2, fx, 13.45, 18.0, 1)
        flag_wave(MAT_RED, fx + (0.08 if fx > 0 else -0.08), 10.2, 18.0, 4.2, 2.6, 1.0 if fx > 0 else -1.0)
    for px, pz, pw in ((-16.0, 16.0, 4.2), (16.0, 16.0, 4.2), (-31.0, 20.0, 5.0), (31.0, 20.0, 5.0), (-9.0, 21.0, 3.4), (9.0, 21.0, 3.4)):
        planter(px, pz, pw, 0.35)
    for lx, lz in ((-19.0, 22.0), (19.0, 22.0), (-38.0, 15.0), (38.0, 15.0)):
        cyl(MAT_INK, 0.16, 0.24, 5.0, 8, lx, 0.35, lz)
        sphere(MAT_GLOW, 0.46, lx, 5.65, lz, 2)
        cyl(MAT_GOLD, 0.2, 0.3, 0.2, 8, lx, 5.25, lz)
    for tx, tz in ((-31.0, 11.0), (31.0, 11.0), (-39.0, 4.0), (39.0, 4.0)):
        tree(tx, tz, 0.9, 0.35)

    # ---------- additional stone balustrades, coffers and facade detailing ----------
    # podium front stone balustrades either side of the broad stairs
    balustrade_line(-36.0, -13.6, 12.9, 1.75, 0.82)
    balustrade_line(13.6, 36.0, 12.9, 1.75, 0.82)
    for sx in (-1, 1):
        balustrade_side(-21.0, 12.9, sx * 36.0, 1.75, 0.82)
    # main roof and wing roof parapet balustrades
    roof_y = BASE_Y + 13.4
    balustrade_line(-28.6, -9.0, -6.0 + 12.0, roof_y + 0.35, 0.82)
    balustrade_line(9.0, 28.6, -6.0 + 12.0, roof_y + 0.35, 0.82)
    balustrade_line(-28.6, 28.6, -6.0 - 12.0, roof_y + 0.35, 0.82)
    for sx in (-1, 1):
        balustrade_side(-17.8, 5.8, sx * 28.8, roof_y + 0.35, 0.82)
        wx = sx * 37.0
        wy = BASE_Y + 10.9
        balustrade_line(wx - 8.6, wx + 8.6, -6.0 + 11.1, wy + 0.6, 0.76)
        balustrade_line(wx - 8.6, wx + 8.6, -6.0 - 11.1, wy + 0.6, 0.76)
        for s2 in (-1, 1):
            balustrade_side(-6.0 - 10.8, -6.0 + 10.8, wx + s2 * 8.8, wy + 0.6, 0.76)
    # coffered soffit under the portico entablature
    for ix in range(-8, 9):
        box(MAT_STONE_W, 0.55, 0.35, 3.2, ix * 2.1, BASE_Y + 11.75, FRONT_Z + 0.15)
    for iz in (-0.7, 1.0):
        box(MAT_STONE_L, 36.0, 0.35, 0.6, 0.0, BASE_Y + 11.75, FRONT_Z + iz * 1.6 + 0.2)
    for ix in range(-8, 9):
        for iz in (-0.5, 0.7):
            box(MAT_STONE_D, 1.3, 0.12, 1.1, ix * 2.1 + 1.05, BASE_Y + 11.7, FRONT_Z + iz * 1.6 + 0.2)
            sphere(MAT_GLOW, 0.14, ix * 2.1 + 1.05, BASE_Y + 11.55, FRONT_Z + iz * 1.6 + 0.2, 1)
    # narrow tall windows on the stone wall flanking the portico front
    for sx in (-1, 1):
        for wx in (21.8, 26.2):
            for wy in (BASE_Y + 3.4, BASE_Y + 7.4):
                box(MAT_STONE_D, 1.7, 3.0, 0.24, sx * wx, wy - 0.25, FRONT_Z + 0.06)
                box(MAT_GLASS_D, 1.25, 2.55, 0.2, sx * wx, wy, FRONT_Z + 0.16)
                box(MAT_STONE_L, 0.1, 2.55, 0.26, sx * wx, wy, FRONT_Z + 0.2)
                box(MAT_STONE_L, 1.25, 0.1, 0.26, sx * wx, wy + 1.2, FRONT_Z + 0.2)
                box(MAT_STONE_L, 1.95, 0.22, 0.36, sx * wx, wy - 0.35, FRONT_Z + 0.12)
                if wy > BASE_Y + 5:
                    box(MAT_GLOW, 1.0, 0.6, 0.12, sx * wx, wy + 0.25, FRONT_Z + 0.22)
    # side wing outer wall windows
    for sx in (-1, 1):
        for wz in (-13.0, -6.0, 1.0):
            for wy in (BASE_Y + 3.0, BASE_Y + 7.0):
                box(MAT_STONE_D, 0.24, 2.8, 2.2, sx * 46.1, wy - 0.2, wz)
                box(MAT_GLASS_D, 0.2, 2.3, 1.7, sx * 46.2, wy + 0.05, wz)
                box(MAT_STONE_L, 0.26, 0.1, 1.7, sx * 46.24, wy + 1.2, wz)
                box(MAT_STONE_L, 0.26, 2.3, 0.1, sx * 46.24, wy + 0.05, wz)
                box(MAT_STONE_L, 0.34, 0.2, 2.5, sx * 46.14, wy + 2.55, wz)
    # roof corner finials and cornice spotlights
    for sx in (-1, 1):
        for sz in (-1, 1):
            sphere(MAT_GOLD, 0.46, sx * 28.2, roof_y + 1.6, -6.0 + sz * 11.6, 2)
    for i in range(-6, 7):
        sphere(MAT_GLOW, 0.16, i * 4.4, BASE_Y + 13.55, FRONT_Z + 1.95, 1)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "stone_warm": 6.0,
        "stone_light": 6.0,
        "plaza_paving": 8.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_STONE_W,
        pbr_textures.make_panel_facade_maps(128, base_rgb=(218, 198, 142), tag="art_warm", rows_n=4, cols_n=4, include_norm=True),
        normal_strength=0.68,
    )
    pbr_textures.wire_pbr_maps(
        MAT_STONE_L,
        pbr_textures.make_panel_facade_maps(128, base_rgb=(228, 214, 166), tag="art_light", rows_n=4, cols_n=4, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(214, 206, 188), tag="art_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"art_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"art_{name}", me)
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
        "asset": "lm_jx_art_museum",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("ARTMUSEUM_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
