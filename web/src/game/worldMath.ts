import type { Bridge, DignityZone, Manifest } from './contentTypes';
import { collectRoadNodes, continuationKeys } from './roadNetwork';

export type Point2 = [number, number];

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function pointInPolygon(x: number, z: number, poly: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(px - x1, pz - z1);
  let t = ((px - x1) * dx + (pz - z1) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function inCrossing(x: number, z: number, b: Bridge): boolean {
  return distToSegment(x, z, b.x1, b.z1, b.x2, b.z2) <= b.half_width;
}

export function spanX(m: Manifest): number {
  return m.world_span_x_m ?? m.world_span_m;
}

export function spanZ(m: Manifest): number {
  return m.world_span_z_m ?? m.world_span_m;
}

interface WaterShape { poly: number[][]; minX: number; maxX: number; minZ: number; maxZ: number }
interface WaterIndex { river: WaterShape[]; lakes: WaterShape[] }
/** Coarse 32 m lookup grid: 0 = dry, 1 = wholly inside water, 2 = boundary (exact test needed). */
interface WaterGrid { cell: number; minX: number; minZ: number; cols: number; rows: number; data: Uint8Array }

const waterIndexCache = new WeakMap<Manifest, WaterIndex>();
const waterGridCache = new WeakMap<Manifest, WaterGrid | null>();

function waterShape(poly: number[][]): WaterShape {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { poly, minX, maxX, minZ, maxZ };
}

function waterIndex(manifest: Manifest): WaterIndex {
  let idx = waterIndexCache.get(manifest);
  if (!idx) {
    idx = {
      river: manifest.water.river.polygons.map(waterShape),
      lakes: manifest.water.lakes.map((l) => waterShape(l.polygon)),
    };
    waterIndexCache.set(manifest, idx);
  }
  return idx;
}

function buildWaterGrid(manifest: Manifest): WaterGrid | null {
  const idx = waterIndex(manifest);
  const shapes = idx.river.concat(idx.lakes);
  if (!shapes.length) return null;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const s of shapes) {
    if (s.minX < minX) minX = s.minX;
    if (s.maxX > maxX) maxX = s.maxX;
    if (s.minZ < minZ) minZ = s.minZ;
    if (s.maxZ > maxZ) maxZ = s.maxZ;
  }
  const cell = 32;
  minX -= cell;
  minZ -= cell;
  maxX += cell;
  maxZ += cell;
  const cols = Math.ceil((maxX - minX) / cell);
  const rows = Math.ceil((maxZ - minZ) / cell);
  const data = new Uint8Array(cols * rows);
  for (const s of shapes) {
    const poly = s.poly;
    const n = poly.length;
    // Any cell touched by, or adjacent to, a polygon edge is a boundary cell → exact test.
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xa = poly[i][0], za = poly[i][1];
      const xb = poly[j][0], zb = poly[j][1];
      const c0 = Math.max(0, Math.floor((Math.min(xa, xb) - minX) / cell) - 1);
      const c1 = Math.min(cols - 1, Math.floor((Math.max(xa, xb) - minX) / cell) + 1);
      const r0 = Math.max(0, Math.floor((Math.min(za, zb) - minZ) / cell) - 1);
      const r1 = Math.min(rows - 1, Math.floor((Math.max(za, zb) - minZ) / cell) + 1);
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * cols;
        for (let c = c0; c <= c1; c++) data[rowOff + c] = 2;
      }
    }
    // Scanline fill for cells whose centre is inside and that are not near any edge.
    const xs: number[] = [];
    const r0 = Math.max(0, Math.ceil((s.minZ - minZ) / cell - 0.5));
    const r1 = Math.min(rows - 1, Math.floor((s.maxZ - minZ) / cell - 0.5));
    for (let r = r0; r <= r1; r++) {
      const zc = minZ + (r + 0.5) * cell;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = poly[i][0], zi = poly[i][1];
        const xj = poly[j][0], zj = poly[j][1];
        if ((zi > zc) !== (zj > zc)) xs.push(xi + ((zc - zi) * (xj - xi)) / (zj - zi));
      }
      xs.sort((a, b) => a - b);
      const rowOff = r * cols;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - minX) / cell - 0.5));
        const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - minX) / cell - 0.5));
        for (let c = c0; c <= c1; c++) {
          if (data[rowOff + c] === 0) data[rowOff + c] = 1;
        }
      }
    }
  }
  return { cell, minX, minZ, cols, rows, data };
}

