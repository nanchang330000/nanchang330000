#!/usr/bin/env python3
"""Synthesize an original pentatonic pluck + pad score for the Nanchang V1 promo.

Usage: python3 promo/scripts/make_music.py [out.wav]
Pure numpy, no samples or third-party audio assets. Default length 58s.
"""
from __future__ import annotations

import os
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
BPM = 84.0
BEAT = 60.0 / BPM
BAR = BEAT * 4
BUILD = Path(os.environ.get("PROMO_BUILD", "/tmp/nc-promo-build"))
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else BUILD / "audio" / "score.wav"


def midi(n: float) -> float:
    return 440.0 * 2 ** ((n - 69) / 12.0)


rng = np.random.default_rng(20261222)


def add(buf: np.ndarray, sig: np.ndarray, start: float, gain: float = 1.0, pan: float = 0.0) -> None:
    i0 = int(start * SR)
    if i0 >= buf.shape[0]:
        return
    n = min(len(sig), buf.shape[0] - i0)
    if n <= 0:
        return
    left = gain * np.sqrt((1 - pan) / 2)
    right = gain * np.sqrt((1 + pan) / 2)
    buf[i0:i0 + n, 0] += sig[:n] * left * 1.414
    buf[i0:i0 + n, 1] += sig[:n] * right * 1.414


def karplus(freq: float, dur: float, damping: float = 0.996, bright: float = 0.5, amp: float = 1.0) -> np.ndarray:
    n = int(dur * SR)
    delay = max(2, int(SR / freq))
    buf = rng.uniform(-1, 1, delay)
    # soften excitation
    buf = np.convolve(buf, np.ones(3) / 3, mode="same") * bright + buf * (1 - bright)
    out = np.zeros(n)
    idx = 0
    prev = 0.0
    for i in range(n):
        cur = buf[idx]
        out[i] = cur
        nxt = (cur * 0.5 + prev * 0.5) * damping
        prev = cur
        buf[idx] = nxt
        idx += 1
        if idx >= delay:
            idx = 0
    env = np.ones(n)
    a = min(n, int(0.004 * SR))
    env[:a] = np.linspace(0, 1, a)
    r = min(n, int(dur * SR))
    tail = min(n, int(0.25 * SR))
    env[-tail:] *= np.linspace(1, 0, tail)
    out *= env
    peak = np.max(np.abs(out)) or 1.0
    return out / peak * amp


def soft_pad(freqs: list[float], dur: float, amp: float = 0.14) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, f in enumerate(freqs):
        detune = 1 + (k - 1) * 0.0012
        sig = np.sin(2 * np.pi * f * detune * t) * 0.55
        sig += np.sin(2 * np.pi * f * 2 * detune * t + 0.6) * 0.16
        sig += np.sin(2 * np.pi * f * 0.5 * t) * 0.2
        lfo = 0.82 + 0.18 * np.sin(2 * np.pi * (0.09 + k * 0.017) * t + k)
        out += sig * lfo * (0.9 - k * 0.08)
    a = int(0.9 * SR)
    r = int(1.4 * SR)
    env = np.ones(n)
    env[:min(a, n)] = np.linspace(0, 1, min(a, n)) ** 1.5
    env[-min(r, n):] *= np.linspace(1, 0, min(r, n)) ** 1.5
    out *= env / max(1, len(freqs))
    return out * amp / 0.55


def bass(freq: float, dur: float, amp: float = 0.22) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.sin(2 * np.pi * freq * t) * 0.85 + np.sin(2 * np.pi * freq * 2 * t) * 0.12
    env = np.ones(n)
    a = min(n, int(0.02 * SR))
    d = min(n, int(0.5 * SR))
    env[:a] = np.linspace(0, 1, a)
    env[-d:] *= np.linspace(1, 0, d) ** 1.4
    return sig * env * amp


