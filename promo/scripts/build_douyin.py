#!/usr/bin/env python3
"""Assemble the 1080x1920 vertical Douyin promo video, cover, and storyboard.

Timeline locked to 18 bars @ 112 BPM (1 bar = 2.142857s, total = 38.571s):
  00 - 02 ( 0.00 -  4.29s): Hook — Tengwangge dusk push-in + giant hook title
  02 - 04 ( 4.29 -  8.57s): Drop 1 — Aerial Ganjiang River & viaducts
  04 - 06 ( 8.57 - 12.86s): Tengwangge Day / Dusk / Night triple flash
  06 - 07 (12.86 - 15.00s): Greenland 303 Twin Towers (night)
  07 - 08 (15.00 - 17.14s): Nanchang Star wheel (dusk)
  08 - 09 (17.14 - 19.29s): Shengjinta pagoda (night)
  09 - 10 (19.29 - 21.43s): Wanshougong lantern street (night)
  10 - 12 (21.43 - 25.71s): Qiushui Square fireworks climax (night)
  12 - 14 (25.71 - 30.00s): Bayi Bridge crossing ride (dusk)
  14 - 16 (30.00 - 34.29s): Real UI showcase (Map / Journal / 29 Uniforms)
  16 - 18 (34.29 - 38.57s): Paper-gold Outro CTA
"""
from __future__ import annotations

import base64
import os
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "promo" / "assets"
OUT_DIR = ROOT / "promo" / "output"
OUT_DIR.mkdir(parents=True, exist_ok=True)

OUT_MP4 = OUT_DIR / "nanchang-douyin-promo.mp4"
OUT_COVER = OUT_DIR / "nanchang-douyin-cover.jpg"
OUT_BOARD = OUT_DIR / "nanchang-douyin-storyboard.jpg"

WORK = Path(os.environ.get("PROMO_DY_WORK", "/tmp/nc-douyin"))
RAW = WORK / "raw_clips"
PANELS = WORK / "panels"
STILLS = WORK / "stills"
OVERLAYS = WORK / "overlays"
CLIPS = WORK / "clips"
AUDIO = WORK / "audio" / "score_douyin.wav"

OVERLAYS.mkdir(parents=True, exist_ok=True)
CLIPS.mkdir(parents=True, exist_ok=True)
AUDIO.parent.mkdir(parents=True, exist_ok=True)

CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
W, H = 1080, 1920
CAP_FPS = 20
OUT_FPS = 30
BPM = 112.0
BAR = 240.0 / BPM          # 2.142857s
DUR_1 = BAR                # 2.142857s
DUR_2 = BAR * 2.0          # 4.285714s
DUR_TOD = (BAR * 2.0) / 3.0  # 1.428571s
TOTAL_DUR = BAR * 18.0     # 38.571429s


