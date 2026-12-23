import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildRoadIndex, buildShopfronts } from './shopfronts';
import type { Manifest, TileBuilding, TileDoc } from './contentTypes';

function flatManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 3, rows: 3 }, world_span_m: 2400, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [],
    roads: [{ class: 'arterial', width: 16, points: [[100, 900], [1300, 900]] }],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 1200, z: 1200, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('shopfront dressing', () => {
  it('puts a sign, awning or lanterns on the facade facing the nearest road', () => {
    const index = buildRoadIndex(flatManifest());
    const b: TileBuilding = { id: 1, x: 600, z: 925, w: 24, d: 12, h: 18, floors: 6, yaw: 0, ground: true };
    const geo = buildShopfronts([b], index);
    expect(geo).not.toBeNull();
    const pos = geo!.attributes.position;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    // road is north of the building (z = 900), so the shopfront must sit on the -z face
    expect(minZ).toBeLessThan(925 - 6);
    expect(minZ).toBeGreaterThan(925 - 6 - 4);
    expect(maxZ).toBeLessThanOrEqual(925);
    expect(minY).toBeGreaterThan(1.6);
    expect(maxY).toBeLessThan(8);
    expect(maxX - minX).toBeGreaterThan(5.5);
  });

  it('skips non-ground buildings, tiny sheds and buildings far from any road', () => {
    const index = buildRoadIndex(flatManifest());
    expect(buildShopfronts([{ id: 2, x: 600, z: 925, w: 24, d: 12, h: 18, yaw: 0 }], index)).toBeNull();
    expect(buildShopfronts([{ id: 3, x: 600, z: 925, w: 5, d: 5, h: 18, yaw: 0, ground: true }], index)).toBeNull();
    expect(buildShopfronts([{ id: 4, x: 600, z: 1300, w: 24, d: 12, h: 18, yaw: 0, ground: true }], index)).toBeNull();
  });

  it('is deterministic for the same tile input', () => {
    const index = buildRoadIndex(flatManifest());
    const buildings: TileBuilding[] = [
      { id: 10, x: 300, z: 922, w: 20, d: 14, h: 12, yaw: 0.2, ground: true },
      { id: 11, x: 900, z: 922, w: 30, d: 10, h: 24, yaw: -0.1, ground: true },
    ];
    const a = buildShopfronts(buildings, index)!;
    const b = buildShopfronts(buildings, index)!;
    expect(Array.from(a.attributes.position.array)).toEqual(Array.from(b.attributes.position.array));
    expect(Array.from(a.attributes.color.array)).toEqual(Array.from(b.attributes.color.array));
    expect(b.index!.count).toBe(a.index!.count);
  });

  it('mounts signs on the real polygon facade facing the road instead of the OBB face', () => {
    const index = buildRoadIndex(flatManifest());
    // L-shaped footprint recessed away from the road (z=900) on the left wing, flush at z=914 on the right.
    const lShape: TileBuilding = {
      id: 99, x: 600, z: 924, w: 30, d: 20, h: 15, yaw: 0, ground: true,
      foot: [[585, 924], [600, 924], [600, 914], [615, 914], [615, 934], [585, 934]],
    };
    const geo = buildShopfronts([lShape], index);
    expect(geo).not.toBeNull();
    const pos = geo!.attributes.position;
    let avgX = 0, minZ = Infinity;
    for (let i = 0; i < pos.count; i++) {
      avgX += pos.getX(i);
      minZ = Math.min(minZ, pos.getZ(i));
    }
    avgX /= pos.count;
    // Must hug the real right-wing front edge (x in 600..615, z ~ 914).
    expect(avgX).toBeGreaterThan(600);
    expect(minZ).toBeGreaterThan(912);
    expect(minZ).toBeLessThan(914.5);
  });
});

describe('ship world shopfronts', () => {
  const worldDir = path.resolve(process.cwd(), '../world-build');
  const manifestPath = path.join(worldDir, 'manifest.json');
  const tilePath = path.join(worldDir, 'tiles', 't_5_4.json');
  const hasWorld = fs.existsSync(manifestPath) && fs.existsSync(tilePath);

  it.skipIf(!hasWorld)('dresses a dense real tile without leaving the tile footprint', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const tile = JSON.parse(fs.readFileSync(tilePath, 'utf8')) as TileDoc & { bounds: { x0: number; z0: number; x1: number; z1: number } };
    const index = buildRoadIndex(manifest);
    const geo = buildShopfronts(tile.buildings, index);
    expect(geo).not.toBeNull();
    const pos = geo!.attributes.position;
    expect(pos.count).toBeGreaterThan(2000);
    const bounds = tile.bounds;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      expect(Number.isFinite(x) && Number.isFinite(z)).toBe(true);
      // buildings may straddle tile edges; allow one street's width of overhang
      expect(x).toBeGreaterThan(bounds.x0 - 40);
      expect(x).toBeLessThan(bounds.x1 + 40);
      expect(z).toBeGreaterThan(bounds.z0 - 40);
      expect(z).toBeLessThan(bounds.z1 + 40);
    }
    expect(geo!.index!.count % 6).toBe(0);
  });
});