def shaker(dur: float = 0.07, amp: float = 0.05) -> np.ndarray:
    n = int(dur * SR)
    noise = rng.uniform(-1, 1, n)
    # crude high-pass
    noise = np.diff(noise, prepend=0)
    env = np.exp(-np.linspace(0, 7, n))
    return noise * env * amp


def soft_kick(amp: float = 0.3) -> np.ndarray:
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    f = 68 * np.exp(-t * 10) + 42
    phase = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(phase) * np.exp(-t * 12)
    return sig * amp


def woodblock(freq: float = 520.0, amp: float = 0.06) -> np.ndarray:
    n = int(0.14 * SR)
    t = np.arange(n) / SR
    sig = np.sin(2 * np.pi * freq * t) * np.exp(-t * 36) + 0.4 * np.sin(2 * np.pi * freq * 2.4 * t) * np.exp(-t * 55)
    return sig * amp


def reverb(sig: np.ndarray, mix: float = 0.22, decay: float = 2.1) -> np.ndarray:
    n_ir = int(decay * SR)
    t = np.arange(n_ir) / SR
    ir = rng.uniform(-1, 1, n_ir) * np.exp(-t * 4.2)
    ir[: int(0.012 * SR)] *= 0.2
    ir /= np.sqrt(np.sum(ir ** 2)) or 1.0
    out = np.zeros_like(sig)
    for ch in range(2):
        x = sig[:, ch]
        nfft = 1 << int(np.ceil(np.log2(len(x) + n_ir - 1)))
        y = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(ir, nfft), nfft)[: len(x)]
        out[:, ch] = x * (1 - mix) + y * mix
    return out


# ---- score definition ----
# D major pentatonic: D E F# A B (midi around 62..86)
CHORDS = [
    [50, 57, 62, 64, 69],   # Dadd9
    [47, 54, 57, 62, 66],   # Bm7-ish
    [43, 50, 59, 62, 64],   # Gmaj6
    [45, 52, 57, 59, 64],   # Asus2
]
ROOTS = [38, 35, 31, 33]  # D2, B1, G1, A1 (octave shifted)

MEL_A = [(0, 74, 1.0), (1, 78, 0.5), (1.5, 76, 0.5), (2, 74, 1.0), (3, 71, 0.5), (3.5, 69, 0.5)]
MEL_B = [(0, 71, 0.5), (0.5, 74, 0.5), (1, 76, 1.0), (2, 78, 0.5), (2.5, 76, 0.5), (3, 74, 1.0)]
MEL_C = [(0, 81, 1.0), (1, 78, 0.5), (1.5, 76, 0.5), (2, 74, 1.5), (3.5, 71, 0.5)]
MEL_D = [(0, 69, 0.5), (0.5, 71, 0.5), (1, 74, 1.0), (2, 76, 0.5), (2.5, 78, 0.5), (3, 74, 1.5)]
ARP = [62, 69, 74, 76, 78, 76, 74, 69]

TOTAL_BARS = 20
TOTAL_S = TOTAL_BARS * BAR
buf = np.zeros((int((TOTAL_S + 3.5) * SR), 2), dtype=np.float64)


def place_melody(bar: int, motif, gain: float, octave: int = 0, pan: float = -0.12, brightness: float = 0.55) -> None:
    for beat, note, dur in motif:
        sig = karplus(midi(note + octave), dur * BEAT + 0.5, damping=0.9955, bright=brightness, amp=gain)
        add(buf, sig, bar * BAR + beat * BEAT, 1.0, pan)


