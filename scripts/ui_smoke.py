#!/usr/bin/env python3
"""Headed-capable browser smoke for 网上南昌 (Playwright + Chromium).

Runs on the host (macOS Metal or desktop Chromium), not inside Linux containers:
containers have no GPU and the 3D scene is too slow under software rendering.

Requirements: python playwright (pip install playwright) with chromium installed,
and a running stack (make up). Usage:
  ADMIN_PASSWORD=<from deploy/.env> python3 scripts/ui_smoke.py [base_url]
Env:
  NC_BASE        default http://localhost:8088
  ADMIN_USERNAME default admin
  ADMIN_PASSWORD required for the admin section (skipped when empty)
  HEADED=1       run with a visible browser window
  SHOTS_DIR      optional directory for screenshots
"""
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("NC_BASE", "http://localhost:8088")).rstrip("/")
ADMIN_USER = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASS = os.environ.get("ADMIN_PASSWORD", "")
SHOTS_DIR = os.environ.get("SHOTS_DIR", "")
HEADED = os.environ.get("HEADED") == "1"
stamp = str(int(time.time()))[-6:]
errors, logs, fails = [], [], []


def check(name, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else " :: " + str(detail)[:200]))
    if not cond:
        fails.append(name)


def shot(page, name):
    if SHOTS_DIR:
        os.makedirs(SHOTS_DIR, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS_DIR, name))


def open_more_item(page, label):
    """Click a secondary entry from the desktop '更多' popover."""
    more = page.locator("button[data-testid=desktop-dock-more]")
    if more.count() > 0:
        more.click()
        page.locator(".desktop-more-popover .dmore-item", has_text=label).first.click()
    else:
        page.locator("button[data-testid=dock-more]").click()
        page.locator(".mobile-more-sheet .more-item", has_text=label).first.click()


def teleport_to(page, pos):
    page.evaluate("([x, z]) => window.__nc && window.__nc.teleportTo(x, z)", [pos["x"], pos["z"]])
    page.wait_for_timeout(600)


def wallet_balance(page):
    m = re.search(r"(\d+)", page.locator(".wallet-card .v").inner_text())
    return int(m.group(1)) if m else -1


