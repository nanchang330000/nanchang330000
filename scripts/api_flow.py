#!/usr/bin/env python3
"""End-to-end API flow against a running gateway. Stdlib only."""
import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("NC_BASE", "http://localhost:8088")).rstrip("/")
ADMIN_USER = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASS = os.environ.get("ADMIN_PASSWORD", "admin123456")
STAMP = str(int(time.time()))[-6:]
FAILS = []


class Client:
    def __init__(self):
        self.cookie = ""

    def call(self, method, path, body=None, headers=None):
        data = None
        hdrs = {"Accept": "application/json"}
        if self.cookie:
            hdrs["Cookie"] = self.cookie
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(BASE + path, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw = resp.read().decode("utf-8")
                set_cookie = resp.headers.get("Set-Cookie")
                if set_cookie:
                    token = set_cookie.split(";")[0]
                    self.cookie = "" if token.endswith("=") else token
                return resp.status, (json.loads(raw) if raw and raw.startswith("{") else raw)
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8")
            try:
                payload = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                payload = raw
            return e.code, payload


def check(name, cond, detail=""):
    if cond:
        print(f"ok   {name}")
    else:
        print(f"FAIL {name} {detail}")
        FAILS.append(name)


def luhn_valid(s):
    total = 0
    double = True
    for ch in reversed(s[:-1]):
        d = int(ch)
        if double:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        double = not double
    return (10 - total % 10) % 10 == int(s[-1])


def main():
    meta = Client()
    st, m = meta.call("GET", "/api/v1/meta")
    check("meta", st == 200 and "world_version" in (m or {}), str((st, m)))
    check("meta flags", st == 200 and "presence_enabled" in m.get("flags", {}))
    st, g = meta.call("POST", "/api/v1/guest")
    check("guest token", st == 201 and g.get("guest_token"), str((st, g)))

    a = Client()
    username = f"smoke_{STAMP}"
    st, reg = a.call("POST", "/api/v1/auth/register", {
        "username": username, "password": "Test1234pass", "nickname": f"测试{STAMP[-4:]}",
        "guest_token": g.get("guest_token"),
        "guest_progress": {"balance": 60, "quests": ["q_downstairs"], "stamps": ["stamp_qiushui"], "best_score": 50},
    })
    prof = (reg or {}).get("profile", {}) if isinstance(reg, dict) else {}
    rno = prof.get("resident", {}).get("resident_no", "")
    check("register + guest merge", st == 201 and len(rno) == 15 and luhn_valid(rno), str((st, reg)))
    check("guest merge balance capped", prof.get("wallet", {}).get("balance") == 60, str(prof.get("wallet")))
    check("guest merge stamps", "stamp_qiushui" in prof.get("stamps", []), str(prof.get("stamps")))

    st, r = a.call("POST", "/api/v1/quests/q_downstairs/complete", headers={"Idempotency-Key": f"q-{STAMP}"})
    check("downstairs already merged", st == 200 and r.get("completed") is False, str((st, r)))
    st, r = a.call("POST", "/api/v1/quests/q_metro/complete")
    check("non-client quest rejected", st == 409 and r.get("code") == "quest_not_client_completable", str((st, r)))

    save = prof.get("save", {})
    state = save.get("state", {})
    st, r = a.call("POST", "/api/v1/save", {"base_revision": save.get("revision"), "state": state})
    check("save revision bump", st == 200 and r.get("revision") == save.get("revision") + 1, str((st, r)))
    st, r = a.call("POST", "/api/v1/save", {"base_revision": save.get("revision"), "state": state})
    check("save conflict 409", st == 409 and r.get("code") == "revision_conflict" and "save" in r, str((st, r)))
    state.setdefault("inventory", {})["active_uniform"] = "uniform_ncu"
    st, r = a.call("POST", "/api/v1/save", {"base_revision": save.get("revision") + 1, "state": state})
    check("save uniform active", st == 200 and r.get("state", {}).get("inventory", {}).get("active_uniform") == "uniform_ncu", str((st, r)))
    st, r = a.call("POST", "/api/v1/alumni/checkins", {"uniform_id": "uniform_ncu"})
    check("alumni checkin", st == 200 and r.get("duplicate") is False and r.get("reward") == 5 and r.get("school_name") == "南昌大学", str((st, r)))
    st, r = a.call("POST", "/api/v1/alumni/checkins", {"uniform_id": "uniform_ncu"})
    check("alumni checkin duplicate", st == 200 and r.get("duplicate") is True and r.get("reward") == 0, str((st, r)))

    st, sess = a.call("POST", "/api/v1/minigame/sessions", {"game_id": "mg_breakfast"})
    check("minigame session", st == 200 and sess.get("session_id"), str((st, sess)))
    st, sub = a.call("POST", f"/api/v1/minigame/sessions/{sess.get('session_id')}/submit", {"score": 95, "steps": []}, headers={"Idempotency-Key": f"mg-{STAMP}"})
    check("minigame submit S grade", st == 200 and sub.get("grade") == "S" and sub.get("reward") == 25 and sub.get("quest_completed") == "q_breakfast", str((st, sub)))
    best = sub.get("best_score")
    st, dup = a.call("POST", f"/api/v1/minigame/sessions/{sess.get('session_id')}/submit", {"score": 95, "steps": []})
    check("minigame double submit rejected", st == 409 and dup.get("code") == "already_completed", str((st, dup)))
    check("minigame best score", best == 95, str(best))

    # night market stall minigame (mg_stall) + hotspot multiplier 20:00-23:00 CST
    st, ss = a.call("POST", "/api/v1/minigame/sessions", {"game_id": "mg_stall"})
    check("stall session", st == 200 and ss.get("session_id") and ss.get("game_id") == "mg_stall", str((st, ss)))
    st, sub2 = a.call("POST", f"/api/v1/minigame/sessions/{ss.get('session_id')}/submit", {"score": 95, "steps": []}, headers={"Idempotency-Key": f"stall-{STAMP}"})
    cst_hour = (time.gmtime().tm_hour + 8) % 24
    want_stall = 30 if 20 <= cst_hour < 23 else 20
    check("stall submit + hotspot", st == 200 and sub2.get("game_id") == "mg_stall" and sub2.get("base_reward") == 20
          and sub2.get("reward") == want_stall and "quest_completed" not in sub2, str((st, sub2)))

    # night fishing minigame (mg_fishing): 88 -> 14 base, 19:00-23:00 hotspot x1.5, first round completes q_fishing (+10)
    st, fs = a.call("POST", "/api/v1/minigame/sessions", {"game_id": "mg_fishing"})
    check("fishing session", st == 200 and fs.get("session_id") and fs.get("game_id") == "mg_fishing", str((st, fs)))
    st, fsub = a.call("POST", f"/api/v1/minigame/sessions/{fs.get('session_id')}/submit", {"score": 88, "steps": []}, headers={"Idempotency-Key": f"fish-{STAMP}"})
    want_fish = (21 if 19 <= cst_hour < 23 else 14) + 10
    check("fishing submit + quest", st == 200 and fsub.get("game_id") == "mg_fishing" and fsub.get("base_reward") == 14
          and fsub.get("reward") == want_fish and fsub.get("quest_completed") == "q_fishing", str((st, fsub)))
    # Shengjin Tower lantern riddle minigame (mg_riddle): 100 -> 18 base + first-round q_riddle 10
    st, rs = a.call("POST", "/api/v1/minigame/sessions", {"game_id": "mg_riddle"})
    check("riddle session", st == 200 and rs.get("session_id") and rs.get("game_id") == "mg_riddle", str((st, rs)))
    st, rsub = a.call("POST", f"/api/v1/minigame/sessions/{rs.get('session_id')}/submit", {"score": 100, "steps": []}, headers={"Idempotency-Key": f"riddle-{STAMP}"})
    check("riddle submit S grade", st == 200 and rsub.get("game_id") == "mg_riddle" and rsub.get("grade") == "S"
          and rsub.get("base_reward") == 18 and rsub.get("reward") == 28 and rsub.get("quest_completed") == "q_riddle", str((st, rsub)))
    st, badg = a.call("POST", "/api/v1/minigame/sessions", {"game_id": "mg_nope"})
    check("unknown minigame rejected", st == 400 and badg.get("code") == "invalid_param", str((st, badg)))

    st, ride = a.call("POST", "/api/v1/metro/rides", {"from_station": "ms_qiushui", "to_station": "ms_tengwangge"})
    check("metro ride start", st == 200 and ride.get("ride_id"), str((st, ride)))
    st, r = a.call("POST", f"/api/v1/metro/rides/{ride.get('ride_id')}/complete")
    check("metro too short rejected", st == 409 and r.get("code") == "ride_too_short", str((st, r)))
    st, cr = a.call("POST", "/api/v1/cruises/rides", {"from_dock": "dock_tengwangge", "to_dock": "dock_qiushui"})
    check("cruise ride start", st == 200 and cr.get("ride_id") and cr.get("duration_s") == 28 and cr.get("min_complete_after_s") == 15, str((st, cr)))
    st, r = a.call("POST", f"/api/v1/cruises/rides/{cr.get('ride_id')}/complete")
    check("cruise too short rejected", st == 409 and r.get("code") == "ride_too_short", str((st, r)))
    st, r = a.call("POST", "/api/v1/cruises/rides", {"from_dock": "dock_tengwangge", "to_dock": "dock_tengwangge"})
    check("cruise same dock rejected", st == 400 and r.get("code") == "invalid_param", str((st, r)))
    time.sleep(15.5)
    st, r = a.call("POST", f"/api/v1/metro/rides/{ride.get('ride_id')}/complete", headers={"Idempotency-Key": f"ride-{STAMP}"})
    check("metro complete + quest", st == 200 and r.get("completed") and r.get("quest_completed") == "q_metro" and r.get("exit", {}).get("station_id") == "ms_tengwangge", str((st, r)))
    st, r = a.call("POST", f"/api/v1/cruises/rides/{cr.get('ride_id')}/complete", headers={"Idempotency-Key": f"cruise-{STAMP}"})
    check("cruise complete + daily reward", st == 200 and r.get("completed") and r.get("daily_first") and r.get("reward") == 10 and r.get("exit", {}).get("dock_id") == "dock_qiushui", str((st, r)))
    st, r = a.call("POST", f"/api/v1/cruises/rides/{cr.get('ride_id')}/complete", headers={"Idempotency-Key": f"cruise2-{STAMP}"})
    check("cruise duplicate complete", st == 200 and r.get("duplicate") is True and r.get("reward") == 0, str((st, r)))

    st, r = a.call("POST", "/api/v1/stamps/stamp_bridge_bayi", {"source": "crossing"}, headers={"Idempotency-Key": f"st-{STAMP}"})
    check("stamp grant + first stamp quest", st == 200 and r.get("granted") and r.get("quest_completed") == "q_first_stamp" and r.get("reward") == 50, str((st, r)))
    st, r = a.call("POST", "/api/v1/stamps/stamp_bridge_bayi", {"source": "crossing"}, headers={"Idempotency-Key": f"st2-{STAMP}"})
    check("stamp idempotent", st == 200 and r.get("granted") is False and r.get("reward") == 0, str((st, r)))
    st, r = a.call("POST", "/api/v1/stamps/stamp_tengwangge", {"source": "arrive"})
    check("poem stamp rejected on client endpoint", st == 400 and r.get("code") == "stamp_not_client_grantable", str((st, r)))

    st, r = a.call("POST", "/api/v1/landmarks/tengwangge/poem", {"answers": [0, 0, 0]})
    check("poem pass grants stamp", st == 200 and r.get("passed") and r.get("stamp_granted") and r.get("reward") == 20, str((st, r)))
    time.sleep(1.1)
    st, r = a.call("POST", "/api/v1/landmarks/tengwangge/poem", {"answers": [1, 1, 1]})
    check("poem fail no stamp", st == 200 and not r.get("passed") and not r.get("stamp_granted"), str((st, r)))

    st, r = a.call("POST", "/api/v1/shop/purchase", {"item_id": "vh_hongcheng_car"}, headers={"Idempotency-Key": f"buy-{STAMP}"})
    check("purchase insufficient funds", st == 409 and r.get("code") == "insufficient_funds", str((st, r)))

    st, r = a.call("POST", "/api/v1/events/fountain/attend", headers={"Idempotency-Key": f"f-{STAMP}"})
    check("fountain attend outside window or granted", st in (200, 409), str((st, r)))
    st, r = a.call("POST", "/api/v1/events/fireworks/attend", headers={"Idempotency-Key": f"fw-{STAMP}"})
    check("fireworks attend outside window or granted", st in (200, 409), str((st, r)))
    st, r = a.call("POST", "/api/v1/events/ev_flag_weekend/attend")
    check("flag event not attendable", st == 400 and r.get("code") == "invalid_param", str((st, r)))

    st, me = a.call("GET", "/api/v1/me")
    check("me profile", st == 200 and me.get("resident", {}).get("resident_no") == rno, str(st))
    check("me alumni checkins", "uniform_ncu" in (me.get("alumni_checkins") or []), str(me.get("alumni_checkins")))

    # leaderboards: public view and personal ranks
    st, lb = meta.call("GET", "/api/v1/leaderboards")
    check("leaderboards public", st == 200 and all(k in lb for k in ("bridges", "breakfast", "fishing", "riddle", "alumni")), str((st, lb)))
    st, lb = a.call("GET", "/api/v1/leaderboards")
    bf = lb.get("breakfast", {}) if isinstance(lb, dict) else {}
    br = lb.get("bridges", {}) if isinstance(lb, dict) else {}
    al = lb.get("alumni", {}) if isinstance(lb, dict) else {}
    fi = lb.get("fishing", {}) if isinstance(lb, dict) else {}
    ri = lb.get("riddle", {}) if isinstance(lb, dict) else {}
    check("leaderboards breakfast me", st == 200 and bf.get("me", {}).get("value") == 95 and bf.get("me", {}).get("rank", 0) >= 1
          and any(e.get("nickname") == f"测试{STAMP[-4:]}" for e in bf.get("entries", [])), str(bf.get("me")))
    check("leaderboards fishing me", st == 200 and fi.get("me", {}).get("value") == 88 and fi.get("me", {}).get("rank", 0) >= 1
          and any(e.get("nickname") == f"测试{STAMP[-4:]}" for e in fi.get("entries", [])), str(fi.get("me")))
    check("leaderboards riddle me", st == 200 and ri.get("me", {}).get("value") == 100 and ri.get("me", {}).get("rank", 0) >= 1
          and any(e.get("nickname") == f"测试{STAMP[-4:]}" for e in ri.get("entries", [])), str(ri.get("me")))
    check("leaderboards bridges me", st == 200 and br.get("me", {}).get("value", 0) >= 1 and br.get("total_stamps", 0) >= 8, str(br.get("me")))
    check("leaderboards alumni entry", st == 200 and any(e.get("uniform_id") == "uniform_ncu" and e.get("school_name") == "南昌大学" for e in al.get("entries", []))
          and al.get("me", {}).get("uniform_id") == "uniform_ncu", str(al.get("me")))

    # second player for reporting + sanctions
    b = Client()
    uname2 = f"target_{STAMP}"
    st, reg2 = b.call("POST", "/api/v1/auth/register", {"username": uname2, "password": "Test1234pass", "nickname": f"目标{STAMP[-4:]}"})
    target_id = reg2.get("profile", {}).get("account", {}).get("id") if isinstance(reg2, dict) else None
    check("second player register", st == 201 and target_id, str((st, reg2)))
    st, rp = a.call("POST", "/api/v1/reports", {"target_player_id": target_id, "reason": "nickname", "detail": "自动冒烟举报"})
    check("report created", st == 201 and rp.get("report_id"), str((st, rp)))
    st, rp2 = a.call("POST", "/api/v1/reports", {"target_player_id": target_id, "reason": "other", "detail": "重复"})
    check("report dedup open", st == 200 and rp2.get("duplicate") is True, str((st, rp2)))

    st, r = a.call("POST", "/api/v1/analytics/events", {"anon_id": "smoke-anon", "events": [
        {"event_id": f"ev-{STAMP}-1", "name": "boot_ready", "client_ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "props": {"load_ms": 1234, "quality": "auto", "tiles_loaded": 9}},
        {"event_id": f"ev-{STAMP}-1", "name": "boot_ready", "client_ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "props": {"load_ms": 1234}},
    ]})
    check("analytics dedup", st == 200 and r.get("accepted") == 1 and r.get("duplicates") == 1, str((st, r)))
    st, _ = meta.call("POST", "/api/v1/client-errors", {"message": "smoke test error", "stack": "smoke", "app_build": "dev", "world_version": m.get("world_version")})
    check("client errors accepted", st == 204, str(st))

    # admin flow
    admin = Client()
    st, r = a.call("GET", "/admin/api/v1/reports")
    check("resident cannot use admin api", st == 401, str(st))
    st, al = admin.call("POST", "/admin/api/v1/auth/login", {"username": ADMIN_USER, "password": ADMIN_PASS})
    check("admin login", st == 200 and al.get("admin"), str((st, al)))
    st, reps = admin.call("GET", "/admin/api/v1/reports?status=open")
    rep = next((x for x in reps.get("reports", []) if x["id"] == rp.get("report_id")), None) if st == 200 else None
    check("admin sees report", rep is not None, str((st, reps)))
    if rep:
        st, r = admin.call("POST", f"/admin/api/v1/reports/{rep['id']}/resolve", {"action": "ban", "note": "冒烟测试封禁"})
        check("admin resolve ban", st == 200 and r.get("action") == "ban", str((st, r)))
    st, me_b = b.call("GET", "/api/v1/me")
    check("banned session revoked", st == 401, str(st))
    b2 = Client()
    st, r = b2.call("POST", "/api/v1/auth/login", {"username": uname2, "password": "Test1234pass"})
    check("banned login blocked", st == 403 and r.get("code") == "account_banned", str((st, r)))
    st, det = admin.call("GET", f"/admin/api/v1/players/{target_id}")
    active = [s for s in det.get("sanctions", []) if not s.get("lifted_at")] if st == 200 else []
    check("admin player detail", st == 200 and len(active) >= 1, str(st))
    if active:
        st, _ = admin.call("POST", f"/admin/api/v1/players/{target_id}/sanctions/{active[0]['id']}/lift")
        check("admin lift sanction", st == 200, str(st))
    st, r = b2.call("POST", "/api/v1/auth/login", {"username": uname2, "password": "Test1234pass"})
    check("lifted player can login", st == 200, str((st, r)))

    st, fl = admin.call("GET", "/admin/api/v1/flags")
    check("admin flags list", st == 200 and fl.get("flags", {}).get("presence_enabled") is True, str((st, fl)))
    st, r = admin.call("PUT", "/admin/api/v1/flags/presence_enabled", {"value": True})
    check("admin flag set", st == 200 and r.get("value") is True, str((st, r)))

    st, anns = admin.call("GET", "/admin/api/v1/announcements")
    check("admin announcements list", st == 200, str(st))
    st, errs = admin.call("GET", "/admin/api/v1/errors")
    check("admin errors aggregate", st == 200 and any(e.get("message") == "smoke test error" for e in errs.get("errors", [])), str((st, errs)))
    st, inv = admin.call("POST", "/admin/api/v1/invites", {"max_uses": 5})
    check("admin invite create", st == 201 and inv.get("code"), str((st, inv)))
    if st == 201:
        st, _ = admin.call("DELETE", f"/admin/api/v1/invites/{inv['code']}")
        check("admin invite revoke", st == 204, str(st))
    st, gates = admin.call("GET", "/admin/api/v1/metrics/gates")
    check("admin gates metrics", st == 200 and gates.get("registrations", 0) >= 1 and gates.get("load_ms_p50") is not None, str((st, gates)))
    check("admin gates onboarding funnel", st == 200 and gates.get("funnel", {}).get("registered", 0) >= 1, str(gates.get("funnel")))

    st, logout = a.call("POST", "/api/v1/auth/logout")
    check("logout", st == 204, str(st))
    st, _ = a.call("GET", "/api/v1/me")
    check("logged out session rejected", st == 401, str(st))

    print(f"\n{len(FAILS)} failures")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
