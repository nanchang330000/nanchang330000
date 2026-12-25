"""glTF 2.0 (GLB) builder for 网上南昌 building tiles.

Each OSM building becomes an architectural model instead of a bounding box:
  - walls follow the real footprint polygon (L/U/courtyard shapes survive),
  - facade windows/shopfronts come from a per-tile generated facade atlas,
  - roofs are gable / hip / sawtooth / parapet / crown with rooftop details
    (stair cores, water tanks, solar heaters, mechanical rooms, spires).

Two primitives per tile:
  walls - textured facade atlas, tinted per building via COLOR_0
  solid - roofs, parapets, trim, rooftop and entrance details via COLOR_0

No third-party dependencies. Deterministic: same input tiles -> same bytes.
"""
from __future__ import annotations

import json
import math
import struct
import zlib

import world_model as wm

CELL_PX = 128
ATLAS_COLS = 4
BAYS_PER_CELL = 4
FLOORS_PER_CELL = 2
CHUNK_W = 15.2          # metres covered by one atlas cell horizontally (4 bays)
GROUND_H = 4.2          # ground-floor shopfront band height
PARAPET_H = 0.9

STYLE_CELL_ORDER = [
    "oldtown", "stucco", "residential", "highrise", "glass",
    "office_stone", "brick", "public", "industrial", "heritage",
    "qilou", "qilou_arcade", "shopfront",
]
STYLE_FLOOR_H = {
    "oldtown": 3.2, "stucco": 3.2, "residential": 3.0, "highrise": 3.0,
    "glass": 4.0, "office_stone": 4.0, "brick": 3.2, "public": 3.8,
    "industrial": 5.0, "heritage": 4.6, "qilou": 3.4, "shopfront": 4.2,
}
WALL_BASE = {
    "oldtown": (214, 210, 202), "stucco": (216, 218, 214), "residential": (212, 206, 196),
    "highrise": (204, 200, 194), "glass": (66, 102, 134), "office_stone": (182, 178, 170),
    "brick": (150, 82, 60), "public": (204, 198, 186), "industrial": (136, 148, 154),
    "heritage": (146, 48, 36), "qilou": (226, 214, 194), "qilou_arcade": (196, 180, 156),
}
# Real Nanchang 平改坡 & traditional tile colours: dark slate, brick-red, cool blue-slate, muted clay.
ROOF_TILE_COLORS = [(66, 72, 80), (132, 68, 52), (66, 90, 112), (96, 92, 86)]
# Calibrated linear-space multipliers giving visible real-world Nanchang district
# separation across old-town walk-ups (white tile, weathered terracotta, sage-gray,
# cream-ochre, apricot mosaic) and Honggutan towers (camel-brown/ivory, silver-gray,
# terracotta-tan, champagne Art Deco) while staying inside 2 textures/tile.
PALETTE_TINT = {
    "default": (1.0, 1.0, 1.0),
    "cbd_blue": (0.86, 0.98, 1.16),
    "cbd_silver": (0.94, 1.00, 1.08),
    "city_teal": (0.84, 1.02, 1.04),
    "stone_warm": (1.06, 0.99, 0.88),
    "old_warm": (1.05, 0.98, 0.86),
    "old_tile_white": (1.03, 1.05, 1.09),
    "old_cream_ochre": (1.10, 0.98, 0.72),
    "old_terracotta": (0.96, 0.62, 0.48),
    "old_sage_gray": (0.76, 0.84, 0.82),
    "old_mosaic_sand": (1.06, 0.84, 0.68),
    "res_warm": (1.04, 0.96, 0.84),
    "hgt_camel": (0.96, 0.82, 0.66),
    "hgt_modern_gray": (0.92, 0.95, 1.00),
    "hgt_terracotta": (0.98, 0.72, 0.56),
    "hgt_champagne": (1.06, 0.95, 0.78),
    "civic": (1.06, 1.02, 0.92),
    "campus": (1.04, 0.92, 0.80),
    "mall": (1.06, 0.98, 0.86),
    "hotel": (1.05, 0.96, 0.84),
    "station": (0.96, 1.00, 1.04),
    "industrial": (0.86, 0.91, 0.94),
    "heritage": (1.0, 0.96, 0.90),
    "qilou": (1.02, 1.0, 0.94),
    "brick": (1.04, 0.90, 0.82),
}
PALETTE_ROOF = {
    "cbd_blue": [(58, 76, 94), (66, 84, 102)],
    "cbd_silver": [(82, 88, 96), (96, 102, 108)],
    "city_teal": [(64, 86, 92)],
    "old_tile_white": [(62, 68, 76), (72, 86, 102)],
    "old_cream_ochre": [(138, 72, 54), (72, 74, 80)],
    "old_terracotta": [(126, 62, 48), (112, 58, 46)],
    "old_sage_gray": [(64, 72, 78), (74, 90, 96)],
    "old_mosaic_sand": [(128, 76, 56), (74, 78, 84)],
    "old_warm": [(126, 68, 54), (68, 72, 78)],
    "hgt_camel": [(98, 78, 62), (76, 70, 66)],
    "hgt_modern_gray": [(68, 74, 82), (82, 88, 94)],
    "hgt_terracotta": [(124, 68, 52), (96, 64, 54)],
    "hgt_champagne": [(112, 96, 78), (86, 82, 76)],
    "qilou": [(68, 74, 80)],
    "civic": [(104, 90, 76), (82, 86, 92)],
    "mall": [(96, 92, 86)],
    "campus": [(128, 66, 52), (88, 72, 60)],
    "station": [(76, 88, 100)],
    "hotel": [(86, 76, 68)],
}
PALETTE_TRIM = {
    "old_tile_white": (228, 232, 236),
    "old_cream_ochre": (236, 228, 206),
    "old_terracotta": (226, 214, 198),
    "old_sage_gray": (186, 194, 192),
    "old_mosaic_sand": (232, 218, 198),
    "hgt_camel": (148, 114, 82),
    "hgt_modern_gray": (78, 84, 92),
    "hgt_terracotta": (152, 96, 72),
    "hgt_champagne": (186, 164, 132),
    "cbd_blue": (140, 164, 184),
    "cbd_silver": (184, 192, 200),
}
PALETTE_DECK = {
    "old_tile_white": (122, 128, 134),
    "old_cream_ochre": (134, 124, 112),
    "old_terracotta": (118, 102, 96),
    "old_sage_gray": (106, 114, 114),
    "old_mosaic_sand": (128, 116, 106),
    "hgt_camel": (112, 100, 88),
    "hgt_modern_gray": (92, 98, 104),
    "hgt_terracotta": (116, 94, 84),
    "hgt_champagne": (124, 116, 104),
    "cbd_blue": (84, 98, 112),
    "cbd_silver": (102, 108, 114),
}


def _srgb_to_linear(v: float) -> float:
    c = v / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 55.0 / 255.0) / 1.055) ** 2.4


def lin(rgb: tuple[float, float, float]) -> tuple[float, float, float]:
    return (_srgb_to_linear(rgb[0]), _srgb_to_linear(rgb[1]), _srgb_to_linear(rgb[2]))


def _hash2(x: float, z: float) -> float:
    """Mirror of hash2() in web/src/game/worldMath.ts (32-bit JS semantics)."""
    h = ((round(x * 10) * 374761393) + (round(z * 10) * 668265263)) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = (h ^ (h >> 16)) & 0xFFFFFFFF
    return (h % 10000) / 10000.0


# ---------- facade atlas ----------