function waterGrid(manifest: Manifest): WaterGrid | null {
  if (waterGridCache.has(manifest)) return waterGridCache.get(manifest) ?? null;
  const grid = buildWaterGrid(manifest);
  waterGridCache.set(manifest, grid);
  return grid;
}

export function inWater(x: number, z: number, manifest: Manifest): boolean {
  const grid = waterGrid(manifest);
  if (!grid) return false;
  const c = Math.floor((x - grid.minX) / grid.cell);
  const r = Math.floor((z - grid.minZ) / grid.cell);
  if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return false;
  const cell = grid.data[r * grid.cols + c];
  if (cell === 0) return false;
  if (cell === 1) return true;
  // Boundary cell: run the exact polygon test against bbox-filtered shapes only.
  const idx = waterIndex(manifest);
  for (const s of idx.river) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    if (pointInPolygon(x, z, s.poly)) return true;
  }
  for (const s of idx.lakes) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    if (pointInPolygon(x, z, s.poly)) return true;
  }
  return false;
}

export function onCrossing(x: number, z: number, manifest: Manifest): boolean {
  if (manifest.bridges.some((b) => inCrossing(x, z, b))) return true;
  for (const fb of manifest.footbridges ?? []) {
    const r = fb.width / 2;
    for (let i = 1; i < fb.points.length; i++) {
      const [x1, z1] = fb.points[i - 1];
      const [x2, z2] = fb.points[i];
      if (distToSegment(x, z, x1, z1, x2, z2) <= r) return true;
    }
  }
  return false;
}

interface RoadSeg { x1: number; z1: number; x2: number; z2: number; hw: number }
interface JunctionDisc { x: number; z: number; r: number }
interface RoadClearanceIndex {
  cell: number;
  pad: number;
  segs: RoadSeg[];
  discs: JunctionDisc[];
  segGrid: Map<string, number[]>;
  discGrid: Map<string, number[]>;
}

const roadClearanceCache = new WeakMap<Manifest, RoadClearanceIndex>();

/**
 * Spatial index of every rendered road ribbon (arterial, local, bridge, tunnel),
 * shared junction asphalt disc (matching buildRoadRibbons), and named crossing deck.
 * Used to keep trees, lamps, and street furniture out of carriageways.
 */
function roadClearanceIndex(manifest: Manifest): RoadClearanceIndex {
  let idx = roadClearanceCache.get(manifest);
  if (idx) return idx;
  const cell = 40;
  const pad = 2.0;
  const segs: RoadSeg[] = [];
  const discs: JunctionDisc[] = [];
  const segGrid = new Map<string, number[]>();
  const discGrid = new Map<string, number[]>();

  const addGrid = (map: Map<string, number[]>, id: number, minX: number, maxX: number, minZ: number, maxZ: number) => {
    const x0 = Math.floor(minX / cell);
    const x1 = Math.floor(maxX / cell);
    const z0 = Math.floor(minZ / cell);
    const z1 = Math.floor(maxZ / cell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = map.get(key);
        if (!list) { list = []; map.set(key, list); }
        list.push(id);
      }
    }
  };

  manifest.roads.forEach((road) => {
    if (road.crossing_id) return;
    const hw = road.width / 2;
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      if (Math.hypot(x2 - x1, z2 - z1) < 0.5) continue;
      const id = segs.length;
      segs.push({ x1, z1, x2, z2, hw });
      addGrid(segGrid, id, Math.min(x1, x2) - hw - pad, Math.max(x1, x2) + hw + pad, Math.min(z1, z2) - hw - pad, Math.max(z1, z2) + hw + pad);
    }
  });
  const jMap = collectRoadNodes(
    manifest,
    (road) => !road.crossing_id && road.class !== 'tunnel' && road.class !== 'bridge' && road.width >= 8,
  );
  const continuations = continuationKeys(manifest, jMap);
  for (const b of manifest.bridges) {
    const hw = b.half_width;
    const id = segs.length;
    segs.push({ x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2, hw });
    addGrid(segGrid, id, Math.min(b.x1, b.x2) - hw - pad, Math.max(b.x1, b.x2) + hw + pad, Math.min(b.z1, b.z2) - hw - pad, Math.max(b.z1, b.z2) + hw + pad);
  }
  for (const [key, j] of jMap) {
    if (j.roads.size < 2 || continuations.has(key)) continue;
    const r = j.maxHalf + 1.2;
    const id = discs.length;
    discs.push({ x: j.x, z: j.z, r });
    addGrid(discGrid, id, j.x - r - pad, j.x + r + pad, j.z - r - pad, j.z + r + pad);
  }

  idx = { cell, pad, segs, discs, segGrid, discGrid };
  roadClearanceCache.set(manifest, idx);
  return idx;
}

