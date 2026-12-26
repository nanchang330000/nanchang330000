"""Shared deterministic procedural PBR texture generator for Blender hero landmarks.

Generates seamless tileable 256x256 PNG maps (baseColor, roughness, normal) using
only Python stdlib, wires them onto Blender Principled BSDF materials, and applies
triplanar box-projected UVs to bmeshes so glTF 2.0 exports compact textured GLBs.
"""
from __future__ import annotations

import math
import os
import struct
import tempfile
import zlib

TEX_DIR = os.path.join(tempfile.gettempdir(), "nc_blender_pbr")


def _h2(x: int, y: int, seed: int = 0) -> float:
    n = ((x * 374761393) + (y * 668265263) + (seed * 2147483647)) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = (n ^ (n >> 16)) & 0xFFFFFFFF
    return (n % 10000) / 10000.0


def _clamp8(v: float) -> int:
    return max(0, min(255, int(round(v))))


def _write_png(path: str, w: int, h: int, rows: list[bytes]) -> str:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = bytearray()
    for r in rows:
        raw.append(0)
        raw += r

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(data)
    return path


def _height_to_normal_png(path: str, size: int, heights: list[list[float]], strength: float = 2.2) -> str:
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray(size * 3)
        ym = (y - 1) % size
        yp = (y + 1) % size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size
            dx = (heights[y][xp] - heights[y][xm]) * strength
            dy = (heights[yp][x] - heights[ym][x]) * strength
            nx, ny, nz = -dx, -dy, 1.0
            ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            row[x * 3] = _clamp8((nx / ln * 0.5 + 0.5) * 255.0)
            row[x * 3 + 1] = _clamp8((ny / ln * 0.5 + 0.5) * 255.0)
            row[x * 3 + 2] = _clamp8((nz / ln * 0.5 + 0.5) * 255.0)
        rows.append(bytes(row))
    return _write_png(path, size, size, rows)


def _gray_png(path: str, size: int, values: list[list[float]]) -> str:
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray(size * 3)
        for x in range(size):
            v = _clamp8(values[y][x] * 255.0)
            row[x * 3] = v
            row[x * 3 + 1] = v
            row[x * 3 + 2] = v
        rows.append(bytes(row))
    return _write_png(path, size, size, rows)


