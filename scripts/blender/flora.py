"""Shared procedural Blender tree & weeping willow builder for Nanchang hero landmarks.

Geometry approach mirrors the city's rebuilt street trees:
- smooth continuous tapered trunks with an integrated root-flare/buttress profile
  (one lathe-style tube: no stacked cone seams, no detached root prongs);
- curved, tapering limb tubes for primary boughs and secondary twigs;
- silhouette-defining foliage built from alpha-cutout leaf-cluster cards sampled
  from a shared alpha-clipped atlas (``foliage_atlas.py``) plus compact opaque
  inner crown cores, instead of big smooth sphere blobs;
- weeping willows get a leafy umbrella cap and layered hanging leaf-spray
  ribbons with transparent gaps (not solid flat blades), clamped clear of the
  ground and planter rim.

Uses only the existing bark + leaf material slots (the atlas is wired onto the
leaf materials already passed in), so GLB material counts stay unchanged.
"""
from __future__ import annotations

import math

import bmesh  # type: ignore
import bpy  # type: ignore
from mathutils import Vector  # type: ignore

import foliage_atlas

ATLAS_SIZE = float(foliage_atlas.SIZE)
CELLS = foliage_atlas.CELLS

_WIRED_MATS: set[str] = set()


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
    return [m for m in mats if m is not None] or mats


