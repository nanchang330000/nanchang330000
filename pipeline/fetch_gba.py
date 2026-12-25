#!/usr/bin/env python3
"""Fetch and compact GlobalBuildingAtlas LoD1 data for the 网上南昌 core area.

Source: GlobalBuildingAtlas LoD1 (Technical University of Munich, zhu-xlab)
Mirror: https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e115_n30_e120_n25.parquet
License:
  - GBA.ODbLPolygon (OSM-derived footprints): ODbL-1.0
  - GBA.Height / GBA.LoD1 (predicted heights & ours2 footprints): CC BY-NC 4.0
    (non-commercial attribution required; used strictly for this non-commercial
    cultural project and kept in a separate file from OSM data).

Writes pipeline/data/gba_buildings.json containing:
  osm_heights     {osm_way_id: height_m} direct ID matches to OSM buildings
  extra_buildings [{id, source, ring, height, var}] non-OSM footprints (ours2)
                  with predicted heights inside the core bbox, plus bbox-only
                  height lookup candidates used when OSM IDs differ.

Run:
  python3 pipeline/fetch_gba.py
  python3 pipeline/fetch_gba.py --footer /tmp/gba_footer.bin --slice /tmp/gba_nc_slice.bin
"""
from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import struct
import subprocess
import time
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "pipeline" / "data"

PARQUET_URL = "https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e115_n30_e120_n25.parquet"
PARQUET_SIZE = 497_349_738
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


def r5(v: float) -> float:
    return round(float(v), 5)


def approx_area_m2(ring: list[list[float]]) -> float:
    if len(ring) < 3:
        return 0.0
    total = 0.0
    n = len(ring)
    for i in range(n):
        ax, ay = ring[i]
        bx, by = ring[(i + 1) % n]
        total += ax * by - bx * ay
    return abs(total) * 0.5 * M_PER_DEG_LON * M_PER_DEG_LAT


def parse_wkb_outer_ring(raw: bytes | bytearray | memoryview) -> list[list[float]]:
    """Minimal pure-stdlib WKB Polygon / MultiPolygon outer-ring decoder."""
    buf = bytes(raw)
    if len(buf) < 9:
        return []
    bo = "<" if buf[0] == 1 else ">"
    gtype = struct.unpack(bo + "I", buf[1:5])[0]
    off = 5
    if gtype == 3:  # Polygon
        nrings = struct.unpack(bo + "I", buf[off:off + 4])[0]
        off += 4
        if nrings == 0:
            return []
        npts = struct.unpack(bo + "I", buf[off:off + 4])[0]
        off += 4
        if npts < 4 or off + 16 * npts > len(buf):
            return []
        pts = struct.iter_unpack(bo + "dd", buf[off:off + 16 * npts])
        return [[r5(x), r5(y)] for x, y in pts]
    if gtype == 6:  # MultiPolygon -> keep largest outer ring by vertex count / area
        ngeoms = struct.unpack(bo + "I", buf[off:off + 4])[0]
        off += 4
        best: list[list[float]] = []
        best_area = 0.0
        for _ in range(ngeoms):
            if off + 9 > len(buf):
                break
            sbo = "<" if buf[off] == 1 else ">"
            off += 5
            nrings = struct.unpack(sbo + "I", buf[off:off + 4])[0]
            off += 4
            outer: list[list[float]] = []
            for ri in range(nrings):
                npts = struct.unpack(sbo + "I", buf[off:off + 4])[0]
                off += 4
                pts = list(struct.iter_unpack(sbo + "dd", buf[off:off + 16 * npts]))
                off += 16 * npts
                if ri == 0 and npts >= 4:
                    outer = [[r5(x), r5(y)] for x, y in pts]
            area = approx_area_m2(outer)
            if area > best_area:
                best = outer
                best_area = area
        return best
    return []


def _range_get(url: str, start: int, end: int, out_path: Path, timeout: int = 120) -> None:
    subprocess.check_call([
        "curl", "-sS", "--fail", "--retry", "3", "--max-time", str(timeout),
        "-r", f"{start}-{end}", "-o", str(out_path), url,
    ])


