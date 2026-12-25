#!/usr/bin/env python3
"""Generate voice clips for content.json `voices` using the macOS speech engine.

These are the shipped Mandarin TTS voice clips so the Web Audio playback path
works end to end. Nanchang dialect recordings are not planned; regenerate the
same ids in web/public/voices/ if the Mandarin copy changes.

Requires macOS (`say` and `afconvert`). Run: python3 pipeline/make_voice_audio.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "content" / "content.json"
OUT_DIR = ROOT / "web" / "public" / "voices"

# Only locally installed voices synthesize audio; the downloadable novelty
# voices return an empty 0.01 s clip, so every category uses 婷婷 (zh_CN).
VOICE_BY_CATEGORY = {"metro": "Tingting", "breakfast": "Tingting", "daily": "Tingting", "event": "Tingting", "cruise": "Tingting"}


def main() -> int:
    if sys.platform != "darwin":
        print("make_voice_audio.py needs macOS (`say` + `afconvert`)", file=sys.stderr)
        return 1
    content = json.loads(CONTENT.read_text(encoding="utf-8"))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    with tempfile.TemporaryDirectory() as tmp:
        for v in content["voices"]:
            vid = v["id"]
            text = v["subtitle"]
            voice = VOICE_BY_CATEGORY.get(v.get("category", ""), "Tingting")
            aiff = Path(tmp) / f"{vid}.aiff"
            m4a = OUT_DIR / f"{vid}.m4a"
            subprocess.run(["say", "-v", voice, "-r", "170", "-o", str(aiff), text], check=True)
            subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "48000", str(aiff), str(m4a)], check=True)
            v["audio_url"] = f"/voices/{vid}.m4a"
            v["audio_source"] = "tts-placeholder"
            v["audio_voice"] = voice
            total_bytes += m4a.stat().st_size
    content["voice_audio_note"] = "当前音频为普通话合成语音（macOS say 生成）。"
    CONTENT.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"generated {len(content['voices'])} clips, {total_bytes/1024:.0f} KB -> {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
