#!/usr/bin/env python3
"""Fetch and compact OpenStreetMap data for the 网上南昌 core area.

Source: OpenStreetMap via the Overpass API (mirror overpass.openstreetmap.fr).
Data © OpenStreetMap contributors, ODbL.

Writes compact JSON under pipeline/data/:
  osm_buildings.json  building footprints (lon/lat rings, rounded to 5 decimals)
  osm_roads.json      road polylines with highway class, name, bridge/tunnel flags
  osm_water.json      assembled outer rings for rivers, lakes and canals clipped to bbox
  osm_meta.json       fetch timestamp, bbox, crossing endpoints derived from bridge ways

Run: python3 pipeline/fetch_osm.py
"""
from __future__ import annotations

import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "pipeline" / "data"

# Core bbox (WGS84). Origin for world coordinates is the north-west corner.
ORIGIN = {"lat": 28.7059, "lon": 115.8350}
SPAN_X_M = 8800.0
SPAN_Z_M = 7200.0
M_PER_DEG_LAT = 111194.9
M_PER_DEG_LON = 97549.0
BBOX = {
    "south": round(ORIGIN["lat"] - SPAN_Z_M / M_PER_DEG_LAT, 4),
    "west": ORIGIN["lon"],
    "north": ORIGIN["lat"],
    "east": round(ORIGIN["lon"] + SPAN_X_M / M_PER_DEG_LON, 4),
}
BBOX_STR = f"{BBOX['south']},{BBOX['west']},{BBOX['north']},{BBOX['east']}"

MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
UA = "nanchang-world-research/1.0"


