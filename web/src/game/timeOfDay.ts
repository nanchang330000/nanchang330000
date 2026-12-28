/** Pure time-of-day helpers; no three.js dependency so the first-screen bundle stays engine-free. */

export type TimeOfDay = 'day' | 'dusk' | 'night';

export const TIME_OF_DAY_ORDER: TimeOfDay[] = ['day', 'dusk', 'night'];

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  day: '白天',
  dusk: '黄昏',
  night: '夜晚',
};

export function normalizeTimeOfDay(value: unknown): TimeOfDay {
  return value === 'dusk' || value === 'night' || value === 'day' ? value : 'day';
}

export function nextTimeOfDay(current: TimeOfDay): TimeOfDay {
  const idx = TIME_OF_DAY_ORDER.indexOf(normalizeTimeOfDay(current));
  return TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length];
}
