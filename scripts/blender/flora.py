"""Shared procedural Blender tree & weeping willow builder for Nanchang hero landmarks.

Paper-cut bonsai style (``国潮纸雕盆景``) matching the clean, saturated architectural
maquette language of the landmarks:
- smooth continuous tapered trunks with an integrated root-flare/buttress profile;
- curved tapering boughs;
- solid stacked "cloud pad" canopy lobes with a light domed paper-cut top and a
  darker rim/side (two-tone layered relief, no alpha cutout cards, no noisy foliage
  texture, no spheres);
- weeping willows: a layered cloud-pad umbrella cap over bunches of solid curved
  tapered leaf-ribbons ("柳丝"), clamped above the planter rim.

Uses only the existing bark + leaf material slots (no added textures), so GLB
material/image/texture budgets stay untouched.
"""
from __future__ import annotations

import math

import bmesh  # type: ignore
import bpy  # type: ignore
from mathutils import Vector  # type: ignore

_PREPARED_MATS: set[str] = set()

# Warm and lift the raw leaf material colours so flat-shaded paper-cut pads read
# as fresh jade greens (instead of dark blue-greens) under the shared daylight rig.
LEAF_COLOUR_TINT = (1.28, 1.36, 1.16)


def _h(seed: float) -> float:
    n = int(round(seed * 1000.0)) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = (n ^ (n >> 16)) & 0xFFFFFFFF
    return (n % 10000) / 10000.0


class _Rng:
    def __init__(self, seed: float) -> None:
        self.state = (int(round(seed * 100000.0)) * 2654435761 + 1013904223) & 0xFFFFFFFF

    def f(self) -> float:
        self.state = (self.state * 1664525 + 1013904223) & 0xFFFFFFFF
        return ((self.state >> 8) & 0xFFFFFF) / 16777216.0

    def range(self, a: float, b: float) -> float:
        return a + (b - a) * self.f()


def _leaf_list(leaf_mats) -> list:
    if isinstance(leaf_mats, (list, tuple)):
        mats = list(leaf_mats)
    else:
        mats = [leaf_mats]
    mats = [m for m in mats if m is not None]
    return mats or ([leaf_mats] if leaf_mats is not None else [])


def _prepare_leaf_material(mat) -> None:
    """Flat paper-cut leaf material: no texture, safe double-sided, slightly lifted."""
    key = mat.name
    if key in _PREPARED_MATS:
        return
    _PREPARED_MATS.add(key)
    nt = mat.node_tree
    if nt is None:
        mat.use_nodes = True
        nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") if nt else None
    if bsdf is not None:
        base = bsdf.inputs["Base Color"].default_value
        bsdf.inputs["Base Color"].default_value = (
            min(1.0, base[0] * LEAF_COLOUR_TINT[0]),
            min(1.0, base[1] * LEAF_COLOUR_TINT[1]),
            min(1.0, base[2] * LEAF_COLOUR_TINT[2]),
            1.0,
        )
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = 0.86
    mat.use_backface_culling = False


def _leaf_palette(leaf_mats: list) -> tuple[object, object, object]:
    """Return (dark, mid, light) leaf materials from the model's existing slots."""
    mats = _leaf_list(leaf_mats)
    for m in mats:
        _prepare_leaf_material(m)
    dark = mats[0]
    light = mats[-1]
    mid = mats[min(1, len(mats) - 1)]
    return dark, mid, light


# ---------------------------------------------------------------------------
# Trunk & branch tubes
# ---------------------------------------------------------------------------

