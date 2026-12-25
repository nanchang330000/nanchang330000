import type { ContentPack, Manifest } from '../contentTypes';
import { type BoxCollider, canStand, inWater, isNearRoad, spanX, spanZ } from '../worldMath';
import { scatterTrees, type TreeSpot } from '../scenery';
import { WALKER_LOOPS } from '../cityLife';

export interface LampSpot { x: number; z: number; yaw: number; s: number }

export type StreetPropKind = 'bench' | 'planter' | 'bin';

export interface StreetPropSpot {
  kind: StreetPropKind;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
}

const PROP_SIZE: Record<StreetPropKind, { w: number; d: number; h: number }> = {
  bench: { w: 2.1, d: 0.72, h: 0.98 },
  planter: { w: 2.4, d: 1.0, h: 1.3 },
  bin: { w: 0.6, d: 0.52, h: 1.0 },
};

/** Deterministic 0..1 hash for street furniture placement. */
export function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

type LampContent = Pick<
  ContentPack,
  'landmarks' | 'early_stalls' | 'night_markets' | 'cruises' | 'metro' | 'foods' | 'streets' | 'extra_pois' | 'apartments'
>;

function avoidZones(content: LampContent): { x: number; z: number; r: number }[] {
  const zones: { x: number; z: number; r: number }[] = [];
  for (const lm of content.landmarks ?? []) {
    zones.push({ x: lm.pos.x, z: lm.pos.z, r: Math.max(12, Math.min(52, (lm.radius_m || 20) * 0.5)) });
  }
  for (const s of content.early_stalls ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 10 });
  for (const m of content.night_markets ?? []) zones.push({ x: m.pos.x + 1.6, z: m.pos.z, r: 14 });
  for (const c of content.cruises ?? []) for (const d of c.docks) zones.push({ x: d.pos.x, z: d.pos.z, r: 11 });
  for (const s of content.metro?.stations ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 8 });
  for (const f of content.foods ?? []) zones.push({ x: f.pos.x, z: f.pos.z, r: 8 });
  for (const s of content.streets ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 10 });
  for (const e of content.extra_pois ?? []) zones.push({ x: e.pos.x, z: e.pos.z, r: 8 });
  const apt = content.apartments?.[0];
  if (apt) {
    zones.push({ x: apt.spawn.x, z: apt.spawn.z, r: 14 });
    zones.push({ x: apt.spawn.x - 6, z: apt.spawn.z + 14, r: 16 });
  }
  return zones;
}

/**
 * Scatter street lamps along arterial and larger local roads, alternating sides,
 * bucketed by 800 m tile so the engine streams them with each GLB tile.
 */
export function scatterLamps(manifest: Manifest, content?: LampContent): Map<string, LampSpot[]> {
  const out = new Map<string, LampSpot[]>();
  const zones = content ? avoidZones(content) : [];
  const tile = manifest.tile_size_m;
  const cols = manifest.grid.cols;
  const rows = manifest.grid.rows;
  const maxX = spanX(manifest);
  const maxZ = spanZ(manifest);
  let seq = 0;
  const blocked = (x: number, z: number): boolean => {
    for (const z0 of zones) {
      const dx = x - z0.x;
      const dz = z - z0.z;
      if (dx * dx + dz * dz < z0.r * z0.r) return true;
    }
    return false;
  };
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge') continue;
    const local = road.class === 'local';
    if (local && road.width < 8) continue;
    const spacing = local ? 120 : 64;
    const pts = road.points;
    seq++;
    let toNext = spacing * (0.3 + 0.4 * h01(seq * 29));
    let side = h01(seq * 31) > 0.5 ? 1 : -1;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      let t = 0;
      while (t + toNext <= len) {
        t += toNext;
        seq++;
        const off = road.width / 2 + 2.0 + h01(seq * 7) * 0.5;
        // road normal (-uz, ux) times side; arm points back toward the carriageway
        const nx = -uz * side;
        const nz = ux * side;
        const x = x1 + ux * t + nx * off;
        const z = z1 + uz * t + nz * off;
        const yaw = Math.atan2(ux * side, uz * side);
        side = -side;
        toNext = spacing * (0.85 + 0.3 * h01(seq * 17));
        if (x < 10 || z < 10 || x > maxX - 10 || z > maxZ - 10) continue;
        if (h01(seq * 13) > 0.86) continue;
        if (!canStand(x, z, manifest) || inWater(x, z, manifest)) continue;
        if (isNearRoad(x, z, manifest, 0.6)) continue;
        if (blocked(x, z)) continue;
        const col = Math.min(cols - 1, Math.max(0, Math.floor(x / tile)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(z / tile)));
        const key = `t_${col}_${row}`;
        let list = out.get(key);
        if (!list) { list = []; out.set(key, list); }
        if (list.length >= 80) continue;
        list.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, yaw, s: local ? 0.9 : 1 });
      }
      toNext -= (len - t);
    }
  }
  return out;
}