for bar in range(TOTAL_BARS):
    chord = CHORDS[bar % 4]
    section = "intro" if bar < 2 else "outro" if bar >= 16 else "lift" if bar >= 10 else "main"

    # pads every bar (long, overlapping)
    pad_gain = 0.16 if section in ("intro", "outro") else 0.21 if section == "main" else 0.25
    pad = soft_pad([midi(n) for n in chord], BAR + 1.0, amp=pad_gain)
    add(buf, pad, bar * BAR, 1.0, pan=0.0)

    if section in ("main", "lift"):
        root = midi(ROOTS[bar % 4])
        # bass pulse on beats 1 and 3
        for b, g in [(0, 0.9), (2, 0.65)]:
            add(buf, bass(root, BEAT * 1.7, amp=0.22 * g), bar * BAR + b * BEAT, 1.0 if b == 0 else 0.55, 0.0)
        if section == "lift":
            for b in range(4):
                add(buf, soft_kick(0.26 if b % 2 == 0 else 0.16), bar * BAR + b * BEAT, 1.0, 0.0)
            for b in range(8):
                add(buf, shaker(0.06, 0.045 if b % 2 else 0.03), bar * BAR + b * BEAT / 2, 1.0, 0.22 if b % 2 else -0.22)
            # 8th-note arpeggio plucks
            for b, note in enumerate(ARP):
                sig = karplus(midi(note + (12 if bar >= 13 else 0)), 0.55, damping=0.992, bright=0.7, amp=0.16)
                add(buf, sig, bar * BAR + b * BEAT / 2, 1.0, 0.35 if b % 2 else -0.35)
        else:
            for b in range(4):
                if b in (1, 3):
                    add(buf, shaker(0.05, 0.025), bar * BAR + b * BEAT, 1.0, 0.16)

    if section == "intro":
        if bar == 0:
            place_melody(bar, [(0, 74, 2.0), (2, 81, 1.2), (3.2, 78, 0.6)], 0.22, brightness=0.4)
        else:
            place_melody(bar, [(0, 78, 1.0), (1, 76, 0.7), (2, 74, 1.5)], 0.24, brightness=0.45)
    elif section == "main":
        motif = MEL_A if (bar % 4 == 0) else MEL_B if (bar % 4 == 1) else MEL_C if (bar % 4 == 2) else MEL_D
        place_melody(bar, motif, 0.36, pan=-0.1)
        if bar >= 6:
            place_melody(bar, motif, 0.13, octave=12, pan=0.25, brightness=0.7)
    elif section == "lift":
        motif = [MEL_A, MEL_B, MEL_C, MEL_D, MEL_A, MEL_C][bar - 10]
        place_melody(bar, motif, 0.42, pan=-0.1)
        place_melody(bar, MEL_D if bar % 2 == 0 else MEL_B, 0.2, octave=12, pan=0.28, brightness=0.75)
    elif section == "outro":
        if bar in (16, 17):
            place_melody(bar, MEL_A if bar == 16 else MEL_B, 0.3, pan=-0.08)
        elif bar == 18:
            place_melody(bar, [(0, 74, 1.5), (2, 69, 1.0), (3, 74, 1.0)], 0.26)
            add(buf, woodblock(520, 0.05), bar * BAR + 2 * BEAT, 1.0, 0.1)
        else:
            add(buf, karplus(midi(74), 2.6, damping=0.996, bright=0.45, amp=0.3), bar * BAR, 1.0, 0.0)
            add(buf, karplus(midi(81), 2.4, damping=0.996, bright=0.45, amp=0.2), bar * BAR + 0.02, 1.0, 0.18)

# gentle high shelf via simple difference + soft limiter
buf = reverb(buf, mix=0.24, decay=2.2)

# master fade in/out
n_total = buf.shape[0]
fade_in = int(0.6 * SR)
buf[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
fade_out = int(2.4 * SR)
buf[-fade_out:] *= (np.linspace(1, 0, fade_out) ** 1.4)[:, None]

# soft clip and normalize
peak = np.max(np.abs(buf))
buf = buf / (peak or 1.0) * 0.88
buf = np.tanh(buf * 1.15) / np.tanh(1.15)

OUT.parent.mkdir(parents=True, exist_ok=True)
pcm = np.int16(np.clip(buf, -1, 1) * 32767)
with wave.open(str(OUT), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f"music -> {OUT} ({buf.shape[0] / SR:.2f}s, {OUT.stat().st_size / 1024:.0f} KB)")
