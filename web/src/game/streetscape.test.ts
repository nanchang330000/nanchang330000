import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildRoadRibbons, buildRoadSurfaces, makeLampPoleGeometry, makeStreetPropGeometries, makeTreePitGeometry,
  scatterLamps, scatterStreetProps, streetPropCollider,
} from './streetscape';
import { scatterTrees } from './scenery';
import { circleOverlaps, inWater, isNearRoad, resolveGroundMove, spanX, spanZ } from './worldMath';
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
  it('scatters deterministic lamps on both sides of an arterial and skips tunnels, bridges and narrow local roads', () => {
    const manifest = flatManifest();
    manifest.roads.push({ class: 'bridge', width: 14, points: [[200, 600], [1000, 600]] });
    const a = scatterLamps(manifest);
    const b = scatterLamps(manifest);
    expect(a).toEqual(b);
    const spots = [...a.values()].flat();
    expect(spots.length).toBeGreaterThan(8);
    expect(spots.some((s) => s.z < 1200)).toBe(true);
    expect(spots.some((s) => s.z > 1200)).toBe(true);
    // tunnel (z=200), bridge (z=600) and narrow local road (x=1200) must not get lamps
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
    const lampsOnRoad = spots.filter((s) => isNearRoad(s.x, s.z, manifest, 0.5));
    expect(lampsOnRoad.slice(0, 10)).toEqual([]);
  });

  it.skipIf(!hasWorld)('builds textured sidewalk, raised kerb and lane-marking geometry for the real road network', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const surfaces = buildRoadSurfaces(manifest);
    const sw = surfaces.sidewalk.geometry.attributes.position;
    const mk = surfaces.markings.geometry.attributes.position;
    const kb = surfaces.curbs.geometry.attributes.position;
    expect(sw.count).toBeGreaterThan(40000);
    expect(mk.count).toBeGreaterThan(20000);
    expect(kb.count).toBeGreaterThan(40000);
    expect(surfaces.sidewalk.geometry.attributes.uv).toBeTruthy();
    expect(surfaces.markings.geometry.attributes.color.count).toBe(mk.count);
    const allFinite = (arr: ArrayLike<number>, n: number): boolean => {
      for (let i = 0; i < n; i++) if (!Number.isFinite(arr[i])) return false;
      return true;
    };
    expect(allFinite(sw.array, sw.count * 3)).toBe(true);
    expect(allFinite(mk.array, mk.count * 3)).toBe(true);
    expect(allFinite(kb.array, kb.count * 3)).toBe(true);
    // raised kerbs and sidewalks stay above the carriageway, markings float just above it
    surfaces.curbs.geometry.computeBoundingBox();
    surfaces.sidewalk.geometry.computeBoundingBox();
    surfaces.markings.geometry.computeBoundingBox();
    expect(surfaces.curbs.geometry.boundingBox!.max.y).toBeCloseTo(0.158, 3);
    expect(surfaces.sidewalk.geometry.boundingBox!.max.y).toBeCloseTo(0.118, 3);
    // Paint sits ~50 mm above the 45 mm carriageway to keep depth precision from z-fighting on phones.
    expect(surfaces.markings.geometry.boundingBox!.min.y).toBeGreaterThan(0.09);
    expect(surfaces.sidewalk.matrixAutoUpdate).toBe(false);
    expect(surfaces.curbs.matrixAutoUpdate).toBe(false);
    expect(surfaces.markings.matrixAutoUpdate).toBe(false);
  });

  it.skipIf(!hasWorld)('lays every road ribbon with upward normals and world-scaled UVs', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const ribbons = buildRoadRibbons(manifest);
    // Underground tunnels are intentionally omitted so they do not render over plazas/parks.
    expect(Object.keys(ribbons).sort()).toEqual(['arterial', 'bridge', 'local']);
    let totalTris = 0;
    for (const [cls, geo] of Object.entries(ribbons)) {
      expect(geo.attributes.uv, cls).toBeTruthy();
      const nor = geo.attributes.normal;
      let minY = 1;
      for (let i = 1; i < nor.count * 3; i += 3) minY = Math.min(minY, nor.array[i]);
      expect(minY, `${cls} faces upward`).toBeGreaterThan(0.9);
      totalTris += (geo.index ? geo.index.count : nor.count) / 3;
    }
    expect(totalTris).toBeGreaterThan(20000);
  });
});

