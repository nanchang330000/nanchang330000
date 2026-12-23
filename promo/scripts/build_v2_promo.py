#!/usr/bin/env python3
"""Build Nanchang Online v2.0 full promo video, poster, and storyboard.

Pipeline:
  1. Reuse captured 3D shots & UI panels from /tmp/nc-promo-v2 (produced by capture_v2.py),
     or run capture_v2.py automatically when missing.
  2. Render intro_v2.html, feature_reel_v2.html (6 animated slides), outro_v2.html,
     and sleek bottom-right lower-third title overlays via Playwright.
  3. Synthesize an original D-pentatonic soundtrack via make_music.py.
  4. Apply Ken Burns motion, subtle cinematic grade, crossfade transitions, audio fade,
     and mux into promo/output/nanchang-v2-promo.mp4 (1920x1080, 30fps, H.264 + AAC).
  5. Export promo/output/nanchang-v2-poster.jpg and nanchang-v2-storyboard.jpg.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "promo" / "assets"
OUT_DIR = ROOT / "promo" / "output"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_MP4 = OUT_DIR / "nanchang-v2-promo.mp4"
OUT_POSTER = OUT_DIR / "nanchang-v2-poster.jpg"
OUT_BOARD = OUT_DIR / "nanchang-v2-storyboard.jpg"

WORK = Path(os.environ.get("PROMO_V2_WORK", "/tmp/nc-promo-v2"))
SHOTS_DIR = WORK / "shots"
PANELS_DIR = WORK / "panels"
CLIPS_DIR = WORK / "clips"
CLIPS_DIR.mkdir(parents=True, exist_ok=True)

FPS = 30
XF = 0.4

SHOT_META = [
    {"id": "01_bridge_day", "label": "八一大桥", "sub": "BAYI BRIDGE · 92 NPC VEHICLES", "dur": 3.4, "zoom": (1.00, 1.06)},
    {"id": "02_dusk_aerial", "label": "一江两岸", "sub": "8,394 BUILDINGS · DUSK SKYLINE", "dur": 3.4, "zoom": (1.05, 1.00)},
    {"id": "03_twg_night", "label": "滕王阁", "sub": "TENGWANG PAVILION · BLENDER GLB", "dur": 3.6, "zoom": (1.00, 1.07)},
    {"id": "04_greenland_night", "label": "绿地双子塔", "sub": "GREENLAND 303 · 303M TOWERS", "dur": 3.4, "zoom": (1.05, 1.00)},
    {"id": "05_nc_star_dusk", "label": "南昌之星", "sub": "NANCHANG STAR · 160M WHEEL", "dur": 3.4, "zoom": (1.00, 1.06)},
    {"id": "06_qiushui_fireworks", "label": "秋水夜色", "sub": "HONGGUTAN SKYLINE · NIGHT GLOW", "dur": 3.4, "zoom": (1.00, 1.07)},
    {"id": "07_fp_night", "label": "夜过赣江", "sub": "FIRST-PERSON RIDE · KEY K", "dur": 3.4, "zoom": (1.00, 1.06)},
]

INTRO_DUR = 4.0
REEL_SLIDE_DUR = 1.65
REEL_COUNT = 6
OUTRO_DUR = 4.2


def ensure_captures() -> None:
    needed = [SHOTS_DIR / f"{s['id']}.png" for s in SHOT_META]
    if not all(p.exists() for p in needed):
        subprocess.run([sys.executable, str(ROOT / "promo" / "scripts" / "capture_v2.py")], check=True)


def render_html_still(html_path: Path, out: Path, wait_ms: int = 2400) -> None:
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        page.goto(html_path.resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(wait_ms)
        page.screenshot(path=str(out))
        b.close()


def render_reel_slides(out_dir: Path) -> list[Path]:
    html = (ASSETS / "feature_reel_v2.html").read_text(encoding="utf-8")
    html = html.replace("__PANELS__", PANELS_DIR.resolve().as_uri())
    tmp_html = WORK / "feature_reel_v2_resolved.html"
    tmp_html.write_text(html, encoding="utf-8")
    out_paths: list[Path] = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        page.goto(tmp_html.resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(500)
        for i in range(REEL_COUNT):
            page.evaluate(f"() => window.__setSlide({i})")
            page.wait_for_timeout(550)
            out = out_dir / f"reel_{i}.png"
            page.screenshot(path=str(out))
            out_paths.append(out)
        b.close()
    return out_paths


def render_label_png(label: str, sub: str, out: Path) -> None:
    html = f"""<!doctype html><html><body style="margin:0;width:1920px;height:1080px;background:transparent;position:relative;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;">
    <div style="position:absolute;inset:0;background:linear-gradient(180deg,transparent 62%,rgba(7,11,16,0.48) 100%);"></div>
    <div style="position:absolute;right:76px;bottom:64px;text-align:right;">
      <div style="color:#fffaf0;font-size:76px;font-weight:900;letter-spacing:0.08em;font-style:italic;text-shadow:0 8px 28px rgba(0,0,0,0.78);">{label}</div>
      <div style="margin-top:6px;color:#f2c14e;font-size:21px;font-weight:700;letter-spacing:0.22em;text-shadow:0 4px 16px rgba(0,0,0,0.85);">{sub}</div>
    </div>
    </body></html>"""
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        page.set_content(html)
        page.screenshot(path=str(out), omit_background=True)
        b.close()


def render_poster(bg_shot: Path, out: Path) -> None:
    import base64
    b64 = base64.b64encode(bg_shot.read_bytes()).decode("ascii")
    html = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /></head><body style="margin:0;width:1920px;height:1080px;position:relative;overflow:hidden;font-family:'Songti SC','STSong',serif;">
    <img src="data:image/png;base64,{b64}" style="width:1920px;height:1080px;object-fit:cover;filter:contrast(1.07) saturate(1.14);" />
    <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,12,18,0.84) 0%,rgba(8,12,18,0.34) 55%,rgba(8,12,18,0.10) 100%),linear-gradient(180deg,transparent 55%,rgba(8,12,18,0.72) 100%);"></div>
    <div style="position:absolute;left:96px;top:76px;display:inline-flex;align-items:center;gap:12px;padding:10px 20px;border-radius:999px;background:rgba(200,64,46,0.92);color:#fff8ef;font:800 18px/1 'SF Mono',Menlo,monospace;letter-spacing:0.18em;box-shadow:0 12px 30px rgba(0,0,0,0.4);">V2.0 · 昼夜与社交焕新</div>
    <div style="position:absolute;left:96px;bottom:148px;">
      <div style="color:#f2c14e;font:700 22px/1 'SF Mono',Menlo,monospace;letter-spacing:0.3em;margin-bottom:20px;">NANCHANG ONLINE</div>
      <div style="color:#fffaf0;font-size:138px;font-weight:900;letter-spacing:0.08em;line-height:1.0;text-shadow:0 14px 48px rgba(0,0,0,0.72);">网上南昌</div>
      <div style="margin-top:26px;color:rgba(244,240,230,0.94);font-family:'PingFang SC',sans-serif;font-size:32px;font-weight:600;letter-spacing:0.06em;">12 处 Blender 地标 · 昼夜光影 · 92 辆车流 · 全城聊天</div>
    </div>
    <div style="position:absolute;left:96px;bottom:68px;color:rgba(242,193,78,0.96);font:700 20px/1 'SF Mono',Menlo,monospace;letter-spacing:0.16em;">oldbird.run/nanchang330000</div>
    </body></html>"""
    tmp_html = WORK / "poster_v2.html"
    tmp_html.write_text(html, encoding="utf-8")
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        page.goto(tmp_html.resolve().as_uri(), wait_until="load")
        page.wait_for_timeout(300)
        page.screenshot(path=str(out), type="jpeg", quality=92)
        b.close()


