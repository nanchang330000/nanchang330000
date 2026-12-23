import type { Manifest, Road } from './contentTypes';

/**
 * Road graph rebuilt from the OSM polylines in the manifest.
 *
 * City games store roads as edges between junction nodes: the edge owns its
 * cross-section and the stretches where kerbs or lane paint must stop, and a
 * node owns the junction treatment. This module derives that graph once so the
 * ribbon, sidewalk and marking builders read one topology instead of each
 * re-scanning OSM ways for shared vertices, un-noded crossings and bridge decks.
 */

export interface RoadFrame {
  x: number; z: number;
  tx: number; tz: number;
  nx: number; nz: number;
  s: number;
}

/** Shared-vertex junction node (2 m vertex bucket). */
export interface RoadNode {
  key: string;
  x: number;
  z: number;
  roads: Set<number>;
  maxHalf: number;
}

export interface RoadEdge {
  road: Road;
  cls: 'arterial' | 'local' | 'bridge' | 'tunnel';
  halfWidth: number;
  frames: RoadFrame[];
  /** Stations where lane paint, zebra crossings and stop bars are suppressed. */
  paintSkip: [number, number][];
  /** Stations where sidewalks, kerbs and curb colliders are suppressed. */
  kerbSkip: [number, number][];
  /** Junction node at the first frame that visits the node's key, for crosswalks. */
  junctionAt: (RoadNode | null)[];
}

export interface RoadNetwork {
  edges: RoadEdge[];
  /** Shared-vertex junctions among non-bridge surface roads at least 5 m wide. */
  junctions: Map<string, RoadNode>;
}

export function junctionNodeKey(x: number, z: number): string {
  return `${Math.round(x / 2)},${Math.round(z / 2)}`;
}

function roadFrames(points: [number, number][]): RoadFrame[] {
  const out: RoadFrame[] = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    if (i > 0) s += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    out.push({ x, z, tx, tz, nx: -tz, nz: tx, s });
  }
  return out;
}

export function frameAt(frames: RoadFrame[], s: number): RoadFrame {
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (s <= b.s || i === frames.length - 2) {
      if (Math.abs(s - a.s) < 1e-4) return a;
      if (Math.abs(s - b.s) < 1e-4) return b;
      const seg = Math.max(1e-6, b.s - a.s);
      const t = Math.max(0, Math.min(1, (s - a.s) / seg));
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      const len = Math.hypot(tx, tz) || 1;
      const ux = tx / len;
      const uz = tz / len;
      return { x: a.x + tx * t, z: a.z + tz * t, tx: ux, tz: uz, nx: -uz, nz: ux, s };
    }
  }
  return frames[0];
}

/** Bucket road vertices by a 2 m cell and collect the roads visiting each bucket. */
export function collectRoadNodes(manifest: Manifest, accept: (road: Road) => boolean): Map<string, RoadNode> {
  const out = new Map<string, RoadNode>();
  manifest.roads.forEach((road, ri) => {
    if (!accept(road)) return;
    const hw = road.width / 2;
    for (const [x, z] of road.points) {
      const key = junctionNodeKey(x, z);
      let node = out.get(key);
      if (!node) {
        node = { key, x, z, roads: new Set(), maxHalf: 0 };
        out.set(key, node);
      }
      node.roads.add(ri);
      node.maxHalf = Math.max(node.maxHalf, hw);
    }
  });
  return out;
}

function sharedNodes(manifest: Manifest, accept: (road: Road) => boolean): Map<string, RoadNode> {
  const out = new Map<string, RoadNode>();
  for (const [key, node] of collectRoadNodes(manifest, accept)) {
    if (node.roads.size >= 2) out.set(key, node);
  }
  return out;
}

const CONTINUATION_ARM_COS = 0.965; // arms within ~15° are one approach
const CONTINUATION_BEND_COS = Math.cos((20 * Math.PI) / 180);

/**
 * Shared vertices where OSM splits one continuous road (from 0 to 2 approach
 * arms that run straight through, bend < 20°). They are not intersections and
 * must not get junction kerb cuts, paint gaps, asphalt discs or crosswalks.
 */
export function continuationKeys(manifest: Manifest, nodes: Map<string, RoadNode>): Set<string> {
  const out = new Set<string>();
  if (!nodes.size) return out;
  const arms = new Map<string, [number, number][]>();
  for (const key of nodes.keys()) arms.set(key, []);
  manifest.roads.forEach((road) => {
    if (road.crossing_id || road.class === 'tunnel') return;
    const pts = road.points;
    for (let i = 0; i < pts.length; i++) {
      const list = arms.get(junctionNodeKey(pts[i][0], pts[i][1]));
      if (!list) continue;
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= pts.length) continue;
        const dx = pts[j][0] - pts[i][0];
        const dz = pts[j][1] - pts[i][1];
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        list.push([dx / len, dz / len]);
      }
    }
  });
  for (const [key, dirs] of arms) {
    if (!dirs.length) continue;
    const unique: [number, number][] = [];
    for (const d of dirs) {
      if (!unique.some((u) => d[0] * u[0] + d[1] * u[1] > CONTINUATION_ARM_COS)) unique.push(d);
    }
    if (unique.length <= 1) {
      out.add(key);
    } else if (unique.length === 2) {
      const dot = unique[0][0] * unique[1][0] + unique[0][1] * unique[1][1];
      if (dot < -CONTINUATION_BEND_COS) out.add(key);
    }
  }
  return out;
}