def make_curtain_wall_maps(size: int = 128, *, include_norm: bool = True) -> dict[str, str]:
    """Sleek skyscraper glass curtain wall: anodized grid, sky tint variation, blinds, glossy glass."""
    base_p = os.path.join(TEX_DIR, f"curtain_wall_{size}_base.png")
    rough_p = os.path.join(TEX_DIR, f"curtain_wall_{size}_rough.png")
    norm_p = os.path.join(TEX_DIR, f"curtain_wall_{size}_norm.png")
    cols, rows_n = 4, 4
    pw, ph = size // cols, size // rows_n
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.22] * size for _ in range(size)]
    hmap: list[list[float]] = [[0.0] * size for _ in range(size)]
    m_w = max(1, size // 128)
    sp_h = max(4, size // 24)
    for y in range(size):
        br = y // ph
        ly = y % ph
        row = bytearray(size * 3)
        for x in range(size):
            bc = x // pw
            lx = x % pw
            is_mullion = lx < m_w or lx >= pw - m_w or ly < m_w
            is_spandrel = ly >= ph - sp_h
            if is_mullion:
                r, g, b = 178, 196, 208
                rough[y][x] = 0.34
                hmap[y][x] = 0.85
            elif is_spandrel:
                rib = 0.90 if (ly % 2 == 0) else 1.0
                r, g, b = int(34 * rib), int(64 * rib), int(88 * rib)
                rough[y][x] = 0.56
                hmap[y][x] = 0.50
            else:
                rnd = _h2(bc, br, 17)
                rnd2 = _h2(bc, br, 53)
                # stepped sky gradient inside pane for crisp PNG compression
                gt = int(((1.0 - (ly / max(1, ph - sp_h))) * 3.0)) / 3.0
                tone = 0.84 + rnd * 0.30
                diag = 1.0 + (0.14 if abs((lx - ly * 0.55) - pw * 0.32) < max(3, pw // 7) else 0.0)
                r = int(42 * tone * (0.85 + gt * 0.38) * diag)
                g = int(96 * tone * (0.85 + gt * 0.36) * diag)
                b = int(142 * tone * (0.88 + gt * 0.28) * diag)
                if rnd2 > 0.68 and ly < ph * 0.34:
                    r, g, b = int(r * 0.55 + 95), int(g * 0.55 + 105), int(b * 0.55 + 112)
                rough[y][x] = 0.16 + (0.06 if rnd > 0.5 else 0.0)
                hmap[y][x] = 0.15
            row[x * 3] = _clamp8(r)
            row[x * 3 + 1] = _clamp8(g)
            row[x * 3 + 2] = _clamp8(b)
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    out = {"base": base_p, "rough": rough_p}
    if include_norm:
        _height_to_normal_png(norm_p, size, hmap, strength=1.8)
        out["norm"] = norm_p
    return out


def make_plaque_atlas(size: int = 512) -> str:
    """5-band golden Songti calligraphy plaque atlas for Tengwangge hero plaques.

    Row order top->bottom in PNG (OpenGL/Blender UV v=1 is top row):
      0 (v 0.8..1.0): 滕王阁   (imperial indigo ground)
      1 (v 0.6..0.8): 瑰伟绝特 (dark lacquer ground)
      2 (v 0.4..0.6): 栋宇凌空 (dark lacquer ground)
      3 (v 0.2..0.4): 雄州雾列 (dark lacquer ground)
      4 (v 0.0..0.2): 滕阁秋风 (dark lacquer ground)
    """
    out_p = os.path.join(TEX_DIR, f"tw_plaques_{size}.png")
    if os.path.exists(out_p):
        return out_p
    from PIL import Image, ImageDraw, ImageFont  # type: ignore
    os.makedirs(os.path.dirname(out_p), exist_ok=True)
    img = Image.new("RGB", (size, size), (24, 18, 16))
    draw = ImageDraw.Draw(img)

    entries = [
        ("滕王阁", (14, 44, 100), (246, 198, 74)),
        ("瑰伟绝特", (22, 17, 15), (244, 194, 70)),
        ("栋宇凌空", (22, 17, 15), (244, 194, 70)),
        ("雄州雾列", (22, 17, 15), (244, 194, 70)),
        ("滕阁秋风", (22, 17, 15), (244, 194, 70)),
    ]
    font_candidates = [
        ("/System/Library/Fonts/Supplemental/Songti.ttc", 0),
        ("/System/Library/Fonts/STHeiti Medium.ttc", 0),
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", 0),
    ]
    font_path, font_idx = None, 0
    for fp, fi in font_candidates:
        if os.path.exists(fp):
            font_path, font_idx = fp, fi
            break

    band_h = size // len(entries)
    for row, (text, bg, gold) in enumerate(entries):
        y0 = row * band_h
        y1 = (row + 1) * band_h - 1
        draw.rectangle([0, y0, size - 1, y1], fill=bg)
        # Double imperial gold lacquer border
        draw.rectangle([4, y0 + 4, size - 5, y1 - 4], outline=gold, width=4)
        draw.rectangle([12, y0 + 12, size - 13, y1 - 12], outline=(218, 168, 52), width=2)
        fsize = int(band_h * (0.66 if len(text) == 3 else 0.58))
        font = ImageFont.truetype(font_path, fsize, index=font_idx) if font_path else ImageFont.load_default()
        spacing = 28 if len(text) == 3 else 18
        widths = []
        bboxes = []
        for ch in text:
            bb = draw.textbbox((0, 0), ch, font=font)
            bboxes.append(bb)
            widths.append(bb[2] - bb[0])
        total_w = sum(widths) + spacing * (len(text) - 1)
        cx = (size - total_w) / 2.0
        for ch, bb, cw in zip(text, bboxes, widths):
            ch_h = bb[3] - bb[1]
            ty = y0 + (band_h - ch_h) / 2.0 - bb[1]
            tx = cx - bb[0]
            # Subtle dark shadow for embossed carved-gold depth
            draw.text((tx + 2, ty + 2), ch, font=font, fill=(10, 8, 6))
            draw.text((tx, ty), ch, font=font, fill=gold)
            cx += cw + spacing
    img.save(out_p, "PNG", optimize=True)
    return out_p


def make_glazed_tile_maps(
    size: int = 256,
    base_rgb: tuple[int, int, int] = (21, 122, 102),
    tag: str = "green",
    *,
    include_norm: bool = True,
) -> dict[str, str]:
    """Song/Ming-style curved cylindrical glazed roof tiles with rib shading, drip overlaps & normal map."""
    base_p = os.path.join(TEX_DIR, f"glazed_tile_{tag}_{size}_base.png")
    rough_p = os.path.join(TEX_DIR, f"glazed_tile_{tag}_{size}_rough.png")
    norm_p = os.path.join(TEX_DIR, f"glazed_tile_{tag}_{size}_norm.png")
    ribs = 12
    courses = 6
    rw = size / ribs
    ch = size / courses
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.28] * size for _ in range(size)]
    hmap: list[list[float]] = [[0.0] * size for _ in range(size)]
    for y in range(size):
        ci = int(y / ch)
        cy = (y % ch) / ch
        row = bytearray(size * 3)
        for x in range(size):
            ri = int(x / rw)
            rx = (x % rw) / rw
            # cylindrical bamboo-tube tile profile with crisp groove shadows
            tube = math.sin(rx * math.pi)
            overlap_shadow = 0.56 + 0.44 * min(1.0, cy / 0.20)
            var = 0.90 + 0.18 * _h2(ri, ci, 31)
            spec = 0.62 + 0.64 * (tube ** 0.85)
            shade = var * spec * overlap_shadow
            row[x * 3] = _clamp8(base_rgb[0] * shade)
            row[x * 3 + 1] = _clamp8(base_rgb[1] * shade)
            row[x * 3 + 2] = _clamp8(base_rgb[2] * shade)
            rough[y][x] = 0.22 + (1.0 - tube) * 0.22
            hmap[y][x] = tube * 0.82 + (cy * 0.18)
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    out = {"base": base_p, "rough": rough_p}
    if include_norm:
        _height_to_normal_png(norm_p, size, hmap, strength=3.0)
        out["norm"] = norm_p
    return out


def make_brick_maps(
    size: int = 128,
    base_rgb: tuple[int, int, int] = (140, 143, 146),
    mortar_rgb: tuple[int, int, int] = (182, 179, 172),
    tag: str = "grey_brick",
    rows_n: int = 12,
    cols_n: int = 6,
    *,
    include_norm: bool = False,
) -> dict[str, str]:
    """Historic running-bond masonry brickwork with per-brick shade variation and mortar joints."""
    base_p = os.path.join(TEX_DIR, f"brick_{tag}_{size}_base.png")
    rough_p = os.path.join(TEX_DIR, f"brick_{tag}_{size}_rough.png")
    norm_p = os.path.join(TEX_DIR, f"brick_{tag}_{size}_norm.png")
    bw = size // cols_n
    bh = size // rows_n
    jt = 1 if size <= 128 else 2
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.88] * size for _ in range(size)]
    hmap: list[list[float]] = [[0.72] * size for _ in range(size)]
    for y in range(size):
        ri = y // bh
        ly = y % bh
        off = (ri % 2) * (bw // 2)
        row = bytearray(size * 3)
        for x in range(size):
            sx = (x + off) % size
            ci = sx // bw
            lx = sx % bw
            joint = ly < jt or lx < jt
            if joint:
                m_var = 0.94 + (_h2(x, y, 13) - 0.5) * 0.08
                row[x * 3] = _clamp8(mortar_rgb[0] * m_var)
                row[x * 3 + 1] = _clamp8(mortar_rgb[1] * m_var)
                row[x * 3 + 2] = _clamp8(mortar_rgb[2] * m_var)
                rough[y][x] = 0.96
                hmap[y][x] = 0.22
            else:
                bvar = 0.86 + 0.26 * _h2(ci, ri, 59)
                warm = (_h2(ci, ri, 101) - 0.5) * 10.0
                grain = (_h2(x, y, 23) - 0.5) * 0.08
                damp = 0.93 + 0.07 * (1.0 - ly / max(1, bh))
                sh = bvar * damp + grain
                row[x * 3] = _clamp8(base_rgb[0] * sh + warm)
                row[x * 3 + 1] = _clamp8(base_rgb[1] * sh + warm * 0.35)
                row[x * 3 + 2] = _clamp8(base_rgb[2] * sh - warm * 0.45)
                rough[y][x] = 0.82 + _h2(ci, ri, 73) * 0.12
                hmap[y][x] = 0.72 + grain * 0.6
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    out = {"base": base_p, "rough": rough_p}
    if include_norm:
        _height_to_normal_png(norm_p, size, hmap, strength=2.4)
        out["norm"] = norm_p
    return out


def make_plaster_maps(
    size: int = 128,
    base_rgb: tuple[int, int, int] = (232, 224, 206),
    tag: str = "lime_plaster",
    *,
    streak: float = 0.05,
    grain: float = 0.06,
    base_rough: float = 0.86,
) -> dict[str, str]:
    """Weathered lime plaster / historic stucco with subtle vertical rain-wash streaks and mineral grain."""
    base_p = os.path.join(TEX_DIR, f"plaster_{tag}_{size}_base.png")
    rough_p = os.path.join(TEX_DIR, f"plaster_{tag}_{size}_rough.png")
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[base_rough] * size for _ in range(size)]
    for y in range(size):
        vy = y / max(1, size - 1)
        # subtle vertical weathering darker near base & top cornice
        edge = 1.0 - 0.07 * math.pow(abs(vy * 2.0 - 1.0), 3.0)
        row = bytearray(size * 3)
        for x in range(size):
            # multi-harmonic seamless horizontal wash bands (tileable in x)
            ang = (x / size) * math.pi * 2.0
            wash = (
                math.sin(ang * 3.0 + 0.4) * 0.45
                + math.sin(ang * 7.0 + 1.9) * 0.35
                + math.sin(ang * 13.0 + 0.2) * 0.20
            ) * streak
            trowel = math.sin(ang * 2.0 + vy * math.pi * 2.0) * 0.015
            fine = (_h2(x, y, 37) - 0.5) * grain
            sh = edge + wash * (0.4 + 0.6 * vy) + trowel + fine
            row[x * 3] = _clamp8(base_rgb[0] * sh)
            row[x * 3 + 1] = _clamp8(base_rgb[1] * sh)
            row[x * 3 + 2] = _clamp8(base_rgb[2] * sh)
            rough[y][x] = max(0.35, min(0.98, base_rough + fine * 0.8 + abs(wash) * 0.6))
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    return {"base": base_p, "rough": rough_p}


