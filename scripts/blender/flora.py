"""Shared procedural Blender tree & willow builder for Nanchang hero landmarks.

Replaces blocky lollipop spheres and flat faceted saucers with organic
multi-segment trunks, buttress root flares, forked curved boughs, secondary
twigs, smooth-shaded billowing multi-lobe crowns with clean UVs, and graceful
two-tier fountain-draped weeping willows. Zero extra material slots required.
"""
from __future__ import annotations

import math

import bmesh  # type: ignore
from mathutils import Matrix  # type: ignore


def _h(seed: float) -> float:
    n = int(round(seed * 1000.0)) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = (n ^ (n >> 16)) & 0xFFFFFFFF
    return (n % 10000) / 10000.0


def _segment(
    bm,
    to_bl,
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    r0: float,
    r1: float,
    seg: int = 6,
) -> None:
    pa = to_bl(*a)
    pb = to_bl(*b)
    delta = pb - pa
    length = delta.length
    if length < 1e-4:
        return
    m = Matrix.Translation((pa + pb) * 0.5) @ delta.to_track_quat("Z", "Y").to_matrix().to_4x4()
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=r0, radius2=r1, depth=length, matrix=m,
    )
    for v in res["verts"]:
        for f in v.link_faces:
            if len(f.verts) == 4:
                f.smooth = True


def _foliage_lobe(
    bm,
    to_bl,
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    ry: float,
    rz: float,
    yaw: float,
    seed: float,
    *,
    u_seg: int = 7,
    v_seg: int = 5,
) -> None:
    """Smooth-shaded organic billowing leaf lobe with sinusoidal wobble and clean UVs."""
    uv_layer = bm.loops.layers.uv.verify()
    res = bmesh.ops.create_uvsphere(bm, u_segments=u_seg, v_segments=v_seg, radius=1.0)
    verts = res["verts"]
    cy_bl = cy
    cx_bl = cx
    cz_bl = -cz
    cos_y = math.cos(yaw)
    sin_y = math.sin(yaw)
    local_uv: dict = {}

    for v in verts:
        vx, vy, vz = v.co.x, v.co.y, v.co.z
        # Multi-frequency billowing wobble matching the city's smooth camphor/osmanthus trees
        wob = (
            1.0
            + 0.14 * math.sin(vx * 2.6 + seed * 1.7)
            + 0.11 * math.sin(vz * 3.1 + seed * 0.9)
            + 0.10 * math.cos(vy * 2.9 + seed * 2.3)
            + 0.06 * math.sin((vx + vy + vz) * 4.8 + seed * 1.1)
        )
        # Gentle underside tuck (rounded cushion, never a flat pancake saucer)
        v_scale = 0.84 if vz < 0.0 else 1.05
        sx = vx * rx * wob
        sy = vy * rz * wob
        sz = vz * ry * wob * v_scale
        rx_ = sx * cos_y - sy * sin_y
        ry_ = sx * sin_y + sy * cos_y
        v.co.x = cx_bl + rx_
        v.co.y = cz_bl + ry_
        v.co.z = cy_bl + sz
        # Tiled spherical-ish UV for dappled leaf textures
        u = 0.5 + math.atan2(vy, vx) / (2.0 * math.pi)
        vv = 0.5 + math.asin(max(-1.0, min(1.0, vz))) / math.pi
        local_uv[v] = (u * 2.4, vv * 1.8)

    seen_faces = set()
    for v in verts:
        for f in v.link_faces:
            if f in seen_faces:
                continue
            seen_faces.add(f)
            f.smooth = True
            ref_u = None
            for loop in f.loops:
                u, vv = local_uv.get(loop.vert, (0.5, 0.5))
                if ref_u is None:
                    ref_u = u
                elif u - ref_u > 1.2:
                    u -= 2.4
                elif ref_u - u > 1.2:
                    u += 2.4
                loop[uv_layer].uv = (u, vv)


