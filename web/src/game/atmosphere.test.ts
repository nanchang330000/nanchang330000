import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applySkyColors,
  ATMOSPHERE_PRESETS,
  buildHorizonHills,
  buildSkyDecor,
  nextTimeOfDay,
  normalizeTimeOfDay,
  snapShadowAnchor,
} from './atmosphere';

describe('atmosphere presets and helpers', () => {
  it('normalizes invalid values to day and cycles day -> dusk -> night -> day', () => {
    expect(normalizeTimeOfDay(undefined)).toBe('day');
    expect(normalizeTimeOfDay('noon')).toBe('day');
    expect(normalizeTimeOfDay('dusk')).toBe('dusk');
    expect(normalizeTimeOfDay('night')).toBe('night');
    expect(nextTimeOfDay('day')).toBe('dusk');
    expect(nextTimeOfDay('dusk')).toBe('night');
    expect(nextTimeOfDay('night')).toBe('day');
  });

  it('orders emissive and bloom intensity monotonically from day to night', () => {
    expect(ATMOSPHERE_PRESETS.day.buildingEmissive).toBe(0);
    expect(ATMOSPHERE_PRESETS.dusk.buildingEmissive).toBeGreaterThan(0);
    expect(ATMOSPHERE_PRESETS.night.buildingEmissive).toBeGreaterThan(ATMOSPHERE_PRESETS.dusk.buildingEmissive);
    expect(ATMOSPHERE_PRESETS.day.bloomStrength).toBe(0);
    expect(ATMOSPHERE_PRESETS.night.bloomStrength).toBeGreaterThan(ATMOSPHERE_PRESETS.dusk.bloomStrength);
    expect(ATMOSPHERE_PRESETS.day.bridgeStripVisible).toBe(false);
    expect(ATMOSPHERE_PRESETS.night.bridgeStripVisible).toBe(true);
  });

  it('updates sky vertex colors in place without replacing geometry', () => {
    const geo = new THREE.SphereGeometry(100, 12, 8);
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    applySkyColors(sky, ATMOSPHERE_PRESETS.day);
    const dayFirst = sky.geometry.attributes.color.getX(0);
    applySkyColors(sky, ATMOSPHERE_PRESETS.night);
    const nightFirst = sky.geometry.attributes.color.getX(0);
    expect(nightFirst).toBeLessThan(dayFirst);
    expect(sky.geometry).toBe(geo);
  });

  it('builds finite horizon hills ring and snaps shadow anchors', () => {
    const hills = buildHorizonHills(4400, 3600);
    const pos = hills.geometry.attributes.position;
    expect(pos.count).toBeGreaterThan(100);
    let maxY = 0;
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(maxY).toBeGreaterThan(100);
    expect(snapShadowAnchor(103.4, 207.9, 2)).toEqual([104, 208]);
  });

  it('toggles sky clouds, stars and moon across day, dusk and night', () => {
    const decor = buildSkyDecor();
    decor.applyTimeOfDay('day');
    expect(decor.clouds.visible).toBe(true);
    expect(decor.stars.visible).toBe(false);
    expect(decor.moon.visible).toBe(false);

    decor.applyTimeOfDay('night');
    expect(decor.stars.visible).toBe(true);
    expect(decor.moon.visible).toBe(true);
    const cam = new THREE.Vector3(120, 10, 340);
    decor.update(2.5, cam);
    expect(decor.group.position.x).toBe(120);
    expect(decor.clouds.rotation.y).toBeGreaterThan(0);
    decor.dispose();
  });
});
