"""Build 滕王阁 (Tengwang Pavilion) as a compressed GLB hero asset inside Blender.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender/build_tengwangge.py

Coordinates follow the game convention (metres, +y up, +z front) and are converted to
Blender's Z-up frame before bmesh creation. Layout follows the real OSM footprint of the
scenic area (anchor lat 28.684023, lon 115.875613; +x east, +z south, main axis 17 deg
south of east): 56 m terrace, main tower + east plaza + 25 reconstructed street shops +
east gate/paifang + south marble archway + north garden halls + Jiuqu bridge.
"""


from __future__ import annotations

import json
import math
import os
import sys

import bmesh  # pyright: ignore[reportMissingImports]
import bpy  # pyright: ignore[reportMissingImports]
from mathutils import Matrix, Vector  # pyright: ignore[reportMissingImports]

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "public", "models", "lm_tengwangge.glb")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pbr_textures  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_value: int) -> tuple[float, float, float]:
    r = ((hex_value >> 16) & 255) / 255.0
    g = ((hex_value >> 8) & 255) / 255.0
    b = (hex_value & 255) / 255.0
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
    return (float(lin[0]), float(lin[1]), float(lin[2]))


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


MAT_STONE = material("stone_warm", 0xD8D0C0, roughness=0.86)
MAT_STONE_LIGHT = material("stone_light", 0xECE5D6, roughness=0.84)
MAT_STONE_TRIM = material("stone_trim", 0xC4B9A6, roughness=0.88)
MAT_STONE_DARK = material("stone_dark", 0x9C9384, roughness=0.90)
MAT_WALL = material("wall_red", 0xC83E26, roughness=0.62)
MAT_COLUMN = material("column_red", 0xBA2D1A, roughness=0.40)
MAT_LATTICE = material("lattice_dark", 0x5E2014, roughness=0.62)
MAT_WOOD_RED = material("wood_red", 0xA8301E, roughness=0.56)
MAT_BALCONY = material("balcony_cream", 0xF2E8D2, roughness=0.72)
MAT_WHITE = material("balustrade_white", 0xF4EEE0, roughness=0.80)
MAT_ROOF = material("roof_green", 0x157A66, roughness=0.28, metallic=0.10)
MAT_ROOF_LIGHT = material("roof_green_light", 0x2FA58A, roughness=0.24, metallic=0.12)
MAT_ROOF_DARK = material("roof_green_dark", 0x0C4A3F, roughness=0.40, metallic=0.06)
MAT_RIDGE = material("roof_ridge_gold", 0xF4C244, roughness=0.28, metallic=0.48)
MAT_FRIEZE = material("frieze_teal", 0x1D6E7A, roughness=0.52)
MAT_GOLD = material("gold", 0xF6C64A, roughness=0.26, metallic=0.55)
MAT_BRONZE = material("bronze", 0x8A6A3A, roughness=0.45, metallic=0.55)
MAT_PLAQUE = material("plaque_blue", 0x122A54, roughness=0.62, metallic=0.05)
MAT_GLASS_DARK = material("window_dark", 0x3D2118, roughness=0.35)
MAT_GLASS_WARM = material("window_warm", 0xE89B42, roughness=0.38, emission=0xFFB84D, emission_strength=0.85)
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
    if max(rt, rb) <= 0.32 and seg > 6:
        seg = 6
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
    if r <= 0.35 and subdiv > 0:
        subdiv = 0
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


def add_uv_quad(
    mat: bpy.types.Material,
    pts: list[tuple[float, float, float]],
    uvs: list[tuple[float, float]],
    smooth: bool = False,
) -> None:
    """Append a quad with explicit UVMap coordinates (used for calligraphy plaque atlas)."""
    bm = bm_for(mat)
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    bv = [bm.verts.new(to_bl(*v)) for v in pts]
    try:
        f = bm.faces.new(bv)
        f.smooth = smooth
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
    except ValueError:
        pass


# ---------- curved roofs ----------

GABLE_INSET = 0.34


def roof_pt(W: float, D: float, H: float, lift: float, curve: float, face: str, t: float, s: float, gable: float = 0.0) -> tuple[float, float, float]:
    hw, hd = W / 2.0, D / 2.0
    inset = min(hd * t, gable * hd) if gable > 0.0 else hd * t
    xh = hw - inset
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
    gable: float = 0.0,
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
    hw, hd = W / 2.0, D / 2.0
    g_inset = gable * hd if gable > 0.0 else 0.0
    t_side = min(1.0, gable) if gable > 0.0 else 1.0
    rl_gable = max(0.05, hw - g_inset)
    N, M = 5, 6
    faces_spec = ("front", "back", "left", "right")
    # smooth glazed roof sheets
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for face in faces_spec:
        base = len(verts)
        t_max = t_side if (gable > 0.0 and face in ("left", "right")) else 1.0
        for i in range(N + 1):
            t = t_max * i / N
            for j in range(M + 1):
                s = (j / M) * 2.0 - 1.0
                verts.append(roof_pt(W, D, H, lift, curve, face, t, s, gable))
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
                p = roof_pt(W, D, H, lift, curve, face, 0.0, s, gable)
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
            w_half = 0.072 if face in ("front", "back") else 0.090
            t_lo, t_hi = 0.04, 0.93
            if gable > 0.0:
                if face in ("left", "right"):
                    t_hi = min(t_hi, t_side - 0.02)
                else:
                    t_lo = max(t_lo, min(t_side, (hw - rl_gable / max(0.05, abs(s0))) / max(1e-6, hd)))
            if t_hi - t_lo < 0.08:
                continue
            rverts: list[tuple[float, float, float]] = []
            rfaces: list[tuple[int, ...]] = []
            steps = 3
            for i in range(steps + 1):
                t = t_lo + (t_hi - t_lo) * i / steps
                for ds in (-w_half, w_half):
                    p = roof_pt(W, D, H, lift, curve, face, t, s0 + ds, gable)
                    px, py, pz = p
                    if face == "front":
                        pz -= 0.08
                    elif face == "back":
                        pz += 0.08
                    elif face == "left":
                        px -= 0.08
                    else:
                        px += 0.08
                    rverts.append((px, py + 0.10, pz))
            for i in range(steps):
                a = i * 2
                b = a + 1
                c = a + 2
                d = c + 1
                rfaces.append((a, c, b))
                rfaces.append((b, c, d))
            add_local_mesh(light_mat, rverts, rfaces, x0, y0, z0, yaw, smooth=False)

    # main ridge
    rl = rl_gable if gable > 0.0 else max(0.0, hw - hd)
    if ridges:
        if rl > 0.3:
            p0 = xf_yaw((-rl, H + 0.16, 0.0), x0, y0, z0, yaw)
            p1 = xf_yaw((rl, H + 0.16, 0.0), x0, y0, z0, yaw)
            beam(ridge_mat, p0, p1, 0.3, 6)
            if finials:
                for sx in (-1, 1):
                    pt = xf_yaw((sx * rl, H + 0.4, 0.0), x0, y0, z0, yaw)
                    sphere(metal_mat, 0.34, pt[0], pt[1], pt[2], 1)
        else:
            top = xf_yaw((0.0, H + 0.2, 0.0), x0, y0, z0, yaw)
            sphere(metal_mat, 0.34, top[0], top[1], top[2], 1)

    if hip_ridges:
        t_top = t_side if gable > 0.0 else 1.0
        for sx in (-1, 1):
            for zf in (-1, 1):
                pts = []
                for i in range(4):
                    t = t_top * (1.0 - i / 3.0)
                    p = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", t, sx, gable)
                    if i == 0:
                        p = (p[0], p[1] + 0.16, p[2])
                    pts.append(xf_yaw((p[0], p[1] + 0.12, p[2]), x0, y0, z0, yaw))
                # upturned eave horn tapering cleanly to a sharp Song flying-eave tip (no toy sphere)
                corner_local = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", 0.0, sx, gable)
                horn_local = (corner_local[0] + sx * 1.15, corner_local[1] + 0.92, corner_local[2] + zf * 0.92)
                pts.append(xf_yaw(horn_local, x0, y0, z0, yaw))
                for i in range(len(pts) - 1):
                    r_seg = 0.19 if i < len(pts) - 2 else 0.12
                    beam(light_mat, pts[i], pts[i + 1], r_seg, 5)
                # small delicate gilded finial cap aligned with the swept horn tip
                tip = pts[-1]
                tip_up = xf_yaw((horn_local[0] + sx * 0.22, horn_local[1] + 0.24, horn_local[2] + zf * 0.18), x0, y0, z0, yaw)
                beam(metal_mat, tip, tip_up, 0.07, 4)
                # ridge beasts stepping down the hip near the eave
                if ornaments and ornament_scale >= 0.8:
                    for step in range(3):
                        bt = 0.10 + step * 0.075
                        bp = roof_pt(W, D, H, lift, curve, "front" if zf < 0 else "back", bt, sx, gable)
                        bpw = xf_yaw((bp[0] * 0.985, bp[1] + 0.38, bp[2] * 1.005), x0, y0, z0, yaw)
                        sphere(dark_mat, 0.16, bpw[0], bpw[1], bpw[2], 1, 1.0, 0.9, 1.0)
                # wind bell beneath the upturned corner
                if ornaments:
                    bell = xf_yaw((corner_local[0] + sx * 0.55, corner_local[1] - 0.1, corner_local[2] + zf * 0.4), x0, y0, z0, yaw)
                    cyl(metal_mat, 0.16, 0.28, 0.42, 6, bell[0], bell[1] - 0.8, bell[2])
                    sphere(metal_mat, 0.13, bell[0], bell[1] - 0.92, bell[2], 1)

    if gable > 0.0:
        # hip-and-gable (xieshan): red shan-hua gable walls with hanging fish and bargeboards
        z_g = hd * (1.0 - t_side)
        y_base = H * (t_side ** curve)
        y_edge = y_base + lift * ((1.0 - t_side) ** 2)
        samples = 6
        for sx in (-1, 1):
            gx = sx * (rl_gable + 0.015)
            gverts: list[tuple[float, float, float]] = []
            for i in range(samples + 1):
                s = -1.0 + 2.0 * i / samples
                zz = s * z_g
                yy = y_base + lift * ((1.0 - t_side) ** 2) * (abs(s) ** 3)
                gverts.append((gx, yy + 0.02, zz))
            gverts.append((gx, H - 0.02, 0.0))
            apex = len(gverts) - 1
            gfaces = [(i, i + 1, apex) for i in range(samples)]
            add_local_mesh(MAT_WALL, gverts, gfaces, x0, y0, z0, yaw)
            for zf2 in (-1, 1):
                e0 = xf_yaw((gx, y_edge + 0.08, zf2 * z_g), x0, y0, z0, yaw)
                e1 = xf_yaw((gx, H + 0.16, 0.0), x0, y0, z0, yaw)
                beam(light_mat, e0, e1, 0.15, 4)
            b0 = xf_yaw((gx, y_edge + 0.1, -z_g), x0, y0, z0, yaw)
            b1 = xf_yaw((gx, y_edge + 0.1, z_g), x0, y0, z0, yaw)
            beam(ridge_mat, b0, b1, 0.17, 4)
            lx = gx + sx * 0.08
            leaf = [
                (lx, H - 0.15, 0.0),
                (lx + sx * 0.05, H - 0.65, 0.42),
                (lx + sx * 0.05, H - 1.25, 0.3),
                (lx + sx * 0.05, H - 1.62, 0.0),
                (lx + sx * 0.05, H - 1.25, -0.3),
                (lx + sx * 0.05, H - 0.65, -0.42),
            ]
            add_local_mesh(MAT_BALCONY, leaf, [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)], x0, y0, z0, yaw)
            # Signature three vertically stacked golden circular medallions inside the xieshan gable (山花三金环)
            if ornament_scale >= 0.9 and H >= 4.8:
                mh = H - y_edge
                for mi in range(3):
                    my = y_edge + mh * (0.28 + mi * 0.24)
                    mp = xf_yaw((gx + sx * 0.14, my, 0.0), x0, y0, z0, yaw)
                    sphere(metal_mat, 0.44 - mi * 0.04, mp[0], mp[1], mp[2], 1, 0.24, 1.0, 1.0)
                    sphere(dark_mat, 0.22 - mi * 0.02, mp[0] + sx * 0.05, mp[1], mp[2], 0, 0.20, 1.0, 1.0)
    return H


def chiwen(x: float, y: float, z: float, direction: float, scale: float) -> None:
    """Sculpted Song-style glazed emerald-and-gold ridge dragon-fish finial (鸱吻)."""
    pts = [
        (x, y + 0.14, z),
        (x + direction * 0.44 * scale, y + 0.72 * scale, z),
        (x + direction * 0.24 * scale, y + 1.52 * scale, z),
        (x - direction * 0.46 * scale, y + 2.24 * scale, z),
        (x - direction * 1.08 * scale, y + 1.88 * scale, z),
        (x - direction * 0.88 * scale, y + 1.32 * scale, z),
    ]
    for i in range(len(pts) - 1):
        rad = (0.34 - i * 0.03) * scale
        beam(MAT_ROOF_LIGHT, pts[i], pts[i + 1], rad, 7)
    # Golden dorsal crest spine & mouth collar
    for i in range(len(pts) - 2):
        ax, ay, az = pts[i]
        bx, by, bz = pts[i + 1]
        beam(MAT_GOLD, (ax - direction * 0.16 * scale, ay + 0.12 * scale, az),
             (bx - direction * 0.16 * scale, by + 0.14 * scale, bz), 0.12 * scale, 5)
    sphere(MAT_ROOF_LIGHT, 0.48 * scale, x + direction * 0.34 * scale, y + 0.94 * scale, z, 1, 1.05, 1.18, 0.92)
    sphere(MAT_GOLD, 0.14 * scale, x + direction * 0.62 * scale, y + 1.08 * scale, z + 0.34 * scale, 1)
    sphere(MAT_GOLD, 0.14 * scale, x + direction * 0.62 * scale, y + 1.08 * scale, z - 0.34 * scale, 1)
    boxc(MAT_RIDGE, 1.05 * scale, 0.28 * scale, 0.76, x, y + 0.1, z)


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


def balustrade_rect(w: float, d: float, y: float, h: float = 0.98, x0: float = 0.0, z0: float = 0.0, skip_front: bool = False, wood: bool = False) -> None:
    rail_mat = MAT_WOOD_RED if wood else MAT_WHITE
    post_mat = MAT_COLUMN if wood else MAT_WHITE
    cap_mat = MAT_WOOD_RED if wood else MAT_STONE_LIGHT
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
                boxc(rail_mat, length, thick, deep, cx, y + ry, cz)
            else:
                boxc(rail_mat, deep, thick, length, cx, y + ry, cz)
        posts = max(2, int(round(length / 2.5)) + 1)
        for i in range(posts):
            t = i / (posts - 1)
            px = x_a + (x_b - x_a) * t
            pz = z_a + (z_b - z_a) * t
            box(post_mat, 0.28, h, 0.28, px, y, pz)
            box(cap_mat, 0.38, 0.14, 0.38, px, y + h, pz)
            if not wood:
                sphere(MAT_GOLD, 0.1, px, y + h + 0.24, pz, 1)
        slats = max(3, int(round(length / 1.05)))
        for i in range(1, slats):
            t = i / slats
            px = x_a + (x_b - x_a) * t
            pz = z_a + (z_b - z_a) * t
            if horizontal:
                box(rail_mat, 0.14, h - 0.22, 0.16, px, y + 0.28, pz)
            else:
                box(rail_mat, 0.16, h - 0.22, 0.14, px, y + 0.28, pz)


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
    cyl(MAT_STONE_DARK, r * 1.55, r * 1.7, 0.34, 8, x, y, z)
    cyl(MAT_STONE_LIGHT, r * 1.45, r * 1.5, 0.16, 8, x, y + 0.34, z)
    cyl(MAT_COLUMN, r * 0.86, r, h - 0.5, 8, x, y + 0.5, z)
    cyl(MAT_GOLD, r * 1.08, r * 1.02, 0.18, 8, x, y + h - 0.16, z)


