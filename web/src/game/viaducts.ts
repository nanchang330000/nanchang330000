import * as THREE from 'three';
import type { Manifest, Road } from './contentTypes';
import { frameAt, roadNetwork, type RoadEdge, type RoadFrame } from './roadNetwork';
import { inWater, type BoxCollider } from './worldMath';

/**
 * Elevated urban viaducts / interchanges.
 *
 * OSM ways tagged bridge=yes with a positive layer (1-3) are real raised
 * structures (Nanchang's ring roads, Hongdu Ave viaduct, interchanges and
 * bridge approaches). They are drawn as raised decks with fascia, parapets,
 * piers and lane paint instead of flat ground ribbons; approaches taper back
 * to grade where the way meets a ground-level road.
 */
export const VIADUCT = {
  levelHeight: 5.6,
  baseDeckY: 5.8,
  deckThickness: 0.85,
  barrierHeight: 0.9,
  barrierThickness: 0.28,
  pierSpacing: 30,
  pierAlong: 1.6,
  pierAcrossMin: 1.1,
  pierAcrossMax: 2.2,
  pierCapHeight: 0.75,
  pierCapAlong: 1.4,
  rampBase: 38,
  rampPerLevel: 18,
  uvScale: 10,
} as const;

export interface ViaductBuild {
  deck: THREE.BufferGeometry;
  structure: THREE.BufferGeometry;
  markings: THREE.BufferGeometry | null;
  colliders: BoxCollider[];
  roads: number;
  lengthM: number;
  /** Walkable deck/ramp elevation near curY; returns null when walking on ground under a high overpass. */
  surfaceAt(x: number, z: number, curY: number): { y: number; ramp: boolean } | null;
  /** Side parapet barriers active at curY (elevated decks + lower solid ramp edges, leaving ramp toes open). */
  sideCollidersNear(x: number, z: number, curY: number): BoxCollider[];
}

interface ViaductDeckSeg {
  x1: number; z1: number; y1: number;
  x2: number; z2: number; y2: number;
  len: number;
  tx: number; tz: number;
  nx: number; nz: number;
  hw: number;
  yaw: number;
  isRamp: boolean;
}

export function isElevatedRoad(road: Road): boolean {
  return road.class === 'bridge' && !road.crossing_id && Math.round(road.layer ?? 0) >= 1;
}

export function viaductDeckY(layer: number): number {
  return VIADUCT.baseDeckY + (Math.max(1, Math.round(layer)) - 1) * VIADUCT.levelHeight;
}

type RGB = [number, number, number];
type SolidBuf = { pos: number[]; col: number[]; idx: number[] };
type DeckBuf = { pos: number[]; idx: number[]; uv: number[] };

const CONCRETE: RGB = [0.76, 0.74, 0.70];
const CONCRETE_DARK: RGB = [0.63, 0.62, 0.59];
const CAP: RGB = [0.84, 0.82, 0.78];
const MARK_WHITE: RGB = [0.95, 0.93, 0.87];
const MARK_YELLOW: RGB = [0.97, 0.79, 0.25];

function keyOf(x: number, z: number): string {
  return `${Math.round(x / 2)},${Math.round(z / 2)}`;
}

function miterNormals(f1: RoadFrame, f2: RoadFrame): [number, number, number, number] {
  const dx = f2.x - f1.x;
  const dz = f2.z - f1.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const keep = f1.tx * ux + f1.tz * uz > 0.15
    && f2.tx * ux + f2.tz * uz > 0.15
    && Math.hypot(f1.nx, f1.nz) > 0.5
    && Math.hypot(f2.nx, f2.nz) > 0.5;
  return keep
    ? [f1.nx, f1.nz, f2.nx, f2.nz]
    : [-uz, ux, -uz, ux];
}

function pushUpTri(pos: number[], idx: number[], a: number, b: number, c: number): void {
  const ux = pos[b * 3] - pos[a * 3];
  const uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3];
  const vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  const y = uz * vx - ux * vz;
  if (y < 0) idx.push(a, c, b);
  else idx.push(a, b, c);
}