def quality_buffer_sizes(browser, base):
    """Measure the 3D backing buffer at 2x DPR across quality tiers."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2, locale="zh-CN")
    page = ctx.new_page()
    page.goto(base, wait_until="load", timeout=60000)
    for _ in range(48):
        page.wait_for_timeout(500)
        if page.evaluate("() => !!document.querySelector('canvas.scene-canvas') && !!document.querySelector('.hud') && !document.body.innerText.includes('正在铺开街巷')"):
            break
    page.locator("button[data-testid=desktop-dock-more]").click()
    page.locator(".desktop-more-popover .dmore-item", has_text="设置").first.click()
    page.wait_for_selector(".panel select", timeout=15000)
    out = {}
    for mode in ("high", "low"):
        page.locator(".panel select").first.select_option(mode)
        page.wait_for_timeout(600)
        out[mode] = page.evaluate("() => { const c = document.querySelector('canvas.scene-canvas'); return { w: c.width, cw: c.clientWidth }; }")
    ctx.close()
    return out


def launch_browser(p):
    # The 3D city needs a hardware-accelerated WebGL context: Metal on macOS hosts, and
    # SwiftShader elsewhere (much slower, only used for ad-hoc runs outside macOS).
    if sys.platform == "darwin":
        args = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]
    else:
        args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox"]
    headless = not HEADED
    try:
        # Prefer the full Chromium build in new headless mode: unlike the stripped headless
        # shell it keeps GPU/Metal acceleration, so the 3D scene boots in seconds.
        return p.chromium.launch(channel="chromium", headless=headless, args=args)
    except Exception:
        pass
    try:
        return p.chromium.launch(headless=headless, args=args)
    except Exception as exc:
        if "Executable doesn't exist" not in str(exc):
            raise
        # Playwright's browser download may be absent on host machines; use system Chrome if available.
        override = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH")
        candidates = [override] if override else ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
        for path in candidates:
            if path and os.path.isfile(path):
                print("using chromium executable:", path)
                return p.chromium.launch(headless=headless, executable_path=path, args=args)
        raise


def main():
    with sync_playwright() as p:
        browser = launch_browser(p)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN", accept_downloads=True)
        page = ctx.new_page()
        page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE, wait_until="load", timeout=60000)
        booted = False
        for _ in range(48):
            page.wait_for_timeout(500)
            booted = page.evaluate("() => !!document.querySelector('canvas.scene-canvas') && !!document.querySelector('.hud') && !document.body.innerText.includes('正在铺开街巷')")
            if booted:
                break
        page.wait_for_timeout(700)
        check("booted 3d canvas", booted)
        shot(page, "ui-initial.png")
        content = page.evaluate("() => fetch('/world/content.json').then(r => r.json())")

        # register through the real modal
        page.locator("button", has_text="注册 / 登录").first.click()
        page.wait_for_timeout(400)
        page.locator("button", has_text="注册 / 登录领居民证").first.click()
        page.wait_for_timeout(400)
        fields = page.locator(".panel form .field input")
        fields.nth(0).fill(f"ui_{stamp}")
        fields.nth(1).fill(f"界面{stamp[-4:]}")
        fields.nth(2).fill("UiSmoke123456")
        page.locator("button", has_text="注册并领证").first.click()
        page.wait_for_timeout(1500)
        body = page.locator("body").inner_text()
        check("registered, HUD shows resident", f"界面{stamp[-4:]}" in body and "游客模式" not in body, body[:200])
        balance0 = wallet_balance(page)

        open_more_item(page, "护照")
        page.wait_for_timeout(300)
        panel = page.locator("body").inner_text()
        check("passport panel opens", "十桥护照" in panel and "已盖印章" in panel)
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        page.locator("button", has_text="居民证").first.click()
        page.wait_for_timeout(300)
        panel_text = page.locator(".panel").inner_text()
        check("resident panel shows resident number", "居民号" in panel_text and len([c for c in panel_text if c.isdigit()]) >= 15, panel_text[:200])
        page.locator(".panel .swatch", has_text="南昌大学").first.click()
        # The server requires the uniform to be synced before accepting alumni check-in (1.5s save debounce).
        page.wait_for_timeout(2000)
        page.locator(".panel .alumni-checkin button", has_text="母校打卡").first.click()
        page.wait_for_timeout(1200)
        checkin_text = page.locator(".panel").inner_text()
        check("alumni check-in grants reward", "已打卡" in checkin_text and "母校打卡成功" in page.locator("body").inner_text(), checkin_text[-240:])
        shot(page, "ui-resident-checkin.png")
        with page.expect_download(timeout=8000) as dl:
            page.locator("button", has_text="导出居民证 PNG").first.click()
        res_path = "/tmp/nc-ui-resident.png"
        dl.value.save_as(res_path)
        check("resident card PNG downloaded", os.path.getsize(res_path) > 15000, os.path.getsize(res_path))
        with page.expect_download(timeout=8000) as dl2:
            page.locator("button", has_text="导出滕王阁明信片 PNG").first.click()
        post_path = "/tmp/nc-ui-postcard.png"
        dl2.value.save_as(post_path)
        check("postcard PNG downloaded", os.path.getsize(post_path) > 10000, os.path.getsize(post_path))
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        page.locator("button", has_text="地图").first.click()
        page.wait_for_timeout(300)
        check("map panel opens", "南昌探索地图" in page.locator("body").inner_text())
        map_rows = page.locator(".map-row")
        check("map panel offers navigation buttons",
              map_rows.count() > 0 and page.locator(".map-row button", has_text="导航").count() > 0
              and page.locator(".map-row button", has_text="传送").count() > 0)
        shot(page, "ui-map.png")
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        # leaderboards panel (dock button + three tabs)
        open_more_item(page, "排行")
        page.wait_for_timeout(900)
        lb_text = page.locator(".panel").inner_text()
        check("leaderboard panel opens with three boards",
              "南昌榜单" in lb_text and "十桥打卡榜" in lb_text and "拌粉速度榜" in lb_text and "校友人气榜" in lb_text
              and "赣江夜钓榜" in lb_text and "灯谜榜" in lb_text and "校园联赛" in lb_text, lb_text[:200])
        page.locator(".panel .tabs button", has_text="拌粉速度榜").click()
        page.wait_for_timeout(250)
        lb_bf = page.locator(".panel").inner_text()
        check("leaderboard shows personal rank block", "我的排名" in lb_bf, lb_bf[:200])
        shot(page, "ui-leaderboard.png")
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        # city event calendar (HUD card)
        page.locator(".calendar-card").first.click()
        page.wait_for_timeout(400)
        cal_text = page.locator(".panel").inner_text()
        check("event calendar lists all events including festival fireworks",
              "城市活动日历" in cal_text and "秋水广场喷泉" in cal_text and "八一广场升旗观礼" in cal_text
              and "秋水广场周末烟花" in cal_text and "八一建军节赣江焰火" in cal_text
              and "国庆赣江烟花" in cal_text and "跨年赣江烟花" in cal_text, cal_text[:250])
        shot(page, "ui-calendar.png")
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        # night market stall minigame: teleport to 蛤蟆街夜市, interact with E, serve one customer
        market_pos = next(m["pos"] for m in content["night_markets"] if m["id"] == "nm_hamajie")
        teleport_to(page, market_pos)
        page.keyboard.press("e")
        page.wait_for_timeout(600)
        stall_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        check("night market stall panel opens", "夜市摆摊" in stall_text and "夜市热点" in stall_text, stall_text[:200])
        if "支摊，开张" in stall_text:
            page.locator(".panel button", has_text="支摊，开张").click()
            page.wait_for_timeout(800)
            play_text = page.locator(".panel").inner_text()
            foods_count = page.locator(".panel .mg-food").count()
            check("stall round starts with 6 foods", foods_count == 6 and "客人想吃" in play_text, play_text[:200])
            step_name = page.locator(".panel .mg-prompt .step").inner_text().strip() if page.locator(".panel .mg-prompt .step").count() else ""
            target = page.locator(".panel .mg-food", has_text=step_name).first if step_name else None
            if target is not None and target.count() > 0:
                target.click()
                page.wait_for_timeout(250)
                check("stall serves matching customer", page.locator(".panel .mg-food.right").count() >= 1)
            shot(page, "ui-stall.png")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(200)

        # Ganjiang river cruise: teleport to 滕王阁码头, board, skip animation, arrive at 秋水广场码头
        cruise = next(c for c in content["cruises"] if {"dock_tengwangge", "dock_qiushui"} <= {d["id"] for d in c["docks"]})
        dock_pos = next(d["pos"] for d in cruise["docks"] if d["id"] == "dock_tengwangge")
        teleport_to(page, dock_pos)
        page.keyboard.press("e")
        page.wait_for_timeout(600)
        cruise_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        check("cruise dock panel opens", "滕王阁码头" in cruise_text and "往 秋水广场码头" in cruise_text, cruise_text[:200])
        if "往 秋水广场码头" in cruise_text:
            page.locator(".panel button", has_text="往 秋水广场码头").click()
            page.wait_for_timeout(700)
            cruise_wait = page.locator(".panel").inner_text()
            check("cruise departs from dock", "游船靠岸中" in cruise_wait or "赣江航线" in cruise_wait, cruise_wait[:200])
            page.locator(".panel button", has_text="跳过动画").click()
            arrived = False
            for _ in range(40):
                page.wait_for_timeout(500)
                if "已到达 秋水广场码头" in page.locator(".panel").inner_text():
                    arrived = True
                    break
            cruise_done = page.locator(".panel").inner_text()
            check("cruise arrives with daily reward", arrived and "每日首航奖励 +10 洪城币" in cruise_done, cruise_done[:200])
            shot(page, "ui-cruise.png")
            page.locator(".panel button", has_text="下船").click()
            page.wait_for_timeout(300)

        # fireworks preview (automation seam): banner + 3D bursts
        page.evaluate("() => window.__nc && window.__nc.previewFireworks(6)")
        page.wait_for_timeout(900)
        fw_body = page.locator("body").inner_text()
        check("fireworks preview shows banner", "秋水广场周末烟花" in fw_body, fw_body[:200])
        shot(page, "ui-fireworks.png")

        # movement, call a shared e-bike, mount it -> q_downstairs completes
        page.locator("canvas.scene-canvas").click(position={"x": 720, "y": 450})
        page.wait_for_timeout(200)
        page.keyboard.down("w")
        page.wait_for_timeout(900)
        page.keyboard.up("w")
        page.wait_for_timeout(300)
        page.keyboard.press("v")
        page.wait_for_timeout(500)
        page.keyboard.press("e")
        page.wait_for_timeout(1500)
        body = page.locator("body").inner_text()
        shot(page, "ui-after-move.png")
        check("vehicle + downstairs quest",
              f"今日任务 · 1/{len(content['quests'])}" in body or "任务完成：下楼取车" in body, body[:300])
        expected_gain = (content["economy"]["alumni_checkin_reward"]
                         + cruise["daily_reward"]
                         + content["economy"]["quest_rewards"]["q_downstairs"])
        balance1 = wallet_balance(page)
        check("wallet increased by checkin + cruise + downstairs quest rewards",
              balance1 >= balance0 + expected_gain,
              f"before={balance0} after={balance1} expected_gain>={expected_gain}")

        # quest guidance: 带路 sets a waypoint pill, clear dismisses it
        if page.locator(".q-go").count() > 0:
            page.locator(".q-go").first.click()
            page.wait_for_timeout(700)
            nav_text = page.locator(".hud-nav").inner_text().replace("\n", " ") if page.locator(".hud-nav").count() else ""
            check("quest guide sets waypoint",
                  "带路：" in page.locator("body").inner_text()
                  and re.search(r"\d+(?:\.\d+)?\s*(?:m|km)", nav_text) is not None
                  and page.locator(".hud-nav .nav-clear").count() == 1, nav_text)
            if page.locator(".hud-nav .nav-clear").count() > 0:
                page.locator(".hud-nav .nav-clear").first.click()
                page.wait_for_timeout(300)
            check("waypoint can be cleared", page.locator(".hud-nav").count() == 0)

        page.locator("button", has_text="车库").first.click()
        page.wait_for_timeout(300)
        check("shop panel opens", "车库与公寓" in page.locator("body").inner_text() and "洪城小卡" in page.locator("body").inner_text())
        page.locator(".panel-close").first.click()
        open_more_item(page, "设置")
        page.wait_for_timeout(300)
        settings_text = page.locator("body").inner_text()
        check("settings panel opens", "暂停与设置" in settings_text and "地图数据来自 OpenStreetMap" in settings_text)
        check("settings lists 24 voice clips", "语音试听（24 条）" in settings_text, settings_text[:300])
        # The renderer caps pixel ratio at >=1x, so quality tiers diverge on high-DPR displays.
        qbuf = quality_buffer_sizes(browser, BASE)
        check("quality tier applies to renderer",
              qbuf["high"]["w"] > qbuf["low"]["w"] == qbuf["low"]["cw"] == qbuf["high"]["cw"], qbuf)
        voice_ok = page.evaluate("(base) => fetch(base + '/voices/voice_metro_01.m4a').then(r => r.ok && (r.headers.get('content-type') || '') || 'missing')", BASE)
        check("voice clip served", isinstance(voice_ok, str) and voice_ok.startswith("audio/"), voice_ok)
        decoded = page.evaluate("""async (base) => {
            try {
                const AC = window.AudioContext || window.webkitAudioContext;
                const ctx = new AC();
                const buf = await (await fetch(base + '/voices/voice_metro_01.m4a')).arrayBuffer();
                const audio = await ctx.decodeAudioData(buf);
                await ctx.close();
                return audio.duration;
            } catch (e) { return 'decode-error: ' + e; }
        }""", BASE)
        check("voice clip decodes with Web Audio", isinstance(decoded, (int, float)) and decoded > 0.5, decoded)
        page.locator(".panel-close").first.click()
        page.wait_for_timeout(200)

        # night fishing: teleport to 南昌之星夜钓台, interact with E, then start a round
        fish_spot = next(s for s in content["fishing_spots"] if s["id"] == "fish_ncstar")
        teleport_to(page, fish_spot["pos"])
        page.keyboard.press("e")
        page.wait_for_timeout(800)
        fish_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        check("fishing panel opens at fishing spot",
              "赣江夜钓 · 看漂提竿" in fish_text and "抛竿，开钓！" in fish_text and "赣江鱼类图鉴" in fish_text,
              fish_text[:200])
        if "抛竿，开钓！" in fish_text:
            page.locator(".panel button", has_text="抛竿，开钓！").click()
            page.wait_for_timeout(900)
            fish_play = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
            check("fishing round starts with five casts",
                  "本局得分" in fish_play and "/5" in fish_play, fish_play[:200])
            shot(page, "ui-fishing.png")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(300)

        # Shengjinta riddle: teleport to the riddle stand, start a round, expect four options
        riddle_spot = content["riddle_spots"][0]
        teleport_to(page, riddle_spot["pos"])
        page.keyboard.press("e")
        page.wait_for_timeout(800)
        riddle_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        check("riddle panel opens at Shengjinta",
              "绳金塔灯谜会" in riddle_text and "掌灯，猜谜！" in riddle_text, riddle_text[:200])
        if "掌灯，猜谜！" in riddle_text:
            page.locator(".panel button", has_text="掌灯，猜谜！").click()
            page.wait_for_timeout(900)
            riddle_play = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
            check("riddle round starts with four options",
                  "灯谜 1" in riddle_play and page.locator(".panel .riddle-option").count() == 4, riddle_play[:200])
            shot(page, "ui-riddle.png")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(300)

        # field journal: opened from More, shows 54 spots across five chapters with discoveries
        open_more_item(page, "手记")
        page.wait_for_timeout(500)
        journal_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        check("journal panel opens with chapters and discoveries",
              "洪城手记" in journal_text and "/ 54" in journal_text
              and all(label in journal_text for label in ("全部", "名胜", "街巷", "烟火", "通达", "江畔"))
              and page.locator(".panel .jr-row.found").count() > 0, journal_text[:200])
        shot(page, "ui-journal.png")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(250)

        # social panel: friends, private messages, ride share and channel entry
        open_more_item(page, "社交")
        page.wait_for_timeout(700)
        social_text = page.locator(".panel").inner_text() if page.locator(".panel").count() else ""
        social_placeholder = page.locator(".panel .social-input").get_attribute("placeholder") if page.locator(".panel .social-input").count() else ""
        check("social panel opens with friends and channel entry",
              "街坊社交" in social_text and "城市频道" in social_text and "我的好友" in social_text
              and social_placeholder == "输入 15 位居民号添加好友", social_text[:200])
        shot(page, "ui-social.png")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(250)

        # paid map teleport: choosing a POI spends 10 coins, moves the player and announces arrival
        before_tp_bal = wallet_balance(page)
        before_tp_loc = page.evaluate("() => window.__nc.getLocation()")
        page.locator("button", has_text="地图").first.click()
        page.wait_for_timeout(400)
        tp_row = page.locator("#poi-row-lm_tengwangge")
        row_text = re.sub(r"\s+", "", tp_row.inner_text()) if tp_row.count() else ""
        check("map row offers paid teleport", tp_row.count() == 1 and "传送" in row_text and "10币" in row_text, row_text[:120])
        if tp_row.count():
            tp_row.locator("button", has_text="传送").click()
            for _ in range(60):
                page.wait_for_timeout(100)
                if page.locator(".map-row").count() == 0:
                    break
            page.wait_for_timeout(200)
            after_tp_loc = page.evaluate("() => window.__nc.getLocation()")
            after_tp_bal = wallet_balance(page)
            tp_toast = " ".join(page.locator(".toast").all_inner_texts())
            moved = abs(after_tp_loc["x"] - before_tp_loc["x"]) + abs(after_tp_loc["z"] - before_tp_loc["z"])
            check("paid teleport moves player and charges 10 coins",
                  "已传送至" in tp_toast and after_tp_bal == before_tp_bal - 10 and moved > 50,
                  f"toast={tp_toast[:120]!r} before={before_tp_bal} after={after_tp_bal} moved={moved:.1f}")
        if page.locator(".panel-close").count() > 0:
            page.locator(".panel-close").first.click()
            page.wait_for_timeout(200)

        check("no uncaught page errors", len(errors) == 0, errors[:3])
        real_errors = [l for l in logs if l.startswith("error:") and "401" not in l]
        check("no console errors besides expected 401", len(real_errors) == 0, real_errors[:3])

        if ADMIN_PASS:
            actx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN")
            apage = actx.new_page()
            aerrs = []
            apage.on("pageerror", lambda e: aerrs.append(str(e)))
            apage.goto(BASE + "/admin/", wait_until="load", timeout=60000)
            apage.wait_for_timeout(1200)
            apage.get_by_placeholder("管理员账号").fill(ADMIN_USER)
            apage.get_by_placeholder("密码").fill(ADMIN_PASS)
            apage.get_by_role("button", name="登录").click()
            apage.wait_for_timeout(1500)
            atext = apage.locator("body").inner_text()
            check("admin logged in, tabs visible", "举报队列" in atext and "玩家管理" in atext and "Gate 指标" in atext, atext[:200])
            shot(apage, "ui-admin.png")
            apage.get_by_role("tab", name="Gate 指标").click()
            apage.wait_for_timeout(900)
            gtext = apage.locator("body").inner_text()
            check("admin gates tab loads metrics", "首进加载 P50" in gtext and "分享率" in gtext, gtext[:200])
            shot(apage, "ui-admin-gates.png")
            check("admin no page errors", len(aerrs) == 0, aerrs[:3])

        # mobile 2D guide (coarse pointer, narrow viewport)
        mctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                                   user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
                                   locale="zh-CN")
        mpage = mctx.new_page()
        merrs = []
        mpage.on("pageerror", lambda e: merrs.append(str(e)))
        mpage.goto(BASE, wait_until="load", timeout=60000)
        guide_ready = False
        for _ in range(40):
            mpage.wait_for_timeout(300)
            if mpage.locator(".mg-enter-btn").count() > 0 and "进入游戏" in mpage.locator("body").inner_text():
                guide_ready = True
                break
        check("mobile 2D guide renders instead of 3D", guide_ready and mpage.locator("canvas.scene-canvas").count() == 0)
        guide_text = mpage.locator("body").inner_text()
        enter_box = mpage.locator(".mg-enter-btn").bounding_box()
        map_box = mpage.locator(".mg-map-card").bounding_box()
        check("mobile guide primary entry visible first screen", bool(enter_box and map_box and enter_box["y"] >= 0 and enter_box["y"] + enter_box["height"] <= 844 and enter_box["y"] + enter_box["height"] <= map_box["y"]))
        check("mobile guide lists POIs and distance", mpage.locator(".mg-pois .list-item").count() > 0 and "距公寓" in guide_text, guide_text[:200])
        mpage.locator(".mg-pois .tabs button", has_text="夜市").click()
        mpage.wait_for_timeout(300)
        check("mobile guide has night market tab", "蛤蟆街夜市" in mpage.locator(".mg-pois").inner_text())
        mpage.locator(".mg-pois .list-item", has_text="蛤蟆街夜市").first.click()
        mpage.wait_for_timeout(300)
        check("mobile guide selects POI detail", "距公寓" in mpage.locator(".mg-selected").inner_text() and "热点" in mpage.locator(".mg-selected").inner_text())
        shot(mpage, "ui-mobile-guide.png")
        mpage.locator(".mg-pois .tabs button", has_text="游船").click()
        mpage.wait_for_timeout(300)
        check("mobile guide has cruise tab", "滕王阁码头" in mpage.locator(".mg-pois").inner_text())
        mpage.locator(".mg-account").click()
        mpage.wait_for_timeout(400)
        check("mobile guide opens auth panel", mpage.locator(".panel").count() > 0 and "领取洪城居民证" in mpage.locator(".panel").inner_text())
        mpage.locator(".panel-close").first.click()
        mpage.wait_for_timeout(200)
        mpage.locator(".mg-enter-btn").click()
        mpage.wait_for_selector(".hud.touch-hud", timeout=30000)
        check("mobile guest enters 3D without auth", mpage.locator(".panel").count() == 0 and mpage.locator(".joy-base").count() == 1)
        check("mobile guide no page errors", len(merrs) == 0, merrs[:3])
        mctx.close()
        browser.close()

    print("FAILS:", fails)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