def _fetch_footer(url: str, size: int, cache_dir: Path) -> tuple[int, bytes]:
    tail_path = cache_dir / "gba_tail.bin"
    _range_get(url, size - 8, size - 1, tail_path, timeout=30)
    flen, magic = struct.unpack("<I4s", tail_path.read_bytes())
    if magic != b"PAR1":
        raise RuntimeError(f"unexpected parquet magic: {magic!r}")
    fstart = size - 8 - flen
    footer_path = cache_dir / "gba_footer.bin"
    _range_get(url, fstart, size - 1, footer_path, timeout=120)
    return fstart, footer_path.read_bytes()


def _find_row_groups(size: int, fstart: int, footer: bytes) -> tuple[list[int], int, int]:
    class _FooterReader(io.RawIOBase):
        def __init__(self) -> None:
            self.pos = 0

        def seekable(self) -> bool:
            return True

        def readable(self) -> bool:
            return True

        def seek(self, offset: int, whence: int = 0) -> int:
            self.pos = offset if whence == 0 else (self.pos + offset if whence == 1 else size + offset)
            return self.pos

        def tell(self) -> int:
            return self.pos

        def read(self, n: int = -1) -> bytes:
            s = self.pos - fstart
            end = len(footer) if n < 0 else min(len(footer), s + n)
            data = footer[s:end]
            self.pos += len(data)
            return data

    pf = pq.ParquetFile(_FooterReader())
    paths = [pf.schema.column(i).path for i in range(len(pf.schema))]
    ix0, ix1 = paths.index("bbox.xmin"), paths.index("bbox.xmax")
    iy0, iy1 = paths.index("bbox.ymin"), paths.index("bbox.ymax")
    rgs: list[int] = []
    lo = size
    hi = 0
    for rg in range(pf.num_row_groups):
        m = pf.metadata.row_group(rg)
        sx0, sx1 = m.column(ix0).statistics, m.column(ix1).statistics
        sy0, sy1 = m.column(iy0).statistics, m.column(iy1).statistics
        if not (sx0 and sx1 and sy0 and sy1):
            continue
        if sx0.min <= BBOX["east"] and sx1.max >= BBOX["west"] and sy0.min <= BBOX["north"] and sy1.max >= BBOX["south"]:
            rgs.append(rg)
            for ci in range(m.num_columns):
                cm = m.column(ci)
                off = cm.dictionary_page_offset if (cm.dictionary_page_offset or 0) > 0 else cm.data_page_offset
                lo = min(lo, off)
                hi = max(hi, off + cm.total_compressed_size)
    if not rgs:
        raise RuntimeError("no GBA row groups matched Nanchang bbox")
    return rgs, lo, hi


def _download_slice(url: str, lo: int, hi: int, workers: int = 8) -> bytes:
    total = hi - lo
    chunk = (total + workers - 1) // workers
    parts: list[Path] = [Path(f"/tmp/gba_part_{i}.bin") for i in range(workers)]

    def job(i: int) -> None:
        s = lo + i * chunk
        e = min(hi - 1, s + chunk - 1)
        _range_get(url, s, e, parts[i], timeout=120)

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(job, range(workers)))
    return b"".join(p.read_bytes() for p in parts)


