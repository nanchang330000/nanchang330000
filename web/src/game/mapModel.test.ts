import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  clampMapCenter, collectMapPois, createMapTransform, distanceTo, formatDistance,
  hitTestPoi, MAP_FILTERS, poiGlyph, sortPoisByDistance,
} from './mapModel';
import type { ContentPack, Manifest } from './contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

function flatManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 11, rows: 9 }, world_span_m: 8900, world_span_x_m: 8800, world_span_z_m: 7200, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 2029, z: 2212.8, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('map model', () => {
  const content = readContent();

  it('collects every POI category once and fixes station suffixes', () => {
    const all = collectMapPois(content, 'all');
    expect(all.length).toBeGreaterThanOrEqual(45);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const t of MAP_FILTERS) {
      const list = collectMapPois(content, t.id);
      expect(list.length, t.id).toBeGreaterThan(0);
      for (const p of list) expect(p.kindLabel.length).toBeGreaterThan(0);
    }
    const metro = collectMapPois(content, 'metro');
    expect(metro.some((p) => p.name === '南昌站')).toBe(true);
    for (const p of metro) expect(p.name.endsWith('站站')).toBe(false);
    const bridges = collectMapPois(content, 'bridge');
    expect(bridges.length).toBe(content.crossings.length);
    expect(bridges.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);
    const landmarks = collectMapPois(content, 'landmark');
    expect(landmarks.every((p) => poiGlyph(p).length === 1)).toBe(true);
    expect(poiGlyph(landmarks.find((p) => p.id === 'lm_tengwangge')!)).toBe('阁');
    expect(poiGlyph(landmarks.find((p) => p.id === 'lm_qiushui_square')!)).toBe('泉');
    const fishing = collectMapPois(content, 'fishing');
    expect(fishing.length).toBe(3);
    expect(fishing.every((p) => p.kindLabel === '夜钓' && poiGlyph(p) === '钓')).toBe(true);
    const riddle = collectMapPois(content, 'riddle');
    expect(riddle.length).toBe(1);
    expect(riddle[0].kindLabel).toBe('灯谜');
    expect(poiGlyph(riddle[0])).toBe('谜');
  });

  it('sorts by distance to the player and formats distances', () => {
    const spawn = { x: content.apartments[0].spawn.x, z: content.apartments[0].spawn.z };
    const sorted = sortPoisByDistance(collectMapPois(content, 'all'), spawn);
    for (let i = 1; i < sorted.length; i++) {
      expect(distanceTo(sorted[i].x, sorted[i].z, spawn)).toBeGreaterThanOrEqual(distanceTo(sorted[i - 1].x, sorted[i - 1].z, spawn));
    }
    expect(formatDistance(87)).toBe('90 m');
    expect(formatDistance(940)).toBe('940 m');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(12340)).toBe('12 km');
  });

  it('fits the world inside the padded canvas and round-trips coordinates', () => {
    const m = flatManifest();
    const tf = createMapTransform(m, 640, 520, 1, { x: 4400, z: 3600 }, 14);
    const tl = { x: tf.sx(0), y: tf.sy(0) };
    const br = { x: tf.sx(8800), y: tf.sy(7200) };
    expect(tl.x).toBeGreaterThanOrEqual(13.9);
    expect(tl.y).toBeGreaterThanOrEqual(13.9);
    expect(br.x).toBeLessThanOrEqual(640 - 13.9);
    expect(br.y).toBeLessThanOrEqual(520 - 13.9);
    expect(tf.wx(tf.sx(1234))).toBeCloseTo(1234, 6);
    expect(tf.wz(tf.sy(5678))).toBeCloseTo(5678, 6);
  });

  it('clamps panning at zoom 1 and at deeper zooms', () => {
    expect(clampMapCenter(10, 10, 8800, 7200, 1, 640, 520, 14)).toEqual({ x: 4400, z: 3600 });
    const clamped = clampMapCenter(-9999, 99999, 8800, 7200, 3, 640, 520, 14);
    expect(clamped.x).toBeGreaterThan(0);
    expect(clamped.x).toBeLessThan(8800);
    expect(clamped.z).toBeGreaterThan(0);
    expect(clamped.z).toBeLessThan(7200);
    const tf = createMapTransform(flatManifest(), 640, 520, 3, clamped, 14);
    expect(tf.sx(clamped.x)).toBeCloseTo(320, 5);
    expect(tf.sy(clamped.z)).toBeCloseTo(260, 5);
  });

  it('hit-tests markers in screen space', () => {
    const m = flatManifest();
    const pois = collectMapPois(content, 'landmark', m);
    const tf = createMapTransform(m, 640, 520, 1, { x: 4400, z: 3600 }, 14);
    const first = pois[0];
    const hit = hitTestPoi(pois, tf.sx(first.x) + 4, tf.sy(first.z) - 3, tf, 15);
    expect(hit?.id).toBe(first.id);
    expect(hitTestPoi(pois, 5, 5, tf, 10)).toBeNull();
  });
});
