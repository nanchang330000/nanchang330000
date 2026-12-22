#!/usr/bin/env python3
"""Screenshot gallery of every page, panel, and overlay in the web client.

Needs the Vite dev server (default http://localhost:5173) proxying to a running stack,
and python playwright with chromium.
Usage: python3 scripts/ui_gallery.py [base_url] [out_dir]
"""
import os
import sys
import time

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("NC_BASE", "http://localhost:5173")).rstrip("/")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("SHOTS_DIR", "/tmp/nc-ui-gallery")
GPU = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]


def wait_boot(page, timeout_s: int = 40) -> bool:
    for _ in range(timeout_s * 2):
        page.wait_for_timeout(500)
        if page.evaluate(
            "() => !!document.querySelector('canvas.scene-canvas')"
            " && !!document.querySelector('.hud') && !document.body.innerText.includes('正在铺开街巷')"
        ):
            page.wait_for_timeout(900)
            return True
    return False


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    stamp = str(int(time.time()))[-6:]
    errors: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=GPU)

        # ---- splash ----
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN")
        page = ctx.new_page()
        page.route("**/api/v1/meta", lambda route: (time.sleep(1.2), route.continue_()))
        page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(500)
        page.screenshot(path=f"{OUT}/splash-loading.png")
        page.unroute("**/api/v1/meta")
        if not wait_boot(page):
            print("FAIL boot")
            return 1
        page.screenshot(path=f"{OUT}/hud-guest.png")
        page.on("pageerror", lambda e: errors.append(str(e)))

        def shot(name: str) -> None:
            page.wait_for_timeout(260)
            page.screenshot(path=f"{OUT}/{name}.png")

        def close() -> None:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(320)

        # ---- register flow ----
        page.locator(".dock-cta").click()
        shot("resident-guest")
        page.locator(".panel button", has_text="注册 / 登录领居民证").first.click()
        shot("auth-register")
        fields = page.locator(".panel form .field input")
        fields.nth(0).fill(f"gal_{stamp}")
        fields.nth(1).fill(f"界面{stamp[-4:]}")
        fields.nth(2).fill("Gallery123456")
        page.locator(".panel button[type=submit]").click()
        page.wait_for_timeout(1600)
        shot("hud-resident")

        # ---- dock panels ----
        for label, name in [("地图", "map"), ("任务", "quests"), ("护照", "passport"),
                            ("排行", "leaderboard"), ("车库", "shop"), ("设置", "settings"),
                            ("居民证", "resident")]:
            page.locator(".dock button", has_text=label).first.click()
            page.wait_for_timeout(700)
            shot(name)
            if name == "settings" and page.locator(".panel .check").count():
                page.locator(".panel .check").first.click()
                page.wait_for_timeout(150)
                shot("settings-toggled")
                page.locator(".panel .check").first.click()
            close()

        if page.locator(".calendar-card").count() > 0:
            page.locator(".calendar-card").first.click()
            shot("calendar")
            close()

        # ---- in-world panels via the automation seam ----
        def open_panel(panel: str, payload_js: str) -> None:
            page.evaluate(
                "(args) => { const c = document.querySelector('canvas.scene-canvas');"
                " const st = c.__vueParentComponent.setupState;"
                " const payload = (new Function('st', 'return ' + args.payload))(st);"
                " st.openPanel(args.panel, payload); }",
                {"panel": panel, "payload": payload_js},
            )
            page.wait_for_timeout(500)

        lm = "st.store.content.landmarks.find((x) => x.id === 'lm_tengwangge')"
        open_panel("info", "{ subtitle: '地标 · 滕王阁', title: '滕王阁', body: st.store.content.landmarks[0].poi_text, tags: ['江南三大名楼', '诗词盖章'] }")
        shot("info")
        close()
        open_panel("dignity", f"{{ zoneId: st.store.content.dignity_content[0].zone_id, landmark: {lm} }}")
        shot("dignity")
        close()
        open_panel("report", "{ targetId: 'p_demo', targetNickname: '隔壁居民' }")
        shot("report")
        close()

        open_panel("poem", f"{{ landmark: {lm} }}")
        shot("poem-question")
        for _ in range(3):
            page.locator(".panel .list-item").first.click()
            page.wait_for_timeout(350)
        page.wait_for_timeout(700)
        shot("poem-result")
        close()

        open_panel("metro", "({ station: st.store.content.metro.stations.find((x) => x.rideable) })")
        shot("metro-choose")
        page.locator(".panel .btn.jade").first.click()
        shot("metro-waiting")
        page.locator(".panel button", has_text="跳过动画").click()
        page.wait_for_timeout(450)
        shot("metro-riding")
        close()

        open_panel("cruise", "({ cruise: st.store.content.cruises[0], dock: st.store.content.cruises[0].docks.find((d) => st.store.content.cruises[0].segments.some((s) => s.from === d.id)) })")
        shot("cruise-choose")
        page.locator(".panel .btn.jade").first.click()
        shot("cruise-waiting")
        page.locator(".panel button", has_text="跳过动画").click()
        page.wait_for_timeout(450)
        shot("cruise-riding")
        close()

        open_panel("minigame", "({ stall: st.store.content.early_stalls[0] })")
        shot("minigame-intro")
        page.locator(".panel button", has_text="开火").click()
        page.wait_for_selector(".minigame-stage", timeout=10000)
        page.wait_for_timeout(1100)
        shot("minigame-playing")
        if os.environ.get("CAPTURE_RESULTS") == "1":
            page.wait_for_selector(".mg-result", timeout=36000)
            page.wait_for_timeout(300)
            shot("minigame-result")
        close()

        open_panel("stall", "({ market: st.store.content.night_markets[0] })")
        shot("stall-intro")
        page.locator(".panel button", has_text="支摊").click()
        page.wait_for_selector(".minigame-stage", timeout=10000)
        page.wait_for_timeout(1000)
        shot("stall-playing")
        if os.environ.get("CAPTURE_RESULTS") == "1":
            page.wait_for_selector(".mg-result", timeout=30000)
            page.wait_for_timeout(300)
            shot("stall-result")
        close()

        # ---- toast + hud narrow ----
        page.evaluate("() => { const st = document.querySelector('canvas.scene-canvas').__vueParentComponent.setupState; st.store.toast('已设为带路目标：滕王阁', 'info'); }")
        page.wait_for_timeout(150)
        shot("toast")
        ctx.close()

        # ---- mobile ----
        mctx = browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=2,
            is_mobile=True, has_touch=True, locale="zh-CN",
        )
        m = mctx.new_page()
        m.on("pageerror", lambda e: errors.append("mobile: " + str(e)))
        m.goto(BASE, wait_until="load", timeout=60000)
        m.wait_for_timeout(2200)
        m.screenshot(path=f"{OUT}/mobile-guide.png")
        if m.locator(".mg-quick button", has_text="十桥护照").count():
            m.locator(".mg-quick button", has_text="十桥护照").click()
            m.wait_for_timeout(600)
            m.screenshot(path=f"{OUT}/mobile-passport.png")
            m.locator(".panel-close").first.click()
            m.wait_for_timeout(300)
            m.locator(".mg-quick button").first.click()
            m.wait_for_timeout(600)
            m.screenshot(path=f"{OUT}/mobile-resident.png")
        mctx.close()
        browser.close()

    names = sorted(f[:-4] for f in os.listdir(OUT) if f.endswith(".png"))
    print(f"captured {len(names)} screenshots in {OUT}")
    for n in names:
        print("  " + n)
    if errors:
        print("page errors:", errors[:5])
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