/** True when (x, z) falls inside any rendered road ribbon, junction disc, or bridge deck expanded by margin. */
export function isNearRoad(x: number, z: number, manifest: Manifest, margin = 0): boolean {
  const idx = roadClearanceIndex(manifest);
  const reach = margin > idx.pad ? Math.ceil((margin - idx.pad) / idx.cell) : 0;
  const cx = Math.floor(x / idx.cell);
  const cz = Math.floor(z / idx.cell);
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dz = -reach; dz <= reach; dz++) {
      const key = `${cx + dx},${cz + dz}`;
      const segIds = idx.segGrid.get(key);
      if (segIds) {
        for (let i = 0; i < segIds.length; i++) {
          const s = idx.segs[segIds[i]];
          if (distToSegment(x, z, s.x1, s.z1, s.x2, s.z2) < s.hw + margin) return true;
        }
      }
      const discIds = idx.discGrid.get(key);
      if (discIds) {
        for (let i = 0; i < discIds.length; i++) {
          const d = idx.discs[discIds[i]];
          if (Math.hypot(x - d.x, z - d.z) < d.r + margin) return true;
        }
      }
    }
  }
  return false;
}

export function canStand(x: number, z: number, manifest: Manifest): boolean {
  if (x < 15 || z < 15 || x > spanX(manifest) - 15 || z > spanZ(manifest) - 15) return false;
  if (inWater(x, z, manifest) && !onCrossing(x, z, manifest)) return false;
  return true;
}

/** A previously saved player position can be restored only if it is finite and on standable ground. */
export function isRestorableLocation(x: number, z: number, manifest: Manifest): boolean {
  return Number.isFinite(x) && Number.isFinite(z) && canStand(x, z, manifest);
}

/**
 * Resolve a peer's shared ride-start position. The server falls back to (0,0)
 * when the driver's live state is unavailable (another instance / not yet
 * reported); that sentinel must be ignored so the passenger follows from their
 * current position instead of being teleported to the world corner.
 */
export function usableRideStart(x: unknown, z: unknown, manifest: Manifest): { x: number; z: number } | null {
  if (typeof x !== 'number' || typeof z !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (x === 0 && z === 0) return null;
  if (!canStand(x, z, manifest)) return null;
  return { x, z };
}

export interface BoxCollider { shape?: 'box'; x: number; z: number; w: number; d: number; h: number; yaw?: number; base?: number; camera_only?: boolean }
export interface CircleCollider { shape: 'circle'; x: number; z: number; r: number; h: number; base?: number; camera_only?: boolean }
/** Exact concave footprint (world-space ring) used for OSM buildings so alleys and notches stay walkable. */
export interface PolyCollider { shape: 'poly'; x: number; z: number; w: number; d: number; h: number; yaw?: number; pts: number[][]; base?: number; camera_only?: boolean }
export type Collider = BoxCollider | CircleCollider | PolyCollider;

export function isCircleCollider(c: Collider): c is CircleCollider {
  return c.shape === 'circle';
}

export function isPolyCollider(c: Collider): c is PolyCollider {
  return c.shape === 'poly';
}

interface PolyHit { d2: number; qx: number; qz: number; nx: number; nz: number; inside: boolean }

function polyCell(x: number, z: number, pts: number[][], radius: number): PolyHit | null {
  let best = Infinity;
  let qx = x;
  let qz = z;
  let bi = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % n];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx;
    const cz = az + t * dz;
    const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (d2 < best) {
      best = d2;
      qx = cx;
      qz = cz;
      bi = i;
    }
  }
  const inside = pointInPolygon(x, z, pts);
  if (!inside && best >= radius * radius) return null;
  const [ax, az] = pts[bi];
  const [bx, bz] = pts[(bi + 1) % n];
  const ex = bx - ax;
  const ez = bz - az;
  const el = Math.hypot(ex, ez) || 1;
  let nx = ez / el;
  let nz = -ex / el;
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  if (pointInPolygon(mx + nx * 0.01, mz + nz * 0.01, pts)) {
    nx = -nx;
    nz = -nz;
  }
  return { d2: best, qx, qz, nx, nz, inside };
}

