export interface SoundscapeOptions {
  music: boolean;
  ambient: boolean;
}

export interface SoundscapeStatus {
  running: boolean;
  music: boolean;
  ambient: boolean;
  contextState: string;
}

export const MUSIC_BEAT_MS = 560;

// D 大调五声音阶（宫商角徵羽）：D E F# A B，覆盖两个多八度
export const PENTATONIC_FREQS = [
  293.66, 329.63, 369.99, 440.0, 493.88,
  587.33, 659.25, 739.99, 880.0, 987.77,
];

// 32 拍循环旋律（索引指向 PENTATONIC_FREQS，null 为休止）
export const SOUNDSCAPE_MELODY: (number | null)[] = [
  0, 2, 4, null, 3, 2, 0, null,
  1, 3, 5, 4, 2, null, 0, null,
  2, 4, 6, 5, 4, 2, 1, null,
  0, 1, 2, 3, 4, null, 2, null,
];

export function melodyNoteAt(step: number): number | null {
  const idx = SOUNDSCAPE_MELODY[((step % SOUNDSCAPE_MELODY.length) + SOUNDSCAPE_MELODY.length) % SOUNDSCAPE_MELODY.length];
  return idx === null ? null : PENTATONIC_FREQS[idx] ?? null;
}

export type AmbientCue = 'bird' | 'whoosh' | 'none';

/** 每 250ms 一拍的环境声调度：约 8.5 秒一声鸟鸣、约 6 秒一阵远处车流。 */
export function ambientCueAt(tick: number): AmbientCue {
  const t = ((tick % 160) + 160) % 160;
  if (t > 0 && t % 34 === 0) return 'bird';
  if (t > 0 && t % 24 === 0) return 'whoosh';
  return 'none';
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let ambientGain: GainNode | null = null;
let delay: DelayNode | null = null;
let feedback: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let noiseSource: AudioBufferSourceNode | null = null;
let humNodes: OscillatorNode[] = [];
const activeNodes = new Set<AudioScheduledSourceNode>();
let musicTimer: ReturnType<typeof setInterval> | null = null;
let ambientTimer: ReturnType<typeof setInterval> | null = null;
let running = false;
let options: SoundscapeOptions = { music: true, ambient: true };
let step = 0;
let tick = 0;

function audioCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || null;
}

function makeNoise(context: AudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * 2.2);
  const buf = context.createBuffer(1, length, context.sampleRate);
  const data = buf.getChannelData(0);
  // Aperiodic seeded PRNG (xorshift32) filtered into soft brown/pink-ish noise
  // so looping wind has no periodic metallic hum.
  let state = 0x6d2b79f5;
  let last = 0;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const white = ((state >>> 0) / 0x80000000) - 1;
    last = (last + 0.025 * white) / 1.025;
    data[i] = Math.max(-1, Math.min(1, last * 3.0));
  }
  return buf;
}

function fade(gain: GainNode, target: number, seconds = 0.45): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, target), t + seconds);
}

function buildGraph(): void {
  const Ctor = audioCtor();
  if (!Ctor) throw new Error('AudioContext unavailable');
  ctx = new Ctor();
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);

  musicGain = ctx.createGain();
  musicGain.gain.value = 0.0001;
  musicGain.connect(master);
  delay = ctx.createDelay(1.0);
  delay.delayTime.value = 0.36;
  feedback = ctx.createGain();
  feedback.gain.value = 0.26;
  musicGain.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  const wet = ctx.createGain();
  wet.gain.value = 0.34;
  delay.connect(wet);
  wet.connect(master);

  ambientGain = ctx.createGain();
  ambientGain.gain.value = 0.0001;
  ambientGain.connect(master);

  noiseBuffer = makeNoise(ctx);
  noiseSource = ctx.createBufferSource();
  noiseSource.buffer = noiseBuffer;
  noiseSource.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 420;
  lp.Q.value = 0.4;
  const windGain = ctx.createGain();
  windGain.gain.value = 0.04;
  noiseSource.connect(lp).connect(windGain).connect(ambientGain);
  noiseSource.start();

  for (const [freq, vol] of [[55, 0.018], [82.5, 0.012]] as [number, number][]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    osc.connect(g).connect(ambientGain);
    osc.start();
    humNodes.push(osc);
  }
  fade(musicGain, options.music ? 0.6 : 0.0001, 0.05);
  fade(ambientGain, options.ambient ? 0.75 : 0.0001, 0.05);
}

function track(node: AudioScheduledSourceNode): void {
  activeNodes.add(node);
  node.onended = () => activeNodes.delete(node);
}

