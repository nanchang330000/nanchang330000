import type { GameEvent } from './contentTypes';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// Cover a full Gregorian leap cycle (Feb 29 events can be up to 8 years apart
// around a skipped century leap year; 4 years + margin covers normal gaps).
const MAX_SCAN_DAYS = 1462;

export type EventSchedule = Pick<GameEvent, 'days' | 'dates' | 'start' | 'duration_s'>;
export type EventScheduleWithKind = EventSchedule & { kind: string };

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

function monthDay(monthIndex: number, day: number): string {
  return `${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dayMatchesSchedule(ev: EventSchedule, dow: number, md: string): boolean {
  return (ev.days ?? []).includes(DAY_NAMES[dow]) || (ev.dates ?? []).includes(md);
}

export interface EventWindow {
  dayMatches: boolean;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  startsInMs: number;
  endsInMs: number;
}

export function eventWindow(ev: EventSchedule, now: Date): EventWindow {
  const [hh, mm] = ev.start.split(':').map(Number);
  const p = cstParts(now);
  const t = now.getTime();
  const dayMatches = dayMatchesSchedule(ev, p.dow, monthDay(p.m, p.day));
  const startsAt = cstDateToUtc(p.y, p.m, p.day, hh || 0, mm || 0);
  const endsAt = new Date(startsAt.getTime() + ev.duration_s * 1000);
  const active = dayMatches && t >= startsAt.getTime() && t <= endsAt.getTime();
  if (!active && ev.duration_s > 0) {
    // An event that runs past midnight continues into the next calendar day;
    // resolve it against yesterday's occurrence so the tail stays active.
    const prev = new Date(Date.UTC(p.y, p.m, p.day - 1));
    const py = prev.getUTCFullYear(), pm = prev.getUTCMonth(), pd = prev.getUTCDate();
    if (dayMatchesSchedule(ev, prev.getUTCDay(), monthDay(pm, pd))) {
      const prevStart = cstDateToUtc(py, pm, pd, hh || 0, mm || 0);
      const prevEnd = new Date(prevStart.getTime() + ev.duration_s * 1000);
      // Strictly before prevEnd so an event ending exactly at midnight does not leak.
      if (t >= prevStart.getTime() && t < prevEnd.getTime()) {
        return {
          dayMatches: true, startsAt: prevStart, endsAt: prevEnd, active: true,
          startsInMs: prevStart.getTime() - t, endsInMs: prevEnd.getTime() - t,
        };
      }
    }
  }
  return {
    dayMatches, startsAt, endsAt, active,
    startsInMs: startsAt.getTime() - t,
    endsInMs: endsAt.getTime() - t,
  };
}

/**
 * Window for the next occurrence of an event at or after now (CST).
 * Weekly events resolve within 8 days; festival date rules can be up to a year away.
 */
export function nextEventStart(ev: EventSchedule, now: Date): EventWindow {
  const current = eventWindow(ev, now);
  if (current.active) return current;
  const p = cstParts(now);
  const [hh, mm] = ev.start.split(':').map(Number);
  const t = now.getTime();
  for (let add = 0; add < MAX_SCAN_DAYS; add++) {
    const day = new Date(Date.UTC(p.y, p.m, p.day + add));
    const y = day.getUTCFullYear();
    const monthIndex = day.getUTCMonth();
    const date = day.getUTCDate();
    if (!dayMatchesSchedule(ev, day.getUTCDay(), monthDay(monthIndex, date))) continue;
    const startsAt = cstDateToUtc(y, monthIndex, date, hh || 0, mm || 0);
    const endsAt = new Date(startsAt.getTime() + ev.duration_s * 1000);
    if (endsAt.getTime() < t) continue;
    return {
      dayMatches: true, startsAt, endsAt,
      active: t >= startsAt.getTime() && t <= endsAt.getTime(),
      startsInMs: startsAt.getTime() - t,
      endsInMs: endsAt.getTime() - t,
    };
  }
  return eventWindow(ev, now);
}

/** First event of a kind that is active at now, preferring a date-rule match over a weekly one. */
export function activeEventOfKind<T extends EventScheduleWithKind>(
  events: readonly T[], kind: string, now: Date,
): { event: T; win: EventWindow } | null {
  const p = cstParts(now);
  const md = monthDay(p.m, p.day);
  let first: { event: T; win: EventWindow } | null = null;
  for (const event of events) {
    if (event.kind !== kind) continue;
    const win = eventWindow(event, now);
    if (!win.active) continue;
    if ((event.dates ?? []).includes(md)) return { event, win };
    if (!first) first = { event, win };
  }
  return first;
}

export const DAY_LABELS: Record<string, string> = { mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' };

function formatDayList(days: string[]): string {
  if (days.length >= 7) return '每天';
  if (days.length === 2 && days.includes('sat') && days.includes('sun')) return '周末';
  return days.map((d) => DAY_LABELS[d] ?? d).join('、');
}

function formatDateList(dates: string[]): string {
  const parsed = dates
    .map((s) => {
      const [mo, day] = s.split('-').map(Number);
      return { mo, day };
    })
    .filter((x) => Number.isFinite(x.mo) && Number.isFinite(x.day))
    .sort((a, b) => a.mo - b.mo || a.day - b.day);
  const segments: string[] = [];
  for (let i = 0; i < parsed.length;) {
    let j = i;
    while (j + 1 < parsed.length && parsed[j + 1].mo === parsed[j].mo && parsed[j + 1].day === parsed[j].day + 1) j++;
    segments.push(j > i
      ? `${parsed[i].mo} 月 ${parsed[i].day} 日–${parsed[j].day} 日`
      : `${parsed[i].mo} 月 ${parsed[i].day} 日`);
    i = j + 1;
  }
  return segments.join('、');
}

/** Human schedule line such as "每天 19:30 · 约 10 分钟", "周六 20:30 · 约 5 分钟" or "8 月 1 日 20:00 · 约 5 分钟". */
export function formatEventSchedule(ev: EventSchedule): string {
  const parts: string[] = [];
  if ((ev.days ?? []).length > 0) parts.push(formatDayList(ev.days ?? []));
  if (ev.dates && ev.dates.length > 0) parts.push(formatDateList(ev.dates));
  const label = parts.join('、');
  const minutes = Math.max(1, Math.round(ev.duration_s / 60));
  return label ? `${label} ${ev.start} · 约 ${minutes} 分钟` : `${ev.start} · 约 ${minutes} 分钟`;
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

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * Human-friendly lead time for upcoming calendar events. Raw HH:MM:SS is fine for
 * tonight's events but turns into "5218:28:50 后开始" for next year's fireworks, so
 * multi-day leads switch to days / months.
 */
export function formatEventCountdown(ms: number): string {
  if (ms <= 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  if (days >= 1) {
    if (days >= 60) {
      const months = Math.round(days / 30);
      return `约 ${months} 个月`;
    }
    const hours = Math.floor((total % 86400) / 3600);
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  return formatCountdown(ms);
}

/** Calendar label for a start time, anchored to the viewer's CST day so "后开始" never hides the date. */
export function formatEventStartLabel(startsAt: Date, now: Date): string {
  const s = cstParts(startsAt);
  const n = cstParts(now);
  const startDay = Date.UTC(s.y, s.m, s.day);
  const nowDay = Date.UTC(n.y, n.m, n.day);
  const diff = Math.round((startDay - nowDay) / 86400000);
  const hhmm = `${String(s.hh).padStart(2, '0')}:${String(s.mm).padStart(2, '0')}`;
  if (diff === 0) return `今天 ${hhmm}`;
  if (diff === 1) return `明天 ${hhmm}`;
  if (diff > 1 && diff < 7) return `${WEEKDAY_LABELS[s.dow]} ${hhmm}`;
  if (s.y === n.y) return `${s.m + 1} 月 ${s.day} 日 ${hhmm}`;
  return `${s.y} 年 ${s.m + 1} 月 ${s.day} 日 ${hhmm}`;
}