def add_broadleaf_tree(
    bm_for,
    to_bl,
    x: float,
    y0: float,
    z: float,
    scale: float,
    bark_mat,
    leaf_mats: list,
    *,
    compact: bool = False,
) -> None:
    """Sculpted camphor / osmanthus broadleaf tree with roots, boughs, twigs & billowing rounded crown."""
    seed = (x * 13.7 + z * 29.3) * 0.1
    lean_x = (_h(seed + 1.1) - 0.5) * 0.42 * scale
    lean_z = (_h(seed + 2.2) - 0.5) * 0.42 * scale
    trunk_h = (2.75 + _h(seed + 3.3) * 0.65) * scale
    rb = 0.27 * scale
    bark_bm = bm_for(bark_mat)

    # 4-segment tapered gently curved trunk
    pts = [
        (x, y0 - 0.05, z),
        (x + lean_x * 0.28, y0 + trunk_h * 0.34, z + lean_z * 0.28),
        (x + lean_x * 0.68, y0 + trunk_h * 0.70, z + lean_z * 0.68),
        (x + lean_x, y0 + trunk_h, z + lean_z),
    ]
    rads = [rb * 1.18, rb * 0.86, rb * 0.68, rb * 0.50]
    seg_n = 6 if compact else 7
    for i in range(3):
        _segment(bark_bm, to_bl, pts[i], pts[i + 1], rads[i], rads[i + 1], seg_n)

    # 4 organic buttress root flares seated into the ground
    for ri in range(4):
        ra = ri * math.pi * 0.5 + _h(seed + 10.0 + ri) * 0.7
        _segment(
            bark_bm, to_bl,
            (x + math.cos(ra) * rb * 1.78, y0 - 0.04, z + math.sin(ra) * rb * 1.78),
            (x + math.cos(ra) * rb * 0.30, y0 + 0.50 * scale, z + math.sin(ra) * rb * 0.30),
            rb * 0.42, rb * 0.20, 5,
        )

    # Forked sweeping primary boughs + secondary twigs tucked into billowing lobes
    bough_count = 3 if compact else 5
    bough_tips: list[tuple[float, float, float, float]] = []
    fork = pts[2]
    crown_top = pts[3]
    for bi in range(bough_count):
        ang = (bi / bough_count) * math.pi * 2.0 + _h(seed + 20.0 + bi) * 0.55
        origin = fork if bi % 2 == 0 else crown_top
        reach = (1.10 + _h(seed + 30.0 + bi) * 0.62) * scale
        rise = (1.12 + _h(seed + 40.0 + bi) * 0.72) * scale
        mid = (
            origin[0] + math.cos(ang) * reach * 0.55,
            origin[1] + rise * 0.62,
            origin[2] + math.sin(ang) * reach * 0.55,
        )
        tip = (
            origin[0] + math.cos(ang) * reach,
            origin[1] + rise,
            origin[2] + math.sin(ang) * reach,
        )
        _segment(bark_bm, to_bl, origin, mid, rb * 0.40, rb * 0.25, 5)
        _segment(bark_bm, to_bl, mid, tip, rb * 0.25, rb * 0.13, 4)
        bough_tips.append((tip[0], tip[1], tip[2], ang))
        if not compact:
            ta = ang + (0.52 if bi % 2 == 0 else -0.52)
            tr = (0.55 + _h(seed + 60.0 + bi) * 0.24) * scale
            ttip = (mid[0] + math.cos(ta) * tr, mid[1] + 0.58 * scale, mid[2] + math.sin(ta) * tr)
            _segment(bark_bm, to_bl, mid, ttip, rb * 0.17, rb * 0.08, 4)
            bough_tips.append((ttip[0], ttip[1], ttip[2], ta))

    # Rounded, asymmetric multi-lobe billowing crown (dark recessed heart, sunlit rounded puffs)
    n_mats = len(leaf_mats)
    dark_mat = leaf_mats[0]
    light_mat = leaf_mats[-1] if n_mats > 1 else leaf_mats[0]
    mid_mat = leaf_mats[min(1, n_mats - 1)]
    u_main, v_main = (5, 4) if compact else (6, 4)
    u_sub, v_sub = (5, 3) if compact else (5, 4)

    core_y = crown_top[1] + 1.05 * scale
    # Deep inner foliage heart hiding bare branch gaps
    _foliage_lobe(
        bm_for(dark_mat), to_bl,
        crown_top[0], core_y - 0.10 * scale, crown_top[2],
        1.28 * scale, 0.96 * scale, 1.22 * scale, seed + 0.4, seed + 99.0,
        u_seg=u_main, v_seg=v_main,
    )
    # Sunlit asymmetric dome apex
    _foliage_lobe(
        bm_for(light_mat), to_bl,
        crown_top[0] + (_h(seed + 71.0) - 0.5) * 0.5 * scale,
        core_y + 1.05 * scale,
        crown_top[2] + (_h(seed + 72.0) - 0.5) * 0.5 * scale,
        1.22 * scale, 0.94 * scale, 1.12 * scale, seed, seed + 101.0,
        u_seg=u_main, v_seg=v_main,
    )
    # Mid-shoulder balancing lobe
    _foliage_lobe(
        bm_for(mid_mat), to_bl,
        crown_top[0] + (_h(seed + 73.0) - 0.5) * 0.8 * scale,
        core_y + 0.52 * scale,
        crown_top[2] + (_h(seed + 74.0) - 0.5) * 0.8 * scale,
        1.30 * scale, 0.88 * scale, 1.18 * scale, seed + 1.1, seed + 102.0,
        u_seg=u_main, v_seg=v_main,
    )

    for idx, (tx, ty, tz, ang) in enumerate(bough_tips):
        lower_shade = idx % 3 == 0
        m = dark_mat if lower_shade else (light_mat if ty > core_y + 0.25 * scale else mid_mat)
        pr = (0.86 + _h(seed + 120.0 + idx) * 0.34) * scale
        _foliage_lobe(
            bm_for(m), to_bl,
            tx, ty + (0.34 if not lower_shade else 0.14) * scale, tz,
            pr * 1.06, pr * 0.78, pr * 0.96, ang, seed + 140.0 + idx,
            u_seg=u_sub if lower_shade else u_main,
            v_seg=v_sub if lower_shade else v_main,
        )
        if not compact and idx < 5:
            # Airy rounded sunlit upper-outer cluster breaking up the crown silhouette
            _foliage_lobe(
                bm_for(light_mat), to_bl,
                tx + math.cos(ang) * 0.42 * scale,
                ty + 0.72 * scale,
                tz + math.sin(ang) * 0.42 * scale,
                pr * 0.74, pr * 0.58, pr * 0.68, ang + 0.9, seed + 180.0 + idx,
                u_seg=u_sub, v_seg=v_sub,
            )


