#!/usr/bin/env python3
"""Shrink CC0 VRoid VRM 0.x sample avatars without degrading rendered visual sharpness.

- Shrinks the unused embedded VRoid Thumbnail icon (2048px PNG -> 256px JPEG ~12 KB).
- Preserves crisp 2048px resolution on hero body/tops/cloth textures and 1024px on face/hair/eyes/normals.
- Uses lossless PNG for normal maps, face, eyes, alpha hair, and hero color maps (zero JPEG ringing).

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
        return rgba.getchannel("A").getextrema()[0] < 250
    return False


def encode_thumbnail(blob: bytes) -> tuple[bytes, str]:
    im = Image.open(io.BytesIO(blob))
    im.thumbnail((256, 256), Image.LANCZOS)
    buf = io.BytesIO()
    im.convert("RGB").save(buf, format="JPEG", quality=78, optimize=True)
    return buf.getvalue(), "image/jpeg"


def encode_webp_or_png(blob: bytes, max_dim: int, lossy_q: int | None = None) -> tuple[bytes, str]:
    im = Image.open(io.BytesIO(blob))
    if max(im.size) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.LANCZOS)
    buf = io.BytesIO()
    alpha = has_real_alpha(im)
    if lossy_q is not None and not alpha:
        im.convert("RGB").save(buf, format="JPEG", quality=lossy_q, optimize=True, subsampling=0)
        return buf.getvalue(), "image/jpeg"
    out = im.convert("RGBA") if alpha else im.convert("RGB")
    out.save(buf, format="PNG", optimize=True, compress_level=9)
    return buf.getvalue(), "image/png"


def optimize_vrm(src: Path, dst: Path) -> None:
    raw = src.read_bytes()
    magic, version, _ = struct.unpack_from("<III", raw, 0)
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

    new_bin = bytearray()
    for idx, bv in enumerate(gltf["bufferViews"]):
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        chunk = old_bin[off : off + length]
        if idx in img_bv_set:
            im_meta = bv_to_img[idx]
            name = (im_meta.get("name") or "").lower()
            if "thumbnail" in name:
                chunk, mime = encode_thumbnail(chunk)
            elif "nml" in name or "normal" in name:
                # Normal maps MUST stay lossless PNG so shading curves never show blocky artifacts.
                chunk, mime = encode_webp_or_png(chunk, max_dim=1024, lossy_q=None)
            elif any(k in name for k in ("face", "eye", "hair")):
                # Keep face/eyes/hair completely crisp and lossless.
                chunk, mime = encode_webp_or_png(chunk, max_dim=1024, lossy_q=None)
            elif any(k in name for k in ("tops", "body", "bottom", "cloth", "shoe")):
                # Keep crisp 2048px resolution with lossless PNG for zero artifacting on uniforms & limbs.
                chunk, mime = encode_webp_or_png(chunk, max_dim=2048, lossy_q=None)
            else:
                chunk, mime = encode_webp_or_png(chunk, max_dim=512, lossy_q=92)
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
