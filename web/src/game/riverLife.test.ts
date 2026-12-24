import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import {
  BIRD_FLOCK_DEFS, birdPoseAt, boatPoseAt, buildRiverLife, RIVER_ROUTE_DEFS, resolveBirdFlock, resolveRiverRoute, waterSpanAt,
} from './riverLife';
import { inWater } from './worldMath';
import type { Manifest } from './contentTypes';

const worldPath = path.resolve(process.cwd(), '../world-build/manifest.json');
const hasWorld = fs.existsSync(worldPath);

function flatManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 2, rows: 2 }, world_span_m: 1000, world_span_x_m: 1000, world_span_z_m: 1000, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 500, z: 500, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('river life routes', () => {
  it('handles manifests without river polygons gracefully', () => {
    const m = flatManifest();
    expect(waterSpanAt(m, 2000)).toBeNull();
    expect(resolveRiverRoute(m, RIVER_ROUTE_DEFS[0])).toBeNull();
    expect(resolveBirdFlock(m, BIRD_FLOCK_DEFS[0])).toBeNull();
  });

  it.skipIf(!hasWorld)('keeps every boat and bird loop inside the real Ganjiang river', () => {
    const manifest = JSON.parse(fs.readFileSync(worldPath, 'utf8')) as Manifest;
    for (const def of RIVER_ROUTE_DEFS) {
      const route = resolveRiverRoute(manifest, def);
      expect(route, def.id).toBeTruthy();
      if (!route) continue;
      expect(route.rx).toBeGreaterThan(20);
      expect(route.speed).toBeGreaterThan(0.005);
      for (let i = 0; i < 48; i++) {
        const p = boatPoseAt(route, i * 5.5);
        expect(inWater(p.x, p.z, manifest), `${def.id} leaves water at t=${i * 5.5}`).toBe(true);
        expect(Math.abs(p.bob)).toBeLessThan(0.2);
        expect(Number.isFinite(p.yaw)).toBe(true);
      }
      expect(boatPoseAt(route, 12)).toEqual(boatPoseAt(route, 12));
    }
    for (const def of BIRD_FLOCK_DEFS) {
      const flock = resolveBirdFlock(manifest, def);
      expect(flock, def.id).toBeTruthy();
      if (!flock) continue;
      expect(flock.height).toBeGreaterThanOrEqual(20);
      for (let step = 0; step < 8; step++) {
        for (let i = 0; i < flock.count; i++) {
          const p = birdPoseAt(flock, i, step * 4.5);
          expect(inWater(p.x, p.z, manifest), `${def.id} bird ${i} over land`).toBe(true);
          expect(p.y).toBeGreaterThan(18);
          expect(p.y).toBeLessThan(45);
          expect(Math.abs(p.flap)).toBeLessThanOrEqual(0.6);
        }
      }
    }
  });
});

function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) count++;
  });
  return count;
}

describe('river life batching', () => {
  it.skipIf(!hasWorld)('batches static boat and bird parts while keeping animation live', () => {
    const manifest = JSON.parse(fs.readFileSync(worldPath, 'utf8')) as Manifest;
    const life = buildRiverLife(manifest);
    const root = life.group;

    const meshCount = countMeshes(root);
    expect(meshCount).toBeLessThanOrEqual(80);

    const expectedBoats = RIVER_ROUTE_DEFS.filter((def) => resolveRiverRoute(manifest, def) !== null).length;
    const expectedBirds = BIRD_FLOCK_DEFS.reduce((sum, def) => {
      const flock = resolveBirdFlock(manifest, def);
      return sum + (flock ? flock.count : 0);
    }, 0);
    expect(expectedBoats).toBe(RIVER_ROUTE_DEFS.length);
    expect(expectedBirds).toBe(17);

    const isGroup = (o: THREE.Object3D): o is THREE.Group => (o as THREE.Group).isGroup === true;
    const birdParents = root.children.filter((c) => c.children.some(isGroup));
    const boatGroups = root.children.filter((c) => !c.children.some(isGroup));
    expect(boatGroups).toHaveLength(expectedBoats);
    expect(birdParents).toHaveLength(expectedBirds);

    // Every bird keeps two live wing pivot groups, each holding a wing mesh.
    for (const bird of birdParents) {
      const pivots = bird.children.filter(isGroup) as THREE.Group[];
      expect(pivots).toHaveLength(2);
      for (const pivot of pivots) {
        const wingMeshes = pivot.children.filter((c) => (c as THREE.Mesh).isMesh);
        expect(wingMeshes.length).toBeGreaterThan(0);
      }
    }

    const boatBefore = boatGroups.map((b) => ({
      pos: b.position.clone(),
      rotY: b.rotation.y,
      rotX: b.rotation.x,
    }));
    const wingBefore = birdParents.map((b) => {
      const pivots = b.children.filter(isGroup) as THREE.Group[];
      return [pivots[0].rotation.x, pivots[1].rotation.x];
    });

    expect(() => life.update(5)).not.toThrow();

    boatGroups.forEach((boat, i) => {
      expect(boat.position.equals(boatBefore[i].pos)).toBe(false);
      expect(boat.rotation.y).not.toBe(boatBefore[i].rotY);
      expect(boat.rotation.x).not.toBe(boatBefore[i].rotX);
    });
    birdParents.forEach((bird, i) => {
      const pivots = bird.children.filter(isGroup) as THREE.Group[];
      expect(pivots[0].rotation.x).not.toBe(wingBefore[i][0]);
      expect(pivots[1].rotation.x).not.toBe(wingBefore[i][1]);
      expect(pivots[0].rotation.x).toBeCloseTo(-pivots[1].rotation.x);
    });
  });
});