def bracket_row(x0: float, z0: float, length: float, y: float, count: int, along_x: bool = True, outward: float = 1.0) -> None:
    for i in range(count + 1):
        t = i / max(1, count)
        if along_x:
            bx, bz = x0 - length / 2.0 + length * t, z0
        else:
            bx, bz = x0, z0 - length / 2.0 + length * t
        # Crisp 3-step Song-style dougong bracket cluster (斗拱) catching light under deep eaves
        if along_x:
            box(MAT_BALCONY, 0.58, 0.26, 0.56, bx, y, bz)
            box(MAT_CAIHUA_BLUE, 1.18, 0.26, 0.46, bx, y + 0.26, bz + outward * 0.26)
            box(MAT_BALCONY, 0.96, 0.20, 0.52, bx, y + 0.52, bz + outward * 0.48)
            box(MAT_GOLD, 0.46, 0.22, 0.42, bx, y + 0.72, bz + outward * 0.60)
        else:
            box(MAT_BALCONY, 0.56, 0.26, 0.58, bx, y, bz)
            box(MAT_CAIHUA_BLUE, 0.46, 0.26, 1.18, bx + outward * 0.26, y + 0.26, bz)
            box(MAT_BALCONY, 0.52, 0.20, 0.96, bx + outward * 0.48, y + 0.52, bz)
            box(MAT_GOLD, 0.42, 0.22, 0.46, bx + outward * 0.60, y + 0.72, bz)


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
    # front & back facades: open colonnade standing proud of recessed lattice bays
    cxs = [-body_w / 2.0 + 0.9 + (i * (body_w - 1.8)) / (cols - 1) for i in range(cols)]
    for zf in (1, -1):
        z_col = zf * (body_d / 2.0 - 0.35)
        z_screen = zf * (body_d / 2.0 - 1.45)
        for cx in cxs:
            column(cx, y, z_col, h, 0.44)
        # painted architrave
        box(MAT_COLUMN, body_w - 0.6, 0.52, 0.60, 0.0, y + h - 0.92, zf * (body_d / 2.0 - 0.38))
        box(MAT_FRIEZE, body_w - 1.2, 0.38, 0.22, 0.0, y + h - 0.54, zf * (body_d / 2.0 - 0.18))
        for k in range(int((body_w - 3.0) / 2.4)):
            bx = -body_w / 2.0 + 1.5 + k * 2.4
            box(MAT_GOLD, 0.62, 0.18, 0.26, bx, y + h - 0.44, zf * (body_d / 2.0 - 0.16))
        # lattice screens between columns (most central bays warmly lit like evening Song lantern glow)
        screen_bottom = y + 0.95
        screen_h = h - 1.85
        for bay in range(cols - 1):
            x_a, x_b = cxs[bay], cxs[bay + 1]
            bay_w = x_b - x_a - 0.95
            cx_bay = (x_a + x_b) / 2.0
            if bay_w < 0.5:
                continue
            mid = (cols - 1) / 2.0
            lit = abs(bay + 0.5 - mid) <= (cols / 2.0 - 0.8)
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
    # side facades: true open colonnade + recessed warm lattice bays (matching front richness)
    side_cols = 5 if index == 0 else 4
    szs = [-body_d / 2.0 + 1.1 + (i * (body_d - 2.2)) / (side_cols - 1) for i in range(side_cols)]
    for sx in (-1, 1):
        x_col = sx * (body_w / 2.0 - 0.35)
        x_screen = sx * (body_w / 2.0 - 1.38)
        for sz_c in szs:
            column(x_col, y, sz_c, h, 0.42)
        box(MAT_COLUMN, 0.58, 0.52, body_d - 0.6, x_col, y + h - 0.92, 0.0)
        box(MAT_FRIEZE, 0.22, 0.38, body_d - 1.2, sx * (body_w / 2.0 - 0.18), y + h - 0.54, 0.0)
        for bay in range(side_cols - 1):
            z_a, z_b = szs[bay], szs[bay + 1]
            bay_d = z_b - z_a - 0.92
            cz_bay = (z_a + z_b) / 2.0
            if bay_d < 0.5:
                continue
            screen_bottom = y + 0.95
            screen_h = h - 1.85
            box(MAT_GLASS_WARM, 0.12, screen_h, bay_d, x_screen, screen_bottom, cz_bay)
            box(MAT_WOOD_RED, 0.22, 0.2, bay_d + 0.2, x_screen + sx * 0.06, screen_bottom - 0.02, cz_bay)
            box(MAT_WOOD_RED, 0.22, 0.2, bay_d + 0.2, x_screen + sx * 0.06, screen_bottom + screen_h - 0.08, cz_bay)
            for k in range(1, 3):
                bz = z_a + 0.46 + (bay_d * k) / 3.0
                box(MAT_LATTICE, 0.16, screen_h - 0.2, 0.10, x_screen + sx * 0.10, screen_bottom + 0.1, bz)
            for k in range(1, 4):
                by = screen_bottom + (screen_h * k) / 4.0
                box(MAT_LATTICE, 0.16, 0.10, bay_d - 0.2, x_screen + sx * 0.10, by, cz_bay)
    # frieze band, bracket sets, eave rafters (椽头) and balcony
    box(MAT_FRIEZE, body_w + 1.15, 0.62, body_d + 1.15, 0.0, y + h + 0.02, 0.0)
    box(MAT_CAIHUA_BLUE, body_w + 1.3, 0.2, body_d + 1.3, 0.0, y + h + 0.34, 0.0)
    # Continuous crimson rafter tails beneath the emerald eaves for strong warm-cool contrast
    for zf in (1, -1):
        rc = max(12, int(roof_w / 2.2))
        for ri in range(rc):
            rx = -roof_w * 0.42 + (roof_w * 0.84 * ri) / max(1, rc - 1)
            box(MAT_COLUMN, 0.20, 0.22, 0.90, rx, y + h + 0.62, zf * (roof_d * 0.42))
    for sx in (-1, 1):
        rc = max(8, int(roof_d / 2.2))
        for ri in range(rc):
            rz = -roof_d * 0.42 + (roof_d * 0.84 * ri) / max(1, rc - 1)
            box(MAT_COLUMN, 0.90, 0.22, 0.20, sx * (roof_w * 0.42), y + h + 0.62, rz)
    bracket_row(0.0, body_d / 2.0 + 0.62, body_w - 0.8, y + h + 0.16, max(6, int(body_w / 2.25)), True, 1.0)
    bracket_row(0.0, -body_d / 2.0 - 0.62, body_w - 0.8, y + h + 0.16, max(6, int(body_w / 2.25)), True, -1.0)
    bracket_row(body_w / 2.0 + 0.62, 0.0, body_d - 0.8, y + h + 0.16, max(4, int(body_d / 2.4)), False, 1.0)
    bracket_row(-body_w / 2.0 - 0.62, 0.0, body_d - 0.8, y + h + 0.16, max(4, int(body_d / 2.4)), False, -1.0)
    box(MAT_WOOD_RED, body_w + 3.9, 0.36, body_d + 3.9, 0.0, y + h - 0.3, 0.0)
    balustrade_rect(body_w + 3.6, body_d + 3.6, y + h + 0.06, 0.94, wood=True)

    # lower skirt eave
    hip_roof(
        body_w + 5.0, body_d + 4.6, 1.15, 0.0, y + max(1.2, h * 0.1), 0.0,
        lift=0.72, curve=1.22, ridges=False, hip_ridges=True, ornaments=True, finials=False,
        rib_front=0, rib_side=0, ornament_scale=0.6,
    )
    # main glazed roof with authentic sweeping Song-style upturned flying eaves
    roof_y = y + h + 0.78
    hip_roof(
        roof_w, roof_d, roof_h, 0.0, roof_y, 0.0,
        lift=min(2.65, roof_h * 0.42), curve=1.34, gable=GABLE_INSET,
        ridges=True, hip_ridges=True, ornaments=True, finials=False,
        rib_front=max(11, int(roof_w / 3.0)), rib_side=max(7, int(roof_d / 3.2)),
    )
    # ridge-end dragon-fish ornaments
    rl = max(0.1, roof_w / 2.0 - GABLE_INSET * roof_d / 2.0)
    for sx in (-1, 1):
        chiwen(sx * rl, roof_y + roof_h - 0.1, 0.0, sx, 1.35 if index == 0 else 1.58 if index == 1 else 1.88)
    return roof_y + roof_h


def lantern(x: float, y: float, z: float, r: float = 0.42, lod: int = 1) -> None:
    sphere(MAT_LANTERN, r, x, y, z, lod, 1.0, 1.1, 1.0)
    cyl(MAT_GOLD, r * 0.5, r * 0.55, 0.16, 6, x, y + r * 0.92, z)
    cyl(MAT_GOLD, r * 0.46, r * 0.5, 0.14, 6, x, y - r * 1.15, z)
    cyl(MAT_INK, 0.035, 0.035, 0.7, 4, x, y + r * 1.45, z)
    cyl(MAT_LANTERN, 0.07, 0.03, 0.5, 4, x, y - r * 1.65, z)


def plaque_uv(y_bottom: float, z_face: float, w: float, h: float, row: int, sides: tuple[int, ...] = (1, -1)) -> None:
    """Real calligraphy plaque quad reading row (0..4) from the 5-band tw_plaques atlas."""
    v1 = 1.0 - row * 0.2
    v0 = v1 - 0.2
    for zf in sides:
        z = zf * (z_face + 0.18)
        box(MAT_GOLD, w + 0.56, h + 0.48, 0.24, 0.0, y_bottom, z)
        qf = z + zf * 0.15
        y0 = y_bottom + 0.24
        y1 = y0 + h
        x0, x1 = -w / 2.0, w / 2.0
        if zf > 0:
            add_uv_quad(
                MAT_PLAQUE,
                [(x0, y0, qf), (x1, y0, qf), (x1, y1, qf), (x0, y1, qf)],
                [(0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1)],
            )
        else:
            add_uv_quad(
                MAT_PLAQUE,
                [(x1, y0, qf), (x0, y0, qf), (x0, y1, qf), (x1, y1, qf)],
                [(0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1)],
            )


def plaque(y_bottom: float, z_face: float, w: float, h: float, glyphs: int, row: int = 0) -> None:
    plaque_uv(y_bottom, z_face, w, h, row)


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
    # front steps, central door and warm eave lights (front is +z)
    for k in range(4):
        box(MAT_STONE_LIGHT if k == 3 else MAT_STONE_TRIM, 4.6, 0.2, 0.55, x, 0.2 * k, z + d / 2 + 2.75 - 0.55 * k)
    for sx in (-1, 1):
        box(MAT_STONE_DARK, 0.5, 0.7, 2.0, x + sx * 2.55, 0.0, z + d / 2 + 1.25)
    for sx in (-1, 1):
        px = x + sx * (w / 2 - 0.52)
        box(MAT_STONE_DARK, 0.14, 0.62, d - 2.2, px, base_y - 0.06, z)
        box(MAT_MARBLE, 0.1, wall_h - 1.0, d - 2.8, px, base_y + 0.62, z)
        box(MAT_LATTICE, 0.14, wall_h * 0.34, d * 0.34, px + sx * 0.08, base_y + 0.62 + (wall_h - 0.6) * 0.42, z)
        box(MAT_GLASS_DARK, 0.15, wall_h * 0.30, d * 0.30, px + sx * 0.09, base_y + 0.62 + (wall_h - 0.6) * 0.44, z)
        for sz in (-1, 1):
            box(MAT_WOOD_RED, 0.16, wall_h - 0.92, 0.2, px + sx * 0.04, base_y + 0.56, z + sz * (d / 2 - 1.25))
        for sz in (-0.4, 0.4):
            box(MAT_WOOD_RED, 0.14, wall_h - 0.98, 0.12, px + sx * 0.05, base_y + 0.6, z + sz * (d - 3.2))
        box(MAT_WOOD_RED, 0.15, 0.12, d - 2.9, px + sx * 0.05, base_y + 0.62 + (wall_h - 1.0) * 0.62, z)
    box(MAT_GLASS_WARM, 2.0, 2.55, 0.14, x, base_y + 0.03, z + d / 2 - 0.3)
    box(MAT_WOOD_RED, 0.12, 2.55, 0.18, x, base_y + 0.03, z + d / 2 - 0.22)
    for sx in (-1, 1):
        box(MAT_WOOD_RED, 0.18, 2.72, 0.24, x + sx * 1.1, base_y, z + d / 2 - 0.24)
        sphere(MAT_LAMP_GLOW, 0.15, x + sx * min(3.0, w * 0.32), base_y + wall_h - 0.35, z + d / 2 + 0.55, 0)
    box(MAT_WOOD_RED, 2.5, 0.22, 0.24, x, base_y + 2.62, z + d / 2 - 0.24)
    return roof_y + roof_h


def lantern_post(x: float, z: float, h: float = 5.4, y0: float = 0.0, r: float = 0.42) -> None:
    cyl(MAT_INK, 0.16, 0.26, 0.36, 8, x, y0, z)
    cyl(MAT_INK, 0.09, 0.14, h, 8, x, y0 + 0.36, z)
    box(MAT_GOLD, 0.9, 0.14, 0.9, x, y0 + h + 0.28, z)
    sphere(MAT_LAMP_GLOW, 0.38, x, y0 + h - 0.1, z, 1)
    lantern(x, y0 + h - 0.95, z, r, lod=1)


def planter_tree(x: float, z: float, scale: float = 1.0) -> None:
    box(MAT_STONE_TRIM, 2.8, 0.55, 2.8, x, 0.0, z)
    box(MAT_STONE_LIGHT, 2.3, 0.25, 2.3, x, 0.55, z)
    box(MAT_TREE, 2.0, 0.18, 2.0, x, 0.8, z)
    cyl(MAT_WOOD_RED, 0.16 * scale, 0.24 * scale, 3.0 * scale, 7, x, 0.85, z)
    sphere(MAT_TREE, 1.55 * scale, x, 4.1 * scale, z, 1, 1.0, 0.82, 1.0)
    sphere(MAT_TREE_LIGHT, 1.1 * scale, x - 0.8 * scale, 4.9 * scale, z + 0.4 * scale, 1, 1.0, 0.8, 1.0)
    sphere(MAT_TREE_LIGHT, 0.95 * scale, x + 0.9 * scale, 4.7 * scale, z - 0.35 * scale, 1, 1.0, 0.82, 1.0)
    sphere(MAT_TREE, 1.0 * scale, x + 0.1 * scale, 5.4 * scale, z + 0.1 * scale, 1, 1.0, 0.8, 1.0)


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


# ---------- layout helpers (v2: real OSM layout) ----------

AXIS_DEG = 17.0
AXIS = -math.radians(AXIS_DEG)          # box yaw: local +x -> main axis (east, 17° south)
FRONT_YAW = math.pi / 2.0 + AXIS        # building yaw: local +z (front) -> main axis
_main_scale_x = 0.72


def ap(s: float, l: float = 0.0) -> tuple[float, float]:
    """Axis coordinates (s along east axis, l lateral) -> game local (x, z)."""
    a = math.radians(AXIS_DEG)
    c, sn = math.cos(a), math.sin(a)
    return (s * c - l * sn, s * sn + l * c)


def transform_all(fn) -> None:
    for bm in BMS.values():
        for v in list(bm.verts):
            gx, gy, gz = v.co.x, v.co.z, -v.co.y
            nx, ny, nz = fn(gx, gy, gz)
            v.co = to_bl(nx, ny, nz)


def place_local(build_fn, cx: float, cz: float, yaw: float = FRONT_YAW, sx: float = 1.0, sz: float = 1.0) -> None:
    global BMS
    main_bms = BMS
    BMS = {}
    try:
        build_fn()
        temp = BMS
    finally:
        BMS = main_bms
    for name, tbm in temp.items():
        out = bm_for(MATERIALS[name])
        tbm.verts.ensure_lookup_table()
        tbm.verts.index_update()
        src = list(tbm.verts)
        dst = []
        for v in src:
            gx, gy, gz = v.co.x, v.co.z, -v.co.y
            nx, _, nz = xf_yaw((gx * sx, gy, gz * sz), cx, 0.0, cz, yaw)
            dst.append(out.verts.new(to_bl(nx, gy, nz)))
        for f in tbm.faces:
            try:
                nf = out.faces.new([dst[fv.index] for fv in f.verts])
                nf.smooth = f.smooth
            except ValueError:
                pass
        tbm.free()


def place_axis(build_fn, s: float, l: float = 0.0, yaw_off: float = 0.0, sx: float = 1.0, sz: float = 1.0) -> tuple[float, float]:
    cx, cz = ap(s, l)
    place_local(build_fn, cx, cz, FRONT_YAW + yaw_off, sx, sz)
    return cx, cz


COLLIDERS: list[dict] = []
SURFACES: list[dict] = []


def surf_platform(s0: float, s1: float, l0: float, l1: float, y: float) -> None:
    x, z = ap((s0 + s1) / 2.0, (l0 + l1) / 2.0)
    SURFACES.append({"type": "platform", "x": round(x, 2), "z": round(z, 2),
                     "w": round(abs(s1 - s0), 2), "d": round(abs(l1 - l0), 2), "yaw": round(AXIS, 4), "y": round(y, 2)})


def surf_ramp(s0: float, s1: float, l0: float, l1: float, y0: float, y1: float) -> None:
    assert s1 > s0
    x, z = ap((s0 + s1) / 2.0, (l0 + l1) / 2.0)
    SURFACES.append({"type": "ramp", "x": round(x, 2), "z": round(z, 2),
                     "w": round(s1 - s0, 2), "d": round(abs(l1 - l0), 2), "yaw": round(AXIS, 4),
                     "y0": round(y0, 2), "y1": round(y1, 2)})


def col_box(x: float, z: float, w: float, d: float, h: float, yaw: float = 0.0) -> None:
    sh: dict = {"shape": "box", "x": round(x, 2), "z": round(z, 2), "w": round(w, 2), "d": round(d, 2), "h": round(h, 2)}
    if yaw:
        sh["yaw"] = round(yaw, 4)
    COLLIDERS.append(sh)


def col_circle(x: float, z: float, r: float, h: float) -> None:
    COLLIDERS.append({"shape": "circle", "x": round(x, 2), "z": round(z, 2), "r": round(r, 2), "h": round(h, 2)})


def gear_roof(W: float, D: float, H: float, x: float, y: float, z: float, yaw: float = AXIS, **kw) -> float:
    kw.setdefault("lift", min(1.7, H * 0.58))
    kw.setdefault("curve", 1.2)
    kw.setdefault("rib_front", max(5, int(W / 2.0)))
    kw.setdefault("rib_side", max(3, int(D / 2.0)))
    return hip_roof(W, D, H, x, y, z, yaw=yaw, **kw)


def sloped_quad(mat: bpy.types.Material, p0, p1, p2, p3) -> None:
    add_mesh(mat, [p0, p1, p2, p3], [(0, 1, 2, 3)])


def medal(mat: bpy.types.Material, r: float, x: float, y: float, z: float, sx: float = 1.0, sy: float = 0.2, sz: float = 1.0) -> None:
    sphere(mat, r, x, y, z, 1, sx, sy, sz)


