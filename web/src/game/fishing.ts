export const FISHING_ATTEMPTS = 5;
export const FISHING_PERFECT_MS = 300;
export const FISHING_GOOD_MS = 800;
export const FISHING_POINTS = { perfect: 16, good: 12, ok: 8 } as const;
export const FISHING_ALL_BONUS = 20;

export type BiteQuality = keyof typeof FISHING_POINTS;
export type FishingOutcome = BiteQuality | 'miss';

export function biteQuality(elapsedMs: number, windowMs: number): BiteQuality | null {
  if (elapsedMs < 0 || elapsedMs > windowMs) return null;
  if (elapsedMs <= FISHING_PERFECT_MS) return 'perfect';
  if (elapsedMs <= FISHING_GOOD_MS) return 'good';
  return 'ok';
}

export function fishingScore(outcomes: FishingOutcome[]): number {
  let total = 0;
  let caught = 0;
  for (const o of outcomes) {
    if (o === 'miss') continue;
    caught += 1;
    total += FISHING_POINTS[o];
  }
  if (caught === FISHING_ATTEMPTS) total += FISHING_ALL_BONUS;
  return Math.min(100, total);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seed: number): T[] {
  const rand = mulberry32(seed);
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Deterministic per-attempt bite moment inside a slot. */
export function biteStartMs(slotStartMs: number, jitter: number): number {
  return slotStartMs + 1000 + jitter * 900;
}

export function fishingQualityLabel(q: FishingOutcome): string {
  if (q === 'perfect') return '完美提竿';
  if (q === 'good') return '时机不错';
  if (q === 'ok') return '稳稳上鱼';
  return '鱼被惊走';
}

export const FISHING_DAILY_COUNT = 5;

/** 32-bit FNV-1a hash of the UTF-8 bytes of s (mirrors Go hash/fnv New32a). */
export function fnv1a32(s: string): number {
  const bytes = new TextEncoder().encode(s);
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic daily fish pool; mirrors content.DailyFishingFish in Go. */
export function dailyFishingPool(pool: string[], day: string, spotId: string, slotId: string): string[] {
  const key = (fishId: string) => fnv1a32(`${day}|${spotId}|${slotId}|${fishId}`);
  const sorted = [...new Set(pool)].sort((a, b) => {
    const ha = key(a);
    const hb = key(b);
    if (ha !== hb) return ha - hb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return sorted.slice(0, Math.min(FISHING_DAILY_COUNT, sorted.length));
}

/** YYYY-MM-DD in UTC+8. */
export function cstDayString(date: Date): string {
  return new Date(date.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export const FISHING_QUALITY_RANK: Record<string, number> = { perfect: 3, good: 2, ok: 1 };

export function betterFishingQuality(a: string, b: string): string {
  return (FISHING_QUALITY_RANK[a] ?? 0) >= (FISHING_QUALITY_RANK[b] ?? 0) ? a : b;
}
