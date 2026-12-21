#!/usr/bin/env python3
"""Verify the PWA offline shell for 网上南昌 (Playwright + Chromium).

Builds the web client twice (default base '/' and VITE_PUBLIC_BASE=/nanchang333000/),
serves each dist through a small static server with the matching path prefix, and
checks manifest markup/fields/icons, service worker registration/scope/control,
cached app shell, offline reload + deep-link navigation fallback, and that API
requests are never cached. It also boots the Vite dev server and asserts no
service worker registers in dev mode.

Usage:
  python3 scripts/verify_pwa.py

Exit code is non-zero when any check fails.
"""
import functools
import http.server
import json
import mimetypes
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DIST = WEB / "dist"
SUB_BASE = "/nanchang333000/"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("audio/mp4", ".m4a")

fails: list[str] = []


def check(name: str, cond: bool, detail: object = "") -> bool:
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else " :: " + str(detail)[:300]))
    if not cond:
        fails.append(name)
    return bool(cond)


def png_size(data: bytes):
    if len(data) < 24 or not data.startswith(PNG_MAGIC) or data[12:16] != b"IHDR":
        return None
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")


def run_build(base: str | None, out_dir: Path | None) -> bool:
    env = os.environ.copy()
    if base is None:
        env.pop("VITE_PUBLIC_BASE", None)
    else:
        env["VITE_PUBLIC_BASE"] = base
    cmd = ["npx", "vite", "build"]
    if out_dir is not None:
        cmd += ["--outDir", str(out_dir), "--emptyOutDir"]
    proc = subprocess.run(cmd, cwd=WEB, env=env, text=True, capture_output=True)
    if proc.returncode != 0:
        print(proc.stdout[-2000:])
        print(proc.stderr[-2000:])
    return proc.returncode == 0


class DistHandler(http.server.SimpleHTTPRequestHandler):
    base_prefix = "/"

    def log_message(self, *args):
        pass

    def translate_path(self, path):
        root = Path(self.directory).resolve()
        raw = urllib.parse.urlsplit(path).path
        if not raw.startswith(self.base_prefix):
            return str(root / "__not_found__")
        rel = urllib.parse.unquote(raw[len(self.base_prefix):])
        target = (root / rel).resolve()
        try:
            target.relative_to(root)
        except ValueError:
            return str(root / "__not_found__")
        if target.is_dir():
            index = target / "index.html"
            return str(index) if index.is_file() else str(root / "__not_found__")
        if target.is_file():
            return str(target)
        # SPA history fallback for extensionless routes (also lets us probe API paths).
        if Path(rel).suffix == "":
            return str(root / "index.html")
        return str(root / "__not_found__")


def start_server(dist: Path, base: str):
    handler = functools.partial(type("BoundDistHandler", (DistHandler,), {"base_prefix": base}), directory=str(dist))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, httpd.server_address[1]


