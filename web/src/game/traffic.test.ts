import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildCityTraffic, buildTrafficCars } from './traffic';
import type { Manifest } from './contentTypes';

const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;

describe('instanced NPC city traffic', () => {
  it('builds deterministic traffic populating bridges and arterial roads', () => {
    const a = buildTrafficCars(manifest, 92);
    const b = buildTrafficCars(manifest, 92);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(a.length).toBeLessThanOrEqual(92);
    expect(a.map((c) => [c.route.id, c.dist0, c.dir, c.color])).toEqual(
      b.map((c) => [c.route.id, c.dist0, c.dir, c.color]),
    );
    expect(a.some((c) => c.route.id === 'br_bayidaqiao')).toBe(true);
    expect(a.some((c) => c.route.id === 'br_chaoyangdaqiao')).toBe(true);
    expect(a.some((c) => c.route.id === 'br_nanchangdaqiao')).toBe(true);
    // Bridge cars spread across multiple lanes instead of hugging only the innermost lane (<= 5.2 m).
    const bridgeCars = a.filter((c) => c.route.isBridge);
    expect(new Set(bridgeCars.map((c) => Math.round(c.laneOffset))).size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...bridgeCars.map((c) => c.laneOffset))).toBeGreaterThan(10);
    // One-way carriageways keep traffic flowing in a single direction (+1).
    const onewayCars = a.filter((c) => c.route.oneway);
    expect(onewayCars.every((c) => c.dir === 1)).toBe(true);
  });

  it('uses six instanced meshes with exposed glass cabins, advances cars, and toggles night lights', () => {
    const traffic = buildCityTraffic(manifest, 64);
    expect(traffic).not.toBeNull();
    expect(traffic!.group.children.length).toBe(6);
    const bodies = traffic!.group.children[0] as any;
    const cabins = traffic!.group.children[1] as any;
    bodies.geometry.computeBoundingBox();
    cabins.geometry.computeBoundingBox();
    const bodyW = bodies.geometry.boundingBox.max.x - bodies.geometry.boundingBox.min.x;
    const cabinW = cabins.geometry.boundingBox.max.x - cabins.geometry.boundingBox.min.x;
    expect(cabinW).toBeLessThan(bodyW);
    expect(cabinW).toBeGreaterThan(1.4);
    const heads = traffic!.group.children[3] as any;
    const tails = traffic!.group.children[4] as any;
    expect(heads.visible).toBe(false);
    expect(tails.visible).toBe(false);

    const before = Array.from(bodies.instanceMatrix.array as Float32Array).slice(12, 15);
    traffic!.setNight(true);
    expect(heads.visible).toBe(true);
    expect(tails.visible).toBe(true);
    traffic!.update(3.5);
    const after = Array.from(bodies.instanceMatrix.array as Float32Array).slice(12, 15);
    expect(after.every((v) => Number.isFinite(v))).toBe(true);
    expect(Math.hypot(after[0] - before[0], after[2] - before[2])).toBeGreaterThan(5);
    traffic!.dispose();
  });

  it('exposes oriented car colliders at current poses, moves them with updates and ignores far queries', () => {
    const cars = buildTrafficCars(manifest, 12);
    for (const c of cars) expect([c.x, c.z, c.yaw].every(Number.isFinite)).toBe(true);

    const traffic = buildCityTraffic(manifest, 64)!;
    const bodies = traffic.group.children[0] as any;
    const matrices = bodies.instanceMatrix.array as Float32Array;
    for (const car of traffic.cars) {
      const i = traffic.cars.indexOf(car);
      expect(car.x).toBeCloseTo(matrices[i * 16 + 12], 2);
      expect(car.z).toBeCloseTo(matrices[i * 16 + 14], 2);
    }

    const car = traffic.cars.reduce((a, b) => (b.route.totalLen > a.route.totalLen ? b : a));
    const own = traffic.collidersNear(car.x, car.z, 6);
    const box = own.find((c) => c.x === car.x && c.z === car.z)!;
    expect(box).toBeTruthy();
    expect(box.shape).toBe('box');
    expect(box.w).toBeCloseTo(1.92 * car.scale);
    expect(box.d).toBeCloseTo(4.3 * car.scale);
    expect(box.h).toBeCloseTo(1.55 * car.scale);
    expect(box.yaw).toBeCloseTo(car.yaw);
    expect(traffic.collidersNear(1e6, 1e6, 6)).toEqual([]);

    const before = { x: car.x, z: car.z };
    traffic.update(3.5);
    const i = traffic.cars.indexOf(car);
    expect(car.x).toBeCloseTo(matrices[i * 16 + 12], 2);
    expect(car.z).toBeCloseTo(matrices[i * 16 + 14], 2);
    expect(Math.hypot(car.x - before.x, car.z - before.z)).toBeGreaterThan(5);
    const moved = traffic.collidersNear(car.x, car.z, 6);
    expect(moved.some((c) => c.x === car.x && c.z === car.z && Math.abs((c.yaw ?? 0) - car.yaw) < 1e-9)).toBe(true);
    traffic.dispose();
  });
});