def _trunk(
    bm,
    to_bl,
    x: float,
    y0: float,
    z: float,
    height: float,
    rb: float,
    lean_x: float,
    lean_z: float,
    *,
    lobes: int = 4,
    sides: int = 10,
    rings: int = 6,
    top_ratio: float = 0.42,
    flare: float = 0.65,
    seed: float = 0.0,
) -> None:
    """One continuous tapered trunk with integrated root flare & buttress ridges."""
    uv_layer = bm.loops.layers.uv.verify()
    sc = rb / 0.28
    phase = _h(seed * 7.0 + 1.0) * math.pi * 2.0
    rows = []
    ts = [pow(j / rings, 1.35) for j in range(rings + 1)]
    for t in ts:
        y = y0 - 0.04 + t * (height + 0.04)
        hrel = max(0.0, t * height)
        ox = x + lean_x * pow(t, 1.8)
        oz = z + lean_z * pow(t, 1.8)
        base_r = rb * (top_ratio + (1.0 - top_ratio) * pow(1.0 - t, 0.9))
        fl = rb * flare * math.exp(-hrel / (0.28 * sc + 0.12))
        lobe_amp = rb * 0.58 * math.exp(-hrel / (0.42 * sc + 0.18))
        ring = []
        for i in range(sides):
            a = (i / sides) * math.pi * 2.0 + phase
            lobe = 0.5 + 0.5 * math.cos(lobes * a + phase)
            r = base_r + fl * (0.35 + 0.65 * lobe) + lobe_amp * pow(lobe, 2.4)
            r *= 1.0 + 0.035 * math.sin(a * 3.0 + y * 0.8 + phase) * min(1.0, t * 2.0)
            ring.append(bm.verts.new(to_bl(ox + math.cos(a) * r, y, oz + math.sin(a) * r)))
        rows.append((ring, t, y))
    for j in range(rings):
        r0, t0, y0j = rows[j]
        r1, t1, y1j = rows[j + 1]
        for i in range(sides):
            ni = (i + 1) % sides
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.smooth = True
            for loop, uv in zip(
                f.loops,
                ((i / sides * 2.0, (y0j - y0) / 2.0), ((i + 1) / sides * 2.0, (y0j - y0) / 2.0),
                 ((i + 1) / sides * 2.0, (y1j - y0) / 2.0), (i / sides * 2.0, (y1j - y0) / 2.0)),
            ):
                loop[uv_layer].uv = uv


def _tube(bm, to_bl, pts: list[Vector], rads: list[float], sides: int = 5) -> None:
    """Smooth swept tube through a polyline of game-space points (no stacked-cone seams)."""
    uv_layer = bm.loops.layers.uv.verify()
    rows = []
    acc = 0.0
    for i, p in enumerate(pts):
        if i == 0:
            tan = pts[1] - pts[0]
        elif i == len(pts) - 1:
            tan = pts[-1] - pts[-2]
        else:
            tan = pts[i + 1] - pts[i - 1]
        if tan.length < 1e-6:
            tan = Vector((0.0, 1.0, 0.0))
        tan = tan.normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(tan.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        uvec = tan.cross(ref)
        if uvec.length < 1e-5:
            uvec = tan.cross(Vector((0.0, 1.0, 0.0)))
        uvec.normalize()
        vvec = tan.cross(uvec).normalized()
        if i > 0:
            acc += (p - pts[i - 1]).length
        r = rads[i]
        ring = []
        for k in range(sides):
            a = (k / sides) * math.pi * 2.0
            q = p + uvec * (math.cos(a) * r) + vvec * (math.sin(a) * r)
            ring.append(bm.verts.new(to_bl(q.x, q.y, q.z)))
        rows.append((ring, acc))
    for j in range(len(rows) - 1):
        r0, a0 = rows[j]
        r1, a1 = rows[j + 1]
        for i in range(sides):
            ni = (i + 1) % sides
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.smooth = True
            for loop, uv in zip(
                f.loops,
                ((i / sides * 2.0, a0 / 1.6), ((i + 1) / sides * 2.0, a0 / 1.6),
                 ((i + 1) / sides * 2.0, a1 / 1.6), (i / sides * 2.0, a1 / 1.6)),
            ):
                loop[uv_layer].uv = uv


def _bezier(p0: Vector, p1: Vector, p2: Vector, t: float) -> Vector:
    u = 1.0 - t
    return p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)


def _branch(
    bm, to_bl, p0: Vector, p1: Vector, p2: Vector, r0: float, r1: float,
    sides: int = 5, segs: int = 4,
) -> Vector:
    pts = [_bezier(p0, p1, p2, i / segs) for i in range(segs + 1)]
    rads = [r0 + (r1 - r0) * pow(i / segs, 0.85) for i in range(segs + 1)]
    _tube(bm, to_bl, pts, rads, sides)
    return pts[-1]


# ---------------------------------------------------------------------------
# Paper-cut cloud canopy pads
# ---------------------------------------------------------------------------

