"""Build 佑民寺 (Youmin Temple) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_youmin.py

Game convention: metres, +y up, +z front. Compound footprint 52 m x 68 m enclosed by
yellow walls with dark tile caps: double-eave gatehouse + stone lions at z~30-33,
bronze incense burner at (0,17), bell/drum pavilions at (+-14,12), double-eave Mahavira
hall on a 34 x 22 m stone terrace at z=-5, green-roofed rear hall at z=-22, side
cloisters and three courtyard trees, matching content/landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_youmin_temple.glb")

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


MAT_FLOOR = material("courtyard_stone", 0xD6CEBD, roughness=0.92)
MAT_GRANITE = material("granite", 0xD6CFC0, roughness=0.88)
MAT_GRANITE_LIGHT = material("granite_light", 0xE4DCCB, roughness=0.86)
MAT_GRANITE_DARK = material("granite_dark", 0xA69E8D, roughness=0.92)
MAT_YELLOW = material("yellow_wall", 0xC49C4E, roughness=0.84)
MAT_YELLOW_DARK = material("yellow_trim", 0xA8823A, roughness=0.86)
MAT_RED_WALL = material("hall_red_wall", 0x8E2B20, roughness=0.74)
MAT_RED_DARK = material("red_wainscot", 0x7A2219, roughness=0.74)
MAT_COLUMN = material("column_red", 0x8C1F14, roughness=0.48)
MAT_WOOD = material("wood_dark", 0x5A1F16, roughness=0.66)
MAT_WOOD_WARM = material("wood_warm", 0x8A5A32, roughness=0.68)
MAT_LATTICE = material("lattice_gold", 0xF2C14E, roughness=0.36, metallic=0.35)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.3)
MAT_BRONZE = material("bronze", 0x8A6A3A, roughness=0.45, metallic=0.55)
MAT_BRONZE_DARK = material("bronze_dark", 0x6F5530, roughness=0.5, metallic=0.45)
MAT_OCHRE = material("roof_ochre", 0xA8802E, roughness=0.44)
MAT_OCHRE_DARK = material("roof_ochre_dark", 0x785820, roughness=0.52)
MAT_TILE_DARK = material("roof_tile_dark", 0x333B41, roughness=0.55)
MAT_TILE_GREY = material("roof_tile_grey", 0x455057, roughness=0.55)
MAT_TILE_GREEN = material("roof_green_dark", 0x235E47, roughness=0.48)
MAT_TILE_GREEN_L = material("roof_green_light", 0x33805F, roughness=0.42)
MAT_BRACKET = material("bracket_cream", 0xD6B46A, roughness=0.7)
MAT_TEAL = material("bracket_teal", 0x2F6F7D, roughness=0.62)
MAT_WHITE = material("railing_white", 0xEFE8DA, roughness=0.84)
MAT_SIGN = material("plaque_blue", 0x27364A, roughness=0.5)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_GLOW = material("lamp_glow", 0xFFDD99, roughness=0.4, emission=0xFFC66B, emission_strength=1.1)
MAT_WINDOW = material("window_warm", 0xF0C878, roughness=0.45, emission=0xD9A94E, emission_strength=0.65)
MAT_LEAF = [material(f"leaf_{i}", c, roughness=0.85) for i, c in enumerate((0x3F744F, 0x5E9765))]
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.25)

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


# ---------- curved roofs ----------

def roof_pt(W: float, D: float, H: float, lift: float, curve: float, face: str, t: float, s: float):
    hw, hd = W / 2.0, D / 2.0
    rl = max(0.05, hw - hd)
    xh = hw + (rl - hw) * t
    y = H * (t ** curve) + lift * ((1.0 - t) ** 2) * (abs(s) ** 3)
    if face == "front":
        return (s * xh, y, -hd * (1.0 - t))
    if face == "back":
        return (s * xh, y, hd * (1.0 - t))
    if face == "left":
        return (-xh, y, s * hd * (1.0 - t))
    return (xh, y, s * hd * (1.0 - t))


def hip_roof(
    W: float, D: float, H: float, x0: float, y0: float, z0: float, *,
    lift: float = 1.2, curve: float = 1.18, tile=MAT_OCHRE, tile_rib=MAT_OCHRE,
    fascia=MAT_OCHRE_DARK, ridge_mat=MAT_GOLD, ridge: bool = True, ribs: bool = True,
    ornaments: bool = True, finials: bool = True, rib_scale: float = 1.0,
) -> float:
    if D > W:
        W, D = D, W
    faces_spec = ("front", "back", "left", "right")
    N, M = 8, 9
    verts, faces = [], []
    for face in faces_spec:
        base = len(verts)
        for i in range(N + 1):
            t = i / N
            for j in range(M + 1):
                s = (j / M) * 2.0 - 1.0
                p = roof_pt(W, D, H, lift, curve, face, t, s)
                verts.append((x0 + p[0], y0 + p[1], z0 + p[2]))
        for i in range(N):
            for j in range(M):
                a = base + i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b))
                faces.append((b, c, d))
    add_mesh(tile, verts, faces, smooth=True)
    # eave fascia
    fv, ff = [], []
    for face in faces_spec:
        base = len(fv)
        for j in range(M + 1):
            s = (j / M) * 2.0 - 1.0
            p = roof_pt(W, D, H, lift, curve, face, 0.0, s)
            fv.append((x0 + p[0] * 1.012, y0 + p[1] + 0.05, z0 + p[2] * 1.012))
            fv.append((x0 + p[0] * 1.012, y0 + p[1] - 0.32, z0 + p[2] * 1.012))
        for j in range(M):
            a = base + j * 2
            b = a + 1
            c = a + 2
            d = c + 1
            ff.append((a, c, b))
            ff.append((b, c, d))
    add_mesh(fascia, fv, ff)
    if ribs:
        for face in faces_spec:
            count = max(5, int((W if face in ("front", "back") else D) / (1.15 * rib_scale)))
            for k in range(count):
                s0 = -0.9 + 1.8 * k / max(1, count - 1)
                if abs(s0) < 0.05:
                    continue
                rv, rf = [], []
                for i in range(6):
                    t = 0.07 + 0.86 * i / 5.0
                    for ds in (-0.032, 0.032):
                        p = roof_pt(W, D, H, lift, curve, face, t, s0 + ds)
                        rv.append((x0 + p[0], y0 + p[1] + 0.055, z0 + p[2]))
                for i in range(5):
                    a = i * 2
                    b = a + 1
                    c = a + 2
                    d = c + 1
                    rf.append((a, c, b))
                    rf.append((b, c, d))
                add_mesh(tile_rib, rv, rf)
    rl = max(0.1, W / 2.0 - D / 2.0)
    if ridge:
        beam(ridge_mat, (x0 - rl, y0 + H + 0.14, z0), (x0 + rl, y0 + H + 0.14, z0), 0.26, 6)
        if finials:
            for sx in (-1, 1):
                sphere(MAT_GOLD, 0.28, x0 + sx * rl, y0 + H + 0.48, z0, 1)
    else:
        sphere(MAT_GOLD, 0.28, x0, y0 + H + 0.25, z0, 1)
    # corner hip ridges with upturned tips
    for sx in (-1, 1):
        for zf in (-1, 1):
            pts = []
            for i in range(5):
                t = 1.0 - i / 4.0
                p = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", t, sx)
                pts.append((x0 + p[0], y0 + p[1] + 0.12, z0 + p[2]))
            c = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", 0.0, sx)
            pts.append((x0 + c[0] + sx * 0.95 * rib_scale, y0 + c[1] + 0.85, z0 + c[2] + zf * 0.75 * rib_scale))
            for i in range(len(pts) - 1):
                beam(tile_rib, pts[i], pts[i + 1], 0.12, 5)
            if ornaments:
                sphere(MAT_GOLD, 0.18, pts[-1][0], pts[-1][1] + 0.06, pts[-1][2], 1)
    return y0 + H


def gable_roof(w: float, d: float, h: float, x0: float, y0: float, z0: float, tile=MAT_TILE_GREY, ridge_mat=MAT_TILE_DARK) -> None:
    # ridge along z when d > w
    half_w, half_d = w / 2.0, d / 2.0
    curve = 1.12
    N, M = 8, 10
    for side in (-1, 1):
        verts, faces = [], []
        for i in range(N + 1):
            t = i / N
            x = side * half_w * (1.0 - t)
            y = h * (t ** curve)
            for j in range(M + 1):
                v = (j / M) * 2.0 - 1.0
                lift = 0.32 * ((1.0 - t) ** 2) * (abs(v) ** 3)
                verts.append((x0 + x, y0 + y + lift, z0 + half_d * v))
        for i in range(N):
            for j in range(M):
                a = i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b) if side > 0 else (a, b, c))
                faces.append((b, c, d) if side > 0 else (b, d, c))
        add_mesh(tile, verts, faces, smooth=True)
        # tile ribs
        for k in range(9):
            v0 = -0.88 + 1.76 * k / 8.0
            rv, rf = [], []
            for i in range(6):
                t = 0.07 + 0.86 * i / 5.0
                x = side * half_w * (1.0 - t)
                y = h * (t ** curve) + 0.32 * ((1.0 - t) ** 2) * (abs(v0) ** 3)
                z = half_d * v0
                rv.append((x0 + x + side * 0.05, y0 + y + 0.05, z0 + z - 0.06))
                rv.append((x0 + x + side * 0.05, y0 + y + 0.05, z0 + z + 0.06))
            for i in range(5):
                a = i * 2
                b = a + 1
                c = a + 2
                d = c + 1
                rf.append((a, c, b) if side > 0 else (a, b, c))
                rf.append((b, c, d) if side > 0 else (b, d, c))
            add_mesh(tile, rv, rf)
    beam(ridge_mat, (x0, y0 + h + 0.1, z0 - half_d), (x0, y0 + h + 0.1, z0 + half_d), 0.18, 6)


def pyramid_roof(mat, base_half: float, h: float, x0: float, y0: float, z0: float) -> None:
    verts = [
        (x0 - base_half, y0, z0 - base_half), (x0 + base_half, y0, z0 - base_half),
        (x0 + base_half, y0, z0 + base_half), (x0 - base_half, y0, z0 + base_half),
        (x0, y0 + h, z0),
    ]
    faces = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 3, 2), (0, 2, 1)]
    add_mesh(mat, verts, faces)


# ---------- architectural details ----------

def brackets(w: float, d: float, y: float, n: int, cz: float = 0.0, cx: float = 0.0) -> None:
    box(MAT_RED_DARK, w, 0.55, d, cx, y, cz)
    for zf in (1, -1):
        for i in range(n + 1):
            bx = cx + (i - n / 2.0) * (w / (n + 0.6))
            box(MAT_BRACKET, 0.55, 0.4, 0.42, bx, y + 0.08, cz + zf * (d / 2.0 + 0.2))
            box(MAT_TEAL, 0.28, 0.2, 0.48, bx, y + 0.46, cz + zf * (d / 2.0 + 0.24))
    m = max(3, int(round((n * d) / max(1.0, w))))
    for sx in (-1, 1):
        for i in range(m + 1):
            bz = cz - d / 2.0 + (i * d) / m
            box(MAT_BRACKET, 0.42, 0.4, 0.55, cx + sx * (w / 2.0 + 0.2), y + 0.08, bz)
            box(MAT_TEAL, 0.48, 0.2, 0.28, cx + sx * (w / 2.0 + 0.24), y + 0.46, bz)


def column(x: float, y: float, z: float, h: float, r: float = 0.4) -> None:
    cyl(MAT_GRANITE_DARK, r * 1.55, r * 1.7, 0.3, 10, x, y, z)
    cyl(MAT_GRANITE_LIGHT, r * 1.45, r * 1.5, 0.14, 10, x, y + 0.3, z)
    cyl(MAT_COLUMN, r * 0.86, r, h - 0.44, 10, x, y + 0.44, z)
    cyl(MAT_GOLD, r * 1.08, r * 1.02, 0.16, 10, x, y + h - 0.16, z)


def lantern(x: float, y: float, z: float, r: float = 0.4) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    for k in range(3):
        a = k * math.pi / 3.0
        beam(MAT_GOLD, (x - math.cos(a) * r * 0.92, y - math.sin(a) * r * 0.55, z), (x + math.cos(a) * r * 0.92, y + math.sin(a) * r * 0.55, z), 0.03, 4)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.14, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.46, r * 0.5, 0.12, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.03, 0.03, 0.55, 4, x, y + r * 1.35, z)
    cyl(MAT_LANTERN, 0.06, 0.025, 0.4, 4, x, y - r * 1.55, z)


def stone_lantern(x: float, z: float, base_y: float = 0.3) -> None:
    box(MAT_GRANITE_DARK, 0.95, 0.55, 0.95, x, base_y, z)
    cyl(MAT_GRANITE, 0.26, 0.34, 1.4, 8, x, base_y + 0.55, z)
    box(MAT_GRANITE, 0.95, 0.75, 0.95, x, base_y + 1.95, z)
    for fx in (-1, 1):
        box(MAT_WINDOW, 0.05, 0.46, 0.36, x + fx * 0.49, base_y + 2.08, z)
        box(MAT_WINDOW, 0.36, 0.46, 0.05, x, base_y + 2.08, z + fx * 0.49)
    sphere(MAT_GLOW, 0.13, x, base_y + 2.32, z, 1)
    hip_roof(1.75, 1.75, 0.68, x, base_y + 2.72, z, lift=0.22, curve=1.2, tile=MAT_TILE_DARK, tile_rib=MAT_TILE_GREY, fascia=MAT_TILE_DARK, ridge_mat=MAT_GOLD, ridge=False, ribs=False, ornaments=False, finials=False)
    sphere(MAT_GOLD, 0.12, x, base_y + 3.5, z, 1)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.3) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD_WARM, MAT_LEAF)


def stone_lion(x: float, z: float, base_y: float = 0.3) -> None:
    box(MAT_GRANITE_DARK, 1.45, 0.85, 1.6, x, base_y, z)
    box(MAT_GRANITE_LIGHT, 1.3, 0.16, 1.45, x, base_y + 0.85, z)
    # seated body, chest and head
    box(MAT_GRANITE, 0.9, 1.2, 1.2, x, base_y + 1.0, z)
    sphere(MAT_GRANITE, 0.54, x, base_y + 2.6, z + 0.12, 2, 1.0, 1.0, 0.95)
    sphere(MAT_GRANITE, 0.34, x, base_y + 2.48, z + 0.54, 1, 1.1, 0.85, 0.9)
    # mane curls around the head
    for sx in (-1, 1):
        sphere(MAT_GRANITE_DARK, 0.22, x + sx * 0.42, base_y + 2.8, z - 0.1, 1)
        sphere(MAT_GRANITE_DARK, 0.2, x + sx * 0.38, base_y + 2.32, z + 0.28, 1)
        box(MAT_GRANITE, 0.28, 0.72, 0.55, x + sx * 0.36, base_y + 1.05, z + 0.55)
        box(MAT_GRANITE_LIGHT, 0.34, 0.24, 0.72, x + sx * 0.36, base_y + 1.0, z + 0.74)
        sphere(MAT_GRANITE_DARK, 0.075, x + sx * 0.2, base_y + 2.68, z + 0.58, 1)
    box(MAT_GRANITE_DARK, 0.55, 0.32, 0.36, x, base_y + 2.2, z + 0.68)
    sphere(MAT_GRANITE, 0.24, x, base_y + 1.55, z - 0.72, 2, 1.0, 1.3, 1.0)
    sphere(MAT_GOLD, 0.16, x, base_y + 1.42, z + 0.78, 1)
    sphere(MAT_GOLD, 0.16, x, base_y + 1.42, z + 0.48, 1)


def balustrade_rect(w: float, d: float, y: float, x0: float = 0.0, z0: float = 0.0, h: float = 0.86, skip_front: bool = False) -> None:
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
        for ry, thick, deep in ((h - 0.08, 0.14, 0.24), (0.22, 0.12, 0.18)):
            if horizontal:
                boxc(MAT_GRANITE, length, thick, deep, cx, y + ry, cz)
            else:
                boxc(MAT_GRANITE, deep, thick, length, cx, y + ry, cz)
        posts = max(2, int(round(length / 2.6)) + 1)
        for i in range(posts):
            t = i / (posts - 1)
            px, pz = xa + (xb - xa) * t, za + (zb - za) * t
            box(MAT_GRANITE, 0.26, h, 0.26, px, y, pz)
            box(MAT_GRANITE_LIGHT, 0.36, 0.12, 0.36, px, y + h, pz)
            sphere(MAT_GOLD, 0.09, px, y + h + 0.2, pz, 1)
        slats = max(3, int(round(length / 0.72)))
        for i in range(1, slats):
            t = i / slats
            px, pz = xa + (xb - xa) * t, za + (zb - za) * t
            if horizontal:
                box(MAT_GRANITE, 0.12, h - 0.2, 0.14, px, y + 0.24, pz)
            else:
                box(MAT_GRANITE, 0.14, h - 0.2, 0.12, px, y + 0.24, pz)


def stairs(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float, x_center: float = 0.0) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        top = top_y - rise * i
        box(MAT_GRANITE, width, top - base_y, run + 0.02, x_center, base_y, z_edge + run * (i + 0.5))


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- courtyard paving & processional path ----------
    # Extend granite forecourt terrace slightly forward under the gatehouse lions & approach
    box(MAT_GRANITE, 54.0, 0.24, 70.5, 0.0, 0.0, 1.25)
    box(MAT_FLOOR, 52.0, 0.3, 68.0, 0.0, 0.0, 0.0)
    box(MAT_GRANITE_LIGHT, 11.6, 0.27, 4.4, 0.0, 0.0, 34.1)
    box(MAT_GRANITE_DARK, 12.2, 0.08, 0.35, 0.0, 0.22, 36.32)
    box(MAT_FLOOR, 4.6, 0.04, 28.0, 0.0, 0.3, 17.0)
    for zz in (6.5, 12.0, 17.0, 22.0, 27.0):
        box(MAT_GRANITE_LIGHT, 5.0, 0.05, 0.26, 0.0, 0.31, zz)
    flat_ring(MAT_GRANITE_LIGHT, 3.2, 3.5, 0.345, 32)
    flat_ring(MAT_GRANITE, 5.0, 5.3, 0.345, 40)
    # side court paving bands
    for sx in (-1, 1):
        box(MAT_FLOOR, 3.0, 0.035, 40.0, sx * 10.5, 0.3, 6.0)

    # ---------- yellow perimeter walls with dark tile caps ----------
    def wall_run(w: float, d: float, x: float, z: float) -> None:
        box(MAT_YELLOW, w, 3.2, d, x, 0.3, z)
        box(MAT_YELLOW_DARK, w + 0.16, 0.42, d + 0.16, x, 3.5, z)
        box(MAT_TILE_DARK, w + 0.62, 0.38, d + 0.62, x, 3.92, z)
        box(MAT_TILE_GREY, w + 0.72, 0.14, d + 0.72, x, 4.3, z)
        if w > d:
            for i in range(int(w / 1.4)):
                bx = x - w / 2.0 + 0.7 + i * 1.4
                box(MAT_TILE_DARK, 0.16, 0.16, d + 0.76, bx, 4.4, z)
        else:
            for i in range(int(d / 1.4)):
                bz = z - d / 2.0 + 0.7 + i * 1.4
                box(MAT_TILE_DARK, w + 0.76, 0.16, 0.16, x, 4.4, bz)

    wall_run(52.0, 0.6, 0.0, -30.0)
    wall_run(0.6, 60.0, -25.7, 0.0)
    wall_run(0.6, 60.0, 25.7, 0.0)
    wall_run(19.0, 0.6, -16.5, 30.0)
    wall_run(19.0, 0.6, 16.5, 30.0)
    for sx in (-1, 1):
        box(MAT_RED_WALL, 10.5, 1.7, 0.14, sx * 16.5, 1.45, 30.36)
        box(MAT_GOLD, 10.9, 0.12, 0.18, sx * 16.5, 3.1, 30.4)
        for k in (-2, -1, 0, 1, 2):
            box(MAT_GOLD, 1.1, 0.95, 0.2, sx * 16.5 + k * 1.9, 1.85, 30.42)

    # ---------- gatehouse 山门 ----------
    gz = 29.8
    box(MAT_GRANITE, 14.0, 0.6, 2.4, 0.0, 0.3, 31.4)
    stairs(9.0, 2, 0.3, 0.9, 32.6, 0.9)
    for sx in (-1, 1):
        box(MAT_YELLOW, 5.4, 5.2, 2.0, sx * 5.4, 0.3, gz)
        box(MAT_RED_WALL, 5.44, 1.2, 2.04, sx * 5.4, 0.3, gz)
        box(MAT_GOLD, 5.5, 0.16, 2.08, sx * 5.4, 1.5, gz)
    for cx in (-5.4, -2.1, 2.1, 5.4):
        column(cx, 0.9, gz + 1.3, 5.1, 0.34)
        column(cx, 0.9, gz - 1.1, 5.1, 0.34)
    # Recessed double-leaf temple gate with frame, center seam, rails, threshold and brass knockers
    box(MAT_WOOD, 4.3, 4.7, 0.24, 0.0, 0.95, gz)
    box(MAT_RED_WALL, 4.65, 0.26, 0.34, 0.0, 5.45, gz + 0.02)
    for sx in (-1, 1):
        box(MAT_RED_WALL, 0.24, 4.7, 0.34, sx * 2.22, 0.95, gz + 0.02)
    box(MAT_WOOD_WARM, 4.4, 0.28, 0.38, 0.0, 0.95, gz + 0.06)
    box(MAT_RED_WALL, 0.12, 4.55, 0.30, 0.0, 1.05, gz + 0.05)
    for ry in (1.55, 2.75, 4.10):
        box(MAT_RED_WALL, 4.18, 0.12, 0.29, 0.0, ry, gz + 0.05)
    for sx in (-1, 1):
        cyl(MAT_GOLD, 0.18, 0.18, 0.08, 10, sx * 0.56, 2.38, gz + 0.20)
        for ry in (1.45, 2.35, 3.25):
            for rx in (0.85, 1.50):
                sphere(MAT_GOLD, 0.095, sx * rx, ry + 1.55, gz + 0.17, 1)
    box(MAT_RED_WALL, 14.6, 0.7, 2.8, 0.0, 5.85, gz)
    box(MAT_TEAL, 13.4, 0.18, 2.72, 0.0, 6.05, gz)
    brackets(13.4, 2.6, 6.55, 10, gz)
    hip_roof(17.5, 8.2, 1.85, 0.0, 7.2, gz, lift=1.75, curve=1.15, tile=MAT_OCHRE, tile_rib=MAT_OCHRE, fascia=MAT_OCHRE_DARK, ridge=False, ribs=True, ornaments=True, finials=False)
    # upper storey, lattice windows and 佑民寺 plaque
    box(MAT_RED_WALL, 10.6, 2.6, 3.8, 0.0, 8.0, gz)
    box(MAT_GRANITE_LIGHT, 10.9, 0.35, 4.1, 0.0, 8.2, gz)
    for sx in (-1, 1):
        box(MAT_WOOD, 1.9, 1.35, 0.22, sx * 3.4, 8.65, gz + 1.95)
        box(MAT_LATTICE, 1.7, 0.1, 0.26, sx * 3.4, 9.05, gz + 1.97)
        box(MAT_LATTICE, 0.1, 1.35, 0.26, sx * 3.4, 8.65, gz + 1.97)
        box(MAT_LATTICE, 0.1, 1.35, 0.26, sx * 3.4, 8.65, gz + 1.97)
        for k in (-0.5, 0.0, 0.5):
            box(MAT_LATTICE, 0.08, 1.3, 0.28, sx * 3.4 + k, 8.65, gz + 1.98)
    box(MAT_GOLD, 5.0, 1.45, 0.26, 0.0, 8.55, gz + 2.02)
    box(MAT_SIGN, 4.4, 0.98, 0.32, 0.0, 8.78, gz + 2.05)
    brackets(11.2, 4.3, 10.55, 8, gz)
    hip_roof(13.8, 6.4, 2.45, 0.0, 11.25, gz, lift=1.55, curve=1.16, tile=MAT_OCHRE, tile_rib=MAT_OCHRE, fascia=MAT_OCHRE_DARK, ridge=True, ornaments=True, finials=True)
    for sx in (-3.6, 3.6):
        lantern(sx, 5.35, gz + 1.9, 0.42)
    # ridge beasts at gate ends
    for sx in (-1, 1):
        sphere(MAT_TILE_GREEN, 0.48, sx * 3.75, 13.9, gz, 2, 0.85, 1.35, 0.85)
        sphere(MAT_GOLD, 0.22, sx * 3.65, 14.48, gz, 1)
    # stone lions
    for sx in (-1, 1):
        stone_lion(sx * 7.6, 32.6, 0.3)

    # ---------- incense burner ----------
    box(MAT_GRANITE_DARK, 4.4, 0.5, 4.4, 0.0, 0.3, 17.0)
    for lx, lz in ((-1.25, -1.0), (1.25, -1.0), (0.0, 1.45)):
        cyl(MAT_BRONZE, 0.24, 0.3, 1.4, 8, lx, 0.8, 17.0 + lz)
    cyl(MAT_BRONZE, 1.45, 1.1, 2.2, 14, 0.0, 2.1, 17.0)
    cyl(MAT_BRONZE_DARK, 1.58, 1.58, 0.24, 14, 0.0, 4.2, 17.0)
    for k in range(8):
        a = k * math.pi / 4.0
        sphere(MAT_GOLD, 0.13, math.cos(a) * 1.35, 4.32, 17.0 + math.sin(a) * 1.35, 1)
    for sx in (-1, 1):
        sphere(MAT_BRONZE_DARK, 0.25, sx * 1.62, 4.7, 17.0, 1)
        beam(MAT_BRONZE_DARK, (sx * 1.62, 4.7, 17.0), (sx * 1.35, 5.15, 17.0), 0.1, 5)
    pyramid_roof(MAT_GOLD, 1.82, 1.15, 0.0, 4.45, 17.0)
    sphere(MAT_GOLD, 0.22, 0.0, 5.75, 17.0, 1)
    sphere(MAT_GLOW, 0.2, 0.0, 4.65, 17.0, 1)

    # ---------- bell & drum pavilions at (+-14, 12) ----------
    for sx in (-1, 1):
        px = sx * 14.0
        box(MAT_GRANITE_LIGHT, 6.2, 0.78, 6.2, px, 0.3, 12.0)
        box(MAT_GRANITE, 6.3, 0.14, 6.3, px, 1.08, 12.0)
        for cx in (-2.3, 2.3):
            for cz in (-2.3, 2.3):
                column(px + cx, 1.08, 12.0 + cz, 4.9, 0.3)
        # low yellow parapet on three sides, open toward the courtyard centre
        for cz in (-2.3, 2.3):
            box(MAT_YELLOW, 4.2, 1.35, 0.32, px, 1.1, 12.0 + cz)
            box(MAT_RED_WALL, 4.24, 0.36, 0.36, px, 1.1, 12.0 + cz)
        box(MAT_YELLOW, 0.32, 1.35, 4.2, px + sx * 2.3, 1.1, 12.0)
        box(MAT_TEAL, 5.6, 0.32, 5.6, px, 5.35, 12.0)
        brackets(5.6, 5.6, 4.48, 5, 12.0, px)
        hip_roof(8.2, 8.2, 2.6, px, 5.05, 12.0, lift=1.3, curve=1.16, tile=MAT_OCHRE, tile_rib=MAT_OCHRE, fascia=MAT_OCHRE_DARK, ridge=False, ornaments=True, finials=False)
        cyl(MAT_GOLD, 0.12, 0.28, 1.3, 8, px, 7.75, 12.0)
        sphere(MAT_GOLD, 0.3, px, 9.1, 12.0, 1)
        if sx < 0:
            # bronze bell hanging in the west pavilion
            beam(MAT_WOOD_WARM, (px - 1.6, 4.8, 12.0), (px + 1.6, 4.8, 12.0), 0.13, 6)
            cyl(MAT_GOLD, 0.12, 0.14, 1.2, 6, px, 3.55, 12.0)
            cyl(MAT_BRONZE, 0.62, 0.92, 1.45, 14, px, 2.55, 12.0)
            cyl(MAT_BRONZE_DARK, 0.96, 0.96, 0.16, 14, px, 2.46, 12.0)
            sphere(MAT_BRONZE_DARK, 0.14, px, 2.42, 12.0, 1)
            sphere(MAT_GOLD, 0.2, px, 4.48, 12.0, 1)
        else:
            # red lacquer drum on a wooden stand in the east pavilion
            beam(MAT_WOOD_WARM, (px, 1.3, 11.4), (px, 1.2, 12.6), 0.14, 6)
            beam(MAT_WOOD_WARM, (px - 1.0, 4.2, 12.0), (px + 1.0, 4.2, 12.0), 0.13, 6)
            beam(MAT_RED_WALL, (px, 3.15, 11.35), (px, 3.15, 12.65), 0.85, 18)
            for zz in (11.48, 12.52):
                beam(MAT_GOLD, (px, 3.15, zz), (px, 3.15, zz + 0.14), 0.9, 16)
            for k in range(8):
                a = k * math.pi / 4.0
                sphere(MAT_GOLD, 0.08, px + math.cos(a) * 0.86, 3.15 + math.sin(a) * 0.86, 11.42, 1)
                sphere(MAT_GOLD, 0.08, px + math.cos(a) * 0.86, 3.15 + math.sin(a) * 0.86, 12.58, 1)
            for lx in (-0.75, 0.75):
                beam(MAT_WOOD_WARM, (px + lx, 1.15, 11.5), (px + lx, 2.6, 12.0), 0.09, 5)
                beam(MAT_WOOD_WARM, (px + lx, 1.15, 12.5), (px + lx, 2.6, 12.0), 0.09, 5)

    # ---------- Mahavira hall 大雄宝殿 ----------
    box(MAT_GRANITE_LIGHT, 34.0, 1.5, 22.0, 0.0, 0.3, -5.0)
    box(MAT_GRANITE, 34.3, 0.2, 22.3, 0.0, 1.7, -5.0)
    stairs(9.0, 4, 0.3, 1.8, 6.2, 0.8)
    balustrade_rect(33.4, 21.2, 1.8, 0.0, -5.0, 0.82, skip_front=True)
    # central carved ramp (御路) with gold relief medallions
    for i in range(4):
        box(MAT_GRANITE_DARK, 1.95, 0.2, 0.78, 0.0, 1.62 - i * 0.38, 6.62 + i * 0.8)
        sphere(MAT_GOLD, 0.26, 0.0, 1.84 - i * 0.38, 7.0 + i * 0.8, 1, 1.25, 0.4, 1.25)
    # body: yellow walls with red wainscot and side lattice windows
    box(MAT_YELLOW, 26.0, 9.0, 13.0, 0.0, 1.8, -7.0)
    box(MAT_RED_WALL, 26.24, 1.75, 13.24, 0.0, 1.8, -7.0)
    box(MAT_YELLOW_DARK, 26.3, 0.3, 13.3, 0.0, 10.5, -7.0)
    for sx in (-1, 1):
        for wz in (-10.0, -7.0, -4.0):
            box(MAT_WOOD, 0.22, 3.6, 2.35, sx * 13.06, 5.5, wz)
            box(MAT_WINDOW, 0.12, 3.0, 1.8, sx * 13.16, 5.8, wz)
            box(MAT_LATTICE, 0.26, 0.14, 2.6, sx * 13.2, 9.15, wz)
            box(MAT_LATTICE, 0.26, 3.6, 0.14, sx * 13.2, 5.5, wz)
            for k in (-0.55, 0.0, 0.55):
                box(MAT_LATTICE, 0.2, 3.2, 0.1, sx * 13.22, 5.7, wz + k)
            box(MAT_LATTICE, 0.2, 0.1, 2.2, sx * 13.22, 6.7, wz)
            box(MAT_LATTICE, 0.2, 0.1, 2.2, sx * 13.22, 7.8, wz)
    # veranda columns and front architrave
    for i in range(-3, 4):
        column(i * 4.0, 1.8, 0.65, 8.6, 0.42)
    box(MAT_COLUMN, 24.8, 0.55, 0.62, 0.0, 9.65, 0.65)
    box(MAT_TEAL, 24.4, 0.3, 0.2, 0.0, 9.95, 0.94)
    # timber lattice door panels + gold lattice
    for i in range(-4, 5):
        x = i * 2.65
        box(MAT_WOOD, 2.2, 5.4, 0.24, x, 2.2, -0.28)
        for ly in (3.3, 4.5, 5.7, 6.9):
            box(MAT_LATTICE, 2.0, 0.12, 0.3, x, ly, -0.12)
        box(MAT_LATTICE, 0.12, 5.2, 0.3, x, 2.3, -0.12)
        box(MAT_LATTICE, 0.08, 5.2, 0.28, x - 0.65, 2.3, -0.12)
        box(MAT_LATTICE, 0.08, 5.2, 0.28, x + 0.65, 2.3, -0.12)
        if i % 2 == 0:
            box(MAT_WINDOW, 0.42, 1.1, 0.12, x, 6.2, -0.4)
    brackets(27.4, 14.4, 9.75, 12, -7.0)
    hip_roof(34.0, 19.5, 2.65, 0.0, 10.85, -4.5, lift=1.35, curve=1.25, tile=MAT_OCHRE, tile_rib=MAT_OCHRE, fascia=MAT_OCHRE_DARK, ridge=False, ribs=True, ornaments=True, finials=False)
    # upper storey + upper hip roof
    box(MAT_RED_WALL, 17.0, 4.6, 9.0, 0.0, 11.65, -7.0)
    box(MAT_WOOD_WARM, 17.4, 0.5, 9.4, 0.0, 11.65, -7.0)
    for i in range(-2, 3):
        x = i * 2.6
        box(MAT_WINDOW if i in (-2, 2) else MAT_WOOD, 1.55, 2.3, 0.2, x, 12.5, -2.42)
        box(MAT_LATTICE, 1.65, 0.12, 0.26, x, 13.45, -2.36)
        box(MAT_LATTICE, 1.65, 0.12, 0.26, x, 14.75, -2.36)
        for k in (-0.45, 0.0, 0.45):
            box(MAT_LATTICE, 0.09, 2.2, 0.26, x + k, 12.55, -2.35)
    brackets(18.2, 10.2, 15.4, 8, -7.0)
    hip_roof(27.5, 16.5, 3.9, 0.0, 16.25, -7.0, lift=1.6, curve=1.22, tile=MAT_OCHRE, tile_rib=MAT_OCHRE, fascia=MAT_OCHRE_DARK, ridge=True, ornaments=True, finials=True)
    box(MAT_GOLD, 7.6, 2.1, 0.3, 0.0, 12.1, -2.32)
    box(MAT_SIGN, 6.9, 1.5, 0.36, 0.0, 12.38, -2.28)
    for i in range(-2, 3):
        box(MAT_GOLD, 0.5, 0.85, 0.4, i * 1.15, 12.65, -2.24)
    # hanging lanterns under the lower eave
    for sx in (-13.0, -6.5, 6.5, 13.0):
        lantern(sx, 9.35, 1.4, 0.42)
        lantern(sx * 0.95, 9.35, -0.4, 0.4)
    # vertical gold-on-blue couplet boards
    for sx in (-1, 1):
        box(MAT_SIGN, 0.72, 4.7, 0.2, sx * 8.35, 4.1, 0.94)
        for k in range(5):
            box(MAT_GOLD, 0.42, 0.5, 0.24, sx * 8.35, 4.42 + k * 0.82, 0.96)
    # ridge beasts: upper hall, rear hall and gate
    for sx in (-1, 1):
        for z, yy, sc in ((-7.0, 20.4, 1.0), (-20.5, 14.95, 0.9), (gz, 13.9, 0.72)):
            pts = [
                (sx * 5.8 * sc + 0.0, yy, z),
                (sx * (5.8 + 0.45) * sc, yy + 0.65 * sc, z),
                (sx * (5.8 + 0.1) * sc, yy + 1.25 * sc, z),
                (sx * (5.8 - 0.45) * sc, yy + 1.5 * sc, z),
            ]
            for i in range(len(pts) - 1):
                beam(MAT_TILE_GREEN, pts[i], pts[i + 1], 0.24 * sc, 6)
            sphere(MAT_GOLD, 0.28 * sc, sx * 5.8 * sc, yy + 0.38 * sc, z, 1)

    # ---------- rear hall 铜佛殿 ----------
    box(MAT_GRANITE_LIGHT, 26.0, 1.2, 15.0, 0.0, 0.3, -22.0)
    box(MAT_GRANITE, 26.3, 0.16, 15.3, 0.0, 1.4, -22.0)
    box(MAT_YELLOW, 19.0, 8.2, 9.5, 0.0, 1.5, -22.0)
    box(MAT_RED_WALL, 19.24, 1.4, 9.74, 0.0, 1.5, -22.0)
    for i in range(-2, 3):
        column(i * 3.8, 1.5, -15.7, 7.4, 0.34)
        box(MAT_WOOD, 2.1, 4.8, 0.24, i * 3.4, 1.8, -17.0)
        for ly in (2.8, 3.9, 5.0):
            box(MAT_LATTICE, 1.9, 0.12, 0.3, i * 3.4, ly, -16.86)
        box(MAT_LATTICE, 0.1, 4.4, 0.3, i * 3.4, 2.1, -16.86)
        for k in (-0.55, 0.55):
            box(MAT_LATTICE, 0.08, 4.4, 0.28, i * 3.4 + k, 2.1, -16.86)
    brackets(20.2, 10.6, 9.85, 10, -22.0)
    hip_roof(26.5, 14.5, 4.2, 0.0, 10.55, -20.5, lift=1.55, curve=1.2, tile=MAT_TILE_GREEN, tile_rib=MAT_TILE_GREEN_L, fascia=MAT_TILE_DARK, ridge=True, ornaments=True, finials=True, rib_scale=0.9)
    box(MAT_GOLD, 6.4, 1.8, 0.3, 0.0, 9.6, -14.7)
    box(MAT_SIGN, 5.8, 1.25, 0.36, 0.0, 9.85, -14.67)
    for i in range(-2, 3):
        box(MAT_GOLD, 0.42, 0.7, 0.4, i * 0.95, 10.08, -14.64)
    for sx in (-1, 1):
        lantern(sx * 6.8, 8.8, -15.2, 0.36)

    # ---------- side cloisters ----------
    for sx in (-1, 1):
        cx = sx * 20.5
        box(MAT_RED_WALL, 5.2, 3.6, 34.0, cx, 0.3, -4.0)
        box(MAT_YELLOW_DARK, 5.24, 0.5, 34.1, cx, 0.3, -4.0)
        for i in range(-3, 4):
            zz = -4.0 + i * 5.2
            column(cx - sx * 2.72, 0.3, zz, 3.4, 0.24)
            box(MAT_WOOD, 0.18, 2.2, 2.2, cx - sx * 2.66, 0.95, zz + 2.0)
            box(MAT_LATTICE, 0.22, 0.1, 2.0, cx - sx * 2.62, 2.4, zz + 2.0)
            box(MAT_LATTICE, 0.22, 2.0, 0.08, cx - sx * 2.62, 1.0, zz + 2.0)
            if i % 2 == 0:
                box(MAT_WINDOW, 0.12, 1.1, 1.5, cx - sx * 2.62, 1.3, zz + 2.0)
        gable_roof(6.4, 35.0, 1.65, cx, 3.95, -4.0, MAT_TILE_GREY, MAT_TILE_DARK)
        # end gable walls
        for zz in (-21.5, 13.5):
            box(MAT_YELLOW, 5.0, 1.4, 0.32, cx, 3.95, zz)
            box(MAT_YELLOW, 3.0, 0.9, 0.32, cx, 5.3, zz)

    # ---------- entrance lantern posts, trees, stone lanterns ----------
    for zz in (20.0, 25.5):
        for sx in (-1, 1):
            cyl(MAT_INK, 0.16, 0.22, 3.2, 8, sx * 7.4, 0.3, zz)
            cyl(MAT_GRANITE_DARK, 0.26, 0.34, 0.22, 8, sx * 7.4, 0.3, zz)
            beam(MAT_INK, (sx * 7.4, 3.45, zz), (sx * 7.4 - sx * 0.55, 3.45, zz), 0.06, 5)
            lantern(sx * 7.4 - sx * 0.55, 2.95, zz, 0.38)
    tree(-9.0, 4.0, 1.05, 0.3)
    tree(9.0, 4.0, 1.0, 0.3)
    tree(9.0, 23.0, 0.85, 0.3)
    for sx in (-5.4, 5.4):
        stone_lantern(sx, 10.0, 0.3)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "roof_ochre": 4.2,
        "roof_green_dark": 4.2,
        "yellow_wall": 6.5,
        "hall_red_wall": 5.5,
        "courtyard_stone": 6.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_OCHRE,
        pbr_textures.make_glazed_tile_maps(128, base_rgb=(176, 130, 44), tag="ym_amber", include_norm=True),
        normal_strength=1.05,
    )
    pbr_textures.wire_pbr_maps(
        MAT_TILE_GREEN,
        pbr_textures.make_glazed_tile_maps(128, base_rgb=(36, 94, 72), tag="ym_green", include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_YELLOW,
        pbr_textures.make_plaster_maps(128, base_rgb=(196, 156, 78), tag="ym_ochre", streak=0.06, grain=0.06),
    )
    pbr_textures.wire_pbr_maps(
        MAT_RED_WALL,
        pbr_textures.make_plaster_maps(128, base_rgb=(142, 43, 32), tag="ym_red", streak=0.055, grain=0.05, base_rough=0.74),
    )
    pbr_textures.wire_pbr_maps(
        MAT_FLOOR,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(206, 198, 182), tag="ym_stone", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    total_verts = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"youmin_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        total_verts += len(me.vertices)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"youmin_{name}", me)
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
        "asset": "lm_youmin_temple",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "verts": total_verts,
        "tris": total_tris,
    }
    print("YOUMIN_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