function pushRibbon(
  pos: number[], idx: number[] | null, uv: number[] | null,
  f1: RoadFrame, y1: number, f2: RoadFrame, y2: number,
  latLow: number, latHigh: number, up: boolean,
  col?: number[], color?: RGB,
): void {
  const dx = f2.x - f1.x;
  const dz = f2.z - f1.z;
  if (Math.hypot(dx, dz) < 0.05) return;
  const [n1x, n1z, n2x, n2z] = miterNormals(f1, f2);
  const a = pos.length / 3;
  pos.push(
    f1.x + n1x * latHigh, y1, f1.z + n1z * latHigh,
    f1.x + n1x * latLow, y1, f1.z + n1z * latLow,
    f2.x + n2x * latHigh, y2, f2.z + n2z * latHigh,
    f2.x + n2x * latLow, y2, f2.z + n2z * latLow,
  );
  if (uv) {
    const s = VIADUCT.uvScale;
    uv.push(latHigh / s, f1.s / s, latLow / s, f1.s / s, latHigh / s, f2.s / s, latLow / s, f2.s / s);
  }
  if (col && color) {
    for (let k = 0; k < 4; k++) col.push(color[0], color[1], color[2]);
  }
  if (!idx) return;
  if (up) {
    pushUpTri(pos, idx, a, a + 2, a + 1);
    pushUpTri(pos, idx, a + 1, a + 2, a + 3);
  } else {
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

function pushTri(buf: SolidBuf, p0: number[], p1: number[], p2: number[], color: RGB, hint?: RGB): void {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vy = p2[1] - p0[1];
  const vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const ln = Math.hypot(nx, ny, nz);
  if (ln < 1e-8) return;
  nx /= ln; ny /= ln; nz /= ln;
  if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
    [p1, p2] = [p2, p1];
    nx = -nx; ny = -ny; nz = -nz;
  }
  const a = buf.pos.length / 3;
  for (const p of [p0, p1, p2]) {
    buf.pos.push(p[0], p[1], p[2]);
    buf.col.push(color[0], color[1], color[2]);
  }
  buf.idx.push(a, a + 1, a + 2);
}

function pushSolidQuad(buf: SolidBuf, p0: number[], p1: number[], p2: number[], p3: number[], color: RGB, hint?: RGB): void {
  pushTri(buf, p0, p1, p2, color, hint);
  pushTri(buf, p0, p2, p3, color, hint);
}

/** Box with local +x following the road tangent (tx, tz). */
function pushOrientedBox(
  buf: SolidBuf, cx: number, cz: number, tx: number, tz: number,
  halfAlong: number, halfAcross: number, y0: number, y1: number, color: RGB,
): void {
  const nx = -tz;
  const nz = tx;
  const pt = (la: number, ac: number, y: number): number[] => [
    cx + tx * la + nx * ac, y, cz + tz * la + nz * ac,
  ];
  const a1 = pt(-halfAlong, -halfAcross, y0);
  const b1 = pt(halfAlong, -halfAcross, y0);
  const c1 = pt(halfAlong, halfAcross, y0);
  const d1 = pt(-halfAlong, halfAcross, y0);
  const a2 = pt(-halfAlong, -halfAcross, y1);
  const b2 = pt(halfAlong, -halfAcross, y1);
  const c2 = pt(halfAlong, halfAcross, y1);
  const d2 = pt(-halfAlong, halfAcross, y1);
  pushSolidQuad(buf, a1, b1, b2, a2, color, [-nx, 0, -nz]);
  pushSolidQuad(buf, b1, c1, c2, b2, color, [tx, 0, tz]);
  pushSolidQuad(buf, c1, d1, d2, c2, color, [nx, 0, nz]);
  pushSolidQuad(buf, d1, a1, a2, d2, color, [-tx, 0, -tz]);
  pushSolidQuad(buf, a2, b2, c2, d2, color, [0, 1, 0]);
  pushSolidQuad(buf, a1, b1, c1, d1, color, [0, -1, 0]);
}

function pushMarkQuad(
  buf: SolidBuf, f1: RoadFrame, y1: number, f2: RoadFrame, y2: number,
  latCenter: number, width: number, color: RGB,
): void {
  const dx = f2.x - f1.x;
  const dz = f2.z - f1.z;
  if (Math.hypot(dx, dz) < 0.05) return;
  const [n1x, n1z, n2x, n2z] = miterNormals(f1, f2);
  const lo = latCenter - width / 2;
  const hi = latCenter + width / 2;
  const a = buf.pos.length / 3;
  const pts: [number, number, number][] = [
    [f1.x + n1x * hi, y1, f1.z + n1z * hi],
    [f1.x + n1x * lo, y1, f1.z + n1z * lo],
    [f2.x + n2x * hi, y2, f2.z + n2z * hi],
    [f2.x + n2x * lo, y2, f2.z + n2z * lo],
  ];
  for (const p of pts) {
    buf.pos.push(p[0], p[1], p[2]);
    buf.col.push(color[0], color[1], color[2]);
  }
  pushUpTri(buf.pos, buf.idx, a, a + 2, a + 1);
  pushUpTri(buf.pos, buf.idx, a + 1, a + 2, a + 3);
}

interface ElevationProfile {
  frames: RoadFrame[];
  ys: number[];
  length: number;
  startConnected: boolean;
  endConnected: boolean;
  startY: number;
  endY: number;
  ramp: number;
  deckY: number;
}

function distToSegSq(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq)) : 0;
  const rx = px - (x1 + dx * t);
  const rz = pz - (z1 + dz * t);
  return rx * rx + rz * rz;
}

