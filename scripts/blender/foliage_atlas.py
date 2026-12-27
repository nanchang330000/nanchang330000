"""Deterministic foliage atlas shared by Blender landmark trees.

Pure-stdlib painter (no Pillow). Paints a 512px logical sheet, then
area-downsamples + quantises it into a compact 288x288 8-bit indexed PNG
(15-colour leaf palette + tRNS alpha, ~13 KB) cached in a temp directory.
Layout (output pixels, origin top-left):

    clusterA  (  0,   0, 126, 126)  broadleaf leaf-cloud card, lighter / airier
    clusterB  (126,   0, 126, 126)  broadleaf leaf-cloud card, denser / rounder
    core      (252,   0,  36,  36)  opaque tiled leaf dapple for solid innards
    willowA   (  0, 128,  61, 146)  weeping willow spray, light fresh green
    willowB   ( 61, 128,  61, 146)  weeping willow spray, medium
    willowC   (122, 128,  61, 146)  weeping willow spray, dark + dense
    willowD   (183, 128,  61, 146)  weeping willow spray, wispy long strands
    default   (  0, 278, 288,  10)  opaque strip sampled by UV (0,0): the
                                    shared leaf materials are also used by
                                    hand-built shrubs that have no UV map, so
                                    their untouched UVs land on solid leaf tone.

All foliage texture colours are bright neutral greens because glTF multiplies
them by the Blender leaf material's baseColorFactor (tree_green, leaf_0,
leaf_green, ...), which preserves each model's own palette.
"""
from __future__ import annotations

import math
import os
import struct
import tempfile
import zlib

LOGICAL_SIZE = 512

# Logical layout painted at 512px, then area-downsampled to the compact output size.
LOGICAL_CELLS = {
    "clusterA": (0, 0, 224, 224),
    "clusterB": (224, 0, 224, 224),
    "core": (448, 0, 64, 64),
    "willowA": (0, 228, 108, 260),
    "willowB": (108, 228, 108, 260),
    "willowC": (216, 228, 108, 260),
    "willowD": (324, 228, 108, 260),
}
DEFAULT_STRIP = (0, 488, 512, 24)
DEFAULT_RGBA = (183, 200, 159, 255)

# Output texture: 288px indexed PNG (15-colour leaf palette + alpha) keeps each
# GLB's embedded atlas ~13 KB so the first-screen two-model download budget holds.
SIZE = 288
CELLS = {
    "clusterA": (0, 0, 126, 126),
    "clusterB": (126, 0, 126, 126),
    "core": (252, 0, 36, 36),
    "willowA": (0, 128, 61, 146),
    "willowB": (61, 128, 61, 146),
    "willowC": (122, 128, 61, 146),
    "willowD": (183, 128, 61, 146),
}
OUT_DEFAULT_STRIP_Y = 278
# Opaque palette: near-neutral leaf tones spanning dark	o highlight plus twig & default strip.
PALETTE = (
    (183, 200, 159),
    (124, 154, 108),
    (140, 172, 120),
    (156, 186, 134),
    (174, 202, 146),
    (192, 218, 162),
    (206, 228, 176),
    (222, 238, 190),
    (238, 248, 214),
    (200, 222, 138),
    (182, 208, 126),
    (160, 190, 120),
    (140, 174, 104),
    (190, 214, 134),
    (92, 100, 72),
)


def _hash(n: float) -> float:
    x = int(round(n * 1000.0)) & 0xFFFFFFFF
    x = ((x ^ (x >> 13)) * 1274126177) & 0xFFFFFFFF
    x = (x ^ (x >> 16)) & 0xFFFFFFFF
    return (x % 100000) / 100000.0


class _Canvas:
    def __init__(self) -> None:
        self.px = bytearray(LOGICAL_SIZE * LOGICAL_SIZE * 4)

    def blend(self, x: int, y: int, r: float, g: float, b: float, a: float) -> None:
        if a <= 0.0 or x < 0 or y < 0 or x >= LOGICAL_SIZE or y >= LOGICAL_SIZE:
            return
        if a > 1.0:
            a = 1.0
        i = (y * LOGICAL_SIZE + x) * 4
        px = self.px
        da = px[i + 3] / 255.0
        out_a = a + da * (1.0 - a)
        if out_a <= 1e-6:
            return
        w_src = a / out_a
        w_dst = da * (1.0 - a) / out_a
        px[i] = int(round(r * w_src + px[i] * w_dst))
        px[i + 1] = int(round(g * w_src + px[i + 1] * w_dst))
        px[i + 2] = int(round(b * w_src + px[i + 2] * w_dst))
        px[i + 3] = int(round(out_a * 255.0))

    def fill(self, x0: int, y0: int, x1: int, y1: int, r: int, g: int, b: int, a: int = 255) -> None:
        px = self.px
        for y in range(max(0, y0), min(LOGICAL_SIZE, y1)):
            row = (y * LOGICAL_SIZE + x0) * 4
            for _ in range(max(0, x0), min(LOGICAL_SIZE, x1)):
                px[row] = r
                px[row + 1] = g
                px[row + 2] = b
                px[row + 3] = a
                row += 4


