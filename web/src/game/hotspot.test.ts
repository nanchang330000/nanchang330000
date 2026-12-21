import { describe, expect, it } from 'vitest';
import { applyHotspot, isHotspotActive, parseClockMinutes } from './hotspot';

const hs = { start: '20:00', end: '23:00', multiplier: 1.5 };
// Build a Date from CST wall-clock time (UTC+8).
const cst = (h: number, m: number) => new Date(Date.UTC(2026, 11, 21, h - 8, m));

describe('hotspot', () => {
  it('parses HH:MM and rejects malformed clocks', () => {
    expect(parseClockMinutes('20:00')).toBe(1200);
    expect(parseClockMinutes('23:59')).toBe(1439);
    expect(parseClockMinutes('24:00')).toBeNull();
    expect(parseClockMinutes('9:00')).toBeNull();
    expect(parseClockMinutes('')).toBeNull();
  });

  it('is active inside 20:00-23:00 CST only', () => {
    expect(isHotspotActive(hs, cst(19, 59))).toBe(false);
    expect(isHotspotActive(hs, cst(20, 0))).toBe(true);
    expect(isHotspotActive(hs, cst(22, 59))).toBe(true);
    expect(isHotspotActive(hs, cst(23, 0))).toBe(false);
    expect(isHotspotActive(null, cst(21, 0))).toBe(false);
  });

  it('supports windows crossing midnight', () => {
    const wrap = { start: '22:00', end: '02:00', multiplier: 2 };
    expect(isHotspotActive(wrap, cst(23, 30))).toBe(true);
    expect(isHotspotActive(wrap, cst(1, 0))).toBe(true);
    expect(isHotspotActive(wrap, cst(2, 0))).toBe(false);
    expect(isHotspotActive(wrap, cst(12, 0))).toBe(false);
  });

  it('multiplies positive rewards and floors the result', () => {
    expect(applyHotspot(20, hs, cst(21, 0))).toEqual({ reward: 30, applied: true });
    expect(applyHotspot(15, hs, cst(21, 0))).toEqual({ reward: 22, applied: true });
    expect(applyHotspot(5, hs, cst(21, 0))).toEqual({ reward: 7, applied: true });
    expect(applyHotspot(20, hs, cst(10, 0))).toEqual({ reward: 20, applied: false });
    expect(applyHotspot(0, hs, cst(21, 0))).toEqual({ reward: 0, applied: false });
  });
});
