import { describe, expect, it } from 'vitest';
import { buildColliderIndex, canStand, circleOverlaps, clampCameraBoom, compassLabel, distToSegment, hash2, inCrossing, inWater, isRestorableLocation, pointInPolygon, pushCircleOut, resolveGroundMove, usableRideStart, zoneAt } from './worldMath';
import type { Manifest } from './contentTypes';

function miniManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 8, rows: 8 }, world_span_m: 6000, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 1, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [[[1000, 0], [1400, 0], [1400, 1000], [1000, 1000]]] }, lakes: [] },
    bridges: [{ id: 'b1', name: '桥', kind: 'bridge', stamp_id: 's1', x1: 900, z1: 500, x2: 1500, z2: 500, half_width: 30 }],
    landmarks: [], spawn: { id: 'x', x: 100, z: 100, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('worldMath', () => {
  it('pointInPolygon handles inside and outside', () => {
    const poly = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(pointInPolygon(5, 5, poly)).toBe(true);
    expect(pointInPolygon(15, 5, poly)).toBe(false);
    expect(pointInPolygon(-1, -1, poly)).toBe(false);
  });

  it('distToSegment measures perpendicular and endpoint distance', () => {
    expect(distToSegment(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(distToSegment(-3, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(distToSegment(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
  });

  it('river blocks standing except on bridge corridors', () => {
    const m = miniManifest();
    expect(canStand(1200, 200, m)).toBe(false);
    expect(canStand(1200, 500, m)).toBe(true);
    expect(canStand(1200, 540, m)).toBe(false);
    expect(canStand(300, 300, m)).toBe(true);
    expect(canStand(5, 5, m)).toBe(false);
  });

  it('inWater grid acceleration matches exact polygon tests inside, outside and on banks', () => {
    const m = miniManifest();
    m.water.lakes = [
      { name: '菱形湖', polygon: [[2000, 1000], [2300, 1300], [2000, 1600], [1700, 1300]] },
      { name: '方湖', polygon: [[2500, 2000], [2560, 2000], [2560, 2060], [2500, 2060]] },
    ];
    const exact = (x: number, z: number): boolean => {
      for (const poly of [...m.water.river.polygons, ...m.water.lakes.map((l) => l.polygon)]) {
        if (pointInPolygon(x, z, poly)) return true;
      }
      return false;
    };
    const pts: [number, number][] = [
      [1200, 500], [999, 500], [1001, 500], [1401, 500], [1200, -1], [1200, 1001],
      [2000, 1300], [2300, 1300], [1700, 1300], [2000, 1010], [2000, 1590], [2001, 1299],
      [2530, 2030], [2499, 2030], [2561, 2030], [2530, 2061],
      [0, 0], [500, 500], [3000, 3000], [2000, 900], [2000, 1700],
    ];
    for (let i = 0; i < 400; i++) {
      pts.push([500 + (i * 137.3) % 2600, 100 + (i * 91.7) % 2400]);
    }
    for (const [x, z] of pts) {
      expect(inWater(x, z, m), `(${x},${z})`).toBe(exact(x, z));
    }
  });

  it('footbridge corridors are walkable across water', () => {
    const m = miniManifest();
    m.footbridges = [{ id: 'fb', width: 6, points: [[900, 250], [1500, 250]] }];
    expect(canStand(1200, 250, m)).toBe(true);
    expect(canStand(1200, 254, m)).toBe(false);
    expect(canStand(1200, 200, m)).toBe(false);
  });

  it('inCrossing checks trigger distance', () => {
    const m = miniManifest();
    expect(inCrossing(1200, 500, m.bridges[0])).toBe(true);
    expect(inCrossing(1200, 531, m.bridges[0])).toBe(false);
  });

  it('pushCircleOut resolves penetration', () => {
    const box = [{ x: 0, z: 0, w: 10, d: 10, h: 20 }];
    const pushed = pushCircleOut(4.5, 0, 1, box);
    expect(pushed.x).toBeCloseTo(6);
    expect(pushed.z).toBeCloseTo(0);
    const inside = pushCircleOut(1, 0, 1, box);
    expect(inside.x).toBeCloseTo(6);
    const free = pushCircleOut(20, 20, 1, box);
    expect(free).toEqual({ x: 20, z: 20 });
  });

  it('pushCircleOut supports rotated boxes', () => {
    const rotated = [{ x: 0, z: 0, w: 10, d: 2, h: 10, yaw: Math.PI / 2 }]; // long axis now along z
    const pushed = pushCircleOut(0, 4.5, 1, rotated); // inside the long side, near z end
    expect(pushed.z).toBeCloseTo(6, 5);
    expect(pushed.x).toBeCloseTo(0, 5);
    const side = pushCircleOut(1.4, 0, 1, rotated); // 1.4 m along x: box half width is 1
    expect(side.x).toBeCloseTo(2, 5);
  });

  it('pushCircleOut resolves circle colliders and multi-collider corners', () => {
    const circles = [{ shape: 'circle' as const, x: 0, z: 0, r: 2, h: 3 }];
    const pushed = pushCircleOut(1, 0, 1, circles);
    expect(pushed.x).toBeCloseTo(3, 5);
    expect(pushed.z).toBeCloseTo(0, 5);
    expect(circleOverlaps(1, 0, 1, circles)).toBe(true);
    expect(circleOverlaps(pushed.x, pushed.z, 1, circles)).toBe(false);

    const corner = [
      { shape: 'box' as const, x: 300, z: 300, w: 4, d: 4, h: 5 },
      { shape: 'box' as const, x: 303.2, z: 300, w: 4, d: 4, h: 5 },
    ];
    const out = pushCircleOut(302.8, 300, 0.8, corner);
    expect(circleOverlaps(out.x, out.z, 0.8, corner)).toBe(false);
    expect(canStand(out.x, out.z, miniManifest())).toBe(true);
  });

  it('resolveGroundMove never tunnels through thin walls and slides along them', () => {
    const m = miniManifest();
    const wall = [{ shape: 'box' as const, x: 300, z: 300, w: 1, d: 40, h: 4 }];
    const hit = resolveGroundMove(280, 300, 320, 300, 0.65, m, wall);
    expect(hit.x).toBeLessThanOrEqual(299.5 - 0.65 + 1e-6);
    expect(circleOverlaps(hit.x, hit.z, 0.65, wall)).toBe(false);
    expect(hit.z).toBeCloseTo(300, 5);

    const slide = resolveGroundMove(280, 300, 320, 305, 0.65, m, wall);
    expect(slide.x).toBeLessThanOrEqual(299.5 - 0.65 + 1e-6);
    expect(slide.z).toBeGreaterThan(303);
    expect(circleOverlaps(slide.x, slide.z, 0.65, wall)).toBe(false);
  });

  it('resolveGroundMove respects water and map bounds', () => {
    const m = miniManifest();
    const from = resolveGroundMove(950, 200, 1100, 200, 0.65, m, []);
    expect(from.x).toBeLessThan(1000);
    expect(canStand(from.x, from.z, m)).toBe(true);
  });

  it('zoneAt detects dignity zone membership', () => {
    const zones = [{ id: 'z', name: '庄重区', speed_limit_mps: 1.2, polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][] }];
    expect(zoneAt(5, 5, zones)?.id).toBe('z');
    expect(zoneAt(50, 5, zones)).toBeNull();
  });

  it('inWater finds river and lake interiors and rejects points outside their bounding boxes', () => {
    const m = miniManifest();
    m.water.lakes.push({ name: '湖', polygon: [[200, 200], [300, 200], [300, 300], [200, 300]] });
    expect(inWater(1200, 500, m)).toBe(true);
    expect(inWater(250, 250, m)).toBe(true);
    expect(inWater(999, 500, m)).toBe(false);
    expect(inWater(320, 320, m)).toBe(false);
    expect(inWater(500, 500, m)).toBe(false);
  });

  it('isRestorableLocation accepts land points and rejects water, bounds and NaN', () => {
    const m = miniManifest();
    expect(isRestorableLocation(100, 100, m)).toBe(true);
    expect(isRestorableLocation(1200, 300, m)).toBe(false); // river away from the bridge
    expect(isRestorableLocation(1200, 500, m)).toBe(true); // bridge crossing
    expect(isRestorableLocation(5, 5, m)).toBe(false); // outside 15 m margin
    expect(isRestorableLocation(Number.NaN, 100, m)).toBe(false);
  });

  it('usableRideStart ignores the (0,0) fallback and unusable peer coordinates', () => {
    const m = miniManifest();
    expect(usableRideStart(200, 300, m)).toEqual({ x: 200, z: 300 });
    expect(usableRideStart(0, 0, m)).toBeNull();
    expect(usableRideStart(1200, 300, m)).toBeNull(); // water
    expect(usableRideStart(Number.NaN, 100, m)).toBeNull();
    expect(usableRideStart(undefined, 100, m)).toBeNull();
  });

  it('hash2 is deterministic and in range', () => {
    expect(hash2(12, 34)).toBe(hash2(12, 34));
    const v = hash2(1234.5, 6789.1);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  });

  it('compassLabel maps yaw', () => {
    expect(typeof compassLabel(0)).toBe('string');
  });

  it('height-aware collision lets jump clearance pass a low curb but keeps tall cars solid', () => {
    const curb = [{ shape: 'box' as const, x: 300, z: 300, w: 10, d: 0.2, h: 0.12 }];
    expect(circleOverlaps(300, 300, 0.65, curb)).toBe(true);
    expect(circleOverlaps(300, 300, 0.65, curb, 0.12)).toBe(false);
    expect(circleOverlaps(300, 300, 0.65, curb, 0.2)).toBe(false);
    expect(pushCircleOut(300, 300, 0.65, curb, 4, 0.2)).toEqual({ x: 300, z: 300 });
    const pushed = pushCircleOut(300, 300, 0.65, curb);
    expect(Math.abs(pushed.z - 300)).toBeCloseTo(0.75, 5);

    const car = [{ shape: 'box' as const, x: 300, z: 300, w: 1.9, d: 4.3, h: 1.55 }];
    expect(circleOverlaps(300, 300, 0.65, car, 0.9)).toBe(true);
    expect(pushCircleOut(300, 300, 0.65, car, 4, 0.9)).not.toEqual({ x: 300, z: 300 });

    const m = miniManifest();
    const grounded = resolveGroundMove(300, 297, 300, 303, 0.5, m, curb);
    expect(grounded.z).toBeLessThan(300 - 0.1 - 0.5 + 1e-6);
    expect(circleOverlaps(grounded.x, grounded.z, 0.5, curb)).toBe(false);
    const jumped = resolveGroundMove(300, 297, 300, 303, 0.5, m, curb, 0.3, 0.2);
    expect(jumped.z).toBeCloseTo(303, 5);
    expect(jumped.blocked).toBe(false);
  });

  it('ColliderIndex indexes rotated boxes and circles and dedupes multi-cell hits', () => {
    const rotated = { shape: 'box' as const, x: 100, z: 100, w: 40, d: 1, h: 0.12, yaw: Math.PI / 4 };
    const circle = { shape: 'circle' as const, x: 134, z: 100, r: 1.5, h: 3 };
    const far = { shape: 'box' as const, x: 500, z: 500, w: 4, d: 4, h: 3 };
    const index = buildColliderIndex([rotated, circle, far], 16);
    expect(index.query(134, 100, 0.5)).toEqual([circle]);
    const near = index.query(100, 100, 40);
    expect(near.filter((c) => c === rotated).length).toBe(1);
    expect(near).toContain(circle);
    expect(near).not.toContain(far);
    // the rotated box's long axis runs along (+x, -z); its AABB spans many cells
    const onAxis = 100 + 12 * Math.SQRT1_2;
    const onAxisHits = index.query(onAxis, 200 - onAxis, 1);
    expect(onAxisHits).toContain(rotated);
    expect(circleOverlaps(onAxis, 200 - onAxis, 0.1, onAxisHits)).toBe(true);
    const offAxis = index.query(onAxis, onAxis, 1);
    expect(circleOverlaps(onAxis, onAxis, 0.1, offAxis)).toBe(false);
    expect(index.query(500, 500, 2)).toEqual([far]);
    expect(index.query(-300, -300, 2)).toEqual([]);
  });

  it('clampCameraBoom pulls in before walls and ignores low roofs or open air', () => {
    const wall = [{ shape: 'box' as const, x: -5, z: 0, w: 2, d: 12, h: 20 }];
    const dx = -0.95;
    const dz = 0;
    const dy = 0.32;
    const blocked = clampCameraBoom(0, 1.7, 0, dx, dy, dz, 9, wall);
    expect(blocked).toBeLessThan(4.2);
    expect(blocked).toBeGreaterThan(2.4);
    const low = [{ shape: 'box' as const, x: -5, z: 0, w: 2, d: 12, h: 1.2 }];
    expect(clampCameraBoom(0, 1.7, 0, dx, dy, dz, 9, low)).toBe(9);
    expect(clampCameraBoom(0, 1.7, 0, dx, dy, dz, 9, [])).toBe(9);
    // a thin pole to the side of the boom must not pull the camera
    const pole = [{ shape: 'circle' as const, x: -3, z: 4, r: 0.2, h: 5 }];
    expect(clampCameraBoom(0, 1.7, 0, dx, dy, dz, 9, pole)).toBe(9);
    // a tree crown (vertical band) blocks the boom only when the ray is inside its band
    const crown = [{ shape: 'circle' as const, x: -5, z: 0, r: 2.0, h: 7, base: 2.3 }];
    expect(clampCameraBoom(0, 1.7, 0, -1, 0.02, 0, 9, crown)).toBe(9);
    const throughCrown = clampCameraBoom(0, 1.7, 0, -1, 0.3, 0, 9, crown);
    expect(throughCrown).toBeLessThan(4.2);
    expect(throughCrown).toBeGreaterThan(2.2);
  });
});