function playNote(freq: number, when: number, duration: number, volume: number, type: OscillatorType = 'triangle'): void {
  if (!ctx || !musicGain) return;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(volume, when + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(g).connect(musicGain);
  osc.start(when);
  osc.stop(when + duration + 0.05);
  track(osc);
}

function playPad(when: number): void {
  if (!ctx || !musicGain) return;
  for (const [freq, vol] of [[146.83, 0.07], [220, 0.045], [293.66, 0.03]] as [number, number][]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + 2.2);
    g.gain.setValueAtTime(vol, when + 5.2);
    g.gain.linearRampToValueAtTime(0.0001, when + 8.4);
    osc.connect(g).connect(musicGain);
    osc.start(when);
    osc.stop(when + 8.6);
    track(osc);
  }
}

function musicStep(): void {
  if (!ctx || !running || !options.music) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const when = ctx.currentTime + 0.03;
  if (step % 16 === 0) playPad(when);
  const freq = melodyNoteAt(step);
  if (freq) {
    playNote(freq, when, 1.7, 0.22, 'triangle');
    playNote(freq * 2, when + 0.012, 0.9, 0.05, 'sine');
  }
  step += 1;
}

function playBird(): void {
  if (!ctx || !ambientGain) return;
  const when = ctx.currentTime + 0.02;
  const base = 2050 + ((tick * 37) % 5) * 90;
  for (let i = 0; i < 3; i++) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, when + i * 0.12);
    osc.frequency.exponentialRampToValueAtTime(base * 1.22, when + i * 0.12 + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when + i * 0.12);
    g.gain.linearRampToValueAtTime(0.06, when + i * 0.12 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + i * 0.12 + 0.11);
    osc.connect(g).connect(ambientGain);
    osc.start(when + i * 0.12);
    osc.stop(when + i * 0.12 + 0.14);
    track(osc);
  }
}

function playWhoosh(): void {
  if (!ctx || !ambientGain || !noiseBuffer) return;
  const when = ctx.currentTime + 0.02;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(520, when);
  bp.frequency.exponentialRampToValueAtTime(170, when + 1.7);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(0.32, when + 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 1.9);
  src.connect(bp).connect(g).connect(ambientGain);
  src.start(when);
  src.stop(when + 2.0);
  track(src);
}

function ambientTick(): void {
  if (!running || !options.ambient) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  tick += 1;
  const cue = ambientCueAt(tick);
  if (cue === 'bird') playBird();
  else if (cue === 'whoosh') playWhoosh();
}

function clearScheduled(): void {
  if (musicTimer) clearInterval(musicTimer);
  if (ambientTimer) clearInterval(ambientTimer);
  musicTimer = null;
  ambientTimer = null;
  activeNodes.forEach((node) => {
    try { node.stop(); } catch { /* already stopped */ }
  });
  activeNodes.clear();
  humNodes.forEach((node) => { try { node.stop(); } catch { /* ignore */ } });
  humNodes = [];
  if (noiseSource) {
    try { noiseSource.stop(); } catch { /* ignore */ }
    noiseSource = null;
  }
}

export function startSoundscape(next: SoundscapeOptions): void {
  options = { music: !!next.music, ambient: !!next.ambient };
  if (running) {
    updateSoundscape(options);
    return;
  }
  try {
    buildGraph();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    running = true;
    step = 0;
    tick = 0;
    musicTimer = setInterval(musicStep, MUSIC_BEAT_MS);
    ambientTimer = setInterval(ambientTick, 250);
    if (options.music) musicStep();
  } catch {
    running = false;
    clearScheduled();
    try { void ctx?.close(); } catch { /* ignore */ }
    ctx = null;
  }
}

export function updateSoundscape(next: SoundscapeOptions): void {
  options = { music: !!next.music, ambient: !!next.ambient };
  if (!running || !ctx) return;
  if (musicGain) fade(musicGain, options.music ? 0.6 : 0.0001);
  if (ambientGain) fade(ambientGain, options.ambient ? 0.75 : 0.0001);
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
}

export function stopSoundscape(): void {
  clearScheduled();
  running = false;
  const old = ctx;
  ctx = null;
  master = null;
  musicGain = null;
  ambientGain = null;
  delay = null;
  feedback = null;
  noiseBuffer = null;
  if (old) {
    try { void old.close(); } catch { /* ignore */ }
  }
}

export function soundscapeStatus(): SoundscapeStatus {
  return {
    running,
    music: options.music,
    ambient: options.ambient,
    contextState: ctx?.state ?? 'none',
  };
}