def verify_target(p, label: str, dist: Path, base: str) -> None:
    httpd, port = start_server(dist, base)
    origin = f"http://127.0.0.1:{port}"
    app_url = f"{origin}{base}"
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context()
    page = ctx.new_page()
    page.set_default_timeout(15000)
    try:
        page.goto(app_url, wait_until="load")

        # ---- Manifest markup ----
        manifest_href = page.evaluate(
            """() => { const el = document.querySelector('link[rel="manifest"]'); return el ? new URL(el.href).toString() : null; }"""
        )
        check(f"{label}: <link rel=manifest> present", manifest_href == f"{app_url}manifest.webmanifest", manifest_href)

        theme_meta = page.evaluate(
            """() => { const el = document.querySelector('meta[name="theme-color"]'); return el ? el.getAttribute('content') : null; }"""
        )
        apple_href = page.evaluate(
            """() => { const el = document.querySelector('link[rel="apple-touch-icon"]'); return el ? new URL(el.href).toString() : null; }"""
        )
        icon_hrefs = page.evaluate(
            """() => Array.from(document.querySelectorAll('link[rel="icon"]')).map((el) => new URL(el.href).toString())"""
        )
        module_src = page.evaluate(
            """() => { const el = document.querySelector('script[type="module"]'); return el ? el.src : null; }"""
        )
        module_path = urllib.parse.urlsplit(module_src).path if module_src else ""
        check(f"{label}: module script served under base", module_path.startswith(f"{base}assets/"), module_src)
        check(f"{label}: icon link under base", bool(icon_hrefs) and all(h.startswith(origin + base) for h in icon_hrefs), icon_hrefs)

        # ---- Manifest contents ----
        res = ctx.request.get(f"{app_url}manifest.webmanifest")
        ctype = res.headers.get("content-type", "")
        check(f"{label}: manifest fetchable as JSON", res.ok and "json" in ctype, f"status={res.status} type={ctype}")
        manifest = {}
        try:
            manifest = res.json()
        except Exception as err:  # noqa: BLE001
            check(f"{label}: manifest parses", False, err)
        if manifest:
            required = ["name", "short_name", "start_url", "display", "theme_color", "background_color", "icons"]
            missing = [key for key in required if not manifest.get(key)]
            check(f"{label}: manifest has required fields", not missing, f"missing={missing}")
            check(f"{label}: manifest display standalone", manifest.get("display") == "standalone", manifest.get("display"))
            check(f"{label}: manifest theme color", manifest.get("theme_color") == "#16181c", manifest.get("theme_color"))
            check(f"{label}: manifest background color", manifest.get("background_color") == "#f4f0e6", manifest.get("background_color"))
            start_resolved = urllib.parse.urljoin(f"{app_url}manifest.webmanifest", manifest.get("start_url", ""))
            scope_resolved = urllib.parse.urljoin(f"{app_url}manifest.webmanifest", manifest.get("scope", "./"))
            check(f"{label}: manifest start_url resolves to base", start_resolved == app_url, start_resolved)
            check(f"{label}: manifest scope resolves to base", scope_resolved == app_url, scope_resolved)
            check(f"{label}: meta theme-color matches manifest", theme_meta == manifest.get("theme_color"), theme_meta)

            icon_dims = {}
            icons_ok = True
            icon_detail = []
            for icon in manifest.get("icons", []):
                icon_url = urllib.parse.urljoin(f"{app_url}manifest.webmanifest", icon.get("src", ""))
                r = ctx.request.get(icon_url)
                body = r.body()
                dims = png_size(body) if r.ok else None
                icon_dims[icon.get("sizes")] = dims
                if not r.ok or dims is None or not icon_url.startswith(origin + base) or icon.get("type") != "image/png":
                    icons_ok = False
                    icon_detail.append(f"{icon.get('src')}: status={r.status} dims={dims} url={icon_url}")
                elif f"{dims[0]}x{dims[1]}" != icon.get("sizes"):
                    icons_ok = False
                    icon_detail.append(f"{icon.get('src')}: declared {icon.get('sizes')} actual {dims}")
            check(f"{label}: manifest icons are real PNGs on base", icons_ok, icon_detail)
            check(f"{label}: manifest has 192 PNG", icon_dims.get("192x192") == (192, 192), icon_dims)
            check(f"{label}: manifest has 512 PNG", icon_dims.get("512x512") == (512, 512), icon_dims)

        apple_res = ctx.request.get(apple_href) if apple_href else None
        apple_dims = png_size(apple_res.body()) if apple_res and apple_res.ok else None
        check(f"{label}: apple-touch-icon is 180 PNG on base", bool(apple_href and apple_href.startswith(origin + base) and apple_dims == (180, 180)), f"{apple_href} {apple_dims}")

        # ---- Service worker registration ----
        sw = page.evaluate(
            """async () => {
              if (!('serviceWorker' in navigator)) return { supported: false };
              const timeout = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 15000));
              const ready = navigator.serviceWorker.ready.then((reg) => {
                const worker = reg.active || reg.waiting || reg.installing;
                return {
                  supported: true,
                  scope: reg.scope,
                  scriptURL: worker ? worker.scriptURL : null,
                  state: worker ? worker.state : null,
                };
              });
              return Promise.race([ready, timeout]);
            }"""
        )
        check(f"{label}: service worker registered", bool(sw.get("supported") and not sw.get("timeout")), sw)
        check(f"{label}: service worker scope matches base", sw.get("scope") == app_url, sw.get("scope"))
        check(f"{label}: service worker script under base", sw.get("scriptURL") == f"{app_url}sw.js", sw.get("scriptURL"))

        controlled = False
        try:
            page.wait_for_function("() => !!navigator.serviceWorker.controller", timeout=10000)
            controlled = True
        except PlaywrightTimeoutError:
            page.reload(wait_until="load")
            try:
                page.wait_for_function("() => !!navigator.serviceWorker.controller", timeout=10000)
                controlled = True
            except PlaywrightTimeoutError:
                controlled = False
        check(f"{label}: page is controlled by service worker", controlled)

        # ---- App shell cache ----
        cache_info = page.evaluate(
            """async () => {
              const keys = await caches.keys();
              const shellKey = keys.find((k) => k.startsWith('nanchang-shell-'));
              const runtimeKey = keys.find((k) => k.startsWith('nanchang-runtime-'));
              const shellUrls = shellKey ? (await (await caches.open(shellKey)).keys()).map((r) => new URL(r.url).pathname) : [];
              const runtimeUrls = runtimeKey ? (await (await caches.open(runtimeKey)).keys()).map((r) => new URL(r.url).pathname) : [];
              return { keys, shellKey, runtimeKey, shellUrls, runtimeUrls };
            }"""
        )
        expected_shell = [
            base + "index.html",
            base + "manifest.webmanifest",
            base + "icons/icon-192.png",
            base + "icons/icon-512.png",
        ]
        missing_shell = [path for path in expected_shell if path not in cache_info["shellUrls"]]
        check(f"{label}: versioned shell cache populated", bool(cache_info["shellKey"]) and not missing_shell, f"{cache_info['shellKey']} missing={missing_shell}")
        check(f"{label}: cache names are versioned", any(k.startswith("nanchang-shell-v") for k in cache_info["keys"]), cache_info["keys"])

        # Controlled reload: lets the service worker cache hashed JS/CSS at runtime.
        page.reload(wait_until="load")
        try:
            page.wait_for_function(
                """async () => {
                  const keys = await caches.keys();
                  const runtime = keys.find((k) => k.startsWith('nanchang-runtime-'));
                  if (!runtime) return false;
                  const reqs = await (await caches.open(runtime)).keys();
                  const paths = reqs.map((r) => new URL(r.url).pathname);
                  return paths.some((p) => p.startsWith(BASE_HINT) && /\\.js$/.test(p)) && paths.some((p) => p.startsWith(BASE_HINT) && /\\.css$/.test(p));
                }""".replace("BASE_HINT", json.dumps(base)),
                timeout=10000,
            )
            runtime_ok = True
        except PlaywrightTimeoutError:
            runtime_ok = False
        check(f"{label}: runtime cache holds hashed JS/CSS", runtime_ok)

        # API requests must bypass Cache Storage even when the server returns 200.
        # cache: 'no-store' keeps the browser HTTP cache out of this probe.
        probe_url = f"{app_url}api/v1/offline-probe"
        online_status = page.evaluate("(u) => fetch(u, { cache: 'no-store' }).then((r) => r.status).catch(() => -1)", probe_url)
        check(f"{label}: API probe reachable online (server 200)", online_status == 200, online_status)

        # ---- Offline behavior ----
        ctx.set_offline(True)
        page.reload(wait_until="load", timeout=30000)
        page.wait_for_function(
            """() => { const app = document.querySelector('#app'); return !!app && app.children.length > 0; }""",
            timeout=15000,
        )
        offline_title = page.title()
        offline_mounted = page.evaluate("() => document.querySelector('#app').children.length > 0")
        check(f"{label}: offline reload serves cached app shell", offline_mounted and "网上南昌" in offline_title, f"title={offline_title!r} mounted={offline_mounted}")
        check(f"{label}: offline reload stays controlled", page.evaluate("() => !!navigator.serviceWorker.controller"))

        offline_api = page.evaluate("(u) => fetch(u, { cache: 'no-store' }).then(() => 'resolved', () => 'rejected')", probe_url)
        check(f"{label}: API request not served from cache offline", offline_api == "rejected", offline_api)

        deep_url = f"{app_url}offline/deep-link"
        page.goto(deep_url, wait_until="load", timeout=30000)
        page.wait_for_function(
            """() => { const app = document.querySelector('#app'); return !!app && app.children.length > 0; }""",
            timeout=15000,
        )
        check(f"{label}: offline deep-link navigation falls back to app shell", "网上南昌" in page.title(), page.title())
        ctx.set_offline(False)
    except Exception as err:  # noqa: BLE001
        check(f"{label}: verification completed without exception", False, f"{type(err).__name__}: {err}")
    finally:
        try:
            ctx.close()
            browser.close()
        finally:
            httpd.shutdown()
            httpd.server_close()


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port: int, timeout: float = 25.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def verify_dev_no_sw(p) -> None:
    label = "dev mode"
    port = free_port()
    env = os.environ.copy()
    env.pop("VITE_PUBLIC_BASE", None)
    proc = subprocess.Popen(
        ["npx", "vite", "--host", "127.0.0.1", "--port", str(port), "--strictPort"],
        cwd=WEB,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    browser = None
    try:
        if not check(f"{label}: vite dev server starts", wait_port(port), f"port={port}"):
            return
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context()
        page = ctx.new_page()
        sw_requests: list[str] = []
        page.on("request", lambda req: sw_requests.append(req.url) if urllib.parse.urlsplit(req.url).path.endswith("/sw.js") else None)
        page.goto(f"http://127.0.0.1:{port}/", wait_until="load")
        page.wait_for_timeout(800)
        regs = page.evaluate("async () => (await navigator.serviceWorker.getRegistrations()).length")
        check(f"{label}: no service worker registered or fetched", regs == 0 and not sw_requests, f"registrations={regs} sw_requests={sw_requests}")
        ctx.close()
    except Exception as err:  # noqa: BLE001
        check(f"{label}: dev check completed without exception", False, f"{type(err).__name__}: {err}")
    finally:
        if browser is not None:
            browser.close()
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass


def main() -> int:
    tmp_dir = Path(tempfile.mkdtemp(prefix="nc-pwa-subpath-"))
    try:
        sub_ok = check(
            f"build VITE_PUBLIC_BASE={SUB_BASE}",
            run_build(SUB_BASE, tmp_dir),
        )
        default_ok = check("build default base /", run_build(None, None))
        if not (sub_ok and default_ok):
            print(f"\n{len(fails)} check(s) failed")
            return 1

        with sync_playwright() as p:
            verify_target(p, "default base /", DIST, "/")
            verify_target(p, f"subpath {SUB_BASE}", tmp_dir, SUB_BASE)
            verify_dev_no_sw(p)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    if fails:
        print(f"\n{len(fails)} check(s) failed:")
        for name in fails:
            print("  - " + name)
        return 1
    print("\nAll PWA checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
