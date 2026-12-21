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

export async function playVoice(url: string | null | undefined, enabled = true, volume = 0.85): Promise<boolean> {
  if (!enabled || !url) return false;
  try {
    const c = ensureCtx();
    if (!c) return false;
    const buf = await loadBuffer(url);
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
  return v?.audio_url ?? null;
}
