import rawCollisionTable from '../../../content/landmark_colliders.json';
import type { ContentPack, Landmark, TileBuilding } from './contentTypes';
import type { BoxCollider, CircleCollider, Collider } from './worldMath';
import { pointInPolygon } from './worldMath';
import { spawnSiteProps } from './apartmentSite';

const B = (x: number, z: number, w: number, d: number, h = 3, yaw?: number): BoxCollider =>
  (yaw === undefined ? { shape: 'box', x, z, w, d, h } : { shape: 'box', x, z, w, d, h, yaw });
const C = (x: number, z: number, r: number, h = 3): CircleCollider => ({ shape: 'circle', x, z, r, h });


export interface LandmarkSurface {
  type: 'platform' | 'ramp' | 'circle' | 'poly';
  /** Local box centre relative to the landmark position. */
  x: number; z: number; w: number; d: number; yaw?: number;
  /** Platform height, or ramp heights at local x = -w/2 (y0) and +w/2 (y1). */
  y?: number; y0?: number; y1?: number;
  /** Circle surface radius (local metres, centred at x,z). */
  r?: number;
  /** Polygon surface ring in landmark-local x/z coordinates. */
  pts?: [number, number][];
}

export interface LandmarkCollisionSpec {
  /** Local walk-to / interact target outside the solid geometry. */
  approach: [number, number];
  /** Local solid footprints; coordinates are relative to the landmark position. */
  shapes: Collider[];
  /** Walkable raised surfaces (stairs, decks) whose ground height replaces flat y=0. */
  surfaces?: LandmarkSurface[];
}

interface CollisionTable { schema_version: number; landmarks: Record<string, LandmarkCollisionSpec> }

const RAW_TABLE = rawCollisionTable as unknown as CollisionTable;
export const LANDMARK_COLLISIONS: Record<string, LandmarkCollisionSpec> = RAW_TABLE.landmarks;

function mapLandmarkShape(s: Collider, ox: number, oz: number): Collider {
  return s.shape === 'circle'
    ? { shape: 'circle', x: s.x + ox, z: s.z + oz, r: s.r, h: s.h, base: s.base, camera_only: s.camera_only }
    : { shape: 'box', x: s.x + ox, z: s.z + oz, w: s.w, d: s.d, h: s.h, yaw: s.yaw, base: s.base, camera_only: s.camera_only };
}

/** Walking / vehicle solids for a landmark (excludes camera-only occluders). */
export function landmarkColliders(id: string, ox: number, oz: number): Collider[] {
  const spec = LANDMARK_COLLISIONS[id];
  if (!spec) return [];
  return spec.shapes.filter((s) => !s.camera_only).map((s) => mapLandmarkShape(s, ox, oz));
}

/** Camera-only occluders (hanging lanterns, archway beams, high trim) that pull the boom in. */
export function landmarkCameraColliders(id: string, ox: number, oz: number): Collider[] {
  const spec = LANDMARK_COLLISIONS[id];
  if (!spec) return [];
  return spec.shapes.filter((s) => s.camera_only).map((s) => mapLandmarkShape(s, ox, oz));
}

export function landmarkSurfaces(id: string): LandmarkSurface[] {
  return LANDMARK_COLLISIONS[id]?.surfaces ?? [];
}

/** Height of the highest walkable surface containing a landmark-local point, or null on flat ground. */
export function surfaceElevation(surfaces: LandmarkSurface[], lx: number, lz: number): { y: number; ramp: boolean } | null {
  let best: { y: number; ramp: boolean } | null = null;
  for (const sf of surfaces) {
    let y: number;
    if (sf.type === 'circle') {
      if (Math.hypot(lx - sf.x, lz - sf.z) > (sf.r ?? 0)) continue;
      y = sf.y ?? 0;
    } else if (sf.type === 'poly') {
      if (!sf.pts || sf.pts.length < 3 || !pointInPolygon(lx, lz, sf.pts)) continue;
      y = sf.y ?? 0;
    } else {
      const yaw = sf.yaw ?? 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const dx = lx - sf.x;
      const dz = lz - sf.z;
      const bx = dx * cos - dz * sin;
      const bz = dx * sin + dz * cos;
      if (Math.abs(bx) > sf.w / 2 || Math.abs(bz) > sf.d / 2) continue;
      if (sf.type === 'ramp') {
        const t = (bx + sf.w / 2) / Math.max(1e-6, sf.w);
        const y0 = sf.y0 ?? 0;
        y = y0 + ((sf.y1 ?? 0) - y0) * Math.max(0, Math.min(1, t));
      } else {
        y = sf.y ?? 0;
      }
    }
    if (!best || y > best.y) best = { y, ramp: sf.type === 'ramp' };
  }
  return best;
}

export function landmarkElevationAt(id: string, ox: number, oz: number, x: number, z: number): { y: number; ramp: boolean } | null {
  const surfaces = LANDMARK_COLLISIONS[id]?.surfaces;
  if (!surfaces || !surfaces.length) return null;
  return surfaceElevation(surfaces, x - ox, z - oz);
}