function elevationAt(profile: ElevationProfile, s: number): number {
  const { length, startConnected, endConnected, startY, endY, ramp, deckY } = profile;
  if (length <= 1e-4) return deckY;
  const wStart = Math.max(0, 1 - s / ramp);
  const wEnd = Math.max(0, 1 - (length - s) / ramp);
  if (wStart + wEnd <= 1) {
    return deckY + wStart * (startY - deckY) + wEnd * (endY - deckY);
  }
  if (startConnected && endConnected) {
    return startY + (endY - startY) * Math.max(0, Math.min(1, s / length));
  }
  const a = startConnected ? 1 : Math.max(0, Math.min(1, s / ramp));
  const b = endConnected ? 1 : Math.max(0, Math.min(1, (length - s) / ramp));
  const rampVal = deckY * Math.min(a, b);
  if (startConnected) return Math.min(rampVal, startY) + Math.max(0, rampVal - startY);
  if (endConnected) return Math.min(rampVal, endY) + Math.max(0, rampVal - endY);
  return rampVal;
}

function sampleElevation(profile: ElevationProfile, s: number): number {
  const f = profile.frames;
  if (s <= f[0].s) return profile.ys[0];
  const last = f[f.length - 1];
  if (s >= last.s) return profile.ys[profile.ys.length - 1];
  for (let i = 0; i < f.length - 1; i++) {
    if (s <= f[i + 1].s) {
      const span = Math.max(1e-6, f[i + 1].s - f[i].s);
      const t = (s - f[i].s) / span;
      return profile.ys[i] + (profile.ys[i + 1] - profile.ys[i]) * t;
    }
  }
  return profile.ys[profile.ys.length - 1];
}

interface ElevSegRef {
  edgeIdx: number;
  x1: number; z1: number; x2: number; z2: number;
  hw: number; deckY: number;
}

function buildProfile(
  edgeIdx: number,
  edge: RoadEdge,
  endHeights: Map<string, number[]>,
  elevGrid: Map<string, ElevSegRef[]>,
  elevCell: number,
  spanX: number,
  spanZ: number,
): ElevationProfile {
  const raw = edge.frames;
  const length = raw[raw.length - 1].s;
  const layer = Math.max(1, Math.round(edge.road.layer ?? 1));
  const ownDeckY = viaductDeckY(layer);
  const first = raw[0];
  const last = raw[raw.length - 1];
  const atEdge = (x: number, z: number) => x < 1 || z < 1 || x > spanX - 1 || z > spanZ - 1;
  const resolveEnd = (x: number, z: number): { connected: boolean; y: number } => {
    if (atEdge(x, z)) return { connected: true, y: ownDeckY };
    const hs = endHeights.get(keyOf(x, z));
    if (hs && hs.length > 1) {
      let sum = 0;
      for (const h of hs) sum += h;
      return { connected: true, y: sum / hs.length };
    }
    // Detect T-junctions where an elevated ramp ends on the interior of another elevated deck.
    const cx = Math.floor(x / elevCell);
    const cz = Math.floor(z / elevCell);
    let bestDistSq = Infinity;
    let bestY: number | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = elevGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const seg of list) {
          if (seg.edgeIdx === edgeIdx) continue;
          const tol = seg.hw + 2.5;
          const d2 = distToSegSq(x, z, seg.x1, seg.z1, seg.x2, seg.z2);
          if (d2 <= tol * tol && d2 < bestDistSq) {
            bestDistSq = d2;
            bestY = seg.deckY;
          }
        }
      }
    }
    if (bestY !== null) return { connected: true, y: bestY };
    return { connected: false, y: 0 };
  };
  const startInfo = resolveEnd(first.x, first.z);
  const endInfo = resolveEnd(last.x, last.z);
  const startConnected = startInfo.connected;
  const endConnected = endInfo.connected;
  // Cap peak height of short isolated creek/channel bridges so they form gentle arches instead of steep humps.
  const deckY = (!startConnected && !endConnected && length < 80)
    ? Math.min(ownDeckY, Math.max(1.2, length * 0.5 * 0.085))
    : ownDeckY;
  const ramp = Math.min(length * 0.5, VIADUCT.rampBase + VIADUCT.rampPerLevel * layer);
  // OSM ways can be a single long segment; resample so ramps and the flat
  // deck top are represented instead of linearly collapsing to y=0 at both ends.
  const stops = new Set<number>([0, length]);
  const step = 12;
  for (let s = step; s < length; s += step) stops.add(s);
  if (!startConnected || Math.abs(startInfo.y - deckY) > 0.1) stops.add(Math.min(ramp, length));
  if (!endConnected || Math.abs(endInfo.y - deckY) > 0.1) stops.add(Math.max(length - ramp, 0));
  const keys = [...stops].filter((s) => s >= 0 && s <= length).sort((a, b) => a - b);
  const frames = keys.map((s) => frameAt(raw, s));
  const profile: ElevationProfile = {
    frames, ys: [], length, startConnected, endConnected,
    startY: startInfo.y, endY: endInfo.y, ramp, deckY,
  };
  profile.ys = frames.map((f) => elevationAt(profile, f.s));
  return profile;
}

