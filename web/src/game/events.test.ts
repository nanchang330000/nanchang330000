import { describe, expect, it } from 'vitest';
import { eventWindow, formatCountdown, formatEventSchedule, nextEventStart } from './events';

const fountain = { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], start: '19:30', duration_s: 600 };
const flag = { days: ['sat', 'sun'], start: '08:00', duration_s: 1200 };
const fireworks = { days: ['sat'], start: '20:30', duration_s: 300 };
const cst = (day: number, hh: number, mm: number, ss = 0) => new Date(Date.UTC(2026, 11, day, hh - 8, mm, ss));

describe('eventWindow', () => {
  it('fountain window boundaries', () => {
    expect(eventWindow(fountain, cst(21, 19, 24, 59)).active).toBe(false);
    expect(eventWindow(fountain, cst(21, 19, 25, 0)).active).toBe(false);
    expect(eventWindow(fountain, cst(21, 19, 30, 0)).active).toBe(true);
    expect(eventWindow(fountain, cst(21, 19, 39, 59)).active).toBe(true);
    expect(eventWindow(fountain, cst(21, 19, 40, 0)).active).toBe(true);
    expect(eventWindow(fountain, cst(21, 19, 40, 1)).active).toBe(false);
  });

  it('fountain countdown before start', () => {
    const win = eventWindow(fountain, cst(21, 19, 25, 0));
    expect(win.dayMatches).toBe(true);
    expect(win.startsInMs).toBe(5 * 60 * 1000);
    expect(formatCountdown(win.startsInMs)).toBe('05:00');
  });

  it('flag ceremony only on weekends 08:00-08:20', () => {
    expect(eventWindow(flag, cst(19, 8, 5)).active).toBe(true);
    expect(eventWindow(flag, cst(20, 8, 19)).active).toBe(true);
    expect(eventWindow(flag, cst(19, 8, 21)).active).toBe(false);
    expect(eventWindow(flag, cst(21, 8, 5)).active).toBe(false);
    expect(eventWindow(flag, cst(21, 8, 5)).dayMatches).toBe(false);
  });

  it('formatCountdown handles hours and zero', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(3_661_000)).toBe('1:01:01');
  });
});

describe('nextEventStart & schedule labels', () => {
  it('finds the next Saturday fireworks from a Monday', () => {
    const win = nextEventStart(fireworks, cst(21, 10, 0));
    expect(win.active).toBe(false);
    expect(win.startsAt.toISOString()).toBe(cst(26, 20, 30).toISOString());
    expect(win.startsInMs).toBe((5 * 24 + 10.5) * 3600 * 1000);
  });

  it('is active during fireworks and rolls to next week afterwards', () => {
    expect(nextEventStart(fireworks, cst(26, 20, 31)).active).toBe(true);
    const next = nextEventStart(fireworks, cst(26, 20, 36));
    expect(next.active).toBe(false);
    expect(next.startsAt.toISOString()).toBe(new Date(Date.UTC(2027, 0, 2, 20 - 8, 30)).toISOString());
  });

  it('formats schedules', () => {
    expect(formatEventSchedule(fountain)).toBe('每天 19:30 · 约 10 分钟');
    expect(formatEventSchedule(flag)).toBe('周末 08:00 · 约 20 分钟');
    expect(formatEventSchedule(fireworks)).toBe('周六 20:30 · 约 5 分钟');
  });
});
