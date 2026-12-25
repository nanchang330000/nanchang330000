#!/usr/bin/env python3
"""Capture live 1080x1920 vertical 3D motion clips and real UI panels for the Douyin promo.

Captures from the running local stack (http://localhost:8088 by default) using system
Google Chrome with Metal WebGL acceleration. Every clip duration is locked to exact
musical bars at 112 BPM (1 bar = 2.142857s).
"""
from __future__ import annotations

import math
import os
import shutil
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("PROMO_BASE_URL", "http://localhost:8088")
WORK = Path(os.environ.get("PROMO_DY_WORK", "/tmp/nc-douyin"))
CLIPS_RAW = WORK / "raw_clips"
PANELS_DIR = WORK / "panels"
STILLS_DIR = WORK / "stills"

W, H = 1080, 1920
CAP_FPS = 20
BPM = 112.0
BAR = 240.0 / BPM  # 2.142857s

CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
GPU_ARGS = [
    "--use-gl=angle",
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
]

# Aggressive DOM HUD hiding: hide every element NOT containing or contained by the WebGL canvas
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


def save_seq(page, clip_name: str, n_frames: int, step_fn, wait_between_ms: int = 0) -> Path:
    d = CLIPS_RAW / clip_name
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    for i in range(n_frames):
        u = i / max(1, n_frames - 1)
        step_fn(page, i, u)
        if wait_between_ms > 0:
            page.wait_for_timeout(wait_between_ms)
        else:
            # Ensure browser renders one fresh frame after camera move
            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.screenshot(path=str(d / f"f_{i:04d}.jpg"), type="jpeg", quality=92)
    elapsed = time.time() - t0
    print(f"[clip] {clip_name:18s}: {n_frames:3d} frames in {elapsed:5.1f}s ({elapsed/n_frames*1000:.0f} ms/frame)", flush=True)
    return d


