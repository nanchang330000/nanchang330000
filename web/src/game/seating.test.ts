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
import { SEATED_LEG_DROP_M, seatedLegAngles } from './vrmAvatar';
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

  it('adds sidewalk curb elevation and exits sideways for streetscape benches', () => {
    const prop = { kind: 'bench' as const, x: 50, z: 60, yaw: 0, w: 2.1, d: 0.72, h: 0.98 };
    const s = seatFromStreetProp(prop, 't_1_2', 3);
    expect(s.id).toBe('street_bench_t_1_2_3');
    expect(s.title).toBe('街边长椅');
    expect(s.seatY).toBeCloseTo(STREET_BENCH_BASE_Y + WOOD_BENCH_SEAT_Y, 4);
    // yaw = 0 faces +Z, so the exit is lateral (along -X) at 1.55 m from the bench centre.
    expect(s.exitX).toBeCloseTo(50 - 1.55, 5);
    expect(s.exitZ).toBeCloseTo(60, 5);
    const lateral = Math.hypot(s.exitX - prop.x, s.exitZ - prop.z);
    const forward = (s.exitX - prop.x) * Math.sin(prop.yaw) + (s.exitZ - prop.z) * Math.cos(prop.yaw);
    expect(lateral).toBeCloseTo(1.55, 5);
    expect(forward).toBeCloseTo(0, 5);

    const shifted = seatFromStreetProp(prop, 't_1_2', 4, 0);
    expect(shifted.seatY).toBeCloseTo(WOOD_BENCH_SEAT_Y, 4);
    expect(shifted.seatY - s.seatY).toBeCloseTo(-STREET_BENCH_BASE_Y, 5);
  });

  it('builds seat leg angles so the shoe sole rests at the ground height', () => {
    expect(seatedLegAngles()).toEqual({ upperLegX: 1.50, lowerLegX: -1.46, footX: 0 });
    expect(seatedLegAngles(SEATED_LEG_DROP_M)).toEqual({ upperLegX: 1.50, lowerLegX: -1.46, footX: 0 });

    const high = seatedLegAngles(0.65);
    expect(1.50 - high.upperLegX).toBeCloseTo(0.254, 2);
    expect(high.lowerLegX + 1.46).toBeCloseTo(0.254, 2);
    expect(high.footX).toBe(0);

    const low = seatedLegAngles(0.37);
    expect(low.upperLegX).toBe(1.50);
    expect(low.lowerLegX).toBeLessThan(-1.46);
    expect(low.footX).toBeCloseTo(0.92, 2);

    expect(seatedLegAngles(5)).toEqual({ upperLegX: 0.75, lowerLegX: -0.71, footX: 0 });
    expect(seatedLegAngles(2)).toEqual(seatedLegAngles(0.86));
    expect(seatedLegAngles(0.1)).toEqual(seatedLegAngles(0.28));
    const floor = seatedLegAngles(0.28);
    expect(floor.upperLegX).toBe(1.50);
    expect(floor.footX).toBeCloseTo(Math.sqrt((SEATED_LEG_DROP_M - 0.28) / 0.22), 5);
  });

  it('builds apartment forecourt and hero landmark seats from content', () => {
    const content = {
      apartments: [{ spawn: { x: 2029, z: 2212.8, yaw: 1.487 } }],
      landmarks: [
        { id: 'lm_tengwangge', pos: { x: 3961.8, z: 2432.6 } },
        { id: 'lm_bayi_square', pos: { x: 6301.7, z: 3194.6 } },
        { id: 'lm_qiushui_square', pos: { x: 2941.8, z: 2300.0 } },
        { id: 'lm_shengjinta', pos: { x: 5848.1, z: 4629.0 } },
        { id: 'lm_wanshougong', pos: { x: 4581.9, z: 3173.5 } },
        { id: 'lm_zhongshan_arcade', pos: { x: 5196.4, z: 3033.4 } },
        { id: 'lm_nc_star', pos: { x: 1056.5, z: 5170.6 } },
        { id: 'lm_greenland_303', pos: { x: 1473.0, z: 1790.5 } },
      ],
    } as unknown as ContentPack;
    const seats = staticSeatSpots(content);
    // 2 apartment + 6 Tengwangge + 8 Bayi + 20 Qiushui + 5 Shengjinta + 4 Wanshougong + 3 Zhongshan + 4 NC Star + 4 Greenland
    expect(seats).toHaveLength(56);
    expect(seats.filter((s) => s.title === '长椅')).toHaveLength(7);
    expect(seats.filter((s) => s.title === '石凳')).toHaveLength(6);
    expect(seats.filter((s) => s.title === '江畔长椅')).toHaveLength(4);
    expect(seats.filter((s) => s.title === '街巷长椅')).toHaveLength(4);
    expect(seats.filter((s) => s.title === '骑楼长椅')).toHaveLength(3);

    // Qiushui outer ring: 8 benches at r = 46.2 on explicit angles; 123.75 and 236.25 deg clear the
    // west park pavilions at (-32.5, +-32.5). The hip sits 0.22 m forward of the bench centre.
    const qsOuterDeg = [0, 45, 90, 123.75, 180, 236.25, 270, 315];
    const qsOuterBench = (i: number) => {
      const s = seats.find((seat) => seat.id === `qs_outer_${i}`);
      expect(s).toBeDefined();
      const yaw = -((qsOuterDeg[i] * Math.PI) / 180) + Math.PI / 2;
      expect(s!.yaw).toBeCloseTo(yaw, 5);
      expect(s!.seatY).toBeCloseTo(1.05, 4);
      return { x: s!.x - Math.sin(yaw) * 0.22, z: s!.z - Math.cos(yaw) * 0.22 };
    };
    qsOuterDeg.forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const bench = qsOuterBench(i);
      expect(bench.x).toBeCloseTo(2941.8 + Math.cos(a) * 46.2, 2);
      expect(bench.z).toBeCloseTo(2300.0 + Math.sin(a) * 46.2, 2);
    });
    const qsOuter3 = qsOuterBench(3);
    const qsOuter5 = qsOuterBench(5);
    expect(qsOuter3.x).toBeCloseTo(2916.13, 2);
    expect(qsOuter3.z).toBeCloseTo(2338.41, 2);
    expect(qsOuter5.x).toBeCloseTo(2916.13, 2);
    expect(qsOuter5.z).toBeCloseTo(2261.59, 2);

    // Greenland 303 benches sit on the open plaza band beside the podium at x = 1473 +- 34.2,
    // z = 1790.5 + 6 / 15, facing +Z; the hip sits 0.22 m forward (+Z) of the bench centre.
    for (const sx of [-1, 1]) {
      for (const pz of [6.0, 15.0]) {
        const seat = seats.find((s) => s.id === `gl_bench_${sx}_${pz}`);
        expect(seat).toBeDefined();
        expect(seat!.yaw).toBe(0);
        expect(seat!.seatY).toBeCloseTo(1.13, 4);
        expect(seat!.x).toBeCloseTo(1473 + sx * 34.2, 4);
        expect(seat!.z).toBeCloseTo(1790.5 + pz + 0.22, 4);
      }
    }
    expect(seats.find((s) => s.id === 'site_bench_e1')?.seatY).toBeCloseTo(WOOD_BENCH_SEAT_Y, 4);
    expect(seats.find((s) => s.id === 'tw_bench_90_n')?.seatY).toBeCloseTo(STONE_BENCH_SEAT_Y, 4);
    expect(seats.find((s) => s.id === 'zs_bench_-2')?.seatY).toBeCloseTo(0.95, 4);

    // Wanshougong benches step out diagonally forward + along the lane so both the lane wall
    // (x = +-5.0) and the bench's own 0.7 x 2.3 m collider stay clear of the 0.45 m player radius.
    const wsBenches: Array<[number, number, number]> = [
      [-3.7, -2.2, -Math.PI / 2],
      [3.7, 4.8, Math.PI / 2],
      [-3.7, 12.0, -Math.PI / 2],
      [3.7, 19.0, Math.PI / 2],
    ];
    wsBenches.forEach(([bx, bz, yaw], i) => {
      const seat = seats.find((s) => s.id === `ws_bench_${i}`);
      expect(seat).toBeDefined();
      const dx = seat!.exitX - (4581.9 + bx);
      const dz = seat!.exitZ - (3173.5 + bz);
      const forward = dx * Math.sin(yaw) + dz * Math.cos(yaw);
      const lateral = dx * -Math.cos(yaw) + dz * Math.sin(yaw);
      expect(forward).toBeCloseTo(0.62, 4);
      expect(Math.abs(lateral)).toBeCloseTo(1.7, 4);
      // lane wall clearance: body edge stays inside |x| < 5.0
      expect(Math.abs(bx + dx) + 0.45).toBeLessThan(5.0);
      // own bench collider clearance: nearest point of the 0.35 x 1.15 half-extent box
      const qx = Math.max(0, Math.abs(dx) - 0.35);
      const qz = Math.max(0, Math.abs(dz) - 1.15);
      expect(Math.hypot(qx, qz)).toBeGreaterThan(0.45);
    });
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