interface Break { s: number; half: number }

/**
 * Detect non-bridge/non-tunnel segment-segment crossings that do not share a
 * vertex (OSM occasionally leaves two intersecting streets un-noded) so kerbs
 * and longitudinal lane markings still break cleanly across the crossing road.
 */
function collectGeometricCrossings(manifest: Manifest): Map<number, Break[]> {
  const out = new Map<number, Break[]>();
  type Seg = { ri: number; hw: number; s0: number; x1: number; z1: number; x2: number; z2: number };
  const segs: Seg[] = [];
  const cell = 50;
  const grid = new Map<string, number[]>();
  manifest.roads.forEach((road, ri) => {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge') return;
    const hw = road.width / 2;
    let s = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.5) continue;
      const id = segs.length;
      segs.push({ ri, hw, s0: s, x1, z1, x2, z2 });
      const x0c = Math.floor(Math.min(x1, x2) / cell);
      const x1c = Math.floor(Math.max(x1, x2) / cell);
      const z0c = Math.floor(Math.min(z1, z2) / cell);
      const z1c = Math.floor(Math.max(z1, z2) / cell);
      for (let cx = x0c; cx <= x1c; cx++) {
        for (let cz = z0c; cz <= z1c; cz++) {
          const k = `${cx},${cz}`;
          let list = grid.get(k);
          if (!list) { list = []; grid.set(k, list); }
          list.push(id);
        }
      }
      s += len;
    }
  });
  const addBreak = (ri: number, s: number, half: number) => {
    let list = out.get(ri);
    if (!list) { list = []; out.set(ri, list); }
    list.push({ s, half });
  };
  const checked = new Set<string>();
  for (const ids of grid.values()) {
    for (let i = 0; i < ids.length; i++) {
      const a = segs[ids[i]];
      for (let j = i + 1; j < ids.length; j++) {
        const b = segs[ids[j]];
        if (a.ri === b.ri) continue;
        const pk = ids[i] < ids[j] ? `${ids[i]},${ids[j]}` : `${ids[j]},${ids[i]}`;
        if (checked.has(pk)) continue;
        checked.add(pk);
        const ax = a.x2 - a.x1;
        const az = a.z2 - a.z1;
        const bx = b.x2 - b.x1;
        const bz = b.z2 - b.z1;
        const denom = ax * bz - az * bx;
        if (Math.abs(denom) < 1e-6) continue;
        const cx = b.x1 - a.x1;
        const cz = b.z1 - a.z1;
        const t = (cx * bz - cz * bx) / denom;
        const u = (cx * az - cz * ax) / denom;
        if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) continue;
        const la = Math.hypot(ax, az);
        const lb = Math.hypot(bx, bz);
        addBreak(a.ri, a.s0 + t * la, b.hw + 0.8);
        addBreak(b.ri, b.s0 + u * lb, a.hw + 0.8);
      }
    }
  }
  return out;
}

/**
 * Clip ground-road sidewalks, kerbs, and markings inside non-tunnel bridge decks
 * and tunnel approach ramps so raised ground sidewalks do not protrude into
 * bridge asphalt or slice across tunnel mouths.
 */
