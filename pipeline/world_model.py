#!/usr/bin/env python3
"""Building data model for 网上南昌.

Turns raw OpenStreetMap building ways into architectural models that reference
real buildings: the actual footprint polygon (not a bounding box), real height
or levels when mapped, and a deterministic Nanchang-specific estimate plus
facade/roof style when the tags are missing.

All functions are deterministic so `make world` reproduces the same bytes.
"""
from __future__ import annotations

import hashlib
import math
import re
from dataclasses import dataclass

MAX_FOOT_VERTS = 24
SIMPLIFY_TOL_M = 0.35

# Shared crossing deck/portal dimensions exported to manifest.json and read by
# build_world.py, verify-world.py and web/src/game/bridges.ts.
BRIDGE_DECK_LENGTH_PAD = 80.0
TUNNEL_RAMP_LENGTH = 78.0
TUNNEL_MOUTH_INSET = 7.5
TUNNEL_MOUTH_MIN_HALF = 9.0
TUNNEL_RAMP_WALL_PAD = 6.4
MAX_ESTIMATED_SLENDERNESS = 8.0

# One storey height per building kind (metres). Chinese residential storeys are
# ~3.0 m; offices/commercial podium floors 4.0 m; station halls are far taller.
FLOOR_H_BY_KIND = {
    "apartments": 3.0, "residential": 3.0, "house": 3.2, "yes": 3.2,
    "commercial": 4.0, "retail": 4.0, "office": 4.0, "hotel": 3.6,
    "school": 3.8, "university": 3.8, "kindergarten": 3.6, "dormitory": 3.2,
    "hospital": 3.6, "train_station": 6.0, "transportation": 5.0,
    "government": 3.8, "public": 3.8, "civic": 3.8,
    "industrial": 5.5, "warehouse": 5.5, "shed": 4.0, "construction": 3.4,
    "church": 5.0, "pavilion": 4.5, "heritage": 4.5,
    "bridge": 4.0, "guardhouse": 3.2, "carport": 3.0, "parking": 3.4,
    "static_caravan": 3.0, "grandstand": 4.0, "roof": 3.0,
}

# Facade cell used above the ground floor. The writer maps these names to
# cells in the per-tile facade atlas.
FACADE_STYLES = (
    "oldtown", "stucco", "residential", "highrise", "glass",
    "office_stone", "brick", "public", "industrial", "heritage", "qilou",
)
PALETTES = (
    "default", "cbd_blue", "cbd_silver", "city_teal", "stone_warm",
    "old_warm", "old_tile_white", "old_cream_ochre", "old_terracotta",
    "old_sage_gray", "old_mosaic_sand",
    "res_warm", "hgt_camel", "hgt_modern_gray", "hgt_terracotta", "hgt_champagne",
    "civic", "campus", "campus_brick", "hospital", "mall", "hotel",
    "station", "sports", "industrial", "heritage", "qilou", "brick",
)

OLD_TOWN_PALETTES = (
    "old_tile_white",   # 1990s-2000s crisp white/cool-gray ceramic tile walk-ups
    "old_cream_ochre",  # renovated pale cream-yellow stucco/tile
    "old_terracotta",   # 1980s-90s weathered red-brown / brick-red blocks
    "old_sage_gray",    # cool slate/sage-gray concrete with teal-glass balconies
    "old_mosaic_sand",  # warm apricot-sand mosaic tile blocks
    "old_warm",         # classic warm plaster
)

HONGGUTAN_RES_PALETTES = (
    "hgt_camel",        # cream-ivory bays + camel-brown/tan stone-paint piers
    "hgt_modern_gray",  # 2015-2025 cool silver-gray + charcoal framing
    "hgt_terracotta",   # warm terracotta-tan residential towers
    "hgt_champagne",    # soft champagne-beige Art Deco compounds
)

NAME_HOTEL = re.compile(r"酒店|宾馆|饭店|旅馆|招待所")
NAME_HERITAGE = re.compile(
    r"旧址|故居|纪念堂|纪念碑|纪念馆|文庙|书院|牌坊|会馆|教堂|清真寺|宗祠|祠堂|"
    r"讲武堂|寺|庙|祠|宫|阁|塔"
)
NAME_HERITAGE_SKIP = re.compile(r"酒店|宾馆|饭店|旅馆|招待所|中心|大厦|大楼|广场|商城|市场|公寓|小区|花园|宿舍|塔楼")
NAME_SPORTS = re.compile(r"体育场|体育馆|游泳馆|球场|运动场|体育中心|健身中心|综合体育馆")
NAME_CIVIC = re.compile(
    r"图书馆|博物馆|美术馆|展览馆|展览中心|文化馆|文化宫|剧院|影城|影院|科技馆|"
    r"艺术中心|会议中心|大会堂|少年宫|青少年宫"
)
NAME_DORM = re.compile(r"学生宿舍|学生公寓|宿舍楼|宿舍")
NAME_TEACHING = re.compile(
    r"教学楼|教学大楼|实验楼|综合楼|教育大楼|教育书院|逸夫楼|艺术楼|化学楼|"
    r"成教楼|培训楼|讲堂|双理楼|王字楼|先骕楼|银干培训楼"
)
NAME_MALL = re.compile(
    r"万达广场|购物中心|购物广场|百货|商场|商城|市场|超市|大润发|天虹|王府井|银泰|"
    r"万象城|万象天地|华润万家|家家乐|铜锣湾|联发广场|缤纷城|财富广场|灯饰广场|"
    r"生活广场|旅生活广场|家居|建材城|商业城|国际广场"
)
NAME_AUTO = re.compile(
    r"^(?:Honda|丰田|日产|本田|大众|奔驰|宝马|奥迪|比亚迪|吉利|别克|雪佛兰|福特|现代|起亚)$|"
    r"汽车销售|汽车服务|4S店|4S|汽贸|车城|专卖店"
)
NAME_OFFICE = re.compile(r"大厦|中心|广场|国际|酒店|银行|写字楼|办公楼|大楼|商厦|宾馆|饭店|商城")
NAME_RESIDENTIAL = re.compile(r"小区|花园|新村|公寓|苑|家园|住宅|\d+\s*栋|栋|单元|里\d|路\d+号")
NAME_SCHOOL = re.compile(r"学校|小学|中学|幼儿园|大学|学院")
NAME_HOSPITAL = re.compile(r"医院|卫生院|疾控|妇幼")
NAME_INDUSTRIAL = re.compile(r"厂房|车间|仓库|物流|工业园")
NAME_STATION = re.compile(r"车站|火车站|客运站|地铁站|汽车站|汽车总站|客运")
NAME_PAGODA = re.compile(r"塔")
NAME_TOWER = re.compile(r"大厦|国际|中心|广场|写字楼|办公楼|酒店|银行|大楼|商厦")
NAME_NON_BUILDING = re.compile(r"栈道")
NAME_PAVILION = re.compile(r"(?:亭|连廊|长廊|戏台|莲台|牌坊|大舞台|大门|墓)$|^(?:临江轩|环漪楼|闲云馆|杏花楼)$")
NAME_LOW_COMMERCIAL = re.compile(
    r"菜场|菜市|市场|购物中心|购物广场|超市|百货|大润发|家家乐|天虹|展演中心|展馆|"
    r"博物馆|美术馆|图书馆|体育馆|万象城|万象天地|缤纷城|王府井|银泰|财富广场|灯饰广场|"
    r"旅生活广场|生活广场|华润万家"
)

# Real Nanchang district anchors in world metres (x east, z south).
# Honggutan CBD on the west bank holds the 100 m+ office towers; the east-bank
# old town (Donghu/Xihu) is mostly 3-8 storey walk-ups and shophouses.
WEST_CBD_X = (700.0, 2700.0)
WEST_CBD_Z = (1100.0, 2700.0)
# Qilou (arcade shophouse) street frontages: real OSM road centerlines for
# Zhongshan Road (way 116599963) and Shengli Road (way 170950108), simplified to
# 6 m tolerance. Only street-facing buildings within the corridor are converted.
QILOU_STREETS = (
    ((6169, 3004), (5852, 3007), (5736, 3057), (5685, 3068), (5478, 2993),
     (5325, 2971), (5220, 2973), (4633, 3047), (4386, 3049), (4225, 3096)),  # 中山路
    ((4590, 2115), (4527, 1643)),                                            # 胜利路
)
QILOU_HALF_WIDTH = 28.0

# Block-level design context. The pilot block is the Zhongshan Road to
# Wanshougong walk: a low-rise, brick-and-oldtown commercial quarter. The
# other profiles name the city's civic, museum and temple quarters so style,
# roof and roof-detail choices read as one place rather than per-building dice.
PILOT_BLOCK = {"id": "wanshougong_zhongshan", "x0": 4480.0, "x1": 5300.0,
               "z0": 2960.0, "z1": 3240.0}