def east_stairs() -> None:
    """Two-stage 89-step east ascent (48 lower + 41 upper) on the 17° axis."""
    upper_run = 0.30
    lower_run = 0.34
    upper_n, lower_n = 41, 48
    s_top = 22.5
    y_lower_top = 4.0
    y_top = 9.5
    rise_u = (y_top - y_lower_top) / upper_n
    rise_l = y_lower_top / lower_n
    # upper flight (18 m wide) descending east from upper terrace
    for i in range(upper_n):
        top = y_top - rise_u * i
        s = s_top + upper_run * (i + 0.5)
        x, z = ap(s)
        box(MAT_STONE, upper_run + 0.02, top - 3.2, 18.0, x, 3.2, z, AXIS)
    s_land = s_top + upper_run * upper_n
    # solid support under the upper flight + landing
    support_s = (s_top + s_land + 1.3) / 2.0
    x, z = ap(support_s)
    box(MAT_STONE_TRIM, (s_land + 1.3) - s_top, 3.9, 18.6, x, 0.0, z, AXIS)
    x, z = ap(s_land + 0.65)
    box(MAT_STONE_LIGHT, 1.4, 0.16, 18.6, x, y_lower_top, z, AXIS)
    s_low0 = s_land + 1.3
    for i in range(lower_n):
        top = y_lower_top - rise_l * i
        s = s_low0 + lower_run * (i + 0.5)
        x, z = ap(s)
        box(MAT_STONE, lower_run + 0.02, top, 14.0, x, 0.0, z, AXIS)
    s_end = s_low0 + lower_run * lower_n
    # stepped cheek walls along both flights
    for side in (-1, 1):
        for (s0, n, run, b0, t0, wdt) in (
            (s_top, upper_n, upper_run, 4.0, y_top, 18.0),
            (s_low0, lower_n, lower_run, 0.0, y_lower_top, 14.0),
        ):
            for i in range(0, n, 2):
                s = s0 + run * (i + 0.5)
                top = t0 - ((t0 - b0) / n) * i
                x, z = ap(s, side * (wdt / 2.0 + 0.32))
                box(MAT_STONE_TRIM, run * 2.0 + 0.04, top + 0.42, 0.58, x, 0.0, z, AXIS)
        # newel posts at top, landing, bottom + sloped white marble handrails
        for (s, yy, wdt) in ((s_top, y_top, 18.0), (s_land + 0.65, y_lower_top, 18.0), (s_end - 0.1, 0.0, 14.0)):
            x, z = ap(s, side * (wdt / 2.0 + 0.32))
            box(MAT_WHITE, 0.48, 0.92, 0.48, x, yy + 0.42, z, AXIS)
            box(MAT_STONE_LIGHT, 0.62, 0.16, 0.62, x, yy + 1.34, z, AXIS)
            sphere(MAT_GOLD, 0.12, x, yy + 1.62, z, 1)
        for (sa, ya, wa, sb, yb, wb) in (
            (s_top, y_top + 1.08, 18.0, s_land + 0.65, y_lower_top + 1.08, 18.0),
            (s_low0, y_lower_top + 1.08, 14.0, s_end - 0.1, 1.08, 14.0),
        ):
            xa, za = ap(sa, side * (wa / 2.0 + 0.32))
            xb, zb = ap(sb, side * (wb / 2.0 + 0.32))
            beam(MAT_WHITE, (xa, ya, za), (xb, yb, zb), 0.13, 6)
            sphere(MAT_GOLD, 0.15, x, yy + 1.68, z, 1)
    # central ceremonial ramp on the lower flight, with cloud medallions
    ramp_y0, ramp_y1 = 0.22, y_lower_top + 0.18
    a0, b0 = ap(s_low0, -1.9), ap(s_low0, 1.9)
    a1, b1 = ap(s_end, -1.9), ap(s_end, 1.9)
    p0 = (a0[0], ramp_y1, a0[1]); p1 = (b0[0], ramp_y1, b0[1])
    p2 = (b1[0], ramp_y0, b1[1]); p3 = (a1[0], ramp_y0, a1[1])
    add_mesh(MAT_STONE_DARK, [p0, p1, p2, p3,
                              (p0[0], p0[1] - 0.3, p0[2]), (p1[0], p1[1] - 0.3, p1[2]),
                              (p2[0], p2[1] - 0.3, p2[2]), (p3[0], p3[1] - 0.3, p3[2])],
             [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    for i in range(6):
        t = (i + 0.5) / 6.0
        s = s_low0 + (s_end - s_low0) * t
        yy = ramp_y1 + (ramp_y0 - ramp_y1) * t + 0.08
        x, z = ap(s)
        medal(MAT_STONE_LIGHT, 0.62, x, yy, z, 1.0, 0.14, 1.0)
        medal(MAT_GOLD, 0.24, x, yy + 0.06, z, 1.0, 0.22, 1.0)


def bronze_urn(x: float, z: float, y0: float = 0.12, scale: float = 1.0) -> None:
    box(MAT_STONE_DARK, 2.3 * scale, 1.1 * scale, 2.3 * scale, x, y0, z)
    box(MAT_STONE_LIGHT, 1.65 * scale, 1.0 * scale, 1.65 * scale, x, y0 + 1.1 * scale, z)
    box(MAT_STONE_TRIM, 1.9 * scale, 0.18 * scale, 1.9 * scale, x, y0 + 2.1 * scale, z)
    cyl(MAT_BRONZE, 0.88 * scale, 0.55 * scale, 0.95 * scale, 12, x, y0 + 2.28 * scale, z)
    cyl(MAT_BRONZE, 1.02 * scale, 0.82 * scale, 0.22 * scale, 12, x, y0 + 3.23 * scale, z)
    for hx in (-1, 1):
        sphere(MAT_BRONZE, 0.18 * scale, x + hx * 0.94 * scale, y0 + 3.15 * scale, z, 1)
        beam(MAT_BRONZE, (x + hx * 0.96 * scale, y0 + 3.2 * scale, z), (x + hx * 1.1 * scale, y0 + 3.45 * scale, z), 0.08, 5)


def two_eave_pavilion(w: float = 11.5, d: float = 11.5) -> None:
    """Local two-storey pavilion (front +z) for 挹翠亭 / 压江亭 / garden pavilions."""
    box(MAT_STONE_TRIM, w + 1.8, 0.45, d + 1.8, 0.0, 0.0, 0.0)
    box(MAT_STONE_LIGHT, w + 1.1, 0.4, d + 1.1, 0.0, 0.45, 0.0)
    base_y = 0.85
    for cx in (-w / 2 + 0.75, w / 2 - 0.75):
        for cz in (-d / 2 + 0.75, d / 2 - 0.75):
            column(cx, base_y, cz, 4.4, 0.36)
    box(MAT_WALL, w - 3.2, 3.8, d - 3.2, 0.0, base_y, 0.0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(MAT_GLASS_WARM if (sx + sz) % 2 == 0 else MAT_GLASS_DARK,
                1.7, 1.8, 0.15, sx * (w / 2 - 1.9), base_y + 1.1, sz * (d / 2 - 1.55))
            box(MAT_LATTICE, 1.9, 0.12, 0.22, sx * (w / 2 - 1.9), base_y + 1.05, sz * (d / 2 - 1.48))
            box(MAT_LATTICE, 0.12, 1.9, 0.22, sx * (w / 2 - 1.9), base_y + 1.1, sz * (d / 2 - 1.48))
    box(MAT_COLUMN, w - 0.6, 0.42, 0.5, 0.0, base_y + 3.95, d / 2 - 0.4)
    box(MAT_FRIEZE, w - 0.9, 0.3, 0.32, 0.0, base_y + 4.38, d / 2 - 0.28)
    box(MAT_CAIHUA_BLUE, w - 0.6, 0.26, d - 0.6, 0.0, base_y + 4.5, 0.0)
    gear_roof(w + 3.4, d + 3.4, 1.85, 0.0, base_y + 4.85, 0.0, yaw=0.0, rib_front=7, rib_side=6,
              ornaments=False, finials=False)
    # upper storey
    up_y = base_y + 5.25
    box(MAT_BALCONY, w - 1.4, 0.32, d - 1.4, 0.0, up_y, 0.0)
    box(MAT_WALL, w - 4.6, 2.6, d - 4.6, 0.0, up_y + 0.25, 0.0)
    for cx in (-w / 2 + 2.7, w / 2 - 2.7):
        for cz in (-d / 2 + 2.7, d / 2 - 2.7):
            column(cx, up_y + 0.2, cz, 2.75, 0.28)
    for sx, sz, yy in ((0, 1, 1.3), (1, 0, 1.3), (0, -1, 1.3), (-1, 0, 1.3)):
        if sx:
            box(MAT_GLASS_WARM, 0.14, 1.25, 1.8, sx * (w / 2 - 2.35), up_y + 0.8, 0)
            box(MAT_LATTICE, 0.2, 0.12, 2.0, sx * (w / 2 - 2.27), up_y + 0.75, 0)
        else:
            box(MAT_GLASS_WARM if sz > 0 else MAT_GLASS_DARK, 1.8, 1.25, 0.14, 0, up_y + 0.8, sz * (d / 2 - 2.35))
            box(MAT_LATTICE, 2.0, 0.12, 0.2, 0, up_y + 0.75, sz * (d / 2 - 2.27))
    box(MAT_FRIEZE, w - 3.4, 0.3, d - 3.4, 0.0, up_y + 2.78, 0.0)
    box(MAT_CAIHUA_BLUE, w - 3.1, 0.2, d - 3.1, 0.0, up_y + 3.04, 0.0)
    gear_roof(w - 0.6, d - 0.6, 2.3, 0.0, up_y + 3.25, 0.0, yaw=0.0, rib_front=6, rib_side=6,
              ornaments=True, finials=True)
    cyl(MAT_RIDGE, 0.12, 0.3, 1.3, 8, 0.0, up_y + 5.55, 0.0)
    sphere(MAT_GOLD, 0.32, 0.0, up_y + 7.0, 0.0, 2)


def corridor(points: list[tuple[float, float]], width: float = 3.8, h: float = 4.0) -> None:
    """Open covered corridor along a polyline of game local points."""
    for i in range(len(points) - 1):
        x0, z0 = points[i]
        x1, z1 = points[i + 1]
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        if ln < 0.5:
            continue
        ux, uz = dx / ln, dz / ln
        px, pz = -uz, ux
        mx, mz = (x0 + x1) / 2.0, (z0 + z1) / 2.0
        yaw = math.atan2(-uz, ux)
        box(MAT_STONE_LIGHT, ln + 0.2, 0.28, width, mx, 0.02, mz, yaw)
        # columns both sides
        n = max(1, int(round(ln / 4.2)))
        for k in range(n + 1):
            t = k / n
            bx = x0 + dx * t
            bz = z0 + dz * t
            for side in (-1, 1):
                cx = bx + px * side * (width / 2.0 - 0.35)
                cz = bz + pz * side * (width / 2.0 - 0.35)
                mg = min(0.4, 0.4)
                column(cx, 0.3, cz, h, 0.28)
                # thin collider column (walkable interior)
                if k in (0, n) or len(COLLIDERS) < 2000:
                    col_circle(cx, cz, 0.34, h + 0.3)
        # roof strip
        hip_roof(ln + 0.9, width + 1.5, 1.15, mx, 0.3 + h + 0.62, mz, yaw=yaw,
                 lift=0.72, curve=1.2, ridges=True, hip_ridges=True, ornaments=False, finials=False,
                 rib_front=max(3, int(ln / 2.0)), rib_side=2)


def shop_module(w: float, d: float, variant: int = 0) -> None:
    """Local two-storey Song-style street shop (front +z)."""
    bw, bd = w, d
    box(MAT_STONE_TRIM, bw + 0.5, 0.32, bd + 0.5, 0.0, 0.0, 0.0)
    base_y = 0.32
    box(MAT_WALL, bw - 0.9, 4.7, bd - 0.9, 0.0, base_y, 0.0)
    # front columns / bays
    cols_x = [-bw / 2 + 0.42, -bw / 6.0, bw / 6.0, bw / 2 - 0.42]
    for cx in cols_x:
        for sz in (-1, 1):
            column(cx, base_y, sz * (bd / 2 - 0.32), 5.0, 0.27)
    # ground floor shopfront
    for k in range(3):
        xa, xb = cols_x[k], cols_x[k + 1]
        cx = (xa + xb) / 2.0
        bay_w = xb - xa - 0.7
        # door on centre bay, lattice windows on sides
        if k == 1 and variant % 3 != 2:
            box(MAT_GLASS_WARM if variant % 2 == 0 else MAT_GLASS_DARK, bay_w * 0.7, 2.4, 0.12, cx, base_y + 0.12, bd / 2 - 0.58)
            box(MAT_WOOD_RED, 0.14, 2.5, 0.18, cx - bay_w * 0.36, base_y + 0.1, bd / 2 - 0.5)
            box(MAT_WOOD_RED, 0.14, 2.5, 0.18, cx + bay_w * 0.36, base_y + 0.1, bd / 2 - 0.5)
        else:
            box(MAT_GLASS_WARM if (variant + k) % 3 == 0 else MAT_GLASS_DARK, bay_w, 1.55, 0.12, cx, base_y + 0.85, bd / 2 - 0.58)
            for m in range(1, 4):
                box(MAT_LATTICE, 0.09, 1.55, 0.18, cx - bay_w / 2 + bay_w * m / 4, base_y + 0.85, bd / 2 - 0.5)
            box(MAT_LATTICE, bay_w, 0.1, 0.18, cx, base_y + 1.6, bd / 2 - 0.5)
            box(MAT_WOOD_RED, bay_w + 0.15, 0.62, 0.2, cx, base_y + 0.12, bd / 2 - 0.48)
        box(MAT_WOOD_RED, bay_w + 0.2, 0.16, 0.2, cx, base_y + 2.52, bd / 2 - 0.42)
        box(MAT_WOOD_RED, bay_w + 0.2, 0.16, 0.2, cx, base_y + 0.0, bd / 2 - 0.42)
    # frieze between floors + balcony
    box(MAT_COLUMN, bw - 0.5, 0.42, 0.45, 0.0, base_y + 2.72, bd / 2 - 0.38)
    box(MAT_FRIEZE, bw - 0.8, 0.24, 0.24, 0.0, base_y + 3.12, bd / 2 - 0.28)
    box(MAT_BALCONY, bw - 0.9, 0.16, 0.9, 0.0, base_y + 3.36, bd / 2 - 0.15)
    for bx in (-bw / 2 + 0.45, 0.0, bw / 2 - 0.45):
        box(MAT_BALCONY, 0.12, 0.78, 0.12, bx, base_y + 3.5, bd / 2 + 0.2)
    box(MAT_BALCONY, bw - 0.8, 0.12, 0.14, 0.0, base_y + 4.22, bd / 2 + 0.2)
    # upper floor windows
    for k in range(3):
        xa, xb = cols_x[k], cols_x[k + 1]
        cx = (xa + xb) / 2.0
        bay_w = xb - xa - 0.72
        box(MAT_GLASS_WARM if (variant + k) % 4 == 1 else MAT_GLASS_DARK, bay_w, 1.25, 0.12, cx, base_y + 3.72, bd / 2 - 0.6)
        box(MAT_LATTICE, bay_w, 0.09, 0.18, cx, base_y + 4.3, bd / 2 - 0.53)
        box(MAT_LATTICE, 0.09, 1.25, 0.18, cx, base_y + 3.72, bd / 2 - 0.53)
    # side windows / wall bands
    for sx in (-1, 1):
        box(MAT_WOOD_RED, 0.2, 0.22, bd - 1.8, sx * (bw / 2 - 0.4), base_y + 2.75, 0.0)
        for cz in (-bd / 4, bd / 4):
            box(MAT_GLASS_DARK, 0.13, 1.45, 1.7, sx * (bw / 2 - 0.42), base_y + 1.0, cz)
            box(MAT_GLASS_WARM if variant % 5 == 0 else MAT_GLASS_DARK, 0.13, 1.05, 1.5, sx * (bw / 2 - 0.42), base_y + 3.65, cz)
    # eave band + roof
    box(MAT_FRIEZE, bw + 0.55, 0.42, bd + 0.55, 0.0, base_y + 4.72, 0.0)
    box(MAT_CAIHUA_BLUE, bw + 0.72, 0.18, bd + 0.72, 0.0, base_y + 5.06, 0.0)
    braced = max(3, int(bw / 1.9))
    bracket_row(0.0, bd / 2 + 0.25, bw - 0.7, base_y + 4.84, braced, True, 1.0)
    bracket_row(0.0, -bd / 2 - 0.25, bw - 0.7, base_y + 4.84, braced, True, -1.0)
    roof_h = (1.55, 2.0, 2.45, 1.85, 2.2)[variant % 5]
    gear_roof(bw + 1.7, bd + 2.0, roof_h, 0.0, base_y + 5.32, 0.0, yaw=0.0,
              rib_front=max(4, int(bw / 1.6)), rib_side=4, ornaments=False, finials=False,
              lift=min(1.5, roof_h * 0.55), curve=1.2,
              gable=GABLE_INSET if variant in (1, 4) else 0.0,
              roof_mat=MAT_ROOF_DARK if variant == 3 else MAT_ROOF)
    if variant in (2, 4):
        # projecting shopfront eave over the ground floor
        hip_roof(bw * 0.66, 2.4, 0.95, 0.0, base_y + 3.12, bd / 2 + 0.5, yaw=0.0,
                 lift=0.45, curve=1.2, rib_front=4, rib_side=0, ridges=False, hip_ridges=False,
                 ornaments=False, finials=False)
    # hanging lanterns under the eaves
    lantern(-bw / 2 + 1.1, base_y + 3.95, bd / 2 + 0.55, 0.3)
    lantern(bw / 2 - 1.1, base_y + 3.95, bd / 2 + 0.55, 0.3)
    if variant % 3 == 0:
        plaque_at(0.0, base_y + 4.38, bd / 2 + 0.42, min(2.4, bw * 0.42), 0.62, 2 + variant % 2, sides=(1,))
    if variant % 5 in (0, 2):
        aw = bw * 0.58
        amat = MAT_CAIHUA_BLUE if variant % 5 == 2 else MAT_BALCONY
        sloped_quad(amat, (-aw / 2, base_y + 2.6, bd / 2 + 0.42), (aw / 2, base_y + 2.6, bd / 2 + 0.42),
                    (aw / 2, base_y + 2.26, bd / 2 + 1.95), (-aw / 2, base_y + 2.26, bd / 2 + 1.95))
        box(amat, aw + 0.08, 0.26, 0.06, 0.0, base_y + 2.0, bd / 2 + 1.95)
        for ax in (-aw / 2 + 0.12, aw / 2 - 0.12):
            cyl(MAT_WOOD_RED, 0.045, 0.05, 2.16, 5, ax, base_y, bd / 2 + 1.88)
        box(MAT_CAIHUA_BLUE, aw + 0.1, 0.1, 0.12, 0.0, base_y + 2.5, bd / 2 + 0.5)
    else:
        bx = bw / 2 - 0.9
        bz = bd / 2 + 1.08
        cyl(MAT_INK, 0.045, 0.055, 2.12, 5, bx, base_y + 3.18, bz)
        box(MAT_INK, 0.9, 0.06, 0.06, bx - 0.42, base_y + 5.24, bz)
        box(MAT_CAIHUA_BLUE, 0.68, 1.72, 0.07, bx - 0.68, base_y + 3.42, bz)
        box(MAT_GOLD, 0.68, 0.12, 0.09, bx - 0.68, base_y + 5.08, bz)
        box(MAT_GOLD, 0.68, 0.1, 0.09, bx - 0.68, base_y + 3.36, bz)


def garden_hall(w: float, d: float, wall_h: float = 6.8, roof_h: float = 2.5, storeys: int = 1, glyphs: int = 0) -> None:
    small_hall(0.0, 0.0, w, d, wall_h, roof_h)
    if storeys >= 2:
        ybelt = 0.85 + wall_h * 0.52
        box(MAT_FRIEZE, w + 0.35, 0.26, d + 0.35, 0.0, ybelt, 0.0)
        box(MAT_CAIHUA_BLUE, w + 0.5, 0.14, d + 0.5, 0.0, ybelt + 0.26, 0.0)
        box(MAT_BALCONY, w + 0.8, 0.18, d + 0.8, 0.0, ybelt - 0.18, 0.0)
        # balcony balustrade with posts on all sides
        for sz in (-1, 1):
            box(MAT_WHITE, w + 0.78, 0.12, 0.14, 0.0, ybelt + 0.72, sz * (d / 2 + 0.34))
            for k in range(-4, 5):
                box(MAT_WHITE, 0.13, 0.62, 0.13, k * (w + 0.5) / 8.0, ybelt, sz * (d / 2 + 0.34))
        for sx in (-1, 1):
            box(MAT_WHITE, 0.14, 0.12, d + 0.76, sx * (w / 2 + 0.34), ybelt + 0.72, 0.0)
            for k in range(-3, 4):
                box(MAT_WHITE, 0.13, 0.62, 0.13, sx * (w / 2 + 0.34), ybelt, k * (d + 0.5) / 6.0)
    if glyphs:
        plaque_at(0.0, 0.85 + wall_h - 0.75, d / 2 + 1.7, min(3.4, w * 0.38), 0.95, glyphs, sides=(1,))


def garden_tower(w: float, d: float, storeys: int = 3, height: float = 15.0) -> None:
    box(MAT_STONE_TRIM, w + 2.4, 0.55, d + 2.4, 0.0, 0.0, 0.0)
    box(MAT_STONE_LIGHT, w + 1.5, 0.35, d + 1.5, 0.0, 0.55, 0.0)
    y = 0.9
    tier_h = (height - 3.4) / storeys
    for lvl in range(storeys):
        f = 1.0 - 0.18 * lvl
        bw, bd = w * f, d * f
        box(MAT_WALL, bw - 1.4, tier_h * 0.8, bd - 1.4, 0.0, y, 0.0)
        for sx in (-1, 1):
            for sz in (-1, 1):
                column(sx * (bw / 2 - 0.45), y + 0.15, sz * (bd / 2 - 0.45), tier_h * 0.78, 0.28)
        for zf in (-1, 1):
            for k in (-1, 0, 1):
                box(MAT_GLASS_WARM if (k + lvl) % 2 == 0 else MAT_GLASS_DARK,
                    bw * 0.24, tier_h * 0.32, 0.12, k * bw * 0.28, y + tier_h * 0.3, zf * (bd / 2 - 0.68))
                box(MAT_LATTICE, bw * 0.26, 0.09, 0.16, k * bw * 0.28, y + tier_h * 0.3 + tier_h * 0.31, zf * (bd / 2 - 0.6))
        box(MAT_FRIEZE, bw + 0.3, 0.34, bd + 0.3, 0.0, y + tier_h * 0.82, 0.0)
        box(MAT_CAIHUA_BLUE, bw + 0.45, 0.16, bd + 0.45, 0.0, y + tier_h * 0.82 + 0.34, 0.0)
        # balcony rail around each tier
        by = y + tier_h * 0.82
        for sx in (-1, 1):
            box(MAT_WHITE, 0.12, 0.1, bd + 0.7, sx * (bw / 2 + 0.16), by + 0.62, 0.0)
            box(MAT_WHITE, 0.26, 0.12, 0.26, sx * (bw / 2 + 0.16), by + 0.02, 0.0)
        for sz in (-1, 1):
            box(MAT_WHITE, bw + 0.7, 0.1, 0.12, 0.0, by + 0.62, sz * (bd / 2 + 0.16))
            box(MAT_BALCONY, bw + 0.5, 0.14, 0.7, 0.0, by - 0.26, sz * (bd / 2 + 0.12))
        gear_roof(bw + 3.1, bd + 3.1, 1.65, 0.0, y + tier_h * 0.82 + 0.56, 0.0, yaw=0.0,
                  lift=1.2, curve=1.2, rib_front=max(4, int(bw / 1.9)), rib_side=max(3, int(bd / 1.9)),
                  ornaments=lvl == storeys - 1, finials=False)
        y += tier_h + 0.72
    cyl(MAT_RIDGE, 0.12, 0.3, 1.4, 8, 0.0, y - 0.1, 0.0)
    sphere(MAT_GOLD, 0.34, 0.0, y + 1.45, 0.0, 2)
    for k in range(4):
        box(MAT_STONE_LIGHT if k == 3 else MAT_STONE_TRIM, 4.0, 0.2, 0.55, 0.0, 0.18 * k, d / 2 + 2.55 - 0.55 * k)


def garden_stage(w: float = 19.0, d: float = 11.0) -> None:
    box(MAT_STONE_TRIM, w + 2.0, 0.7, d + 2.0, 0.0, 0.0, 0.0)
    box(MAT_STONE_LIGHT, w + 1.2, 0.45, d + 1.2, 0.0, 0.7, 0.0)
    box(MAT_PAVE_DARK, w - 0.8, 0.16, d - 0.6, 0.0, 1.12, 0.4)
    box(MAT_WALL, w - 1.4, 5.2, 0.6, 0.0, 1.15, -d / 2 + 0.5)
    for sx in (-1, 1):
        box(MAT_WALL, 0.55, 4.8, d - 1.4, sx * (w / 2 - 0.45), 1.15, -0.05)
        for k in (-1, 0, 1):
            column(sx * (w / 2 - 0.4), 1.1, k * (d / 2 - 0.8), 5.4, 0.32)
    for cx in (-w / 2 + 0.5, -w / 6.0, w / 6.0, w / 2 - 0.5):
        column(cx, 1.1, d / 2 - 0.55, 5.4, 0.34)
    box(MAT_COLUMN, w - 0.8, 0.46, 0.5, 0.0, 6.1, d / 2 - 0.55)
    box(MAT_FRIEZE, w - 1.0, 0.34, 0.3, 0.0, 6.55, d / 2 - 0.42)
    box(MAT_CAIHUA_BLUE, w - 0.4, 0.24, d - 0.4, 0.0, 6.5, 0.0)
    gear_roof(w + 2.4, d + 2.6, 2.35, 0.0, 6.9, 0.0, yaw=0.0, rib_front=max(7, int(w / 2.0)), rib_side=5)
    plaque_at(0.0, 5.45, d / 2 + 0.36, 3.4, 0.95, 3, sides=(1,))
    for sx in (-1, 1):
        lantern(sx * w * 0.28, 5.4, d / 2 + 0.6, 0.32)
    # painted backdrop screen and side curtains
    bw2 = w * 0.52
    box(MAT_CAIHUA_BLUE, bw2, 3.15, 0.14, 0.0, 2.1, -d / 2 + 0.86)
    box(MAT_GOLD, bw2 + 0.3, 0.12, 0.2, 0.0, 5.25, -d / 2 + 0.86)
    box(MAT_GOLD, bw2 + 0.3, 0.12, 0.2, 0.0, 2.1, -d / 2 + 0.86)
    for sx in (-1, 1):
        box(MAT_FRIEZE, 0.65, 3.25, 0.16, sx * (bw2 / 2 - 0.32), 2.05, -d / 2 + 1.0)
        box(MAT_GOLD, 0.2, 3.2, 0.2, sx * (bw2 / 2 + 0.12), 2.05, -d / 2 + 0.92)
    # front steps and audience court with stone benches
    for k in range(4):
        box(MAT_STONE_LIGHT if k == 3 else MAT_STONE_TRIM, 4.8, 0.22, 0.6, 0.0, 0.28 * k, d / 2 + 2.8 - 0.55 * k)
    box(MAT_PAVE, 17.0, 0.1, 7.4, 0.0, 0.02, d / 2 + 7.4)
    box(MAT_PAVE_DARK, 15.0, 0.06, 5.4, 0.0, 0.1, d / 2 + 7.4)
    for bx in (-5.2, 0.0, 5.2):
        for bz in (d / 2 + 5.2, d / 2 + 9.4):
            box(MAT_STONE_LIGHT, 2.4, 0.14, 0.55, bx, 0.5, bz)
            for sx in (-1, 1):
                box(MAT_STONE_DARK, 0.3, 0.4, 0.5, bx + sx * 0.85, 0.1, bz)


def garden_gallery(w: float, d: float, h: float = 4.1) -> None:
    """Open Song-style garden gallery with low stone balustrades."""
    box(MAT_STONE_TRIM, w + 1.8, 0.44, d + 1.6, 0.0, 0.0, 0.0)
    box(MAT_STONE_LIGHT, w + 1.1, 0.28, d + 0.9, 0.0, 0.44, 0.0)
    base = 0.72
    n = max(3, int(w / 3.4) + 1)
    for i in range(n):
        cx = -w / 2 + 0.55 + i * (w - 1.1) / (n - 1)
        for sz in (-1, 1):
            column(cx, base, sz * (d / 2 - 0.4), h, 0.3)
    for sz in (-1, 1):
        zc = sz * (d / 2 - 0.4)
        box(MAT_COLUMN, w - 0.4, 0.4, 0.36, 0.0, base + h - 0.48, zc)
        box(MAT_CAIHUA_BLUE, w - 0.6, 0.2, 0.24, 0.0, base + h - 0.06, zc)
        box(MAT_WOOD_RED, w - 0.8, 0.12, 0.14, 0.0, base + 0.82, zc - sz * 0.22)
        box(MAT_WOOD_RED, w - 0.8, 0.1, 0.12, 0.0, base + 0.44, zc - sz * 0.22)
        for i in range(n):
            cx = -w / 2 + 0.55 + i * (w - 1.1) / (n - 1)
            box(MAT_WHITE, 0.12, 0.8, 0.12, cx, base + 0.1, zc - sz * 0.22)
    box(MAT_FRIEZE, w + 0.4, 0.36, d + 0.3, 0.0, base + h + 0.02, 0.0)
    box(MAT_CAIHUA_BLUE, w + 0.55, 0.18, d + 0.45, 0.0, base + h + 0.38, 0.0)
    gear_roof(w + 2.2, d + 2.6, 1.85, 0.0, base + h + 0.62, 0.0, yaw=0.0,
              rib_front=max(6, int(w / 2.0)), rib_side=4, ornaments=True, finials=False)
    for bx in (-w / 4.0, 0.0, w / 4.0):
        box(MAT_STONE_LIGHT, 1.8, 0.14, 0.5, bx, base + 0.18, 0.0)
        for sx in (-1, 1):
            box(MAT_STONE_TRIM, 0.22, 0.32, 0.44, bx + sx * 0.66, base - 0.14, 0.0)


def garden_tree(x: float, z: float, scale: float = 1.0) -> None:
    cyl(MAT_STONE_TRIM, 1.35, 1.5, 0.26, 8, x, 0.0, z)
    cyl(MAT_PAVE_DARK, 1.05, 1.05, 0.08, 8, x, 0.24, z)
    cyl(MAT_WOOD_RED, 0.13 * scale, 0.2 * scale, 2.5 * scale, 6, x, 0.28, z)
    sphere(MAT_TREE, 1.35 * scale, x, 3.6 * scale, z, 1, 1.08, 0.86, 1.04)
    sphere(MAT_TREE_LIGHT, 0.96 * scale, x - 0.72 * scale, 4.1 * scale, z + 0.36 * scale, 1, 1.05, 0.84, 1.0)
    sphere(MAT_TREE, 0.88 * scale, x + 0.68 * scale, 3.95 * scale, z - 0.34 * scale, 1, 1.0, 0.82, 1.04)
    sphere(MAT_TREE_LIGHT, 0.78 * scale, x + 0.12 * scale, 4.7 * scale, z + 0.08 * scale, 1, 1.0, 0.82, 1.0)


def weeping_willow(x: float, z: float, scale: float = 1.0) -> None:
    """Water-side willow: stone ring, leaning trunk, multi-lobed crown and tapered drooping fronds."""
    cyl(MAT_STONE_TRIM, 1.25, 1.4, 0.22, 8, x, 0.0, z)
    cyl(MAT_PAVE_DARK, 0.98, 0.98, 0.07, 8, x, 0.2, z)
    cyl(MAT_WOOD_RED, 0.19 * scale, 0.29 * scale, 3.5 * scale, 7, x, 0.24, z)
    for i in range(4):
        a = i * math.pi * 0.5 + 0.35
        beam(MAT_WOOD_RED, (x, 2.6 * scale, z), (x + math.cos(a) * 1.15 * scale, 4.35 * scale, z + math.sin(a) * 1.15 * scale), 0.09 * scale, 5)
    crown = [
        (1.65, 0.0, 5.05, 0.0, MAT_TREE),
        (1.28, -1.05, 4.9, 0.52, MAT_TREE_LIGHT),
        (1.22, 1.02, 4.95, -0.45, MAT_TREE_LIGHT),
        (1.08, 0.15, 5.75, 0.18, MAT_TREE_LIGHT),
        (1.0, -0.35, 4.65, -0.92, MAT_TREE),
        (0.95, 0.48, 4.62, 0.95, MAT_TREE),
    ]
    for r, bx, by, bz, m in crown:
        sphere(m, r * scale, x + bx * scale, by * scale, z + bz * scale, 1, 1.08, 0.78, 1.06)
    for i in range(12):
        a = i * math.pi * 2.0 / 12.0 + 0.18
        rr = (1.42 + 0.28 * (i % 2)) * scale
        hh = (2.6 + 0.45 * (i % 3)) * scale
        cx_ = x + math.cos(a) * rr
        cz_ = z + math.sin(a) * rr
        cyl(MAT_TREE_LIGHT if i % 2 == 0 else MAT_TREE, 0.14 * scale, 0.035 * scale, hh, 4, cx_, 4.35 * scale - hh, cz_)


def jiuqu_bridge(pts: list[tuple[float, float]]) -> None:
    for i in range(len(pts) - 1):
        x0, z0 = pts[i]
        x1, z1 = pts[i + 1]
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        if ln < 0.3:
            continue
        ux, uz = dx / ln, dz / ln
        px, pz = -uz, ux
        mx, mz = (x0 + x1) / 2.0, (z0 + z1) / 2.0
        yaw = math.atan2(-uz, ux)
        # stone girder, deck, edge trims and warm plank runner
        box(MAT_STONE_DARK, ln + 0.3, 0.24, 3.35, mx, -0.12, mz, yaw)
        box(MAT_STONE_LIGHT, ln + 0.24, 0.16, 3.0, mx, 0.12, mz, yaw)
        for side in (-1, 1):
            box(MAT_STONE_TRIM, ln + 0.24, 0.2, 0.28, mx + px * side * 1.4, 0.12, mz + pz * side * 1.4, yaw)
        box(MAT_PAVE_DARK, ln + 0.2, 0.05, 1.55, mx, 0.28, mz, yaw)
        planks = max(1, int(ln / 1.1))
        for k in range(planks + 1):
            t = k / planks
            box(MAT_WOOD_RED, 0.06, 0.02, 1.5, x0 + dx * t, 0.33, z0 + dz * t, yaw)
        # balustrades: stone posts, panels, red wood hand and mid rails
        for side in (-1, 1):
            ox, oz = px * side * 1.38, pz * side * 1.38
            box(MAT_STONE_TRIM, ln + 0.15, 0.34, 0.14, mx + ox, 0.32, mz + oz, yaw)
            box(MAT_WOOD_RED, ln + 0.18, 0.12, 0.15, mx + ox, 1.18, mz + oz, yaw)
            box(MAT_WOOD_RED, ln + 0.16, 0.08, 0.11, mx + ox, 0.86, mz + oz, yaw)
            n = max(1, int(round(ln / 2.2)))
            for k in range(n + 1):
                t = k / n
                bx, bz = x0 + dx * t + ox, z0 + dz * t + oz
                box(MAT_STONE_DARK, 0.24, 1.08, 0.24, bx, 0.3, bz, yaw)
                box(MAT_WHITE, 0.31, 0.1, 0.31, bx, 1.38, bz, yaw)
                if 0 < k < n:
                    box(MAT_BALCONY, 0.08, 0.62, 0.08, bx, 0.52, bz, yaw)
    # corner platforms, landing pads and lantern posts
    for idx, (bx, bz) in enumerate(pts):
        is_end = idx in (0, len(pts) - 1)
        box(MAT_STONE_TRIM, 4.3 if is_end else 3.35, 0.22, 4.3 if is_end else 3.35, bx, -0.06, bz, 0.0)
        box(MAT_STONE_LIGHT, 3.7 if is_end else 3.0, 0.14, 3.7 if is_end else 3.0, bx, 0.16, bz, 0.0)
        if is_end or idx in (2, 4, 6, 8):
            for sx in (-1, 1):
                lx, lz = bx + sx * 1.5, bz + (1.5 if is_end else 0.0) * (1 if idx == len(pts) - 1 else -1)
                cyl(MAT_STONE_DARK, 0.22, 0.28, 1.55, 8, lx, 0.16, lz)
                box(MAT_LANTERN, 0.3, 0.34, 0.3, lx, 1.69, lz, 0.0)
                box(MAT_GOLD, 0.36, 0.07, 0.36, lx, 2.03, lz, 0.0)
    # stepped approach at both ends
    for bx, bz in (pts[0], pts[-1]):
        for k in range(3):
            box(MAT_STONE_TRIM, 3.0, 0.12, 0.42, bx, 0.06 - k * 0.02, bz + (2.3 + k * 0.42) * (1 if bx == pts[-1][0] else -1), 0.0)


LAKE_RINGS = [
    [(52.3, -67.5), (54.3, -74.2), (59.2, -74.2), (63.1, -96.4), (58.2, -96.4), (54.3, -86.4),
     (49.4, -85.3), (44.5, -84.2), (41.6, -84.2), (36.7, -86.4), (35.8, -91.9), (35.8, -96.4),
     (34.8, -102.0), (37.7, -108.6), (40.6, -116.4), (34.8, -119.7), (22.1, -120.9), (9.4, -80.8), (52.3, -67.5)],
    [(35.8, -17.4), (38.7, -21.9), (39.7, -27.5), (36.7, -30.8), (32.8, -33.0), (31.9, -38.6),
     (36.7, -45.2), (37.7, -51.9), (42.6, -55.3), (44.5, -54.1), (48.4, -50.8), (50.4, -45.2),
     (44.5, -38.6), (44.5, -36.3), (46.5, -34.1), (56.2, -35.2), (60.1, -33.0), (64.0, -26.3),
     (63.1, -24.1), (56.2, -19.7), (53.3, -11.9), (50.4, -10.8), (44.5, -4.1), (41.6, -4.1),
     (39.7, -7.4), (39.7, -13.0), (35.8, -17.4)],
    [(35.8, 35.9), (29.9, 37.0), (26.0, 41.5), (24.1, 44.8), (18.2, 49.3), (10.4, 49.3),
     (5.5, 45.9), (1.6, 41.5), (-1.3, 41.5), (0.6, 48.2), (8.4, 57.1), (6.5, 62.6),
     (10.4, 52.6), (15.3, 53.7), (16.2, 57.1), (22.1, 53.7), (27.0, 51.5), (28.9, 54.8),
     (24.1, 62.6), (29.9, 61.5), (34.8, 59.3), (33.8, 54.8), (35.8, 48.2), (37.7, 44.8),
     (37.7, 41.5), (35.8, 35.9)],
]


def _fr(seed: float) -> float:
    v = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return v - math.floor(v)


def reed_clump(x: float, z: float, n: int = 6, h: float = 1.5, spread: float = 0.55, seed: float = 0.0) -> None:
    for k in range(n):
        a = _fr(seed + k * 1.7) * math.pi * 2.0
        rr = _fr(seed + k * 2.3 + 0.5) * spread
        hh = h * (0.75 + 0.45 * _fr(seed + k * 3.1 + 0.2))
        cyl(MAT_TREE_LIGHT if k % 2 == 0 else MAT_TREE, 0.02, 0.07, hh, 4, x + math.cos(a) * rr, 0.0, z + math.sin(a) * rr)


def lotus_cluster(x: float, z: float, radius: float = 2.4, count: int = 8, seed: float = 0.0) -> None:
    for k in range(count):
        a = _fr(seed + k * 1.3) * math.pi * 2.0
        rr = math.sqrt(_fr(seed + k * 2.1 + 0.3)) * radius
        lx, lz = x + math.cos(a) * rr, z + math.sin(a) * rr
        pr = 0.42 + 0.34 * _fr(seed + k * 3.3)
        cyl(MAT_TREE_LIGHT, pr, pr, 0.03, 6, lx, 0.03, lz)
        if k % 3 == 0:
            sphere(MAT_LANTERN, 0.16, lx + 0.12, 0.12, lz, 0, 1.0, 0.75, 1.0)


def lake_islet(x: float, z: float, radius: float = 2.2, seed: float = 0.0, tree: bool = True) -> None:
    cyl(MAT_STONE_DARK, radius * 0.88, radius, 0.24, 8, x, 0.0, z)
    cyl(MAT_STONE_TRIM, radius * 0.7, radius * 0.82, 0.1, 8, x, 0.24, z)
    for k in range(7):
        a = k * math.pi * 2.0 / 7.0 + seed
        rr = radius * (0.72 + 0.14 * _fr(seed + k * 1.9))
        bx, bz = x + math.cos(a) * rr, z + math.sin(a) * rr
        br = 0.34 + 0.34 * _fr(seed + k * 2.7)
        sphere(MAT_STONE_DARK if k % 2 == 0 else MAT_STONE_TRIM, br, bx, 0.1, bz, 0, 1.0, 0.72, 1.0)
    reed_clump(x - radius * 0.35, z + radius * 0.25, 6, 1.5, 0.5, seed + 3.1)
    reed_clump(x + radius * 0.3, z - radius * 0.3, 5, 1.3, 0.45, seed + 5.7)
    if tree:
        weeping_willow(x + 0.15, z - 0.1, 0.58)


def lake_embankments() -> None:
    for ring in LAKE_RINGS:
        cx_ = sum(pt[0] for pt in ring[:-1]) / (len(ring) - 1)
        cz_ = sum(pt[1] for pt in ring[:-1]) / (len(ring) - 1)
        for i in range(len(ring) - 1):
            x0, z0 = ring[i]
            x1, z1 = ring[i + 1]
            dx, dz = x1 - x0, z1 - z0
            ln = math.hypot(dx, dz)
            if ln < 0.3:
                continue
            yaw = math.atan2(-dz / ln, dx / ln)
            mx, mz = (x0 + x1) / 2.0, (z0 + z1) / 2.0
            # low natural stone kerb flush with the lawn instead of a raised trough wall
            box(MAT_STONE_DARK, ln + 0.25, 0.34, 0.5, mx, -0.12, mz, yaw)
            box(MAT_STONE_LIGHT, ln + 0.2, 0.1, 0.62, mx, 0.16, mz, yaw)
            ux, uz = dx / ln, dz / ln
            nx, nz = -uz, ux
            if nx * (mx - cx_) + nz * (mz - cz_) < 0:
                nx, nz = -nx, -nz
            steps = max(1, int(ln / 2.6))
            for k in range(steps):
                t = (k + 0.5) / steps
                sx_, sz_ = x0 + dx * t, z0 + dz * t
                sd = i * 7.3 + k * 2.9 + ring[0][0] * 0.01
                j1 = _fr(sd + 0.7)
                j2 = _fr(sd + 1.9)
                if k % 2 == 0:
                    for m in range(2):
                        rr = 0.34 + 0.36 * _fr(sd + m * 1.7 + 2.0)
                        off = 0.25 + 0.35 * j1 + m * 0.45
                        sphere(MAT_STONE_DARK if m % 2 == 0 else MAT_STONE_TRIM, rr, sx_ + nx * off, 0.06 + 0.08 * j2,
                               sz_ + nz * off + (m - 0.5) * 0.6, 0, 1.0, 0.72, 1.0)
                else:
                    if not any(math.hypot(sx_ - bx, sz_ - bz) < 2.6 for bx, bz in ((6.1, -77.2), (37.6, -90.5))):
                        off = 0.45 + 0.35 * j1
                        reed_clump(sx_ - nx * off, sz_ - nz * off, 6 if j2 > 0.4 else 5, 1.15 + 0.55 * j1, 0.5, sd)
    # lotus beds in the calm bays, rock islets and a small reed islet
    for lx, lz, lr, cnt, sd in [
        (12.0, -85.0, 2.2, 8, 1.0), (34.0, -91.0, 2.0, 7, 2.0), (46.0, -71.0, 1.9, 7, 3.0), (56.0, -87.0, 1.7, 6, 4.0),
        (34.0, -38.0, 2.0, 7, 5.0), (40.0, -20.0, 2.0, 7, 6.0), (44.0, -40.0, 1.8, 6, 7.0), (56.0, -32.0, 1.7, 6, 8.0),
        (2.0, 44.0, 1.8, 6, 9.0), (14.0, 52.0, 2.0, 7, 10.0), (24.0, 50.0, 2.0, 7, 11.0), (32.0, 50.0, 1.6, 6, 12.0),
    ]:
        lotus_cluster(lx, lz, lr, cnt, sd)
    lake_islet(20.0, -100.0, 2.3, 1.0, tree=True)
    lake_islet(44.0, -48.0, 2.0, 2.0, tree=True)
    lake_islet(30.0, 58.0, 1.35, 3.0, tree=False)


def stone_bench(x: float, z: float, yaw: float = 0.0) -> None:
    box(MAT_STONE, 1.9, 0.16, 0.58, x, 0.42, z, yaw)
    box(MAT_STONE_TRIM, 0.22, 0.42, 0.5, x, 0.0, z, yaw)
    for side in (-1, 1):
        box(MAT_STONE_DARK, 0.24, 0.42, 0.48, x + math.cos(yaw) * side * 0.66, 0.0, z - math.sin(yaw) * side * 0.66, yaw)
    bx_, _, bz_ = xf_yaw((0.0, 0.0, -0.25), x, 0.0, z, yaw)
    box(MAT_STONE, 1.9, 0.36, 0.12, bx_, 0.58, bz_, yaw)


def flower_bed(x: float, z: float, w: float = 3.4, d: float = 1.5, yaw: float = 0.0) -> None:
    box(MAT_STONE_TRIM, w, 0.34, d, x, 0.0, z, yaw)
    box(MAT_TREE, w - 0.36, 0.16, d - 0.32, x, 0.34, z, yaw)
    for k in range(5):
        lx = (k - 2) * w * 0.17
        lz = (0.16 if k % 2 == 0 else -0.16) * d
        nx, _, nz = xf_yaw((lx, 0.0, lz), x, 0.0, z, yaw)
        rr = 0.34 if k % 2 == 0 else 0.28
        sphere(MAT_TREE_LIGHT if k % 2 == 0 else MAT_TREE, rr, nx, 0.68, nz, 0, 1.0, 0.8, 1.0)
        if k == 4:
            sphere(MAT_GOLD, 0.12, nx - 0.2, 0.98, nz - 0.18, 0)
        if k in (0, 2, 4):
            sphere(MAT_LANTERN if k == 2 else MAT_BALCONY, 0.15, nx + 0.12, 0.96, nz + 0.1, 0)
    for k in (-1, 1):
        nx, _, nz = xf_yaw((k * (w / 2 - 0.5), 0.0, 0.0), x, 0.0, z, yaw)
        sphere(MAT_TREE, 0.42, nx, 0.8, nz, 0, 1.0, 0.9, 1.0)


def garden_moon_wall(cx: float, cz: float, width: float, gate_x: float, h: float = 3.7) -> None:
    """White garden wall with a circular moon gate along a path at +z facing south."""
    gw = 1.95
    x0, x1 = cx - width / 2.0, cx + width / 2.0
    left_w = (gate_x - gw) - x0
    right_w = x1 - (gate_x + gw)
    for seg_x, seg_w in ((x0 + left_w / 2.0, left_w), (gate_x + gw + right_w / 2.0, right_w)):
        box(MAT_WHITE, seg_w, h, 0.42, seg_x, 0.0, cz)
        box(MAT_STONE_TRIM, seg_w + 0.04, 0.4, 0.52, seg_x, 0.0, cz)
        box(MAT_ROOF_DARK, seg_w + 0.32, 0.22, 0.72, seg_x, h, cz)
        col_box(seg_x, cz, seg_w, 0.6, h, 0.0)
    box(MAT_WHITE, 2.0 * gw, h - 2.95, 0.42, gate_x, 2.95, cz)
    box(MAT_ROOF_DARK, 2.0 * gw + 0.14, 0.22, 0.72, gate_x, h, cz)
    # circular ring of dark tile around the opening
    pts = []
    for i in range(17):
        a = i * math.pi * 2.0 / 16.0
        pts.append((gate_x + math.cos(a) * 1.5, 1.45 + math.sin(a) * 1.5, cz))
    for i in range(16):
        beam(MAT_ROOF_DARK, pts[i], pts[i + 1], 0.14, 6)
    box(MAT_STONE_LIGHT, 3.4, 0.14, 1.2, gate_x, 0.0, cz)
    # name plaque on the front face
    box(MAT_GOLD, 2.2, 0.82, 0.16, gate_x, 3.02, cz + 0.28)
    box(MAT_PLAQUE, 1.8, 0.56, 0.18, gate_x, 3.15, cz + 0.31)
    for gx in (-0.48, 0.0, 0.48):
        box(MAT_GOLD, 0.26, 0.32, 0.06, gate_x + gx, 3.27, cz + 0.42)


def garden_wing_wall(x: float, z: float, length: float, yaw: float = 0.0, h: float = 2.05) -> None:
    """Low whitewashed wing wall with stone plinth and dark tile cap."""
    box(MAT_STONE_DARK, length, 0.36, 0.46, x, 0.0, z, yaw)
    box(MAT_WHITE, length, h - 0.36, 0.36, x, 0.36, z, yaw)
    box(MAT_ROOF_DARK, length + 0.26, 0.22, 0.66, x, h, z, yaw)
    for t in (-0.36, 0.0, 0.36):
        bx, _, bz = xf_yaw((t * length, 0.0, 0.0), x, 0.0, z, yaw)
        box(MAT_STONE_TRIM, 0.5, 0.5, 0.56, bx, 0.0, bz, yaw)
    col_box(x, z, length, 0.55, h + 0.22, yaw)


def stone_lantern(x: float, z: float, h: float = 1.65) -> None:
    box(MAT_STONE_DARK, 0.62, 0.16, 0.62, x, 0.0, z)
    box(MAT_STONE_TRIM, 0.28, h - 0.52, 0.28, x, 0.16, z)
    box(MAT_STONE_LIGHT, 0.62, 0.14, 0.62, x, h - 0.36, z)
    box(MAT_STONE_LIGHT, 0.46, 0.36, 0.46, x, h - 0.22, z)
    for ox, oz, w, d in ((0.17, 0.0, 0.06, 0.26), (-0.17, 0.0, 0.06, 0.26), (0.0, 0.17, 0.26, 0.06), (0.0, -0.17, 0.26, 0.06)):
        box(MAT_LAMP_GLOW, w, 0.24, d, x + ox, h - 0.16, z + oz)
    box(MAT_STONE_DARK, 0.86, 0.12, 0.86, x, h + 0.14, z)
    box(MAT_STONE_TRIM, 0.58, 0.12, 0.58, x, h + 0.26, z)
    sphere(MAT_STONE_DARK, 0.12, x, h + 0.46, z, 0)


def garden_stele(x: float, z: float, yaw: float = 0.0) -> None:
    box(MAT_STONE_DARK, 2.2, 0.34, 1.0, x, 0.0, z, yaw)
    box(MAT_STONE_LIGHT, 1.8, 0.22, 0.72, x, 0.34, z, yaw)
    box(MAT_STONE_TRIM, 1.45, 1.55, 0.34, x, 0.56, z, yaw)
    box(MAT_PLAQUE, 1.05, 1.1, 0.08, x, 0.78, z + 0.2, yaw)
    for gx in (-0.28, 0.0, 0.28):
        for gy in (0.98, 1.28, 1.58):
            nx, _, nz = xf_yaw((gx, 0.0, 0.26), x, 0.0, z, yaw)
            box(MAT_GOLD, 0.17, 0.2, 0.08, nx, gy, nz, yaw)
    box(MAT_ROOF_DARK, 1.85, 0.16, 0.7, x, 2.11, z, yaw)


def stone_table_set(x: float, z: float) -> None:
    cyl(MAT_STONE_TRIM, 0.22, 0.32, 0.58, 8, x, 0.16, z)
    cyl(MAT_STONE_DARK, 0.86, 0.86, 0.16, 10, x, 0.74, z)
    cyl(MAT_STONE_LIGHT, 0.52, 0.52, 0.03, 10, x, 0.9, z)
    for ox, oz in ((1.35, 0.0), (-1.35, 0.0), (0.0, 1.35), (0.0, -1.35)):
        cyl(MAT_STONE_TRIM, 0.32, 0.38, 0.44, 8, x + ox, 0.0, z + oz)
        cyl(MAT_STONE_LIGHT, 0.38, 0.38, 0.12, 8, x + ox, 0.44, z + oz)


def garden_extras() -> None:
    # lakeside viewing terrace on the land south of the north lake
    box(MAT_STONE_TRIM, 8.6, 0.26, 5.4, 50.0, 0.0, -63.6, 0.0)
    box(MAT_PAVE_DARK, 8.0, 0.12, 4.8, 50.0, 0.26, -63.6, 0.0)
    for sx in (-1, 1):
        lantern_post(50.0 + sx * 3.7, -65.7, 3.0, 0.26, r=0.26)
        stone_bench(50.0 + sx * 2.6, -61.4, 0.0)
    # rockeries at lake corners
    for cx, cz, sc in [(-11.0, -70.0, 1.0), (7.0, -124.0, 0.9), (60.0, -126.0, 1.0), (3.0, -60.0, 0.8)]:
        for ox, oz, rr, sh in [(0.0, 0.0, 1.25, 0.95), (1.3, 0.4, 0.9, 0.75), (-1.1, 0.5, 0.7, 0.6), (0.3, -0.9, 0.6, 0.55)]:
            sphere(MAT_STONE_DARK, rr * sc, cx + ox, rr * sc * sh * 0.96, cz + oz, 0, 1.0, sh, 1.0)
    # lotus pads and a few blossoms inside the lakes (away from the bridge corridor)
    for px_, pz_ in [(48.0, -73.5), (50.5, -72.6), (55.0, -78.0), (57.0, -89.0), (48.5, -115.0),
                     (31.5, -117.0), (25.0, -114.0), (43.0, -47.0), (47.0, -51.0), (40.0, -9.5),
                     (48.0, -9.0), (53.0, -29.0), (12.0, 45.5), (16.0, 53.0), (27.0, 45.0), (31.0, 58.0)]:
        cyl(MAT_TREE_LIGHT, 0.62, 0.62, 0.035, 8, px_, 0.012, pz_)
        if int(abs(px_) + abs(pz_)) % 3 == 0:
            sphere(MAT_BALCONY, 0.17, px_, 0.12, pz_, 0, 1.0, 0.7, 1.0)
    # garden lanterns, benches and path-side rocks along the northern garden loop
    for lx, lz in [(3.0, -100.0), (13.0, -138.0), (18.0, -166.0), (54.0, -176.0), (66.0, -214.0),
                   (58.0, -242.0), (38.0, -284.0), (68.0, -304.0), (76.0, -346.0), (82.0, -380.0)]:
        lantern_post(lx, lz, 3.1, 0.0, r=0.27)
    for bx, bz, byaw in [(14.0, -152.0, 0.35), (46.0, -176.0, 1.57), (44.0, -238.0, 1.1),
                         (58.0, -270.0, 0.4), (64.0, -324.0, 1.2), (68.0, -366.0, 0.8)]:
        stone_bench(bx, bz, byaw)
    # paved forecourts in front of the main garden halls
    for fc_x, fc_z, fw, fd in [(36.5, -144.8, 10.0, 6.6), (50.0, -270.0, 10.0, 6.2),
                               (104.0, -397.4, 11.0, 7.0)]:
        box(MAT_PAVE, fw, 0.09, fd, fc_x, 0.0, fc_z, FRONT_YAW)
        box(MAT_PAVE_DARK, fw - 1.6, 0.05, fd - 1.4, fc_x, 0.09, fc_z, FRONT_YAW)
    # flower beds along the northern garden walk
    for fx, fz, fyw in [(4.0, -119.5, 0.0), (16.5, -126.5, 0.15), (47.0, -162.0, 0.55),
                        (60.0, -184.0, -0.35), (57.5, -258.0, 0.35),
                        (90.0, -340.0, 1.25), (56.0, -366.0, 1.4),
                        (5.0, -148.0, 0.6)]:
        flower_bed(fx, fz, 3.2, 1.4, fyw)
    # low shrubs and reeds along lake edges
    for sx_, sz_ in [(-6.0, -78.0), (-8.0, -101.0), (10.0, -82.0), (33.0, -123.5),
                     (61.0, -111.0), (65.5, -94.0), (55.0, -64.0), (24.0, -55.5),
                     (36.0, -4.0), (65.0, -31.0), (38.0, 33.5), (2.5, 37.5), (-3.5, 47.0)]:
        for k in range(2):
            sphere(MAT_TREE_LIGHT if k == 0 else MAT_TREE, 0.45 - k * 0.08, sx_ + k * 0.55, 0.55, sz_ + k * 0.2, 0, 1.0, 0.75, 1.0)
    # stone lanterns, garden stele and a stone table set
    for lx, lz in [(3.2, -116.5), (17.8, -120.2), (35.0, -134.8), (46.5, -263.8),
                   (86.5, -343.2), (83.0, -406.8), (68.0, -382.8), (58.5, -181.5)]:
        stone_lantern(lx, lz)
    garden_stele(32.0, -134.5, FRONT_YAW)
    stone_table_set(38.0, -170.5)
    # courtyard low walls framing the north-garden hall forecourt
    for sx in (-1, 1):
        wx, _, wz = xf_yaw((sx * 5.3, 0.0, 0.0), 36.5, 0.0, -144.8, FRONT_YAW)
        box(MAT_STONE_DARK, 0.42, 0.34, 5.8, wx, 0.0, wz, FRONT_YAW)
        box(MAT_MARBLE, 0.32, 1.24, 5.8, wx, 0.34, wz, FRONT_YAW)
        box(MAT_ROOF_DARK, 0.58, 0.16, 6.1, wx, 1.58, wz, FRONT_YAW)
    # extra flower beds and pond-edge rockery
    for fx, fz, fyw in [(33.0, -122.0, 0.25), (46.0, -288.0, 0.7)]:
        flower_bed(fx, fz, 3.2, 1.4, fyw)
    for bx, bz in [(34.5, -57.0), (59.5, -4.8)]:
        for k in range(3):
            rr = 1.0 - k * 0.22
            sphere(MAT_STONE_DARK, rr * 0.62, bx + (k - 1) * 0.72, rr * 0.44, bz + (k % 2) * 0.5, 0, 1.0, 1.15, 1.0)
    # reeds along the three lake banks
    for rx, rz in ((12.0, -78.5), (33.0, -80.0), (54.0, -69.5), (62.0, -105.0), (33.5, -53.5),
                   (62.0, -30.0), (37.5, -6.0), (0.5, 39.5), (7.0, 61.0), (27.5, 62.0)):
        for k in range(3):
            cyl(MAT_TREE_LIGHT if k % 2 == 0 else MAT_TREE, 0.025, 0.075, 1.15 + 0.28 * k, 4,
                rx + (k - 1) * 0.3, 0.0, rz + (k % 2) * 0.35 - 0.15)
    # stone medallion in the forecourt
    cyl(MAT_PAVE_DARK, 1.35, 1.35, 0.045, 14, 36.5, 0.075, -144.8)
    cyl(MAT_STONE_LIGHT, 0.78, 0.78, 0.05, 12, 36.5, 0.085, -144.8)


RIVER_EDGE = [(-10.6, -115.0), (-14.9, -100.0), (-20.6, -80.0), (-26.3, -60.0), (-32.0, -40.0),
              (-38.4, -17.4), (-45.2, 18.1), (-49.1, 65.9), (-55.0, 100.4), (-59.2, 103.0)]
RIVER_GAPS = [(-33.9, -26.1), (25.1, 32.9), (66.3, 73.7), (-53.7, -50.3), (46.3, 49.7)]


def river_edge_x(z: float) -> float:
    pts = RIVER_EDGE
    if z <= pts[0][1]:
        return pts[0][0]
    for i in range(len(pts) - 1):
        x0, z0 = pts[i]
        x1, z1 = pts[i + 1]
        if z0 <= z <= z1:
            return x0 + (x1 - x0) * (z - z0) / (z1 - z0)
    return pts[-1][0]


def riverfront() -> None:
    # quay wall on the real OSM river bank; promenade, trees and lamps sit on the land side
    edge = RIVER_EDGE
    for i in range(len(edge) - 1):
        x0, z0 = edge[i]
        x1, z1 = edge[i + 1]
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        ux, uz = dx / ln, dz / ln
        px, pz = -uz, ux
        mx, mz = (x0 + x1) / 2.0, (z0 + z1) / 2.0
        yaw = math.atan2(-uz, ux)
        # quay wall at the waterline, edge cap and paved promenade on the land side
        box(MAT_STONE_DARK, ln + 0.6, 0.72, 1.0, mx, -0.44, mz, yaw)
        box(MAT_STONE_TRIM, ln + 0.5, 0.14, 0.36, mx + px * 0.25, 0.28, mz + pz * 0.25, yaw)
        box(MAT_PAVE, ln + 0.5, 0.28, 4.8, mx - px * 3.0, 0.0, mz - pz * 3.0, yaw)
        box(MAT_STONE_TRIM, ln + 0.4, 0.24, 0.7, mx - px * 5.75, 0.0, mz - pz * 5.75, yaw)
        # stone balustrade along the water edge, split around deck, pier and landing openings
        spans = [(0.0, 1.0)]
        if abs(dz) > 1e-6:
            for g0, g1 in RIVER_GAPS:
                nxt = []
                for a, b in spans:
                    za, zb = z0 + dz * a, z0 + dz * b
                    lo, hi = min(za, zb), max(za, zb)
                    if g1 <= lo or g0 >= hi:
                        nxt.append((a, b))
                        continue
                    if g0 > lo:
                        nxt.append((a, max(0.0, min(1.0, (g0 - za) / dz))))
                    if g1 < hi:
                        nxt.append((min(1.0, max(0.0, (g1 - za) / dz)), b))
                spans = [(a, b) for a, b in nxt if b - a > 0.02]
        for a, b in spans:
            sa, sb = a * ln, b * ln
            sl = sb - sa
            smx = mx + ux * ((sa + sb) / 2.0 - ln / 2.0)
            smz = mz + uz * ((sa + sb) / 2.0 - ln / 2.0)
            off = -0.35
            box(MAT_WHITE, sl + 0.1, 0.15, 0.22, smx + px * off, 1.14, smz + pz * off, yaw)
            box(MAT_WHITE, sl + 0.1, 0.11, 0.16, smx + px * off, 0.72, smz + pz * off, yaw)
            col_box(smx + px * off, smz + pz * off, sl + 0.1, 0.34, 1.45, yaw)
            n = max(1, int(round(sl / 3.2)))
            for k in range(n + 1):
                t = k / n
                bx = x0 + dx * (a + (b - a) * t) + px * off
                bz = z0 + dz * (a + (b - a) * t) + pz * off
                box(MAT_WHITE, 0.28, 1.05, 0.28, bx, 0.30, bz, yaw)
                box(MAT_STONE_LIGHT, 0.38, 0.12, 0.38, bx, 1.35, bz, yaw)
    # promenade lanterns, willows, benches, poem steles and waterside rockeries
    for z in (-106.0, -84.0, -52.0, -22.0, 12.0, 40.0, 56.0, 88.0, 98.0):
        lantern_post(river_edge_x(z) + 5.0, z, 3.6, r=0.32)
    for z in (-82.0, -69.0, -56.0, -43.0, 24.0, 38.0, 88.0, 99.0):
        weeping_willow(river_edge_x(z) + 9.4, z, 0.92 + 0.08 * ((int(abs(z)) // 7) % 2))
    for z in (-78.0, -55.0, -24.0, 18.0, 42.0, 92.0):
        stone_bench(river_edge_x(z) + 3.2, z, -math.pi / 2)
    for z in (-96.0, 47.0):
        garden_stele(river_edge_x(z) + 8.0, z, FRONT_YAW)
    for rz in (-78.0, 14.0, 50.0, 94.0):
        rx = river_edge_x(rz) - 0.15
        for k in range(3):
            rr = 0.8 - k * 0.18
            sphere(MAT_STONE_DARK if k % 2 == 0 else MAT_STONE_TRIM, rr * 0.62, rx - 0.45 - k * 0.5, rr * 0.42, rz + (k % 2) * 0.55, 0, 1.0, 1.15, 1.0)
    # shoreline riprap and reeds at the waterline, skipping decks, pier and landings
    z = -112.0
    k = 0
    while z < 101.0:
        if not any(g0 - 1.6 <= z <= g1 + 1.6 for g0, g1 in RIVER_GAPS):
            ex = river_edge_x(z)
            j1 = _fr(k * 1.37 + 2.1)
            j2 = _fr(k * 2.19 + 0.7)
            if k % 2 == 0:
                for m in range(3):
                    rr = 0.42 + 0.36 * _fr(k * 3.1 + m * 1.7)
                    sphere(MAT_STONE_DARK if m % 2 == 0 else MAT_STONE_TRIM, rr, ex - 0.55 - m * 0.5 + j2 * 0.2,
                           0.08 + 0.08 * _fr(k + m), z + (m - 1) * 0.75 + j1 * 0.4, 0, 1.0, 0.72, 1.0)
            else:
                reed_clump(ex - 0.55 - 0.35 * j1, z + (j2 - 0.5) * 1.2, 6, 1.35 + 0.5 * j1, 0.55, k * 0.77)
        z += 3.6
        k += 1
    # two stone landings stepping down to the water
    for zc in (-52.0, 48.0):
        ex = river_edge_x(zc)
        box(MAT_STONE_LIGHT, 1.3, 0.36, 3.0, ex + 0.05, -0.08, zc)
        box(MAT_PAVE, 1.0, 0.1, 2.6, ex + 0.05, 0.28, zc)
        box(MAT_STONE_LIGHT, 1.8, 0.24, 3.0, ex - 1.25, -0.12, zc)
        box(MAT_STONE_TRIM, 0.5, 0.2, 3.0, ex - 2.35, -0.16, zc)
        for side in (-1, 1):
            box(MAT_STONE_DARK, 2.6, 0.62, 0.34, ex - 0.9, -0.2, zc + side * 1.55)


def riverside_decks() -> None:
    """Two timber viewing platforms projecting over the river from the promenade."""
    for zc, depth in [(-30.0, 6.6), (29.0, 6.8)]:
        ex = river_edge_x(zc)
        x_outer = ex - depth
        x_inner = ex + 0.55
        cx = (x_inner + x_outer) / 2.0
        ln = x_inner - x_outer
        wdt = 7.6
        box(MAT_WOOD_RED, ln, 0.2, wdt, cx, 0.1, zc)
        for k in range(1, 5):
            box(MAT_COLUMN, 0.08, 0.22, wdt - 0.2, x_outer + ln * k / 5.0, 0.09, zc)
        box(MAT_STONE_DARK, 0.34, 0.44, wdt + 0.2, x_outer, 0.05, zc)
        for px_ in (x_outer + 0.35, x_outer + ln * 0.5):
            for pz_ in (zc - wdt / 2 + 0.35, zc, zc + wdt / 2 - 0.35):
                cyl(MAT_WOOD_RED, 0.14, 0.17, 0.62, 6, px_, -0.4, pz_)
        for side in (-1, 1):
            rz = zc + side * (wdt / 2 - 0.08)
            box(MAT_WOOD_RED, ln, 0.12, 0.14, cx, 1.06, rz)
            box(MAT_COLUMN, ln, 0.1, 0.12, cx, 0.64, rz)
            for k in range(5):
                box(MAT_COLUMN, 0.13, 0.96, 0.13, x_outer + 0.15 + (ln - 0.3) * k / 4.0, 0.28, rz)
        box(MAT_WOOD_RED, 0.14, 0.12, wdt, x_outer + 0.08, 1.06, zc)
        box(MAT_COLUMN, 0.12, 0.1, wdt, x_outer + 0.08, 0.64, zc)
        for pz_ in (zc - wdt / 2 + 0.12, zc, zc + wdt / 2 - 0.12):
            box(MAT_COLUMN, 0.13, 0.96, 0.13, x_outer + 0.08, 0.28, pz_)
        for side in (-1, 1):
            lx_, lz_ = x_outer + 0.55, zc + side * (wdt / 2 - 0.6)
            cyl(MAT_INK, 0.05, 0.06, 1.55, 6, lx_, 0.16, lz_)
            sphere(MAT_LAMP_GLOW, 0.2, lx_, 1.85, lz_, 1)
        stone_bench(cx + 1.7, zc, -math.pi / 2)
        stone_table_set(cx - 1.3, zc)


def riverside_dock() -> None:
    """Tengwangge pier: timber fishing deck, dock gateway, ticket pavilion and boarding pier."""
    # waterside timber deck around the night-fishing platform
    ex_mid = river_edge_x(72.0)
    z0, z1 = 61.0, 83.0
    bx0, bx1 = ex_mid + 0.95, ex_mid + 5.3
    bmid = (bx0 + bx1) / 2.0
    box(MAT_WOOD_RED, bx1 - bx0, 0.17, z1 - z0, bmid, 0.13, (z0 + z1) / 2.0)
    for k in range(int((z1 - z0) / 2.2) + 1):
        box(MAT_COLUMN, bx1 - bx0, 0.05, 0.1, bmid, 0.30, z0 + k * 2.2)

    # dock gateway: 滕王阁码头, plaque faces the plaza (east)
    gate_x = ex_mid + 5.0
    for gz in (65.6, 74.4):
        column(gate_x, 0.0, gz, 6.2, 0.42)
        col_circle(gate_x, gz, 0.5, 6.4)
    box(MAT_COLUMN, 0.44, 0.52, 8.8, gate_x, 5.78, 70.0)
    box(MAT_FRIEZE, 0.38, 0.34, 9.3, gate_x, 6.34, 70.0)
    box(MAT_CAIHUA_BLUE, 0.46, 0.16, 9.3, gate_x, 6.67, 70.0)
    box(MAT_GOLD, 0.52, 0.12, 9.6, gate_x, 6.84, 70.0)
    gear_roof(2.9, 10.2, 1.25, gate_x, 6.96, 70.0, yaw=0.0, gable=GABLE_INSET,
              lift=0.55, curve=1.22, rib_front=3, rib_side=5, ornaments=False, finials=False)
    plaque_at(gate_x + 0.34, 4.5, 70.0, 4.4, 1.1, 5, yaw=FRONT_YAW, sides=(1,))
    for gz in (68.2, 71.8):
        lantern(gate_x - 0.2, 5.0, gz, 0.34)

    # boarding pier from the quay to the landing dock
    px0, px1 = ex_mid + 0.55, -54.0
    pcx = (px0 + px1) / 2.0
    pln = px0 - px1
    pier_w = 7.0
    box(MAT_WOOD_RED, pln, 0.16, pier_w, pcx, 0.14, 70.0)
    for k in range(1, 5):
        box(MAT_COLUMN, 0.1, 0.18, pier_w - 0.1, px1 + pln * k / 5.0, 0.135, 70.0)
    for px_ in (px0 - 0.05, pcx, px1 + 0.3):
        for pz_ in (70.0 - pier_w / 2.0 + 0.15, 70.0 + pier_w / 2.0 - 0.15):
            cyl(MAT_WOOD_RED, 0.14, 0.17, 0.66, 6, px_, -0.4, pz_)
            box(MAT_COLUMN, 0.14, 0.92, 0.14, px_, 0.30, pz_)
            sphere(MAT_GOLD, 0.1, px_, 1.32, pz_, 0)
    for pz_ in (70.0 - pier_w / 2.0 + 0.15, 70.0 + pier_w / 2.0 - 0.15):
        box(MAT_WOOD_RED, pln, 0.12, 0.14, pcx, 1.18, pz_)
        box(MAT_COLUMN, pln, 0.1, 0.12, pcx, 0.74, pz_)
    for px_, pz_ in ((pcx - 1.1, 66.85), (pcx + 1.1, 73.15)):
        cyl(MAT_INK, 0.045, 0.055, 1.75, 6, px_, 0.30, pz_)
        sphere(MAT_LAMP_GLOW, 0.17, px_, 2.15, pz_, 1)

    # ticket pavilion on the promenade side
    def kiosk_local() -> None:
        box(MAT_STONE_TRIM, 4.6, 0.3, 3.8, 0.0, 0.0, 0.0)
        box(MAT_STONE_LIGHT, 4.2, 0.18, 3.4, 0.0, 0.3, 0.0)
        box(MAT_WALL, 3.2, 1.2, 2.6, 0.0, 0.48, -0.25)
        for sx in (-1, 1):
            for sz in (-1, 1):
                column(sx * 1.75, 0.48, sz * 1.35, 3.15, 0.26)
        box(MAT_WOOD_RED, 2.8, 0.18, 0.62, 0.0, 1.62, 1.2)
        box(MAT_WOOD_RED, 2.8, 0.16, 0.56, 0.0, 0.5, 1.25)
        box(MAT_GLASS_WARM, 2.2, 0.9, 0.1, 0.0, 1.85, 1.25)
        box(MAT_COLUMN, 3.8, 0.4, 0.42, 0.0, 3.6, 1.35)
        box(MAT_FRIEZE, 3.6, 0.26, 0.3, 0.0, 4.0, 1.28)
        gear_roof(5.4, 4.8, 1.55, 0.0, 4.26, 0.0, yaw=0.0, gable=GABLE_INSET,
                  lift=0.7, curve=1.24, rib_front=5, rib_side=4, ornaments=False, finials=False)
        plaque_at(0.0, 3.02, 1.52, 2.7, 0.8, 3, sides=(1,))
        sphere(MAT_LAMP_GLOW, 0.18, 0.0, 3.55, 1.72, 1)
    kiosk_x = ex_mid + 11.5
    place_local(kiosk_local, kiosk_x, 55.2, yaw=FRONT_YAW)
    col_box(kiosk_x, 55.2, 4.7, 3.9, 5.2, FRONT_YAW)


def ship_rails(cx: float, cz: float, w: float, d: float, y: float, h: float = 0.9) -> None:
    for side in (-1, 1):
        box(MAT_WHITE, w, 0.1, 0.14, cx, y + h - 0.1, cz + side * (d / 2.0 - 0.07))
        box(MAT_WHITE, 0.14, 0.1, d, cx + side * (w / 2.0 - 0.07), y + h - 0.1, cz)
        box(MAT_BALCONY, w, 0.08, 0.1, cx, y + h * 0.55, cz + side * (d / 2.0 - 0.07))
        box(MAT_BALCONY, 0.1, 0.08, d, cx + side * (w / 2.0 - 0.07), y + h * 0.55, cz)
        n = max(2, int(round(w / 2.2)))
        for k in range(n + 1):
            box(MAT_WHITE, 0.1, h, 0.1, cx - w / 2.0 + w * k / n, y, cz + side * (d / 2.0 - 0.07))
        m = max(2, int(round(d / 2.2)))
        for k in range(m + 1):
            box(MAT_WHITE, 0.1, h, 0.1, cx + side * (w / 2.0 - 0.07), y, cz - d / 2.0 + d * k / m)


def river_boats() -> None:
    """Song-style cruise ship 滕王阁号 plus two painted boats and two river skiffs."""
    cx, cz = -62.6, 72.0
    # hull: dark red lower hull, white upper strake, tapered bow to the south (+z)
    box(MAT_COLUMN, 7.0, 1.2, 24.0, cx, 0.1, cz)
    box(MAT_WHITE, 7.4, 1.25, 25.0, cx, 1.25, cz)
    bow = [
        (cx - 3.7, 0.2, cz + 12.5), (cx + 3.7, 0.2, cz + 12.5),
        (cx - 3.7, 2.5, cz + 12.5), (cx + 3.7, 2.5, cz + 12.5),
        (cx, 0.2, cz + 15.6), (cx, 2.5, cz + 15.6),
    ]
    add_mesh(MAT_WHITE, bow, [(0, 2, 5, 4), (1, 4, 5, 3), (0, 4, 1), (2, 3, 5)])
    box(MAT_PAVE, 7.2, 0.14, 24.6, cx, 2.5, cz)
    ship_rails(cx, cz, 7.2, 24.6, 2.56, 0.95)
    # main saloon deck
    box(MAT_BALCONY, 6.0, 2.5, 18.6, cx, 2.64, cz - 1.0)
    for side in (-1, 1):
        wx = cx + side * 3.03
        for k in range(7):
            zk = cz - 9.2 + k * 2.6
            wm = MAT_GLASS_WARM if (k + (side > 0)) % 4 == 1 else MAT_GLASS_DARK
            box(wm, 0.1, 1.15, 1.65, wx, 3.55, zk)
            if k < 6:
                box(MAT_COLUMN, 0.14, 2.5, 0.24, wx, 2.64, zk + 1.3)
    for zf in (-1, 1):
        box(MAT_GLASS_DARK, 2.6, 1.1, 0.12, cx, 3.55, cz - 1.0 + zf * 9.36)
        box(MAT_COLUMN, 0.3, 2.5, 0.34, cx - 2.7, 2.64, cz - 1.0 + zf * 9.3)
        box(MAT_COLUMN, 0.3, 2.5, 0.34, cx + 2.7, 2.64, cz - 1.0 + zf * 9.3)
    plaque_at(cx + 3.09, 3.45, cz - 1.0, 4.2, 1.05, 4, yaw=FRONT_YAW, sides=(1,))
    # lower pavilion roof (hip-and-gable along the keel)
    hip_roof(8.8, 22.0, 1.45, cx, 5.2, cz - 0.3, yaw=0.0, gable=GABLE_INSET,
             lift=0.7, curve=1.22, rib_front=9, rib_side=4, ornaments=False, finials=False)
    for side in (-1, 1):
        for zk in (cz - 9.8, cz - 4.2, cz + 1.4, cz + 7.0):
            lantern(cx + side * 4.15, 4.72, zk, 0.32)
    # upper saloon deck
    box(MAT_BALCONY, 5.6, 0.85, 15.0, cx, 5.85, cz - 0.4)
    box(MAT_BALCONY, 5.4, 2.4, 13.6, cx, 6.7, cz - 0.4)
    for side in (-1, 1):
        wx = cx + side * 2.73
        for k in range(5):
            zk = cz - 5.6 + k * 2.4
            wm = MAT_GLASS_WARM if (k + side) % 3 == 0 else MAT_GLASS_DARK
            box(wm, 0.1, 1.05, 1.5, wx, 7.55, zk)
            if k < 4:
                box(MAT_COLUMN, 0.13, 2.4, 0.22, wx, 6.7, zk + 1.2)
    hip_roof(7.6, 16.8, 1.55, cx, 9.1, cz - 0.4, yaw=0.0, gable=GABLE_INSET,
             lift=0.65, curve=1.22, rib_front=6, rib_side=4, ornaments=False, finials=False)
    # crown pavilion
    box(MAT_BALCONY, 3.8, 0.9, 4.6, cx, 9.8, cz - 0.4)
    for sx in (-1, 1):
        for sz in (-1, 1):
            column(cx + sx * 1.5, 10.7, cz - 0.4 + sz * 2.0, 2.0, 0.2)
    hip_roof(4.9, 6.4, 1.15, cx, 12.7, cz - 0.4, yaw=0.0, gable=GABLE_INSET,
             lift=0.5, curve=1.22, rib_front=4, rib_side=4, ornaments=False, finials=False)
    cyl(MAT_RIDGE, 0.1, 0.22, 0.8, 6, cx, 13.85, cz - 0.4)
    sphere(MAT_GOLD, 0.24, cx, 14.8, cz - 0.4, 1)
    # bow flag and mast, stern lantern
    cyl(MAT_INK, 0.06, 0.08, 3.6, 6, cx, 2.6, cz + 10.6)
    box(MAT_FLAG, 0.9, 0.55, 0.05, cx + 0.45, 5.5, cz + 10.6)
    sphere(MAT_GOLD, 0.12, cx, 6.32, cz + 10.6, 0)

    def painted_boat_local() -> None:
        box(MAT_COLUMN, 3.2, 0.8, 9.4, 0.0, 0.15, 0.0)
        box(MAT_WHITE, 3.4, 0.42, 9.8, 0.0, 0.95, 0.0)
        for sx in (-1, 1):
            for k in range(4):
                box(MAT_COLUMN, 0.12, 2.0, 0.12, sx * 1.25, 1.37, -3.6 + k * 2.4)
            box(MAT_GLASS_WARM if sx > 0 else MAT_GLASS_DARK, 0.08, 1.05, 4.4, sx * 1.32, 1.5, 0.0)
        box(MAT_WOOD_RED, 2.6, 0.16, 6.4, 0.0, 3.37, 0.0)
        box(MAT_FRIEZE, 2.9, 0.22, 7.0, 0.0, 3.53, 0.0)
        hip_roof(3.9, 7.8, 1.15, 0.0, 3.75, 0.0, yaw=0.0, gable=GABLE_INSET,
                 lift=0.5, curve=1.22, rib_front=4, rib_side=4, ornaments=False, finials=False)
        sphere(MAT_GOLD, 0.18, 0.0, 5.05, 0.0, 1)
        for sx in (-1, 1):
            for lz in (-2.8, 2.8):
                lantern(sx * 1.55, 3.15, lz, 0.3)
    place_local(painted_boat_local, -56.0, 32.0, yaw=0.0)
    place_local(painted_boat_local, -63.2, 103.0, yaw=0.0)

    def skiff_local() -> None:
        box(MAT_WOOD_RED, 1.7, 0.55, 4.6, 0.0, 0.1, 0.0)
        box(MAT_BALCONY, 1.9, 0.18, 4.8, 0.0, 0.62, 0.0)
        for px_ in (-0.65, 0.65):
            for pz_ in (-0.9, 0.5):
                cyl(MAT_WOOD_RED, 0.05, 0.055, 1.25, 5, px_, 0.8, pz_)
        box(MAT_ROOF_DARK, 1.7, 0.12, 1.9, 0.0, 2.0, -0.2)
        box(MAT_ROOF_DARK, 1.9, 0.1, 0.25, 0.0, 2.06, -0.2)
        lantern(0.72, 1.28, 1.35, 0.18)
        cyl(MAT_INK, 0.04, 0.05, 1.3, 5, -0.6, 0.8, 1.3)
    place_local(skiff_local, -50.0, -55.0, yaw=0.35)
    place_local(skiff_local, -66.0, 12.0, yaw=-0.2)


def south_gate_pair() -> None:
    # white marble archway (front faces south: 美尽东南, back: 戟遥临)
    place_local(lambda: south_gate(0.0, 0.0, 0.0), 44.0, 132.0, yaw=math.radians(12.0))
    for lx in (-7.6, -2.6, 2.6, 7.6):
        px, _, pz = xf_yaw((lx, 0.0, 0.0), 44.0, 0.0, 132.0, math.radians(12.0))
        col_circle(px, pz, 0.8 if abs(lx) < 3 else 0.65, 10.0)
    # bronze galloping horse on its plinth
    place_local(lambda: bronze_horse(0.0, 0.0), 23.0, 121.0, yaw=math.radians(-12.0))
    col_box(23.0, 121.0, 5.2, 3.6, 2.6, math.radians(-12.0))


def visitor_center() -> None:
    yaw = math.radians(8.0)
    def build_local():
        garden_hall(36.0, 10.0, wall_h=7.2, roof_h=2.4, storeys=2, glyphs=4)
        # entrance canopy facing south (+z)
        box(MAT_STONE_LIGHT, 10.0, 0.4, 3.2, 0.0, 0.0, 6.0)
        for sx in (-4.4, 4.4):
            column(sx, 0.4, 7.2, 4.2, 0.32)
        box(MAT_CAIHUA_BLUE, 10.4, 0.4, 2.6, 0.0, 4.6, 6.0)
        gear_roof(12.0, 4.0, 1.2, 0.0, 5.05, 6.0, yaw=0.0, ornaments=False, finials=False)
    place_local(build_local, -1.0, 116.0, yaw=yaw)
    col_box(-1.0, 116.0, 37.0, 11.0, 9.2, yaw)


def north_garden() -> None:
    # (name, x, z, w, d, kind, param)
    items = [
        ("思贤楼", 8.0, -106.0, 33.0, 15.5, "hall", (8.2, 2.8, 2, 3)),
        ("闲云亭", 28.0, -177.0, 12.5, 11.5, "pavilion", (11.0,)),
        ("墨香堂", 82.0, -172.0, 14.0, 13.8, "hall", (7.6, 2.5, 2, 3)),
        ("赣风堂", 72.0, -199.0, 17.0, 13.0, "hall", (7.2, 2.5, 1, 3)),
        ("临江轩", 40.0, -267.0, 16.0, 13.8, "hall", (7.2, 2.6, 1, 3)),
        ("滕王戏园", 71.0, -286.0, 21.0, 15.5, "hall", (7.8, 2.8, 2, 4)),
        ("好风徐来", 74.0, -304.0, 22.0, 14.5, "hall", (6.4, 2.4, 1, 4)),
        ("熏风亭", 96.0, -316.0, 9.2, 10.2, "pavilion", (9.6,)),
        ("古戏台", 82.0, -350.0, 19.0, 10.8, "stage", ()),
        ("环漪楼", 73.0, -374.0, 17.5, 16.0, "tower", (3, 16.0)),
        ("古乐坊", 93.0, -394.0, 21.5, 17.0, "hall", (8.4, 2.9, 2, 4)),
        ("滕王台", 113.0, -460.0, 11.5, 12.5, "tower", (3, 15.0)),
        ("北园厅", 24.0, -141.0, 22.0, 19.0, "hall", (7.2, 2.6, 1, 0)),
        ("北园长廊", 73.0, -113.0, 26.0, 6.6, "gallery", ()),
        ("北园水榭", 78.0, -334.0, 21.0, 15.0, "hall", (6.4, 2.4, 1, 0)),
    ]
    for name, x, z, w, d, kind, prm in items:
        if kind == "hall":
            wh, rh, st, gl = prm
            place_local(lambda w=w, d=d, wh=wh, rh=rh, st=st, gl=gl: garden_hall(w, d, wh, rh, st, gl), x, z, yaw=FRONT_YAW)
            hh = 2.2 + wh + rh
        elif kind == "pavilion":
            sz = prm[0]
            place_local(lambda sz=sz: two_eave_pavilion(sz, sz), x, z, yaw=FRONT_YAW)
            hh = 12.5
        elif kind == "gallery":
            place_local(lambda w=w, d=d: garden_gallery(w, d), x, z, yaw=FRONT_YAW)
            hh = 6.4
        elif kind == "stage":
            place_local(lambda: garden_stage(19.0, 10.8), x, z, yaw=FRONT_YAW)
            hh = 9.5
        else:
            st, ht = prm
            place_local(lambda w=w, d=d, st=st, ht=ht: garden_tower(w, d, st, ht), x, z, yaw=FRONT_YAW)
            hh = ht
        col_box(x, z, w + 1.4, d + 1.4, hh, FRONT_YAW)
    # white garden wall with moon gate across the main northern walk
    garden_moon_wall(9.0, -123.0, 22.0, 10.2)
    # garden paths connecting the northern halls (stone strips)
    path = [(6.0, -68.0), (6.0, -93.0), (8.0, -106.0), (12.0, -140.0), (24.0, -165.0),
            (30.0, -177.0), (58.0, -176.0), (82.0, -172.0), (72.0, -199.0), (52.0, -240.0),
            (40.0, -267.0), (66.0, -286.0), (74.0, -304.0), (82.0, -350.0), (73.0, -374.0),
            (93.0, -394.0), (113.0, -460.0)]
    for i in range(len(path) - 1):
        x0, z0 = path[i]
        x1, z1 = path[i + 1]
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        if ln < 0.5:
            continue
        ux, uz = dx / ln, dz / ln
        mx, mz = (x0 + x1) / 2.0, (z0 + z1) / 2.0
        yaw = math.atan2(-uz, ux)
        box(MAT_PAVE, ln + 0.4, 0.1, 2.8, mx, 0.0, mz, yaw)
        for side in (-1, 1):
            box(MAT_STONE_TRIM, ln + 0.3, 0.14, 0.22, mx + (-uz) * side * 1.5, 0.0, mz + ux * side * 1.5, yaw)
    # a few garden trees around lakes and halls
    for tx, tz, sc in [
        (-18.0, -72.0, 1.0), (-8.0, -88.0, 0.95), (-12.0, -108.0, 0.9), (4.0, -64.0, 0.9),
        (26.0, -134.0, 0.95), (68.0, -122.0, 0.85), (54.0, -70.0, 1.0), (3.0, -38.0, 0.9), (24.0, -58.0, 0.9),
        (-4.0, -46.0, 0.85), (10.0, -146.0, 0.9), (54.0, -150.0, 0.85),
        (34.0, -236.0, 0.9), (62.0, -250.0, 0.9), (18.0, -292.0, 0.9), (34.0, -300.0, 0.9),
        (28.0, -125.0, 0.9), (68.0, -140.0, 0.88), (40.0, -158.0, 0.9), (86.0, -190.0, 0.9),
        (52.0, -210.0, 0.88), (32.0, -230.0, 0.9), (90.0, -280.0, 0.9), (50.0, -320.0, 0.88),
        (98.0, -355.0, 0.86), (46.0, -408.0, 0.9), (100.0, -420.0, 0.86), (30.0, -440.0, 0.9),
    ]:
        garden_tree(tx, tz, sc)
    for tx, tz, sc in [(7.5, -78.0, 0.95), (66.0, -72.0, 0.9), (70.0, -85.0, 0.88), (67.0, -118.0, 0.88),
                       (66.0, -30.0, 0.92), (66.0, -6.0, 0.88), (29.0, -44.0, 0.9), (40.0, 51.5, 0.92),
                       (-18.0, 62.0, 0.9), (18.0, 65.5, 0.9)]:
        weeping_willow(tx, tz, sc)
    # low whitewashed wing walls framing the garden forecourts
    for wx, wz, wlen, wyaw in [
        (22.0, -119.0, 12.0, FRONT_YAW), (44.0, -134.0, 12.0, FRONT_YAW),
        (78.0, -187.0, 11.0, FRONT_YAW), (88.0, -208.0, 12.0, FRONT_YAW),
        (86.0, -270.0, 10.0, FRONT_YAW), (90.0, -330.0, 11.0, FRONT_YAW),
        (62.0, -390.0, 12.0, FRONT_YAW), (96.0, -436.0, 10.0, FRONT_YAW),
    ]:
        garden_wing_wall(wx, wz, wlen, wyaw)
    # extra flower beds between the halls
    for fx, fz, fyw in [(22.0, -130.0, 0.1), (56.0, -166.0, -0.3), (78.0, -214.0, 0.2),
                        (44.0, -250.0, 0.4), (56.0, -308.0, -0.2), (64.0, -400.0, 0.3)]:
        flower_bed(fx, fz, 3.2, 1.4, fyw)


def street_shops() -> None:
    # East row: 12 modules along real U outer edge with a 12 m east-gate opening on the axis
    A = (168.6, -4.6)
    B = (138.6, 95.2)
    dx, dz = B[0] - A[0], B[1] - A[1]
    L = math.hypot(dx, dz)
    ux, uz = dx / L, dz / L
    nx, nz = -uz, ux
    # inward normal must point toward the plaza (west-ish)
    if nx * (84.0 - (A[0] + B[0]) / 2.0) + nz * (23.0 - (A[1] + B[1]) / 2.0) < 0:
        nx, nz = -nx, -nz
    # opening projection of axis/row intersection (152.9, 47.6)
    to = (152.9 - A[0]) * ux + (47.6 - A[1]) * uz
    open_half = 6.0
    for seg_a, seg_b, count in ((0.0, to - open_half, 6), (to + open_half, L, 6)):
        wdt = (seg_b - seg_a) / count
        for k in range(count):
            t = seg_a + wdt * (k + 0.5)
            cx_line, cz_line = A[0] + ux * t, A[1] + uz * t
            # push module outward by half depth so front edge sits on the row line
            cx, cz = cx_line - nx * 4.5, cz_line - nz * 4.5
            yaw = math.atan2(nx, nz)  # local +z -> inward normal
            variant = (k + 1) % 5
            place_local(lambda w=wdt + 0.18, v=variant: shop_module(w, 9.0, v), cx, cz, yaw=yaw)
            col_box(cx, cz, wdt + 0.4, 9.4, 7.6, yaw)
    # South row: 13 modules
    C = (129.6, 92.5)
    D = (45.3, 56.2)
    dx, dz = D[0] - C[0], D[1] - C[1]
    L = math.hypot(dx, dz)
    ux, uz = dx / L, dz / L
    nx, nz = -uz, ux
    if nx * (84.0 - (C[0] + D[0]) / 2.0) + nz * (23.0 - (C[1] + D[1]) / 2.0) < 0:
        nx, nz = -nx, -nz
    count = 13
    wdt = L / count
    for k in range(count):
        t = wdt * (k + 0.5)
        cx_line, cz_line = C[0] + ux * t, C[1] + uz * t
        cx, cz = cx_line - nx * 4.5, cz_line - nz * 4.5
        yaw = math.atan2(nx, nz)
        variant = (k + 2) % 5
        place_local(lambda w=wdt + 0.18, v=variant: shop_module(w, 9.0, v), cx, cz, yaw=yaw)
        col_box(cx, cz, wdt + 0.4, 9.4, 7.6, yaw)


def plaza_and_core() -> None:
    # plaza footprint x[42.8,125.1] z[-15.8,61.6]
    cx, cz = ap(87.0, -2.5)
    box(MAT_PAVE, 82.0, 0.12, 72.0, cx, 0.0, cz, AXIS)
    # axial paving path from stairs to gate / paifang
    for (s0, s1, wdt, mat, y) in (
        (52.0, 160.0, 5.2, MAT_PAVE_DARK, 0.12),
        (52.0, 160.0, 1.1, MAT_STONE_LIGHT, 0.16),
        (175.0, 206.0, 4.6, MAT_PAVE_DARK, 0.12),
        (175.0, 206.0, 1.0, MAT_STONE_LIGHT, 0.16),
    ):
        x, z = ap((s0 + s1) / 2.0)
        box(mat, s1 - s0, 0.05, wdt, x, y, z, AXIS)
    for s in (56.0, 68.0, 80.0, 96.0, 112.0, 128.0):
        x, z = ap(s)
        box(MAT_PAVE_DARK, 1.4, 0.04, 58.0, x, 0.12, z, AXIS)
    for l in (-33.0, 33.0):
        x, z = ap(87.0, l)
        box(MAT_PAVE_DARK, 82.0, 0.05, 1.4, x, 0.12, z, AXIS)
    # plaza edge curbs
    for l in (-37.0, 32.5):
        x, z = ap(87.0, l)
        box(MAT_STONE_LIGHT, 82.4, 0.14, 0.5, x, 0.1, z, AXIS)
    # east forecourt paving between plaza and paifang
    x, z = ap(190.0)
    box(MAT_PAVE, 60.0, 0.12, 24.0, x, 0.0, z, AXIS)
    x, z = ap(190.0)
    box(MAT_PAVE_DARK, 60.0, 0.05, 1.2, x, 0.12, z, AXIS)
    # 89-step east stairs + bronze urns
    east_stairs()
    # bronze "baguai" ding in front of the east porch, on the upper terrace
    dx, dz = ap(20.6)
    bronze_urn(dx, dz, 9.5, 0.72)
    # upper terrace front-edge balustrades flanking the stairs
    for side in (-1, 1):
        l0, l1 = 9.6, 23.0
        for k in range(6):
            l = l0 + (l1 - l0) * k / 5.0
            x, z = ap(23.0, side * l)
            box(MAT_WHITE, 0.3, 1.0, 0.3, x, 9.5, z, AXIS)
            box(MAT_STONE_LIGHT, 0.4, 0.13, 0.4, x, 10.5, z, AXIS)
            sphere(MAT_GOLD, 0.1, x, 10.75, z, 1)
        x, z = ap(23.0, side * (l0 + l1) / 2.0)
        box(MAT_WHITE, 0.22, 0.14, l1 - l0, x, 10.34, z, AXIS)
        box(MAT_WHITE, 0.18, 0.11, l1 - l0, x, 9.96, z, AXIS)
    # plaza lantern posts, planters and trees
    for s in (56.0, 74.0, 96.0, 118.0):
        for side in (-1, 1):
            x, z = ap(s, side * 17.5)
            lantern_post(x, z, 5.0, r=0.38)
            col_circle(x, z, 0.32, 5.4)
    for s in (66.0, 106.0):
        for side in (-1, 1):
            x, z = ap(s, side * 29.0)
            planter_tree(x, z, 0.9)
            col_box(x, z, 2.8, 2.8, 0.9, AXIS)
    # tree-lined side walks of the plaza, with benches and low flower beds
    for s in (60.0, 72.0, 84.0, 96.0, 108.0, 120.0):
        for side in (-1, 1):
            x, z = ap(s, side * 25.5)
            planter_tree(x, z, 0.92)
            col_box(x, z, 2.8, 2.8, 0.9, AXIS)
    for s in (66.0, 90.0, 114.0):
        for side in (-1, 1):
            x, z = ap(s, side * 21.8)
            stone_bench(x, z, AXIS)
    for s in (62.0, 82.0, 102.0, 122.0):
        for side in (-1, 1):
            x, z = ap(s, side * 32.0)
            flower_bed(x, z, 3.6, 1.5, AXIS)
    # Han Yu stele cleanly mounted on the upper terrace east wall (replacing the bay at l=-16)
    x, z = ap(23.18, -16.0)
    box(MAT_MARBLE, 0.32, 1.85, 6.2, x, 5.45, z, AXIS)
    x2, z2 = ap(23.36, -16.0)
    box(MAT_INK, 0.12, 1.25, 5.2, x2, 5.75, z2, AXIS)
    for k in range(7):
        xx, zz = ap(23.46, -18.1 + k * 0.70)
        box(MAT_GOLD, 0.06, 0.46, 0.38, xx, 6.14, zz, AXIS)


def east_gate() -> None:
    sx_gate = 0.85
    cx, cz = place_axis(lambda: gate_house(0.0), 160.0, 0.0, sx=sx_gate, sz=sx_gate)
    # side rooms (centre passage stays clear)
    for side in (-1, 1):
        x, z = ap(160.0, side * 5.8)
        col_box(x, z, 4.4, 6.8, 6.5, AXIS)
    for side in (-1, 1):
        x, z = ap(160.0, side * 2.55)
        col_circle(x, z, 0.45, 6.2)


def paifang() -> None:
    sc = 0.5
    yaw = FRONT_YAW
    place_local(lambda: paifang_gate(0.0), 212.0, 63.0, yaw=yaw, sx=sc, sz=sc)
    for lx, r, h in ((-9.0, 0.58, 9.6), (9.0, 0.58, 9.6), (-15.0, 0.46, 7.6), (15.0, 0.46, 7.6)):
        px, _, pz = xf_yaw((lx * sc, 0.0, 0.0), 212.0, 0.0, 63.0, yaw)
        col_circle(px, pz, r, h)


def riverside_bridge() -> None:
    pts = [(6.1, -77.2), (11.5, -91.1), (21.7, -89.4), (21.3, -85.9), (24.0, -84.2),
           (26.8, -85.3), (31.3, -79.8), (32.9, -82.3), (36.6, -80.5), (37.6, -90.5)]
    jiuqu_bridge(pts)


def build() -> None:
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    # ---------- main pavilion: built in the v1 local frame, then mapped to the real 17° axis ----------
    box(MAT_STONE_TRIM, 79.0, 0.7, 57.0, 0.0, 0.0, 0.0)
    box(MAT_STONE, 78.0, 3.4, 56.0, 0.0, 0.65, 0.0)
    box(MAT_STONE_TRIM, 78.8, 0.42, 56.8, 0.0, 3.62, 0.0)
    box(MAT_STONE_LIGHT, 66.0, 5.1, 46.0, 0.0, 4.0, 0.0)
    box(MAT_STONE_TRIM, 66.6, 0.42, 46.6, 0.0, 9.1, 0.0)
    for sx in (-1, 1):
        for i in range(-2, 3):
            z = i * 8.4
            box(MAT_STONE_DARK, 0.24, 2.6, 5.4, sx * 33.12, 5.0, z)
            box(MAT_STONE_LIGHT, 0.1, 2.1, 4.8, sx * 33.26, 5.25, z)
            sphere(MAT_STONE_DARK, 0.55, sx * 33.34, 6.3, z, 1, 0.22, 1.0, 1.0)
            for zz in (-1.5, 1.5):
                sphere(MAT_STONE_DARK, 0.34, sx * 33.34, 6.3, z + zz, 1, 0.22, 1.0, 1.0)
    # Upper terrace front/back carved stone relief bays strictly inside Z=±23.0 and clear of front stairs & Han Yu stele
    for zf in (1, -1):
        xs = (-24.0, -16.0, 24.0) if zf > 0 else (-24.0, -16.0, -8.0, 0.0, 8.0, 16.0, 24.0)
        for x in xs:
            box(MAT_STONE_DARK, 5.2, 2.3, 0.24, x, 5.4, zf * 23.08)
            box(MAT_STONE_LIGHT, 4.5, 1.65, 0.12, x, 5.72, zf * 23.20)
            sphere(MAT_STONE_DARK, 0.42, x, 6.55, zf * 23.28, 1, 1.0, 1.0, 0.25)
    # Crisp carved base water-table plinth on lower terrace corners
    box(MAT_STONE_DARK, 79.4, 0.55, 57.4, 0.0, 0.0, 0.0)
    balustrade_rect(63.4, 43.4, 9.5, 1.0, skip_front=True)

    y0 = 9.5
    t1 = tier(y0, 44.0, 25.0, 9.6, 56.0, 36.0, 6.2, 9, 0)
    t2 = tier(t1 - 0.35, 37.5, 21.5, 8.2, 49.5, 31.5, 5.8, 7, 1)
    t3 = tier(t2 - 0.35, 30.5, 17.5, 7.2, 42.5, 26.5, 6.2, 7, 2)

    gy = t1 - 3.55
    gz = 14.3
    gable_porch_roof(10.6, 11.2, 3.4, 0.0, gy, gz)
    pz = gz + 5.62
    tri_outer = [(-5.2, gy, pz), (5.2, gy, pz), (0.0, gy + 3.5, pz)]
    tri_outer_b = [(-5.2, gy, pz + 0.28), (5.2, gy, pz + 0.28), (0.0, gy + 3.5, pz + 0.28)]
    add_mesh(MAT_ROOF_DARK, tri_outer + tri_outer_b, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)])
    tri_inner = [(-4.2, gy + 0.12, pz + 0.3), (4.2, gy + 0.12, pz + 0.3), (0.0, gy + 2.8, pz + 0.3)]
    add_mesh(MAT_WALL, tri_inner, [(0, 1, 2)])
    for sx in (-1, 1):
        beam(MAT_ROOF_LIGHT, (sx * 4.2, gy + 0.12, pz + 0.36), (0.0, gy + 2.8, pz + 0.36), 0.12, 4)
    leaf = [
        (0.0, gy + 2.55, pz + 0.48),
        (0.0, gy + 2.1, pz + 0.83),
        (0.0, gy + 1.5, pz + 0.74),
        (0.0, gy + 1.15, pz + 0.48),
        (0.0, gy + 1.5, pz + 0.22),
        (0.0, gy + 2.1, pz + 0.13),
    ]
    add_mesh(MAT_BALCONY, leaf, [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)])
    for sx in (-1, 1):
        beam(MAT_ROOF_LIGHT, (sx * 4.6, gy + 0.1, pz + 0.2), (sx * 5.9, gy + 0.75, pz + 0.8), 0.16, 5)
        sphere(MAT_GOLD, 0.16, sx * 5.95, gy + 0.82, pz + 0.82, 1)
    box(MAT_GOLD, 10.2, 0.28, 0.4, 0.0, gy - 0.12, pz + 0.2)
    # Grounding vermilion porch columns supporting the projecting 抱厦 eaves down to terrace y=9.5
    for sx in (-1, 1):
        column(sx * 4.75, y0, pz - 0.65, gy - y0 - 0.1, 0.44)
    box(MAT_COLUMN, 10.2, 0.52, 0.68, 0.0, gy - 0.62, pz - 0.65)
    box(MAT_CAIHUA_BLUE, 10.4, 0.28, 0.34, 0.0, gy - 0.32, pz - 0.35)
    plaque_uv(gy - 1.72, pz + 0.04, 4.8, 1.25, 4, sides=(1,))
    box(MAT_COLUMN, 4.7, 0.28, 0.34, 0.0, gy - 1.9, pz + 0.05)

    # Position the three main-tower plaques proud of the outer colonnade & balcony rail, centered clear of eaves
    plaque(t3 - 10.6, 10.45, 8.6, 2.55, 3, row=0)   # 滕王阁 (top indigo-gold plaque)
    plaque(t2 - 9.8, 12.60, 7.6, 2.20, 4, row=1)    # 瑰伟绝特
    plaque(t1 - 12.8, 14.35, 7.4, 2.15, 4, row=2)   # 栋宇凌空
    for sx in (-13.0, -5.0, 5.0, 13.0):
        for zf in (1, -1):
            lantern(sx, t1 - 7.4, zf * 13.8, 0.48)
    # corner flagpoles with sleek tapered ceremonial pennants (upper terrace corners)
    for sx in (-1, 1):
        px, pz2 = sx * 31.2, 20.5
        cyl(MAT_STONE_LIGHT, 0.52, 0.62, 0.45, 8, px, 9.5, pz2)
        cyl(MAT_STONE_DARK, 0.26, 0.34, 0.38, 8, px, 9.95, pz2)
        cyl(MAT_INK, 0.10, 0.15, 10.6, 8, px, 10.3, pz2)
        sphere(MAT_GOLD, 0.22, px, 21.1, pz2, 2)
        bv = []
        segs = 8
        for i in range(segs + 1):
            u = i / segs
            bx = px + sx * (0.20 + u * 3.1)
            wave = math.sin(u * math.pi * 2.0) * 0.28 * u
            taper = 1.0 - u * 0.28
            mid_y = 19.65 - u * 0.35
            hh = 1.05 * taper
            bv.append((bx, mid_y + hh, pz2 + wave))
            bv.append((bx, mid_y - hh, pz2 + wave))
        bf = []
        for i in range(segs):
            a = i * 2
            b = a + 1
            c = a + 2
            dd = c + 1
            bf.append((a, c, b) if sx > 0 else (a, b, c))
            bf.append((b, c, dd) if sx > 0 else (b, dd, c))
        add_mesh(MAT_FLAG, bv, bf, smooth=True)
        # gold emblem & finial accent near hoist
        sphere(MAT_GOLD, 0.18, px + sx * 0.88, 19.95, pz2 + 0.08, 1, 1.2, 1.2, 0.38)

    def main_xf(x: float, y: float, z: float) -> tuple[float, float, float]:
        ax_ = z
        az_ = -_main_scale_x * x
        nx, _, nz = xf_yaw((ax_, 0.0, az_), 0.0, 0.0, 0.0, AXIS)
        return nx, y, nz
    transform_all(main_xf)

    # ---------- terrace collision: walkable east stairs and upper terrace, solids elsewhere ----------
    def cb(s: float, l: float, w: float, d: float, h: float) -> None:
        cx_, cz_ = ap(s, l)
        col_box(cx_, cz_, w, d, h, AXIS)

    # lower base up to the landing; upper tier up to the terrace top (both clear once feet rise above them)
    cb(0.0, 0.0, 56.2, 56.8, 3.92)
    cb(-0.45, 0.0, 45.7, 48.0, 9.50)
    # tower body and east porch
    cb(0.0, 0.0, 25.4, 32.0, 59.3)
    cb(16.2, 0.0, 8.8, 9.2, 28.0)
    # upper terrace balustrades (west, north, south and the two east segments flanking the stairs)
    cb(-21.7, 0.0, 0.5, 45.6, 10.75)
    cb(0.0, -22.8, 43.4, 0.5, 10.75)
    cb(0.0, 22.8, 43.4, 0.5, 10.75)
    cb(23.0, -16.4, 0.5, 13.2, 10.75)
    cb(23.0, 16.4, 0.5, 13.2, 10.75)
    # staircase cheeks and the exposed landing edges
    for side in (-1, 1):
        cb(29.3, side * 9.35, 13.6, 0.45, 10.6)
        cb(44.3, side * 7.25, 16.4, 0.45, 4.55)
        cb(36.15, side * 8.3, 0.4, 2.0, 4.6)
    # bronze ding standing on the upper terrace
    dxp, dzp = ap(20.6)
    col_circle(dxp, dzp, 1.05, 12.0)
    # walkable surfaces: upper flight, landing, lower flight, upper terrace
    surf_ramp(22.5, 34.8, -8.8, 8.8, 9.55, 4.05)
    surf_platform(34.8, 36.1, -9.1, 9.1, 4.05)
    surf_ramp(36.1, 52.42, -6.9, 6.9, 4.05, 0.03)
    surf_platform(-23.6, 22.6, -24.2, 24.2, 9.55)

    # ---------- core complex & entrances ----------
    plaza_and_core()

    # 挹翠亭 (north) / 压江亭 (south) + open green-tiled corridors
    place_local(lambda: two_eave_pavilion(11.5, 11.5), 11.0, -67.0, yaw=FRONT_YAW)
    col_box(11.0, -67.0, 13.0, 13.0, 11.5, FRONT_YAW)
    place_local(lambda: two_eave_pavilion(11.5, 11.5), -10.0, 50.0, yaw=FRONT_YAW)
    col_box(-10.0, 50.0, 13.0, 13.0, 11.5, FRONT_YAW)
    corridor([(-8.0, -26.0), (-10.0, -44.0), (-2.0, -56.0), (9.0, -62.0)])
    corridor([(-8.0, 24.0), (-10.0, 38.0), (-10.0, 44.0)])

    east_gate()
    stream_shops_ok = True
    street_shops()
    paifang()
    south_gate_pair()
    visitor_center()
    riverside_bridge()
    lake_embankments()
    garden_extras()
    riverfront()
    riverside_decks()
    riverside_dock()
    river_boats()
    north_garden()

    # ---------- finalize: one mesh per material, export GLB ----------
    uv_tiles = {
        "roof_green": 4.2,
        "stone_warm": 7.5,
        "stone_light": 6.2,
        "wall_red": 5.5,
    }
    pbr_textures.wire_pbr_maps(
        MAT_ROOF,
        pbr_textures.make_glazed_tile_maps(256, base_rgb=(21, 122, 102), tag="tw_peacock"),
        normal_strength=1.15,
    )
    pbr_textures.wire_pbr_maps(
        MAT_STONE,
        pbr_textures.make_ashlar_stone_maps(256, base_rgb=(216, 208, 192), tag="tw_stone_ivory", rows_n=6, cols_n=4),
        normal_strength=0.62,
    )
    pbr_textures.wire_pbr_maps(
        MAT_STONE_LIGHT,
        pbr_textures.make_ashlar_stone_maps(
            128, base_rgb=(236, 229, 214), tag="tw_stone_cream", rows_n=6, cols_n=4,
            include_norm=False, speckle=False,
        ),
    )
    pbr_textures.wire_pbr_maps(
        MAT_WALL,
        pbr_textures.make_wood_grain_maps(256, base_rgb=(200, 62, 38), tag="tw_cinnabar"),
    )
    pbr_textures.wire_pbr_maps(
        MAT_PLAQUE,
        {"base": pbr_textures.make_plaque_atlas(512)},
    )
    # Assign default lacquer-ground UV to non-quad plaque boxes so smaller signboards stay crisp dark indigo
    if "plaque_blue" in BMS:
        pbm = BMS["plaque_blue"]
        uv_layer = pbm.loops.layers.uv.get("UVMap") or pbm.loops.layers.uv.new("UVMap")
        for f in pbm.faces:
            if all(loop[uv_layer].uv.length < 1e-6 for loop in f.loops):
                for loop in f.loops:
                    loop[uv_layer].uv = (0.06, 0.90)
    total_tris = 0
    total_verts = 0
    mesh_objects = []
    for name, bm in BMS.items():
        mat = MATERIALS[name]
        bm.normal_update()
        if name in uv_tiles:
            pbr_textures.apply_box_uv(bm, uv_tiles[name])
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
        export_texcoords=True,
        export_tangents=False,
        export_normals=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        use_selection=False,
    )
    ax, az = ap(58.0)
    layout = {
        "approach": [round(ax, 2), round(az, 2)],
        "shapes": COLLIDERS,
        "surfaces": SURFACES,
        "footbridges": [
            {"id": "fb_tengwangge_jiuqu", "landmark_id": "lm_tengwangge", "width": 1.4,
             "points": [[6.1, -77.2], [11.5, -91.1], [21.7, -89.4], [21.3, -85.9], [24.0, -84.2],
                        [26.8, -85.3], [31.3, -79.8], [32.9, -82.3], [36.6, -80.5], [37.6, -90.5]]},
            {"id": "fb_tengwangge_pier", "landmark_id": "lm_tengwangge", "width": 4.8,
             "points": [[-49.6, 70.0], [-54.0, 70.0]]},
            {"id": "fb_tengwangge_step_n", "landmark_id": "lm_tengwangge", "width": 1.5,
             "points": [[-28.0, -52.0], [-31.0, -52.0]]},
            {"id": "fb_tengwangge_step_s", "landmark_id": "lm_tengwangge", "width": 1.5,
             "points": [[-47.1, 48.0], [-50.1, 48.0]]},
            {"id": "fb_tengwangge_deck_n", "landmark_id": "lm_tengwangge", "width": 5.6,
             "points": [[-29.8, -30.0], [-36.7, -30.0]]},
            {"id": "fb_tengwangge_deck_s", "landmark_id": "lm_tengwangge", "width": 5.6,
             "points": [[-43.1, 29.0], [-50.1, 29.0]]},
        ],
    }
    summary = {
        "asset": "lm_tengwangge",
        "file": os.path.relpath(OUT, ROOT),
        "bytes": os.path.getsize(OUT),
        "materials": len(mesh_objects),
        "verts": total_verts,
        "tris": total_tris,
        "tiers_top_y": round(t3, 2),
        "shapes": len(COLLIDERS),
    }
    print("TENGWANGGE_LAYOUT", json.dumps(layout, ensure_ascii=False))
    print("TENGWANGGE_SUMMARY", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    build()
