import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  LANDMARK_COLLISIONS, landmarkApproach, landmarkCameraColliders, landmarkColliders, landmarkInteractRadius, propColliders, treeCameraCollider, vehicleCollider, waypointTarget,
} from './collision';
import { buildColliderIndex, canStand, circleOverlaps, clampCameraBoom, isNearRoad, resolveGroundMove, type BoxCollider, type Collider } from './worldMath';
import type { ContentPack, Landmark, Manifest } from './contentTypes';

const PLAYER_RADIUS = 0.65;

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

function flatManifest(span = 9000): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 12, rows: 12 }, world_span_m: span, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: span / 2, z: span / 2, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

/** Walk from the landmark approach straight toward its centre and return the final position. */
function walkToCenter(ox: number, oz: number, start: { x: number; z: number }, colliders: Collider[], manifest: Manifest): { x: number; z: number; penetrated: boolean } {
  let px = start.x;
  let pz = start.z;
  let penetrated = circleOverlaps(px, pz, PLAYER_RADIUS, colliders);
  for (let i = 0; i < 1600; i++) {
    const dx = ox - px;
    const dz = oz - pz;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) break;
    const step = Math.min(0.27, d);
    const res = resolveGroundMove(px, pz, px + (dx / d) * step, pz + (dz / d) * step, PLAYER_RADIUS, manifest, colliders);
    if (circleOverlaps(res.x, res.z, PLAYER_RADIUS, colliders)) penetrated = true;
    px = res.x;
    pz = res.z;
  }
  return { x: px, z: pz, penetrated };
}

interface OBB { x: number; z: number; w: number; d: number; yaw?: number }
function obbCorners(b: OBB): [number, number][] {
  const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const lx = (sx * b.w) / 2, lz = (sz * b.d) / 2;
    return [b.x + lx * c + lz * s, b.z - lx * s + lz * c] as [number, number];
  });
}
function obbAxes(b: OBB): [number, number][] {
  const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0);
  return [[c, -s], [s, c]];
}
function obbOverlap(a: OBB, b: OBB): boolean {
  const ca = obbCorners(a), cb = obbCorners(b);
  for (const [ax, az] of [...obbAxes(a), ...obbAxes(b)]) {
    const pa = ca.map((pt) => pt[0] * ax + pt[1] * az);
    const pb = cb.map((pt) => pt[0] * ax + pt[1] * az);
    if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
  }
  return true;
}
function obbCircleOverlap(b: OBB, cx: number, cz: number, r: number): boolean {
  const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0);
  const dx = cx - b.x, dz = cz - b.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const nx = Math.max(-b.w / 2, Math.min(lx, b.w / 2));
  const nz = Math.max(-b.d / 2, Math.min(lz, b.d / 2));
  return (lx - nx) ** 2 + (lz - nz) ** 2 < r * r - 1e-6;
}
function colliderHitsOBB(c: Collider, b: OBB): boolean {
  if (c.shape === 'circle') return obbCircleOverlap(b, c.x, c.z, c.r);
  return obbOverlap(c as OBB, b);
}

