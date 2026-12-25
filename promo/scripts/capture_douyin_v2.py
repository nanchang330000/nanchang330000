#!/usr/bin/env python3
"""Capture 100% fresh 1080x1920 vertical 3D H.264 clips and UI panels for HyperFrames.

Enforces zero cache (fresh context + service_workers='block' + CDP cache disabled) and logs
actual Content-Length of loaded GLBs to prove commit 3f9de21 procedural flora assets are rendered.
"""
from __future__ import annotations

import math
import os
import shutil
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BASE_URL = os.environ.get("PROMO_BASE_URL", "http://localhost:8088")
HF_ASSETS = ROOT / "promo" / "douyin-hf" / "assets"
RAW = Path("/tmp/nc-douyin-v2/raw")
CLIPS_OUT = HF_ASSETS / "clips"
PANELS_OUT = HF_ASSETS / "panels"
STILLS_OUT = HF_ASSETS / "stills"

W, H = 1080, 1920
CAP_FPS = 20
OUT_FPS = 30
BPM = 112.0
BAR = 240.0 / BPM  # 2.142857s

CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
GPU_ARGS = [
    "--use-gl=angle",
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
    "--disk-cache-size=1",
]

HIDE_HUD_JS = """() => {
  const canvas = document.querySelector('canvas');
  if (!canvas) return;
  const keep = new Set([canvas, document.documentElement, document.body]);
  let el = canvas.parentElement;
  while (el) { keep.add(el); el = el.parentElement; }
  for (const node of document.querySelectorAll('body *')) {
    if (keep.has(node) || node.tagName === 'SCRIPT' || node.tagName === 'STYLE') continue;
    if (canvas.contains(node)) continue;
    node.style.setProperty('display', 'none', 'important');
    node.style.setProperty('visibility', 'hidden', 'important');
    node.style.setProperty('opacity', '0', 'important');
  }
}"""

RESTORE_HUD_JS = """() => {
  for (const node of document.querySelectorAll('body *')) {
    if (node.style.getPropertyPriority('display') === 'important' && node.style.display === 'none') {
      node.style.removeProperty('display');
    }
    if (node.style.getPropertyPriority('visibility') === 'important') {
      node.style.removeProperty('visibility');
    }
    if (node.style.getPropertyPriority('opacity') === 'important') {
      node.style.removeProperty('opacity');
    }
  }
}"""


def look_yaw(px: float, pz: float, tx: float, tz: float) -> float:
    return math.atan2(tx - px, tz - pz)


def ease_in_out(t: float) -> float:
    return t * t * (3.0 - 2.0 * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def encode_mp4(raw_dir: Path, dur: float, out_mp4: Path) -> None:
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error",
        "-framerate", str(CAP_FPS), "-i", str(raw_dir / "f_%04d.jpg"),
        "-vf", f"scale={W}:{H}:flags=lanczos,framerate=fps={OUT_FPS}:interp_start=0:interp_end=255:scene=100,eq=contrast=1.05:saturation=1.12,scale=out_range=tv,format=yuv420p",
        "-t", f"{dur:.4f}", "-r", str(OUT_FPS),
        "-c:v", "libx264", "-preset", "medium", "-crf", "19",
        "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-an", "-movflags", "+faststart",
        str(out_mp4),
    ], check=True)
    mb = out_mp4.stat().st_size / (1024 * 1024)
    print(f"[mp4] {out_mp4.name:20s} ({dur:.3f}s, {mb:.2f} MB)", flush=True)


def save_seq(page, name: str, dur: float, n_frames: int, step_fn, wait_ms: int = 0) -> None:
    d = RAW / name
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    for i in range(n_frames):
        u = i / max(1, n_frames - 1)
        step_fn(page, i, u)
        if wait_ms > 0:
            page.wait_for_timeout(wait_ms)
        else:
            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.screenshot(path=str(d / f"f_{i:04d}.jpg"), type="jpeg", quality=93)
    elapsed = time.time() - t0
    print(f"[cap] {name:20s} {n_frames:3d} frames in {elapsed:5.1f}s ({elapsed/n_frames*1000:.0f} ms/f)", flush=True)
    encode_mp4(d, dur, CLIPS_OUT / f"{name}.mp4")