function cellKey(x: number, z: number, cell: number): string {
  return `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
}

/** Box collider matching a placed street bench, planter or litter bin. */
export function streetPropCollider(p: StreetPropSpot): BoxCollider {
  return { shape: 'box', x: p.x, z: p.z, w: p.w, d: p.d, h: p.h, yaw: p.yaw };
}

/**
 * Deterministic street furniture along sidewalks: benches facing the carriageway,
 * stone flower planters and litter bins. Bucketed per tile and kept clear of
 * lamps, trees, buildings (filtered again per tile in the engine), water and
 * walker loops.
 */
export function scatterStreetProps(
  manifest: Manifest,
  content?: LampContent,
  precomputed?: { trees?: Map<string, TreeSpot[]>; lamps?: Map<string, LampSpot[]> },
): Map<string, StreetPropSpot[]> {
  const out = new Map<string, StreetPropSpot[]>();
  const zones = content ? avoidZones(content) : [];
  for (const loop of WALKER_LOOPS) zones.push({ x: loop.cx, z: loop.cz, r: loop.r + 2.4 });
  const tile = manifest.tile_size_m;
  const cols = manifest.grid.cols;
  const rows = manifest.grid.rows;
  const maxX = spanX(manifest);
  const maxZ = spanZ(manifest);
  const blocked = (x: number, z: number): boolean => {
    for (const z0 of zones) {
      const dx = x - z0.x;
      const dz = z - z0.z;
      if (dx * dx + dz * dz < z0.r * z0.r) return true;
    }
    return false;
  };

  // keep benches / beds / bins off tree trunks and lamp posts
  const keepClear = new Set<string>();
  const addClear = (x: number, z: number): void => {
    keepClear.add(cellKey(x, z, 4));
  };
  for (const list of (precomputed?.trees ?? scatterTrees(manifest)).values()) for (const t of list) addClear(t.x, t.z);
  for (const list of (precomputed?.lamps ?? scatterLamps(manifest, content)).values()) for (const l of list) addClear(l.x, l.z);
  const nearClear = (x: number, z: number): boolean => {
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (keepClear.has(`${cx + dx},${cz + dz}`)) return true;
      }
    }
    return false;
  };

  const occupied = new Set<string>();
  const tryPlace = (x: number, z: number, kind: StreetPropKind, yaw: number): boolean => {
    const size = PROP_SIZE[kind];
    const cx = Math.floor(x / 3);
    const cz = Math.floor(z / 3);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (occupied.has(`${dx + cx},${dz + cz}`)) return false;
      }
    }
    const col = Math.min(cols - 1, Math.max(0, Math.floor(x / tile)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(z / tile)));
    const key = `t_${col}_${row}`;
    const list = out.get(key) ?? [];
    if (list.length >= 26) return false;
    occupied.add(`${cx},${cz}`);
    list.push({
      kind, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, yaw,
      w: size.w, d: size.d, h: size.h,
    });
    out.set(key, list);
    return true;
  };

  let seq = 0;
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge') continue;
    const local = road.class === 'local';
    if (local && road.width < 8) continue;
    if (road.width < 8) continue;
    const spacing = local ? 175 : 74;
    const pts = road.points;
    seq++;
    let toNext = spacing * (0.25 + 0.5 * h01(seq * 43));
    let side = h01(seq * 47) > 0.5 ? 1 : -1;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      let t = 0;
      while (t + toNext <= len) {
        t += toNext;
        seq++;
        const off = road.width / 2 + 0.88 + h01(seq * 7) * 0.14;
        const nx = -uz * side;
        const nz = ux * side;
        const x = x1 + ux * t + nx * off;
        const z = z1 + uz * t + nz * off;
        const curSide = side;
        side = -side;
        toNext = spacing * (0.82 + 0.36 * h01(seq * 17));
        if (x < 12 || z < 12 || x > maxX - 12 || z > maxZ - 12) continue;
        const pick = h01(seq * 23);
        const kind: StreetPropKind | null = pick < 0.34 ? 'bench' : pick < 0.68 ? 'planter' : pick < 0.86 ? 'bin' : null;
        if (!kind) continue;
        if (!canStand(x, z, manifest) || inWater(x, z, manifest)) continue;
        if (isNearRoad(x, z, manifest, 0.7)) continue;
        if (blocked(x, z) || nearClear(x, z)) continue;
        // bench seat faces the carriageway; planters and bins align with the road
        const toRoadX = uz * curSide;
        const toRoadZ = -ux * curSide;
        const yaw = kind === 'bench' ? Math.atan2(toRoadX, toRoadZ) : Math.atan2(-uz, ux);
        tryPlace(x, z, kind, yaw);
      }
      toNext -= (len - t);
    }
  }
  return out;
}
