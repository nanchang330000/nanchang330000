export interface HotspotConfig {
  start: string;
  end: string;
  multiplier: number;
}

const CST_OFFSET_MS = 8 * 3600 * 1000;

/** Parse HH:MM into minutes since midnight, or null when malformed. */
export function parseClockMinutes(v: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return null;
  return Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
}

/** Whether now falls inside the daily CST hotspot window (wraps past midnight). */
export function isHotspotActive(h: HotspotConfig | null | undefined, now: Date): boolean {
  if (!h || h.multiplier <= 1) return false;
  const start = parseClockMinutes(h.start);
  const end = parseClockMinutes(h.end);
  if (start === null || end === null || start === end) return false;
  const cst = new Date(now.getTime() + CST_OFFSET_MS);
  const cur = cst.getUTCHours() * 60 + cst.getUTCMinutes();
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

/** Floor a positive coin reward during an active hotspot window. */
export function applyHotspot(reward: number, h: HotspotConfig | null | undefined, now: Date): { reward: number; applied: boolean } {
  if (reward <= 0 || !isHotspotActive(h, now)) return { reward, applied: false };
  return { reward: Math.floor(reward * h!.multiplier + 1e-9), applied: true };
}