NEIGHBORHOOD_CIRCLES = (
    ("bayi_civic", 6301.7, 3194.6, 650.0),
    ("museum_culture", 3923.4, 2832.1, 450.0),
    ("museum_culture", 6127.1, 3188.0, 300.0),
    ("youmin_temple", 5567.1, 2250.6, 350.0),
)


def neighborhood_profile(x: float, z: float) -> str:
    """Return the named block profile for a building centre, or '' outside."""
    if (PILOT_BLOCK["x0"] <= x <= PILOT_BLOCK["x1"]
            and PILOT_BLOCK["z0"] <= z <= PILOT_BLOCK["z1"]):
        return PILOT_BLOCK["id"]
    for name, cx, cz, radius in NEIGHBORHOOD_CIRCLES:
        if (x - cx) ** 2 + (z - cz) ** 2 <= radius * radius:
            return name
    if _in_west_cbd(x, z):
        return "honggutan_cbd"
    return ""


def crossing_geometry_spec() -> dict[str, float]:
    """Single source of truth for rendered crossing deck and tunnel ramp dimensions."""
    return {
        "bridge_deck_length_pad": BRIDGE_DECK_LENGTH_PAD,
        "tunnel_ramp_length": TUNNEL_RAMP_LENGTH,
        "tunnel_mouth_inset": TUNNEL_MOUTH_INSET,
        "tunnel_mouth_min_half": TUNNEL_MOUTH_MIN_HALF,
        "tunnel_ramp_wall_pad": TUNNEL_RAMP_WALL_PAD,
    }


def crossing_exclusion_zones(bridges: list[dict], geom: dict | None = None,
                             margin: float = 0.0) -> list[tuple[str, float, float, float, float, float, float]]:
    """Oriented rects in each crossing's local frame: (id, cx, cz, u_min, u_max, half_w, yaw)."""
    g = geom or crossing_geometry_spec()
    deck_pad = float(g.get("bridge_deck_length_pad", BRIDGE_DECK_LENGTH_PAD))
    ramp_len = float(g.get("tunnel_ramp_length", TUNNEL_RAMP_LENGTH))
    mouth_inset = float(g.get("tunnel_mouth_inset", TUNNEL_MOUTH_INSET))
    mouth_min = float(g.get("tunnel_mouth_min_half", TUNNEL_MOUTH_MIN_HALF))
    ramp_pad = float(g.get("tunnel_ramp_wall_pad", TUNNEL_RAMP_WALL_PAD))
    zones: list[tuple[str, float, float, float, float, float, float]] = []
    for br in bridges:
        t = br.get("trigger") or br
        x1, z1, x2, z2 = float(t["x1"]), float(t["z1"]), float(t["x2"]), float(t["z2"])
        dx, dz = x2 - x1, z2 - z1
        span = math.hypot(dx, dz)
        if span < 1.0:
            continue
        cx, cz = (x1 + x2) / 2.0, (z1 + z2) / 2.0
        yaw = -math.atan2(dz, dx)
        half_w = float(t["half_width"])
        if br.get("kind") == "tunnel":
            mouth_half = max(mouth_min, half_w - mouth_inset)
            ramp_hw = mouth_half + ramp_pad / 2.0 + margin
            zones.append((br["id"], cx, cz, -span / 2.0 - ramp_len - margin, -span / 2.0 + margin, ramp_hw, yaw))
            zones.append((br["id"], cx, cz, span / 2.0 - margin, span / 2.0 + ramp_len + margin, ramp_hw, yaw))
        else:
            half_len = (span + deck_pad) / 2.0 + margin
            zones.append((br["id"], cx, cz, -half_len, half_len, half_w + margin, yaw))
    return zones


def ring_hits_rect(ring: list[tuple[float, float]], x0: float, y0: float, x1: float, y1: float) -> bool:
    """True when polygon `ring` overlaps axis-aligned rectangle [x0, x1] x [y0, y1]."""
    if len(ring) < 3:
        return False
    if any(x0 <= px <= x1 and y0 <= py <= y1 for px, py in ring):
        return True
    corners = ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
    if any(point_in_ring(cx, cy, ring) for cx, cy in corners):
        return True
    rect_edges = ((corners[i], corners[(i + 1) % 4]) for i in range(4))
    n = len(ring)
    ring_edges = [(ring[i], ring[(i + 1) % n]) for i in range(n)]
    for (ax, ay), (bx, by) in rect_edges:
        for (px, py), (qx, qy) in ring_edges:
            if segments_intersect(ax, ay, bx, by, px, py, qx, qy):
                return True
    return False


def is_non_building(b: dict) -> bool:
    """Filter OSM structures tagged building=* that are not buildings (footbridges, boardwalks)."""
    if (b.get("type") or "").lower() == "bridge":
        return True
    name = str(b.get("name", "") or "")
    return bool(NAME_NON_BUILDING.search(name))


def h01(key: str) -> float:
    h = hashlib.sha256(key.encode("utf-8")).digest()
    return int.from_bytes(h[:6], "big") / float(1 << 48)


# ---------- footprint geometry ----------

def signed_area(ring: list[tuple[float, float]]) -> float:
    s = 0.0
    n = len(ring)
    for i in range(n):
        ax, az = ring[i]
        bx, bz = ring[(i + 1) % n]
        s += ax * bz - bx * az
    return s / 2.0


def polygon_area(ring: list[tuple[float, float]]) -> float:
    return abs(signed_area(ring)) if len(ring) >= 3 else 0.0


def centroid(ring: list[tuple[float, float]]) -> tuple[float, float]:
    a = signed_area(ring)
    if abs(a) < 1e-9:
        return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    cx = cz = 0.0
    n = len(ring)
    for i in range(n):
        x0, z0 = ring[i]
        x1, z1 = ring[(i + 1) % n]
        cross = x0 * z1 - x1 * z0
        cx += (x0 + x1) * cross
        cz += (z0 + z1) * cross
    return (cx / (6.0 * a), cz / (6.0 * a))


def point_in_polygon(x: float, z: float, ring: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _point_seg_dist(p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
    dx, dz = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dz * dz
    if l2 < 1e-12:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz))


def _segments_cross(a, b, c, d) -> bool:
    def orient(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    o1, o2 = orient(a, b, c), orient(a, b, d)
    o3, o4 = orient(c, d, a), orient(c, d, b)
    return (o1 > 0) != (o2 > 0) and (o3 > 0) != (o4 > 0)


def _self_intersects(ring: list[tuple[float, float]]) -> bool:
    n = len(ring)
    if n < 4:
        return False
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if _segments_cross(a, b, ring[j], ring[(j + 1) % n]):
                return True
    return False


# ---------- building / road overlap geometry ----------

def point_in_ring(px: float, pz: float, ring: list[tuple[float, float]]) -> bool:
    """Ray-casting point-in-polygon test for a ring of (x, z) pairs."""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if ((zi > pz) != (zj > pz)) and (px < (xj - xi) * (pz - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def segments_intersect(ax: float, az: float, bx: float, bz: float,
                       cx: float, cz: float, dx: float, dz: float) -> bool:
    """True when 2D segments AB and CD intersect, including touching and collinear overlap."""
    eps = 1e-9

    def orient(px, pz, qx, qz, rx, rz):
        return (qx - px) * (rz - pz) - (qz - pz) * (rx - px)

    def on_segment(px, pz, qx, qz, rx, rz):
        return (min(px, qx) - eps <= rx <= max(px, qx) + eps
                and min(pz, qz) - eps <= rz <= max(pz, qz) + eps)

    o1 = orient(ax, az, bx, bz, cx, cz)
    o2 = orient(ax, az, bx, bz, dx, dz)
    o3 = orient(cx, cz, dx, dz, ax, az)
    o4 = orient(cx, cz, dx, dz, bx, bz)
    if ((o1 > eps and o2 < -eps) or (o1 < -eps and o2 > eps)) and \
            ((o3 > eps and o4 < -eps) or (o3 < -eps and o4 > eps)):
        return True
    if abs(o1) <= eps and on_segment(ax, az, bx, bz, cx, cz):
        return True
    if abs(o2) <= eps and on_segment(ax, az, bx, bz, dx, dz):
        return True
    if abs(o3) <= eps and on_segment(cx, cz, dx, dz, ax, az):
        return True
    if abs(o4) <= eps and on_segment(cx, cz, dx, dz, bx, bz):
        return True
    return False


def point_to_segment_distance(px: float, pz: float, x1: float, z1: float,
                              x2: float, z2: float) -> float:
    dx, dz = x2 - x1, z2 - z1
    l2 = dx * dx + dz * dz
    if l2 <= 1e-12:
        return math.hypot(px - x1, pz - z1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (pz - z1) * dz) / l2))
    return math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz))


