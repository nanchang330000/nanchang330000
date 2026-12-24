// Web Audio playback for dialect voice clips. Any failure falls back silently
// to the subtitles that every panel already shows.
let ctx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();
const pending = new Map<string, Promise<AudioBuffer | null>>();

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

export function unlockAudio(): void {
  ensureCtx();
}

async function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const c = ensureCtx();
  if (!c) return null;
  const cached = buffers.get(url);
  if (cached) return cached;
  let p = pending.get(url);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const buf = await c.decodeAudioData(arr);
        buffers.set(url, buf);
        return buf;
      } catch {
        return null;
      } finally {
        pending.delete(url);
      }
    })();
    pending.set(url, p);
  }
  return p;
}

export function assetUrl(url: string): string;
export function assetUrl(url: string | null | undefined): string | null;
export function assetUrl(url: string | null | undefined): string | null {
  if (!url) return url ?? null;
  if (!url.startsWith('/') || url.startsWith('//')) return url;
  const base = import.meta.env.BASE_URL;
  if (base !== '/' && url.startsWith(base)) return url;
  return `${base}${url.slice(1)}`;
}

export async function playVoice(url: string | null | undefined, enabled = true, volume = 0.85): Promise<boolean> {
  if (!enabled || !url) return false;
  try {
    const c = ensureCtx();
    if (!c) return false;
    const buf = await loadBuffer(assetUrl(url));
    if (!buf) return false;
    const src = c.createBufferSource();
    src.buffer = buf;
    const gain = c.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(c.destination);
    src.start();
    return true;
  } catch {
    return false;
  }
}

export interface VoiceEntry { id: string; audio_url?: string }

export function resolveVoiceUrl(voices: VoiceEntry[], id: string | null | undefined): string | null {
  if (!id) return null;
  const v = voices.find((x) => x.id === id);
  return assetUrl(v?.audio_url ?? null);
}

/** Short synthesized UI / minigame feedback tone. Silently ignored without audio. */
export function playTone(freq: number, durationMs = 110, type: OscillatorType = 'triangle', volume = 0.1): void {
  try {
    const c = ensureCtx();
    if (!c) return;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t0 = c.currentTime;
    const t1 = t0 + Math.max(40, durationMs) / 1000;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t1 + 0.03);
  } catch {
    /* ignore */
  }
}

/** Two-tone bike bell chime. Silently ignored without audio. */
export function playBikeBell(): void {
  playTone(1568, 110, 'sine', 0.075);
  window.setTimeout(() => playTone(2093, 150, 'sine', 0.06), 95);
}

/** Short low two-tone horn for cars. Silently ignored without audio. */
export function playVehicleHorn(): void {
  playTone(392, 200, 'sawtooth', 0.04);
  playTone(523.25, 200, 'square', 0.025);
}
