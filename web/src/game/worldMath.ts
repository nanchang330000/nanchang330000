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

export function inWater(x: number, z: number, manifest: Manifest): boolean {
  if (pointInPolygon(x, z, manifest.water.river.polygon)) return true;
  for (const lake of manifest.water.lakes) {
    if (pointInPolygon(x, z, lake.polygon)) return true;
  }
  return false;
}

export function onCrossing(x: number, z: number, manifest: Manifest): boolean {
  return manifest.bridges.some((b) => inCrossing(x, z, b));
}

export function canStand(x: number, z: number, manifest: Manifest): boolean {
  if (x < 15 || z < 15 || x > manifest.world_span_m - 15 || z > manifest.world_span_m - 15) return false;
  if (inWater(x, z, manifest) && !onCrossing(x, z, manifest)) return false;
  return true;
}

export interface Collider { x: number; z: number; w: number; d: number; h: number }

// pushCircleOut resolves a circle against axis-aligned building boxes.
export function pushCircleOut(x: number, z: number, radius: number, colliders: Collider[]): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (const c of colliders) {
    const hw = c.w / 2;
    const hd = c.d / 2;
    const nearestX = Math.max(c.x - hw, Math.min(px, c.x + hw));
    const nearestZ = Math.max(c.z - hd, Math.min(pz, c.z + hd));
    const dx = px - nearestX;
    const dz = pz - nearestZ;
    const d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      px = nearestX + (dx / d) * radius;
      pz = nearestZ + (dz / d) * radius;
    } else {
      // center is inside the box: push out along the shallowest axis
      const left = px - (c.x - hw);
      const right = c.x + hw - px;
      const top = pz - (c.z - hd);
      const bottom = c.z + hd - pz;
      const m = Math.min(left, right, top, bottom);
      if (m === left) px = c.x - hw - radius;
      else if (m === right) px = c.x + hw + radius;
      else if (m === top) pz = c.z - hd - radius;
      else pz = c.z + hd + radius;
    }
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