describe('landmark collision contract', () => {
  const content = readContent();

  it('every landmark has collision shapes and a walk-in approach point', () => {
    expect(content.landmarks.length).toBe(12);
    for (const lm of content.landmarks) {
      const spec = LANDMARK_COLLISIONS[lm.id];
      expect(spec, lm.id).toBeTruthy();
      expect(spec.shapes.length, lm.id).toBeGreaterThan(0);
      for (const sys of [spec.approach[0], spec.approach[1]]) expect(Number.isFinite(sys)).toBe(true);
      for (const s of spec.shapes) {
        expect(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.h), lm.id).toBe(true);
        if (s.shape === 'circle') expect(s.r, lm.id).toBeGreaterThan(0);
        else expect(s.w > 0 && s.d > 0, lm.id).toBe(true);
      }
    }
  });

  it('every approach point is outside solids and walking inward never penetrates walls', () => {
    const manifest = flatManifest();
    const ox = 4500;
    const oz = 4500;
    for (const lm of content.landmarks) {
      const colliders = landmarkColliders(lm.id, ox, oz);
      const approach = landmarkApproach(lm.id, ox, oz)!;
      expect(circleOverlaps(approach.x, approach.z, PLAYER_RADIUS, colliders), `${lm.id} approach blocked`).toBe(false);
      expect(canStand(approach.x, approach.z, manifest), `${lm.id} approach not standable`).toBe(true);
      const end = walkToCenter(ox, oz, approach, colliders, manifest);
      expect(end.penetrated, `${lm.id} penetrated a collider`).toBe(false);
      expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, colliders), `${lm.id} ended inside`).toBe(false);
      const radius = landmarkInteractRadius(lm.id, lm.level === 'L2' ? 26 : 18);
      expect(Math.hypot(end.x - ox, end.z - oz), `${lm.id} interaction out of range`).toBeLessThanOrEqual(radius + 1e-6);
    }
  });

  it('wall penetration is blocked for every landmark solid (spot checks)', () => {
    const manifest = flatManifest();
    const t1 = landmarkColliders('lm_tengwangge', 4500, 4500);
    const before = landmarkApproach('lm_tengwangge', 4500, 4500)!;
    const end = walkToCenter(4500, 4500, before, t1, manifest);
    expect(end.penetrated).toBe(false);
    expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, t1)).toBe(false);
    expect(circleOverlaps(4500, 4500, PLAYER_RADIUS, t1)).toBe(true);

    const museum = landmarkColliders('lm_jx_museum', 4500, 4500);
    const e2 = walkToCenter(4500, 4500, { x: 4500, z: 4533.8 }, museum, manifest);
    expect(e2.penetrated).toBe(false);
    expect(e2.z).toBeGreaterThan(4500 + 19 + PLAYER_RADIUS);
  });

  it('waypoint targeting snaps landmark coordinates to the approach point', () => {
    const landmarks = content.landmarks.map((l) => ({ id: l.id, pos: l.pos }));
    for (const lm of content.landmarks) {
      const target = waypointTarget(lm.pos.x, lm.pos.z, landmarks);
      const spec = LANDMARK_COLLISIONS[lm.id];
      expect(target.x).toBeCloseTo(lm.pos.x + spec.approach[0], 6);
      expect(target.z).toBeCloseTo(lm.pos.z + spec.approach[1], 6);
    }
    expect(waypointTarget(123, 456, landmarks)).toEqual({ x: 123, z: 456 });
  });
});

describe('prop collision contract', () => {
  const content = readContent();
  const props = propColliders(content);

  it('stalls, night markets, docks, station signs and the apartment all have colliders', () => {
    const minExpected = content.early_stalls.length + content.night_markets.length + (content.fishing_spots?.length ?? 0) + (content.riddle_spots?.length ?? 0)
      + content.cruises!.reduce((n, c) => n + c.docks.length * 2, 0) + content.metro.stations.length + 1;
    expect(props.length).toBeGreaterThanOrEqual(minExpected);
    for (const stall of content.early_stalls) {
      expect(circleOverlaps(stall.pos.x, stall.pos.z + 0.5, 0.2, props), stall.id).toBe(true);
    }
    for (const market of content.night_markets) {
      expect(circleOverlaps(market.pos.x + 1.6, market.pos.z, 0.2, props), market.id).toBe(true);
    }
    for (const spot of content.fishing_spots ?? []) {
      expect(circleOverlaps(spot.pos.x, spot.pos.z, 0.2, props), spot.id).toBe(true);
      const landX = spot.pos.x - Math.sin(spot.yaw) * 4.5;
      const landZ = spot.pos.z - Math.cos(spot.yaw) * 4.5;
      const own = props.filter((c) => Math.hypot(c.x - spot.pos.x, c.z - spot.pos.z) < 12);
      expect(circleOverlaps(landX, landZ, PLAYER_RADIUS, own), `${spot.id} land approach blocked`).toBe(false);
    }
    for (const spot of content.riddle_spots ?? []) {
      expect(circleOverlaps(spot.pos.x, spot.pos.z, 0.2, props), spot.id).toBe(true);
      const landX = spot.pos.x;
      const landZ = spot.pos.z + 4.5;
      const own = props.filter((c) => Math.hypot(c.x - spot.pos.x, c.z - spot.pos.z) < 12);
      expect(circleOverlaps(landX, landZ, PLAYER_RADIUS, own), `${spot.id} approach blocked`).toBe(false);
    }
    for (const st of content.metro.stations) {
      expect(circleOverlaps(st.pos.x, st.pos.z, 0.1, props), st.id).toBe(true);
    }
  });

  it('player spawn is not inside any prop or landmark collider', () => {
    const spawn = content.apartments[0].spawn;
    const all = [...props, ...content.landmarks.flatMap((l) => landmarkColliders(l.id, l.pos.x, l.pos.z))];
    expect(circleOverlaps(spawn.x, spawn.z, PLAYER_RADIUS, all)).toBe(false);
  });

  it('cannot walk through a stall', () => {
    const manifest = flatManifest();
    const stall = content.early_stalls[0];
    const local: BoxCollider[] = [{ shape: 'box', x: 4500, z: 4500, w: 4.8, d: 3.8, h: 3.4 }];
    const end = walkToCenter(4500, 4500, { x: 4500, z: 4500 - 2.5 - 3 }, local, manifest);
    expect(end.penetrated).toBe(false);
    expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, local)).toBe(false);
    expect(stall.id).toBeTruthy();
  });
});

