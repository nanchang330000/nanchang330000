#!/usr/bin/env python3
"""Generate Nanchang Online v2 promo (18s pure 3D showcase, HUD hidden) from the local gateway."""
from __future__ import annotations

import math
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORK = Path('/tmp/nc-promo-v2')
WORK.mkdir(parents=True, exist_ok=True)
OUT_DIR = ROOT / 'promo' / 'output'
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_MP4 = OUT_DIR / 'nanchang-v2-promo.mp4'
OUT_BOARD = OUT_DIR / 'nanchang-v2-storyboard.jpg'
V1_MP4 = OUT_DIR / 'nanchang-v1-promo.mp4'

SHOTS = [
    {'id': '01_bridge_day', 'label': '八一大桥', 'sub': 'BAYI BRIDGE · 92 NPC VEHICLES', 'dur': 3.2,
     'js': 'window.__nc.setTimeOfDay("day"); window.__nc.stopTour(); window.__nc.setFirstPerson(false); window.__nc.teleportTo(3924, 1397); window.__nc.setView(-1.28, 0.19, 20);', 'wait': 3000, 'zoom': '1.0->1.06'},
    {'id': '02_dusk_aerial', 'label': '一江两岸', 'sub': 'HONGGUTAN SKYLINE · DUSK', 'dur': 3.2,
     'js': 'window.__nc.setTimeOfDay("dusk"); window.__nc.setTourPhase(0.22);', 'wait': 3200, 'zoom': '1.04->1.0'},
    {'id': '03_twg_night', 'label': '滕王阁', 'sub': 'TENGWANG PAVILION · NIGHT', 'dur': 3.4,
     'js': 'window.__nc.stopTour(); window.__nc.setTimeOfDay("night"); window.__nc.teleportTo(4116.6, 2450); window.__nc.setView(Math.PI, 0.08, 20);', 'wait': 3000, 'zoom': '1.0->1.07'},
    {'id': '04_greenland_night', 'label': '绿地双子塔', 'sub': 'GREENLAND 303 · 303m', 'dur': 3.2,
     'js': 'window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay("night"); window.__nc.setTourPhase(0.13);', 'wait': 3200, 'zoom': '1.06->1.0'},
    {'id': '05_fp_night', 'label': '夜过赣江', 'sub': 'FIRST-PERSON RIDE · K', 'dur': 3.2,
     'js': 'window.__nc.stopTour(); window.__nc.setTimeOfDay("night"); window.__nc.teleportTo(3924, 1397); window.__nc.setView(-1.28, 0.16, 12); window.__nc.callVehicle();', 'wait': 2200, 'mount_fp': True, 'zoom': '1.0->1.05'},
    {'id': '06_outro_aerial', 'label': '网上南昌', 'sub': 'oldbird.run/nanchang330000', 'dur': 3.6,
     'js': 'window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay("night"); window.__nc.setTourPhase(0.45);', 'wait': 3200, 'zoom': '1.0->1.06'},
]


def capture_stills() -> list[Path]:
    paths: list[Path] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
        )
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        page.goto('http://localhost:8088/', wait_until='domcontentloaded')
        page.wait_for_function('() => window.__nc && document.querySelector(".hud")', timeout=45000)
        page.wait_for_timeout(3500)
        # Force-hide all HUD overlays for clean cinematic 3D shots.
        page.add_style_tag(content='.hud, .hud-prompt, .toasts, .toast, .toast-stack, .announce, .event-hint { display: none !important; opacity: 0 !important; pointer-events: none !important; }')
        page.wait_for_timeout(300)

        for sc in SHOTS:
            page.evaluate(f'() => {{ {sc["js"]} }}')
            page.wait_for_timeout(sc['wait'])
            if sc.get('mount_fp'):
                page.keyboard.press('KeyE')
                page.wait_for_timeout(600)
                page.evaluate('() => window.__nc.setFirstPerson(true)')
                page.wait_for_timeout(1600)
            out = WORK / f"{sc['id']}.png"
            page.screenshot(path=str(out))
            print('captured', out.name, flush=True)
            paths.append(out)
        browser.close()
    return paths


