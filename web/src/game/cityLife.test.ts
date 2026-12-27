import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  advanceWalkerAngle, buildCityWalkers, WALKER_LOOPS, walkerPoseOnLoop,
} from './cityLife';
import { propColliders, landmarkColliders } from './collision';
import { scatterTrees } from './scenery';
import { scatterLamps, scatterStreetProps, streetPropCollider } from './streetscape';
import { circleOverlaps, inWater, resolveGroundMove, type BoxCollider, type Collider } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

const root = path.resolve(process.cwd(), '../world-build');
const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;

function flatManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 2, rows: 2 }, world_span_m: 1000, world_span_x_m: 1000, world_span_z_m: 1000, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 500, z: 500, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

function boxHit(x: number, z: number, r: number, b: { x: number; z: number; w: number; d: number; yaw?: number }): boolean {
  const c = Math.cos(b.yaw ?? 0);
  const s = Math.sin(b.yaw ?? 0);
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const nx = Math.max(-b.w / 2, Math.min(lx, b.w / 2));
  const nz = Math.max(-b.d / 2, Math.min(lz, b.d / 2));
  return (lx - nx) ** 2 + (lz - nz) ** 2 < r * r;
}

describe('city walkers', () => {
  it('moves along loops deterministically and pauses when the player is close', () => {
    const p0 = walkerPoseOnLoop({ cx: 100, cz: 100, r: 6 }, 0, 1);
    expect(p0.x).toBeCloseTo(106, 6);
    expect(p0.z).toBeCloseTo(100, 6);
    expect(p0.yaw).toBeCloseTo(0, 6);
    const p1 = walkerPoseOnLoop({ cx: 100, cz: 100, r: 6 }, Math.PI / 2, 1);
    expect(p1.x).toBeCloseTo(100, 6);
    expect(p1.z).toBeCloseTo(106, 6);
    expect(p1.yaw).toBeCloseTo(Math.atan2(-1, 0), 6);
    const a0 = advanceWalkerAngle(0, 1.2, 1, 6, 0.5, false);
    expect(a0).toBeCloseTo(0.1, 6);
    expect(advanceWalkerAngle(a0, 1.2, 1, 6, 0.5, true)).toBeCloseTo(a0, 6);
    expect(advanceWalkerAngle(Math.PI * 2 - 0.01, 1.2, 1, 6, 0.1, false)).toBeLessThan(Math.PI);
  });

  it('walks only a few metres per second and exposes colliders that block the player', () => {
    const walkers = buildCityWalkers();
    const start = walkers.positions();
    expect(start.length).toBe(16);
    let t = 0;
    for (let i = 0; i < 120; i++) { t += 1 / 60; walkers.update(t); }
    const end = walkers.positions();
    for (let i = 0; i < start.length; i++) {
      const moved = Math.hypot(end[i].x - start[i].x, end[i].z - start[i].z);
      expect(moved).toBeGreaterThan(1);
      expect(moved).toBeLessThan(5);
    }
    // walker stops rather than walking through a player standing in its path
    const target = end[0];
    const beforePause = walkers.positions()[0];
    t += 1 / 60;
    walkers.update(t, { x: target.x, z: target.z });
    const afterPause = walkers.positions()[0];
    expect(Math.hypot(afterPause.x - target.x, afterPause.z - target.z)).toBeLessThan(0.2);
    expect(Math.hypot(afterPause.x - beforePause.x, afterPause.z - beforePause.z)).toBeLessThan(0.2);

    const colliders = walkers.collidersNear(target.x, target.z, 4);
    expect(colliders.some((c) => Math.hypot(c.x - target.x, c.z - target.z) < 0.01 && c.r > 0.3)).toBe(true);
    const manifest = flatManifest();
    let px = target.x - 2.2;
    const pz = target.z;
    for (let i = 0; i < 12; i++) {
      const nx = px + 0.22;
      const res = resolveGroundMove(px, pz, nx, pz, 0.65, manifest, colliders);
      px = res.x;
      expect(circleOverlaps(px, pz, 0.65, colliders)).toBe(false);
    }
    expect(Math.hypot(px - target.x, pz - target.z)).toBeGreaterThan(0.9);
    walkers.dispose();
  });

  it('merges static walker meshes while keeping four animated limb pivots per walker', () => {
    const walkers = buildCityWalkers();
    const roots: THREE.Object3D[] = [];
    walkers.group.traverse((o) => {
      if (o.name.startsWith('walker_')) roots.push(o);
    });
    expect(roots.length).toBe(16);

    const pivots: THREE.Group[] = [];
    let totalMeshes = 0;
    for (const root of roots) {
      let walkerMeshes = 0;
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) walkerMeshes++;
      });
      // 1 shadow + merged static body + 1 merged mesh per limb pivot
      expect(walkerMeshes).toBeLessThanOrEqual(8);
      totalMeshes += walkerMeshes;

      // Shadow stays directly on the root and is not flattened into the body.
      const shadow = root.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
      expect(shadow).toBeTruthy();
      expect(shadow!.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
      expect(shadow!.position.y).toBeCloseTo(0.03, 6);
      expect((shadow!.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(0.22, 6);

      const body = root.children.find((c) => c !== shadow) as THREE.Group;
      const walkerPivots = body.children.filter((c) => c.userData.dynamic === true);
      expect(walkerPivots.length).toBe(4);
      for (const pivot of walkerPivots) {
        let childMeshes = 0;
        pivot.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) childMeshes++;
        });
        expect(childMeshes).toBeGreaterThanOrEqual(1);
        pivots.push(pivot as THREE.Group);
      }
    }
    // 16 walkers x (1 shadow + 1 body + 4 pivots) = 96 (was 119 individual meshes with 7 walkers)
    expect(totalMeshes).toBeLessThanOrEqual(96);
    expect(totalMeshes).toBeLessThan(119);

    const before = pivots.map((p) => p.rotation.x);
    let t = 0;
    for (let i = 0; i < 30; i++) { t += 1 / 60; walkers.update(t); }
    const after = pivots.map((p) => p.rotation.x);
    const changed = after.filter((angle, i) => Math.abs(angle - before[i]) > 1e-3).length;
    expect(changed).toBe(pivots.length);
    walkers.dispose();
  });

  it.skipIf(!fs.existsSync(path.join(root, 'manifest.json')))('keeps every walker loop clear of water, buildings, props, trees, lamps and street furniture', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')) as Manifest;
    const trees = scatterTrees(manifest);
    const lamps = scatterLamps(manifest, content);
    const streetProps = scatterStreetProps(manifest, content);
    const props = propColliders(content);
    const lmColliders = content.landmarks.flatMap((l) => landmarkColliders(l.id, l.pos.x, l.pos.z));
    const tileCache = new Map<string, BoxCollider[]>();
    const loadTile = (key: string): BoxCollider[] => {
      let list = tileCache.get(key);
      if (!list) {
        list = [];
        const meta = manifest.tiles.find((t) => t.id === key);
        if (meta) {
          const doc = JSON.parse(fs.readFileSync(path.join(root, meta.file), 'utf8')) as { buildings: BoxCollider[] };
          list = doc.buildings;
        }
        tileCache.set(key, list);
      }
      return list;
    };
    const problems: string[] = [];
    const clear = (x: number, z: number): boolean => {
      if (inWater(x, z, manifest)) return false;
      const pc = Math.floor(x / manifest.tile_size_m);
      const pr = Math.floor(z / manifest.tile_size_m);
      for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
        for (const b of loadTile(`t_${pc + dc}_${pr + dr}`)) {
          if (Math.abs(b.x - x) < b.w + b.d + 2 && Math.abs(b.z - z) < b.w + b.d + 2 && boxHit(x, z, 0.55, b)) return false;
        }
        for (const t of trees.get(`t_${pc + dc}_${pr + dr}`) ?? []) {
          if (Math.hypot(t.x - x, t.z - z) < 0.28 * t.s + 0.55) return false;
        }
        for (const lp of lamps.get(`t_${pc + dc}_${pr + dr}`) ?? []) {
          if (Math.hypot(lp.x - x, lp.z - z) < 0.2 + 0.55) return false;
        }
        for (const sp of streetProps.get(`t_${pc + dc}_${pr + dr}`) ?? []) {
          if (Math.hypot(sp.x - x, sp.z - z) > 3) continue;
          const c = streetPropCollider(sp);
          if (boxHit(x, z, 0.55, c) || circleOverlaps(x, z, 0.55, [c])) return false;
        }
      }
      const near: Collider[] = [
        ...props.filter((c) => Math.hypot(c.x - x, c.z - z) < 8),
        ...lmColliders.filter((c) => Math.hypot(c.x - x, c.z - z) < 8),
      ];
      return !circleOverlaps(x, z, 0.55, near);
    };
    for (const loop of WALKER_LOOPS) {
      for (let k = 0; k < 36; k++) {
        const p = walkerPoseOnLoop(loop, (k / 36) * Math.PI * 2, 1);
        if (!clear(p.x, p.z)) problems.push(`${loop.id} blocked at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
