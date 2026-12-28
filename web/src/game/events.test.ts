import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { activeEventOfKind, eventWindow, formatCountdown, formatEventCountdown, formatEventSchedule, formatEventStartLabel, nextEventStart } from './events';
import type { GameEvent } from './contentTypes';

const fountain = { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], start: '19:30', duration_s: 600 };
const flag = { days: ['sat', 'sun'], start: '08:00', duration_s: 1200 };
const fireworks = { days: ['sat'], start: '20:30', duration_s: 300 };
const army = { days: [], dates: ['08-01'], start: '20:00', duration_s: 300 };
const national = {
  days: [], dates: ['10-01', '10-02', '10-03', '10-04', '10-05', '10-06', '10-07'],
  start: '20:30', duration_s: 300,
};
const newYear = { days: [], dates: ['12-31'], start: '23:30', duration_s: 1800 };
const cst = (day: number, hh: number, mm: number, ss = 0) => new Date(Date.UTC(2026, 11, day, hh - 8, mm, ss));
const cstAt = (y: number, mo: number, day: number, hh: number, mm: number, ss = 0) => new Date(Date.UTC(y, mo, day, hh - 8, mm, ss));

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

  it('formatEventCountdown switches long leads to days and months', () => {
    expect(formatEventCountdown(5 * 60_000)).toBe('05:00');
    expect(formatEventCountdown(3_661_000)).toBe('1:01:01');
    expect(formatEventCountdown(26 * 3600_000)).toBe('1 天 2 小时');
    expect(formatEventCountdown(4 * 86400_000 + 13 * 3600_000)).toBe('4 天 13 小时');
    expect(formatEventCountdown(217 * 86400_000)).toBe('约 7 个月');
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

  it('formats date-rule schedules', () => {
    expect(formatEventSchedule(army)).toBe('8 月 1 日 20:00 · 约 5 分钟');
    expect(formatEventSchedule(national)).toBe('10 月 1 日–7 日 20:30 · 约 5 分钟');
    expect(formatEventSchedule(newYear)).toBe('12 月 31 日 23:30 · 约 30 分钟');
    expect(formatEventSchedule({ days: [], dates: [], start: '20:30', duration_s: 300 })).toBe('20:30 · 约 5 分钟');
    expect(formatEventSchedule({ days: [], dates: ['10-01', '10-03'], start: '20:00', duration_s: 300 }))
      .toBe('10 月 1 日、10 月 3 日 20:00 · 约 5 分钟');
  });
});

describe('formatEventStartLabel', () => {
  it('names today instead of leaving a bare countdown', () => {
    expect(formatEventStartLabel(cst(21, 19, 30), cst(21, 12, 0))).toBe('今天 19:30');
  });

  it('names tomorrow for the morning flag ceremony after tonight events have ended', () => {
    const now = cst(26, 21, 34);
    const nextFlag = nextEventStart(flag, now);
    expect(formatEventStartLabel(nextFlag.startsAt, now)).toBe('明天 08:00');
  });

  it('falls back to weekday and month-day labels for later dates', () => {
    expect(formatEventStartLabel(cst(26, 20, 30), cst(21, 10, 0))).toBe('周六 20:30');
    expect(formatEventStartLabel(cstAt(2027, 0, 2, 20, 30), cst(26, 21, 34))).toBe('2027 年 1 月 2 日 20:30');
  });
});