def render_label_png(sc: dict, out: Path) -> None:
    # Crisp bottom-right title card matching the sleek showcase style.
    is_outro = sc['id'].startswith('06_')
    if is_outro:
        html = f"""<!doctype html><html><body style="margin:0;width:1920px;height:1080px;background:transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;">
        <div style="color:#fffaf0;font-size:108px;font-weight:900;letter-spacing:0.14em;text-shadow:0 12px 40px rgba(0,0,0,0.75);">{sc['label']}</div>
        <div style="margin-top:18px;color:#f2c14e;font-size:32px;font-weight:700;letter-spacing:0.12em;padding:10px 28px;border-radius:999px;background:rgba(12,24,48,0.78);border:2px solid rgba(242,193,78,0.65);">{sc['sub']}</div>
        </body></html>"""
    else:
        html = f"""<!doctype html><html><body style="margin:0;width:1920px;height:1080px;background:transparent;position:relative;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;">
        <div style="position:absolute;right:72px;bottom:64px;text-align:right;">
          <div style="color:#fffaf0;font-size:74px;font-weight:900;letter-spacing:0.08em;font-style:italic;text-shadow:0 8px 28px rgba(0,0,0,0.72);">{sc['label']}</div>
          <div style="margin-top:4px;color:#f2c14e;font-size:22px;font-weight:700;letter-spacing:0.22em;text-shadow:0 4px 16px rgba(0,0,0,0.75);">{sc['sub']}</div>
        </div>
        </body></html>"""
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={'width': 1920, 'height': 1080})
        page.set_content(html)
        page.screenshot(path=str(out), omit_background=True)
        b.close()


def build_video(stills: list[Path]) -> None:
    clips: list[Path] = []
    fps = 30
    for sc, img in zip(SHOTS, stills):
        ov = WORK / f"{sc['id']}_ov.png"
        render_label_png(sc, ov)
        dur = sc['dur']
        frames = int(dur * fps)
        z0, z1 = map(float, sc['zoom'].split('->'))
        step = (z1 - z0) / max(1, frames - 1)
        out = WORK / f"{sc['id']}.mp4"
        fade_out = max(0.2, dur - 0.4)
        vf = (
            f"[0:v]scale=1920:1080:flags=lanczos,"
            f"zoompan=z='{z0:.4f}+({step:.6f})*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s=1920x1080:fps={fps},"
            f"eq=contrast=1.06:saturation=1.14[bg];"
            f"[1:v]format=rgba,fade=t=in:st=0.1:d=0.35:alpha=1,fade=t=out:st={fade_out:.2f}:d=0.35:alpha=1[ov];"
            f"[bg][ov]overlay=0:0:shortest=1,format=yuv420p[v]"
        )
        subprocess.run([
            'ffmpeg', '-y', '-loglevel', 'error',
            '-loop', '1', '-i', str(img),
            '-loop', '1', '-t', f'{dur:.2f}', '-i', str(ov),
            '-filter_complex', vf, '-map', '[v]',
            '-t', f'{dur:.2f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
            '-pix_fmt', 'yuv420p', str(out),
        ], check=True)
        clips.append(out)
        print('built clip', out.name, flush=True)

    # Concatenate with 0.4s crossfade transitions
    xf = 0.4
    inputs = []
    for c in clips:
        inputs += ['-i', str(c)]
    chains = []
    last = '[0:v]'
    offset = SHOTS[0]['dur'] - xf
    for i in range(1, len(clips)):
        nxt = f'[v{i}]'
        chains.append(f"{last}[{i}:v]xfade=transition=fade:duration={xf}:offset={offset:.2f}{nxt}")
        last = nxt
        offset += SHOTS[i]['dur'] - xf
    total_dur = sum(s['dur'] for s in SHOTS) - xf * (len(SHOTS) - 1)
    silent = WORK / 'silent_v2.mp4'
    subprocess.run([
        'ffmpeg', '-y', '-loglevel', 'error', *inputs,
        '-filter_complex', ';'.join(chains), '-map', last,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
        str(silent),
    ], check=True)

    # Reuse the original Nanchang soundtrack from v1 promo if available.
    if V1_MP4.exists():
        af = f"afade=t=in:st=0:d=0.6,afade=t=out:st={max(0.5, total_dur - 1.4):.2f}:d=1.4"
        subprocess.run([
            'ffmpeg', '-y', '-loglevel', 'error',
            '-i', str(silent), '-ss', '4.0', '-i', str(V1_MP4),
            '-map', '0:v', '-map', '1:a',
            '-af', af, '-t', f'{total_dur:.2f}',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest',
            str(OUT_MP4),
        ], check=True)
    else:
        OUT_MP4.write_bytes(silent.read_bytes())

    # Storyboard 3x2 sheet
    subprocess.run([
        'ffmpeg', '-y', '-loglevel', 'error',
        '-i', str(stills[0]), '-i', str(stills[1]), '-i', str(stills[2]),
        '-i', str(stills[3]), '-i', str(stills[4]), '-i', str(stills[5]),
        '-filter_complex',
        '[0]scale=640:360[a];[1]scale=640:360[b];[2]scale=640:360[c];'
        '[3]scale=640:360[d];[4]scale=640:360[e];[5]scale=640:360[f];'
        '[a][b][c]hstack=3[t];[d][e][f]hstack=3[bt];[t][bt]vstack=2',
        '-frames:v', '1', '-q:v', '2', str(OUT_BOARD),
    ], check=True)
    print(f'done: {OUT_MP4} ({total_dur:.2f}s)', flush=True)


def main() -> None:
    stills = capture_stills()
    build_video(stills)


if __name__ == '__main__':
    main()
