import * as THREE from 'three';
import type { ContentPack, Manifest } from './contentTypes';
import type { LanduseDoc } from './landuse';
import { landmarkApproach, landmarkColliders } from './collision';
import { LAWNS, PARK_ZONES } from './greenery';
import { WALKER_LOOPS } from './cityLife';
import { type BoxCollider, distToSegment, inWater, isNearRoad, spanX, spanZ } from './worldMath';

export interface InfillBuilding extends BoxCollider {
  shape: 'box';
  kind: 'residential' | 'commercial' | 'campus' | 'industrial';
  wallColor: number;
  roofColor: number;
}

type InfillContent = Pick<
  ContentPack,
  'landmarks' | 'early_stalls' | 'night_markets' | 'cruises' | 'metro' | 'foods' | 'streets' | 'extra_pois' | 'apartments'
>;

function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

function pointInFlatPoly(x: number, z: number, flat: number[]): boolean {
  let inside = false;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2], zi = flat[i * 2 + 1];
    const xj = flat[j * 2], zj = flat[j * 2 + 1];
    if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function flatArea(flat: number[]): number {
  let s = 0;
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += flat[i * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[i * 2 + 1];
  }
  return Math.abs(s) * 0.5;
}

/** Dominant edge angle so courtyard infill aligns neatly with the surrounding street block. */
function dominantEdgeYaw(flat: number[]): number {
  const n = flat.length / 2;
  let bestLen = 0;
  let yaw = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = flat[j * 2] - flat[i * 2];
    const dz = flat[j * 2 + 1] - flat[i * 2 + 1];
    const len = Math.hypot(dx, dz);
    if (len > bestLen) {
      bestLen = len;
      yaw = Math.atan2(dz, dx);
    }
  }
  return yaw;
}

const STYLE_CONFIG: Record<
  InfillBuilding['kind'],
  { wMin: number; wMax: number; dMin: number; dMax: number; hMin: number; hMax: number; walls: number[]; roofs: number[] }
> = {
  residential: {
    wMin: 16, wMax: 26, dMin: 9, dMax: 11.5, hMin: 9.5, hMax: 18,
    walls: [0xf3e6cf, 0xead7b8, 0xe8d2bd, 0xdfc7a6, 0xf4ecdc, 0xe3d3bf],
    roofs: [0x8a6f5c, 0x7d6a5a, 0x8c8172, 0x6f6a62],
  },
  commercial: {
    wMin: 15, wMax: 22, dMin: 10, dMax: 13, hMin: 6.5, hMax: 12,
    walls: [0xf1e8d6, 0xe8d8bd, 0xead9c2, 0xdfcfb3, 0xf5eee0],
    roofs: [0x7e6a5a, 0x8c8172, 0x746c62, 0x8a6f5c],
  },
  campus: {
    wMin: 22, wMax: 32, dMin: 9.5, dMax: 12, hMin: 9, hMax: 15,
    walls: [0xe8dcc8, 0xdfd0be, 0xd8d2c6, 0xeadfd2],
    roofs: [0x6d6864, 0x7f5e52, 0x5f6870],
  },
  industrial: {
    wMin: 24, wMax: 36, dMin: 13, dMax: 18, hMin: 6, hMax: 10,
    walls: [0xd6dbdf, 0xcad1d6, 0xd8dad6],
    roofs: [0x6a7885, 0x757d84, 0x5e6973],
  },
};

interface OrientedBox { x: number; z: number; hw: number; hd: number; cos: number; sin: number; r: number }

/**
 * World-space sample points covering a rotated box footprint (Three.js
 * rotateY yaw convention): the 4 corners, points every <= 2 m around the
 * perimeter and a 3x3 interior grid.
 */
export function infillFootprintSamples(x: number, z: number, w: number, d: number, yaw: number): [number, number][] {
  const hw = w / 2;
  const hd = d / 2;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const out: [number, number][] = [];
  const push = (lx: number, lz: number) => {
    out.push([x + lx * c + lz * s, z - lx * s + lz * c]);
  };
  const edges: [number, number, number, number][] = [
    [-hw, -hd, hw, -hd], [hw, -hd, hw, hd], [hw, hd, -hw, hd], [-hw, hd, -hw, -hd],
  ];
  for (const [x1, z1, x2, z2] of edges) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.ceil(len / 2.0));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      push(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t);
    }
  }
  for (const fu of [-0.5, 0, 0.5]) {
    for (const fv of [-0.5, 0, 0.5]) push(fu * hw, fv * hd);
  }
  return out;
}

