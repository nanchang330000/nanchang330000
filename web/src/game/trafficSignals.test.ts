import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildTrafficSignalSystem, collectSignalJunctions, SIGNAL_CYCLE_S, signalLightAt,
} from './trafficSignals';
import { buildRoadGraph, stepTrafficCars, type TrafficCar } from './traffic';
import type { Manifest } from './contentTypes';

function crossManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 2, rows: 2 }, world_span_m: 1600, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [],
    roads: [
      { class: 'arterial', width: 14, points: [[100, 400], [400, 400], [700, 400]] },
      { class: 'arterial', width: 14, points: [[400, 100], [400, 400], [400, 700]] },
    ],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 400, z: 400, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('traffic signal state machine', () => {
  it('never lets perpendicular axes show green or yellow simultaneously and includes all-red clearance', () => {
    const j = { offsetS: 7.3 };
    let allRedTicks = 0;
    for (let t = 0; t < SIGNAL_CYCLE_S; t += 0.25) {
      const ew = signalLightAt(j, t, 0);
      const ns = signalLightAt(j, t, 1);
      expect(ew !== 'red' && ns !== 'red').toBe(false);
      if (ew === 'red' && ns === 'red') allRedTicks++;
    }
    expect(allRedTicks).toBeGreaterThanOrEqual(4);
  });

  it('collects 4-way arterial signals and skips departure-only one-way arms', () => {
    const m = crossManifest();
    const jns = collectSignalJunctions(m);
    expect(jns.length).toBe(1);
    expect(jns[0].arms.length).toBe(4);
    for (const a of jns[0].arms) {
      // Pole stands outside the carriageway near the stop line facing oncoming traffic (+ux, +uz).
      expect(Math.hypot(a.x - 400, a.z - 400)).toBeGreaterThan(12);
      expect(Math.sin(a.yaw)).toBeCloseTo(a.ux, 4);
      expect(Math.cos(a.yaw)).toBeCloseTo(a.uz, 4);
    }

    m.roads[0].oneway = true;
    const onewayJns = collectSignalJunctions(m);
    expect(onewayJns[0].arms.length).toBe(3); // west-entering + north + south; east-departing skipped
  });

  it('stops approaching cars at red signals, resumes on green, and queues without overlapping', () => {
    const m = crossManifest();
    const graph = buildRoadGraph(m);
    const ewEdge = graph.edges.find((e) => e.fromNode === '50,200' && e.toNode === '200,200')!;
    expect(ewEdge.signalEnd).not.toBeNull();
    const j = ewEdge.signalEnd!;
    // Force EW to start RED (elapsed = 0, offsetS = 20 -> local t = 20, EW is red during 17..36).
    j.offsetS = 20;
    const stopS = ewEdge.totalLen - (j.maxHalf + 5.2);

    const lead: TrafficCar = {
      route: ewEdge, edgeId: ewEdge.edgeId, s: stopS - 18, dist0: stopS - 18,
      cruiseSpeed: 12, speed: 12, dir: 1, laneOffset: ewEdge.lanes[0],
      color: 0xffffff, scale: 1, turnCount: 0, seed: 0.2, x: 0, z: 0, yaw: 0,
    };
    const follower: TrafficCar = {
      ...lead, s: stopS - 29, dist0: stopS - 29, seed: 0.5,
    };
    const cars = [lead, follower];
    for (let t = 0; t < 5; t += 0.1) stepTrafficCars(cars, graph, t, 0.1);
    expect(lead.speed).toBeLessThan(0.5);
    expect(lead.s).toBeLessThanOrEqual(stopS);
    expect(lead.s - follower.s).toBeGreaterThanOrEqual(5.5);
    expect(follower.speed).toBeLessThan(0.5);

    // Advance into EW green phase (offsetS = 0 -> green at t = 0..14).
    j.offsetS = 0;
    const beforeX = lead.x;
    const beforeZ = lead.z;
    for (let t = 0; t < 4; t += 0.1) stepTrafficCars(cars, graph, t, 0.1);
    expect(Math.hypot(lead.x - beforeX, lead.z - beforeZ)).toBeGreaterThan(15);
    expect(lead.turnCount).toBeGreaterThanOrEqual(1);
    expect(follower.speed).toBeGreaterThan(5);
  });

  it('transitions cars continuously across connected intersection edges without teleporting', () => {
    const m = crossManifest();
    const graph = buildRoadGraph(m);
    const ewEdge = graph.edges.find((e) => e.fromNode === '50,200' && e.toNode === '200,200')!;
    ewEdge.signalEnd!.offsetS = 0; // green
    const car: TrafficCar = {
      route: ewEdge, edgeId: ewEdge.edgeId, s: ewEdge.totalLen - 8, dist0: ewEdge.totalLen - 8,
      cruiseSpeed: 14, speed: 14, dir: 1, laneOffset: ewEdge.lanes[0],
      color: 0xffffff, scale: 1, turnCount: 0, seed: 0.3, x: 0, z: 0, yaw: 0,
    };
    const startEdge = car.edgeId;
    for (let t = 0; t < 2; t += 0.1) stepTrafficCars([car], graph, t, 0.1);
    expect(car.edgeId).not.toBe(startEdge);
    expect(car.turnCount).toBe(1);
    // Position remains just past the junction (400, 400), never jumping back to (100, 400).
    expect(Math.hypot(car.x - 400, car.z - 400)).toBeLessThan(35);
  });
});

describe('ship world traffic signals', () => {
  const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
  const hasWorld = fs.existsSync(manifestPath);

  it.skipIf(!hasWorld)('builds instanced signals in 5 draw calls for major arterial crossings', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const sys = buildTrafficSignalSystem(manifest);
    expect(sys).not.toBeNull();
    expect(sys!.group.children.length).toBe(5);
    expect(sys!.junctions.length).toBeGreaterThan(100);
    expect(sys!.poleCount).toBeGreaterThan(300);
    const sample = sys!.junctions[0].arms[0];
    expect(sys!.collidersNear(sample.x, sample.z, 2).length).toBeGreaterThanOrEqual(1);
    sys!.update(20);
    sys!.dispose();
  });
});