def _ellipse(
    cv: _Canvas, cx: float, cy: float, rx: float, ry: float, ang: float,
    colour: tuple[int, int, int], alpha: float = 1.0, clip: tuple[int, int, int, int] | None = None,
) -> None:
    """Anti-aliased rotated ellipse (rx along local x, ry along local y), clipped to a cell."""
    ca, sa = math.cos(ang), math.sin(ang)
    r = max(rx, ry) + 2.0
    x0 = int(math.floor(cx - r))
    x1 = int(math.ceil(cx + r))
    y0 = int(math.floor(cy - r))
    y1 = int(math.ceil(cy + r))
    if clip is not None:
        x0, y0 = max(x0, clip[0]), max(y0, clip[1])
        x1, y1 = min(x1, clip[0] + clip[2]), min(y1, clip[1] + clip[3])
    cr, cg, cb = colour
    edge = max(1.0, min(rx, ry) * 0.45)
    mr = min(rx, ry)
    for py in range(y0, y1):
        dy0 = py + 0.5 - cy
        for px in range(x0, x1):
            dx0 = px + 0.5 - cx
            lx = dx0 * ca + dy0 * sa
            ly = -dx0 * sa + dy0 * ca
            q = math.sqrt((lx / rx) ** 2 + (ly / ry) ** 2)
            if q >= 1.0 + edge / mr:
                continue
            cov = max(0.0, min(1.0, (1.0 - q) * mr / edge + 0.5))
            cv.blend(px, py, cr, cg, cb, alpha * cov)


def _segment(
    cv: _Canvas, x0: float, y0: float, x1: float, y1: float, width: float,
    colour: tuple[int, int, int], alpha: float = 1.0, clip: tuple[int, int, int, int] | None = None,
) -> None:
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    dx, dy = x1 - x0, y1 - y0
    half = math.hypot(dx, dy) * 0.5
    if half < 1e-3:
        return
    ux, uy = dx / (2 * half), dy / (2 * half)
    r = half + width * 0.5 + 1.5
    bx0, bx1 = int(math.floor(cx - r)), int(math.ceil(cx + r))
    by0, by1 = int(math.floor(cy - r)), int(math.ceil(cy + r))
    if clip is not None:
        bx0, by0 = max(bx0, clip[0]), max(by0, clip[1])
        bx1, by1 = min(bx1, clip[0] + clip[2]), min(by1, clip[1] + clip[3])
    hw = width * 0.5
    cr, cg, cb = colour
    for py in range(by0, by1):
        for px in range(bx0, bx1):
            dx0 = px + 0.5 - cx
            dy0 = py + 0.5 - cy
            along = dx0 * ux + dy0 * uy
            across = abs(-dx0 * uy + dy0 * ux)
            if abs(along) > half + hw + 1.0:
                continue
            d = max(across - hw, abs(along) - half)
            cov = max(0.0, min(1.0, 0.5 - d / 1.2))
            cv.blend(px, py, cr, cg, cb, alpha * cov)


# Bright neutral-green palettes modulated by each material's own baseColorFactor.
_LEAF_DARK = ((124, 154, 108), (142, 172, 122), (158, 188, 136))
_LEAF_MID = ((176, 204, 148), (192, 218, 162), (206, 228, 176))
_LEAF_LIGHT = ((220, 238, 190), (232, 244, 204), (242, 248, 218))
_TWIG = (92, 100, 72)

_WILLOW_PALETTES = {
    "willowA": ((198, 222, 138), (214, 234, 154), (230, 244, 170), (242, 250, 190)),
    "willowB": ((182, 208, 126), (198, 222, 142), (216, 236, 158), (234, 246, 178)),
    "willowC": ((140, 174, 104), (156, 188, 118), (174, 204, 136), (192, 218, 152)),
    "willowD": ((190, 214, 134), (206, 228, 150), (224, 240, 168), (240, 248, 188)),
}