/** True when any sampled point of the rotated footprint lies inside a rendered road corridor + margin. */
export function infillFootprintNearRoad(
  manifest: Manifest,
  x: number,
  z: number,
  w: number,
  d: number,
  yaw: number,
  margin = 0.6,
): boolean {
  const pts = infillFootprintSamples(x, z, w, d, yaw);
  for (let i = 0; i < pts.length; i++) {
    if (isNearRoad(pts[i][0], pts[i][1], manifest, margin)) return true;
  }
  return false;
}

function orientedBoxesOverlap(a: OrientedBox, b: OrientedBox, pad = 0): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const maxR = a.r + b.r + pad;
  if (dx * dx + dz * dz > maxR * maxR) return false;
  // SAT on the 4 axes of a and b.
  const axes: [number, number][] = [
    [a.cos, a.sin], [-a.sin, a.cos],
    [b.cos, b.sin], [-b.sin, b.cos],
  ];
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = a.hw * Math.abs(a.cos * ax + a.sin * az) + a.hd * Math.abs(-a.sin * ax + a.cos * az);
    const rb = b.hw * Math.abs(b.cos * ax + b.sin * az) + b.hd * Math.abs(-b.sin * ax + b.cos * az);
    if (dist >= ra + rb + pad) return false;
  }
  return true;
}

/**
 * Deterministically fill sparse residential, commercial, campus and industrial
 * OSM landuse polygons with low-rise perimeter/courtyard context buildings.
 * Real OSM buildings always take priority; infill clears roads, water, paths,
 * parks, pitches, parking lots, landmarks, POIs, lawns and walker loops.
 */
