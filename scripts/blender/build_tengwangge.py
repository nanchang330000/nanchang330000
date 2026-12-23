"""Build 滕王阁 (Tengwang Pavilion) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_tengwangge.py

Coordinates follow the game convention (metres, +y up, +z front) and are converted to
Blender's Z-up frame before bmesh creation. Dimensions match the procedural model and
content/landmark_colliders.json: two-level terrace 78 x 56 m, 9.5 m podium, 57.5 m total.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_tengwangge.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b))


MATERIALS: dict[str, bpy.types.Material] = {}


def material(
    name: str,
    color: int,
    *,
    roughness: float = 0.78,
    metallic: float = 0.0,
    emission: int | None = None,
    emission_strength: float = 1.0,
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


MAT_STONE = material("stone_warm", 0xCFC7B5, roughness=0.9)
MAT_STONE_LIGHT = material("stone_light", 0xE4DCCB, roughness=0.88)
MAT_STONE_TRIM = material("stone_trim", 0xB7AE9B, roughness=0.9)
MAT_STONE_DARK = material("stone_dark", 0xA69E8D, roughness=0.92)
MAT_WALL = material("wall_red", 0x9B3528, roughness=0.72)
MAT_COLUMN = material("column_red", 0x7E1E15, roughness=0.48)
MAT_LATTICE = material("lattice_dark", 0x4A1D16, roughness=0.7)
MAT_WOOD_RED = material("wood_red", 0x7A2C20, roughness=0.65)
MAT_BALCONY = material("balcony_cream", 0xE9E1CF, roughness=0.8)
MAT_WHITE = material("balustrade_white", 0xEFE8DA, roughness=0.84)
MAT_ROOF = material("roof_green", 0x2A6B52, roughness=0.38)
MAT_ROOF_LIGHT = material("roof_green_light", 0x4C8F73, roughness=0.34)
MAT_ROOF_DARK = material("roof_green_dark", 0x1B4335, roughness=0.46)
MAT_RIDGE = material("roof_ridge_gold", 0xE8B84A, roughness=0.34, metallic=0.35)
MAT_FRIEZE = material("frieze_teal", 0x2F6F7D, roughness=0.6)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.32, metallic=0.45)
MAT_BRONZE = material("bronze", 0x8A6A3A, roughness=0.45, metallic=0.55)
MAT_PLAQUE = material("plaque_blue", 0x1F2C40, roughness=0.5)
MAT_GLASS_DARK = material("window_dark", 0x34231E, roughness=0.35)
MAT_GLASS_WARM = material("window_warm", 0xF0C878, roughness=0.45, emission=0xE0A94A, emission_strength=0.9)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_LAMP_GLOW = material("lamp_glow", 0xFFDF9E, roughness=0.4, emission=0xFFC66B, emission_strength=1.2)
MAT_FLAG = material("flag_red", 0xC8402E, roughness=0.72)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.25)
MAT_CAIHUA_BLUE = material("caihua_blue", 0x275C74, roughness=0.55)
MAT_MARBLE = material("marble_white", 0xDCD3C0, roughness=0.66)
MAT_PAVE = material("pave_gray", 0xAFA694, roughness=0.88)
MAT_PAVE_DARK = material("pave_dark", 0x8F8778, roughness=0.9)
MAT_TREE = material("tree_green", 0x3F6B3A, roughness=0.85)
MAT_TREE_LIGHT = material("tree_green_light", 0x557D48, roughness=0.85)

BMS: dict[str, bmesh.types.BMesh] = {}


def bm_for(mat: bpy.types.Material) -> bmesh.types.BMesh:
    if mat.name not in BMS:
        BMS[mat.name] = bmesh.new()
    return BMS[mat.name]


def to_bl(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def xf_yaw(pt: tuple[float, float, float], x0: float, y0: float, z0: float, yaw: float) -> tuple[float, float, float]:
    x, y, z = pt
    if yaw:
        c, s = math.cos(yaw), math.sin(yaw)
        x, z = x * c + z * s, -x * s + z * c
    return (x + x0, y + y0, z + z0)


def box(
    mat: bpy.types.Material, w: float, h: float, d: float,
    x: float, y_bottom: float, z: float, yaw: float = 0.0,
) -> None:
    bm = bm_for(mat)
    m = (
        Matrix.Translation(to_bl(x, y_bottom + h / 2.0, z))
        @ Matrix.Rotation(yaw, 4, "Z")
        @ Matrix.Diagonal((w, d, h, 1.0))
    )
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def boxc(
    mat: bpy.types.Material, w: float, h: float, d: float,
    x: float, y_center: float, z: float, yaw: float = 0.0,
) -> None:
    box(mat, w, h, d, x, y_center - h / 2.0, z, yaw)


def cyl(
    mat: bpy.types.Material, rt: float, rb: float, h: float, seg: int,
    x: float, y_bottom: float, z: float, smooth: bool = True,
) -> None:
    bm = bm_for(mat)
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=rb, radius2=rt, depth=h,
        matrix=Matrix.Translation(to_bl(x, y_bottom + h / 2.0, z)),
    )
    if smooth:
        for v in res["verts"]:
            for f in v.link_faces:
                if len(f.verts) == 4:
                    f.smooth = True


def sphere(
    mat: bpy.types.Material, r: float, x: float, y: float, z: float,
    subdiv: int = 1, sx: float = 1.0, sy: float = 1.0, sz: float = 1.0,
) -> None:
    bm = bm_for(mat)
    m = (
        Matrix.Translation(to_bl(x, y, z))
        @ Matrix.Diagonal((sx, sz, sy, 1.0))
    )
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.smooth = True


def beam(mat: bpy.types.Material, a: tuple[float, float, float], b: tuple[float, float, float], radius: float, seg: int = 6) -> None:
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


def add_mesh(mat: bpy.types.Material, verts: list[tuple[float, float, float]], faces: list[tuple[int, ...]], smooth: bool = False) -> None:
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


def add_local_mesh(mat: bpy.types.Material, local_verts, local_faces, x0: float, y0: float, z0: float, yaw: float, smooth: bool = False) -> None:
    verts = [xf_yaw(v, x0, y0, z0, yaw) for v in local_verts]
    add_mesh(mat, verts, local_faces, smooth)


# ---------- curved roofs ----------

def roof_pt(W: float, D: float, H: float, lift: float, curve: float, face: str, t: float, s: float) -> tuple[float, float, float]:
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
    W: float, D: float, H: float, x0: float, y0: float, z0: float,
    *,
    lift: float = 1.8,
    curve: float = 1.18,
    yaw: float = 0.0,
    ridges: bool = True,
    hip_ridges: bool = True,
    ornaments: bool = True,
    finials: bool = True,
    rib_front: int = 13,
    rib_side: int = 8,
    ornament_scale: float = 1.0,
    roof_mat: bpy.types.Material = MAT_ROOF,
    light_mat: bpy.types.Material = MAT_ROOF_LIGHT,
    dark_mat: bpy.types.Material = MAT_ROOF_DARK,
    ridge_mat: bpy.types.Material = MAT_RIDGE,
    metal_mat: bpy.types.Material = MAT_GOLD,
) -> float:
    swapped = D > W
    if swapped:
        W, D = D, W
        yaw += math.pi / 2.0
    N, M = 9, 10
    faces_spec = ("front", "back", "left", "right")
    # smooth glazed roof sheets
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for face in faces_spec:
        base = len(verts)
        for i in range(N + 1):
            t = i / N
            for j in range(M + 1):
                s = (j / M) * 2.0 - 1.0
                verts.append(roof_pt(W, D, H, lift, curve, face, t, s))
        for i in range(N):
            for j in range(M):
                a = base + i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b))
                faces.append((b, c, d))
    add_local_mesh(roof_mat, verts, faces, x0, y0, z0, yaw, smooth=True)

    # eave fascia band with curved corners
    fverts: list[tuple[float, float, float]] = []
    ffaces: list[tuple[int, ...]] = []
    for face in faces_spec:
        base = len(fverts)
        for i, (y_off, scale_out) in enumerate(((0.05, 1.0), (-0.35, 1.015))):
            for j in range(M + 1):
                s = (j / M) * 2.0 - 1.0
                p = roof_pt(W, D, H, lift, curve, face, 0.0, s)
                px, py, pz = p
                fverts.append((px * scale_out, py + y_off, pz * scale_out))
        for j in range(M):
            a = base + j
            b = a + 1
            c = base + (M + 1) + j
            d = c + 1
            ffaces.append((a, c, b))
            ffaces.append((b, c, d))
    add_local_mesh(dark_mat, fverts, ffaces, x0, y0, z0, yaw, smooth=False)

    # raised glazed tile rows following the roof curve
    for face in faces_spec:
        count = rib_front if face in ("front", "back") else rib_side
        if count <= 0:
            continue
        for k in range(count):
            s0 = -0.94 + (1.88 * k) / max(1, count - 1)
            if abs(s0) < 0.04 or abs(s0) > 0.97:
                continue
            w_half = 0.055 if face in ("front", "back") else 0.075
            rverts: list[tuple[float, float, float]] = []
            rfaces: list[tuple[int, ...]] = []
            steps = 7
            for i in range(steps + 1):
                t = 0.04 + (0.93 * i) / steps
                for ds in (-w_half, w_half):
                    p = roof_pt(W, D, H, lift, curve, face, t, s0 + ds)
                    px, py, pz = p
                    if face == "front":
                        pz -= 0.06
                    elif face == "back":
                        pz += 0.06
                    elif face == "left":
                        px -= 0.06
                    else:
                        px += 0.06
                    rverts.append((px, py + 0.07, pz))
            for i in range(steps):
                a = i * 2
                b = a + 1
                c = a + 2
                d = c + 1
                rfaces.append((a, c, b))
                rfaces.append((b, c, d))
            add_local_mesh(light_mat, rverts, rfaces, x0, y0, z0, yaw, smooth=False)

    # main ridge
    rl = max(0.0, W / 2.0 - D / 2.0)
    if ridges:
        if rl > 0.3:
            p0 = xf_yaw((-rl, H + 0.16, 0.0), x0, y0, z0, yaw)
            p1 = xf_yaw((rl, H + 0.16, 0.0), x0, y0, z0, yaw)
            beam(ridge_mat, p0, p1, 0.3, 8)
            if finials:
                for sx in (-1, 1):
                    pt = xf_yaw((sx * rl, H + 0.4, 0.0), x0, y0, z0, yaw)
                    sphere(metal_mat, 0.34, pt[0], pt[1], pt[2], 2)
        else:
            top = xf_yaw((0.0, H + 0.2, 0.0), x0, y0, z0, yaw)
            sphere(metal_mat, 0.34, top[0], top[1], top[2], 2)

    if hip_ridges:
        for sx in (-1, 1):
            for zf in (-1, 1):
                pts = []
                for i in range(6):
                    t = 1.0 - i / 5.0
                    p = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", t, sx)
                    if i == 0:
                        p = (p[0], p[1] + 0.16, p[2])
                    pts.append(xf_yaw((p[0], p[1] + 0.12, p[2]), x0, y0, z0, yaw))
                # upturned eave horn extending outward and upward
                corner_local = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", 0.0, sx)
                horn_local = (corner_local[0] + sx * 1.5, corner_local[1] + 1.4, corner_local[2] + zf * 1.1)
                pts.append(xf_yaw(horn_local, x0, y0, z0, yaw))
                for i in range(len(pts) - 1):
                    beam(light_mat, pts[i], pts[i + 1], 0.17, 6)
                tip = pts[-1]
                sphere(metal_mat, 0.24, tip[0], tip[1] + 0.1, tip[2], 1)
                # ridge beasts stepping down the hip near the eave
                if ornaments and ornament_scale >= 0.8:
                    for step in range(3):
                        bt = 0.10 + step * 0.075
                        bp = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", bt, sx)
                        bpw = xf_yaw((bp[0] * 0.985, bp[1] + 0.38, bp[2] * 1.005), x0, y0, z0, yaw)
                        sphere(dark_mat, 0.16, bpw[0], bpw[1], bpw[2], 1, 1.0, 0.9, 1.0)
                # wind bell beneath the upturned corner
                if ornaments:
                    bell = xf_yaw((corner_local[0] + sx * 0.55, corner_local[1] - 0.1, corner_local[2] + zf * 0.4), x0, y0, z0, yaw)
                    cyl(metal_mat, 0.16, 0.28, 0.42, 6, bell[0], bell[1] - 0.8, bell[2])
                    sphere(metal_mat, 0.13, bell[0], bell[1] - 0.92, bell[2], 1)
    return H


def chiwen(x: float, y: float, z: float, direction: float, scale: float) -> None:
    pts = [
        (x, y + 0.15, z),
        (x + direction * 0.38 * scale, y + 0.7 * scale, z),
        (x + direction * 0.18 * scale, y + 1.42 * scale, z),
        (x - direction * 0.42 * scale, y + 2.05 * scale, z),
        (x - direction * 0.95 * scale, y + 1.75 * scale, z),
    ]
    for i in range(len(pts) - 1):
        beam(MAT_ROOF_DARK, pts[i], pts[i + 1], 0.26 * scale, 6)
    sphere(MAT_ROOF_DARK, 0.42 * scale, x + direction * 0.32 * scale, y + 0.92 * scale, z, 2, 1.0, 1.15, 0.9)
    sphere(MAT_GOLD, 0.12 * scale, x + direction * 0.52 * scale, y + 1.0 * scale, z + 0.3 * scale, 1)
    sphere(MAT_GOLD, 0.12 * scale, x + direction * 0.52 * scale, y + 1.0 * scale, z - 0.3 * scale, 1)
    boxc(MAT_GOLD, 0.9 * scale, 0.24 * scale, 0.62, x, y + 0.1, z)


def gable_porch_roof(w: float, d: float, h: float, x0: float, y0: float, z0: float) -> None:
    curve, lift = 1.22, 0.9
    nu, nv = 10, 8
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for side in (-1, 1):
        base = len(verts)
        for i in range(nu + 1):
            t = i / nu
            for j in range(nv + 1):
                v = (j / nv) * 2.0 - 1.0
                x = side * (w / 2.0) * (1.0 - t)
                y = h * (t ** curve) + lift * ((1.0 - t) ** 2) * (abs(v) ** 3)
                z = (d / 2.0) * v
                verts.append((x0 + x, y0 + y, z0 + z))
        for i in range(nu):
            for j in range(nv):
                a = base + i * (nv + 1) + j
                b = a + 1
                c = a + nv + 1
                dd = c + 1
                faces.append((a, c, b) if side > 0 else (a, b, c))
                faces.append((b, c, dd) if side > 0 else (b, dd, c))
    add_mesh(MAT_ROOF, verts, faces, smooth=True)
    # tile ribs along both slopes
    for side in (-1, 1):
        for k in range(11):
            v0 = -0.9 + 1.8 * k / 10.0
            rverts = []
            for i in range(7):
                t = 0.05 + 0.9 * i / 6.0
                x = side * (w / 2.0) * (1.0 - t)
                y = h * (t ** curve) + lift * ((1.0 - t) ** 2) * (abs(v0) ** 3)
                z = (d / 2.0) * v0
                dx = 0.055
                rverts.append((x0 + x + side * 0.05, y0 + y + 0.06, z0 + z - dx))
                rverts.append((x0 + x + side * 0.05, y0 + y + 0.06, z0 + z + dx))
            rfaces = []
            for i in range(6):
                a = i * 2
                b = a + 1
                c = a + 2
                dd = c + 1
                rfaces.append((a, c, b) if side > 0 else (a, b, c))
                rfaces.append((b, c, dd) if side > 0 else (b, dd, c))
            add_mesh(MAT_ROOF_LIGHT, rverts, rfaces)
    # ridge and gable ornaments
    beam(MAT_RIDGE, (x0, y0 + h + 0.12, z0 - d / 2.0), (x0, y0 + h + 0.12, z0 + d / 2.0), 0.22, 6)
    for zf in (-1, 1):
        beam(MAT_ROOF_LIGHT, (x0, y0 + h + 0.1, z0 + zf * d / 2.0), (x0, y0 + h + 0.95, z0 + zf * (d / 2.0 + 0.55)), 0.14, 5)
        sphere(MAT_GOLD, 0.2, x0, y0 + h + 1.02, z0 + zf * (d / 2.0 + 0.58), 1)


def balustrade_rect(w: float, d: float, y: float, h: float = 0.98, x0: float = 0.0, z0: float = 0.0, skip_front: bool = False) -> None:
    # top and mid rails
    edges = [
        (x0 - w / 2, z0 - d / 2, x0 + w / 2, z0 - d / 2, True),
        (x0 - w / 2, z0 + d / 2, x0 + w / 2, z0 + d / 2, not skip_front),
        (x0 - w / 2, z0 - d / 2, x0 - w / 2, z0 + d / 2, True),
        (x0 + w / 2, z0 - d / 2, x0 + w / 2, z0 + d / 2, True),
    ]
    for x_a, z_a, x_b, z_b, keep in edges:
        if not keep:
            continue
        length = math.hypot(x_b - x_a, z_b - z_a)
        horizontal = abs(z_b - z_a) < 1e-4
        cx, cz = (x_a + x_b) / 2, (z_a + z_b) / 2
        for ry, thick, deep in ((h - 0.1, 0.16, 0.26), (0.24, 0.14, 0.2)):
            if horizontal:
                boxc(MAT_WHITE, length, thick, deep, cx, y + ry, cz)
            else:
                boxc(MAT_WHITE, deep, thick, length, cx, y + ry, cz)
        posts = max(2, int(round(length / 2.5)) + 1)
        for i in range(posts):
            t = i / (posts - 1)
            px = x_a + (x_b - x_a) * t
            pz = z_a + (z_b - z_a) * t
            box(MAT_WHITE, 0.28, h, 0.28, px, y, pz)
            box(MAT_STONE_LIGHT, 0.38, 0.14, 0.38, px, y + h, pz)
            sphere(MAT_GOLD, 0.1, px, y + h + 0.24, pz, 1)
        slats = max(3, int(round(length / 0.72)))
        for i in range(1, slats):
            t = i / slats
            px = x_a + (x_b - x_a) * t
            pz = z_a + (z_b - z_a) * t
            if horizontal:
                box(MAT_WHITE, 0.13, h - 0.22, 0.16, px, y + 0.28, pz)
                box(MAT_WHITE, 0.1, 0.1, 0.2, px, y + 0.72, pz)
            else:
                box(MAT_WHITE, 0.16, h - 0.22, 0.13, px, y + 0.28, pz)
                box(MAT_WHITE, 0.2, 0.1, 0.1, px, y + 0.72, pz)


def stairs_with_cheeks(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float, cheek_w: float = 0.55) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        top = top_y - rise * i
        z = z_edge + run * (i + 0.5)
        box(MAT_STONE, width, top - base_y, run + 0.02, 0.0, base_y, z)
    z_end = z_edge + run * steps
    for sx in (-1, 1):
        x_out = sx * (width / 2.0 + cheek_w / 2.0)
        # sloped cheek wall
        v = [
            (x_out - sx * cheek_w / 2, base_y, z_edge), (x_out + sx * cheek_w / 2, base_y, z_edge),
            (x_out + sx * cheek_w / 2, top_y + 0.35, z_edge), (x_out - sx * cheek_w / 2, top_y + 0.35, z_edge),
            (x_out - sx * cheek_w / 2, base_y, z_end), (x_out + sx * cheek_w / 2, base_y, z_end),
            (x_out + sx * cheek_w / 2, base_y + 0.35, z_end), (x_out - sx * cheek_w / 2, base_y + 0.35, z_end),
        ]
        f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (3, 2, 6, 7), (0, 3, 7, 4), (1, 5, 6, 2)]
        add_mesh(MAT_STONE_TRIM, v, f)
        for t in (0.0, 0.5, 1.0):
            py = top_y + 0.35 + (base_y + 0.35 - (top_y + 0.35)) * t
            pz = z_edge + (z_end - z_edge) * t
            box(MAT_WHITE, 0.34, 0.75, 0.34, x_out, py - 0.1, pz)
            box(MAT_STONE_LIGHT, 0.44, 0.13, 0.44, x_out, py + 0.65, pz)
            sphere(MAT_GOLD, 0.11, x_out, py + 0.9, pz, 1)


def column(x: float, y: float, z: float, h: float, r: float = 0.42) -> None:
    cyl(MAT_STONE_DARK, r * 1.55, r * 1.7, 0.34, 10, x, y, z)
    cyl(MAT_STONE_LIGHT, r * 1.45, r * 1.5, 0.16, 10, x, y + 0.34, z)
    cyl(MAT_COLUMN, r * 0.86, r, h - 0.5, 10, x, y + 0.5, z)
    cyl(MAT_GOLD, r * 1.08, r * 1.02, 0.18, 10, x, y + h - 0.16, z)


def bracket_row(x0: float, z0: float, length: float, y: float, count: int, along_x: bool = True, outward: float = 1.0) -> None:
    for i in range(count + 1):
        t = i / max(1, count)
        if along_x:
            bx, bz = x0 - length / 2.0 + length * t, z0
        else:
            bx, bz = x0, z0 - length / 2.0 + length * t
        # two stepped dougong tiers with painted arms and gold caps
        if along_x:
            box(MAT_BALCONY, 0.5, 0.24, 0.48, bx, y, bz)
            box(MAT_FRIEZE, 1.0, 0.2, 0.36, bx, y + 0.24, bz + outward * 0.22)
            box(MAT_GOLD, 0.32, 0.22, 0.34, bx, y + 0.44, bz + outward * 0.4)
            box(MAT_FRIEZE, 0.28, 0.2, 0.82, bx, y + 0.66, bz + outward * 0.08)
        else:
            box(MAT_BALCONY, 0.48, 0.24, 0.5, bx, y, bz)
            box(MAT_FRIEZE, 0.36, 0.2, 1.0, bx + outward * 0.22, y + 0.24, bz)
            box(MAT_GOLD, 0.34, 0.22, 0.32, bx + outward * 0.4, y + 0.44, bz)
            box(MAT_FRIEZE, 0.82, 0.2, 0.28, bx + outward * 0.08, y + 0.66, bz)


def tier(
    base_y: float, body_w: float, body_d: float, body_h: float,
    roof_w: float, roof_d: float, roof_h: float, cols: int, index: int,
) -> float:
    y = base_y
    h = body_h
    # recessed red body core plus outer wall shell
    box(MAT_WALL, body_w - 2.8, h + 2.4, body_d - 2.8, 0.0, y - 2.4, 0.0)
    # corner piers
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(MAT_WALL, 2.0, h, 2.0, sx * (body_w / 2.0 - 1.15), y, sz * (body_d / 2.0 - 1.15))
    # front & back facades: columns, lacquer architrave, lattice bays
    cxs = [-body_w / 2.0 + 0.9 + (i * (body_w - 1.8)) / (cols - 1) for i in range(cols)]
    for zf in (1, -1):
        z_col = zf * (body_d / 2.0 - 0.55)
        z_screen = zf * (body_d / 2.0 - 1.25)
        for cx in cxs:
            column(cx, y, z_col, h, 0.42)
        # painted architrave
        box(MAT_COLUMN, body_w - 0.8, 0.48, 0.55, 0.0, y + h - 0.92, zf * (body_d / 2.0 - 0.58))
        box(MAT_FRIEZE, body_w - 1.4, 0.34, 0.2, 0.0, y + h - 0.56, zf * (body_d / 2.0 - 0.36))
        for k in range(int((body_w - 3.0) / 2.6)):
            bx = -body_w / 2.0 + 1.6 + k * 2.6
            box(MAT_GOLD, 0.55, 0.16, 0.24, bx, y + h - 0.48, zf * (body_d / 2.0 - 0.34))
        # lattice screens between columns
        screen_bottom = y + 1.05
        screen_h = h - 2.0
        for bay in range(cols - 1):
            x_a, x_b = cxs[bay], cxs[bay + 1]
            bay_w = x_b - x_a - 0.95
            cx_bay = (x_a + x_b) / 2.0
            if bay_w < 0.5:
                continue
            lit = (bay + index) % 4 == 1
            glass = MAT_GLASS_WARM if lit else MAT_GLASS_DARK
            box(glass, bay_w, screen_h, 0.12, cx_bay, screen_bottom, z_screen)
            box(MAT_WOOD_RED, bay_w + 0.2, 0.2, 0.22, cx_bay, screen_bottom - 0.02, z_screen + zf * 0.07)
            box(MAT_WOOD_RED, bay_w + 0.2, 0.2, 0.22, cx_bay, screen_bottom + screen_h - 0.08, z_screen + zf * 0.07)
            box(MAT_WOOD_RED, 0.18, screen_h + 0.12, 0.22, x_a + 0.48, screen_bottom - 0.04, z_screen + zf * 0.07)
            box(MAT_WOOD_RED, 0.18, screen_h + 0.12, 0.22, x_b - 0.48, screen_bottom - 0.04, z_screen + zf * 0.07)
            # window lattice
            bars_v = max(2, int(round(bay_w / 0.72)))
            for k in range(1, bars_v):
                bx = x_a + 0.48 + (bay_w * k) / bars_v
                box(MAT_LATTICE, 0.1, screen_h - 0.2, 0.16, bx, screen_bottom + 0.1, z_screen + zf * 0.1)
            for k in range(1, 4):
                by = screen_bottom + (screen_h * k) / 4.0
                box(MAT_LATTICE, bay_w - 0.24, 0.1, 0.16, cx_bay, by, z_screen + zf * 0.1)
            # transom above the screen
            box(MAT_WOOD_RED, bay_w + 0.1, 0.22, 0.24, cx_bay, y + h - 0.42, z_screen + zf * 0.1)
    # side facades: columns, red walls, lattice ribbons
    for sx in (-1, 1):
        x_wall = sx * (body_w / 2.0 - 0.82)
        for sz in (-0.3, 0.3):
            column(sx * (body_w / 2.0 - 0.55), y, sz * body_d, h, 0.38)
        box(MAT_WOOD_RED, 0.24, h * 0.32, body_d - 4.4, x_wall, y + h * 0.4, 0.0)
        box(MAT_GOLD, 0.3, 0.16, body_d - 4.0, x_wall, y + h * 0.4 + h * 0.32, 0.0)
        box(MAT_GOLD, 0.3, 0.16, body_d - 4.0, x_wall, y + h * 0.4 - 0.04, 0.0)
        for k in range(-3, 4):
            box(MAT_LATTICE, 0.28, h * 0.32, 0.14, x_wall, y + h * 0.4, (k * (body_d - 4.4)) / 7.0)
            if (k + index + (sx > 0)) % 3 == 0:
                box(MAT_GLASS_WARM, 0.16, h * 0.24, 0.85, x_wall + sx * 0.04, y + h * 0.44, (k * (body_d - 4.4)) / 7.0 + 0.75)
    # frieze band, bracket sets and balcony
    box(MAT_FRIEZE, body_w + 1.15, 0.62, body_d + 1.15, 0.0, y + h + 0.02, 0.0)
    box(MAT_CAIHUA_BLUE, body_w + 1.3, 0.2, body_d + 1.3, 0.0, y + h + 0.34, 0.0)
    bracket_row(0.0, body_d / 2.0 + 0.62, body_w - 0.8, y + h + 0.16, max(6, int(body_w / 2.25)), True, 1.0)
    bracket_row(0.0, -body_d / 2.0 - 0.62, body_w - 0.8, y + h + 0.16, max(6, int(body_w / 2.25)), True, -1.0)
    bracket_row(body_w / 2.0 + 0.62, 0.0, body_d - 0.8, y + h + 0.16, max(4, int(body_d / 2.4)), False, 1.0)
    bracket_row(-body_w / 2.0 - 0.62, 0.0, body_d - 0.8, y + h + 0.16, max(4, int(body_d / 2.4)), False, -1.0)
    box(MAT_BALCONY, body_w + 3.9, 0.36, body_d + 3.9, 0.0, y + h - 0.3, 0.0)
    balustrade_rect(body_w + 3.6, body_d + 3.6, y + h + 0.06, 0.94)

    # lower skirt eave
    hip_roof(
        body_w + 5.0, body_d + 4.6, 1.15, 0.0, y + max(1.2, h * 0.1), 0.0,
        lift=0.95, curve=1.22, ridges=False, hip_ridges=True, ornaments=True, finials=False,
        rib_front=0, rib_side=0, ornament_scale=0.6,
    )
    # main glazed roof
    roof_y = y + h + 0.78
    hip_roof(
        roof_w, roof_d, roof_h, 0.0, roof_y, 0.0,
        lift=min(2.45, roof_h * 0.52), curve=1.2, ridges=True, hip_ridges=True, ornaments=True, finials=True,
        rib_front=max(9, int(roof_w / 3.4)), rib_side=max(5, int(roof_d / 3.6)),
    )
    # ridge-end dragon-fish ornaments
    rl = max(0.1, (roof_w - roof_d) / 2.0)
    for sx in (-1, 1):
        chiwen(sx * rl, roof_y + roof_h - 0.1, 0.0, sx, 1.0 if index == 0 else 0.86 if index == 1 else 0.74)
    return roof_y + roof_h


def lantern(x: float, y: float, z: float, r: float = 0.42) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.1, 1.0)
    for k in range(3):
        a = k * math.pi / 3.0
        beam(MAT_GOLD, (x - math.cos(a) * r * 0.92, y - math.sin(a) * r * 0.55, z), (x + math.cos(a) * r * 0.92, y + math.sin(a) * r * 0.55, z), 0.035, 4)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.16, 8, x, y + r * 0.92, z)
    cyl(MAT_GOLD, r * 0.46, r * 0.5, 0.14, 8, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.035, 0.035, 0.7, 4, x, y + r * 1.45, z)
    cyl(MAT_LANTERN, 0.07, 0.03, 0.5, 4, x, y - r * 1.65, z)


def plaque(y_bottom: float, z_face: float, w: float, h: float, glyphs: int) -> None:
    for zf in (1, -1):
        z = zf * (z_face + 0.18)
        box(MAT_GOLD, w + 0.64, h + 0.58, 0.26, 0.0, y_bottom, z)
        box(MAT_PLAQUE, w, h, 0.34, 0.0, y_bottom + 0.29, z + zf * 0.02)
        box(MAT_GOLD, w - 0.34, 0.1, 0.04, 0.0, y_bottom + h + 0.08, z + zf * 0.2)
        for i in range(glyphs):
            gx = (i - (glyphs - 1) / 2.0) * (w / (glyphs + 0.35))
            box(MAT_GOLD, w / (glyphs + 2.2), h * 0.52, 0.09, gx, y_bottom + 0.32 + h * 0.18, z + zf * 0.2)
            box(MAT_GOLD, w / (glyphs + 5.5), h * 0.1, 0.1, gx, y_bottom + 0.32 + h * 0.54, z + zf * 0.21)


def plaque_at(
    x0: float, y_bottom: float, z0: float, w: float, h: float, glyphs: int,
    yaw: float = 0.0, sides: tuple[int, ...] = (1, -1),
) -> None:
    """Free-standing blue/gold signboard; (x0,z0) is the frame centre in the panel plane."""
    def place(mat: bpy.types.Material, bw: float, bh: float, bd: float, lx: float, yc: float, lz: float) -> None:
        px, _, pz = xf_yaw((lx, 0.0, lz), x0, 0.0, z0, yaw)
        box(mat, bw, bh, bd, px, yc - bh / 2.0, pz, yaw)

    gh = h * 0.62
    gbase = y_bottom + 0.19 * h
    for side in sides:
        place(MAT_GOLD, w + 0.56, h + 0.46, 0.18, 0.0, y_bottom + h / 2.0, side * 0.11)
        place(MAT_PLAQUE, w, h, 0.22, 0.0, y_bottom + h / 2.0, side * 0.18)
        place(MAT_GOLD, w * 0.86, 0.1, 0.14, 0.0, y_bottom + h + 0.3, side * 0.22)
        gw = w / (glyphs + 0.4)
        for i in range(glyphs):
            gx = (i - (glyphs - 1) / 2.0) * (w / (glyphs + 0.35))
            strokes = (
                (0.0, 0.86, gw * 0.62, gh * 0.12),
                (0.0, 0.52, gw * 0.44, gh * 0.1),
                (0.0, 0.14, gw * 0.72, gh * 0.12),
                (-gw * 0.28, 0.48, gw * 0.13, gh * 0.52),
                (gw * 0.28, 0.44, gw * 0.13, gh * 0.44),
            )
            for sx, sy, sw, sh in strokes:
                place(MAT_GOLD, sw, sh, 0.08, gx + sx, gbase + sy, side * 0.3)


def small_hall(x: float, z: float, w: float, d: float, wall_h: float, roof_h: float) -> float:
    """Single-eave hip-roofed side hall on a low stone base."""
    box(MAT_STONE_TRIM, w + 2.2, 0.5, d + 2.2, x, 0.0, z)
    box(MAT_STONE_LIGHT, w + 1.4, 0.35, d + 1.4, x, 0.5, z)
    base_y = 0.85
    box(MAT_WALL, w - 1.2, wall_h, d - 1.2, x, base_y, z)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(MAT_WALL, 1.1, wall_h, 1.1, x + sx * (w / 2 - 0.5), base_y, z + sz * (d / 2 - 0.5))
    cols = max(3, int(w / 3.0) + 1)
    for zf in (1, -1):
        zc = z + zf * (d / 2 - 0.22)
        zf_face = z + zf * (d / 2 - 0.4)
        for i in range(cols):
            cx = x - w / 2 + 0.5 + i * (w - 1.0) / (cols - 1)
            column(cx, base_y, zc, wall_h, 0.34)
        for i in range(cols - 1):
            xa = x - w / 2 + 0.5 + i * (w - 1.0) / (cols - 1)
            xb = x - w / 2 + 0.5 + (i + 1) * (w - 1.0) / (cols - 1)
            cx = (xa + xb) / 2.0
            bw = xb - xa - 0.82
            win_h = wall_h * 0.48
            win_y = base_y + wall_h * 0.28
            box(MAT_GLASS_WARM if i % 3 == 1 else MAT_GLASS_DARK, bw, win_h, 0.12, cx, win_y, zf_face)
            for k in range(1, 3):
                box(MAT_LATTICE, 0.1, win_h, 0.14, cx - bw / 2 + bw * k / 3, win_y, zf_face + zf * 0.05)
            box(MAT_LATTICE, bw, 0.09, 0.14, cx, win_y + win_h * 0.5, zf_face + zf * 0.05)
            box(MAT_WOOD_RED, bw + 0.24, 0.16, 0.2, cx, win_y - 0.08, zf_face + zf * 0.02)
            box(MAT_WOOD_RED, bw + 0.24, 0.16, 0.2, cx, win_y + win_h - 0.08, zf_face + zf * 0.02)
            box(MAT_WOOD_RED, 0.16, win_h + 0.16, 0.2, cx - bw / 2 - 0.06, win_y - 0.08, zf_face + zf * 0.02)
            box(MAT_WOOD_RED, 0.16, win_h + 0.16, 0.2, cx + bw / 2 + 0.06, win_y - 0.08, zf_face + zf * 0.02)
        box(MAT_COLUMN, w - 0.4, 0.42, 0.46, x, base_y + wall_h - 0.74, z + zf * (d / 2 - 0.26))
        box(MAT_CAIHUA_BLUE, w - 0.8, 0.26, 0.18, x, base_y + wall_h - 0.38, z + zf * (d / 2 - 0.07))
    for sx in (-1, 1):
        for sz in (-0.28, 0.28):
            column(x + sx * (w / 2 - 0.42), base_y, z + sz * d, wall_h, 0.32)
        box(MAT_FRIEZE, 0.24, wall_h * 0.22, d - 1.6, x + sx * (w / 2 - 0.2), base_y + wall_h * 0.62, z)
        box(MAT_CAIHUA_BLUE, 0.2, 0.12, d - 1.4, x + sx * (w / 2 - 0.14), base_y + wall_h * 0.84, z)
    box(MAT_FRIEZE, w + 0.7, 0.5, d + 0.7, x, base_y + wall_h, z)
    box(MAT_CAIHUA_BLUE, w + 0.9, 0.18, d + 0.9, x, base_y + wall_h + 0.3, z)
    bracket_row(x, z + d / 2 + 0.35, w - 0.8, base_y + wall_h + 0.08, max(4, int(w / 1.9)), True, 1.0)
    bracket_row(x, z - d / 2 - 0.35, w - 0.8, base_y + wall_h + 0.08, max(4, int(w / 1.9)), True, -1.0)
    bracket_row(x + w / 2 + 0.35, z, d - 0.8, base_y + wall_h + 0.08, max(3, int(d / 2.0)), False, 1.0)
    bracket_row(x - w / 2 - 0.35, z, d - 0.8, base_y + wall_h + 0.08, max(3, int(d / 2.0)), False, -1.0)
    roof_y = base_y + wall_h + 0.55
    hip_roof(
        w + 3.2, d + 3.2, roof_h, x, roof_y, z,
        lift=min(1.9, roof_h * 0.62), curve=1.2, rib_front=max(5, int(w / 1.8)), rib_side=max(3, int(d / 1.8)),
    )
    return roof_y + roof_h


def lantern_post(x: float, z: float, h: float = 5.4, y0: float = 0.0, r: float = 0.42) -> None:
    cyl(MAT_INK, 0.16, 0.26, 0.36, 8, x, y0, z)
    cyl(MAT_INK, 0.09, 0.14, h, 8, x, y0 + 0.36, z)
    box(MAT_GOLD, 0.9, 0.14, 0.9, x, y0 + h + 0.28, z)
    sphere(MAT_LAMP_GLOW, 0.38, x, y0 + h - 0.1, z, 2)
    lantern(x, y0 + h - 0.95, z, r)


def planter_tree(x: float, z: float, scale: float = 1.0) -> None:
    box(MAT_STONE_TRIM, 2.8, 0.55, 2.8, x, 0.0, z)
    box(MAT_STONE_LIGHT, 2.3, 0.25, 2.3, x, 0.55, z)
    box(MAT_TREE, 2.0, 0.18, 2.0, x, 0.8, z)
    cyl(MAT_WOOD_RED, 0.16 * scale, 0.24 * scale, 3.0 * scale, 7, x, 0.85, z)
    sphere(MAT_TREE, 1.55 * scale, x, 4.1 * scale, z, 2, 1.0, 0.82, 1.0)
    sphere(MAT_TREE_LIGHT, 1.1 * scale, x - 0.8 * scale, 4.9 * scale, z + 0.4 * scale, 2, 1.0, 0.8, 1.0)
    sphere(MAT_TREE_LIGHT, 0.95 * scale, x + 0.9 * scale, 4.7 * scale, z - 0.35 * scale, 2, 1.0, 0.82, 1.0)
    sphere(MAT_TREE, 1.0 * scale, x + 0.1 * scale, 5.4 * scale, z + 0.1 * scale, 2, 1.0, 0.8, 1.0)


def gate_house(z_pos: float) -> None:
    """East gate (山门) with a walk-through central portal and side rooms."""
    box(MAT_STONE_TRIM, 38.0, 0.5, 8.4, 0.0, 0.0, z_pos)
    box(MAT_STONE_LIGHT, 36.6, 0.35, 7.6, 0.0, 0.5, z_pos)
    base_y = 0.85
    wall_h = 5.5
    for sx in (-1, 1):
        cx = sx * 6.8
        box(MAT_WALL, 7.4, wall_h, 4.6, cx, base_y, z_pos)
        for sz in (-1, 1):
            for px in (sx * 3.2, sx * 10.4):
                column(px, base_y, z_pos + sz * 2.15, wall_h, 0.4)
            # windows in side rooms (front/back)
            for wx in (sx * 5.0, sx * 8.6):
                box(MAT_GLASS_WARM if wx * sx > 0 else MAT_GLASS_DARK, 2.4, 2.1, 0.12, wx, base_y + 1.35, z_pos + sz * 2.34)
                for k in range(1, 3):
                    box(MAT_LATTICE, 0.1, 2.1, 0.16, wx - 1.2 + 2.4 * k / 3, base_y + 1.35, z_pos + sz * 2.4)
                box(MAT_LATTICE, 2.4, 0.1, 0.16, wx, base_y + 2.35, z_pos + sz * 2.4)
                box(MAT_WOOD_RED, 2.8, 0.18, 0.22, wx, base_y + 1.25, z_pos + sz * 2.38)
                box(MAT_WOOD_RED, 2.8, 0.18, 0.22, wx, base_y + 3.35, z_pos + sz * 2.38)
        # side facade lattice band
        box(MAT_FRIEZE, 0.24, 0.7, 4.2, sx * 10.45, base_y + 3.9, z_pos)
    # central portal: two red columns each face + high lintel (opening 5.2 m wide, 4.5 m clear)
    for sz in (-1, 1):
        for sx in (-1, 1):
            column(sx * 2.85, base_y, z_pos + sz * 2.2, wall_h + 0.5, 0.46)
        box(MAT_COLUMN, 7.6, 0.52, 0.66, 0.0, base_y + 4.95, z_pos + sz * 2.2)
        box(MAT_CAIHUA_BLUE, 6.8, 0.34, 0.2, 0.0, base_y + 5.05, z_pos + sz * 2.52)
        box(MAT_FRIEZE, 6.8, 0.3, 0.16, 0.0, base_y + 5.45, z_pos + sz * 2.5)
        for gx in (-2.1, -0.7, 0.7, 2.1):
            box(MAT_GOLD, 0.34, 0.22, 0.12, gx, base_y + 5.12, z_pos + sz * 2.64)
    box(MAT_WALL, 6.0, 1.1, 0.5, 0.0, base_y + 5.6, z_pos)
    box(MAT_FRIEZE, 37.2, 0.5, 5.0, 0.0, base_y + wall_h, z_pos)
    box(MAT_CAIHUA_BLUE, 37.6, 0.18, 5.2, 0.0, base_y + wall_h + 0.28, z_pos)
    bracket_row(0.0, z_pos + 3.0, 34.0, base_y + wall_h + 0.06, 16, True, 1.0)
    bracket_row(0.0, z_pos - 3.0, 34.0, base_y + wall_h + 0.06, 16, True, -1.0)
    roof_y = base_y + wall_h + 0.6
    hip_roof(19.2, 9.4, 2.7, 0.0, roof_y, z_pos, lift=1.65, curve=1.2, rib_front=14, rib_side=5, ridge_mat=MAT_RIDGE)
    for sx in (-1, 1):
        chiwen(sx * 4.9, roof_y + 2.6, z_pos, sx, 0.62)
    # plaques: front 雄州雾列, back 地接衡庐
    plaque_at(0.0, base_y + 6.75, z_pos + 2.56, 4.6, 1.25, 4, sides=(1,))
    plaque_at(0.0, base_y + 6.75, z_pos - 2.56, 4.6, 1.25, 4, yaw=math.pi, sides=(1,))
    for sx in (-1, 1):
        for lx in (3.6, 9.2):
            lantern(sx * lx, base_y + 5.55, z_pos + 3.55, 0.36)
            lantern(sx * lx, base_y + 5.55, z_pos - 3.55, 0.36)


def paifang_gate(z_pos: float) -> None:
    """2-column, 7-roof painted Song-style ceremonial archway (二柱七楼)."""
    box(MAT_PAVE_DARK, 34.0, 0.12, 8.0, 0.0, 0.0, z_pos)
    box(MAT_PAVE, 30.0, 0.14, 6.4, 0.0, 0.02, z_pos)
    cols_x = (-9.0, 9.0)
    outer_x = (-15.0, 15.0)
    for cx, ch in ((cols_x[0], 9.6), (cols_x[1], 9.6), (outer_x[0], 7.6), (outer_x[1], 7.6)):
        column(cx, 0.0, z_pos, ch, 0.55 if abs(cx) < 10 else 0.42)
        for sz in (-1, 1):
            box(MAT_STONE_LIGHT, 1.2, 0.85, 0.8, cx, 0.0, z_pos + sz * 0.72)
            sphere(MAT_STONE_TRIM, 0.4, cx, 1.15, z_pos + sz * 0.75, 1, 0.9, 1.0, 0.55)
    # painted lintels: central bay + outer bays
    box(MAT_COLUMN, 20.8, 0.52, 0.9, 0.0, 6.45, z_pos)
    box(MAT_CAIHUA_BLUE, 20.2, 0.46, 0.78, 0.0, 6.98, z_pos)
    box(MAT_FRIEZE, 19.8, 0.4, 0.72, 0.0, 7.45, z_pos)
    box(MAT_COLUMN, 13.4, 0.44, 0.78, 0.0, 5.55, z_pos)
    box(MAT_CAIHUA_BLUE, 13.0, 0.36, 0.68, 0.0, 6.0, z_pos)
    for zf in (-1, 1):
        for gx in (-8.0, -4.8, -1.6, 1.6, 4.8, 8.0):
            box(MAT_GOLD, 0.36, 0.26, 0.12, gx, 7.05, z_pos + zf * 0.4)
            box(MAT_CAIHUA_BLUE, 1.0, 0.16, 0.1, gx, 6.45, z_pos + zf * 0.46)
        for gx in (-12.4, -10.4, 10.4, 12.4):
            box(MAT_GOLD, 0.3, 0.2, 0.1, gx, 6.02, z_pos + zf * 0.36)
        # bracket sets under the central roof
        bracket_row(0.0, z_pos + zf * 0.55, 16.8, 7.85, 8, True, zf * 1.0)
    roof_specs = [
        (0.0, 11.6, 5.2, 2.45, 8.35, 7, 3),
        (-7.2, 4.8, 4.5, 1.75, 7.45, 4, 3),
        (7.2, 4.8, 4.5, 1.75, 7.45, 4, 3),
        (-12.2, 4.6, 4.3, 1.55, 6.55, 4, 2),
        (12.2, 4.6, 4.3, 1.55, 6.55, 4, 2),
        (-16.2, 3.4, 4.1, 1.35, 5.55, 3, 2),
        (16.2, 3.4, 4.1, 1.35, 5.55, 3, 2),
    ]
    for rx, rw, rd, rh, ry, rf, rs in roof_specs:
        hip_roof(
            rw, rd, rh, rx, ry, z_pos,
            lift=min(1.5, rh * 0.6), curve=1.2, rib_front=rf, rib_side=rs,
            ornaments=True, finials=rx == 0.0 or abs(rx) > 13,
        )
    # plaques: east face 滕阁秋风, west face 胜友如云
    plaque_at(0.0, 6.55, z_pos + 0.52, 5.2, 1.35, 4, sides=(1,))
    plaque_at(0.0, 6.55, z_pos - 0.52, 5.2, 1.35, 4, yaw=math.pi, sides=(1,))
    for sx in (-1, 1):
        for lx in (3.4, 6.8):
            lantern(sx * lx, 5.95, z_pos + 1.0, 0.34)
            lantern(sx * lx, 5.95, z_pos - 1.0, 0.34)


def south_gate(cx: float, cz: float, yaw: float = math.pi / 2.0) -> None:
    """Four-column, five-roof white marble archway (南门石牌坊)."""
    def wpt(lx: float, lz: float) -> tuple[float, float]:
        px, _, pz = xf_yaw((lx, 0.0, lz), cx, 0.0, cz, yaw)
        return px, pz

    def member(mat: bpy.types.Material, w: float, h: float, d: float, lx: float, yb: float, lz: float) -> None:
        px, pz = wpt(lx, lz)
        box(mat, w, h, d, px, yb, pz, yaw)

    member(MAT_PAVE, 24.0, 0.12, 8.0, 0.0, 0.0, 0.0)
    cols = ((-7.6, 8.8, 0.46), (-2.6, 10.2, 0.56), (2.6, 10.2, 0.56), (7.6, 8.8, 0.46))
    for lx, ch, cr in cols:
        px, pz = wpt(lx, 0.0)
        cyl(MAT_STONE_TRIM, cr * 1.6, cr * 1.85, 0.6, 10, px, 0.12, pz)
        cyl(MAT_MARBLE, cr * 0.92, cr, ch - 0.6, 12, px, 0.72, pz)
        cyl(MAT_STONE_LIGHT, cr * 1.15, cr * 1.15, 0.35, 12, px, 0.72 + ch - 0.6, pz)
        for sz in (-1, 1):
            dx, dz = wpt(lx, sz * 0.82)
            box(MAT_MARBLE, 1.4, 1.15, 0.62, dx, 0.12, dz, yaw)
    # marble lintels / carved relief bands
    member(MAT_MARBLE, 5.9, 0.6, 0.9, 0.0, 7.45, 0.0)
    member(MAT_STONE_TRIM, 5.2, 0.34, 0.96, 0.0, 7.58, 0.0)
    member(MAT_GOLD, 4.6, 0.14, 0.98, 0.0, 7.8, 0.0)
    for sx in (-1, 1):
        member(MAT_MARBLE, 5.4, 0.55, 0.82, sx * 5.1, 6.55, 0.0)
        member(MAT_STONE_TRIM, 4.8, 0.3, 0.88, sx * 5.1, 6.68, 0.0)
        member(MAT_GOLD, 4.2, 0.12, 0.9, sx * 5.1, 6.88, 0.0)
    member(MAT_MARBLE, 5.6, 0.48, 0.78, 0.0, 6.0, 0.0)
    member(MAT_STONE_TRIM, 5.0, 0.24, 0.84, 0.0, 6.12, 0.0)
    # panels carved on both faces
    for side in (-1, 1):
        for lx in (-6.8, -3.8, 0.0, 3.8, 6.8):
            member(MAT_STONE_LIGHT, 1.1, 0.62, 0.08, lx, 6.0 if abs(lx) > 4 else 7.5, side * 0.48)
    roofs = (
        (0.0, 8.0, 4.4, 2.05, 8.2, 6, 3),
        (-5.2, 4.8, 3.9, 1.55, 7.35, 4, 2),
        (5.2, 4.8, 3.9, 1.55, 7.35, 4, 2),
        (-9.0, 4.0, 3.5, 1.35, 6.55, 3, 2),
        (9.0, 4.0, 3.5, 1.35, 6.55, 3, 2),
    )
    for lx, rw, rd, rh, ry, rf, rs in roofs:
        px, pz = wpt(lx, 0.0)
        hip_roof(
            rw, rd, rh, px, ry, pz, lift=min(1.3, rh * 0.62), curve=1.2, yaw=yaw,
            rib_front=rf, rib_side=rs, ornaments=False, finials=False,
            roof_mat=MAT_MARBLE, light_mat=MAT_STONE_LIGHT, dark_mat=MAT_STONE_TRIM,
            ridge_mat=MAT_STONE_LIGHT, metal_mat=MAT_STONE_LIGHT,
        )
    # plaques: front 美尽东南 (4), back 戟遥临 (3)
    px, pz = wpt(0.0, 0.62)
    plaque_at(px, 6.98, pz, 3.9, 1.05, 4, yaw=yaw, sides=(1,))
    px, pz = wpt(0.0, -0.62)
    plaque_at(px, 6.98, pz, 3.9, 1.05, 3, yaw=yaw + math.pi, sides=(1,))


def bronze_horse(x: float, z: float) -> None:
    """铜奔马 (Galloping Horse Treading on a Flying Swallow) on a stone plinth."""
    box(MAT_STONE_TRIM, 5.2, 0.5, 3.6, x, 0.0, z)
    box(MAT_STONE_LIGHT, 4.0, 0.5, 2.4, x, 0.5, z)
    box(MAT_STONE_DARK, 3.4, 1.5, 1.8, x, 1.0, z)
    box(MAT_MARBLE, 3.8, 0.18, 2.1, x, 2.5, z)
    py = 2.68
    # body, neck, head (facing +x/east)
    sphere(MAT_BRONZE, 1.0, x, py + 1.32, z, 2, 1.35, 0.62, 0.55)
    beam(MAT_BRONZE, (x + 0.85, py + 1.55, z), (x + 1.62, py + 2.15, z), 0.25, 7)
    sphere(MAT_BRONZE, 0.34, x + 1.78, py + 2.24, z, 2, 1.45, 0.82, 0.72)
    sphere(MAT_BRONZE, 0.14, x + 1.55, py + 2.48, z - 0.1, 1)
    sphere(MAT_BRONZE, 0.14, x + 1.55, py + 2.48, z + 0.1, 1)
    # legs: front leg on swallow, others stretched in gallop
    beam(MAT_BRONZE, (x + 0.62, py + 1.05, z), (x + 1.05, py + 0.25, z), 0.13, 6)
    sphere(MAT_GOLD, 0.3, x + 1.12, py + 0.04, z, 1, 1.5, 0.45, 0.9)
    beam(MAT_BRONZE, (x + 0.55, py + 1.05, z), (x + 0.15, py + 0.35, z), 0.13, 6)
    beam(MAT_BRONZE, (x - 0.72, py + 1.05, z), (x - 1.35, py + 0.55, z), 0.13, 6)
    beam(MAT_BRONZE, (x - 0.7, py + 1.05, z), (x - 1.05, py + 0.2, z), 0.13, 6)
    beam(MAT_BRONZE, (x - 0.95, py + 1.45, z), (x - 1.9, py + 1.75, z), 0.11, 6)
    for zz in (-0.26, 0.26):
        sphere(MAT_BRONZE, 0.2, x - 0.2, py + 0.72, z + zz, 1, 1.4, 0.7, 0.7)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- terrace ----------
    box(MAT_STONE_TRIM, 79.0, 0.7, 57.0, 0.0, 0.0, 0.0)
    box(MAT_STONE, 78.0, 3.4, 56.0, 0.0, 0.65, 0.0)
    box(MAT_STONE_TRIM, 78.8, 0.42, 56.8, 0.0, 3.62, 0.0)
    box(MAT_STONE_LIGHT, 66.0, 5.1, 46.0, 0.0, 4.0, 0.0)
    box(MAT_STONE_TRIM, 66.6, 0.42, 46.6, 0.0, 9.1, 0.0)
    # terrace wall relief panels
    for sx in (-1, 1):
        for i in range(-2, 3):
            z = i * 8.4
            box(MAT_STONE_DARK, 0.24, 2.6, 5.4, sx * 33.12, 5.0, z)
            box(MAT_STONE_LIGHT, 0.1, 2.1, 4.8, sx * 33.26, 5.25, z)
            sphere(MAT_STONE_DARK, 0.55, sx * 33.34, 6.3, z, 1, 0.22, 1.0, 1.0)
            for zz in (-1.5, 1.5):
                sphere(MAT_STONE_DARK, 0.34, sx * 33.34, 6.3, z + zz, 1, 0.22, 1.0, 1.0)
    for zf in (1, -1):
        for i in range(-4, 5):
            x = i * 8.2
            box(MAT_STONE_DARK, 5.0, 2.1, 0.22, x, 5.4, zf * 28.1)
            box(MAT_STONE_LIGHT, 4.4, 1.55, 0.1, x, 5.68, zf * 28.22)
    # balustrade around the upper terrace
    balustrade_rect(63.4, 43.4, 9.5, 1.0, skip_front=True)
    # front stairs and central carved ramp
    stairs_with_cheeks(16.0, 8, 0.0, 4.0, 28.0, 0.9)
    # central ceremonial ramp on the second flight
    z0r, z1r = 22.0, 29.15
    y0r, y1r = 9.62, 4.2
    rx = 3.4
    rv = [
        (-rx / 2, y0r, z0r), (rx / 2, y0r, z0r), (rx / 2, y1r, z1r), (-rx / 2, y1r, z1r),
        (-rx / 2, y0r - 0.32, z0r), (rx / 2, y0r - 0.32, z0r), (rx / 2, y1r - 0.32, z1r), (-rx / 2, y1r - 0.32, z1r),
    ]
    add_mesh(MAT_STONE_DARK, rv, [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    # carved cloud medallions along the ramp
    for i in range(5):
        t = (i + 0.5) / 5.0
        zz = z0r + (z1r - z0r) * t
        yy = y0r + (y1r - y0r) * t + 0.1
        sphere(MAT_STONE_LIGHT, 0.62, 0.0, yy, zz, 1, 1.0, 0.16, 1.0)
        sphere(MAT_GOLD, 0.24, 0.0, yy + 0.05, zz, 1, 1.0, 0.22, 1.0)
    stairs_with_cheeks(14.0, 11, 4.0, 9.5, 22.0, 0.65, 0.5)
    # side stairs
    for sx in (-1, 1):
        # temporarily shift a staircase built around x=0 by recreating it in place
        step_rise = 4.0 / 5.0
        for i in range(5):
            top = 4.0 - step_rise * i
            box(MAT_STONE, 6.0, top, 0.85, sx * 25.0, 0.0, 28.0 + 0.85 * (i + 0.5))
        for sside in (-1, 1):
            x_out = sx * 25.0 + sside * 3.3
            v = [
                (x_out - 0.55, 0.0, 28.0), (x_out + 0.55, 0.0, 28.0), (x_out + 0.55, 4.35, 28.0), (x_out - 0.55, 4.35, 28.0),
                (x_out - 0.55, 0.0, 32.25), (x_out + 0.55, 0.0, 32.25), (x_out + 0.55, 0.35, 32.25), (x_out - 0.55, 0.35, 32.25),
            ]
            add_mesh(MAT_STONE_TRIM, v, [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (3, 2, 6, 7), (0, 3, 7, 4), (1, 5, 6, 2)])
            box(MAT_WHITE, 0.36, 0.78, 0.36, x_out, 4.35, 28.0)
            sphere(MAT_GOLD, 0.12, x_out, 5.3, 28.0, 1)

    # ---------- three visible tiers (明三暗七) ----------
    y0 = 9.5
    t1 = tier(y0, 38.0, 22.0, 11.0, 50.0, 32.5, 4.8, 9, 0)
    t2 = tier(t1 - 0.12, 31.0, 18.0, 9.0, 43.0, 27.5, 4.4, 7, 1)
    t3 = tier(t2 - 0.12, 23.0, 13.5, 7.6, 34.0, 21.5, 4.2, 5, 2)

    # gold gourd finial on the top ridge
    base = t3 - 0.25
    cyl(MAT_RIDGE, 0.55, 0.95, 0.75, 10, 0.0, base, 0.0)
    cyl(MAT_GOLD, 0.7, 0.7, 0.16, 10, 0.0, base + 0.75, 0.0)
    sphere(MAT_GOLD, 1.0, 0.0, base + 1.75, 0.0, 2, 1.0, 0.95, 1.0)
    cyl(MAT_GOLD, 0.44, 0.5, 0.22, 10, 0.0, base + 2.62, 0.0)
    sphere(MAT_GOLD, 0.64, 0.0, base + 3.35, 0.0, 2, 1.0, 1.05, 1.0)
    cyl(MAT_GOLD, 0.1, 0.25, 2.3, 6, 0.0, base + 3.85, 0.0)
    sphere(MAT_GOLD, 0.22, 0.0, base + 6.2, 0.0, 2)

    # central gable porch (抱厦) on the first roof
    gy = t1 - 3.55
    gz = 12.8
    gable_porch_roof(9.8, 10.8, 3.3, 0.0, gy, gz)
    # gabled pediment + carved medallion on the front
    pz = gz + 5.42
    tri_outer = [(-5.2, gy, pz), (5.2, gy, pz), (0.0, gy + 3.5, pz)]
    tri_outer_b = [(-5.2, gy, pz + 0.28), (5.2, gy, pz + 0.28), (0.0, gy + 3.5, pz + 0.28)]
    add_mesh(MAT_ROOF_DARK, tri_outer + tri_outer_b, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)])
    tri_inner = [(-4.2, gy + 0.12, pz + 0.3), (4.2, gy + 0.12, pz + 0.3), (0.0, gy + 2.8, pz + 0.3)]
    add_mesh(MAT_BALCONY, tri_inner, [(0, 1, 2)])
    sphere(MAT_GOLD, 0.62, 0.0, gy + 1.35, pz + 0.42, 2, 1.0, 1.0, 0.3)
    for sx in (-1, 1):
        beam(MAT_ROOF_LIGHT, (sx * 4.6, gy + 0.1, pz + 0.2), (sx * 5.9, gy + 0.75, pz + 0.8), 0.16, 5)
        sphere(MAT_GOLD, 0.16, sx * 5.95, gy + 0.82, pz + 0.82, 1)
    box(MAT_GOLD, 10.2, 0.28, 0.4, 0.0, gy - 0.12, pz + 0.2)

    # ---------- side wings, pavilions and corridors ----------
    for sx in (-1, 1):
        wx = sx * 27.0
        box(MAT_WALL, 10.0, 4.6, 26.0, wx, y0, -3.0)
        for zz in (-14.0, -8.0, -2.0, 4.0, 10.0):
            column(wx + sx * 4.75, y0, zz, 4.6, 0.34)
            column(wx - sx * 4.75, y0, zz, 4.6, 0.34) if zz in (-14.0, 10.0) else None
        box(MAT_FRIEZE, 10.5, 0.45, 26.5, wx, y0 + 4.55, -3.0)
        box(MAT_COLUMN, 10.1, 0.42, 26.1, wx, y0 + 4.12, -3.0)
        hip_roof(
            13.8, 29.8, 2.9, wx, y0 + 5.2, -3.0,
            lift=1.65, curve=1.18, ridges=True, hip_ridges=True, ornaments=True, finials=True,
            rib_front=11, rib_side=7,
        )
        # lattice ribbon on the wing wall
        for zz in (-12.0, -6.0, 0.0, 6.0):
            box(MAT_GLASS_WARM if (zz + int(sx)) % 8 == 0 else MAT_GLASS_DARK, 0.16, 1.3, 2.6, wx + sx * 5.02, y0 + 1.4, zz)
            box(MAT_WOOD_RED, 0.22, 1.55, 0.18, wx + sx * 5.05, y0 + 1.28, zz)
            box(MAT_WOOD_RED, 0.22, 0.18, 2.9, wx + sx * 5.05, y0 + 2.95, zz)
            box(MAT_WOOD_RED, 0.22, 0.18, 2.9, wx + sx * 5.05, y0 + 1.2, zz)
        # two-eave corner pavilion at the front of each wing
        pz = 13.0
        box(MAT_STONE_LIGHT, 8.4, 0.48, 8.4, wx, y0, pz)
        for cx in (-2.9, 2.9):
            for cz in (-2.9, 2.9):
                column(wx + cx, y0 + 0.48, pz + cz, 5.0, 0.3)
        box(MAT_WALL, 5.2, 3.5, 5.2, wx, y0 + 0.45, pz)
        for cx in (-1.4, 1.4):
            box(MAT_GLASS_WARM, 1.1, 1.25, 0.14, wx + cx, y0 + 1.45, pz + 2.68)
            box(MAT_LATTICE, 1.25, 0.12, 0.2, wx + cx, y0 + 1.35, pz + 2.74)
            box(MAT_LATTICE, 1.25, 0.12, 0.2, wx + cx, y0 + 2.15, pz + 2.74)
        hip_roof(10.2, 10.2, 2.45, wx, y0 + 4.95, pz, lift=1.35, curve=1.2, ridges=False, rib_front=7, rib_side=7)
        box(MAT_WALL, 4.2, 2.7, 4.2, wx, y0 + 6.65, pz)
        hip_roof(7.8, 7.8, 2.45, wx, y0 + 9.55, pz, lift=1.15, curve=1.2, ridges=False, rib_front=5, rib_side=5)
        cyl(MAT_RIDGE, 0.14, 0.32, 1.55, 8, wx, y0 + 12.0, pz)
        sphere(MAT_GOLD, 0.34, wx, y0 + 13.72, pz, 2)
        # corridor linking wing to main tower
        box(MAT_STONE_LIGHT, 4.5, 0.4, 8.0, sx * 21.2, y0 + 0.1, -3.0)
        for cz in (-5.2, -0.8):
            column(sx * 20.2, y0, cz, 4.4, 0.28)
        hip_roof(7.8, 10.6, 1.85, sx * 21.2, y0 + 5.0, -3.0, lift=0.95, curve=1.18, ridges=True, rib_front=5, rib_side=5)

    # plaque over the central porch (滕王阁)
    plaque_at(0.0, gy - 1.72, pz + 0.18, 3.6, 1.0, 3, sides=(1,))
    box(MAT_COLUMN, 4.3, 0.28, 0.34, 0.0, gy - 1.9, pz + 0.05)

    # ---------- plaques, lanterns, plaza ornaments ----------
    plaque(45.25, 6.3, 7.0, 1.9, 3)
    plaque(33.0, 8.6, 5.6, 1.65, 4)
    plaque(18.15, 10.6, 6.4, 1.85, 4)
    for sx in (-28.0, -20.0, -12.0, 12.0, 20.0, 28.0):
        cyl(MAT_STONE_DARK, 0.34, 0.4, 0.28, 10, sx, 9.5, 22.2)
        cyl(MAT_STONE_LIGHT, 0.24, 0.3, 2.35, 10, sx, 9.78, 22.2)
        box(MAT_GOLD, 0.86, 0.16, 0.86, sx, 12.05, 22.2)
        lantern(sx, 12.65, 22.2, 0.42)
    for sx in (-13.0, -5.0, 5.0, 13.0):
        for zf in (1, -1):
            lantern(sx, 20.3, zf * 13.8, 0.48)
    # stone plinths with bronze urns on the front terrace
    for sx in (-11.0, 11.0):
        box(MAT_STONE_DARK, 2.3, 1.35, 2.3, sx, 0.0, 33.5)
        box(MAT_STONE_LIGHT, 1.65, 1.3, 1.65, sx, 1.35, 33.5)
        box(MAT_STONE_TRIM, 1.9, 0.22, 1.9, sx, 2.65, 33.5)
        cyl(MAT_BRONZE, 0.88, 0.55, 1.05, 12, sx, 2.87, 33.5)
        cyl(MAT_BRONZE, 1.02, 0.82, 0.24, 12, sx, 3.9, 33.5)
        for hx in (-1, 1):
            sphere(MAT_BRONZE, 0.18, sx + hx * 0.94, 3.72, 33.5, 1)
            beam(MAT_BRONZE, (sx + hx * 0.96, 3.78, 33.5), (sx + hx * 1.1, 4.02, 33.5), 0.08, 5)
    # plaza lamp posts
    for lx in (-17.0, 17.0, -34.0, 34.0):
        cyl(MAT_INK, 0.18, 0.28, 0.4, 8, lx, 0.2, 31.5)
        cyl(MAT_INK, 0.11, 0.16, 5.1, 8, lx, 0.6, 31.5)
        sphere(MAT_LAMP_GLOW, 0.52, lx, 6.15, 31.5, 2)
        cyl(MAT_GOLD, 0.2, 0.32, 0.18, 8, lx, 5.9, 31.5)
        cyl(MAT_GOLD, 0.16, 0.24, 0.3, 8, lx, 6.68, 31.5)
    # corner flagpoles with red banners
    for sx in (-1, 1):
        px, pz = sx * 31.2, 20.5
        cyl(MAT_STONE_DARK, 0.24, 0.3, 0.35, 8, px, 9.5, pz)
        cyl(MAT_INK, 0.11, 0.16, 11.2, 8, px, 9.85, pz)
        sphere(MAT_GOLD, 0.24, px, 21.3, pz, 2)
        # waving banner panel built from a small strip of quads
        bv = []
        for i in range(5):
            u = i / 4.0
            bx = px + sx * (0.25 + u * 4.2)
            wave = math.sin(u * math.pi * 1.6) * 0.34
            top = 20.8 - u * 0.25
            bot = 17.7 - u * 0.15
            bv.append((bx, top, pz + wave))
            bv.append((bx, bot, pz + wave))
        bf = []
        for i in range(4):
            a = i * 2
            b = a + 1
            c = a + 2
            dd = c + 1
            bf.append((a, c, b) if sx > 0 else (a, b, c))
            bf.append((b, c, dd) if sx > 0 else (b, dd, c))
        add_mesh(MAT_FLAG, bv, bf, smooth=True)
        sphere(MAT_GOLD, 0.22, px + sx * 1.1, 19.7, pz + 0.1, 1, 1.2, 1.2, 0.4)

    # ---------- scenic complex: plaza, side halls, main gate and paifang ----------
    box(MAT_PAVE, 68.0, 0.12, 62.0, 0.0, 0.0, 61.0)
    box(MAT_PAVE, 34.0, 0.12, 34.0, 47.0, 0.0, 17.0)
    # inlaid axial path and border bands
    box(MAT_PAVE_DARK, 5.2, 0.04, 62.0, 0.0, 0.12, 61.0)
    box(MAT_STONE_LIGHT, 1.1, 0.05, 62.0, 0.0, 0.12, 61.0)
    for zz in (36.0, 44.0, 50.0, 62.0, 70.0, 78.0, 88.0):
        box(MAT_PAVE_DARK, 30.0, 0.04, 1.6, 0.0, 0.12, zz)
    for sx in (-1, 1):
        box(MAT_PAVE_DARK, 1.4, 0.05, 62.0, sx * 33.0, 0.12, 61.0)
        box(MAT_STONE_LIGHT, 0.7, 0.06, 62.0, sx * 32.1, 0.12, 61.0)
    box(MAT_PAVE_DARK, 68.0, 0.05, 1.4, 0.0, 0.12, 30.7)
    box(MAT_PAVE_DARK, 68.0, 0.05, 1.4, 0.0, 0.12, 91.3)
    box(MAT_PAVE_DARK, 1.4, 0.05, 34.0, 30.7, 0.12, 17.0)
    box(MAT_PAVE_DARK, 1.4, 0.05, 34.0, 63.3, 0.12, 17.0)
    box(MAT_PAVE_DARK, 34.0, 0.05, 1.4, 47.0, 0.12, 0.7)
    box(MAT_PAVE_DARK, 34.0, 0.05, 1.4, 47.0, 0.12, 33.3)
    box(MAT_STONE_LIGHT, 3.2, 0.04, 30.0, 47.0, 0.12, 17.0)

    # paired side halls (南北附阁) and covered corridors linking to the main gate
    for sx in (-1, 1):
        small_hall(sx * 26.5, 51.0, 13.0, 7.5, 5.0, 2.4)
        bx = sx * 14.8
        box(MAT_STONE_LIGHT, 10.4, 0.4, 4.6, bx, 0.1, 53.0)
        for cxx in (sx * 10.2, sx * 14.8, sx * 19.4):
            column(cxx, 0.5, 51.1, 4.3, 0.28)
            column(cxx, 0.5, 54.9, 4.3, 0.28)
        box(MAT_FRIEZE, 10.6, 0.46, 4.5, bx, 4.55, 53.0)
        box(MAT_CAIHUA_BLUE, 10.8, 0.16, 4.6, bx, 4.92, 53.0)
        hip_roof(11.8, 5.6, 1.55, bx, 5.15, 53.0, lift=0.95, curve=1.2, rib_front=6, rib_side=3)

    gate_house(56.0)
    paifang_gate(83.0)

    # south gate marble archway + bronze galloping horse on the east side court
    south_gate(60.0, 17.0, math.pi / 2.0)
    bronze_horse(49.0, 17.0)

    # plaza planters, trees and lantern posts
    for sx in (-1, 1):
        for zz in (64.0, 74.0):
            planter_tree(sx * 22.5, zz, 1.0)
        for zz in (64.0, 76.0, 88.0):
            lantern_post(sx * 18.0, zz, 5.0)

    # rear riverfront viewing deck (临江驳岸观景台)
    box(MAT_STONE_TRIM, 56.0, 2.2, 16.0, 0.0, 0.0, -36.0)
    box(MAT_PAVE_DARK, 53.0, 0.12, 13.0, 0.0, 2.2, -36.0)
    balustrade_rect(52.0, 12.6, 2.32, 0.95, x0=0.0, z0=-36.0, skip_front=True)
    for i in range(-3, 4):
        box(MAT_STONE_DARK, 4.2, 1.3, 0.22, i * 7.4, 0.5, -44.1)
        box(MAT_STONE_LIGHT, 3.5, 0.95, 0.12, i * 7.4, 0.68, -44.24)
        sphere(MAT_STONE_DARK, 0.5, i * 7.4, 1.55, -44.25, 1, 1.0, 0.55, 0.18)
    for sx in (-1, 1):
        for zz in (-34.0, -40.0):
            lantern_post(sx * 23.5, zz, 3.4, y0=2.32, r=0.34)

    # ---------- finalize: one mesh per material, export GLB ----------
    total_tris = 0
    total_verts = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        me = bpy.data.meshes.new(f"tw_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        total_verts += len(me.vertices)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"tw_{name}", me)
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
        "asset": "lm_tengwangge",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "verts": total_verts,
        "tris": total_tris,
        "tiers_top_y": round(t3 + 6.2, 2),
    }
    print("TENGWANGGE_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