def capture_all() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    CLIPS_RAW.mkdir(parents=True, exist_ok=True)
    PANELS_DIR.mkdir(parents=True, exist_ok=True)
    STILLS_DIR.mkdir(parents=True, exist_ok=True)

    f1 = int(round(BAR * CAP_FPS))        # 1 bar = 43 frames
    f2 = int(round(BAR * 2 * CAP_FPS))    # 2 bars = 86 frames
    f_tod = int(round((BAR * 2 / 3.0) * CAP_FPS))  # 1/3 of 2 bars = 29 frames

    with sync_playwright() as p:
        launch_kwargs = dict(headless=True, args=GPU_ARGS)
        if Path(CHROME_PATH).exists():
            launch_kwargs["executable_path"] = CHROME_PATH
        browser = p.chromium.launch(**launch_kwargs)
        ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1, locale="zh-CN")
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        print(f"Loading {BASE_URL}/?desktop=1 ...", flush=True)
        page.goto(f"{BASE_URL}/?desktop=1", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => !!window.__nc", timeout=60000)
        page.wait_for_timeout(3800)

        # Hide HUD completely for clean cinematic 3D captures
        page.evaluate(HIDE_HUD_JS)

        # ------------------------------------------------------------------
        # 1. HOOK (Bars 0-1, 4.29s): Tengwangge dusk -> slow dramatic push-in
        # ------------------------------------------------------------------
        twg_x, twg_z = 3961.8, 2432.6
        p_x, p_z = 4072.0, 2466.0
        base_yaw = look_yaw(p_x, p_z, twg_x, twg_z)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo({p_x}, {p_z}); window.__nc.setView({base_yaw + 0.08:.4f}, 0.04, 28);")
        page.wait_for_timeout(3000)
        page.evaluate(HIDE_HUD_JS)
        # Save a crisp night cover still too while Tengwangge tiles are hot in memory
        page.evaluate(f"window.__nc.setTimeOfDay('night'); window.__nc.setView({base_yaw:.4f}, 0.04, 24);")
        page.wait_for_timeout(700)
        page.evaluate(HIDE_HUD_JS)
        page.screenshot(path=str(STILLS_DIR / "cover_twg_night.png"), type="png")
        page.evaluate(f"window.__nc.setTimeOfDay('dusk'); window.__nc.setView({base_yaw + 0.08:.4f}, 0.04, 28);")
        page.wait_for_timeout(400)

        def step_hook(pg, i, u):
            e = ease_in_out(u)
            yaw = lerp(base_yaw + 0.09, base_yaw - 0.02, e)
            dist = lerp(28.0, 19.5, e)
            pitch = lerp(0.045, 0.065, e)
            pg.evaluate(f"window.__nc.setView({yaw:.4f}, {pitch:.4f}, {dist:.2f});")

        save_seq(page, "01_hook", f2, step_hook)

        # ------------------------------------------------------------------
        # 2. DROP 1 (Bars 2-3, 4.29s): Aerial Ganjiang River & viaducts at dusk
        # ------------------------------------------------------------------
        page.evaluate("window.__nc.setTimeOfDay('dusk'); window.__nc.setTourPhase(0.35);")
        page.wait_for_timeout(2400)
        page.evaluate(HIDE_HUD_JS)

        def step_aerial(pg, i, u):
            t = lerp(0.35, 0.455, ease_in_out(u))
            pg.evaluate(f"window.__nc.setTourPhase({t:.5f});")

        save_seq(page, "02_aerial", f2, step_aerial)

        # ------------------------------------------------------------------
        # 3. TENGWANGGE DAY -> DUSK -> NIGHT TRIPLE FLASH (Bars 4-5, 4.29s)
        # ------------------------------------------------------------------
        page.evaluate(f"window.__nc.stopTour(); window.__nc.teleportTo({p_x}, {p_z}); window.__nc.setView({base_yaw:.4f}, 0.045, 25); window.__nc.setTimeOfDay('day');")
        page.wait_for_timeout(2200)
        page.evaluate(HIDE_HUD_JS)
        for idx, tod in enumerate(("day", "dusk", "night")):
            page.evaluate(f"window.__nc.setTimeOfDay('{tod}');")
            page.wait_for_timeout(450)
            page.evaluate(HIDE_HUD_JS)
            d_start = lerp(26.0, 22.0, idx / 3.0)
            d_end = lerp(26.0, 20.5, (idx + 1) / 3.0)

            def make_tod_step(ds, de):
                def _s(pg, i, u):
                    pg.evaluate(f"window.__nc.setView({base_yaw:.4f}, 0.045, {lerp(ds, de, u):.2f});")
                return _s

            save_seq(page, f"03_tod_{tod}", f_tod, make_tod_step(d_start, d_end))

        # ------------------------------------------------------------------
        # 4. GREENLAND 303 NIGHT ORBIT (Bar 6, 2.14s)
        # ------------------------------------------------------------------
        page.evaluate("window.__nc.setTimeOfDay('night'); window.__nc.setTourPhase(0.155);")
        page.wait_for_timeout(2600)
        page.evaluate(HIDE_HUD_JS)
        # Also grab clean cover option of Greenland 303
        page.screenshot(path=str(STILLS_DIR / "cover_greenland_night.png"), type="png")

        def step_greenland(pg, i, u):
            t = lerp(0.155, 0.205, ease_in_out(u))
            pg.evaluate(f"window.__nc.setTourPhase({t:.5f});")

        save_seq(page, "04_greenland", f1, step_greenland)

        # ------------------------------------------------------------------
        # 5. NANCHANG STAR ROTATING WHEEL (Bar 7, 2.14s)
        # ------------------------------------------------------------------
        st_x, st_z = 1056.5, 5330.0
        st_yaw = look_yaw(st_x, st_z, 1056.5, 5170.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo({st_x}, {st_z}); window.__nc.setView({st_yaw:.4f}, 0.04, 40);")
        page.wait_for_timeout(2800)
        page.evaluate(HIDE_HUD_JS)

        def step_star(pg, i, u):
            yaw = lerp(st_yaw - 0.08, st_yaw + 0.08, ease_in_out(u))
            pg.evaluate(f"window.__nc.setView({yaw:.4f}, 0.04, {lerp(40.0, 35.0, u):.2f});")

        save_seq(page, "05_star", f1, step_star)

        # ------------------------------------------------------------------
        # 6. SHENGJINTA NIGHT (Bar 8, 2.14s)
        # ------------------------------------------------------------------
        sj_x, sj_z = 5848.1, 4700.0
        sj_yaw = look_yaw(sj_x, sj_z, 5848.1, 4629.0)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({sj_x}, {sj_z}); window.__nc.setView({sj_yaw:.4f}, 0.04, 34);")
        page.wait_for_timeout(2800)
        page.evaluate(HIDE_HUD_JS)

        def step_sjt(pg, i, u):
            yaw = lerp(sj_yaw + 0.12, sj_yaw - 0.10, ease_in_out(u))
            pg.evaluate(f"window.__nc.setView({yaw:.4f}, 0.04, {lerp(34.5, 29.0, u):.2f});")

        save_seq(page, "06_shengjinta", f1, step_sjt)

        # ------------------------------------------------------------------
        # 7. WANSHOUGONG NIGHT (Bar 9, 2.14s)
        # ------------------------------------------------------------------
        ws_x, ws_z = 4581.9, 3213.0
        ws_yaw = look_yaw(ws_x, ws_z, 4581.9, 3173.5)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({ws_x}, {ws_z}); window.__nc.setView({ws_yaw:.4f}, 0.04, 18);")
        page.wait_for_timeout(2800)
        page.evaluate(HIDE_HUD_JS)

        def step_wsg(pg, i, u):
            dist = lerp(19.0, 11.5, ease_in_out(u))
            pg.evaluate(f"window.__nc.setView({ws_yaw:.4f}, {lerp(0.05, 0.04, u):.4f}, {dist:.2f});")

        save_seq(page, "07_wanshougong", f1, step_wsg)

        # ------------------------------------------------------------------
        # 8. QIUSHUI SQUARE FIREWORKS CLIMAX (Bars 10-11, 4.29s)
        # ------------------------------------------------------------------
        page.evaluate("window.__nc.setTimeOfDay('night'); window.__nc.setTourPhase(0.985); window.__nc.previewFireworks(14);")
        page.wait_for_timeout(2200)
        page.evaluate(HIDE_HUD_JS)

        def step_fw(pg, i, u):
            t = (0.985 + u * 0.032) % 1.0
            pg.evaluate(f"window.__nc.setTourPhase({t:.5f});")

        # Keep real-time ~45ms spacing so fireworks actually rise, burst & shimmer across the frames!
        save_seq(page, "08_fireworks", f2, step_fw, wait_between_ms=25)

        # ------------------------------------------------------------------
        # 9. BAYI BRIDGE CROSSING RIDE (Bars 12-13, 4.29s)
        # ------------------------------------------------------------------
        br_yaw = math.atan2(3088.4 - 4761.4, 644.9 - 1644.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('dusk'); window.__nc.teleportTo(4120, 1262); window.__nc.setView({br_yaw:.4f}, 0.08, 12);")
        page.wait_for_timeout(2400)
        page.evaluate(HIDE_HUD_JS)

        def step_bridge(pg, i, u):
            x = lerp(4140.0, 3970.0, u)
            z = lerp(1274.0, 1172.0, u)
            yaw = br_yaw + math.sin(u * math.pi) * 0.04
            pg.evaluate(f"window.__nc.teleportTo({x:.2f}, {z:.2f}); window.__nc.setView({yaw:.4f}, 0.075, 11.5);")

        save_seq(page, "09_bridge_ride", f2, step_bridge)

        # ------------------------------------------------------------------
        # 10. UI BACKGROUND (Bayi Square dusk) + REAL UI PANELS
        # ------------------------------------------------------------------
        by_x, by_z = 6309.0, 3240.0
        by_yaw = look_yaw(by_x, by_z, 6301.7, 3194.6)
        page.evaluate(f"window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo({by_x}, {by_z}); window.__nc.setView({by_yaw:.4f}, 0.04, 24);")
        page.wait_for_timeout(2400)
        page.evaluate(HIDE_HUD_JS)
        page.screenshot(path=str(STILLS_DIR / "ui_bg_bayi.jpg"), type="jpeg", quality=90)

        # Restore HUD so we can capture real in-game panels!
        page.evaluate(RESTORE_HUD_JS)
        page.wait_for_timeout(400)

        panel_specs = [
            ("map", "map", ".map-panel, .panel, .sheet, [role='dialog']"),
            ("journal", "journal", ".journal-panel, .panel, .sheet, [role='dialog']"),
            ("resident", "resident", ".resident-panel, .panel, .sheet, [role='dialog']"),
        ]
        for fname, pid, selector in panel_specs:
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
            out = PANELS_DIR / f"{fname}.png"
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

    if errors:
        print(f"WARNING: {len(errors)} page errors observed:")
        for e in errors[:5]:
            print("  -", e)
    else:
        print("ZERO page errors observed!")


if __name__ == "__main__":
    capture_all()
