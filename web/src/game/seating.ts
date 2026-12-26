import type { ContentPack } from './contentTypes';
import { spawnSiteProps } from './apartmentSite';
import type { StreetPropSpot } from './streetscape';

export interface SeatSpot {
  id: string;
  title: string;
  /** World X/Z where the seated avatar's hips rest. */
  x: number;
  z: number;
  /** Direction the seated avatar faces (+Z at yaw = 0). */
  yaw: number;
  /** Exact top height of the seat surface in world metres. */
  seatY: number;
  /** Preferred stand-up spot in front of the seat. */
  exitX: number;
  exitZ: number;
}

/** Top surface height of wooden bench slats (5 slats centred at y = 0.47, thickness 0.055). */
export const WOOD_BENCH_SEAT_Y = 0.47 + 0.055 / 2;
/** Streetscape benches sit on top of the 0.118 m sidewalk curb. */
export const STREET_BENCH_BASE_Y = 0.118;
/** Top surface height of Tengwangge granite plaza benches (0.42 + 0.16). */
export const STONE_BENCH_SEAT_Y = 0.58;
export const SEAT_INTERACT_RADIUS_M = 2.6;

/** Compute a seat spot shifted slightly forward of the backrest and its clear front exit point. */
export function seatFromBench(
  id: string,
  title: string,
  benchX: number,
  benchZ: number,
  yaw: number,
  seatY: number,
  forwardOffset = 0.04,
  exitDist = 1.05,
): SeatSpot {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return {
    id,
    title,
    x: benchX + fx * forwardOffset,
    z: benchZ + fz * forwardOffset,
    yaw,
    seatY,
    exitX: benchX + fx * exitDist,
    exitZ: benchZ + fz * exitDist,
  };
}

/** Convert a loaded tile's instanced street bench prop into a sittable spot. */
export function seatFromStreetProp(
  p: StreetPropSpot,
  tileKey: string,
  index: number,
  baseY = STREET_BENCH_BASE_Y,
): SeatSpot {
  const seat = seatFromBench(
    `street_bench_${tileKey}_${index}`,
    '街边长椅',
    p.x,
    p.z,
    p.yaw,
    baseY + WOOD_BENCH_SEAT_Y,
    0.04,
    0.85,
  );
  // Stand up sideways onto the sidewalk instead of forward into the road.
  const rx = -Math.cos(p.yaw);
  const rz = Math.sin(p.yaw);
  seat.exitX = p.x + rx * 1.55;
  seat.exitZ = p.z + rz * 1.55;
  return seat;
}