function boxCell(x: number, z: number, c: BoxCollider, radius: number): { lx: number; lz: number; cos: number; sin: number; d2: number } | null {
  const yaw = c.yaw ?? 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const dx = x - c.x;
  const dz = z - c.z;
  // world -> building local frame
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const hw = c.w / 2;
  const hd = c.d / 2;
  const nearestX = Math.max(-hw, Math.min(lx, hw));
  const nearestZ = Math.max(-hd, Math.min(lz, hd));
  const ddx = lx - nearestX;
  const ddz = lz - nearestZ;
  const d2 = ddx * ddx + ddz * ddz;
  if (d2 >= radius * radius) return null;
  return { lx, lz, cos, sin, d2 };
}

function circleHitsCollider(x: number, z: number, radius: number, c: Collider): boolean {
  if (isCircleCollider(c)) {
    const dx = x - c.x;
    const dz = z - c.z;
    const min = radius + c.r;
    return dx * dx + dz * dz < min * min - 1e-7;
  }
  if (isPolyCollider(c)) {
    const hit = polyCell(x, z, c.pts, radius);
    if (!hit) return false;
    return hit.inside || hit.d2 < radius * radius - 1e-7;
  }
  const hit = boxCell(x, z, c, radius);
  return !!hit && hit.d2 < radius * radius - 1e-7;
}

/** True when a circle at (x,z) penetrates any collider. Touching exactly is free. Colliders whose top is at or below the circle's feet are cleared. */
export function circleOverlaps(x: number, z: number, radius: number, colliders: Collider[], feetY = 0): boolean {
  for (const c of colliders) {
    if (c.h <= feetY) continue;
    if (circleHitsCollider(x, z, radius, c)) return true;
  }
  return false;
}

interface ColliderGrid {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Uniform-grid spatial index over colliders, bucketed by each collider's world AABB. */
export class ColliderIndex {
  private readonly cell: number;
  private readonly items: Collider[];
  private readonly grid = new Map<string, number[]>();

  constructor(colliders: Collider[], cellSize = 32) {
    this.cell = Math.max(1, cellSize);
    this.items = colliders;
    colliders.forEach((c, id) => {
      const box = colliderAabb(c);
      const x0 = Math.floor(box.x0 / this.cell);
      const x1 = Math.floor(box.x1 / this.cell);
      const z0 = Math.floor(box.z0 / this.cell);
      const z1 = Math.floor(box.z1 / this.cell);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = `${cx},${cz}`;
          let list = this.grid.get(key);
          if (!list) { list = []; this.grid.set(key, list); }
          list.push(id);
        }
      }
    });
  }

  /** Colliders whose AABB intersects the cells covering [x-range, x+range] x [z-range, z+range], deduplicated. */
  query(x: number, z: number, range = 2): Collider[] {
    const x0 = Math.floor((x - range) / this.cell);
    const x1 = Math.floor((x + range) / this.cell);
    const z0 = Math.floor((z - range) / this.cell);
    const z1 = Math.floor((z + range) / this.cell);
    const out: Collider[] = [];
    const seen = new Set<number>();
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.grid.get(`${cx},${cz}`);
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          out.push(this.items[id]);
        }
      }
    }
    return out;
  }
}

function colliderAabb(c: Collider): ColliderGrid {
  if (isCircleCollider(c)) {
    return { x0: c.x - c.r, x1: c.x + c.r, z0: c.z - c.r, z1: c.z + c.r };
  }
  if (isPolyCollider(c)) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [px, pz] of c.pts) {
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (pz < z0) z0 = pz;
      if (pz > z1) z1 = pz;
    }
    return { x0, x1, z0, z1 };
  }
  const yaw = c.yaw ?? 0;
  const cos = Math.abs(Math.cos(yaw));
  const sin = Math.abs(Math.sin(yaw));
  const ex = (cos * c.w + sin * c.d) / 2;
  const ez = (sin * c.w + cos * c.d) / 2;
  return { x0: c.x - ex, x1: c.x + ex, z0: c.z - ez, z1: c.z + ez };
}

