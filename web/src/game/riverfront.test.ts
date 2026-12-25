import { describe, expect, it } from 'vitest';
import { extractBankSegments } from './riverfront';
import type { Manifest } from './contentTypes';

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
  });
});
