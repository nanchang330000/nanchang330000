"""Build 绳金塔 (Shengjin Pagoda) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_shengjinta.py

Game convention: metres, +y up, +z front. Footprint and heights match
content/landmark_colliders.json and the procedural builder: octagonal brick pagoda,
7 storeys (ground + 6 upper), about 51 m with gilded finial, forecourt gate at z=21.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_shengjinta.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

PI8 = math.pi / 8.0


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b))


MATERIALS: dict[str, bpy.types.Material] = {}


def material(
    name: str, color: int, *, roughness: float = 0.8, metallic: float = 0.0,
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
MAT_STONE = material("stone_warm", 0xCFC7B5, roughness=0.9)
MAT_STONE_LIGHT = material("stone_light", 0xDCD4C2, roughness=0.88)
MAT_STONE_TRIM = material("stone_trim", 0xC9C0AD, roughness=0.9)
MAT_STONE_DARK = material("stone_dark", 0xA69E8D, roughness=0.92)
MAT_WALL = material("wall_white", 0xEDE5D4, roughness=0.86)
MAT_WALL_WARM = material("wall_plaster", 0xF2EADC, roughness=0.82)
MAT_BRICK = material("brick_grey", 0x8F9092, roughness=0.9)
MAT_BRICK_LIGHT = material("brick_light", 0xB4B1A7, roughness=0.88)
MAT_RED = material("red_post", 0x9C3527, roughness=0.55)
MAT_RED_DARK = material("red_dark", 0x7A271C, roughness=0.6)
MAT_WOOD = material("wood_door", 0x5E2A1F, roughness=0.68)
MAT_WOOD_WARM = material("wood_bench", 0x8A5A32, roughness=0.7)
MAT_LATTICE = material("lattice_dark", 0x3E2119, roughness=0.7)
MAT_GLASS_DARK = material("window_dark", 0x2B2420, roughness=0.4)
MAT_GLASS_WARM = material("window_warm", 0xF0C878, roughness=0.45, emission=0xE0A94A, emission_strength=0.85)
MAT_TILE = material("tile_grey", 0x4F5D5B, roughness=0.55)
MAT_TILE_LIGHT = material("tile_grey_light", 0x6A817E, roughness=0.48)
MAT_TILE_DARK = material("tile_grey_dark", 0x303B3A, roughness=0.62)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.32, metallic=0.45)
MAT_BRONZE = material("bronze", 0x8A6A3A, roughness=0.45, metallic=0.55)
MAT_PLAQUE = material("plaque_blue", 0x27364A, roughness=0.5)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_LAMP = material("lamp_glow", 0xFFDD99, roughness=0.4, emission=0xFFC66B, emission_strength=1.2)
MAT_FLAG = material("flag_red", 0xC8402E, roughness=0.72)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.25)
MAT_LEAF = [material(f"leaf_{i}", c, roughness=0.85) for i, c in enumerate((0x3F744F, 0x4E8559, 0x5E9765))]

BMS: dict[str, bmesh.types.BMesh] = {}


def bm_for(mat: bpy.types.Material) -> bmesh.types.BMesh:
    if mat.name not in BMS:
        BMS[mat.name] = bmesh.new()
    return BMS[mat.name]


def to_bl(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def xf_yaw(pt, x0: float, y0: float, z0: float, yaw: float):
    x, y, z = pt
    if yaw:
        c, s = math.cos(yaw), math.sin(yaw)
        x, z = x * c + z * s, -x * s + z * c
    return (x + x0, y + y0, z + z0)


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


def cyl(mat, rt: float, rb: float, h: float, seg: int, x: float, y_bottom: float, z: float, spin: float = 0.0) -> None:
    bm = bm_for(mat)
    m = (
        Matrix.Translation(to_bl(x, y_bottom + h / 2.0, z))
        @ Matrix.Rotation(spin, 4, "Z")
    )
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=rb, radius2=rt, depth=h, matrix=m,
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


def prism(mat, r_bottom: float, r_top: float, y_bottom: float, height: float, *, sides: int = 8, rot: float = PI8, smooth: bool = False) -> None:
    """Flat-faceted regular prism; corners sit at rot + k*2pi/sides (front +z is a face centre)."""
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    step = math.pi * 2.0 / sides
    for k in range(sides):
        a0 = rot + k * step
        a1 = a0 + step
        xb0, zb0 = math.cos(a0) * r_bottom, math.sin(a0) * r_bottom
        xb1, zb1 = math.cos(a1) * r_bottom, math.sin(a1) * r_bottom
        xt0, zt0 = math.cos(a0) * r_top, math.sin(a0) * r_top
        xt1, zt1 = math.cos(a1) * r_top, math.sin(a1) * r_top
        base = len(verts)
        verts += [
            (xb0, y_bottom, zb0), (xb1, y_bottom, zb1),
            (xt1, y_bottom + height, zt1), (xt0, y_bottom + height, zt0),
        ]
        faces += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
    # caps
    for y, r in ((y_bottom, r_bottom), (y_bottom + height, r_top)):
        base = len(verts)
        verts.append((0.0, y, 0.0))
        for k in range(sides):
            a = rot + k * step
            verts.append((math.cos(a) * r, y, math.sin(a) * r))
        for k in range(sides):
            a_idx = base + 1 + k
            b_idx = base + 1 + (k + 1) % sides
            faces.append((base, a_idx, b_idx) if y > y_bottom else (base, b_idx, a_idx))
    add_mesh(mat, verts, faces, smooth=smooth)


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


def face_xy(angle: float, radial: float, tangent: float = 0.0) -> tuple[float, float]:
    return (
        math.cos(angle) * radial - math.sin(angle) * tangent,
        math.sin(angle) * radial + math.cos(angle) * tangent,
    )


# ---------- octagonal curved roof ----------

def oct_roof(
    r_outer: float, r_inner: float, h: float, y0: float, *,
    lift: float = 1.5, curve: float = 1.15, ribs: int = 5,
    ridges: bool = True, bells: bool = True, gold_trim: bool = True,
) -> float:
    sides = 8
    step = math.pi * 2.0 / sides
    rot = PI8
    N, M = 8, 6
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []

    def pt(face: int, t: float, s: float):
        a0 = rot + face * step
        a = a0 + s * step
        r = r_outer + (r_inner - r_outer) * (t ** 0.86)
        corner = abs(2.0 * s - 1.0) ** 3
        y = h * (t ** curve) + lift * ((1.0 - t) ** 2) * corner
        return (math.cos(a) * r, y0 + y, math.sin(a) * r)

    for face in range(sides):
        base = len(verts)
        for i in range(N + 1):
            t = i / N
            for j in range(M + 1):
                s = j / M
                verts.append(pt(face, t, s))
        for i in range(N):
            for j in range(M):
                a = base + i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b))
                faces.append((b, c, d))
    add_mesh(MAT_TILE, verts, faces, smooth=True)

    # eave fascia and gold trim
    for band_mat, y_top, y_bot, scale in (
        (MAT_TILE_DARK, 0.06, -0.3, 1.015),
        (MAT_GOLD, 0.16, 0.04, 1.028),
    ):
        bverts = []
        bfaces = []
        for face in range(sides):
            base = len(bverts)
            for j in range(M + 1):
                s = j / M
                p = pt(face, 0.0, s)
                r = math.hypot(p[0], p[2]) * scale
                a = math.atan2(p[2], p[0])
                bverts.append((math.cos(a) * r, p[1] + y_top, math.sin(a) * r))
                bverts.append((math.cos(a) * r, p[1] + y_bot, math.sin(a) * r))
            for j in range(M):
                a = base + j * 2
                b = a + 1
                c = a + 2
                d = c + 1
                bfaces.append((a, c, b))
                bfaces.append((b, c, d))
        add_mesh(band_mat, bverts, bfaces)

    # glazed tile ribs
    if ribs > 0:
        rverts = []
        rfaces = []
        for face in range(sides):
            for k in range(ribs):
                s0 = 0.14 + 0.72 * k / max(1, ribs - 1)
                base = len(rverts)
                steps = 6
                for i in range(steps + 1):
                    t = 0.05 + 0.9 * i / steps
                    for ds in (-0.022, 0.022):
                        p = pt(face, t, s0 + ds)
                        r = math.hypot(p[0], p[2]) * 1.012
                        a = math.atan2(p[2], p[0])
                        rverts.append((math.cos(a) * r, p[1] + 0.055, math.sin(a) * r))
                for i in range(steps):
                    a = base + i * 2
                    b = a + 1
                    c = a + 2
                    d = c + 1
                    rfaces.append((a, c, b))
                    rfaces.append((b, c, d))
        add_mesh(MAT_TILE_LIGHT, rverts, rfaces)

    # corner hip ridges, upturned horns and wind bells
    if ridges:
        for face in range(sides):
            a = rot + face * step
            pts = []
            for i in range(6):
                t = 1.0 - i / 5.0
                r = r_outer + (r_inner - r_outer) * (t ** 0.86)
                y = y0 + h * (t ** curve) + lift * ((1.0 - t) ** 2) + (0.16 if i == 0 else 0.1)
                pts.append((math.cos(a) * r, y, math.sin(a) * r))
            horn = (
                math.cos(a) * (r_outer + 1.25), y0 + lift + 1.05, math.sin(a) * (r_outer + 1.25),
            )
            pts.append(horn)
            for i in range(len(pts) - 1):
                beam(MAT_TILE_LIGHT, pts[i], pts[i + 1], 0.11, 5)
            sphere(MAT_GOLD, 0.2, horn[0], horn[1] + 0.08, horn[2], 1)
            if bells:
                bx, bz = math.cos(a) * (r_outer + 0.55), math.sin(a) * (r_outer + 0.55)
                by = y0 + lift * 0.85
                cyl(MAT_GOLD, 0.12, 0.2, 0.32, 6, bx, by - 0.62, bz)
                sphere(MAT_GOLD, 0.1, bx, by - 0.7, bz, 1)
    return y0 + h


# ---------- rectangular curved roof for gatehouse / lanterns ----------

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


def hip_roof(W: float, D: float, H: float, x0: float, y0: float, z0: float, *, lift: float = 1.0, curve: float = 1.18, tile=MAT_TILE, ribs: bool = True, ridge_mat=MAT_GOLD) -> None:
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
    # fascia
    fv, ff = [], []
    for face in faces_spec:
        base = len(fv)
        for j in range(M + 1):
            s = (j / M) * 2.0 - 1.0
            p = roof_pt(W, D, H, lift, curve, face, 0.0, s)
            fv.append((x0 + p[0] * 1.012, y0 + p[1] + 0.05, z0 + p[2] * 1.012))
            fv.append((x0 + p[0] * 1.012, y0 + p[1] - 0.28, z0 + p[2] * 1.012))
        for j in range(M):
            a = base + j * 2
            b = a + 1
            c = a + 2
            d = c + 1
            ff.append((a, c, b))
            ff.append((b, c, d))
    add_mesh(MAT_TILE_DARK, fv, ff)
    if ribs:
        for face in faces_spec:
            count = 9 if face in ("front", "back") else 5
            for k in range(count):
                s0 = -0.9 + 1.8 * k / max(1, count - 1)
                if abs(s0) < 0.05:
                    continue
                rv, rf = [], []
                for i in range(6):
                    t = 0.06 + 0.88 * i / 5.0
                    for ds in (-0.035, 0.035):
                        p = roof_pt(W, D, H, lift, curve, face, t, s0 + ds)
                        rv.append((x0 + p[0], y0 + p[1] + 0.055, z0 + p[2]))
                for i in range(5):
                    a = i * 2
                    b = a + 1
                    c = a + 2
                    d = c + 1
                    rf.append((a, c, b))
                    rf.append((b, c, d))
                add_mesh(MAT_TILE_LIGHT, rv, rf)
    rl = max(0.1, W / 2.0 - D / 2.0)
    beam(ridge_mat, (x0 - rl, y0 + H + 0.12, z0), (x0 + rl, y0 + H + 0.12, z0), 0.22, 6)
    for sx in (-1, 1):
        for zf in (-1, 1):
            pts = []
            for i in range(4):
                t = 1.0 - i / 3.0
                p = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", t, sx)
                pts.append((x0 + p[0], y0 + p[1] + 0.1, z0 + p[2]))
            c = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", 0.0, sx)
            pts.append((x0 + c[0] + sx * 0.55, y0 + c[1] + 0.55, z0 + c[2] + zf * 0.45))
            for i in range(len(pts) - 1):
                beam(MAT_TILE_LIGHT, pts[i], pts[i + 1], 0.1, 5)
            sphere(MAT_GOLD, 0.15, pts[-1][0], pts[-1][1] + 0.06, pts[-1][2], 1)


# ---------- architectural details ----------

def oct_railing(r: float, y: float, h: float = 0.82) -> None:
    step = math.pi * 2.0 / 8
    for k in range(8):
        a0 = PI8 + k * step
        a1 = a0 + step
        x0, z0 = math.cos(a0) * r, math.sin(a0) * r
        x1, z1 = math.cos(a1) * r, math.sin(a1) * r
        for ry in (y + h * 0.52, y + h):
            beam(MAT_RED, (x0, ry, z0), (x1, ry, z1), 0.065, 5)
        for t in (0.0, 0.5):
            px = x0 + (x1 - x0) * t
            pz = z0 + (z1 - z0) * t
            box(MAT_RED, 0.22, h + 0.08, 0.22, px, y, pz)
            if t == 0.0:
                sphere(MAT_GOLD, 0.11, px, y + h + 0.16, pz, 1)
        for i in range(1, 6):
            t = i / 6.0
            px = x0 + (x1 - x0) * t
            pz = z0 + (z1 - z0) * t
            beam(MAT_RED, (px, y + 0.12, pz), (px, y + h - 0.06, pz), 0.045, 4)


def face_panel(angle: float, radial: float, y_bottom: float, w: float, h: float, lit: bool = False, door: bool = False) -> None:
    yaw = math.pi / 2.0 - angle
    n = (math.cos(angle), math.sin(angle))
    tangent = (-math.sin(angle), math.cos(angle))
    cx, cz = face_xy(angle, radial + 0.08)
    if door:
        boxc(MAT_RED, w + 0.4, h + 0.35, 0.28, cx, y_bottom + h / 2.0, cz, yaw)
        boxc(MAT_WOOD, w, h, 0.2, cx, y_bottom + h / 2.0, cz + n[1] * 0.0, yaw)
        boxc(MAT_GOLD, w * 0.14, h * 0.86, 0.24, cx + tangent[0] * 0.08, y_bottom + h * 0.5, cz + tangent[1] * 0.08, yaw)
        for row in range(4):
            for col in (-1, 0, 1):
                px = cx + tangent[0] * (col * w * 0.26) + n[0] * 0.13
                pz = cz + tangent[1] * (col * w * 0.26) + n[1] * 0.13
                sphere(MAT_GOLD, 0.075, px, y_bottom + 0.6 + row * (h - 1.1) / 3.0, pz, 1)
        return
    glass = MAT_GLASS_WARM if lit else MAT_GLASS_DARK
    boxc(MAT_RED_DARK, w + 0.28, h + 0.28, 0.22, cx, y_bottom + h / 2.0, cz, yaw)
    boxc(glass, w, h, 0.16, cx + n[0] * 0.05, y_bottom + h / 2.0, cz + n[1] * 0.05, yaw)
    for i in range(1, 4):
        ox = -w / 2.0 + (w * i) / 4.0
        px, pz = cx + tangent[0] * ox + n[0] * 0.13, cz + tangent[1] * ox + n[1] * 0.13
        boxc(MAT_LATTICE, 0.075, h - 0.14, 0.12, px, y_bottom + h / 2.0, pz, yaw)
    for i in range(1, 3):
        px, pz = cx + n[0] * 0.13, cz + n[1] * 0.13
        boxc(MAT_LATTICE, w - 0.12, 0.075, 0.12, px, y_bottom + (h * i) / 3.0, pz, yaw)
    boxc(MAT_GOLD, w + 0.2, 0.1, 0.18, cx, y_bottom + h + 0.18, cz, yaw)


def lantern(x: float, y: float, z: float, r: float = 0.36) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.12, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.12, 8, x, y - r * 1.15, z)
    cyl(MAT_RED_DARK, 0.035, 0.035, 0.45, 4, x, y + r * 1.05, z)
    cyl(MAT_LANTERN, 0.06, 0.02, 0.38, 4, x, y - r * 1.55, z)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.35) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD_WARM, MAT_LEAF)


def banner(x: float, y_top: float, z: float, direction: float) -> None:
    bv, bf = [], []
    for i in range(5):
        u = i / 4.0
        bx = x + direction * (0.2 + u * 3.8)
        wave = math.sin(u * math.pi * 1.6) * 0.3
        top = y_top - u * 0.22
        bot = y_top - 2.9 - u * 0.15
        bv.append((bx, top, z + wave))
        bv.append((bx, bot, z + wave))
    for i in range(4):
        a = i * 2
        b = a + 1
        c = a + 2
        d = c + 1
        bf.append((a, c, b) if direction > 0 else (a, b, c))
        bf.append((b, c, d) if direction > 0 else (b, d, c))
    add_mesh(MAT_FLAG, bv, bf, smooth=True)
    sphere(MAT_GOLD, 0.2, x + direction * 1.0, y_top - 1.2, z + 0.08, 1, 1.2, 1.2, 0.4)


def local_pt(ox: float, oz: float, yaw: float, lx: float, lz: float) -> tuple[float, float]:
    c, s = math.cos(yaw), math.sin(yaw)
    return (ox + lx * c + lz * s, oz - lx * s + lz * c)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- octagonal plaza & two-tier stone base ----------
    prism(MAT_PLAZA, 26.2, 25.8, 0.0, 0.35, sides=8)
    flat_ring(MAT_STONE_TRIM, 23.2, 24.0, 0.365, 48)
    flat_ring(MAT_STONE_TRIM, 14.6, 15.4, 0.365, 48)
    flat_ring(MAT_STONE_LIGHT, 20.0, 20.25, 0.365, 48)
    prism(MAT_STONE, 16.7, 16.35, 0.35, 1.2, sides=8)
    prism(MAT_STONE_TRIM, 16.55, 16.45, 1.39, 0.16, sides=8)
    prism(MAT_STONE_LIGHT, 13.5, 13.15, 1.55, 1.0, sides=8)
    prism(MAT_STONE_TRIM, 13.32, 13.22, 2.41, 0.14, sides=8)
    # relief panels around both tiers
    for k in range(8):
        a = PI8 + k * math.pi * 2.0 / 8.0
        yaw = math.pi / 2.0 - a
        for radial, y_b, w, h, mat in (
            (15.25, 0.5, 6.2, 0.95, MAT_STONE_DARK),
            (12.25, 1.7, 4.6, 0.72, MAT_STONE_DARK),
        ):
            cx, cz = face_xy(a, radial)
            boxc(mat, w, h, 0.14, cx, y_b + h / 2.0, cz, yaw)
            boxc(MAT_STONE_LIGHT, w - 0.7, h - 0.34, 0.08, cx + math.cos(a) * 0.08, y_b + h / 2.0, cz + math.sin(a) * 0.08, yaw)
            sphere(MAT_STONE_TRIM, 0.28, cx + math.cos(a) * 0.16, y_b + h / 2.0, cz + math.sin(a) * 0.16, 1, 0.2, 1.0, 1.0)
    # front stairs (z = 12.8 .. 17.05)
    steps = 5
    rise = (2.55 - 0.35) / steps
    for i in range(steps):
        top = 2.55 - rise * i
        box(MAT_STONE, 7.0, top - 0.35, 0.87, 0.0, 0.35, 12.8 + 0.85 * (i + 0.5))
    for sx in (-1, 1):
        x_out = sx * 3.85
        v = [
            (x_out - 0.35, 0.35, 12.8), (x_out + 0.35, 0.35, 12.8), (x_out + 0.35, 2.95, 12.8), (x_out - 0.35, 2.95, 12.8),
            (x_out - 0.35, 0.35, 17.05), (x_out + 0.35, 0.35, 17.05), (x_out + 0.35, 0.7, 17.05), (x_out - 0.35, 0.7, 17.05),
        ]
        add_mesh(MAT_STONE_TRIM, v, [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (3, 2, 6, 7), (0, 3, 7, 4), (1, 5, 6, 2)])
        box(MAT_STONE_LIGHT, 0.44, 0.5, 0.44, x_out, 2.9, 12.8)
        sphere(MAT_GOLD, 0.12, x_out, 3.55, 12.8, 1)

    # ---------- ground storey with octagonal veranda ----------
    base_y = 2.55
    ground_h = 5.8
    prism(MAT_BRICK, 6.72, 6.62, base_y, 1.05, sides=8)
    prism(MAT_WALL, 6.58, 6.32, base_y + 1.05, ground_h - 1.05, sides=8)
    prism(MAT_RED, 6.86, 6.76, base_y, 0.34, sides=8)
    prism(MAT_RED, 6.62, 6.5, base_y + ground_h - 0.52, 0.5, sides=8)
    # plinth ring & veranda floor
    prism(MAT_STONE_LIGHT, 10.1, 10.0, 2.55, 0.24, sides=8)
    # doors and lattice panels on the ground-core faces
    core_apothem = 6.35 * math.cos(PI8)
    cardinals = [0.0, math.pi / 2.0, math.pi, math.pi * 1.5]
    for idx, a in enumerate(cardinals):
        face_panel(a, core_apothem, base_y + 0.55, 2.3 if idx == 1 else 1.9, 3.4 if idx == 1 else 2.6, lit=(idx == 0), door=(idx == 1))
    for k in range(4):
        a = PI8 + k * math.pi / 2.0
        face_panel(a, core_apothem, base_y + 1.25, 1.35, 2.0, lit=(k == 1))
    # entrance plaque, gold frame and couplet boards
    boxc(MAT_GOLD, 4.0, 1.35, 0.3, 0.0, base_y + 4.85, 6.62)
    boxc(MAT_PLAQUE, 3.35, 0.92, 0.36, 0.0, base_y + 4.85, 6.66)
    for gx in (-0.95, 0.0, 0.95):
        boxc(MAT_GOLD, 0.52, 0.6, 0.12, gx, base_y + 4.86, 6.86)
    for sx in (-1, 1):
        boxc(MAT_PLAQUE, 0.5, 2.55, 0.18, sx * 2.15, base_y + 2.1, 6.66)
        for k in range(4):
            boxc(MAT_GOLD, 0.28, 0.34, 0.24, sx * 2.15, base_y + 1.35 + k * 0.5, 6.68)
    # veranda columns (16 around), red beams and hanging lanterns
    for k in range(16):
        a = (k / 16.0) * math.pi * 2.0 + PI8 * 0.5
        x, z = math.cos(a) * 9.15, math.sin(a) * 9.15
        cyl(MAT_STONE_DARK, 0.36, 0.42, 0.3, 10, x, base_y, z)
        cyl(MAT_RED, 0.24, 0.31, ground_h - 0.3, 10, x, base_y + 0.3, z)
        cyl(MAT_GOLD, 0.34, 0.3, 0.16, 10, x, base_y + ground_h - 0.16, z)
    prism(MAT_RED_DARK, 9.5, 9.35, base_y + ground_h - 0.75, 0.52, sides=8)
    for k in range(8):
        a = PI8 + k * math.pi / 4.0
        lantern(math.cos(a) * 8.65, base_y + ground_h - 1.25, math.sin(a) * 8.65, 0.38)
    # bracket blocks under the ground eave
    for k in range(24):
        a = (k / 24.0) * math.pi * 2.0
        x, z = math.cos(a) * 9.55, math.sin(a) * 9.55
        boxc(MAT_TILE_DARK if k % 2 == 0 else MAT_GOLD, 0.5, 0.22, 0.42, x, base_y + ground_h - 0.2, z, math.pi / 2.0 - a)
    ground_eave_y = base_y + ground_h - 0.3
    oct_roof(12.5, 6.9, 1.35, ground_eave_y, lift=1.72, curve=1.15, ribs=5, bells=True)

    # ---------- six upper storeys ----------
    storeys = [(6.0, 5.3), (5.4, 4.8), (4.9, 4.3), (4.4, 3.9), (3.9, 3.5), (3.45, 3.1)]
    y = ground_eave_y + 1.35
    for i, (r, h) in enumerate(storeys):
        prism(MAT_WALL, r * 0.97, r * 0.93, y, h, sides=8)
        prism(MAT_BRICK_LIGHT, r * 0.995, r * 0.985, y, 0.42, sides=8)
        prism(MAT_WALL_WARM, r * 0.955, r * 0.935, y + 0.42, 0.22, sides=8)
        prism(MAT_RED, r * 0.975, r * 0.955, y + h - 0.42, 0.42, sides=8)
        # corner red posts
        for k in range(8):
            a = PI8 + k * math.pi / 4.0
            x, z = math.cos(a) * r * 0.975, math.sin(a) * r * 0.975
            box(MAT_RED, 0.34, h, 0.34, x, y, z, math.pi / 2.0 - a)
            boxc(MAT_GOLD, 0.42, 0.12, 0.42, x, y + h - 0.06, z, math.pi / 2.0 - a)
        face_apothem = r * 0.93 * math.cos(PI8)
        for idx, a in enumerate(cardinals):
            if i == 0 and idx == 1:
                face_panel(a, face_apothem, y + 0.35, 1.65, 2.35, door=True)
            else:
                face_panel(a, face_apothem, y + h * 0.34, 1.15, 1.45, lit=((i * 3 + idx) % 4 == 0))
        for k in range(4):
            a = PI8 + k * math.pi / 2.0
            face_panel(a, face_apothem, y + h * 0.4, 0.82, 1.05, lit=((i + k) % 5 == 0))
        # red bracket beams under the eave
        prism(MAT_RED_DARK, r + 0.62, r + 0.42, y + h - 0.38, 0.44, sides=8)
        for k in range(16):
            a = (k / 16.0) * math.pi * 2.0
            bx, bz = math.cos(a) * (r + 0.75), math.sin(a) * (r + 0.75)
            boxc(MAT_TILE_DARK if k % 2 else MAT_GOLD, 0.44, 0.2, 0.4, bx, y + h + 0.0, bz, math.pi / 2.0 - a)
        # balcony slab and red octagonal railing
        prism(MAT_STONE_LIGHT, r + 1.15, r + 1.08, y + h - 0.62, 0.28, sides=8)
        prism(MAT_RED_DARK, r + 1.12, r + 1.1, y + h - 0.34, 0.12, sides=8)
        oct_railing(r + 1.0, y + h - 0.3, 0.84)
        roof_y = y + h + 0.15
        roof_h = 0.98
        oct_roof(r + 3.55, r * 0.86, roof_h, roof_y, lift=1.55, curve=1.15, ribs=5, bells=True)
        y = roof_y + roof_h

    # ---------- crown roof and gilded finial ----------
    crown_h = 2.3
    oct_roof(5.4, 0.4, crown_h, y, lift=1.5, curve=1.12, ribs=6, bells=True)
    fy = y + crown_h
    cyl(MAT_GOLD, 0.68, 0.98, 0.55, 10, 0.0, fy + 0.05, 0.0)
    for k in range(8):
        a = PI8 + k * math.pi / 4.0
        sphere(MAT_GOLD, 0.35, math.cos(a) * 1.05, fy + 0.42, math.sin(a) * 1.05, 1, 0.8, 0.8, 0.8)
    cyl(MAT_GOLD, 0.17, 0.35, 4.3, 8, 0.0, fy + 0.6, 0.0)
    for k in range(7):
        rr = 0.62 - k * 0.045
        cyl(MAT_GOLD, rr, rr, 0.16, 10, 0.0, fy + 1.15 + k * 0.58, 0.0)
    sphere(MAT_GOLD, 0.76, 0.0, fy + 5.65, 0.0, 2, 1.0, 1.05, 1.0)
    sphere(MAT_GOLD, 0.48, 0.0, fy + 6.5, 0.0, 2)
    cyl(MAT_GOLD, 0.03, 0.16, 2.5, 6, 0.0, fy + 6.9, 0.0)
    sphere(MAT_GOLD, 0.12, 0.0, fy + 9.45, 0.0, 1)
    # eight anchoring chains from the finial to the crown eaves
    for k in range(8):
        a = PI8 + k * math.pi / 4.0
        beam(MAT_GOLD, (0.0, fy + 4.5, 0.0), (math.cos(a) * 4.85, y + 1.15, math.sin(a) * 4.85), 0.035, 4)

    # ---------- forecourt: gatehouse, incense burner, lanterns, planters, benches, flags, trees ----------
    gate_z = 21.0
    box(MAT_RED, 13.0, 4.6, 2.0, 0.0, 0.35, gate_z)
    box(MAT_STONE_DARK, 13.3, 0.5, 2.3, 0.0, 0.35, gate_z)
    box(MAT_RED_DARK, 13.2, 0.42, 2.2, 0.0, 4.5, gate_z)
    for zf in (1, -1):
        for idx, dx in enumerate((-3.6, 0.0, 3.6)):
            w = 2.2 if idx == 1 else 1.9
            boxc(MAT_RED_DARK, w + 0.35, 3.25, 0.24, dx, 2.1, gate_z + zf * 1.03)
            boxc(MAT_WOOD, w, 2.95, 0.2, dx, 2.05, gate_z + zf * 1.08)
            # Recessed door leaf seam + framed rails + brass ring knockers
            boxc(MAT_RED_DARK, 0.08, 2.88, 0.23, dx, 2.05, gate_z + zf * 1.11)
            for rail_y in (0.72, 1.98, 3.38):
                boxc(MAT_RED_DARK, w + 0.04, 0.10, 0.23, dx, rail_y, gate_z + zf * 1.10)
            for kn_s in (-1, 1):
                cyl(MAT_GOLD, 0.10, 0.10, 0.06, 8, dx + kn_s * 0.26, 1.56, gate_z + zf * 1.20)
            for row in range(3):
                for col in (-1, 1):
                    sphere(MAT_GOLD, 0.065, dx + col * w * 0.28, 1.25 + row * 0.72, gate_z + zf * 1.19, 1)
        boxc(MAT_GOLD, 4.8, 1.35, 0.24, 0.0, 3.75, gate_z + zf * 1.12)
        boxc(MAT_PLAQUE, 4.1, 0.95, 0.28, 0.0, 3.75, gate_z + zf * 1.15)
    hip_roof(15.8, 4.9, 2.35, 0.0, 4.95, gate_z, lift=1.05, curve=1.2, ribs=True)
    box(MAT_STONE, 6.2, 0.26, 3.0, 0.0, 0.35, gate_z + 2.6)
    box(MAT_STONE_TRIM, 6.6, 0.18, 3.4, 0.0, 0.35, gate_z + 2.65)

    # bronze incense burner at z=13
    box(MAT_STONE_DARK, 4.2, 0.5, 4.2, 0.0, 0.35, 13.0)
    box(MAT_STONE_TRIM, 3.4, 0.22, 3.4, 0.0, 0.85, 13.0)
    for lx, lz in ((-1.2, -1.0), (1.2, -1.0), (0.0, 1.4)):
        cyl(MAT_BRONZE, 0.22, 0.3, 1.3, 8, lx, 1.0, 13.0 + lz)
    cyl(MAT_BRONZE, 1.35, 1.05, 1.75, 12, 0.0, 2.1, 13.0)
    cyl(MAT_BRONZE, 1.5, 1.32, 0.22, 12, 0.0, 3.85, 13.0)
    for sx in (-1.42, 1.42):
        cyl(MAT_BRONZE, 0.11, 0.13, 0.9, 6, sx, 3.95, 13.0)
        sphere(MAT_BRONZE, 0.17, sx, 4.9, 13.0, 1)
    for k in range(3):
        a = k * math.pi * 2.0 / 3.0
        beam(MAT_BRONZE, (math.cos(a) * 1.25, 3.95, 13.0 + math.sin(a) * 1.25), (math.cos(a) * 1.42, 4.45, 13.0 + math.sin(a) * 1.42), 0.07, 5)
    sphere(MAT_LAMP, 0.2, 0.0, 4.15, 13.0, 1)

    # stone lanterns: two flanking the gate path and eight around the plaza at r=19.5
    stone_lantern_pos = [(-8.0, 17.0), (8.0, 17.0)]
    for k in range(8):
        a = (k / 8.0) * math.pi * 2.0 + PI8
        stone_lantern_pos.append((math.cos(a) * 19.5, math.sin(a) * 19.5))
    for lx, lz in stone_lantern_pos:
        box(MAT_STONE_DARK, 0.96, 0.5, 0.96, lx, 0.35, lz)
        cyl(MAT_STONE_TRIM, 0.25, 0.32, 1.3, 8, lx, 0.85, lz)
        box(MAT_STONE_LIGHT, 0.86, 0.62, 0.86, lx, 2.15, lz)
        for fx in (-1, 1):
            box(MAT_GLASS_WARM, 0.05, 0.42, 0.34, lx + fx * 0.45, 2.26, lz)
            box(MAT_GLASS_WARM, 0.34, 0.42, 0.05, lx, 2.26, lz + fx * 0.45)
        sphere(MAT_LAMP, 0.15, lx, 2.46, lz, 1)
        hip_roof(1.65, 1.65, 0.62, lx, 2.82, lz, lift=0.22, curve=1.2, ribs=False)
        sphere(MAT_GOLD, 0.11, lx, 3.5, lz, 1)

    # six planters with flowers (collider positions)
    for px, pz in ((-21.5, 0.0), (21.5, 0.0), (-15.2, -15.2), (15.2, -15.2), (-15.2, 15.2), (15.2, 15.2)):
        yaw = math.atan2(pz, px) + math.pi / 2.0
        box(MAT_STONE_TRIM, 3.4, 0.62, 1.7, px, 0.35, pz, yaw)
        box(MAT_BRICK_LIGHT, 3.55, 0.14, 1.85, px, 0.35, pz, yaw)
        soil_x, soil_z = local_pt(px, pz, yaw, 0.0, 0.0)
        box(MAT_STONE_DARK, 3.0, 0.45, 1.3, soil_x, 0.95, soil_z, yaw)
        for k in (-1, 0, 1):
            bx, bz = local_pt(px, pz, yaw, k * 0.95, 0.02)
            sphere(MAT_LEAF[(k + 1) % 3], 0.44, bx, 1.56, bz, 2, 1.08, 0.72, 1.05)
            for j in range(3):
                fx, fz = local_pt(px, pz, yaw, k * 0.95 + (j - 1) * 0.22, 0.32 * math.sin(j * 1.7 + k))
                sphere(MAT_LANTERN if (k + j) % 2 else MAT_GOLD, 0.092, fx, 1.84 + (j % 2) * 0.05, fz, 2)

    # five benches with wooden slats
    for bx, bz, ry in ((-22.0, 7.0, math.pi / 2.0), (22.0, 7.0, math.pi / 2.0), (0.0, -24.0, 0.0), (-22.0, -7.0, -math.pi / 2.0), (22.0, -7.0, -math.pi / 2.0)):
        for dz in (-0.2, 0.0, 0.2):
            sx, sz = local_pt(bx, bz, ry, 0.0, dz)
            box(MAT_WOOD_WARM, 3.0, 0.1, 0.17, sx, 0.62, sz, ry)
        for dy in (0.82, 1.02):
            sx, sz = local_pt(bx, bz, ry, 0.0, -0.42)
            box(MAT_WOOD_WARM, 3.0, 0.16, 0.12, sx, dy, sz, ry)
        for lx in (-1.25, 1.25):
            sx, sz = local_pt(bx, bz, ry, lx, 0.0)
            box(MAT_INK, 0.16, 0.55, 0.75, sx, 0.35, sz, ry)
            bx2, bz2 = local_pt(bx, bz, ry, lx, -0.42)
            box(MAT_INK, 0.14, 0.72, 0.1, bx2, 0.55, bz2, ry)

    # flagpoles at the front corners (waving flags overlaid in landmarkSignage.ts)
    for sx in (-1, 1):
        px, pz = sx * 22.5, 22.0
        cyl(MAT_STONE_DARK, 0.22, 0.28, 0.3, 8, px, 0.35, pz)
        cyl(MAT_INK, 0.09, 0.15, 9.2, 8, px, 0.65, pz)
        sphere(MAT_GOLD, 0.22, px, 9.95, pz, 2)

    # six courtyard trees matching the tree colliders
    for tx, tz, sc in ((-17.0, 10.0, 0.9), (17.0, 10.0, 0.9), (-20.0, -12.0, 0.8), (20.0, -12.0, 0.8), (-9.0, -22.0, 0.78), (9.0, -22.0, 0.78)):
        tree(tx, tz, sc, 0.35)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "wall_white": 6.0,
        "tile_grey": 4.0,
        "brick_grey": 4.8,
        "plaza_stone": 6.5,
        "red_post": 4.5,
    }
    pbr_textures.wire_pbr_maps(
        MAT_WALL,
        pbr_textures.make_plaster_maps(128, base_rgb=(234, 226, 210), tag="sjt_white", streak=0.06, grain=0.055),
    )
    pbr_textures.wire_pbr_maps(
        MAT_TILE,
        pbr_textures.make_glazed_tile_maps(128, base_rgb=(74, 88, 86), tag="sjt_tile", include_norm=True),
        normal_strength=1.0,
    )
    pbr_textures.wire_pbr_maps(
        MAT_BRICK,
        pbr_textures.make_brick_maps(
            128, base_rgb=(138, 140, 142), mortar_rgb=(184, 180, 172),
            tag="sjt_brick", rows_n=12, cols_n=6, include_norm=False,
        ),
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(218, 210, 194), tag="sjt_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    pbr_textures.wire_pbr_maps(
        MAT_RED,
        pbr_textures.make_wood_grain_maps(128, base_rgb=(140, 44, 34), tag="sjt_red"),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"sjt_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"sjt_{name}", me)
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
        "asset": "lm_shengjinta",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
        "top_y": round(y + crown_h + 9.45, 2),
    }
    print("SHENGJINTA_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