describe('road junctions', () => {
  it('clears lane paint and kerbs out of the junction box while keeping crossings and stop lines', () => {
    const manifest = flatManifest();
    manifest.roads = [
      { class: 'arterial', width: 16, points: [[-80, 0], [0, 0], [80, 0]] },
      { class: 'arterial', width: 14, points: [[0, -80], [0, 0], [0, 80]] },
    ];
    const surfaces = buildRoadSurfaces(manifest);
    const minRadius = (arr: ArrayLike<number>, n: number): number => {
      let min = Infinity;
      for (let i = 0; i < n; i += 3) min = Math.min(min, Math.hypot(arr[i], arr[i + 2]));
      return min;
    };
    const mk = surfaces.markings.geometry.attributes.position;
    const kb = surfaces.curbs.geometry.attributes.position;
    const sw = surfaces.sidewalk.geometry.attributes.position;
    expect(mk.count).toBeGreaterThan(200);
    expect(kb.count).toBeGreaterThan(50);
    // nearest crossing/stop paint sits outside the junction box; kerbs stop before the corner
    expect(minRadius(mk.array, mk.count * 3)).toBeGreaterThan(7.8);
    expect(minRadius(kb.array, kb.count * 3)).toBeGreaterThan(8.5);
    // the paved apron still covers the corner quadrants outside the carriageway
    const near = (arr: ArrayLike<number>, n: number, r: number): boolean => {
      for (let i = 0; i < n; i += 3) if (Math.hypot(arr[i], arr[i + 2]) < r) return true;
      return false;
    };
    expect(near(sw.array, sw.count * 3, 13)).toBe(true);
  });

  it('breaks raised kerbs where a narrow local street meets an arterial road and keeps bridge ribbons above surface roads', () => {
    const manifest = flatManifest();
    manifest.roads = [
      { class: 'arterial', width: 14, points: [[-80, 0], [0, 0], [80, 0]] },
      { class: 'local', width: 6, points: [[0, 0], [0, 60]] },
      { class: 'bridge', width: 8, points: [[120, -40], [120, 40]] },
    ];
    const surfaces = buildRoadSurfaces(manifest);
    const kb = surfaces.curbs.geometry.attributes.position;
    // The arterial kerb on the +z side (z = 7.02) must break around the mouth of the narrow local road (x = 0).
    let blockedMouth = false;
    for (let i = 0; i < kb.count * 3; i += 3) {
      const x = kb.array[i];
      const z = kb.array[i + 2];
      if (Math.abs(x) < 3.0 && z > 6.5 && z < 8.0) { blockedMouth = true; break; }
    }
    expect(blockedMouth).toBe(false);

    const ribbons = buildRoadRibbons(manifest);
    ribbons.arterial!.computeBoundingBox();
    ribbons.bridge!.computeBoundingBox();
    expect(ribbons.bridge!.boundingBox!.min.y).toBeGreaterThan(ribbons.arterial!.boundingBox!.max.y);
  });

  it('draws lane lines and crossings without directional arrows', () => {
    const manifest = flatManifest();
    manifest.roads = [{ class: 'arterial', width: 18, points: [[0, 0], [300, 0]] }];
    const surfaces = buildRoadSurfaces(manifest);
    const col = surfaces.markings.geometry.attributes.color;
    const allowed: [number, number, number][] = [[0.95, 0.93, 0.87], [0.97, 0.79, 0.25]];
    for (let i = 0; i < col.count; i++) {
      const rgb: [number, number, number] = [col.getX(i), col.getY(i), col.getZ(i)];
      const ok = allowed.some((a) => a.every((v, j) => Math.abs(v - rgb[j]) < 0.01));
      expect(ok, `unexpected marking color ${rgb.join(',')} at vertex ${i}`).toBe(true);
    }
    expect(col.count).toBeGreaterThan(100);
  });

  it('draws white lane dividers without yellow centrelines on one-way carriageways', () => {
    const manifest = flatManifest();
    manifest.roads = [{ class: 'arterial', width: 10.5, oneway: true, points: [[0, 0], [200, 0]] }];
    const surfaces = buildRoadSurfaces(manifest);
    const col = surfaces.markings.geometry.attributes.color;
    expect(col.count).toBeGreaterThan(40);
    for (let i = 0; i < col.count; i++) {
      expect(Math.abs(col.getX(i) - 0.95)).toBeLessThan(0.01);
      expect(Math.abs(col.getZ(i) - 0.87)).toBeLessThan(0.01);
    }
  });

  it('places zebra crossings outside wider crossing roads and limits stop lines to approaching lanes', () => {
    const manifest = flatManifest();
    // 10.5 m arterial (hw=5.25) meets an 18 m arterial (hw=9.0) at (0, 0).
    manifest.roads = [
      { class: 'arterial', width: 10.5, points: [[-80, 0], [0, 0], [80, 0]] },
      { class: 'arterial', width: 18, points: [[0, -80], [0, 0], [0, 80]] },
    ];
    const surfaces = buildRoadSurfaces(manifest);
    const pos = surfaces.markings.geometry.attributes.position;
    const idx = surfaces.markings.geometry.index!;
    const col = surfaces.markings.geometry.attributes.color;
    // Collect white quads on the +x arm of the 10.5 m road (|z| < 5.5, x > 0).
    const seenQuad = new Set<string>();
    let minZebraX = Infinity;
    let stopLineQuad: { minZ: number; maxZ: number; x: number } | null = null;
    for (let t = 0; t < idx.count; t += 6) {
      const v0 = idx.getX(t), v1 = idx.getX(t + 1), v2 = idx.getX(t + 2), v3 = idx.getX(t + 5);
      const key = `${v0},${v1},${v2},${v3}`;
      if (seenQuad.has(key)) continue;
      seenQuad.add(key);
      if (Math.abs(col.getX(v0) - 0.95) > 0.01) continue; // MARK_WHITE
      const xs = [pos.getX(v0), pos.getX(v1), pos.getX(v2), pos.getX(v3)];
      const zs = [pos.getZ(v0), pos.getZ(v1), pos.getZ(v2), pos.getZ(v3)];
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      if (minX <= 0 || maxZ - minZ > 6) continue;
      if (maxX - minX > 2.5 && maxZ - minZ < 1.0 && Math.abs((minZ + maxZ) / 2) < 5.0) {
        minZebraX = Math.min(minZebraX, minX);
      }
      // Transverse stop bar (thin in x, spans one direction only).
      if (maxX - minX < 0.6 && maxZ - minZ > 3.0 && minX > 9.0 && maxX < 18.0) {
        stopLineQuad = { minZ, maxZ, x: (minX + maxX) / 2 };
      }
    }
    // Crossing road edge is at x = 9.0; zebra bars must start outside it.
    expect(minZebraX).toBeGreaterThan(9.2);
    // Stop line on the +x arm serves traffic driving WEST (-x), whose right-hand lane is -z (< 0)!
    expect(stopLineQuad).toBeTruthy();
    expect(stopLineQuad!.maxZ).toBeLessThan(0);
  });

  it('does not paint zebra crossings at merge or split nodes', () => {
    const manifest = flatManifest();
    manifest.roads = [
      { class: 'arterial', width: 14, points: [[100, 500], [500, 500], [900, 500]] },
      { class: 'arterial', width: 14, points: [[500, 500], [700, 620]] },
    ];
    const surfaces = buildRoadSurfaces(manifest);
    const pos = surfaces.markings.geometry.attributes.position;
    // Zebra bars sit at y = 0.106 (above lane dashes at 0.100).
    const bars = Array.from({ length: pos.count }, (_, i) => pos.getY(i)).filter((y) => Math.abs(y - 0.106) < 0.0005).length;
    expect(bars).toBe(0);
  });

  it('returns kerb colliders on both sides of an arterial and blocks ground-level crossing', () => {
    const manifest = flatManifest();
    manifest.roads = [{ class: 'arterial', width: 18, points: [[200, 1200], [2200, 1200]] }];
    const surfaces = buildRoadSurfaces(manifest);
    const curbs = surfaces.curbColliders;
    expect(curbs.length).toBe(2);
    for (const c of curbs) {
      expect(c.shape).toBe('box');
      expect(c.h).toBeCloseTo(0.12);
      expect(c.d).toBeCloseTo(0.2);
      expect(c.w).toBeCloseTo(2000);
    }
    expect(curbs.filter((c) => c.z < 1200).length).toBe(1);
    expect(curbs.filter((c) => c.z > 1200).length).toBe(1);

    const blocked = resolveGroundMove(800, 1200, 800, 1213, 0.65, manifest, curbs);
    expect(blocked.z).toBeLessThan(1209.02 - 0.65 + 1e-6);
    expect(blocked.z).toBeGreaterThan(1200);
    expect(circleOverlaps(blocked.x, blocked.z, 0.65, curbs)).toBe(false);

    const jumped = resolveGroundMove(800, 1200, 800, 1213, 0.65, manifest, curbs, 0.3, 0.2);
    expect(jumped.z).toBeCloseTo(1213, 5);
    expect(jumped.blocked).toBe(false);
  });

  it('orients kerb colliders along a north-south road so the road-side edge blocks, not the long axis', () => {
    const manifest = flatManifest();
    manifest.roads = [{ class: 'arterial', width: 18, points: [[800, 200], [800, 2200]] }];
    const surfaces = buildRoadSurfaces(manifest);
    const curbs = surfaces.curbColliders;
    expect(curbs.length).toBe(2);
    const east = curbs.find((c) => c.x > 800)!;
    const west = curbs.find((c) => c.x < 800)!;
    expect(east.x).toBeCloseTo(809.12);
    expect(west.x).toBeCloseTo(790.88);
    expect(east.w).toBeCloseTo(2000);
    expect(east.d).toBeCloseTo(0.2);

    const blocked = resolveGroundMove(800, 800, 815, 800, 0.65, manifest, curbs);
    expect(blocked.x).toBeLessThan(809.02 - 0.65 + 1e-6);
    expect(blocked.x).toBeGreaterThan(800);
    expect(blocked.z).toBeCloseTo(800, 5);
    const jumped = resolveGroundMove(800, 800, 815, 800, 0.65, manifest, curbs, 0.3, 0.2);
    expect(jumped.x).toBeCloseTo(815, 5);
    expect(jumped.blocked).toBe(false);
  });

  it('breaks kerb colliders at junctions so ground-level crossing stays open', () => {
    const manifest = flatManifest();
    manifest.roads = [
      { class: 'arterial', width: 18, points: [[200, 1200], [2200, 1200]] },
      { class: 'local', width: 6, points: [[1200, 200], [1200, 2200]] },
    ];
    const surfaces = buildRoadSurfaces(manifest);
    const arterialCurbs = surfaces.curbColliders.filter((c) => Math.abs(Math.abs(c.z - 1200) - 9.12) < 0.02);
    expect(arterialCurbs.length).toBe(4);
    for (const c of arterialCurbs) {
      // each contiguous run ends before the ~4.4 m kerb gap around the crossing at x = 1200
      expect(Math.abs(1200 - c.x) - c.w / 2).toBeGreaterThanOrEqual(4.4 - 1e-3);
    }
    const across = resolveGroundMove(1200, 1200, 1200, 1213, 0.65, manifest, surfaces.curbColliders);
    expect(across.z).toBeCloseTo(1213, 5);
    expect(across.blocked).toBe(false);
  });

  it('keeps trees, lamps and street props out of crossing carriageways and parallel dual carriageways', () => {
    const manifest = flatManifest();
    manifest.roads = [
      { class: 'arterial', width: 16, points: [[100, 1200], [1100, 1200]] },
      // Parallel carriageway 14 m south: trees offset from the north road would land right inside it.
      { class: 'arterial', width: 16, points: [[100, 1214], [1100, 1214]] },
      // Crossing arterial.
      { class: 'arterial', width: 14, points: [[600, 200], [600, 2200]] },
    ];
    const trees = [...scatterTrees(manifest).values()].flat();
    const lamps = [...scatterLamps(manifest).values()].flat();
    const props = [...scatterStreetProps(manifest).values()].flat();
    expect(trees.length).toBeGreaterThan(4);
    expect(lamps.length).toBeGreaterThan(4);
    expect(props.length).toBeGreaterThan(2);
    for (const t of trees) expect(isNearRoad(t.x, t.z, manifest, 1.1), `tree at ${t.x},${t.z}`).toBe(false);
    for (const l of lamps) expect(isNearRoad(l.x, l.z, manifest, 0.5), `lamp at ${l.x},${l.z}`).toBe(false);
    for (const p of props) expect(isNearRoad(p.x, p.z, manifest, 0.6), `prop at ${p.x},${p.z}`).toBe(false);
  });
});

