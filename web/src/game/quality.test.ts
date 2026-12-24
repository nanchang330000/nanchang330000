import { describe, expect, it } from 'vitest';
import { nextAutoTier, qualityProfile, QUALITY_DPR_CAP } from './quality';

describe('mobile-safe render quality profiles', () => {
  it('caps pixel ratio per tier without dropping below CSS resolution', () => {
    expect(QUALITY_DPR_CAP).toEqual({ low: 1, medium: 1.5, high: 2 });
    expect(qualityProfile('low', 3).pixelRatio).toBe(1);
    expect(qualityProfile('medium', 3).pixelRatio).toBe(1.5);
    expect(qualityProfile('high', 3).pixelRatio).toBe(2);
    expect(qualityProfile('medium', 1.25).pixelRatio).toBe(1.25);
    expect(qualityProfile('high', 1.5).pixelRatio).toBe(1.5);
    expect(qualityProfile('medium', 0).pixelRatio).toBe(1);
    expect(qualityProfile('medium', Number.NaN).pixelRatio).toBe(1);
  });

  it('keeps street trees on every tier including low', () => {
    expect(qualityProfile('low', 2).treesVisible).toBe(true);
    expect(qualityProfile('medium', 2).treesVisible).toBe(true);
    expect(qualityProfile('high', 2).treesVisible).toBe(true);
  });

  it('only disables shadows and bloom on low and trims fog distance', () => {
    expect(qualityProfile('low', 2)).toMatchObject({ shadowsEnabled: false, bloomEnabled: false, fogFar: 2400 });
    expect(qualityProfile('medium', 2)).toMatchObject({ shadowsEnabled: true, bloomEnabled: true, fogFar: 3000 });
    expect(qualityProfile('high', 2)).toMatchObject({ shadowsEnabled: true, bloomEnabled: true, fogFar: 3800 });
  });

  it('steps auto tiers with hysteresis and never drops straight to low from high', () => {
    expect(nextAutoTier('high', 1, 0)).toBeNull();
    expect(nextAutoTier('high', 2, 0)).toBe('medium');
    expect(nextAutoTier('medium', 2, 0)).toBeNull();
    expect(nextAutoTier('medium', 3, 0)).toBe('low');
    expect(nextAutoTier('low', 5, 0)).toBeNull();
    expect(nextAutoTier('low', 0, 3)).toBeNull();
    expect(nextAutoTier('low', 0, 4)).toBe('medium');
    expect(nextAutoTier('medium', 0, 4)).toBe('high');
    expect(nextAutoTier('high', 0, 4)).toBeNull();
  });
});