def _outline_radius(theta: float, radius: float, lobes: int, phase: float) -> float:
    scallop = abs(math.cos(lobes * theta + phase)) ** 0.62
    wobble = 1.0 + 0.045 * math.sin(2.0 * theta + phase * 1.3)
    return radius * (0.845 + 0.155 * scallop) * wobble


def _pad_xform(lx: float, ly: float, lz: float, cx: float, cy: float, cz: float,
               yaw: float, tilt_x: float, tilt_z: float) -> tuple[float, float, float]:
    ca, sa = math.cos(yaw), math.sin(yaw)
    x = lx * ca + lz * sa
    z = -lx * sa + lz * ca
    y = ly
    ct, st = math.cos(tilt_x), math.sin(tilt_x)
    y, z = y * ct - z * st, y * st + z * ct
    c2, s2 = math.cos(tilt_z), math.sin(tilt_z)
    x, y = x * c2 - y * s2, x * s2 + y * c2
    return (cx + x, cy + y, cz + z)


def _cloud_pad(
    light_bm,
    side_bm,
    to_bl,
    cx: float, cy: float, cz: float,
    radius: float, thick: float,
    *,
    lobes: int = 4,
    phase: float = 0.0,
    yaw: float = 0.0,
    tilt_x: float = 0.0,
    tilt_z: float = 0.0,
    sides: int = 18,
) -> None:
    """Solid two-tone paper-cut canopy pad: light domed top + dark rim/side/bottom."""
    ring_specs = []
    for i in range(sides):
        th = (i / sides) * math.pi * 2.0
        ring_specs.append((th, _outline_radius(th, radius, lobes, phase)))

    def P(th: float, rr: float, yy: float) -> tuple[float, float, float]:
        return _pad_xform(math.cos(th) * rr, yy, math.sin(th) * rr, cx, cy, cz, yaw, tilt_x, tilt_z)

    def add_ring(bm, frac_r: float, yy: float):
        verts = []
        for th, rr in ring_specs:
            p = P(th, rr * frac_r, yy)
            verts.append(bm.verts.new(to_bl(p[0], p[1], p[2])))
        return verts

    # Top (light) dome: centre -> inner ring -> shoulder ring.
    top_center = light_bm.verts.new(to_bl(*P(0.0, 0.0, thick)))
    ring_a = add_ring(light_bm, 0.56, thick * 0.96)
    ring_b = add_ring(light_bm, 0.93, thick * 0.78)
    for i in range(sides):
        j = (i + 1) % sides
        f = light_bm.faces.new((top_center, ring_a[i], ring_a[j]))
        f.smooth = True
        f2 = light_bm.faces.new((ring_a[i], ring_b[i], ring_b[j], ring_a[j]))
        f2.smooth = True

    # Rim & underside (dark): shoulder -> outer skirt -> tucked bottom -> centre.
    ring_b2 = add_ring(side_bm, 0.93, thick * 0.78)
    ring_c = add_ring(side_bm, 1.0, thick * 0.50)
    ring_d = add_ring(side_bm, 0.86, thick * 0.08)
    bottom_center = side_bm.verts.new(to_bl(*P(0.0, 0.0, 0.0)))
    for i in range(sides):
        j = (i + 1) % sides
        f = side_bm.faces.new((ring_b2[i], ring_c[i], ring_c[j], ring_b2[j]))
        f.smooth = True
        f2 = side_bm.faces.new((ring_c[i], ring_d[i], ring_d[j], ring_c[j]))
        f2.smooth = True
        f3 = side_bm.faces.new((ring_d[i], bottom_center, ring_d[j]))
        f3.smooth = False


# ---------------------------------------------------------------------------
# Paper-cut willow leaf ribbons ("柳丝")
# ---------------------------------------------------------------------------

