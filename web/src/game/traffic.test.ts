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
    expect(cabinW).toBeGreaterThan(bodyW);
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
});