def make_overlay_html(kind: str, badge: str = "", line1: str = "", line2: str = "", sub: str = "") -> str:
    base_css = """
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px; height: 1920px; background: transparent; overflow: hidden;
      font-family: 'PingFang SC', 'Hiragino Sans GB', 'STHeiti', sans-serif;
      position: relative;
    }
    """
    if kind == "hook":
        return f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
        .top-scrim {{
          position: absolute; left: 0; right: 0; top: 0; height: 760px;
          background: linear-gradient(180deg, rgba(8,12,20,0.72) 0%, rgba(8,12,20,0.34) 55%, transparent 100%);
        }}
        .bot-scrim {{
          position: absolute; left: 0; right: 0; bottom: 0; height: 640px;
          background: linear-gradient(0deg, rgba(8,12,20,0.68) 0%, transparent 100%);
        }}
        .wrap {{
          position: absolute; left: 56px; right: 56px; top: 112px; text-align: center;
        }}
        .badge {{
          display: inline-block; padding: 11px 24px; border-radius: 999px;
          background: rgba(200, 64, 46, 0.94); color: #fff8ef;
          font-size: 24px; font-weight: 800; letter-spacing: 0.10em;
          box-shadow: 0 12px 28px rgba(0,0,0,0.45); margin-bottom: 20px;
        }}
        .l1 {{
          color: #fffaf0; font-size: 76px; font-weight: 900; line-height: 1.12;
          letter-spacing: 0.04em; text-shadow: 0 12px 36px rgba(0,0,0,0.88);
        }}
        .l2 {{
          color: #f7c954; font-size: 88px; font-weight: 900; line-height: 1.12;
          letter-spacing: 0.05em; margin-top: 2px;
          text-shadow: 0 14px 40px rgba(0,0,0,0.92), 0 0 30px rgba(242,193,78,0.32);
        }}
        .sub {{
          position: absolute; left: 68px; right: 120px; bottom: 350px;
          color: rgba(255,248,232,0.95); font-size: 32px; font-weight: 700;
          letter-spacing: 0.08em; text-align: center;
          text-shadow: 0 6px 20px rgba(0,0,0,0.9);
        }}
        </style></head><body>
          <div class="top-scrim"></div><div class="bot-scrim"></div>
          <div class="wrap">
            <div class="badge">{badge}</div>
            <div class="l1">{line1}</div>
            <div class="l2">{line2}</div>
          </div>
          <div class="sub">{sub}</div>
        </body></html>"""
    if kind == "tod":
        return f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
        .bot-scrim {{
          position: absolute; left: 0; right: 0; bottom: 0; height: 700px;
          background: linear-gradient(0deg, rgba(8,12,20,0.74) 0%, transparent 100%);
        }}
        .chip {{
          position: absolute; left: 50%; transform: translateX(-50%); top: 195px;
          padding: 12px 34px; border-radius: 999px;
          background: rgba(12,18,26,0.76); border: 2px solid rgba(247,201,84,0.75);
          color: #f7c954; font-size: 34px; font-weight: 900; letter-spacing: 0.22em;
          box-shadow: 0 10px 26px rgba(0,0,0,0.42);
        }}
        .cap {{
          position: absolute; left: 68px; right: 124px; bottom: 335px; text-align: left;
        }}
        .l1 {{
          color: #fffaf0; font-size: 62px; font-weight: 900; letter-spacing: 0.04em;
          text-shadow: 0 10px 28px rgba(0,0,0,0.9);
        }}
        .s {{
          margin-top: 10px; color: #f7c954; font-size: 29px; font-weight: 700;
          letter-spacing: 0.08em; text-shadow: 0 6px 18px rgba(0,0,0,0.9);
        }}
        </style></head><body>
          <div class="bot-scrim"></div>
          <div class="chip">{badge}</div>
          <div class="cap">
            <div class="l1">{line1}</div>
            <div class="s">{sub}</div>
          </div>
        </body></html>"""
    if kind == "landmark":
        return f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
        .bot-scrim {{
          position: absolute; left: 0; right: 0; bottom: 0; height: 680px;
          background: linear-gradient(0deg, rgba(8,12,20,0.76) 0%, transparent 100%);
        }}
        .cap {{
          position: absolute; left: 68px; right: 132px; bottom: 330px; text-align: left;
        }}
        .kicker {{
          display: inline-block; padding: 8px 20px; border-radius: 999px;
          background: rgba(200, 64, 46, 0.90); color: #fff8ef;
          font-size: 22px; font-weight: 800; letter-spacing: 0.14em; margin-bottom: 14px;
        }}
        .l1 {{
          color: #fffaf0; font-size: 76px; font-weight: 900; letter-spacing: 0.06em;
          font-style: italic; text-shadow: 0 12px 32px rgba(0,0,0,0.9);
        }}
        .s {{
          margin-top: 8px; color: #f7c954; font-size: 30px; font-weight: 700;
          letter-spacing: 0.08em; text-shadow: 0 6px 18px rgba(0,0,0,0.92);
        }}
        </style></head><body>
          <div class="bot-scrim"></div>
          <div class="cap">
            <div class="kicker">{badge}</div>
            <div class="l1">{line1}</div>
            <div class="s">{sub}</div>
          </div>
        </body></html>"""
    # Default "caption" (safe-zone bottom-left/center above Douyin controls)
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
    .bot-scrim {{
      position: absolute; left: 0; right: 0; bottom: 0; height: 680px;
      background: linear-gradient(0deg, rgba(8,12,20,0.74) 0%, transparent 100%);
    }}
    .cap {{
      position: absolute; left: 68px; right: 132px; bottom: 335px; text-align: left;
    }}
    .badge {{
      display: inline-block; padding: 8px 20px; border-radius: 999px;
      background: rgba(16,22,30,0.78); border: 1.5px solid rgba(247,201,84,0.68);
      color: #f7c954; font-size: 23px; font-weight: 800; letter-spacing: 0.12em;
      margin-bottom: 14px;
    }}
    .l1 {{
      color: #fffaf0; font-size: 62px; font-weight: 900; line-height: 1.18;
      letter-spacing: 0.03em; text-shadow: 0 10px 30px rgba(0,0,0,0.92);
    }}
    .l1 span {{ color: #f7c954; }}
    .s {{
      margin-top: 10px; color: rgba(248,242,228,0.94); font-size: 29px; font-weight: 700;
      letter-spacing: 0.06em; text-shadow: 0 6px 18px rgba(0,0,0,0.92);
    }}
    </style></head><body>
      <div class="bot-scrim"></div>
      <div class="cap">
        {f'<div class="badge">{badge}</div>' if badge else ''}
        <div class="l1">{line1}</div>
        <div class="s">{sub}</div>
      </div>
    </body></html>"""