class _Img:
    def __init__(self, w: int, h: int, bg=(0, 0, 0)) -> None:
        self.w, self.h = w, h
        row = bytes(bg) * w
        self.rows = [bytearray(row) for _ in range(h)]

    def rect(self, x0: int, y0: int, x1: int, y1: int, rgb: tuple[int, int, int]) -> None:
        x0, y0 = max(0, int(x0)), max(0, int(y0))
        x1, y1 = min(self.w, int(x1)), min(self.h, int(y1))
        if x1 <= x0 or y1 <= y0:
            return
        seg = bytes(rgb) * (x1 - x0)
        for y in range(y0, y1):
            self.rows[y][x0 * 3:x1 * 3] = seg

    def png(self) -> bytes:
        raw = bytearray()
        for row in self.rows:
            raw.append(0)
            raw += row

        def chunk(tag: bytes, data: bytes) -> bytes:
            return (struct.pack(">I", len(data)) + tag + data
                    + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

        return (b"\x89PNG\r\n\x1a\n"
                + chunk(b"IHDR", struct.pack(">IIBBBBB", self.w, self.h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
                + chunk(b"IEND", b""))


def _cell_rng(cell: str, *, bay: int, ix: int, iy: int, salt: int = 0) -> float:
    key = f"{cell}:{bay}:{ix}:{iy}:{salt}"
    h = zlib.crc32(key.encode("ascii")) & 0xFFFFFFFF
    h = ((h ^ (h >> 15)) * 0x2C1B3C6D) & 0xFFFFFFFF
    h = ((h ^ (h >> 12)) * 0x297A2D39) & 0xFFFFFFFF
    return (h % 10000) / 10000.0


def _shade(c: tuple[int, int, int], f: float) -> tuple[int, int, int]:
    return (max(0, min(255, int(c[0] * f))), max(0, min(255, int(c[1] * f))), max(0, min(255, int(c[2] * f))))


def _emissive_window_color(style: str, r: float, r2: float) -> tuple[int, int, int] | None:
    """Deterministic night-window glow colour; None keeps the window dark."""
    if style in ("glass", "office_stone"):
        if r > 0.56:
            return (200, 226, 255) if r2 > 0.55 else (255, 214, 138)
        return None
    if style == "heritage":
        return (255, 198, 108) if r > 0.28 else None
    if style == "public":
        return (255, 222, 156) if r > 0.55 else None
    if style in ("residential", "highrise"):
        if r > 0.68:
            return (255, 206, 120) if r2 > 0.28 else (228, 232, 216)
        return None
    if style in ("brick", "oldtown", "stucco"):
        return (255, 188, 104) if r > 0.72 else None
    return (212, 230, 240) if r > 0.68 else None


def _window(
    img: _Img, x: int, y: int, w: int, h: int, style: str, r: float, r2: float,
    em_img: _Img | None = None,
) -> None:
    """Crisp framed window with glass reflection, optional mullion and night glow."""
    if style in ("glass", "office_stone"):
        frame, glass, hi = (188, 200, 206), (68, 102, 128), (130, 168, 188)
        if r > 0.86:
            glass, hi = (214, 184, 120), (238, 214, 158)
    elif style == "heritage":
        frame, glass, hi = (226, 188, 110), (52, 44, 40), (96, 78, 62)
    elif style == "industrial":
        frame, glass, hi = (104, 112, 112), (84, 106, 118), (150, 174, 186)
    elif style == "brick":
        frame, glass, hi = (230, 224, 212), (66, 88, 104), (118, 146, 162)
    elif style in ("oldtown", "stucco"):
        frame, glass, hi = (104, 96, 86), (88, 112, 130), (148, 172, 190)
        if r > 0.9:
            glass, hi = (196, 166, 110), (226, 200, 148)
    else:
        frame, glass, hi = (236, 236, 230), (76, 104, 126), (136, 164, 184)
        if r > 0.88:
            glass, hi = (212, 182, 124), (236, 210, 156)
    img.rect(x - 2, y - 2, x + w + 2, y + h + 2, frame)
    img.rect(x, y, x + w, y + h, glass)
    # sky reflection top-left
    img.rect(x, y, x + max(2, w // 2), y + max(2, h // 4), hi)
    img.rect(x + max(1, w // 4), y + h // 5, x + max(3, w // 2), y + h - 2, _shade(hi, 0.82))
    # mullions
    img.rect(x + w // 2 - 1, y, x + w // 2 + 1, y + h, frame)
    if style != "industrial" and r2 > 0.35:
        img.rect(x, y + h // 2 - 1, x + w, y + h // 2 + 1, frame)
    # sill
    img.rect(x - 3, y + h + 2, x + w + 3, y + h + 4, _shade(frame, 0.86))
    if em_img is not None:
        glow = _emissive_window_color(style, r, r2)
        if glow is not None:
            em_img.rect(x + 1, y + 1, x + w - 1, y + h - 1, glow)
            em_img.rect(x + w // 2 - 1, y + 1, x + w // 2 + 1, y + h - 1, (16, 16, 18))


def _draw_standard_cell(img: _Img, ox: int, oy: int, cell: str, em_img: _Img | None = None) -> None:
    wall = WALL_BASE[cell]
    cw = CELL_PX // BAYS_PER_CELL       # 32 px per bay
    fh = CELL_PX // FLOORS_PER_CELL     # 64 px per floor
    img.rect(ox, oy, ox + CELL_PX, oy + CELL_PX, wall)
    if cell == "brick":
        for y in range(oy, oy + CELL_PX, 8):
            img.rect(ox, y, ox + CELL_PX, y + 1, (182, 136, 112))
            off = (y // 8 % 2) * 12
            for x in range(ox + off, ox + CELL_PX, 24):
                img.rect(x, y, x + 1, y + 8, (176, 128, 104))
    elif cell == "glass":
        # curtain wall grid: 4 bays x 2 floors, slight panel tone variation + realistic scattered office lights at night
        for f in range(FLOORS_PER_CELL):
            y0 = oy + f * fh
            floor_cool = _cell_rng(cell, bay=98, ix=4, iy=f) > 0.48
            for b in range(BAYS_PER_CELL):
                x0 = ox + b * cw
                r = _cell_rng(cell, bay=b, ix=0, iy=f)
                r2 = _cell_rng(cell, bay=b, ix=1, iy=f)
                tone = 0.88 + 0.24 * r
                panel = _shade(wall, tone)
                if r > 0.9:
                    panel = (206, 180, 126)
                img.rect(x0 + 2, y0 + 2, x0 + cw - 2, y0 + fh - 10, panel)
                img.rect(x0 + 2, y0 + 2, x0 + cw - 2, y0 + 14, _shade(panel, 1.22))
                img.rect(x0 + 3, y0 + 14, x0 + cw // 2, y0 + fh - 12, _shade(panel, 1.12))
                if em_img is not None and r > 0.62:
                    glow = (152, 188, 224) if (floor_cool or r2 > 0.55) else (232, 186, 112)
                    em_img.rect(x0 + 5, y0 + 8, x0 + cw - 5, y0 + fh - 16, glow)
            # spandrel + slab band
            img.rect(ox, y0 + fh - 10, ox + CELL_PX, y0 + fh, _shade(wall, 0.62))
            img.rect(ox, y0 + fh - 11, ox + CELL_PX, y0 + fh - 9, _shade(wall, 0.42))
        for x in range(ox, ox + CELL_PX, cw):
            img.rect(x, oy, x + 2, oy + CELL_PX, (196, 208, 214))
            img.rect(x + cw - 2, oy, x + cw, oy + CELL_PX, (164, 180, 190))
        for y in range(oy, oy + CELL_PX, fh):
            img.rect(ox, y, ox + CELL_PX, y + 2, (198, 210, 216))
        return
    elif cell == "industrial":
        for x in range(ox, ox + CELL_PX, 6):
            img.rect(x, oy, ox + x - ox + 2, oy + CELL_PX, _shade(wall, 0.86))
            img.rect(x + 2, oy, x + 4, oy + CELL_PX, _shade(wall, 1.1))
        for f in range(FLOORS_PER_CELL):
            y0 = oy + f * fh
            img.rect(ox, y0 + fh - 8, ox + CELL_PX, y0 + fh, _shade(wall, 0.72))
            img.rect(ox + 4, y0 + 20, ox + CELL_PX - 4, y0 + 40, (84, 104, 116))
            for b in range(BAYS_PER_CELL):
                x0 = ox + b * cw
                r = _cell_rng(cell, bay=b, ix=0, iy=f)
                img.rect(x0 + 2, y0 + 20, x0 + cw - 2, y0 + 40, (100, 124, 138) if r > 0.3 else (168, 190, 200))
                img.rect(x0 + 2, y0 + 20, x0 + cw - 2, y0 + 24, (154, 176, 188))
                if em_img is not None and r > 0.68:
                    em_img.rect(x0 + 3, y0 + 22, x0 + cw - 3, y0 + 38, (214, 232, 240))
            for x in range(ox, ox + CELL_PX + 1, cw):
                img.rect(x - 1, y0 + 18, x + 1, y0 + 42, (96, 104, 104))
        return
    elif cell == "heritage":
        # red timber wall with white base course and gold lattice windows
        img.rect(ox, oy + CELL_PX - 16, ox + CELL_PX, oy + CELL_PX, (226, 218, 202))
        img.rect(ox, oy + CELL_PX - 18, ox + CELL_PX, oy + CELL_PX - 16, (128, 40, 32))
        for b in range(0, BAYS_PER_CELL + 1):
            x = ox + b * cw
            img.rect(x - 3, oy, x + 3, oy + CELL_PX, (116, 36, 28))
            img.rect(x - 1, oy, x + 1, oy + CELL_PX, (162, 60, 44))
        for f in range(FLOORS_PER_CELL):
            y0 = oy + f * fh
            img.rect(ox, y0 + fh - 6, ox + CELL_PX, y0 + fh, (108, 34, 28))
            for b in range(BAYS_PER_CELL):
                x0 = ox + b * cw
                _window(img, x0 + 8, y0 + 18, cw - 16, fh - 40, cell, 0.5, 0.8, em_img)
                # lattice
                for lx in range(x0 + 12, x0 + cw - 8, 6):
                    img.rect(lx, y0 + 18, lx + 1, y0 + fh - 22, (214, 176, 104))
                for ly in range(y0 + 26, y0 + fh - 22, 8):
                    img.rect(x0 + 8, ly, x0 + cw - 8, ly + 1, (214, 176, 104))
        return

    elif cell == "qilou":
        # Upper storeys of arcade shophouses: cream plaster, dark timber posts,
        # shutter-green window surrounds and a string course under each eave.
        img.rect(ox, oy, ox + CELL_PX, oy + CELL_PX, wall)
        for f in range(FLOORS_PER_CELL):
            y0 = oy + f * fh
            img.rect(ox, y0 + fh - 7, ox + CELL_PX, y0 + fh, _shade(wall, 0.78))
            img.rect(ox, y0 + fh - 9, ox + CELL_PX, y0 + fh - 7, _shade(wall, 1.12))
            for b in range(BAYS_PER_CELL + 1):
                x = ox + b * cw
                img.rect(x - 2, y0, x + 2, y0 + fh, (110, 74, 54))
                img.rect(x - 1, y0, x, y0 + fh, (150, 104, 74))
            for b in range(BAYS_PER_CELL):
                x0 = ox + b * cw
                r = _cell_rng(cell, bay=b, ix=0, iy=f)
                wx, wy, ww, wh = x0 + 6, y0 + 12, cw - 12, fh - 36
                img.rect(wx - 2, wy - 2, wx + ww + 2, wy + wh + 2, (120, 82, 58))
                _window(img, wx, wy, ww, wh, cell, r, 0.5, em_img)
                if r > 0.45:
                    img.rect(wx - 5, wy, wx - 1, wy + wh, (92, 110, 92))
                    img.rect(wx + ww + 1, wy, wx + ww + 5, wy + wh, (92, 110, 92))
                img.rect(x0 + 4, wy + wh + 3, x0 + cw - 4, wy + wh + 5, (150, 120, 92))
                if r > 0.68:
                    img.rect(x0 + 9, wy + wh + 7, x0 + cw - 10, wy + wh + 16, (178, 178, 174))
        return
    elif cell == "qilou_arcade":
        # Ground floor: four arched arcade bays over a covered walkway with a
        # recessed, warmly lit shopfront and hanging red lanterns.
        cw_ground = cw
        img.rect(ox, oy, ox + CELL_PX, oy + CELL_PX, wall)
        img.rect(ox, oy, ox + CELL_PX, oy + 16, (132, 118, 100))
        img.rect(ox, oy + 16, ox + CELL_PX, oy + 22, (224, 212, 190))
        img.rect(ox, oy + CELL_PX - 12, ox + CELL_PX, oy + CELL_PX, (112, 110, 104))
        for b in range(BAYS_PER_CELL):
            x0 = ox + b * cw_ground
            img.rect(x0, oy + 22, x0 + 7, oy + CELL_PX, (220, 208, 186))
            img.rect(x0, oy + 22, x0 + 2, oy + CELL_PX, (160, 146, 124))
            img.rect(x0 + cw_ground - 7, oy + 22, x0 + cw_ground, oy + CELL_PX, (220, 208, 186))
            ax0, ax1 = x0 + 8, x0 + cw_ground - 8
            cx_arc = (ax0 + ax1) // 2
            radius = max(2, (ax1 - ax0) // 2)
            arch_top = oy + 44
            for yy in range(arch_top - radius, arch_top):
                dy = arch_top - yy
                half = int(math.sqrt(max(0, radius * radius - dy * dy)))
                img.rect(cx_arc - half, yy, cx_arc + half, yy + 1, (72, 62, 54))
            img.rect(ax0, arch_top, ax1, oy + CELL_PX - 12, (72, 62, 54))
            img.rect(ax0 + 4, arch_top + 20, ax1 - 4, oy + CELL_PX - 16, (126, 108, 84))
            img.rect(ax0 + 6, arch_top + 26, ax1 - 6, oy + CELL_PX - 30, (160, 138, 102))
            img.rect(cx_arc - 1, arch_top + 14, cx_arc + 1, oy + CELL_PX - 12, (48, 42, 38))
            lantern = _cell_rng("qilou_arcade", bay=b, ix=0, iy=0) > 0.35
            if lantern:
                img.rect(cx_arc - 3, oy + 24, cx_arc + 3, oy + 34, (182, 52, 40))
                img.rect(cx_arc - 1, oy + 22, cx_arc + 1, oy + 36, (226, 190, 96))
            if em_img is not None:
                em_img.rect(ax0 + 4, arch_top + 20, ax1 - 4, oy + CELL_PX - 16, (196, 154, 98))
                em_img.rect(ax0 + 6, arch_top + 30, ax1 - 6, oy + CELL_PX - 34, (255, 214, 140))
                if lantern:
                    em_img.rect(cx_arc - 3, oy + 24, cx_arc + 3, oy + 34, (230, 110, 70))
        return

    # generic punched-window facade with subtle floor-slab AO shadow bands
    for f in range(FLOORS_PER_CELL):
        y0 = oy + f * fh
        slab = _shade(wall, 0.8)
        img.rect(ox, y0, ox + CELL_PX, y0 + 3, _shade(wall, 0.86))
        img.rect(ox, y0 + 3, ox + CELL_PX, y0 + 5, _shade(wall, 0.93))
        img.rect(ox, y0 + fh - 5, ox + CELL_PX, y0 + fh, slab)
        img.rect(ox, y0 + fh - 7, ox + CELL_PX, y0 + fh - 5, _shade(wall, 1.1))
        if cell in ("oldtown", "stucco"):
            img.rect(ox, y0, ox + CELL_PX, y0 + 2, _shade(wall, 0.82))
        for b in range(BAYS_PER_CELL):
            x0 = ox + b * cw
            r = _cell_rng(cell, bay=b, ix=0, iy=f)
            r2 = _cell_rng(cell, bay=b, ix=1, iy=f)
            if cell == "public":
                # stone piers + tall narrow windows
                img.rect(x0, y0, x0 + 4, y0 + fh, _shade(wall, 1.12))
                img.rect(x0 + cw - 4, y0, x0 + cw, y0 + fh, _shade(wall, 0.86))
                _window(img, x0 + 7, y0 + 12, cw - 14, fh - 30, cell, r, 0.9, em_img)
            elif cell == "office_stone":
                img.rect(x0, y0 + fh - 18, x0 + cw, y0 + fh, _shade(wall, 0.94))
                _window(img, x0 + 3, y0 + 14, cw - 6, fh - 38, cell, r, 0.6, em_img)
                img.rect(x0, y0, x0 + 2, y0 + fh, _shade(wall, 0.88))
            elif cell in ("residential", "highrise"):
                # Two-tone Nanchang apartment articulation: projecting pier/wing tone on outer bay,
                # recessed balcony with solid half-wall, dark bronze frames, and AC louver strip.
                rail = (232, 228, 220) if cell == "highrise" else (210, 206, 198)
                pier = _shade(wall, 0.72) if cell == "highrise" else _shade(wall, 0.80)
                if b == 0 or b == BAYS_PER_CELL - 1:
                    img.rect(x0, y0, x0 + cw, y0 + fh, pier)
                    img.rect(x0 + cw - 2, y0, x0 + cw, y0 + fh, _shade(pier, 0.78))
                # balcony recess + solid half-wall + metal/glass balustrade
                img.rect(x0 + 1, y0 + 30, x0 + cw - 1, y0 + fh - 8, _shade(rail, 0.80))
                img.rect(x0 + 3, y0 + 33, x0 + cw - 3, y0 + fh - 11, _shade(wall, 0.62))
                if cell == "highrise":
                    # dark tinted glass railing panel
                    img.rect(x0 + 3, y0 + 34, x0 + cw - 3, y0 + 43, (68, 86, 100))
                    img.rect(x0 + 2, y0 + 32, x0 + cw - 2, y0 + 34, (58, 56, 54))
                else:
                    for bx in range(x0 + 3, x0 + cw - 2, 5):
                        img.rect(bx, y0 + 31, bx + 2, y0 + fh - 9, rail)
                _window(img, x0 + 4, y0 + 8, cw - 8, 24, cell, r, 0.4, em_img)
                if r2 > 0.64:   # AC condenser louver niche
                    img.rect(x0 + cw - 11, y0 + 44, x0 + cw - 4, y0 + 54, (152, 154, 152))
                    for ly in range(y0 + 46, y0 + 54, 2):
                        img.rect(x0 + cw - 10, ly, x0 + cw - 5, ly + 1, (96, 98, 98))
            elif cell == "brick":
                # Pale cement lintel over crisp red-brown brick windows
                img.rect(x0 + 4, y0 + 8, x0 + cw - 4, y0 + 12, (218, 212, 200))
                _window(img, x0 + 6, y0 + 12, cw - 12, fh - 32, cell, r, 0.5, em_img)
                if r2 > 0.72:
                    img.rect(x0 + 4, y0 + fh - 22, x0 + 12, y0 + fh - 14, (186, 190, 190))
            else:  # oldtown / stucco — ceramic tile seams, subtle sill weathering, security cages
                if cell == "oldtown":
                    for ty in range(y0 + 8, y0 + fh, 12):
                        img.rect(ox, ty, ox + CELL_PX, ty + 1, _shade(wall, 0.92))
                    # accent horizontal band on lower slab
                    img.rect(ox, y0 + fh - 9, ox + CELL_PX, y0 + fh - 5, _shade(wall, 0.70))
                _window(img, x0 + 7, y0 + 12, cw - 14, fh - 34, cell, r, 0.4, em_img)
                if cell == "oldtown" and r > 0.55:
                    # subtle rainwater weathering streak beneath sill
                    img.rect(x0 + 8, y0 + fh - 20, x0 + cw - 8, y0 + fh - 12, _shade(wall, 0.86))
                if r2 > 0.58:   # AC condenser under window (authentic old Nanchang street)
                    img.rect(x0 + 4, y0 + fh - 22, x0 + 13, y0 + fh - 12, (202, 204, 202))
                    img.rect(x0 + 4, y0 + fh - 22, x0 + 13, y0 + fh - 20, (144, 146, 146))
                if _cell_rng(cell, bay=b, ix=2, iy=f) > 0.72:  # welded balcony security cage
                    cage_glass = (94, 126, 134) if r > 0.45 else (112, 118, 124)
                    img.rect(x0 + 2, y0 + 36, x0 + cw - 2, y0 + fh - 8, cage_glass)
                    for bx in range(x0 + 4, x0 + cw - 3, 4):
                        img.rect(bx, y0 + 36, bx + 1, y0 + fh - 8, (186, 192, 196))


def _draw_shopfront_cell(img: _Img, ox: int, oy: int, em_img: _Img | None = None) -> None:
    wall = WALL_BASE["oldtown"]
    cw = CELL_PX // BAYS_PER_CELL
    img.rect(ox, oy, ox + CELL_PX, oy + CELL_PX, _shade(wall, 0.9))
    # upper band = sign boards; lower = glass shopfront, door, awning
    img.rect(ox, oy, ox + CELL_PX, oy + 34, _shade(wall, 0.72))
    signs = [(176, 60, 48), (28, 114, 100), (214, 168, 72), (48, 88, 138), (198, 78, 54)]
    awnings = [(176, 60, 48), (226, 220, 206), (28, 114, 100), (214, 168, 72)]
    for b in range(BAYS_PER_CELL):
        x0 = ox + b * cw
        r = _cell_rng("shop", bay=b, ix=0, iy=0)
        sign = signs[int(r * len(signs)) % len(signs)]
        img.rect(x0 + 2, oy + 6, x0 + cw - 2, oy + 28, sign)
        # sign "text" pixels
        for k in range(1, 5):
            tx = x0 + 5 + k * 5
            if tx < x0 + cw - 4:
                img.rect(tx, oy + 12, tx + 3, oy + 16, (242, 236, 224))
                img.rect(tx + 1, oy + 18, tx + 2, oy + 23, (242, 236, 224))
        # shopfront glass + interior warm light
        img.rect(x0 + 2, oy + 38, x0 + cw - 2, oy + CELL_PX - 6, (72, 94, 108))
        img.rect(x0 + 4, oy + 62, x0 + cw - 8, oy + CELL_PX - 10, (150, 132, 100))
        img.rect(x0 + 4, oy + 40, x0 + cw - 6, oy + 58, (122, 152, 170))
        img.rect(x0 + cw // 2 - 1, oy + 38, x0 + cw // 2 + 1, oy + CELL_PX - 6, (54, 60, 66))
        # door
        img.rect(x0 + cw - 11, oy + 48, x0 + cw - 3, oy + CELL_PX - 4, (52, 48, 44))
        img.rect(x0 + cw - 9, oy + 52, x0 + cw - 5, oy + 78, (120, 142, 156))
        if em_img is not None:
            em_img.rect(x0 + 4, oy + 10, x0 + cw - 4, oy + 26, _shade(sign, 0.9))
            em_img.rect(x0 + 4, oy + 46, x0 + cw - 12, oy + CELL_PX - 12, (255, 200, 118))
            em_img.rect(x0 + cw - 9, oy + 52, x0 + cw - 5, oy + 78, (214, 168, 96))
        # striped awning
        awn = awnings[int(_cell_rng("shop", bay=b, ix=1, iy=0) * len(awnings)) % len(awnings)]
        for sx in range(x0 + 1, x0 + cw - 1, 4):
            img.rect(sx, oy + 34, sx + 2, oy + 42, awn)
            img.rect(sx + 2, oy + 34, min(sx + 4, x0 + cw - 1), oy + 42, (238, 232, 220))
        img.rect(x0, oy + 42, x0 + cw, oy + 44, (54, 50, 46))
    img.rect(ox, oy + CELL_PX - 6, ox + CELL_PX, oy + CELL_PX, (96, 90, 82))


def facade_atlases_png(styles: list[str]) -> tuple[bytes, bytes, dict[str, int], int, int]:
    """Render paired base-colour and night-emissive facade atlases for one tile."""
    cells = [s for s in STYLE_CELL_ORDER if s in set(styles)]
    if not cells:
        cells = ["oldtown"]
    rows_n = (len(cells) + ATLAS_COLS - 1) // ATLAS_COLS
    img = _Img(ATLAS_COLS * CELL_PX, rows_n * CELL_PX, WALL_BASE["oldtown"])
    em_img = _Img(ATLAS_COLS * CELL_PX, rows_n * CELL_PX, (0, 0, 0))
    mapping: dict[str, int] = {}
    for idx, style in enumerate(cells):
        mapping[style] = idx
        ox = (idx % ATLAS_COLS) * CELL_PX
        oy = (idx // ATLAS_COLS) * CELL_PX
        if style == "shopfront":
            _draw_shopfront_cell(img, ox, oy, em_img)
        else:
            _draw_standard_cell(img, ox, oy, style, em_img)
    return img.png(), em_img.png(), mapping, ATLAS_COLS, rows_n


def facade_atlas_png(styles: list[str]) -> tuple[bytes, dict[str, int], int, int]:
    """Render only the facade cells used by one tile -> (png, style->cell, cols, rows)."""
    png, _em_png, mapping, cols, rows_n = facade_atlases_png(styles)
    return png, mapping, cols, rows_n


# ---------- mesh accumulation ----------

def triangulate(ring: list[tuple[float, float]]) -> list[tuple[tuple[float, float], tuple[float, float], tuple[float, float]]]:
    """Ear-clip a simple polygon with signed area < 0 into upward-facing triangles."""
    pts = list(ring)
    n = len(pts)
    if n < 3:
        return []
    out = []
    indices = list(range(n))
    guard = 0
    while len(indices) > 3 and guard < n * n + 16:
        guard += 1
        m = len(indices)
        ear_found = False
        for k in range(m):
            ia, ib, ic = indices[k - 1], indices[k], indices[(k + 1) % m]
            a, b, c = pts[ia], pts[ib], pts[ic]
            cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
            if cross >= -1e-9:
                continue
            # no other vertex inside triangle abc
            inside = False
            for j in indices:
                if j in (ia, ib, ic):
                    continue
                p = pts[j]
                d1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
                d2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0])
                d3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0])
                if d1 <= 1e-9 and d2 <= 1e-9 and d3 <= 1e-9:
                    inside = True
                    break
            if inside:
                continue
            out.append((a, b, c))
            indices.pop(k)
            ear_found = True
            break
        if not ear_found:
            # degenerate polygon: fall back to centroid fan
            cx = sum(p[0] for p in pts) / n
            cz = sum(p[1] for p in pts) / n
            out = []
            for i in range(n):
                a, b = pts[i], pts[(i + 1) % n]
                out.append((a, b, (cx, cz)))
            return out
    if len(indices) == 3:
        out.append(tuple(pts[i] for i in indices))
    return out


class _Mesh:
    def __init__(self) -> None:
        self.w_pos: list[float] = []
        self.w_nor: list[float] = []
        self.w_uv: list[float] = []
        self.w_col: list[float] = []
        self.w_idx: list[int] = []
        self.s_pos: list[float] = []
        self.s_nor: list[float] = []
        self.s_col: list[float] = []
        self.s_idx: list[int] = []

    # --- solid primitive helpers ---
    def tri(self, p0, p1, p2, color: tuple[float, float, float], hint=None) -> None:
        ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz)
        if ln < 1e-12:
            return
        if hint is not None and nx * hint[0] + ny * hint[1] + nz * hint[2] < 0:
            p1, p2 = p2, p1
            nx, ny, nz = -nx, -ny, -nz
        nx, ny, nz = nx / ln, ny / ln, nz / ln
        base = len(self.s_pos) // 3
        for p in (p0, p1, p2):
            self.s_pos.extend(p)
            self.s_nor.extend((nx, ny, nz))
            self.s_col.extend((color[0], color[1], color[2], 1.0))
        self.s_idx.extend((base, base + 1, base + 2))

    def quad(self, p0, p1, p2, p3, color, hint=None) -> None:
        self.tri(p0, p1, p2, color, hint)
        self.tri(p0, p2, p3, color, hint)

    def box(self, cx: float, y0: float, cz: float, sx: float, sy: float, sz: float,
            yaw: float, color, top_color=None) -> None:
        c, s = math.cos(yaw), math.sin(yaw)
        hx, hz = sx / 2.0, sz / 2.0

        def w(lx, ly, lz):
            return (cx + lx * c + lz * s, ly, cz - lx * s + lz * c)

        y1 = y0 + sy
        top = top_color or _shade_lin(color, 1.08)
        # Rotate outward normal hints with the box so winding stays outward at any yaw.
        self.quad(w(-hx, y0, hz), w(hx, y0, hz), w(hx, y1, hz), w(-hx, y1, hz), color, (s, 0, c))
        self.quad(w(hx, y0, -hz), w(-hx, y0, -hz), w(-hx, y1, -hz), w(hx, y1, -hz), color, (-s, 0, -c))
        self.quad(w(hx, y0, hz), w(hx, y0, -hz), w(hx, y1, -hz), w(hx, y1, hz), color, (c, 0, -s))
        self.quad(w(-hx, y0, -hz), w(-hx, y0, hz), w(-hx, y1, hz), w(-hx, y1, -hz), color, (-c, 0, s))
        self.quad(w(-hx, y1, -hz), w(-hx, y1, hz), w(hx, y1, hz), w(hx, y1, -hz), top, (0, 1, 0))

    def prism(self, cx: float, y0: float, cz: float, radius: float, height: float,
              sides: int, color, yaw: float = 0.0) -> None:
        top_y = y0 + height
        pts = [(cx + math.cos(yaw + i * 2 * math.pi / sides) * radius, cz + math.sin(yaw + i * 2 * math.pi / sides) * radius) for i in range(sides)]
        top_c = _shade_lin(color, 1.1)
        for i in range(sides):
            a, b = pts[i], pts[(i + 1) % sides]
            mx, mz = (a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cz
            self.quad((a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], top_y, b[1]), (a[0], top_y, a[1]), color, (mx, 0, mz))
            self.tri((cx, top_y, cz), (a[0], top_y, a[1]), (b[0], top_y, b[1]), top_c, (0, 1, 0))

    # --- facade primitive helper ---
    def facade_quad(self, xa, za, xb, zb, ya, yb, nx, nz, u0, u1, v_bot, v_top, tint) -> None:
        """Wall quad from (xa,za)->(xb,zb); u0/u1 left->right, v_bot/v_top image V."""
        base = len(self.w_pos) // 3
        for (x, z, y, u, v) in ((xa, za, ya, u0, v_bot), (xb, zb, ya, u1, v_bot),
                                (xb, zb, yb, u1, v_top), (xa, za, yb, u0, v_top)):
            self.w_pos.extend((x, y, z))
            self.w_nor.extend((nx, 0.0, nz))
            self.w_uv.extend((u, v))
            self.w_col.extend((tint[0], tint[1], tint[2], 1.0))
        self.w_idx.extend((base, base + 1, base + 2, base, base + 2, base + 3))


def _shade_lin(c: tuple[float, float, float], f: float) -> tuple[float, float, float]:
    return (min(1.0, c[0] * f), min(1.0, c[1] * f), min(1.0, c[2] * f))


def _cell_uv(atlas_cols: int, atlas_rows: int, cell: int, u0: float, v0: float, u1: float, v1: float):
    """Map local cell UV (u right, v up from 0 bottom) to atlas UV with texel inset."""
    cu = cell % atlas_cols
    cv = cell // atlas_cols
    pad_u = 1.5 / (atlas_cols * CELL_PX)
    pad_v = 1.5 / (atlas_rows * CELL_PX)
    au0 = cu / atlas_cols + pad_u
    au1 = (cu + 1) / atlas_cols - pad_u
    av_top = cv / atlas_rows + pad_v
    av_bot = (cv + 1) / atlas_rows - pad_v
    return (au0 + (au1 - au0) * u0, av_bot - (av_bot - av_top) * v0,
            au0 + (au1 - au0) * u1, av_bot - (av_bot - av_top) * v1)


def _tint_linear(b: dict, style: str) -> tuple[float, float, float]:
    r = _hash2(b["x"], b["z"])
    m = 0.84 + 0.24 * r
    if style in ("glass", "office_stone", "public", "industrial"):
        cool = 0.94 + 0.12 * r
        tint = (m * 0.94, m * 0.98, m * cool)
    else:
        tint = (m, m * (0.96 + 0.06 * r), m * (0.92 + 0.10 * r))
    pt = PALETTE_TINT.get(b.get("pal", "default"), (1.0, 1.0, 1.0))
    return (min(1.0, tint[0] * pt[0]), min(1.0, tint[1] * pt[1]), min(1.0, tint[2] * pt[2]))


def _roof_tile_color(b: dict, style: str, seed: float) -> tuple[int, int, int]:
    if style == "heritage":
        return (52, 114, 92)
    if style == "qilou":
        return (76, 82, 86)
    choices = PALETTE_ROOF.get(b.get("pal", "default"))
    if choices:
        return choices[int(seed * len(choices)) % len(choices)]
    return ROOF_TILE_COLORS[int(seed * 4) % 4]


def _ring_of(b: dict) -> list[tuple[float, float]]:
    foot = b.get("foot")
    if foot and len(foot) >= 3:
        ring = [(float(p[0]), float(p[1])) for p in foot]
        if wm.signed_area(ring) > 0:
            ring.reverse()
        return ring
    return wm.obb_ring(b["x"], b["z"], b["w"], b["d"], b.get("yaw", 0.0))


def _scale_ring(ring: list[tuple[float, float]], cx: float, cz: float, s: float) -> list[tuple[float, float]]:
    return [(cx + (x - cx) * s, cz + (z - cz) * s) for x, z in ring]


def _emit_walls(mesh: _Mesh, ring, y0: float, y1: float, style: str, ground_shop: bool,
                atlas_cols: int, atlas_rows: int, cell_of: dict[str, int],
                tint, b: dict, ground_band: bool = True) -> None:
    if y1 - y0 < 0.05:
        return
    fh = STYLE_FLOOR_H.get(style, 3.2)
    regions: list[tuple[float, float, int, float]] = []
    if ground_band and ground_shop and y0 <= 0.01 and y1 > GROUND_H + 1.2:
        ground_cell = cell_of.get("qilou_arcade", cell_of.get("shopfront")) if style == "qilou" else cell_of["shopfront"]
        regions.append((0.0, GROUND_H, ground_cell, GROUND_H))
        regions.append((GROUND_H, y1, cell_of[style], 2.0 * fh))
    else:
        regions.append((y0, y1, cell_of[style], 2.0 * fh))
    n = len(ring)
    for i in range(n):
        ax, az = ring[i]
        bx, bz = ring[(i + 1) % n]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 0.25:
            continue
        nx, nz = -dz / length, dx / length
        nchunks = max(1, int(math.ceil(length / CHUNK_W - 0.12)))
        for (ry0, ry1, cell, cell_h) in regions:
            rows = max(1, int(round((ry1 - ry0) / cell_h)))
            row_h = (ry1 - ry0) / rows
            v_frac = min(1.0, row_h / cell_h)
            cu = cell % atlas_cols
            cv = cell // atlas_cols
            pad_u = 1.5 / (atlas_cols * CELL_PX)
            pad_v = 1.5 / (atlas_rows * CELL_PX)
            u_left = cu / atlas_cols + pad_u
            u_right = (cu + 1) / atlas_cols - pad_u
            v_top = cv / atlas_rows + pad_v
            v_bottom = (cv + 1) / atlas_rows - pad_v
            v_top_cropped = v_bottom - (v_bottom - v_top) * v_frac
            for r_i in range(rows):
                ya = ry0 + r_i * row_h
                yb = ya + row_h
                for c_i in range(nchunks):
                    t0, t1 = c_i / nchunks, (c_i + 1) / nchunks
                    pxa, pza = ax + dx * t0, az + dz * t0
                    pxb, pzb = ax + dx * t1, az + dz * t1
                    mesh.facade_quad(pxa, pza, pxb, pzb, ya, yb, nx, nz,
                                     u_left, u_right, v_bottom, v_top_cropped, tint)


def _emit_cap(mesh: _Mesh, ring, y: float, color, up: bool = True) -> None:
    hint = (0, 1, 0) if up else (0, -1, 0)
    for a, b, c in triangulate(ring):
        mesh.tri((a[0], y, a[1]), (b[0], y, b[1]), (c[0], y, c[1]), color, hint)


def _emit_parapet(mesh: _Mesh, ring, deck_y: float, top_y: float, color, thickness: float = 0.32) -> None:
    n = len(ring)
    for i in range(n):
        ax, az = ring[i]
        bx, bz = ring[(i + 1) % n]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 0.25:
            continue
        nx, nz = -dz / length, dx / length
        ox0, oz0 = ax + nx * 0.08, az + nz * 0.08
        ox1, oz1 = bx + nx * 0.08, bz + nz * 0.08
        ix0, iz0 = ax - nx * thickness, az - nz * thickness
        ix1, iz1 = bx - nx * thickness, bz - nz * thickness
        # outer face
        mesh.quad((ox0, deck_y, oz0), (ox1, deck_y, oz1), (ox1, top_y, oz1), (ox0, top_y, oz0), color, (nx, 0, nz))
        # top strip
        mesh.quad((ox0, top_y, oz0), (ox1, top_y, oz1), (ix1, top_y, iz1), (ix0, top_y, iz0), _shade_lin(color, 1.12), (0, 1, 0))


def _emit_cornice(mesh: _Mesh, ring, y0: float, y1: float, color, overhang: float = 0.5) -> None:
    n = len(ring)
    for i in range(n):
        ax, az = ring[i]
        bx, bz = ring[(i + 1) % n]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 0.25:
            continue
        nx, nz = -dz / length, dx / length
        # extend corners slightly along edge for continuous band
        ex, ez = dx / length * 0.25, dz / length * 0.25
        a0 = (ax - ex + nx * overhang, az - ez + nz * overhang)
        b0 = (bx + ex + nx * overhang, bz + ez + nz * overhang)
        a_in = (ax - ex, az - ez)
        b_in = (bx + ex, bz + ez)
        mesh.quad((a0[0], y0, a0[1]), (b0[0], y0, b0[1]), (b0[0], y1, b0[1]), (a0[0], y1, a0[1]), color, (nx, 0, nz))
        mesh.quad((a0[0], y1, a0[1]), (b0[0], y1, b0[1]), (b_in[0], y1, b_in[1]), (a_in[0], y1, a_in[1]), _shade_lin(color, 1.1), (0, 1, 0))
        mesh.quad((a0[0], y0, a0[1]), (b0[0], y0, b0[1]), (b_in[0], y0, b_in[1]), (a_in[0], y0, a_in[1]), _shade_lin(color, 0.7), (0, -1, 0))


def _obb_transform(b: dict):
    cx, cz, yaw = b["x"], b["z"], b.get("yaw", 0.0)
    c, s = math.cos(yaw), math.sin(yaw)

    def w(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + lx * c + lz * s, ly, cz - lx * s + lz * c)

    return w


def _emit_gable_roof(mesh: _Mesh, b: dict, eave_y: float, ridge_y: float, roof_color, gable_color) -> None:
    w = _obb_transform(b)
    bw, bd = b["w"], b["d"]
    yaw = b.get("yaw", 0.0)
    cy, sy = math.cos(yaw), math.sin(yaw)

    def nrot(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (lx * cy + lz * sy, ly, -lx * sy + lz * cy)

    along_x = bw >= bd
    half_along = (bw if along_x else bd) / 2.0 + 0.45
    half_cross = (bd if along_x else bw) / 2.0 + 0.45
    if roof_color is None:
        roof_color = (0, 0, 0)

    def p(a: float, y: float, c: float) -> tuple[float, float, float]:
        return w(a, y, c) if along_x else w(c, y, a)

    A = p(-half_along, eave_y, -half_cross)
    B = p(-half_along, eave_y, half_cross)
    C = p(half_along, eave_y, half_cross)
    D = p(half_along, eave_y, -half_cross)
    R0 = p(-half_along, ridge_y, 0.0)
    R1 = p(half_along, ridge_y, 0.0)
    n_cross = nrot(0, 0.9, -1) if along_x else nrot(-1, 0.9, 0)
    n_cross2 = nrot(0, 0.9, 1) if along_x else nrot(1, 0.9, 0)
    mesh.quad(A, D, R1, R0, roof_color, n_cross)
    mesh.quad(C, B, R0, R1, roof_color, n_cross2)
    end0 = nrot(-1, 0, 0) if along_x else nrot(0, 0, -1)
    end1 = nrot(1, 0, 0) if along_x else nrot(0, 0, 1)
    mesh.tri(A, B, R0, gable_color, end0)
    mesh.tri(D, C, R1, gable_color, end1)
    # Ridge cap runs parallel to the ridge (along bw when along_x, else along bd).
    mesh.box((R0[0] + R1[0]) / 2, ridge_y - 0.12, (R0[2] + R1[2]) / 2,
             (bw + 0.9) if along_x else 0.35, 0.22, 0.35 if along_x else (bd + 0.9),
             yaw, _shade_lin(roof_color, 0.72))


def _emit_hip_roof(mesh: _Mesh, ring, b: dict, eave_y: float, ridge_y: float, roof_color) -> None:
    cx, cz = wm.centroid(ring)
    if wm.point_in_polygon(cx, cz, ring) and not (len(ring) <= 4 and abs(wm.signed_area(ring)) / (b["w"] * b["d"]) >= 0.86):
        # fan roof over arbitrary footprint, small overhang
        n = len(ring)
        for i in range(n):
            ax, az = ring[i]
            bx, bz = ring[(i + 1) % n]
            dx, dz = bx - ax, bz - az
            ln = math.hypot(dx, dz)
            if ln < 0.25:
                continue
            # outward for area<0 ring is (-dz, dx)
            nx, nz = -dz / ln, dx / ln
            pa = (ax + nx * 0.35, eave_y, az + nz * 0.35)
            pb = (bx + nx * 0.35, eave_y, bz + nz * 0.35)
            apex = (cx, ridge_y, cz)
            midx, midz = (ax + bx) / 2 - cx, (az + bz) / 2 - cz
            mesh.tri(pa, pb, apex, roof_color, (midx, 0.8, midz))
        return
    w = _obb_transform(b)
    bw, bd = b["w"], b["d"]
    along_x = bw >= bd
    L = bw if along_x else bd
    C = bd if along_x else bw
    ha = L / 2.0 + 0.45
    hc = C / 2.0 + 0.45
    r = max(0.0, (L - C) / 2.0)

    def p(a: float, y: float, c: float) -> tuple[float, float, float]:
        return w(a, y, c) if along_x else w(c, y, a)

    A = p(-ha, eave_y, -hc)
    B = p(-ha, eave_y, hc)
    Cc = p(ha, eave_y, hc)
    D = p(ha, eave_y, -hc)
    R0 = p(-r, ridge_y, 0.0)
    R1 = p(r, ridge_y, 0.0)
    if r < 0.05:
        apex = p(0, ridge_y, 0.0)
        R0 = R1 = apex
    # long slopes
    n1 = (0, 0.9, -1) if along_x else (-1, 0.9, 0)
    n2 = (0, 0.9, 1) if along_x else (1, 0.9, 0)
    if r < 0.05:
        mesh.tri(A, D, R0, roof_color, n1)
        mesh.tri(Cc, B, R0, roof_color, n2)
    else:
        mesh.quad(A, D, R1, R0, roof_color, n1)
        mesh.quad(Cc, B, R0, R1, roof_color, n2)
    # hip ends
    e0 = (-1, 0.6, 0) if along_x else (0, 0.6, -1)
    e1 = (1, 0.6, 0) if along_x else (0, 0.6, 1)
    mesh.tri(A, B, R0, roof_color, e0)
    mesh.tri(D, Cc, R1, roof_color, e1)
    if r >= 0.05:
        # ridge cap beam for crisp silhouette
        mesh.box((R0[0] + R1[0]) / 2, ridge_y - 0.20, (R0[2] + R1[2]) / 2,
                 (2 * r + 0.45) if along_x else 0.34, 0.20, 0.34 if along_x else (2 * r + 0.45),
                 b.get("yaw", 0.0), _shade_lin(roof_color, 0.72))


def _emit_sawtooth_roof(mesh: _Mesh, b: dict, eave_y: float, ridge_y: float, roof_color) -> None:
    w = _obb_transform(b)
    bw, bd = b["w"], b["d"]
    along_x = bw >= bd
    L = bw if along_x else bd
    C = bd if along_x else bw
    hl, hc = L / 2.0, C / 2.0
    teeth = max(2, int(round(L / 7.0)))

    def p(a: float, y: float, c: float) -> tuple[float, float, float]:
        return w(a, y, c) if along_x else w(c, y, a)

    for i in range(teeth):
        a0 = -hl + i * L / teeth
        a1 = a0 + L / teeth
        p00, p01 = p(a0, eave_y, -hc), p(a0, eave_y, hc)
        p10, p11 = p(a1, ridge_y, -hc), p(a1, ridge_y, hc)
        # sloped roof face rising from a0 to a1
        hint = (-0.5, 1, 0) if along_x else (0, 1, -0.5)
        mesh.quad(p00, p01, p11, p10, roof_color, hint)
        # vertical north-light face at a1
        p1b0, p1b1 = p(a1, eave_y, -hc), p(a1, eave_y, hc)
        vhint = (1, 0, 0) if along_x else (0, 0, 1)
        mesh.quad(p1b0, p1b1, p11, p10, _shade_lin(roof_color, 0.72), vhint)
    # end triangles
    for i, a in enumerate((-hl, hl)):
        e0, e1 = p(a, eave_y, -hc), p(a, eave_y, hc)
        e_ridge = p(a, ridge_y, 0.0)
        mesh.tri(e0, e1, e_ridge, _shade_lin(roof_color, 0.85), (-1, 0, 0) if i == 0 else (1, 0, 0))


def _inward_point(ring, cx: float, cz: float, fx: float, fz: float) -> tuple[float, float] | None:
    """Pick a deterministic point inside the footprint along OBB-local offsets."""
    x, z = cx + fx, cz + fz
    if wm.point_in_polygon(x, z, ring):
        return x, z
    if wm.point_in_polygon(cx, cz, ring):
        return cx, cz
    gx, gz = wm.centroid(ring)
    return gx, gz


def _emit_entrance_canopy(mesh: _Mesh, ring, h: float, ground_shop: bool, seed: float) -> None:
    # Only ground-floor shopfronts get protruding awnings; avoid floating canopies across residential windows.
    if not ground_shop or h < 4.5:
        return
    best_i, best_len = -1, 0.0
    for i in range(len(ring)):
        ax, az = ring[i]
        bx, bz = ring[(i + 1) % len(ring)]
        ln = math.hypot(bx - ax, bz - az)
        if ln > best_len:
            best_len, best_i = ln, i
    if best_i >= 0:
        ax, az = ring[best_i]
        bx, bz = ring[(best_i + 1) % len(ring)]
        dx, dz = bx - ax, bz - az
        ln = math.hypot(dx, dz)
        # Ensure normal points outward regardless of ring winding.
        out_sign = 1.0 if wm.signed_area(ring) < 0 else -1.0
        nx, nz = (-dz / ln) * out_sign, (dx / ln) * out_sign
        mx, mz = (ax + bx) / 2 + nx * 1.1, (az + bz) / 2 + nz * 1.1
        accent = (176, 60, 48) if seed > 0.66 else (32, 116, 102) if seed > 0.33 else (54, 88, 126)
        mesh.box(mx, GROUND_H, mz, min(ln * 0.4, 9.0), 0.28, 2.2, math.atan2(-dz, dx), lin(accent))


def emit_building(mesh: _Mesh, b: dict, atlas_cols: int, atlas_rows: int,
                  cell_of: dict[str, int]) -> None:
    ring = _ring_of(b)
    h = float(b["h"])
    style = b.get("style", "oldtown")
    roof = b.get("roof", "parapet")
    ground_shop = bool(b.get("ground", False))
    tint = _tint_linear(b, style)
    wall_srgb = WALL_BASE.get(style, WALL_BASE["oldtown"])
    wall_color = lin(tuple(c * (0.90 + 0.12 * _hash2(b["x"], b["z"])) for c in wall_srgb))
    pal = b.get("pal", "default")
    trim_srgb = PALETTE_TRIM.get(pal, (196, 188, 172) if style not in ("glass", "industrial") else (150, 158, 164))
    trim_color = lin(trim_srgb)
    seed = _hash2(b["x"] + 7.3, b["z"] - 3.1)
    cx, cz = b["x"], b["z"]
    area = wm.polygon_area(ring)
    yaw = b.get("yaw", 0.0)
    c, s = math.cos(yaw), math.sin(yaw)

    def lw(lx: float, lz: float, ox: float = 0.0, oz: float = 0.0) -> tuple[float, float]:
        return (ox + lx * c + lz * s, oz - lx * s + lz * c)

    spire = bool(b.get("spire", False))
    is_tower = bool(b.get("tower", False)) and h >= 40.0

    if is_tower:
        spire_h = max(3.0, min(14.0, h * 0.05)) if spire else 0.0
        if style == "glass" and area >= 700.0 and h >= 60.0:
            podium_h = min(12.0, h * 0.14)
            _emit_walls(mesh, ring, 0.0, podium_h, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
            podium_roof = lin((128, 128, 126))
            _emit_cap(mesh, ring, podium_h, podium_roof)
            _emit_parapet(mesh, ring, podium_h, podium_h + 0.8, trim_color, 0.35)
            shaft = _scale_ring(ring, cx, cz, 0.80)
            shaft_y0 = podium_h
            crown_y0 = h * 0.86
            _emit_walls(mesh, shaft, shaft_y0, crown_y0, style, False, atlas_cols, atlas_rows, cell_of, tint, b, False)
            _emit_cap(mesh, shaft, crown_y0, lin((96, 100, 106)))
            crown = _scale_ring(ring, cx, cz, 0.58)
        else:
            crown_y0 = h * 0.86
            _emit_walls(mesh, ring, 0.0, crown_y0, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
            _emit_cap(mesh, ring, crown_y0, lin((104, 104, 106)))
            crown = _scale_ring(ring, cx, cz, 0.72)
        crown_top = h - spire_h
        _emit_walls(mesh, crown, crown_y0, crown_top, style, False, atlas_cols, atlas_rows, cell_of, tint, b, False)
        _emit_cap(mesh, crown, crown_top, lin((88, 92, 98)))
        # crown rim band: Honggutan residential towers get crisp open cornice trim; glass/office get metallic parapet.
        if style == "highrise":
            _emit_cornice(mesh, crown, crown_top - 0.55, crown_top, trim_color, 0.5)
            _emit_parapet(mesh, crown, crown_top, crown_top + 0.75, trim_color, 0.34)
        else:
            _emit_parapet(mesh, crown, crown_top, crown_top + 0.55, lin((168, 176, 182)), 0.3)
        if spire_h > 0:
            mesh.box(cx, crown_top, cz, 1.1, spire_h * 0.72, 1.1, yaw, lin((188, 196, 202)))
            mesh.box(cx, crown_top + spire_h * 0.72, cz, 0.45, spire_h * 0.28, 0.45, yaw, lin((168, 176, 182)))
            mesh.box(cx, h - 0.9, cz, 0.8, 0.9, 0.8, yaw, lin((196, 64, 48)))
        # mechanical units & cooling towers on crown
        mx, mz = lw(0.0, 0.0, cx, cz)
        mesh.box(mx, crown_top, mz, min(8.0, b["w"] * 0.3), 2.2, min(6.0, b["d"] * 0.3), yaw, lin((176, 180, 184)))
        if style in ("glass", "office_stone") and area >= 400.0:
            for side in (-1.0, 1.0):
                tx, tz = lw(side * min(4.2, b["w"] * 0.16), min(3.2, b["d"] * 0.14), cx, cz)
                mesh.prism(tx, crown_top, tz, 1.05, 1.9, 6, lin((148, 160, 170)), seed * 2.0)
        return

    if roof == "gable":
        cross = min(float(b["w"]), float(b["d"]))
        roof_h = max(1.4, min(3.4, 0.22 * h, cross * 0.36))
        eave_y = h - roof_h
        _emit_walls(mesh, ring, 0.0, eave_y, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
        if style != "qilou":
            _emit_cornice(mesh, ring, eave_y - 0.45, eave_y, lin((232, 228, 220)), 0.38)
        roof_col = lin(_roof_tile_color(b, style, seed))
        fill_ratio = abs(wm.signed_area(ring)) / max(0.1, float(b["w"]) * float(b["d"]))
        # Fall back to a polygon-following hip roof when the footprint is skewed or non-rectangular.
        if fill_ratio < 0.88 or len(ring) > 4:
            _emit_hip_roof(mesh, ring, b, eave_y, h, roof_col)
        else:
            _emit_gable_roof(mesh, b, eave_y, h, roof_col, wall_color)
        if style != "qilou":
            _emit_entrance_canopy(mesh, ring, eave_y, ground_shop, seed)
        return
    if roof == "hip":
        roof_h = max(1.6, min(5.0, 0.30 * h))
        eave_y = h - roof_h
        _emit_walls(mesh, ring, 0.0, eave_y, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
        if style != "qilou":
            _emit_cornice(mesh, ring, eave_y - 0.45, eave_y, lin((232, 228, 220)), 0.38)
        roof_col = lin(_roof_tile_color(b, style, seed))
        _emit_hip_roof(mesh, ring, b, eave_y, h, roof_col)
        if style != "qilou":
            _emit_entrance_canopy(mesh, ring, eave_y, ground_shop, seed)
        if style == "heritage":
            mx, mz = lw(0.0, 0.0, cx, cz)
            mesh.box(mx, h - 0.35, mz, max(1.2, b["w"] * 0.12), 0.55, max(1.2, b["d"] * 0.12), yaw, lin((214, 172, 74)))
        return
    if roof == "sawtooth":
        roof_h = max(1.4, min(4.0, 0.26 * h))
        eave_y = h - roof_h
        _emit_walls(mesh, ring, 0.0, eave_y, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
        _emit_sawtooth_roof(mesh, b, eave_y, h, lin((118, 126, 128)))
        _emit_entrance_canopy(mesh, ring, eave_y, ground_shop, seed)
        return

    # flat / parapet / cornice / mech
    ph = PARAPET_H
    deck_y = h - ph
    _emit_walls(mesh, ring, 0.0, deck_y, style, ground_shop, atlas_cols, atlas_rows, cell_of, tint, b, True)
    roof_srgb = PALETTE_DECK.get(pal, {
        "glass": (92, 102, 112), "office_stone": (128, 124, 116), "highrise": (120, 114, 106),
        "residential": (122, 118, 112), "oldtown": (120, 116, 110), "stucco": (128, 126, 122),
        "brick": (118, 108, 102), "public": (136, 130, 120), "heritage": (74, 80, 84),
        "industrial": (110, 116, 116),
    }.get(style, (124, 120, 114)))
    deck_col = lin(roof_srgb)
    _emit_cap(mesh, ring, deck_y, deck_col)
    trim = trim_color
    if style in ("public",):
        _emit_cornice(mesh, ring, deck_y - 0.9, deck_y, lin((224, 216, 200)), 0.55)
        _emit_parapet(mesh, ring, deck_y, h, trim, 0.34)
    elif roof == "cornice":
        _emit_cornice(mesh, ring, deck_y - 0.7, deck_y, lin((224, 216, 200)), 0.45)
        _emit_parapet(mesh, ring, deck_y, h, trim, 0.32)
    else:
        _emit_parapet(mesh, ring, deck_y, h, trim, 0.32)
    # entrance canopy on the longest edge
    _emit_entrance_canopy(mesh, ring, h, ground_shop, seed)

    # rooftop details
    if b.get("kind") == "construction" and area >= 80.0:
        # minimalist tower crane silhouette (mast + jib + counter-jib + cab)
        crane_h = max(10.0, min(22.0, h * 0.65))
        jib_l = max(14.0, min(28.0, max(b["w"], b["d"]) * 0.9))
        yellow = lin((218, 164, 42))
        mesh.box(cx, deck_y, cz, 1.1, crane_h, 1.1, yaw, yellow)
        mesh.box(cx, deck_y + crane_h - 1.4, cz, 2.0, 1.8, 2.0, yaw, lin((196, 144, 34)))
        jx, jz = lw(jib_l * 0.25, 0.0, cx, cz)
        mesh.box(jx, deck_y + crane_h, jz, jib_l, 0.75, 0.85, yaw, yellow)
        cbx, cbz = lw(-jib_l * 0.26, 0.0, cx, cz)
        mesh.box(cbx, deck_y + crane_h - 0.5, cbz, 2.6, 1.2, 1.5, yaw, lin((128, 132, 136)))
    elif area >= 90.0:
        r1 = (seed * 7.17 + 0.13) % 1.0
        r2 = (seed * 13.7 + 0.41) % 1.0
        local_x = (r1 - 0.5) * b["w"] * 0.45
        local_z = (r2 - 0.5) * b["d"] * 0.45
        pt = _inward_point(ring, cx, cz, *lw(local_x, local_z))
        if pt:
            px, pz = pt
            if style in ("residential", "highrise", "oldtown", "stucco", "brick"):
                # stair/elevator penthouse
                mesh.box(px, deck_y, pz, 4.6, 2.7, 3.2, yaw, _shade_lin(wall_color, 0.86), _shade_lin(wall_color, 0.96))
            if style in ("glass", "office_stone", "public", "heritage") or (is_tower is False and h > 26):
                mesh.box(px, deck_y, pz, 5.4, 2.4, 3.8, yaw, lin((174, 178, 180)), lin((198, 202, 204)))
        # rooftop garden planter strip on larger flat decks for aerial richness
        if area >= 350.0 and seed > 0.42 and style in ("residential", "highrise", "public", "office_stone"):
            gx, gz = lw(-local_x * 0.45, -local_z * 0.45, cx, cz)
            gp = _inward_point(ring, cx, cz, gx - cx, gz - cz)
            if gp:
                gw = min(9.0, b["w"] * 0.34)
                gd = min(5.5, b["d"] * 0.24)
                mesh.box(gp[0], deck_y, gp[1], gw + 0.6, 0.45, gd + 0.6, yaw, lin((178, 174, 166)))
                mesh.box(gp[0], deck_y + 0.45, gp[1], gw, 0.22, gd, yaw, lin((78, 118, 72)))
        # water tanks / solar heaters
        if style in ("residential", "highrise", "oldtown", "stucco", "brick") and area >= 140.0:
            tx, tz = lw(-local_z * 0.5, local_x * 0.4, cx, cz)
            tp = _inward_point(ring, cx, cz, tx - cx, tz - cz)
            if tp:
                tank_col = lin((58, 108, 164)) if seed < 0.62 else lin((188, 194, 198))
                mesh.prism(tp[0], deck_y, tp[1], 1.15, 2.1, 6, tank_col, seed * 3.0)
                if seed > 0.55:
                    tp2 = _inward_point(ring, cx, cz, (cx - tp[0]) * 0.9, (cz - tp[1]) * 0.9)
                    if tp2:
                        mesh.prism(tp2[0], deck_y, tp2[1], 0.95, 1.8, 6, tank_col, seed * 5.0)
            if seed > 0.45 and area >= 220.0:
                # solar water heater row (dark blue tilted-looking panels)
                sx, sz = lw(local_z * 0.6, -local_x * 0.6, cx, cz)
                sp = _inward_point(ring, cx, cz, sx - cx, sz - cz)
                if sp:
                    panel_col = lin((102, 132, 168))
                    for k in (-1, 0, 1):
                        ox, oz = lw(k * 1.7, 0.0, sp[0], sp[1])
                        pc = [(ox - 0.85 * c - 1.1 * s, oz + 0.85 * s - 1.1 * c),
                              (ox + 0.85 * c - 1.1 * s, oz - 0.85 * s - 1.1 * c),
                              (ox + 0.85 * c + 1.1 * s, oz - 0.85 * s + 1.1 * c),
                              (ox - 0.85 * c + 1.1 * s, oz + 0.85 * s + 1.1 * c)]
                        py = deck_y + 0.5
                        mesh.quad((pc[0][0], py, pc[0][1]), (pc[1][0], py, pc[1][1]),
                                  (pc[2][0], py, pc[2][1]), (pc[3][0], py, pc[3][1]), panel_col, (0, 1, 0))


# ---------- GLB assembly ----------

class _Bin:
    def __init__(self) -> None:
        self.data = bytearray()
        self.views: list[dict] = []

    def add(self, raw: bytes, target: int | None = None) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        offset = len(self.data)
        self.data += raw
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            view["target"] = target
        self.views.append(view)
        return len(self.views) - 1


def build_tile_glb(tile_id: str, buildings: list[dict]) -> tuple[bytes | None, dict]:
    """Build one tile GLB + stats. Returns (None, stats) when the tile is empty."""
    stats = {"buildings": len(buildings), "triangles": 0, "vertices": 0, "styles": {}, "roofs": {}}
    if not buildings:
        return None, stats
    styles_needed = set()
    for b in buildings:
        style = b.get("style", "oldtown")
        styles_needed.add(style)
        if b.get("ground") or style == "qilou":
            styles_needed.add("shopfront")
        if style == "qilou":
            styles_needed.add("qilou_arcade")
    png, em_png, cell_of, atlas_cols, atlas_rows = facade_atlases_png(sorted(styles_needed))
    stats["texture_bytes"] = len(png) + len(em_png)
    mesh = _Mesh()
    for b in buildings:
        emit_building(mesh, b, atlas_cols, atlas_rows, cell_of)
        stats["styles"][b.get("style", "oldtown")] = stats["styles"].get(b.get("style", "oldtown"), 0) + 1
        stats["roofs"][b.get("roof", "parapet")] = stats["roofs"].get(b.get("roof", "parapet"), 0) + 1

    blob = _Bin()
    accessors: list[dict] = []

    def add_vec(values: list[float], comps: int, typ: str, with_bounds: bool = False) -> int:
        raw = struct.pack(f"<{len(values)}f", *values)
        view = blob.add(raw, 34962)
        acc: dict = {"bufferView": view, "componentType": 5126, "count": len(values) // comps, "type": typ}
        if with_bounds:
            xs, ys, zs = values[0::3], values[1::3], values[2::3]
            acc["min"] = [min(xs), min(ys), min(zs)]
            acc["max"] = [max(xs), max(ys), max(zs)]
        accessors.append(acc)
        return len(accessors) - 1

    def add_nor(values: list[float]) -> int:
        # glTF normalized byte normals: 4 bytes/vertex instead of 12.
        ints = [max(-127, min(127, int(round(v * 127.0)))) for v in values]
        view = blob.add(struct.pack(f"<{len(ints)}b", *ints), 34962)
        accessors.append({"bufferView": view, "componentType": 5120, "normalized": True,
                          "count": len(ints) // 3, "type": "VEC3"})
        return len(accessors) - 1

    def add_col(values: list[float]) -> int:
        ints = [max(0, min(255, int(round(v * 255.0)))) for v in values]
        view = blob.add(struct.pack(f"<{len(ints)}B", *ints), 34962)
        accessors.append({"bufferView": view, "componentType": 5121, "normalized": True,
                          "count": len(ints) // 4, "type": "VEC4"})
        return len(accessors) - 1

    def add_idx(values: list[int]) -> int:
        if max(values) < 65535:
            raw = struct.pack(f"<{len(values)}H", *values)
            comp = 5123
        else:
            raw = struct.pack(f"<{len(values)}I", *values)
            comp = 5125
        view = blob.add(raw, 34963)
        accessors.append({"bufferView": view, "componentType": comp, "count": len(values), "type": "SCALAR"})
        return len(accessors) - 1

    w_pos_acc = add_vec(mesh.w_pos, 3, "VEC3", True)
    w_nor_acc = add_nor(mesh.w_nor)
    w_uv_acc = add_vec(mesh.w_uv, 2, "VEC2")
    w_col_acc = add_col(mesh.w_col)
    w_idx_acc = add_idx(mesh.w_idx)
    s_pos_acc = add_vec(mesh.s_pos, 3, "VEC3", True)
    s_nor_acc = add_nor(mesh.s_nor)
    s_col_acc = add_col(mesh.s_col)
    s_idx_acc = add_idx(mesh.s_idx)
    png_view = blob.add(png)
    em_view = blob.add(em_png)
    stats["triangles"] = (len(mesh.w_idx) + len(mesh.s_idx)) // 3
    stats["vertices"] = len(mesh.w_pos) // 3 + len(mesh.s_pos) // 3

    doc = {
        "asset": {"version": "2.0", "generator": "online-nanchang pipeline"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": tile_id}],
        "meshes": [{
            "name": tile_id,
            "primitives": [
                {"attributes": {"POSITION": w_pos_acc, "NORMAL": w_nor_acc, "TEXCOORD_0": w_uv_acc, "COLOR_0": w_col_acc},
                 "indices": w_idx_acc, "material": 0},
                {"attributes": {"POSITION": s_pos_acc, "NORMAL": s_nor_acc, "COLOR_0": s_col_acc},
                 "indices": s_idx_acc, "material": 1},
            ],
        }],
        "materials": [
            {
                "name": "facade",
                "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 0.85},
                "emissiveTexture": {"index": 1},
                "emissiveFactor": [1.0, 1.0, 1.0],
            },
            {"name": "roof", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.90}},
        ],
        "textures": [{"sampler": 0, "source": 0}, {"sampler": 0, "source": 1}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [
            {"bufferView": png_view, "mimeType": "image/png"},
            {"bufferView": em_view, "mimeType": "image/png"},
        ],
        "accessors": accessors,
        "bufferViews": blob.views,
        "buffers": [{"byteLength": len(blob.data)}],
    }
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    bin_bytes = bytes(blob.data)
    while len(bin_bytes) % 4:
        bin_bytes += b"\x00"
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = bytearray()
    out += struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return bytes(out), stats
