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
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pbr_textures  # noqa: E402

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
MAT_MALL_GLASS = material("mall_glass", 0x2B4C66, roughness=0.22, metallic=0.25, emission=0x162b3d, emission_strength=0.35)
MAT_TOWER_GLASS = material("tower_glass", 0x356991, roughness=0.16, metallic=0.45, emission=0x16324a, emission_strength=0.42)
MAT_GLASS_DARK = material("glass_dark", 0x213A4D, roughness=0.22, metallic=0.35, emission=0x102230, emission_strength=0.32)
MAT_GLASS_PALE = material("glass_pale", 0xB8D6E8, roughness=0.18, metallic=0.35, emission=0x4c718a, emission_strength=0.5)
MAT_FIN = material("facade_metal", 0xD2DCE3, roughness=0.28, metallic=0.58)
MAT_SPANDREL = material("spandrel_blue", 0x9FB1BF, roughness=0.36, metallic=0.4)
MAT_BAND = material("band_light", 0xCFD8DF, roughness=0.34, metallic=0.42)
MAT_STONE = material("pier_stone", 0xDDD6C6, roughness=0.82)
MAT_STONE_D = material("stone_trim", 0xC6BFA9, roughness=0.84)
MAT_BRONZE_FRAME = material("bronze_trim", 0x8F816B, roughness=0.62, metallic=0.35)
MAT_DECK = material("roof_deck", 0x859098, roughness=0.82)
MAT_PARAPET = material("roof_parapet", 0xCFC9BC, roughness=0.82)
MAT_GOLD = material("gold", 0xF2C14E, roughness=0.34, metallic=0.42, emission=0x6A5216, emission_strength=0.4)
MAT_CROWN_GLOW = material("crown_glow", 0xFFE6A8, roughness=0.32, emission=0xE2B256, emission_strength=1.05)
MAT_SHAFT_GLOW = material("shaft_glow", 0xE6F4FF, roughness=0.32, emission=0x9AD0F5, emission_strength=0.85)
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


import flora  # noqa: E402

def tree(x: float, z: float, scale: float, base_y: float = 0.4) -> None:
    flora.add_broadleaf_tree(bm_for, to_bl, x, base_y, z, scale, MAT_INK, [MAT_LEAF], compact=True)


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


def _superellipse_ring(tx: float, tz: float, y: float, half_w: float, angle: float,
                       segs: int = 32, power: float = 3.2) -> list[tuple[float, float, float]]:
    """Rounded soft-square cross-section rotated by angle (radians) in world (x, z)."""
    ca, sa = math.cos(angle), math.sin(angle)
    exp = 2.0 / power
    pts = []
    for i in range(segs):
        th = (i / segs) * math.pi * 2.0
        ct, st = math.cos(th), math.sin(th)
        lx = math.copysign(abs(ct) ** exp, ct) * half_w
        lz = math.copysign(abs(st) ** exp, st) * half_w
        pts.append((tx + lx * ca - lz * sa, y, tz + lx * sa + lz * ca))
    return pts


def _loft_rings(mat, rings: list[list[tuple[float, float, float]]], *, cap_bottom: bool = False,
                cap_top: bool = False, smooth: bool = True) -> None:
    if len(rings) < 2:
        return
    segs = len(rings[0])
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for r in rings:
        verts.extend(r)
    for ri in range(len(rings) - 1):
        b0 = ri * segs
        b1 = (ri + 1) * segs
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))
    if cap_bottom:
        faces.append(tuple(range(segs - 1, -1, -1)))
    if cap_top:
        top = (len(rings) - 1) * segs
        faces.append(tuple(top + i for i in range(segs)))
    add_mesh(mat, verts, faces, smooth=smooth)