def _leaf(
    cv: _Canvas, x: float, y: float, ang_from_up: float, length: float, width: float,
    colour: tuple[int, int, int], alpha: float, clip: tuple[int, int, int, int],
) -> None:
    """Leaf whose long axis points along `ang_from_up` (0 = up, +pi/2 = right)."""
    ux, uy = math.sin(ang_from_up), -math.cos(ang_from_up)
    # rotation that maps local +x onto (ux, uy)
    rot = math.atan2(uy, ux)
    _ellipse(cv, x, y, length * 0.5, width * 0.5, rot, colour, alpha, clip)
    # faint midrib highlight
    _segment(
        cv, x - ux * length * 0.34, y - uy * length * 0.34,
        x + ux * length * 0.34, y + uy * length * 0.34,
        max(0.8, width * 0.08),
        (min(255, colour[0] + 14), min(255, colour[1] + 14), min(255, colour[2] + 10)),
        alpha * 0.28, clip,
    )


def _paint_cluster(cv: _Canvas, cell: tuple[int, int, int, int], seed: float, dense: bool) -> None:
    x, y, w, h = cell
    clip = (x, y, w, h)
    m = 12.0
    cx = x + w * 0.5
    base_y = y + h - m - 2.0
    half_w = w * 0.5 - m
    up_h = h - 2 * m

    def clamp_leaf(lx: float, ly: float, ll: float) -> tuple[float, float]:
        lx = max(x + m + ll * 0.42, min(x + w - m - ll * 0.42, lx))
        ly = max(y + m + ll * 0.42, min(y + h - m - ll * 0.38, ly))
        return lx, ly

    # Back layer: soft darker leaves filling the core of the fan.
    for i in range(46 if dense else 36):
        ang = (_hash(seed + i * 3.17) - 0.5) * 1.95
        rad = 0.24 + _hash(seed + i * 5.31) * 0.48
        lx = cx + math.sin(ang) * rad * half_w * 0.90
        ly = base_y - 8.0 - math.cos(ang) * rad * up_h * 0.78
        ll = 24.0 + _hash(seed + i * 7.7) * 9.0
        lw = ll * (0.36 + _hash(seed + i * 9.1) * 0.08)
        lx, ly = clamp_leaf(lx, ly, ll)
        _leaf(cv, lx, ly, ang + (_hash(seed + i * 11.3) - 0.5) * 0.9, ll, lw, _LEAF_DARK[i % 3], 0.96, clip)

    twigs = 7 if dense else 6
    fan = 1.26 if dense else 1.14
    for b in range(twigs):
        t = (b / max(1, twigs - 1) - 0.5) * 2.0
        base_ang = t * fan * 0.40
        start_x = cx + t * 18.0 + (_hash(seed + b * 13.1) - 0.5) * 4.0
        length = up_h * (0.66 + (1.0 - abs(t)) * 0.13 + _hash(seed + b * 17.3) * 0.05)
        bend = t * fan * 0.58
        # keep the twig tip well inside the horizontal margin
        tip_dx = math.sin(base_ang + bend) * length
        max_x = half_w - 16.0
        if abs(start_x - cx + tip_dx) > max_x:
            length *= max_x / max(1.0, abs(start_x - cx + tip_dx))
        px, py = start_x, base_y
        segs = 5
        for s_i in range(segs):
            tt = (s_i + 1) / segs
            a2 = base_ang + bend * tt
            nx = px + math.sin(a2) * length / segs
            ny = py - math.cos(a2) * length / segs
            _segment(cv, px, py, nx, ny, 2.9 - tt * 1.1, _TWIG, 0.92, clip)
            for l in range(3):
                u = (l + 0.35 + _hash(seed + b * 19.7 + s_i * 5.3 + l) * 0.3) / 3.0
                lx = px + (nx - px) * u
                ly = py + (ny - py) * u
                side = 1 if (s_i + l + b) % 2 == 0 else -1
                la = a2 + side * (0.66 + _hash(seed + b * 23.1 + s_i * 7.1 + l) * 0.46)
                ll = (22.0 + _hash(seed + b * 29.3 + s_i * 3.7 + l) * 9.0) * (1.02 - 0.16 * tt)
                lw = ll * (0.36 + _hash(seed + b * 31.7 + s_i + l) * 0.08)
                light = 0.26 + tt * 0.26 + _hash(seed + b * 37 + s_i + l) * 0.32 + (1.0 - abs(t)) * 0.10
                pal = _LEAF_LIGHT if light > 0.76 else _LEAF_MID if light > 0.47 else _LEAF_DARK
                col = pal[int(_hash(seed + b * 41.3 + s_i * 2.3 + l) * len(pal)) % len(pal)]
                cx_l = lx + math.sin(la) * ll * 0.42
                cy_l = ly - math.cos(la) * ll * 0.42
                cx_l, cy_l = clamp_leaf(cx_l, cy_l, ll)
                _leaf(cv, cx_l, cy_l, la, ll, lw, col, 0.98, clip)
            px, py = nx, ny
        for l in range(5):
            la = base_ang + bend + (l - 2) * 0.40 + (_hash(seed + b * 43.1 + l) - 0.5) * 0.25
            ll = 21.0 + _hash(seed + b * 47.3 + l) * 8.0
            col = _LEAF_LIGHT[l % 3] if (b + l) % 3 == 0 else _LEAF_MID[l % 3]
            cx_l, cy_l = clamp_leaf(px + math.sin(la) * ll * 0.4, py - math.cos(la) * ll * 0.4, ll)
            _leaf(cv, cx_l, cy_l, la, ll, ll * 0.42, col, 0.98, clip)


