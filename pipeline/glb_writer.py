"""Minimal glTF 2.0 binary (GLB) writer for 网上南昌 building tiles.

Each tile becomes one mesh with two primitives:
  walls  - facade material (embedded 64x64 PNG window cell, tiled by UV) tinted by COLOR_0
  roofs  - flat roof material tinted by COLOR_0 (warm grey from the building tint)

No third-party dependencies. Palette mirrors BUILDING_TINTS in
web/src/game/scenery.ts; keep both lists in sync.
"""
from __future__ import annotations

import json
import math
import struct
import zlib

PALETTE = [
    0xF3EAD9, 0xE9DCC6, 0xDCCBB3, 0xD3DADD, 0xE8D6C8, 0xD6C4AE,
    0xF5ECDC, 0xCDD7D1, 0xE4CBBB, 0xDFCAA9, 0xE6DCCB, 0xCFC6B5,
]
CELL_M = 3.2  # metres per facade texture cell (one floor / one window bay)


def _srgb_to_linear(v: int) -> float:
    c = v / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _tint(hex_color: int) -> tuple[float, float, float]:
    return (
        _srgb_to_linear((hex_color >> 16) & 255),
        _srgb_to_linear((hex_color >> 8) & 255),
        _srgb_to_linear(hex_color & 255),
    )


def _hash2(x: float, z: float) -> float:
    """Mirror of hash2() in web/src/game/worldMath.ts (32-bit JS semantics)."""
    h = ((round(x * 10) * 374761393) + (round(z * 10) * 668265263)) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = (h ^ (h >> 16)) & 0xFFFFFFFF
    return (h % 10000) / 10000.0


