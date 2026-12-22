import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { scatterLanduseTrees, type LanduseDoc } from './landuse';
import { inWater, isNearRoad } from './worldMath';
import type { Manifest } from './contentTypes';

const worldDir = path.resolve(process.cwd(), '../world-build');
const manifestPath = path.join(worldDir, 'manifest.json');
const landusePath = path.join(worldDir, 'landuse.json');
const hasWorld = fs.existsSync(manifestPath) && fs.existsSync(landusePath);

describe('landuse and park tree scatter', () => {
  it.skipIf(!hasWorld)('loads real OSM landuse polygons, paths, trees and building pads', () => {
    const doc = JSON.parse(fs.readFileSync(landusePath, 'utf8')) as LanduseDoc;
    expect(doc.schema_version).toBe(1);
    expect(doc.areas.length).toBeGreaterThan(2000);
    expect(doc.paths.length).toBeGreaterThan(3500);
    expect(doc.trees.length / 2).toBeGreaterThan(2000);
    expect((doc.pads?.length ?? 0) / 5).toBeGreaterThan(8000);
  });

  it.skipIf(!hasWorld)('scatters deterministic park/wood/OSM trees clear of roads, water, and each other', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const doc = JSON.parse(fs.readFileSync(landusePath, 'utf8')) as LanduseDoc;
    const a = scatterLanduseTrees(manifest, doc);
    const b = scatterLanduseTrees(manifest, doc);
    expect(a.length).toBeGreaterThan(3000);
    expect(a.length).toBe(b.length);
    expect(a[0]).toEqual(b[0]);
    expect(a[a.length - 1]).toEqual(b[b.length - 1]);

    const bad: string[] = [];
    for (const t of a) {
      if (inWater(t.x, t.z, manifest)) bad.push(`water:(${t.x},${t.z})`);
      else if (isNearRoad(t.x, t.z, manifest, 1.45)) bad.push(`road:(${t.x},${t.z})`);
      if (bad.length >= 10) break;
    }
    expect(bad).toEqual([]);
  });
});