def _paint_willow(cv: _Canvas, cell: tuple[int, int, int, int], seed: float, name: str) -> None:
    x, y, w, h = cell
    clip = (x, y, w, h)
    palette = _WILLOW_PALETTES[name]
    strands = {"willowA": 5, "willowB": 6, "willowC": 5, "willowD": 4}[name]
    leaf_scale = {"willowA": 1.0, "willowB": 0.88, "willowC": 0.94, "willowD": 1.14}[name]
    margin_top = 7.0
    for s in range(strands):
        t = (s + 0.5) / strands
        x0 = x + w * (0.17 + 0.66 * t) + (_hash(seed + s * 11.3) - 0.5) * 3.0
        y0 = y + margin_top
        span = h - margin_top - 10.0
        amp = 3.5 + _hash(seed + s * 17.1) * 3.5
        phase = _hash(seed + s * 19.7) * math.pi * 2.0
        drift = (_hash(seed + s * 23.9) - 0.5) * 8.0
        pts: list[tuple[float, float]] = []
        steps = 8
        for k in range(steps + 1):
            tt = k / steps
            px = x0 + math.sin(tt * math.pi * 1.5 + phase) * amp + drift * tt * tt
            py = y0 + span * tt
            px = max(x + 16.0, min(x + w - 16.0, px))
            pts.append((px, py))
        for k in range(steps):
            _segment(cv, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 1.9 - k * 0.10, _TWIG, 0.86, clip)
        leaf_n = 28 if name != "willowD" else 21
        for k in range(leaf_n):
            tt = (k + 0.5) / leaf_n
            seg_t = tt * steps
            k0 = min(steps - 1, int(seg_t))
            fu = seg_t - k0
            px = pts[k0][0] + (pts[k0 + 1][0] - pts[k0][0]) * fu
            py = pts[k0][1] + (pts[k0 + 1][1] - pts[k0][1]) * fu
            tx = pts[k0 + 1][0] - pts[k0][0]
            ty = pts[k0 + 1][1] - pts[k0][1]
            down_ang = math.atan2(tx, ty)
            side = 1 if (k + s) % 2 == 0 else -1
            spread = 0.34 + _hash(seed + s * 29.3 + k * 7.1) * 0.58
            la_down = down_ang + side * spread
            ll = (14.5 + _hash(seed + s * 31.7 + k * 3.3) * 7.0) * leaf_scale
            lw = (3.4 + _hash(seed + s * 37.1 + k * 5.9) * 1.9) * leaf_scale
            tone = min(1.0, max(0.0, 0.62 - tt * 0.42 + _hash(seed + s * 41.3 + k) * 0.42))
            col = palette[min(len(palette) - 1, int(tone * len(palette)))]
            cx = px + math.sin(la_down) * ll * 0.44
            cy = py + math.cos(la_down) * ll * 0.44
            ext = ll * 0.44
            cx = max(x + 6.0 + ext, min(x + w - 6.0 - ext, cx))
            cy = max(y + 6.0 + ext, min(y + h - 6.0 - ext, cy))
            _leaf(cv, cx, cy, math.pi - la_down, ll, lw, col, 0.97, clip)
        tx, ty = pts[-1]
        _leaf(cv, tx, min(y + h - 10.0, ty + 4.0), math.pi, 14.0 * leaf_scale, 3.3 * leaf_scale, palette[0], 0.95, clip)


