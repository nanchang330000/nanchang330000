import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildRoadSurfaces, scatterLamps } from './streetscape';
import { inWater, spanX, spanZ } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

function flatManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 3, rows: 3 }, world_span_m: 2400, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [],
    roads: [
      { class: 'arterial', width: 18, points: [[200, 1200], [2200, 1200]] },
      { class: 'local', width: 6, points: [[1200, 200], [1200, 2200]] },
      { class: 'tunnel', width: 14, points: [[200, 200], [1000, 200]] },
    ],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 1200, z: 1200, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('street lamps', () => {
  it('scatters deterministic lamps on both sides of an arterial and skips tunnels and narrow local roads', () => {
    const manifest = flatManifest();
    const a = scatterLamps(manifest);
    const b = scatterLamps(manifest);
    expect(a).toEqual(b);
    const spots = [...a.values()].flat();
    expect(spots.length).toBeGreaterThan(8);
    expect(spots.some((s) => s.z < 1200)).toBe(true);
    expect(spots.some((s) => s.z > 1200)).toBe(true);
    // tunnel runs along z=200 and the narrow local road along x=1200 must not get lamps
    expect(spots.every((s) => s.z > 1100)).toBe(true);
    expect(spots.every((s) => Math.abs(s.x - 1200) > 4 || Math.abs(s.z - 1200) < 4)).toBe(true);
    // every arm must extend toward the arterial centreline at z = 1200
    for (const s of spots) {
      expect((1200 - s.z) * -Math.sin(s.yaw), `arm direction at ${s.x},${s.z}`).toBeGreaterThan(0);
    }
  });

  it('never puts a lamp in water or within 12 m of the apartment spawn', () => {
    const manifest = flatManifest();
    manifest.water.lakes.push({ name: 'test', polygon: [[1500, 1050], [1900, 1050], [1900, 1350], [1500, 1350]] });
    const spots = [...scatterLamps(manifest).values()].flat();
    expect(spots.length).toBeGreaterThan(0);
    for (const s of spots) {
      expect(inWater(s.x, s.z, manifest), `${s.x},${s.z}`).toBe(false);
      expect(Math.hypot(s.x - 1200, s.z - 1200)).toBeGreaterThan(12);
    }
  });
});

describe('ship world streetscape', () => {
  const content = readContent();
  const worldDir = path.resolve(process.cwd(), '../world-build');
  const manifestPath = path.join(worldDir, 'manifest.json');
  const hasWorld = fs.existsSync(manifestPath);

  it.skipIf(!hasWorld)('places lamps across the real city, away from POIs and water, inside grid bounds', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const map = scatterLamps(manifest, content);
    const spots = [...map.values()].flat();
    expect(spots.length).toBeGreaterThan(500);
    expect(spots.length).toBeLessThan(12000);
    const maxX = spanX(manifest);
    const maxZ = spanZ(manifest);
    for (const s of spots) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.z).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(maxX);
      expect(s.z).toBeLessThan(maxZ);
      expect(Number.isFinite(s.yaw)).toBe(true);
      expect(inWater(s.x, s.z, manifest), `lamp in water ${s.x},${s.z}`).toBe(false);
    }
    for (const [, list] of map) expect(list.length).toBeLessThanOrEqual(80);
    const spawn = content.apartments[0].spawn;
    for (const s of spots) {
      expect(Math.hypot(s.x - spawn.x, s.z - spawn.z), 'lamp on spawn').toBeGreaterThan(12);
    }
    for (const m of content.night_markets) {
      for (const s of spots) {
        expect(Math.hypot(s.x - (m.pos.x + 1.6), s.z - m.pos.z), `lamp at ${m.id}`).toBeGreaterThan(12);
      }
    }
  });

  it.skipIf(!hasWorld)('builds sidewalk and lane-marking geometry for the real road network', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const surfaces = buildRoadSurfaces(manifest);
    const sw = surfaces.sidewalk.geometry.attributes.position;
    const mk = surfaces.markings.geometry.attributes.position;
    expect(sw.count).toBeGreaterThan(20000);
    expect(mk.count).toBeGreaterThan(4000);
    for (let i = 0; i < sw.count * 3; i++) expect(Number.isFinite(sw.array[i])).toBe(true);
    for (let i = 0; i < mk.count * 3; i++) expect(Number.isFinite(mk.array[i])).toBe(true);
    expect(surfaces.sidewalk.matrixAutoUpdate).toBe(false);
    expect(surfaces.markings.matrixAutoUpdate).toBe(false);
  });
});