describe('date-rule events', () => {
  it('eventWindow matches festival month-day boundaries', () => {
    expect(eventWindow(national, cstAt(2026, 9, 3, 20, 29, 59)).active).toBe(false);
    expect(eventWindow(national, cstAt(2026, 9, 3, 20, 30)).active).toBe(true);
    expect(eventWindow(national, cstAt(2026, 9, 3, 20, 35)).active).toBe(true);
    expect(eventWindow(national, cstAt(2026, 9, 3, 20, 35, 1)).active).toBe(false);
    expect(eventWindow(national, cstAt(2026, 9, 8, 20, 31)).dayMatches).toBe(false);
    expect(eventWindow(national, cstAt(2026, 9, 8, 20, 31)).active).toBe(false);

    expect(eventWindow(army, cstAt(2026, 7, 1, 20, 5)).active).toBe(true);
    expect(eventWindow(army, cstAt(2026, 7, 2, 20, 5)).active).toBe(false);

    expect(eventWindow(newYear, cstAt(2026, 11, 31, 23, 45)).active).toBe(true);
    expect(eventWindow(newYear, cstAt(2027, 0, 1, 0, 0)).active).toBe(false);
    expect(eventWindow(newYear, cstAt(2027, 0, 1, 0, 0)).dayMatches).toBe(false);

    // An occurrence that runs past midnight stays active on the next calendar day.
    const longNY = { days: [], dates: ['12-31'], start: '23:30', duration_s: 3600 };
    const tail = eventWindow(longNY, cstAt(2027, 0, 1, 0, 15));
    expect(tail.active).toBe(true);
    expect(tail.startsAt.toISOString()).toBe(cstAt(2026, 11, 31, 23, 30).toISOString());
    expect(tail.endsAt.toISOString()).toBe(cstAt(2027, 0, 1, 0, 30).toISOString());
    expect(nextEventStart(longNY, cstAt(2027, 0, 1, 0, 15)).active).toBe(true);
    expect(eventWindow(longNY, cstAt(2027, 0, 1, 0, 30)).active).toBe(false);
    expect(eventWindow(longNY, cstAt(2027, 0, 2, 0, 15)).active).toBe(false);

    // Feb 29 date rules must scan across a leap cycle, not stop after one year.
    const leapDay = { days: [], dates: ['02-29'], start: '20:00', duration_s: 60 };
    const nextLeap = nextEventStart(leapDay, cstAt(2028, 2, 1, 10, 0));
    expect(nextLeap.active).toBe(false);
    expect(nextLeap.startsAt.toISOString()).toBe(cstAt(2032, 1, 29, 20, 0).toISOString());
  });

  it('nextEventStart finds festival dates across the year boundary', () => {
    const from = cstAt(2026, 11, 22, 10, 0);
    const nextNational = nextEventStart(national, from);
    expect(nextNational.active).toBe(false);
    expect(nextNational.startsAt.toISOString()).toBe(cstAt(2027, 9, 1, 20, 30).toISOString());
    const nextNewYear = nextEventStart(newYear, from);
    expect(nextNewYear.startsAt.toISOString()).toBe(cstAt(2026, 11, 31, 23, 30).toISOString());
    expect(nextEventStart(national, cstAt(2026, 9, 3, 20, 31)).active).toBe(true);
  });

  it('activeEventOfKind prefers an active festival event over the Saturday event', () => {
    // 2026-10-03 is a Saturday, so both events are active at 20:31.
    const events = [
      { id: 'sat', kind: 'fireworks', ...fireworks },
      { id: 'national', kind: 'fireworks', ...national },
      { id: 'fountain', kind: 'fountain', ...fountain },
    ];
    const hit = activeEventOfKind(events, 'fireworks', cstAt(2026, 9, 3, 20, 31));
    expect(hit?.event.id).toBe('national');
    expect(hit?.win.active).toBe(true);
    expect(activeEventOfKind(events, 'fireworks', cstAt(2026, 9, 8, 20, 31))).toBeNull();
  });
});

describe('content event data contract', () => {
  it('handles every shipped event whether it uses days or dates', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as { events: GameEvent[] };
    const now = new Date(Date.UTC(2026, 9, 3, 20 - 8, 31));
    for (const ev of content.events) {
      expect(() => formatEventSchedule(ev), ev.id).not.toThrow();
      expect(() => eventWindow(ev, now), ev.id).not.toThrow();
      expect(() => nextEventStart(ev, now), ev.id).not.toThrow();
      expect(formatEventSchedule(ev).length, ev.id).toBeGreaterThan(5);
    }
    const active = activeEventOfKind(content.events, 'fireworks', now);
    expect(active?.event.id).toBe('ev_fireworks_national_day');
  });
});
