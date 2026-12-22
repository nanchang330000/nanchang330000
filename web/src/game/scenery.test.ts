import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeTreeGeometries, scatterTrees } from './scenery';
import { LAWN_TREES } from './greenery';
import type { Manifest } from './contentTypes';

const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
const hasWorld = fs.existsSync(manifestPath);
const manifest = hasWorld ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest) : null;

describe('tree models', () => {
  it('provides three deterministic, detailed species with vertex colours', () => {
    const a = makeTreeGeometries();
    const b = makeTreeGeometries();
    expect(a.length).toBe(3);
    expect(b.length).toBe(3);
    const triCounts: number[] = [];
    for (let i = 0; i < a.length; i++) {
      const pos = a[i].attributes.position;
      const col = a[i].attributes.color;
      expect(col, `variant ${i}`).toBeTruthy();
      expect(col.count).toBe(pos.count);
      expect(pos.count).toBe(b[i].attributes.position.count);
      let finite = true;
      let sum = 0;
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finite = false;
        sum += x + y * 1.3 + z * 2.1;
      }
      expect(finite).toBe(true);
      let other = 0;
      const otherPos = b[i].attributes.position;
      for (let v = 0; v < otherPos.count; v++) other += otherPos.getX(v) + otherPos.getY(v) * 1.3 + otherPos.getZ(v) * 2.1;
      expect(Math.round(sum * 1000)).toBe(Math.round(other * 1000));
      const tris = (a[i].index ? a[i].index!.count : pos.count) / 3;
      expect(tris, `variant ${i}`).toBeGreaterThan(150);
      triCounts.push(tris);
      a[i].computeBoundingBox();
      if (i === 0) expect(a[i].boundingBox!.max.y).toBeGreaterThan(4.5);
      if (i === 1) expect(a[i].boundingBox!.max.y).toBeGreaterThan(6);
      if (i === 2) expect(a[i].boundingBox!.max.y).toBeGreaterThan(4);
    }
    expect(Math.max(...triCounts)).toBeLessThan(900);
  });

  it('scatters avenue and park trees deterministically into tiles', () => {
    if (!manifest) return;
    const first = scatterTrees(manifest);
    const second = scatterTrees(manifest);
    let total = 0;
    const variants = new Set<number>();
    for (const [key, spots] of first) {
      const other = second.get(key)!;
      expect(other.length).toBe(spots.length);
      total += spots.length;
      for (let i = 0; i < spots.length; i++) {
        expect(other[i]).toEqual(spots[i]);
        expect(Number.isFinite(spots[i].x) && Number.isFinite(spots[i].z)).toBe(true);
        expect(spots[i].v).toBeGreaterThanOrEqual(0);
        expect(spots[i].v).toBeLessThan(3);
        variants.add(spots[i].v!);
      }
    }
    expect(total).toBeGreaterThan(100);
    expect(variants).toEqual(new Set([0, 1, 2]));
    const all = [...first.values()].flat();
    expect(all.filter((t) => t.pit).length).toBeGreaterThan(100);
    for (const tree of LAWN_TREES) {
      const parkTree = all.find((t) => Math.hypot(t.x - tree.x, t.z - tree.z) < 0.2);
      expect(parkTree, `missing park tree ${tree.x},${tree.z}`).toBeTruthy();
      expect(parkTree!.pit, `park tree ${tree.x},${tree.z} should not sit in a street tree pit`).toBeFalsy();
    }
  });
});