def render_overlays_and_cards() -> dict[str, Path]:
    paths: dict[str, Path] = {}
    specs = {
        "ov_hook": make_overlay_html("hook", "真实地图 1:1 · 免下载", "有人把整个南昌", "塞进了浏览器！", "667 万人的洪城 · 点开直接逛"),
        "ov_aerial": make_overlay_html("caption", "一江两岸 · 实景比例", "8,471 栋真实建筑", "", "251 条高架立交 · 4 座过江通道"),
        "ov_tod_day": make_overlay_html("tod", "☀ 白天", "白天 · 黄昏 · 入夜亮灯", "", "12 座地标 · Blender 精细重制"),
        "ov_tod_dusk": make_overlay_html("tod", "🌇 黄昏", "白天 · 黄昏 · 入夜亮灯", "", "12 座地标 · Blender 精细重制"),
        "ov_tod_night": make_overlay_html("tod", "🌙 入夜", "白天 · 黄昏 · 入夜亮灯", "", "12 座地标 · Blender 精细重制"),
        "ov_greenland": make_overlay_html("landmark", "红谷滩", "绿地 303 双子塔", "", "303M 天际线 · 夜景亮窗"),
        "ov_star": make_overlay_html("landmark", "红角洲", "南昌之星", "", "160M 摩天轮 · 实景在转"),
        "ov_sjt": make_overlay_html("landmark", "西湖区", "绳金塔", "", "七层八角 · 千年飞檐"),
        "ov_wsg": make_overlay_html("landmark", "老城区", "万寿宫街区", "", "赣派古街 · 满街红灯笼"),
        "ov_fw": make_overlay_html("caption", "城市活动日历", "<span>周末 &amp; 节庆烟花</span>", "", "赣江边 · 和全城人一起看"),
        "ov_ride": make_overlay_html("caption", "自由漫游 · 烟火玩法", "过江骑行 · 动态车流", "", "吃拌粉 · 赣江夜钓 · 猜灯谜"),
    }

    with sync_playwright() as p:
        kw = dict(headless=True)
        if Path(CHROME_PATH).exists():
            kw["executable_path"] = CHROME_PATH
        browser = p.chromium.launch(**kw)
        page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)

        # Transparent overlays
        for name, html in specs.items():
            page.set_content(html, wait_until="load")
            page.wait_for_timeout(120)
            out = OVERLAYS / f"{name}.png"
            page.screenshot(path=str(out), omit_background=True)
            paths[name] = out
            print(f"[ov] {out.name}", flush=True)

        # 3-step UI showcase frames (over Bayi night bg)
        ui_html = (ASSETS / "ui_showcase_douyin.html").read_text(encoding="utf-8")
        ui_html = ui_html.replace("__PANELS__", PANELS.resolve().as_uri())
        ui_tmp = WORK / "ui_showcase_resolved.html"
        ui_tmp.write_text(ui_html, encoding="utf-8")
        page.goto(ui_tmp.resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(450)
        for step in range(3):
            page.evaluate(f"() => window.__step({step})")
            page.wait_for_timeout(650)
            out = OVERLAYS / f"ui_step_{step}.png"
            page.screenshot(path=str(out), omit_background=True)
            paths[f"ui_step_{step}"] = out
            print(f"[ui] {out.name}", flush=True)

        # Outro CTA full frame
        page.goto((ASSETS / "outro_douyin.html").resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(400)
        outro_png = OVERLAYS / "outro.png"
        page.screenshot(path=str(outro_png))
        paths["outro"] = outro_png
        print(f"[outro] {outro_png.name}", flush=True)

        # Vertical Douyin cover
        cover_bg = STILLS / "cover_twg_night.png"
        b64 = base64.b64encode(cover_bg.read_bytes()).decode("ascii")
        cov_html = (ASSETS / "cover_douyin.html").read_text(encoding="utf-8").replace("__BG__", f"data:image/png;base64,{b64}")
        cov_tmp = WORK / "cover_resolved.html"
        cov_tmp.write_text(cov_html, encoding="utf-8")
        page.goto(cov_tmp.resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(350)
        page.screenshot(path=str(OUT_COVER), type="jpeg", quality=93)
        print(f"[cover] {OUT_COVER}", flush=True)

        browser.close()
    return paths


def encode_seq_clip(raw_dir: Path, overlay: Path, dur: float, out: Path, flash_in: bool = False, zoom_end: float = 1.0) -> None:
    fade_out = max(0.18, dur - 0.28)
    grade = "eq=contrast=1.06:saturation=1.14:brightness=0.01"
    flash = ",fade=t=in:st=0:d=0.14:color=white" if flash_in else ""
    zoom = ""
    if zoom_end != 1.0:
        frames = max(2, int(round(dur * OUT_FPS)))
        step = (zoom_end - 1.0) / (frames - 1)
        zoom = f",zoompan=z='1.0+{step:.6f}*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={W}x{H}:fps={OUT_FPS}"
    vf = (
        f"[0:v]scale={W}:{H}:flags=lanczos,framerate=fps={OUT_FPS}:interp_start=0:interp_end=255:scene=100,"
        f"{grade}{zoom}{flash}[bg];"
        f"[1:v]format=rgba,fade=t=in:st=0.06:d=0.22:alpha=1,fade=t=out:st={fade_out:.3f}:d=0.20:alpha=1[ov];"
        f"[bg][ov]overlay=0:0:shortest=1,scale=out_range=tv,format=yuv420p[v]"
    )
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-framerate", str(CAP_FPS), "-i", str(raw_dir / "f_%04d.jpg"),
        "-loop", "1", "-t", f"{dur + 0.2:.3f}", "-i", str(overlay),
        "-filter_complex", vf, "-map", "[v]",
        "-t", f"{dur:.4f}", "-r", str(OUT_FPS),
        "-c:v", "libx264", "-preset", "medium", "-crf", "19",
        "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-pix_fmt", "yuv420p", str(out),
    ], check=True)
    print(f"[enc] {out.name} ({dur:.3f}s)", flush=True)


def encode_ui_clip(bg_img: Path, step_pngs: list[Path], dur: float, out: Path) -> None:
    seg = dur / len(step_pngs)
    parts: list[Path] = []
    for i, ov in enumerate(step_pngs):
        p = CLIPS / f"ui_part_{i}.mp4"
        frames = max(2, int(round(seg * OUT_FPS)))
        z0 = 1.00 + i * 0.02
        step = 0.02 / max(1, frames - 1)
        vf = (
            f"[0:v]scale={W}:{H}:flags=lanczos,"
            f"zoompan=z='{z0:.4f}+{step:.6f}*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={OUT_FPS},"
            f"gblur=sigma=8,eq=brightness=-0.12:saturation=0.9[bg];"
            f"[1:v]format=rgba,fade=t=in:st=0.0:d=0.22:alpha=1[ov];"
            f"[bg][ov]overlay=0:0:shortest=1,scale=out_range=tv,format=yuv420p[v]"
        )
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-loop", "1", "-i", str(bg_img),
            "-loop", "1", "-t", f"{seg + 0.2:.3f}", "-i", str(ov),
            "-filter_complex", vf, "-map", "[v]",
            "-t", f"{seg:.4f}", "-r", str(OUT_FPS),
            "-c:v", "libx264", "-preset", "medium", "-crf", "19",
            "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-pix_fmt", "yuv420p", str(p),
        ], check=True)
        parts.append(p)
    concat_list = WORK / "ui_concat.txt"
    concat_list.write_text("\n".join(f"file '{p}'" for p in parts), encoding="utf-8")
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_list),
        "-c", "copy", str(out),
    ], check=True)
    print(f"[enc] {out.name} ({dur:.3f}s)", flush=True)