def _paper_ribbon(
    bm,
    to_bl,
    attach: Vector,
    out: Vector,
    flen: float,
    out_arch: float,
    sway: float,
    width: float,
    twist: float,
    *,
    rows_n: int = 5,
) -> None:
    """Solid curved lancet leaf ribbon that arches out and hangs down to a pointed tip."""
    tangent = Vector((-out.z, 0.0, out.x))
    up = Vector((0.0, 1.0, 0.0))
    rows = []
    for j in range(rows_n):
        t = j / rows_n
        rad_off = out_arch * math.sin(t * math.pi * 0.62)
        lat = sway * math.sin(t * math.pi * 1.1 + 0.4)
        drop = flen * (0.62 * t + 0.38 * t * t)
        c = attach + out * rad_off + tangent * lat + Vector((0.0, -drop, 0.0))
        wid = width * (0.35 + 0.75 * math.sin(math.pi * min(1.0, 0.10 + t * 0.95))) * (1.0 - t ** 4)
        tw = twist * math.sin(t * math.pi * 0.85)
        wdir = tangent * math.cos(tw) + up * math.sin(tw)
        rows.append((
            bm.verts.new(to_bl(*(c - wdir * (wid * 0.5)))),
            bm.verts.new(to_bl(*(c + wdir * (wid * 0.5)))),
        ))
    # pointed tip vertex
    t = 1.0
    rad_off = out_arch * math.sin(t * math.pi * 0.62)
    lat = sway * math.sin(t * math.pi * 1.1 + 0.4)
    drop = flen
    tip_c = attach + out * rad_off + tangent * lat + Vector((0.0, -drop, 0.0))
    tip = bm.verts.new(to_bl(tip_c.x, tip_c.y, tip_c.z))
    for j in range(rows_n - 1):
        a0, a1 = rows[j]
        b0, b1 = rows[j + 1]
        f = bm.faces.new((a0, a1, b1, b0))
        f.smooth = True
    last0, last1 = rows[-1]
    f1 = bm.faces.new((last0, last1, tip))
    f1.smooth = True


# ---------------------------------------------------------------------------
# Broadleaf trees (camphor / osmanthus / ginkgo / blossom variants)
# ---------------------------------------------------------------------------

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
    """Paper-cut broadleaf tree: sculpted trunk, curved boughs, stacked cloud-pad crown."""
    dark_mat, mid_mat, light_mat = _leaf_palette(leaf_mats)
    dark_bm = bm_for(dark_mat)
    light_bm = bm_for(light_mat)
    mid_bm = bm_for(mid_mat)
    bark_bm = bm_for(bark_mat)
    rng = _Rng((x * 13.7 + z * 29.3) * 0.1 + scale * 3.7)
    seed = (x * 13.7 + z * 29.3) * 0.1

    trunk_h = (2.45 + rng.range(0.0, 0.40)) * scale * (0.94 if compact else 1.0)
    rb = 0.28 * scale * (0.92 if compact else 1.0)
    lean_x = rng.range(-0.20, 0.20) * scale
    lean_z = rng.range(-0.20, 0.20) * scale
    _trunk(
        bark_bm, to_bl, x, y0, z, trunk_h, rb, lean_x, lean_z,
        lobes=4, sides=10, rings=6, top_ratio=0.45, flare=0.62, seed=seed,
    )
    top = Vector((x + lean_x, y0 + trunk_h, z + lean_z))
    cr = (1.42 if compact else 1.85) * scale
    ry = (1.02 if compact else 1.28) * scale
    cc = top + Vector((0.0, ry * 0.62, 0.0))

    # Stacked paper-cut cloud pads: main crown + side lobes + top cap.
    pads: list[tuple[float, float, float, float, float, float, str]] = []
    pads.append((0.0, 0.05, 0.0, cr * 0.98, cr * 0.58, rng.range(0, math.pi), "light"))
    side_n = 2 if compact else 3
    base_a = rng.range(0.0, math.pi * 2.0)
    for i in range(side_n):
        a = base_a + (i / side_n) * math.pi * 2.0 + rng.range(-0.18, 0.18)
        rr = cr * rng.range(0.54, 0.66)
        pads.append((
            math.cos(a) * rr, rng.range(-0.28, 0.10) * ry, math.sin(a) * rr,
            cr * rng.range(0.60, 0.72), cr * rng.range(0.42, 0.50), rng.range(0, math.pi),
            "mid" if i % 2 == 0 else "light",
        ))
    pads.append((
        rng.range(-0.14, 0.14) * cr, ry * 0.64, rng.range(-0.14, 0.14) * cr,
        cr * (0.62 if compact else 0.58), cr * 0.42, rng.range(0, math.pi), "light",
    ))
    if not compact:
        a2 = base_a + math.pi
        rr = cr * 0.50
        pads.append((
            math.cos(a2) * rr, ry * -0.34, math.sin(a2) * rr,
            cr * 0.58, cr * 0.40, rng.range(0, math.pi), "mid",
        ))

    # Boughs reach from the upper trunk into the pad cluster bases.
    n_limbs = 3 if compact else 5
    for i in range(n_limbs):
        ang = base_a + (i / n_limbs) * math.pi * 2.0 + rng.range(-0.28, 0.28)
        out = Vector((math.cos(ang), 0.0, math.sin(ang)))
        ot = 0.76 if i == 0 else rng.range(0.55, 0.96)
        p0 = Vector((x + lean_x * pow(ot, 1.8), y0 + trunk_h * ot, z + lean_z * pow(ot, 1.8)))
        reach = cr * rng.range(0.46, 0.62)
        height = ry * rng.range(-0.16, 0.26)
        p2 = cc + out * reach + Vector((0.0, height, 0.0))
        p1 = p0 * 0.42 + p2 * 0.58 + Vector((out.x * cr * 0.10, ry * 0.42, out.z * cr * 0.10))
        _branch(
            bark_bm, to_bl, p0, p1, p2,
            rb * rng.range(0.36, 0.44), max(0.022 * scale, rb * 0.10),
            sides=5, segs=4,
        )
        if not compact and i < 2:
            sp = _bezier(p0, p1, p2, 0.56)
            sa = ang + (1.0 if i % 2 == 0 else -1.0) * rng.range(0.5, 0.8)
            sout = Vector((math.cos(sa), 0.0, math.sin(sa)))
            send = sp + sout * cr * rng.range(0.26, 0.36) + Vector((0.0, ry * 0.18, 0.0))
            _branch(
                bark_bm, to_bl, sp, sp * 0.5 + send * 0.5 + Vector((0.0, ry * 0.2, 0.0)), send,
                max(0.022 * scale, rb * 0.18), max(0.012 * scale, rb * 0.06), sides=4, segs=3,
            )

    for dx, dy, dz, radius, thick, yaw, tone in pads:
        top_bm = light_bm if tone == "light" else mid_bm
        _cloud_pad(
            top_bm, dark_bm, to_bl,
            cc.x + dx, cc.y + dy, cc.z + dz,
            radius, thick,
            lobes=3 + (int(radius * 97 + seed * 13) % 2),
            phase=rng.range(0.0, math.pi * 2.0),
            yaw=yaw,
            tilt_x=rng.range(-0.10, 0.10),
            tilt_z=rng.range(-0.10, 0.10),
            sides=18 if not compact else 16,
        )