def still_to_clip(img: Path, dur: float, out: Path, zoom: tuple[float, float] = (1.0, 1.0), overlay: Path | None = None, grade: bool = False) -> None:
    frames = int(round(dur * FPS))
    z0, z1 = zoom
    step = (z1 - z0) / max(1, frames - 1)
    eq = ",eq=contrast=1.06:saturation=1.14" if grade else ""
    if overlay is not None:
        fade_out = max(0.2, dur - 0.42)
        vf = (
            f"[0:v]scale=1920:1080:flags=lanczos,"
            f"zoompan=z='{z0:.4f}+({step:.6f})*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s=1920x1080:fps={FPS}{eq}[bg];"
            f"[1:v]format=rgba,fade=t=in:st=0.12:d=0.35:alpha=1,fade=t=out:st={fade_out:.2f}:d=0.35:alpha=1[ov];"
            f"[bg][ov]overlay=0:0:shortest=1,format=yuv420p[v]"
        )
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-loop", "1", "-i", str(img),
            "-loop", "1", "-t", f"{dur:.2f}", "-i", str(overlay),
            "-filter_complex", vf, "-map", "[v]",
            "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", str(out),
        ], check=True)
    else:
        vf = (
            f"scale=1920:1080:flags=lanczos,"
            f"zoompan=z='{z0:.4f}+({step:.6f})*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s=1920x1080:fps={FPS}{eq},"
            f"format=yuv420p"
        )
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error",
            "-loop", "1", "-i", str(img),
            "-vf", vf,
            "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", str(out),
        ], check=True)


def concat_xfade(clips: list[tuple[Path, float]], out: Path, xfade_dur: float = XF) -> float:
    inputs: list[str] = []
    for c, _ in clips:
        inputs += ["-i", str(c)]
    chains: list[str] = []
    last = "[0:v]"
    offset = clips[0][1] - xfade_dur
    for i in range(1, len(clips)):
        nxt = f"[v{i}]"
        chains.append(f"{last}[{i}:v]xfade=transition=fade:duration={xfade_dur}:offset={offset:.2f}{nxt}")
        last = nxt
        offset += clips[i][1] - xfade_dur
    total = sum(d for _, d in clips) - xfade_dur * (len(clips) - 1)
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", *inputs,
        "-filter_complex", ";".join(chains), "-map", last,
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        str(out),
    ], check=True)
    return total


