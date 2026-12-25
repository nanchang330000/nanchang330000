import * as THREE from 'three';
import type { ContentPack, Manifest, Road } from './contentTypes';
import { type BoxCollider, canStand, inWater, isNearRoad, spanX, spanZ } from './worldMath';
import { scatterTrees, type TreeSpot } from './scenery';
import { WALKER_LOOPS } from './cityLife';
import { frameAt, junctionArms, junctionNodeKey, roadNetwork, type RoadEdge, type RoadFrame, type RoadNetwork } from './roadNetwork';
import { isElevatedRoad } from './viaducts';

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
function h01(seed: number): number {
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

type ColoredPart = { geo: THREE.BufferGeometry; color: number };

function boxPart(parts: ColoredPart[], w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function cylPart(parts: ColoredPart[], rt: number, rb: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0, rx = 0, rz = 0, open = false): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function icoPart(parts: ColoredPart[], r: number, detail: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(sx, sy, sz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function conePart(parts: ColoredPart[], r: number, h: number, seg: number, color: number, x: number, y: number, z: number, rx = 0, rz = 0): void {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function tubePart(parts: ColoredPart[], curve: THREE.Curve<THREE.Vector3>, segments: number, radius: number, color: number): void {
  parts.push({ geo: new THREE.TubeGeometry(curve, segments, radius, 6, false), color });
}

function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  let total = 0;
  for (const part of parts) total += part.geo.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const idx: number[] = [];
  let offset = 0;
  const c = new THREE.Color();
  for (const part of parts) {
    const p = part.geo.attributes.position;
    const n = part.geo.attributes.normal;
    c.setHex(part.color);
    for (let i = 0; i < p.count; i++) {
      pos[(offset + i) * 3] = p.getX(i);
      pos[(offset + i) * 3 + 1] = p.getY(i);
      pos[(offset + i) * 3 + 2] = p.getZ(i);
      nor[(offset + i) * 3] = n.getX(i);
      nor[(offset + i) * 3 + 1] = n.getY(i);
      nor[(offset + i) * 3 + 2] = n.getZ(i);
      col[(offset + i) * 3] = c.r;
      col[(offset + i) * 3 + 1] = c.g;
      col[(offset + i) * 3 + 2] = c.b;
    }
    const index = part.geo.index;
    if (index) {
      for (let i = 0; i < index.count; i++) idx.push(offset + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) idx.push(offset + i);
    }
    offset += p.count;
    part.geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/**
 * Street lamp: octagonal pedestal and sleeve, tapered pole, swept gooseneck
 * arm, lamp housing with a warm lens, gold finial and crimson civic banners.
 * Arm and lens extend along local +x. Kept near 330 triangles for instancing.
 */
export function makeLampPoleGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const steel = 0x343b43;
  const steelLight = 0x444c55;
  const dark = 0x272c32;
  const gold = 0xd2b05c;
  cylPart(parts, 0.27, 0.36, 0.32, 8, steel, 0, 0.16, 0);
  cylPart(parts, 0.19, 0.24, 0.12, 6, steelLight, 0, 0.38, 0, 0, 0, true);
  cylPart(parts, 0.12, 0.17, 0.86, 6, steel, 0, 0.87, 0, 0, 0, true);
  cylPart(parts, 0.115, 0.12, 0.09, 6, dark, 0, 1.34, 0, 0, 0, true);
  cylPart(parts, 0.07, 0.115, 4.45, 6, steelLight, 0, 3.62, 0, 0, 0, true);
  cylPart(parts, 0.105, 0.105, 0.08, 6, dark, 0, 5.72, 0);
  const armCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 5.7, 0),
    new THREE.Vector3(0.24, 6.24, 0),
    new THREE.Vector3(1.0, 6.08, 0),
  );
  parts.push({ geo: new THREE.TubeGeometry(armCurve, 10, 0.05, 4, false), color: steel });
  cylPart(parts, 0.026, 0.032, 0.8, 4, steel, 0.31, 5.98, 0, 0, Math.PI * 0.36, true);
  // lamp housing with layered cap and a bright warm lens
  boxPart(parts, 0.66, 0.14, 0.32, dark, 1.2, 6.04, 0);
  boxPart(parts, 0.54, 0.06, 0.24, steelLight, 1.2, 6.13, 0);
  boxPart(parts, 0.5, 0.05, 0.21, 0xfff0c4, 1.2, 5.955, 0);
  // gold finial
  cylPart(parts, 0.005, 0.075, 0.32, 5, gold, 0, 5.95, 0);
  // civic banners hanging over the sidewalk, seated directly on the two dark brackets (z = 0)
  for (const y of [4.72, 3.24]) boxPart(parts, 0.58, 0.045, 0.05, dark, 0.44, y, 0);
  boxPart(parts, 0.54, 1.42, 0.035, 0xb0332a, 0.42, 3.98, 0);
  boxPart(parts, 0.54, 0.09, 0.045, gold, 0.42, 4.62, 0);
  boxPart(parts, 0.54, 0.09, 0.045, gold, 0.42, 3.34, 0);
  return mergeColoredParts(parts);
}

/** Raised tree pit: stone surround, recessed soil and parallel bronze grate bars. */
export function makeTreePitGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const stone = 0xc7bda9;
  const stoneDark = 0xb2a792;
  const soil = 0x5a4736;
  const bronze = 0x4c463d;
  const outer = 1.72;
  const inner = 0.98;
  const bar = (outer - inner) / 2;
  const mid = (outer + inner) / 4;
  for (const s of [-1, 1]) {
    boxPart(parts, outer, 0.11, bar, stone, 0, 0.055, s * mid);
    boxPart(parts, bar, 0.11, inner, stoneDark, s * mid, 0.055, 0);
    // corner posts catch light and outline the pit
    for (const t of [-1, 1]) boxPart(parts, 0.2, 0.13, 0.2, 0xc2b7a2, s * (mid + 0.02), 0.065, t * (mid + 0.02));
  }
  boxPart(parts, inner - 0.04, 0.045, inner - 0.04, soil, 0, 0.03, 0);
  for (let i = -2; i <= 2; i++) {
    boxPart(parts, inner - 0.12, 0.03, 0.055, bronze, 0, 0.076, i * 0.18);
  }
  boxPart(parts, 0.08, 0.032, inner - 0.1, bronze, 0, 0.08, 0);
  return mergeColoredParts(parts);
}

function buildBenchGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const wood = [0x9d6b43, 0x90603a, 0xa5754b, 0x8b5b37];
  const iron = 0x353b42;
  const ironLight = 0x4a515a;
  // seat slats
  for (let i = 0; i < 5; i++) {
    const z = -0.26 + i * 0.125;
    boxPart(parts, 1.98, 0.055, 0.105, wood[i % wood.length], 0, 0.47, z);
  }
  // backrest slats, gently reclined
  for (let i = 0; i < 4; i++) {
    const y = 0.62 + i * 0.14;
    const z = -0.34 - i * 0.035;
    boxPart(parts, 1.98, 0.11, 0.045, wood[(i + 1) % wood.length], 0, y, z, -0.12);
  }
  for (const x of [-0.86, 0, 0.86]) {
    // front leg and side seat rail
    boxPart(parts, 0.075, 0.45, 0.075, iron, x, 0.225, 0.24);
    boxPart(parts, 0.075, 0.82, 0.075, iron, x, 0.41, -0.32);
    boxPart(parts, 0.075, 0.07, 0.64, ironLight, x, 0.42, -0.04);
    boxPart(parts, 0.075, 0.06, 0.58, iron, x, 0.03, -0.03);
    boxPart(parts, 0.15, 0.045, 0.12, ironLight, x, 0.025, 0.25);
  }
  // armrests on the outer frames
  for (const x of [-0.86, 0.86]) {
    boxPart(parts, 0.085, 0.06, 0.66, ironLight, x, 0.72, -0.05);
    boxPart(parts, 0.07, 0.25, 0.07, iron, x, 0.595, 0.24);
    boxPart(parts, 0.085, 0.08, 0.45, iron, x, 0.52, -0.1);
  }
  return mergeColoredParts(parts);
}

function buildPlanterGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const stone = 0xc4b8a2;
  const stoneLight = 0xd3c8b3;
  const stoneDark = 0xa99d87;
  const soil = 0x5a4635;
  const leaves = [0x4f8558, 0x5f9866, 0x43744d, 0x6ba471];
  const leafLight = [0x7cb080, 0x88ba8a];
  const blooms = [0xe04f3c, 0xf2c65a, 0xf5eee0, 0xe8869d, 0xf09346];
  boxPart(parts, 2.5, 0.1, 1.04, stoneDark, 0, 0.05, 0);
  boxPart(parts, 2.34, 0.34, 0.88, stone, 0, 0.27, 0);
  boxPart(parts, 2.44, 0.09, 0.98, stoneLight, 0, 0.485, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxPart(parts, 0.16, 0.64, 0.16, stoneLight, sx * 1.13, 0.32, sz * 0.42);
      boxPart(parts, 0.21, 0.07, 0.21, stone, sx * 1.13, 0.665, sz * 0.42);
    }
    // recessed arch motif on the long sides
    boxPart(parts, 0.08, 0.26, 0.54, stoneDark, sx * 1.18, 0.29, 0);
  }
  boxPart(parts, 2.14, 0.07, 0.68, soil, 0, 0.535, 0);
  // low shrubs, flowers and grasses in a deterministic rhythm
  for (let i = 0; i < 6; i++) {
    const x = -0.95 + i * 0.38;
    const alt = i % 2 === 0 ? 1 : -1;
    const tone = leaves[(i + 1) % leaves.length];
    icoPart(parts, 0.34, i % 2 === 0 ? 1 : 0, tone, x, 0.7 + (i % 2) * 0.04, alt * 0.08, 1.08, 0.82, 0.96, i * 0.6);
    icoPart(parts, 0.2, 0, leafLight[i % leafLight.length], x + 0.14, 0.88 + (i % 2) * 0.05, -alt * 0.14, 1.1, 0.84, 1.0, i);
    const bloomCount = 2 + (i % 2);
    for (let b = 0; b < bloomCount; b++) {
      const bx = x + (b - (bloomCount - 1) / 2) * 0.15;
      const bz = alt * 0.1 + (b % 2 ? 0.12 : -0.1);
      const by = 1.0 + ((b + i) % 3) * 0.07;
      conePart(parts, 0.035, 0.34, 4, 0x4b7e52, bx, by - 0.11, bz);
      icoPart(parts, 0.105, 0, blooms[(i + b) % blooms.length], bx, by + 0.06, bz, 1.16, 0.86, 1.16);
      if (b % 2 === 0) icoPart(parts, 0.065, 0, blooms[(i + b + 2) % blooms.length], bx + 0.11, by + 0.02, bz + 0.06, 1, 0.8, 1);
    }
    // trailing greenery over the cap stones
    if (i % 2 === 0) icoPart(parts, 0.16, 0, leaves[(i + 2) % leaves.length], x + 0.08, 0.56, alt * 0.42, 1.25, 0.72, 0.9, i);
  }
  for (let i = 0; i < 6; i++) {
    const x = -1.0 + i * 0.4;
    conePart(parts, 0.07, 0.36, 4, leafLight[i % leafLight.length], x, 0.68, (i % 2 ? 0.28 : -0.28));
  }
  return mergeColoredParts(parts);
}

function buildBinGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const dark = 0x333b40;
  const body = 0x46605c;
  const panel = 0x2f3f3d;
  const gold = 0xd7b25a;
  boxPart(parts, 0.64, 0.08, 0.56, 0x8e887c, 0, 0.04, 0);
  boxPart(parts, 0.54, 0.74, 0.46, body, 0, 0.45, 0);
  boxPart(parts, 0.4, 0.48, 0.02, panel, 0, 0.45, 0.238);
  boxPart(parts, 0.46, 0.05, 0.49, gold, 0, 0.8, 0);
  boxPart(parts, 0.62, 0.1, 0.54, dark, 0, 0.89, 0);
  boxPart(parts, 0.66, 0.045, 0.58, 0x454e55, 0, 0.955, 0);
  // top slot and two small collection doors
  boxPart(parts, 0.38, 0.09, 0.05, 0x1d2225, 0, 0.66, 0.245);
  for (const sx of [-1, 1]) {
    boxPart(parts, 0.14, 0.14, 0.025, 0x536b66, sx * 0.1, 0.46, 0.25);
    boxPart(parts, 0.05, 0.025, 0.035, gold, sx * 0.1, 0.56, 0.255);
  }
  return mergeColoredParts(parts);
}

/** Shared vertex-coloured geometries for street benches, flower planters and bins. */
export function makeStreetPropGeometries(): Record<StreetPropKind, THREE.BufferGeometry> {
  return {
    bench: buildBenchGeometry(),
    planter: buildPlanterGeometry(),
    bin: buildBinGeometry(),
  };
}

