import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildingCollider, landmarkApproach, landmarkColliders, landmarkSurfaces, surfaceElevation,
} from './collision';
import { circleOverlaps, pushCircleOut, resolveGroundMove, type BoxCollider, type Collider } from './worldMath';
import type { Manifest, TileBuilding } from './contentTypes';

const A = (17 * Math.PI) / 180;
const OX = 4500;
const OZ = 4500;
const R = 0.45;

function flatManifest(span = 9000): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 12, rows: 12 }, world_span_m: span, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: span / 2, z: span / 2, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('concave building footprints', () => {
  const u: number[][] = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]];
  const poly = buildingCollider({ id: 1, x: 5, z: 5, w: 10, d: 10, h: 10, foot: u as [number, number][] });
  const box = buildingCollider({ id: 2, x: 5, z: 5, w: 10, d: 10, h: 10 });

  it('uses the real footprint so a U-shaped courtyard notch stays open', () => {
    expect(poly.shape).toBe('poly');
    expect(circleOverlaps(5, 6, R, [poly])).toBe(false);
    expect(circleOverlaps(5, 6, R, [box])).toBe(true);
    expect(circleOverlaps(5, 1.5, R, [poly])).toBe(true);
    expect(circleOverlaps(1.5, 8, R, [poly])).toBe(true);
  });

  it('pushes a circle out of poly walls to a free spot', () => {
    for (const [x, z] of [[3.2, 6], [5, 1], [9.8, 5]]) {
      const p = pushCircleOut(x, z, R, [poly], 6, 0);
      expect(circleOverlaps(p.x, p.z, R, [poly]), `${x},${z}`).toBe(false);
    }
  });

  it('keeps a real old-town building notch walkable that the old enclosing box closed off', () => {
    const worldDir = path.resolve(process.cwd(), '../world-build');
    const manifestPath = path.join(worldDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    let target: TileBuilding | null = null;
    const near: Collider[] = [];
    for (const t of manifest.tiles) {
      const doc = JSON.parse(fs.readFileSync(path.join(worldDir, t.file), 'utf8')) as { buildings: TileBuilding[] };
      for (const b of doc.buildings) {
        if (b.id === 1371075332) target = b;
        if (Math.hypot(b.x - 6520.4, b.z - 80.9) < 40) near.push(buildingCollider(b));
      }
    }
    expect(target).toBeTruthy();
    const foot = target!.foot!;
    const box = { shape: 'box' as const, x: target!.x, z: target!.z, w: target!.w, d: target!.d, h: target!.h, yaw: target!.yaw };
    expect(foot.length).toBeGreaterThanOrEqual(4);
    expect(circleOverlaps(6520.4, 80.9, R, [box])).toBe(true);
    expect(circleOverlaps(6520.4, 80.9, R, near)).toBe(false);
  });
});

