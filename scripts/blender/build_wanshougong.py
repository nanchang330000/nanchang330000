"""Build 万寿宫历史文化街区 (Wanshougong historic block) as a compressed GLB.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_wanshougong.py

Game convention: metres, +y up, +z front. 96 x 80 m paved district with a 9 m main
north-south lane, 7 m cross lane, 22 Jiangxi-style shophouses (white/grey brick walls,
curved tile gable roofs, stepped horse-head gables, timber shopfronts, signboards,
flower-box windows and hanging red lanterns), lantern strings and cloth banners,
flower pots, benches, the old stone well, north 铁柱万寿宫 main hall on a raised stone
base with double roofs, side halls, stone lions, bronze censer, south three-bay
paifang archway, stone drums and four outer trees, aligned with landmark_colliders.json.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_wanshougong.glb")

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


MAT_PLAZA = material("plaza_stone", 0xC8C0B0, roughness=0.92)
MAT_LANE = material("lane_paving", 0xD9D2C2, roughness=0.9)
MAT_LINE = material("paving_joint", 0xB7AE9B, roughness=0.9)
MAT_WALL = material("wall_white", 0xEBE5D7, roughness=0.86)
MAT_BRICK = material("brick_grey", 0x9C9A92, roughness=0.88)
MAT_WAINSCOT = material("stone_wainscot", 0x8C8A83, roughness=0.88)
MAT_TILE = material("roof_tile", 0x3F4A4C, roughness=0.58)
MAT_TILE_DARK = material("roof_tile_dark", 0x2B3436, roughness=0.62)
MAT_WOOD = material("wood", 0x6F4A2E, roughness=0.7)
MAT_WOOD_D = material("wood_dark", 0x4A2A20, roughness=0.72)
MAT_WALL_RED = material("hall_wall_red", 0x9C3A2C, roughness=0.68)
MAT_COL_RED = material("column_red", 0x8C1F14, roughness=0.48)
MAT_RED = material("fabric_red", 0xB83A2A, roughness=0.66)
MAT_TEAL = material("frieze_teal", 0x2F6F7D, roughness=0.62)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.35)
MAT_GLOW = material("lamp_glow", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.9)
MAT_LANTERN = material("lantern_red", 0xD63B2A, roughness=0.55, emission=0xB5321E, emission_strength=0.9)
MAT_WINDOW = material("window_dark", 0x2E3A40, roughness=0.3, emission=0x121c22, emission_strength=0.3)
MAT_CREAM = material("sign_cream", 0xF3EAD8, roughness=0.78)
MAT_GRANITE = material("granite", 0xD6CFC0, roughness=0.86)
MAT_GRANITE_D = material("granite_dark", 0xA69E8D, roughness=0.9)
MAT_BRONZE = material("bronze", 0x8A6A3A, roughness=0.45, metallic=0.5)
MAT_BRONZE_D = material("bronze_dark", 0x6F5530, roughness=0.5, metallic=0.45)
MAT_INK = material("ink_iron", 0x4A4F55, roughness=0.55, metallic=0.25)
MAT_LEAF = material("leaf_green", 0x557A4D, roughness=0.85)
MAT_POT = material("terracotta", 0x9C7A52, roughness=0.82)
MAT_NAVY = material("plaque_blue", 0x27364A, roughness=0.5)
MAT_ROOF_GREEN = material("roof_green", 0x235E47, roughness=0.48)
MAT_WELL = material("well_water", 0x3F5A66, roughness=0.25, emission=0x1c2c34, emission_strength=0.25)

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
    if r <= 0.25 and subdiv > 0:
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


def stairs(width: float, steps: int, base_y: float, top_y: float, z_edge: float, run: float, direction: float = 1.0) -> None:
    rise = (top_y - base_y) / steps
    for i in range(steps):
        box(MAT_GRANITE, width, top_y - rise * i - base_y, run + 0.02, 0.0, base_y, z_edge + direction * run * (i + 0.5))


def lantern(x: float, y: float, z: float, r: float = 0.34) -> None:
    sphere(MAT_LANTERN, r, x, y, z, 2, 1.0, 1.08, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.12, 8, x, y + r * 0.95, z)
    cyl(MAT_GOLD, r * 0.45, r * 0.5, 0.1, 8, x, y - r * 1.15, z)
    cyl(MAT_WOOD_D, 0.025, 0.025, 0.45, 4, x, y + r * 1.35, z)
    cyl(MAT_LANTERN, 0.055, 0.02, 0.32, 4, x, y - r * 1.55, z)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.3) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD, [MAT_LEAF])


def hip_roof(W: float, D: float, H: float, x0: float, y0: float, z0: float, *, lift: float = 1.2, curve: float = 1.18, tile=MAT_TILE, fascia=MAT_TILE_DARK, ridge_mat=MAT_GOLD, ridge: bool = False, ribs: bool = True) -> None:
    swapped = D > W
    if swapped:
        W, D = D, W

    def rp(px: float, py: float, pz: float) -> tuple[float, float, float]:
        if swapped:
            return (x0 + pz, y0 + py, z0 + px)
        return (x0 + px, y0 + py, z0 + pz)

    faces_spec = ("front", "back", "left", "right")
    N, M = 8, 9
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
                verts.append(rp(px, y, pz))
        for i in range(N):
            for j in range(M):
                a = base + i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                d = c + 1
                faces.append((a, c, b))
                faces.append((b, c, d))
    add_mesh(tile, verts, faces, smooth=True)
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
            fv.append(rp(px * 1.012, y_e + 0.05, pz * 1.012))
            fv.append(rp(px * 1.012, y_e - 0.3, pz * 1.012))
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
            cnt = max(5, int((W if face in ("front", "back") else D) / 1.3))
            for k in range(cnt):
                s0 = -0.9 + 1.8 * k / max(1, cnt - 1)
                if abs(s0) < 0.05:
                    continue
                rv, rf = [], []
                for i in range(6):
                    t = 0.07 + 0.86 * i / 5.0
                    hw, hd = W / 2.0, D / 2.0
                    rl = max(0.05, hw - hd)
                    xh = hw + (rl - hw) * t
                    for ds in (-0.032, 0.032):
                        s = s0 + ds
                        y = H * (t ** curve) + lift * ((1.0 - t) ** 2) * (abs(s) ** 3)
                        if face == "front":
                            px, pz = s * xh, -hd * (1.0 - t)
                        elif face == "back":
                            px, pz = s * xh, hd * (1.0 - t)
                        elif face == "left":
                            px, pz = -xh, s * hd * (1.0 - t)
                        else:
                            px, pz = xh, s * hd * (1.0 - t)
                        rv.append(rp(px, y + 0.055, pz))
                for i in range(5):
                    a = i * 2
                    b = a + 1
                    c = a + 2
                    d = c + 1
                    rf.append((a, c, b))
                    rf.append((b, c, d))
                add_mesh(tile, rv, rf)
    rl = max(0.1, W / 2.0 - D / 2.0)
    if ridge:
        beam(ridge_mat, rp(-rl, H + 0.14, 0.0), rp(rl, H + 0.14, 0.0), 0.26, 6)
        for sx in (-1, 1):
            p_fin = rp(sx * rl, H + 0.34, 0.0)
            sphere(MAT_GOLD, 0.24, p_fin[0], p_fin[1], p_fin[2], 1)
    for sx in (-1, 1):
        for zf in (-1, 1):
            pts = []
            for i in range(5):
                t = 1.0 - i / 4.0
                hw, hd = W / 2.0, D / 2.0
                rl = max(0.05, hw - hd)
                xh = hw + (rl - hw) * t
                y = H * (t ** curve) + lift * ((1.0 - t) ** 2)
                pz = zf * hd * (1.0 - t)
                pts.append(rp(sx * xh, y + 0.12, pz))
            pts.append(rp(sx * (W / 2 + 0.95), lift + 0.85, zf * (D / 2 + 0.75)))
            for i in range(len(pts) - 1):
                beam(MAT_TILE, pts[i], pts[i + 1], 0.12, 5)
            sphere(MAT_GOLD, 0.18, pts[-1][0], pts[-1][1] + 0.06, pts[-1][2], 0)


def gable_roof(cx: float, cz: float, fw: float, fd: float, h: float, tile=MAT_TILE) -> None:
    along_x = fw >= fd
    L = fw if along_x else fd
    C = fd if along_x else fw
    half_l, half_c = L / 2.0, C / 2.0

    def pt(u: float, y: float, c: float):
        return (cx + u, y, cz + c) if along_x else (cx + c, y, cz + u)

    base_y = 0.0
    curve = 1.12
    for side in (-1, 1):
        verts, faces = [], []
        N, M = 7, 9
        for i in range(N + 1):
            t = i / N
            c = side * half_c * (1.0 - t)
            y = h * (t ** curve)
            for j in range(M + 1):
                u = (j / M) * 2.0 - 1.0
                lift = 0.2 * ((1.0 - t) ** 2) * (abs(u) ** 3)
                verts.append(pt(u * half_l, base_y + y + lift, c))
        for i in range(N):
            for j in range(M):
                a = i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                e = c + 1
                faces.append((a, b, c) if side < 0 else (a, c, b))
                faces.append((b, e, c) if side < 0 else (b, c, e))
        add_mesh(tile, verts, faces, smooth=True)
        # tile ribs
        ribs = max(5, int(L / 1.3))
        for k in range(ribs):
            u0 = -0.9 + 1.8 * k / max(1, ribs - 1)
            rv, rf = [], []
            for i in range(5):
                t = 0.07 + 0.86 * i / 4.0
                c = side * half_c * (1.0 - t)
                y = h * (t ** curve) + 0.2 * ((1.0 - t) ** 2) * (abs(u0) ** 3)
                for du in (-0.035, 0.035):
                    rv.append(pt((u0 + du) * half_l, base_y + y + 0.05, c))
            for i in range(4):
                a = i * 2
                b = a + 1
                c2 = a + 2
                d = c2 + 1
                rf.append((a, b, c2) if side < 0 else (a, c2, b))
                rf.append((b, d, c2) if side < 0 else (b, c2, d))
            add_mesh(tile, rv, rf)
    # ridge beam
    p0 = pt(-half_l, base_y + h + 0.08, 0.0)
    p1 = pt(half_l, base_y + h + 0.08, 0.0)
    beam(MAT_TILE_DARK, p0, p1, 0.16, 6)
    # end wall triangles filling the gable ends
    for end in (-1, 1):
        if along_x:
            x = cx + end * (fw / 2.0)
            for side in (-1, 1):
                v = [(x, 0.0, cz), (x, 0.0, cz + side * fd / 2.0), (x, h, cz)]
                add_mesh(MAT_WALL, v, [(0, 1, 2)] if side > 0 else [(0, 2, 1)])
        else:
            z = cz + end * (fd / 2.0)
            for side in (-1, 1):
                v = [(cx, 0.0, z), (cx + side * fw / 2.0, 0.0, z), (cx, h, z)]
                add_mesh(MAT_WALL, v, [(0, 2, 1)] if side > 0 else [(0, 1, 2)])


def stepped_gables(cx: float, cz: float, fw: float, fd: float, body_top: float, wall_mat, brick: bool) -> None:
    ridge_along_x = fw >= fd
    across = fd if ridge_along_x else fw
    steps = ((across, 1.35, 0.0), (across * 0.72, 1.85, 0.28), (across * 0.44, 2.45, 0.28))
    cap_mat = MAT_TILE_DARK if brick else MAT_TILE
    for end in (-1, 1):
        for sw, sh, inset in steps:
            wy = body_top - 0.5 + inset
            if ridge_along_x:
                x = cx + end * (fw / 2.0 - 0.21)
                box(wall_mat, 0.42, sh + 0.5, sw, x, wy, cz)
                box(cap_mat, 0.62, 0.26, sw + 0.5, x, wy + sh + 0.5, cz)
                box(MAT_TILE_DARK, 0.22, 0.14, sw + 0.6, x, wy + sh + 0.76, cz)
            else:
                z = cz + end * (fd / 2.0 - 0.21)
                box(wall_mat, sw, sh + 0.5, 0.42, cx, wy, z)
                box(cap_mat, sw + 0.5, 0.26, 0.62, cx, wy + sh + 0.5, z)
                box(MAT_TILE_DARK, sw + 0.6, 0.14, 0.22, cx, wy + sh + 0.76, z)


def shop_part(mat, face: str, cx: float, cz: float, fw: float, fd: float, u: float, y: float, w: float, h: float, out: float, thick: float = 0.3) -> None:
    if face == "+x":
        box(mat, thick, h, w, cx + fw / 2.0 + out, y, cz + u)
    elif face == "-x":
        box(mat, thick, h, w, cx - fw / 2.0 - out, y, cz + u)
    elif face == "+z":
        box(mat, w, h, thick, cx + u, y, cz + fd / 2.0 + out)
    else:
        box(mat, w, h, thick, cx + u, y, cz - fd / 2.0 - out)


def shop(cx: float, cz: float, fw: float, fd: float, floors: int, face: str, brick: bool, sign_red: bool) -> None:
    ground_h = 4.0
    floor_h = 3.1
    y0 = 0.3
    body_h = ground_h + (floors - 1) * floor_h + 0.5
    wall_mat = MAT_BRICK if brick else MAT_WALL
    top = y0 + body_h
    # body, wainscot, floor band
    box(wall_mat, fw, body_h, fd, cx, y0, cz)
    box(MAT_WAINSCOT, fw + 0.12, 1.1, fd + 0.12, cx, y0, cz)
    box(MAT_WAINSCOT, fw + 0.14, 0.14, fd + 0.14, cx, y0 + 1.1, cz)
    for f in range(1, floors):
        box(MAT_WAINSCOT, fw + 0.08, 0.18, fd + 0.08, cx, y0 + ground_h + (f - 1) * floor_h - 0.06, cz)
    # curved tile gable roof
    roof_h = min(2.6, min(fw, fd) * 0.34)
    # build roof geometry translated: temporarily use cx/cz via wrapper by adding roof in local coords helper
    build_gable_at(cx, cz, fw + 0.5, fd + 0.5, roof_h, top - 0.15, wall_mat)
    if floors >= 2:
        vx = cx + (2.4 if brick else -2.4)
        box(MAT_BRICK, 0.9, 1.5, 0.9, vx, top + 0.9, cz + 1.4)
        box(MAT_TILE_DARK, 1.2, 0.2, 1.2, vx, top + 2.4, cz + 1.4)
    stepped_gables(cx, cz, fw, fd, top, MAT_WAINSCOT if brick else MAT_WALL, brick)
    # eave overhang on facade
    frontage = fd if face in ("+x", "-x") else fw
    if face == "+x":
        box(MAT_TILE_DARK, 1.4, 0.22, frontage + 0.8, cx + fw / 2 + 0.4, top - 0.05, cz)
    elif face == "-x":
        box(MAT_TILE_DARK, 1.4, 0.22, frontage + 0.8, cx - fw / 2 - 0.4, top - 0.05, cz)
    elif face == "+z":
        box(MAT_TILE_DARK, frontage + 0.8, 0.22, 1.4, cx, top - 0.05, cz + fd / 2 + 0.4)
    else:
        box(MAT_TILE_DARK, frontage + 0.8, 0.22, 1.4, cx, top - 0.05, cz - fd / 2 - 0.4)
    # facade bays
    bays = max(2, int(round(frontage / 4.2)))
    bw = (frontage - 1.2) / bays
    for b in range(bays):
        u = -frontage / 2.0 + 0.6 + bw * (b + 0.5)
        # Recessed timber shopfront with wainscoting, dark glass, lattice muntins and centered mullions
        shop_part(MAT_WOOD_D, face, cx, cz, fw, fd, u, y0 + 0.25, bw - 0.35, 3.0, 0.04, 0.3)
        shop_part(MAT_TEAL if b % 2 else MAT_WOOD, face, cx, cz, fw, fd, u, y0 + 0.28, bw - 0.65, 0.78, 0.10, 0.24)
        shop_part(MAT_GLOW, face, cx, cz, fw, fd, u, y0 + 1.10, bw - 0.85, 1.85, 0.08, 0.18)
        # Vertical + horizontal timber lattice bars across shop window
        for mo in (-bw * 0.24, 0.0, bw * 0.24):
            shop_part(MAT_WOOD_D, face, cx, cz, fw, fd, u + mo, y0 + 1.08, 0.10, 1.92, 0.15, 0.18)
        for my in (1.58, 2.22, 2.86):
            shop_part(MAT_WOOD_D, face, cx, cz, fw, fd, u, y0 + my, bw - 0.72, 0.09, 0.15, 0.18)
        # sign board with glyph blocks
        sign_mat = MAT_RED if sign_red else MAT_TEAL
        shop_part(sign_mat, face, cx, cz, fw, fd, u, ground_h - 0.85, bw - 0.5, 0.75, 0.16, 0.24)
        for k in (-1, 0, 1):
            shop_part(MAT_CREAM, face, cx, cz, fw, fd, u + k * 0.75, ground_h - 0.68, 0.34, 0.38, 0.22, 0.28)
        # upper floor windows with timber flower boxes
        for f in range(1, floors):
            wy = y0 + ground_h + (f - 1) * floor_h + 0.95
            shop_part(MAT_WINDOW, face, cx, cz, fw, fd, u, wy, bw - 1.4, 1.5, 0.06, 0.2)
            # window lattice
            shop_part(MAT_WOOD, face, cx, cz, fw, fd, u, wy, 0.11, 1.5, 0.14, 0.14)
            shop_part(MAT_WOOD, face, cx, cz, fw, fd, u, wy + 0.7, bw - 1.4, 0.1, 0.14, 0.14)
            shop_part(MAT_WOOD, face, cx, cz, fw, fd, u, wy - 0.14, bw - 1.05, 0.16, 0.12, 0.22)
            shop_part(MAT_CREAM, face, cx, cz, fw, fd, u, wy + 0.9, bw - 1.25, 0.18, 0.12, 0.22)
            if (b + f) % 3 == 0:
                shop_part(MAT_GLOW, face, cx, cz, fw, fd, u, wy + 0.2, bw - 1.9, 1.05, 0.18, 0.12)
            shop_part(MAT_WOOD, face, cx, cz, fw, fd, u, wy - 0.34, bw - 1.3, 0.26, 0.24, 0.3)
            shop_part(MAT_LEAF, face, cx, cz, fw, fd, u, wy - 0.1, bw - 1.5, 0.2, 0.28, 0.24)
            for k in range(4):
                uu = u - (bw - 1.8) / 2.0 + k * (bw - 1.8) / 3.0
                shop_part(MAT_RED if (b + f + k) % 2 else MAT_GOLD, face, cx, cz, fw, fd, uu, wy + 0.08, 0.22, 0.14, 0.31, 0.2)
        # hanging red lantern at bay boundary
        lu = u - bw / 2.0
        if face == "+x":
            lx, lz = cx + fw / 2 + 0.55, cz + lu + 0.4
        elif face == "-x":
            lx, lz = cx - fw / 2 - 0.55, cz + lu + 0.4
        elif face == "+z":
            lx, lz = cx + lu, cz + fd / 2 + 0.55
        else:
            lx, lz = cx + lu, cz - fd / 2 - 0.55
        lantern(lx, y0 + ground_h - 0.35, lz, 0.34)


def build_gable_at(cx: float, cz: float, fw: float, fd: float, roof_h: float, base_top: float, wall_mat=MAT_WALL) -> None:
    # local-coordinate roof builder reused from gable_roof but translated to base_top
    along_x = fw >= fd
    L = fw if along_x else fd
    C = fd if along_x else fw
    half_l, half_c = L / 2.0, C / 2.0

    def pt(u: float, y: float, c: float):
        return (cx + u, base_top + y, cz + c) if along_x else (cx + c, base_top + y, cz + u)

    curve = 1.12
    for side in (-1, 1):
        verts, faces = [], []
        N, M = 7, 9
        for i in range(N + 1):
            t = i / N
            c = side * half_c * (1.0 - t)
            y = roof_h * (t ** curve)
            for j in range(M + 1):
                u = (j / M) * 2.0 - 1.0
                lift = 0.2 * ((1.0 - t) ** 2) * (abs(u) ** 3)
                verts.append(pt(u * half_l, y + lift, c))
        for i in range(N):
            for j in range(M):
                a = i * (M + 1) + j
                b = a + 1
                c = a + M + 1
                e = c + 1
                faces.append((a, b, c) if side < 0 else (a, c, b))
                faces.append((b, e, c) if side < 0 else (b, c, e))
        add_mesh(MAT_TILE, verts, faces, smooth=True)
        ribs = max(5, int(L / 1.3))
        for k in range(ribs):
            u0 = -0.9 + 1.8 * k / max(1, ribs - 1)
            rv, rf = [], []
            for i in range(5):
                t = 0.07 + 0.86 * i / 4.0
                c = side * half_c * (1.0 - t)
                y = roof_h * (t ** curve) + 0.2 * ((1.0 - t) ** 2) * (abs(u0) ** 3)
                for du in (-0.035, 0.035):
                    rv.append(pt((u0 + du) * half_l, y + 0.05, c))
            for i in range(4):
                a = i * 2
                b = a + 1
                c2 = a + 2
                d = c2 + 1
                rf.append((a, b, c2) if side < 0 else (a, c2, b))
                rf.append((b, d, c2) if side < 0 else (b, c2, d))
            add_mesh(MAT_TILE, rv, rf)
    beam(MAT_TILE_DARK, pt(-half_l, roof_h + 0.1, 0.0), pt(half_l, roof_h + 0.1, 0.0), 0.16, 6)
    # wall triangles closing the gable ends under the stepped horse-head walls
    bw_, bd_ = fw - 0.5, fd - 0.5
    for end in (-1, 1):
        if along_x:
            x = cx + end * (bw_ / 2.0)
            apex = (x, base_top + roof_h - 0.05, cz)
            p1 = (x, base_top, cz - bd_ / 2.0)
            p2 = (x, base_top, cz + bd_ / 2.0)
            add_mesh(wall_mat, [p1, p2, apex], [(0, 2, 1)] if end > 0 else [(0, 1, 2)])
        else:
            z = cz + end * (bd_ / 2.0)
            apex = (cx, base_top + roof_h - 0.05, z)
            p1 = (cx - bw_ / 2.0, base_top, z)
            p2 = (cx + bw_ / 2.0, base_top, z)
            add_mesh(wall_mat, [p1, p2, apex], [(0, 1, 2)] if end > 0 else [(0, 2, 1)])


def lion(x: float, z: float, base_y: float = 0.3) -> None:
    box(MAT_GRANITE_D, 1.4, 0.8, 1.6, x, base_y, z)
    box(MAT_GRANITE, 1.25, 0.14, 1.45, x, base_y + 0.8, z)
    box(MAT_GRANITE, 0.95, 1.35, 1.1, x, base_y + 0.95, z)
    sphere(MAT_GRANITE, 0.5, x, base_y + 2.72, z + 0.1, 2)
    sphere(MAT_GRANITE, 0.32, x, base_y + 2.6, z + 0.52, 1, 1.1, 0.85, 0.9)
    for sx in (-1, 1):
        sphere(MAT_GRANITE_D, 0.2, x + sx * 0.38, base_y + 2.86, z - 0.08, 1)
        box(MAT_GRANITE, 0.28, 0.7, 0.6, x + sx * 0.34, base_y + 1.0, z + 0.5)
        sphere(MAT_GRANITE_D, 0.07, x + sx * 0.18, base_y + 2.76, z + 0.58, 1)
    box(MAT_GRANITE_D, 0.5, 0.3, 0.34, x, base_y + 2.28, z + 0.68)
    sphere(MAT_GRANITE, 0.22, x, base_y + 1.5, z - 0.7, 1, 1.0, 1.3, 1.0)
    sphere(MAT_GOLD, 0.15, x, base_y + 1.38, z + 0.78, 1)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- paving, main lane & cross lane ----------
    box(MAT_PLAZA, 96.0, 0.3, 80.0, 0.0, 0.0, 0.0)
    box(MAT_LANE, 9.0, 0.09, 74.0, 0.0, 0.3, 1.0)
    box(MAT_LANE, 76.0, 0.09, 7.0, 0.0, 0.3, 6.0)
    for i in range(18):
        box(MAT_LINE, 8.6, 0.04, 0.2, 0.0, 0.39, -34.0 + i * 4.2)
    for i in range(8):
        box(MAT_LINE, 0.18, 0.035, 6.4, -30.0 + i * 8.6, 0.39, 6.0)
    # border edging along lane
    for sx in (-1, 1):
        box(MAT_LINE, 0.3, 0.06, 74.0, sx * 4.65, 0.36, 1.0)

    # ---------- lane shop rows (west faces +x, east faces -x) ----------
    west_widths = [7.6, 6.8, 8.2, 7.0, 6.2]
    east_widths = [6.6, 8.0, 7.2, 7.8, 7.0]
    for side, widths in ((-1, west_widths), (1, east_widths)):
        cursor = -8.5
        for i, w in enumerate(widths):
            cz = cursor + w / 2.0
            cursor += w + 0.25
            floors = 3 if i % 3 == 1 else 2
            shop(side * 9.8, cz, 9.6, w, floors, "+x" if side < 0 else "-x", i in (2, 3), i % 2 == 0)
    # rear rows behind the narrow back lane
    for side in (-1, 1):
        cursor = -8.0
        widths = [9.0, 8.0, 9.6, 8.4]
        for i, w in enumerate(widths):
            cz = cursor + w / 2.0
            cursor += w + 0.3
            shop(side * 27.5, cz, 9.6, w, 3 if i == 1 else 2, "+x" if side < 0 else "-x", i % 2 == 0, i % 2 == 1)
    # south cross-street shops flanking the archway (face +z)
    for side in (-1, 1):
        cursor = 10.5
        widths = [12.4, 13.2]
        for i, w in enumerate(widths):
            cx = side * (cursor + w / 2.0)
            cursor += w + 0.6
            shop(cx, 33.0, w, 8.8, 3 if i == 0 else 2, "+z", i == 1, i % 2 == 0)

    # ---------- lantern strings, cloth banners, flower pots along main lane ----------
    for sz in (-4.0, 3.0, 10.0, 17.0, 24.0):
        box(MAT_WOOD_D, 9.2, 0.05, 0.05, 0.0, 5.75, sz)
        for lx in (-3.2, -1.6, 0.0, 1.6, 3.2):
            lantern(lx, 5.35, sz, 0.26)
    for i in range(8):
        sx = 1 if i % 2 else -1
        bz = -5.5 + i * 4.2
        box(MAT_WOOD_D, 1.1, 0.07, 0.07, sx * 4.35, 6.15, bz)
        box(MAT_TEAL if i % 3 == 0 else MAT_RED, 0.08, 2.3, 0.72, sx * 4.45, 3.9, bz + 0.36)
        box(MAT_GOLD, 0.12, 0.5, 0.42, sx * 4.48, 5.45, bz + 0.36)
        sphere(MAT_GOLD, 0.28, sx * 4.45, 6.15, bz, 1)
    for pz in (-6.0, 1.0, 8.0, 15.0, 22.0):
        for sx in (-1, 1):
            cyl(MAT_POT, 0.42, 0.34, 0.62, 10, sx * 4.2, 0.3, pz)
            cyl(MAT_POT, 0.47, 0.44, 0.10, 10, sx * 4.2, 0.84, pz)
            # Layered multi-lobe shrub instead of smooth plastic half-sphere
            sphere(MAT_LEAF, 0.34, sx * 4.2, 0.96, pz, 1, 1.18, 0.72, 1.15)
            for ox, oz, sc in ((-0.20, 0.14, 0.24), (0.20, -0.14, 0.22), (0.04, 0.18, 0.21), (-0.12, -0.18, 0.22)):
                sphere(MAT_LEAF, sc, sx * 4.2 + ox, 1.06, pz + oz, 1, 1.02, 0.78, 1.02)
            sphere(MAT_GOLD if pz % 2 else MAT_RED, 0.08, sx * 4.2 + 0.16, 1.24, pz + 0.10, 1)
            sphere(MAT_RED if pz % 2 else MAT_CREAM, 0.075, sx * 4.2 - 0.16, 1.20, pz - 0.12, 1)

    # ---------- north: 铁柱万寿宫 main hall ----------
    box(MAT_GRANITE, 36.0, 1.4, 23.0, 0.0, 0.3, -26.5)
    box(MAT_GRANITE_D, 36.4, 0.18, 23.4, 0.0, 1.7, -26.5)
    stairs(10.0, 4, 0.3, 1.7, -15.0, 0.8, 1.0)
    for sx in (-1, 1):
        box(MAT_GRANITE, 0.6, 1.0, 3.4, sx * 5.4, 0.3, -13.3)
        box(MAT_GRANITE, 0.76, 0.2, 0.76, sx * 5.4, 1.3, -13.3)
        sphere(MAT_GOLD, 0.13, sx * 5.4, 1.62, -13.3, 1)
    # low stone balustrade along base front/sides
    for x in [i * 3.0 for i in range(-11, 12)]:
        if abs(x) < 5.6:
            continue
        box(MAT_GRANITE, 0.28, 0.85, 0.28, x, 1.7, -15.2)
        sphere(MAT_GOLD, 0.1, x, 2.65, -15.2, 1)
    for sx in (-1, 1):
        box(MAT_GRANITE, 0.26, 0.14, 22.0, sx * 17.6, 2.5, -26.5)
        for zz in range(-36, -14, 3):
            box(MAT_GRANITE, 0.3, 0.85, 0.3, sx * 17.6, 1.7, zz)
    # hall body, columns, lattice doors
    box(MAT_WALL_RED, 26.0, 6.2, 11.0, 0.0, 1.7, -23.5)
    box(MAT_GRANITE_D, 26.3, 0.6, 11.3, 0.0, 1.7, -23.5)
    for i in range(-4, 5):
        px = i * 3.1
        cyl(MAT_GRANITE_D, 0.54, 0.6, 0.28, 10, px, 1.7, -17.8)
        cyl(MAT_COL_RED, 0.36, 0.43, 5.65, 10, px, 1.98, -17.8)
        cyl(MAT_GOLD, 0.52, 0.48, 0.16, 10, px, 7.44, -17.8)
        if abs(i) <= 3:
            x = px + 1.55
            box(MAT_WOOD_D, 2.1, 4.4, 0.24, x, 2.0, -18.2)
            for ly in (2.8, 3.7, 4.6, 5.5):
                box(MAT_GOLD, 1.85, 0.1, 0.28, x, ly, -18.16)
            box(MAT_GOLD, 0.09, 4.2, 0.28, x, 2.1, -18.16)
            for k in (-0.55, 0.55):
                box(MAT_GOLD, 0.07, 4.2, 0.27, x + k, 2.1, -18.15)
            if i % 2 == 0:
                box(MAT_GLOW, 1.3, 0.9, 0.14, x, 5.7, -18.24)
    box(MAT_COL_RED, 25.4, 0.5, 0.58, 0.0, 7.45, -17.7)
    box(MAT_TEAL, 26.4, 0.5, 11.4, 0.0, 7.9, -23.5)
    box(MAT_GOLD, 26.6, 0.12, 11.6, 0.0, 8.38, -23.5)
    hip_roof(32.0, 17.5, 1.65, 0.0, 8.2, -23.2, lift=1.35, curve=1.18, tile=MAT_TILE, fascia=MAT_TILE_DARK, ridge=False, ribs=True)
    hip_roof(34.0, 19.0, 3.4, 0.0, 8.9, -23.2, lift=1.65, curve=1.2, tile=MAT_ROOF_GREEN, fascia=MAT_TILE_DARK, ridge_mat=MAT_GOLD, ridge=True, ribs=True)
    for sx in (-1, 1):
        sphere(MAT_ROOF_GREEN, 0.42, sx * 7.9, 13.1, -23.2, 2, 0.85, 1.35, 0.85)
        sphere(MAT_GOLD, 0.2, sx * 7.9 - sx * 0.15, 13.68, -23.2, 1)
    box(MAT_GOLD, 7.0, 1.9, 0.3, 0.0, 7.0, -15.3)
    box(MAT_NAVY, 6.2, 1.3, 0.36, 0.0, 7.3, -15.27)
    for sx in (-12.0, -6.0, 6.0, 12.0):
        lantern(sx, 7.35, -14.2, 0.42)
    # side halls
    for sx in (-1, 1):
        hx = sx * 24.0
        box(MAT_WALL, 9.0, 5.6, 12.0, hx, 0.3, -24.5)
        box(MAT_WALL_RED, 9.2, 1.2, 12.2, hx, 0.3, -24.5)
        box(MAT_WAINSCOT, 9.3, 0.14, 12.3, hx, 1.5, -24.5)
        for k in (-1, 0, 1):
            column_x = hx + k * 2.8
            cyl(MAT_GRANITE_D, 0.4, 0.46, 0.26, 10, column_x, 0.3, -18.7)
            cyl(MAT_COL_RED, 0.28, 0.33, 4.95, 10, column_x, 0.56, -18.7)
            cyl(MAT_GOLD, 0.42, 0.38, 0.14, 10, column_x, 5.5, -18.7)
        box(MAT_WOOD_D, 7.0, 2.6, 0.24, hx, 1.4, -18.5)
        for ly in (2.2, 3.2):
            box(MAT_GOLD, 6.4, 0.12, 0.28, hx, ly, -18.46)
        box(MAT_GOLD, 4.6, 1.15, 0.24, hx, 5.2, -18.4)
        box(MAT_NAVY, 4.0, 0.8, 0.3, hx, 5.36, -18.36)
        for k in (-1.2, 0.0, 1.2):
            box(MAT_GOLD, 0.5, 0.52, 0.34, hx + k, 5.5, -18.3)
        hip_roof(10.6, 13.6, 2.5, hx, 5.9, -24.5, lift=1.2, curve=1.18, tile=MAT_TILE, fascia=MAT_TILE_DARK, ridge_mat=MAT_GOLD, ridge=True, ribs=True)
    # stone lions, couplet boards, censer, urns, stone lanterns
    for sx in (-1, 1):
        lion(sx * 6.4, -12.6, 0.3)
    for sx in (-1, 1):
        box(MAT_NAVY, 0.5, 3.4, 0.2, sx * 5.0, 3.5, -15.42)
        for k in range(5):
            box(MAT_GOLD, 0.3, 0.42, 0.24, sx * 5.0, 3.78 + k * 0.58, -15.38)
    # bronze censer at temple forecourt
    box(MAT_GRANITE_D, 4.0, 0.5, 4.0, 0.0, 0.3, -11.5)
    for k in range(3):
        a = k * math.pi * 2.0 / 3.0
        cyl(MAT_BRONZE_D, 0.24, 0.32, 1.2, 8, math.cos(a) * 0.95, 0.8, -11.5 + math.sin(a) * 0.95)
    cyl(MAT_BRONZE, 1.25, 1.0, 1.9, 16, 0.0, 1.9, -11.5)
    cyl(MAT_BRONZE_D, 1.38, 1.38, 0.22, 16, 0.0, 3.7, -11.5)
    for sx in (-1, 1):
        sphere(MAT_BRONZE_D, 0.2, sx * 1.35, 3.85, -11.5, 1)
        beam(MAT_BRONZE_D, (sx * 1.35, 3.85, -11.5), (sx * 1.1, 4.35, -11.5), 0.08, 5)
    sphere(MAT_GLOW, 0.18, 0.0, 3.86, -11.5, 1)
    # flower urns at temple forecourt
    for sx in (-1, 1):
        ux, uz = sx * 10.5, -12.5
        box(MAT_GRANITE, 2.2, 0.6, 2.2, ux, 0.3, uz)
        cyl(MAT_POT, 0.7, 0.5, 0.9, 12, ux, 0.9, uz)
        sphere(MAT_LEAF, 0.62, ux, 1.88, uz, 2, 1.08, 0.76, 1.08)
        sphere(MAT_RED if sx > 0 else MAT_GOLD, 0.11, ux + 0.2, 2.30, uz - 0.1, 2)
        sphere(MAT_GOLD if sx > 0 else MAT_RED, 0.10, ux - 0.2, 2.24, uz + 0.18, 2)
        sphere(MAT_CREAM, 0.09, ux + 0.04, 2.34, uz + 0.12, 2)

    # ---------- south paifang archway ----------
    arch_z = 33.5
    for x in (-9.6, -3.4, 3.4, 9.6):
        cyl(MAT_GRANITE_D, 0.85, 1.0, 0.85, 10, x, 0.3, arch_z)
        box(MAT_GRANITE, 0.95, 8.6, 0.95, x, 1.0, arch_z)
        box(MAT_GRANITE_D, 1.3, 0.5, 1.3, x, 9.6, arch_z)
        sphere(MAT_GOLD, 0.2, x, 10.35, arch_z, 1)
    box(MAT_BRICK, 22.0, 1.0, 1.1, 0.0, 8.7, arch_z)
    box(MAT_BRICK, 16.0, 0.8, 1.0, 0.0, 6.6, arch_z)
    box(MAT_GRANITE, 22.4, 0.24, 1.4, 0.0, 9.62, arch_z)
    for ax, aw, ry in ((-6.5, 6.6, 9.6), (6.5, 6.6, 9.6), (0.0, 6.6, 10.2)):
        hip_roof(aw, 2.4, 1.55, ax, ry, arch_z, lift=0.92, curve=1.2, tile=MAT_TILE, fascia=MAT_TILE_DARK, ridge_mat=MAT_GOLD, ridge=True, ribs=True)
    box(MAT_GOLD, 4.6, 1.6, 0.25, 0.0, 7.9, arch_z + 0.62)
    box(MAT_NAVY, 4.0, 1.1, 0.32, 0.0, 8.15, arch_z + 0.64)
    for sx in (-5.4, 5.4):
        box(MAT_GRANITE_D, 1.1, 1.0, 1.1, sx, 0.3, arch_z + 3.0)
        box(MAT_GRANITE, 0.8, 1.3, 0.8, sx, 1.3, arch_z + 3.0)
        sphere(MAT_GOLD, 0.16, sx, 2.76, arch_z + 3.0, 1)
    for sx in (-7.6, 7.6):
        lantern(sx, 7.0, arch_z + 0.8, 0.42)

    # ---------- old stone well in west back lane ----------
    cyl(MAT_GRANITE_D, 1.05, 1.1, 0.85, 16, -18.6, 0.3, 27.0)
    cyl(MAT_WELL, 0.82, 0.82, 0.12, 16, -18.6, 1.05, 27.0)
    for lz in (-0.8, 0.8):
        box(MAT_WOOD_D, 0.22, 2.4, 0.22, -18.6, 0.3, 27.0 + lz)
    box(MAT_WOOD_D, 0.28, 0.24, 2.1, -18.6, 2.6, 27.0)
    beam(MAT_WOOD_D, (-18.6, 2.72, 26.1), (-18.6, 2.72, 27.9), 0.12, 8)
    box(MAT_WOOD, 0.5, 0.55, 0.5, -18.6, 1.65, 27.0)
    box(MAT_GRANITE, 0.7, 0.5, 0.7, 18.6, 0.3, 27.0)

    # ---------- lane benches ----------
    for bx, bz, side in ((-3.7, -2.2, 1), (3.7, 4.8, -1), (-3.7, 12.0, 1), (3.7, 19.0, -1)):
        for dx in (-0.2, 0.0, 0.2):
            box(MAT_WOOD, 0.18, 0.1, 2.2, bx + dx, 0.85, bz)
        box(MAT_WOOD, 0.14, 0.75, 2.2, bx + side * 0.26, 0.95, bz)
        for lz in (-0.85, 0.85):
            box(MAT_INK, 0.5, 0.55, 0.16, bx, 0.3, bz + lz)

    # ---------- outer trees & stone lanterns in temple forecourt ----------
    for tx, tz in ((-40.0, 12.0), (-40.0, 24.0), (40.0, 12.0), (40.0, 24.0)):
        tree(tx, tz, 0.85, 0.3)
        box(MAT_GRANITE_D, 1.6, 0.16, 1.6, tx, 0.3, tz)
    for sx in (-4.2, 4.2):
        box(MAT_GRANITE_D, 0.8, 0.5, 0.8, sx, 0.3, -9.5)
        cyl(MAT_GRANITE, 0.3, 0.36, 1.4, 8, sx, 0.8, -9.5)
        box(MAT_GRANITE, 0.86, 0.65, 0.86, sx, 2.2, -9.5)
        for fx in (-1, 1):
            sphere(MAT_GLOW, 0.16, sx + fx * 0.44, 2.52, -9.5, 1)
        hip_roof(1.6, 1.6, 0.62, sx, 2.85, -9.5, lift=0.22, curve=1.2, tile=MAT_TILE_DARK, fascia=MAT_TILE_DARK, ridge=False, ribs=False)
        sphere(MAT_GOLD, 0.12, sx, 3.52, -9.5, 1)

    # ---------- finalize ----------
    import pbr_textures
    uv_tiles = {
        "wall_white": 6.5,
        "brick_grey": 4.8,
        "roof_tile": 4.0,
        "plaza_stone": 6.5,
    }
    pbr_textures.wire_pbr_maps(
        MAT_WALL,
        pbr_textures.make_plaster_maps(128, base_rgb=(232, 226, 214), tag="wsg_white", streak=0.065, grain=0.055),
    )
    pbr_textures.wire_pbr_maps(
        MAT_BRICK,
        pbr_textures.make_brick_maps(
            128, base_rgb=(146, 144, 138), mortar_rgb=(188, 184, 176),
            tag="wsg_grey", rows_n=12, cols_n=6, include_norm=True,
        ),
        normal_strength=0.82,
    )
    pbr_textures.wire_pbr_maps(
        MAT_TILE,
        pbr_textures.make_glazed_tile_maps(128, base_rgb=(60, 70, 74), tag="wsg_tile", include_norm=True),
        normal_strength=0.98,
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(128, base_rgb=(194, 188, 174), tag="wsg_plaza", rows_n=6, cols_n=6, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"wsg_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"wsg_{name}", me)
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
        "asset": "lm_wanshougong",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "tris": total_tris,
    }
    print("WANSHOUGONG_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
