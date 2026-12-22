import { describe, expect, it } from 'vitest';
import { spawnSiteProps } from './apartmentSite';

describe('spawn apartment forecourt', () => {
  const spawn = { x: 2029, z: 2212.8 };

  it('keeps every prop deterministic, unique and outside the 8 m spawn ring', () => {
    const a = spawnSiteProps(spawn);
    const b = spawnSiteProps(spawn);
    expect(a).toEqual(b);
    expect(new Set(a.map((p) => p.id)).size).toBe(a.length);
    expect(a.length).toBeGreaterThanOrEqual(8);
    for (const p of a) {
      const d = Math.hypot(p.x - spawn.x, p.z - spawn.z);
      expect(d, p.id).toBeGreaterThan(8);
      if (p.kind === 'lamp') {
        expect(p.r, p.id).toBeGreaterThan(0.1);
        expect(p.h, p.id).toBeGreaterThan(3);
      } else {
        expect(p.w, p.id).toBeGreaterThan(0.2);
        expect(p.d, p.id).toBeGreaterThan(0.2);
        expect(p.h, p.id).toBeGreaterThan(0.2);
      }
    }
  });
});