export function createLampGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,244,214,1)');
  grad.addColorStop(0.28, 'rgba(255,220,150,0.72)');
  grad.addColorStop(1, 'rgba(255,196,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Neutral, lightly mottled asphalt texture tinted by each road class material. */
export function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e2dfd8';
  ctx.fillRect(0, 0, size, size);
  // fine low-contrast wear mottling with wrapped copies so the tile repeats cleanly
  for (let i = 0; i < 46; i++) {
    const x = h01(i * 9 + 1) * size;
    const y = h01(i * 9 + 2) * size;
    const r = 8 + h01(i * 9 + 3) * 20;
    const ry = r * (0.45 + h01(i * 9 + 5) * 0.5);
    const rot = h01(i * 9 + 6) * 3.14;
    ctx.fillStyle = h01(i * 9 + 4) > 0.5 ? 'rgba(120,116,108,0.055)' : 'rgba(250,247,240,0.07)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, r, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // faint tar seams and hairline cracks
  ctx.strokeStyle = 'rgba(78,74,68,0.11)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    let x = h01(i * 19 + 1) * size;
    let y = h01(i * 19 + 2) * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (h01(i * 19 + k * 3 + 3) - 0.5) * 26;
      y += 8 + h01(i * 19 + k * 3 + 5) * 16;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // aggregate speckle
  for (let i = 0; i < 5200; i++) {
    const x = h01(i * 7 + 11) * size;
    const y = h01(i * 7 + 13) * size;
    const s = 0.8 + h01(i * 7 + 15) * 1.1;
    ctx.fillStyle = h01(i * 7 + 17) > 0.5
      ? `rgba(255,253,246,${0.08 + h01(i * 7 + 19) * 0.12})`
      : `rgba(86,82,76,${0.06 + h01(i * 7 + 21) * 0.11})`;
    ctx.fillRect(x, y, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Running-bond concrete paver texture with seams, tonal variation and light stains. */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const size = 256;
  const cell = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9cfbd';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < 4; row++) {
    const offset = row % 2 ? cell / 2 : 0;
    for (let col = -1; col < 5; col++) {
      const x = col * cell + offset;
      const y = row * cell;
      const shade = h01(row * 29 + col * 17 + 5);
      ctx.fillStyle = shade > 0.66 ? '#ddd4c3' : shade > 0.33 ? '#d5cab7' : '#cfc3ae';
      ctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
      ctx.strokeStyle = 'rgba(112,103,90,0.42)';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(x + 0.8, y + 0.8, cell - 1.6, cell - 1.6);
      ctx.fillStyle = 'rgba(255,252,244,0.22)';
      ctx.fillRect(x + 3, y + 3, cell - 6, 2);
      ctx.fillStyle = 'rgba(95,88,77,0.12)';
      ctx.fillRect(x + 3, y + cell - 5, cell - 6, 2);
    }
  }
  for (let i = 0; i < 28; i++) {
    const x = h01(i * 11 + 31) * size;
    const y = h01(i * 11 + 33) * size;
    const r = 8 + h01(i * 11 + 35) * 22;
    ctx.fillStyle = h01(i * 11 + 37) > 0.5 ? 'rgba(120,112,98,0.07)' : 'rgba(250,246,236,0.09)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = h01(i * 5 + 41) > 0.5 ? 'rgba(255,252,244,0.16)' : 'rgba(105,98,86,0.12)';
    ctx.fillRect(h01(i * 5 + 43) * size, h01(i * 5 + 45) * size, 1.3, 1.3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Append a quad between two road frames spanning lateral offsets [latLow, latHigh]
 * (in Three.js Y-up coords, (-tz, tx) = Forward × Up is the RIGHT-hand normal).
 * Winding faces up (+y).
 */
function pushFramedQuad(
  pos: number[], idx: number[],
  f1: RoadFrame, f2: RoadFrame, latLow: number, latHigh: number, y: number,
  uv?: number[], uvScale = 10,
): void {
  const dx = f2.x - f1.x;
  const dz = f2.z - f1.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const ux = dx / len;
  const uz = dz / len;
  // miter frames keep neighbouring strips joined on gentle bends; sharp hairpins fall back to the segment frame
  const keepFrames = f1.tx * ux + f1.tz * uz > 0.15
    && f2.tx * ux + f2.tz * uz > 0.15
    && Math.hypot(f1.nx, f1.nz) > 0.5
    && Math.hypot(f2.nx, f2.nz) > 0.5;
  const n1x = keepFrames ? f1.nx : -uz;
  const n1z = keepFrames ? f1.nz : ux;
  const n2x = keepFrames ? f2.nx : -uz;
  const n2z = keepFrames ? f2.nz : ux;
  const a = pos.length / 3;
  pos.push(
    f1.x + n1x * latHigh, y, f1.z + n1z * latHigh,
    f1.x + n1x * latLow, y, f1.z + n1z * latLow,
    f2.x + n2x * latHigh, y, f2.z + n2z * latHigh,
    f2.x + n2x * latLow, y, f2.z + n2z * latLow,
  );
  if (uv) {
    uv.push(
      latHigh / uvScale, f1.s / uvScale,
      latLow / uvScale, f1.s / uvScale,
      latHigh / uvScale, f2.s / uvScale,
      latLow / uvScale, f2.s / uvScale,
    );
  }
  pushUpTri(pos, idx, a, a + 2, a + 1);
  pushUpTri(pos, idx, a + 1, a + 2, a + 3);
}

/** Emit a triangle wound so its normal faces +y. */
function pushUpTri(pos: number[], idx: number[], a: number, b: number, c: number): void {
  const ux = pos[b * 3] - pos[a * 3];
  const uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3];
  const vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  const y = uz * vx - ux * vz;
  if (y < 0) idx.push(a, c, b);
  else idx.push(a, b, c);
}

function pushColoredQuad(
  buf: { pos: number[]; col: number[]; idx: number[] },
  x: number, z: number, ux: number, uz: number,
  len: number, width: number, latCenter: number, y: number, color: [number, number, number],
): void {
  const nx = -uz;
  const nz = ux;
  const cx = x + nx * latCenter;
  const cz = z + nz * latCenter;
  const a = buf.pos.length / 3;
  const hl = len / 2;
  const hw = width / 2;
  buf.pos.push(
    cx - ux * hl + nx * hw, y, cz - uz * hl + nz * hw,
    cx - ux * hl - nx * hw, y, cz - uz * hl - nz * hw,
    cx + ux * hl + nx * hw, y, cz + uz * hl + nz * hw,
    cx + ux * hl - nx * hw, y, cz + uz * hl - nz * hw,
  );
  for (let i = 0; i < 4; i++) buf.col.push(color[0], color[1], color[2]);
  pushUpTri(buf.pos, buf.idx, a, a + 2, a + 1);
  pushUpTri(buf.pos, buf.idx, a + 1, a + 2, a + 3);
}

/** Append a vertex-coloured marking quad locked to mitered RoadFrames so curves stay continuous. */
function pushFramedMarkQuad(
  buf: { pos: number[]; col: number[]; idx: number[] },
  f1: RoadFrame, f2: RoadFrame,
  latCenter: number, width: number, y: number, color: [number, number, number],
): void {
  const dx = f2.x - f1.x;
  const dz = f2.z - f1.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const ux = dx / len;
  const uz = dz / len;
  const keepFrames = f1.tx * ux + f1.tz * uz > 0.15
    && f2.tx * ux + f2.tz * uz > 0.15
    && Math.hypot(f1.nx, f1.nz) > 0.5
    && Math.hypot(f2.nx, f2.nz) > 0.5;
  const n1x = keepFrames ? f1.nx : -uz;
  const n1z = keepFrames ? f1.nz : ux;
  const n2x = keepFrames ? f2.nx : -uz;
  const n2z = keepFrames ? f2.nz : ux;
  const hw = width / 2;
  const latLow = latCenter - hw;
  const latHigh = latCenter + hw;
  const a = buf.pos.length / 3;
  buf.pos.push(
    f1.x + n1x * latHigh, y, f1.z + n1z * latHigh,
    f1.x + n1x * latLow, y, f1.z + n1z * latLow,
    f2.x + n2x * latHigh, y, f2.z + n2z * latHigh,
    f2.x + n2x * latLow, y, f2.z + n2z * latLow,
  );
  for (let i = 0; i < 4; i++) buf.col.push(color[0], color[1], color[2]);
  pushUpTri(buf.pos, buf.idx, a, a + 2, a + 1);
  pushUpTri(buf.pos, buf.idx, a + 1, a + 2, a + 3);
}

const MARK_WHITE: [number, number, number] = [0.95, 0.93, 0.87];
const MARK_YELLOW: [number, number, number] = [0.97, 0.79, 0.25];

interface LaneLayout {
  doubleYellow: boolean;
  edgeOffset: number | null;
  laneDividers: number[];
}

/** Single source of truth for lateral lane offsets (positive = right-hand side of forward tangent). */
function roadLaneLayout(width: number, oneway = false): LaneLayout {
  const hw = width / 2;
  if (oneway) {
    if (width >= 10) {
      const edgeOffset = hw - 0.35;
      const div = edgeOffset / 3;
      return { doubleYellow: false, edgeOffset, laneDividers: [div] };
    }
    if (width >= 7) {
      const edgeOffset = hw - 0.35;
      return { doubleYellow: false, edgeOffset, laneDividers: [0] };
    }
    return { doubleYellow: false, edgeOffset: width >= 5.5 ? hw - 0.3 : null, laneDividers: [] };
  }
  if (width >= 16) {
    const edgeOffset = hw - 0.5;
    const innerEdge = 0.22;
    const div = (innerEdge + edgeOffset) / 2;
    return {
      doubleYellow: true,
      edgeOffset,
      laneDividers: [div],
    };
  }
  if (width >= 12) {
    const edgeOffset = hw - 0.45;
    const innerEdge = 0.19;
    const div = (innerEdge + edgeOffset) / 2;
    return {
      doubleYellow: true,
      edgeOffset,
      laneDividers: [div],
    };
  }
  if (width >= 10) {
    const edgeOffset = hw - 0.35;
    return {
      doubleYellow: false,
      edgeOffset,
      laneDividers: [],
    };
  }
  return { doubleYellow: false, edgeOffset: null, laneDividers: [] };
}

/** Dashed line at a fixed lateral offset along a road polyline. */
function pushDashed(
  buf: { pos: number[]; col: number[]; idx: number[] },
  frames: RoadFrame[], lateral: number, width: number,
  dash: number, gap: number, y: number, color: [number, number, number], phase = 0,
  skipRanges: [number, number][] = [],
): void {
  let drawing = true;
  let left = phase;
  let elapsed = 0;
  const total = frames[frames.length - 1].s;
  while (elapsed < total) {
    const step = Math.min((drawing ? dash : gap) - left, total - elapsed);
    if (step <= 1e-4) { drawing = !drawing; left = 0; continue; }
    if (drawing) {
      for (const [a, b] of subtractRanges(elapsed, elapsed + step, skipRanges)) {
        if (b - a > 0.05) sampleMarkSegment(buf, frames, a, b, lateral, width, y, color);
      }
    }
    elapsed += step;
    left += step;
    if (left >= (drawing ? dash : gap) - 1e-4) { left = 0; drawing = !drawing; }
  }
}

/** Subtract excluded intervals from [s0, s1], returning remaining pieces in order. */
function subtractRanges(s0: number, s1: number, ranges: [number, number][]): [number, number][] {
  let out: [number, number][] = [[s0, s1]];
  for (const [a, b] of ranges) {
    const next: [number, number][] = [];
    for (const [x, y] of out) {
      if (b <= x || a >= y) { next.push([x, y]); continue; }
      if (a > x) next.push([x, a]);
      if (b < y) next.push([b, y]);
    }
    out = next;
    if (!out.length) break;
  }
  return out;
}

function sampleMarkSegment(
  buf: { pos: number[]; col: number[]; idx: number[] },
  frames: RoadFrame[], s0: number, s1: number, lateral: number, width: number, y: number, color: [number, number, number],
): void {
  // Split at interior polyline vertices and emit mitered quads so lines follow bends seamlessly.
  let start = s0;
  while (start < s1 - 1e-4) {
    let end = s1;
    for (let i = 1; i < frames.length - 1; i++) {
      if (frames[i].s > start + 1e-4 && frames[i].s < end) { end = frames[i].s; break; }
    }
    pushFramedMarkQuad(buf, frameAt(frames, start), frameAt(frames, end), lateral, width, y, color);
    start = end;
  }
}

/** Solid continuous marking locked to the road's mitered vertex frames. */
function pushSolidLine(
  buf: { pos: number[]; col: number[]; idx: number[] },
  frames: RoadFrame[], lateral: number, width: number, y: number, color: [number, number, number],
  skipRanges: [number, number][] = [],
): void {
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    for (const [s0, s1] of subtractRanges(a.s, b.s, skipRanges)) {
      if (s1 - s0 < 0.05) continue;
      pushFramedMarkQuad(buf, frameAt(frames, s0), frameAt(frames, s1), lateral, width, y, color);
    }
  }
}

interface RoadSeg {
  ri: number;
  si: number;
  x1: number;
  z1: number;
  dx: number;
  dz: number;
  lenSq: number;
  hw: number;
}

interface CarriagewayIndex {
  inOtherRoad: (px: number, pz: number, ignoreRi: number, margin?: number, ignoreSi?: number) => boolean;
  inAnyRoad: (px: number, pz: number, margin?: number) => boolean;
}

const carriagewayIndexCache = new WeakMap<Manifest, CarriagewayIndex>();

function getCarriagewayIndex(manifest: Manifest): CarriagewayIndex {
  const cached = carriagewayIndexCache.get(manifest);
  if (cached) return cached;
  const CELL = 40;
  const grid = new Map<string, RoadSeg[]>();
  manifest.roads.forEach((road, ri) => {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge' || isElevatedRoad(road)) return;
    const hw = road.width / 2;
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const seg: RoadSeg = { ri, si: i, x1, z1, dx, dz, lenSq, hw };
      const pad = hw + 3;
      const gx0 = Math.floor((Math.min(x1, x2) - pad) / CELL);
      const gx1 = Math.floor((Math.max(x1, x2) + pad) / CELL);
      const gz0 = Math.floor((Math.min(z1, z2) - pad) / CELL);
      const gz1 = Math.floor((Math.max(z1, z2) + pad) / CELL);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const key = `${gx},${gz}`;
          let arr = grid.get(key);
          if (!arr) { arr = []; grid.set(key, arr); }
          arr.push(seg);
        }
      }
    }
  });
  const hit = (px: number, pz: number, ignoreRi: number, ignoreSi: number, margin: number): boolean => {
    const arr = grid.get(`${Math.floor(px / CELL)},${Math.floor(pz / CELL)}`);
    if (!arr) return false;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      if (s.ri === ignoreRi && (ignoreSi < 0 || Math.abs(s.si - ignoreSi) <= 1)) continue;
      const r = s.hw + margin;
      if (r <= 0) continue;
      const t = Math.max(0, Math.min(1, ((px - s.x1) * s.dx + (pz - s.z1) * s.dz) / s.lenSq));
      const ex = px - (s.x1 + s.dx * t);
      const ez = pz - (s.z1 + s.dz * t);
      if (ex * ex + ez * ez < r * r) return true;
    }
    return false;
  };
  const index: CarriagewayIndex = {
    inOtherRoad: (px, pz, ignoreRi, margin = 0, ignoreSi = -1) => hit(px, pz, ignoreRi, ignoreSi, margin),
    inAnyRoad: (px, pz, margin = 0) => hit(px, pz, -1, -1, margin),
  };
  carriagewayIndexCache.set(manifest, index);
  return index;
}