export function buildColliderIndex(colliders: Collider[], cellSize = 32): ColliderIndex {
  return new ColliderIndex(colliders, cellSize);
}

/**
 * Shorten a third-person camera boom when it would pass through a solid.
 * Samples from the follow target toward the desired camera position; colliders
 * whose roof is below the boom at that height — or whose `base` (e.g. a tree
 * crown) is above it — are ignored.
 */
export function clampCameraBoom(
  tx: number, ty: number, tz: number,
  dx: number, dy: number, dz: number,
  desired: number, colliders: Collider[], clearance = 0.42,
): number {
  if (desired <= 0.6) return desired;
  const step = 0.35;
  for (let t = 0.6; t < desired; t += step) {
    const x = tx + dx * t;
    const y = ty + dy * t;
    const z = tz + dz * t;
    for (const c of colliders) {
      if (c.h + 0.45 < y) continue;
      if (c.base !== undefined && y < c.base - 0.45) continue;
      if (circleHitsCollider(x, z, clearance, c)) return Math.max(0.8, t - step);
    }
  }
  return desired;
}

// pushCircleOut resolves a circle against oriented boxes and circles over several passes.
export function pushCircleOut(x: number, z: number, radius: number, colliders: Collider[], iterations = 4, feetY = 0): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < Math.max(1, iterations); pass++) {
    let moved = false;
    for (const c of colliders) {
      if (c.h <= feetY) continue;
      if (isCircleCollider(c)) {
        const dx = px - c.x;
        const dz = pz - c.z;
        const min = radius + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-6) {
          px = c.x + (dx / d) * min;
          pz = c.z + (dz / d) * min;
        } else {
          px = c.x + min;
        }
        moved = true;
        continue;
      }
      if (isPolyCollider(c)) {
        const hit = polyCell(px, pz, c.pts, radius);
        if (!hit) continue;
        if (hit.inside) {
          const dx = hit.qx - px;
          const dz = hit.qz - pz;
          const d = Math.hypot(dx, dz);
          if (d > 1e-6) {
            px = hit.qx + (dx / d) * radius;
            pz = hit.qz + (dz / d) * radius;
          } else {
            px = hit.qx + hit.nx * radius;
            pz = hit.qz + hit.nz * radius;
          }
        } else {
          const dx = px - hit.qx;
          const dz = pz - hit.qz;
          const d = Math.hypot(dx, dz);
          if (d > 1e-6) {
            px = hit.qx + (dx / d) * radius;
            pz = hit.qz + (dz / d) * radius;
          } else {
            px = hit.qx + hit.nx * radius;
            pz = hit.qz + hit.nz * radius;
          }
        }
        moved = true;
        continue;
      }
      const cos = Math.cos(c.yaw ?? 0);
      const sin = Math.sin(c.yaw ?? 0);
      const dx = px - c.x;
      const dz = pz - c.z;
      let lx = dx * cos - dz * sin;
      let lz = dx * sin + dz * cos;
      const hw = c.w / 2;
      const hd = c.d / 2;
      const nearestX = Math.max(-hw, Math.min(lx, hw));
      const nearestZ = Math.max(-hd, Math.min(lz, hd));
      const ddx = lx - nearestX;
      const ddz = lz - nearestZ;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        lx = nearestX + (ddx / d) * radius;
        lz = nearestZ + (ddz / d) * radius;
      } else {
        // center is inside the box: push out along the shallowest local axis
        const left = lx + hw;
        const right = hw - lx;
        const top = lz + hd;
        const bottom = hd - lz;
        const m = Math.min(left, right, top, bottom);
        if (m === left) lx = -hw - radius;
        else if (m === right) lx = hw + radius;
        else if (m === top) lz = -hd - radius;
        else lz = hd + radius;
      }
      // building local frame -> world
      px = c.x + lx * cos + lz * sin;
      pz = c.z - lx * sin + lz * cos;
      moved = true;
    }
    if (!moved) break;
  }
  if (circleOverlaps(px, pz, radius, colliders, feetY)) {
    // Adjacent boxes can ping-pong a shallow-axis push. Fall back to the nearest
    // free point around the original target so a circle never stays inside solids.
    for (let ring = 1; ring <= 40; ring++) {
      const dist = ring * 0.25;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const nx = x + Math.cos(a) * dist;
        const nz = z + Math.sin(a) * dist;
        if (!circleOverlaps(nx, nz, radius, colliders, feetY)) return { x: nx, z: nz };
      }
    }
  }
  return { x: px, z: pz };
}

