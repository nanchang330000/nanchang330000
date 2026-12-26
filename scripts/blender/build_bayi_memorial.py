"""Build 八一起义纪念馆 / 江西大旅社 (Bayi Memorial) as a compressed GLB in Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_bayi_memorial.py

Game convention: metres, +y up, +z front. Paved forecourt 92 x 64 m, grey-brick four-storey
Jiangxi Grand Hotel (46 x 15 m at z=-10, 16.7 m body height + penthouse/flagpole), arched
windows and continuous stone balconies on three floors, central arched entrance with
coloured fanlight, modern exhibition wing at x=32, bronze statue group on the forecourt
plinth at z=21, planters, trees, lamps and bollards, matching landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_bayi_memorial.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

BW, BD, BZ = 46.0, 15.0, -10.0
Y0 = 0.3
GROUND_H = 5.0
FLOOR_H = 3.9
BODY_H = GROUND_H + 3 * FLOOR_H
FRONT_Z = BZ + BD / 2.0
BACK_Z = BZ - BD / 2.0
TOP_Y = Y0 + BODY_H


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


MAT_PLAZA = material("forecourt_paving", 0xD9D1C0, roughness=0.92)
MAT_PLAZA_LIGHT = material("forecourt_panel", 0xCFC7B5, roughness=0.9)
MAT_PLAZA_LINE = material("forecourt_joint", 0xB8B09F, roughness=0.9)
MAT_GREY = material("brick_grey", 0x9C9D9B, roughness=0.88)
MAT_GREY_L = material("stone_light_grey", 0xB6B4AB, roughness=0.84)
MAT_GREY_D = material("stone_dark_grey", 0x7F807D, roughness=0.88)
MAT_RED_WIN = material("window_red_frame", 0x8C2F26, roughness=0.62)
MAT_GLASS_D = material("glass_dark", 0x27343C, roughness=0.32, emission=0x101b22, emission_strength=0.3)
MAT_GLASS_PALE = material("glass_pale", 0xA8C6D8, roughness=0.3, emission=0x4a6a7c, emission_strength=0.5)
MAT_GLASS_WING = material("glass_wing", 0x2F4F63, roughness=0.3, emission=0x162a36, emission_strength=0.35)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.3)
MAT_STONE_L = material("stone_cream", 0xE6E0D2, roughness=0.84)
MAT_STEEL = material("steel", 0xBFC6CC, roughness=0.45, metallic=0.35)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.25)
MAT_LEAF = [material(f"leaf_{i}", c, roughness=0.85) for i, c in enumerate((0x3F744F, 0x5E9765))]
MAT_BRONZE = material("bronze", 0x7A5A34, roughness=0.46, metallic=0.5)
MAT_BRONZE_D = material("bronze_dark", 0x5F4628, roughness=0.5, metallic=0.45)
MAT_GLOW = material("lamp_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_FLAG = material("flag_red", 0xC43226, roughness=0.66)
MAT_SIGN = material("sign_navy", 0x27364A, roughness=0.5)
MAT_ROOF_DECK = material("roof_deck", 0x707272, roughness=0.86)
MAT_VENT = material("roof_vent", 0xB9B4A6, roughness=0.82)
MAT_FAN_BLUE = material("fan_blue", 0x2F62C9, roughness=0.4)
MAT_FAN_GREEN = material("fan_green", 0x2F7D5F, roughness=0.45)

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


def arch_solid(mat, x: float, y_bottom: float, width: float, height: float, z0: float, depth: float, segs: int = 10) -> None:
    """Extruded round-top arch plate from z0 to z0+depth."""
    hw = width / 2.0
    rect_h = max(0.05, height - hw)
    pts: list[tuple[float, float]] = [(-hw, 0.0), (hw, 0.0)]
    for i in range(segs + 1):
        a = (i / segs) * math.pi
        pts.append((math.cos(a) * hw, rect_h + math.sin(a) * hw))
    # front/back fans
    verts = []
    for z in (z0, z0 + depth):
        for px, py in pts:
            verts.append((x + px, y_bottom + py, z))
    n = len(pts)
    faces = []
    # centroid fan for caps
    c0 = len(verts)
    verts.append((x, y_bottom + rect_h * 0.55, z0))
    c1 = len(verts)
    verts.append((x, y_bottom + rect_h * 0.55, z0 + depth))
    for i in range(n):
        j = (i + 1) % n
        faces.append((c0, i, j))
        faces.append((c1, n + j, n + i))
        faces.append((i, n + i, n + j))
        faces.append((i, n + j, j))
    add_mesh(mat, verts, faces)


def arch_window(x: float, y_bottom: float, w: float, h: float, z_face: float, direction: int) -> None:
    # layered outer stone frame, red wooden frame and dark glass
    if direction > 0:
        arch_solid(MAT_GREY_L, x, y_bottom - 0.1, w + 0.55, h + 0.5, z_face + 0.02, 0.24)
        arch_solid(MAT_RED_WIN, x, y_bottom, w, h, z_face + 0.12, 0.2)
        arch_solid(MAT_GLASS_D, x, y_bottom + 0.1, w - 0.55, h - 0.5, z_face + 0.24, 0.14)
    else:
        arch_solid(MAT_GREY_L, x, y_bottom - 0.1, w + 0.55, h + 0.5, z_face - 0.26, 0.24)
        arch_solid(MAT_RED_WIN, x, y_bottom, w, h, z_face - 0.34, 0.2)
        arch_solid(MAT_GLASS_D, x, y_bottom + 0.1, w - 0.55, h - 0.5, z_face - 0.46, 0.14)
    zm = z_face + direction * 0.2
    # mullions and transoms over the glass
    box(MAT_GREY_L, 0.1, h - 0.9, 0.14, x, y_bottom + 0.45, zm)
    for fy in (0.36, 0.66):
        box(MAT_GREY_L, w - 0.6, 0.09, 0.14, x, y_bottom + h * fy, zm)
    # keystone and sill
    box(MAT_GREY_L, 0.36, 0.46, 0.34, x, y_bottom + h + 0.12, z_face + direction * 0.08)
    box(MAT_GREY_L, w + 0.85, 0.18, 0.46, x, y_bottom - 0.2, z_face + direction * 0.12)


def balustrade_run(w: float, y: float, z: float, material=MAT_GREY_L) -> None:
    boxc(material, w, 0.16, 0.28, 0.0, y + 0.08, z)
    boxc(material, w, 0.15, 0.32, 0.0, y + 1.0, z)
    posts = max(2, int(round(w / 1.75)))
    for i in range(posts + 1):
        px = -w / 2.0 + (i * w) / posts
        box(material, 0.32, 1.16, 0.44, px, y - 0.05, z)
        if i % 4 == 0:
            sphere(MAT_GOLD, 0.09, px, y + 1.22, z, 1)
    count = int(round(w / 0.75))
    for i in range(1, count):
        px = -w / 2.0 + (i * w) / count
        box(material, 0.16, 0.86, 0.2, px, y + 0.16, z)


def lantern(x: float, y: float, z: float, r: float = 0.36) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.12, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.1, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.03, 0.03, 0.55, 4, x, y + r * 1.45, z)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.3) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_BRONZE_D, MAT_LEAF)


def flag_wave(mat, x0: float, y_bottom: float, z: float, width: float, height: float) -> None:
    verts, faces = [], []
    for i in range(5):
        u = i / 4.0
        x = x0 + u * width
        wave = math.sin(u * math.pi * 1.7) * 0.28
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


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- forecourt paving ----------
    box(MAT_PLAZA, 92.0, 0.3, 64.0, 0.0, 0.0, 0.0)
    box(MAT_PLAZA_LIGHT, 70.0, 0.2, 26.0, 0.0, 0.3, 16.0)
    for i in range(-4, 5):
        box(MAT_PLAZA_LINE, 0.22, 0.04, 24.0, i * 7.0, 0.48, 16.0)
    for j in range(4):
        box(MAT_PLAZA_LINE, 68.0, 0.04, 0.22, 0.0, 0.48, 6.0 + j * 6.0)

    # ---------- 江西大旅社 main block ----------
    box(MAT_GREY, BW, BODY_H, BD, 0.0, Y0, BZ)
    box(MAT_GREY_D, BW + 0.3, 1.2, BD + 0.3, 0.0, Y0, BZ)
    # corner piers and upper pilasters
    for sx in (-1, 1):
        box(MAT_GREY_L, 1.8, BODY_H, 0.6, sx * (BW / 2 - 0.9), Y0, FRONT_Z + 0.05)
        for i in range(6):
            box(MAT_GREY_L, 1.35, 0.55, 0.5, sx * (BW / 2 - 0.55), Y0 + 0.6 + i * 2.7 + (0.35 if i % 2 else 0.0), FRONT_Z + 0.16)
    for px in (-14.5, -8.7, 8.7, 14.5):
        box(MAT_GREY_L, 0.7, BODY_H - GROUND_H, 0.4, px, Y0 + GROUND_H, FRONT_Z + 0.08)
        box(MAT_GREY_L, 0.95, 0.38, 0.55, px, Y0 + BODY_H - 0.62, FRONT_Z + 0.12)
        box(MAT_GREY_L, 0.7, BODY_H - GROUND_H, 0.4, px, Y0 + GROUND_H, BACK_Z - 0.08)
    # string courses
    for sy in (GROUND_H, GROUND_H + FLOOR_H, GROUND_H + 2 * FLOOR_H):
        for zf in (1, -1):
            z = FRONT_Z + zf * 0.1 if zf > 0 else BACK_Z - 0.1
            box(MAT_GREY_L, BW + 0.2, 0.3, 0.44, 0.0, Y0 + sy - 0.1, z)
        for sx in (-1, 1):
            box(MAT_GREY_L, 0.44, 0.3, BD + 0.2, sx * (BW / 2 + 0.02), Y0 + sy - 0.1, BZ)
    box(MAT_GREY_D, BW + 0.3, 0.45, 0.55, 0.0, Y0 + GROUND_H - 0.25, FRONT_Z + 0.12)
    # pediments at roof ends
    for sx in (-1, 1):
        px = sx * 19.4
        verts = [
            (px - 3.4, TOP_Y + 0.7, FRONT_Z - 0.2), (px + 3.4, TOP_Y + 0.7, FRONT_Z - 0.2),
            (px, TOP_Y + 2.6, FRONT_Z - 0.2),
        ]
        verts_b = [(vx, vy, vz - 0.45) for vx, vy, vz in verts]
        add_mesh(MAT_GREY_L, verts + verts_b, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)])
        box(MAT_GREY_L, 8.4, 0.5, 0.7, px, TOP_Y + 0.3, FRONT_Z - 0.05)
        sphere(MAT_GOLD, 0.2, px, TOP_Y + 2.75, FRONT_Z - 0.2, 1)

    # arched windows on front/back (3 upper floors)
    bay_xs = (-17.4, -11.6, -5.8, 0.0, 5.8, 11.6, 17.4)
    for f in range(3):
        fy = Y0 + GROUND_H + f * FLOOR_H + 0.72
        for bx in bay_xs:
            arch_window(bx, fy, 1.6, 2.75, FRONT_Z, 1)
            arch_window(bx, fy, 1.6, 2.75, BACK_Z, -1)
    # back ground-floor windows
    for bx in bay_xs:
        box(MAT_RED_WIN, 1.9, 2.9, 0.2, bx, Y0 + 0.9, BACK_Z - 0.06)
        box(MAT_GLASS_D, 1.4, 2.4, 0.14, bx, Y0 + 1.15, BACK_Z - 0.12)
        box(MAT_GREY_L, 2.3, 0.3, 0.34, bx, Y0 + 3.95, BACK_Z - 0.08)
    # side elevation windows
    for sx in (-1, 1):
        for wz in (-15.0, -10.0, -5.0):
            for f in range(4):
                wy = Y0 + 0.8 if f == 0 else Y0 + GROUND_H + (f - 1) * FLOOR_H + 0.9
                hh = 2.9 if f == 0 else 2.4
                xw = sx * (BW / 2.0 + 0.05)
                box(MAT_GREY_L, 0.2, hh + 0.5, 2.0, xw, wy - 0.25, wz)
                box(MAT_RED_WIN, 0.16, hh, 1.6, sx * (BW / 2.0 + 0.14), wy, wz)
                box(MAT_GLASS_D, 0.12, hh - 0.45, 1.15, sx * (BW / 2.0 + 0.2), wy + 0.2, wz)
                box(MAT_RED_WIN, 0.16, 0.12, 1.15, sx * (BW / 2.0 + 0.22), wy + hh * 0.55, wz)
                box(MAT_GREY_L, 0.24, 0.2, 2.3, sx * (BW / 2.0 + 0.08), wy + hh + 0.32, wz)
        # side door with stone hood
        box(MAT_GREY_L, 0.24, 3.0, 1.9, sx * (BW / 2 + 0.08), Y0 + 0.2, BZ)
        box(MAT_RED_WIN, 0.18, 2.6, 1.45, sx * (BW / 2 + 0.16), Y0 + 0.4, BZ)
        box(MAT_GLASS_D, 0.14, 2.1, 1.0, sx * (BW / 2 + 0.2), Y0 + 0.62, BZ)
        box(MAT_GREY_L, 0.4, 0.24, 2.3, sx * (BW / 2 + 0.12), Y0 + 3.25, BZ)
    # cornice dentils
    for zf in (1, -1):
        z = FRONT_Z + 0.42 if zf > 0 else BACK_Z - 0.42
        for i in range(44):
            dx = -BW / 2.0 + 0.9 + i * 1.03
            box(MAT_GREY_L, 0.48, 0.36, 0.3, dx, TOP_Y - 0.72, z)
    # ground-floor rectangular red-framed windows (skip central bay)
    for bx in bay_xs:
        if bx == 0.0:
            continue
        box(MAT_GREY_L, 2.35, 3.4, 0.2, bx, Y0 + 0.55, FRONT_Z + 0.06)
        box(MAT_RED_WIN, 1.8, 2.9, 0.18, bx, Y0 + 0.8, FRONT_Z + 0.16)
        box(MAT_GLASS_D, 1.35, 2.45, 0.12, bx, Y0 + 1.05, FRONT_Z + 0.24)
        box(MAT_RED_WIN, 0.1, 2.45, 0.14, bx, Y0 + 1.05, FRONT_Z + 0.27)
        box(MAT_RED_WIN, 1.35, 0.1, 0.14, bx, Y0 + 2.2, FRONT_Z + 0.27)
        box(MAT_GREY_L, 1.5, 0.32, 0.34, bx, Y0 + 3.8, FRONT_Z + 0.08)

    # ---------- central arched entrance with columns and coloured fanlight ----------
    arch_solid(MAT_GREY_L, 0.0, Y0, 5.9, 5.7, FRONT_Z + 0.1, 0.45)
    arch_solid(MAT_INK, 0.0, Y0, 4.2, 5.1, FRONT_Z + 0.3, 0.4)
    # recessed double doors and gold studs
    box(MAT_RED_WIN, 3.6, 3.4, 0.14, 0.0, Y0 + 0.08, FRONT_Z + 0.58)
    for sx in (-1, 1):
        for row in range(3):
            for col in (0.65, 1.3):
                sphere(MAT_GOLD, 0.09, sx * col, Y0 + 1.0 + row * 0.8, FRONT_Z + 0.68, 1)
    for sx in (-2.6, 2.6):
        cyl(MAT_GREY_L, 0.33, 0.38, 4.8, 12, sx, Y0 + 0.15, FRONT_Z + 0.85)
        box(MAT_GREY_L, 0.95, 0.3, 0.95, sx, Y0 + 0.15, FRONT_Z + 0.85)
        box(MAT_GREY_L, 0.95, 0.3, 0.95, sx, Y0 + 4.95, FRONT_Z + 0.85)
    # fanlight semicircle with five coloured wedges
    fan_y = Y0 + 3.6
    fan_z = FRONT_Z + 0.74
    panes = [MAT_FLAG, MAT_GOLD, MAT_FAN_BLUE, MAT_FAN_GREEN, MAT_GOLD]
    radius_in, radius_out = 0.2, 1.72
    for k in range(5):
        a0 = math.pi * (k / 5.0)
        a1 = math.pi * ((k + 1) / 5.0)
        verts, faces = [], []
        n = 4
        for z in (fan_z, fan_z + 0.08):
            for i in range(n + 1):
                a = a0 + (a1 - a0) * i / n
                verts.append((math.cos(a) * radius_out, fan_y + math.sin(a) * radius_out, z))
            for i in range(n + 1):
                a = a0 + (a1 - a0) * i / n
                verts.append((math.cos(a) * radius_in, fan_y + math.sin(a) * radius_in, z))
        m = n + 1
        for i in range(n):
            o0, o1 = i, i + 1
            i0, i1 = m + i, m + i + 1
            O0, O1 = 2 * m + i, 2 * m + i + 1
            I0, I1 = 3 * m + i, 3 * m + i + 1
            faces.append((o0, o1, O1))
            faces.append((o0, O1, O0))
            faces.append((i0, I0, I1))
            faces.append((i0, I1, i1))
            # end caps at a0 / a1
            faces.append((o0, i0, I0))
            faces.append((o0, I0, O0))
            faces.append((o1, O1, I1))
            faces.append((o1, I1, i1))
        add_mesh(panes[k], verts, faces)
    # fanlight frame and radial bars
    for k in range(6):
        a = math.pi * k / 5.0
        beam(MAT_INK, (0.0, fan_y, fan_z + 0.12), (math.cos(a) * 1.74, fan_y + math.sin(a) * 1.74, fan_z + 0.12), 0.045, 4)
    box(MAT_GREY_L, 4.4, 0.26, 0.3, 0.0, Y0 + 3.42, FRONT_Z + 0.74)
    for sx in (-1.3, 0.0, 1.3):
        box(MAT_RED_WIN, 0.16, 3.4, 0.2, sx, Y0 + 0.1, FRONT_Z + 0.62)
    for lx in (-7.8, -4.6, 4.6, 7.8):
        lantern(lx, Y0 + 4.35, FRONT_Z + 1.15, 0.36)
    # entrance stone plaque
    box(MAT_GREY_L, 8.6, 1.0, 0.26, 0.0, Y0 + 5.75, FRONT_Z + 0.3)
    box(MAT_SIGN, 7.4, 0.66, 0.3, 0.0, Y0 + 5.92, FRONT_Z + 0.34)

    # ---------- continuous stone balconies (3 upper floors) ----------
    for f in range(3):
        by = Y0 + GROUND_H + f * FLOOR_H
        box(MAT_GREY_L, BW + 1.2, 0.32, 2.3, 0.0, by - 0.28, FRONT_Z + 0.95)
        boxc(MAT_GREY_D, BW + 1.24, 0.14, 2.34, 0.0, by - 0.34, FRONT_Z + 0.95)
        balustrade_run(BW + 0.6, by + 0.04, FRONT_Z + 1.95)
        for sx in (-1, 1):
            box(MAT_GREY_L, 0.34, 1.1, 2.1, sx * (BW / 2 + 0.45), by + 0.04, FRONT_Z + 0.95)
            sphere(MAT_GOLD, 0.1, sx * (BW / 2 + 0.45), by + 1.24, FRONT_Z + 1.95, 1)

    # ---------- roof deck, vents, balustrade, penthouse, flagpole ----------
    box(MAT_GREY_L, BW + 0.9, 0.6, BD + 0.9, 0.0, TOP_Y - 0.15, BZ)
    box(MAT_ROOF_DECK, BW - 1.2, 0.16, BD - 1.2, 0.0, TOP_Y + 0.3, BZ)
    for vx in (-13.0, -15.5, 12.5):
        box(MAT_VENT, 1.8, 0.9, 1.2, vx, TOP_Y + 0.46, BZ + 3.4)
        box(MAT_GREY_D, 2.1, 0.16, 1.5, vx, TOP_Y + 1.36, BZ + 3.4)
    balustrade_run(BW - 0.6, TOP_Y + 0.55, FRONT_Z - 0.1)
    balustrade_run(BW - 0.6, TOP_Y + 0.55, BACK_Z + 0.1)
    for sx in (-1, 1):
        for fz in (1, -1):
            px, pz = sx * (BW / 2 - 0.2), BZ + fz * (BD / 2 - 0.2)
            box(MAT_GREY_L, 1.3, 1.4, 1.3, px, TOP_Y + 0.5, pz)
            cyl(MAT_GREY_L, 0.52, 0.34, 0.8, 8, px, TOP_Y + 1.9, pz)
            sphere(MAT_GOLD, 0.34, px, TOP_Y + 2.9, pz, 1)
    # central penthouse
    box(MAT_GREY, 13.4, 4.3, 7.6, 0.0, TOP_Y + 0.3, BZ - 1.0)
    for wx in (-4.1, 0.0, 4.1):
        box(MAT_RED_WIN, 1.7, 2.3, 0.2, wx, TOP_Y + 1.2, BZ + 2.9)
        box(MAT_GLASS_D, 1.25, 1.9, 0.14, wx, TOP_Y + 1.4, BZ + 3.02)
    box(MAT_GREY_D, 14.2, 0.5, 8.4, 0.0, TOP_Y + 4.5, BZ - 1.0)
    for i in range(-5, 6):
        box(MAT_GREY_L, 0.5, 0.32, 0.3, i * 1.15, TOP_Y + 4.15, BZ + 3.1)
    box(MAT_GREY_L, 6.4, 1.1, 0.5, 0.0, TOP_Y + 4.5, BZ + 3.2)
    box(MAT_SIGN, 5.4, 0.66, 0.58, 0.0, TOP_Y + 4.72, BZ + 3.26)
    for k in range(-2, 3):
        box(MAT_GOLD, 0.66, 0.4, 0.34, k * 1.0, TOP_Y + 4.9, BZ + 3.58)
    # flagpole and flag
    cyl(MAT_STEEL, 0.09, 0.15, 8.6, 8, 0.0, TOP_Y + 5.0, BZ - 1.0)
    sphere(MAT_GOLD, 0.18, 0.0, TOP_Y + 13.65, BZ - 1.0, 1)

    # ---------- modern exhibition wing (x=32, z=-8) ----------
    wing_x, wing_z = 32.0, -8.0
    wing_front = wing_z + 9.0
    box(MAT_STONE_L, 22.0, 13.4, 18.0, wing_x, 0.3, wing_z)
    box(MAT_GREY_D, 22.3, 1.4, 18.3, wing_x, 0.3, wing_z)
    box(MAT_PLAZA_LIGHT, 22.6, 0.55, 18.6, wing_x, 13.7, wing_z)
    box(MAT_GLASS_WING, 18.0, 8.4, 0.3, wing_x, 2.6, wing_front + 0.08)
    for i in range(-4, 5):
        box(MAT_PLAZA_LINE, 0.45, 11.4, 0.7, wing_x + i * 2.15, 1.2, wing_front + 0.22)
    for ly in (4.4, 7.2, 10.0):
        box(MAT_PLAZA_LINE, 19.4, 0.34, 0.5, wing_x, ly, wing_front + 0.32)
    # glass entrance + gold mullions
    box(MAT_GLASS_WING, 6.0, 3.3, 0.3, wing_x, 0.4, wing_front + 0.1)
    for ox in (-2.0, 0.0, 2.0):
        box(MAT_GOLD, 0.16, 3.0, 0.34, wing_x + ox, 0.55, wing_front + 0.16)
    # stone canopy with side posts
    box(MAT_PLAZA_LIGHT, 20.0, 0.55, 4.4, wing_x, 4.0, wing_front + 2.1)
    box(MAT_GREY_D, 20.3, 0.2, 4.7, wing_x, 4.55, wing_front + 2.1)
    for ox in (-8.6, 8.6):
        cyl(MAT_STONE_L, 0.26, 0.3, 3.6, 10, wing_x + ox, 0.4, wing_front + 3.7)
        cyl(MAT_GOLD, 0.36, 0.34, 0.16, 10, wing_x + ox, 3.85, wing_front + 3.7)
    # wing sign
    box(MAT_SIGN, 13.0, 1.35, 0.3, wing_x, 11.65, wing_front + 0.25)
    for k in range(-2, 3):
        box(MAT_GOLD, 1.45, 0.8, 0.36, wing_x + k * 2.2, 11.92, wing_front + 0.28)
    # side elevation windows
    for wz in (-4.0, -8.0, -12.0):
        for ly in (2.2, 5.4, 8.6):
            box(MAT_PLAZA_LINE, 0.24, 2.2, 1.8, wing_x + 11.1, ly, wz)
            box(MAT_GLASS_WING, 0.18, 1.7, 1.3, wing_x + 11.2, ly + 0.2, wz)
    # roof skylight and roof plant
    box(MAT_GLASS_WING, 11.0, 0.7, 6.0, wing_x, 14.1, wing_z - 3.0)
    for k in (-2, -1, 0, 1, 2):
        box(MAT_PLAZA_LINE, 0.18, 0.74, 6.1, wing_x + k * 2.2, 14.08, wing_z - 3.0)
    box(MAT_VENT, 4.2, 1.6, 3.2, wing_x - 6.5, 14.15, wing_z - 4.0)
    box(MAT_VENT, 3.6, 1.3, 2.8, wing_x + 6.8, 14.15, wing_z - 4.0)
    # wing entrance steps
    for i in range(3):
        top = 1.05 - i * 0.25
        box(MAT_GREY_L, 10.0, top - 0.3, 0.82, wing_x, 0.3, wing_front + 0.4 + 0.8 * (i + 0.5))
    # warm downlights under canopy
    for ox in (-6.0, -3.0, 0.0, 3.0, 6.0):
        sphere(MAT_GLOW, 0.16, wing_x + ox, 3.92, wing_front + 2.4, 1)

    # ---------- bronze statue group on forecourt plinth (z=21) ----------
    box(MAT_GREY_D, 8.4, 1.2, 4.8, 0.0, 0.3, 21.0)
    box(MAT_GREY_L, 8.6, 0.16, 5.0, 0.0, 1.5, 21.0)
    box(MAT_GREY_L, 7.4, 0.4, 3.8, 0.0, 1.66, 21.0)
    box(MAT_SIGN, 5.0, 0.85, 0.2, 0.0, 0.6, 23.46)
    box(MAT_BRONZE_D, 5.8, 0.16, 2.4, 0.0, 2.02, 21.0)
    # flagpole and flag behind figures
    cyl(MAT_STEEL, 0.09, 0.14, 9.5, 8, -2.7, 2.1, 20.2)
    sphere(MAT_GOLD, 0.16, -2.7, 11.68, 20.2, 1)
    figures = ((-2.3, 1.85, 0), (-1.15, 2.0, 1), (0.0, 2.25, 2), (1.15, 1.95, 0), (2.3, 1.8, 1))
    for fx, fh, pose in figures:
        yb = 2.15
        for lx in (-0.17, 0.17):
            box(MAT_BRONZE_D, 0.24, fh * 0.48, 0.28, fx + lx, yb, 21.0 + (lx * 0.8 if pose == 2 else 0.0))
            box(MAT_BRONZE_D, 0.28, 0.14, 0.42, fx + lx, yb, 21.0 + 0.12)
        cyl(MAT_BRONZE, 0.24, 0.34, fh * 0.44, 8, fx, yb + fh * 0.44, 21.0)
        sphere(MAT_BRONZE, 0.24, fx, yb + fh * 0.98, 21.0, 2)
        # cap / hat detail
        cyl(MAT_BRONZE_D, 0.28, 0.26, 0.14, 8, fx, yb + fh * 0.98 + 0.15, 21.0)
        if pose == 2:
            beam(MAT_BRONZE, (fx + 0.3, yb + fh * 0.8, 21.0), (fx + 0.95, yb + fh * 1.18, 21.0), 0.09, 6)
            sphere(MAT_BRONZE_D, 0.11, fx + 0.98, yb + fh * 1.2, 21.0, 1)
        else:
            beam(MAT_BRONZE, (fx + 0.28, yb + fh * 0.78, 21.0), (fx + 0.52, yb + fh * 0.48, 21.0), 0.09, 6)
            sphere(MAT_BRONZE_D, 0.11, fx + 0.55, yb + fh * 0.44, 21.0, 1)
    # statue floodlights on small posts
    for sx in (-4.7, 4.7):
        for sz in (18.4, 23.8):
            cyl(MAT_INK, 0.12, 0.16, 0.9, 8, sx, 0.3, sz)
            sphere(MAT_GLOW, 0.22, sx, 1.42, sz, 1)

    # ---------- stone bollards, planters, trees, lamp posts ----------
    for i in (-3, -2, -1, 1, 2, 3):
        cyl(MAT_GREY_D, 0.2, 0.26, 1.0, 8, i * 4.2, 0.3, 30.5)
        sphere(MAT_GOLD, 0.2, i * 4.2, 1.45, 30.5, 1)
    for px in (-26.0, -13.0, 13.0, 26.0):
        box(MAT_PLAZA_LINE, 6.2, 0.55, 2.2, px, 0.3, 11.0)
        box(MAT_LEAF[0], 5.8, 0.45, 1.8, px, 0.85, 11.0)
        for k in range(-2, 3):
            fx = px + k * 1.1
            sphere(MAT_LEAF[1 if k % 2 else 0], 0.44, fx, 1.32, 11.0, 2, 1.25, 0.54, 1.12)
            for ox, oz in ((-0.16, 0.08), (0.15, -0.07), (0.0, 0.14)):
                sphere(MAT_FLAG if (k + (ox > 0)) % 2 else MAT_GOLD, 0.095, fx + ox, 1.54, 11.0 + oz, 2)
    for tx, tz, sc in ((-21.0, 16.0, 1.0), (19.0, 16.0, 1.0), (-28.0, 21.0, 0.9), (-34.0, 8.0, 0.85), (38.0, 14.0, 0.8)):
        tree(tx, tz, sc, 0.3)
    for sx in (-14.0, 14.0):
        cyl(MAT_INK, 0.16, 0.24, 5.6, 8, sx, 0.3, 14.0)
        sphere(MAT_GLOW, 0.5, sx, 6.3, 14.0, 2)
        box(MAT_FLAG, 0.7, 2.2, 0.12, sx + 0.48, 3.9, 14.0)
        box(MAT_GOLD, 0.44, 0.5, 0.16, sx + 0.48, 5.3, 14.0)
        sphere(MAT_GOLD, 0.18, sx, 6.84, 14.0, 1)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "brick_grey": 4.8,
        "stone_cream": 6.0,
        "stone_light_grey": 5.5,
        "forecourt_paving": 8.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_GREY,
        pbr_textures.make_brick_maps(
            128, base_rgb=(142, 146, 150), mortar_rgb=(188, 185, 178),
            tag="bm_grey", rows_n=12, cols_n=6, include_norm=True,
        ),
        normal_strength=0.85,
    )
    pbr_textures.wire_pbr_maps(
        MAT_STONE_L,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(228, 222, 208), tag="bm_cream", rows_n=4, cols_n=4, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_GREY_L,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(182, 180, 172), tag="bm_trim", rows_n=6, cols_n=4, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(212, 204, 188), tag="bm_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"mem_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"mem_{name}", me)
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
        "asset": "lm_bayi_memorial",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("MEMORIAL_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