/**
 * Straight road ribbons per class, each merged into one geometry with UVs for
 * the asphalt texture. Winding faces up so the road is visible from above.
 */
export function buildRoadRibbons(manifest: Manifest): Partial<Record<'arterial' | 'local' | 'bridge' | 'tunnel', THREE.BufferGeometry>> {
  const pos: Record<string, number[]> = {};
  const idx: Record<string, number[]> = {};
  const uv: Record<string, number[]> = {};
  const network = roadNetwork(manifest);
  for (const edge of network.edges) {
    // Underground tunnels are excluded so they do not paint surface asphalt over plazas/parks.
    // Elevated OSM bridge ways (layer >= 1) are drawn as raised decks in viaducts.ts.
    if (edge.road.crossing_id || edge.cls === 'tunnel' || isElevatedRoad(edge.road)) continue;
    const cls = edge.cls;
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const frames = edge.frames;
    const hw = edge.halfWidth;
    const y = cls === 'bridge' ? SECTION.bridgeY : cls === 'local' ? SECTION.localRoadY : SECTION.roadY;
    for (let i = 0; i < frames.length - 1; i++) {
      pushFramedQuad(pos[cls], idx[cls], frames[i], frames[i + 1], -hw, hw, y, uv[cls], SECTION.roadUvScale);
    }
  }
  // asphalt discs under shared junctions close off any small gaps between meeting ribbons
  for (const j of network.junctions.values()) {
    let cls: 'arterial' | 'local' = 'local';
    for (const ri of j.roads) {
      if (manifest.roads[ri].class !== 'local') { cls = 'arterial'; break; }
    }
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const radius = j.maxHalf + SECTION.junctionDiscPad;
    const seg = 12;
    const y = SECTION.junctionDiscY;
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2;
      const a1 = ((s + 1) / seg) * Math.PI * 2;
      const base = pos[cls].length / 3;
      const p0x = j.x + Math.cos(a0) * radius;
      const p0z = j.z + Math.sin(a0) * radius;
      const p1x = j.x + Math.cos(a1) * radius;
      const p1z = j.z + Math.sin(a1) * radius;
      pos[cls].push(j.x, y, j.z, p0x, y, p0z, p1x, y, p1z);
      uv[cls].push(j.x / 10, j.z / 10, p0x / 10, p0z / 10, p1x / 10, p1z / 10);
      pushUpTri(pos[cls], idx[cls], base, base + 1, base + 2);
    }
  }
  // Fill asphalt corner flares all the way to the curved kerb foot so oblique intersections
  // never expose bare ground between the straight road ribbons and the rounded kerb.
  for (const corner of collectJunctionCorners(manifest, network)) {
    const cls = corner.cls;
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const y = cls === 'local' ? SECTION.localRoadY - 0.004 : SECTION.roadY - 0.004;
    const pts = corner.kOutPts;
    const [jx, jz] = corner.center;
    const [cx, cz] = corner.cIn;
    for (let s = 0; s < pts.length - 1; s++) {
      const p0 = pts[s];
      const p1 = pts[s + 1];
      const crossJ = (p0[0] - jx) * (p1[1] - jz) - (p0[1] - jz) * (p1[0] - jx);
      const ax = crossJ > 1e-4 ? jx : cx;
      const az = crossJ > 1e-4 ? jz : cz;
      const base = pos[cls].length / 3;
      pos[cls].push(ax, y, az, p0[0], y, p0[1], p1[0], y, p1[1]);
      uv[cls].push(
        ax / SECTION.roadUvScale, az / SECTION.roadUvScale,
        p0[0] / SECTION.roadUvScale, p0[1] / SECTION.roadUvScale,
        p1[0] / SECTION.roadUvScale, p1[1] / SECTION.roadUvScale,
      );
      pushUpTri(pos[cls], idx[cls], base, base + 1, base + 2);
    }
  }

  const out: Partial<Record<'arterial' | 'local' | 'bridge' | 'tunnel', THREE.BufferGeometry>> = {};
  for (const cls of Object.keys(pos) as ('arterial' | 'local' | 'bridge' | 'tunnel')[]) {
    if (idx[cls].length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos[cls], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv[cls], 2));
    geo.setIndex(idx[cls]);
    geo.computeVertexNormals();
    out[cls] = geo;
  }
  return out;
}

type MarkBuffer = { pos: number[]; col: number[]; idx: number[] };

interface SurfaceBuffers {
  swPos: number[]; swUv: number[]; swIdx: number[];
  kerbPos: number[]; kerbIdx: number[];
  curbColliders: BoxCollider[];
  mark: MarkBuffer;
}

