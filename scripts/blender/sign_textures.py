"""Generate crisp CJK landmark plaque and flag PNG textures for Blender GLB embedding.

Run directly to pre-generate PNGs under scripts/blender/textures/:
  python3 scripts/blender/sign_textures.py
"""

from __future__ import annotations

import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parent / "textures"

FONT_CANDIDATES = [
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
]


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def _star_points(cx: float, cy: float, r_outer: float, r_inner: float, angle_deg: float = -90.0) -> list[tuple[float, float]]:
    pts = []
    for i in range(10):
        a = math.radians(angle_deg + i * 36.0)
        r = r_outer if i % 2 == 0 else r_inner
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts


def make_plaque(
    filename: str,
    text: str,
    bg: tuple[int, int, int] = (28, 38, 56),
    fg: tuple[int, int, int] = (244, 198, 78),
    border: tuple[int, int, int] | None = (224, 178, 68),
    size: tuple[int, int] = (512, 128),
    vertical: bool = False,
    subtitle: str | None = None,
) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    w, h = size
    img = Image.new("RGB", (w, h), bg)
    draw = ImageDraw.Draw(img)
    if border is not None:
        bw = max(4, min(w, h) // 22)
        draw.rectangle([bw // 2, bw // 2, w - 1 - bw // 2, h - 1 - bw // 2], outline=border, width=bw)
        draw.rectangle([bw * 2, bw * 2, w - 1 - bw * 2, h - 1 - bw * 2], outline=(*border[:3],), width=max(2, bw // 3))

    if vertical:
        chars = list(text)
        n = max(1, len(chars))
        fsize = int(min(w * 0.62, (h - 60) / n * 0.86))
        font = _load_font(fsize)
        step = (h - 52) / n
        for i, ch in enumerate(chars):
            cy = 26 + step * (i + 0.5)
            bb = draw.textbbox((0, 0), ch, font=font)
            tw, th = bb[2] - bb[0], bb[3] - bb[1]
            draw.text(((w - tw) / 2 - bb[0], cy - th / 2 - bb[1]), ch, font=font, fill=fg)
    else:
        fsize = int(h * (0.48 if subtitle else 0.58))
        font = _load_font(fsize)
        bb = draw.textbbox((0, 0), text, font=font)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        max_w = w * 0.86
        if tw > max_w:
            fsize = max(14, int(fsize * max_w / tw))
            font = _load_font(fsize)
            bb = draw.textbbox((0, 0), text, font=font)
            tw, th = bb[2] - bb[0], bb[3] - bb[1]
        ty = (h * 0.40 if subtitle else h * 0.50) - th / 2 - bb[1]
        draw.text(((w - tw) / 2 - bb[0], ty), text, font=font, fill=fg)
        if subtitle:
            sub_font = _load_font(max(12, int(h * 0.16)))
            sbb = draw.textbbox((0, 0), subtitle, font=sub_font)
            stw, sth = sbb[2] - sbb[0], sbb[3] - sbb[1]
            draw.text(((w - stw) / 2 - sbb[0], h * 0.75 - sth / 2 - sbb[1]), subtitle, font=sub_font, fill=(225, 212, 180))

    path = OUT_DIR / filename
    img.save(path, "PNG")
    return path


def make_prc_flag(filename: str = "flag_prc.png", size: tuple[int, int] = (512, 341)) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    w, h = size
    img = Image.new("RGB", (w, h), (222, 41, 16))
    draw = ImageDraw.Draw(img)
    gold = (255, 222, 0)
    # Standard 30x20 grid geometry
    gx = w / 30.0
    gy = h / 20.0
    # Large star at (5, 5), radius 3
    draw.polygon(_star_points(5 * gx, 5 * gy, 3 * gx, 3 * gx * 0.382, -90.0), fill=gold)
    # Four small stars pointing toward large star center
    for sx, sy in ((10, 2), (12, 4), (12, 7), (10, 9)):
        ang = math.degrees(math.atan2((5 - sy) * gy, (5 - sx) * gx))
        draw.polygon(_star_points(sx * gx, sy * gy, 1 * gx, 1 * gx * 0.382, ang), fill=gold)
    path = OUT_DIR / filename
    img.save(path, "PNG")
    return path


def generate_all() -> dict[str, Path]:
    return {
        "bayi_square": make_plaque("sign_bayi_square.png", "八 一 广 场", (22, 34, 52), (244, 198, 76), (228, 182, 62), (512, 128), subtitle="BAYI SQUARE · NANCHANG"),
        "bayi_tower": make_plaque("sign_bayi_tower.png", "八一南昌起义纪念塔", (218, 212, 198), (192, 138, 26), (176, 168, 152), (160, 640), vertical=True),
        "bayi_memorial": make_plaque("sign_bayi_memorial.png", "南昌八一起义纪念馆", (26, 36, 52), (244, 200, 82), (226, 178, 64), (512, 128)),
        "wanshougong": make_plaque("sign_wanshougong.png", "万 寿 宫", (30, 36, 46), (246, 202, 86), (218, 168, 54), (512, 144), subtitle="历史文化街区"),
        "youmin": make_plaque("sign_youmin.png", "佑 民 寺", (46, 24, 20), (246, 204, 84), (222, 170, 56), (512, 144)),
        "shengjinta": make_plaque("sign_shengjinta.png", "绳 金 塔", (52, 24, 20), (246, 204, 84), (224, 172, 56), (512, 144)),
        "greenland": make_plaque("sign_greenland.png", "绿地中心 303", (18, 36, 58), (242, 202, 92), (120, 162, 204), (512, 128), subtitle="GREENLAND CENTRAL PLAZA"),
        "ncstar": make_plaque("sign_ncstar.png", "南 昌 之 星", (24, 34, 54), (246, 204, 84), (220, 176, 68), (512, 128), subtitle="STAR OF NANCHANG"),
        "tengwangge_side": make_plaque("sign_tengwangge_side.png", "滕 王 阁", (46, 26, 22), (246, 204, 84), (220, 170, 56), (512, 128)),
        "flag_prc": make_prc_flag(),
    }


if __name__ == "__main__":
    res = generate_all()
    for k, v in res.items():
        print(f"ok {k:16s} {v} ({v.stat().st_size} B)")