/** Static plaza seats: the apartment forecourt wooden benches and Tengwangge east-plaza stone benches. */
export function staticSeatSpots(content: Pick<ContentPack, 'apartments' | 'landmarks'>): SeatSpot[] {
  const out: SeatSpot[] = [];
  const apt = content.apartments?.[0];
  if (apt) {
    for (const p of spawnSiteProps(apt.spawn)) {
      if (p.kind !== 'bench') continue;
      out.push(seatFromBench(p.id, '长椅', p.x, p.z, p.yaw, WOOD_BENCH_SEAT_Y));
    }
  }
  const tw = content.landmarks?.find((l) => l.id === 'lm_tengwangge');
  if (tw) {
    // Matches scripts/blender/build_tengwangge.py (AXIS = -0.2967, s in (66, 90, 114), l = +-21.8).
    const axis = -0.2967;
    const ca = Math.cos(axis);
    const sa = Math.sin(axis);
    for (const s of [66.0, 90.0, 114.0]) {
      for (const side of [-1, 1]) {
        const l = side * 21.8;
        const bx = tw.pos.x + s * ca - l * sa;
        const bz = tw.pos.z - s * sa - l * ca;
        out.push(seatFromBench(`tw_bench_${s}_${side < 0 ? 'n' : 's'}`, '石凳', bx, bz, axis, STONE_BENCH_SEAT_Y, 0.06, 1.0));
      }
    }
  }
  const lmMap = new Map((content.landmarks ?? []).map((l) => [l.id, l.pos]));
  const bayi = lmMap.get('lm_bayi_square');
  if (bayi) {
    // Matches scripts/blender/build_bayi.py (seat top = 0.82 + 0.16 = 0.98).
    for (const bx of [-11.5, 11.5]) {
      const yaw = bx < 0 ? -Math.PI / 2 : Math.PI / 2;
      for (const bz of [-42.0, -22.0, 22.0, 42.0]) {
        out.push(seatFromBench(`bayi_bench_${bx}_${bz}`, '广场长椅', bayi.x + bx, bayi.z + bz, yaw, 0.98, 0.28, 1.25));
      }
    }
  }
  const qs = lmMap.get('lm_qiushui_square');
  if (qs) {
    // Matches scripts/blender/build_qiushui.py (riverside + inner/outer ring benches).
    for (const zz of [-15.0, -5.0, 5.0, 15.0]) {
      out.push(seatFromBench(`qs_river_${zz}`, '江畔长椅', qs.x + 51.8, qs.z + zz, Math.PI / 2, 1.28, 0.22, 1.2));
    }
    // Outer-ring bench angles in degrees, matching build_qiushui.py; 123.75 and 236.25 clear the west pavilions.
    const outerDeg = [0, 45, 90, 123.75, 180, 236.25, 270, 315];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8.0) * Math.PI * 2.0 + Math.PI / 8.0;
      out.push(seatFromBench(`qs_inner_${i}`, '广场长椅', qs.x + Math.cos(a) * 34.0, qs.z + Math.sin(a) * 34.0, -a + Math.PI / 2, 1.05, 0.22, 1.25));
      const ba = (outerDeg[i] * Math.PI) / 180;
      out.push(seatFromBench(`qs_outer_${i}`, '广场长椅', qs.x + Math.cos(ba) * 46.2, qs.z + Math.sin(ba) * 46.2, -ba + Math.PI / 2, 1.05, 0.22, 1.25));
    }
  }
  const sj = lmMap.get('lm_shengjinta');
  if (sj) {
    // Matches scripts/blender/build_shengjinta.py (seat top = 0.62 + 0.10 = 0.72).
    const benches: Array<[number, number, number]> = [
      [-22.0, 7.0, Math.PI / 2],
      [22.0, 7.0, Math.PI / 2],
      [0.0, -24.0, 0.0],
      [-22.0, -7.0, -Math.PI / 2],
      [22.0, -7.0, -Math.PI / 2],
    ];
    benches.forEach(([bx, bz, yaw], i) => {
      out.push(seatFromBench(`sj_bench_${i}`, '长椅', sj.x + bx, sj.z + bz, yaw, 0.72, 0.06, 1.1));
    });
  }
  const ws = lmMap.get('lm_wanshougong');
  if (ws) {
    // Matches scripts/blender/build_wanshougong.py (seat top = 0.85 + 0.10 = 0.95).
    const benches: Array<[number, number, number]> = [
      [-3.7, -2.2, -Math.PI / 2],
      [3.7, 4.8, Math.PI / 2],
      [-3.7, 12.0, -Math.PI / 2],
      [3.7, 19.0, Math.PI / 2],
    ];
    benches.forEach(([bx, bz, yaw], i) => {
      // Benches face the shop wall 1.3 m away and have their own 0.7 x 2.3 m collider, so a
      // straight front exit has no clear radius; step out diagonally forward and along the lane.
      const seat = seatFromBench(`ws_bench_${i}`, '街巷长椅', ws.x + bx, ws.z + bz, yaw, 0.95, 0.04, 0.62);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -Math.cos(yaw);
      const rz = Math.sin(yaw);
      seat.exitX = ws.x + bx + fx * 0.62 + rx * 1.7;
      seat.exitZ = ws.z + bz + fz * 0.62 + rz * 1.7;
      out.push(seat);
    });
  }
  const zs = lmMap.get('lm_zhongshan_arcade');
  if (zs) {
    // Matches scripts/blender/build_zhongshan.py (seat top = 0.85 + 0.10 = 0.95, facing +Z).
    for (const bx of [-40.0, -2.0, 36.0]) {
      out.push(seatFromBench(`zs_bench_${bx}`, '骑楼长椅', zs.x + bx, zs.z + 10.0, 0.0, 0.95, 0.06, 1.1));
    }
  }
  const ns = lmMap.get('lm_nc_star');
  if (ns) {
    // Matches scripts/blender/build_ncstar.py (seat top = 0.75 + 0.18 = 0.93).
    for (const [i, a] of ([0.55, Math.PI - 0.55, Math.PI + 0.55, 2 * Math.PI - 0.55] as const).entries()) {
      out.push(seatFromBench(`ns_bench_${i}`, '广场长椅', ns.x + Math.cos(a) * 20.5, ns.z + Math.sin(a) * 20.5, -a + Math.PI / 2, 0.93, 0.2, 1.2));
    }
  }
  // Greenland 303 benches sit on the open plaza band west and east of the podium wall.
  const gl = lmMap.get('lm_greenland_303');
  if (gl) {
    // Matches scripts/blender/build_greenland.py (seat top = 0.95 + 0.18 = 1.13, facing +Z).
    for (const sx of [-1, 1]) {
      for (const pz of [6.0, 15.0]) {
        out.push(seatFromBench(`gl_bench_${sx}_${pz}`, '广场长椅', gl.x + sx * 34.2, gl.z + pz, 0.0, 1.13, 0.22, 1.25));
      }
    }
  }
  return out;
}

/** Return the closest seat within `radius` metres of (x, z), or null. */
export function findNearestSeat(
  x: number,
  z: number,
  seats: Iterable<SeatSpot>,
  radius = SEAT_INTERACT_RADIUS_M,
): SeatSpot | null {
  let best: SeatSpot | null = null;
  let bestD = radius;
  for (const s of seats) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** Candidate stand-up points ordered front -> sides -> back so standing never traps the player. */
export function seatExitCandidates(seat: SeatSpot): Array<{ x: number; z: number }> {
  const fx = Math.sin(seat.yaw);
  const fz = Math.cos(seat.yaw);
  const rx = -Math.cos(seat.yaw);
  const rz = Math.sin(seat.yaw);
  return [
    { x: seat.exitX, z: seat.exitZ },
    { x: seat.x + fx * 0.95 + rx * 0.85, z: seat.z + fz * 0.95 + rz * 0.85 },
    { x: seat.x + fx * 0.95 - rx * 0.85, z: seat.z + fz * 0.95 - rz * 0.85 },
    { x: seat.x + rx * 1.45, z: seat.z + rz * 1.45 },
    { x: seat.x - rx * 1.45, z: seat.z - rz * 1.45 },
    { x: seat.x - fx * 1.15, z: seat.z - fz * 1.15 },
  ];
}