/** Road cross-section shared by ribbons, sidewalks, kerbs and curb colliders (metres). */
const SECTION = {
  roadY: 0.048,
  localRoadY: 0.042,
  bridgeY: 0.066,
  junctionDiscY: 0.020,
  sidewalkInset: 0.02,
  sidewalkOffset: 2.6,
  sidewalkY: 0.118,
  kerbInnerInset: 0.02,
  kerbOuterInset: 0.22,
  kerbFaceFootY: 0.02,
  kerbTopY: 0.158,
  curbColliderOffset: 0.12,
  curbColliderDepth: 0.2,
  curbColliderHeight: 0.12,
  paintY: 0.094,
  lanePaintY: 0.100,
  crosswalkY: 0.106,
  apronY: 0.015,
  junctionDiscPad: 1.2,
  apronPad: 4.0,
  junctionDiscUvScale: 10,
  sidewalkUvScale: 3,
  roadUvScale: 10,
} as const;

/** Raised sidewalk strips, outer skirts and kerbs on both sides, clipped at junction breaks and crossing carriageways. */
function addSidewalks(
  manifest: Manifest,
  ri: number,
  frames: RoadFrame[],
  hw: number,
  kerbSkip: [number, number][],
  roadIdx: CarriagewayIndex,
  buf: SurfaceBuffers,
): void {
  const kIn = hw + SECTION.kerbInnerInset;
  const kOut = hw + SECTION.kerbOuterInset;
  const kMid = hw + SECTION.curbColliderOffset;
  const swInner = hw + SECTION.sidewalkInset;
  const swFullOuter = hw + SECTION.sidewalkOffset;
  const swWidths = [swFullOuter, hw + 1.4, hw + 0.7, kOut];

  const emitRun = (
    side: number,
    s0: number,
    s1: number,
    segStartS: number,
    segEndS: number,
    segIdx: number,
    outer: number,
  ): void => {
    if (s1 - s0 < 0.05) return;
    const f1 = frameAt(frames, s0);
    const f2 = frameAt(frames, s1);
    const segDx = f2.x - f1.x;
    const segDz = f2.z - f1.z;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen < 0.05) return;
    const ux = segDx / segLen;
    const uz = segDz / segLen;
    const keepFrames = f1.tx * ux + f1.tz * uz > 0.15
      && f2.tx * ux + f2.tz * uz > 0.15
      && Math.hypot(f1.nx, f1.nz) > 0.5
      && Math.hypot(f2.nx, f2.nz) > 0.5;
    const n1x = keepFrames ? f1.nx : -uz;
    const n1z = keepFrames ? f1.nz : ux;
    const n2x = keepFrames ? f2.nx : -uz;
    const n2z = keepFrames ? f2.nz : ux;
    const latLow = side > 0 ? swInner : -outer;
    const latHigh = side > 0 ? outer : -swInner;
    const kLow = side > 0 ? kIn : -kOut;
    const kHigh = side > 0 ? kOut : -kIn;
    if (outer > kOut + 0.05) {
      pushFramedQuad(buf.swPos, buf.swIdx, f1, f2, latLow, latHigh, SECTION.sidewalkY, buf.swUv, SECTION.sidewalkUvScale);
      // outer sidewalk vertical skirt embedded below ground (-0.15) so raised slabs never hover
      const oLat = side * outer;
      const oa = buf.swPos.length / 3;
      buf.swPos.push(
        f1.x + n1x * oLat, -0.15, f1.z + n1z * oLat,
        f1.x + n1x * oLat, SECTION.sidewalkY, f1.z + n1z * oLat,
        f2.x + n2x * oLat, -0.15, f2.z + n2z * oLat,
        f2.x + n2x * oLat, SECTION.sidewalkY, f2.z + n2z * oLat,
      );
      buf.swUv.push(0, s0 / 3, 0.04, s0 / 3, 0, s1 / 3, 0.04, s1 / 3);
      if (side > 0) buf.swIdx.push(oa, oa + 2, oa + 1, oa + 1, oa + 2, oa + 3);
      else buf.swIdx.push(oa, oa + 1, oa + 2, oa + 1, oa + 3, oa + 2);
    }
    // raised kerb top face
    pushFramedQuad(buf.kerbPos, buf.kerbIdx, f1, f2, kLow, kHigh, SECTION.kerbTopY);
    // road-facing vertical kerb face (wound outward toward the carriageway)
    const a = buf.kerbPos.length / 3;
    const lat = side * kIn;
    buf.kerbPos.push(
      f1.x + n1x * lat, SECTION.kerbFaceFootY, f1.z + n1z * lat,
      f1.x + n1x * lat, SECTION.kerbTopY, f1.z + n1z * lat,
      f2.x + n2x * lat, SECTION.kerbFaceFootY, f2.z + n2z * lat,
      f2.x + n2x * lat, SECTION.kerbTopY, f2.z + n2z * lat,
    );
    if (side > 0) buf.kerbIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else buf.kerbIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    // sidewalk-facing vertical kerb face (closes the 4cm slit between kerb top and sidewalk)
    const b = buf.kerbPos.length / 3;
    const latOut = side * kOut;
    const kerbBackFootY = outer > kOut + 0.05 ? SECTION.sidewalkY : SECTION.kerbFaceFootY;
    buf.kerbPos.push(
      f1.x + n1x * latOut, kerbBackFootY, f1.z + n1z * latOut,
      f1.x + n1x * latOut, SECTION.kerbTopY, f1.z + n1z * latOut,
      f2.x + n2x * latOut, kerbBackFootY, f2.z + n2z * latOut,
      f2.x + n2x * latOut, SECTION.kerbTopY, f2.z + n2z * latOut,
    );
    if (side > 0) buf.kerbIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    else buf.kerbIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    // close kerb start/end caps at junction breaks
    if (s0 > segStartS + 0.05 || segIdx === 0) {
      const c0 = buf.kerbPos.length / 3;
      buf.kerbPos.push(
        f1.x + n1x * lat, SECTION.kerbFaceFootY, f1.z + n1z * lat,
        f1.x + n1x * lat, SECTION.kerbTopY, f1.z + n1z * lat,
        f1.x + n1x * latOut, SECTION.kerbFaceFootY, f1.z + n1z * latOut,
        f1.x + n1x * latOut, SECTION.kerbTopY, f1.z + n1z * latOut,
      );
      buf.kerbIdx.push(c0, c0 + 1, c0 + 2, c0 + 1, c0 + 3, c0 + 2);
    }
    if (s1 < segEndS - 0.05 || segIdx === frames.length - 2) {
      const c1 = buf.kerbPos.length / 3;
      buf.kerbPos.push(
        f2.x + n2x * lat, SECTION.kerbFaceFootY, f2.z + n2z * lat,
        f2.x + n2x * lat, SECTION.kerbTopY, f2.z + n2z * lat,
        f2.x + n2x * latOut, SECTION.kerbFaceFootY, f2.z + n2z * latOut,
        f2.x + n2x * latOut, SECTION.kerbTopY, f2.z + n2z * latOut,
      );
      buf.kerbIdx.push(c1, c1 + 2, c1 + 1, c1 + 1, c1 + 2, c1 + 3);
    }
    // one solid low box per contiguous kerb run; local x runs along the tangent
    const midX = (f1.x + f2.x) * 0.5;
    const midZ = (f1.z + f2.z) * 0.5;
    const curbLat = side * kMid;
    buf.curbColliders.push({
      shape: 'box',
      x: midX + (-uz) * curbLat,
      z: midZ + ux * curbLat,
      w: segLen,
      d: SECTION.curbColliderDepth,
      h: SECTION.curbColliderHeight,
      yaw: -Math.atan2(uz, ux),
    });
  };

  for (const side of [-1, 1]) {
    for (let i = 0; i < frames.length - 1; i++) {
      const fA = frames[i];
      const fB = frames[i + 1];
      const segStartS = fA.s;
      const segEndS = fB.s;
      const segSpan = segEndS - segStartS;
      if (segSpan < 0.05) continue;
      const sdx = fB.x - fA.x;
      const sdz = fB.z - fA.z;
      const sLen = Math.hypot(sdx, sdz);
      if (sLen < 0.05) continue;
      const sux = sdx / sLen;
      const suz = sdz / sLen;
      const useMiter = fA.tx * sux + fA.tz * suz > 0.15
        && fB.tx * sux + fB.tz * suz > 0.15
        && Math.hypot(fA.nx, fA.nz) > 0.5
        && Math.hypot(fB.nx, fB.nz) > 0.5;
      const naX = useMiter ? fA.nx : -suz;
      const naZ = useMiter ? fA.nz : sux;
      const nbX = useMiter ? fB.nx : -suz;
      const nbZ = useMiter ? fB.nz : sux;
      // Fast coarse water check per segment to avoid calling polygon inWater() on dry inland roads.
      const checkWater = (
        inWater(fA.x + naX * (side * swFullOuter), fA.z + naZ * (side * swFullOuter), manifest)
        || inWater(fB.x + nbX * (side * swFullOuter), fB.z + nbZ * (side * swFullOuter), manifest)
        || inWater((fA.x + fB.x) * 0.5 + (-suz) * (side * swFullOuter), (fA.z + fB.z) * 0.5 + sux * (side * swFullOuter), manifest)
      );

      const blockedAt = (s: number, lat: number, margin: number): boolean => {
        const t = (s - segStartS) / segSpan;
        const fx = fA.x + sdx * t;
        const fz = fA.z + sdz * t;
        const nx = naX + (nbX - naX) * t;
        const nz = naZ + (nbZ - naZ) * t;
        const px = fx + nx * (side * lat);
        const pz = fz + nz * (side * lat);
        if (roadIdx.inOtherRoad(px, pz, ri, margin, i)) return true;
        return checkWater && inWater(px, pz, manifest);
      };

      const safeOuterAt = (a: number, b: number): number | null => {
        const m = (a + b) * 0.5;
        if (blockedAt(m, kMid, 0.08) || blockedAt(a, kMid, 0.02) || blockedAt(b, kMid, 0.02)) {
          return null;
        }
        for (const w of swWidths) {
          if (w <= kOut + 0.05) return kOut;
          const midW = (kOut + w) * 0.5;
          if (
            !blockedAt(m, w, 0.08)
            && !blockedAt(m, midW, 0.08)
            && !blockedAt(a, w, 0.02)
            && !blockedAt(b, w, 0.02)
          ) {
            return w;
          }
        }
        return kOut;
      };

      for (const [s0, s1] of subtractRanges(segStartS, segEndS, kerbSkip)) {
        const runLen = s1 - s0;
        if (runLen < 0.05) continue;
        // Fast path: check if the whole run is clear at kerb and full sidewalk outer edge.
        const samples = Math.max(2, Math.ceil(runLen / 2.0));
        let allClear = !checkWater;
        if (allClear) {
          for (let k = 0; k <= samples; k++) {
            const s = s0 + (runLen * k) / samples;
            if (
              blockedAt(s, kMid, 0.08)
              || blockedAt(s, swFullOuter, 0.08)
              || blockedAt(s, (kOut + swFullOuter) * 0.5, 0.08)
            ) {
              allClear = false;
              break;
            }
          }
        }
        if (allClear) {
          emitRun(side, s0, s1, segStartS, segEndS, i, swFullOuter);
          continue;
        }
        // Clipped path: subdivide into ~1.5 m slices and merge contiguous slices with equal safe width.
        const slices = Math.max(1, Math.ceil(runLen / 1.5));
        let curStart = -1;
        let curOuter = -1;
        for (let k = 0; k < slices; k++) {
          const a = s0 + (runLen * k) / slices;
          const b = s0 + (runLen * (k + 1)) / slices;
          const outer = safeOuterAt(a, b);
          if (outer === null) {
            if (curStart >= 0) {
              emitRun(side, curStart, a, segStartS, segEndS, i, curOuter);
              curStart = -1;
              curOuter = -1;
            }
          } else if (curStart < 0) {
            curStart = a;
            curOuter = outer;
          } else if (Math.abs(outer - curOuter) > 1e-3) {
            emitRun(side, curStart, a, segStartS, segEndS, i, curOuter);
            curStart = a;
            curOuter = outer;
          }
        }
        if (curStart >= 0) {
          emitRun(side, curStart, s1, segStartS, segEndS, i, curOuter);
        }
      }
    }
  }
}