def main() -> None:
    ensure_captures()

    # 1. Render brand HTML cards & overlays
    intro_png = WORK / "intro_v2.png"
    outro_png = WORK / "outro_v2.png"
    print("rendering intro & outro cards...", flush=True)
    render_html_still(ASSETS / "intro_v2.html", intro_png, wait_ms=2600)
    render_html_still(ASSETS / "outro_v2.html", outro_png, wait_ms=1000)

    print("rendering 6 v2 feature reel slides...", flush=True)
    reel_pngs = render_reel_slides(WORK)

    print("rendering poster...", flush=True)
    render_poster(SHOTS_DIR / "03_twg_night.png", OUT_POSTER)

    # 2. Build individual video clips
    clips: list[tuple[Path, float]] = []

    c_intro = CLIPS_DIR / "00_intro.mp4"
    still_to_clip(intro_png, INTRO_DUR, c_intro, zoom=(1.00, 1.03))
    clips.append((c_intro, INTRO_DUR))
    print("built 00_intro.mp4", flush=True)

    for sc in SHOT_META:
        ov = WORK / f"{sc['id']}_ov.png"
        render_label_png(sc["label"], sc["sub"], ov)
        c = CLIPS_DIR / f"{sc['id']}.mp4"
        still_to_clip(SHOTS_DIR / f"{sc['id']}.png", sc["dur"], c, zoom=sc["zoom"], overlay=ov, grade=True)
        clips.append((c, sc["dur"]))
        print(f"built {c.name}", flush=True)

    # Build feature reel sub-sequence with crisp 0.25s crossfades
    reel_clips: list[tuple[Path, float]] = []
    for i, rpng in enumerate(reel_pngs):
        rc = CLIPS_DIR / f"reel_{i}.mp4"
        still_to_clip(rpng, REEL_SLIDE_DUR, rc, zoom=(1.00, 1.00))
        reel_clips.append((rc, REEL_SLIDE_DUR))
    c_reel = CLIPS_DIR / "08_feature_reel.mp4"
    reel_dur = concat_xfade(reel_clips, c_reel, xfade_dur=0.25)
    clips.append((c_reel, reel_dur))
    print(f"built 08_feature_reel.mp4 ({reel_dur:.2f}s)", flush=True)

    c_outro = CLIPS_DIR / "09_outro.mp4"
    still_to_clip(outro_png, OUTRO_DUR, c_outro, zoom=(1.00, 1.03))
    clips.append((c_outro, OUTRO_DUR))
    print("built 09_outro.mp4", flush=True)

    # 3. Concatenate whole timeline
    silent = WORK / "silent_v2_full.mp4"
    total_dur = concat_xfade(clips, silent, xfade_dur=XF)
    print(f"timeline duration: {total_dur:.2f}s", flush=True)

    # 4. Synthesize original soundtrack via make_music.py
    score_wav = WORK / "score_v2.wav"
    print("synthesizing soundtrack...", flush=True)
    subprocess.run([sys.executable, str(ROOT / "promo" / "scripts" / "make_music.py"), str(score_wav)], check=True)

    af = f"afade=t=in:st=0:d=0.6,afade=t=out:st={max(1.0, total_dur - 1.8):.2f}:d=1.8"
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(silent), "-i", str(score_wav),
        "-map", "0:v", "-map", "1:a",
        "-af", af, "-t", f"{total_dur:.2f}",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(OUT_MP4),
    ], check=True)

    # 5. Storyboard contact sheet (10 key moments: 5x2)
    board_inputs = [
        intro_png,
        SHOTS_DIR / "01_bridge_day.png",
        SHOTS_DIR / "02_dusk_aerial.png",
        SHOTS_DIR / "03_twg_night.png",
        SHOTS_DIR / "04_greenland_night.png",
        SHOTS_DIR / "05_nc_star_dusk.png",
        SHOTS_DIR / "06_qiushui_fireworks.png",
        SHOTS_DIR / "07_fp_night.png",
        reel_pngs[0],
        outro_png,
    ]
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        *[arg for pth in board_inputs for arg in ("-i", str(pth))],
        "-filter_complex",
        "[0]scale=480:270[a];[1]scale=480:270[b];[2]scale=480:270[c];[3]scale=480:270[d];[4]scale=480:270[e];"
        "[5]scale=480:270[f];[6]scale=480:270[g];[7]scale=480:270[h];[8]scale=480:270[i];[9]scale=480:270[j];"
        "[a][b][c][d][e]hstack=5[t];[f][g][h][i][j]hstack=5[bt];[t][bt]vstack=2",
        "-frames:v", "1", "-q:v", "2", str(OUT_BOARD),
    ], check=True)
    print(f"DONE: {OUT_MP4} ({total_dur:.2f}s), poster={OUT_POSTER.name}, board={OUT_BOARD.name}", flush=True)


if __name__ == "__main__":
    main()
