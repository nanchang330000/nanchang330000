#!/usr/bin/env python3
"""Shrink CC0 VRoid VRM 0.x sample avatars for web delivery while keeping every VRM extension intact.

Resizes embedded textures (default max 1024px for base color, 512px for shade/normal/other maps)
and re-encodes opaque textures as JPEG (q=88) and alpha textures as optimized PNG, updating
bufferViews and image mimeTypes without altering meshes, rigs, blend shapes, or SpringBones.

Usage:
  python3 scripts/optimize_vrm.py <src_dir> <dst_dir>
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

MAPPING = {
    "Sakurada_Fumiriya.vrm": "boy.vrm",
    "Sendagaya_Shino.vrm": "girl.vrm",
    "Sendagaya_Shibu.vrm": "neutral.vrm",
}


def has_real_alpha(im: Image.Image) -> bool:
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        rgba = im.convert("RGBA")
        extrema = rgba.getchannel("A").getextrema()
        return extrema[0] < 250
    return False


def optimize_image(blob: bytes, max_dim: int, jpeg_q: int = 86) -> tuple[bytes, str]:
    im = Image.open(io.BytesIO(blob))
    if max(im.size) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.LANCZOS)
    buf = io.BytesIO()
    if has_real_alpha(im):
        rgba = im.convert("RGBA")
        # Quantize large alpha sprites mildly only if safe; keep full RGBA for crisp lashes/eyes.
        rgba.save(buf, format="PNG", optimize=True, compress_level=9)
        return buf.getvalue(), "image/png"
    rgb = im.convert("RGB")
    rgb.save(buf, format="JPEG", quality=jpeg_q, optimize=True, progressive=True)
    return buf.getvalue(), "image/jpeg"


def optimize_vrm(src: Path, dst: Path) -> None:
    raw = src.read_bytes()
    magic, version, total_len = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67 and version == 2, f"not a GLB/VRM2 binary: {src}"
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    assert json_type == 0x4E4F534A
    gltf = json.loads(raw[20 : 20 + json_len])
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", raw, bin_off)
    assert bin_type == 0x004E4942
    old_bin = raw[bin_off + 8 : bin_off + 8 + bin_len]

    images = gltf.get("images", [])
    img_bv_set = {im["bufferView"] for im in images if "bufferView" in im}
    bv_to_img = {im["bufferView"]: im for im in images if "bufferView" in im}

    # Build a new packed BIN preserving 4-byte alignment for every bufferView.
    new_bin = bytearray()
    for idx, bv in enumerate(gltf["bufferViews"]):
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        chunk = old_bin[off : off + length]
        if idx in img_bv_set:
            im_meta = bv_to_img[idx]
            name = (im_meta.get("name") or "").lower()
            is_hero_tex = any(k in name for k in ("face", "eye", "hair", "tops", "bottom", "cloth"))
            max_dim = 1024 if is_hero_tex else 512
            if "normal" in name or "mask" in name or "shade" in name:
                max_dim = 512
            chunk, mime = optimize_image(chunk, max_dim=max_dim, jpeg_q=84 if is_hero_tex else 78)
            im_meta["mimeType"] = mime
        pad = (4 - (len(new_bin) % 4)) % 4
        if pad:
            new_bin.extend(b"\x00" * pad)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(chunk)
        new_bin.extend(chunk)

    pad = (4 - (len(new_bin) % 4)) % 4
    if pad:
        new_bin.extend(b"\x00" * pad)
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    # Confirm VRM metadata & extensions survived intact
    assert "VRM" in gltf.get("extensions", {}), f"VRM extension missing in {src}"
    json_bytes = json.dumps(gltf, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    jpad = (4 - (len(json_bytes) % 4)) % 4
    if jpad:
        json_bytes += b" " * jpad

    out_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with dst.open("wb") as f:
        f.write(struct.pack("<III", magic, version, out_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942))
        f.write(new_bin)
    print(f"{src.name} -> {dst.name}: {len(raw)/1024/1024:.2f} MB -> {out_len/1024/1024:.2f} MB")


def main() -> int:
    src_dir = Path(sys.argv[1])
    dst_dir = Path(sys.argv[2])
    for src_name, dst_name in MAPPING.items():
        optimize_vrm(src_dir / src_name, dst_dir / dst_name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