/** Solid edge lines, centre line and lane dividers for an arterial carriageway. */
function paintLanes(road: Road, frames: RoadFrame[], layout: LaneLayout, skipRanges: [number, number][], mark: MarkBuffer): void {
  const y = SECTION.paintY;
  const y2 = SECTION.lanePaintY;
  const oneway = Boolean(road.oneway);
  // edge lines hugged close to the kerb
  if (layout.edgeOffset !== null) {
    for (const side of [-1, 1]) {
      pushSolidLine(mark, frames, side * layout.edgeOffset, road.width >= 16 ? 0.14 : 0.12, y, MARK_WHITE, skipRanges);
    }
  }
  if (oneway) {
    for (const div of layout.laneDividers) {
      if (div === 0) {
        pushDashed(mark, frames, 0, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
      } else {
        for (const side of [-1, 1]) pushDashed(mark, frames, side * div, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
      }
    }
  } else if (layout.doubleYellow) {
    // double solid yellow centre line
    const halfGap = road.width >= 16 ? 0.16 : 0.14;
    for (const side of [-1, 1]) pushSolidLine(mark, frames, side * halfGap, 0.11, y2, MARK_YELLOW, skipRanges);
  } else {
    pushDashed(mark, frames, 0, 0.16, 4.0, 6.0, y2, MARK_YELLOW, 0, skipRanges);
  }
  if (!oneway) {
    for (const div of layout.laneDividers) {
      // lane dividers strictly between the yellow centre line and the white edge line
      for (const side of [-1, 1]) pushDashed(mark, frames, side * div, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
    }
  }
}

/** Zebra crossings and approach-only stop lines placed outside the crossing carriageway. */
function paintCrosswalks(
  manifest: Manifest,
  ri: number,
  edge: RoadEdge,
  layout: LaneLayout,
  roadIdx: CarriagewayIndex,
  mark: MarkBuffer,
): void {
  const { road, frames, halfWidth: hw } = edge;
  const oneway = Boolean(road.oneway);
  if (!(road.width >= 10 || (oneway && road.width >= 8.5))) return;
  const y3 = SECTION.crosswalkY;
  const zebraHalf = (layout.edgeOffset ?? hw - 0.6) - 0.35;
  for (let i = 0; i < frames.length; i++) {
    const jn = edge.junctionAt[i];
    if (!jn || jn.maxHalf < 4) continue;
    const f = frames[i];
    // Skip merge/split nodes: a zebra crossing needs a genuinely crossing arm from another road.
    const crossed = junctionArms(manifest, jn).some(
      ([ax, az, , armRi]) => armRi !== ri && Math.abs(f.tx * az - f.tz * ax) > 0.65,
    );
    if (!crossed) continue;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= frames.length) continue;
      const nb = frames[j];
      const dx = nb.x - f.x;
      const dz = nb.z - f.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < jn.maxHalf + 8.5) continue;
      const ux = dx / segLen;
      const uz = dz / segLen;
      const crossDist = jn.maxHalf + 2.2;
      const sCross = f.s + (j > i ? crossDist : -crossDist);
      if (edge.paintSkip.some(([a, b]) => !(f.s >= a && f.s <= b) && sCross >= a && sCross <= b)) continue;
      const cx = f.x + ux * crossDist;
      const cz = f.z + uz * crossDist;
      if (inWater(cx, cz, manifest)) continue;
      // Skip crosswalks that would land inside a perpendicular or parallel carriageway at tight dual-carriageway junctions.
      const nx = -uz;
      const nz = ux;
      if (
        roadIdx.inOtherRoad(cx, cz, ri, -0.15)
        || roadIdx.inOtherRoad(cx + nx * (zebraHalf * 0.6), cz + nz * (zebraHalf * 0.6), ri, -0.15)
        || roadIdx.inOtherRoad(cx - nx * (zebraHalf * 0.6), cz - nz * (zebraHalf * 0.6), ri, -0.15)
      ) continue;
      // Skip crosswalks that would paint over a river-crossing bridge deck.
      const onBridgeDeck = (manifest.bridges ?? []).some((br) => {
        if (br.kind === 'tunnel') return false;
        const bdx = br.x2 - br.x1;
        const bdz = br.z2 - br.z1;
        const bLen = Math.hypot(bdx, bdz);
        if (bLen < 1) return false;
        const bux = bdx / bLen;
        const buz = bdz / bLen;
        const rx = cx - (br.x1 + br.x2) / 2;
        const rz = cz - (br.z1 + br.z2) / 2;
        const along = Math.abs(rx * bux + rz * buz);
        const across = Math.abs(-rx * buz + rz * bux);
        return along <= bLen / 2 + 40 && across <= br.half_width + 1.5;
      });
      if (onBridgeDeck) continue;
      const stepBar = 1.0;
      const bars = Math.max(3, Math.floor((zebraHalf * 2) / stepBar));
      const barPitch = (zebraHalf * 2) / bars;
      for (let b = 0; b < bars; b++) {
        const lat = -zebraHalf + barPitch * (b + 0.5);
        pushColoredQuad(mark, cx, cz, ux, uz, 3.2, 0.45, lat, y3, MARK_WHITE);
      }
      const stopDist = crossDist + 3.0;
      const stopOuter = layout.edgeOffset ?? hw - 0.4;
      if (oneway) {
        // One-way flow follows vertex order: only j === i - 1 is the approaching arm.
        if (j === i - 1) {
          const span = (stopOuter - 0.2) * 2;
          if (span > 1.0) {
            pushColoredQuad(mark, f.x + ux * stopDist, f.z + uz * stopDist, ux, uz, 0.38, span, 0, y3, MARK_WHITE);
          }
        }
      } else {
        // stop line ONLY across the approaching half (cars driving inward along -u keep to their right, which is -lat relative to +u)
        const stopInner = 0.22;
        const stopSpan = stopOuter - stopInner;
        if (stopSpan > 0.5) {
          pushColoredQuad(
            mark, f.x + ux * stopDist, f.z + uz * stopDist, ux, uz, 0.38, stopSpan, -(stopOuter + stopInner) / 2, y3, MARK_WHITE,
          );
        }
      }
    }
  }
}