export interface MoveResult { x: number; z: number; blocked: boolean; y: number }

/**
 * Moves a circle from (prevX,prevZ) toward (targetX,targetZ) in small substeps.
 * Never ends inside a collider or outside standable ground; slides along walls by
 * retrying the X and Z axes separately when the full step is blocked.
 * When heightAt is given the feet follow the ground height (stairs, decks) and
 * steps up/down larger than maxRise/maxDrop are rejected like a wall.
 */
export function resolveGroundMove(
  prevX: number, prevZ: number, targetX: number, targetZ: number,
  radius: number, manifest: Manifest, colliders: Collider[], maxStep = 0.3, feetY = 0,
  heightAt?: (x: number, z: number, curY?: number) => number, maxRise = 0.6, maxDrop = 0.85,
): MoveResult {
  const hasH = !!heightAt;
  let ground = hasH ? heightAt(prevX, prevZ) : 0;
  const feetFor = (g: number): number => (hasH ? feetY + g : feetY);
  const ok = (x: number, z: number, g: number): boolean => canStand(x, z, manifest) && !circleOverlaps(x, z, radius, colliders, feetFor(g));
  const canLevel = (g: number): boolean => !hasH || (g - ground <= maxRise + 1e-6 && ground - g <= maxDrop + 1e-6);
  const dx = targetX - prevX;
  const dz = targetZ - prevZ;
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) {
    const pushed = pushCircleOut(prevX, prevZ, radius, colliders, 4, feetFor(ground));
    const g2 = hasH ? heightAt(pushed.x, pushed.z, ground) : 0;
    if (canLevel(g2) && ok(pushed.x, pushed.z, g2)) return { x: pushed.x, z: pushed.z, blocked: false, y: g2 };
    return { x: prevX, z: prevZ, blocked: false, y: ground };
  }
  const steps = Math.max(1, Math.ceil(len / maxStep));
  const sx = dx / steps;
  const sz = dz / steps;
  let cx = prevX;
  let cz = prevZ;
  let blocked = false;
  for (let i = 0; i < steps; i++) {
    const full = pushCircleOut(cx + sx, cz + sz, radius, colliders, 4, feetFor(ground));
    const gf = hasH ? heightAt(full.x, full.z, ground) : 0;
    if (canLevel(gf) && ok(full.x, full.z, gf)) { cx = full.x; cz = full.z; ground = gf; continue; }
    let moved = false;
    const ax = pushCircleOut(cx + sx, cz, radius, colliders, 4, feetFor(ground));
    const gx = hasH ? heightAt(ax.x, ax.z, ground) : 0;
    if (canLevel(gx) && ok(ax.x, ax.z, gx)) { cx = ax.x; cz = ax.z; ground = gx; moved = true; }
    const az = pushCircleOut(cx, cz + sz, radius, colliders, 4, feetFor(ground));
    const gz = hasH ? heightAt(az.x, az.z, ground) : 0;
    if (canLevel(gz) && ok(az.x, az.z, gz)) { cx = az.x; cz = az.z; ground = gz; moved = true; }
    if (!moved) blocked = true;
  }
  return { x: cx, z: cz, blocked, y: ground };
}

export function zoneAt(x: number, z: number, zones: DignityZone[]): DignityZone | null {
  for (const zone of zones) {
    if (pointInPolygon(x, z, zone.polygon as unknown as number[][])) return zone;
  }
  return null;
}

export function hash2(x: number, z: number): number {
  let h = (Math.round(x * 10) * 374761393 + Math.round(z * 10) * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 10000) / 10000;
}

export function compassLabel(yaw: number): string {
  const deg = ((yaw * 180) / Math.PI + 360) % 360;
  const dirs = ['南', '西南', '西', '西北', '北', '东北', '东', '东南'];
  return dirs[Math.round(deg / 45) % 8];
}