def facade_png(size: int = 64) -> bytes:
    """One facade cell: warm plaster wall with a framed blue-grey window."""
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    rows = []
    for y in range(size):
        row = bytearray([0])  # filter type 0
        for x in range(size):
            r, g, b = 247, 241, 230
            # floor slab shadow along the bottom edge of the cell
            if y >= size - 4:
                r, g, b = 213, 203, 186
            elif y >= size - 6:
                r, g, b = 236, 229, 216
            # window frame + glass
            wx0, wx1, wy0, wy1 = 15, size - 15, 14, size - 15
            if wx0 - 2 <= x <= wx1 + 2 and wy0 - 2 <= y <= wy1 + 2:
                if wx0 <= x <= wx1 and wy0 <= y <= wy1:
                    r, g, b = 126, 149, 172
                    if y < wy0 + 10 or x < wx0 + 9:
                        r, g, b = 168, 190, 210
                    if x == (wx0 + wx1) // 2 or y == (wy0 + wy1) // 2:
                        r, g, b = 226, 232, 238
                else:
                    r, g, b = 74, 80, 88
            row += bytes((r, g, b, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


class _Bin:
    def __init__(self) -> None:
        self.data = bytearray()
        self.views: list[dict] = []

    def add(self, raw: bytes, target: int | None = None) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        offset = len(self.data)
        self.data += raw
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target is not None:
            view["target"] = target
        self.views.append(view)
        return len(self.views) - 1


def build_tile_glb(tile_id: str, buildings: list[dict], png: bytes | None = None) -> bytes | None:
    if not buildings:
        return None
    png = png or facade_png()

    w_pos: list[float] = []
    w_nor: list[float] = []
    w_uv: list[float] = []
    w_col: list[float] = []
    w_idx: list[int] = []
    r_pos: list[float] = []
    r_nor: list[float] = []
    r_col: list[float] = []
    r_idx: list[int] = []

    for b in buildings:
        hw, hd, h = b["w"] / 2.0, b["d"] / 2.0, b["h"]
        cx, cz = b["x"], b["z"]
        yaw = b.get("yaw", 0.0)
        cos, sin = math.cos(yaw), math.sin(yaw)
        tint = _tint(PALETTE[int(_hash2(b["x"], b["z"]) * len(PALETTE)) % len(PALETTE)])

        def world(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
            return (cx + lx * cos + lz * sin, ly, cz - lx * sin + lz * cos)

        def normal(lx: float, lz: float) -> tuple[float, float, float]:
            return (lx * cos + lz * sin, 0.0, -lx * sin + lz * cos)

        faces = [
            ((0.0, 0.0, 1.0), [(-hw, 0.0, hd), (hw, 0.0, hd), (hw, h, hd), (-hw, h, hd)], b["w"]),
            ((0.0, 0.0, -1.0), [(hw, 0.0, -hd), (-hw, 0.0, -hd), (-hw, h, -hd), (hw, h, -hd)], b["w"]),
            ((1.0, 0.0, 0.0), [(hw, 0.0, hd), (hw, 0.0, -hd), (hw, h, -hd), (hw, h, hd)], b["d"]),
            ((-1.0, 0.0, 0.0), [(-hw, 0.0, -hd), (-hw, 0.0, hd), (-hw, h, hd), (-hw, h, -hd)], b["d"]),
        ]
        for n_local, pts, length in faces:
            n = normal(n_local[0], n_local[2])
            base = len(w_pos) // 3
            u_max = max(1.0, length / CELL_M)
            v_max = max(1.0, h / CELL_M)
            uvs = [(0.0, 0.0), (u_max, 0.0), (u_max, v_max), (0.0, v_max)]
            for (lx, ly, lz), uv in zip(pts, uvs):
                wx, wy, wz = world(lx, ly, lz)
                w_pos.extend((wx, wy, wz))
                w_nor.extend(n)
                w_uv.extend(uv)
                w_col.extend((tint[0], tint[1], tint[2], 1.0))
            w_idx.extend((base, base + 1, base + 2, base, base + 2, base + 3))

        # roof quad
        roof_tint = (tint[0] * 0.68, tint[1] * 0.66, tint[2] * 0.62)
        base = len(r_pos) // 3
        for lx, lz in ((-hw, -hd), (-hw, hd), (hw, hd), (hw, -hd)):
            wx, wy, wz = world(lx, h, lz)
            r_pos.extend((wx, wy, wz))
            r_nor.extend((0.0, 1.0, 0.0))
            r_col.extend((roof_tint[0], roof_tint[1], roof_tint[2], 1.0))
        r_idx.extend((base, base + 1, base + 2, base, base + 2, base + 3))

    blob = _Bin()
    accessors: list[dict] = []

    def add_vec(values: list[float], comps: int, typ: str, minmax: bool = False) -> int:
        raw = struct.pack(f"<{len(values)}f", *values)
        view = blob.add(raw, 34962)
        acc: dict = {"bufferView": view, "componentType": 5126, "count": len(values) // comps, "type": typ}
        if minmax:
            xs = values[0::comps]
            ys = values[1::comps]
            zs = values[2::comps]
            acc["min"] = [min(xs), min(ys), min(zs)]
            acc["max"] = [max(xs), max(ys), max(zs)]
        accessors.append(acc)
        return len(accessors) - 1

    def add_idx(values: list[int]) -> int:
        if max(values) < 65535:
            raw = struct.pack(f"<{len(values)}H", *values)
            comp = 5123
        else:
            raw = struct.pack(f"<{len(values)}I", *values)
            comp = 5125
        view = blob.add(raw, 34963)
        accessors.append({"bufferView": view, "componentType": comp, "count": len(values), "type": "SCALAR"})
        return len(accessors) - 1

    w_pos_acc = add_vec(w_pos, 3, "VEC3", True)
    w_nor_acc = add_vec(w_nor, 3, "VEC3")
    w_uv_acc = add_vec(w_uv, 2, "VEC2")
    w_col_acc = add_vec(w_col, 4, "VEC4")
    w_idx_acc = add_idx(w_idx)
    r_pos_acc = add_vec(r_pos, 3, "VEC3", True)
    r_nor_acc = add_vec(r_nor, 3, "VEC3")
    r_col_acc = add_vec(r_col, 4, "VEC4")
    r_idx_acc = add_idx(r_idx)
    png_view = blob.add(png)

    doc = {
        "asset": {"version": "2.0", "generator": "online-nanchang pipeline"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": tile_id}],
        "meshes": [{
            "name": tile_id,
            "primitives": [
                {"attributes": {"POSITION": w_pos_acc, "NORMAL": w_nor_acc, "TEXCOORD_0": w_uv_acc, "COLOR_0": w_col_acc},
                 "indices": w_idx_acc, "material": 0},
                {"attributes": {"POSITION": r_pos_acc, "NORMAL": r_nor_acc, "COLOR_0": r_col_acc},
                 "indices": r_idx_acc, "material": 1},
            ],
        }],
        "materials": [
            {"name": "facade", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 1.0}},
            {"name": "roof", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "metallicFactor": 0.0, "roughnessFactor": 1.0}},
        ],
        "textures": [{"sampler": 0, "source": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": png_view, "mimeType": "image/png"}],
        "accessors": accessors,
        "bufferViews": blob.views,
        "buffers": [{"byteLength": len(blob.data)}],
    }

    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    bin_bytes = bytes(blob.data)
    while len(bin_bytes) % 4:
        bin_bytes += b"\x00"
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = bytearray()
    out += struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return bytes(out)
