import { describe, expect, it } from 'vitest';
import { extractSportsCourts } from './sportsCourts';
import type { LanduseDoc } from './landuse';

describe('extractSportsCourts', () => {
  it('classifies basketball and soccer pitches from OSM polygons and skips non-pitch or oversized areas', () => {
    const doc: LanduseDoc = {
      schema_version: 1,
      kinds: ['park', 'pitch'],
      path_classes: [],
      trees: [],
      paths: [],
      areas: [
        // Park (ignored)
        [0, [0, 0, 30, 0, 30, 16, 0, 16]],
        // Standard basketball court (28 x 15)
        [1, [100, 100, 128, 100, 128, 115, 100, 115]],
        // Soccer pitch (100 x 64)
        [1, [500, 200, 600, 200, 600, 264, 500, 264]],
        // Huge stadium complex (skipped)
        [1, [0, 0, 400, 0, 400, 300, 0, 300]],
      ],
    };
    const courts = extractSportsCourts(doc);
    expect(courts).toHaveLength(2);
    expect(courts[0].kind).toBe('basketball');
    expect(courts[0].cx).toBeCloseTo(114, 1);
    expect(courts[0].cz).toBeCloseTo(107.5, 1);
    expect(courts[1].kind).toBe('soccer');
    expect(courts[1].length).toBeGreaterThan(60);
  });
});
