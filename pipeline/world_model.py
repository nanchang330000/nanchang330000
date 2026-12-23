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
    "office_stone", "brick", "public", "industrial", "heritage",
)

NAME_OFFICE = re.compile(r"大厦|中心|广场|国际|酒店|银行|写字楼|办公楼|大楼|商厦|宾馆|饭店|城")
NAME_RESIDENTIAL = re.compile(r"小区|花园|新村|公寓|苑|家园|住宅|\d+\s*栋|栋|单元|里\d|路\d+号")
NAME_SCHOOL = re.compile(r"学校|小学|中学|幼儿园|大学|学院")
NAME_HOSPITAL = re.compile(r"医院|卫生院|疾控|妇幼")
NAME_HERITAGE = re.compile(r"寺|庙|祠|宫|阁|塔|故居|旧址|纪念馆|会馆")
NAME_INDUSTRIAL = re.compile(r"厂房|车间|仓库|物流|工业园")
NAME_STATION = re.compile(r"车站|火车站|客运站|地铁站")
NAME_PAGODA = re.compile(r"塔")
NAME_TOWER = re.compile(r"大厦|国际|中心|广场|写字楼|办公楼|酒店|银行|大楼|商厦")
NAME_NON_BUILDING = re.compile(r"栈道")
NAME_PAVILION = re.compile(r"(?:亭|连廊|长廊|戏台|莲台|牌坊|大舞台|大门|墓)$|^(?:临江轩|环漪楼|闲云馆|杏花楼)$")
NAME_LOW_COMMERCIAL = re.compile(r"菜场|菜市|市场|购物中心|超市|百货|大润发|家家乐|天虹|展演中心|展馆|博物馆|美术馆|图书馆|体育馆")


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


def _name_kind(type_: str, name: str) -> str | None:
    if not name:
        return None
    if NAME_PAVILION.search(name):
        return "pavilion"
    if NAME_LOW_COMMERCIAL.search(name):
        return "commercial"
    if NAME_RESIDENTIAL.search(name) and not NAME_TOWER.search(name):
        return "residential"
    if NAME_SCHOOL.search(name):
        return "school"
    if NAME_HOSPITAL.search(name):
        return "hospital"
    if NAME_STATION.search(name):
        return "train_station"
    if NAME_HERITAGE.search(name):
        return "heritage"
    if NAME_INDUSTRIAL.search(name):
        return "industrial"
    if NAME_OFFICE.search(name):
        return "commercial"
    return None


def classify_kind(type_: str, name: str, area: float) -> str:
    t = (type_ or "yes").lower()
    if name and NAME_PAVILION.search(name) and t in ("yes", "building", "", "pavilion", "roof"):
        return "pavilion"
    if t in ("yes", "building", ""):
        hint = _name_kind(t, name)
        if hint:
            return hint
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
    return hint or "residential"


def floor_height(kind: str) -> float:
    return FLOOR_H_BY_KIND.get(kind, 3.4)


def estimate_height(b: dict, kind: str, area: float, x: float, z: float,
                    min_dim: float | None = None) -> tuple[float, int, str]:
    """Return (height_m, floors, source). Real OSM tags win; otherwise a
    Nanchang morphology model (west-bank Honggutan towers vs east-bank old city).
    """
    fh = floor_height(kind)
    height = b.get("height")
    if isinstance(height, (int, float)) and 3.0 <= height <= 300.0:
        h = float(height)
        levels = b.get("levels")
        floors = int(levels) if isinstance(levels, (int, float)) and levels >= 1 else max(1, round(h / fh))
        return round(h, 1), floors, "height"
    levels = b.get("levels")
    if isinstance(levels, (int, float)) and 1 <= levels <= 90:
        h = float(levels) * fh
        return round(max(3.0, min(300.0, h)), 1), int(levels), "levels"

    r = h01(f"b-{b.get('id')}")
    name = str(b.get("name", "") or "")
    west_cbd = x < 3200.0 and z < 3200.0   # 红谷滩 CBD core
    west_bank = x < 3200.0

    if kind == "apartments":
        if area < 170.0:
            h = 12.0 + 12.0 * r
        elif west_cbd:
            h = 55.0 + 50.0 * r             # 18-33F residential towers
        elif west_bank:
            h = 30.0 + 45.0 * r
        else:
            h = 18.0 + 32.0 * r
    elif kind == "residential":
        if west_bank and area > 420.0 and r > 0.72:
            h = 42.0 + 36.0 * r
        elif area > 520.0:
            h = 12.0 + 15.0 * r
        else:
            h = 14.0 + 10.0 * r             # 5-8F walk-ups
    elif kind == "commercial":
        if NAME_LOW_COMMERCIAL.search(name):
            h = 12.0 + 16.0 * r             # malls, wet markets, museums, exhibition halls
        elif area > 5000.0 and not NAME_TOWER.search(name):
            h = 16.0 + 14.0 * r             # large-footprint commercial podiums
        elif (west_bank or area > 600.0) and r > 0.30:
            h = (36.0 if west_cbd else 28.0) + 68.0 * r
        else:
            h = 12.0 + 16.0 * r
    elif kind == "office":
        h = (76.0 + 124.0 * r) if west_cbd else (36.0 + 74.0 * r)
    elif kind == "hotel":
        h = 36.0 + 56.0 * r
    elif kind in ("school", "university", "kindergarten"):
        h = 13.0 + 7.0 * r
    elif kind == "dormitory":
        h = 19.0 + 15.0 * r
    elif kind == "hospital":
        h = 22.0 + 26.0 * r
    elif kind in ("train_station", "transportation"):
        h = 15.0 + 13.0 * r
    elif kind in ("government", "public", "civic"):
        h = 16.0 + 18.0 * r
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


