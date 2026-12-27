import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Manifest } from './contentTypes';
import {
  buildNavGraph, computeNavRoute, evaluateNavGuidance,
  formatNavDist, formatNavEta, OFF_ROUTE_M,
} from './navigation';

function makeSyntheticManifest(): Manifest {
  return {
    schema_version: 1,
    world_version: 't',
    content_version: 't',
    generated_at: '',
    source: 'test',
    tile_size_m: 800,
    grid: { cols: 1, rows: 1 },
    world_span_m: 1000,
    budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 },
    tiles: [],
    roads: [
      { class: 'arterial', width: 16, points: [[0, 0], [100, 0], [200, 0]] },
      { class: 'arterial', width: 16, points: [[200, 0], [200, 100], [200, 200]] },
      { class: 'local', width: 8, points: [[100, 0], [100, 200], [200, 200]] },
    ],
    water: { river: { name: 'r', polygons: [] }, lakes: [] },
    bridges: [],
    landmarks: [],
    spawn: { id: 'test', x: 0, z: 0, yaw: 0 },
    allowed_ids: [],
    attribution: { osm: '', disclaimer: '' },
  };
}

describe('navigation engine', () => {
  it('routes along roads and extracts turn-by-turn Chinese steps', () => {
    const graph = buildNavGraph(makeSyntheticManifest());
    const route = computeNavRoute(graph, { x: 2, z: 2 }, { x: 198, z: 198 });
    expect(route.routed).toBe(true);
    expect(route.totalDist).toBeGreaterThan(380);
    expect(route.totalDist).toBeLessThan(430);
    expect(route.steps.some((s) => s.maneuver === 'left' || s.maneuver === 'right')).toBe(true);
    expect(route.steps[route.steps.length - 1].maneuver).toBe('arrive');

    const guide = evaluateNavGuidance(route, { x: 120, z: 0 }, Math.PI / 2);
    expect(guide.offRoute).toBe(false);
    expect(guide.headline).toMatch(/转|直行|到达/);
    expect(guide.aheadPoints.length).toBeGreaterThanOrEqual(2);
  });

  it('detects off-route drift beyond OFF_ROUTE_M and reports distance to the destination', () => {
    const graph = buildNavGraph(makeSyntheticManifest());
    const route = computeNavRoute(graph, { x: 0, z: 0 }, { x: 200, z: 200 });
    const far = evaluateNavGuidance(route, { x: 0, z: OFF_ROUTE_M + 25 }, 0);
    expect(far.offRoute).toBe(true);
    expect(far.headline).toContain('偏航');
    // Far off-route (e.g. right after a long teleport) the stale route projection must not
    // report a tiny remaining distance; it reports the distance to the destination instead.
    const dest = route.points[route.points.length - 1];
    expect(far.remainingDist).toBeCloseTo(Math.hypot(dest.x - 0, dest.z - (OFF_ROUTE_M + 25)), 4);
    expect(far.subline).toContain('正在重新规划路线');
    // A teleport 2 km away still reports a sensible distance instead of the stale tail.
    const teleported = evaluateNavGuidance(route, { x: -2000, z: -2000 }, 0);
    expect(teleported.offRoute).toBe(true);
    expect(teleported.remainingDist).toBeGreaterThan(2000);
  });

  it('formats distance and ETA concisely', () => {
    expect(formatNavDist(42)).toBe('42 m');
    expect(formatNavDist(346)).toBe('350 m');
    expect(formatNavDist(1620)).toBe('1.6 km');
    expect(formatNavEta(25)).toBe('约 1 分钟');
    expect(formatNavEta(300)).toBe('约 5 分钟');
  });

  it('routes cross-river trips in the real Nanchang manifest over a Ganjiang crossing', () => {
    const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
    if (!fs.existsSync(manifestPath)) return;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Manifest;
    const graph = buildNavGraph(manifest);
    // Honggutan spawn (west bank) -> Bayi Square (east bank)
    const route = computeNavRoute(graph, { x: 2029, z: 2212.8 }, { x: 6301.7, z: 3194.6 });
    expect(route.routed).toBe(true);
    expect(route.points.length).toBeGreaterThan(5);
    expect(route.crossings.length).toBeGreaterThanOrEqual(1);
    expect(route.totalDist).toBeGreaterThan(4200);
    expect(route.totalDist).toBeLessThan(9500);
  });
});
