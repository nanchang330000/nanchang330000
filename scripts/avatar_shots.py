#!/usr/bin/env python3
"""Capture close-up screenshots of the player avatar: back, side, front, and running.

Needs the Vite dev server (npx vite in web/) proxying to a running stack, plus python playwright.
Usage: python3 scripts/avatar_shots.py [base_url] [out_dir]
"""
import os
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("NC_BASE", "http://localhost:5173")).rstrip("/")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("SHOTS_DIR", "/tmp/nc-avatar-shots")
HIDE_UI = "canvas.scene-canvas ~ * { visibility: hidden !important; }"


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
        )
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="zh-CN")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE, wait_until="load", timeout=60000)
        for _ in range(60):
            page.wait_for_timeout(500)
            booted = page.evaluate(
                "() => !!document.querySelector('canvas.scene-canvas')"
                " && !!document.querySelector('.hud') && !document.body.innerText.includes('正在铺开街巷')"
            )
            if booted:
                break
        else:
            print("FAIL scene did not boot")
            return 1
        page.wait_for_timeout(800)
        page.add_style_tag(content=HIDE_UI)
        box = page.locator("canvas.scene-canvas").bounding_box()
        cx, cy = box["width"] / 2, box["height"] / 2

        page.mouse.move(cx, cy)
        for _ in range(8):
            page.mouse.wheel(0, -100)
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(OUT, "avatar-back.png"))

        def drag(dx: float) -> None:
            page.mouse.move(cx - 300, cy)
            page.mouse.down()
            for i in range(1, 25):
                page.mouse.move(cx - 300 + dx * i / 24, cy)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(250)

        drag(604)
        page.screenshot(path=os.path.join(OUT, "avatar-side.png"))
        drag(604)
        page.screenshot(path=os.path.join(OUT, "avatar-front.png"))

        page.keyboard.down("KeyW")
        page.wait_for_timeout(450)
        page.screenshot(path=os.path.join(OUT, "avatar-run.png"))
        page.keyboard.up("KeyW")
        browser.close()

    for name in ("avatar-back", "avatar-side", "avatar-front", "avatar-run"):
        path = os.path.join(OUT, name + ".png")
        print(("ok   " if os.path.exists(path) else "FAIL ") + path)
    if errors:
        print("page errors:", errors[:5])
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