describe('Tengwangge terrace stairs and heights', () => {
  const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as {
    landmarks: { id: string; pos: { x: number; z: number } }[];
  };
  const lm = content.landmarks.find((l) => l.id === 'lm_tengwangge')!;
  const manifest = flatManifest();
  const cols = landmarkColliders('lm_tengwangge', OX, OZ);
  const surfaces = landmarkSurfaces('lm_tengwangge');
  const elevAt = (x: number, z: number): number => elevHit(x, z)?.y ?? 0;
  function elevHit(x: number, z: number) {
    return surfaceElevation(surfaces, x - OX, z - OZ);
  }
  const at = (s: number, l: number): [number, number] => [OX + s * Math.cos(A) - l * Math.sin(A), OZ + s * Math.sin(A) + l * Math.cos(A)];
  const axisOf = (x: number, z: number): [number, number] => {
    const dx = x - OX, dz = z - OZ;
    return [dx * Math.cos(A) + dz * Math.sin(A), -dx * Math.sin(A) + dz * Math.cos(A)];
  };

  it('ships walkable surfaces matching the east stair flights, terrace and axial plaza stripes', () => {
    expect(lm.pos.x).toBeCloseTo(3961.8, 1);
    expect(surfaces.length).toBe(6);
    expect(elevAt(...at(44.26, 0))).toBeGreaterThan(1.9);
    expect(elevAt(...at(44.26, 0))).toBeLessThan(2.2);
    expect(elevAt(...at(35.45, 0))).toBeCloseTo(4.05, 1);
    expect(elevAt(...at(0, 0))).toBeCloseTo(9.55, 1);
    expect(elevAt(...at(60, 0))).toBeCloseTo(0.02, 2);
    expect(elevHit(...at(44.26, 0))?.ramp).toBe(true);
    expect(elevHit(...at(0, 0))?.ramp).toBe(false);
  });

  it('walks from the approach up the 89-step stair onto the terrace and stops at the tower porch', () => {
    const approach = landmarkApproach('lm_tengwangge', OX, OZ)!;
    let x = approach.x, z = approach.z;
    let gy = elevAt(x, z);
    let maxY = gy;
    for (let i = 0; i < 1200; i++) {
      const [sx, sz] = axisOf(x, z);
      if (sx < 0.5) break;
      const [tx, tz] = at(Math.max(sx - 0.08, 0), sz);
      const res = resolveGroundMove(x, z, tx, tz, R, manifest, cols, 0.3, 0.13, elevAt, 0.6, 0.85);
      const feet = 0.13 + res.y;
      expect(circleOverlaps(res.x, res.z, R, cols, feet), `penetrated at step ${i}`).toBe(false);
      maxY = Math.max(maxY, res.y);
      if (Math.hypot(res.x - x, res.z - z) < 1e-4) break;
      x = res.x; z = res.z; gy = res.y;
    }
    const [sEnd, lEnd] = axisOf(x, z);
    expect(maxY).toBeGreaterThan(9.4);
    expect(gy).toBeCloseTo(9.55, 1);
    // The pavilion overhaul (96f95a5) widened the east porch from s = 18.7 to s = 20.6,
    // matching cb(16.2, 0, 8.8, 9.2, 28) in build_tengwangge.py. The bronze ding at
    // s = 20.6 deflects the walker slightly sideways (l ≈ 1.43) before it stops one
    // radius in front of the porch face: 20.6 + 0.45 = 21.05 (measured 21.049).
    const porch = cols.find((c): c is BoxCollider => c.shape === 'box' && c.h === 28)!;
    const [porchS] = axisOf(porch.x, porch.z);
    const stopS = porchS + porch.w / 2 + R;
    expect(sEnd).toBeGreaterThan(stopS - 0.05);
    expect(sEnd).toBeLessThan(stopS + 0.05);
    expect(Math.abs(lEnd)).toBeLessThan(2);
  });

  it('walks back down the stairs to the plaza', () => {
    const [x0, z0] = at(20, 3);
    let x = x0, z = z0;
    let gy = elevAt(x, z);
    for (let i = 0; i < 1400; i++) {
      const [sx, sz] = axisOf(x, z);
      if (sx > 56) break;
      const [tx, tz] = at(sx + 0.08, sz);
      const res = resolveGroundMove(x, z, tx, tz, R, manifest, cols, 0.3, 0.13, elevAt, 0.6, 0.85);
      expect(circleOverlaps(res.x, res.z, R, cols, 0.13 + res.y)).toBe(false);
      if (Math.hypot(res.x - x, res.z - z) < 1e-4) break;
      x = res.x; z = res.z; gy = res.y;
    }
    const [sEnd] = axisOf(x, z);
    expect(sEnd).toBeGreaterThan(52.5);
    expect(gy).toBeLessThan(0.1);
  });

  it('keeps the player on the stair cheeks, blocks terrace edges and the base walls', () => {
    // sideways off the lower flight is stopped by the cheek walls
    const [sx, sz] = at(44, 0);
    let x = sx, z = sz;
    for (let i = 0; i < 80; i++) {
      const [tx, tz] = at(44, axisOf(x, z)[1] + 0.1);
      const res = resolveGroundMove(x, z, tx, tz, R, manifest, cols, 0.3, 0.13, elevAt, 0.6, 0.85);
      if (Math.hypot(res.x - x, res.z - z) < 1e-4) break;
      x = res.x; z = res.z;
    }
    expect(Math.abs(axisOf(x, z)[1])).toBeLessThan(7.0);

    // walking east off the terrace at l=15 is blocked by the front balustrade and the drop check
    const [tx0, tz0] = at(18, 15);
    let tx1 = tx0, tz1 = tz0;
    for (let i = 0; i < 80; i++) {
      const [ts, tl] = axisOf(tx1, tz1);
      const [nx, nz] = at(ts + 0.1, tl);
      const res = resolveGroundMove(tx1, tz1, nx, nz, R, manifest, cols, 0.3, 0.13, elevAt, 0.6, 0.85);
      if (Math.hypot(res.x - tx1, res.z - tz1) < 1e-4) break;
      tx1 = res.x; tz1 = res.z;
    }
    const [edgeS] = axisOf(tx1, tz1);
    expect(edgeS).toBeLessThan(23.2);
    expect(elevAt(tx1, tz1)).toBeCloseTo(9.55, 1);

    // walking into the base wall from the west side at ground level stops outside it
    const [bx, bz] = at(-32, 0);
    let wx = bx, wz = bz;
    for (let i = 0; i < 80; i++) {
      const [ws, wl] = axisOf(wx, wz);
      const [nx, nz] = at(ws + 0.1, wl);
      const res = resolveGroundMove(wx, wz, nx, nz, R, manifest, cols, 0.3, 0.13, elevAt, 0.6, 0.85);
      if (Math.hypot(res.x - wx, res.z - wz) < 1e-4) break;
      wx = res.x; wz = res.z;
    }
    expect(axisOf(wx, wz)[0]).toBeLessThan(-28.0);
    expect(elevAt(wx, wz)).toBe(0);
  });
});
