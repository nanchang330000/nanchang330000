#!/usr/bin/env python3
"""Synthesize an original 112 BPM Guofeng-electronic score + SFX for the Douyin vertical promo.

Pure numpy synthesis (zero third-party samples, copyright-safe for Douyin).
Timeline (18 bars @ 112 BPM, 1 bar = 2.142857s, total = 38.571s):
  Bars 0-1  ( 0.00 -  4.29s): Hook intro — sub boom, guzheng motif, riser
  Bars 2-3  ( 4.29 -  8.57s): Drop 1 — Aerial Ganjiang River & city scale
  Bars 4-5  ( 8.57 - 12.86s): Tengwangge Day / Dusk / Night flash hits
  Bars 6-9  (12.86 - 21.43s): Landmark montage (4 landmarks x 1 bar, crisp hits on downbeats)
  Bars 10-11(21.43 - 25.71s): Fireworks climax — soaring chord swell + sparkle bursts
  Bars 12-13(25.71 - 30.00s): First-person night ride — driving groove
  Bars 14-15(30.00 - 34.29s): Feature showcase — bright upbeat plucks
  Bars 16-17(34.29 - 38.57s): Outro CTA — resolving warm chord & tail fade
"""
from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
BPM = 112.0
BEAT = 60.0 / BPM
BAR = BEAT * 4.0
TOTAL_BARS = 18
DURATION = TOTAL_BARS * BAR  # 38.5714s

rng = np.random.default_rng(20261225)


def midi(n: float) -> float:
    return 440.0 * (2.0 ** ((n - 69.0) / 12.0))


def add(buf: np.ndarray, sig: np.ndarray, start: float, gain: float = 1.0, pan: float = 0.0) -> None:
    i0 = int(round(start * SR))
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    if i0 >= buf.shape[0] or len(sig) == 0:
        return
    n = min(len(sig), buf.shape[0] - i0)
    left = gain * np.sqrt((1.0 - pan) * 0.5) * 1.414
    right = gain * np.sqrt((1.0 + pan) * 0.5) * 1.414
    buf[i0:i0 + n, 0] += sig[:n] * left
    buf[i0:i0 + n, 1] += sig[:n] * right


def guzheng_pluck(freq: float, dur: float, bright: float = 0.65, damping: float = 0.9965, amp: float = 0.5) -> np.ndarray:
    n = int(dur * SR)
    delay = max(2, int(SR / freq))
    exc = rng.uniform(-1.0, 1.0, delay)
    smooth = np.convolve(exc, np.array([0.25, 0.5, 0.25]), mode="same")
    buf = exc * bright + smooth * (1.0 - bright)
    out = np.zeros(n)
    idx = 0
    prev = 0.0
    for i in range(n):
        cur = buf[idx]
        out[i] = cur
        nxt = (cur * 0.52 + prev * 0.48) * damping
        prev = cur
        buf[idx] = nxt
        idx += 1
        if idx >= delay:
            idx = 0
    t = np.arange(n) / SR
    # Subtle body resonance shimmer
    out += 0.10 * np.sin(2 * np.pi * freq * t) * np.exp(-t * 4.0)
    a = min(n, int(0.003 * SR))
    out[:a] *= np.linspace(0.0, 1.0, a)
    tail = min(n, int(0.18 * SR))
    out[-tail:] *= np.linspace(1.0, 0.0, tail)
    peak = np.max(np.abs(out)) or 1.0
    return out / peak * amp


def kick(amp: float = 0.62, punch: float = 1.0) -> np.ndarray:
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = (145.0 * punch) * np.exp(-t * 24.0) + 46.0
    phase = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(phase) * np.exp(-t * 9.5)
    click = rng.uniform(-1, 1, n) * np.exp(-t * 140.0) * 0.18
    return np.tanh((body + click) * 1.35) * amp


def clap(amp: float = 0.28) -> np.ndarray:
    dur = 0.18
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = rng.uniform(-1, 1, n)
    # Band-ish pass via difference
    hp = np.diff(noise, prepend=0.0)
    env = (
        0.7 * np.exp(-np.maximum(0.0, t - 0.000) * 90.0)
        + 0.8 * np.exp(-np.maximum(0.0, t - 0.011) * 70.0) * (t >= 0.011)
        + 1.0 * np.exp(-np.maximum(0.0, t - 0.022) * 26.0) * (t >= 0.022)
    )
    return hp * env * amp


