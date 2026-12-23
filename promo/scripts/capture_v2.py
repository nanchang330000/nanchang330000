#!/usr/bin/env python3
"""Standalone v2 promo media capturer using web/dist + world-build + mocked /api/v1/*.

No Docker stack or backend server required. Captures:
  - 7 clean 1920x1080 3D showcase frames (HUD hidden) for Ken Burns & transitions
  - 6 real UI panel screenshots from the built Vue app for the v2 feature reel
"""
from __future__ import annotations

import functools
import http.server
import json
import mimetypes
import os
import socketserver
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "web" / "dist"
WORLD = ROOT / "world-build"
CONTENT = json.loads((ROOT / "content" / "content.json").read_text(encoding="utf-8"))
MANIFEST = json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))

WORK = Path(os.environ.get("PROMO_V2_WORK", "/tmp/nc-promo-v2"))
SHOTS_DIR = WORK / "shots"
PANELS_DIR = WORK / "panels"
SHOTS_DIR.mkdir(parents=True, exist_ok=True)
PANELS_DIR.mkdir(parents=True, exist_ok=True)

W, H = 1920, 1080
GPU_ARGS = [
    "--use-gl=angle",
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
]

mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class PromoHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/world/"):
            rel = clean[len("/world/"):].lstrip("/")
            return str(WORLD / rel)
        if clean == "/" or clean == "":
            return str(DIST / "index.html")
        rel = clean.lstrip("/")
        candidate = DIST / rel
        if candidate.exists() and candidate.is_file():
            return str(candidate)
        return str(DIST / "index.html")

    def log_message(self, format: str, *args) -> None:
        pass


