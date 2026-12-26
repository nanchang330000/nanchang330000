"""Build 江西省博物馆 (Jiangxi Museum) as a compressed GLB inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_jx_museum.py

Game convention: metres, +y up, +z front. 88 x 64 m plaza, dark raised podium with
bronze portal and glazed band, 62 x 25 x 38 m "treasure box" volume wrapped in cream
vertical fins, two dark upper glazed boxes, roof parapet / glass courtyard / PV racks,
twin reflecting pools, three front stair flights, rear service stairs, side stair cores
and canopy, bronze relief pylons, 14 trees, hedges, lamps and a monumental bronze ding
on the front plaza, aligned with landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_jx_museum.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

BASE_Y = 5.45
MW, MH, MD, MZ = 62.0, 25.0, 38.0, -5.0
FRONT_Z = MZ + MD / 2.0
BACK_Z = MZ - MD / 2.0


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


MAT_PLAZA = material("plaza_paving", 0xD6D0C4, roughness=0.92)
MAT_PLAZA_LINE = material("plaza_joint", 0xCBC4B7, roughness=0.9)
MAT_STONE = material("podium_trim", 0xCFC5B2, roughness=0.86)
MAT_PODIUM = material("podium_dark", 0x353B42, roughness=0.60)
MAT_CREAM = material("museum_cream", 0xDED3BE, roughness=0.84)
MAT_FIN = material("fin_cream", 0xE8DEC8, roughness=0.80)
MAT_WATER = material("pool_water", 0x6FA6C8, roughness=0.22, emission=0x203A4A, emission_strength=0.25)
MAT_GLASS_DARK = material("glass_deep", 0x1A2630, roughness=0.24, metallic=0.35, emission=0x0c141c, emission_strength=0.25)
MAT_GLASS = material("facade_glass", 0x264459, roughness=0.24, metallic=0.32, emission=0x162936, emission_strength=0.38)
MAT_GLASS_PALE = material("glass_pale", 0xA8C8DD, roughness=0.28, emission=0x3a5668, emission_strength=0.5)
MAT_BRONZE_D = material("bronze_frame", 0x5A452C, roughness=0.44, metallic=0.52)
MAT_BRONZE = material("bronze", 0x735632, roughness=0.44, metallic=0.52)
MAT_BRONZE_L = material("bronze_light", 0x866538, roughness=0.42, metallic=0.48)
MAT_BRONZE_DK = material("bronze_patina", 0x5C4628, roughness=0.52, metallic=0.42)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.35)
MAT_GLOW = material("warm_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_RED = material("accent_red", 0xB23A2C, roughness=0.64)
MAT_DARK = material("mullion_dark", 0x22272C, roughness=0.48, metallic=0.28)
MAT_METAL = material("pole_metal", 0xBFC6CC, roughness=0.45, metallic=0.35)
MAT_GRANITE_D = material("granite_dark", 0x9C9280, roughness=0.9)
MAT_LEAF = material("hedge_leaf", 0x557A4D, roughness=0.85)
MAT_SOLAR = material("solar_panel", 0x5D6368, roughness=0.58, metallic=0.25)
MAT_EQUIP = material("roof_equip", 0xB9B4A6, roughness=0.8)
MAT_SUPPORT = material("rack_steel", 0x8F9AA2, roughness=0.5, metallic=0.3)
MAT_SIGN = material("sign_navy", 0x27364A, roughness=0.5)
MAT_CAPTION = material("caption_grey", 0x4A4F55, roughness=0.6, metallic=0.2)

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
    if r <= 0.20 and subdiv > 0:
        subdiv = 0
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


def stairs(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float, x_center: float = 0.0, direction: float = 1.0) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        top = top_y - rise * i
        box(MAT_STONE, width, top - base_y, run + 0.02, x_center, base_y, z_edge + direction * run * (i + 0.5))


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.35) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_BRONZE_D, [MAT_LEAF])


def flag_wave(mat, x0: float, y_bottom: float, z: float, width: float, height: float) -> None:
    verts, faces = [], []
    for i in range(5):
        u = i / 4.0
        x = x0 + u * width
        wave = math.sin(u * math.pi * 1.7) * 0.26
        verts.append((x, y_bottom + height, z + wave))
        verts.append((x, y_bottom, z + wave))
    for i in range(4):
        a = i * 2
        b = a + 1
        c = a + 2
        d = c + 1
        faces.append((a, c, b))
        faces.append((b, c, d))
    add_mesh(mat, verts, faces, smooth=True)


def glazed_grid_front(w: float, h: float, cols: int, rows: int, x: float, y_bottom: float, z: float, glass_mat, frame_mat, frame_w: float = 0.22, depth: float = 0.28) -> None:
    box(glass_mat, w, h, 0.2, x, y_bottom, z)
    box(frame_mat, w + 0.2, frame_w, depth, x, y_bottom - frame_w / 2.0, z + 0.05)
    box(frame_mat, w + 0.2, frame_w, depth, x, y_bottom + h - frame_w / 2.0, z + 0.05)
    for i in range(cols + 1):
        fx = x - w / 2.0 + w * i / cols
        box(frame_mat, frame_w * 0.75, h, depth * 0.85, fx, y_bottom, z + 0.06)
    for j in range(1, rows):
        fy = y_bottom + h * j / rows
        box(frame_mat, w, frame_w * 0.75, depth * 0.85, x, fy, z + 0.06)


def tilted_panel(mat, w: float, length: float, thick: float, x: float, y: float, z: float, angle: float) -> None:
    # panel runs along x, slopes in z by angle around x (front edge drops)
    ca, sa = math.cos(angle), math.sin(angle)
    hl, ht = length / 2.0, thick / 2.0
    hw = w / 2.0
    # local panel coords: (x, y', z'); rotate around x: y' = yl*ca - zl*sa, z' = yl*sa + zl*ca
    def p(px, py, pz):
        return (x + px, y + py * ca - pz * sa, z + py * sa + pz * ca)
    verts = [
        p(-hw, ht, -hl), p(hw, ht, -hl), p(hw, ht, hl), p(-hw, ht, hl),
        p(-hw, -ht, -hl), p(hw, -ht, -hl), p(hw, -ht, hl), p(-hw, -ht, hl),
    ]
    faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    add_mesh(mat, verts, faces)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- plaza, podium and reflecting pools ----------
    box(MAT_PLAZA, 88.0, 0.35, 64.0, 0.0, 0.0, 0.0)
    for i in range(-4, 5):
        box(MAT_PLAZA_LINE, 0.18, 0.03, 62.0, i * 9.5, 0.345, 0.0)
    for j in range(-3, 4):
        box(MAT_PLAZA_LINE, 86.0, 0.03, 0.18, 0.0, 0.345, j * 9.5)
    box(MAT_STONE, 76.0, 0.3, 54.0, 0.0, 0.35, -2.0)
    box(MAT_PODIUM, 70.0, 4.8, 46.0, 0.0, 0.65, -4.0)
    box(MAT_STONE, 70.4, 0.24, 46.4, 0.0, 5.33, -4.0)
    # podium glazing band + bronze portal
    glazed_grid_front(64.0, 3.2, 14, 2, 0.0, 1.4, 19.1, MAT_GLASS, MAT_DARK, 0.2, 0.3)
    box(MAT_BRONZE_D, 13.0, 4.4, 1.0, 0.0, 0.65, 19.6)
    box(MAT_GLASS_DARK, 10.5, 3.8, 0.4, 0.0, 0.9, 20.15)
    box(MAT_GLASS_PALE, 8.6, 3.2, 0.24, 0.0, 1.15, 20.36)
    for mx in (-3.2, -1.6, 0.0, 1.6, 3.2):
        box(MAT_BRONZE_D, 0.22, 3.25, 0.34, mx, 1.1, 20.4)
    box(MAT_GOLD, 8.9, 0.22, 0.36, 0.0, 1.0, 20.42)
    for sx in (-1, 1):
        cyl(MAT_BRONZE_D, 0.36, 0.42, 4.2, 12, sx * 6.2, 0.65, 20.0)
        box(MAT_BRONZE_D, 1.1, 0.35, 1.1, sx * 6.2, 0.65, 20.0)
        box(MAT_BRONZE_D, 1.1, 0.35, 1.1, sx * 6.2, 4.65, 20.0)
        sphere(MAT_GLOW, 0.28, sx * 8.4, 4.1, 19.9, 1)
    box(MAT_GOLD, 13.4, 0.4, 1.4, 0.0, 5.0, 19.7)
    # warm LED podium edge
    box(MAT_GLOW, 70.05, 0.14, 0.2, 0.0, 5.12, 19.03)
    for sx in (-1, 1):
        box(MAT_GLOW, 0.2, 0.14, 46.05, sx * 35.03, 5.12, -4.0)
    # front stairs and side flights (z 19..25)
    stairs(30.0, 8, 0.4, BASE_Y, 19.0, 0.75, 0.0, 1.0)
    stairs(12.0, 8, 0.4, BASE_Y, 19.0, 0.75, -25.0, 1.0)
    stairs(12.0, 8, 0.4, BASE_Y, 19.0, 0.75, 25.0, 1.0)
    # stair cheek walls / handrails
    for sx in (-1, 1):
        for cx in (15.2, 19.0, 31.0):
            if cx == 19.0:
                continue
            box(MAT_STONE, 0.55, 1.1, 6.4, sx * cx, 0.4, 22.0)
        for cx in (-31.0, -19.0, -15.0, 15.0, 19.0, 31.0):
            box(MAT_STONE, 0.5, 0.9, 6.2, cx, 0.4, 22.0)
            for zz in (19.2, 22.0, 24.8):
                sphere(MAT_GLOW, 0.14, cx, 1.45, zz, 1)
    # rear service stairs
    stairs(20.0, 6, 0.4, BASE_Y, -26.5, 0.75, 0.0, -1.0)
    # twin reflecting pools
    for sx in (-1, 1):
        px = sx * 23.0
        box(MAT_STONE, 13.6, 0.42, 4.9, px, 0.35, 27.5)
        box(MAT_STONE, 13.8, 0.16, 5.1, px, 0.77, 27.5)
        box(MAT_WATER, 12.4, 0.1, 3.7, px, 0.8, 27.5)
        for k in (-1, 0, 1):
            cyl(MAT_BRONZE_DK, 0.14, 0.2, 0.5, 8, px + k * 3.4, 0.86, 27.5)
            sphere(MAT_WATER, 0.16, px + k * 3.4, 1.38, 27.5, 1)
        for k in (-1, 1):
            sphere(MAT_GLOW, 0.2, px + k * 5.4, 1.05, 27.5, 1)

    # ---------- main treasure box volume ----------
    box(MAT_CREAM, MW, MH, MD, 0.0, BASE_Y, MZ)
    for sx in (-1, 1):
        for fz in (-1, 1):
            box(MAT_FIN, 1.0, MH + 0.2, 1.0, sx * (MW / 2 - 0.5), BASE_Y, MZ + fz * (MD / 2 - 0.5))
    # ground-level glass bands front and sides
    glazed_grid_front(MW - 6, 2.6, 14, 1, 0.0, BASE_Y + 0.6, FRONT_Z + 0.16, MAT_GLASS, MAT_DARK, 0.16, 0.26)
    for sx in (-1, 1):
        box(MAT_GLASS, 0.2, 2.6, MD - 8, sx * (MW / 2 + 0.16), BASE_Y + 0.6, MZ)
        for gz in range(-12, 13, 4):
            box(MAT_DARK, 0.26, 2.6, 0.16, sx * (MW / 2 + 0.2), BASE_Y + 0.6, MZ + gz)
        box(MAT_DARK, 0.26, 0.16, MD - 8, sx * (MW / 2 + 0.2), BASE_Y + 1.8, MZ)
    # horizontal floor-joint bands
    for by in (5.2, 10.2, 15.2, 20.2):
        box(MAT_STONE, MW + 0.2, 0.24, 0.42, 0.0, BASE_Y + by, FRONT_Z + 0.12)
        box(MAT_STONE, MW + 0.2, 0.24, 0.42, 0.0, BASE_Y + by, BACK_Z - 0.12)
        for sx in (-1, 1):
            box(MAT_STONE, 0.42, 0.24, MD + 0.2, sx * (MW / 2 + 0.12), BASE_Y + by, MZ)
    # wall-wash LED strips
    box(MAT_GLOW, MW - 2, 0.1, 0.16, 0.0, BASE_Y + 0.28, FRONT_Z + 0.38)
    box(MAT_GLOW, MW + 0.3, 0.1, 0.16, 0.0, BASE_Y + MH + 0.68, FRONT_Z + 0.26)
    for sx in (-1, 1):
        box(MAT_GLOW, 0.16, 0.1, MD + 0.3, sx * (MW / 2 + 0.26), BASE_Y + MH + 0.68, MZ)
    # vertical fins front/back and sides
    for i in range(49):
        fx = -MW / 2.0 + 0.7 + (i * (MW - 1.4)) / 48.0
        box(MAT_FIN, 0.34, MH - 1.2, 0.62, fx, BASE_Y + 0.6, FRONT_Z + 0.31)
        box(MAT_FIN, 0.34, MH - 1.2, 0.62, fx, BASE_Y + 0.6, BACK_Z - 0.31)
    for i in range(15):
        fz = BACK_Z + 1.0 + (i * (MD - 2.0)) / 14.0
        for sx in (-1, 1):
            box(MAT_FIN, 0.62, MH - 1.2, 0.34, sx * (MW / 2 + 0.31), BASE_Y + 0.6, fz)
    # two dark glazed boxes on upper front facade
    box(MAT_STONE, 15.2, 8.8, 0.7, -19.0, BASE_Y + 14.6, FRONT_Z + 0.28)
    glazed_grid_front(13.5, 7.2, 5, 2, -19.0, BASE_Y + 15.4, FRONT_Z + 0.55, MAT_GLASS, MAT_DARK, 0.2, 0.24)
    box(MAT_STONE, 21.0, 10.1, 0.75, 9.0, BASE_Y + 13.3, FRONT_Z + 0.3)
    glazed_grid_front(19.0, 8.4, 7, 2, 9.0, BASE_Y + 14.2, FRONT_Z + 0.6, MAT_GLASS_DARK, MAT_DARK, 0.22, 0.26)
    for gx, gw, gy in ((-19.0, 13.5, BASE_Y + 15.4), (9.0, 19.0, BASE_Y + 14.2)):
        box(MAT_DARK, gw + 0.3, 0.22, 1.5, gx, BASE_Y + 19.0, FRONT_Z + 0.66)
        for k in range(-2, 3):
            box(MAT_DARK, 0.16, 8.2, 1.42, gx + k * (gw / 6.0), gy - 0.6, FRONT_Z + 0.62)
        # warm interior glints
        for k in (-1, 1):
            box(MAT_GLOW, gw * 0.24, 1.4, 0.12, gx + k * gw * 0.2, gy + 2.0, FRONT_Z + 0.72)
    # museum sign above entrance (six gold characters on navy)
    box(MAT_SIGN, 18.4, 2.4, 0.5, 0.0, BASE_Y - 0.2, FRONT_Z + 1.1)
    for i in range(-2, 3):
        for k in (-0.5, 0.5):
            box(MAT_GOLD, 1.8, 1.4, 0.55, i * 2.75 + k * 0.55, BASE_Y + 0.3, FRONT_Z + 1.15)
    box(MAT_GOLD, 18.6, 0.12, 0.56, 0.0, BASE_Y + 2.18, FRONT_Z + 1.15)

    # ---------- roof ----------
    box(MAT_STONE, MW + 0.4, 1.0, MD + 0.4, 0.0, BASE_Y + MH - 0.2, MZ)
    roof_y = BASE_Y + MH + 0.8
    box(MAT_STONE, 26.0, 0.5, 16.0, 0.0, roof_y, MZ - 2.0)
    box(MAT_GLASS, 22.0, 0.45, 12.0, 0.0, roof_y + 0.45, MZ - 2.0)
    for bz in (-5.6, 5.6):
        box(MAT_DARK, 21.0, 0.18, 0.3, 0.0, roof_y + 0.95, MZ - 2.0 + bz)
    for bx in (-7.2, -2.4, 2.4, 7.2):
        box(MAT_DARK, 0.3, 0.18, 11.0, bx, roof_y + 0.95, MZ - 2.0)
    box(MAT_EQUIP, 10.0, 2.2, 6.0, -18.0, BASE_Y + MH + 0.6, MZ - 8.0)
    box(MAT_EQUIP, 8.0, 1.8, 5.0, 17.0, BASE_Y + MH + 0.6, MZ - 8.0)
    # rooftop PV arrays on south-facing tilted racks
    pv_angle = 0.26
    pv_ca, pv_sa = math.cos(pv_angle), math.sin(pv_angle)
    pv_y = BASE_Y + MH + 1.56
    for px in (-22.0, -8.0, 8.0, 22.0):
        pz = MZ + 8.4
        tilted_panel(MAT_SOLAR, 10.5, 5.2, 0.16, px, pv_y, pz, pv_angle)
        for ox in (-4.0, 0.0, 4.0):
            # rear tall leg and front short leg tucked beneath the tilted panel
            box(MAT_SUPPORT, 0.18, 1.18, 0.18, px + ox, BASE_Y + MH + 0.8, pz - 1.6)
            box(MAT_SUPPORT, 0.18, 0.36, 0.18, px + ox, BASE_Y + MH + 0.8, pz + 1.6)
            beam(MAT_SUPPORT, (px + ox, BASE_Y + MH + 1.94, pz - 1.6), (px + ox, BASE_Y + MH + 1.12, pz + 1.6), 0.06, 4)
        for k in range(-2, 3):
            # silver grid lines riding the top surface of the south-facing panel
            y0 = pv_y + 0.09 * pv_ca - (-2.55) * pv_sa
            z0 = pz + 0.09 * pv_sa + (-2.55) * pv_ca
            y1 = pv_y + 0.09 * pv_ca - 2.55 * pv_sa
            z1 = pz + 0.09 * pv_sa + 2.55 * pv_ca
            beam(MAT_SUPPORT, (px + k * 2.1, y0, z0), (px + k * 2.1, y1, z1), 0.045, 4)

    # ---------- side glazed stair cores ----------
    for sx in (-1, 1):
        ccx = sx * (MW / 2 + 0.55)
        box(MAT_GLASS, 0.5, 17.0, 5.0, ccx, BASE_Y + 3.4, MZ - 1.0)
        for k in range(-2, 3):
            box(MAT_DARK, 0.58, 0.16, 5.2, ccx, BASE_Y + 3.4 + 3.0 * (k + 2) + 1.5, MZ - 1.0)
        for fz in (-3.7, 1.7):
            box(MAT_BRONZE_L, 0.66, 17.6, 0.32, sx * (MW / 2 + 0.6), BASE_Y + 3.1, MZ - 1.0 + fz)
        for fy in (2.9, 20.2):
            box(MAT_BRONZE_L, 0.66, 0.32, 5.6, sx * (MW / 2 + 0.6), BASE_Y + fy, MZ - 1.0)
        # side glass balustrade around roof edge
        box(MAT_BRONZE_L, 0.24, 0.28, MD + 0.4, sx * (MW / 2 + 0.45), BASE_Y + MH + 0.85, MZ)
    # side entrance canopy
    box(MAT_DARK, 10.0, 0.35, 5.0, 27.0, BASE_Y - 0.3, 16.5)
    for px in (23.5, 30.5):
        cyl(MAT_DARK, 0.22, 0.26, 4.9, 8, px, 0.65, 18.6)
        sphere(MAT_GLOW, 0.16, px, 5.25, 18.6, 1)

    # ---------- bronze relief pylons, ding sculpture, caption stele ----------
    for sx in (-1, 1):
        box(MAT_GRANITE_D, 1.5, 3.8, 1.2, sx * 16.8, 0.35, 22.5)
        box(MAT_STONE, 1.7, 0.2, 1.4, sx * 16.8, 4.15, 22.5)
        box(MAT_BRONZE_L, 1.1, 2.5, 0.2, sx * 16.8, 1.0, 23.14)
        for k in range(3):
            box(MAT_GOLD, 0.72, 0.5, 0.24, sx * 16.8, 1.3 + k * 0.72, 23.16)
    ding_z = 28.5
    box(MAT_STONE, 8.6, 0.25, 8.6, 0.0, 0.35, ding_z)
    box(MAT_GRANITE_D, 6.5, 0.7, 6.5, 0.0, 0.35, ding_z)
    for k in range(3):
        a = k * math.pi * 2.0 / 3.0
        lx, lz = math.cos(a) * 1.5, ding_z + math.sin(a) * 1.5
        cyl(MAT_BRONZE, 0.34, 0.42, 1.9, 12, lx, 1.05, lz)
        cyl(MAT_BRONZE_DK, 0.46, 0.46, 0.22, 12, lx, 1.55, lz)
        sphere(MAT_BRONZE_L, 0.3, lx, 2.98, lz, 1, 1.0, 0.6, 1.0)
    cyl(MAT_BRONZE, 2.4, 1.8, 3.0, 20, 0.0, 2.55, ding_z)
    cyl(MAT_BRONZE_L, 2.46, 2.46, 0.5, 20, 0.0, 3.55, ding_z)
    for i in range(12):
        a = (i / 12.0) * math.pi * 2.0
        sphere(MAT_GOLD, 0.16, math.cos(a) * 2.48, 4.15, ding_z + math.sin(a) * 2.48, 1)
        box(MAT_BRONZE_DK, 0.34, 0.42, 0.24, math.cos(a) * 2.1, 2.85, ding_z + math.sin(a) * 2.1)
    cyl(MAT_BRONZE, 2.55, 2.55, 0.35, 20, 0.0, 5.55, ding_z)
    cyl(MAT_BRONZE_DK, 0.95, 1.6, 1.0, 14, 0.0, 5.9, ding_z)
    cyl(MAT_BRONZE_L, 0.72, 0.88, 0.36, 14, 0.0, 6.9, ding_z)
    for sx in (-2.0, 2.0):
        box(MAT_BRONZE, 0.4, 1.7, 0.9, sx, 5.85, ding_z)
        box(MAT_BRONZE_L, 0.36, 0.3, 1.0, sx, 7.3, ding_z)
        sphere(MAT_BRONZE_DK, 0.2, sx, 7.0, ding_z, 1)
    # caption stele
    box(MAT_CAPTION, 1.6, 1.1, 0.28, 5.4, 0.9, ding_z + 1.2)
    box(MAT_SIGN, 1.3, 0.26, 0.32, 5.4, 1.35, ding_z + 1.21)
    for k in (-1, 0, 1):
        box(MAT_GOLD, 0.24, 0.32, 0.34, 5.4 + k * 0.36, 1.62, ding_z + 1.22)
    cyl(MAT_CAPTION, 0.12, 0.16, 0.6, 6, 5.4, 0.35, ding_z + 1.2)

    # ---------- entrance queue stanchions ----------
    for qz in (16.2, 17.4):
        for k in range(-3, 4):
            cyl(MAT_GOLD, 0.06, 0.08, 0.95, 6, k * 1.9, BASE_Y, qz)
            sphere(MAT_GOLD, 0.11, k * 1.9, BASE_Y + 1.05, qz, 1)
        box(MAT_RED, 11.4, 0.05, 0.05, 0.0, BASE_Y + 0.72, qz)

    # ---------- flagpoles, trees, hedges, lamps ----------
    for fx in (-32.0, -27.0, 27.0, 32.0):
        cyl(MAT_METAL, 0.1, 0.16, 12.0, 8, fx, 0.35, 22.0)
        sphere(MAT_GOLD, 0.18, fx, 12.45, 22.0, 1)
        flag_wave(MAT_RED, fx + (0.08 if fx > 0 else -0.08), 9.8, 22.0, 4.0, 2.4)
    for tx, tz in ((-38.0, 18.0), (38.0, 18.0), (-38.0, 4.0), (38.0, 4.0), (-24.0, 30.0), (24.0, 30.0),
                   (-41.0, -14.0), (41.0, -14.0), (-41.0, 10.0), (41.0, 10.0),
                   (-30.0, -29.0), (-10.0, -29.0), (10.0, -29.0), (30.0, -29.0)):
        tree(tx, tz, 0.9, 0.35)
    # hedges with layered blossom tufts
    box(MAT_LEAF, 62.0, 0.75, 1.1, 0.0, 0.35, -30.2)
    for k in range(-6, 7):
        sphere(MAT_LEAF, 0.34, k * 4.8, 1.08, -30.2, 2, 1.25, 0.52, 1.05)
        sphere(MAT_RED if k % 2 else MAT_GOLD, 0.11, k * 4.8, 1.26, -30.2, 2)
    for sx in (-1, 1):
        box(MAT_LEAF, 1.1, 0.75, 46.0, sx * 42.8, 0.35, -2.0)
        for k in range(-3, 4):
            sphere(MAT_LEAF, 0.34, sx * 42.8, 1.08, -2.0 + k * 6.2, 2, 1.05, 0.52, 1.25)
            sphere(MAT_GOLD if k % 2 else MAT_RED, 0.11, sx * 42.8, 1.26, -2.0 + k * 6.2, 2)
    for sx in (-34.0, 34.0):
        cyl(MAT_DARK, 0.16, 0.24, 5.2, 8, sx, 0.35, 26.0)
        sphere(MAT_GLOW, 0.5, sx, 5.9, 26.0, 2)
        cyl(MAT_GOLD, 0.2, 0.3, 0.2, 8, sx, 5.5, 26.0)

    # ---------- additional facade, roof and stair detailing ----------
    # fin base/top collars on the main vertical fins
    for i in range(49):
        fx = -MW / 2.0 + 0.7 + (i * (MW - 1.4)) / 48.0
        for fz in (FRONT_Z + 0.31, BACK_Z - 0.31):
            box(MAT_STONE, 0.52, 0.24, 0.56, fx, BASE_Y + 0.38, fz)
            box(MAT_STONE, 0.52, 0.24, 0.56, fx, BASE_Y + MH - 0.82, fz)
    for i in range(15):
        fz = BACK_Z + 1.0 + (i * (MD - 2.0)) / 14.0
        for sx in (-1, 1):
            fx = sx * (MW / 2 + 0.31)
            box(MAT_STONE, 0.56, 0.24, 0.52, fx, BASE_Y + 0.38, fz)
            box(MAT_STONE, 0.56, 0.24, 0.52, fx, BASE_Y + MH - 0.82, fz)
    # slim secondary fins between the main fins (front/back)
    for i in range(47):
        fx = -MW / 2.0 + 1.35 + (i * (MW - 2.7)) / 46.0
        box(MAT_STONE, 0.16, MH - 2.2, 0.36, fx, BASE_Y + 1.1, FRONT_Z + 0.26)
        box(MAT_STONE, 0.16, MH - 2.2, 0.36, fx, BASE_Y + 1.1, BACK_Z - 0.26)
    # podium panel joints front/sides
    for px in range(-32, 33, 4):
        if abs(px) < 10:
            continue
        box(MAT_DARK, 0.18, 4.2, 0.16, px, 0.9, 19.02)
    for sx in (-1, 1):
        for pz in range(-24, 19, 4):
            box(MAT_DARK, 0.16, 4.2, 0.18, sx * 35.02, 0.9, pz)
    # roof perimeter railing
    rail_y = BASE_Y + MH + 0.9
    for tx in range(-30, 31, 3):
        for tz in (-24.2, 14.2):
            box(MAT_METAL, 0.16, 1.0, 0.16, tx, rail_y, tz)
    for tz in range(-21, 13, 3):
        for tx in (-31.2, 31.2):
            box(MAT_METAL, 0.16, 1.0, 0.16, tx, rail_y, tz)
    for tz in (-24.2, 14.2):
        box(MAT_METAL, 61.2, 0.14, 0.2, 0.0, rail_y + 1.0, tz)
        box(MAT_METAL, 61.2, 0.1, 0.14, 0.0, rail_y + 0.52, tz)
    for tx in (-31.2, 31.2):
        box(MAT_METAL, 0.2, 0.14, 38.4, tx, rail_y + 1.0, MZ)
        box(MAT_METAL, 0.14, 0.1, 38.4, tx, rail_y + 0.52, MZ)
    # stair handrails (sloped beams + posts)
    for hx, z0, y0, z1, y1 in (
        (-15.2, 19.2, 1.3, 24.8, 6.3), (15.2, 19.2, 1.3, 24.8, 6.3),
        (-19.0, 19.2, 1.3, 24.8, 6.3), (19.0, 19.2, 1.3, 24.8, 6.3),
        (-31.0, 19.2, 1.3, 24.8, 6.3), (31.0, 19.2, 1.3, 24.8, 6.3),
    ):
        beam(MAT_DARK, (hx, y0 + 1.0, z0), (hx, y1 + 1.0, z1), 0.075, 6)
        for t in (0.0, 0.5, 1.0):
            zz = z0 + (z1 - z0) * t
            yy = y0 + (y1 - y0) * t
            box(MAT_DARK, 0.14, 1.05, 0.14, hx, yy, zz)
            sphere(MAT_GOLD, 0.11, hx, yy + 1.1, zz, 1)
    # glass courtyard roof mullions
    for bx in (-8.8, -4.4, 0.0, 4.4, 8.8):
        box(MAT_DARK, 0.24, 0.16, 12.2, bx, roof_y + 0.68, MZ - 2.0)
    for bz in (-4.0, 0.0, 4.0):
        box(MAT_DARK, 22.2, 0.16, 0.24, 0.0, roof_y + 0.68, MZ - 2.0 + bz)
    # tree pits
    for tx, tz in ((-38.0, 18.0), (38.0, 18.0), (-38.0, 4.0), (38.0, 4.0), (-24.0, 30.0), (24.0, 30.0),
                   (-41.0, -14.0), (41.0, -14.0), (-41.0, 10.0), (41.0, 10.0),
                   (-30.0, -29.0), (-10.0, -29.0), (10.0, -29.0), (30.0, -29.0)):
        box(MAT_STONE, 1.6, 0.12, 1.6, tx, 0.35, tz)
        box(MAT_GRANITE_D, 1.2, 0.14, 1.2, tx, 0.37, tz)
    # extra ding details: second stud row and raised taotie blocks
    for i in range(12):
        a = (i / 12.0) * math.pi * 2.0
        sphere(MAT_BRONZE_L, 0.12, math.cos(a) * 2.18, 2.95, ding_z + math.sin(a) * 2.18, 1)
        box(MAT_BRONZE_DK, 0.42, 0.26, 0.2, math.cos(a) * 2.12, 4.75, ding_z + math.sin(a) * 2.12)
    # side balustrade posts around roof equipment
    for ex in (-18.0, 17.0):
        box(MAT_SUPPORT, 10.0, 0.18, 0.2, ex, BASE_Y + MH + 2.95, MZ - 8.0)
        box(MAT_SUPPORT, 0.2, 0.18, 6.0, ex - 4.8, BASE_Y + MH + 2.95, MZ - 8.0)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "museum_cream": 6.5,
        "podium_dark": 5.5,
        "plaza_paving": 8.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_CREAM,
        pbr_textures.make_panel_facade_maps(128, base_rgb=(220, 210, 188), tag="jxm_cream", rows_n=4, cols_n=4, include_norm=True),
        normal_strength=0.65,
    )
    pbr_textures.wire_pbr_maps(
        MAT_PODIUM,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(56, 62, 70), tag="jxm_basalt", rows_n=4, cols_n=4, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(210, 204, 192), tag="jxm_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"jxm_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"jxm_{name}", me)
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
        "asset": "lm_jx_museum",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("JXMUSEUM_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