def make_panel_facade_maps(
    size: int = 128,
    base_rgb: tuple[int, int, int] = (218, 208, 188),
    tag: str = "panel_cream",
    rows_n: int = 4,
    cols_n: int = 4,
    *,
    include_norm: bool = False,
) -> dict[str, str]:
    """Modern civic stone/travertine architectural cladding panels with crisp recessed shadow joints."""
    base_p = os.path.join(TEX_DIR, f"panel_{tag}_{size}_base.png")
    rough_p = os.path.join(TEX_DIR, f"panel_{tag}_{size}_rough.png")
    norm_p = os.path.join(TEX_DIR, f"panel_{tag}_{size}_norm.png")
    pw = size // cols_n
    ph = size // rows_n
    jt = 1 if size <= 128 else 2
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.76] * size for _ in range(size)]
    hmap: list[list[float]] = [[0.75] * size for _ in range(size)]
    for y in range(size):
        ri = y // ph
        ly = y % ph
        row = bytearray(size * 3)
        for x in range(size):
            ci = x // pw
            lx = x % pw
            joint = ly < jt or lx < jt
            if joint:
                sh = 0.64
                rough[y][x] = 0.94
                hmap[y][x] = 0.16
            else:
                pvar = 0.93 + 0.13 * _h2(ci, ri, 67)
                vein = math.sin((x * 0.18) + _h2(0, ri, 19) * 6.28) * 0.018
                speck = (_h2(x, y, 83) - 0.5) * 0.04
                sh = pvar + vein + speck
                rough[y][x] = 0.70 + _h2(ci, ri, 41) * 0.14
                hmap[y][x] = 0.76 + vein
            row[x * 3] = _clamp8(base_rgb[0] * sh)
            row[x * 3 + 1] = _clamp8(base_rgb[1] * sh)
            row[x * 3 + 2] = _clamp8(base_rgb[2] * sh)
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    out = {"base": base_p, "rough": rough_p}
    if include_norm:
        _height_to_normal_png(norm_p, size, hmap, strength=1.8)
        out["norm"] = norm_p
    return out


