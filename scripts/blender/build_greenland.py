"""Build 绿地 303 双子塔 (Greenland Central Plaza Twin Towers) as a compressed GLB.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_greenland.py

Game convention: metres, +y up, +z front. 88 x 58 m plaza and 303 m twin towers
(59 floors, 19 m square floor plates 30.4 m apart) rising through a 64 x 18 x 44 m
podium mall, with real mullion grids, spandrel bands, sky-lobby collars, stepped
crowned tops with LED edges, roof masts and beacons, roof gardens/skylights, gold
entrance canopy, stairs, reflecting pools, bronze urns, flagpoles, planters, benches,
bollards, lamps and trees, aligned with landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_greenland_303.glb")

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


MAT_PLAZA = material("plaza_stone", 0xDCD4C3, roughness=0.92)
MAT_PAVE_LINE = material("paving_joint", 0xCDC5B5, roughness=0.9)
MAT_MALL_GLASS = material("mall_glass", 0x3E6E94, roughness=0.28, emission=0x1b3348, emission_strength=0.4)
MAT_TOWER_GLASS = material("tower_glass", 0x35658c, roughness=0.24, emission=0x142c42, emission_strength=0.45)
MAT_GLASS_DARK = material("glass_dark", 0x2F4F63, roughness=0.3, emission=0x152935, emission_strength=0.35)
MAT_GLASS_PALE = material("glass_pale", 0xB9D0DE, roughness=0.3, emission=0x4a6578, emission_strength=0.45)
MAT_FIN = material("facade_metal", 0xB9C4CC, roughness=0.42, metallic=0.35)
MAT_SPANDREL = material("spandrel_blue", 0xA6B4BD, roughness=0.45, metallic=0.25)
MAT_BAND = material("band_light", 0xC6D0D6, roughness=0.45, metallic=0.2)
MAT_STONE = material("pier_stone", 0xD6CEBB, roughness=0.84)
MAT_STONE_D = material("stone_trim", 0xBDB4A2, roughness=0.86)
MAT_BRONZE_FRAME = material("bronze_trim", 0xB9A98C, roughness=0.82)
MAT_DECK = material("roof_deck", 0x8E9AA2, roughness=0.82)
MAT_PARAPET = material("roof_parapet", 0xC6C0B2, roughness=0.84)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.4)
MAT_CROWN_GLOW = material("crown_glow", 0xFFE2A0, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_SHAFT_GLOW = material("shaft_glow", 0xFFF0C8, roughness=0.4, emission=0xB98A3A, emission_strength=0.75)
MAT_RED = material("accent_red", 0xC8402E, roughness=0.62)
MAT_NAVY = material("sign_navy", 0x27364A, roughness=0.5)
MAT_LEAF = material("leaf_green", 0x557A4D, roughness=0.85)
MAT_HEDGE = material("hedge_green", 0x6F8F5D, roughness=0.86)
MAT_STEEL = material("steel", 0xBFC6CC, roughness=0.45, metallic=0.35)
MAT_INK = material("ink_iron", 0x3A4249, roughness=0.55, metallic=0.25)
MAT_WOOD = material("wood", 0x8A5A32, roughness=0.7)
MAT_WATER = material("pool_water", 0x6FA6C8, roughness=0.22, emission=0x203A4A, emission_strength=0.25)
MAT_GARDEN = material("garden_green", 0x6F8F5D, roughness=0.88)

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


def stairs(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        top = top_y - rise * i
        box(MAT_STONE, width, top - base_y, run + 0.02, 0.0, base_y, z_edge + run * (i + 0.5))


def tree(x: float, z: float, scale: float, base_y: float = 0.4) -> None:
    cyl(MAT_INK, 0.17 * scale, 0.27 * scale, 2.8 * scale, 7, x, base_y, z)
    for i in range(3):
        a = i * 2.1 + 0.4
        beam(MAT_INK, (x, base_y + 2.1 * scale, z), (x + math.cos(a) * 1.0 * scale, base_y + 3.5 * scale, z + math.sin(a) * 1.0 * scale), 0.09 * scale, 5)
    blobs = [
        (1.55, 0.0, 3.85, 0.0), (1.18, -1.02, 3.6, 0.3), (1.12, 0.95, 3.72, -0.28),
        (1.05, 0.12, 4.65, -0.1), (0.9, 0.28, 3.45, 0.88),
    ]
    for r, bx, by, bz in blobs:
        sphere(MAT_LEAF, r * scale, x + bx * scale, base_y + by * scale, z + bz * scale, 2 if r > 1.0 else 1, 1.05, 0.88, 1.02)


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


def glazed_box(mat, w: float, h: float, d: float, x: float, y0: float, z: float, cols: int, rows: int, frame_mat=MAT_BRONZE_FRAME) -> None:
    box(mat, w, h, d, x, y0, z)
    # front/back grids
    for zf in (-1, 1):
        zfz = z + zf * (d / 2.0 + 0.04)
        for i in range(cols + 1):
            gx = x - w / 2.0 + w * i / cols
            box(frame_mat, 0.22, h, 0.12, gx, y0, zfz)
        for j in range(rows + 1):
            gy = y0 + h * j / rows
            box(frame_mat, w + 0.1, 0.22, 0.12, x, gy, zfz)
    # side grids
    for sx in (-1, 1):
        sxs = x + sx * (w / 2.0 + 0.04)
        for i in range(rows + 1):
            gy = y0 + h * i / rows
            box(frame_mat, 0.12, 0.22, d + 0.1, sxs, gy, z)
        for j in range(max(2, int(round(cols * d / w)))):
            gz = z - d / 2.0 + d * j / max(2, int(round(cols * d / w)))
            box(frame_mat, 0.12, h, 0.22, sxs, y0, gz)


def build_tower(tx: float, tz: float = -2.0) -> None:
    y0 = 18.4
    body_h = 239.6
    top_y = y0 + body_h
    # glass shaft and structural corner posts
    box(MAT_TOWER_GLASS, 18.4, body_h, 18.4, tx, y0, tz)
    box(MAT_GLASS_DARK, 19.0, 1.0, 19.0, tx, y0, tz)
    for fx in (-1, 1):
        for fz in (-1, 1):
            box(MAT_FIN, 1.2, body_h, 1.2, tx + fx * 9.0, y0, tz + fz * 9.0)
    for fx in (-1, 1):
        for off in (-4.4, 0.0, 4.4):
            box(MAT_FIN, 0.5, body_h, 0.65, tx + fx * 9.3, y0, tz + off)
            box(MAT_FIN, 0.65, body_h, 0.5, tx + off, y0, tz + fx * 9.3)
    # glazed lobby collar at podium roof level
    glazed_box(MAT_GLASS_PALE, 20.6, 2.4, 20.6, tx, 20.3, tz, 8, 2, MAT_FIN)
    box(MAT_BAND, 22.0, 0.5, 22.0, tx, 22.7, tz)
    # floor-by-floor horizontal spandrel bands (about 4.25 m per floor, 56 bands)
    for f in range(1, 56):
        fy = y0 + f * 4.25
        if any(abs(fy - b) < 1.4 for b in (34, 48, 78, 104, 118, 140, 164, 178, 198, 214, 228, 246)):
            continue
        for zf in (-1, 1):
            box(MAT_SPANDREL, 19.2, 0.26, 0.3, tx, fy, tz + zf * 9.38)
        for sx in (-1, 1):
            box(MAT_SPANDREL, 0.3, 0.26, 19.2, tx + sx * 9.38, fy, tz)
    # major horizontal bands
    for by in (34.0, 48.0, 104.0, 118.0, 164.0, 178.0, 214.0, 228.0):
        box(MAT_SPANDREL, 19.4, 0.9, 19.4, tx, by, tz)
    # sky lobbies / mechanical bands
    for by in (78.0, 140.0, 198.0, 246.0):
        glazed_box(MAT_GLASS_DARK, 20.2, 2.6, 20.2, tx, by, tz, 8, 1, MAT_BAND)
    # full-height corner LED strips
    for fx in (-1, 1):
        for fz in (-1, 1):
            box(MAT_SHAFT_GLOW, 0.18, 212.0, 0.18, tx + fx * 9.56, 21.0, tz + fz * 9.56)
    # illuminated logo blocks on the front facade
    box(MAT_NAVY, 1.9, 10.8, 0.28, tx, 58.0, tz + 9.78)
    for k in range(5):
        box(MAT_SHAFT_GLOW, 1.15, 1.6, 0.32, tx, 59.3 + k * 1.95, tz + 9.8)
    # vertical warm strips on upper shaft corners
    for fx in (-1, 1):
        for fz in (-1, 1):
            box(MAT_SHAFT_GLOW, 0.34, 26.0, 0.34, tx + fx * 9.3, 232.0, tz + fz * 9.3)
    # stepped crown tiers with glazed grids and warm LED edges
    crowns = ((16.8, 9.0, 258.0), (14.0, 8.0, 267.8), (10.8, 7.2, 276.6))
    for cw, ch, cy in crowns:
        glazed_box(MAT_TOWER_GLASS, cw, ch, cw, tx, cy, tz, max(4, int(round(cw / 2.4))), max(2, int(round(ch / 3.0))), MAT_BAND)
        for fx in (-1, 1):
            for fz in (-1, 1):
                box(MAT_CROWN_GLOW, 0.5, ch, 0.5, tx + fx * (cw / 2.0 - 0.1), cy, tz + fz * (cw / 2.0 - 0.1))
        for fz in (-1, 1):
            box(MAT_CROWN_GLOW, cw, 0.28, 0.24, tx, cy + ch - 0.28, tz + fz * (cw / 2.0 - 0.1))
            box(MAT_CROWN_GLOW, 0.24, 0.28, cw, tx + fz * (cw / 2.0 - 0.1), cy + ch - 0.28, tz)
        box(MAT_BAND, cw + 0.8, 0.8, cw + 0.8, tx, cy - 0.4, tz)
    # crown cap, corner mini-spires and central mast
    box(MAT_BAND, 11.6, 0.9, 11.6, tx, 283.8, tz)
    for fx in (-1, 1):
        for fz in (-1, 1):
            cyl(MAT_FIN, 0.06, 0.18, 4.2, 6, tx + fx * 4.4, 284.7, tz + fz * 4.4)
            sphere(MAT_CROWN_GLOW, 0.16, tx + fx * 4.4, 289.0, tz + fz * 4.4, 1)
    box(MAT_FIN, 3.0, 5.0, 3.0, tx, 284.7, tz)
    cyl(MAT_STEEL, 0.22, 0.95, 13.3, 8, tx, 289.7, tz)
    sphere(MAT_RED, 0.65, tx, 303.0, tz, 2)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- plaza and garden strips ----------
    box(MAT_PLAZA, 88.0, 0.4, 58.0, 0.0, 0.0, 0.0)
    for i in range(-3, 4):
        box(MAT_PAVE_LINE, 0.2, 0.04, 54.0, i * 11.0, 0.4, 0.0)
    for pz in (-21.0, -6.0, 9.0, 22.0):
        box(MAT_PAVE_LINE, 86.0, 0.04, 0.2, 0.0, 0.4, pz)
    for sx in (-1, 1):
        for i in range(4):
            gx = sx * (24.0 + i * 9.0)
            box(MAT_STONE_D, 4.6, 0.28, 14.6, gx, 0.4, -16.0)
            box(MAT_GARDEN, 4.0, 0.3, 14.0, gx, 0.68, -16.0)
            for k in range(-2, 3):
                sphere(MAT_LEAF, 0.45, gx, 1.25, -16.0 + k * 2.8, 1)
                if k % 2 == 0:
                    sphere(MAT_RED if sx > 0 else MAT_GOLD, 0.2, gx + 1.1, 1.55, -16.0 + k * 2.8, 1)

    # ---------- podium mall ----------
    box(MAT_MALL_GLASS, 64.0, 18.0, 44.0, 0.0, 0.4, -2.0)
    # glazed grids on all four podium facades
    for zf in (-1, 1):
        zfz = -2.0 + zf * 22.0
        for i in range(16):
            gx = -30.0 + i * 4.0
            box(MAT_FIN, 0.32, 18.0, 0.28, gx, 0.4, zfz + zf * 0.16)
        for by in (5.0, 9.4, 13.8):
            box(MAT_STONE_D, 64.4, 0.5, 0.6, 0.0, by, zfz + zf * 0.22)
    for sx in (-1, 1):
        sxs = sx * 32.0
        for i in range(11):
            gz = -24.0 + i * 4.4
            box(MAT_FIN, 0.28, 18.0, 0.32, sxs + sx * 0.16, 0.4, gz)
        for by in (5.0, 9.4, 13.8):
            box(MAT_STONE_D, 0.6, 0.5, 44.4, sxs + sx * 0.22, by, -2.0)
    # warm lit shop windows between piers
    for i in range(-3, 4):
        for gy in (3.0, 7.2, 11.6, 15.6):
            if abs(i) <= 1 and gy < 5:
                continue
            box(MAT_SHAFT_GLOW if (i + int(gy)) % 4 == 0 else MAT_GLASS_DARK, 3.0, 2.2, 0.14, i * 8.0, gy, 20.04)
    # stone piers + slim bronze mullions on the front
    for i in range(-4, 5):
        box(MAT_STONE, 1.8, 18.2, 1.6, i * 7.2, 0.4, 19.6)
        box(MAT_STONE_D, 2.0, 0.4, 1.8, i * 7.2, 0.4, 19.6)
        box(MAT_STONE_D, 2.0, 0.35, 1.8, i * 7.2, 18.25, 19.6)
    for i in range(8):
        box(MAT_BRONZE_FRAME, 0.36, 18.0, 1.0, -25.2 + i * 7.2, 0.4, 20.05)
    # roof cornice, deck, parapet, roof gardens and skylights
    box(MAT_STONE_D, 66.0, 1.1, 46.0, 0.0, 18.4, -2.0)
    box(MAT_DECK, 60.0, 0.8, 40.0, 0.0, 19.5, -2.0)
    box(MAT_PARAPET, 66.0, 0.6, 0.4, 0.0, 19.5, 20.9)
    box(MAT_PARAPET, 66.0, 0.6, 0.4, 0.0, 19.5, -24.9)
    for sx in (-1, 1):
        box(MAT_PARAPET, 0.4, 0.6, 45.0, sx * 32.7, 19.5, -2.0)
        box(MAT_HEDGE, 10.0, 0.55, 32.0, sx * 24.5, 19.5, -2.0)
        box(MAT_STONE_D, 10.4, 0.14, 32.4, sx * 24.5, 19.45, -2.0)
        glazed_box(MAT_GLASS_PALE, 22.0, 0.45, 6.5, sx * 10.8, 20.3, 6.0, 8, 1, MAT_BRONZE_FRAME)
        for bz in (-12.0, -2.0, 8.0):
            cyl(MAT_INK, 0.24, 0.32, 2.2, 7, sx * 24.5, 20.0, bz)
            sphere(MAT_LEAF, 1.15, sx * 24.5, 23.1, bz, 2, 1.0, 0.9, 1.0)
            sphere(MAT_HEDGE, 0.8, sx * 24.5 + 0.6, 22.2, bz + 0.5, 1)
    # entrance canopy, signs, steps, carpet and urns
    box(MAT_GOLD, 26.0, 1.0, 7.0, 0.0, 8.2, 22.6)
    box(MAT_CROWN_GLOW, 26.2, 0.16, 0.22, 0.0, 8.06, 26.15)
    for sx in (-1, 1):
        box(MAT_CROWN_GLOW, 0.22, 0.16, 6.6, sx * 13.08, 8.06, 22.6)
    box(MAT_GLASS_DARK, 20.0, 4.4, 0.4, 0.0, 2.6, 20.05)
    for k in range(-4, 5):
        box(MAT_GOLD, 0.16, 4.2, 0.46, k * 2.2, 2.7, 20.1)
    box(MAT_NAVY, 11.0, 2.2, 0.4, 0.0, 12.4, 20.3)
    for i in range(-2, 3):
        box(MAT_GOLD, 0.9, 1.1, 0.45, i * 1.9, 12.9, 20.34)
    box(MAT_NAVY, 18.0, 1.5, 0.3, 0.0, 6.1, 19.75)
    for i in range(-3, 4):
        box(MAT_CROWN_GLOW, 1.2, 0.85, 0.36, i * 2.1, 6.42, 19.72)
    stairs(24.0, 4, 0.4, 2.0, 24.5, 0.8)
    for sx in (-1, 1):
        box(MAT_STONE, 0.7, 2.0, 3.4, sx * 12.7, 0.4, 26.1)
    box(MAT_STONE, 8.0, 0.05, 4.2, 0.0, 2.05, 22.3)
    box(MAT_RED, 3.4, 0.08, 4.0, 0.0, 2.09, 22.3)
    for k in range(-2, 3):
        sphere(MAT_CROWN_GLOW, 0.22, k * 4.5, 8.0, 24.5, 1)
    for sx in (-1, 1):
        box(MAT_STONE, 7.2, 1.4, 0.22, sx * 19.5, 3.82, 20.3)
        box(MAT_NAVY, 6.4, 1.3, 0.3, sx * 19.5, 3.9, 20.38)
        for k in (-1, 0, 1):
            box(MAT_CROWN_GLOW if sx > 0 else MAT_GOLD, 1.1, 0.75, 0.34, sx * 19.5 + k * 1.7, 4.15, 20.4)
        # bronze urn flanks
        box(MAT_STONE_D, 1.6, 1.0, 1.6, sx * 14.8, 0.4, 26.5)
        cyl(MAT_GOLD, 0.62, 0.42, 0.9, 12, sx * 14.8, 1.4, 26.5)
        sphere(MAT_GOLD, 0.5, sx * 14.8, 2.3, 26.5, 2)
        # flagpoles
        for px in (14.2, 15.8):
            cyl(MAT_STEEL, 0.1, 0.16, 9.0, 8, sx * px, 0.4, 27.2)
            sphere(MAT_GOLD, 0.18, sx * px, 9.55, 27.2, 1)
            flag_wave(MAT_RED, sx * px + sx * 0.08, 6.2, 27.2, 3.2, 1.7, sx)

    # ---------- twin 303 m towers ----------
    for sx in (-1, 1):
        build_tower(sx * 15.2, -2.0)

    # ---------- plaza furniture ----------
    # bollards at z=28.6 (skipping +-12)
    for bx in (-30.0, -24.0, -18.0, -6.0, 0.0, 6.0, 18.0, 24.0, 30.0):
        cyl(MAT_STONE_D, 0.22, 0.28, 0.95, 8, bx, 0.4, 28.6)
        sphere(MAT_CROWN_GLOW, 0.22, bx, 1.55, 28.6, 1)
    # planters at +-39, z -14/0/14
    for sx in (-1, 1):
        for pz in (-14.0, 0.0, 14.0):
            box(MAT_STONE_D, 4.6, 0.55, 8.5, sx * 39.0, 0.4, pz)
            box(MAT_HEDGE, 4.0, 0.5, 7.8, sx * 39.0, 0.85, pz)
            for k in range(-2, 3):
                sphere(MAT_GOLD if k % 2 else MAT_RED, 0.36, sx * 39.0, 1.5, pz + k * 1.5, 1)
        # reflecting pools beside entrance stairs
        box(MAT_STONE, 10.2, 0.42, 4.4, sx * 23.0, 0.4, 26.0)
        box(MAT_STONE_D, 10.4, 0.14, 4.6, sx * 23.0, 0.78, 26.0)
        box(MAT_WATER, 9.4, 0.12, 3.6, sx * 23.0, 0.84, 26.0)
        for k in (-1, 0, 1):
            cyl(MAT_INK, 0.12, 0.18, 0.45, 8, sx * 23.0 + k * 2.8, 0.9, 26.0)
            sphere(MAT_WATER, 0.16, sx * 23.0 + k * 2.8, 1.38, 26.0, 1)
        # benches
        for pz in (8.0, 19.0):
            box(MAT_WOOD, 3.0, 0.18, 0.9, sx * 31.0, 0.95, pz)
            box(MAT_WOOD, 3.0, 0.55, 0.14, sx * 31.0, 1.1, pz - 0.42)
            for lx in (-1.2, 1.2):
                box(MAT_INK, 0.16, 0.55, 0.75, sx * 31.0 + lx, 0.4, pz)
    # lamp posts at z=19 with banners
    for lx in (-36.0, -28.0, -20.0, 20.0, 28.0, 36.0):
        cyl(MAT_STONE_D, 0.3, 0.4, 0.2, 8, lx, 0.4, 19.0)
        cyl(MAT_INK, 0.16, 0.24, 4.8, 8, lx, 0.4, 19.0)
        sphere(MAT_CROWN_GLOW, 0.5, lx, 5.5, 19.0, 2)
        if abs(lx) <= 30:
            box(MAT_RED, 0.72, 2.4, 0.12, lx + 0.55, 3.3, 19.0)
            box(MAT_GOLD, 0.46, 0.6, 0.16, lx + 0.55, 4.9, 19.0)
    # trees
    for tx, tz in ((-34.0, 25.0), (-26.0, 25.0), (26.0, 25.0), (34.0, 25.0), (-42.0, 25.0), (42.0, 25.0),
                   (-42.0, -25.0), (42.0, -25.0), (-20.0, 27.0), (20.0, 27.0)):
        tree(tx, tz, 0.8, 0.4)
        cyl(MAT_STONE_D, 0.7, 0.82, 0.18, 8, tx, 0.4, tz)

    # ---------- finalize ----------
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        me = bpy.data.meshes.new(f"gl303_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"gl303_{name}", me)
        scene.collection.objects.link(ob)
        mesh_objects.append(ob)
    bpy.context.view_layer.update()

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_tangents=False,
        export_normals=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        use_selection=False,
    )
    summary = {
        "asset": "lm_greenland_303",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("GREENLAND_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