/**
 * Build every raised viaduct deck in the manifest as three merged geometries
 * (textured asphalt deck, vertex-coloured structure, lane paint) plus pier
 * colliders, so the whole elevated network costs only a few draw calls.
 */
export function buildViaducts(manifest: Manifest): ViaductBuild | null {
  const network = roadNetwork(manifest);
  const elevated = network.edges.filter((e) => isElevatedRoad(e.road));
  if (!elevated.length) return null;

  const endHeights = new Map<string, number[]>();
  const elevGrid = new Map<string, ElevSegRef[]>();
  const ELEV_CELL = 40;
  elevated.forEach((edge, edgeIdx) => {
    const f = edge.frames;
    if (f.length < 2) return;
    const deckY = viaductDeckY(Math.max(1, Math.round(edge.road.layer ?? 1)));
    for (const p of [f[0], f[f.length - 1]]) {
      const k = keyOf(p.x, p.z);
      let list = endHeights.get(k);
      if (!list) { list = []; endHeights.set(k, list); }
      list.push(deckY);
    }
    for (let i = 0; i < f.length - 1; i++) {
      const ref: ElevSegRef = {
        edgeIdx, x1: f[i].x, z1: f[i].z, x2: f[i + 1].x, z2: f[i + 1].z, hw: edge.halfWidth, deckY,
      };
      const pad = edge.halfWidth + 3;
      const x0 = Math.floor((Math.min(ref.x1, ref.x2) - pad) / ELEV_CELL);
      const x1 = Math.floor((Math.max(ref.x1, ref.x2) + pad) / ELEV_CELL);
      const z0 = Math.floor((Math.min(ref.z1, ref.z2) - pad) / ELEV_CELL);
      const z1 = Math.floor((Math.max(ref.z1, ref.z2) + pad) / ELEV_CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = `${cx},${cz}`;
          let list = elevGrid.get(k);
          if (!list) { list = []; elevGrid.set(k, list); }
          list.push(ref);
        }
      }
    }
  });

  // Spatial grid of ground-level carriageways so viaduct piers never stand on surface roads.
  interface GroundSeg { x1: number; z1: number; x2: number; z2: number; hw: number }
  const groundGrid = new Map<string, GroundSeg[]>();
  const GROUND_CELL = 40;
  for (const r of manifest.roads) {
    if (isElevatedRoad(r) || r.crossing_id || r.class === 'tunnel' || r.class === 'footway' || r.class === 'path') continue;
    const hw = r.width / 2;
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const seg: GroundSeg = { x1: pts[i][0], z1: pts[i][1], x2: pts[i + 1][0], z2: pts[i + 1][1], hw };
      const pad = hw + 3;
      const x0 = Math.floor((Math.min(seg.x1, seg.x2) - pad) / GROUND_CELL);
      const x1 = Math.floor((Math.max(seg.x1, seg.x2) + pad) / GROUND_CELL);
      const z0 = Math.floor((Math.min(seg.z1, seg.z2) - pad) / GROUND_CELL);
      const z1 = Math.floor((Math.max(seg.z1, seg.z2) + pad) / GROUND_CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = `${cx},${cz}`;
          let list = groundGrid.get(k);
          if (!list) { list = []; groundGrid.set(k, list); }
          list.push(seg);
        }
      }
    }
  }
  const pierBlocked = (x: number, z: number, pad: number): boolean => {
    if (inWater(x, z, manifest)) return true;
    const cx = Math.floor(x / GROUND_CELL);
    const cz = Math.floor(z / GROUND_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = groundGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const seg of list) {
          const lim = seg.hw + pad;
          if (distToSegSq(x, z, seg.x1, seg.z1, seg.x2, seg.z2) < lim * lim) return true;
        }
      }
    }
    return false;
  };

  const spanX = manifest.world_span_x_m ?? manifest.world_span_m;
  const spanZ = manifest.world_span_z_m ?? manifest.world_span_m;
  const deck: DeckBuf = { pos: [], idx: [], uv: [] };
  const structure: SolidBuf = { pos: [], col: [], idx: [] };
  const markings: SolidBuf = { pos: [], col: [], idx: [] };
  const colliders: BoxCollider[] = [];
  const segGrid = new Map<string, ViaductDeckSeg[]>();
  const SEG_CELL = 48;
  const addSeg = (seg: ViaductDeckSeg): void => {
    const pad = seg.hw + 2;
    const x0 = Math.floor((Math.min(seg.x1, seg.x2) - pad) / SEG_CELL);
    const x1 = Math.floor((Math.max(seg.x1, seg.x2) + pad) / SEG_CELL);
    const z0 = Math.floor((Math.min(seg.z1, seg.z2) - pad) / SEG_CELL);
    const z1 = Math.floor((Math.max(seg.z1, seg.z2) + pad) / SEG_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = `${cx},${cz}`;
        let list = segGrid.get(k);
        if (!list) { list = []; segGrid.set(k, list); }
        list.push(seg);
      }
    }
  };
  let lengthM = 0;

  for (let edgeIdx = 0; edgeIdx < elevated.length; edgeIdx++) {
    const edge = elevated[edgeIdx];
    const road = edge.road;
    if (edge.frames.length < 2) continue;
    const profile = buildProfile(edgeIdx, edge, endHeights, elevGrid, ELEV_CELL, spanX, spanZ);
    const { frames, ys, length } = profile;
    const hw = edge.halfWidth;
    const t = VIADUCT.deckThickness;
    const bh = VIADUCT.barrierHeight;
    const bt = VIADUCT.barrierThickness;
    lengthM += length;

    for (let i = 0; i < frames.length - 1; i++) {
      const f1 = frames[i];
      const f2 = frames[i + 1];
      const y1 = ys[i];
      const y2 = ys[i + 1];
      const segDx = f2.x - f1.x;
      const segDz = f2.z - f1.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen < 0.05) continue;
      const stx = segDx / segLen;
      const stz = segDz / segLen;
      addSeg({
        x1: f1.x, z1: f1.z, y1, x2: f2.x, z2: f2.z, y2,
        len: segLen, tx: stx, tz: stz, nx: -stz, nz: stx, hw,
        yaw: Math.atan2(-stz, stx),
        isRamp: Math.abs(y2 - y1) > 0.05,
      });
      const [n1x, n1z, n2x, n2z] = miterNormals(f1, f2);
      // asphalt deck top
      pushRibbon(deck.pos, deck.idx, deck.uv, f1, y1, f2, y2, -hw, hw, true);
      // underside soffit (keep the colour attribute in step with position)
      pushRibbon(structure.pos, structure.idx, null, f1, y1 - t, f2, y2 - t, -hw, hw, false, structure.col, CONCRETE_DARK);
      for (const side of [-1, 1]) {
        const latOuter = side * hw;
        const latInner = side * (hw - bt);
        const nx1 = n1x * side;
        const nz1 = n1z * side;
        const nx2 = n2x * side;
        const nz2 = n2z * side;
        const p1o = (y: number): number[] => [f1.x + nx1 * hw, y, f1.z + nz1 * hw];
        const p2o = (y: number): number[] => [f2.x + nx2 * hw, y, f2.z + nz2 * hw];
        const p1i = (y: number): number[] => [f1.x + n1x * latInner, y, f1.z + n1z * latInner];
        const p2i = (y: number): number[] => [f2.x + n2x * latInner, y, f2.z + n2z * latInner];
        // slab edge fascia below the deck
        pushSolidQuad(structure, p1o(y1 - t), p2o(y2 - t), p2o(y2), p1o(y1), CONCRETE_DARK, [nx1, 0, nz1]);
        // taper parapet smoothly down at unconnected ramp toes (y < 0.8 m)
        const bh1 = y1 < 0.8 ? bh * Math.max(0.05, y1 / 0.8) : bh;
        const bh2 = y2 < 0.8 ? bh * Math.max(0.05, y2 / 0.8) : bh;
        // parapet outer / inner faces and top cap
        pushSolidQuad(structure, p1o(y1), p2o(y2), p2o(y2 + bh2), p1o(y1 + bh1), CONCRETE, [nx1, 0, nz1]);
        pushSolidQuad(structure, p1i(y1), p2i(y2), p2i(y2 + bh2), p1i(y1 + bh1), CONCRETE, [-nx1, 0, -nz1]);
        pushSolidQuad(structure, p1i(y1 + bh1), p2i(y2 + bh2), p2o(y2 + bh2), p1o(y1 + bh1), CAP, [0, 1, 0]);
      }
    }

    // lane paint: double yellow centre for two-way decks, white dashed dividers
    const twoWay = !road.oneway;
    if (road.width >= 9.5) {
      if (twoWay && road.width >= 10.5) {
        for (const lat of [-0.2, 0.2]) {
          for (let i = 0; i < frames.length - 1; i++) {
            const f1 = frames[i];
            const f2 = frames[i + 1];
            pushMarkQuad(markings, f1, ys[i] + 0.055, f2, ys[i + 1] + 0.055, lat, 0.14, MARK_YELLOW);
          }
        }
      }
      const dashOffsets: number[] = [];
      if (twoWay && road.width >= 14) dashOffsets.push(-road.width / 4, road.width / 4);
      else if (!twoWay && road.width >= 12) dashOffsets.push(-road.width / 4, road.width / 4);
      else if (!twoWay && road.width >= 8) dashOffsets.push(0);
      for (const lat of dashOffsets) {
        for (let s = 0; s + 4 <= length; s += 10) {
          const a = frameAt(frames, s);
          const b = frameAt(frames, Math.min(length, s + 4));
          pushMarkQuad(markings, a, sampleElevation(profile, s) + 0.055, b, sampleElevation(profile, Math.min(length, s + 4)) + 0.055, lat, 0.14, MARK_WHITE);
        }
      }
    }

    // piers under the flat (non-ramp) portion of the deck, nudged clear of ground roads and water
    const spacing = VIADUCT.pierSpacing;
    const firstPier = profile.startConnected ? spacing * 0.5 : profile.ramp + spacing * 0.5;
    const lastPier = profile.endConnected ? length - spacing * 0.5 : length - profile.ramp - spacing * 0.5;
    const across = Math.max(VIADUCT.pierAcrossMin, Math.min(VIADUCT.pierAcrossMax, hw * 0.24));
    const capHalfAcross = Math.max(1.4, hw - 0.35);
    let lastPlacedS = -Infinity;
    for (let s = firstPier; s <= lastPier; s += spacing) {
      let chosenS: number | null = null;
      for (const off of [0, 6, -6, 12, -12]) {
        const cs = s + off;
        if (cs < firstPier - 2 || cs > lastPier + 2) continue;
        if (cs - lastPlacedS < 16) continue;
        const yCheck = sampleElevation(profile, cs);
        if (yCheck - t < 1.4) continue;
        const fc = frameAt(frames, cs);
        if (pierBlocked(fc.x, fc.z, across / 2 + 0.35)) continue;
        chosenS = cs;
        break;
      }
      if (chosenS === null) continue;
      lastPlacedS = chosenS;
      const yTop = sampleElevation(profile, chosenS);
      const deckBottom = yTop - t;
      const f = frameAt(frames, chosenS);
      const capH = Math.min(VIADUCT.pierCapHeight, deckBottom - 0.4);
      const capY0 = deckBottom - capH;
      const colY1 = Math.max(0.4, capY0);
      if (colY1 > 0.5) {
        pushOrientedBox(structure, f.x, f.z, f.tx, f.tz, VIADUCT.pierAlong / 2, across / 2, 0, colY1, CONCRETE_DARK);
      }
      pushOrientedBox(structure, f.x, f.z, f.tx, f.tz, VIADUCT.pierCapAlong / 2, capHalfAcross, capY0, deckBottom, CAP);
      colliders.push({
        x: f.x, z: f.z, w: VIADUCT.pierAlong, d: across,
        h: Math.max(1.0, colY1), yaw: Math.atan2(-f.tz, f.tx),
      });
    }
  }

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deck.pos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deck.uv, 2));
  deckGeo.setIndex(deck.idx);
  deckGeo.computeVertexNormals();

  const structureGeo = new THREE.BufferGeometry();
  structureGeo.setAttribute('position', new THREE.Float32BufferAttribute(structure.pos, 3));
  structureGeo.setAttribute('color', new THREE.Float32BufferAttribute(structure.col, 3));
  structureGeo.setIndex(structure.idx);
  structureGeo.computeVertexNormals();

  let markingsGeo: THREE.BufferGeometry | null = null;
  if (markings.idx.length) {
    markingsGeo = new THREE.BufferGeometry();
    markingsGeo.setAttribute('position', new THREE.Float32BufferAttribute(markings.pos, 3));
    markingsGeo.setAttribute('color', new THREE.Float32BufferAttribute(markings.col, 3));
    markingsGeo.setIndex(markings.idx);
    markingsGeo.computeVertexNormals();
  }

  const surfaceAt = (x: number, z: number, curY: number): { y: number; ramp: boolean } | null => {
    const list = segGrid.get(`${Math.floor(x / SEG_CELL)},${Math.floor(z / SEG_CELL)}`);
    if (!list) return null;
    let best: { y: number; ramp: boolean; diff: number } | null = null;
    for (const s of list) {
      const rx = x - s.x1;
      const rz = z - s.z1;
      const along = rx * s.tx + rz * s.tz;
      if (along < -0.5 || along > s.len + 0.5) continue;
      const lat = rx * s.nx + rz * s.nz;
      if (Math.abs(lat) > s.hw - 0.15) continue;
      const t = Math.max(0, Math.min(1, along / s.len));
      const dY = s.y1 + (s.y2 - s.y1) * t;
      const diff = Math.abs(dY - curY);
      if (diff > 1.25) continue;
      if (!best || diff < best.diff) best = { y: dY, ramp: s.isRamp, diff };
    }
    return best ? { y: best.y, ramp: best.ramp } : null;
  };

  const sideCollidersNear = (x: number, z: number, curY: number): BoxCollider[] => {
    const list = segGrid.get(`${Math.floor(x / SEG_CELL)},${Math.floor(z / SEG_CELL)}`);
    if (!list) return [];
    const out: BoxCollider[] = [];
    const bt = VIADUCT.barrierThickness;
    const bh = VIADUCT.barrierHeight;
    for (const s of list) {
      const rx = x - s.x1;
      const rz = z - s.z1;
      const along = rx * s.tx + rz * s.tz;
      if (along < -2.5 || along > s.len + 2.5) continue;
      const t = Math.max(0, Math.min(1, along / s.len));
      const dY = s.y1 + (s.y2 - s.y1) * t;
      // Block falling off elevated decks OR walking sideways into solid concrete lower ramp wedges (leaving ramp toes open).
      const onDeck = Math.abs(dY - curY) <= 1.25 && dY > 0.25;
      const lowRampWall = curY < 0.8 && s.isRamp && dY > 0.25 && dY - VIADUCT.deckThickness < 1.9;
      if (!onDeck && !lowRampWall) continue;
      const cx = (s.x1 + s.x2) / 2;
      const cz = (s.z1 + s.z2) / 2;
      const wallTop = Math.max(s.y1, s.y2) + bh + 0.3;
      const lat = s.hw - bt / 2;
      for (const side of [-1, 1]) {
        out.push({
          shape: 'box',
          x: cx + s.nx * lat * side,
          z: cz + s.nz * lat * side,
          w: s.len,
          d: bt,
          h: wallTop,
          yaw: s.yaw,
        });
      }
    }
    return out;
  };

  return {
    deck: deckGeo,
    structure: structureGeo,
    markings: markingsGeo,
    colliders,
    roads: elevated.length,
    lengthM,
    surfaceAt,
    sideCollidersNear,
  };
}