def overpass(query: str, timeout: int = 180) -> dict:
    last_err: Exception | None = None
    for mirror in MIRRORS:
        try:
            body = urllib.parse.urlencode({"data": query}).encode("utf-8")
            req = urllib.request.Request(mirror, data=body, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
            doc = json.loads(raw)
            if "elements" in doc:
                print(f"  mirror ok: {mirror} ({len(doc['elements'])} elements)", flush=True)
                return doc
            last_err = RuntimeError(f"{mirror}: unexpected response")
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            print(f"  mirror failed: {mirror}: {exc}", flush=True)
    raise RuntimeError(f"all Overpass mirrors failed: {last_err}")


def r5(v: float) -> float:
    return round(v, 5)


def clip_ring(ring: list[tuple[float, float]], west: float, south: float, east: float, north: float) -> list[tuple[float, float]]:
    """Sutherland-Hodgman clip of a lon/lat polygon against the bbox rectangle."""
    def clip_edge(pts: list[tuple[float, float]], inside, intersect) -> list[tuple[float, float]]:
        out: list[tuple[float, float]] = []
        if not pts:
            return out
        prev = pts[-1]
        for cur in pts:
            cur_in, prev_in = inside(cur), inside(prev)
            if cur_in:
                if not prev_in:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif prev_in:
                out.append(intersect(prev, cur))
            prev = cur
        return out

    def ix(x0: float):
        def f(a, b):
            t = (x0 - a[0]) / (b[0] - a[0])
            return (x0, a[1] + t * (b[1] - a[1]))
        return f

    def iz(z0: float):
        def f(a, b):
            t = (z0 - a[1]) / (b[1] - a[1])
            return (a[0] + t * (b[0] - a[0]), z0)
        return f

    pts = list(ring)
    pts = clip_edge(pts, lambda p: p[0] >= west, ix(west))
    pts = clip_edge(pts, lambda p: p[0] <= east, ix(east))
    pts = clip_edge(pts, lambda p: p[1] >= south, iz(south))
    pts = clip_edge(pts, lambda p: p[1] <= north, iz(north))
    return pts


def approx_area_m2(ring: list[tuple[float, float]]) -> float:
    if len(ring) < 4:
        return 0.0
    x0 = sum(p[0] for p in ring) / len(ring)
    y0 = sum(p[1] for p in ring) / len(ring)
    pts = [((p[0] - x0) * M_PER_DEG_LON, (p[1] - y0) * M_PER_DEG_LAT) for p in ring]
    s = 0.0
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        s += ax * by - bx * ay
    return abs(s) / 2.0


def stitch_rings(members: list[dict], roles: tuple[str, ...] = ("outer", "", None)) -> list[list[tuple[float, float]]]:
    """Join multipolygon member ways matching `roles` into closed rings."""
    pending: list[list[tuple[float, float]]] = []
    for m in members:
        if m.get("type") != "way" or m.get("role") not in roles:
            continue
        geom = m.get("geometry") or []
        pts = [(p["lon"], p["lat"]) for p in geom if p and "lon" in p and "lat" in p]
        if len(pts) >= 2:
            pending.append(pts)
    rings: list[list[tuple[float, float]]] = []
    while pending:
        ring = pending.pop(0)
        closed = ring[0] == ring[-1]
        guard = 0
        while not closed and guard < 500:
            guard += 1
            best_i, best_rev, best_d = -1, False, 1e-3
            for i, w in enumerate(pending):
                for rev, pt in ((False, w[0]), (True, w[-1])):
                    d = math.hypot(pt[0] - ring[-1][0], pt[1] - ring[-1][1])
                    if d < best_d:
                        best_i, best_rev, best_d = i, rev, d
            if best_i < 0:
                break
            w = pending.pop(best_i)
            if best_rev:
                w = list(reversed(w))
            ring = ring + w[1:]
            closed = ring[0] == ring[-1]
        if len(ring) >= 4:
            if ring[0] != ring[-1]:
                ring.append(ring[0])
            rings.append(ring)
    return rings


def _num(text: object, hi: float = 500.0) -> float | None:
    try:
        v = float("".join(c for c in str(text) if c.isdigit() or c == "."))
    except ValueError:
        return None
    return v if 0.5 <= v <= hi else None


def fetch_buildings() -> list[dict]:
    query = f'[out:json][timeout:150];way["building"]({BBOX_STR});out geom;'
    doc = overpass(query)
    out = []
    for el in doc["elements"]:
        tags = el.get("tags", {})
        btype = tags.get("building", "yes")
        if btype in ("no", "roof"):
            continue
        geom = el.get("geometry") or []
        ring = [[r5(p["lon"]), r5(p["lat"])] for p in geom if p and "lon" in p and "lat" in p]
        if len(ring) < 4:
            continue
        # Keep the tags the modeling pipeline uses to reference real buildings:
        # footprint ring, type, real height/levels, name (style cue), roof hints.
        entry: dict = {"id": el["id"], "type": btype, "ring": ring}
        height = _num(tags.get("height"))
        if height is not None:
            entry["height"] = height
        if "building:levels" in tags:
            try:
                entry["levels"] = int(float(str(tags["building:levels"]).strip()))
            except ValueError:
                pass
        min_height = _num(tags.get("min_height"), 200.0)
        if min_height is not None:
            entry["min_height"] = min_height
        name = str(tags.get("name", "")).strip()
        if name:
            entry["name"] = name[:80]
        roof_shape = str(tags.get("roof:shape", "")).strip()
        if roof_shape:
            entry["roof_shape"] = roof_shape[:24]
        roof_levels = _num(tags.get("roof:levels"), 20.0)
        if roof_levels is not None:
            entry["roof_levels"] = int(roof_levels)
        roof_height = _num(tags.get("roof:height"), 60.0)
        if roof_height is not None:
            entry["roof_height"] = roof_height
        out.append(entry)
    return out


def fetch_roads() -> list[dict]:
    query = (
        f'[out:json][timeout:150];'
        f'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|'
        f'motorway_link|trunk_link|primary_link|secondary_link)$"]({BBOX_STR});out geom;'
    )
    doc = overpass(query)
    out = []
    for el in doc["elements"]:
        tags = el.get("tags", {})
        pts = [[r5(p["lon"]), r5(p["lat"])] for p in (el.get("geometry") or []) if p and "lon" in p and "lat" in p]
        if len(pts) < 2:
            continue
        entry = {
            "id": el["id"],
            "class": tags.get("highway", "residential"),
            "name": tags.get("name", ""),
            "bridge": tags.get("bridge") == "yes",
            "tunnel": tags.get("tunnel") == "yes",
            "pts": pts,
        }
        oneway = str(tags.get("oneway", "")).strip().lower()
        if oneway in ("yes", "1", "true", "-1", "no", "0", "false"):
            entry["oneway"] = oneway
        lanes = _num(tags.get("lanes"), 16.0)
        if lanes is not None:
            entry["lanes"] = int(lanes)
        layer = tags.get("layer")
        if layer is not None:
            try:
                entry["layer"] = int(str(layer).strip())
            except ValueError:
                pass
        width_m = _num(tags.get("width"), 80.0)
        if width_m is not None:
            entry["width"] = width_m
        out.append(entry)
    return out


def fetch_water() -> list[dict]:
    query = (
        f'[out:json][timeout:150];'
        f'(way["natural"="water"]({BBOX_STR});relation["natural"="water"]({BBOX_STR});'
        f'way["waterway"="riverbank"]({BBOX_STR});relation["waterway"="riverbank"]({BBOX_STR}););out geom;'
    )
    doc = overpass(query)
    polygons = []
    west, south, east, north = BBOX["west"], BBOX["south"], BBOX["east"], BBOX["north"]
    for el in doc["elements"]:
        tags = el.get("tags", {})
        name = tags.get("name", "")
        water = tags.get("water", "")
        kind = "river" if (water == "river" or tags.get("waterway") == "riverbank") else (water or "water")
        rings: list[list[tuple[float, float]]] = []
        holes: list[list[tuple[float, float]]] = []
        if el["type"] == "way":
            geom = el.get("geometry") or []
            pts = [(p["lon"], p["lat"]) for p in geom if p and "lon" in p and "lat" in p]
            if len(pts) >= 4 and pts[0] == pts[-1]:
                rings.append(pts)
        elif el["type"] == "relation":
            members = el.get("members") or []
            rings = stitch_rings(members, roles=("outer", "", None))
            holes = stitch_rings(members, roles=("inner",))
        for ring in rings:
            clipped = clip_ring(ring, west, south, east, north)
            if len(clipped) < 4:
                continue
            area = approx_area_m2(clipped)
            if kind != "river" and area < 300:
                continue
            if kind == "river" and area < 5000:
                continue
            entry = {
                "kind": kind, "name": name,
                "ring": [[r5(lon), r5(lat)] for lon, lat in clipped],
            }
            clipped_holes = []
            for hr in holes:
                ch = clip_ring(hr, west, south, east, north)
                if len(ch) >= 4 and approx_area_m2(ch) >= 200:
                    clipped_holes.append([[r5(lon), r5(lat)] for lon, lat in ch])
            if clipped_holes:
                entry["holes"] = clipped_holes
            polygons.append(entry)
    polygons.sort(key=lambda p: (p["kind"] != "river", -approx_area_m2([(c[0], c[1]) for c in p["ring"]])))
    return polygons


def derive_crossings(roads: list[dict]) -> dict:
    """Bridge/tunnel carriageways -> centre line endpoints (west->east, [lon, lat])."""
    names = ["八一大桥", "南昌大桥", "朝阳大桥", "红谷隧道"]
    half_widths = {"八一大桥": 32.0, "南昌大桥": 34.0, "朝阳大桥": 28.0, "红谷隧道": 20.0}
    out = {}
    for name in names:
        pts: list[tuple[float, float]] = []
        for r in roads:
            if r.get("name") != name:
                continue
            if not (r.get("bridge") or r.get("tunnel") or name == "红谷隧道"):
                continue
            pts.extend((p[0], p[1]) for p in r["pts"])
        if not pts:
            continue
        west_lon = min(p[0] for p in pts)
        east_lon = max(p[0] for p in pts)
        # Average parallel carriageways at each end so the centre line follows the real bridge axis.
        tol = 0.0004
        west = [p for p in pts if abs(p[0] - west_lon) < tol]
        east = [p for p in pts if abs(p[0] - east_lon) < tol]
        out[name] = {
            "a": [r5(sum(p[0] for p in west) / len(west)), r5(sum(p[1] for p in west) / len(west))],
            "b": [r5(sum(p[0] for p in east) / len(east)), r5(sum(p[1] for p in east) / len(east))],
            "half_width": half_widths.get(name, 30.0),
        }
    return out


LANDUSE_KIND_MAP = {
    # landuse=*
    "residential": "residential",
    "commercial": "commercial",
    "retail": "commercial",
    "institutional": "campus",
    "education": "campus",
    "industrial": "industrial",
    "warehouse": "industrial",
    "railway": "industrial",
    "garages": "parking",
    "construction": "construction",
    "brownfield": "construction",
    "greenfield": "park",
    "grass": "park",
    "meadow": "park",
    "recreation_ground": "park",
    "village_green": "park",
    "allotments": "park",
    "cemetery": "park",
    "farmland": "park",
    "orchard": "wood",
    "forest": "wood",
    # leisure=*
    "park": "park",
    "garden": "park",
    "playground": "park",
    "common": "park",
    "nature_reserve": "wood",
    "pitch": "pitch",
    "sports_centre": "pitch",
    "stadium": "pitch",
    "track": "pitch",
    # natural=*
    "wood": "wood",
    "scrub": "wood",
    "grassland": "park",
    "sand": "beach",
    "beach": "beach",
    # amenity=*
    "parking": "parking",
    "school": "campus",
    "university": "campus",
    "college": "campus",
    "kindergarten": "campus",
    "hospital": "campus",
}

AREA_LAYER_ORDER = {
    "residential": 0,
    "commercial": 1,
    "industrial": 2,
    "construction": 3,
    "campus": 4,
    "parking": 5,
    "beach": 6,
    "park": 7,
    "wood": 8,
    "pitch": 9,
}


def classify_area(tags: dict) -> str | None:
    for key in ("leisure", "natural", "amenity", "landuse"):
        val = tags.get(key)
        if val in LANDUSE_KIND_MAP:
            return LANDUSE_KIND_MAP[val]
    if tags.get("place") == "square":
        return "commercial"
    return None


def fetch_landuse() -> dict:
    """Fetch real OSM landuse/leisure/natural/amenity polygons, minor paths, and mapped trees."""
    q_areas = (
        f"[out:json][timeout:180];("
        f'way["landuse"]({BBOX_STR});'
        f'way["leisure"]({BBOX_STR});'
        f'way["natural"~"^(wood|scrub|grassland|sand|beach)$"]({BBOX_STR});'
        f'way["amenity"~"^(parking|school|hospital|university|college|kindergarten)$"]({BBOX_STR});'
        f'way["place"="square"]({BBOX_STR});'
        f");out geom;"
    )
    doc_areas = overpass(q_areas)
    areas: list[dict] = []
    for el in doc_areas.get("elements", []):
        if el.get("type") != "way":
            continue
        geom = el.get("geometry") or []
        if len(geom) < 4:
            continue
        tags = el.get("tags") or {}
        kind = classify_area(tags)
        if not kind:
            continue
        ring = [(p["lon"], p["lat"]) for p in geom]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        clipped = clip_ring(ring, BBOX["west"], BBOX["south"], BBOX["east"], BBOX["north"])
        if len(clipped) < 3:
            continue
        area = approx_area_m2(clipped + [clipped[0]])
        min_area = 120.0 if kind in ("pitch", "parking") else 300.0
        if area < min_area or area > 8_000_000.0:
            continue
        if len(clipped) > 64:
            step = max(1, len(clipped) // 64)
            clipped = clipped[::step]
        areas.append({
            "kind": kind,
            "ring": [[r5(lon), r5(lat)] for lon, lat in clipped],
        })
    areas.sort(key=lambda a: (AREA_LAYER_ORDER.get(a["kind"], 0), -approx_area_m2([(p[0], p[1]) for p in a["ring"]])))

    q_paths = (
        f"[out:json][timeout:180];("
        f'way["highway"~"^(service|pedestrian|living_street|footway|path)$"]({BBOX_STR});'
        f");out geom;"
    )
    doc_paths = overpass(q_paths)
    paths: list[dict] = []
    for el in doc_paths.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if tags.get("tunnel") in ("yes", "building_passage"):
            continue
        if tags.get("layer") and str(tags.get("layer")).startswith("-"):
            continue
        geom = el.get("geometry") or []
        if len(geom) < 2:
            continue
        pts = [(r5(p["lon"]), r5(p["lat"])) for p in geom]
        if len(pts) > 48:
            step = max(1, len(pts) // 48)
            pts = pts[::step] + ([pts[-1]] if pts[-1] != pts[::step][-1] else [])
        cls = tags.get("highway", "footway")
        paths.append({"cls": cls, "pts": [[p[0], p[1]] for p in pts]})

    q_trees = f'[out:json][timeout:120];node["natural"="tree"]({BBOX_STR});out body;'
    doc_trees = overpass(q_trees)
    trees: list[list[float]] = []
    for el in doc_trees.get("elements", []):
        if el.get("type") != "node":
            continue
        lat, lon = el.get("lat"), el.get("lon")
        if lat is None or lon is None:
            continue
        if BBOX["west"] <= lon <= BBOX["east"] and BBOX["south"] <= lat <= BBOX["north"]:
            trees.append([r5(lon), r5(lat)])

    return {
        "source": "openstreetmap",
        "license": "ODbL",
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "bbox": BBOX,
        "areas": areas,
        "paths": paths,
        "trees": trees,
    }


def fetch_functional() -> dict:
    """Fetch OSM functional polygons & POIs (schools, hospitals, malls, stations, sports, civic)."""
    q = (
        f"[out:json][timeout:120];("
        f'way["amenity"~"^(school|university|college|kindergarten|hospital|clinic|bus_station|marketplace|community_centre|townhall|courthouse|police|place_of_worship|library|theatre|cinema|arts_centre)$"]({BBOX_STR});'
        f'relation["amenity"~"^(school|university|college|kindergarten|hospital|clinic|bus_station|marketplace)$"]({BBOX_STR});'
        f'way["shop"~"^(mall|department_store|supermarket)$"]({BBOX_STR});'
        f'way["leisure"~"^(stadium|sports_centre|sports_hall|fitness_centre)$"]({BBOX_STR});'
        f'relation["leisure"~"^(stadium|sports_centre)$"]({BBOX_STR});'
        f'way["railway"="station"]({BBOX_STR});'
        f'way["public_transport"="station"]({BBOX_STR});'
        f'node["railway"="station"]({BBOX_STR});'
        f'node["public_transport"="station"]({BBOX_STR});'
        f'node["amenity"~"^(hospital|school|university|college|kindergarten|bus_station|marketplace)$"]({BBOX_STR});'
        f'node["shop"~"^(mall|department_store)$"]({BBOX_STR});'
        f'way["office"="government"]({BBOX_STR});'
        f'way["tourism"~"^(museum|gallery|hotel)$"]({BBOX_STR});'
        f");out geom;"
    )
    raw = overpass(q)

    def _cat(tags: dict) -> tuple[str | None, str | None]:
        am, sh, le = tags.get("amenity", ""), tags.get("shop", ""), tags.get("leisure", "")
        rw, pt, of, to = tags.get("railway", ""), tags.get("public_transport", ""), tags.get("office", ""), tags.get("tourism", "")
        if am in ("school", "university", "college", "kindergarten"):
            return "school", am
        if am in ("hospital", "clinic"):
            return "hospital", am
        if sh in ("mall", "department_store", "supermarket") or am == "marketplace":
            return "mall", (sh or am)
        if rw == "station" or pt == "station" or am in ("bus_station", "ferry_terminal"):
            return "station", (rw or pt or am)
        if le in ("stadium", "sports_centre", "sports_hall", "fitness_centre"):
            return "sports", le
        if to in ("museum", "gallery") or am in ("community_centre", "library", "theatre", "cinema", "arts_centre"):
            return "civic", (to or am)
        if of == "government" or am in ("townhall", "courthouse", "police"):
            return "government", (of or am)
        if to == "hotel":
            return "hotel", to
        if am == "place_of_worship":
            return "heritage", am
        return None, None

    areas: list[dict] = []
    pois: list[dict] = []
    stats: dict[str, int] = {}
    for el in raw.get("elements", []):
        tags = el.get("tags") or {}
        cat, sub = _cat(tags)
        if not cat:
            continue
        name = str(tags.get("name") or "").strip()[:80]
        if el.get("type") == "node":
            lon, lat = el.get("lon"), el.get("lat")
            if lon is None or lat is None:
                continue
            if BBOX["west"] <= lon <= BBOX["east"] and BBOX["south"] <= lat <= BBOX["north"]:
                pois.append({"id": el["id"], "cat": cat, "sub": sub, "name": name, "lon": r5(lon), "lat": r5(lat)})
                k = f"poi:{cat}"
                stats[k] = stats.get(k, 0) + 1
        elif el.get("type") == "way":
            geom = el.get("geometry") or []
            ring = [[r5(p["lon"]), r5(p["lat"])] for p in geom if p and "lon" in p and "lat" in p]
            if len(ring) < 4:
                continue
            if ring[0] != ring[-1]:
                ring.append(ring[0])
            if len(ring) > 64:
                step = max(1, len(ring) // 64)
                ring = ring[::step]
                if ring[0] != ring[-1]:
                    ring.append(ring[0])
            areas.append({"id": el["id"], "cat": cat, "sub": sub, "name": name, "ring": ring})
            k = f"area:{cat}"
            stats[k] = stats.get(k, 0) + 1
    return {
        "source": "openstreetmap",
        "license": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors, ODbL",
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "bbox": BBOX,
        "stats": dict(sorted(stats.items())),
        "areas": areas,
        "pois": pois,
    }


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if "--functional-only" in sys.argv:
        print("fetching functional polygons and POIs...", flush=True)
        doc = fetch_functional()
        out_path = DATA_DIR / "osm_functional.json"
        out_path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"wrote {out_path.name}: {out_path.stat().st_size} bytes, stats={doc['stats']}")
        return 0
    if "--water-only" in sys.argv:
        print("fetching water...", flush=True)
        water = fetch_water()
        out_path = DATA_DIR / "osm_water.json"
        out_path.write_text(
            json.dumps({"source": "openstreetmap", "license": "ODbL", "bbox": BBOX, "polygons": water},
                       ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"wrote {out_path.name}: {len(water)} polygons, {out_path.stat().st_size} bytes", flush=True)
        return 0
    if "--landuse-only" in sys.argv:
        print("fetching landuse, paths, and trees...", flush=True)
        landuse = fetch_landuse()
        print(f"  kept {len(landuse['areas'])} areas, {len(landuse['paths'])} paths, {len(landuse['trees'])} trees", flush=True)
        out_path = DATA_DIR / "osm_landuse.json"
        out_path.write_text(json.dumps(landuse, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"wrote {out_path.name}: {out_path.stat().st_size} bytes")
        return 0
    print("fetching buildings...", flush=True)
    buildings = fetch_buildings()
    print(f"  kept {len(buildings)} building ways", flush=True)
    print("fetching roads...", flush=True)
    roads = fetch_roads()
    print(f"  kept {len(roads)} road ways", flush=True)
    print("fetching water...", flush=True)
    water = fetch_water()
    print(f"  kept {len(water)} water polygons", flush=True)
    crossings = derive_crossings(roads)

    (DATA_DIR / "osm_buildings.json").write_text(
        json.dumps({"source": "openstreetmap", "license": "ODbL", "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "bbox": BBOX, "buildings": buildings}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / "osm_roads.json").write_text(
        json.dumps({"source": "openstreetmap", "license": "ODbL", "bbox": BBOX, "roads": roads}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / "osm_water.json").write_text(
        json.dumps({"source": "openstreetmap", "license": "ODbL", "bbox": BBOX, "polygons": water}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / "osm_meta.json").write_text(
        json.dumps({"fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "bbox": BBOX, "origin": ORIGIN,
                    "span_x_m": SPAN_X_M, "span_z_m": SPAN_Z_M, "crossings": crossings}, ensure_ascii=False, indent=1), encoding="utf-8")
    sizes = {p.name: p.stat().st_size for p in DATA_DIR.glob("osm_*.json")}
    print("wrote:", sizes)
    print("crossings:", json.dumps(crossings, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
