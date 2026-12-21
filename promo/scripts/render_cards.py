#!/usr/bin/env python3
"""Render animated title cards (intro / feature reel / outro) and caption overlays."""
from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "promo" / "assets"
BUILD = Path(os.environ.get("PROMO_BUILD", "/tmp/nc-promo-build"))
RAW = BUILD / "raw"
SCREENS = BUILD / "screens"
OVERLAYS_DIR = BUILD / "overlays"

OVERLAY_TEMPLATE = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: transparent; }
  body { position: relative; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; }
  .shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(11,16,21,0) 52%, rgba(11,16,21,.48) 76%, rgba(11,16,21,.84) 100%); }
  .topshade { position: absolute; left: 0; right: 0; top: 0; height: 150px; background: linear-gradient(180deg, rgba(11,16,21,.56), transparent); }
  .wm { position: absolute; left: 60px; top: 44px; display: inline-flex; align-items: center; gap: 10px; padding: 8px 14px 8px 9px; border-radius: 999px; background: rgba(11,16,21,.56); border: 1px solid rgba(244,240,230,.16); color: rgba(244,240,230,.86); font: 700 12px/1 "SF Mono", Menlo, monospace; letter-spacing: .14em; backdrop-filter: blur(4px); }
  .wm i { width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; background: rgba(242,193,78,.14); border: 1px solid rgba(242,193,78,.55); color: #f2c14e; font: 900 13px/1 "Songti SC", "STSong", serif; }
  .main { position: absolute; left: 86px; bottom: 66px; color: #f9f5ea; }
  .chapter { display: inline-flex; align-items: center; gap: 12px; margin: 0 0 14px; font: 700 14px/1 "SF Mono", Menlo, monospace; letter-spacing: .26em; color: #f2c14e; text-shadow: 0 2px 12px rgba(0,0,0,.5); }
  .chapter::before { content: ""; width: 28px; height: 2px; background: #f2c14e; opacity: .9; }
  .title { margin: 0; font-family: "Songti SC", "STSong", "Noto Serif SC", Georgia, serif; font-weight: 900; font-size: 62px; line-height: 1.14; letter-spacing: .04em; text-shadow: 0 4px 26px rgba(0,0,0,.5); }
  .sub { margin: 12px 0 0; font-size: 22px; line-height: 1.5; letter-spacing: .03em; color: rgba(244,240,230,.86); text-shadow: 0 2px 14px rgba(0,0,0,.55); }
  .corner { position: absolute; left: 86px; bottom: 66px; display: inline-flex; align-items: center; gap: 14px; padding: 13px 20px 13px 16px; border-radius: 14px; background: rgba(11,16,21,.6); border: 1px solid rgba(244,240,230,.17); color: #f9f5ea; backdrop-filter: blur(5px); }
  .corner .dot { width: 8px; height: 8px; border-radius: 50%; background: #f2c14e; box-shadow: 0 0 0 4px rgba(242,193,78,.18); flex: none; }
  .corner b { display: block; font-family: "Songti SC", "STSong", serif; font-weight: 900; font-size: 30px; letter-spacing: .06em; line-height: 1.1; }
  .corner span { display: block; margin-top: 4px; font: 700 12px/1 "SF Mono", Menlo, monospace; letter-spacing: .18em; color: rgba(244,240,230,.62); }
</style></head><body>
  __SHADE__
  __TOPSHADE__
  __WM__
  __BODY__
</body></html>"""

OVERLAYS = [
    {"id": "ov_spawn", "kind": "main", "shade": True, "wm": False, "chapter": "01 / 一江两岸", "title": "把真实的南昌，装进浏览器", "sub": "8.8 × 7.2 公里核心区 · 9,082 栋建筑 · 2,123 条道路"},
    {"id": "ov_ferris", "kind": "main", "shade": True, "chapter": "02 / 城市地标", "title": "一江两岸，各有各的天际线", "sub": "南昌之星 · 万寿宫 · 绿地双子塔 · 12 处城市地标"},
    {"id": "ov_wsg_label", "kind": "corner", "shade": False, "title": "万寿宫街区", "sub": "老城烟火 · 牌坊与街巷"},
    {"id": "ov_greenland_label", "kind": "corner", "shade": False, "title": "红谷滩 · 绿地双子塔", "sub": "一江两岸的现代天际线"},
    {"id": "ov_bridge", "kind": "main", "shade": True, "wm": False, "chapter": "03 / 十桥护照", "title": "骑过一座桥，留下一枚章", "sub": "八一大桥盖章 +50 洪城币 · 集齐 6 枚升级「新南昌人」"},
    {"id": "ov_cruise", "kind": "main", "shade": True, "wm": False, "chapter": "04 / 赣江游船", "title": "换一个角度，看一江两岸", "sub": "滕王阁号 · 三座码头六条航线 · 每日首航 +10 洪城币"},
    {"id": "ov_minigame", "kind": "main", "shade": True, "chapter": "05 / 过早摊", "title": "南昌人的早晨，从一碗拌粉开始", "sub": "30 秒拌粉配瓦罐汤 · 每日前 5 局有洪城币奖励"},
    {"id": "ov_stall", "kind": "main", "shade": True, "wm": False, "chapter": "05 / 城市烟火", "title": "从一碗拌粉，到深夜夜市", "sub": "过早摊 30 秒拌粉 · 蛤蟆街夜市摆摊 · 热点时段收益 ×1.5"},
    {"id": "ov_fireworks", "kind": "main", "shade": True, "chapter": "06 / 城市烟花", "title": "每周六 20:30，赣江上空准时点亮", "sub": "秋水广场 · 城市活动日历可查、可带路、可到场打卡"},
    {"id": "ov_reel_top", "kind": "wm_only", "shade": False},
]


def render_overlays(browser) -> None:
    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    page = browser.new_page(viewport={"width": 1920, "height": 1080})
    for spec in OVERLAYS:
        body = ""
        if spec["kind"] == "main":
            body = f'<div class="main"><p class="chapter">{spec["chapter"]}</p><h2 class="title">{spec["title"]}</h2><p class="sub">{spec["sub"]}</p></div>'
        elif spec["kind"] == "corner":
            body = f'<div class="corner"><i class="dot"></i><div><b>{spec["title"]}</b><span>{spec["sub"]}</span></div></div>'
        html = (
            OVERLAY_TEMPLATE
            .replace("__SHADE__", '<div class="shade"></div>' if spec.get("shade") else "")
            .replace("__TOPSHADE__", '<div class="topshade"></div>' if spec.get("shade") else "")
            .replace("__WM__", '<div class="wm"><i>昌</i> 网上南昌 · V1</div>' if spec.get("wm", spec.get("kind") != "wm_only") else "")
            .replace("__BODY__", body)
        )
        page.set_content(html, wait_until="load")
        page.wait_for_timeout(100)
        page.screenshot(path=str(OVERLAYS_DIR / f'{spec["id"]}.png'), omit_background=True)
    page.close()
    print("overlays:", len(OVERLAYS), "->", OVERLAYS_DIR, flush=True)


def record_html(browser, html_path: Path, name: str, duration: float, wait_extra: float = 0.0) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, record_video_dir=str(RAW), record_video_size={"width": 1920, "height": 1080}, locale="zh-CN")
    page = ctx.new_page()
    page.goto(html_path.resolve().as_uri(), wait_until="load")
    page.wait_for_timeout(int((duration + wait_extra) * 1000))
    path = page.video.path()
    ctx.close()
    os.replace(path, RAW / f"{name}.webm")
    (RAW / f"{name}.json").write_text(json.dumps({"raw": str(RAW / f"{name}.webm"), "action_s": duration}), encoding="utf-8")
    print(f"recorded {name}: html {html_url_name(html_path)} {duration}s", flush=True)


def html_url_name(p: Path) -> str:
    return p.name


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    # Prepare feature reel with absolute screenshot URLs.
    reel_src = (ASSETS / "feature_reel.html").read_text(encoding="utf-8")
    reel_html = BUILD / "feature_reel_resolved.html"
    reel_html.write_text(reel_src.replace("__SCREENS__", SCREENS.resolve().as_uri()), encoding="utf-8")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            render_overlays(browser)
            record_html(browser, ASSETS / "intro.html", "intro", 4.4, wait_extra=0.1)
            record_html(browser, reel_html, "reel", 7.6, wait_extra=0.1)
            record_html(browser, ASSETS / "outro.html", "outro", 5.8, wait_extra=0.1)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
