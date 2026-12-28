import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  clampMapCenter, collectMapPois, createMapTransform, distanceTo, formatDistance,
  hitTestPoi, MAP_FILTERS, poiGlyph, resolveTeleportTarget, sortPoisByDistance, stationDisplayName,
} from './mapModel';
import { landmarkColliders } from './collision';
import { canStand, circleOverlaps, inWater, isNearRoad, onCrossing } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

function readRealManifest(): Manifest {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../world-build/manifest.json'), 'utf8')) as Manifest;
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
    expect(stationDisplayName('南昌站')).toBe('南昌站');
    expect(stationDisplayName('滕王阁')).toBe('滕王阁站');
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

  const hasWorld = fs.existsSync(path.resolve(process.cwd(), '../world-build/manifest.json'));

  describe.skipIf(!hasWorld)('resolveTeleportTarget with real world data', () => {
    const manifest = hasWorld ? readRealManifest() : flatManifest();

    it('lands every landmark near its approach, on standable ground outside landmark colliders', () => {
      const pois = collectMapPois(content, 'landmark', manifest);
      expect(pois.length).toBeGreaterThanOrEqual(12);
      for (const poi of pois) {
        const t = resolveTeleportTarget(poi, { manifest, content });
        expect(Number.isFinite(t.x) && Number.isFinite(t.z), poi.id).toBe(true);
        expect(Math.round(t.x * 10) / 10, poi.id).toBe(t.x);
        expect(Math.round(t.z * 10) / 10, poi.id).toBe(t.z);
        expect(canStand(t.x, t.z, manifest), poi.id).toBe(true);
        const ownColliders = landmarkColliders(poi.id, poi.x, poi.z);
        expect(circleOverlaps(t.x, t.z, 1.2, ownColliders), poi.id).toBe(false);
        expect(distanceTo(t.x, t.z, { x: poi.x, z: poi.z }), poi.id).toBeLessThanOrEqual(100);
      }
    });

    it('resolves every map POI to standable land and respects isBlocked predicates', () => {
      const pois = collectMapPois(content, 'all', manifest);
      expect(pois.length).toBeGreaterThan(40);
      for (const poi of pois) {
        const first = resolveTeleportTarget(poi, { manifest, content });
        const blocked: { x: number; z: number }[] = [];
        const t = resolveTeleportTarget(poi, {
          manifest, content,
          isBlocked: (x, z) => {
            if (blocked.length < 5 && !blocked.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2)) {
              blocked.push({ x, z });
            }
            return blocked.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2);
          },
        });
        expect(Number.isFinite(t.x) && Number.isFinite(t.z), poi.id).toBe(true);
        expect(canStand(t.x, t.z, manifest), poi.id).toBe(true);
        expect(blocked.length, poi.id).toBe(5);
        expect(blocked.some((p) => Math.hypot(p.x - t.x, p.z - t.z) < 1.2), poi.id).toBe(false);
        expect(Math.hypot(first.x - t.x, first.z - t.z), poi.id).toBeGreaterThan(1);
      }
    });

    it('lands early-stall teleports inside their 7 m interaction radius', () => {
      const stalls = collectMapPois(content, 'food', manifest).filter((p) => p.kindLabel === '过早摊');
      expect(stalls.length).toBeGreaterThanOrEqual(3);
      for (const poi of stalls) {
        const t = resolveTeleportTarget(poi, { manifest, content });
        expect(distanceTo(t.x, t.z, { x: poi.x, z: poi.z }), poi.id).toBeLessThanOrEqual(7);
        expect(canStand(t.x, t.z, manifest), poi.id).toBe(true);
      }
    });

    it('lands bridge POIs on dry land away from bridge decks, roads and water', () => {
      const bridges = collectMapPois(content, 'bridge', manifest);
      expect(bridges.length).toBeGreaterThanOrEqual(4);
      for (const poi of bridges) {
        const t = resolveTeleportTarget(poi, { manifest, content, player: { x: poi.x - 500, z: poi.z } });
        expect(canStand(t.x, t.z, manifest), poi.id).toBe(true);
        expect(inWater(t.x, t.z, manifest), poi.id).toBe(false);
        expect(onCrossing(t.x, t.z, manifest), poi.id).toBe(false);
        expect(isNearRoad(t.x, t.z, manifest, 1.5), poi.id).toBe(false);
        const b = manifest.bridges.find((br) => br.id === poi.id)!;
        const endDist = Math.min(
          distanceTo(t.x, t.z, { x: b.x1, z: b.z1 }),
          distanceTo(t.x, t.z, { x: b.x2, z: b.z2 }),
        );
        expect(endDist, poi.id).toBeLessThanOrEqual(400);
      }
    });

    it('keeps resolved landing points within the server 500 m validation radius', () => {
      const segmentDist = (px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number => {
        const dx = x2 - x1;
        const dz = z2 - z1;
        const l2 = dx * dx + dz * dz;
        if (l2 === 0) return Math.hypot(px - x1, pz - z1);
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / l2));
        return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
      };
      const pois = collectMapPois(content, 'all', manifest);
      expect(pois.length).toBeGreaterThan(40);
      for (const poi of pois) {
        const t = resolveTeleportTarget(poi, { manifest, content });
        if (poi.kind === 'bridge') {
          const b = manifest.bridges.find((br) => br.id === poi.id);
          expect(b, poi.id).toBeTruthy();
          expect(segmentDist(t.x, t.z, b!.x1, b!.z1, b!.x2, b!.z2), poi.id).toBeLessThanOrEqual(500);
        } else {
          expect(Math.hypot(t.x - poi.x, t.z - poi.z), poi.id).toBeLessThanOrEqual(500);
        }
      }
    });
  });
});