def _willow_drape(
    bm,
    to_bl,
    ax: float,
    ay: float,
    az: float,
    ang: float,
    flen: float,
    out_arch: float,
    sway: float,
    base_w: float,
    scale: float,
) -> None:
    """Single curved tapered fountain-arching weeping willow frond with UVs."""
    uv_layer = bm.loops.layers.uv.verify()
    tx, tz = -math.sin(ang), math.cos(ang)
    ox, oz = math.cos(ang), math.sin(ang)
    segs = 4
    rows = []
    for s_i in range(segs + 1):
        t = s_i / segs
        # Arch outward smoothly near the top, then drape softly downward
        rad_off = out_arch * math.sin(t * math.pi * 0.62) * scale
        lat_off = sway * math.sin(t * math.pi) * scale
        cx_ = ax + ox * rad_off + tx * lat_off
        cy_ = ay - flen * (0.68 * t + 0.32 * t * t)
        cz_ = az + oz * rad_off + tz * lat_off
        # Slightly fuller in upper-mid curtain, tapering delicately to tip
        w_prof = 0.85 + 0.35 * math.sin(t * math.pi * 0.75) - 0.92 * (t ** 1.35)
        hw = max(0.025 * scale, base_w * max(0.18, w_prof) * scale)
        v0 = bm.verts.new(to_bl(cx_ - tx * hw, cy_, cz_ - tz * hw))
        v1 = bm.verts.new(to_bl(cx_ + tx * hw, cy_, cz_ + tz * hw))
        rows.append((v0, v1, t))
    for s_i in range(segs):
        v00, v01, t0 = rows[s_i]
        v10, v11, t1 = rows[s_i + 1]
        try:
            f = bm.faces.new((v00, v01, v11, v10))
            f.smooth = True
            uvs = ((0.0, t0), (1.0, t0), (1.0, t1), (0.0, t1))
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
        except ValueError:
            pass