function addRoadEdge(manifest: Manifest, ri: number, edge: RoadEdge, roadIdx: CarriagewayIndex, buf: SurfaceBuffers): void {
  if (edge.cls === 'bridge') return;
  const { road, frames, halfWidth: hw, kerbSkip, paintSkip } = edge;
  addSidewalks(manifest, ri, frames, hw, kerbSkip, roadIdx, buf);
  if (edge.cls === 'local') {
    // Two-lane 8 m neighbourhood streets get a subtle dashed yellow centreline.
    if (!road.oneway && road.width >= 8) {
      pushDashed(buf.mark, frames, 0, 0.13, 3.0, 5.0, SECTION.paintY, MARK_YELLOW, 0, paintSkip);
    }
    return;
  }
  if (road.width < 5.5) return;
  const layout = roadLaneLayout(road.width, Boolean(road.oneway));
  paintLanes(road, frames, layout, paintSkip, buf.mark);
  paintCrosswalks(manifest, ri, edge, layout, roadIdx, buf.mark);
}

function mergeSkipRanges(ranges: [number, number][]): [number, number][] {
  if (!ranges.length) return [];
  const sorted = ranges.slice().sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1];
    if (sorted[i][0] <= last[1] + 0.05) last[1] = Math.max(last[1], sorted[i][1]);
    else out.push([sorted[i][0], sorted[i][1]]);
  }
  return out;
}

interface JunctionCorner {
  cls: 'arterial' | 'local';
  center: [number, number];
  cIn: [number, number];
  inPts: [number, number][];
  kOutPts: [number, number][];
  outPts: [number, number][];
}

/**
 * Shared corner-fillet geometry for every junction so asphalt corner flares,
 * curved sidewalks and raised kerbs align 1-to-1 without gaps.
 */
function collectJunctionCorners(manifest: Manifest, network: RoadNetwork): JunctionCorner[] {
  type CornerArm = {
    ux: number; uz: number; theta: number; hw: number;
    fCut: RoadFrame; dir: -1 | 1; distCut: number;
  };
  const corners: JunctionCorner[] = [];
  const roadIdx = getCarriagewayIndex(manifest);
  const mergedCache = new Map<number, [number, number][]>();
  const getMerged = (ri: number): [number, number][] => {
    let m = mergedCache.get(ri);
    if (!m) {
      m = mergeSkipRanges(network.edges[ri].kerbSkip);
      mergedCache.set(ri, m);
    }
    return m;
  };
  const quadBez = (p0: [number, number], p1: [number, number], p2: [number, number], t: number): [number, number] => {
    const u = 1 - t;
    return [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ];
  };

  for (const j of network.junctions.values()) {
    let cls: 'arterial' | 'local' = 'local';
    for (const ri of j.roads) {
      if (manifest.roads[ri].class !== 'local') { cls = 'arterial'; break; }
    }
    const rawArms: CornerArm[] = [];
    for (const ri of j.roads) {
      const edge = network.edges[ri];
      if (edge.road.crossing_id || edge.cls === 'tunnel' || edge.cls === 'bridge' || isElevatedRoad(edge.road)) continue;
      const frames = edge.frames;
      if (frames.length < 2) continue;
      const totalLen = frames[frames.length - 1].s;
      const merged = getMerged(ri);
      for (let idx = 0; idx < frames.length; idx++) {
        if (junctionNodeKey(frames[idx].x, frames[idx].z) !== j.key) continue;
        const sNode = frames[idx].s;
        const hit = merged.find(([a, b]) => sNode >= a - 0.1 && sNode <= b + 0.1);
        if (!hit) continue;
        for (const dir of [-1, 1] as const) {
          const nbIdx = idx + dir;
          if (nbIdx < 0 || nbIdx >= frames.length) continue;
          const sCut = dir > 0 ? hit[1] : hit[0];
          if (sCut <= 0.05 || sCut >= totalLen - 0.05) continue;
          const distCut = Math.abs(sCut - sNode);
          // Reject arms whose merged skip range jumped across a neighbouring junction (dual-carriageway box).
          if (distCut > j.maxHalf + 12) continue;
          let crossedOtherJunction = false;
          for (let k = idx + dir; k >= 0 && k < frames.length; k += dir) {
            const sk = frames[k].s;
            if (dir > 0 ? sk >= sCut - 0.05 : sk <= sCut + 0.05) break;
            const otherJn = edge.junctionAt[k];
            if (otherJn && otherJn.key !== j.key) {
              crossedOtherJunction = true;
              break;
            }
          }
          if (crossedOtherJunction) continue;
          const sTest = sCut + dir * 0.25;
          if (merged.some(([a, b]) => sTest > a + 0.05 && sTest < b - 0.05)) continue;
          const dx = frames[nbIdx].x - frames[idx].x;
          const dz = frames[nbIdx].z - frames[idx].z;
          const dLen = Math.hypot(dx, dz);
          if (dLen < 0.2) continue;
          const ux = dx / dLen;
          const uz = dz / dLen;
          rawArms.push({
            ux, uz, theta: Math.atan2(uz, ux), hw: edge.halfWidth,
            fCut: frameAt(frames, sCut), dir, distCut,
          });
        }
        break;
      }
    }
    if (rawArms.length < 2) continue;
    // Deduplicate nearly-collinear arms, keeping the wider carriageway.
    const arms: CornerArm[] = [];
    for (const a of rawArms) {
      const existingIdx = arms.findIndex((u) => a.ux * u.ux + a.uz * u.uz > 0.96);
      if (existingIdx < 0) arms.push(a);
      else if (a.hw > arms[existingIdx].hw) arms[existingIdx] = a;
    }
    if (arms.length < 2) continue;
    arms.sort((a, b) => a.theta - b.theta);

    for (let i = 0; i < arms.length; i++) {
      const A = arms[i];
      const B = arms[(i + 1) % arms.length];
      const alpha = (B.theta - A.theta + Math.PI * 2) % (Math.PI * 2);
      if (alpha < 0.35 || alpha > Math.PI + 0.15) continue;

      const uAx = A.fCut.tx * A.dir;
      const uAz = A.fCut.tz * A.dir;
      const nAx = -uAz;
      const nAz = uAx;
      const uBx = B.fCut.tx * B.dir;
      const uBz = B.fCut.tz * B.dir;
      const nBx = uBz;
      const nBz = -uBx;

      const ptA = (lat: number): [number, number] => [A.fCut.x + nAx * (A.hw + lat), A.fCut.z + nAz * (A.hw + lat)];
      const ptB = (lat: number): [number, number] => [B.fCut.x + nBx * (B.hw + lat), B.fCut.z + nBz * (B.hw + lat)];
      const pAIn = ptA(SECTION.kerbInnerInset);
      const pAKOut = ptA(SECTION.kerbOuterInset);
      const pAOut = ptA(SECTION.sidewalkOffset);
      const pBIn = ptB(SECTION.kerbInnerInset);
      const pBKOut = ptB(SECTION.kerbOuterInset);
      const pBOut = ptB(SECTION.sidewalkOffset);
      const chord = Math.hypot(pBIn[0] - pAIn[0], pBIn[1] - pAIn[1]);
      if (chord < 0.1 || chord > 44) continue;

      const isStraight = Math.abs(alpha - Math.PI) < 0.12;
      let cIn: [number, number];
      let cKOut: [number, number];
      let cOut: [number, number];
      if (isStraight) {
        cIn = [(pAIn[0] + pBIn[0]) / 2, (pAIn[1] + pBIn[1]) / 2];
        cKOut = [(pAKOut[0] + pBKOut[0]) / 2, (pAKOut[1] + pBKOut[1]) / 2];
        cOut = [(pAOut[0] + pBOut[0]) / 2, (pAOut[1] + pBOut[1]) / 2];
      } else {
        const det = uAx * uBz - uAz * uBx;
        if (Math.abs(det) < 0.25) continue;
        const intersect = (pA: [number, number], pB: [number, number]): [number, number] | null => {
          const dx = pB[0] - pA[0];
          const dz = pB[1] - pA[1];
          const tA = -(dx * uBz - dz * uBx) / det;
          const tB = -(dx * uAz - dz * uAx) / det;
          if (tA < -1.0 || tB < -1.0 || tA > 28 || tB > 28) return null;
          const tClamped = Math.max(0.1, tA);
          return [pA[0] - uAx * tClamped, pA[1] - uAz * tClamped];
        };
        const hitIn = intersect(pAIn, pBIn);
        if (!hitIn) continue;
        cIn = hitIn;
        cKOut = intersect(pAKOut, pBKOut) ?? [cIn[0] + (nAx + nBx) * 0.12, cIn[1] + (nAz + nBz) * 0.12];
        cOut = intersect(pAOut, pBOut) ?? [cIn[0] + (nAx + nBx) * 1.6, cIn[1] + (nAz + nBz) * 1.6];
      }

      // Reject any corner fillet whose kerb or sidewalk enters a ground carriageway or water.
      let cornerBlocked = false;
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const pIn = quadBez(pAIn, cIn, pBIn, t);
        const pK = quadBez(pAKOut, cKOut, pBKOut, t);
        const pO = quadBez(pAOut, cOut, pBOut, t);
        const pMid: [number, number] = [(pK[0] + pO[0]) * 0.5, (pK[1] + pO[1]) * 0.5];
        if (
          inWater(pIn[0], pIn[1], manifest)
          || inWater(pO[0], pO[1], manifest)
          || roadIdx.inAnyRoad(pIn[0], pIn[1], -0.05)
          || roadIdx.inAnyRoad(pK[0], pK[1], -0.05)
          || roadIdx.inAnyRoad(pMid[0], pMid[1], -0.05)
          || roadIdx.inAnyRoad(pO[0], pO[1], -0.05)
        ) {
          cornerBlocked = true;
          break;
        }
      }
      if (cornerBlocked) continue;

      const steps = isStraight ? 1 : 8;
      const inPts: [number, number][] = [];
      const kOutPts: [number, number][] = [];
      const outPts: [number, number][] = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        inPts.push(quadBez(pAIn, cIn, pBIn, t));
        kOutPts.push(quadBez(pAKOut, cKOut, pBKOut, t));
        outPts.push(quadBez(pAOut, cOut, pBOut, t));
      }
      corners.push({ cls, center: [j.x, j.z], cIn, inPts, kOutPts, outPts });
    }
  }
  return corners;
}