def _paint_core(cv: _Canvas) -> None:
    x, y, w, h = LOGICAL_CELLS["core"]
    cv.fill(x, y, x + w, y + h, 152, 176, 124, 255)
    clip = (x, y, w, h)
    for i in range(130):
        lx = x + _hash(i * 3.13 + 1.0) * w
        ly = y + _hash(i * 5.17 + 2.0) * h
        ll = 15.0 + _hash(i * 7.19 + 3.0) * 10.0
        lw = ll * 0.44
        ang = _hash(i * 11.29 + 5.0) * math.pi
        pal = _LEAF_LIGHT if i % 4 == 0 else _LEAF_MID if i % 4 == 1 else _LEAF_DARK
        col = pal[i % len(pal)]
        _leaf(cv, lx, ly, ang, ll, lw, col, 1.0, clip)


def _encode_palette_png(path: str, cv: _Canvas) -> str:
    """Area-downsample the 512px painting to SIZE and encode an indexed PNG with tRNS alpha."""
    out = SIZE
    scale = out / float(LOGICAL_SIZE)
    acc = [[0.0, 0.0, 0.0, 0.0, 0] for _ in range(out * out)]
    px = cv.px
    for y in range(LOGICAL_SIZE):
        oy = min(out - 1, int(y * scale))
        row_base = y * LOGICAL_SIZE * 4
        for x in range(LOGICAL_SIZE):
            i = row_base + x * 4
            a = px[i + 3]
            if a == 0:
                continue
            ox = min(out - 1, int(x * scale))
            e = acc[oy * out + ox]
            f = a / 255.0
            e[0] += px[i] * f
            e[1] += px[i + 1] * f
            e[2] += px[i + 2] * f
            e[3] += f
            e[4] += 1
    pal = PALETTE
    indices = bytearray(out * out)
    for k in range(out * out):
        sr, sg, sb, sa, cnt = acc[k]
        if sa <= 0.0 or sa / cnt < 0.42:
            indices[k] = 0
            continue
        r, g, b = sr / sa, sg / sa, sb / sa
        best = 1
        best_d = 1e18
        for pi, c in enumerate(pal):
            d = (c[0] - r) * (c[0] - r) + (c[1] - g) * (c[1] - g) + (c[2] - b) * (c[2] - b)
            if d < best_d:
                best_d = d
                best = pi + 1
        indices[k] = best
    # Ring the bottom UV(0,0) / clamp edge with the opaque default strip colour
    # so untouched UVs on hand-built shrubs never land on a transparent texel.
    for y in range(OUT_DEFAULT_STRIP_Y, out):
        base = y * out
        for x in range(out):
            indices[base + x] = 1
    raw = bytearray()
    for y in range(out):
        raw.append(0)
        raw += indices[y * out:(y + 1) * out]

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data)) + tag + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    plte = bytes((0, 0, 0)) + bytes(v for c in pal for v in c)
    trns = bytes([0] + [255] * len(pal))
    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", out, out, 8, 3, 0, 0, 0))
        + chunk(b"PLTE", plte)
        + chunk(b"tRNS", trns)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(data)
    return path


def build_atlas(path: str) -> str:
    cv = _Canvas()
    _paint_cluster(cv, LOGICAL_CELLS["clusterA"], 3.17, False)
    _paint_cluster(cv, LOGICAL_CELLS["clusterB"], 9.41, True)
    _paint_core(cv)
    _paint_willow(cv, LOGICAL_CELLS["willowA"], 1.73, "willowA")
    _paint_willow(cv, LOGICAL_CELLS["willowB"], 4.19, "willowB")
    _paint_willow(cv, LOGICAL_CELLS["willowC"], 7.53, "willowC")
    _paint_willow(cv, LOGICAL_CELLS["willowD"], 12.87, "willowD")
    sx, sy, sw, sh = DEFAULT_STRIP
    cv.fill(sx, sy, sx + sw, sy + sh, *DEFAULT_RGBA)
    return _encode_palette_png(path, cv)


_CACHED_PATH: str | None = None


def atlas_path() -> str:
    global _CACHED_PATH
    if _CACHED_PATH and os.path.exists(_CACHED_PATH):
        return _CACHED_PATH
    out = os.path.join(tempfile.gettempdir(), "nc_blender_foliage", "foliage_atlas.png")
    _CACHED_PATH = build_atlas(out)
    return _CACHED_PATH


if __name__ == "__main__":
    import sys

    target = sys.argv[1] if len(sys.argv) > 1 else atlas_path()
    print(build_atlas(target))
