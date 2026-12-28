import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { buildRiverfrontDetails, extractBankSegments, riverfrontColliders } from './riverfront';
import { circleOverlaps } from './worldMath';
import type { ContentPack, Manifest } from './contentTypes';

describe('extractBankSegments', () => {
  it('keeps true inland bank edges while skipping border clips and bridge landings', () => {
    const manifest = {
      world_span_x_m: 1000,
      world_span_z_m: 1000,
      bridges: [
        { id: 'b1', name: 'Test Bridge', kind: 'bridge', x1: 200, z1: 500, x2: 800, z2: 500, half_width: 12 },
      ],
      water: {
        river: {
          polygons: [
            // Rectangular river strip running N-S across x=300..700
            [[300, 0], [700, 0], [700, 1000], [300, 1000]],
          ],
        },
        lakes: [],
      },
    } as unknown as Manifest;
    const segs = extractBankSegments(manifest);
    expect(segs.length).toBeGreaterThan(0);
    // All kept segments must lie along the east/west banks (x=300 or x=700), never border z=0 or z=1000
    for (const s of segs) {
      expect(Math.abs(s.x - 300) < 1 || Math.abs(s.x - 700) < 1).toBe(true);
      expect(Math.abs(s.z - 500)).toBeGreaterThan(45);
    }
    const cols = riverfrontColliders(manifest, [{ x: 300, z: 200, r: 10 }], segs);
    expect(cols.length).toBeGreaterThan(0);
    // Seawall stops walking through the embankment and clears the requested opening
    expect(circleOverlaps(300, 200, 0.65, cols)).toBe(false);
    expect(circleOverlaps(700, 200, 0.65, cols, 0.9)).toBe(true);
  });

  it('leaves fishing spots, cruise docks, and landmark approaches clear in shipped world', () => {
    const mp = path.resolve(process.cwd(), '../world-build/manifest.json');
    const cp = path.resolve(process.cwd(), '../world-build/content.json');
    if (!fs.existsSync(mp) || !fs.existsSync(cp)) return;
    const manifest = JSON.parse(fs.readFileSync(mp, 'utf8')) as Manifest;
    const content = JSON.parse(fs.readFileSync(cp, 'utf8')) as ContentPack;
    const clearZones = [
      ...(content.fishing_spots ?? []).map((s) => ({ x: s.pos.x, z: s.pos.z, r: 9 })),
      ...(content.cruises ?? []).flatMap((c) => c.docks.map((d) => ({ x: d.pos.x, z: d.pos.z, r: 10 }))),
    ];
    const cols = riverfrontColliders(manifest, clearZones);
    expect(cols.length).toBeGreaterThan(100);
    for (const s of content.fishing_spots ?? []) {
      const lx = s.pos.x - Math.sin(s.yaw ?? 0) * 5;
      const lz = s.pos.z - Math.cos(s.yaw ?? 0) * 5;
      expect(circleOverlaps(lx, lz, 0.65, cols), s.id).toBe(false);
    }
    for (const c of content.cruises ?? []) {
      for (const d of c.docks) {
        expect(circleOverlaps(d.pos.x, d.pos.z, 0.65, cols), d.id).toBe(false);
      }
    }
  });
});

describe('riverfront promenade details', () => {
  it('adds coping and mid-rail instancing while keeping colliders unchanged', () => {
    const manifest = {
      world_span_x_m: 1000,
      world_span_z_m: 1000,
      bridges: [],
      water: {
        river: { polygons: [[[300, 0], [700, 0], [700, 1000], [300, 1000]]] },
        lakes: [],
      },
    } as unknown as Manifest;
    const visual = buildRiverfrontDetails(manifest);
    let instanced = 0;
    visual.group.traverse((obj) => { if ((obj as THREE.InstancedMesh).isInstancedMesh) instanced++; });
    expect(instanced).toBe(5);
    expect(visual.colliders).toEqual(riverfrontColliders(manifest));
    visual.dispose();
  });
});
