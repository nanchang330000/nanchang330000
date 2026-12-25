import type { Manifest } from '../contentTypes';
import { frameAt, type RoadFrame } from '../roadNetwork';
import { isElevatedRoad } from '../viaducts';

/**
 * Append a quad between two road frames spanning lateral offsets [latLow, latHigh]
 * (in Three.js Y-up coords, (-tz, tx) = Forward × Up is the RIGHT-hand normal).
 * Winding faces up (+y).
 */
export function pushFramedQuad(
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
export function pushUpTri(pos: number[], idx: number[], a: number, b: number, c: number): void {
  const ux = pos[b * 3] - pos[a * 3];
  const uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3];
  const vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  const y = uz * vx - ux * vz;
  if (y < 0) idx.push(a, c, b);
  else idx.push(a, b, c);
}

export function pushColoredQuad(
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

export interface LaneLayout {
  doubleYellow: boolean;
  edgeOffset: number | null;
  laneDividers: number[];
}

/** Single source of truth for lateral lane offsets (positive = right-hand side of forward tangent). */
export function roadLaneLayout(width: number, oneway = false): LaneLayout {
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
export function pushDashed(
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
export function subtractRanges(s0: number, s1: number, ranges: [number, number][]): [number, number][] {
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
export function pushSolidLine(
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

export interface CarriagewayIndex {
  inOtherRoad: (px: number, pz: number, ignoreRi: number, margin?: number, ignoreSi?: number) => boolean;
  inAnyRoad: (px: number, pz: number, margin?: number) => boolean;
}

const carriagewayIndexCache = new WeakMap<Manifest, CarriagewayIndex>();

export function getCarriagewayIndex(manifest: Manifest): CarriagewayIndex {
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

export function mergeSkipRanges(ranges: [number, number][]): [number, number][] {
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
