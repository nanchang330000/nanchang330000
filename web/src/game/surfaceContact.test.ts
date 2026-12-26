import { describe, expect, it } from 'vitest';
import { landmarkColliders, landmarkSurfaces, surfaceElevation, type LandmarkSurface } from './collision';
import { circleOverlaps } from './worldMath';

const elev = (id: string, x: number, z: number): { y: number; ramp: boolean } | null =>
  surfaceElevation(landmarkSurfaces(id), x, z);
const yAt = (id: string, x: number, z: number): number | null => elev(id, x, z)?.y ?? null;

describe('circle and polygon landmark surfaces', () => {
  it('surfaceElevation returns the circle height inside the radius and null outside it', () => {
    const surfaces: LandmarkSurface[] = [{ type: 'circle', x: 2, z: -1, w: 0, d: 0, r: 5, y: 1.2 }];
    expect(surfaceElevation(surfaces, 2, -1)).toEqual({ y: 1.2, ramp: false });
    expect(surfaceElevation(surfaces, 5.9, -1)).toEqual({ y: 1.2, ramp: false });
    expect(surfaceElevation(surfaces, 7.01, -1)).toBeNull();
  });

  it('shengjinta walks on the octagonal plaza and no longer floats past its corners', () => {
    expect(yAt('lm_shengjinta', 23, 0)).toBe(0.35);
    expect(yAt('lm_shengjinta', 16.5, -10.5)).toBe(0.35);
    expect(yAt('lm_shengjinta', 25.1, -3.6)).toBeNull();
    expect(yAt('lm_shengjinta', -21.4, -10.1)).toBe(0.35);
  });

  it('qiushui_square uses its circular plaza and keeps the east terrace raised', () => {
    expect(yAt('lm_qiushui_square', -21.1, -51)).toBe(0.4);
    expect(yAt('lm_qiushui_square', 41.2, 41.2)).toBeNull();
    expect(yAt('lm_qiushui_square', 50, 0)).toBe(0.69);
  });

  it('nc_star uses its circular plaza and keeps the gateway platform', () => {
    expect(yAt('lm_nc_star', 26.3, 11.1)).toBe(0.4);
    expect(yAt('lm_nc_star', 21.5, 21.5)).toBeNull();
    expect(yAt('lm_nc_star', 0, 33)).toBe(0.3);
  });

  it('jx_museum front ramp rises from the outer foot toward the podium', () => {
    expect(elev('lm_jx_museum', 0, 25)?.y).toBeCloseTo(0.65, 2);
    expect(elev('lm_jx_museum', 0, 19)?.y).toBeCloseTo(5.45, 2);
  });
});

describe('youmin_temple walkable surfaces and solids', () => {
  it('walks up the gate stairs and the main hall stairs', () => {
    expect(yAt('lm_youmin_temple', 4.9, 31.85)).toBe(0.9);
    expect(yAt('lm_youmin_temple', 0, 33.0)).toBe(0.9);
    expect(yAt('lm_youmin_temple', 0, 34.0)).toBe(0.6);
    expect(yAt('lm_youmin_temple', 0, 6.6)).toBe(1.8);
    expect(yAt('lm_youmin_temple', 0, 7.4)).toBe(1.43);
    expect(yAt('lm_youmin_temple', 0, 8.2)).toBe(1.05);
    expect(yAt('lm_youmin_temple', 0, 9.0)).toBe(0.68);
  });

  it('blocks the rear hall platform, the burner slab and the cloister columns', () => {
    const cols = landmarkColliders('lm_youmin_temple', 0, 0);
    expect(circleOverlaps(11.5, -28.5, 0.45, cols, 0.43)).toBe(true);
    expect(circleOverlaps(1.9, 15, 0.45, cols, 0.43)).toBe(true);
    expect(circleOverlaps(17.78, 1.2, 0.45, cols, 0.43)).toBe(true);
  });
});

describe('greenland_303 entrance steps and landing', () => {
  it('steps from the plaza up the entrance treads onto the landing and carpet', () => {
    expect(yAt('lm_greenland_303', 0, 24.9)).toBe(2.0);
    expect(yAt('lm_greenland_303', 0, 27.3)).toBe(0.8);
    expect(yAt('lm_greenland_303', 0, 23.0)).toBe(2.17);
    expect(yAt('lm_greenland_303', 2.5, 23.0)).toBe(2.1);
  });

  it('replaces the entrance stair solid with cheek walls', () => {
    const cols = landmarkColliders('lm_greenland_303', 0, 0);
    expect(circleOverlaps(0, 26.5, 0.45, cols, 0.5)).toBe(false);
    expect(circleOverlaps(12.7, 26.1, 0.45, cols, 0.5)).toBe(true);
  });
});