def _ribbon_along(mat, pts: list[tuple[float, float, float]], radius: float,
                  axis_center: tuple[float, float] | None = None) -> None:
    """Thin structural strip along a 3D polyline using minimal verts (2 quads per segment)."""
    if len(pts) < 2:
        return
    bm = bm_for(mat)
    r = radius
    cx, cz = axis_center if axis_center is not None else (0.0, 0.0)
    rings = []
    for i, p in enumerate(pts):
        if axis_center is not None:
            rx, rz = p[0] - cx, p[2] - cz
            rl = math.hypot(rx, rz) or 1.0
            nx, nz = -rz / rl, rx / rl
            ox, oz = rx / rl, rz / rl
        else:
            nxt = pts[min(len(pts) - 1, i + 1)]
            prv = pts[max(0, i - 1)]
            dx, dz = nxt[0] - prv[0], nxt[2] - prv[2]
            hl = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / hl, dx / hl
            ox, oz = dx / hl, dz / hl
        rings.append([
            bm.verts.new(to_bl(p[0] - nx * r - ox * r * 0.65, p[1], p[2] - nz * r - oz * r * 0.65)),
            bm.verts.new(to_bl(p[0] + nx * r - ox * r * 0.65, p[1], p[2] + nz * r - oz * r * 0.65)),
            bm.verts.new(to_bl(p[0] + nx * r + ox * r * 0.65, p[1], p[2] + nz * r + oz * r * 0.65)),
            bm.verts.new(to_bl(p[0] - nx * r + ox * r * 0.65, p[1], p[2] - nz * r + oz * r * 0.65)),
        ])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            try:
                f = bm.faces.new((a[k], a[nk], b[nk], b[k]))
                f.smooth = False
            except ValueError:
                pass


def _ring_band(mat, tx: float, tz: float, y: float, half_w: float, angle: float,
               band_h: float, segs: int = 24, power: float = 3.2) -> None:
    """Thin flat architectural spandrel band lofted directly around the twisted perimeter."""
    r0 = _superellipse_ring(tx, tz, y, half_w, angle, segs=segs, power=power)
    r1 = _superellipse_ring(tx, tz, y + band_h, half_w, angle, segs=segs, power=power)
    _loft_rings(mat, [r0, r1], cap_bottom=False, cap_top=False, smooth=True)


def _twist_profile(t: float, twist_sign: float) -> tuple[float, float]:
    """SOM Greenland Central Plaza 303: smooth 45-degree helical twist with gentle taper."""
    smooth_t = 0.25 * t + 0.75 * (t * t * (3.0 - 2.0 * t))
    angle = twist_sign * math.radians(45.0) * smooth_t
    # Subtle lower waist fullness tapering gracefully toward the porous crown.
    half_w = 10.6 - 1.9 * (t ** 1.25) + 0.45 * math.sin(t * math.pi)
    return half_w, angle