def extract_records(size: int, fstart: int, footer: bytes, slice_start: int, slice_bytes: bytes, rgs: list[int]) -> dict[str, Any]:
    class _SliceReader(io.RawIOBase):
        def __init__(self) -> None:
            self.pos = 0

        def seekable(self) -> bool:
            return True

        def readable(self) -> bool:
            return True

        def seek(self, offset: int, whence: int = 0) -> int:
            self.pos = offset if whence == 0 else (self.pos + offset if whence == 1 else size + offset)
            return self.pos

        def tell(self) -> int:
            return self.pos

        def read(self, n: int = -1) -> bytes:
            if n < 0:
                n = size - self.pos
            if self.pos >= fstart:
                s = self.pos - fstart
                data = footer[s:s + n]
            elif slice_start <= self.pos < slice_start + len(slice_bytes):
                s = self.pos - slice_start
                data = slice_bytes[s:s + n]
            else:
                raise RuntimeError(f"read out of cached range: {self.pos}..{self.pos + n}")
            self.pos += len(data)
            return data

    pf = pq.ParquetFile(_SliceReader())
    tbl = pf.read_row_groups(rgs)
    cols = {k: tbl[k].to_pylist() for k in ("source", "id", "height", "var", "bbox", "geometry")}

    osm_heights: dict[str, float] = {}
    all_heights: list[dict[str, Any]] = []
    extra_buildings: list[dict[str, Any]] = []
    dropped_tiny = 0
    dropped_huge = 0
    dropped_bad_geom = 0

    for i in range(tbl.num_rows):
        bb = cols["bbox"][i]
        if not bb:
            continue
        clon = (bb["xmin"] + bb["xmax"]) * 0.5
        clat = (bb["ymin"] + bb["ymax"]) * 0.5
        if not (BBOX["west"] <= clon <= BBOX["east"] and BBOX["south"] <= clat <= BBOX["north"]):
            continue
        h = cols["height"][i]
        if h is None or h < 2.0 or h > 340.0:
            continue
        h_val = round(float(h), 1)
        var_raw = cols["var"][i]
        var_val = round(float(var_raw), 1) if var_raw is not None else None
        src = str(cols["source"][i] or "")
        gid = str(cols["id"][i] or "")

        if src == "osm" and gid.isdigit():
            osm_heights[gid] = h_val
        ring = parse_wkb_outer_ring(cols["geometry"][i])
        if len(ring) < 4:
            dropped_bad_geom += 1
            continue
        area = approx_area_m2(ring)
        if area < 20.0:
            dropped_tiny += 1
            continue
        if area > 40000.0:
            dropped_huge += 1
            continue
        all_heights.append({
            "src": src,
            "id": gid,
            "cx": r5(clon),
            "cy": r5(clat),
            "h": h_val,
            "v": var_val,
        })
        if src != "osm" and area >= 40.0:
            entry: dict[str, Any] = {
                "id": f"gba_{gid}" if gid else f"gba_{i}",
                "src": src,
                "ring": ring,
                "height": h_val,
            }
            if var_val is not None:
                entry["var"] = var_val
            extra_buildings.append(entry)

    return {
        "source": "globalbuildingatlas-lod1",
        "url": PARQUET_URL,
        "license": "CC BY-NC 4.0 (heights/LoD1/ours2 footprints); ODbL-1.0 (OSM polygons)",
        "attribution": "GlobalBuildingAtlas LoD1 © Technical University of Munich (zhu-xlab), CC BY-NC 4.0; OSM polygons © OpenStreetMap contributors, ODbL",
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "bbox": BBOX,
        "row_groups": rgs,
        "stats": {
            "osm_id_heights": len(osm_heights),
            "spatial_height_points": len(all_heights),
            "extra_buildings": len(extra_buildings),
            "dropped_tiny": dropped_tiny,
            "dropped_huge": dropped_huge,
            "dropped_bad_geom": dropped_bad_geom,
        },
        "osm_heights": osm_heights,
        "height_points": all_heights,
        "extra_buildings": extra_buildings,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--footer", default="", help="Cached parquet footer path")
    parser.add_argument("--slice", dest="slice_path", default="", help="Cached row-group byte slice path")
    parser.add_argument("--slice-start", type=int, default=99_909_980)
    args = parser.parse_args()

    cache_dir = Path("/tmp")
    if args.footer and Path(args.footer).exists():
        footer = Path(args.footer).read_bytes()
        flen, magic = struct.unpack("<I4s", footer[-8:])
        if magic != b"PAR1":
            raise RuntimeError(f"bad footer magic: {magic!r}")
        fstart = PARQUET_SIZE - 8 - flen
    else:
        print("fetching parquet footer...", flush=True)
        fstart, footer = _fetch_footer(PARQUET_URL, PARQUET_SIZE, cache_dir)

    rgs, lo, hi = _find_row_groups(PARQUET_SIZE, fstart, footer)
    print(f"matched row groups: {rgs} byte range: {lo}..{hi} ({(hi - lo) / 1e6:.2f} MB)", flush=True)

    if args.slice_path and Path(args.slice_path).exists():
        slice_bytes = Path(args.slice_path).read_bytes()
        slice_start = args.slice_start
    else:
        print("downloading row-group slice...", flush=True)
        slice_bytes = _download_slice(PARQUET_URL, lo, hi)
        slice_start = lo

    doc = extract_records(PARQUET_SIZE, fstart, footer, slice_start, slice_bytes, rgs)
    out_path = DATA_DIR / "gba_buildings.json"
    out_path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {out_path.name}: {out_path.stat().st_size} bytes, stats={doc['stats']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