def choose_style(kind: str, h: float, area: float, b: dict) -> str:
    r = h01(f"s-{b.get('id')}")
    if kind == "heritage":
        return "heritage"
    if kind in ("church", "pavilion"):
        return "heritage"
    if kind in ("industrial", "warehouse", "shed", "roof", "carport", "guardhouse"):
        return "industrial"
    if kind == "construction":
        return "stucco"
    if kind in ("school", "university", "kindergarten", "hospital", "train_station",
                "transportation", "government", "public", "civic"):
        return "public"
    if kind == "dormitory":
        return "highrise" if h >= 36.0 else "residential"
    if kind in ("office", "hotel"):
        return "glass" if h >= 45.0 else "office_stone"
    if kind in ("commercial", "retail"):
        if h >= 45.0:
            return "glass"
        return "brick" if r < 0.28 else "office_stone"
    if kind == "apartments":
        return "highrise" if h >= 36.0 else "residential"
    if kind in ("residential", "yes", "house"):
        if h >= 36.0:
            return "highrise"
        if h >= 11.0:
            return "residential" if r < 0.72 else "oldtown"
        return ("oldtown", "stucco", "brick")[int(r * 3) % 3]
    return "residential"


def choose_roof(kind: str, style: str, h: float, area: float, rectish: bool,
                b: dict, ring: list[tuple[float, float]]) -> tuple[str, bool]:
    """Return (roof_kind, spire). roof_kind: gable|hip|sawtooth|parapet|cornice|crown|mech."""
    r = h01(f"r-{b.get('id')}")
    tag = str(b.get("roof_shape", "")).lower()
    tower_kinds = ("office", "hotel", "commercial", "retail", "apartments", "residential", "dormitory")
    if style in ("glass", "office_stone") and h >= 45.0 and kind in tower_kinds:
        spire = style == "glass" and h >= 60.0 and r > 0.35
        return ("crown" if (style == "glass" or r < 0.5) else "mech"), spire
    if style == "highrise" and h >= 45.0:
        return "mech", (h >= 80.0 and r > 0.55)
    if style == "heritage":
        return "hip", False
    if style == "industrial":
        if tag in ("gabled", "gable", "saltbox") or (rectish and r < 0.58):
            return "gable", False
        if rectish and r < 0.9:
            return "sawtooth", False
        return "parapet", False
    if tag in ("gabled", "gable", "hipped", "hip", "pyramidal", "onion", "dome", "conical"):
        if rectish and tag in ("gabled", "gable"):
            return "gable", False
        return "hip", False
    if style == "public":
        return ("cornice" if h >= 16.0 else "parapet"), False
    if style in ("oldtown", "stucco", "brick") and h <= 16.0:
        if rectish and r < 0.34:
            return "gable", False
        if r < 0.50 and _can_fan_roof(ring):
            return "hip", False
        return "parapet", False
    if style in ("residential", "oldtown", "stucco", "brick") and h <= 26.0:
        if rectish and r < 0.12:
            return "gable", False
        return "parapet", False
    return "parapet", False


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


def model_building(b: dict, ring: list[tuple[float, float]], area: float,
                   cx: float, cz: float, w: float, d: float, yaw: float) -> BuildingSpec:
    name = str(b.get("name", "") or "")
    kind = classify_kind(str(b.get("type", "yes")), name, area)
    h, floors, h_src = estimate_height(b, kind, area, cx, cz, min_dim=min(w, d))
    style = choose_style(kind, h, area, b)
    rectish = _rectish(ring, w, d)
    roof, spire = choose_roof(kind, style, h, area, rectish, b, ring)
    if roof in ("gable", "sawtooth") and not rectish:
        roof = "hip" if _can_fan_roof(ring) else "parapet"
    if roof == "hip" and not rectish and not _can_fan_roof(ring):
        roof = "parapet"
    r = h01(f"g-{b.get('id')}")
    ground_shop = (h >= 6.5 and style not in ("heritage", "industrial", "public")
                   and (kind in ("commercial", "retail", "office", "hotel", "apartments")
                        or r < 0.55))
    tower = roof in ("crown", "mech") and h >= 40.0
    return BuildingSpec(
        id=int(b.get("id", 0)), kind=kind, style=style, roof=roof, h=h, floors=floors,
        h_src=h_src, ground_shop=ground_shop, tower=tower, spire=spire,
    )