def build_tower(tx: float, tz: float = -2.0, twist_sign: float = 1.0) -> None:
    """Build one SOM-inspired 303 m twisting cold-bent glass tower with porous angled crown."""
    y0 = 18.4
    shaft_top = 264.0
    crown_top = 303.0
    segs = 32
    levels = 28

    # ---------- main twisting glass shaft ----------
    glass_rings = []
    for li in range(levels + 1):
        t = li / levels
        y = y0 + (shaft_top - y0) * t
        hw, ang = _twist_profile(t, twist_sign)
        glass_rings.append(_superellipse_ring(tx, tz, y, hw, ang, segs=segs, power=3.2))
    _loft_rings(MAT_TOWER_GLASS, glass_rings, cap_bottom=True, cap_top=True, smooth=True)

    # ---------- glazed podium lobby collar ----------
    collar_ring_0 = _superellipse_ring(tx, tz, 18.6, 11.4, 0.0, segs=24, power=3.4)
    collar_ring_1 = _superellipse_ring(tx, tz, 22.8, 11.1, 0.02 * twist_sign, segs=24, power=3.4)
    _loft_rings(MAT_GLASS_PALE, [collar_ring_0, collar_ring_1], cap_bottom=False, cap_top=True, smooth=True)
    _ring_band(MAT_BAND, tx, tz, 22.7, 11.2, 0.02 * twist_sign, 0.52, segs=24, power=3.4)

    # ---------- horizontal floor spandrel bands following the twist ----------
    for f in range(1, 56):
        fy = y0 + f * 4.4
        if fy >= shaft_top - 2.0:
            break
        t = (fy - y0) / (shaft_top - y0)
        hw, ang = _twist_profile(t, twist_sign)
        is_mech = any(abs(fy - m) < 3.0 for m in (82.0, 146.0, 210.0))
        if is_mech:
            continue
        _ring_band(MAT_SPANDREL, tx, tz, fy, hw + 0.08, ang, 0.36, segs=24, power=3.2)

    # ---------- recessed double-height mechanical / refuge collars ----------
    for my in (82.0, 146.0, 210.0):
        t0 = (my - y0) / (shaft_top - y0)
        t1 = (my + 3.8 - y0) / (shaft_top - y0)
        hw0, a0 = _twist_profile(t0, twist_sign)
        hw1, a1 = _twist_profile(t1, twist_sign)
        r0 = _superellipse_ring(tx, tz, my, hw0 + 0.22, a0, segs=28, power=3.2)
        r1 = _superellipse_ring(tx, tz, my + 3.8, hw1 + 0.22, a1, segs=28, power=3.2)
        _loft_rings(MAT_GLASS_DARK, [r0, r1], cap_bottom=True, cap_top=True, smooth=True)
        _ring_band(MAT_BAND, tx, tz, my - 0.1, hw0 + 0.26, a0, 0.42, segs=24, power=3.2)
        _ring_band(MAT_BAND, tx, tz, my + 3.55, hw1 + 0.26, a1, 0.42, segs=24, power=3.2)

    # ---------- helical continuous silver mullions & corner ridge seams ----------
    fin_indices = list(range(0, segs, 4))
    for fi in fin_indices:
        is_corner = fi in (4, 12, 20, 28)
        pts = []
        for li in range(0, levels + 1, 2):
            t = li / levels
            y = y0 + (shaft_top - y0) * t
            hw, ang = _twist_profile(t, twist_sign)
            ring = _superellipse_ring(tx, tz, y, hw + (0.28 if is_corner else 0.14), ang, segs=segs, power=3.2)
            pts.append(ring[fi])
        _ribbon_along(MAT_FIN, pts, 0.34 if is_corner else 0.16, axis_center=(tx, tz))
        # Signature cool-ice LED vertical light fins along the 4 helical corner ridges
        if is_corner:
            lpts = []
            for li in range(0, levels + 1, 4):
                t = li / levels
                y = y0 + (shaft_top - y0) * t
                hw, ang = _twist_profile(t, twist_sign)
                ring = _superellipse_ring(tx, tz, y, hw + 0.44, ang, segs=segs, power=3.2)
                lpts.append(ring[fi])
            _ribbon_along(MAT_SHAFT_GLOW, lpts, 0.14, axis_center=(tx, tz))

    # ---------- porous wind-optimized crown (264 m -> 303 m) ----------
    base_hw, base_ang = _twist_profile(1.0, twist_sign)
    # Recessed dark-blue glass inner core (set cleanly inside the luminous outer glass fins)
    core_top = 294.0
    core_r0 = _superellipse_ring(tx, tz, shaft_top, base_hw * 0.88, base_ang, segs=24, power=3.2)
    core_r1 = _superellipse_ring(tx, tz, core_top, base_hw * 0.72, base_ang + 0.12 * twist_sign, segs=24, power=3.2)
    _loft_rings(MAT_TOWER_GLASS, [core_r0, core_r1], cap_bottom=True, cap_top=True, smooth=True)

    # Outer luminous glass screen fins tapering smoothly up to 303 m (porous SOM wind crown)
    crown_levels = 4
    crown_segs = 20
    for fi in range(crown_segs):
        th = (fi / crown_segs) * math.pi * 2.0
        # Leave signature tall recessed vertical notch on front face (+z)
        if abs(math.sin(th) - 1.0) < 0.10:
            continue
        is_ridge = fi in (2, 7, 12, 17)
        pts = []
        for li in range(crown_levels + 1):
            u = li / crown_levels
            crest = 303.0 - 3.6 * (abs(math.cos(th)) ** 1.6)
            y = shaft_top + (crest - shaft_top) * u
            hw = base_hw * (1.0 - 0.18 * (u ** 1.15))
            ang = base_ang + 0.14 * twist_sign * u
            ring = _superellipse_ring(tx, tz, y, hw, ang, segs=crown_segs, power=3.2)
            pts.append(ring[fi])
        _ribbon_along(MAT_GLASS_PALE if not is_ridge else MAT_FIN, pts, 0.44 if is_ridge else 0.36, axis_center=(tx, tz))
        if is_ridge:
            _ribbon_along(MAT_CROWN_GLOW, pts[1:], 0.20, axis_center=(tx, tz))

    # Crown horizontal louver bands + glowing gold rim
    for u in (0.18, 0.44, 0.70, 0.92):
        y = shaft_top + (300.0 - shaft_top) * u
        hw = base_hw * (1.0 - 0.18 * (u ** 1.15))
        ang = base_ang + 0.14 * twist_sign * u
        _ring_band(MAT_BAND if u < 0.8 else MAT_CROWN_GLOW, tx, tz, y, hw + 0.12, ang,
                   0.42 if u < 0.8 else 0.65, segs=24, power=3.2)

    # Flush glowing gold "绿地" signage band curved around the upper shaft face (no protruding ears!)
    for zf in (-1.0, 1.0):
        # Match _superellipse_ring rotation: (lx*ca - lz*sa, lx*sa + lz*ca)
        ca, sa = math.cos(base_ang), math.sin(base_ang)
        lx, lz = 0.0, zf * (base_hw + 0.32)
        px = tx + lx * ca - lz * sa
        pz = tz + lx * sa + lz * ca
        # Tangent along local +x is (ca, sa) in (x, z) -> Blender Z yaw is -base_ang
        box(MAT_NAVY, 5.8, 2.8, 0.28, px, 256.5, pz, -base_ang)
        for k in (-1.45, 1.45):
            ox = px + k * ca
            oz = pz + k * sa
            box(MAT_CROWN_GLOW, 1.8, 1.7, 0.36, ox, 257.05, oz, -base_ang)

    # Subtle twin beacon caps right at 303.0 m
    for sgn in (-1.0, 1.0):
        ang_top = base_ang + 0.14 * twist_sign
        bx = tx + math.cos(ang_top) * sgn * 3.0
        bz = tz + math.sin(ang_top) * sgn * 3.0
        cyl(MAT_FIN, 0.08, 0.14, 1.4, 6, bx, 301.3, bz)
        sphere(MAT_RED, 0.26, bx, 302.72, bz, 1)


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
                cz = -16.0 + k * 2.8
                sphere(MAT_LEAF, 0.38, gx, 1.10, cz, 1, 1.22, 0.72, 1.14)
                sphere(MAT_LEAF, 0.26, gx + 0.32, 1.18, cz + 0.28, 1, 1.05, 0.78, 1.0)
                sphere(MAT_LEAF, 0.26, gx - 0.30, 1.16, cz - 0.26, 1, 1.05, 0.78, 1.0)
                if k % 2 == 0:
                    sphere(MAT_RED if sx > 0 else MAT_GOLD, 0.095, gx + 0.22, 1.38, cz + 0.16, 1)

    # ---------- podium mall (horizontal stone louver bands + ribbon windows) ----------
    # Rounded sweeping lower shell keeping exact 64 x 18 x 44 collider alignment
    podium_r0 = _superellipse_ring(0.0, -2.0, 0.4, 1.0, 0.0, segs=32, power=5.0)
    def _rect_super(y: float, sx: float, sz: float, power: float = 6.0):
        exp = 2.0 / power
        pts = []
        for i in range(36):
            th = (i / 36.0) * math.pi * 2.0
            ct, st = math.cos(th), math.sin(th)
            pts.append((math.copysign(abs(ct) ** exp, ct) * sx, y, -2.0 + math.copysign(abs(st) ** exp, st) * sz))
        return pts
    _loft_rings(MAT_MALL_GLASS, [_rect_super(0.4, 31.8, 21.8), _rect_super(18.4, 31.8, 21.8)],
                cap_bottom=False, cap_top=True, smooth=True)
    # Horizontal projecting warm light-stone louver bands alternating with dark ribbon glass
    for by in (4.8, 9.2, 13.6, 17.8):
        b0 = _rect_super(by, 32.35, 22.35)
        b1 = _rect_super(by + 1.15, 32.35, 22.35)
        _loft_rings(MAT_STONE, [b0, b1], cap_bottom=True, cap_top=True, smooth=True)
        g0 = _rect_super(by - 0.16, 32.2, 22.2)
        g1 = _rect_super(by + 0.08, 32.2, 22.2)
        _loft_rings(MAT_STONE_D, [g0, g1], cap_bottom=False, cap_top=False, smooth=True)
    # Slim vertical mullions across the dark horizontal ribbon glass
    for zf in (-1, 1):
        zfz = -2.0 + zf * 22.0
        for i in range(16):
            gx = -28.0 + i * 3.73
            box(MAT_FIN, 0.24, 17.8, 0.22, gx, 0.5, zfz + zf * 0.08)
    for sx in (-1, 1):
        sxs = sx * 32.0
        for i in range(10):
            gz = -20.0 + i * 4.0
            box(MAT_FIN, 0.22, 17.8, 0.24, sxs + sx * 0.08, 0.5, gz)
    # Warm lit retail storefronts at ground level
    for i in range(-3, 4):
        if abs(i) <= 1:
            continue
        box(MAT_CROWN_GLOW if i % 2 == 0 else MAT_GLASS_DARK, 3.8, 3.0, 0.16, i * 7.8, 1.0, 19.95)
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
            # Sleek low rooftop garden planter mounds & subtle warm roof bollards (replacing tiny lollipop trees)
            box(MAT_STONE_D, 2.8, 0.35, 3.6, sx * 24.5, 19.95, bz)
            sphere(MAT_HEDGE, 0.85, sx * 24.5, 20.55, bz - 0.65, 2, 1.15, 0.58, 1.05)
            sphere(MAT_LEAF, 0.72, sx * 24.5 + sx * 0.15, 20.48, bz + 0.75, 2, 1.05, 0.52, 1.0)
            cyl(MAT_INK, 0.08, 0.1, 0.9, 6, sx * 28.4, 19.95, bz)
            sphere(MAT_CROWN_GLOW, 0.13, sx * 28.4, 20.92, bz, 1)
    # entrance canopy, signs, steps, carpet and urns
    box(MAT_GOLD, 26.0, 1.0, 7.0, 0.0, 8.2, 22.6)
    box(MAT_CROWN_GLOW, 26.2, 0.16, 0.22, 0.0, 8.06, 26.15)
    for sx in (-1, 1):
        box(MAT_CROWN_GLOW, 0.22, 0.16, 6.6, sx * 13.08, 8.06, 22.6)
    box(MAT_GLASS_DARK, 20.0, 4.4, 0.4, 0.0, 2.6, 20.05)
    for k in range(-4, 5):
        box(MAT_GOLD, 0.16, 4.2, 0.46, k * 2.2, 2.7, 20.1)
    box(MAT_NAVY, 11.0, 2.2, 0.4, 0.0, 12.4, 20.3)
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

    # ---------- twin 303 m mirror-twisting towers ----------
    for sx in (-1, 1):
        build_tower(sx * 15.2, -2.0, twist_sign=float(sx))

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
        # benches on the open plaza band between the podium wall (|x| ~ 32) and the planters (x = +-39)
        for pz in (6.0, 15.0):
            box(MAT_WOOD, 3.0, 0.18, 0.9, sx * 34.2, 0.95, pz)
            box(MAT_WOOD, 3.0, 0.55, 0.14, sx * 34.2, 1.1, pz - 0.42)
            for lx in (-1.2, 1.2):
                box(MAT_INK, 0.16, 0.55, 0.75, sx * 34.2 + lx, 0.4, pz)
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
    uv_tiles = {
        "tower_glass": 15.0,
        "plaza_stone": 12.0,
        "pier_stone": 7.0,
    }
    pbr_textures.wire_pbr_maps(MAT_TOWER_GLASS, pbr_textures.make_curtain_wall_maps(128, include_norm=True), normal_strength=0.55)
    pbr_textures.wire_pbr_maps(
        MAT_PLAZA,
        pbr_textures.make_ashlar_stone_maps(
            128, base_rgb=(220, 212, 195), tag="gl_plaza", rows_n=8, cols_n=8,
            include_norm=False, speckle=False,
        ),
    )
    pbr_textures.wire_pbr_maps(
        MAT_STONE,
        pbr_textures.make_panel_facade_maps(128, base_rgb=(220, 212, 196), tag="gl_podium", rows_n=4, cols_n=4, include_norm=False),
    )
    total_tris = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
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
        export_texcoords=True,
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