class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_server() -> tuple[ThreadedServer, str]:
    srv = ThreadedServer(("127.0.0.1", 0), PromoHandler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{port}"


def make_mock_responses() -> dict[str, object]:
    now = "2026-12-22T15:30:00Z"
    uniforms = [u["id"] for u in CONTENT["uniforms"]]
    save_state = {
        "schema_version": 1,
        "tutorial": {"step": "q_done", "seen_hints": []},
        "home": {"apartment_id": "apt_2802"},
        "inventory": {
            "vehicles": ["vh_ebike_shared", "vh_banfen_delivery", "vh_hongcheng_gt", "vh_yuzhang_gt"],
            "uniforms": uniforms[:12],
            "apartments": ["apt_1802", "apt_2802"],
            "decor": ["decor_gramophone", "decor_porcelain", "decor_ink", "decor_teaset", "decor_aquarium"],
            "active_vehicle": "vh_hongcheng_gt",
            "active_uniform": "uniform_ncu",
        },
        "appearance": {
            "skin": "warm",
            "hair": "short",
            "hairColor": "black",
            "head": "round",
            "body": "neutral",
            "height": "mid",
            "pants": "jeans",
        },
        "accessories": ["acc_cap", "acc_bag", "acc_scarf"],
        "settings": {"quality": "high", "music": False, "ambient": False, "voice": False, "timeOfDay": "day"},
    }
    profile = {
        "account": {"id": "11111111-1111-1111-1111-111111111111", "username": "hongcheng_v2", "status": "active", "created_at": now},
        "resident": {
            "resident_no": "360113261200018",
            "nickname": "洪城漫游者",
            "title_id": "title_city_walker",
            "uniform_id": "uniform_ncu",
            "area_code": "360113",
            "created_at": now,
        },
        "wallet": {"balance": 5280},
        "stamps": ["stamp_qiushui", "stamp_bayidaqiao", "stamp_tengwangge", "stamp_shengjinta", "stamp_wanshougong", "stamp_bayi"],
        "quests": ["q_downstairs", "q_breakfast", "q_first_stamp", "q_metro_river", "q_fishing", "q_riddle"],
        "alumni_checkins": ["uniform_ncu", "uniform_jxnu", "uniform_jxufe"],
        "discoveries": [
            "lm_tengwangge", "lm_qiushui_square", "lm_bayi_square", "lm_nc_star", "lm_wanshougong",
            "lm_shengjinta", "lm_greenland_303", "lm_youmin_temple", "lm_jx_museum", "lm_jx_art_museum",
            "lm_bayi_memorial", "lm_zhongshan_arcade", "cross_bayi", "cross_chaoyang", "cross_nanchang",
            "fish_tengwangge", "fish_qiushui", "fish_nc_star", "market_hamajie", "market_yangzixiang",
            "riddle_shengjinta", "cruise_tengwangge",
        ],
        "save": {"revision": 12, "state": save_state},
        "best_scores": {"mg_breakfast": 94, "mg_stall": 91, "mg_fishing": 96, "mg_riddle": 92},
    }
    return {
        "/api/v1/meta": {
            "server_time": now,
            "app_build": "v2.0.0",
            "world_version": MANIFEST["world_version"],
            "content_version": MANIFEST["content_version"],
            "assets_base_url": "/world/",
            "flags": {"invite_required": False, "maintenance_mode": False, "chat_enabled": True},
            "announcements": [],
            "economy_multiplier": 1,
            "maintenance": False,
        },
        "/api/v1/guest": {"guest_token": "promo-guest-v2", "expires_at": "2027-01-01T00:00:00Z"},
        "/api/v1/me": profile,
        "/api/v1/daily": {
            "day": "2026-12-22",
            "checkin": {
                "checked_in": True,
                "streak": 5,
                "today_reward": 25,
                "ladder": [10, 15, 15, 20, 25, 30, 50],
            },
            "commissions": [
                {"id": "comm_minigame", "title": "烟火早市", "desc": "完成 1 局任意小游戏", "progress": 1, "target": 1, "reward": 20, "done": True, "claimed": False},
                {"id": "comm_transit", "title": "一江两岸", "desc": "搭乘 1 次地铁或游船", "progress": 1, "target": 1, "reward": 20, "done": True, "claimed": True},
                {"id": "comm_explore", "title": "漫步洪城", "desc": "收录或打卡 1 处地点", "progress": 0, "target": 1, "reward": 25, "done": False, "claimed": False},
            ],
        },
        "/api/v1/fishing/collection": {
            "total": 12,
            "caught_count": 9,
            "species": [
                {"fish_id": "fish_carp", "count": 8, "best_quality": "perfect", "first_at": now, "last_at": now},
                {"fish_id": "fish_crucian", "count": 12, "best_quality": "good", "first_at": now, "last_at": now},
                {"fish_id": "fish_catfish", "count": 5, "best_quality": "perfect", "first_at": now, "last_at": now},
                {"fish_id": "fish_yellow", "count": 6, "best_quality": "good", "first_at": now, "last_at": now},
                {"fish_id": "fish_bream", "count": 7, "best_quality": "perfect", "first_at": now, "last_at": now},
                {"fish_id": "fish_mandarin", "count": 4, "best_quality": "perfect", "first_at": now, "last_at": now},
                {"fish_id": "fish_grasscarp", "count": 3, "best_quality": "good", "first_at": now, "last_at": now},
                {"fish_id": "fish_silver", "count": 4, "best_quality": "ok", "first_at": now, "last_at": now},
                {"fish_id": "fish_golden", "count": 1, "best_quality": "perfect", "first_at": now, "last_at": now},
            ],
        },
        "/api/v1/world/current": {"command": None},
        "/api/v1/analytics/events": {"accepted": 1, "duplicates": 0},
        "/api/v1/client-errors": {},
        "/api/v1/mail": {"mails": []},
        "/api/v1/passes": {"passes": [], "coupons": []},
        "/api/v1/social/overview": {"friends": [], "requests": [], "invites": [], "active_ride": None},
    }


def install_mocks(page, mocks: dict[str, object]) -> None:
    def handler(route):
        url = route.request.url
        path = url.split("://", 1)[-1].split("/", 1)[-1]
        path = "/" + path.split("?", 1)[0]
        if path in mocks:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(mocks[path], ensure_ascii=False))
            return
        if path.startswith("/api/v1/"):
            route.fulfill(status=200, content_type="application/json", body="{}")
            return
        if path.startswith("/ws/"):
            route.abort()
            return
        route.continue_()

    page.route("**/api/v1/**", handler)
    page.route("**/ws/**", handler)


