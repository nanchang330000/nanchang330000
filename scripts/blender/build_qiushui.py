"""Build 秋水广场 (Qiushui Square) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_qiushui.py

Game convention: metres, +y up, +z front. 116 m paved plaza, 29.2 m fountain basin with
toned LED rings, central pedestal, riverside terrace + boardwalk on +x, west entrance
portal at z=-53, two ochre park pavilions, lawn arcs, trees, benches, light columns.

The animated jets are exported as a node hierarchy: an empty parent named
``fountainJets`` with 73 direct mesh children (one named ``mainJet`` plus ring jets),
each pivoted at its nozzle base so the engine can pulse ``child.scale.y`` individually.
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
OUT = os.path.join(ROOT, "web", "public", "models", "lm_qiushui_square.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b))


MATERIALS: dict[str, bpy.types.Material] = {}


def material(
    name: str, color: int, *, roughness: float = 0.8, metallic: float = 0.0,
    emission: int | None = None, emission_strength: float = 1.0, alpha: float = 1.0,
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
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    MATERIALS[name] = mat
    return mat


MAT_PLAZA = material("plaza_paving", 0xE6DFD0, roughness=0.92)
MAT_STONE_TRIM = material("stone_trim", 0xC9C0AD, roughness=0.9)
MAT_STONE_LIGHT = material("stone_light", 0xD9D0BD, roughness=0.88)
MAT_STONE_WARM = material("stone_warm", 0xCFC7B5, roughness=0.9)
MAT_STONE_DARK = material("stone_dark", 0xBDB4A0, roughness=0.9)
MAT_COPING = material("stone_coping", 0xE0D8C8, roughness=0.86)
MAT_WATER = material("pool_water", 0x5F9CC4, roughness=0.22, emission=0x203A4A, emission_strength=0.25)
MAT_NOZZLE = material("nozzle_metal", 0x5E6468, roughness=0.5, metallic=0.25)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.4, emission=0x6A5216, emission_strength=0.35)
MAT_RED = material("accent_red", 0xC8402E, roughness=0.58)
MAT_JADE = material("jade_accent", 0x2F6A58, roughness=0.58)
MAT_OCHRE = material("roof_ochre", 0xC2983F, roughness=0.5)
MAT_OCHRE_DARK = material("roof_ochre_dark", 0x8A6A2A, roughness=0.55)
MAT_WOOD = material("wood", 0x8A5A32, roughness=0.7)
MAT_WOOD_DARK = material("wood_dark", 0x5E3A22, roughness=0.72)
MAT_INK = material("ink_iron", 0x2B2F36, roughness=0.55, metallic=0.2)
MAT_STEEL = material("steel", 0xCFC7B5, roughness=0.5, metallic=0.25)
MAT_WHITE = material("railing_white", 0xEFE8DA, roughness=0.84)
MAT_LEAF = material("leaf_green", 0x557A4D, roughness=0.85)
MAT_LEAF_DARK = material("leaf_dark", 0x43653F, roughness=0.85)
MAT_LEAF_LIGHT = material("lawn_green", 0x6D8F5E, roughness=0.88)
MAT_SIGN = material("sign_navy", 0x27364A, roughness=0.5)
MAT_GLOW_WARM = material("glow_warm", 0xFFE6A8, roughness=0.4, emission=0xD9A94E, emission_strength=0.85)
MAT_GLOW_RED = material("glow_red", 0xFF5A4A, roughness=0.4, emission=0xC33127, emission_strength=0.85)
MAT_GLOW_JADE = material("glow_jade", 0x5FE0C0, roughness=0.4, emission=0x1F8A72, emission_strength=0.85)
MAT_GLOW_BLUE = material("glow_blue", 0x6FB6FF, roughness=0.4, emission=0x2F6FC9, emission_strength=0.85)
MAT_JET = material("jet_water", 0xDFF3FF, roughness=0.2, emission=0x1F3E54, emission_strength=0.75, alpha=0.85)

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


def flat_ring(mat, r_inner: float, r_outer: float, y: float, segments: int = 64) -> None:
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


def tube_wall(mat, r_inner: float, r_outer: float, y0: float, height: float, segments: int = 96) -> None:
    verts = []
    faces = []
    for k in range(segments):
        a = (k / segments) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        verts.append((ca * r_outer, y0, sa * r_outer))
        verts.append((ca * r_inner, y0, sa * r_inner))
        verts.append((ca * r_outer, y0 + height, sa * r_outer))
        verts.append((ca * r_inner, y0 + height, sa * r_inner))
    for k in range(segments):
        base = k * 4
        nxt = ((k + 1) % segments) * 4
        for a, b in ((0, 1), (2, 3)):
            faces.append((base + a, nxt + a, base + b))
            faces.append((base + b, nxt + a, nxt + b))
        faces.append((base + 0, base + 2, nxt + 0))
        faces.append((base + 2, nxt + 2, nxt + 0))
    add_mesh(mat, verts, faces, smooth=True)


def lawn_arc(mat, r_inner: float, r_outer: float, a_start: float, a_len: float, y: float, steps: int = 6) -> None:
    verts = []
    faces = []
    for i in range(steps + 1):
        a = a_start + (i / steps) * a_len
        ca, sa = math.cos(a), math.sin(a)
        verts.append((ca * r_inner, y, sa * r_inner))
        verts.append((ca * r_outer, y, sa * r_outer))
    for i in range(steps):
        a = i * 2
        b = a + 1
        c = a + 2
        d = c + 1
        faces.append((a, c, b))
        faces.append((b, c, d))
    add_mesh(mat, verts, faces)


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


def hip_roof(W: float, D: float, H: float, x0: float, y0: float, z0: float, *, lift: float = 1.0, curve: float = 1.18, tile=MAT_OCHRE, ridge_mat=MAT_GOLD, ribs: bool = True) -> None:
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
    fv, ff = [], []
    for face in faces_spec:
        base = len(fv)
        for j in range(M + 1):
            s = (j / M) * 2.0 - 1.0
            p = roof_pt(W, D, H, lift, curve, face, 0.0, s)
            fv.append((x0 + p[0] * 1.012, y0 + p[1] + 0.05, z0 + p[2] * 1.012))
            fv.append((x0 + p[0] * 1.012, y0 + p[1] - 0.26, z0 + p[2] * 1.012))
        for j in range(M):
            a = base + j * 2
            b = a + 1
            c = a + 2
            d = c + 1
            ff.append((a, c, b))
            ff.append((b, c, d))
    add_mesh(MAT_OCHRE_DARK, fv, ff)
    if ribs:
        for face in faces_spec:
            count = 7 if face in ("front", "back") else 5
            for k in range(count):
                s0 = -0.86 + 1.72 * k / max(1, count - 1)
                if abs(s0) < 0.06:
                    continue
                rv, rf = [], []
                for i in range(5):
                    t = 0.08 + 0.84 * i / 4.0
                    for ds in (-0.035, 0.035):
                        p = roof_pt(W, D, H, lift, curve, face, t, s0 + ds)
                        rv.append((x0 + p[0], y0 + p[1] + 0.055, z0 + p[2]))
                for i in range(4):
                    a = i * 2
                    b = a + 1
                    c = a + 2
                    d = c + 1
                    rf.append((a, c, b))
                    rf.append((b, c, d))
                add_mesh(MAT_OCHRE, rv, rf)
    rl = max(0.1, W / 2.0 - D / 2.0)
    beam(ridge_mat, (x0 - rl, y0 + H + 0.1, z0), (x0 + rl, y0 + H + 0.1, z0), 0.18, 6)
    for sx in (-1, 1):
        for zf in (-1, 1):
            pts = []
            for i in range(4):
                t = 1.0 - i / 3.0
                p = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", t, sx)
                pts.append((x0 + p[0], y0 + p[1] + 0.1, z0 + p[2]))
            c = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", 0.0, sx)
            pts.append((x0 + c[0] + sx * 0.55, y0 + c[1] + 0.5, z0 + c[2] + zf * 0.45))
            for i in range(len(pts) - 1):
                beam(tile, pts[i], pts[i + 1], 0.09, 5)
            sphere(MAT_GOLD, 0.14, pts[-1][0], pts[-1][1] + 0.05, pts[-1][2], 1)


import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.42) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_WOOD, [MAT_LEAF_DARK, MAT_LEAF, MAT_LEAF_LIGHT], compact=True)


def bench(bx: float, bz: float, yaw: float, width: float, seat_y: float, slats: bool = True) -> None:
    c, s = math.cos(yaw), math.sin(yaw)

    def lp(lx: float, lz: float) -> tuple[float, float]:
        return (bx + lx * c + lz * s, bz - lx * s + lz * c)

    if slats:
        for dz in (-0.26, 0.0, 0.26):
            sx, sz = lp(0.0, dz)
            box(MAT_WOOD, width, 0.1, 0.2, sx, seat_y, sz, yaw)
    else:
        box(MAT_WOOD, width, 0.18, 0.85, bx, seat_y, bz, yaw)
    for dy in (seat_y + 0.22, seat_y + 0.46):
        sx, sz = lp(0.0, -0.4)
        box(MAT_WOOD, width, 0.15, 0.12, sx, dy, sz, yaw)
    for lx in (-width / 2.0 + 0.25, width / 2.0 - 0.25):
        sx, sz = lp(lx, 0.0)
        box(MAT_INK, 0.16, 0.55, 0.78, sx, seat_y - 0.55, sz, yaw)
        sx2, sz2 = lp(lx, -0.4)
        box(MAT_INK, 0.14, 0.95, 0.1, sx2, seat_y - 0.45, sz2, yaw)


def planter(px: float, pz: float, yaw: float, w: float, d: float, base_y: float = 0.4) -> None:
    box(MAT_STONE_DARK, w, 0.5, d, px, base_y, pz, yaw)
    box(MAT_STONE_TRIM, w + 0.12, 0.12, d + 0.12, px, base_y + 0.4, pz, yaw)
    box(MAT_LEAF_DARK, w - 0.4, 0.42, d - 0.4, px, base_y + 0.52, pz, yaw)
    c, s = math.cos(yaw), math.sin(yaw)
    count = max(2, int(w / 1.05))
    for k in range(count):
        lx = -w / 2.0 + 0.55 + k * ((w - 1.1) / max(1, count - 1))
        sx = px + lx * c
        sz = pz - lx * s
        # Grounded multi-lobe foliage clusters instead of single smooth lollipop balls
        sphere(MAT_LEAF_DARK if k % 2 else MAT_LEAF, 0.36, sx, base_y + 0.98, sz, 1, 1.18, 0.72, 1.06)
        sphere(MAT_LEAF_LIGHT if k % 2 else MAT_LEAF, 0.27, sx + 0.18 * c - 0.12 * s, base_y + 1.08, sz - 0.18 * s - 0.12 * c, 1, 1.05, 0.78, 1.0)
        sphere(MAT_LEAF, 0.24, sx - 0.18 * c + 0.14 * s, base_y + 1.02, sz + 0.18 * s + 0.14 * c, 1, 1.0, 0.74, 1.0)
        sphere(MAT_RED if k % 2 else MAT_GOLD, 0.085, sx + 0.14 * s, base_y + 1.24, sz + 0.14 * c, 1)
        sphere(MAT_GOLD if k % 2 else MAT_RED, 0.07, sx - 0.12 * c, base_y + 1.18, sz + 0.12 * s, 1)


def build_static() -> None:
    # ---------- 116 m plaza ----------
    cyl(MAT_PLAZA, 58.0, 58.0, 0.4, 64, 0.0, 0.0, 0.0)
    for ri, ro, mat in ((54.5, 58.0, MAT_STONE_TRIM), (44.6, 46.2, MAT_STONE_TRIM), (40.0, 43.5, MAT_STONE_LIGHT), (29.5, 31.5, MAT_STONE_LIGHT)):
        flat_ring(mat, ri, ro, 0.405, 72)
    for i in range(12):
        a = (i / 12.0) * math.pi * 2.0
        box(MAT_STONE_LIGHT, 1.4, 0.05, 24.0, math.sin(a) * 43.5, 0.41, math.cos(a) * 43.5, yaw=a)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 8.0
        box(MAT_OCHRE, 1.5, 0.05, 1.5, math.sin(a) * 45.4, 0.42, math.cos(a) * 45.4, yaw=a)
        cyl(MAT_NOZZLE, 0.14, 0.18, 1.0, 6, math.cos(a) * 39.2, 0.4, math.sin(a) * 39.2)
        sphere(MAT_GLOW_WARM, 0.22, math.cos(a) * 39.2, 1.55, math.sin(a) * 39.2, 1)

    # ---------- fountain basin (collider circle r=29.2, h=1.5) ----------
    tube_wall(MAT_STONE_WARM, 25.7, 29.2, 0.4, 1.03, 96)
    flat_ring(MAT_COPING, 25.6, 29.25, 1.44, 96)
    flat_ring(MAT_STONE_TRIM, 28.3, 29.25, 1.56, 96)
    cyl(MAT_WATER, 25.6, 25.6, 0.05, 96, 0.0, 1.01, 0.0)
    # coping piers and carved relief panels around the basin wall
    for k in range(24):
        a = (k / 24.0) * math.pi * 2.0
        px, pz = math.cos(a) * 28.2, math.sin(a) * 28.2
        yaw = math.pi / 2.0 - a
        box(MAT_COPING, 0.6, 0.24, 1.0, px, 1.4, pz, yaw)
        if k % 2 == 0:
            cx, cz = math.cos(a) * 29.16, math.sin(a) * 29.16
            boxc(MAT_STONE_TRIM, 2.3, 0.56, 0.12, cx, 0.92, cz, yaw)
            sphere(MAT_STONE_LIGHT, 0.24, math.cos(a) * 29.24, 0.92, math.sin(a) * 29.24, 1, 0.25, 1.0, 1.0)
    # stepped central pedestal
    cyl(MAT_STONE_WARM, 7.8, 8.4, 0.34, 24, 0.0, 1.02, 0.0)
    cyl(MAT_STONE_TRIM, 5.9, 6.5, 0.5, 24, 0.0, 1.36, 0.0)
    cyl(MAT_COPING, 5.4, 5.6, 0.12, 24, 0.0, 1.86, 0.0)
    cyl(MAT_STONE_LIGHT, 2.7, 3.3, 0.55, 16, 0.0, 1.98, 0.0)
    cyl(MAT_NOZZLE, 1.55, 1.85, 0.36, 16, 0.0, 2.53, 0.0)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0
        cyl(MAT_NOZZLE, 0.16, 0.22, 0.4, 6, math.cos(a) * 4.2, 1.97, math.sin(a) * 4.2)
    # static nozzle rings: kept low so the idle basin reads as calm water (nozzles barely
    # break the surface) and only rise into view as jet bases when the fountain show runs.
    for count, rr in ((12, 9.0), (16, 15.0), (20, 20.5), (24, 24.6)):
        for i in range(count):
            a = (i / count) * math.pi * 2.0
            cyl(MAT_NOZZLE, 0.16, 0.22, 0.12, 6, math.cos(a) * rr, 1.02, math.sin(a) * rr)
    # LED dots: rim warm + three coloured flush lens rings at water level
    for i in range(36):
        a = (i / 36.0) * math.pi * 2.0
        sphere(MAT_GLOW_WARM, 0.22, math.cos(a) * 26.8, 1.14, math.sin(a) * 26.8, 1)
    for count, rr, mat in ((16, 9.5, MAT_GLOW_RED), (20, 15.5, MAT_GLOW_JADE), (24, 20.8, MAT_GLOW_BLUE)):
        for i in range(count):
            a = (i / count) * math.pi * 2.0
            sphere(mat, 0.13, math.cos(a) * rr, 1.06, math.sin(a) * rr, 1)

    # ---------- east riverside terrace, steps and lower boardwalk (+x) ----------
    box(MAT_STONE_LIGHT, 10.0, 0.55, 44.0, 50.0, 0.0, 0.0)
    box(MAT_STONE_TRIM, 10.2, 0.14, 44.2, 50.0, 0.55, 0.0)
    box(MAT_STONE_WARM, 5.0, 0.35, 46.0, 57.6, 0.0, 0.0)
    for i in range(3):
        box(MAT_STONE_LIGHT, 1.0, 0.42 - i * 0.12, 12.0, 55.0 + i * 1.0, 0.0, 0.0)
    for zz in (-14.0, 14.0):
        for i in range(2):
            box(MAT_STONE_LIGHT, 0.9, 0.36 - i * 0.1, 8.0, 55.0 + i * 0.9, 0.0, zz)
    # terrace railing at the river edge
    for i in range(16):
        zz = -21.0 + i * 2.8
        box(MAT_WHITE, 0.2, 1.0, 0.2, 54.9, 0.55, zz)
        sphere(MAT_GOLD, 0.1, 54.9, 1.66, zz, 1)
    for ry in (0.98, 1.48):
        box(MAT_WHITE, 0.2, 0.12, 43.0, 54.9, ry, 0.0)
    for zz in (-21.5, 21.5):
        box(MAT_WHITE, 1.9, 0.14, 0.24, 54.9, 1.42, zz)
    # four tall riverside light columns
    for zz in (-20.0, -9.0, 9.0, 20.0):
        cyl(MAT_STONE_DARK, 0.5, 0.7, 0.3, 10, 48.2, 0.55, zz)
        cyl(MAT_STONE_WARM, 0.34, 0.5, 7.1, 8, 48.2, 0.85, zz)
        box(MAT_STONE_WARM, 1.2, 0.3, 1.2, 48.2, 7.8, zz)
        sphere(MAT_GLOW_WARM, 0.55, 48.2, 8.5, zz, 2)
    # riverside benches on the y=0.69 terrace (legs grounded on terrace, seat top = 1.28 m)
    for zz in (-15.0, -5.0, 5.0, 15.0):
        bench(51.8, zz, math.pi / 2.0, 3.0, 1.18, slats=True)
    # boardwalk planters
    for zz in (-20.0, -10.0, 10.0, 20.0):
        planter(57.8, zz, 0.0, 2.2, 2.2, 0.35)

    # ---------- ring benches, lamps, planters, flower beds ----------
    # Outer-ring bench angles in degrees; 123.75 and 236.25 clear the west park pavilions at (-32.5, +-32.5).
    outer_bench_deg = (0.0, 45.0, 90.0, 123.75, 180.0, 236.25, 270.0, 315.0)
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 8.0
        lx, lz = math.cos(a) * 46.0, math.sin(a) * 46.0
        cyl(MAT_INK, 0.16, 0.24, 4.6, 8, lx, 0.4, lz)
        sphere(MAT_GLOW_WARM, 0.5, lx, 5.3, lz, 2)
        cyl(MAT_GOLD, 0.2, 0.3, 0.2, 8, lx, 4.9, lz)
        bench(math.cos(a) * 34.0, math.sin(a) * 34.0, -a + math.pi / 2.0, 3.2, 0.95)
        ba = math.radians(outer_bench_deg[i])
        bench(math.cos(ba) * 46.2, math.sin(ba) * 46.2, -ba + math.pi / 2.0, 3.0, 0.95)
    for i in range(12):
        a = (i / 12.0) * math.pi * 2.0 + math.pi / 12.0
        planter(math.cos(a) * 36.5, math.sin(a) * 36.5, -a + math.pi / 2.0, 5.0, 2.4, 0.4)
    for k in range(4):
        a = k * math.pi / 2.0
        ux, uz = math.cos(a) * 37.8, math.sin(a) * 37.8
        box(MAT_STONE_DARK, 2.2, 0.5, 2.2, ux, 0.4, uz)
        cyl(MAT_COPING, 0.85, 0.6, 1.0, 12, ux, 0.9, uz)
        cyl(MAT_COPING, 0.94, 0.86, 0.14, 12, ux, 1.82, uz)
        # Grounded multi-lobe shrub cluster instead of single oversized mushroom sphere
        sphere(MAT_LEAF_DARK, 0.56, ux, 2.02, uz, 1, 1.16, 0.68, 1.14)
        for ox, oz, sc in ((-0.34, 0.24, 0.36), (0.34, -0.22, 0.34), (0.08, 0.32, 0.32), (-0.22, -0.32, 0.32)):
            sphere(MAT_LEAF if (ox + oz) > 0 else MAT_LEAF_LIGHT, sc, ux + ox, 2.18, uz + oz, 1, 1.06, 0.74, 1.04)
        for ox, oz, col in ((-0.26, 0.16, MAT_RED if k % 2 else MAT_GOLD), (0.24, -0.14, MAT_GOLD if k % 2 else MAT_RED), (0.04, 0.26, MAT_RED)):
            sphere(col, 0.095, ux + ox, 2.44, uz + oz, 1)

    # ---------- west pavilions ----------
    for sz in (-1, 1):
        px, pz = -32.5, sz * 32.5
        box(MAT_STONE_LIGHT, 6.0, 0.35, 6.0, px, 0.4, pz)
        box(MAT_STONE_TRIM, 6.3, 0.16, 6.3, px, 0.75, pz)
        for cx in (-2.2, 2.2):
            for cz in (-2.2, 2.2):
                cyl(MAT_RED, 0.26, 0.3, 4.2, 8, px + cx, 0.75, pz + cz)
                cyl(MAT_GOLD, 0.34, 0.32, 0.14, 8, px + cx, 4.78, pz + cz)
        for cx in (-2.2, 2.2):
            box(MAT_RED, 4.8, 0.35, 0.35, px, 4.45, pz + cx * 0.45)
        box(MAT_WOOD, 5.0, 0.4, 5.0, px, 4.4, pz)
        box(MAT_OCHRE_DARK, 5.2, 0.2, 5.2, px, 4.82, pz)
        hip_roof(7.4, 7.4, 2.2, px, 4.95, pz, lift=1.1, curve=1.15, tile=MAT_OCHRE)
        sphere(MAT_GOLD, 0.32, px, 7.3, pz, 2)
        for cx in (-2.4, 2.4):
            box(MAT_RED, 0.18, 0.8, 0.18, px + cx, 0.75, pz + 3.05)

    # ---------- four diagonal banner poles ----------
    for k in range(4):
        a = math.pi / 4.0 + k * math.pi / 2.0
        bx, bz = math.cos(a) * 43.5, math.sin(a) * 43.5
        cyl(MAT_STEEL, 0.14, 0.2, 8.2, 8, bx, 0.4, bz)
        sphere(MAT_GOLD, 0.24, bx, 8.75, bz, 1)
        box(MAT_JADE if k % 2 else MAT_RED, 0.9, 4.0, 0.12, bx + math.cos(a) * 0.55, 4.3, bz + math.sin(a) * 0.55, yaw=-a + math.pi / 2.0)
        box(MAT_GOLD, 0.5, 0.5, 0.16, bx + math.cos(a) * 0.55, 6.4, bz + math.sin(a) * 0.55, yaw=-a + math.pi / 2.0)

    # ---------- trees, lawn arcs and border flowers ----------
    for i in range(8):
        a = (i / 8.0) * math.pi * 2.0 + math.pi / 12.0
        lawn_arc(MAT_LEAF_LIGHT, 48.8, 53.6, a - 0.26, 0.52, 0.44)
        tree(math.cos(a) * 51.0, math.sin(a) * 51.0, 0.78, 0.42)
        for k in (-2, -1, 1, 2):
            fa = a + k * 0.072
            fr = 51.2 + (0.35 if k % 2 else -0.35)
            sphere(MAT_LEAF if k % 2 else MAT_LEAF_LIGHT, 0.44, math.cos(fa) * fr, 0.54, math.sin(fa) * fr, 2, 1.25, 0.52, 1.15)
            for b in range(3):
                ba = fa + (b - 1) * 0.0045
                br = fr + (0.12 if b == 1 else -0.10)
                sphere(MAT_RED if (k + b) % 2 else MAT_GOLD, 0.11, math.cos(ba) * br, 0.72, math.sin(ba) * br, 2, 1.0, 0.72, 1.0)

    # ---------- west entrance portal at z=-53 ----------
    portal_z = -53.0
    for sx in (-1, 1):
        px = sx * 7.2
        box(MAT_STONE_LIGHT, 2.6, 6.4, 2.6, px, 0.4, portal_z)
        box(MAT_STONE_TRIM, 2.9, 1.2, 2.9, px, 0.4, portal_z)
        box(MAT_COPING, 3.0, 0.5, 3.0, px, 6.8, portal_z)
        sphere(MAT_GOLD, 0.36, px, 7.65, portal_z, 2)
        box(MAT_STONE_DARK, 1.3, 0.7, 1.3, sx * 4.4, 0.4, portal_z + 2.4)
        cyl(MAT_COPING, 0.62, 0.42, 0.9, 10, sx * 4.4, 1.1, portal_z + 2.4)
        cyl(MAT_STEEL, 0.09, 0.15, 9.5, 8, sx * 12.2, 0.4, portal_z + 0.5)
        box(MAT_RED, 3.6, 2.2, 0.08, sx * 12.2 + 1.85, 7.4, portal_z + 0.5)
    box(MAT_STONE_LIGHT, 17.6, 1.5, 2.2, 0.0, 6.35, portal_z)
    box(MAT_STONE_TRIM, 18.0, 0.22, 2.4, 0.0, 7.8, portal_z)
    box(MAT_SIGN, 10.8, 1.7, 0.3, 0.0, 6.25, portal_z + 1.18)
    for i in range(4):
        box(MAT_GOLD, 1.25, 1.05, 0.36, (i - 1.5) * 2.4, 6.58, portal_z + 1.22)


def build_jets() -> tuple[bpy.types.Object, list[bpy.types.Object]]:
    """Create the animated jet node hierarchy: parent fountainJets -> per-jet mesh children."""
    scene = bpy.context.scene
    parent = bpy.data.objects.new("fountainJets", None)
    parent.empty_display_type = "PLAIN_AXES"
    scene.collection.objects.link(parent)
    jet_meshes: list[bpy.types.Object] = []

    def jet_node(name: str, x: float, z: float, height: float, r_base: float, r_top: float, base_y: float) -> None:
        bm = bmesh.new()
        res = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=r_base, radius2=r_top, depth=height,
            matrix=Matrix.Translation((0.0, 0.0, height / 2.0)),
        )
        for v in res["verts"]:
            for f in v.link_faces:
                if len(f.verts) == 4:
                    f.smooth = True
        me = bpy.data.meshes.new(f"mesh_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(MAT_JET)
        ob = bpy.data.objects.new(name, me)
        ob.location = to_bl(x, base_y, z)
        scene.collection.objects.link(ob)
        ob.parent = parent
        ob.matrix_parent_inverse = Matrix.Identity(4)
        jet_meshes.append(ob)

    jet_node("mainJet", 0.0, 0.0, 128.0, 1.35, 0.65, 1.1)
    rings = ((12, 9.0, 22.0, 0.4), (16, 15.0, 15.0, 0.34), (20, 20.5, 9.0, 0.28), (24, 24.6, 5.0, 0.22))
    for ri, (count, rr, hh, rb) in enumerate(rings):
        for i in range(count):
            a = (i / count) * math.pi * 2.0
            jet_node(f"jet_r{ri}_{i:02d}", math.cos(a) * rr, math.sin(a) * rr, hh, rb, 0.12, 1.15)
    return parent, jet_meshes


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    build_static()
    jets_parent, jet_objects = build_jets()

    import pbr_textures
    uv_tiles = {
        "plaza_paving": 9.0,
    }
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(
            128, base_rgb=(226, 220, 206), tag="qs_plaza", rows_n=8, cols_n=8,
            include_norm=False, speckle=False,
        ),
    )

    total_tris = 0
    mesh_objects: list[bpy.types.Object] = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
        me = bpy.data.meshes.new(f"qs_{name}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        for poly in me.polygons:
            total_tris += max(1, len(poly.vertices) - 2)
        ob = bpy.data.objects.new(f"qs_{name}", me)
        scene.collection.objects.link(ob)
        mesh_objects.append(ob)
    for ob in jet_objects:
        total_tris += sum(max(1, len(p.vertices) - 2) for p in ob.data.polygons)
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
        "asset": "lm_qiushui_square",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(BMS),
        "meshes": len(mesh_objects) + len(jet_objects),
        "jets": len(jet_objects),
        "tris": total_tris,
        "jets_parent": jets_parent.name,
    }
    print("QIUSHUI_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
