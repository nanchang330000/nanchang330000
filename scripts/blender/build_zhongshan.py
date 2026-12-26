"""Build 中山路骑楼街 (Zhongshan Road Arcade) as a compressed GLB inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_zhongshan.py

Game convention: metres, +y up, +z front. Five 3-4 storey shophouse units spanning
x=-52..52, recessed ground shopfronts, continuous arched arcade at z=6.8 with warm
ceiling lights and lanterns, balconies, bay windows, AC units, hanging and rooftop
neon signs, tiled/flat roofs; west entrance arch at x=-54.2, street trees, lamps,
planters, benches, vendor carts, bus shelter, kiosk and crossing stripes matching
landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_zhongshan_arcade.glb")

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


MAT_WALK = material("sidewalk", 0xCFC7B6, roughness=0.92)
MAT_ROAD = material("asphalt", 0x6F6A62, roughness=0.9)
MAT_LINE = material("road_line", 0xE6DFD0, roughness=0.85)
MAT_WALL_A = material("wall_cream", 0xE6DCC8, roughness=0.86)
MAT_WALL_B = material("wall_sand", 0xD9CBB3, roughness=0.86)
MAT_WALL_C = material("wall_ochre", 0xCDBFA6, roughness=0.86)
MAT_TRIM = material("trim_warm", 0xB7A68C, roughness=0.85)
MAT_TRIM_D = material("trim_dark", 0x8F7A60, roughness=0.86)
MAT_GLASS_D = material("glass_dark", 0x27343C, roughness=0.3, emission=0x101820, emission_strength=0.3)
MAT_GLASS_PALE = material("glass_pale", 0x5B7F95, roughness=0.3, emission=0x263c4a, emission_strength=0.4)
MAT_WHITE = material("window_white", 0xEFE8DA, roughness=0.8)
MAT_WOOD = material("wood", 0x8A5A32, roughness=0.7)
MAT_WOOD_D = material("wood_dark", 0x5D4630, roughness=0.72)
MAT_SIGN_BLUE = material("sign_blue", 0x2F62A8, roughness=0.55)
MAT_GLOW_WARM = material("glow_warm", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.85)
MAT_GLOW_RED = material("glow_red", 0xFF5A4A, roughness=0.4, emission=0xC33127, emission_strength=0.9)
MAT_GLOW_JADE = material("glow_jade", 0x5FE0C0, roughness=0.4, emission=0x1F8A72, emission_strength=0.9)
MAT_GLOW_GOLD = material("glow_gold", 0xFFE08A, roughness=0.4, emission=0xC99A35, emission_strength=0.9)
MAT_AC = material("ac_grey", 0xB9BDBE, roughness=0.6, metallic=0.2)
MAT_ROOF_FLAT = material("roof_flat", 0x706C66, roughness=0.88)
MAT_ROOF_TILE = material("roof_tile", 0x455057, roughness=0.58)
MAT_INK = material("steel_dark", 0x4A4F55, roughness=0.55, metallic=0.25)
MAT_LEAF = material("leaf_green", 0x4F7449, roughness=0.85)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.4, emission=0x6A5216, emission_strength=0.3)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_SIGN_NAVY = material("sign_navy", 0x27364A, roughness=0.5)
MAT_RED = material("fabric_red", 0xB83A2A, roughness=0.7)
MAT_JADE = material("fabric_jade", 0x2F6A58, roughness=0.7)
MAT_BRICK = material("brick_plinth", 0xC9A06A, roughness=0.86)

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


def awning(mat, cx: float, w: float, y: float, z_back: float, depth: float, drop: float) -> None:
    th = 0.14
    x0, x1 = cx - w / 2.0, cx + w / 2.0
    z0, z1 = z_back, z_back + depth
    y0, y1 = y, y - drop
    verts = [
        (x0, y0, z0), (x1, y0, z0), (x1, y0 - th, z0), (x0, y0 - th, z0),
        (x0, y1, z1), (x1, y1, z1), (x1, y1 - th, z1), (x0, y1 - th, z1),
    ]
    faces = [(0, 1, 5, 4), (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5), (0, 3, 2, 1), (4, 5, 6, 7)]
    add_mesh(mat, verts, faces)


def rail_x(x0: float, x1: float, z: float, y: float, h: float = 0.72, mat=MAT_WHITE) -> None:
    length = x1 - x0
    cx = (x0 + x1) / 2.0
    for ry in (y + 0.34, y + h):
        boxc(mat, length, 0.12, 0.16, cx, ry, z)
    posts = max(2, int(round(length / 2.6)) + 1)
    for i in range(posts):
        px = x0 + length * i / (posts - 1)
        box(mat, 0.18, h + 0.08, 0.18, px, y, z)
    slats = max(3, int(round(length / 0.8)))
    for i in range(1, slats):
        px = x0 + length * i / slats
        box(mat, 0.1, h - 0.1, 0.12, px, y + 0.05, z)


def lantern(x: float, y: float, z: float, r: float = 0.3) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.11, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.1, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.025, 0.025, 0.45, 4, x, y + r * 1.35, z)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.35) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD_D, [MAT_LEAF])


def gable_roof_x(w: float, d: float, h: float, x0: float, y0: float, z0: float, tile=MAT_ROOF_TILE) -> None:
    half_w, half_d = w / 2.0, d / 2.0
    curve = 1.12
    for side in (-1, 1):
        verts, faces = [], []
        N, M = 8, 10
        for i in range(N + 1):
            t = i / N
            z = side * half_d * (1.0 - t)
            y = h * (t ** curve)
            for j in range(M + 1):
                u = (j / M) * 2.0 - 1.0
                lift = 0.22 * ((1.0 - t) ** 2) * (abs(u) ** 3)
                verts.append((half_w * u, y0 + y + lift, z0 + z))
        for i in range(N):
            for j in range(M):
                a = i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                e = c + 1
                faces.append((a, b, c) if side < 0 else (a, c, b))
                faces.append((b, e, c) if side < 0 else (b, c, e))
        add_mesh(tile, [(x0 + vx, vy, vz) for vx, vy, vz in verts], faces, smooth=True)
        for k in range(13):
            u0 = -0.9 + 1.8 * k / 12.0
            rv, rf = [], []
            for i in range(6):
                t = 0.06 + 0.88 * i / 5.0
                z = side * half_d * (1.0 - t)
                y = h * (t ** curve) + 0.22 * ((1.0 - t) ** 2) * (abs(u0) ** 3)
                rv.append((x0 + half_w * u0, y0 + y + 0.05, z0 + z - 0.06))
                rv.append((x0 + half_w * u0, y0 + y + 0.05, z0 + z + 0.06))
            for i in range(5):
                a = i * 2
                b = a + 1
                c = a + 2
                e = c + 1
                rf.append((a, b, c) if side < 0 else (a, c, b))
                rf.append((b, e, c) if side < 0 else (b, c, e))
            add_mesh(tile, rv, rf)
    beam(MAT_TRIM_D, (x0 - half_w, y0 + h + 0.08, z0), (x0 + half_w, y0 + h + 0.08, z0), 0.16, 6)
    # end gables
    for sx in (-1, 1):
        x = x0 + sx * half_w
        for side in (-1, 1):
            v = [(x, y0, z0), (x, y0, z0 + side * half_d), (x, y0 + h, z0)]
            if side > 0:
                add_mesh(MAT_TRIM, v, [(0, 1, 2)])
            else:
                add_mesh(MAT_TRIM, v, [(0, 2, 1)])


def arched_arcade(cx: float, unit_w: float, wall_mat, z_center: float, y0: float = 0.3, ground_h: float = 4.6) -> None:
    """Arched arcade front wall with open archways (original wall width unit_w-0.2)."""
    wall_w = unit_w - 0.2
    bays = max(3, int(round(unit_w / 4.2)))
    margin, gap, spring = 0.75, 0.65, 2.75
    inner = wall_w - margin * 2
    open_w = (inner - gap * (bays - 1)) / bays
    th = 0.5
    z_back = z_center - th / 2.0
    zf = z_center + th / 2.0
    # piers: end margins + gaps between arches
    opens = []
    for i in range(bays):
        x_start = -wall_w / 2.0 + margin + i * (open_w + gap)
        opens.append((cx + x_start, cx + x_start + open_w))
    box(wall_mat, margin, ground_h, th, cx - wall_w / 2.0 + margin / 2.0, y0, z_center)
    box(wall_mat, margin, ground_h, th, cx + wall_w / 2.0 - margin / 2.0, y0, z_center)
    for i in range(bays - 1):
        gx0 = opens[i][1]
        gx1 = opens[i + 1][0]
        box(wall_mat, gx1 - gx0, ground_h, th, (gx0 + gx1) / 2.0, y0, z_center)
    # arch spandrels above each opening
    for x0, x1 in opens:
        ocx = (x0 + x1) / 2.0
        hw = open_w / 2.0
        segs = 8
        for i in range(segs):
            xa = x0 + open_w * i / segs
            xb = x0 + open_w * (i + 1) / segs
            def arch_y(x):
                dx = min(hw, abs(x - ocx))
                return spring + math.sqrt(max(0.0, hw * hw - dx * dx))
            ya, yb = arch_y(xa), arch_y(xb)
            ya = min(ya, ground_h - 0.02)
            yb = min(yb, ground_h - 0.02)
            # front/back faces + curved soffit
            verts = [
                (xa, y0 + ya, zf), (xb, y0 + yb, zf), (xb, y0 + ground_h, zf), (xa, y0 + ground_h, zf),
                (xa, y0 + ya, z_back), (xb, y0 + yb, z_back), (xb, y0 + ground_h, z_back), (xa, y0 + ground_h, z_back),
            ]
            faces = [(0, 1, 2, 3), (4, 7, 6, 5), (3, 2, 6, 7), (0, 4, 5, 1), (0, 3, 7, 4), (1, 5, 6, 2)]
            add_mesh(wall_mat, verts, faces)
            # curved arch trim on front face
            beam(MAT_TRIM, (xa, y0 + ya + 0.06, zf + 0.06), (xb, y0 + yb + 0.06, zf + 0.06), 0.08, 5)
    # plinths / arches spring corbels
    for x0, x1 in opens:
        for x in (x0, x1):
            box(MAT_TRIM, 0.34, 0.22, 0.7, x, y0 + spring - 0.1, z_center + 0.06)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- sidewalk, road, crossing stripes ----------
    box(MAT_WALK, 106.0, 0.32, 24.0, 0.0, 0.0, 2.0)
    box(MAT_ROAD, 112.0, 0.06, 9.0, 0.0, 0.03, 14.5)
    for i in range(10):
        box(MAT_LINE, 6.0, 0.02, 0.28, -50.0 + i * 11.2, 0.1, 14.5)
    for cxx in (-20.0, 22.0):
        for k in range(-3, 4):
            box(MAT_LINE, 0.55, 0.03, 5.2, cxx + k * 1.15, 0.07, 14.5)
    for lx in range(-46, 47, 8):
        if abs(lx + 20) < 5 or abs(lx - 22) < 5:
            continue
        box(MAT_LINE, 2.6, 0.03, 0.16, lx, 0.07, 14.5)

    face_z = 4.2
    arc_z = 6.8
    ground_h = 4.6
    floor_h = 3.25
    units = [
        (21.0, 3, MAT_WALL_A, MAT_TRIM, "flat", MAT_GLOW_RED, MAT_SIGN_NAVY),
        (22.0, 4, MAT_WALL_B, MAT_TRIM_D, "tile", MAT_GLOW_JADE, MAT_SIGN_NAVY),
        (18.0, 3, MAT_WALL_C, MAT_TRIM, "flat", MAT_GLOW_GOLD, MAT_SIGN_NAVY),
        (24.0, 4, MAT_WALL_A, MAT_TRIM, "tile", MAT_GLOW_JADE, MAT_SIGN_NAVY),
        (19.0, 3, MAT_WALL_B, MAT_TRIM_D, "flat", MAT_GLOW_RED, MAT_SIGN_NAVY),
    ]
    cursor = -52.0
    for ui, (w, floors, wall_mat, trim, roof_type, sign_glow, sign_color) in enumerate(units):
        cx = cursor + w / 2.0
        cursor += w
        upper_h = (floors - 1) * floor_h + 0.8
        top_y = ground_h + upper_h
        # upper body
        box(wall_mat, w - 0.2, upper_h, 10.2, cx, ground_h, face_z - 5.2)
        for f in range(1, floors):
            box(trim, w - 0.1, 0.24, 0.3, cx, ground_h + (f - 1) * floor_h + 0.2, face_z + 0.02)
        # projecting curtain-wall bay window on 4-storey units
        if floors == 4:
            box(MAT_GLASS_PALE, 5.8, 2 * floor_h + 1.0, 0.9, cx, ground_h + 0.9, face_z + 0.4)
            for fx in (-2.95, 0.0, 2.95):
                box(trim, 0.22, 2 * floor_h + 1.2, 1.05, cx + fx, ground_h + 0.8, face_z + 0.42)
            for fy in (floor_h, 2 * floor_h):
                box(trim, 5.8, 0.18, 1.0, cx, ground_h + 0.9 + fy, face_z + 0.42)
            box(trim, 6.4, 0.28, 1.15, cx, ground_h + 2 * floor_h + 1.6, face_z + 0.42)
        # recessed ground shopfront
        box(MAT_WOOD_D, w - 1.0, ground_h, 0.3, cx, 0.3, face_z - 0.8)
        bays = max(3, int(round(w / 4.2)))
        bw = (w - 2.0) / bays
        shop_colors = [MAT_RED, MAT_JADE, MAT_SIGN_BLUE, MAT_WOOD]
        for b in range(bays):
            bx = cx - w / 2.0 + 1.0 + bw * (b + 0.5)
            # glazing, counter and doorway
            box(MAT_GLASS_D, bw - 0.8, 3.0, 0.22, bx, 0.55, face_z - 0.62)
            box(MAT_WOOD, bw - 1.4, 1.7, 0.26, bx - 0.25, 0.75, face_z - 0.6)
            box(MAT_WOOD_D, bw - 2.2, 2.9, 0.26, bx + bw / 2.0 - 0.75, 0.55, face_z - 0.58)
            box(MAT_GLASS_PALE, bw - 2.6, 1.1, 0.12, bx - 0.25, 2.4, face_z - 0.5)
            if b % 2 == 0:
                box(MAT_GLOW_WARM, bw - 1.2, 0.22, 0.12, bx, 3.25, face_z - 0.52)
            # fabric awning
            awning(MAT_RED if (b + ui) % 2 else MAT_JADE, bx, bw - 0.9, ground_h - 1.25, face_z - 0.1, 1.3, 0.4)
            # shop sign above
            box(sign_color, bw - 0.7, 0.8, 0.24, bx, ground_h - 0.95, face_z - 0.55)
            for k in range(3):
                box(MAT_WHITE, 0.3, 0.34, 0.28, bx - 0.7 + k * 0.6, ground_h - 0.72, face_z - 0.52)
            box(MAT_GLOW_WARM, bw - 1.5, 0.1, 0.1, bx, ground_h - 1.08, face_z + 0.05)
        # arcade floor slab, ceiling, arched wall, cornice beam
        box(trim, w, 0.35, 3.6, cx, ground_h - 0.15, arc_z - 1.6)
        arched_arcade(cx, w, wall_mat, arc_z, 0.3, ground_h)
        box(trim, w + 0.2, 0.55, 0.7, cx, ground_h - 0.25, arc_z)
        box(MAT_TRIM_D, w - 1.2, 0.12, 2.4, cx, ground_h - 0.52, arc_z - 1.7)
        box(MAT_GLOW_WARM, w - 2.2, 0.08, 0.18, cx, ground_h - 0.62, arc_z - 0.9)
        # balconies / upper windows / AC
        for f in range(1, floors):
            wy = ground_h + 0.45 + (f - 1) * floor_h
            box(trim, w - 0.3, 0.26, 0.4, cx, wy - 0.18, face_z + 0.06)
            for b in range(bays):
                bx = cx - w / 2.0 + 1.0 + bw * (b + 0.5)
                box(MAT_WHITE, 1.69, 2.09, 0.14, bx, wy + 0.38, face_z + 0.08)
                box(MAT_GLASS_D, 1.45, 1.85, 0.2, bx, wy + 0.4, face_z + 0.1)
                box(MAT_WHITE, 0.1, 1.85, 0.24, bx, wy + 0.4, face_z + 0.12)
                box(MAT_WHITE, 1.45, 0.1, 0.24, bx, wy + 1.3, face_z + 0.12)
                if (b + f) % 4 == 0:
                    box(MAT_GLOW_WARM, 1.1, 0.7, 0.12, bx, wy + 1.9, face_z + 0.2)
            if f == 1:
                box(trim, w - 0.5, 0.22, 0.9, cx, wy - 0.1, face_z + 0.45)
                rail_x(cx - (w - 0.8) / 2.0, cx + (w - 0.8) / 2.0, face_z + 0.85, wy + 0.12, 0.72)
            if f == floors - 1:
                for b in range(bays):
                    bx = cx - w / 2.0 + 1.0 + bw * (b + 0.5)
                    box(trim, bw * 0.62, 0.5, 0.36, bx, wy + 2.5, face_z + 0.18)
                    box(wall_mat, bw * 0.46, 0.2, 0.42, bx, wy + 2.72, face_z + 0.2)
                box(trim, w - 1.0, 0.18, 0.6, cx, wy + 0.2, face_z + 0.55)
                rail_x(cx - (w - 1.2) / 2.0, cx + (w - 1.2) / 2.0, face_z + 0.75, wy + 0.28, 0.52)
            for b in range(0, bays, 2):
                ax = cx - w / 2.0 + 1.0 + bw * (b + 0.5) + 1.2
                box(MAT_AC, 0.8, 0.55, 0.35, ax, wy + 2.35, face_z + 0.3)
                box(MAT_INK, 0.5, 0.05, 0.2, ax, wy + 2.42, face_z + 0.5)
        # pilasters and downpipes
        for px in (cx - w / 2.0 + 0.35, cx + w / 2.0 - 0.35):
            box(trim, 0.8, upper_h, 0.6, px, ground_h, face_z + 0.15)
        for px in (cx - w / 2.0 + 1.15, cx + w / 2.0 - 1.15):
            box(MAT_INK, 0.18, upper_h, 0.18, px, ground_h, face_z + 0.32)
        # perpendicular hanging neon signs
        for off in (-0.28, 0.28):
            hx = cx + off * w
            box(MAT_INK, 0.1, 0.1, 1.5, hx, ground_h + 5.9, face_z + 0.75)
            box(sign_glow, 0.16, 1.5, 1.1, hx, ground_h + 4.55, face_z + 1.25)
            box(MAT_WHITE, 0.2, 0.5, 0.6, hx, ground_h + 5.15, face_z + 1.25)
        # parapet + pediment sign
        box(trim, w, 0.8, 0.5, cx, top_y, face_z - 0.1)
        box(wall_mat, w * 0.38, 1.5, 0.55, cx, top_y + 0.6, face_z - 0.08)
        box(sign_color, w * 0.3, 0.85, 0.24, cx, top_y + 0.95, face_z + 0.22)
        for k in (-1, 0, 1):
            box(MAT_WHITE, 0.55, 0.6, 0.28, cx + k * 1.15, top_y + 1.05, face_z + 0.25)
        # compact horizontal framed rooftop signboards on flat units (no giant blank white slabs)
        if ui in (0, 2, 4):
            bww = min(w * 0.44, 8.2)
            bh = 1.65
            bz = face_z - 3.6
            by = top_y + 0.25
            for ox in (-bww / 2.0 + 0.4, bww / 2.0 - 0.4):
                box(MAT_INK, 0.16, bh + 0.9, 0.16, cx + ox, by, bz)
            box(MAT_SIGN_NAVY, bww, bh, 0.22, cx, by + 0.65, bz + 0.12)
            box(MAT_GOLD, bww + 0.22, 0.10, 0.28, cx, by + 0.65, bz + 0.14)
            box(MAT_GOLD, bww + 0.22, 0.10, 0.28, cx, by + 0.65 + bh - 0.1, bz + 0.14)
        # classic stepped pediment crown / flagpole finial on 4-storey units (replaces giant blank mint neon towers)
        if ui in (1, 3):
            box(wall_mat, 6.2, 2.2, 0.7, cx, top_y + 0.4, face_z - 0.15)
            box(trim, 6.6, 0.35, 0.85, cx, top_y + 2.6, face_z - 0.15)
            box(MAT_GOLD, 3.8, 0.9, 0.22, cx, top_y + 1.05, face_z + 0.22)
            cyl(MAT_INK, 0.08, 0.12, 4.8 if ui == 1 else 5.2, 6, cx, top_y + 2.95, face_z - 0.15)
            sphere(MAT_GOLD, 0.24, cx, top_y + (7.85 if ui == 1 else 8.25), face_z - 0.15, 2)
        # roof
        if roof_type == "tile":
            gable_roof_x(w - 1.2, 10.6, 2.4, cx, top_y + 0.4, face_z - 5.2)
        else:
            box(MAT_ROOF_FLAT, w - 1.4, 0.25, 9.0, cx, top_y + 0.45, face_z - 5.2)
            box(MAT_AC, 1.8, 1.4, 1.3, cx - w * 0.22, top_y + 0.7, face_z - 5.0)
            box(MAT_AC, 2.0, 1.2, 1.4, cx + w * 0.18, top_y + 0.7, face_z - 6.2)
            cyl(MAT_WALK, 0.9, 0.9, 1.9, 10, cx + w * 0.32, top_y + 0.7, face_z - 7.4)
            cyl(MAT_INK, 0.05, 0.05, 3.4, 4, cx - w * 0.34, top_y + 0.7, face_z - 7.8)
            box(MAT_INK, 1.2, 0.06, 0.06, cx - w * 0.34, top_y + 3.4, face_z - 7.8)
        # vertical hanging shop signs on arcade columns
        for off in (-0.32, 0.32):
            vx = cx + off * w
            box(sign_glow, 0.9, 3.4, 0.22, vx, ground_h + 0.7, arc_z + 0.62)
            for k in range(4):
                box(MAT_WHITE, 0.5, 0.46, 0.26, vx, ground_h + 1.25 + k * 0.68, arc_z + 0.64)
        # lanterns under arcade beam
        for b in range(bays):
            lx = cx - w / 2.0 + 1.0 + bw * (b + 0.5)
            lantern(lx, ground_h - 0.95, arc_z + 0.35, 0.3)

    # ---------- west entrance archway ----------
    arch_x = -54.2
    for az in (5.8, 13.8):
        box(MAT_BRICK, 2.0, 8.0, 2.0, arch_x, 0.32, az)
        box(MAT_RED, 2.4, 1.0, 2.4, arch_x, 0.32, az)
        box(MAT_RED, 2.4, 0.6, 2.4, arch_x, 8.1, az)
        sphere(MAT_GOLD, 0.4, arch_x, 9.1, az, 2)
        lantern(arch_x, 6.0, az + (1.2 if az < 10 else -1.2), 0.4)
    box(MAT_WALK, 1.8, 1.5, 9.6, arch_x, 8.4, 9.8)
    for dx in (-1.0, 1.0):
        box(MAT_SIGN_NAVY, 0.35, 1.8, 7.2, arch_x + dx, 8.25, 9.8)
    for k in range(4):
        for dx in (-1.2, 1.2):
            box(MAT_GOLD, 0.42, 1.05, 1.35, arch_x + dx, 8.62, 7.5 + k * 1.55)

    # ---------- street trees, lamps, crossing furniture ----------
    for lx in (-46.0, -30.0, -18.0, 18.0, 30.0, 46.0):
        cyl(MAT_WALK, 0.28, 0.34, 0.2, 8, lx, 0.32, 10.6)
        cyl(MAT_INK, 0.13, 0.2, 6.2, 8, lx, 0.32, 10.6)
        sphere(MAT_GLOW_GOLD, 0.48, lx, 6.75, 10.6, 2)
        sphere(MAT_LEAF, 0.3, lx + 0.35, 6.05, 10.6, 2, 1.15, 0.65, 1.1)
        sphere(MAT_RED, 0.10, lx + 0.44, 6.26, 10.62, 2)
        sphere(MAT_GOLD, 0.085, lx + 0.25, 6.24, 10.52, 2)
        beam(MAT_INK, (lx, 5.6, 10.6), (lx + 1.1, 5.6, 10.6), 0.05, 5)
        lantern(lx + 1.05, 5.05, 10.6, 0.3)
    for tx in (-36.0, -12.0, 12.0, 36.0):
        tree(tx, 10.2, 0.62, 0.35)
        cyl(MAT_BRICK, 0.75, 0.85, 0.25, 8, tx, 0.3, 10.2)
    # bollards / bins at specified positions
    for bx in (-44.0, -32.0, 20.0, 44.0):
        box(MAT_INK, 0.7, 0.9, 0.7, bx, 0.32, 11.4)
        box(MAT_JADE, 0.8, 0.14, 0.8, bx, 1.22, 11.4)
        sphere(MAT_GOLD, 0.12, bx, 1.45, 11.4, 1)
    # bus shelter at x=30, z=11.2
    box(MAT_INK, 5.0, 0.18, 2.0, 30.0, 3.1, 11.2)
    box(MAT_JADE, 5.2, 0.12, 0.24, 30.0, 3.28, 11.2)
    for ox in (-2.2, 2.2):
        cyl(MAT_INK, 0.1, 0.12, 2.8, 6, 30.0 + ox, 0.32, 11.4)
    box(MAT_GLASS_PALE, 4.2, 1.9, 0.16, 30.0, 1.05, 11.6)
    box(MAT_GLOW_WARM, 3.8, 0.08, 0.1, 30.0, 3.02, 11.1)
    # kiosk at x=-28
    box(MAT_JADE, 1.1, 2.1, 1.1, -28.0, 0.32, 11.4)
    box(MAT_INK, 1.5, 0.16, 1.5, -28.0, 2.42, 11.4)
    box(MAT_WHITE, 1.1, 1.0, 0.06, -28.0, 0.9, 12.0)
    box(MAT_GLOW_WARM, 0.8, 0.3, 0.1, -28.0, 1.9, 12.0)
    # benches (with solid vertical backrest posts connecting slats to seat frame)
    for bx in (-40.0, -2.0, 36.0):
        for dz in (-0.26, 0.0, 0.26):
            box(MAT_WOOD, 3.0, 0.1, 0.2, bx, 0.85, 10.0 + dz)
        box(MAT_WOOD, 3.0, 0.5, 0.14, bx, 1.05, 9.62)
        for lx in (-1.25, 0.0, 1.25):
            box(MAT_INK, 0.16, 0.55, 0.72, bx + lx, 0.32, 10.0)
            box(MAT_INK, 0.12, 0.78, 0.12, bx + lx, 0.76, 9.62)
            box(MAT_INK, 0.12, 0.10, 0.44, bx + lx, 0.82, 9.80)
    # planters
    for px in (-50.0, -18.0, 6.0, 30.0, 48.0):
        box(MAT_WALK, 2.6, 0.55, 1.4, px, 0.32, 9.6)
        box(MAT_LEAF, 2.2, 0.5, 1.0, px, 0.87, 9.6)
        for ox, oz, col, br in ((-0.7, 0.04, MAT_GOLD, 0.095), (-0.28, -0.14, MAT_RED, 0.09), (0.04, 0.08, MAT_RED, 0.105), (0.36, -0.12, MAT_GOLD, 0.09), (0.72, 0.05, MAT_GOLD, 0.095)):
            sphere(MAT_LEAF, 0.36, px + ox, 1.38, 9.6 + oz, 2, 1.15, 0.58, 1.05)
            sphere(col, br, px + ox, 1.58, 9.6 + oz, 2)
    # vendor carts at (-8,8.8) and (15,8.8)
    for kx, kz, col in ((-8.0, 8.8, MAT_RED), (15.0, 8.8, MAT_JADE)):
        box(MAT_WOOD, 2.0, 0.9, 1.1, kx, 0.35, kz)
        box(MAT_GOLD, 2.1, 0.16, 1.2, kx, 1.25, kz)
        box(MAT_GLOW_WARM, 1.6, 0.12, 0.2, kx, 1.47, kz + 0.4)
        for wx in (-0.7, 0.7):
            beam(MAT_INK, (kx + wx - 0.09, 0.37, kz + 0.62), (kx + wx + 0.09, 0.37, kz + 0.62), 0.32, 10)
        for px in (-0.85, 0.85):
            cyl(MAT_INK, 0.05, 0.05, 1.4, 5, kx + px, 0.9, kz - 0.5)
        awning(col, kx, 2.4, 2.4, kz - 1.0, 1.7, 0.32)
    # pedestrian signal poles at (-23,9.9),(25.5,9.9)
    for px in (-23.0, 25.5):
        cyl(MAT_INK, 0.1, 0.14, 4.6, 6, px, 0.32, 9.9)
        box(MAT_INK, 0.46, 1.15, 0.4, px, 4.4, 9.9)
        sphere(MAT_GLOW_RED, 0.14, px, 5.35, 10.12, 1)
        sphere(MAT_GLOW_JADE, 0.14, px, 4.85, 10.12, 1)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "wall_cream": 6.5,
        "wall_sand": 6.5,
        "roof_tile": 4.0,
        "sidewalk": 7.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_WALL_A,
        pbr_textures.make_plaster_maps(128, base_rgb=(226, 216, 196), tag="zs_cream", streak=0.055, grain=0.06),
    )
    pbr_textures.wire_pbr_maps(
        MAT_WALL_B,
        pbr_textures.make_plaster_maps(128, base_rgb=(212, 198, 174), tag="zs_sand", streak=0.06, grain=0.06),
    )
    pbr_textures.wire_pbr_maps(
        MAT_ROOF_TILE,
        pbr_textures.make_glazed_tile_maps(128, base_rgb=(68, 78, 86), tag="zs_tile", include_norm=True),
        normal_strength=0.95,
    )
    pbr_textures.wire_pbr_maps(
        MAT_WALK,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(202, 194, 178), tag="zs_walk", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"zs_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"zs_{name}", me)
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
        "asset": "lm_zhongshan_arcade",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("ZHONGSHAN_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