def _wire_leaf_material(mat) -> None:
    """Attach the shared RGBA foliage atlas (alpha-clipped) to a leaf material once."""
    key = mat.name
    if key in _WIRED_MATS:
        return
    _WIRED_MATS.add(key)
    nt = mat.node_tree
    if nt is None:
        mat.use_nodes = True
        nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        return
    # Keep the material's own leaf colour as glTF baseColorFactor: multiply the
    # texture with the existing Base Color constant instead of replacing it.
    # Brighten it ~2x so sunlit leaf cards keep the lively green of the old
    # dapple-textured landmark trees after losing the adaptLandmarkModel 1.36x
    # fallback multiplier (which only applied to untextured foliage).
    base_raw = tuple(bsdf.inputs["Base Color"].default_value)
    base_const = (
        min(1.0, base_raw[0] * 2.0),
        min(1.0, base_raw[1] * 2.0),
        min(1.0, base_raw[2] * 2.0),
        1.0,
    )
    img = bpy.data.images.load(foliage_atlas.atlas_path(), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    img.pack()
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    tex.interpolation = "Linear"
    tex.label = "foliage_atlas"
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs["A"].default_value = base_const
    nt.links.new(tex.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    # alpha = 1 - (a < 0.35) => glTF exporter detects alphaMode MASK, cutoff 0.35
    less = nt.nodes.new("ShaderNodeMath")
    less.operation = "LESS_THAN"
    less.inputs[1].default_value = 0.35
    sub = nt.nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    sub.inputs[0].default_value = 1.0
    nt.links.new(tex.outputs["Alpha"], less.inputs[0])
    nt.links.new(less.outputs[0], sub.inputs[1])
    nt.links.new(sub.outputs[0], bsdf.inputs["Alpha"])
    mat.use_backface_culling = False


def _cells():
    """Return pixel rects keyed by cell name (x, y, w, h with top-left origin)."""
    return CELLS


def _cell_uv(cell: str | tuple[int, int, int, int], inset: float = 3.0):
    if isinstance(cell, str):
        x, y, w, h = CELLS[cell]
    else:
        x, y, w, h = cell
    u0 = (x + inset) / ATLAS_SIZE
    u1 = (x + w - inset) / ATLAS_SIZE
    vt = 1.0 - (y + inset) / ATLAS_SIZE
    vb = 1.0 - (y + h - inset) / ATLAS_SIZE
    return u0, u1, vt, vb


def _new_vert(bm, to_bl, p):
    return bm.verts.new(to_bl(p[0], p[1], p[2]))


def _set_face_uv(face, uv_layer, uvs) -> None:
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv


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
            ring.append(_new_vert(bm, to_bl, (ox + math.cos(a) * r, y, oz + math.sin(a) * r)))
        rows.append((ring, t, y))
    for j in range(rings):
        r0, t0, y0j = rows[j]
        r1, t1, y1j = rows[j + 1]
        for i in range(sides):
            ni = (i + 1) % sides
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.smooth = True
            _set_face_uv(
                f, uv_layer,
                ((i / sides * 2.0, (y0j - y0) / 2.0), ((i + 1) / sides * 2.0, (y0j - y0) / 2.0),
                 ((i + 1) / sides * 2.0, (y1j - y0) / 2.0), (i / sides * 2.0, (y1j - y0) / 2.0)),
            )


def _tube(bm, to_bl, pts: list[Vector], rads: list[float], sides: int = 5, cap_end: bool = False) -> None:
    """Smooth swept tube through a polyline of game-space points (no stacked-cone seams)."""
    uv_layer = bm.loops.layers.uv.verify()
    rows = []
    acc = 0.0
    total_len = 0.0
    for i in range(len(pts) - 1):
        total_len += (pts[i + 1] - pts[i]).length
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
            ring.append(_new_vert(bm, to_bl, (q.x, q.y, q.z)))
        rows.append((ring, acc))
    for j in range(len(rows) - 1):
        r0, a0 = rows[j]
        r1, a1 = rows[j + 1]
        for i in range(sides):
            ni = (i + 1) % sides
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.smooth = True
            _set_face_uv(
                f, uv_layer,
                ((i / sides * 2.0, a0 / 1.6), ((i + 1) / sides * 2.0, a0 / 1.6),
                 ((i + 1) / sides * 2.0, a1 / 1.6), (i / sides * 2.0, a1 / 1.6)),
            )
    if cap_end:
        f = bm.faces.new(tuple(rows[-1][0]))
        f.smooth = False
        _set_face_uv(f, uv_layer, tuple((0.5, 0.5) for _ in rows[-1][0]))


def _bezier(p0: Vector, p1: Vector, p2: Vector, t: float) -> Vector:
    u = 1.0 - t
    return p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)


def _branch(
    bm, to_bl, p0: Vector, p1: Vector, p2: Vector, r0: float, r1: float,
    sides: int = 5, segs: int = 4, cap_end: bool = False,
) -> Vector:
    pts = [_bezier(p0, p1, p2, i / segs) for i in range(segs + 1)]
    rads = [r0 + (r1 - r0) * pow(i / segs, 0.85) for i in range(segs + 1)]
    _tube(bm, to_bl, pts, rads, sides, cap_end)
    return pts[-1]


# ---------------------------------------------------------------------------
# Foliage cards & inner cores
# ---------------------------------------------------------------------------

def _card(
    bm, to_bl, uv_layer,
    centre: Vector, right: Vector, up: Vector, w: float, h: float,
    cell: str | tuple[int, int, int, int], bend: float = 0.0,
) -> None:
    """Alpha-cutout leaf card (flat quad or shallow V-bent two-quad panel)."""
    u0, u1, vt, vb = _cell_uv(cell)
    hw, hh = w * 0.5, h * 0.5
    if bend <= 0.0:
        tl = _new_vert(bm, to_bl, centre - right * hw + up * hh)
        tr = _new_vert(bm, to_bl, centre + right * hw + up * hh)
        br = _new_vert(bm, to_bl, centre + right * hw - up * hh)
        bl = _new_vert(bm, to_bl, centre - right * hw - up * hh)
        f = bm.faces.new((tl, tr, br, bl))
        f.smooth = False
        _set_face_uv(f, uv_layer, ((u0, vt), (u1, vt), (u1, vb), (u0, vb)))
        return
    nrm = right.cross(up)
    if nrm.length < 1e-6:
        nrm = Vector((0.0, 0.0, 1.0))
    nrm.normalize()
    bulge = nrm * (bend * w)
    um = (u0 + u1) * 0.5
    tl = _new_vert(bm, to_bl, centre - right * hw + up * hh)
    tc = _new_vert(bm, to_bl, centre + bulge + up * hh)
    tr = _new_vert(bm, to_bl, centre + right * hw + up * hh)
    bl = _new_vert(bm, to_bl, centre - right * hw - up * hh)
    bc = _new_vert(bm, to_bl, centre + bulge - up * hh)
    br = _new_vert(bm, to_bl, centre + right * hw - up * hh)
    f1 = bm.faces.new((tl, tc, bc, bl))
    f2 = bm.faces.new((tc, tr, br, bc))
    f1.smooth = False
    f2.smooth = False
    _set_face_uv(f1, uv_layer, ((u0, vt), (um, vt), (um, vb), (u0, vb)))
    _set_face_uv(f2, uv_layer, ((um, vt), (u1, vt), (u1, vb), (um, vb)))


def _basis_from_normal(normal: Vector, roll: float) -> tuple[Vector, Vector, Vector]:
    """Build a card basis (right, up, normal) facing along `normal` with roll about it."""
    n = normal.normalized() if normal.length > 1e-6 else Vector((0.0, 0.0, 1.0))
    ref = Vector((0.0, 1.0, 0.0)) if abs(n.y) < 0.92 else Vector((1.0, 0.0, 0.0))
    t1 = ref.cross(n)
    if t1.length < 1e-4:
        t1 = Vector((1.0, 0.0, 0.0))
    t1.normalize()
    t2 = n.cross(t1).normalized()
    # t2 points roughly up when normal is horizontal; flip if it points down
    if t2.y < 0.0:
        t2 = -t2
        t1 = -t1
    cr, sr = math.cos(roll), math.sin(roll)
    right = t1 * cr + t2 * sr
    up = -t1 * sr + t2 * cr
    return right, up, n


def _core_blob(
    bm, to_bl, cx: float, cy: float, cz: float, rx: float, ry: float, rz: float,
    seed: float, u_seg: int = 8, v_seg: int = 5,
) -> None:
    """Opaque textured ellipsoid for the inner crown mass (samples the atlas core tile)."""
    uv_layer = bm.loops.layers.uv.verify()
    cx0, cy0, cw, ch = CELLS["core"]

    def cell_uv(uu: float, vv: float) -> tuple[float, float]:
        fu = uu - math.floor(uu)
        fv = vv - math.floor(vv)
        return (cx0 + 2.0 + fu * (cw - 4.0)) / ATLAS_SIZE, 1.0 - (cy0 + 2.0 + fv * (ch - 4.0)) / ATLAS_SIZE

    def wobble(x: float, y: float, z: float) -> float:
        return 1.0 + 0.10 * math.sin(x * 2.9 + seed * 1.7) + 0.08 * math.sin(y * 3.4 + seed * 0.9) + 0.07 * math.cos(z * 3.1 + seed * 2.1)

    top = _new_vert(bm, to_bl, (cx, cy + ry * wobble(0, 1, 0), cz))
    rings = []
    for j in range(1, v_seg):
        phi = math.pi * j / v_seg
        y = math.cos(phi)
        rr = math.sin(phi)
        ring = []
        for i in range(u_seg):
            th = (i / u_seg) * math.pi * 2.0
            x = rr * math.cos(th)
            z = rr * math.sin(th)
            w = wobble(x, y, z)
            ring.append(_new_vert(bm, to_bl, (cx + x * rx * w, cy + y * ry * w, cz + z * rz * w)))
        rings.append(ring)
    bot = _new_vert(bm, to_bl, (cx, cy - ry * wobble(0, -1, 0), cz))

    def uvp(i: int, j: int) -> tuple[float, float]:
        return cell_uv(i / u_seg * 2.0, j / v_seg * 1.25)

    for i in range(u_seg):
        ni = (i + 1) % u_seg
        f = bm.faces.new((top, rings[0][i], rings[0][ni]))
        f.smooth = True
        _set_face_uv(f, uv_layer, (uvp(i + 0.5, 0.0), uvp(i, 1.0), uvp(i + 1, 1.0)))
    for j in range(len(rings) - 1):
        for i in range(u_seg):
            ni = (i + 1) % u_seg
            f = bm.faces.new((rings[j][i], rings[j + 1][i], rings[j + 1][ni], rings[j][ni]))
            f.smooth = True
            _set_face_uv(f, uv_layer, (uvp(i, j + 1), uvp(i, j + 2), uvp(i + 1, j + 2), uvp(i + 1, j + 1)))
    last = rings[-1]
    for i in range(u_seg):
        ni = (i + 1) % u_seg
        f = bm.faces.new((bot, last[ni], last[i]))
        f.smooth = True
        _set_face_uv(f, uv_layer, (uvp(i + 0.5, v_seg), uvp(i + 1, v_seg - 1), uvp(i, v_seg - 1)))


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
    """Branch-skeleton broadleaf tree: smooth trunk, curving boughs, leaf-cloud crown."""
    mats = _leaf_list(leaf_mats)
    # Wire the atlas onto ONE leaf material (the lightest slot) so every GLB adds
    # only a single texture entry; other leaf slots stay untouched for shrubs.
    foliage_mat = mats[-1]
    _wire_leaf_material(foliage_mat)
    bark_bm = bm_for(bark_mat)
    leaf_bm = bm_for(foliage_mat)
    rng = _Rng((x * 13.7 + z * 29.3) * 0.1 + scale * 3.7)
    seed = (x * 13.7 + z * 29.3) * 0.1

    trunk_h = (2.50 + rng.range(0.0, 0.42)) * scale * (0.94 if compact else 1.0)
    rb = 0.27 * scale * (0.92 if compact else 1.0)
    lean_x = rng.range(-0.22, 0.22) * scale
    lean_z = rng.range(-0.22, 0.22) * scale
    _trunk(
        bark_bm, to_bl, x, y0, z, trunk_h, rb, lean_x, lean_z,
        lobes=4, sides=10, rings=6, top_ratio=0.44, flare=0.62, seed=seed,
    )
    top = Vector((x + lean_x, y0 + trunk_h, z + lean_z))
    cr = (1.42 if compact else 1.82) * scale
    ry = (1.08 if compact else 1.36) * scale
    cc = top + Vector((0.0, ry * 0.66, 0.0))

    # Primary boughs arching out from the upper trunk to the crown shell.
    n_limbs = 4 if compact else 5
    tips: list[tuple[Vector, Vector]] = []  # (tip, outward dir)
    fork_pts: list[tuple[Vector, Vector]] = []
    for i in range(n_limbs):
        ang = (i / n_limbs) * math.pi * 2.0 + rng.range(-0.32, 0.32) + seed
        out = Vector((math.cos(ang), 0.0, math.sin(ang)))
        ot = 0.78 if i == 0 else rng.range(0.58, 0.98)
        p0 = Vector((x + lean_x * pow(ot, 1.8), y0 + trunk_h * ot, z + lean_z * pow(ot, 1.8)))
        reach = cr * rng.range(0.56, 0.74)
        height = ry * rng.range(-0.18, 0.42)
        p2 = cc + out * reach + Vector((0.0, height, 0.0))
        p1 = p0 * 0.40 + p2 * 0.60 + Vector((0.0, ry * 0.45, 0.0)) + out * (cr * 0.10)
        _branch(
            bark_bm, to_bl, p0, p1, p2,
            rb * rng.range(0.40, 0.48), max(0.022 * scale, rb * 0.10),
            sides=5, segs=4, cap_end=False,
        )
        tips.append((p2, out))
        fork_pts.append((_bezier(p0, p1, p2, 0.58), Vector((-out.z, 0.0, out.x))))
        # Secondary twig forking off each primary bough
        n_sec = 1 if (compact or i == 0) else 2
        for si in range(n_sec):
            t0 = 0.50 + si * 0.20 + rng.range(-0.05, 0.05)
            sp = _bezier(p0, p1, p2, t0)
            sa = ang + (1.0 if si % 2 == 0 else -1.0) * rng.range(0.45, 0.80)
            sout = Vector((math.cos(sa), 0.0, math.sin(sa)))
            sreach = cr * rng.range(0.28, 0.42)
            send = sp + sout * sreach + Vector((0.0, ry * rng.range(0.12, 0.38), 0.0))
            sctrl = sp * 0.45 + send * 0.55 + Vector((0.0, ry * 0.20, 0.0))
            _branch(
                bark_bm, to_bl, sp, sctrl, send,
                max(0.024 * scale, rb * 0.20), max(0.012 * scale, rb * 0.06),
                sides=4, segs=3, cap_end=False,
            )
            tips.append((send, sout))

    # Opaque inner crown masses (read as deep shadowed foliage behind the cards).
    n_cores = 1 if compact else 2
    for ci in range(n_cores):
        off = Vector((rng.range(-0.18, 0.18) * cr, rng.range(-0.16, 0.16) * ry, rng.range(-0.18, 0.18) * cr)) if ci else Vector((0.0, 0.0, 0.0))
        _core_blob(
            leaf_bm, to_bl,
            cc.x + off.x, cc.y + off.y, cc.z + off.z,
            cr * (0.56 if ci == 0 else 0.42), ry * (0.56 if ci == 0 else 0.44), cr * (0.56 if ci == 0 else 0.42),
            seed + ci * 5.3,
            u_seg=7 if compact else 8, v_seg=5,
        )

    # Alpha-cutout leaf-cloud cards over the crown shell, inner volume and branch tips.
    def add_crown_card(centre: Vector, normal: Vector, size: float, cell_name: str, bend: float = 0.15) -> None:
        bm = leaf_bm
        uv_layer = bm.loops.layers.uv.verify()
        tilt = Vector((rng.range(-0.35, 0.35), rng.range(-0.25, 0.35), rng.range(-0.35, 0.35)))
        right, up, nrm = _basis_from_normal(normal + tilt, rng.range(0.0, math.pi * 2.0))
        aspect = rng.range(0.94, 1.18)
        _card(bm, to_bl, uv_layer, centre + nrm * (rng.range(-0.06, 0.06) * size), right, up, size * aspect, size, cell_name, bend)

    # Outer shell cards distributed on the crown ellipsoid (upper-biased).
    n_outer = 30 if compact else 42
    for k in range(n_outer):
        yy = -0.48 + ((k + 0.5) / n_outer) * 1.46
        phi = k * 2.399963 + seed * 3.1
        rr = math.sqrt(max(0.02, 1.0 - min(1.0, yy * yy)))
        d = Vector((rr * math.cos(phi), yy, rr * math.sin(phi)))
        radial = Vector((d.x / cr, d.y / ry, d.z / cr))
        shell = Vector((d.x * cr, d.y * ry, d.z * cr))
        factor = rng.range(0.72, 0.94)
        centre = cc + shell * factor
        cell_name = "clusterA" if (k + int(seed * 7)) % 3 == 0 else "clusterB"
        size = rng.range(0.82, 1.14) * scale * (0.86 if compact else 1.0)
        add_crown_card(centre, radial, size, cell_name, bend=0.16)

    # Inner filler cards for depth and darker silhouettes.
    n_inner = 8 if compact else 14
    for k in range(n_inner):
        yy = -0.35 + (k + 0.5) / n_inner * 1.05
        phi = k * 2.399963 + seed * 5.7 + 1.1
        rr = math.sqrt(max(0.02, 1.0 - min(1.0, yy * yy)))
        d = Vector((rr * math.cos(phi), yy, rr * math.sin(phi)))
        centre = cc + Vector((d.x * cr * 0.52, d.y * ry * 0.52, d.z * cr * 0.52))
        size = rng.range(0.72, 0.94) * scale * (0.9 if compact else 1.0)
        add_crown_card(centre, d, size, "clusterB", bend=0.10)

    # Cards riding branch tips so foliage visibly connects to the bough skeleton.
    for ti, (tip, out) in enumerate(tips):
        lift = rng.range(0.05, 0.24) * scale
        centre = tip + Vector((0.0, lift, 0.0))
        normal = out + Vector((0.0, rng.range(0.15, 0.55), 0.0))
        size = rng.range(0.78, 1.02) * scale * (0.9 if compact else 1.0)
        add_crown_card(centre, normal, size, "clusterA" if ti % 2 == 0 else "clusterB", bend=0.13)


# ---------------------------------------------------------------------------
# Weeping willow
# ---------------------------------------------------------------------------

def _willow_spray(
    bm, to_bl, uv_layer,
    attach: Vector, out: Vector, flen: float, out_arch: float, sway: float,
    width: float, cell: str,
    rows_n: int = 5, cols_n: int = 2, bulge: float = 0.10,
) -> None:
    """Curved hanging willow spray panel with alpha-cutout leaf strands."""
    u0, u1, vt, vb = _cell_uv(cell)
    tangent = Vector((-out.z, 0.0, out.x))
    rows = []
    for j in range(rows_n + 1):
        t = j / rows_n
        rad_off = out_arch * math.sin(t * math.pi * 0.62)
        lat = sway * math.sin(t * math.pi)
        drop = flen * (0.62 * t + 0.38 * t * t)
        c = attach + out * rad_off + tangent * lat + Vector((0.0, -drop, 0.0))
        w = width * (1.0 - 0.16 * t)
        row = []
        if cols_n == 2:
            # left, bulged centre, right
            for ci, frac in enumerate((-0.5, 0.0, 0.5)):
                off = tangent * (w * frac) + (out * (bulge * w) if ci == 1 else Vector((0.0, 0.0, 0.0)))
                row.append(_new_vert(bm, to_bl, c + off))
        else:
            for frac in (-0.5, 0.5):
                row.append(_new_vert(bm, to_bl, c + tangent * (w * frac)))
        rows.append((row, t))
    for j in range(rows_n):
        r0, t0 = rows[j]
        r1, t1 = rows[j + 1]
        v0 = vt + (vb - vt) * t0
        v1 = vt + (vb - vt) * t1
        if cols_n == 2:
            um = (u0 + u1) * 0.5
            f1 = bm.faces.new((r0[0], r0[1], r1[1], r1[0]))
            f2 = bm.faces.new((r0[1], r0[2], r1[2], r1[1]))
            f1.smooth = False
            f2.smooth = False
            _set_face_uv(f1, uv_layer, ((u0, v0), (um, v0), (um, v1), (u0, v1)))
            _set_face_uv(f2, uv_layer, ((um, v0), (u1, v0), (u1, v1), (um, v1)))
        else:
            f = bm.faces.new((r0[0], r0[1], r1[1], r1[0]))
            f.smooth = False
            _set_face_uv(f, uv_layer, ((u0, v0), (u1, v0), (u1, v1), (u0, v1)))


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
    """Riverside weeping willow: leaning trunk, arching boughs, leafy cap & lacy hanging sprays."""
    mats = _leaf_list(leaf_mats)
    foliage_mat = mats[-1]
    _wire_leaf_material(foliage_mat)
    bark_bm = bm_for(bark_mat)
    foliage_bm = bm_for(foliage_mat)
    rng = _Rng((x * 19.3 + z * 11.7) * 0.1 + scale * 5.3)
    seed = (x * 19.3 + z * 11.7) * 0.1

    lean_x = rng.range(0.36, 0.68) * scale * (1.0 if rng.f() > 0.35 else -1.0)
    lean_z = rng.range(-0.26, 0.26) * scale
    trunk_h = (3.05 + rng.range(0.0, 0.42)) * scale
    rb = 0.30 * scale
    _trunk(
        bark_bm, to_bl, x, y0, z, trunk_h, rb, lean_x, lean_z,
        lobes=4, sides=12, rings=6, top_ratio=0.46, flare=0.78, seed=seed,
    )
    top = Vector((x + lean_x, y0 + trunk_h, z + lean_z))
    cc = top + Vector((0.0, 1.00 * scale, 0.0))
    rx = 1.62 * scale
    ry = 0.92 * scale
    rz = 1.48 * scale

    # Arching boughs forming the umbrella frame.
    n_limbs = 5
    for i in range(n_limbs):
        ang = (i / n_limbs) * math.pi * 2.0 + rng.range(-0.26, 0.26) + seed
        out = Vector((math.cos(ang), 0.0, math.sin(ang)))
        p0 = Vector((top.x + out.x * rb * 0.4, top.y - rng.range(0.05, 0.55) * scale, top.z + out.z * rb * 0.4))
        p2 = cc + Vector((out.x * rx * 0.80, rng.range(0.08, 0.55) * scale, out.z * rz * 0.80))
        p1 = p0 * 0.40 + p2 * 0.60 + Vector((out.x * rx * 0.18, ry * 0.85, out.z * rz * 0.18))
        _branch(
            bark_bm, to_bl, p0, p1, p2,
            rb * rng.range(0.40, 0.46), max(0.024 * scale, rb * 0.09),
            sides=5, segs=4, cap_end=False,
        )
        # Drooping secondary branchlets
        for si in range(2):
            sp = _bezier(p0, p1, p2, 0.58 + si * 0.18)
            sa = ang + (1 if si == 0 else -1) * rng.range(0.35, 0.65)
            sout = Vector((math.cos(sa), 0.0, math.sin(sa)))
            send = sp + sout * rx * rng.range(0.22, 0.34) + Vector((0.0, rng.range(-0.10, 0.16) * scale, 0.0))
            sctrl = sp * 0.5 + send * 0.5 + Vector((0.0, ry * 0.28, 0.0))
            _branch(
                bark_bm, to_bl, sp, sctrl, send,
                max(0.022 * scale, rb * 0.18), max(0.010 * scale, rb * 0.05),
                sides=4, segs=3, cap_end=False,
            )

    # Opaque inner crown mass (deep shade behind the lacy sprays).
    _core_blob(
        foliage_bm, to_bl, cc.x, cc.y + 0.12 * scale, cc.z,
        rx * 0.58, ry * 0.62, rz * 0.58, seed + 2.9, u_seg=8, v_seg=5,
    )

    # Leafy umbrella cap: cluster cards over the upper crown shell.
    n_cap = 22
    for k in range(n_cap):
        yy = 0.02 + ((k + 0.5) / n_cap) * 0.96
        phi = k * 2.399963 + seed * 4.3
        rr = math.sqrt(max(0.02, 1.0 - min(1.0, yy * yy)))
        d = Vector((rr * math.cos(phi), yy, rr * math.sin(phi)))
        radial = Vector((d.x / rx, d.y / ry, d.z / rz))
        centre = cc + Vector((d.x * rx, d.y * ry, d.z * rz)) * rng.range(0.58, 0.86)
        bm = foliage_bm
        uv_layer = bm.loops.layers.uv.verify()
        tilt = Vector((rng.range(-0.3, 0.3), rng.range(-0.2, 0.3), rng.range(-0.3, 0.3)))
        right, up, nrm = _basis_from_normal(radial + tilt, rng.range(0.0, math.pi * 2.0))
        size = rng.range(0.98, 1.30) * scale
        _card(
            bm, to_bl, uv_layer, centre, right, up, size * rng.range(0.95, 1.15), size,
            "clusterA" if k % 3 == 1 else "clusterB", bend=0.16,
        )

    # Hanging spray ribbons around the crown perimeter: outer light curtain + inner dark layer.
    min_bottom = y0 + 0.30 * scale
    willow_cells = ("willowA", "willowB", "willowD", "willowC")

    def max_len_for(attach_y: float) -> float:
        return max(1.35 * scale, attach_y - min_bottom)

    n_outer = 26
    for k in range(n_outer):
        fa = (k / n_outer) * math.pi * 2.0 + rng.range(-0.10, 0.10) + seed
        out = Vector((math.cos(fa), 0.0, math.sin(fa)))
        attach = Vector((
            cc.x + out.x * rx * rng.range(0.74, 0.88),
            cc.y + rng.range(-0.12, 0.34) * scale,
            cc.z + out.z * rz * rng.range(0.74, 0.88),
        ))
        flen = min(rng.range(2.35, 3.55) * scale, max_len_for(attach.y))
        out_arch = rng.range(0.38, 0.64) * scale
        sway = rng.range(-0.18, 0.18) * scale
        width = rng.range(0.86, 1.16) * scale
        use_dark = k % 4 == 3
        cell = "willowC" if use_dark else willow_cells[k % 3]
        bm = foliage_bm
        uv_layer = bm.loops.layers.uv.verify()
        _willow_spray(
            bm, to_bl, uv_layer, attach, out, flen, out_arch, sway, width, cell,
            rows_n=5, cols_n=2, bulge=0.10,
        )

    n_inner = 13
    for k in range(n_inner):
        fa = (k / n_inner) * math.pi * 2.0 + 0.19 + rng.range(-0.12, 0.12) + seed
        out = Vector((math.cos(fa), 0.0, math.sin(fa)))
        attach = Vector((
            cc.x + out.x * rx * rng.range(0.42, 0.58),
            cc.y + rng.range(-0.22, 0.06) * scale,
            cc.z + out.z * rz * rng.range(0.42, 0.58),
        ))
        flen = min(rng.range(2.45, 3.35) * scale, max_len_for(attach.y))
        out_arch = rng.range(0.16, 0.30) * scale
        sway = rng.range(-0.10, 0.10) * scale
        width = rng.range(0.70, 0.90) * scale
        bm = foliage_bm
        uv_layer = bm.loops.layers.uv.verify()
        _willow_spray(
            bm, to_bl, uv_layer, attach, out, flen, out_arch, sway, width,
            "willowC" if k % 2 == 0 else "willowB",
            rows_n=4, cols_n=1, bulge=0.0,
        )