SHOTS = [
    {
        "id": "01_bridge_day",
        "label": "八一大桥",
        "sub": "BAYI BRIDGE · 92 NPC VEHICLES",
        "js": "window.__nc.stopTour(); window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('day'); window.__nc.teleportTo(3924, 1397); window.__nc.setView(-1.28, 0.16, 20);",
        "wait": 2800,
    },
    {
        "id": "02_dusk_aerial",
        "label": "一江两岸",
        "sub": "8,394 BUILDINGS · DUSK SKYLINE",
        "js": "window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('dusk'); window.__nc.setTourPhase(0.42);",
        "wait": 3200,
    },
    {
        "id": "03_twg_night",
        "label": "滕王阁",
        "sub": "TENGWANG PAVILION · BLENDER GLB",
        "js": "window.__nc.stopTour(); window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo(4116.6, 2456); window.__nc.setView(Math.PI, 0.05, 19);",
        "wait": 3500,
    },
    {
        "id": "04_greenland_night",
        "label": "绿地双子塔",
        "sub": "GREENLAND 303 · 303M TOWERS",
        "js": "window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('night'); window.__nc.setTourPhase(0.20);",
        "wait": 3500,
    },
    {
        "id": "05_nc_star_dusk",
        "label": "南昌之星",
        "sub": "NANCHANG STAR · 160M WHEEL",
        "js": "window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('dusk'); window.__nc.setTourPhase(0.80);",
        "wait": 3500,
    },
    {
        "id": "06_qiushui_fireworks",
        "label": "秋水烟花",
        "sub": "FESTIVAL FIREWORKS · 8/1 · 10/1 · 12/31",
        "js": "window.__nc.setFirstPerson(false); window.__nc.setTimeOfDay('night'); window.__nc.setTourPhase(0.58); window.__nc.previewFireworks(12);",
        "wait": 2400,
    },
    {
        "id": "07_fp_night",
        "label": "夜过赣江",
        "sub": "FIRST-PERSON RIDE · KEY K",
        "js": "window.__nc.stopTour(); window.__nc.setTimeOfDay('night'); window.__nc.teleportTo(3924, 1397); window.__nc.setView(-1.28, 0.12, 12); window.__nc.callVehicle();",
        "wait": 2000,
        "mount_fp": True,
    },
]

HIDE_HUD_CSS = """
.hud, .hud-prompt, .hud-keybar, .toasts, .toast, .toast-stack, .announce, .event-hint,
.update-banner, .dignity-banner, .quick-pills, .minimap-wrap {
  display: none !important; opacity: 0 !important; pointer-events: none !important;
}
"""


def wait_ready(page) -> None:
    page.wait_for_function("() => !!window.__nc && !!document.querySelector('canvas.scene-canvas')", timeout=60000)
    # Wait for initial splash fadeout
    page.wait_for_function(
        "() => { const s = document.querySelector('.game-splash'); return !s || getComputedStyle(s).opacity === '0' || getComputedStyle(s).display === 'none'; }",
        timeout=45000,
    )
    page.wait_for_timeout(1500)


def capture_shots(page) -> list[Path]:
    page.add_style_tag(content=HIDE_HUD_CSS)
    page.wait_for_timeout(300)
    out_paths: list[Path] = []
    for sc in SHOTS:
        page.evaluate(f"() => {{ {sc['js']} }}")
        page.wait_for_timeout(sc["wait"])
        if sc.get("mount_fp"):
            page.keyboard.press("KeyE")
            page.wait_for_timeout(600)
            page.evaluate("() => window.__nc.setFirstPerson(true)")
            page.wait_for_timeout(1200)
        # Wait extra frames so newly streamed GLBs and bloom settle cleanly.
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))")
        out = SHOTS_DIR / f"{sc['id']}.png"
        page.screenshot(path=str(out))
        print("shot:", out.name, flush=True)
        out_paths.append(out)
    return out_paths


