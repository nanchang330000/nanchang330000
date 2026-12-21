import type { GameEvent } from './contentTypes';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function cstParts(d: Date): { y: number; m: number; day: number; hh: number; mm: number; dow: number } {
  const shifted = new Date(d.getTime() + 8 * 3600 * 1000);
  return {
    y: shifted.getUTCFullYear(), m: shifted.getUTCMonth(), day: shifted.getUTCDate(),
    hh: shifted.getUTCHours(), mm: shifted.getUTCMinutes(), dow: shifted.getUTCDay(),
  };
}

function cstDateToUtc(y: number, m: number, day: number, hh: number, mm: number): Date {
  return new Date(Date.UTC(y, m, day, hh - 8, mm, 0, 0));
}

export interface EventWindow {
  dayMatches: boolean;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  startsInMs: number;
  endsInMs: number;
}

export function eventWindow(ev: Pick<GameEvent, 'days' | 'start' | 'duration_s'>, now: Date): EventWindow {
  const [hh, mm] = ev.start.split(':').map(Number);
  const p = cstParts(now);
  const dayMatches = ev.days.includes(DAY_NAMES[p.dow]);
  const startsAt = cstDateToUtc(p.y, p.m, p.day, hh || 0, mm || 0);
  const endsAt = new Date(startsAt.getTime() + ev.duration_s * 1000);
  const t = now.getTime();
  const active = dayMatches && t >= startsAt.getTime() && t <= endsAt.getTime();
  return {
    dayMatches, startsAt, endsAt, active,
    startsInMs: startsAt.getTime() - t,
    endsInMs: endsAt.getTime() - t,
  };
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