def footprint_hits_road(ring: list[tuple[float, float]],
                        road_segments) -> bool:
    """True when a building footprint overlaps the drawn road corridor.

    `road_segments` is an iterable of (x1, z1, x2, z2, hw). Overlap means a
    road centreline endpoint is inside the footprint, any footprint vertex is
    within hw of a road segment, or a road centreline crosses a footprint edge.
    No tolerance margin: any overlap counts.
    """
    if len(ring) < 3:
        return False
    min_x = min(p[0] for p in ring)
    max_x = max(p[0] for p in ring)
    min_z = min(p[1] for p in ring)
    max_z = max(p[1] for p in ring)
    n = len(ring)
    for x1, z1, x2, z2, hw in road_segments:
        if (max(x1, x2) + hw < min_x or min(x1, x2) - hw > max_x
                or max(z1, z2) + hw < min_z or min(z1, z2) - hw > max_z):
            continue
        if point_in_ring(x1, z1, ring) or point_in_ring(x2, z2, ring):
            return True
        for px, pz in ring:
            if point_to_segment_distance(px, pz, x1, z1, x2, z2) <= hw:
                return True
        for i in range(n):
            ax, az = ring[i]
            bx, bz = ring[(i + 1) % n]
            if segments_intersect(ax, az, bx, bz, x1, z1, x2, z2):
                return True
    return False