/**
 * Connect adjacent sidewalk & kerb terminations around every junction with
 * smooth curved corner fillets (or straight spans on the uncut side of T-junctions)
 * at exact sidewalk/kerb elevation, eliminating sunken polygonal spikes and green gaps.
 */
function addJunctionCorners(manifest: Manifest, network: RoadNetwork, buf: SurfaceBuffers): void {
  const pushFlatQuad = (
    pos: number[], idx: number[], uv: number[] | null,
    p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], y: number,
  ): void => {
    const a = pos.length / 3;
    pos.push(p0[0], y, p0[1], p1[0], y, p1[1], p2[0], y, p2[1], p3[0], y, p3[1]);
    if (uv) {
      const s = SECTION.sidewalkUvScale;
      uv.push(p0[0] / s, p0[1] / s, p1[0] / s, p1[1] / s, p2[0] / s, p2[1] / s, p3[0] / s, p3[1] / s);
    }
    pushUpTri(pos, idx, a, a + 1, a + 2);
    pushUpTri(pos, idx, a, a + 2, a + 3);
  };
  const pushVertQuad = (
    pos: number[], idx: number[], uv: number[] | null,
    p0: [number, number], p1: [number, number], y0: number, y1: number, flip: boolean,
  ): void => {
    const a = pos.length / 3;
    pos.push(p0[0], y0, p0[1], p0[0], y1, p0[1], p1[0], y0, p1[1], p1[0], y1, p1[1]);
    if (uv) {
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      uv.push(0, 0, 0.04, 0, 0, len / 3, 0.04, len / 3);
    }
    if (flip) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  };

  for (const { inPts, kOutPts, outPts } of collectJunctionCorners(manifest, network)) {
    for (let s = 0; s < inPts.length - 1; s++) {
      // Sidewalk top + grounded outer skirt
      pushFlatQuad(buf.swPos, buf.swIdx, buf.swUv, inPts[s], outPts[s], outPts[s + 1], inPts[s + 1], SECTION.sidewalkY);
      pushVertQuad(buf.swPos, buf.swIdx, buf.swUv, outPts[s], outPts[s + 1], -0.15, SECTION.sidewalkY, false);
      // Raised kerb top + road-facing vertical face + sidewalk-facing vertical face
      pushFlatQuad(buf.kerbPos, buf.kerbIdx, null, inPts[s], kOutPts[s], kOutPts[s + 1], inPts[s + 1], SECTION.kerbTopY);
      pushVertQuad(buf.kerbPos, buf.kerbIdx, null, inPts[s], inPts[s + 1], SECTION.kerbFaceFootY, SECTION.kerbTopY, true);
      pushVertQuad(buf.kerbPos, buf.kerbIdx, null, kOutPts[s], kOutPts[s + 1], SECTION.sidewalkY, SECTION.kerbTopY, false);
    }
  }
}

/**
 * Sidewalk aprons, raised kerbs and rich lane markings for the whole road
 * network. Every layer is merged into one mesh (or three for the surfaces) to
 * keep draw calls low.
 */
export function buildRoadSurfaces(manifest: Manifest): { sidewalk: THREE.Mesh; curbs: THREE.Mesh; markings: THREE.Mesh; curbColliders: BoxCollider[] } {
  const network = roadNetwork(manifest);
  const roadIdx = getCarriagewayIndex(manifest);
  const buf: SurfaceBuffers = {
    swPos: [], swUv: [], swIdx: [],
    kerbPos: [], kerbIdx: [],
    curbColliders: [],
    mark: { pos: [], col: [], idx: [] },
  };
  network.edges.forEach((edge, ri) => {
    if (edge.road.crossing_id || edge.cls === 'tunnel' || isElevatedRoad(edge.road)) return;
    addRoadEdge(manifest, ri, edge, roadIdx, buf);
  });
  const { swPos, swUv, swIdx, kerbPos, kerbIdx, curbColliders, mark } = buf;

  // Connect adjacent sidewalk & kerb ends around every junction with smooth curved corners
  // at exact sidewalk/kerb elevation (replacing sunken circular apron discs that left gaps & spikes).
  addJunctionCorners(manifest, network, buf);

  const swGeo = new THREE.BufferGeometry();
  swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
  swGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swUv, 2));
  swGeo.setIndex(swIdx);
  swGeo.computeVertexNormals();
  const hasCanvas = typeof document !== 'undefined';
  const sidewalk = new THREE.Mesh(swGeo, new THREE.MeshStandardMaterial({
    color: hasCanvas ? 0xffffff : 0xd2c9b8,
    map: hasCanvas ? createSidewalkTexture() : null,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.24,
  }));
  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPos, 3));
  kerbGeo.setIndex(kerbIdx);
  kerbGeo.computeVertexNormals();
  const curbs = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({
    color: 0xc6bca8, side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.22,
  }));
  const mkGeo = new THREE.BufferGeometry();
  mkGeo.setAttribute('position', new THREE.Float32BufferAttribute(mark.pos, 3));
  mkGeo.setAttribute('color', new THREE.Float32BufferAttribute(mark.col, 3));
  mkGeo.setIndex(mark.idx);
  mkGeo.computeVertexNormals();
  const markings = new THREE.Mesh(mkGeo, new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  sidewalk.matrixAutoUpdate = false;
  curbs.matrixAutoUpdate = false;
  markings.matrixAutoUpdate = false;
  return { sidewalk, curbs, markings, curbColliders };
}