def make_ashlar_stone_maps(
    size: int = 256,
    base_rgb: tuple[int, int, int] = (176, 178, 172),
    tag: str = "tw_stone",
    rows_n: int = 6,
    cols_n: int = 4,
    *,
    include_norm: bool = True,
    speckle: bool = True,
) -> dict[str, str]:
    """Weathered granite/bluestone ashlar blocks with subtle mineral grain and crisp mortar bevels."""
    base_p = os.path.join(TEX_DIR, f"ashlar_{tag}_base.png")
    rough_p = os.path.join(TEX_DIR, f"ashlar_{tag}_rough.png")
    norm_p = os.path.join(TEX_DIR, f"ashlar_{tag}_norm.png")
    bw = size // cols_n
    bh = size // rows_n
    jt = 1 if size <= 128 else 2
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.84] * size for _ in range(size)]
    hmap: list[list[float]] = [[0.65] * size for _ in range(size)]
    for y in range(size):
        ri = y // bh
        ly = y % bh
        off = (ri % 2) * (bw // 2)
        row = bytearray(size * 3)
        for x in range(size):
            sx = (x + off) % size
            ci = sx // bw
            lx = sx % bw
            joint = ly < jt or lx < jt
            speck = ((_h2(x, y, 7) - 0.5) * 0.08) if speckle else 0.0
            block = 0.91 + 0.16 * _h2(ci, ri, 43)
            # soft vertical weathering dampness along course bottoms
            weath = 0.94 + 0.06 * (1.0 - ly / max(1, bh))
            if joint:
                shade = 0.68
                rough[y][x] = 0.94
                hmap[y][x] = 0.18
            else:
                shade = block * weath + speck
                rough[y][x] = 0.78 + _h2(ci, ri, 91) * 0.12
                hmap[y][x] = 0.68 + speck * 0.5
            row[x * 3] = _clamp8(base_rgb[0] * shade)
            row[x * 3 + 1] = _clamp8(base_rgb[1] * shade)
            row[x * 3 + 2] = _clamp8(base_rgb[2] * shade)
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    out = {"base": base_p, "rough": rough_p}
    if include_norm:
        _height_to_normal_png(norm_p, size, hmap, strength=2.0)
        out["norm"] = norm_p
    return out


def make_wood_grain_maps(
    size: int = 256,
    base_rgb: tuple[int, int, int] = (146, 48, 36),
    tag: str = "vermilion",
) -> dict[str, str]:
    """Subtle lacquered architectural timber grain (vertical fibers + warm lacquer sheen)."""
    base_p = os.path.join(TEX_DIR, f"wood_{tag}_base.png")
    rough_p = os.path.join(TEX_DIR, f"wood_{tag}_rough.png")
    b_rows: list[bytes] = []
    rough: list[list[float]] = [[0.58] * size for _ in range(size)]
    for y in range(size):
        row = bytearray(size * 3)
        for x in range(size):
            wob = math.sin(y * 0.049 + _h2(x // 8, 0, 11) * 6.28) * 0.04
            fiber = math.sin((x * 0.42) + wob * 14.0) * 0.055
            fine = (_h2(x, y // 4, 29) - 0.5) * 0.05
            shade = 0.96 + fiber + fine
            row[x * 3] = _clamp8(base_rgb[0] * shade)
            row[x * 3 + 1] = _clamp8(base_rgb[1] * shade)
            row[x * 3 + 2] = _clamp8(base_rgb[2] * shade)
            rough[y][x] = 0.52 + abs(fiber) * 1.4
        b_rows.append(bytes(row))
    _write_png(base_p, size, size, b_rows)
    _gray_png(rough_p, size, rough)
    return {"base": base_p, "rough": rough_p}


def wire_pbr_maps(mat, maps: dict[str, str], *, normal_strength: float = 0.72) -> None:
    """Attach generated base/rough/normal PNG maps onto a Blender Principled BSDF and pack them."""
    import bpy  # type: ignore

    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        return

    def load_img(path: str, colorspace: str):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = colorspace
        img.pack()
        return img

    if "base" in maps:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_img(maps["base"], "sRGB")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if "rough" in maps:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_img(maps["rough"], "Non-Color")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])
    if "norm" in maps:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_img(maps["norm"], "Non-Color")
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])


def apply_box_uv(bm, tile_m: float = 8.0) -> None:
    """Deterministic triplanar box-projected UVs in Blender Z-up space."""
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    inv = 1.0 / max(0.5, tile_m)
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * inv, co.y * inv)
        elif ax >= ay:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * inv, co.z * inv)
        else:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * inv, co.z * inv)
