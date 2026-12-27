import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { buildInfillMeshes, generateInfillBuildings, infillFootprintSamples } from './infill';
import { landmarkApproach } from './collision';
import type { LanduseDoc } from './landuse';
import { circleOverlaps, inWater, isNearRoad } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

const worldDir = path.resolve(process.cwd(), '../world-build');
const manifestPath = path.join(worldDir, 'manifest.json');
const landusePath = path.join(worldDir, 'landuse.json');
const contentPath = path.resolve(process.cwd(), '../content/content.json');
const hasWorld = fs.existsSync(manifestPath) && fs.existsSync(landusePath) && fs.existsSync(contentPath);

describe('procedural low-rise block infill', () => {
  it.skipIf(!hasWorld)('fills sparse blocks deterministically while staying off roads, water, spawn and landmark approaches', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const doc = JSON.parse(fs.readFileSync(landusePath, 'utf8')) as LanduseDoc;
    const content = JSON.parse(fs.readFileSync(contentPath, 'utf8')) as ContentPack;
    const a = generateInfillBuildings(manifest, doc, content);
    const b = generateInfillBuildings(manifest, doc, content);
    expect(a.length).toBeGreaterThan(400);
    expect(a.length).toBe(b.length);
    expect(a[0]).toEqual(b[0]);
    expect(a[a.length - 1]).toEqual(b[b.length - 1]);

    const spawn = content.apartments[0].spawn;
    const approaches = content.landmarks
      .map((lm) => landmarkApproach(lm.id, lm.pos.x, lm.pos.z))
      .filter((p): p is { x: number; z: number } => !!p);

    const issues: string[] = [];
    for (const ib of a) {
      if (ib.h < 5.5 || ib.h > 19) issues.push(`height:${ib.h}`);
      if (inWater(ib.x, ib.z, manifest)) issues.push(`water:(${ib.x},${ib.z})`);
      // Dense perimeter + interior samples must not touch any road corridor, bridge deck, or water polygon.
      const samples = infillFootprintSamples(ib.x, ib.z, ib.w, ib.d, ib.yaw ?? 0);
      if (samples.some(([qx, qz]) => isNearRoad(qx, qz, manifest, 0))) issues.push(`road:(${ib.x},${ib.z})`);
      if (samples.some(([qx, qz]) => inWater(qx, qz, manifest))) issues.push(`water-edge:(${ib.x},${ib.z})`);
      if (Math.hypot(ib.x - spawn.x, ib.z - spawn.z) < 24) issues.push(`spawn:(${ib.x},${ib.z})`);
      // Verify the rendered box stays clear of every landmark approach point.
      for (const ap of approaches) {
        if (circleOverlaps(ap.x, ap.z, 1.0, [ib])) issues.push(`approach:(${ap.x},${ap.z})`);
      }
      if (issues.length >= 10) break;
    }
    expect(issues).toEqual([]);

    // Every landmark gets a surrounding collar of town fabric instead of sitting as an island.
    for (const lm of content.landmarks) {
      const near = a.filter((ib) => Math.hypot(ib.x - lm.pos.x, ib.z - lm.pos.z) <= 300).length;
      expect(near, `landmark collar ${lm.id}`).toBeGreaterThanOrEqual(4);
    }

    // Verify collision orientation matches Three.js rotateY(yaw) on a rotated building corner.
    const rotated = a.find((x) => Math.abs(x.yaw ?? 0) > 0.2)!;
    expect(rotated).toBeTruthy();
    const ry = rotated.yaw ?? 0;
    const cornerLocal = new THREE.Vector3(rotated.w / 2 - 0.1, 0, rotated.d / 2 - 0.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    expect(circleOverlaps(rotated.x + cornerLocal.x, rotated.z + cornerLocal.z, 0.2, [rotated])).toBe(true);
    const outsideLocal = new THREE.Vector3(rotated.w / 2 + 2.0, 0, rotated.d / 2 + 2.0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    expect(circleOverlaps(rotated.x + outsideLocal.x, rotated.z + outsideLocal.z, 0.2, [rotated])).toBe(false);

    // Instanced mesh builder emits walls + roof caps + commercial shopfront strips + rooftop units.
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const built = buildInfillMeshes(a, geo, mat);
    expect(built.group.children.length).toBe(4);
    expect(built.group.children.every((c) => (c as THREE.InstancedMesh).isInstancedMesh)).toBe(true);
    built.dispose();
    geo.dispose();
    mat.dispose();
  });
});
