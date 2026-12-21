#!/usr/bin/env python3
"""Capture real game footage, UI panel stills, and mobile guide for the promo video.

Requires the local stack on :8088 and the Vite dev server on :5173.
Outputs raw WebM clips and PNG screenshots under $PROMO_BUILD (default /tmp/nc-promo-build).
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BUILD = Path(os.environ.get("PROMO_BUILD", "/tmp/nc-promo-build"))
RAW = BUILD / "raw"
SCREENS = BUILD / "screens"
BASE = os.environ.get("PROMO_BASE", "http://127.0.0.1:5173")
GPU = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]
W, H = 1920, 1080
STAMP = str(int(time.time()))[-6:]

CONTENT = json.loads((ROOT / "content" / "content.json").read_text(encoding="utf-8"))
CRUISE = CONTENT["cruises"][0]


def wait_boot(page, timeout_ms: int = 60000) -> None:
    page.wait_for_function(
        "() => !!document.querySelector('canvas.scene-canvas') && !document.body.innerText.includes('正在铺开赣江两岸')",
        timeout=timeout_ms,
    )
    page.wait_for_timeout(1100)


def register(ctx, tag: str) -> None:
    username = f"p{STAMP}{tag[:7]}"
    resp = ctx.request.post(
        BASE + "/api/v1/auth/register",
        data={"username": username, "password": "PromoVideo123456", "nickname": "洪城漫游者"},
    )
    if not resp.ok:
        print(f"warn: register {username} -> {resp.status} {resp.text()[:120]}", file=sys.stderr)


def new_video_context(browser):
    return browser.new_context(
        viewport={"width": W, "height": H},
        record_video_dir=str(RAW),
        record_video_size={"width": W, "height": H},
        locale="zh-CN",
    )


def run_scene(browser, name: str, setup, action, login: str | None = None) -> None:
    ctx = new_video_context(browser)
    try:
        if login:
            register(ctx, login)
        page = ctx.new_page()
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
        wait_boot(page)
        setup(page)
        page.wait_for_timeout(700)
        t0 = time.time()
        action(page)
        elapsed = time.time() - t0
        # Give the recorder a couple of frames after the action and stop.
        page.wait_for_timeout(120)
        path = page.video.path()
        ctx.close()
        meta = {"raw": str(path), "action_s": round(elapsed, 2)}
        (RAW / f"{name}.json").write_text(json.dumps(meta), encoding="utf-8")
        os.replace(path, RAW / f"{name}.webm")
        print(f"recorded {name}: action={elapsed:.2f}s -> {name}.webm", flush=True)
    finally:
        try:
            ctx.close()
        except Exception:
            pass


def hide_hud(page):
    page.evaluate("() => { const h = document.querySelector('.hud'); if (h) h.style.display = 'none'; }")


def clean_hud(page):
    page.add_style_tag(content=".hud-prompt, .hud-keybar { display: none !important; }")


def record_splash(browser) -> None:
    ctx = new_video_context(browser)
    page = ctx.new_page()
    page.add_init_script(
        """(() => { const orig = window.fetch.bind(window);
          window.fetch = (input, init) => { const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (url.includes('/api/v1/guest')) return new Promise(() => {}); return orig(input, init); }; })();"""
    )
    page.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("() => { const el = document.querySelector('.game-splash'); return el && getComputedStyle(el).opacity === '1' && document.querySelector('.gs-percent b')?.textContent === '64'; }", timeout=30000)
    page.wait_for_timeout(600)
    t0 = time.time()
    page.wait_for_timeout(3200)
    elapsed = time.time() - t0
    path = page.video.path()
    ctx.close()
    os.replace(path, RAW / "splash.webm")
    (RAW / "splash.json").write_text(json.dumps({"raw": str(RAW / "splash.webm"), "action_s": round(elapsed, 2)}), encoding="utf-8")
    print(f"recorded splash: {elapsed:.2f}s", flush=True)


def capture_screens(browser) -> None:
    profile = {
        "account": {"id": "11111111-1111-1111-1111-111111111111", "username": "promo_demo", "status": "active", "created_at": "2026-12-21T00:00:00Z"},
        "resident": {"resident_no": "360113261234561", "nickname": "洪城漫游者", "title_id": "title_new_nanchang", "uniform_id": "uniform_ncu", "area_code": "360113", "created_at": "2026-12-21T00:00:00Z"},
        "wallet": {"balance": 120}, "stamps": ["stamp_qiushui", "stamp_bayidaqiao"], "quests": ["q_downstairs", "q_first_stamp"],
        "alumni_checkins": ["uniform_ncu"],
        "save": {"revision": 1, "state": {"schema_version": 1, "tutorial": {"step": "q_downstairs", "seen_hints": []}, "home": {"apartment_id": "apt_1802"}, "inventory": {"vehicles": ["vh_ebike_shared"], "uniforms": ["uniform_ncu"], "apartments": ["apt_1802"], "active_vehicle": "vh_ebike_shared", "active_uniform": "uniform_ncu"}, "settings": {"quality": "auto", "music": True, "ambient": True, "voice": True}}},
        "best_scores": {"mg_breakfast": 95},
    }
    coupon = lambda i, n, m, r, owned, claimed, sp: {"id": i, "name": n, "merchant": m, "intro": "凭券兑换补贴", "reward": r, "owned": owned, "claimed": claimed, "source_pass": sp}
    passes = {"passes": [
        {"id": "pass_ganjiang", "name": "赣江一江两岸套票", "intro": "含滕王阁号游船立减券与夜市小吃券，适合第一次进城的居民。", "price": 30, "owned": True, "coupons": [coupon("coupon_cruise_5", "游船立减券", "滕王阁号游船", 5, True, False, "pass_ganjiang"), coupon("coupon_night_5", "夜市小吃券", "蛤蟆街夜市", 5, True, True, "pass_ganjiang")]},
        {"id": "pass_oldtown", "name": "老城烟火套票", "intro": "含过早摊拌粉券与万寿宫茶饮券，沿着老城街巷慢慢逛。", "price": 20, "owned": False, "coupons": [coupon("coupon_breakfast_3", "拌粉早餐券", "老城过早摊", 3, False, False, ""), coupon("coupon_wanshou_3", "万寿宫茶饮券", "万寿宫街区", 3, False, False, "")]},
    ], "coupons": []}
    mails = {"mails": [
        {"id": "m1", "title": "欢迎来到网上南昌", "body": "这是一封城主来信。\n随信附上 20 洪城币，记得去信箱领取。", "coins": 20, "created_at": "2026-12-21T10:00:00Z", "claimed": False, "claimed_at": None, "reward": 0},
        {"id": "m2", "title": "冬季联赛开赛", "body": "任务、印章、小游戏与游船收益都会计入赛季积分。", "coins": 0, "created_at": "2026-12-20T10:00:00Z", "claimed": True, "claimed_at": "2026-12-20T12:00:00Z", "reward": 0},
    ]}
    overview = {"friends": [
        {"id": "f1", "nickname": "秋水阿青", "resident_no": "360113260000111", "uniform_id": "uniform_ncu", "school_name": "南昌大学", "online": True, "unread": 1, "last_message": "晚上去秋水广场看喷泉吗", "last_message_at": "2026-12-21T12:00:00Z"},
        {"id": "f2", "nickname": "滕王阁小周", "resident_no": "360102260000222", "uniform_id": "uniform_jxnu", "school_name": "江西师范大学", "online": False, "unread": 0, "last_message": "明天带你去逛万寿宫", "last_message_at": "2026-12-20T12:00:00Z"},
    ], "incoming": [{"id": "r1", "created_at": "2026-12-21T11:00:00Z", "from": {"id": "f3", "nickname": "绳金塔阿昌", "resident_no": "360103260000333"}}], "outgoing": [], "ride_invite": None, "active_ride": None}
    league = {"season": {"id": "s1", "name": "洪城冬季校园联赛", "starts_at": "2026-12-21T00:00:00Z", "ends_at": "2027-03-21T00:00:00Z"}, "teams": [
        {"rank": 1, "uniform_id": "uniform_ncu", "school_name": "南昌大学", "palette": ["#0f7a6a", "#f2c14e", "#f4f0e6"], "points": 320, "members": 18},
        {"rank": 2, "uniform_id": "uniform_jxnu", "school_name": "江西师范大学", "palette": ["#2f62c9", "#f4f0e6"], "points": 285, "members": 15},
        {"rank": 3, "uniform_id": "uniform_jxufe", "school_name": "江西财经大学", "palette": ["#c8402e", "#f4f0e6"], "points": 210, "members": 12},
    ], "players": [
        {"rank": 1, "resident_id": "p1", "nickname": "秋水阿青", "uniform_id": "uniform_ncu", "school_name": "南昌大学", "points": 95},
        {"rank": 2, "resident_id": "p2", "nickname": "滕王阁小周", "uniform_id": "uniform_jxnu", "school_name": "江西师范大学", "points": 80},
        {"rank": 3, "resident_id": "p3", "nickname": "洪城漫游者", "uniform_id": "uniform_ncu", "school_name": "南昌大学", "points": 65},
    ], "total_players": 3, "me": {"rank": 3, "points": 65, "uniform_id": "uniform_ncu", "school_name": "南昌大学", "team_rank": 1}}
    routes = {"routes": [
        {"id": "suburban_haihunhou", "name": "海昏侯国遗址专线", "destination": "海昏侯国遗址博物馆", "intro": "城北约 40 公里的西汉列侯遗址，看马蹄金与简牍。", "eta": "城北约 40 km", "reward": 15, "visited": False, "question": {"prompt": "海昏侯墓出土的最著名金器之一是？", "options": ["马蹄金", "青铜大立人", "三星堆面具"], "answer_index": 0}},
        {"id": "suburban_meiling", "name": "梅岭山风专线", "destination": "梅岭国家森林公园", "intro": "城西的山林步道，夏天避暑、秋天看云。", "eta": "城西约 25 km", "reward": 15, "visited": True, "question": {"prompt": "梅岭位于南昌的哪个方向？", "options": ["城西", "城东", "城南"], "answer_index": 0}},
    ]}
    feed = {"submissions": [
        {"id": "c1", "kind": "route", "title": "周末老城散步线", "payload": {"stops": ["滕王阁", "万寿宫", "绳金塔"]}, "created_at": "2026-12-21T09:00:00Z", "author": {"nickname": "秋水阿青", "resident_no": "360113260000111"}},
        {"id": "c2", "kind": "uniform", "title": "前湖蓝白校服模板", "payload": {"palette": ["#1f4e9c", "#f4f0e6"]}, "created_at": "2026-12-20T09:00:00Z", "author": {"nickname": "滕王阁小周", "resident_no": "360102260000222"}},
    ]}
    mine = {"submissions": []}
    mocks = {
        "/api/v1/me": profile, "/api/v1/passes": passes, "/api/v1/mail": mails, "/api/v1/social/overview": overview,
        "/api/v1/social/messages": {"messages": [{"id": "msg1", "from_id": "f1", "to_id": "me", "body": "晚上去秋水广场看喷泉吗？", "created_at": "2026-12-21T12:00:00Z", "mine": False}], "friend": {"id": "f1", "nickname": "秋水阿青", "resident_no": "360113260000111", "school_name": "南昌大学", "online": True}},
        "/api/v1/suburban/routes": routes, "/api/v1/creator/feed": feed, "/api/v1/creator/submissions": mine, "/api/v1/league/current": league,
    }
    ctx = browser.new_context(viewport={"width": 1600, "height": 1200}, device_scale_factor=2, locale="zh-CN")
    page = ctx.new_page()
    page.route("**/api/v1/**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(mocks[route.request.url.split("127.0.0.1:5173")[-1].split("?")[0]], ensure_ascii=False)) if route.request.url.split("127.0.0.1:5173")[-1].split("?")[0] in mocks else route.continue_())
    page.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
    wait_boot(page)
    page.wait_for_timeout(500)

    def shot_panel(panel: str, out: str, wait_text: str) -> None:
        page.evaluate("(p) => window.__nc.openPanel(p)", panel)
        page.wait_for_function("(t) => document.body.innerText.includes(t)", arg=wait_text, timeout=15000)
        page.wait_for_timeout(600)
        loc = page.locator(".panel-layer .panel").last
        loc.screenshot(path=str(SCREENS / out))
        page.locator(".panel-close").last.click()
        page.wait_for_timeout(350)
        print(f"screen {out}", flush=True)

    shot_panel("passport", "panel_passport.png", "赣江一江两岸套票")
    page.evaluate("() => window.__nc.openPanel('leaderboard')")
    page.wait_for_timeout(500)
    page.locator(".panel .tabs button", has_text="校园联赛").click()
    page.wait_for_function("() => document.body.innerText.includes('洪城冬季校园联赛')", timeout=15000)
    page.wait_for_timeout(500)
    page.locator(".panel-layer .panel").last.screenshot(path=str(SCREENS / "panel_league.png"))
    page.locator(".panel-close").last.click(); page.wait_for_timeout(350)
    print("screen panel_league.png", flush=True)
    shot_panel("mail", "panel_mail.png", "欢迎来到网上南昌")
    shot_panel("social", "panel_social.png", "秋水阿青")
    shot_panel("creator", "panel_creator.png", "海昏侯国遗址专线")
    ctx.close()

    # Mobile 2D guide
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="zh-CN")
    mp = mctx.new_page()
    mp.goto(BASE + "/", wait_until="domcontentloaded", timeout=60000)
    mp.wait_for_selector(".mobile-guide-screen", timeout=30000)
    mp.wait_for_timeout(900)
    mp.screenshot(path=str(SCREENS / "mobile_guide.png"))
    mctx.close()
    print("screen mobile_guide.png", flush=True)


def main() -> int:
    RAW.mkdir(parents=True, exist_ok=True)
    SCREENS.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[1:])
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=GPU)
        try:
            if not only or "splash" in only:
                record_splash(browser)

            if not only or "spawn" in only:
                def setup_spawn(page):
                    clean_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(2029, 2212.8); window.__nc.setView(1.49, 0.17, 12.5); }")
                def act_spawn(page):
                    page.keyboard.down("KeyW"); page.keyboard.down("ShiftLeft")
                    page.wait_for_timeout(3000)
                    for _ in range(30):
                        page.evaluate("(y) => window.__nc.setView(y, 0.17, 12.5)", 1.49 - 0.0018 * _)
                        page.wait_for_timeout(30)
                    page.keyboard.up("ShiftLeft"); page.keyboard.up("KeyW")
                run_scene(browser, "spawn", setup_spawn, act_spawn, login="spawn")

            if not only or "ferris" in only:
                def setup_ferris(page):
                    hide_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(1200, 5050); window.__nc.setView(-0.95, 0.06, 16); }")
                def act_ferris(page):
                    for i in range(44):
                        page.evaluate("(y) => window.__nc.setView(y, 0.06, 16)", -0.95 + i * 0.0065)
                        page.wait_for_timeout(85)
                run_scene(browser, "ferris", setup_ferris, act_ferris)

            if not only or "wanshougong" in only:
                def setup_wsg(page):
                    hide_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(4582, 3220); window.__nc.setView(3.14159, 0.18, 16); }")
                def act_wsg(page):
                    for i in range(42):
                        page.evaluate("(y) => window.__nc.setView(y, 0.18, 16)", 3.14159 - 0.07 + i * 0.0026)
                        page.wait_for_timeout(80)
                run_scene(browser, "wanshougong", setup_wsg, act_wsg)

            if not only or "greenland" in only:
                def setup_gl(page):
                    hide_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(1950, 2250); window.__nc.setView(-2.34, 0.04, 14); }")
                def act_gl(page):
                    for i in range(34):
                        page.evaluate("(y) => window.__nc.setView(y, 0.04, 14)", -2.40 + i * 0.004)
                        page.wait_for_timeout(80)
                run_scene(browser, "greenland", setup_gl, act_gl)

            if not only or "bridge" in only:
                def setup_bridge(page):
                    clean_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(3900, 1375); window.__nc.setView(1.282, 0.16, 13); }")
                def act_bridge(page):
                    page.keyboard.down("KeyW")
                    for i in range(32):
                        page.evaluate("(y) => window.__nc.setView(y, 0.16, 13)", 1.282 + i * 0.0008)
                        page.wait_for_timeout(95)
                    page.keyboard.up("KeyW")
                run_scene(browser, "bridge", setup_bridge, act_bridge, login="bridge")

            if not only or "cruise" in only:
                def setup_cruise(page):
                    payload = json.dumps({"dock": CRUISE["docks"][0], "cruise": CRUISE})
                    page.evaluate(f"() => window.__nc.openPanel('cruise', {payload})")
                    page.wait_for_timeout(500)
                    page.locator(".panel button", has_text="往 秋水广场码头").click()
                    page.wait_for_timeout(2850)
                def act_cruise(page):
                    page.wait_for_timeout(3000)
                run_scene(browser, "cruise", setup_cruise, act_cruise, login="cruise")

            if not only or "minigame" in only:
                def setup_minigame(page):
                    page.evaluate("() => window.__nc.openPanel('minigame', { stall: { name: '大士院过早摊', voice_id: 'voice_breakfast_01' } })")
                    page.wait_for_timeout(450)
                def act_minigame(page):
                    page.locator(".panel button", has_text="开火，过早").click()
                    page.wait_for_function("() => document.querySelector('.mg-prompt .step')?.textContent?.trim() === '烫粉'", timeout=10000)
                    page.wait_for_timeout(220)
                    page.keyboard.press("f")
                    page.wait_for_timeout(420)
                    page.wait_for_function("() => document.querySelector('.mg-prompt .step')?.textContent?.trim() === '落粉'", timeout=10000)
                    page.wait_for_timeout(240)
                    page.keyboard.press("g")
                    page.wait_for_timeout(420)
                run_scene(browser, "minigame", setup_minigame, act_minigame, login="minigame")

            if not only or "stall" in only:
                def setup_stall(page):
                    page.evaluate("() => window.__nc.openPanel('stall', { market: { name: '蛤蟆街夜市', voice_id: 'voice_market_01' } })")
                    page.wait_for_timeout(450)
                def act_stall(page):
                    page.locator(".panel button", has_text="支摊，开张").click()
                    page.wait_for_function("() => { const s = document.querySelector('.mg-prompt .step'); return s && s.textContent.trim() && !s.textContent.includes('等客人上门'); }", timeout=8000)
                    page.wait_for_timeout(2100)
                    name = page.locator(".mg-prompt .step").inner_text().strip()
                    page.locator(".mg-food-grid button", has_text=name).first.click()
                    page.wait_for_timeout(650)
                run_scene(browser, "stall", setup_stall, act_stall, login="stall")

            if not only or "fireworks" in only:
                def setup_fw(page):
                    hide_hud(page)
                    page.evaluate("() => { window.__nc.teleportTo(2350, 2230); window.__nc.setView(1.50, 0.04, 12); }")
                def act_fw(page):
                    page.evaluate("() => window.__nc.previewFireworks(12)")
                    for i in range(40):
                        page.evaluate("(y) => window.__nc.setView(y, 0.04, 12)", 1.50 + i * 0.0019)
                        page.wait_for_timeout(100)
                run_scene(browser, "fireworks", setup_fw, act_fw)

            if not only or "screens" in only:
                capture_screens(browser)
        finally:
            browser.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
