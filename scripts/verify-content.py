#!/usr/bin/env python3
"""Validate content/content.json before build: IDs, references, review fields."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "content" / "content.json"
content = json.loads(path.read_text(encoding="utf-8"))
errors = []
ids = set()

def add_id(value, where):
    if not isinstance(value, str) or not value:
        errors.append(f"{where}: missing id")
        return
    if value in ids:
        errors.append(f"duplicate id: {value}")
    ids.add(value)

groups = ["landmarks", "crossings", "stamps", "streets", "foods", "uniforms", "voices",
          "vehicles", "apartments", "quests", "events", "dignity_zones", "dignity_content",
          "early_stalls", "night_markets", "riddle_spots", "itinerary_stops", "extra_pois", "titles", "tourism_passes", "merchant_coupons", "suburban_routes"]
for g in groups:
    items = content.get(g)
    if not items:
        errors.append(f"missing group: {g}")
        continue
    for item in items:
        add_id(item.get("id"), g)
for st in content["metro"]["stations"]:
    add_id(st["id"], "metro.stations")
for t in content["landmark_tasks"]:
    add_id(t["id"], "landmark_tasks")

landmark_ids = {x["id"] for x in content["landmarks"]}
stamp_ids = {x["id"] for x in content["stamps"]}
station_ids = {s["id"] for s in content["metro"]["stations"]}
line_ids = {l["id"] for l in content["metro"]["lines"]}
zone_ids = {z["id"] for z in content["dignity_zones"]}
street_ids = {s["id"] for s in content["streets"]}

for c in content["crossings"]:
    if c["stamp_id"] not in stamp_ids:
        errors.append(f"crossing {c['id']}: unknown stamp {c['stamp_id']}")
for s in content["metro"]["stations"]:
    if s["line"] not in line_ids:
        errors.append(f"station {s['id']}: unknown line")
for seg in content["metro"]["rideable_segments"]:
    if seg["from"] not in station_ids or seg["to"] not in station_ids:
        errors.append("rideable segment references unknown station")
for t in content["landmark_tasks"]:
    if t["landmark_id"] not in landmark_ids or t["stamp_id"] not in stamp_ids:
        errors.append(f"task {t['id']}: bad reference")
    if not t.get("questions") or t.get("pass_correct", 99) > len(t["questions"]):
        errors.append(f"task {t['id']}: invalid questions")
    for q in t.get("questions", []):
        if not (0 <= q.get("answer_index", -1) < len(q.get("options", []))):
            errors.append(f"task {t['id']}: answer_index out of range")
weekday_names = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
month_lengths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
month_day_re = re.compile(r"^([0-9]{2})-([0-9]{2})$")
for e in content["events"]:
    if e["landmark_id"] not in landmark_ids:
        errors.append(f"event {e['id']}: unknown landmark")
    ev_days = e.get("days", [])
    ev_dates = e.get("dates", [])
    if not isinstance(ev_days, list) or any(d not in weekday_names for d in ev_days):
        errors.append(f"event {e['id']}: unknown weekday in days")
    if not isinstance(ev_dates, list):
        errors.append(f"event {e['id']}: dates must be a list")
        ev_dates = []
    for d in ev_dates:
        m = month_day_re.match(str(d))
        valid = False
        if m:
            mo, day = int(m.group(1)), int(m.group(2))
            valid = 1 <= mo <= 12 and 1 <= day <= month_lengths[mo - 1]
        if not valid:
            errors.append(f"event {e['id']}: invalid date {d}")
    if not ev_days and not ev_dates:
        errors.append(f"event {e['id']}: needs days or dates")
for d in content["dignity_content"]:
    if not d.get("reviewed_by") or not d.get("reviewed_at"):
        errors.append(f"{d.get('id')}: missing reviewed_by or reviewed_at")
    if d["zone_id"] not in zone_ids:
        errors.append(f"{d['id']}: unknown zone {d['zone_id']}")
for f in content["foods"]:
    if f.get("street_id") and f["street_id"] not in street_ids:
        errors.append(f"food {f['id']}: unknown street")
for s in content["streets"]:
    for fid in s.get("food_ids", []):
        if fid not in {f["id"] for f in content["foods"]}:
            errors.append(f"street {s['id']}: unknown food {fid}")
voice_ids = {v["id"] for v in content["voices"]}
food_ids = {f["id"] for f in content["foods"]}
uniform_patterns = {"stripe", "chevron", "wave", "grid", "dots", "leaf", "wing", "band"}
hex_re = re.compile(r"^#[0-9a-fA-F]{6}$")
for u in content["uniforms"]:
    if not u.get("school_name"):
        errors.append(f"uniform {u.get('id')}: missing school_name")
    pal = u.get("palette") or []
    if not (2 <= len(pal) <= 4) or any(not hex_re.match(str(c)) for c in pal):
        errors.append(f"uniform {u.get('id')}: palette needs 2-4 hex colors")
    if u.get("pattern") not in uniform_patterns:
        errors.append(f"uniform {u.get('id')}: unknown pattern {u.get('pattern')}")
    if not isinstance(u.get("is_default_owned"), bool):
        errors.append(f"uniform {u.get('id')}: is_default_owned must be bool")
for m in content["night_markets"]:
    if m.get("street_id") not in street_ids:
        errors.append(f"night market {m['id']}: unknown street {m.get('street_id')}")
    if m.get("voice_id") and m["voice_id"] not in voice_ids:
        errors.append(f"night market {m['id']}: unknown voice {m['voice_id']}")
    if not (isinstance(m.get("pos"), dict) and "x" in m["pos"] and "z" in m["pos"]):
        errors.append(f"night market {m['id']}: missing pos")
clock_re = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
for gid, mg in content.get("minigames", {}).items():
    if not mg.get("duration_s") or not mg.get("reward_bands") or mg.get("daily_rewarded_rounds", -1) < 0:
        errors.append(f"minigame {gid}: invalid timing or reward bands")
    for fid in mg.get("foods", []):
        if fid not in food_ids:
            errors.append(f"minigame {gid}: unknown food {fid}")
    riddles = mg.get("riddles")
    if riddles is not None:
        if not isinstance(riddles, list) or len(riddles) < 3:
            errors.append(f"minigame {gid}: needs at least 3 riddles")
        seen_riddles = set()
        for rd in riddles if isinstance(riddles, list) else []:
            rid = rd.get("id")
            if not rid or rid in seen_riddles:
                errors.append(f"minigame {gid}: missing or duplicate riddle id {rid}")
            seen_riddles.add(rid)
            opts = rd.get("options") or []
            if not rd.get("prompt") or len(opts) < 2 or not (0 <= rd.get("answer_index", -1) < len(opts)):
                errors.append(f"minigame {gid}: invalid riddle {rid}")
        if mg.get("riddle_count") and (mg["riddle_count"] < 1 or mg["riddle_count"] > len(riddles)):
            errors.append(f"minigame {gid}: riddle_count out of range")
    hs = mg.get("hotspot")
    if hs:
        if not clock_re.match(str(hs.get("start", ""))) or not clock_re.match(str(hs.get("end", ""))):
            errors.append(f"minigame {gid}: hotspot clock invalid")
        if hs.get("multiplier", 0) < 1:
            errors.append(f"minigame {gid}: hotspot multiplier < 1")
    if gid not in content.get("economy", {}).get("minigame", {}):
        errors.append(f"minigame {gid}: missing economy entry")
    seen_fish = set()
    for f in mg.get("fish", []) or []:
        fid = f.get("id")
        if not fid or fid in seen_fish:
            errors.append(f"minigame {gid}: missing or duplicate fish id {fid}")
        seen_fish.add(fid)
        if not f.get("name") or not f.get("rarity"):
            errors.append(f"fish {fid}: missing name or rarity")
fishing_fish_ids = {f.get("id") for f in content.get("minigames", {}).get("mg_fishing", {}).get("fish", []) or []}
slot_ids = set()
for sp in content.get("fishing_spots", []):
    for sl in sp.get("slots", []) or []:
        sid = sl.get("id")
        if not sid or not str(sid).startswith(f"{sp.get('id')}_") or sid in slot_ids:
            errors.append(f"fishing slot {sid}: invalid or duplicate id")
        slot_ids.add(sid)
        if not sl.get("name") or not sl.get("intro"):
            errors.append(f"fishing slot {sid}: missing name or intro")
        fishes = sl.get("fish") or []
        if len(fishes) < 5:
            errors.append(f"fishing slot {sid}: needs at least 5 fish")
        if len(set(fishes)) != len(fishes):
            errors.append(f"fishing slot {sid}: duplicate fish")
        for fid in fishes:
            if fid not in fishing_fish_ids:
                errors.append(f"fishing slot {sid}: unknown fish {fid}")
for gid, mg in content.get("economy", {}).get("minigame", {}).items():
    if gid not in content.get("minigames", {}):
        errors.append(f"economy.minigame {gid}: no matching minigame")
quest_ids = {q["id"] for q in content.get("quests", [])}
minigame_ids = set(content.get("minigames", {}).keys())
prev_time = ""
for s in content.get("itinerary_stops", []):
    if not clock_re.match(str(s.get("time", ""))):
        errors.append(f"itinerary {s.get('id')}: invalid time {s.get('time')}")
    if prev_time and str(s.get("time")) < prev_time:
        errors.append(f"itinerary {s.get('id')}: time not ascending")
    prev_time = str(s.get("time"))
    tgt = s.get("target") or {}
    if not isinstance(tgt.get("x"), (int, float)) or not isinstance(tgt.get("z"), (int, float)):
        errors.append(f"itinerary {s.get('id')}: missing target coordinates")
    if not s.get("title") or not s.get("place") or not s.get("detail"):
        errors.append(f"itinerary {s.get('id')}: missing title/place/detail")
    d = s.get("done")
    if d:
        dtype, did = d.get("type"), d.get("id")
        if dtype == "quest" and did not in quest_ids:
            errors.append(f"itinerary {s.get('id')}: unknown quest {did}")
        elif dtype == "stamp" and did not in stamp_ids:
            errors.append(f"itinerary {s.get('id')}: unknown stamp {did}")
        elif dtype == "best" and did not in minigame_ids:
            errors.append(f"itinerary {s.get('id')}: unknown minigame {did}")
        elif dtype not in ("quest", "stamp", "best"):
            errors.append(f"itinerary {s.get('id')}: unknown done type {dtype}")
landmark_ids_all = {x["id"] for x in content["landmarks"]}
coupon_ids = {c["id"] for c in content.get("merchant_coupons", [])}
for cp in content.get("merchant_coupons", []):
    if cp.get("reward", 0) <= 0:
        errors.append(f"coupon {cp.get('id')}: reward must be > 0")
for sr in content.get("suburban_routes", []):
    q = sr.get("question", {})
    if sr.get("reward", -1) < 0 or len(q.get("options", [])) < 2 or not (0 <= q.get("answer_index", -1) < len(q.get("options", []))):
        errors.append(f"suburban route {sr.get('id')}: invalid reward or question")
for tp in content.get("tourism_passes", []):
    if tp.get("price", -1) < 0 or not tp.get("coupons"):
        errors.append(f"pass {tp.get('id')}: needs non-negative price and coupons")
    for cid in tp.get("coupons", []):
        if cid not in coupon_ids:
            errors.append(f"pass {tp.get('id')}: unknown coupon {cid}")
for e in content["events"]:
    if e.get("kind") not in ("fountain", "flag", "fireworks"):
        errors.append(f"event {e['id']}: unknown kind {e.get('kind')}")
for cr in content.get("cruises", []):
    add_id(cr.get("id"), "cruises")
    if cr.get("min_complete_after_s", 0) <= 0 or cr.get("daily_reward", -1) < 0:
        errors.append(f"cruise {cr.get('id')}: invalid timing or reward")
    docks = cr.get("docks", [])
    dock_ids = {d.get("id") for d in docks}
    if len(docks) < 2 or not cr.get("segments"):
        errors.append(f"cruise {cr.get('id')}: needs two docks and segments")
    for d in docks:
        add_id(d.get("id"), "cruise docks")
        if d.get("landmark_id") and d["landmark_id"] not in landmark_ids_all:
            errors.append(f"dock {d.get('id')}: unknown landmark {d.get('landmark_id')}")
        if d.get("voice_id") and d["voice_id"] not in voice_ids:
            errors.append(f"dock {d.get('id')}: unknown voice {d.get('voice_id')}")
    for seg in cr.get("segments", []):
        if seg.get("from") not in dock_ids or seg.get("to") not in dock_ids or seg.get("from") == seg.get("to"):
            errors.append(f"cruise {cr.get('id')}: bad segment {seg.get('from')}->{seg.get('to')}")
        if seg.get("duration_s", 0) <= 0:
            errors.append(f"cruise {cr.get('id')}: segment duration <= 0")
        if seg.get("audio_id") and seg["audio_id"] not in voice_ids:
            errors.append(f"cruise {cr.get('id')}: unknown voice {seg.get('audio_id')}")
if content.get("economy", {}).get("alumni_checkin_reward", 0) < 0:
    errors.append("economy.alumni_checkin_reward must be >= 0")
title_ids = {t["id"] for t in content.get("titles", [])}
journal = content.get("journal")
if not isinstance(journal, dict):
    errors.append("missing group: journal")
else:
    reward = journal.get("reward")
    if not isinstance(reward, int) or reward < 0:
        errors.append("journal.reward must be a non-negative integer")
    milestones = journal.get("milestones")
    if not isinstance(milestones, list) or not milestones:
        errors.append("journal.milestones must be a non-empty list")
    else:
        for m in milestones:
            if not isinstance(m, dict) or m.get("title_id") not in title_ids:
                errors.append(f"journal milestone {m}: unknown title_id")
                continue
            has_count = isinstance(m.get("count"), int) and m.get("count") > 0
            is_all = m.get("all") is True
            if has_count == is_all:
                errors.append(f"journal milestone {m.get('title_id')}: needs exactly one of count > 0 or all=true")
vehicle_by_id = {v["id"]: v for v in content.get("vehicles", [])}
shop_vehicle_ids = set()
for it in content.get("shop", []):
    if it.get("kind") not in ("vehicle", "apartment", "decor"):
        errors.append(f"shop item {it.get('item_id')}: unknown kind {it.get('kind')}")
    if it.get("price", -1) < 0:
        errors.append(f"shop item {it.get('item_id')}: negative price")
    if it.get("kind") == "vehicle":
        vid = it.get("item_id")
        shop_vehicle_ids.add(vid)
        veh = vehicle_by_id.get(vid)
        if not veh:
            errors.append(f"shop item {vid}: unknown vehicle")
        elif veh.get("price") != it.get("price"):
            errors.append(f"shop item {vid}: price {it.get('price')} != vehicle price {veh.get('price')}")
    if it.get("kind") == "decor" and not it.get("desc"):
        errors.append(f"decor {it.get('item_id')}: missing desc")
for v in content.get("vehicles", []):
    if v.get("kind") not in ("ebike", "car", "bike"):
        errors.append(f"vehicle {v.get('id')}: unknown kind {v.get('kind')}")
    if v.get("price", 0) > 0 and v["id"] not in shop_vehicle_ids:
        errors.append(f"vehicle {v['id']}: missing shop item")
apt_styles = set()
for a in content.get("apartments", []):
    style = a.get("style")
    if not style or not a.get("tagline"):
        errors.append(f"apartment {a.get('id')}: needs style and tagline")
    elif style in apt_styles:
        errors.append(f"apartment {a.get('id')}: duplicate interior style {style}")
    else:
        apt_styles.add(style)

poi_count = (len(content["landmarks"]) + len(content["metro"]["stations"]) + len(content["streets"])
             + len(content["foods"]) + len(content["early_stalls"]) + len(content["crossings"])
             + len(content["apartments"]) + len(content["extra_pois"]) + 1)
if poi_count != 61:
    errors.append(f"poi count {poi_count} != 61")

attribution = content.get("attribution")
if not isinstance(attribution, dict):
    errors.append("attribution: missing")
else:
    # GBA LoD1 heights/footprints are CC BY-NC 4.0 and require visible credit.
    for key in ("osm", "gba", "disclaimer"):
        if not str(attribution.get(key, "")).strip():
            errors.append(f"attribution: missing {key}")

evil = re.compile(r"[<>/\"'`]")
for key in ("nickname",):
    pass

if errors:
    for e in errors:
        print("content error:", e, file=sys.stderr)
    sys.exit(1)
print(f"content ok: ids={len(ids)} landmarks={len(content['landmarks'])} stamps={len(content['stamps'])} "
      f"pois={poi_count} voices={len(content['voices'])} uniforms={len(content['uniforms'])}")
