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
export function seatFromStreetProp(p: StreetPropSpot, tileKey: string, index: number): SeatSpot {
  return seatFromBench(
    `street_bench_${tileKey}_${index}`,
    '街边长椅',
    p.x,
    p.z,
    p.yaw,
    STREET_BENCH_BASE_Y + WOOD_BENCH_SEAT_Y,
  );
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