def hihat(amp: float = 0.11, open_hat: bool = False) -> np.ndarray:
    dur = 0.20 if open_hat else 0.055
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = rng.uniform(-1, 1, n)
    hp = np.diff(np.diff(noise, prepend=0.0), prepend=0.0)
    decay = 16.0 if open_hat else 62.0
    return hp * np.exp(-t * decay) * amp * 0.35


def sub_bass(freq: float, dur: float, amp: float = 0.36) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.sin(2 * np.pi * freq * t) * 0.78
    sig += np.sin(2 * np.pi * freq * 2.0 * t) * 0.20
    sig += np.sin(2 * np.pi * freq * 3.0 * t) * 0.06
    sig = np.tanh(sig * 1.2)
    env = np.ones(n)
    a = min(n, int(0.012 * SR))
    r = min(n, int(0.14 * SR))
    env[:a] = np.linspace(0.0, 1.0, a)
    env[-r:] *= np.linspace(1.0, 0.0, r) ** 1.3
    return sig * env * amp


def pad_chord(notes: list[float], dur: float, amp: float = 0.14) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, note in enumerate(notes):
        f = midi(note)
        for det in (-0.0022, 0.0, 0.0022):
            out += np.sin(2 * np.pi * f * (1.0 + det) * t + k * 0.7)
            out += 0.22 * np.sin(2 * np.pi * f * 2.0 * (1.0 + det) * t + 0.4)
    out /= max(1, len(notes) * 3)
    env = np.ones(n)
    a = min(n, int(0.35 * SR))
    r = min(n, int(0.65 * SR))
    env[:a] = np.linspace(0.0, 1.0, a) ** 1.4
    env[-r:] *= np.linspace(1.0, 0.0, r) ** 1.6
    return out * env * amp


def riser(dur: float, amp: float = 0.18) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    prog = t / dur
    f = 180.0 * (2.0 ** (prog * 3.2))
    sweep = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.35
    noise = np.diff(rng.uniform(-1, 1, n), prepend=0.0) * 0.45
    env = (prog ** 2.3)
    env[-min(n, int(0.03 * SR)):] *= np.linspace(1.0, 0.0, min(n, int(0.03 * SR)))
    return (sweep + noise) * env * amp


def impact_boom(amp: float = 0.55) -> np.ndarray:
    dur = 1.15
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 95.0 * np.exp(-t * 5.2) + 34.0
    phase = 2 * np.pi * np.cumsum(f) / SR
    sub = np.sin(phase) * np.exp(-t * 2.7)
    whoosh = np.convolve(rng.uniform(-1, 1, n), np.ones(18) / 18.0, mode="same") * np.exp(-t * 6.5) * 0.55
    return np.tanh((sub + whoosh) * 1.25) * amp


def chime(freq: float, dur: float = 1.0, amp: float = 0.22) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = (
        np.sin(2 * np.pi * freq * t) * np.exp(-t * 3.4)
        + 0.45 * np.sin(2 * np.pi * freq * 2.0 * t) * np.exp(-t * 5.2)
        + 0.22 * np.sin(2 * np.pi * freq * 3.01 * t) * np.exp(-t * 7.8)
    )
    a = min(n, int(0.004 * SR))
    sig[:a] *= np.linspace(0.0, 1.0, a)
    return sig * amp


def firework_burst(amp: float = 0.16) -> np.ndarray:
    dur = 1.35
    n = int(dur * SR)
    t = np.arange(n) / SR
    # Soft pop + shimmering crackle tail
    pop = np.sin(2 * np.pi * (120 * np.exp(-t * 20) + 45) * t) * np.exp(-t * 14.0) * 0.65
    crackle = np.zeros(n)
    for _ in range(28):
        pos = int(rng.uniform(0.04, 0.72) * SR)
        m = min(int(0.035 * SR), n - pos)
        if m > 0:
            spark = np.diff(rng.uniform(-1, 1, m), prepend=0.0) * np.exp(-np.linspace(0, 7, m))
            crackle[pos:pos + m] += spark * rng.uniform(0.25, 0.8)
    return (pop + crackle * 0.55) * amp


def simple_reverb(stereo: np.ndarray, mix: float = 0.22) -> np.ndarray:
    out = stereo.copy()
    taps = [(0.043, 0.34), (0.071, 0.27), (0.113, 0.22), (0.167, 0.16), (0.239, 0.12), (0.311, 0.08)]
    wet = np.zeros_like(stereo)
    for idx, (sec, g) in enumerate(taps):
        d = int(sec * SR)
        if d >= stereo.shape[0]:
            continue
        if idx % 2 == 0:
            wet[d:, 0] += stereo[:-d, 0] * g
            wet[d:, 1] += stereo[:-d, 1] * g * 0.75
        else:
            wet[d:, 0] += stereo[:-d, 1] * g * 0.75
            wet[d:, 1] += stereo[:-d, 0] * g
    return out * (1.0 - mix * 0.35) + wet * mix