def main() -> None:
    CLIPS_OUT.mkdir(parents=True, exist_ok=True)
    PANELS_OUT.mkdir(parents=True, exist_ok=True)
    STILLS_OUT.mkdir(parents=True, exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)

    f1 = int(round(BAR * CAP_FPS))
    f2 = int(round(BAR * 2 * CAP_FPS))
    f_tod = int(round((BAR * 2 / 3.0) * CAP_FPS))
    dur_tod = (BAR * 2.0) / 3.0

    glb_seen: dict[str, int] = {}

    with sync_playwright() as p:
        kw = dict(headless=True, args=GPU_ARGS)
        if Path(CHROME_PATH).exists():
            kw["executable_path"] = CHROME_PATH
        browser = p.chromium.launch(**kw)
        ctx = browser.new_context(
            viewport={"width": W, "height": H},
            device_scale_factor=1,
            locale="zh-CN",
            service_workers="block",
        )
        page = ctx.new_page()
        cdp = ctx.new_cdp_session(page)
        cdp.send("Network.enable")
        cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})

        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def on_resp(resp):
            clean = resp.url.split("?", 1)[0]
            if "/models/" in clean and clean.endswith(".glb"):
                cl = resp.headers.get("content-length", "0")
                glb_seen[clean.split("/")[-1]] = int(cl) if cl.isdigit() else 0

        page.on("response", on_resp)

        print(f"Loading FRESH {BASE_URL}/?desktop=1 (cache disabled, SW blocked) ...", flush=True)
        page.goto(f"{BASE_URL}/?desktop=1&v={int(time.time())}", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => !!window.__nc", timeout=60000)
        page.wait_for_timeout(4200)
        page.evaluate(HIDE_HUD_JS)

        # 1. HOOK: Tengwangge dusk push-in (shows new procedural trees, willows & planters!)
        twg_x, twg_z = 3961.8, 2432.6
        p_x, p_z = 4072.0, 2466.0
        base_yaw = look_yaw(p_x, p_z, twg_x, twg_z)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo({p_x}, {p_z}); window.__nc.setView({base_yaw + 0.08:.4f}, 0.04, 30);")
        page.wait_for_timeout(3800)
        page.evaluate(HIDE_HUD_JS)

        # Fresh cover still (night)
        page.evaluate(f"window.__nc.setTimeOfDay('night'); window.__nc.setView({base_yaw:.4f}, 0.04, 26);")
        page.wait_for_timeout(900)
        page.evaluate(HIDE_HUD_JS)
        page.screenshot(path=str(STILLS_OUT / "cover_twg_night.png"), type="png")

        # Return to dusk for hook motion
        page.evaluate(f"window.__nc.setTimeOfDay('dusk'); window.__nc.setView({base_yaw + 0.08:.4f}, 0.04, 30);")
        page.wait_for_timeout(500)

        def step_hook(pg, i, u):
            e = ease_in_out(u)
            pg.evaluate(f"window.__nc.setView({lerp(base_yaw + 0.09, base_yaw - 0.02, e):.4f}, {lerp(0.04, 0.06, e):.4f}, {lerp(30.0, 21.0, e):.2f});")

        save_seq(page, "01_hook", BAR * 2, f2, step_hook)

        # 2. AERIAL: Ganjiang River & viaducts dusk flyover
        page.evaluate("window.__nc.setTimeOfDay('dusk'); window.__nc.setTourPhase(0.35);")
        page.wait_for_timeout(2800)
        page.evaluate(HIDE_HUD_JS)

        def step_aerial(pg, i, u):
            pg.evaluate(f"window.__nc.setTourPhase({lerp(0.35, 0.455, ease_in_out(u)):.5f});")

        save_seq(page, "02_aerial", BAR * 2, f2, step_aerial)

        # 3. TENGWANGGE DAY -> DUSK -> NIGHT triple flash
        page.evaluate(f"window.__nc.stopTour(); window.__nc.teleportTo({p_x}, {p_z}); window.__nc.setView({base_yaw:.4f}, 0.045, 26); window.__nc.setTimeOfDay('day');")
        page.wait_for_timeout(2500)
        page.evaluate(HIDE_HUD_JS)
        for idx, tod in enumerate(("day", "dusk", "night")):
            page.evaluate(f"window.__nc.setTimeOfDay('{tod}');")
            page.wait_for_timeout(500)
            page.evaluate(HIDE_HUD_JS)
            ds = lerp(27.0, 22.5, idx / 3.0)
            de = lerp(27.0, 21.0, (idx + 1) / 3.0)

            def make_tod(a, b):
                return lambda pg, i, u: pg.evaluate(f"window.__nc.setView({base_yaw:.4f}, 0.045, {lerp(a, b, u):.2f});")

            save_seq(page, f"03_tod_{tod}", dur_tod, f_tod, make_tod(ds, de))

        # 4. GREENLAND 303 NIGHT ORBIT
        page.evaluate("window.__nc.setTimeOfDay('night'); window.__nc.setTourPhase(0.155);")
        page.wait_for_timeout(3000)
        page.evaluate(HIDE_HUD_JS)

        def step_gl(pg, i, u):
            pg.evaluate(f"window.__nc.setTourPhase({lerp(0.155, 0.205, ease_in_out(u)):.5f});")

        save_seq(page, "04_greenland", BAR, f1, step_gl)

        # 5. NANCHANG STAR DUSK
        st_x, st_z = 1056.5, 5330.0
        st_yaw = look_yaw(st_x, st_z, 1056.5, 5170.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo({st_x}, {st_z}); window.__nc.setView({st_yaw:.4f}, 0.04, 40);")
        page.wait_for_timeout(3000)
        page.evaluate(HIDE_HUD_JS)

        def step_star(pg, i, u):
            pg.evaluate(f"window.__nc.setView({lerp(st_yaw - 0.08, st_yaw + 0.08, ease_in_out(u)):.4f}, 0.04, {lerp(40.0, 35.0, u):.2f});")

        save_seq(page, "05_star", BAR, f1, step_star)

        # 6. SHENGJINTA NIGHT (new procedural courtyard flora!)
        sj_x, sj_z = 5848.1, 4700.0
        sj_yaw = look_yaw(sj_x, sj_z, 5848.1, 4629.0)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({sj_x}, {sj_z}); window.__nc.setView({sj_yaw:.4f}, 0.04, 34);")
        page.wait_for_timeout(3200)
        page.evaluate(HIDE_HUD_JS)

        def step_sjt(pg, i, u):
            pg.evaluate(f"window.__nc.setView({lerp(sj_yaw + 0.12, sj_yaw - 0.10, ease_in_out(u)):.4f}, 0.04, {lerp(34.5, 29.0, u):.2f});")

        save_seq(page, "06_shengjinta", BAR, f1, step_sjt)

        # 7. WANSHOUGONG NIGHT (step past outer lawn/bush straight into red lantern archway)
        ws_x, ws_z = 4581.9, 3201.0
        ws_yaw = look_yaw(ws_x, ws_z, 4581.9, 3173.5)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({ws_x}, {ws_z}); window.__nc.setView({ws_yaw:.4f}, 0.05, 13);")
        page.wait_for_timeout(3000)
        page.evaluate(HIDE_HUD_JS)

        def step_wsg(pg, i, u):
            pg.evaluate(f"window.__nc.setView({ws_yaw:.4f}, 0.05, {lerp(13.5, 8.5, ease_in_out(u)):.2f});")

        save_seq(page, "07_wanshougong", BAR, f1, step_wsg)

        # 8. QIUSHUI SQUARE WATERFRONT FIREWORKS (unobstructed over 2540, 2240)
        px, pz = 2288.0, 2240.0
        fw_base = look_yaw(px, pz, 2540.0, 2240.0)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({px}, {pz}); window.__nc.setView({fw_base:.4f}, 0.04, 15); window.__nc.previewFireworks(25);")
        page.wait_for_timeout(3200)
        page.evaluate(HIDE_HUD_JS)

        def step_fw(pg, i, u):
            yaw = fw_base - 0.14 + u * 0.28
            pitch = 0.04 + 0.015 * math.sin(u * math.pi)
            pg.evaluate(f"window.__nc.setView({yaw:.4f}, {pitch:.4f}, {16.0 - u * 2.5:.2f});")

        save_seq(page, "08_fireworks", BAR * 2, f2, step_fw, wait_ms=30)

        # 9. BAYI BRIDGE CROSSING (clean forward run, no teleport ring)
        br_yaw = math.atan2(3088.4 - 4761.4, 644.9 - 1644.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo(4140, 1274); window.__nc.setView({br_yaw:.4f}, 0.09, 10.5);")
        page.wait_for_timeout(2500)
        page.evaluate(HIDE_HUD_JS)
        page.keyboard.down("Shift")
        page.keyboard.down("KeyW")
        try:
            def step_bridge(pg, i, u):
                pg.evaluate(f"window.__nc.setView({br_yaw + math.sin(u * math.pi) * 0.03:.4f}, 0.085, 10.5);")
            save_seq(page, "09_bridge_ride", BAR * 2, f2, step_bridge, wait_ms=20)
        finally:
            page.keyboard.up("KeyW")
            page.keyboard.up("Shift")

        # 10. FRESH BAYI SQUARE NIGHT BG (clean offset away from lamp) + FRESH UI PANELS
        by_x, by_z = 6314.0, 3240.0
        by_yaw = look_yaw(by_x, by_z, 6301.7, 3194.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({by_x}, {by_z}); window.__nc.setView({by_yaw:.4f}, 0.04, 24);")
        page.wait_for_timeout(2800)
        page.evaluate(HIDE_HUD_JS)
        page.screenshot(path=str(STILLS_OUT / "ui_bg_bayi.jpg"), type="jpeg", quality=92)

        page.evaluate(RESTORE_HUD_JS)
        page.wait_for_timeout(400)
        for fname, pid, selector in [
            ("map", "map", ".map-panel, .panel, .sheet, [role='dialog']"),
            ("journal", "journal", ".journal-panel, .panel, .sheet, [role='dialog']"),
            ("resident", "resident", ".resident-panel, .panel, .sheet, [role='dialog']"),
        ]:
            page.evaluate(f"window.__nc.openPanel('{pid}')")
            page.wait_for_timeout(1200)
            if pid == "resident":
                btn = page.locator("button:has-text('校服'), button:has-text('形象'), button:has-text('试穿')").first
                if btn.count() > 0:
                    try:
                        btn.click(timeout=1500)
                        page.wait_for_timeout(900)
                    except Exception:
                        pass
            el = page.locator(selector).first
            out = PANELS_OUT / f"{fname}.png"
            try:
                if el.count() > 0 and el.is_visible():
                    el.screenshot(path=str(out))
                else:
                    page.screenshot(path=str(out))
            except Exception:
                page.screenshot(path=str(out))
            print(f"[panel] {out.name}", flush=True)
            page.evaluate("window.__nc.openPanel('')")
            page.wait_for_timeout(250)

        browser.close()

    print("\n=== GLB BYTE SIZES VERIFIED LIVE ===")
    for k in sorted(glb_seen):
        disk = (ROOT / "web" / "public" / "models" / k).stat().st_size if (ROOT / "web" / "public" / "models" / k).exists() else -1
        match = "OK" if glb_seen[k] == disk else f"MISMATCH(disk={disk})"
        print(f"  {k:26s}: {glb_seen[k]:9d} B  [{match}]")
    if errors:
        print(f"\nWARNING: {len(errors)} page errors:")
        for e in errors[:5]:
            print("  -", e)
    else:
        print("\nZERO page errors!")


if __name__ == "__main__":
    main()