# ---------------------------------------------------------------------------
# Weeping willow
# ---------------------------------------------------------------------------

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
    """Paper-cut riverside willow: leaning trunk, cloud-pad umbrella cap & leaf-ribbon bunches."""
    dark_mat, mid_mat, light_mat = _leaf_palette(leaf_mats)
    dark_bm = bm_for(dark_mat)
    light_bm = bm_for(light_mat)
    mid_bm = bm_for(mid_mat)
    bark_bm = bm_for(bark_mat)
    rng = _Rng((x * 19.3 + z * 11.7) * 0.1 + scale * 5.3)
    seed = (x * 19.3 + z * 11.7) * 0.1

    lean_x = rng.range(0.34, 0.62) * scale * (1.0 if rng.f() > 0.35 else -1.0)
    lean_z = rng.range(-0.24, 0.24) * scale
    trunk_h = (2.95 + rng.range(0.0, 0.38)) * scale
    rb = 0.30 * scale
    _trunk(
        bark_bm, to_bl, x, y0, z, trunk_h, rb, lean_x, lean_z,
        lobes=4, sides=12, rings=6, top_ratio=0.47, flare=0.78, seed=seed,
    )
    top = Vector((x + lean_x, y0 + trunk_h, z + lean_z))
    cc = top + Vector((0.0, 1.00 * scale, 0.0))
    rx = 1.60 * scale
    ry = 0.86 * scale
    rz = 1.46 * scale

    # Arching boughs.
    n_limbs = 4
    for i in range(n_limbs):
        ang = (i / n_limbs) * math.pi * 2.0 + rng.range(-0.26, 0.26) + seed
        out = Vector((math.cos(ang), 0.0, math.sin(ang)))
        p0 = Vector((top.x + out.x * rb * 0.4, top.y - rng.range(0.05, 0.50) * scale, top.z + out.z * rb * 0.4))
        p2 = cc + Vector((out.x * rx * 0.74, rng.range(0.04, 0.42) * scale, out.z * rz * 0.74))
        p1 = p0 * 0.40 + p2 * 0.60 + Vector((out.x * rx * 0.18, ry * 0.85, out.z * rz * 0.18))
        _branch(
            bark_bm, to_bl, p0, p1, p2,
            rb * rng.range(0.38, 0.44), max(0.024 * scale, rb * 0.09),
            sides=5, segs=4,
        )

    # Layered cloud-pad umbrella cap.
    cap_pads = [
        (0.0, 0.10, 0.0, rx * 0.72, ry * 0.95, 0.0, "light"),
        (-0.40 * rx, -0.16 * ry, 0.24 * rz, rx * 0.52, ry * 0.72, 0.9, "light"),
        (0.38 * rx, -0.14 * ry, -0.26 * rz, rx * 0.52, ry * 0.72, 2.1, "mid"),
        (0.12 * rx, 0.50 * ry, 0.30 * rz, rx * 0.40, ry * 0.58, 4.0, "light"),
    ]
    for dx, dy, dz, radius, thick, yaw, tone in cap_pads:
        top_bm = light_bm if tone == "light" else mid_bm
        _cloud_pad(
            top_bm, dark_bm, to_bl,
            cc.x + dx, cc.y + dy + 0.28 * scale, cc.z + dz,
            radius, thick,
            lobes=4, phase=rng.range(0.0, math.pi * 2.0),
            yaw=yaw + rng.range(-0.25, 0.25),
            tilt_x=rng.range(-0.07, 0.07), tilt_z=rng.range(-0.07, 0.07),
            sides=18,
        )

    # Hanging bunches of solid curved leaf-ribbons around the cap rim.
    min_bottom = y0 + 0.30 * scale

    def add_bunch(fa: float, ring_r: float, attach_dy: float, strands: int,
                  len_lo: float, len_hi: float, wid_lo: float, wid_hi: float,
                  arch_lo: float, arch_hi: float, inner: bool) -> None:
        center = Vector((
            cc.x + math.cos(fa) * rx * ring_r,
            cc.y + attach_dy * scale,
            cc.z + math.sin(fa) * rz * ring_r,
        ))
        tangent = Vector((-math.sin(fa), 0.0, math.cos(fa)))
        for sidx in range(strands):
            spread = (sidx - (strands - 1) / 2.0)
            lat = spread * rng.range(0.20, 0.28) * scale
            fa_s = fa + spread * rng.range(0.10, 0.15)
            out = Vector((math.cos(fa_s), 0.0, math.sin(fa_s)))
            attach = center + tangent * lat + Vector((0.0, rng.range(-0.10, 0.10) * scale, 0.0))
            flen = rng.range(len_lo, len_hi) * scale
            max_len = max(1.35 * scale, attach.y - min_bottom)
            flen = min(flen, max_len)
            out_arch = rng.range(arch_lo, arch_hi) * scale
            sway = rng.range(-0.16, 0.16) * scale
            width = rng.range(wid_lo, wid_hi) * scale
            twist = rng.range(-0.55, 0.55)
            use_dark = (sidx + (1 if inner else 0)) % 3 == 1
            bm = dark_bm if use_dark else light_bm
            _paper_ribbon(
                bm, to_bl, attach, out, flen, out_arch, sway, width, twist, rows_n=5,
            )

    n_outer = 8
    for k in range(n_outer):
        fa = (k / n_outer) * math.pi * 2.0 + 0.17 + rng.range(-0.10, 0.10) + seed
        add_bunch(
            fa, rng.range(0.68, 0.80), rng.range(0.16, 0.38),
            strands=4 if k % 2 == 0 else 5,
            len_lo=2.10, len_hi=3.30, wid_lo=0.24, wid_hi=0.36,
            arch_lo=0.36, arch_hi=0.58, inner=False,
        )
    n_inner = 5
    for k in range(n_inner):
        fa = (k / n_inner) * math.pi * 2.0 + 0.32 + rng.range(-0.12, 0.12) + seed
        add_bunch(
            fa, rng.range(0.40, 0.52), rng.range(-0.04, 0.12),
            strands=3,
            len_lo=1.95, len_hi=2.75, wid_lo=0.21, wid_hi=0.30,
            arch_lo=0.16, arch_hi=0.28, inner=True,
        )