/** Tile buildings collide with their exact footprint ring when present, so concave notches and alleys stay open. */
export function buildingCollider(b: TileBuilding): Collider {
  if (b.foot && b.foot.length >= 3) {
    return { shape: 'poly', x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, yaw: b.yaw, pts: b.foot };
  }
  return { shape: 'box', x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, yaw: b.yaw };
}

export function landmarkApproach(id: string, ox: number, oz: number): { x: number; z: number } | null {
  const spec = LANDMARK_COLLISIONS[id];
  if (!spec) return null;
  return { x: ox + spec.approach[0], z: oz + spec.approach[1] };
}

/** Interaction radius big enough to trigger from the outside of every collider. */
export function landmarkInteractRadius(id: string, fallback: number): number {
  const spec = LANDMARK_COLLISIONS[id];
  if (!spec) return fallback;
  return Math.max(fallback, Math.hypot(spec.approach[0], spec.approach[1]) + 4);
}

/** Waypoints aimed at a landmark resolve to its walk-in approach point, not its centre. */
export function waypointTarget(x: number, z: number, landmarks: Pick<Landmark, 'id' | 'pos'>[]): { x: number; z: number } {
  for (const lm of landmarks) {
    if (Math.hypot(lm.pos.x - x, lm.pos.z - z) > 2) continue;
    const spec = LANDMARK_COLLISIONS[lm.id];
    if (!spec) continue;
    return { x: lm.pos.x + spec.approach[0], z: lm.pos.z + spec.approach[1] };
  }
  return { x, z };
}

const VEHICLE_BOX: Record<string, { w: number; d: number; h: number }> = {
  car: { w: 3.7, d: 1.85, h: 1.7 },
  ebike: { w: 1.9, d: 0.7, h: 1.3 },
  bike: { w: 1.8, d: 0.55, h: 1.2 },
};

/** Trunk collider shared by street, lawn, cluster and landuse trees. */
export function treeCollider(spot: { x: number; z: number; s: number }): CircleCollider {
  return { shape: 'circle', x: spot.x, z: spot.z, r: 0.28 * spot.s, h: 3.2 * spot.s };
}

/**
 * Camera-only crown occluder for trees: a wider vertical band around the foliage
 * (roughly y 2.3s–7s for the broadleaf variants) so the third-person boom pulls in
 * instead of parking inside a tree crown. Not used for walking collision.
 */
export function treeCameraCollider(spot: { x: number; z: number; s: number }): CircleCollider {
  return { shape: 'circle', x: spot.x, z: spot.z, r: 2.4 * spot.s, h: 7.2 * spot.s, base: 1.8 * spot.s };
}

/** Oriented box for the player's parked vehicle; w runs along the vehicle's long (local x) axis. */
export function vehicleCollider(kind: string, x: number, z: number, yaw: number): BoxCollider {
  const dims = VEHICLE_BOX[kind] ?? VEHICLE_BOX.ebike;
  return { shape: 'box', x, z, w: dims.w, d: dims.d, h: dims.h, yaw };
}

/** Static colliders for placed props: stalls, night markets, fishing platforms, docks, station signs and the apartment block. */
export function propColliders(content: Pick<ContentPack, 'early_stalls' | 'night_markets' | 'fishing_spots' | 'riddle_spots' | 'cruises' | 'metro' | 'apartments'>): Collider[] {
  const out: Collider[] = [];
  for (const stall of content.early_stalls ?? []) {
    out.push(B(stall.pos.x, stall.pos.z + 0.5, 4.8, 3.8, 3.4));
  }
  for (const market of content.night_markets ?? []) {
    out.push(B(market.pos.x + 1.6, market.pos.z, 8.4, 4.2, 3.6));
  }
  for (const spot of content.fishing_spots ?? []) {
    out.push(B(spot.pos.x, spot.pos.z, 3.8, 3.0, 2.2, spot.yaw ?? 0));
  }
  for (const spot of content.riddle_spots ?? []) {
    out.push(B(spot.pos.x, spot.pos.z, 4.9, 3.1, 2.2, spot.yaw ?? 0));
  }
  for (const cruise of content.cruises ?? []) {
    for (const dock of cruise.docks) {
      out.push(B(dock.pos.x, dock.pos.z, 8.4, 3.4, 1.2));
      out.push(B(dock.pos.x + 1.6, dock.pos.z + 2.8, 5.6, 2.2, 1.4));
    }
  }
  for (const st of content.metro?.stations ?? []) {
    out.push(C(st.pos.x, st.pos.z, 0.45, 4));
  }
  const apt = content.apartments?.[0];
  if (apt) {
    out.push(B(apt.spawn.x - 6, apt.spawn.z + 14, 22, 16, 42));
    for (const p of spawnSiteProps(apt.spawn)) {
      if (p.kind === 'lamp') out.push(C(p.x, p.z, p.r, p.h));
      else out.push(B(p.x, p.z, p.w, p.d, p.h, p.yaw));
    }
  }
  return out;
}