describe('street furniture', () => {
  const content = readContent();
  const worldDir = path.resolve(process.cwd(), '../world-build');
  const manifestPath = path.join(worldDir, 'manifest.json');
  const hasWorld = fs.existsSync(manifestPath);

  it('scatters deterministic benches, planters and bins along flat-manifest roads only', () => {
    const manifest = flatManifest();
    const a = scatterStreetProps(manifest);
    const b = scatterStreetProps(manifest);
    expect(a).toEqual(b);
    const spots = [...a.values()].flat();
    expect(spots.length).toBeGreaterThan(2);
    for (const p of spots) {
      expect(['bench', 'planter', 'bin']).toContain(p.kind);
      expect(Math.abs(p.z - 1200), 'sits on the arterial, not tunnel/local').toBeGreaterThan(8);
      expect(Math.abs(p.z - 1200)).toBeLessThan(13);
      expect(Number.isFinite(p.yaw) && p.w > 0 && p.d > 0 && p.h > 0).toBe(true);
      const c = streetPropCollider(p);
      expect(c.shape).toBe('box');
      expect(c.w).toBe(p.w);
      expect(c.yaw).toBe(p.yaw);
    }
  });

  it.skipIf(!hasWorld)('spreads street furniture over the city clear of water, lamps, trees and the spawn', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const map = scatterStreetProps(manifest, content);
    const spots = [...map.values()].flat();
    expect(spots.length).toBeGreaterThan(300);
    const kinds = new Set(spots.map((p) => p.kind));
    expect(kinds).toEqual(new Set(['bench', 'planter', 'bin']));
    const maxX = spanX(manifest);
    const maxZ = spanZ(manifest);
    for (const [, list] of map) expect(list.length).toBeLessThanOrEqual(26);
    const spawn = content.apartments[0].spawn;
    for (const p of spots) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.z).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(maxX);
      expect(p.z).toBeLessThan(maxZ);
      expect(inWater(p.x, p.z, manifest), `prop in water ${p.x},${p.z}`).toBe(false);
      expect(Math.hypot(p.x - spawn.x, p.z - spawn.z), 'prop on spawn').toBeGreaterThan(12);
    }
    // no prop lands within collision range of a street tree or lamp
    const trees = [...scatterTrees(manifest).values()].flat();
    const lamps = [...scatterLamps(manifest, content).values()].flat();
    for (const p of spots.slice(0, 400)) {
      expect(trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 1.2), `prop ${p.x},${p.z} on tree`).toBe(false);
      expect(lamps.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < 1.2), `prop ${p.x},${p.z} on lamp`).toBe(false);
    }
    const propsOnRoad = spots.filter((p) => isNearRoad(p.x, p.z, manifest, 0.6));
    expect(propsOnRoad.slice(0, 10)).toEqual([]);
  });

  it.skipIf(!hasWorld)('reuses precomputed trees and lamps with identical output', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const trees = scatterTrees(manifest);
    const lamps = scatterLamps(manifest, content);
    const reused = scatterStreetProps(manifest, content, { trees, lamps });
    const fresh = scatterStreetProps(manifest, content);
    expect([...reused.entries()]).toEqual([...fresh.entries()]);
  });

  it('builds deterministic vertex-coloured geometry within the instancing triangle budget', () => {
    const lampA = makeLampPoleGeometry();
    const lampB = makeLampPoleGeometry();
    expect(lampA.attributes.position.count).toBe(lampB.attributes.position.count);
    expect(lampA.attributes.color).toBeTruthy();
    const tris = (g: { index: { count: number } | null; attributes: { position?: { count: number } } }): number =>
      (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
    expect(tris(lampA)).toBeGreaterThan(150);
    expect(tris(lampA)).toBeLessThan(420);
    const a = makeStreetPropGeometries();
    const b = makeStreetPropGeometries();
    expect(Object.keys(a).sort()).toEqual(['bench', 'bin', 'planter']);
    for (const kind of ['bench', 'bin', 'planter'] as const) {
      expect(a[kind].attributes.color, kind).toBeTruthy();
      expect(a[kind].attributes.position.count, kind).toBe(b[kind].attributes.position.count);
      expect(tris(a[kind]), kind).toBeGreaterThan(60);
    }
    expect(tris(a.bench)).toBeLessThan(500);
    expect(tris(a.planter)).toBeLessThan(1500);
    expect(tris(a.bin)).toBeLessThan(200);
    const pit = makeTreePitGeometry();
    expect(pit.attributes.color).toBeTruthy();
    expect(tris(pit)).toBeGreaterThan(80);
    expect(tris(pit)).toBeLessThan(240);
  });
});