export function generateInfillBuildings(
  manifest: Manifest,
  doc: LanduseDoc,
  content?: InfillContent,
  maxBuildings = 3600,
): InfillBuilding[] {
  const sx = spanX(manifest);
  const sz = spanZ(manifest);
  const bCell = 48;
  const bGrid = new Map<string, OrientedBox[]>();
  const addBox = (box: OrientedBox) => {
    for (let cx = Math.floor((box.x - box.r) / bCell); cx <= Math.floor((box.x + box.r) / bCell); cx++) {
      for (let cz = Math.floor((box.z - box.r) / bCell); cz <= Math.floor((box.z + box.r) / bCell); cz++) {
        const k = `${cx},${cz}`;
        let list = bGrid.get(k);
        if (!list) { list = []; bGrid.set(k, list); }
        list.push(box);
      }
    }
  };
  const hitsAnyBox = (box: OrientedBox, pad: number): boolean => {
    const r = box.r + pad;
    for (let cx = Math.floor((box.x - r) / bCell); cx <= Math.floor((box.x + r) / bCell); cx++) {
      for (let cz = Math.floor((box.z - r) / bCell); cz <= Math.floor((box.z + r) / bCell); cz++) {
        const list = bGrid.get(`${cx},${cz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (orientedBoxesOverlap(box, list[i], pad)) return true;
        }
      }
    }
    return false;
  };

  // Seed existing real OSM building pads (stored with Three.js rotateY yaw convention).
  const pads = doc.pads;
  if (pads && pads.length >= 5) {
    for (let i = 0; i < pads.length; i += 5) {
      const yaw = pads[i + 4] / 100;
      const hw = pads[i + 2] / 2;
      const hd = pads[i + 3] / 2;
      // Three.js rotateY(yaw) maps local +X to (cos, -sin), matching worldMath.boxCell.
      addBox({ x: pads[i], z: pads[i + 1], hw, hd, cos: Math.cos(yaw), sin: -Math.sin(yaw), r: Math.hypot(hw, hd) });
    }
  }

  // Keep infill clear of landmarks, POIs, approaches, lawns, walker loops and spawn.
  const avoidCircles: { x: number; z: number; r: number }[] = [];
  for (const lawn of LAWNS) avoidCircles.push({ x: lawn.x, z: lawn.z, r: Math.max(lawn.rx, lawn.rz) + 5 });
  for (const zone of PARK_ZONES) avoidCircles.push({ x: zone.x, z: zone.z, r: Math.max(zone.rx, zone.rz) + 4 });
  for (const loop of WALKER_LOOPS) avoidCircles.push({ x: loop.cx, z: loop.cz, r: loop.r + 6 });
  if (content) {
    for (const lm of content.landmarks ?? []) {
      avoidCircles.push({ x: lm.pos.x, z: lm.pos.z, r: Math.max(18, (lm.radius_m || 24) * 0.95) });
      const ap = landmarkApproach(lm.id, lm.pos.x, lm.pos.z);
      if (ap) avoidCircles.push({ x: ap.x, z: ap.z, r: 10 });
      for (const sh of landmarkColliders(lm.id, lm.pos.x, lm.pos.z)) {
        if (sh.camera_only) continue;
        if (sh.shape === 'circle') {
          avoidCircles.push({ x: sh.x, z: sh.z, r: sh.r + 4 });
        } else {
          const yaw = sh.yaw ?? 0;
          const hw = sh.w / 2;
          const hd = sh.d / 2;
          addBox({ x: sh.x, z: sh.z, hw, hd, cos: Math.cos(yaw), sin: -Math.sin(yaw), r: Math.hypot(hw, hd) });
        }
      }
    }
    for (const st of content.early_stalls ?? []) avoidCircles.push({ x: st.pos.x, z: st.pos.z, r: 12 });
    for (const nm of content.night_markets ?? []) avoidCircles.push({ x: nm.pos.x + 1.6, z: nm.pos.z, r: 16 });
    for (const cr of content.cruises ?? []) for (const dk of cr.docks) avoidCircles.push({ x: dk.pos.x, z: dk.pos.z, r: 14 });
    for (const ms of content.metro?.stations ?? []) avoidCircles.push({ x: ms.pos.x, z: ms.pos.z, r: 12 });
    for (const f of content.foods ?? []) avoidCircles.push({ x: f.pos.x, z: f.pos.z, r: 10 });
    for (const s of content.streets ?? []) avoidCircles.push({ x: s.pos.x, z: s.pos.z, r: 12 });
    for (const e of content.extra_pois ?? []) avoidCircles.push({ x: e.pos.x, z: e.pos.z, r: 10 });
    const apt = content.apartments?.[0];
    if (apt) avoidCircles.push({ x: apt.spawn.x, z: apt.spawn.z, r: 30 });
  }
  const nearAvoidCircle = (x: number, z: number, r: number): boolean => {
    for (let i = 0; i < avoidCircles.length; i++) {
      const a = avoidCircles[i];
      const dx = x - a.x;
      const dz = z - a.z;
      const lim = a.r + r;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  };

  // Spatial index of excluded polygons (parks, woods, pitches, parking lots, beaches).
  const exclAreas: { flat: number[]; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  for (const [kindCode, flat] of doc.areas) {
    const kind = doc.kinds[kindCode];
    if (kind !== 'park' && kind !== 'wood' && kind !== 'pitch' && kind !== 'parking' && kind !== 'beach') continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < minX) minX = flat[i];
      if (flat[i] > maxX) maxX = flat[i];
      if (flat[i + 1] < minZ) minZ = flat[i + 1];
      if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
    }
    exclAreas.push({ flat, minX, maxX, minZ, maxZ });
  }
  const inExcludedArea = (x: number, z: number): boolean => {
    for (let i = 0; i < exclAreas.length; i++) {
      const a = exclAreas[i];
      if (x < a.minX || x > a.maxX || z < a.minZ || z > a.maxZ) continue;
      if (pointInFlatPoly(x, z, a.flat)) return true;
    }
    return false;
  };

  // Coarse grid for internal service/footway paths so infill does not block mapped alleys.
  type PSeg = { x1: number; z1: number; x2: number; z2: number; half: number };
  const pCell = 36;
  const pGrid = new Map<string, PSeg[]>();
  for (const [clsCode, flat] of doc.paths) {
    const cls = doc.path_classes[clsCode];
    const half = cls === 'service' || cls === 'living_street' || cls === 'pedestrian' ? 2.4 : 1.4;
    for (let i = 0; i < flat.length - 2; i += 2) {
      const x1 = flat[i], z1 = flat[i + 1], x2 = flat[i + 2], z2 = flat[i + 3];
      if (Math.hypot(x2 - x1, z2 - z1) < 1) continue;
      const seg: PSeg = { x1, z1, x2, z2, half };
      for (let cx = Math.floor((Math.min(x1, x2) - half) / pCell); cx <= Math.floor((Math.max(x1, x2) + half) / pCell); cx++) {
        for (let cz = Math.floor((Math.min(z1, z2) - half) / pCell); cz <= Math.floor((Math.max(z1, z2) + half) / pCell); cz++) {
          const k = `${cx},${cz}`;
          let list = pGrid.get(k);
          if (!list) { list = []; pGrid.set(k, list); }
          list.push(seg);
        }
      }
    }
  }
  const hitsPath = (x: number, z: number, pad: number): boolean => {
    const list = pGrid.get(`${Math.floor(x / pCell)},${Math.floor(z / pCell)}`);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (distToSegment(x, z, s.x1, s.z1, s.x2, s.z2) < s.half + pad) return true;
    }
    return false;
  };

  // Identify sparse buildable blocks (<16% existing OSM building coverage) ordered largest first.
  const candidates: { kind: InfillBuilding['kind']; flat: number[]; area: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  for (const [kindCode, flat] of doc.areas) {
    const kind = doc.kinds[kindCode] as InfillBuilding['kind'];
    if (!(kind in STYLE_CONFIG)) continue;
    const area = flatArea(flat);
    if (area < 1800) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < minX) minX = flat[i];
      if (flat[i] > maxX) maxX = flat[i];
      if (flat[i + 1] < minZ) minZ = flat[i + 1];
      if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
    }
    // Estimate real OSM building area inside this polygon.
    let realArea = 0;
    const checked = new Set<OrientedBox>();
    for (let cx = Math.floor(minX / bCell); cx <= Math.floor(maxX / bCell); cx++) {
      for (let cz = Math.floor(minZ / bCell); cz <= Math.floor(maxZ / bCell); cz++) {
        const list = bGrid.get(`${cx},${cz}`);
        if (!list) continue;
        for (const b of list) {
          if (checked.has(b)) continue;
          checked.add(b);
          if (b.x >= minX && b.x <= maxX && b.z >= minZ && b.z <= maxZ && pointInFlatPoly(b.x, b.z, flat)) {
            realArea += b.hw * b.hd * 4;
          }
        }
      }
    }
    if (realArea / area < 0.16) {
      candidates.push({ kind, flat, area, minX, maxX, minZ, maxZ });
    }
  }
  candidates.sort((a, b) => b.area - a.area);

  const out: InfillBuilding[] = [];
  let seq = 0;
  for (const blk of candidates) {
    if (out.length >= maxBuildings) break;
    const cfg = STYLE_CONFIG[blk.kind];
    const yaw = dominantEdgeYaw(blk.flat);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    // Work in the block's rotated local frame so rows align cleanly to its longest edge.
    const cx0 = (blk.minX + blk.maxX) / 2;
    const cz0 = (blk.minZ + blk.maxZ) / 2;
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (let i = 0; i < blk.flat.length; i += 2) {
      const dx = blk.flat[i] - cx0;
      const dz = blk.flat[i + 1] - cz0;
      const u = dx * cos + dz * sin;
      const v = -dx * sin + dz * cos;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    const stepU = (cfg.wMin + cfg.wMax) / 2 + 8.5;
    const stepV = (cfg.dMin + cfg.dMax) / 2 + 12.5;
    const blockCap = Math.min(32, Math.max(2, Math.floor(blk.area / 1300)));
    let added = 0;
    for (let v = vMin + cfg.dMax * 0.7; v <= vMax - cfg.dMax * 0.7 && added < blockCap; v += stepV) {
      for (let u = uMin + cfg.wMax * 0.6; u <= uMax - cfg.wMax * 0.6 && added < blockCap; u += stepU) {
        if (out.length >= maxBuildings) break;
        seq++;
        // Small organic skip (12%) keeps courtyards and pocket greens breathing naturally.
        if (h01(seq * 23 + 3) < 0.12) continue;
        const w = Math.round((cfg.wMin + h01(seq * 7 + 1) * (cfg.wMax - cfg.wMin)) * 10) / 10;
        const d = Math.round((cfg.dMin + h01(seq * 11 + 5) * (cfg.dMax - cfg.dMin)) * 10) / 10;
        const h = Math.round((cfg.hMin + h01(seq * 13 + 7) * (cfg.hMax - cfg.hMin)) * 10) / 10;
        const du = (h01(seq * 17 + 2) - 0.5) * 2.2;
        const dv = (h01(seq * 19 + 4) - 0.5) * 2.0;
        const px = cx0 + (u + du) * cos - (v + dv) * sin;
        const pz = cz0 + (u + du) * sin + (v + dv) * cos;
        const hw = w / 2;
        const hd = d / 2;
        const rad = Math.hypot(hw, hd);
        if (px < 18 || pz < 18 || px > sx - 18 || pz > sz - 18) continue;
        if (nearAvoidCircle(px, pz, rad)) continue;

        // Dense footprint road check: perimeter every <=2 m + 3x3 interior grid.
        const rx = Math.round(px * 10) / 10;
        const rz = Math.round(pz * 10) / 10;
        // Store as Three.js rotateY angle so rendering & worldMath.boxCell match exactly.
        const ry = Math.round(-yaw * 1000) / 1000;
        if (infillFootprintNearRoad(manifest, rx, rz, w, d, ry, 0.6)) continue;

        // Check center, 4 corners and 4 edge midpoints against polygon, water, paths & parks.
        let ok = true;
        for (const su of [-1, 0, 1]) {
          for (const sv of [-1, 0, 1]) {
            const qx = px + su * hw * cos - sv * hd * sin;
            const qz = pz + su * hw * sin + sv * hd * cos;
            if (!pointInFlatPoly(qx, qz, blk.flat) || inWater(qx, qz, manifest) || inExcludedArea(qx, qz) || hitsPath(qx, qz, 1.4)) {
              ok = false;
              break;
            }
          }
          if (!ok) break;
        }
        if (!ok) continue;

        const ob: OrientedBox = { x: px, z: pz, hw, hd, cos, sin, r: rad };
        if (hitsAnyBox(ob, 3.6)) continue;
        addBox(ob);
        added++;
        out.push({
          shape: 'box',
          kind: blk.kind,
          x: rx,
          z: rz,
          w,
          d,
          h,
          yaw: ry,
          wallColor: cfg.walls[Math.floor(h01(seq * 29 + 1) * cfg.walls.length) % cfg.walls.length],
          roofColor: cfg.roofs[Math.floor(h01(seq * 31 + 2) * cfg.roofs.length) % cfg.roofs.length],
        });
      }
    }
  }

  // Landmark urban context: OSM landuse around several landmarks is tagged `none`/`park`
  // (or is simply unmapped), so the block infill above leaves the landmarks sitting as
  // isolated islands. Fill a 240 m collar around every landmark with street-aligned
  // town fabric, while still deferring to real pads, roads, water, parks, paths, lawns,
  // walker loops, POIs and landmark colliders.
  if (content && content.landmarks?.length) {
    // Coarse grid of surface road segments: used to orient context rows to the nearest street.
    const rCell = 64;
    const rGrid = new Map<string, { x1: number; z1: number; x2: number; z2: number; ang: number }[]>();
    for (const road of manifest.roads) {
      if (road.crossing_id || road.class === 'tunnel') continue;
      const pts = road.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[i + 1];
        if (Math.hypot(x2 - x1, z2 - z1) < 4) continue;
        // Road tangent as a Three.js rotateY yaw so building edges run parallel to the street.
        const ang = Math.atan2(-(z2 - z1), x2 - x1);
        const seg = { x1, z1, x2, z2, ang };
        for (let cx = Math.floor((Math.min(x1, x2) - 60) / rCell); cx <= Math.floor((Math.max(x1, x2) + 60) / rCell); cx++) {
          for (let cz = Math.floor((Math.min(z1, z2) - 60) / rCell); cz <= Math.floor((Math.max(z1, z2) + 60) / rCell); cz++) {
            const k = `${cx},${cz}`;
            let list = rGrid.get(k);
            if (!list) { list = []; rGrid.set(k, list); }
            list.push(seg);
          }
        }
      }
    }
    const nearestRoadYaw = (x: number, z: number, fallback: number): number => {
      const list = rGrid.get(`${Math.floor(x / rCell)},${Math.floor(z / rCell)}`);
      if (!list) return fallback;
      let best = 52 * 52;
      let yaw = fallback;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const d2 = distToSegmentSq(x, z, s.x1, s.z1, s.x2, s.z2);
        if (d2 < best) { best = d2; yaw = s.ang; }
      }
      return yaw;
    };

    const landmarks = content.landmarks;
    for (let li = 0; li < landmarks.length; li++) {
      if (out.length >= maxBuildings) break;
      const lm = landmarks[li];
      const baseR = Math.max(18, (lm.radius_m || 24) * 0.95);
      // Individual landmark colliders are already registered in avoidCircles/bGrid above, so
      // the ring starts just outside the landmark clearance circle and weaves around them.
      const inner = baseR;
      const outer = baseR + 240;
      let ringSeq = li * 1009 + 17;
      for (let rr = inner + 11; rr <= outer; rr += 26) {
        const count = Math.max(8, Math.floor((2 * Math.PI * rr) / 22));
        const phase = h01(li * 53 + Math.round(rr)) * (Math.PI * 2) / count;
        for (let k = 0; k < count; k++) {
          if (out.length >= maxBuildings) break;
          const ang = phase + (k / count) * Math.PI * 2;
          ringSeq++;
          // Radial & tangential jitter keeps the collar reading as organic street blocks.
          const jr = rr + (h01(ringSeq * 7 + 3) - 0.5) * 9;
          const ja = ang + ((h01(ringSeq * 11 + 5) - 0.5) * 4.2) / Math.max(20, jr);
          const px = lm.pos.x + Math.sin(ja) * jr;
          const pz = lm.pos.z + Math.cos(ja) * jr;
          // Commercial frontage close to the landmark, residential town houses behind it.
          const nearCore = jr < inner + 95;
          const kind: InfillBuilding['kind'] = nearCore
            ? (h01(ringSeq * 13 + 1) < 0.72 ? 'commercial' : 'residential')
            : (h01(ringSeq * 13 + 1) < 0.78 ? 'residential' : 'commercial');
          const cfg = STYLE_CONFIG[kind];
          const w = Math.round((cfg.wMin + h01(ringSeq * 17 + 2) * (cfg.wMax - cfg.wMin)) * 10) / 10;
          const d = Math.round((cfg.dMin + h01(ringSeq * 19 + 4) * (cfg.dMax - cfg.dMin)) * 10) / 10;
          const h = Math.round((cfg.hMin + h01(ringSeq * 23 + 6) * (cfg.hMax - cfg.hMin)) * 10) / 10;
          const yaw = nearestRoadYaw(px, pz, ja + Math.PI / 2);
          const cos = Math.cos(yaw);
          const sin = Math.sin(yaw);
          const hw = w / 2;
          const hd = d / 2;
          const rad = Math.hypot(hw, hd);
          if (px < 20 || pz < 20 || px > sx - 20 || pz > sz - 20) continue;
          if (nearAvoidCircle(px, pz, rad)) continue;
          // Keep the full footprint outside the landmark collar core and inside the outer limit.
          let distOk = true;
          for (const su of [-1, 0, 1]) {
            for (const sv of [-1, 0, 1]) {
              const qx = px + su * hw * cos - sv * hd * sin;
              const qz = pz + su * hw * sin + sv * hd * cos;
              const dl = Math.hypot(qx - lm.pos.x, qz - lm.pos.z);
              if (dl < inner + 1.5 || dl > outer + 26) { distOk = false; break; }
            }
            if (!distOk) break;
          }
          if (!distOk) continue;
          const rx = Math.round(px * 10) / 10;
          const rz = Math.round(pz * 10) / 10;
          const ry = Math.round(-yaw * 1000) / 1000;
          if (infillFootprintNearRoad(manifest, rx, rz, w, d, ry, 0.6)) continue;
          let ok = true;
          for (const su of [-1, 0, 1]) {
            for (const sv of [-1, 0, 1]) {
              const qx = px + su * hw * cos - sv * hd * sin;
              const qz = pz + su * hw * sin + sv * hd * cos;
              if (inWater(qx, qz, manifest) || inExcludedArea(qx, qz) || hitsPath(qx, qz, 0.2)) {
                ok = false;
                break;
              }
            }
            if (!ok) break;
          }
          if (!ok) continue;
          const ob: OrientedBox = { x: px, z: pz, hw, hd, cos, sin, r: rad };
          if (hitsAnyBox(ob, 3.6)) continue;
          addBox(ob);
          out.push({
            shape: 'box',
            kind,
            x: rx,
            z: rz,
            w,
            d,
            h,
            yaw: ry,
            wallColor: cfg.walls[Math.floor(h01(ringSeq * 29 + 1) * cfg.walls.length) % cfg.walls.length],
            roofColor: cfg.roofs[Math.floor(h01(ringSeq * 31 + 2) * cfg.roofs.length) % cfg.roofs.length],
          });
        }
      }
    }
  }
  return out;
}

function distToSegmentSq(x: number, z: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - x1) * dx + (z - z1) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + t * dx;
  const qz = z1 + t * dz;
  return (x - qx) * (x - qx) + (z - qz) * (z - qz);
}

/** Painted timber-and-signboard shopfront strip wrapped around the ground floor of commercial infill. */
function createShopfrontTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // dark timber frame
  ctx.fillStyle = '#3a2c24';
  ctx.fillRect(0, 0, w, h);
  const bays = 4;
  const bw = w / bays;
  const signH = 38;
  const signs = ['#1f4a4a', '#7a2b26', '#23313f', '#8a5a22', '#2e4a2f'];
  const shutters = ['#3f5f63', '#6d2b26', '#4a3728', '#2f4a44'];
  for (let i = 0; i < bays; i++) {
    const x0 = i * bw;
    // signboard band
    ctx.fillStyle = signs[(i * 2 + 1) % signs.length];
    ctx.fillRect(x0 + 5, 5, bw - 10, signH - 8);
    ctx.strokeStyle = '#c9a148';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 8, 8, bw - 16, signH - 14);
    ctx.fillStyle = '#e9c765';
    for (let g = 0; g < 2; g++) {
      ctx.fillRect(x0 + bw * 0.30 + g * 22, 14, 14, 14);
    }
    // lintel shadow under signboard
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x0, signH, bw, 4);
    // shop opening with warm glass behind timber mullions
    const ox = x0 + 12;
    const ow = bw - 24;
    const oy = signH + 8;
    const oh = h - oy - 12;
    const glass = ctx.createLinearGradient(0, oy, 0, oy + oh);
    glass.addColorStop(0, '#f6d79c');
    glass.addColorStop(0.55, '#e8b874');
    glass.addColorStop(1, '#b98a55');
    ctx.fillStyle = glass;
    ctx.fillRect(ox, oy, ow, oh);
    // interior shelf silhouettes for depth
    ctx.fillStyle = 'rgba(74,50,30,0.42)';
    ctx.fillRect(ox + 4, oy + oh * 0.52, ow - 8, 4);
    ctx.fillRect(ox + 10, oy + oh * 0.30, 10, oh * 0.22);
    ctx.fillRect(ox + ow - 26, oy + oh * 0.36, 12, oh * 0.16);
    // timber mullions
    ctx.fillStyle = '#3a2c24';
    for (const fx of [0.33, 0.66]) ctx.fillRect(ox + ow * fx - 2, oy, 4, oh);
    ctx.fillRect(ox, oy + oh * 0.42, ow, 3);
    // side shutters
    const sw = ow * 0.2;
    ctx.fillStyle = shutters[i % shutters.length];
    ctx.fillRect(ox, oy, sw, oh);
    ctx.fillRect(ox + ow - sw, oy, sw, oh);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let s = 0; s < 4; s++) {
      ctx.fillRect(ox + 3, oy + 8 + s * 12, sw - 6, 2);
      ctx.fillRect(ox + ow - sw + 3, oy + 8 + s * 12, sw - 6, 2);
    }
  }
  // stone plinth
  ctx.fillStyle = '#b9ad98';
  ctx.fillRect(0, h - 8, w, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Build the instanced infill visuals: windowed walls + stepped parapet roof caps, plus a
 * street-level shopfront strip on commercial blocks and small rooftop stair/AC bulkheads.
 * 2–4 draw calls total for the whole city infill.
 */
export function buildInfillMeshes(
  buildings: InfillBuilding[],
  facadeGeo: THREE.BufferGeometry,
  facadeMat: THREE.MeshLambertMaterial,
): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'procedural_infill';
  const count = buildings.length;
  if (count === 0) return { group, dispose: () => {} };

  const wallMesh = new THREE.InstancedMesh(facadeGeo, facadeMat, count);
  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, count);

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const scl = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const col = new THREE.Color();

  // Collect shopfront strips (commercial) and rooftop units in the same pass.
  const shops: { x: number; z: number; yaw: number; w: number; d: number; shade: number }[] = [];
  const units: { x: number; y: number; z: number; yaw: number; w: number; h: number; d: number; roof: number; shade: number }[] = [];

  for (let i = 0; i < count; i++) {
    const b = buildings[i];
    const yaw = b.yaw ?? 0;
    quat.setFromEuler(eul.set(0, yaw, 0));
    pos.set(b.x, b.h / 2, b.z);
    scl.set(b.w, b.h, b.d);
    mat.compose(pos, quat, scl);
    wallMesh.setMatrixAt(i, mat);
    wallMesh.setColorAt(i, col.setHex(b.wallColor));

    // Thin stepped parapet roof cap so overhead views read with distinct rooflines.
    pos.set(b.x, b.h + 0.25, b.z);
    scl.set(b.w + 0.45, 0.5, b.d + 0.45);
    mat.compose(pos, quat, scl);
    roofMesh.setMatrixAt(i, mat);
    roofMesh.setColorAt(i, col.setHex(b.roofColor));

    const seed = Math.round(b.x * 13 + b.z * 7 + b.w * 3);
    if (b.kind === 'commercial') {
      shops.push({ x: b.x, z: b.z, yaw, w: b.w, d: b.d, shade: 0.9 + h01(seed * 3 + 1) * 0.12 });
    }
    // Rooftop stair bulkhead / water-tank box on larger blocks.
    if (b.w >= 13 && b.d >= 8) {
      const n = h01(seed * 17 + 5) > 0.5 ? 2 : 1;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      for (let u = 0; u < n; u++) {
        const lx = (h01(seed * 23 + u * 7) - 0.5) * b.w * 0.5;
        const lz = (h01(seed * 29 + u * 11) - 0.5) * b.d * 0.42;
        const uw = 1.9 + h01(seed * 31 + u * 13) * 1.5;
        const ud = 1.5 + h01(seed * 37 + u * 17) * 1.0;
        const uh = 1.3 + h01(seed * 41 + u * 19) * 1.3;
        units.push({
          x: b.x + lx * cy + lz * sy,
          y: b.h + 0.5 + uh / 2,
          z: b.z - lx * sy + lz * cy,
          yaw,
          w: uw, h: uh, d: ud,
          roof: b.roofColor,
          shade: 0.8 + h01(seed * 43 + u * 23) * 0.14,
        });
      }
    }
  }
  wallMesh.instanceMatrix.needsUpdate = true;
  if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
  wallMesh.computeBoundingSphere();
  wallMesh.receiveShadow = true;

  roofMesh.instanceMatrix.needsUpdate = true;
  if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true;
  roofMesh.computeBoundingSphere();
  roofMesh.receiveShadow = true;

  group.add(wallMesh, roofMesh);

  let shopMesh: THREE.InstancedMesh | null = null;
  let shopGeo: THREE.BufferGeometry | null = null;
  let shopMat: THREE.MeshLambertMaterial | null = null;
  let shopTex: THREE.CanvasTexture | null = null;
  if (shops.length > 0) {
    shopGeo = new THREE.BoxGeometry(1, 1, 1);
    shopTex = createShopfrontTexture();
    shopMat = new THREE.MeshLambertMaterial(shopTex
      ? { color: 0xffffff, map: shopTex, emissive: 0xffffff, emissiveMap: shopTex, emissiveIntensity: 0.10 }
      : { color: 0x5b4636 });
    shopMesh = new THREE.InstancedMesh(shopGeo, shopMat, shops.length);
    for (let i = 0; i < shops.length; i++) {
      const sp = shops[i];
      quat.setFromEuler(eul.set(0, sp.yaw, 0));
      pos.set(sp.x, 1.62, sp.z);
      scl.set(sp.w + 0.08, 3.24, sp.d + 0.08);
      mat.compose(pos, quat, scl);
      shopMesh.setMatrixAt(i, mat);
      shopMesh.setColorAt(i, col.setScalar(sp.shade));
    }
    shopMesh.instanceMatrix.needsUpdate = true;
    if (shopMesh.instanceColor) shopMesh.instanceColor.needsUpdate = true;
    shopMesh.computeBoundingSphere();
    shopMesh.receiveShadow = true;
    group.add(shopMesh);
  }

  let unitMesh: THREE.InstancedMesh | null = null;
  if (units.length > 0) {
    unitMesh = new THREE.InstancedMesh(roofGeo, roofMat, units.length);
    for (let i = 0; i < units.length; i++) {
      const un = units[i];
      quat.setFromEuler(eul.set(0, un.yaw, 0));
      pos.set(un.x, un.y, un.z);
      scl.set(un.w, un.h, un.d);
      mat.compose(pos, quat, scl);
      unitMesh.setMatrixAt(i, mat);
      unitMesh.setColorAt(i, col.setHex(un.roof).multiplyScalar(un.shade));
    }
    unitMesh.instanceMatrix.needsUpdate = true;
    if (unitMesh.instanceColor) unitMesh.instanceColor.needsUpdate = true;
    unitMesh.computeBoundingSphere();
    unitMesh.receiveShadow = true;
    group.add(unitMesh);
  }

  return {
    group,
    dispose: () => {
      wallMesh.dispose();
      roofMesh.dispose();
      roofGeo.dispose();
      roofMat.dispose();
      shopMesh?.dispose();
      shopGeo?.dispose();
      shopMat?.dispose();
      shopTex?.dispose();
      unitMesh?.dispose();
    },
  };
}