describe('landmark railing, hedge and forecourt colliders', () => {
  const content = readContent();

  it('blocks jumping across the Qiushui riverside railing on the east terrace', () => {
    const manifest = flatManifest();
    const cols = landmarkColliders('lm_qiushui_square', 4500, 4500);
    // from the terrace inward across the railing at local x=54.9 (feet at jump apex)
    const end = resolveGroundMove(4500 + 50, 4500 + 5, 4500 + 58, 4500 + 5, PLAYER_RADIUS, manifest, cols, 0.3, 0.9);
    expect(end.x).toBeLessThanOrEqual(4500 + 54.9 - 0.15 - PLAYER_RADIUS + 0.05);
    expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, cols, 0.9)).toBe(false);
  });

  it('every hedged parterre, pool, lantern, censer and forecourt post is solid', () => {
    const spots: [string, number, number][] = [
      ['lm_bayi_square', 62, 48], ['lm_bayi_square', -62, -48],
      ['lm_bayi_memorial', 2.6, -1.65], ['lm_bayi_memorial', 40.6, 4.7],
      ['lm_qiushui_square', 54.9, 0], ['lm_qiushui_square', 57.8, 10],
      ['lm_shengjinta', 8, 17],
      ['lm_wanshougong', 0, -11.5], ['lm_wanshougong', 4.2, -9.5], ['lm_wanshougong', 5.4, 36.5],
      ['lm_greenland_303', 24, -16], ['lm_greenland_303', 42, -16], ['lm_greenland_303', 23, 26],
      ['lm_youmin_temple', 5.4, 10], ['lm_youmin_temple', 7.4, 20],
    ];
    for (const [id, x, z] of spots) {
      const cols = landmarkColliders(id, 4500, 4500);
      expect(lm(id), `${id} missing`).toBeTruthy();
      expect(circleOverlaps(4500 + x, 4500 + z, 0.2, cols), `${id} (${x},${z}) not solid`).toBe(true);
      expect(circleOverlaps(4500 + x, 4500 + z, 0.2, cols, 0.9), `${id} (${x},${z}) jumpable`).toBe(true);
    }
    function lm(id: string): unknown { return LANDMARK_COLLISIONS[id]; }
  });

  it('hanging lanterns and archway beams occlude the camera without blocking walking', () => {
    const walk = landmarkColliders('lm_wanshougong', 4500, 4500);
    const cam = landmarkCameraColliders('lm_wanshougong', 4500, 4500);
    expect(cam.length).toBeGreaterThan(0);
    expect(walk.some((c) => c.camera_only)).toBe(false);
    // Main lane under the lantern strings stays walkable at ground level.
    expect(circleOverlaps(4500, 4500 + 3, PLAYER_RADIUS, walk, 0.13)).toBe(false);
    // A boom rising through the lantern string at z=+3 is pulled in before it parks inside a lantern.
    const boom = clampCameraBoom(4500, 3.0, 4500, 0, 0.447, 0.894, 12, cam, 0.42);
    expect(boom).toBeLessThan(4.5);
  });

  it('walking through an entrance lantern post or censer is stopped', () => {
    const manifest = flatManifest();
    const censer = landmarkColliders('lm_wanshougong', 4500, 4500);
    const end = walkToCenter(4500, 4500 - 11.5, { x: 4500, z: 4500 - 5 }, censer, manifest);
    expect(end.penetrated).toBe(false);
    expect(end.z).toBeGreaterThanOrEqual(4500 - 11.5 + 2 + PLAYER_RADIUS - 0.05);
    expect(end.z).toBeLessThanOrEqual(4500 - 11.5 + 2 + PLAYER_RADIUS + 0.05);
    const posts = landmarkColliders('lm_youmin_temple', 4500, 4500);
    const lantern = walkToCenter(4500 + 7.4, 4500 + 20, { x: 4500 + 10, z: 4500 + 20 }, posts, manifest);
    expect(lantern.penetrated).toBe(false);
    expect(lantern.x).toBeGreaterThanOrEqual(4500 + 7.4 + 0.3 + PLAYER_RADIUS - 0.05);
  });
});

