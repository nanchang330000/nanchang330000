import { describe, expect, it } from 'vitest';
import { nextTimeOfDay, normalizeTimeOfDay, TIME_OF_DAY_ORDER } from './timeOfDay';

describe('time of day helpers', () => {
  it('normalizes valid values and falls back to day', () => {
    expect(normalizeTimeOfDay('dusk')).toBe('dusk');
    expect(normalizeTimeOfDay('night')).toBe('night');
    expect(normalizeTimeOfDay('day')).toBe('day');
    expect(normalizeTimeOfDay('noon')).toBe('day');
    expect(normalizeTimeOfDay(undefined)).toBe('day');
  });

  it('cycles day -> dusk -> night -> day', () => {
    expect(nextTimeOfDay('day')).toBe('dusk');
    expect(nextTimeOfDay('dusk')).toBe('night');
    expect(nextTimeOfDay('night')).toBe('day');
    expect(TIME_OF_DAY_ORDER).toEqual(['day', 'dusk', 'night']);
  });

  it('normalizes unknown input before advancing', () => {
    expect(nextTimeOfDay('bogus' as never)).toBe('dusk');
  });
});
