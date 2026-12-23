#!/usr/bin/env python3
"""Rebase content/content.json positions on real WGS84 anchors.

Anchors come from OpenStreetMap (Overpass query on 2026-12-21, ODbL):
landmarks, metro stations, streets, bridges and the apartment block use OSM
coordinates; foods, early stalls and extra points of interest are small
schematic offsets around their street or landmark anchor.

World frame: origin at the north-west corner (lat 28.7059, lon 115.8350),
x east, z south, in metres. Run after fetch_osm.py; idempotent.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "content" / "content.json"
META = ROOT / "pipeline" / "data" / "osm_meta.json"

LAT0 = 28.7059
LON0 = 115.8350
M_PER_DEG_LAT = 111194.9
M_PER_DEG_LON = 97549.0


def to_world(lat: float, lon: float) -> dict:
    return {"x": round((lon - LON0) * M_PER_DEG_LON, 1), "z": round((LAT0 - lat) * M_PER_DEG_LAT, 1)}


# (lat, lon) anchors. Source: OpenStreetMap via Overpass, 2026-12-21.
LANDMARKS = {
    "lm_tengwangge": (28.684023, 115.875613),      # 滕王阁 attraction（OSM 河东岸边界内侧，东移约 190 米）
    "lm_qiushui_square": (28.68616, 115.85765),  # 秋水广场 fountain
    "lm_bayi_square": (28.67717, 115.89960),     # 八一广场
    "lm_bayi_memorial": (28.67805, 115.88462),   # 南昌八一起义纪念馆
    "lm_nc_star": (28.65940, 115.84583),         # 南昌之星摩天轮
    "lm_wanshougong": (28.67736, 115.88197),     # 万寿宫历史文化街区
    "lm_shengjinta": (28.66427, 115.89495),      # 绳金塔
    "lm_greenland_303": (28.68980, 115.85010),   # 绿地中央广场（红谷滩）
    "lm_jx_museum": (28.68043, 115.87522),       # 江西省博物馆（OSM 节点）
    "lm_jx_art_museum": (28.67723, 115.89781),   # 江西省美术馆
    "lm_youmin_temple": (28.68566, 115.89207),   # 佑民寺
    "lm_zhongshan_arcade": (28.67862, 115.88827),  # 中山路
}

STATIONS = {
    "ms_qiushui": (28.68452, 115.85477),
    "ms_tengwangge": (28.67671, 115.87290),
    "ms_wanshougong": (28.67844, 115.88099),
    "ms_bayiguan": (28.67904, 115.88673),
    "ms_bayi_square": (28.67823, 115.89851),
    "ms_ditiedasha": (28.68747, 115.84793),
    "ms_nanchangzhan": (28.66662, 115.91656),  # 地铁 2 号线南昌火车站
}

STREETS = {
    "street_wanshougong": (28.67736, 115.88197),
    "street_zhongshanlu": (28.67862, 115.88827),
    "street_shengli": (28.68276, 115.88290),
    "street_zhubaojie": (28.67598, 115.88552),
    "street_chuanshanlu": (28.67094, 115.88738),
    "street_yangzixiang": (28.67680, 115.89460),
    "street_hamajie": (28.68900, 115.88349),
    "street_dashiyuan": (28.68900, 115.88000),
}

FOODS = {
    "food_banfen": (28.6770, 115.8821),
    "food_waguantang": (28.6769, 115.8816),
    "food_baitanggao": (28.6783, 115.8886),
    "food_chaofen": (28.6824, 115.8826),
    "food_lihao": (28.6712, 115.8868),
    "food_mifenzhengrou": (28.6708, 115.8864),
    "food_mahua": (28.6762, 115.8858),
    "food_dongmitang": (28.6758, 115.8854),
    "food_crab": (28.6888, 115.8842),
    "food_pangyutou": (28.6891, 115.8832),
}

STALLS = {
    "stall_wanshougong": (28.6770, 115.8828),
    "stall_hamajie": (28.6890, 115.8840),
    "stall_dashiyuan": (28.68856, 115.88167),
}

EXTRA_POIS = {
    "poi_bike_apt": (28.6857, 115.8560),
    "poi_bike_qiushui": (28.6854, 115.8565),
    "poi_bike_tengwangge": (28.683079, 115.875900),
    "poi_visitor_wanshougong": (28.6776, 115.8828),
    "poi_visitor_tengwangge": (28.6838, 115.8776),
    "poi_view_west": (28.6900, 115.8575),
    "poi_view_star": (28.6590, 115.8465),
    "poi_book_redvalley": (28.6870, 115.8510),
    "poi_book_oldtown": (28.6790, 115.8890),
    "poi_walk_west": (28.6810, 115.8538),
    "poi_walk_east": (28.6810, 115.8770),
    "poi_market_ximazhuang": (28.6700, 115.8940),
    "poi_market_dashiyuan": (28.6886, 115.8805),
}

APARTMENT = (28.6860, 115.8558)

CROSSING_IDS = {
    "br_bayidaqiao": "八一大桥",
    "br_nanchangdaqiao": "南昌大桥",
    "br_chaoyangdaqiao": "朝阳大桥",
    "br_honggu_tunnel": "红谷隧道",
}

DIGNITY_ZONES = {
    "zone_dignity_bayi_square": [(28.6758, 115.8976), (28.6758, 115.9016), (28.6792, 115.9016), (28.6792, 115.8976)],
    "zone_dignity_bayi_memorial": [(28.6772, 115.8838), (28.6772, 115.8855), (28.6790, 115.8855), (28.6790, 115.8838)],
}


def apply() -> None:
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    meta = json.loads(META.read_text(encoding="utf-8"))

    for item in content["landmarks"]:
        if item["id"] in LANDMARKS:
            item["pos"] = to_world(*LANDMARKS[item["id"]])
    for item in content["metro"]["stations"]:
        if item["id"] in STATIONS:
            item["pos"] = to_world(*STATIONS[item["id"]])
    for item in content["streets"]:
        if item["id"] in STREETS:
            item["pos"] = to_world(*STREETS[item["id"]])
    for item in content["foods"]:
        if item["id"] in FOODS:
            item["pos"] = to_world(*FOODS[item["id"]])
    for item in content["early_stalls"]:
        if item["id"] in STALLS:
            item["pos"] = to_world(*STALLS[item["id"]])
    for item in content["extra_pois"]:
        if item["id"] in EXTRA_POIS:
            item["pos"] = to_world(*EXTRA_POIS[item["id"]])

    for crossing in content["crossings"]:
        name = CROSSING_IDS.get(crossing["id"])
        if not name or name not in meta["crossings"]:
            continue
        info = meta["crossings"][name]
        a, b = to_world(*info["a"]), to_world(*info["b"])
        if a["x"] > b["x"]:
            a, b = b, a
        crossing["trigger"] = {
            "x1": a["x"], "z1": a["z"], "x2": b["x"], "z2": b["z"],
            "half_width": info["half_width"],
        }

    spawn_w = to_world(*APARTMENT)
    tg = to_world(*LANDMARKS["lm_tengwangge"])
    yaw = math.atan2(tg["x"] - spawn_w["x"], tg["z"] - spawn_w["z"])
    for apt in content["apartments"]:
        apt["spawn"] = {"x": spawn_w["x"], "z": spawn_w["z"], "yaw": round(yaw, 3)}

    for zone in content["dignity_zones"]:
        if zone["id"] in DIGNITY_ZONES:
            zone["polygon"] = [[to_world(lat, lon)["x"], to_world(lat, lon)["z"]] for lat, lon in DIGNITY_ZONES[zone["id"]]]

    content["position_source"] = "OpenStreetMap (ODbL) 2026-12-21 anchors + schematic offsets"
    CONTENT.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("content positions rebased; spawn:", spawn_w, "yaw", round(yaw, 3))
    for c in content["crossings"]:
        print(" crossing", c["id"], c["trigger"])


if __name__ == "__main__":
    apply()