describe('vehicle collision contract', () => {
  it('parked car, ebike and bike are solid boxes too tall to jump', () => {
    for (const kind of ['car', 'ebike', 'bike']) {
      const c = vehicleCollider(kind, 4500, 4500, 0.8);
      expect(c.shape, kind).toBe('box');
      expect(c.yaw, kind).toBe(0.8);
      expect(c.h, kind).toBeGreaterThan(0.9);
      expect(c.w, kind).toBeGreaterThan(c.d);
      expect(circleOverlaps(4500, 4500, PLAYER_RADIUS, [c]), kind).toBe(true);
      expect(circleOverlaps(4500, 4500, PLAYER_RADIUS, [c], 0.9), kind).toBe(true);
    }
  });

  it('cannot walk through or jump over a parked car or ebike', () => {
    const manifest = flatManifest();
    for (const kind of ['car', 'ebike']) {
      const box = vehicleCollider(kind, 4500, 4500, 0.8);
      const end = walkToCenter(4500, 4500, { x: 4500, z: 4494 }, [box], manifest);
      expect(end.penetrated, kind).toBe(false);
      expect(end.z, kind).toBeLessThan(4500);
      expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, [box]), kind).toBe(false);
      const jumped = resolveGroundMove(4500, 4494, 4500, 4506, PLAYER_RADIUS, manifest, [box], 0.3, 0.9);
      expect(circleOverlaps(jumped.x, jumped.z, PLAYER_RADIUS, [box], 0.9), kind).toBe(false);
      expect(circleOverlaps(jumped.x, jumped.z, PLAYER_RADIUS, [box]), kind).toBe(false);
      // walking straight at jump apex never tunnels inside the box
      let px = 4500;
      let pz = 4494;
      for (let i = 0; i < 60; i++) {
        const res = resolveGroundMove(px, pz, px, pz + 0.15, PLAYER_RADIUS, manifest, [box], 0.3, 0.9);
        expect(circleOverlaps(res.x, res.z, PLAYER_RADIUS, [box], 0.9), `${kind} step ${i}`).toBe(false);
        px = res.x;
        pz = res.z;
      }
    }
  });
});