def build(out_path: Path) -> None:
    total_samples = int(round(DURATION * SR)) + int(0.4 * SR)
    buf = np.zeros((total_samples, 2), dtype=np.float64)

    # D major pentatonic: D E F# A B -> MIDI 50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81
    chords = [
        [50, 57, 62, 66],  # D
        [47, 54, 59, 62],  # Bm
        [43, 50, 55, 59],  # G
        [45, 52, 57, 61],  # A
    ]
    roots = [38, 35, 43, 45]  # D2 B1 G2 A2

    # --- Hook intro (Bars 0-1) ---
    add(buf, impact_boom(0.58), 0.0, 1.0, 0.0)
    add(buf, pad_chord(chords[0], BAR * 2.0, 0.14), 0.0, 1.0, 0.0)
    intro_notes = [62, 66, 69, 74, 71, 69, 66, 69, 74, 76, 78, 81, 78, 74, 69, 74]
    for i, n in enumerate(intro_notes):
        t = i * (BEAT * 0.5)
        pan = -0.35 if i % 2 == 0 else 0.35
        add(buf, guzheng_pluck(midi(n), 0.9, 0.65, 0.996, 0.30 + 0.012 * i), t, 1.0, pan)
    add(buf, riser(BAR * 0.95, 0.20), BAR * 1.05, 1.0, 0.0)

    # --- Main melodic motifs ---
    main_melody_a = [
        (0.0, 74), (0.5, 76), (1.0, 78), (1.75, 74), (2.0, 71), (2.5, 69), (3.0, 66), (3.5, 69),
        (4.0, 74), (4.5, 71), (5.0, 69), (5.5, 66), (6.0, 64), (6.5, 66), (7.0, 69), (7.5, 71),
    ]
    main_melody_b = [
        (0.0, 78), (0.5, 81), (1.0, 78), (1.5, 76), (2.0, 74), (2.5, 76), (3.0, 78), (3.5, 81),
        (4.0, 83), (4.5, 81), (5.0, 78), (5.5, 74), (6.0, 76), (6.5, 74), (7.0, 71), (7.5, 69),
    ]

    for bar in range(2, 16):
        bt = bar * BAR
        ci = (bar - 2) % 4
        chord = chords[ci]
        root = roots[ci]

        # Section energy
        is_drop1 = bar in (2, 3)
        is_tod = bar in (4, 5)
        is_montage = bar in (6, 7, 8, 9)
        is_fireworks = bar in (10, 11)
        is_ride = bar in (12, 13)
        is_ui = bar in (14, 15)

        # Pad
        pad_amp = 0.16 if (is_fireworks or is_montage) else 0.11
        add(buf, pad_chord(chord, BAR * 1.05, pad_amp), bt, 1.0, 0.0)

        # Downbeat impact on major transitions
        if bar in (2, 6, 10, 12):
            add(buf, impact_boom(0.45 if bar != 10 else 0.52), bt, 1.0, 0.0)
        elif is_montage and bar in (7, 8, 9):
            add(buf, impact_boom(0.30), bt, 1.0, 0.0)

        # Drums
        if is_tod:
            # Tengwangge day -> dusk -> night crisp triple hits
            add(buf, kick(0.55, 1.1), bt, 1.0, 0.0)
            if bar == 4:
                add(buf, chime(midi(74), 1.2, 0.24), bt, 1.0, -0.25)
                add(buf, chime(midi(78), 1.2, 0.24), bt + BEAT * 2.5, 1.0, 0.25)
            else:
                add(buf, chime(midi(81), 1.4, 0.26), bt + BEAT * 1.0, 1.0, 0.0)
                add(buf, riser(BEAT * 2.4, 0.20), bt + BEAT * 1.6, 1.0, 0.0)
            for b in (0, 2):
                add(buf, kick(0.48), bt + b * BEAT, 1.0, 0.0)
        else:
            # Driving 4-on-the-floor or energetic groove
            kick_gain = 0.95 if not is_ui else 0.72
            for b in range(4):
                add(buf, kick(0.56 * kick_gain), bt + b * BEAT, 1.0, 0.0)
                add(buf, hihat(0.11, open_hat=(b == 3 and (is_montage or is_ride))), bt + (b + 0.5) * BEAT, 1.0, 0.18 if b % 2 else -0.18)
                if is_montage or is_ride or is_fireworks:
                    add(buf, hihat(0.06, False), bt + b * BEAT, 1.0, -0.12)
            for b in (1, 3):
                add(buf, clap(0.24 if not is_ui else 0.16), bt + b * BEAT, 1.0, 0.0)

        # Bass
        if not is_tod:
            for b in range(4):
                f = midi(root) if b != 3 else midi(root + 7 if bar % 2 else root + 5)
                add(buf, sub_bass(f, BEAT * 0.85, 0.34 if not is_ui else 0.24), bt + b * BEAT, 1.0, 0.0)
        else:
            add(buf, sub_bass(midi(root), BAR * 0.92, 0.30), bt, 1.0, 0.0)

        # Guzheng lead
        if is_drop1:
            if bar == 2:
                for off, n in main_melody_a[:8]:
                    add(buf, guzheng_pluck(midi(n), 0.75, 0.7, 0.996, 0.34), bt + off * BEAT, 1.0, -0.25 if (off * 2) % 2 == 0 else 0.25)
            else:
                for off, n in main_melody_a[8:]:
                    add(buf, guzheng_pluck(midi(n), 0.75, 0.7, 0.996, 0.34), bt + (off - 4.0) * BEAT, 1.0, 0.25 if (off * 2) % 2 == 0 else -0.25)
        elif is_montage or is_fireworks:
            mel = main_melody_b if is_fireworks else main_melody_a
            seg = mel[:8] if bar % 2 == 0 else mel[8:]
            shift = 0.0 if bar % 2 == 0 else 4.0
            for off, n in seg:
                t = bt + (off - shift) * BEAT
                note = n + (12 if is_fireworks and off % 2 == 0 else 0)
                add(buf, guzheng_pluck(midi(min(note, 88)), 0.7, 0.78, 0.9962, 0.33), t, 1.0, np.sin(off) * 0.4)
        elif is_ride or is_ui:
            arp = [chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[3] + 12, chord[2] + 12, chord[1] + 12, chord[3] + 12, chord[1] + 12]
            for i, n in enumerate(arp):
                add(buf, guzheng_pluck(midi(n), 0.55, 0.72, 0.9955, 0.26 if is_ui else 0.30), bt + i * BEAT * 0.5, 1.0, -0.3 + 0.6 * (i % 2))

        # Firework sparkle SFX during climax
        if is_fireworks:
            add(buf, firework_burst(0.22), bt + 0.15, 1.0, -0.35 if bar == 10 else 0.35)
            add(buf, firework_burst(0.18), bt + BEAT * 2.2, 1.0, 0.35 if bar == 10 else -0.35)

    # --- Outro CTA (Bars 16-17) ---
    ot = 16 * BAR
    add(buf, impact_boom(0.46), ot, 1.0, 0.0)
    add(buf, pad_chord([50, 57, 62, 66, 69], BAR * 2.0, 0.17), ot, 1.0, 0.0)
    add(buf, sub_bass(midi(38), BAR * 1.9, 0.32), ot, 1.0, 0.0)
    outro_notes = [74, 71, 69, 66, 62, 66, 69, 74]
    for i, n in enumerate(outro_notes):
        add(buf, guzheng_pluck(midi(n), 1.35, 0.60, 0.997, 0.30 * (1.0 - i * 0.07)), ot + i * BEAT * 0.75, 1.0, -0.3 + 0.6 * (i % 2))
    add(buf, chime(midi(86), 2.4, 0.20), ot + 0.05, 1.0, 0.2)

    # Reverb + gentle mastering
    buf = simple_reverb(buf, mix=0.20)
    # Trim exact duration + soft fade out
    n_out = int(round(DURATION * SR))
    buf = buf[:n_out]
    fade = int(0.85 * SR)
    buf[-fade:] *= np.linspace(1.0, 0.0, fade)[:, None] ** 1.4
    buf = np.tanh(buf * 1.08)
    peak = np.max(np.abs(buf)) or 1.0
    buf = buf / peak * 0.91

    out_path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (buf * 32767.0).astype(np.int16)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    print(f"Wrote {out_path} ({DURATION:.3f}s, {SR} Hz stereo)")


if __name__ == "__main__":
    dest = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/nc-douyin/audio/score_douyin.wav")
    build(dest)
