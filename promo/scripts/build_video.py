#!/usr/bin/env python3
"""Assemble the Nanchang V1 promo from captured clips, cards, overlays and music."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILD = Path(os.environ.get("PROMO_BUILD", "/tmp/nc-promo-build"))
RAW = BUILD / "raw"
OVERLAYS = BUILD / "overlays"
CLIPS = BUILD / "clips"
OUT_DIR = ROOT / "promo" / "output"
AUDIO = BUILD / "audio" / "score.wav"
FPS = 25
W, H = 1920, 1080
XFADE_DEFAULT = 0.45

GRADE = "eq=contrast=1.10:brightness=-0.035:saturation=1.22,colorbalance=rs=-0.02:bs=0.045:rm=0.02:bm=-0.025:rh=0.055:bh=-0.03,vignette=PI/5.2"
GRADE_SOFT = "eq=contrast=1.06:brightness=-0.012:saturation=1.14,colorbalance=rs=-0.01:bs=0.025:rm=0.01:bm=-0.015:rh=0.03:bh=-0.02,vignette=PI/6"
GRADE_NIGHT = "eq=contrast=1.16:brightness=-0.085:saturation=1.3,colorbalance=rs=-0.06:bs=0.1:rm=0.04:bm=-0.03:rh=0.085:bh=-0.04,vignette=PI/4.6"


def run(cmd: list[str]) -> None:
    print("+", " ".join(str(c) for c in cmd[:8]), "...", flush=True)
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr[-4000:])
        raise SystemExit(f"ffmpeg failed ({proc.returncode})")


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], text=True
    )
    return float(out.strip())


def zoom(cx: float, cy: float, z: float) -> str:
    return f"crop=trunc(iw/{z}):trunc(ih/{z}):trunc((iw-iw/{z})*{cx}):trunc((ih-ih/{z})*{cy}),scale={W}:{H}:flags=lanczos"


# key, kind, duration, start (for html), grade, zoom, overlay
SCENES = [
    {"key": "intro", "kind": "html", "dur": 4.4, "start": 0.15},
    {"key": "splash", "kind": "action", "dur": 3.0},
    {"key": "spawn", "kind": "action", "dur": 3.9, "grade": GRADE, "overlay": "ov_spawn"},
    {"key": "ferris", "kind": "action", "dur": 3.8, "grade": GRADE, "zoom": (0.5, 0.44, 1.13), "overlay": "ov_ferris"},
    {"key": "wanshougong", "kind": "action", "dur": 3.4, "grade": GRADE, "zoom": (0.5, 0.45, 1.08), "overlay": "ov_wsg_label"},
    {"key": "greenland", "kind": "action", "dur": 2.8, "grade": GRADE, "overlay": "ov_greenland_label"},
    {"key": "bridge", "kind": "action", "dur": 3.05, "grade": GRADE, "overlay": "ov_bridge"},
    {"key": "cruise", "kind": "action", "dur": 2.95, "grade": GRADE_SOFT, "overlay": "ov_cruise"},
    {"key": "stall", "kind": "action", "dur": 3.2, "grade": GRADE_SOFT, "zoom": (0.5, 0.5, 1.03), "overlay": "ov_stall"},
    {"key": "fireworks", "kind": "action", "dur": 4.0, "grade": GRADE_NIGHT, "zoom": (0.5, 0.36, 1.24), "overlay": "ov_fireworks"},
    {"key": "reel", "kind": "html", "dur": 7.3, "start": 0.25},
    {"key": "outro", "kind": "html", "dur": 5.8, "start": 0.1},
]


def build_clip(idx: int, sc: dict) -> Path:
    key = sc["key"]
    raw = RAW / f"{key}.webm"
    if not raw.exists():
        raise SystemExit(f"missing raw clip: {raw}")
    dur = float(sc["dur"])
    if sc["kind"] == "html":
        start = float(sc["start"])
    else:
        meta = json.loads((RAW / f"{key}.json").read_text())
        action_s = float(meta["action_s"])
        total = probe_duration(raw)
        start = max(0.0, total - action_s - 0.12)
        if start + dur > total:
            dur = max(0.5, total - start)
    out = CLIPS / f"{idx:02d}_{key}.mp4"
    clip_len = dur
    overlay = sc.get("overlay")
    vf_parts = [f"fps={FPS}", f"scale={W}:{H}:flags=lanczos", "setsar=1"]
    if sc.get("zoom"):
        cx, cy, z = sc["zoom"]
        vf_parts = [f"fps={FPS}", zoom(cx, cy, z), "setsar=1"]
    if sc.get("grade"):
        vf_parts.append(sc["grade"])
    base_chain = ",".join(vf_parts)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{clip_len:.3f}", "-i", str(raw)]
    if overlay:
        cmd += ["-loop", "1", "-t", f"{clip_len:.3f}", "-i", str(OVERLAYS / f"{overlay}.png")]
        fade_out_st = max(0.0, clip_len - 0.38)
        fc = (
            f"[0:v]{base_chain}[base];"
            f"[1:v]format=rgba,fps={FPS},fade=t=in:st=0:d=0.38:alpha=1,fade=t=out:st={fade_out_st:.2f}:d=0.38:alpha=1[cap];"
            f"[base][cap]overlay=0:0:shortest=1,format=yuv420p[v]"
        )
        cmd += ["-filter_complex", fc, "-map", "[v]"]
    else:
        cmd += ["-vf", base_chain + ",format=yuv420p"]
    cmd += ["-an", "-r", str(FPS), "-t", f"{clip_len:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", str(out)]
    run(cmd)
    sc["_clip"] = str(out)
    sc["_dur"] = clip_len
    print(f"clip {idx:02d} {key}: start={start:.2f}s dur={clip_len:.2f}s -> {out.name}", flush=True)
    return out


def main() -> int:
    CLIPS.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not AUDIO.exists():
        raise SystemExit("missing music; run promo/scripts/make_music.py first")

    only = {a for a in sys.argv[1:] if not a.startswith("--")}
    for i, sc in enumerate(SCENES):
        out = CLIPS / f"{i:02d}_{sc['key']}.mp4"
        if sc["key"] in only:
            build_clip(i, sc)
            continue
        if out.exists() and "--force" not in sys.argv:
            sc["_clip"] = str(out)
            sc["_dur"] = probe_duration(out)
        else:
            build_clip(i, sc)
    if only:
        return 0

    inputs: list[str] = []
    for sc in SCENES:
        inputs += ["-i", sc["_clip"]]
    # chain xfade transitions
    xfade_dur = XFADE_DEFAULT
    filt = []
    prev_label = "[0:v]"
    timeline = 0.0
    starts = []
    for i, sc in enumerate(SCENES):
        d = float(sc["_dur"])
        if i == 0:
            timeline = d
            starts.append(0.0)
            continue
        offset = timeline - xfade_dur
        label = f"[vx{i}]"
        filt.append(f"{prev_label}[{i}:v]xfade=transition=fade:duration={xfade_dur}:offset={offset:.3f}{label}")
        prev_label = label
        starts.append(offset)
        timeline = offset + d
    final_duration = timeline
    audio_idx = len(SCENES)
    inputs += ["-i", str(AUDIO)]
    fade_out = max(0.0, final_duration - 2.4)
    filt.append(
        f"[{audio_idx}:a]atrim=0:{final_duration:.3f},afade=t=in:st=0:d=0.8,afade=t=out:st={fade_out:.3f}:d=2.4,volume=0.92[aout]"
    )
    fc_path = BUILD / "final_filter.txt"
    fc_path.write_text(";\n".join(filt), encoding="utf-8")
    out_path = OUT_DIR / "nanchang-v1-promo.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error"] + inputs + [
        "-filter_complex_script", str(fc_path),
        "-map", prev_label, "-map", "[aout]",
        "-t", f"{final_duration:.3f}", "-r", str(FPS),
        "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
        "-movflags", "+faststart", str(out_path),
    ]
    run(cmd)
    print(f"final -> {out_path} ({final_duration:.2f}s)", flush=True)

    # Poster: frame from intro at ~2.9s into the final cut
    poster = OUT_DIR / "nanchang-v1-poster.jpg"
    run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "2.9", "-i", str(out_path), "-frames:v", "1", "-q:v", "2", str(poster)])
    # Storyboard timings for docs
    info = {
        "duration": round(final_duration, 2),
        "scenes": [
            {"key": sc["key"], "start": round(starts[i], 2), "duration": round(float(sc["_dur"]), 2)}
            for i, sc in enumerate(SCENES)
        ],
    }
    (BUILD / "timeline.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