def add_weeping_willow(
    bm_for,
    to_bl,
    x: float,
    y0: float,
    z: float,
    scale: float,
    bark_mat,
    leaf_mats: list,
) -> None:
    """Graceful riverside weeping willow with leaning trunk, full dome crown & two-tier curved drapes."""
    seed = (x * 19.3 + z * 11.7) * 0.1
    lean_x = (0.42 + _h(seed + 1.0) * 0.34) * scale * (1.0 if _h(seed + 2.0) > 0.5 else -1.0)
    lean_z = (_h(seed + 3.0) - 0.5) * 0.52 * scale
    trunk_h = (3.45 + _h(seed + 4.0) * 0.45) * scale
    rb = 0.29 * scale
    bark_bm = bm_for(bark_mat)

    pts = [
        (x, y0 - 0.05, z),
        (x + lean_x * 0.30, y0 + trunk_h * 0.35, z + lean_z * 0.30),
        (x + lean_x * 0.70, y0 + trunk_h * 0.72, z + lean_z * 0.70),
        (x + lean_x, y0 + trunk_h, z + lean_z),
    ]
    rads = [rb * 1.22, rb * 0.88, rb * 0.68, rb * 0.48]
    for i in range(3):
        _segment(bark_bm, to_bl, pts[i], pts[i + 1], rads[i], rads[i + 1], 7)
    for ri in range(4):
        ra = ri * math.pi * 0.5 + 0.35
        _segment(
            bark_bm, to_bl,
            (x + math.cos(ra) * rb * 1.80, y0 - 0.04, z + math.sin(ra) * rb * 1.80),
            (x + math.cos(ra) * rb * 0.32, y0 + 0.55 * scale, z + math.sin(ra) * rb * 0.32),
            rb * 0.42, rb * 0.20, 5,
        )

    top = pts[3]
    dark_mat = leaf_mats[0]
    light_mat = leaf_mats[-1] if len(leaf_mats) > 1 else leaf_mats[0]

    # Full rounded drooping willow crown built from billowing smooth lobes
    _foliage_lobe(
        bm_for(dark_mat), to_bl,
        top[0], top[1] + 0.85 * scale, top[2],
        1.48 * scale, 1.05 * scale, 1.38 * scale, seed + 0.5, seed + 88.0,
        u_seg=7, v_seg=5,
    )
    _foliage_lobe(
        bm_for(light_mat), to_bl,
        top[0] + (_h(seed + 89.0) - 0.5) * 0.4 * scale,
        top[1] + 1.62 * scale,
        top[2] + (_h(seed + 90.0) - 0.5) * 0.4 * scale,
        1.62 * scale, 1.02 * scale, 1.48 * scale, seed, seed + 91.0,
        u_seg=7, v_seg=5,
    )

    for bi in range(5):
        ang = (bi / 5.0) * math.pi * 2.0 + _h(seed + 10.0 + bi) * 0.45
        reach = (1.58 + _h(seed + 20.0 + bi) * 0.52) * scale
        mid = (
            top[0] + math.cos(ang) * reach * 0.58,
            top[1] + 1.08 * scale,
            top[2] + math.sin(ang) * reach * 0.58,
        )
        tip = (
            top[0] + math.cos(ang) * reach,
            top[1] + 0.58 * scale,
            top[2] + math.sin(ang) * reach,
        )
        _segment(bark_bm, to_bl, top, mid, rb * 0.34, rb * 0.18, 5)
        _segment(bark_bm, to_bl, mid, tip, rb * 0.18, rb * 0.08, 4)
        _foliage_lobe(
            bm_for(light_mat if bi % 2 == 0 else dark_mat), to_bl,
            mid[0], mid[1] + 0.40 * scale, mid[2],
            1.16 * scale, 0.78 * scale, 1.06 * scale, ang, seed + 40.0 + bi,
            u_seg=6, v_seg=4,
        )
        _foliage_lobe(
            bm_for(dark_mat if bi % 2 == 0 else light_mat), to_bl,
            tip[0], tip[1] + 0.25 * scale, tip[2],
            0.96 * scale, 0.68 * scale, 0.88 * scale, ang + 0.5, seed + 60.0 + bi,
            u_seg=6, v_seg=4,
        )

    # Outer cascade: 18 gracefully outward-arching willow drapes around the full crown perimeter
    for fi in range(18):
        fa = (fi / 18.0) * math.pi * 2.0 + (_h(seed + 100.0 + fi) - 0.5) * 0.20
        rr = (1.65 + _h(seed + 120.0 + fi) * 0.55) * scale
        ay = top[1] + (0.62 + _h(seed + 140.0 + fi) * 0.65) * scale
        flen = (2.65 + _h(seed + 160.0 + fi) * 1.45) * scale
        out_arch = 0.46 + _h(seed + 180.0 + fi) * 0.36
        sway = (_h(seed + 200.0 + fi) - 0.5) * 0.36
        lm = light_mat if fi % 3 != 0 else dark_mat
        _willow_drape(
            bm_for(lm), to_bl,
            top[0] + math.cos(fa) * rr, ay, top[2] + math.sin(fa) * rr,
            fa, flen, out_arch, sway, 0.24, scale,
        )

    # Inner deeper curtain: 10 shaded longer drapes giving volumetric depth from every angle
    for fi in range(10):
        fa = (fi / 10.0) * math.pi * 2.0 + 0.18 + (_h(seed + 240.0 + fi) - 0.5) * 0.24
        rr = (0.98 + _h(seed + 260.0 + fi) * 0.38) * scale
        ay = top[1] + (0.45 + _h(seed + 280.0 + fi) * 0.35) * scale
        flen = (2.95 + _h(seed + 300.0 + fi) * 1.25) * scale
        out_arch = 0.24 + _h(seed + 320.0 + fi) * 0.18
        sway = (_h(seed + 340.0 + fi) - 0.5) * 0.28
        _willow_drape(
            bm_for(dark_mat), to_bl,
            top[0] + math.cos(fa) * rr, ay, top[2] + math.sin(fa) * rr,
            fa, flen, out_arch, sway, 0.27, scale,
        )