describe('shipped city map collision audit', () => {
  const worldDir = path.resolve(process.cwd(), '../world-build');
  const manifestPath = path.join(worldDir, 'manifest.json');
  const hasWorld = fs.existsSync(manifestPath);

  it.skipIf(!hasWorld)('all landmark approaches remain reachable with OSM tiles, trees and props loaded', async () => {
    const content = readContent();
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const tileSize = manifest.tile_size_m;
    type TileB = BoxCollider & { id?: number };
    const tileCache = new Map<string, TileB[]>();
    const loadTile = (key: string): TileB[] => {
      if (tileCache.has(key)) return tileCache.get(key)!;
      const meta = manifest.tiles.find((t) => t.id === key);
      const list: TileB[] = [];
      if (meta) {
        const doc = JSON.parse(fs.readFileSync(path.join(worldDir, meta.file), 'utf8')) as { buildings: TileB[] };
        list.push(...doc.buildings);
      }
      tileCache.set(key, list);
      return list;
    };
    const nearTileBuildings = (x: number, z: number): TileB[] => {
      const out: TileB[] = [];
      const pc = Math.floor(x / tileSize);
      const pr = Math.floor(z / tileSize);
      for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
        for (const b of loadTile(`t_${pc + dc}_${pr + dr}`)) {
          const reach = Math.hypot(b.w, b.d) / 2 + 4;
          if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(b);
        }
      }
      return out;
    };
    const props = propColliders(content);
    const nearbyProps = (x: number, z: number): Collider[] => props.filter((c) => Math.hypot(c.x - x, c.z - z) < 90);

    // engine tree scatter + cluster around Qiushui Square
    const { scatterTrees } = await import('./scenery');
    const trees = scatterTrees(manifest);
    const nearbyTrees = (x: number, z: number): Collider[] => {
      const out: Collider[] = [];
      const pc = Math.floor(x / tileSize);
      const pr = Math.floor(z / tileSize);
      for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
        for (const tr of trees.get(`t_${pc + dc}_${pr + dr}`) ?? []) {
          if (Math.abs(tr.x - x) < 3 && Math.abs(tr.z - z) < 3) out.push({ shape: 'circle', x: tr.x, z: tr.z, r: 0.28 * tr.s, h: 3.2 * tr.s });
        }
      }
      return out;
    };
    const plaza = content.landmarks.find((l) => l.id === 'lm_qiushui_square');
    const cluster: Collider[] = [];
    if (plaza) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.35;
        const r = 54 * (0.88 + 0.12 * (((i * 37) % 10) / 10));
        const x = plaza.pos.x + Math.cos(a) * r;
        const z = plaza.pos.z + Math.sin(a) * r;
        if (!canStand(x, z, manifest)) continue;
        cluster.push({ shape: 'circle', x, z, r: 0.28 * 0.95, h: 3 });
      }
    }

    const allAround = (x: number, z: number): TileB[] => {
      const out: TileB[] = [];
      const pc = Math.floor(x / tileSize);
      const pr = Math.floor(z / tileSize);
      for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) out.push(...loadTile(`t_${pc + dc}_${pr + dr}`));
      return out;
    };
    const solids: string[] = [];
    for (const lm of content.landmarks) {
      const shapes = landmarkColliders(lm.id, lm.pos.x, lm.pos.z);
      for (const b of allAround(lm.pos.x, lm.pos.z)) {
        if (shapes.some((sh) => colliderHitsOBB(sh, b))) {
          solids.push(`${lm.id}: OSM building ${b.id} overlaps landmark solid`);
          break;
        }
      }
    }
    for (const market of content.night_markets) {
      const stall: OBB = { x: market.pos.x + 1.6, z: market.pos.z, w: 8.4, d: 4.2 };
      for (const b of allAround(market.pos.x, market.pos.z)) {
        if (obbOverlap(stall, b)) solids.push(`${market.id}: OSM building ${b.id} overlaps night market`);
      }
    }
    for (const spot of content.riddle_spots ?? []) {
      const stand: OBB = { x: spot.pos.x, z: spot.pos.z, w: 4.9, d: 3.1, yaw: spot.yaw };
      for (const b of allAround(spot.pos.x, spot.pos.z)) {
        if (obbOverlap(stand, b)) solids.push(`${spot.id}: OSM building ${b.id} overlaps riddle stand`);
      }
      const landX = spot.pos.x;
      const landZ = spot.pos.z + 5;
      expect(canStand(landX, landZ, manifest), `${spot.id} land not standable`).toBe(true);
      const blockers: Collider[] = [
        ...nearTileBuildings(landX, landZ),
        ...nearbyTrees(landX, landZ),
        ...nearbyProps(landX, landZ).filter((c) => Math.hypot(c.x - spot.pos.x, c.z - spot.pos.z) > 4),
      ];
      expect(circleOverlaps(landX, landZ, PLAYER_RADIUS, blockers), `${spot.id} land approach blocked`).toBe(false);
    }
    for (const spot of content.fishing_spots ?? []) {
      const deck: OBB = { x: spot.pos.x, z: spot.pos.z, w: 3.8, d: 3.0, yaw: spot.yaw };
      for (const b of allAround(spot.pos.x, spot.pos.z)) {
        if (obbOverlap(deck, b)) solids.push(`${spot.id}: OSM building ${b.id} overlaps fishing spot`);
      }
      const landX = spot.pos.x - Math.sin(spot.yaw) * 5;
      const landZ = spot.pos.z - Math.cos(spot.yaw) * 5;
      expect(canStand(landX, landZ, manifest), `${spot.id} land not standable`).toBe(true);
      const blockers: Collider[] = [
        ...nearTileBuildings(landX, landZ),
        ...nearbyTrees(landX, landZ),
        ...nearbyProps(landX, landZ).filter((c) => !(c.shape === 'box' && c.yaw !== undefined && Math.hypot(c.x - spot.pos.x, c.z - spot.pos.z) < 0.1)),
      ];
      expect(circleOverlaps(landX, landZ, PLAYER_RADIUS, blockers), `${spot.id} land approach blocked`).toBe(false);
    }
    expect(solids).toEqual([]);

    // the player spawn must be free of buildings, trees and props
    const spawn = content.apartments[0].spawn;
    const spawnColliders: Collider[] = [
      ...nearTileBuildings(spawn.x, spawn.z),
      ...nearbyTrees(spawn.x, spawn.z),
      ...nearbyProps(spawn.x, spawn.z),
    ];
    expect(circleOverlaps(spawn.x, spawn.z, PLAYER_RADIUS, spawnColliders), 'spawn blocked').toBe(false);
    expect(canStand(spawn.x, spawn.z, manifest)).toBe(true);

    const problems: string[] = [];
    for (const lm of content.landmarks) {
      const colliders: Collider[] = [
        ...landmarkColliders(lm.id, lm.pos.x, lm.pos.z),
        ...nearTileBuildings(lm.pos.x, lm.pos.z),
        ...nearbyProps(lm.pos.x, lm.pos.z),
        ...nearbyTrees(lm.pos.x, lm.pos.z),
        ...(lm.id === 'lm_qiushui_square' ? cluster : []),
      ];
      const ap = landmarkApproach(lm.id, lm.pos.x, lm.pos.z)!;
      if (circleOverlaps(ap.x, ap.z, PLAYER_RADIUS, colliders)) problems.push(`${lm.id}: approach overlaps a collider`);
      if (!canStand(ap.x, ap.z, manifest)) problems.push(`${lm.id}: approach not standable`);
      const end = walkToCenter(lm.pos.x, lm.pos.z, ap, colliders, manifest);
      if (end.penetrated) problems.push(`${lm.id}: penetration while walking in`);
      const radius = landmarkInteractRadius(lm.id, lm.level === 'L2' ? 26 : 18);
      const d = Math.hypot(end.x - lm.pos.x, end.z - lm.pos.z);
      if (d > radius) problems.push(`${lm.id}: stopped ${d.toFixed(1)}m from centre, radius ${radius.toFixed(1)}`);
    }
    expect(problems).toEqual([]);

    // walking straight into a real OSM tile building must stop at its wall
    const sampleTile = manifest.tiles.find((t) => t.file === 'tiles/t_5_4.json') ?? manifest.tiles[0];
    const buildings = loadTile(sampleTile.id);
    const target = buildings.find((b) => b.w >= 12 && b.d >= 12) ?? buildings[0];
    expect(target).toBeTruthy();
    let start: { x: number; z: number } | null = null;
    for (let k = 0; k < 16 && !start; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (let r = Math.max(target.w, target.d) / 2 + 4; r < 140; r += 2) {
        const sx = target.x + Math.cos(a) * r;
        const sz = target.z + Math.sin(a) * r;
        if (canStand(sx, sz, manifest) && !circleOverlaps(sx, sz, PLAYER_RADIUS, [target])) { start = { x: sx, z: sz }; break; }
      }
    }
    expect(start, 'no standable approach to sample OSM building').toBeTruthy();
    const end = walkToCenter(target.x, target.z, start!, [target], manifest);
    expect(end.penetrated).toBe(false);
    expect(circleOverlaps(end.x, end.z, PLAYER_RADIUS, [target])).toBe(false);
  });

  it.skipIf(!hasWorld)('spawn and landmark approaches are clear of kerb colliders at ground level', async () => {
    const content = readContent();
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const { buildRoadSurfaces } = await import('./streetscape');
    const curbs = buildRoadSurfaces(manifest).curbColliders;
    expect(curbs.length).toBeGreaterThan(100);
    for (const c of curbs) {
      expect(c.h).toBeCloseTo(0.12);
      expect(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.yaw)).toBe(true);
    }
    const index = buildColliderIndex(curbs, 32);
    const blockers: string[] = [];
    const spawn = content.apartments[0].spawn;
    if (circleOverlaps(spawn.x, spawn.z, PLAYER_RADIUS, index.query(spawn.x, spawn.z, 3))) blockers.push('spawn');
    expect(canStand(spawn.x, spawn.z, manifest), 'spawn not standable').toBe(true);
    for (const lm of content.landmarks) {
      const ap = landmarkApproach(lm.id, lm.pos.x, lm.pos.z)!;
      if (circleOverlaps(ap.x, ap.z, PLAYER_RADIUS, index.query(ap.x, ap.z, 3))) blockers.push(`${lm.id} approach on kerb`);
      if (!canStand(ap.x, ap.z, manifest)) blockers.push(`${lm.id} approach not standable`);
    }
    expect(blockers).toEqual([]);

    // the player can still walk from each approach toward its landmark centre at ground level with kerbs loaded
    const problems: string[] = [];
    for (const lm of content.landmarks) {
      const ap = landmarkApproach(lm.id, lm.pos.x, lm.pos.z)!;
      const localCurbs = index.query(lm.pos.x, lm.pos.z, 30);
      const colliders: Collider[] = [
        ...landmarkColliders(lm.id, lm.pos.x, lm.pos.z),
        ...localCurbs,
      ];
      if (circleOverlaps(ap.x, ap.z, PLAYER_RADIUS, colliders)) { problems.push(`${lm.id}: approach overlaps curb`); continue; }
      const end = walkToCenter(lm.pos.x, lm.pos.z, ap, colliders, manifest);
      const radius = landmarkInteractRadius(lm.id, lm.level === 'L2' ? 26 : 18);
      const d = Math.hypot(end.x - lm.pos.x, end.z - lm.pos.z);
      if (d > radius) problems.push(`${lm.id}: stopped ${d.toFixed(1)}m from centre with kerbs, radius ${radius.toFixed(1)}`);
    }
    expect(problems).toEqual([]);
  });

  it.skipIf(!fs.existsSync(manifestPath))('keeps stalls, night markets, metro stations, foods and extra POIs off surface roads', () => {
    const content = readContent();
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const onRoad: string[] = [];
    const checkBox = (label: string, cx: number, cz: number, hw: number, hd: number, margin: number) => {
      for (const sx of [-1, 0, 1]) {
        for (const sz of [-1, 0, 1]) {
          if (isNearRoad(cx + sx * hw, cz + sz * hd, manifest, margin)) {
            onRoad.push(label);
            return;
          }
        }
      }
    };
    for (const st of content.early_stalls) checkBox(st.id, st.pos.x, st.pos.z + 0.5, 2.4, 1.9, 0.3);
    for (const nm of content.night_markets) checkBox(nm.id, nm.pos.x + 1.6, nm.pos.z, 4.2, 2.1, 0.3);
    for (const ms of content.metro.stations) checkBox(ms.id, ms.pos.x, ms.pos.z, 0.45, 0.45, 0.4);
    for (const f of content.foods) checkBox(f.id, f.pos.x, f.pos.z, 0.4, 0.4, 0.4);
    for (const e of content.extra_pois) checkBox(e.id, e.pos.x, e.pos.z, 0.4, 0.4, 0.4);
    expect(onRoad).toEqual([]);
  });

  it('engine routes walking through resolveGroundMove and settles after teleport/skipFerris', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/game/engine.ts'), 'utf8');
    expect(src).toMatch(/resolveGroundMove\(\s*this\.pos\.x,\s*this\.pos\.z,/);
    const bodyOf = (sig: string): string => {
      const start = src.indexOf(sig);
      expect(start, `missing ${sig}`).toBeGreaterThan(-1);
      const brace = src.indexOf('{', start);
      let depth = 1;
      let i = brace + 1;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      return src.slice(brace, i);
    };
    expect(bodyOf('teleportTo(x: number, z: number')).toContain('this.settleCollision()');
    expect(bodyOf('skipFerris(): void')).toContain('this.settleCollision()');
  });

  it.skipIf(!hasWorld)('samples raised sidewalk and kerb heights from built road surfaces', async () => {
    const { buildRoadSurfaces, buildSurfaceHeightSampler } = await import('./streetscape');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const surfaces = buildRoadSurfaces(manifest);
    const sampler = buildSurfaceHeightSampler([surfaces.sidewalk.geometry, surfaces.curbs.geometry]);
    // Find a horizontal sidewalk triangle centroid and confirm sampler returns its elevation (~0.118m).
    const pos = surfaces.sidewalk.geometry.getAttribute('position');
    const idx = surfaces.sidewalk.geometry.getIndex()!;
    let foundSidewalk = false;
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
      const y0 = pos.getY(i0), y1 = pos.getY(i1), y2 = pos.getY(i2);
      if (y0 > 0.1 && Math.abs(y1 - y0) < 0.005 && Math.abs(y2 - y0) < 0.005) {
        const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
        const cz = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
        expect(sampler.heightAt(cx, cz)).toBeGreaterThanOrEqual(0.11);
        foundSidewalk = true;
        break;
      }
    }
    expect(foundSidewalk).toBe(true);
    expect(sampler.heightAt(-999, -999)).toBe(0);
  });

  it('treeCameraCollider wraps the crown as a vertical band above the trunk', () => {
    const crown = treeCameraCollider({ x: 10, z: 20, s: 1 });
    expect(crown.r).toBeGreaterThan(1);
    expect(crown.base).toBeGreaterThan(1.5);
    expect(crown.h).toBeGreaterThan((crown.base ?? 0) + 3);
  });

  it('cameraOccluders reaches walls and tree crowns outside walking reach', async () => {
    const { cameraOccluders } = await import('./engineParts/movement');
    const wall = { shape: 'box' as const, x: 8, z: 0, w: 2, d: 20, h: 12 };
    const tree = { x: -6, z: 0, s: 1, r: 0 };
    const tile = { buildings: [], colliderIndex: buildColliderIndex([wall], 32) };
    const eng = {
      staticColliderIndex: buildColliderIndex([wall], 32),
      staticColliders: [wall],
      manifest: { tile_size_m: 800 },
      tileKey: (c: number, r: number) => `t_${c}_${r}`,
      tiles: new Map([['t_0_0', tile]]),
      treeMap: new Map([['t_0_0', [tree]]]),
      infillGrid: new Map(),
      landuseTreeSpots: [],
      landuseTreeIndex: null,
    } as unknown as Parameters<typeof cameraOccluders>[0];
    const cols = cameraOccluders(eng, 0, 0, 11.5);
    // The wall 8 m away is the boom's business; the old 2.5 m walking sweep never returned it.
    expect(cols.some((c) => c.shape === 'box' && c.x === 8)).toBe(true);
    // Tree crown occluder for the street tree 6 m away, with a vertical band.
    expect(cols.some((c) => c.shape === 'circle' && c.x === -6 && c.r > 1 && (c.base ?? 0) > 1.5)).toBe(true);
  });
});