def encode_outro(outro_png: Path, dur: float, out: Path) -> None:
    frames = max(2, int(round(dur * OUT_FPS)))
    step = 0.035 / max(1, frames - 1)
    vf = (
        f"scale={W}:{H}:flags=lanczos,"
        f"zoompan=z='1.0+{step:.6f}*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={OUT_FPS},"
        f"fade=t=in:st=0:d=0.35,fade=t=out:st={dur - 0.55:.3f}:d=0.55,scale=out_range=tv,format=yuv420p"
    )
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-loop", "1", "-i", str(outro_png),
        "-vf", vf,
        "-t", f"{dur:.4f}", "-r", str(OUT_FPS),
        "-c:v", "libx264", "-preset", "medium", "-crf", "19",
        "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-pix_fmt", "yuv420p", str(out),
    ], check=True)
    print(f"[enc] {out.name} ({dur:.3f}s)", flush=True)


def make_storyboard(video: Path, out: Path) -> None:
    timestamps = [1.5, 6.2, 9.2, 10.7, 12.1, 13.8, 16.0, 18.2, 20.4, 23.6, 27.8, 33.2]
    tmp = WORK / "board_frames"
    tmp.mkdir(parents=True, exist_ok=True)
    imgs = []
    for idx, ts in enumerate(timestamps):
        p = tmp / f"b_{idx:02d}.jpg"
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-ss", f"{ts:.2f}", "-i", str(video),
            "-frames:v", "1", "-q:v", "2", str(p),
        ], check=True)
        imgs.append((ts, p))
    cw, ch = 270, 480
    sheet = Image.new("RGB", (cw * 4, ch * 3), (12, 15, 20))
    draw = ImageDraw.Draw(sheet)
    for i, (ts, p) in enumerate(imgs):
        im = Image.open(p).resize((cw, ch), Image.LANCZOS)
        x, y = (i % 4) * cw, (i // 4) * ch
        sheet.paste(im, (x, y))
        draw.rectangle((x + 6, y + 6, x + 76, y + 30), fill=(0, 0, 0))
        draw.text((x + 12, y + 11), f"{ts:.1f}s", fill=(247, 201, 84))
    sheet.save(out, quality=92)
    print(f"[board] {out}", flush=True)


def main() -> None:
    # 1. Generate soundtrack
    subprocess.run([sys.executable, str(ROOT / "promo" / "scripts" / "make_douyin_music.py"), str(AUDIO)], check=True)

    # 2. Render overlays, UI cards, outro, and cover
    ov = render_overlays_and_cards()

    # 3. Encode each beat-synced clip
    ordered: list[Path] = []
    clip_specs = [
        ("01_hook", ov["ov_hook"], DUR_2, False, 1.03),
        ("02_aerial", ov["ov_aerial"], DUR_2, False, 1.00),
        ("03_tod_day", ov["ov_tod_day"], DUR_TOD, True, 1.00),
        ("03_tod_dusk", ov["ov_tod_dusk"], DUR_TOD, True, 1.00),
        ("03_tod_night", ov["ov_tod_night"], DUR_TOD, True, 1.00),
        ("04_greenland", ov["ov_greenland"], DUR_1, False, 1.00),
        ("05_star", ov["ov_star"], DUR_1, False, 1.00),
        ("06_shengjinta", ov["ov_sjt"], DUR_1, False, 1.00),
        ("07_wanshougong", ov["ov_wsg"], DUR_1, False, 1.00),
        ("08_fireworks", ov["ov_fw"], DUR_2, False, 1.02),
        ("09_bridge_ride", ov["ov_ride"], DUR_2, False, 1.00),
    ]
    for name, ov_png, dur, flash_in, z_end in clip_specs:
        cpath = CLIPS / f"{name}.mp4"
        encode_seq_clip(RAW / name, ov_png, dur, cpath, flash_in=flash_in, zoom_end=z_end)
        ordered.append(cpath)

    ui_mp4 = CLIPS / "10_ui.mp4"
    encode_ui_clip(STILLS / "ui_bg_bayi.jpg", [ov["ui_step_0"], ov["ui_step_1"], ov["ui_step_2"]], DUR_2, ui_mp4)
    ordered.append(ui_mp4)

    outro_mp4 = CLIPS / "11_outro.mp4"
    encode_outro(ov["outro"], DUR_2, outro_mp4)
    ordered.append(outro_mp4)

    # 4. Concat video + mux mastered audio
    concat_file = WORK / "concat_all.txt"
    concat_file.write_text("\n".join(f"file '{p}'" for p in ordered), encoding="utf-8")
    video_only = WORK / "video_only.mp4"
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-c", "copy", str(video_only),
    ], check=True)

    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(video_only),
        "-i", str(AUDIO),
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "copy",
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-shortest", "-movflags", "+faststart",
        str(OUT_MP4),
    ], check=True)

    size_mb = OUT_MP4.stat().st_size / (1024 * 1024)
    print(f"\nDONE: {OUT_MP4} ({size_mb:.2f} MB)", flush=True)

    # 5. Export storyboard contact sheet for verification
    make_storyboard(OUT_MP4, OUT_BOARD)


if __name__ == "__main__":
    main()