def clean_ring(raw: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Drop duplicate/collinear vertices and orient with signed area < 0.

    With area < 0, the outward normal of edge (dx, dz) is (-dz, dx); the
    extruder and triangulator rely on this winding.
    """
    pts: list[tuple[float, float]] = []
    for p in raw:
        if not pts or math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) >= 0.25:
            pts.append((float(p[0]), float(p[1])))
    if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.25:
        pts.pop()
    if len(pts) < 3:
        return []
    # Reject fully collinear rings (zero area) before they reach extrusion/roof generation.
    if abs(signed_area(pts)) < 1e-6:
        return []
    if signed_area(pts) > 0:
        pts.reverse()
    # remove collinear vertices (angle under ~1.5 degrees)
    changed = True
    while changed and len(pts) > 3:
        changed = False
        n = len(pts)
        for i in range(n):
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]
            v1 = (b[0] - a[0], b[1] - a[1])
            v2 = (c[0] - b[0], c[1] - b[1])
            l1 = math.hypot(*v1)
            l2 = math.hypot(*v2)
            if l1 < 1e-6 or l2 < 1e-6:
                pts.pop(i)
                changed = True
                break
            cross = (v1[0] * v2[1] - v1[1] * v2[0]) / (l1 * l2)
            dot = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2)
            if abs(cross) < 0.025 and dot > 0:
                pts.pop(i)
                changed = True
                break
    return pts


def simplify_ring(pts: list[tuple[float, float]], tol: float = SIMPLIFY_TOL_M,
                  max_verts: int = MAX_FOOT_VERTS) -> list[tuple[float, float]]:
    pts = list(pts)
    while len(pts) > 3:
        n = len(pts)
        worst_i, worst_d = -1, 1e9
        for i in range(n):
            d = _point_seg_dist(pts[i], pts[i - 1], pts[(i + 1) % n])
            if d < worst_d:
                worst_d, worst_i = d, i
        if worst_d >= tol and len(pts) <= max_verts:
            break
        pts.pop(worst_i)
    return pts


def footprint_ring(raw_world: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Return a clean, simple, CCW-world (signed area < 0) footprint or []."""
    # Merge near-duplicate lon/lat points before cleaning so noisy OSM rings
    # do not leave bow-ties.
    pts = clean_ring(raw_world)
    if len(pts) < 3:
        return []
    pts = simplify_ring(pts)
    if len(pts) < 3 or _self_intersects(pts):
        return []
    return pts


def oriented_box(pts: list[tuple[float, float]]) -> tuple[float, float, float, float, float]:
    """Minimum-area oriented rectangle -> centre x,z, width, depth, rotationY yaw."""
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    best = None
    n = len(pts)
    angles = []
    for i in range(n):
        ax, az = pts[i]
        bx, bz = pts[(i + 1) % n]
        if abs(bx - ax) + abs(bz - az) > 1e-6:
            angles.append(math.atan2(bz - az, bx - ax))
    if not angles:
        angles = [0.0]
    for theta in angles:
        ux, uz = math.cos(theta), math.sin(theta)
        vx, vz = -uz, ux
        us = [p[0] * ux + p[1] * uz for p in pts]
        vs = [p[0] * vx + p[1] * vz for p in pts]
        umin, umax, vmin, vmax = min(us), max(us), min(vs), max(vs)
        area = (umax - umin) * (vmax - vmin)
        if best is None or area < best[0] - 1e-9:
            cu, cv = (umin + umax) / 2, (vmin + vmax) / 2
            cx = cu * ux + cv * vx
            cz = cu * uz + cv * vz
            best = (area, cx, cz, umax - umin, vmax - vmin, theta)
    assert best is not None
    _, cx, cz, w, d, theta = best
    yaw = -theta
    while yaw > math.pi / 2:
        yaw -= math.pi
    while yaw <= -math.pi / 2:
        yaw += math.pi
    if abs(yaw) < 1e-4:
        yaw = 0.0
    return cx, cz, w, d, round(yaw, 4)


def obb_ring(cx: float, cz: float, w: float, d: float, yaw: float) -> list[tuple[float, float]]:
    """Rectangle footprint matching glb_writer's local->world transform, area<0."""
    c, s = math.cos(yaw), math.sin(yaw)
    hw, hd = w / 2.0, d / 2.0
    # local corners ordered so world signed area < 0
    local = [(-hw, -hd), (-hw, hd), (hw, hd), (hw, -hd)]
    return [(cx + lx * c + lz * s, cz - lx * s + lz * c) for lx, lz in local]


# ---------- classification ----------

@dataclass
class BuildingSpec:
    id: int
    kind: str
    style: str
    roof: str
    h: float
    floors: int
    h_src: str
    ground_shop: bool
    tower: bool
    spire: bool
    palette: str = "default"
    form: str = "single"
    roof_detail: str = ""
    district: str = ""


# Curated archetypes keep real architectural mixes out of ad-hoc if/else chains:
# Honggutan glass/stone towers, east-bank offices, malls, civic halls, hospitals,
# campuses, station sheds, sports halls, heritage compounds and auto showrooms.
ARCHETYPES = {
    "cbd_glass_tower": {"kind": "office", "style": "glass", "roof": "crown", "palette": "cbd_blue", "tower": True},
    "cbd_stone_tower": {"kind": "office", "style": "office_stone", "roof": "crown", "palette": "cbd_silver", "tower": True},
    "cbd_commercial_tower": {"kind": "commercial", "style": "glass", "roof": "mech", "palette": "cbd_blue", "tower": True},
    "city_glass_tower": {"kind": "office", "style": "glass", "roof": "crown", "palette": "city_teal", "tower": True},
    "city_office_tower": {"kind": "office", "style": "office_stone", "roof": "parapet", "palette": "stone_warm", "tower": True},
    "office_mid": {"kind": "office", "style": "office_stone", "roof": "parapet", "palette": "stone_warm"},
    "commercial_mid": {"kind": "commercial", "style": "office_stone", "roof": "parapet", "palette": "stone_warm"},
    "mall_stone": {"kind": "commercial", "style": "office_stone", "roof": "cornice", "palette": "mall"},
    "mall_brick": {"kind": "commercial", "style": "brick", "roof": "parapet", "palette": "mall"},
    "hotel_tower": {"kind": "hotel", "style": "glass", "roof": "crown", "palette": "hotel", "tower": True},
    "hotel_mid": {"kind": "hotel", "style": "office_stone", "roof": "parapet", "palette": "hotel"},
    "government": {"kind": "government", "style": "office_stone", "roof": "cornice", "palette": "civic"},
    "civic_hall": {"kind": "civic", "style": "public", "roof": "cornice", "palette": "civic"},
    "civic_stone": {"kind": "civic", "style": "office_stone", "roof": "cornice", "palette": "civic"},
    "hospital": {"kind": "hospital", "style": "public", "roof": "cornice", "palette": "hospital"},
    "station": {"kind": "train_station", "style": "public", "roof": "cornice", "palette": "station"},
    "campus_public": {"kind": "school", "style": "public", "roof": "cornice", "palette": "campus"},
    "campus_brick": {"kind": "school", "style": "brick", "roof": "parapet", "palette": "campus_brick"},
    "sports_hall": {"kind": "grandstand", "style": "public", "roof": "gable", "palette": "sports", "ground_shop": False},
    "auto_showroom": {"kind": "retail", "style": "industrial", "roof": "parapet", "palette": "industrial"},
    "temple": {"kind": "heritage", "style": "heritage", "roof": "hip", "palette": "heritage"},
    "heritage_brick": {"kind": "heritage", "style": "brick", "roof": "hip", "palette": "heritage"},
}

# Per-building overrides for real named buildings present in the OSM extract
# (way id -> name + archetype). Each id/name pair was checked against
# pipeline/data/osm_buildings.json; a mismatch is ignored at build time.
# Heights are only pinned where OSM lacks height/levels and the true scale is
# unambiguous (e.g. two-storey historic sites); otherwise OSM tags or the
# morphology estimate below decide the height.
BUILDING_OVERRIDES = {
    301885642: {"name": '新地中心', "arch": "cbd_glass_tower"},
    529592551: {"name": '江铃集团总部大楼', "arch": "cbd_glass_tower"},
    529592552: {"name": '博能 金融中心', "arch": "cbd_glass_tower"},
    529592554: {"name": '中国工商银行江西省分行', "arch": "cbd_glass_tower"},
    230540783: {"name": '红谷大厦A座', "arch": "cbd_stone_tower"},
    230540784: {"name": '红谷大厦B座', "arch": "cbd_stone_tower"},
    239400354: {"name": '经济大楼', "arch": "city_glass_tower"},
    1208009294: {"name": '江西教育传媒大厦', "arch": "cbd_glass_tower"},
    395921245: {"name": '天使万悦汇', "arch": "cbd_commercial_tower"},
    457653509: {"name": '南昌新华书店', "arch": "city_office_tower"},
    1020203782: {"name": '新世达大厦', "arch": "city_office_tower"},
    1020203777: {"name": '伟业大厦', "arch": "office_mid"},
    1020203785: {"name": '象山天地', "arch": "commercial_mid"},
    1020208093: {"name": '南昌市电子大厦', "arch": "office_mid"},
    1020204990: {"name": '动壹基地', "arch": "commercial_mid"},
    1390010017: {"name": '航信大厦', "arch": "cbd_glass_tower"},
    1390010018: {"name": '招银大厦', "arch": "cbd_glass_tower"},
    230541773: {"name": '国际金融中心', "arch": "cbd_glass_tower"},
    222090860: {"name": '市委大楼', "arch": "government"},
    222090877: {"name": '南昌市人大常委会', "arch": "government"},
    222091065: {"name": '南昌市人民政府', "arch": "government"},
    222090859: {"name": '原南昌市城市规划展示中心', "arch": "civic_stone"},
    175177818: {"name": '江西省政府大楼', "arch": "government"},
    392207656: {"name": '江西省财政厅', "arch": "government"},
    395985226: {"name": '江西省教育厅', "arch": "government"},
    1355883539: {"name": '江西省自然资源创新大厦', "arch": "government"},
    614207992: {"name": '南昌市地税局', "arch": "government"},
    230541135: {"name": '南昌国家税务局', "arch": "government"},
    230819353: {"name": '南昌市人民检察院', "arch": "government"},
    1311067003: {"name": '南昌市西湖区人民检察院', "arch": "government"},
    1312027966: {"name": '南昌市西湖区人民法院', "arch": "government"},
    395597193: {"name": '红谷滩区人民政府', "arch": "government"},
    1413249505: {"name": '省外办大楼', "arch": "government"},
    1424150048: {"name": '省环保厅', "arch": "government"},
    1425027108: {"name": '江西省城镇发展服务中心', "arch": "government"},
    1425027113: {"name": '江西省基础地理信息中心', "arch": "government"},
    385958119: {"name": '江西省气候变化监测评估中心', "arch": "government"},
    395922249: {"name": '南昌市公安消防支队', "arch": "government"},
    1422688984: {"name": '南昌市东湖区城市管理行政执法局', "arch": "government"},
    1371075334: {"name": '南昌市东湖区政务服务中心', "arch": "civic_stone"},
    1432706385: {"name": '南昌市大桥管理处', "arch": "government"},
    1418381852: {"name": '东湖区文化传承中心', "arch": "civic_hall"},
    385957526: {"name": '江西省科技信息中心', "arch": "office_mid"},
    170808825: {"name": '中国铁路南昌局集团有限公司', "arch": "office_mid"},
    385963066: {"name": '江西省人民政府办公厅机关汽车队', "arch": "office_mid"},
    170808681: {"name": '南昌铁路局', "arch": "office_mid"},
    170808722: {"name": '南昌铁路局调度中心', "arch": "office_mid"},
    1537651242: {"name": '南昌市客运培训大楼', "arch": "office_mid"},
    228768006: {"name": '南昌市图书馆', "arch": "civic_stone", "h": 21.0},
    1422339005: {"name": '南昌市图书馆新馆', "arch": "civic_stone", "h": 21.0},
    392207181: {"name": '南昌市少年宫A楼', "arch": "civic_hall"},
    395924305: {"name": '南昌市工人文化宫', "arch": "civic_hall"},
    1418589768: {"name": '南昌市工人文化宫(象山北路)', "arch": "civic_hall"},
    392194612: {"name": '新中原大剧院', "arch": "civic_stone", "h": 24.0},
    1412530890: {"name": '滨江大会堂', "arch": "civic_stone", "h": 22.0},
    444236629: {"name": '南昌站', "arch": "station"},
    372203517: {"name": '南昌长途汽车总站(新)', "arch": "station"},
    395923386: {"name": '南昌市洪都中医院 (红谷滩院区)', "arch": "hospital"},
    1418589764: {"name": '南昌市第一医院眼科医院', "arch": "hospital"},
    1416486937: {"name": '南昌康健生殖医院', "arch": "hospital"},
    1426621818: {"name": '南昌德亚口腔医院(滕王阁院)', "arch": "hospital"},
    1424630312: {"name": '南昌爱尔眼科医院(江西总院)', "arch": "hospital"},
    385965167: {"name": '南柴医院', "arch": "hospital"},
    1121690224: {"name": '住院部', "arch": "hospital"},
    1371145874: {"name": '住院部', "arch": "hospital"},
    1448560534: {"name": '门诊大楼', "arch": "hospital"},
    228815938: {"name": '银泰百货', "arch": "mall_stone"},
    879222739: {"name": '万寿宫商城', "arch": "mall_stone"},
    879222741: {"name": '万寿宫商城', "arch": "mall_stone"},
    879223608: {"name": '百盛B馆', "arch": "mall_stone"},
    1020180912: {"name": '百盛购物中心(南昌店)', "arch": "mall_stone"},
    1020178800: {"name": '天虹商场(中山路店)', "arch": "mall_stone"},
    228809463: {"name": '南昌八一万达广场', "arch": "mall_stone"},
    395619131: {"name": '南昌红谷滩万达广场', "arch": "mall_stone"},
    395619931: {"name": '绿地缤纷城 南昌绿地购物中心', "arch": "mall_stone"},
    395619926: {"name": '绿地缤纷城 百盛', "arch": "mall_stone"},
    1359806808: {"name": '王府井购物中心A馆', "arch": "mall_stone"},
    1409932248: {"name": '王府井购物中心B馆在建', "arch": "mall_stone"},
    228809493: {"name": '洪客隆华特 财富广场（即将停业）', "arch": "mall_stone"},
    1413241603: {"name": '沁庐·旅生活广场', "arch": "mall_stone"},
    1339948855: {"name": '长申购物广场', "arch": "mall_stone"},
    395700304: {"name": '亿丰 普菲特国际广场', "arch": "mall_stone"},
    395583692: {"name": '喜盈门南昌灯饰广场', "arch": "mall_stone"},
    392209486: {"name": '华润万家', "arch": "mall_brick"},
    395700152: {"name": '天虹', "arch": "mall_stone"},
    395588950: {"name": '江西省家电市场', "arch": "mall_brick"},
    614208000: {"name": '滕王阁大酒店', "arch": "hotel_mid"},
    228768032: {"name": '滕王阁旅客服务中心', "arch": "commercial_mid"},
    222091069: {"name": '江西泰耐克大酒店', "arch": "hotel_mid"},
    1384654953: {"name": '嘉莱特和平国际酒店', "arch": "hotel_tower"},
    395924337: {"name": '嘉莱特精选酒店', "arch": "hotel_mid"},
    395700321: {"name": '南昌香格里拉酒店', "arch": "hotel_tower"},
    229136393: {"name": '南昌·格兰云天国际酒店', "arch": "hotel_tower"},
    1416529906: {"name": '格林阳光假日酒店', "arch": "hotel_mid"},
    1426657473: {"name": '美豪丽致酒店', "arch": "hotel_mid"},
    1426235311: {"name": '全季酒店', "arch": "hotel_mid"},
    1416529216: {"name": '白玉兰酒店(南昌八一广场人民公园地铁站店)', "arch": "hotel_mid"},
    589361841: {"name": '七天优品酒店', "arch": "hotel_mid"},
    1384654952: {"name": '万国大酒店', "arch": "hotel_mid"},
    1349124566: {"name": '环湖宾馆', "arch": "hotel_mid"},
    392194876: {"name": '鄱阳湖大酒店', "arch": "hotel_mid"},
    1284650348: {"name": '爱德宾馆', "arch": "hotel_mid"},
    676927827: {"name": '富瑞大酒店', "arch": "hotel_mid"},
    502343822: {"name": '新东方大酒店', "arch": "hotel_mid"},
    1426860324: {"name": '智雅酒店', "arch": "hotel_mid"},
    1312027940: {"name": '林季酒店', "arch": "hotel_mid"},
    392197185: {"name": '锦都皇冠酒店', "arch": "hotel_mid"},
    853987874: {"name": '银龙酒店', "arch": "hotel_mid"},
    174486078: {"name": '格林锦怡大酒店(南昌八一广场火车站店)', "arch": "hotel_mid"},
    614207974: {"name": '鑫顺祥国际大酒店', "arch": "hotel_mid"},
    651849518: {"name": '活力篮球场', "arch": "sports_hall", "h": 10.0},
    1408789646: {"name": '体育馆', "arch": "sports_hall"},
    571653320: {"name": '综合体育馆', "arch": "sports_hall"},
    1409279815: {"name": 'Honda', "arch": "auto_showroom", "h": 12.0},
    853987871: {"name": '东风日产', "arch": "auto_showroom", "h": 14.0},
    853987872: {"name": '东风本田', "arch": "auto_showroom", "h": 12.0},
    853987876: {"name": '比亚迪', "arch": "auto_showroom"},
    395924980: {"name": '中国移动', "arch": "commercial_mid"},
    482651028: {"name": '中国移动通信大厦', "arch": "office_mid"},
    1293644298: {"name": '中国邮政', "arch": "office_mid"},
    395924312: {"name": '中国电信办公楼', "arch": "office_mid"},
    1502441588: {"name": '南昌市城市规划设计研究总院', "arch": "office_mid"},
    476190169: {"name": '南昌市洪安服务总公司', "arch": "office_mid"},
    1430758228: {"name": '桃花工业总公司', "arch": "office_mid"},
    438456264: {"name": '南昌供销商业大楼', "arch": "office_mid"},
    228809790: {"name": '江西工人报社', "arch": "office_mid"},
    395924619: {"name": '江报传媒大厦', "arch": "office_mid"},
    1190972424: {"name": '出版中心', "arch": "office_mid"},
    225385755: {"name": '滕王阁', "arch": "temple"},
    392196651: {"name": '南昌文庙-大成殿', "arch": "temple"},
    384535358: {"name": '中央南昌飞机制造厂旧址(大礼堂)', "arch": "heritage_brick"},
    1289551424: {"name": '明德邨中共中央东南分局旧址', "arch": "heritage_brick"},
    1290000356: {"name": '讲武堂旧址', "arch": "heritage_brick"},
    438453780: {"name": '叶挺指挥部旧址', "arch": "heritage_brick"},
    1297687110: {"name": '贺龙指挥部', "arch": "heritage_brick", "h": 10.0},
    1284650336: {"name": '圣类思医院舍旧址', "arch": "heritage_brick", "h": 14.0},
    384535360: {"name": '综合教育大楼', "arch": "campus_public"},
    384535554: {"name": '第一教学大楼', "arch": "campus_public"},
    384535359: {"name": '第二教学大楼', "arch": "campus_public"},
    384535350: {"name": '成教大楼', "arch": "campus_public"},
    571653322: {"name": '逸夫楼', "arch": "campus_public"},
    571741002: {"name": '田家炳教育书院', "arch": "campus_public"},
    384535712: {"name": '重韶图书馆', "arch": "campus_public"},
    384535716: {"name": '双理楼', "arch": "campus_public"},
    384535720: {"name": '化学楼', "arch": "campus_brick"},
    384538257: {"name": '新艺术楼', "arch": "campus_public"},
    384535352: {"name": '指挥塔楼', "arch": "campus_brick"},
    # Curated cultural/civic halls, museums, CBD towers, hotels & malls missing OSM building tags
    170808698: {"name": '南昌铁路文化宫', "arch": "civic_hall"},
    170808779: {"name": '邮政大厦(站前路)', "arch": "office_mid"},
    228767988: {"name": '南昌市博物馆', "arch": "civic_hall"},
    228807667: {"name": '江西省展览中心', "arch": "civic_hall", "h": 50.0},
    228807700: {"name": '丽华购物广场', "arch": "mall_stone"},
    228809382: {"name": '电信枢纽大楼', "arch": "city_office_tower"},
    228809514: {"name": '江西艺术剧院', "arch": "civic_hall", "h": 40.0},
    230541832: {"name": '联发广场', "arch": "cbd_glass_tower"},
    392196649: {"name": '南昌市博物馆绳金塔院区', "arch": "civic_stone"},
    392207054: {"name": '地王大厦', "arch": "city_glass_tower"},
    392207183: {"name": '少年宫大楼', "arch": "civic_hall"},
    392221306: {"name": '南昌百瑞四季酒店', "arch": "hotel_tower"},
    395619929: {"name": '南昌地铁大厦', "arch": "cbd_glass_tower"},
    395921088: {"name": '江西银行 南昌银行', "arch": "cbd_stone_tower"},
    395922286: {"name": '江西省消防教育博物馆', "arch": "civic_stone"},
    395923170: {"name": '中江国际大厦', "arch": "cbd_glass_tower"},
    395923525: {"name": '金控大厦', "arch": "cbd_glass_tower"},
    395923807: {"name": '南昌建设大厦', "arch": "cbd_stone_tower"},
    395928193: {"name": '铜锣湾T16广场', "arch": "mall_stone"},
    396015845: {"name": '江西省展演中心', "arch": "civic_hall"},
    614207961: {"name": '赣粤大厦', "arch": "city_office_tower"},
    615656841: {"name": '金融街 世纪中心', "arch": "cbd_glass_tower"},
    615656849: {"name": '北京银行南昌分行新营业大楼', "arch": "cbd_stone_tower"},
    616206461: {"name": '国家开发银行 南昌分行', "arch": "cbd_stone_tower"},
    1027411733: {"name": '牛行博物馆', "arch": "civic_stone"},
    1301658435: {"name": '南昌瑞颐大酒店', "arch": "hotel_tower"},
    1305288107: {"name": '南昌鼎窑瓷园博物馆', "arch": "civic_stone"},
    1305288108: {"name": '南昌鼎窑瓷园博物馆', "arch": "civic_stone"},
    1322060978: {"name": '方禾中心', "arch": "city_office_tower"},
    1322062334: {"name": '远中大厦', "arch": "city_office_tower"},
    1339303512: {"name": '江西出版大厦', "arch": "cbd_stone_tower"},
    1339307293: {"name": '投资大厦', "arch": "city_office_tower"},
    1359821971: {"name": '聚丰国际大厦', "arch": "city_glass_tower"},
    1371075296: {"name": '香港苏尔玛购物中心', "arch": "mall_stone"},
    1371075320: {"name": '证券大厦', "arch": "city_office_tower"},
    1384654954: {"name": '蓝宝石大厦', "arch": "city_glass_tower"},
    1410605256: {"name": '九颂中心', "arch": "cbd_glass_tower"},
    1417949834: {"name": '招商银行大厦', "arch": "cbd_stone_tower"},
    1426639318: {"name": '省移动大楼', "arch": "city_office_tower"},
    1426639320: {"name": '中国农业发展银行(江西省分行)', "arch": "cbd_stone_tower"},
    1429723698: {"name": '滨江壹号环球中心', "arch": "cbd_glass_tower"},
    1447726364: {"name": '中国赣菜品牌推广中心', "arch": "civic_stone"},
    1466480626: {"name": '洪城大厦', "arch": "mall_stone"},
    385962729: {"name": '京西宾馆', "arch": "hotel_mid"},
    392194611: {"name": '家家乐购物广场', "arch": "mall_stone"},
    392194859: {"name": '珊瑚大厦', "arch": "office_mid"},
    392194861: {"name": '海联大厦', "arch": "office_mid"},
    392194865: {"name": '南昌外经贸大厦', "arch": "city_office_tower"},
    392199891: {"name": '科技出版大厦', "arch": "office_mid"},
}


def _in_west_cbd(x: float, z: float) -> bool:
    return WEST_CBD_X[0] <= x <= WEST_CBD_X[1] and WEST_CBD_Z[0] <= z <= WEST_CBD_Z[1]


def in_qilou_corridor(x: float, z: float) -> bool:
    for pts in QILOU_STREETS:
        for i in range(len(pts) - 1):
            if point_to_segment_distance(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= QILOU_HALF_WIDTH:
                return True
    return False


def _name_kind(type_: str, name: str) -> str | None:
    if not name:
        return None
    if NAME_HOTEL.search(name):
        return "hotel"
    if NAME_PAVILION.search(name):
        return "pavilion"
    if NAME_DORM.search(name):
        return "dormitory"
    if NAME_TEACHING.search(name):
        return "school"
    if NAME_RESIDENTIAL.search(name) and not NAME_TOWER.search(name):
        return "residential"
    if NAME_SCHOOL.search(name):
        return "school"
    if NAME_HOSPITAL.search(name):
        return "hospital"
    if NAME_STATION.search(name):
        return "train_station"
    if NAME_CIVIC.search(name):
        return "civic"
    if NAME_SPORTS.search(name):
        return "grandstand"
    if NAME_MALL.search(name) or NAME_LOW_COMMERCIAL.search(name):
        return "commercial"
    if NAME_AUTO.search(name):
        return "commercial"
    if NAME_HERITAGE.search(name) and not NAME_HERITAGE_SKIP.search(name):
        return "heritage"
    if NAME_INDUSTRIAL.search(name):
        return "industrial"
    if NAME_OFFICE.search(name):
        return "commercial"
    return None


FUNC_TO_KIND = {
    "school": "school",
    "hospital": "hospital",
    "mall": "commercial",
    "station": "train_station",
    "sports": "grandstand",
    "civic": "civic",
    "government": "government",
    "hotel": "hotel",
    "heritage": "heritage",
}


def classify_kind(type_: str, name: str, area: float, func: str = "") -> str:
    t = (type_ or "yes").lower()
    if name and NAME_PAVILION.search(name) and t in ("yes", "building", "", "pavilion", "roof"):
        return "pavilion"
    if t in ("yes", "building", ""):
        hint = _name_kind(t, name)
        if hint:
            return hint
        if func in FUNC_TO_KIND:
            # Tiny outbuildings inside campuses/hospitals stay sheds unless sports/station.
            if area < 45.0 and func not in ("sports", "station"):
                return "shed"
            return FUNC_TO_KIND[func]
        if area < 65.0:
            return "shed"
        if area > 1400.0:
            return "commercial"
        return "residential"
    if t in ("residential", "apartments"):
        if NAME_TOWER.search(name or ""):
            return "commercial"
        return t
    if t in ("commercial", "retail", "hotel", "office"):
        return t
    if t in ("school", "university", "kindergarten", "dormitory", "hospital",
             "train_station", "transportation", "government", "public", "civic",
             "industrial", "warehouse", "shed", "construction", "church",
             "pavilion", "bridge", "guardhouse", "carport", "parking",
             "static_caravan", "grandstand", "roof"):
        return t
    hint = _name_kind(t, name)
    return hint or FUNC_TO_KIND.get(func, "residential")


def floor_height(kind: str) -> float:
    return FLOOR_H_BY_KIND.get(kind, 3.4)


def estimate_height(b: dict, kind: str, area: float, x: float, z: float,
                    min_dim: float | None = None) -> tuple[float, int, str]:
    """Return (height_m, floors, source). Real OSM tags win; otherwise a
    Nanchang morphology model: Honggutan CBD towers, east-bank old-town
    walk-ups and shophouses, and low-rise malls/civic halls.
    """
    fh = floor_height(kind)
    height = b.get("height")
    if isinstance(height, (int, float)) and 3.0 <= height <= 340.0:
        h = float(height)
        levels = b.get("levels")
        floors = int(levels) if isinstance(levels, (int, float)) and levels >= 1 else max(1, round(h / fh))
        return round(h, 1), floors, "height"
    levels = b.get("levels")
    if isinstance(levels, (int, float)) and 1 <= levels <= 90:
        h = float(levels) * fh
        return round(max(3.0, min(340.0, h)), 1), int(levels), "levels"

    gba_h = b.get("gba_height")
    if isinstance(gba_h, (int, float)) and 3.2 <= float(gba_h) <= 220.0:
        h = float(gba_h)
        if min_dim is not None and min_dim > 0.0:
            if min_dim < 7.0:
                h = min(h, max(10.0, min_dim * 3.5))
            else:
                h = min(h, min_dim * MAX_ESTIMATED_SLENDERNESS)
        h = max(3.2, min(220.0, h))
        return round(h, 1), max(1, round(h / fh)), "gba"

    r = h01(f"b-{b.get('id')}")
    name = str(b.get("name", "") or "")
    west_cbd = _in_west_cbd(x, z)
    west_bank = x < 3200.0
    tall_ok = area <= 1800.0 and (min_dim is None or min_dim <= 40.0)
    tower_name = bool(NAME_TOWER.search(name)) and not NAME_MALL.search(name)

    if kind == "apartments":
        if area < 170.0:
            h = 12.0 + 12.0 * r
        elif west_cbd:
            h = 55.0 + 50.0 * r             # 18-35F Honggutan residential towers
        elif west_bank:
            h = 26.0 + 34.0 * r             # 9-20F
        else:
            h = 18.0 + 26.0 * r             # 6-15F
    elif kind == "residential":
        if west_bank and area > 420.0 and r > 0.72:
            h = 42.0 + 36.0 * r
        elif area > 520.0:
            h = 12.0 + 15.0 * r
        else:
            h = 14.0 + 10.0 * r             # 5-8F walk-ups
    elif kind == "commercial":
        if NAME_AUTO.search(name):
            h = 8.0 + 6.0 * r
        elif NAME_MALL.search(name) or NAME_LOW_COMMERCIAL.search(name):
            h = (14.0 + 12.0 * r) if area > 5000.0 else (10.0 + 10.0 * r)
        elif area > 5000.0:
            h = 14.0 + 12.0 * r             # large-footprint podiums
        elif west_cbd:
            h = (50.0 + 90.0 * r) if (tall_ok and r > 0.25) else (14.0 + 16.0 * r)
        elif west_bank:
            h = (30.0 + 50.0 * r) if (tall_ok and tower_name and r > 0.45) else (12.0 + 18.0 * r)
        else:
            h = (28.0 + 52.0 * r) if (tall_ok and tower_name and r > 0.40) else (11.0 + 12.0 * r)
    elif kind == "retail":
        h = (14.0 + 10.0 * r) if area > 5000.0 else (9.0 + 10.0 * r)
    elif kind == "office":
        if west_cbd:
            h = (60.0 + 100.0 * r) if tall_ok else (24.0 + 24.0 * r)
        elif west_bank:
            h = (36.0 + 64.0 * r) if tall_ok else (22.0 + 24.0 * r)
        else:
            h = (30.0 + 50.0 * r) if tall_ok else (18.0 + 22.0 * r)
    elif kind == "hotel":
        if area >= 4000.0:
            h = 40.0 + 50.0 * r
        elif area >= 1200.0:
            h = 24.0 + 30.0 * r
        else:
            h = 12.0 + 16.0 * r
    elif kind in ("school", "university", "kindergarten"):
        h = 13.0 + 7.0 * r
    elif kind == "dormitory":
        h = 19.0 + 15.0 * r
    elif kind == "hospital":
        h = 18.0 + 20.0 * r
    elif kind in ("train_station", "transportation"):
        h = 15.0 + 13.0 * r
    elif kind in ("government", "public", "civic"):
        h = 16.0 + 18.0 * r
    elif kind == "grandstand":
        h = 8.0 + 6.0 * r
    elif kind in ("industrial", "warehouse"):
        h = 8.0 + 6.0 * r
    elif kind == "shed":
        h = 4.0 + 3.0 * r
    elif kind == "construction":
        h = (6.0 + 6.0 * r) if area < 150.0 else (10.0 + 26.0 * r)
    elif kind == "church":
        h = 10.0 + 8.0 * r
    elif kind == "pavilion":
        h = 4.5 + 3.5 * r
    elif kind == "heritage":
        if NAME_PAGODA.search(name):
            h = 34.0 + 16.0 * r
        else:
            h = 9.0 + 8.0 * r
    else:
        h = 9.0 + 12.0 * r
    if min_dim is not None and min_dim > 0.0:
        if min_dim < 7.0:
            h = min(h, max(10.0, min_dim * 3.5))
        else:
            h = min(h, min_dim * MAX_ESTIMATED_SLENDERNESS)
    h = max(3.2, min(220.0, h))
    floors = max(1, round(h / fh))
    return round(h, 1), floors, "estimate"


def choose_style(kind: str, h: float, area: float, b: dict, district: str = "") -> str:
    r = h01(f"s-{b.get('id')}")
    name = str(b.get("name", "") or "")
    if kind == "heritage":
        return "heritage"
    if kind in ("church", "pavilion"):
        return "heritage"
    if kind in ("grandstand", "sports"):
        return "public"
    if kind in ("industrial", "warehouse", "shed", "roof", "carport", "guardhouse"):
        return "industrial"
    if kind == "construction":
        return "stucco"
    # A named block profile is a design context, not a replacement for the
    # functional classification above. It makes ordinary neighbours share a
    # facade grammar (brick lane, civic stone, temple brick) instead of each
    # rolling an unrelated style from the same hash.
    if district == "wanshougong_zhongshan":
        if kind in ("residential", "yes", "house") and h < 24.0:
            return "brick" if r < 0.56 else "oldtown"
        if kind in ("commercial", "retail") and h < 24.0:
            return "brick" if r < 0.70 else "oldtown"
    if district == "bayi_civic" and kind in ("residential", "yes", "house") and h < 24.0:
        return "office_stone" if r < 0.55 else "public"
    if district == "museum_culture" and kind in ("residential", "yes", "house") and h < 24.0:
        return "public"
    if district == "youmin_temple" and kind in ("residential", "yes", "house") and h < 24.0:
        return "brick" if r < 0.60 else "oldtown"
    if (district == "honggutan_cbd" and kind in ("residential", "yes", "house")
            and 11.0 <= h < 36.0):
        return "highrise" if h >= 20.0 or r < 0.50 else "residential"
    if kind in ("school", "university", "kindergarten", "hospital", "train_station",
                "transportation", "government", "public", "civic"):
        if kind in ("school", "university") and r < 0.35:
            return "brick"
        return "public"
    if kind == "dormitory":
        return "highrise" if h >= 36.0 else "residential"
    if kind in ("office", "hotel"):
        return "glass" if h >= 45.0 else "office_stone"
    if kind in ("commercial", "retail"):
        if h >= 45.0 and area <= 1800.0:
            return "glass"
        if h >= 24.0 or (NAME_TOWER.search(name) and not NAME_MALL.search(name)):
            return "office_stone"
        return "brick" if r < 0.22 else "office_stone"
    if kind == "apartments":
        return "highrise" if h >= 36.0 else "residential"
    if kind in ("residential", "yes", "house"):
        if h >= 36.0:
            return "highrise"
        if h >= 11.0:
            return "residential" if r < 0.72 else "oldtown"
        return ("oldtown", "stucco", "brick")[int(r * 3) % 3]
    return "residential"


def _block_palette(x: float, z: float, b_id, choices: tuple[str, ...], salt: str) -> str:
    """Cluster neighbouring buildings (~110 m xiaoqu block) into a shared real
    Nanchang palette while keeping adjacent blocks visually distinct."""
    bx, bz = int(x // 110.0), int(z // 110.0)
    rb = h01(f"palblk-{salt}-{bx}-{bz}")
    ri = h01(f"palind-{salt}-{b_id}")
    # 78% follow the compound block palette; 22% introduce realistic infill variation.
    if ri < 0.78:
        return choices[int(rb * len(choices)) % len(choices)]
    return choices[int(h01(f"palalt-{salt}-{b_id}") * len(choices)) % len(choices)]


def choose_palette(kind: str, style: str, h: float, b: dict, x: float, z: float) -> str:
    name = str(b.get("name", "") or "")
    func = str(b.get("func", "") or "")
    bid = b.get("id")
    if style == "qilou":
        return "qilou"
    if kind == "heritage":
        return "heritage"
    if kind == "hospital" or func == "hospital":
        return "hospital"
    if kind in ("grandstand", "sports") or func == "sports":
        return "sports"
    if kind in ("commercial", "retail") and (NAME_MALL.search(name) or func == "mall"):
        return "mall"
    if kind == "hotel":
        return "hotel"
    if kind in ("civic", "government", "public"):
        return "civic"
    if kind in ("school", "university", "kindergarten", "dormitory"):
        return "campus_brick" if style == "brick" else "campus"
    if kind in ("train_station", "transportation"):
        return "station"
    if style == "glass":
        return "cbd_blue" if x < 3200.0 else "city_teal"
    if style == "office_stone":
        return "cbd_silver" if x < 3200.0 else "stone_warm"
    if style == "highrise":
        return _block_palette(x, z, bid, HONGGUTAN_RES_PALETTES, "hgt")
    if style == "public":
        return "civic"
    if style == "industrial":
        return "industrial"
    if style == "brick":
        return "brick"
    if style == "heritage":
        return "heritage"
    if style == "residential":
        if x < 3200.0 or h >= 28.0:
            return _block_palette(x, z, bid, HONGGUTAN_RES_PALETTES, "hgt")
        return _block_palette(x, z, bid, OLD_TOWN_PALETTES, "old")
    if style in ("oldtown", "stucco"):
        return _block_palette(x, z, bid, OLD_TOWN_PALETTES, "old")
    return "default"


def is_qilou_candidate(kind: str, h: float, area: float, x: float, z: float, b: dict) -> bool:
    """Low-rise arcade shophouses along the real Zhongshan Rd / Shengli Rd corridors."""
    if kind not in ("commercial", "retail", "residential"):
        return False
    if h > 22.0 or area > 1600.0:
        return False
    if not in_qilou_corridor(x, z):
        return False
    name = str(b.get("name", "") or "")
    if NAME_HOTEL.search(name) or NAME_MALL.search(name) or NAME_HERITAGE.search(name):
        return False
    if name and NAME_RESIDENTIAL.search(name):
        return False
    return True


def choose_roof(kind: str, style: str, h: float, area: float, rectish: bool,
                b: dict, ring: list[tuple[float, float]], district: str = "") -> tuple[str, bool]:
    """Return (roof_kind, spire). roof_kind: gable|hip|sawtooth|parapet|cornice|crown|mech."""
    r = h01(f"r-{b.get('id')}")
    tag = str(b.get("roof_shape", "")).lower()
    tower_kinds = ("office", "hotel", "commercial", "retail", "apartments", "residential", "dormitory")
    if style in ("glass", "office_stone") and h >= 45.0 and kind in tower_kinds:
        spire = style == "glass" and h >= 60.0 and r > 0.35
        return ("crown" if (style == "glass" or r < 0.5) else "mech"), spire
    if style == "highrise" and h >= 45.0:
        return "mech", (h >= 80.0 and r > 0.55)
    if district == "wanshougong_zhongshan" and style not in (
            "glass", "office_stone", "highrise", "public", "industrial", "heritage", "qilou"):
        if rectish and r < 0.58:
            return "gable", False
        if _can_fan_roof(ring) and r < 0.86:
            return "hip", False
        return "parapet", False
    if style == "qilou":
        if rectish or _can_fan_roof(ring):
            return ("gable" if rectish and r < 0.65 else "hip"), False
        return "parapet", False
    if style == "heritage":
        return "hip", False
    if style == "industrial":
        if tag in ("gabled", "gable", "saltbox") or (rectish and r < 0.58):
            return "gable", False
        if rectish and r < 0.9:
            return "sawtooth", False
        return "parapet", False
    if kind == "grandstand":
        return ("gable" if rectish else "parapet"), False
    if tag in ("gabled", "gable", "hipped", "hip", "pyramidal", "onion", "dome", "conical"):
        if rectish and tag in ("gabled", "gable"):
            return "gable", False
        return "hip", False
    if style == "public":
        return ("cornice" if h >= 16.0 else "parapet"), False
    if style in ("oldtown", "stucco", "brick") and h <= 18.0:
        if rectish and r < 0.48:
            return "gable", False
        if r < 0.64 and _can_fan_roof(ring):
            return "hip", False
        return "parapet", False
    if style in ("residential", "oldtown", "stucco", "brick") and h <= 24.0:
        if rectish and r < 0.28:
            return "gable", False
        if r < 0.36 and _can_fan_roof(ring):
            return "hip", False
        return "parapet", False
    if style in ("residential", "oldtown", "stucco", "brick") and h <= 28.0:
        if rectish and r < 0.14:
            return "gable", False
        return "parapet", False
    return "parapet", False


def choose_roof_detail(kind: str, style: str, roof: str, h: float, area: float,
                       district: str, b: dict) -> str:
    """Name the roofscape detail for a building from its form grammar.

    The writer uses these names to place actual low-poly geometry. Values are
    intentionally small and deterministic so the manifest can count them.
    """
    if roof in ("gable", "hip", "sawtooth", "crown", "mech"):
        return ""
    r = h01(f"rd-{b.get('id')}")
    if kind in ("commercial", "retail") and area >= 300.0 and h >= 12.0 and r < 0.55:
        return "billboard"
    if style in ("residential", "highrise", "oldtown", "stucco", "brick") and area >= 240.0:
        if r < 0.18:
            return "solar"
        if r < 0.33:
            return "garden"
    return ""


def is_convex(ring: list[tuple[float, float]]) -> bool:
    n = len(ring)
    if n < 3:
        return False
    sign = 0
    for i in range(n):
        a, b, c = ring[i - 1], ring[i], ring[(i + 1) % n]
        cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
        if abs(cross) < 1e-6:
            continue
        s = -1 if cross < 0 else 1
        if sign == 0:
            sign = s
        elif s != sign:
            return False
    return True


def _can_fan_roof(ring: list[tuple[float, float]]) -> bool:
    """A fan hip roof only reads correctly on convex footprints; concave
    (L/U/courtyard) footprints get a flat parapet roof instead."""
    if len(ring) < 3 or not is_convex(ring):
        return False
    cx, cz = centroid(ring)
    return point_in_polygon(cx, cz, ring)


def _rectish(ring: list[tuple[float, float]], w: float, d: float) -> bool:
    box_area = w * d
    if box_area <= 0:
        return False
    return polygon_area(ring) / box_area >= 0.86 and len(ring) <= 4


def choose_form(style: str, h: float, area: float, w: float, d: float,
                rectish: bool, tower: bool, b: dict, district: str = "") -> str:
    """Pick a structural volume form from a small, auditable grammar.

    Only rectangle-ish, non-tower buildings can split into volumes. The
    chosen form is a plain string in the manifest so its distribution can be
    counted and compared across builds.
    """
    if tower or not rectish or h < 8.0:
        return "single"
    if style in ("heritage", "qilou", "glass", "public", "industrial"):
        return "single"
    r = h01(f"vf-{b.get('id')}")
    short, long = min(w, d), max(w, d)
    low_house = style in ("residential", "oldtown", "stucco", "brick") and h <= 24.0
    row_cut, courtyard_cut, podium_cut = 0.30, 0.45, 0.60
    if district == "wanshougong_zhongshan":
        # The tight old-town block has a street-wall grammar: more lot-width rows,
        # a courtyard and corner podium towers than the citywide default.
        row_cut, courtyard_cut, podium_cut = 0.55, 0.85, 0.85
    if low_house and long >= 20.0 and area >= 250.0 and r < row_cut:
        return "row"
    if low_house and area >= 700.0 and short >= 18.0 and r < courtyard_cut:
        return "courtyard"
    if (h >= 16.0 and area >= 700.0
            and style in ("residential", "oldtown", "stucco", "brick", "office_stone")
            and r < podium_cut):
        return "podium_tower"
    return "single"


def building_volume_parts(spec: BuildingSpec, cx: float, cz: float,
                          w: float, d: float, yaw: float) -> list[dict]:
    """Expand a chosen form into the record-level sub-volumes for the GLB writer.

    Each part is an oriented rectangle whose union stays inside (or equals)
    the original OBB, so collision and the map footprint remain unchanged.
    """
    if spec.form == "single":
        return []
    c, s = math.cos(yaw), math.sin(yaw)

    def part(lx: float, lz: float, pw: float, pd: float, ph: float,
             roof: str, ground: bool) -> dict:
        return {
            "x": round(cx + lx * c + lz * s, 2),
            "z": round(cz - lx * s + lz * c, 2),
            "w": round(pw, 2), "d": round(pd, 2), "h": round(ph, 1),
            "yaw": yaw, "roof": roof, "ground": ground,
        }

    parts: list[dict] = []
    if spec.form == "row":
        if w >= d:
            n = 3 if w >= 36.0 else 2
            piece = w / n
            factors = (0.80, 1.0, 0.90) if n == 3 else (0.86, 1.0)
            for i in range(n):
                off = (i - (n - 1) / 2.0) * piece
                parts.append(part(off, 0.0, piece, d, spec.h * factors[i],
                                  spec.roof, spec.ground_shop))
        else:
            n = 3 if d >= 36.0 else 2
            piece = d / n
            factors = (0.80, 1.0, 0.90) if n == 3 else (0.86, 1.0)
            for i in range(n):
                off = (i - (n - 1) / 2.0) * piece
                parts.append(part(0.0, off, w, piece, spec.h * factors[i],
                                  spec.roof, spec.ground_shop))
        return parts
    if spec.form == "courtyard":
        t = max(3.0, min(w, d) * 0.26)
        inner_d = max(0.5, d - 2.0 * t)
        parts.extend([
            part(0.0, (d - t) / 2.0, w, t, spec.h * 0.86, spec.roof, spec.ground_shop),
            part(0.0, -(d - t) / 2.0, w, t, spec.h * 0.80, spec.roof, spec.ground_shop),
            part((w - t) / 2.0, 0.0, t, inner_d, spec.h * 0.90, spec.roof, spec.ground_shop),
            part(-(w - t) / 2.0, 0.0, t, inner_d, spec.h, spec.roof, spec.ground_shop),
        ])
        return parts
    if spec.form == "podium_tower":
        base_h = max(4.5, spec.h * 0.66)
        parts.append(part(0.0, 0.0, w, d, base_h, "parapet", spec.ground_shop))
        parts.append(part(0.0, 0.0, w * 0.72, d * 0.72, spec.h,
                          spec.roof, False))
        return parts
    return []


def model_building(b: dict, ring: list[tuple[float, float]], area: float,
                   cx: float, cz: float, w: float, d: float, yaw: float) -> BuildingSpec:
    name = str(b.get("name", "") or "")
    func = str(b.get("func", "") or "")
    kind = classify_kind(str(b.get("type", "yes")), name, area, func=func)
    ov = BUILDING_OVERRIDES.get(int(b.get("id", 0) or 0))
    if ov and ov.get("name") and ov["name"] != name:
        ov = None
    arch = ARCHETYPES.get(ov.get("arch", ""), {}) if ov else {}
    if arch:
        kind = arch.get("kind", kind)
    h, floors, h_src = estimate_height(b, kind, area, cx, cz, min_dim=min(w, d))
    if ov and "h" in ov:
        h = round(float(ov["h"]), 1)
        h_src = "override"
        floors = max(1, round(h / floor_height(kind)))
    district = neighborhood_profile(cx, cz)
    style = (arch.get("style") or (ov or {}).get("style")
             or choose_style(kind, h, area, b, district=district))
    if not ov and is_qilou_candidate(kind, h, area, cx, cz, b):
        style = "qilou"
    rectish = _rectish(ring, w, d)
    roof_override = arch.get("roof") or (ov or {}).get("roof")
    if roof_override:
        roof = str(roof_override)
        spire = bool(arch.get("spire", (ov or {}).get("spire", False)))
    else:
        roof, spire = choose_roof(kind, style, h, area, rectish, b, ring, district=district)
    if roof in ("gable", "sawtooth") and not rectish:
        roof = "hip" if _can_fan_roof(ring) else "parapet"
    if roof == "hip" and not rectish and not _can_fan_roof(ring):
        roof = "parapet"
    r = h01(f"g-{b.get('id')}")
    if ov and "ground_shop" in ov:
        ground_shop = bool(ov["ground_shop"])
    elif "ground_shop" in arch:
        ground_shop = bool(arch["ground_shop"])
    elif style == "qilou":
        ground_shop = True
    else:
        ground_shop = (h >= 6.5 and style not in ("heritage", "industrial", "public")
                       and (kind in ("commercial", "retail", "office", "hotel", "apartments")
                            or r < 0.55))
    if "tower" in arch:
        tower = bool(arch["tower"])
    elif ov and "tower" in ov:
        tower = bool(ov["tower"])
    else:
        tower = roof in ("crown", "mech") and h >= 40.0
    palette = (arch.get("palette") or (ov or {}).get("palette")
               or choose_palette(kind, style, h, b, cx, cz))
    form = choose_form(style, h, area, w, d, rectish, tower, b, district)
    roof_detail = choose_roof_detail(kind, style, roof, h, area, district, b)
    return BuildingSpec(
        id=int(b.get("id", 0)), kind=kind, style=style, roof=roof, h=h, floors=floors,
        h_src=h_src, ground_shop=ground_shop, tower=tower, spire=spire, palette=palette,
        form=form, roof_detail=roof_detail, district=district,
    )
