import type { Bridge, DignityZone, Manifest } from './contentTypes';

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

export function inWater(x: number, z: number, manifest: Manifest): boolean {
  for (const poly of manifest.water.river.polygons) {
    if (pointInPolygon(x, z, poly)) return true;
  }
  for (const lake of manifest.water.lakes) {
    if (pointInPolygon(x, z, lake.polygon)) return true;
  }
  return false;
}

export function onCrossing(x: number, z: number, manifest: Manifest): boolean {
  return manifest.bridges.some((b) => inCrossing(x, z, b));
}

export function canStand(x: number, z: number, manifest: Manifest): boolean {
  if (x < 15 || z < 15 || x > spanX(manifest) - 15 || z > spanZ(manifest) - 15) return false;
  if (inWater(x, z, manifest) && !onCrossing(x, z, manifest)) return false;
  return true;
}

export interface Collider { x: number; z: number; w: number; d: number; h: number; yaw?: number }

// pushCircleOut resolves a circle against oriented building boxes.
export function pushCircleOut(x: number, z: number, radius: number, colliders: Collider[]): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (const c of colliders) {
    const yaw = c.yaw ?? 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = px - c.x;
    const dz = pz - c.z;
    // world -> building local frame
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
  }
  return { x: px, z: pz };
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
