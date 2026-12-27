import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeTreeGeometries, scatterTrees } from './scenery';
import { buildLandmarkClearance } from './collision';
import { LAWN_TREES } from './greenery';
import { distToSegment } from './worldMath';
import { roadNetwork } from './roadNetwork';
import type { Manifest } from './contentTypes';

const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
const hasWorld = fs.existsSync(manifestPath);
const manifest = hasWorld ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest) : null;

describe('tree models', () => {
  it('provides six deterministic, detailed species with vertex colours', () => {
    const a = makeTreeGeometries();
    const b = makeTreeGeometries();
    expect(a.length).toBe(6);
    expect(b.length).toBe(6);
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
      if (i === 1) expect(a[i].boundingBox!.max.y).toBeGreaterThan(6);
      else expect(a[i].boundingBox!.max.y).toBeGreaterThan(3.2);
    }
    expect(Math.max(...triCounts)).toBeLessThan(900);
  });

  it('builds solid two-tone paper-cut canopy geometry without cutout textures', () => {
    const trees = makeTreeGeometries();
    expect(trees.length).toBe(6);
    for (let i = 0; i < trees.length; i++) {
      const pos = trees[i].attributes.position;
      const col = trees[i].attributes.color;
      const nor = trees[i].attributes.normal;
      expect(pos, `tree ${i} positions`).toBeTruthy();
      expect(col, `tree ${i} vertex colours`).toBeTruthy();
      expect(nor, `tree ${i} normals`).toBeTruthy();
      expect(trees[i].attributes.uv, `tree ${i} needs no foliage atlas UV`).toBeUndefined();
      const tris = (trees[i].index ? trees[i].index!.count : pos.count) / 3;
      expect(tris, `tree ${i} triangles`).toBeLessThan(1000);
      // Two-tone palette: both light top and dark rim colours exist in vertex colours.
      let minLum = 1, maxLum = 0;
      for (let v = 0; v < col.count; v++) {
        const lum = col.getX(v) * 0.3 + col.getY(v) * 0.59 + col.getZ(v) * 0.11;
        minLum = Math.min(minLum, lum);
        maxLum = Math.max(maxLum, lum);
      }
      expect(maxLum - minLum, `tree ${i} has two-tone layers`).toBeGreaterThan(0.08);
      trees[i].computeBoundingBox();
      expect(trees[i].boundingBox!.max.y, `tree ${i} height`).toBeGreaterThan(i === 1 ? 6 : 3.2);
    }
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
        expect(spots[i].v).toBeLessThan(6);
        variants.add(spots[i].v!);
      }
    }
    expect(total).toBeGreaterThan(100);
    expect(variants).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    const all = [...first.values()].flat();
    expect(all.filter((t) => t.pit).length).toBeGreaterThan(100);
    for (const tree of LAWN_TREES) {
      const parkTree = all.find((t) => Math.hypot(t.x - tree.x, t.z - tree.z) < 0.2);
      expect(parkTree, `missing park tree ${tree.x},${tree.z}`).toBeTruthy();
      expect(parkTree!.pit, `park tree ${tree.x},${tree.z} should not sit in a street tree pit`).toBeFalsy();
    }
  });

  it('keeps avenue trees out of landmark solids, plazas and curated lawns when content is given', () => {
    if (!manifest) return;
    const contentPath = path.resolve(process.cwd(), '../content/content.json');
    if (!fs.existsSync(contentPath)) return;
    const content = JSON.parse(fs.readFileSync(contentPath, 'utf8')) as { landmarks: { id: string; pos: { x: number; z: number }; radius_m?: number }[] };
    const all = [...scatterTrees(manifest, content).values()].flat();
    expect(all.length).toBeGreaterThan(2000);
    // Every tree respects landmark clearance (colliders, raised plazas, approach) and the base circle.
    const clearance = buildLandmarkClearance(content.landmarks);
    const bad: string[] = [];
    const lawnSpecimens = new Set(LAWN_TREES.map((t) => `${t.x.toFixed(1)},${t.z.toFixed(1)}`));
    for (const t of all) {
      if (lawnSpecimens.has(`${t.x.toFixed(1)},${t.z.toFixed(1)}`)) continue; // curated lawn trees sit on their lawns
      if (clearance(t.x, t.z, 0)) { bad.push(`(${t.x},${t.z})`); if (bad.length > 8) break; }
    }
    expect(bad).toEqual([]);
  });

  it('keeps every tree and pit off carriageways, junctions, bridges, and other trees', () => {
    if (!manifest) return;
    const all = [...scatterTrees(manifest).values()].flat();
    expect(all.length).toBeGreaterThan(2000);

    // Independent spatial grid over every rendered road segment and named crossing.
    const cell = 40;
    const grid = new Map<string, { x1: number; z1: number; x2: number; z2: number; hw: number }[]>();
    const addSeg = (x1: number, z1: number, x2: number, z2: number, hw: number) => {
      const seg = { x1, z1, x2, z2, hw };
      const pad = 2.0;
      for (let cx = Math.floor((Math.min(x1, x2) - hw - pad) / cell); cx <= Math.floor((Math.max(x1, x2) + hw + pad) / cell); cx++) {
        for (let cz = Math.floor((Math.min(z1, z2) - hw - pad) / cell); cz <= Math.floor((Math.max(z1, z2) + hw + pad) / cell); cz++) {
          const k = `${cx},${cz}`;
          let list = grid.get(k);
          if (!list) { list = []; grid.set(k, list); }
          list.push(seg);
        }
      }
    };
    manifest.roads.forEach((road) => {
      if (road.crossing_id) return;
      const hw = road.width / 2;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        if (Math.hypot(x2 - x1, z2 - z1) >= 0.5) addSeg(x1, z1, x2, z2, hw);
      }
    });
    for (const b of manifest.bridges) addSeg(b.x1, b.z1, b.x2, b.z2, b.half_width);
    const jGrid = new Map<string, { x: number; z: number; r: number }[]>();
    for (const j of roadNetwork(manifest).junctions.values()) {
      const wide = [...j.roads].filter((ri) => manifest.roads[ri].width >= 8).length;
      if (wide < 2) continue;
      const r = j.maxHalf + 1.2;
      for (let cx = Math.floor((j.x - r - 2) / cell); cx <= Math.floor((j.x + r + 2) / cell); cx++) {
        for (let cz = Math.floor((j.z - r - 2) / cell); cz <= Math.floor((j.z + r + 2) / cell); cz++) {
          const k = `${cx},${cz}`;
          let list = jGrid.get(k);
          if (!list) { list = []; jGrid.set(k, list); }
          list.push({ x: j.x, z: j.z, r });
        }
      }
    }

    const onRoad: string[] = [];
    for (const t of all) {
      const k = `${Math.floor(t.x / cell)},${Math.floor(t.z / cell)}`;
      const minClear = t.pit ? Math.max(1.2, 1.0 * t.s) : 0.5;
      for (const s of grid.get(k) ?? []) {
        const clear = distToSegment(t.x, t.z, s.x1, s.z1, s.x2, s.z2) - s.hw;
        if (clear < minClear - 0.01) {
          onRoad.push(`(${t.x},${t.z}) clear=${clear.toFixed(2)}`);
          break;
        }
      }
      for (const j of jGrid.get(k) ?? []) {
        const clear = Math.hypot(t.x - j.x, t.z - j.z) - j.r;
        if (clear < minClear - 0.01) {
          onRoad.push(`(${t.x},${t.z}) jclear=${clear.toFixed(2)}`);
          break;
        }
      }
    }
    expect(onRoad.slice(0, 10)).toEqual([]);

    // No two trees stacked inside each other.
    const tGrid = new Map<string, [number, number][]>();
    const tooClose: string[] = [];
    for (const t of all) {
      const cx = Math.floor(t.x / 4);
      const cz = Math.floor(t.z / 4);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const [ox, oz] of tGrid.get(`${cx + dx},${cz + dz}`) ?? []) {
            if (Math.hypot(t.x - ox, t.z - oz) < 2.39) {
              tooClose.push(`(${t.x},${t.z}) vs (${ox},${oz})`);
            }
          }
        }
      }
      const key = `${cx},${cz}`;
      let list = tGrid.get(key);
      if (!list) { list = []; tGrid.set(key, list); }
      list.push([t.x, t.z]);
    }
    expect(tooClose.slice(0, 10)).toEqual([]);
  });
});
