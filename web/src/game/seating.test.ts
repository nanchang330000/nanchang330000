import { describe, expect, it } from 'vitest';
import {
  findNearestSeat,
  seatExitCandidates,
  seatFromBench,
  seatFromStreetProp,
  staticSeatSpots,
  STONE_BENCH_SEAT_Y,
  STREET_BENCH_BASE_Y,
  WOOD_BENCH_SEAT_Y,
} from './seating';
import type { ContentPack } from './contentTypes';

describe('bench seating helpers', () => {
  it('computes forward hip seat offset and front exit along bench yaw', () => {
    const s = seatFromBench('b1', '长椅', 10, 20, Math.PI / 2, WOOD_BENCH_SEAT_Y, 0.05, 1.0);
    expect(s.x).toBeCloseTo(10.05, 5);
    expect(s.z).toBeCloseTo(20, 5);
    expect(s.exitX).toBeCloseTo(11.0, 5);
    expect(s.exitZ).toBeCloseTo(20, 5);
    expect(s.seatY).toBeCloseTo(0.4975, 4);
  });

  it('adds sidewalk curb elevation for streetscape benches', () => {
    const s = seatFromStreetProp(
      { kind: 'bench', x: 50, z: 60, yaw: 0, w: 2.1, d: 0.72, h: 0.98 },
      't_1_2',
      3,
    );
    expect(s.id).toBe('street_bench_t_1_2_3');
    expect(s.title).toBe('街边长椅');
    expect(s.seatY).toBeCloseTo(STREET_BENCH_BASE_Y + WOOD_BENCH_SEAT_Y, 4);
    expect(s.exitZ).toBeGreaterThan(s.z);
  });

  it('builds apartment forecourt and Tengwangge plaza seats from content', () => {
    const content = {
      apartments: [{ spawn: { x: 2029, z: 2212.8, yaw: 1.487 } }],
      landmarks: [{ id: 'lm_tengwangge', pos: { x: 3961.8, z: 2432.6 } }],
    } as unknown as ContentPack;
    const seats = staticSeatSpots(content);
    expect(seats).toHaveLength(8);
    expect(seats.filter((s) => s.title === '长椅')).toHaveLength(2);
    expect(seats.filter((s) => s.title === '石凳')).toHaveLength(6);
    expect(seats.find((s) => s.id === 'site_bench_e1')?.seatY).toBeCloseTo(WOOD_BENCH_SEAT_Y, 4);
    expect(seats.find((s) => s.id === 'tw_bench_90_n')?.seatY).toBeCloseTo(STONE_BENCH_SEAT_Y, 4);
  });

  it('selects only the closest seat inside interaction radius and orders exits front-first', () => {
    const near = seatFromBench('near', '长椅', 1, 0, 0, WOOD_BENCH_SEAT_Y);
    const far = seatFromBench('far', '长椅', 2.2, 0, 0, WOOD_BENCH_SEAT_Y);
    expect(findNearestSeat(0, 0, [far, near])?.id).toBe('near');
    expect(findNearestSeat(10, 10, [far, near])).toBeNull();
    const exits = seatExitCandidates(near);
    expect(exits).toHaveLength(6);
    expect(exits[0]).toEqual({ x: near.exitX, z: near.exitZ });
  });
});