function collectBridgeDeckBreaks(manifest: Manifest): Map<number, Break[]> {
  const out = new Map<number, Break[]>();
  const cg = manifest.crossing_geometry;
  const pad = cg?.bridge_deck_length_pad ?? 80;
  const rampLen = cg?.tunnel_ramp_length ?? 78;
  const mouthInset = cg?.tunnel_mouth_inset ?? 7.5;
  const mouthMin = cg?.tunnel_mouth_min_half ?? 9;
  const rampPad = cg?.tunnel_ramp_wall_pad ?? 6.4;
  type DeckBox = { cx: number; cz: number; cos: number; sin: number; uMin: number; uMax: number; halfW: number };
  const decks: DeckBox[] = [];
  for (const b of manifest.bridges ?? []) {
    const dx = b.x2 - b.x1;
    const dz = b.z2 - b.z1;
    const span = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    const cx = (b.x1 + b.x2) / 2;
    const cz = (b.z1 + b.z2) / 2;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    if (b.kind === 'tunnel') {
      const mouthHalf = Math.max(mouthMin, b.half_width - mouthInset);
      const halfW = mouthHalf + rampPad / 2 + 0.5;
      decks.push({ cx, cz, cos, sin, uMin: -span / 2 - rampLen - 0.5, uMax: -span / 2 + 2.5, halfW });
      decks.push({ cx, cz, cos, sin, uMin: span / 2 - 2.5, uMax: span / 2 + rampLen + 0.5, halfW });
    } else {
      const hl = (span + pad) / 2 + 0.5;
      decks.push({ cx, cz, cos, sin, uMin: -hl, uMax: hl, halfW: b.half_width + 0.5 });
    }
  }
  if (decks.length === 0) return out;
  const addBreak = (ri: number, s: number, half: number) => {
    let list = out.get(ri);
    if (!list) { list = []; out.set(ri, list); }
    list.push({ s, half });
  };
  manifest.roads.forEach((road, ri) => {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge') return;
    let s = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i];
      const [x2, z2] = road.points[i + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      if (segLen < 0.1) continue;
      for (const dk of decks) {
        const rx1 = x1 - dk.cx; const rz1 = z1 - dk.cz;
        const rx2 = x2 - dk.cx; const rz2 = z2 - dk.cz;
        const u0 = rx1 * dk.cos - rz1 * dk.sin; const v0 = rx1 * dk.sin + rz1 * dk.cos;
        const u1 = rx2 * dk.cos - rz2 * dk.sin; const v1 = rx2 * dk.sin + rz2 * dk.cos;
        let t0 = 0; let t1 = 1;
        const du = u1 - u0; const dv = v1 - v0;
        const clip = (p: number, q: number): boolean => {
          if (Math.abs(p) < 1e-9) return q >= 0;
          const r = q / p;
          if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
          else { if (r < t0) return false; if (r < t1) t1 = r; }
          return true;
        };
        if (
          clip(-du, u0 - dk.uMin) && clip(du, dk.uMax - u0) &&
          clip(-dv, v0 + dk.halfW) && clip(dv, dk.halfW - v0) && t1 > t0
        ) {
          const sa = s + t0 * segLen;
          const sb = s + t1 * segLen;
          addBreak(ri, (sa + sb) / 2, (sb - sa) / 2);
        }
      }
      s += segLen;
    }
  });
  return out;
}

const networkCache = new WeakMap<Manifest, RoadNetwork>();

function normalizeClass(road: Road): RoadEdge['cls'] {
  if (road.class === 'bridge' || road.class === 'tunnel' || road.class === 'local') return road.class;
  return 'arterial';
}

export function roadNetwork(manifest: Manifest): RoadNetwork {
  const cached = networkCache.get(manifest);
  if (cached) return cached;

  const rawJunctions = sharedNodes(
    manifest,
    (road) => !road.crossing_id && road.class !== 'tunnel' && road.class !== 'bridge' && road.width >= 5,
  );
  const rawKerbs = sharedNodes(manifest, (road) => !road.crossing_id && road.class !== 'tunnel');
  const candidates = new Map<string, RoadNode>();
  for (const map of [rawJunctions, rawKerbs]) {
    for (const [key, node] of map) if (!candidates.has(key)) candidates.set(key, node);
  }
  const continuations = continuationKeys(manifest, candidates);
  const junctions = new Map<string, RoadNode>();
  for (const [key, node] of rawJunctions) if (!continuations.has(key)) junctions.set(key, node);
  const kerbNodes = new Map<string, RoadNode>();
  for (const [key, node] of rawKerbs) if (!continuations.has(key)) kerbNodes.set(key, node);
  const crossings = collectGeometricCrossings(manifest);
  const decks = collectBridgeDeckBreaks(manifest);

  const edges = manifest.roads.map((road, index): RoadEdge => {
    const frames = roadFrames(road.points);
    const halfWidth = road.width / 2;
    const cls = normalizeClass(road);
    const paintSkip: [number, number][] = [];
    const kerbSkip: [number, number][] = [];
    const junctionAt: (RoadNode | null)[] = frames.map(() => null);

    if (!road.crossing_id && cls !== 'tunnel' && cls !== 'bridge') {
      const seenJunctions = new Set<string>();
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const key = junctionNodeKey(f.x, f.z);
        const node = junctions.get(key);
        if (!node || seenJunctions.has(key)) continue;
        seenJunctions.add(key);
        junctionAt[i] = node;
        const clear = Math.max(halfWidth, node.maxHalf) + 6.4;
        paintSkip.push([f.s - clear, f.s + clear]);
      }

      const seenKerbs = new Set<string>();
      for (const f of frames) {
        const key = junctionNodeKey(f.x, f.z);
        if (!kerbNodes.has(key) || seenKerbs.has(key)) continue;
        seenKerbs.add(key);
        kerbSkip.push([f.s - halfWidth - 2.4, f.s + halfWidth + 2.4]);
      }

      const extra = [...(crossings.get(index) ?? []), ...(decks.get(index) ?? [])];
      for (const b of extra) {
        paintSkip.push([b.s - b.half, b.s + b.half]);
        kerbSkip.push([b.s - b.half - 0.6, b.s + b.half + 0.6]);
      }
    }

    return { road, cls, halfWidth, frames, paintSkip, kerbSkip, junctionAt };
  });

  const network: RoadNetwork = { edges, junctions };
  networkCache.set(manifest, network);
  return network;
}
