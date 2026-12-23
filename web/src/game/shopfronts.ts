import * as THREE from 'three';
import type { Manifest, TileBuilding } from './contentTypes';

export interface RoadSample { x: number; z: number; cls: string; width: number }
export interface RoadIndex { cell: number; map: Map<string, RoadSample[]> }

function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

/** Grid-bucketed road samples used to find the street a shopfront faces. */
export function buildRoadIndex(manifest: Manifest, cell = 64): RoadIndex {
  const map = new Map<string, RoadSample[]>();
  const step = 18;
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel') continue;
    if (road.class === 'local' && road.width < 5) continue;
    const pts = road.points;
    let carry = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      let t = carry;
      while (t <= len) {
        const x = x1 + (dx / len) * t;
        const z = z1 + (dz / len) * t;
        const key = `${Math.floor(x / cell)}_${Math.floor(z / cell)}`;
        let list = map.get(key);
        if (!list) { list = []; map.set(key, list); }
        list.push({ x, z, cls: road.class, width: road.width });
        t += step;
      }
      carry = t - len;
    }
  }
  return { cell, map };
}

export function nearestRoad(index: RoadIndex, x: number, z: number, maxDist: number): RoadSample | null {
  const reach = Math.ceil(maxDist / index.cell);
  const cx = Math.floor(x / index.cell);
  const cz = Math.floor(z / index.cell);
  let best = maxDist * maxDist;
  let found: RoadSample | null = null;
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dz = -reach; dz <= reach; dz++) {
      const list = index.map.get(`${cx + dx}_${cz + dz}`);
      if (!list) continue;
      for (const s of list) {
        const d2 = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
        if (d2 < best) { best = d2; found = s; }
      }
    }
  }
  return found;
}

const SIGN_STYLES: [number, number][] = [
  [0xc8402e, 0xffe4a8],
  [0x0f7a6a, 0xfff3dc],
  [0x1f2a36, 0xf2c14e],
  [0xe7b94f, 0x7a2a1a],
  [0xf4ead6, 0x1f2a36],
  [0x2f62c9, 0xfff3dc],
  [0xb6532f, 0xf8e7c2],
];

const AWNING_STYLES: [number, number][] = [
  [0xc8402e, 0xf7ecd6],
  [0x0f7a6a, 0xf7ecd6],
  [0xe7b94f, 0x2a2f36],
  [0x2f62c9, 0xf7ecd6],
  [0xf4ead6, 0xc8402e],
];

class GeoBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw: number, color: number): void {
    const c = new THREE.Color(color);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const faces: { n: [number, number, number]; u: [number, number, number]; v: [number, number, number] }[] = [
      { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
      { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
      { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
      { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
      { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    ];
    const half: [number, number, number] = [hw, hh, hd];
    for (const f of faces) {
      const base = this.pos.length / 3;
      const nx = f.n[0] * half[0];
      const ny = f.n[1] * half[1];
      const nz = f.n[2] * half[2];
      const ux = f.u[0] * half[0];
      const uy = f.u[1] * half[1];
      const uz = f.u[2] * half[2];
      const vx = f.v[0] * half[0];
      const vy = f.v[1] * half[1];
      const vz = f.v[2] * half[2];
      const corners: [number, number, number][] = [
        [nx - ux - vx, ny - uy - vy, nz - uz - vz],
        [nx + ux - vx, ny + uy - vy, nz + uz - vz],
        [nx + ux + vx, ny + uy + vy, nz + uz + vz],
        [nx - ux + vx, ny - uy + vy, nz - uz + vz],
      ];
      const wnx = f.n[0] * cos + f.n[2] * sin;
      const wnz = -f.n[0] * sin + f.n[2] * cos;
      for (const [lx, ly, lz] of corners) {
        this.pos.push(cx + lx * cos + lz * sin, cy + ly, cz - lx * sin + lz * cos);
        this.nor.push(wnx, f.n[1], wnz);
        this.col.push(c.r, c.g, c.b);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  geometry(): THREE.BufferGeometry | null {
    if (this.pos.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * Dress ground-floor shop buildings with signboards, awnings, hanging blade
 * signs and lanterns facing the nearest street. Returns one merged geometry
 * per tile (null when the tile has no street-facing shopfronts).
 */
export function buildShopfronts(buildings: TileBuilding[], index: RoadIndex): THREE.BufferGeometry | null {
  const b = new GeoBuilder();
  for (const bld of buildings) {
    if (!bld.ground || bld.h < 5) continue;
    if (bld.w * bld.d < 36) continue;
    const yaw = bld.yaw ?? 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    // local +x and +z axes in world XZ
    const ax: [number, number] = [cos, -sin];
    const az: [number, number] = [sin, cos];
    const reach = Math.hypot(bld.w, bld.d) * 0.5 + 26;
    const road = nearestRoad(index, bld.x, bld.z, reach);
    if (!road) continue;
    let ns: [number, number] | null = null;
    let tangent: [number, number] = ax;
    let faceLen = 0;
    let faceX = bld.x;
    let faceZ = bld.z;
    let edgeClearance = 10;

    // Prefer the real polygon facade facing the nearest road so L/U footprints never get floating signs.
    if (bld.foot && bld.foot.length >= 3) {
      let area2 = 0;
      for (let i = 0; i < bld.foot.length; i++) {
        const a = bld.foot[i];
        const c = bld.foot[(i + 1) % bld.foot.length];
        area2 += a[0] * c[1] - c[0] * a[1];
      }
      const nSign = area2 >= 0 ? 1 : -1;
      let bestDist = Infinity;
      for (let i = 0; i < bld.foot.length; i++) {
        const p1 = bld.foot[i];
        const p2 = bld.foot[(i + 1) % bld.foot.length];
        const ex = p2[0] - p1[0];
        const ez = p2[1] - p1[1];
        const elen = Math.hypot(ex, ez);
        if (elen < 3.0) continue;
        const mx = (p1[0] + p2[0]) / 2;
        const mz = (p1[1] + p2[1]) / 2;
        const roadNear = nearestRoad(index, mx, mz, 24) ?? road;
        const rx = roadNear.x - mx;
        const rz = roadNear.z - mz;
        const rd = Math.hypot(rx, rz);
        if (rd < 1e-4 || rd > 24) continue;
        const nx = (nSign * ez) / elen;
        const nz = (-nSign * ex) / elen;
        const dot = (rx * nx + rz * nz) / rd;
        if (dot <= 0.35) continue;
        const clear = rd - roadNear.width / 2;
        if (clear < -1.5 || clear > 20) continue;
        if (rd < bestDist) {
          bestDist = rd;
          ns = [nx, nz];
          tangent = [ex / elen, ez / elen];
          faceLen = elen;
          faceX = mx;
          faceZ = mz;
          edgeClearance = clear;
        }
      }
    }

    if (!ns) {
      const vx = road.x - bld.x;
      const vz = road.z - bld.z;
      const px = vx * ax[0] + vz * ax[1];
      const pz = vx * az[0] + vz * az[1];
      const absPx = Math.abs(px);
      const absPz = Math.abs(pz);
      const tx = absPx > 1e-6 ? (bld.w / 2) / absPx : Infinity;
      const tz = absPz > 1e-6 ? (bld.d / 2) / absPz : Infinity;
      const onXFace = tx <= tz;
      const clearance = onXFace ? absPx - bld.w / 2 : absPz - bld.d / 2;
      if (clearance > 20 || clearance < -2) continue;
      let halfExtent: number;
      if (onXFace) {
        const sign = px >= 0 ? 1 : -1;
        ns = [ax[0] * sign, ax[1] * sign];
        tangent = az;
        faceLen = bld.d;
        halfExtent = bld.w / 2;
      } else {
        const sign = pz >= 0 ? 1 : -1;
        ns = [az[0] * sign, az[1] * sign];
        tangent = ax;
        faceLen = bld.w;
        halfExtent = bld.d / 2;
      }
      faceX = bld.x + ns[0] * halfExtent;
      faceZ = bld.z + ns[1] * halfExtent;
      edgeClearance = clearance - road.width / 2;
    }
    const width = Math.min(faceLen * 0.66, 6.4);
    if (width < 2.0) continue;
    const seed = Math.round((bld.id ?? 1) * 17 + bld.x * 7 + bld.z * 13);
    const r1 = h01(seed + 3);
    const r2 = h01(seed + 11);
    const r3 = h01(seed + 23);
    const style = SIGN_STYLES[Math.floor(r1 * SIGN_STYLES.length) % SIGN_STYLES.length];
    const boxYaw = Math.atan2(-tangent[1], tangent[0]);
    const at = (normalOff: number, tangentOff: number): [number, number] => [
      faceX + ns![0] * normalOff + tangent[0] * tangentOff,
      faceZ + ns![1] * normalOff + tangent[1] * tangentOff,
    ];
    const signY = Math.min(4.4, Math.max(2.8, bld.h * 0.34));
    const signH = 0.82 + r3 * 0.14;
    // main board + inset panel + lettering blocks
    const [sx, sz] = at(0.16, 0);
    b.box(sx, signY, sz, width, signH, 0.16, boxYaw, style[0]);
    const [ix, iz] = at(0.25, 0);
    b.box(ix, signY, iz, width * 0.88, signH * 0.62, 0.04, boxYaw, style[1]);
    const glyphCount = Math.max(2, Math.min(5, Math.round(width / 1.15)));
    for (let g = 0; g < glyphCount; g++) {
      const off = (-width * 0.3) + (g * width * 0.6) / Math.max(1, glyphCount - 1);
      const [gx, gz] = at(0.29, off);
      b.box(gx, signY, gz, width * 0.085, signH * 0.34, 0.03, boxYaw, style[0]);
    }
    // awning (clamped so it stays clear of traffic) or lanterns
    if (r2 < 0.6) {
      const aw = AWNING_STYLES[Math.floor(r3 * AWNING_STYLES.length) % AWNING_STYLES.length];
      const awnY = signY - signH / 2 - 0.38;
      const awnDepth = Math.min(1.2, Math.max(0.45, edgeClearance - 0.3));
      const [ax1, az1] = at(0.14 + awnDepth / 2, 0);
      b.box(ax1, awnY, az1, width * 0.94, 0.08, awnDepth, boxYaw, aw[0]);
      const [vx1, vz1] = at(0.1 + awnDepth, 0);
      b.box(vx1, awnY - 0.16, vz1, width * 0.94, 0.24, 0.06, boxYaw, aw[1]);
    } else if (r2 > 0.78 && width >= 3.2) {
      const lanternY = signY - signH / 2 - 0.34;
      for (const side of [-1, 1]) {
        const [lx, lz] = at(0.22, side * width * 0.4);
        b.box(lx, lanternY, lz, 0.28, 0.34, 0.28, boxYaw, 0xd8402e);
        b.box(lx, lanternY - 0.27, lz, 0.07, 0.2, 0.07, boxYaw, 0xe7b94f);
      }
    }
    // vertical hanging blade sign
    if (r3 > 0.66 && faceLen > 4.2) {
      const side = r2 > 0.5 ? 1 : -1;
      const [bx, bz] = at(0.52, side * (width / 2 + 0.24));
      const bladeY = signY + 0.72;
      b.box(bx, bladeY, bz, 0.16, 1.9, 0.78, boxYaw, style[0]);
      b.box(bx, bladeY + 0.42, bz, 0.2, 0.34, 0.52, boxYaw, style[1]);
      b.box(bx, bladeY - 0.5, bz, 0.2, 0.5, 0.52, boxYaw, style[1]);
    }
  }
  return b.geometry();
}