def capture_panels(browser, base_url: str, mocks: dict[str, object]) -> list[Path]:
    """Capture crisp real UI panels for the v2 feature reel."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.5, locale="zh-CN")
    page = ctx.new_page()
    install_mocks(page, mocks)
    page.goto(base_url + "/", wait_until="domcontentloaded", timeout=60000)
    wait_ready(page)
    page.evaluate("() => { window.__nc.setTimeOfDay('dusk'); window.__nc.setTourPhase(0.28); }")
    page.wait_for_timeout(1200)

    specs = [
        ("panel_journal", "journal", None, ".panel, .modal-card, .journal-panel"),
        ("panel_fishing", "fishing", {"spotId": "fish_tengwangge", "spotName": "滕王阁夜钓台", "slotId": "fish_tengwangge_west"}, ".panel, .modal-card"),
        ("panel_resident", "resident", None, ".panel, .modal-card"),
        ("panel_chat", "chat", None, ".panel, .modal-card, .chat-panel"),
        ("panel_quests", "quests", None, ".panel, .modal-card"),
        ("panel_shop", "shop", None, ".panel, .modal-card"),
    ]
    paths: list[Path] = []
    for name, panel_id, payload, selector in specs:
        arg = json.dumps(payload, ensure_ascii=False) if payload else "undefined"
        page.evaluate(f"() => window.__nc.openPanel('{panel_id}', {arg})")
        page.wait_for_timeout(900)
        # Try clicking fishing compendium tab or uniform tab if present for richer visuals
        if panel_id == "fishing":
            btn = page.locator("button:has-text('图鉴')").first
            if btn.count() > 0:
                btn.click()
                page.wait_for_timeout(500)
        if panel_id == "resident":
            btn = page.locator("button:has-text('校服'), button:has-text('形象'), button:has-text('试穿')").first
            if btn.count() > 0:
                btn.click()
                page.wait_for_timeout(900)
        if panel_id == "chat":
            page.evaluate("""() => {
              const off = document.querySelector('.chat-offline');
              if (off) off.remove();
              const box = document.querySelector('.chat-box');
              if (box) {
                box.innerHTML = '';
                const msgs = [
                  ['', '今晚秋水广场一起看烟花吗？', '豫章小陈 · 20:18'],
                  ['mine', '走起！我开着熊猫 GT 刚下八一大桥', '我 · 20:18'],
                  ['', '滕王阁西侧木台刚刚钓到一条金鳞锦鲤！', '赣江渔友 · 20:19'],
                  ['', '求拉同乘，就在南昌之星门口等～', '师大同学 · 20:20'],
                ];
                for (const [cls, body, meta] of msgs) {
                  const d = document.createElement('div');
                  d.className = 'chat-msg' + (cls ? ' ' + cls : '');
                  d.setAttribute('data-v-chat', '');
                  const p = document.createElement('p');
                  p.textContent = body;
                  p.style.cssText = cls === 'mine'
                    ? 'margin:0;padding:10px 13px;border-radius:12px 12px 4px 12px;background:#0f7a6a;border:1px solid #0f7a6a;color:#fffdf8;font-size:13.5px;line-height:1.5;'
                    : 'margin:0;padding:10px 13px;border-radius:12px 12px 12px 4px;background:#fffdf8;border:1px solid rgba(22,24,28,.12);color:#16181c;font-size:13.5px;line-height:1.5;';
                  const s = document.createElement('span');
                  s.className = 'mono';
                  s.textContent = meta;
                  s.style.cssText = 'display:block;margin-top:3px;font-size:10px;color:#625f56;' + (cls === 'mine' ? 'text-align:right;' : '');
                  d.style.cssText = 'max-width:82%;align-self:' + (cls === 'mine' ? 'flex-end' : 'flex-start') + ';';
                  d.appendChild(p); d.appendChild(s); box.appendChild(d);
                }
              }
              const inp = document.querySelector('.chat-form input');
              if (inp) { inp.removeAttribute('disabled'); inp.setAttribute('placeholder', '对全城居民说点什么（最多 80 字）'); }
            }""")
            page.wait_for_timeout(200)
        out = PANELS_DIR / f"{name}.png"
        # Crop to the active panel element if found; otherwise fallback full viewport
        el = page.locator(selector).first
        if el.count() > 0 and el.is_visible():
            el.screenshot(path=str(out))
        else:
            page.screenshot(path=str(out))
        print("panel:", out.name, flush=True)
        paths.append(out)
        page.evaluate("() => window.__nc.openPanel('')")
        page.wait_for_timeout(200)
    ctx.close()
    return paths


def main() -> None:
    srv, base_url = start_server()
    mocks = make_mock_responses()
    print("serving", base_url, flush=True)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=GPU_ARGS)
            ctx = browser.new_context(viewport={"width": W, "height": H}, locale="zh-CN")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            install_mocks(page, mocks)
            page.goto(base_url + "/", wait_until="domcontentloaded", timeout=60000)
            wait_ready(page)
            shots = capture_shots(page)
            ctx.close()

            panels = capture_panels(browser, base_url, mocks)
            browser.close()
            if errors:
                print("pageerrors:", errors[:5], flush=True)
            # Quick contact sheet for shot inspection
            import subprocess
            subprocess.run([
                "ffmpeg", "-y", "-loglevel", "error",
                *[arg for pth in shots[:6] for arg in ("-i", str(pth))],
                "-filter_complex",
                "[0]scale=640:360[a];[1]scale=640:360[b];[2]scale=640:360[c];"
                "[3]scale=640:360[d];[4]scale=640:360[e];[5]scale=640:360[f];"
                "[a][b][c]hstack=3[t];[d][e][f]hstack=3[bt];[t][bt]vstack=2",
                "-frames:v", "1", "-q:v", "2", str(WORK / "preview_shots.jpg"),
            ], check=True)
            print("done:", len(shots), "shots,", len(panels), "panels", flush=True)
    finally:
        srv.shutdown()


if __name__ == "__main__":
    main()
