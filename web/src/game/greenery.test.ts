import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { buildLawnPlants, buildLawnSurface, LAWN_TREES, LAWNS } from './greenery';
import { landmarkApproach, landmarkColliders, propColliders } from './collision';
import { scatterStreetProps, streetPropCollider } from './streetscape';
import { canStand, circleOverlaps, inWater, isNearRoad, resolveGroundMove, type BoxCollider, type Collider } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

const worldDir = path.resolve(process.cwd(), '../world-build');
const manifestPath = path.join(worldDir, 'manifest.json');
const hasWorld = fs.existsSync(manifestPath);
const manifest = hasWorld ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest) : null;
const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;

function geometryStats(geo: THREE.BufferGeometry): { verts: number; tris: number; sum: number; finite: boolean } {
  const pos = geo.attributes.position;
  let sum = 0;
  let finite = true;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finite = false;
    sum += x + y * 1.3 + z * 2.1;
  }
  const tris = (geo.index ? geo.index.count : pos.count) / 3;
  return { verts: pos.count, tris, sum: Math.round(sum * 1000), finite };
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

describe('park lawns and planting beds', () => {
  it('exposes deterministic, uniquely named lawns and specimen trees', () => {
    expect(LAWNS.length).toBe(12);
    expect(new Set(LAWNS.map((l) => l.id)).size).toBe(LAWNS.length);
    expect(LAWN_TREES.length).toBe(LAWNS.length);
    LAWNS.forEach((lawn, i) => {
      expect(lawn.rx).toBeGreaterThan(lawn.rz);
      expect(lawn.rz).toBeGreaterThan(0);
      const tree = LAWN_TREES[i];
      const nx = (tree.x - lawn.x) / lawn.rx;
      const nz = (tree.z - lawn.z) / lawn.rz;
      const q = Math.hypot(nx, nz);
      expect(q, lawn.id).toBeGreaterThan(0.35);
      expect(q, lawn.id).toBeLessThan(0.85);
      expect(tree.v, lawn.id).toBeGreaterThanOrEqual(0);
      expect(tree.v, lawn.id).toBeLessThan(6);
    });
    expect(new Set(LAWN_TREES.map((t) => t.v))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  });

  it('builds grass patches and flower beds with finite, deterministic geometry', () => {
    const surface = LAWN_TREES.length ? buildLawnSurface(LAWNS[0], 1) : null;
    expect(surface).toBeTruthy();
    const sStats = geometryStats(surface!);
    expect(sStats.finite).toBe(true);
    expect(sStats.tris).toBeGreaterThan(40);
    const normals = surface!.attributes.normal;
    expect(normals.getY(0)).toBeGreaterThan(0.9);

    const plantsA = buildLawnPlants();
    const plantsB = buildLawnPlants();
    const a = geometryStats(plantsA);
    const b = geometryStats(plantsB);
    expect(a.finite).toBe(true);
    expect(a.verts).toBeGreaterThan(2000);
    expect(a.tris).toBeGreaterThan(3000);
    expect(a).toEqual(b);
    expect(plantsA.attributes.color).toBeTruthy();
    surface!.dispose();
    plantsA.dispose();
    plantsB.dispose();
  });

  it('seats the Bayi Square parterre on top of the landmark plaza slab', () => {
    const i = LAWNS.findIndex((l) => l.id === 'lawn_bayi_square');
    expect(i).toBeGreaterThanOrEqual(0);
    const lawn = LAWNS[i];
    expect(lawn.y).toBeGreaterThanOrEqual(0.4);
    const surface = buildLawnSurface(lawn, 5);
    surface.computeBoundingBox();
    expect(surface.boundingBox!.min.y).toBeGreaterThan(0.4);
    surface.dispose();
    expect(LAWN_TREES[i].y).toBeGreaterThanOrEqual(0.4);
  });

  it('keeps lawns and specimen trees clear of water when a world pack exists', () => {
    if (!manifest || !hasWorld) return;
    for (const lawn of LAWNS) {
      for (let i = 1; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const x = lawn.x + Math.cos(a) * lawn.rx * 0.92;
        const z = lawn.z + Math.sin(a) * lawn.rz * 0.92;
        expect(inWater(x, z, manifest), `${lawn.id} rim in water`).toBe(false);
        expect(canStand(x, z, manifest), `${lawn.id} rim not standable`).toBe(true);
      }
      for (const t of LAWN_TREES) {
        if (Math.hypot(t.x - lawn.x, t.z - lawn.z) > lawn.rx + 1) continue;
        expect(inWater(t.x, t.z, manifest), `${lawn.id} tree in water`).toBe(false);
      }
    }
  });

  it('seats lawns and trees clear of OSM buildings, landmark solids and street props', () => {
    if (!manifest || !hasWorld) return;
    const tileSize = manifest.tile_size_m;
    const tileCache = new Map<string, BoxCollider[]>();
    const loadTile = (key: string): BoxCollider[] => {
      let list = tileCache.get(key);
      if (!list) {
        const meta = manifest.tiles.find((t) => t.id === key);
        list = meta
          ? (JSON.parse(fs.readFileSync(path.join(worldDir, meta.file), 'utf8')) as { buildings: BoxCollider[] }).buildings
          : [];
        tileCache.set(key, list);
      }
      return list;
    };
    const nearBuildings = (x: number, z: number): BoxCollider[] => {
      const pc = Math.floor(x / tileSize);
      const pr = Math.floor(z / tileSize);
      const out: BoxCollider[] = [];
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          for (const b of loadTile(`t_${pc + dc}_${pr + dr}`)) {
            if (Math.abs(b.x - x) < b.w + b.d + 8 && Math.abs(b.z - z) < b.w + b.d + 8) out.push(b);
          }
        }
      }
      return out;
    };
    const lmSolids = content.landmarks.flatMap((l) => landmarkColliders(l.id, l.pos.x, l.pos.z));
    const props = propColliders(content);
    const problems: string[] = [];
    for (const lawn of LAWNS) {
      for (let ix = -4; ix <= 4; ix++) {
        for (let iz = -3; iz <= 3; iz++) {
          const nx = ix / 4.6;
          const nz = iz / 3.4;
          if (Math.hypot(nx, nz) > 0.9) continue;
          const x = lawn.x + nx * lawn.rx;
          const z = lawn.z + nz * lawn.rz;
          if (inWater(x, z, manifest)) problems.push(`${lawn.id} water at ${x.toFixed(1)},${z.toFixed(1)}`);
          if (nearBuildings(x, z).some((b) => boxHit(x, z, 0.45, b))) problems.push(`${lawn.id} overlaps building at ${x.toFixed(1)},${z.toFixed(1)}`);
          const nearLandmarks = lmSolids.filter((c) => Math.hypot(c.x - x, c.z - z) < 12);
          if (circleOverlaps(x, z, 0.35, nearLandmarks)) problems.push(`${lawn.id} overlaps landmark solid at ${x.toFixed(1)},${z.toFixed(1)}`);
          const nearProps = props.filter((c) => Math.hypot(c.x - x, c.z - z) < 8);
          if (circleOverlaps(x, z, 0.3, nearProps)) problems.push(`${lawn.id} overlaps prop at ${x.toFixed(1)},${z.toFixed(1)}`);
        }
      }
    }
    for (const tree of LAWN_TREES) {
      const nearLandmarks = lmSolids.filter((c) => Math.hypot(c.x - tree.x, c.z - tree.z) < 8);
      if (circleOverlaps(tree.x, tree.z, 0.5 * tree.s, nearLandmarks)) problems.push(`lawn tree overlaps landmark solid at ${tree.x},${tree.z}`);
      if (nearBuildings(tree.x, tree.z).some((b) => boxHit(tree.x, tree.z, 0.7 * tree.s, b))) problems.push(`lawn tree overlaps building at ${tree.x},${tree.z}`);
    }
    expect(problems).toEqual([]);
  });

  it('keeps every landmark approach walkable with specimen trees loaded', () => {
    if (!manifest || !hasWorld) return;
    const PLAYER_RADIUS = 0.65;
    const tileSize = manifest.tile_size_m;
    const tileCache = new Map<string, BoxCollider[]>();
    const loadTile = (key: string): BoxCollider[] => {
      let list = tileCache.get(key);
      if (!list) {
        const meta = manifest.tiles.find((t) => t.id === key);
        list = meta
          ? (JSON.parse(fs.readFileSync(path.join(worldDir, meta.file), 'utf8')) as { buildings: BoxCollider[] }).buildings
          : [];
        tileCache.set(key, list);
      }
      return list;
    };
    const props = propColliders(content);
    const streetProps = [...scatterStreetProps(manifest, content).values()].flat().map(streetPropCollider);
    const walk = (ox: number, oz: number, start: { x: number; z: number }, colliders: Collider[]): { x: number; z: number; penetrated: boolean } => {
      let px = start.x, pz = start.z;
      let penetrated = circleOverlaps(px, pz, PLAYER_RADIUS, colliders);
      for (let i = 0; i < 1600; i++) {
        const dx = ox - px, dz = oz - pz;
        const d = Math.hypot(dx, dz);
        if (d < 0.05) break;
        const step = Math.min(0.27, d);
        const res = resolveGroundMove(px, pz, px + (dx / d) * step, pz + (dz / d) * step, PLAYER_RADIUS, manifest, colliders);
        if (circleOverlaps(res.x, res.z, PLAYER_RADIUS, colliders)) penetrated = true;
        px = res.x; pz = res.z;
      }
      return { x: px, z: pz, penetrated };
    };
    const problems: string[] = [];
    for (const lm of content.landmarks) {
      const pc = Math.floor(lm.pos.x / tileSize);
      const pr = Math.floor(lm.pos.z / tileSize);
      const blockers: Collider[] = [
        ...landmarkColliders(lm.id, lm.pos.x, lm.pos.z),
        ...props.filter((c) => Math.hypot(c.x - lm.pos.x, c.z - lm.pos.z) < 90),
        ...streetProps.filter((c) => Math.hypot(c.x - lm.pos.x, c.z - lm.pos.z) < 90),
        ...LAWN_TREES.filter((t) => Math.hypot(t.x - lm.pos.x, t.z - lm.pos.z) < 8)
          .map((t) => ({ shape: 'circle' as const, x: t.x, z: t.z, r: 0.28 * t.s, h: 3.2 * t.s })),
      ];
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          for (const b of loadTile(`t_${pc + dc}_${pr + dr}`)) {
            if (Math.abs(b.x - lm.pos.x) < b.w + b.d + 8 && Math.abs(b.z - lm.pos.z) < b.w + b.d + 8) blockers.push(b);
          }
        }
      }
      // park trees are registered through scatterTrees as well
      const approach = landmarkApproach(lm.id, lm.pos.x, lm.pos.z)!;
      if (circleOverlaps(approach.x, approach.z, PLAYER_RADIUS, blockers)) problems.push(`${lm.id} approach blocked`);
      const end = walk(lm.pos.x, lm.pos.z, approach, blockers);
      if (end.penetrated) problems.push(`${lm.id} penetration on walk-in`);
    }
    expect(problems).toEqual([]);
  });

  it.skipIf(!hasWorld)('keeps every park lawn rim clear of surface road carriageways', () => {
    const overlaps: string[] = [];
    for (const lawn of LAWNS) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const px = lawn.x + Math.cos(a) * lawn.rx;
        const pz = lawn.z + Math.sin(a) * lawn.rz;
        if (isNearRoad(px, pz, manifest!, 0)) {
          overlaps.push(`${lawn.id}@(${px.toFixed(1)},${pz.toFixed(1)})`);
          break;
        }
      }
    }
    expect(overlaps).toEqual([]);
  });
});
