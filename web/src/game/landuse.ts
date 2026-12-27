import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { pickTreeVariant, type TreeSpot } from './scenery';
import { inWater, isNearRoad, spanX, spanZ } from './worldMath';
import { LAWNS, PARK_ZONES } from './greenery';
import { buildLandmarkClearance, landmarkApproach, landmarkColliders, landmarkSurfaces } from './collision';

export interface LanduseDoc {
  schema_version: number;
  kinds: string[];
  path_classes: string[];
  /** [kindCode, [x0, z0, x1, z1, ...]] */
  areas: [number, number[]][];
  /** [clsCode, [x0, z0, x1, z1, ...]] */
  paths: [number, number[]][];
  /** flat integer pairs [x0, z0, x1, z1, ...] from OSM natural=tree nodes */
  trees: number[];
  /** flat 5-tuples [cx, cz, w, d, round(yaw*100)] for building pads */
  pads?: number[];
}

function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

const AREA_FILL: Record<string, string> = {
  residential: '#cdc7ba',
  commercial: '#d8d5ce',
  industrial: '#b7bcc0',
  construction: '#cbbda0',
  campus: '#c1cbb5',
  school: '#c4ceb3',
  hospital: '#cdd5d6',
  mall: '#dcd3c4',
  station: '#b8c0c8',
  sports: '#569c5b',
  parking: '#6d7379',
  beach: '#d9c9a6',
  park: '#84ad70',
  wood: '#608b53',
  pitch: '#5b9956',
};

const AREA_STROKE: Record<string, string> = {
  residential: 'rgba(138,132,120,0.42)',
  commercial: 'rgba(130,132,136,0.40)',
  industrial: 'rgba(98,104,110,0.45)',
  campus: 'rgba(116,132,108,0.42)',
  school: 'rgba(146,120,98,0.44)',
  hospital: 'rgba(92,124,136,0.48)',
  mall: 'rgba(154,130,104,0.46)',
  station: 'rgba(72,96,118,0.55)',
  sports: 'rgba(244,248,242,0.72)',
  parking: 'rgba(72,78,86,0.65)',
  park: 'rgba(84,124,72,0.35)',
  wood: 'rgba(62,98,54,0.40)',
  pitch: 'rgba(244,246,240,0.65)',
};

const PATH_STYLE: Record<string, { color: string; width: number }> = {
  service: { color: '#9c9a94', width: 3.8 },
  living_street: { color: '#aba69c', width: 4.2 },
  pedestrian: { color: '#cdc5b6', width: 4.6 },
  footway: { color: '#d4ccbc', width: 2.3 },
  path: { color: '#cabf9f', width: 2.0 },
};

/**
 * Paint a crisp 2048×2048 world ground map from real OSM landuse, parks, woods,
 * campuses, parking lots, sports pitches, internal alleys/footpaths and building
 * footprint pads (F4Map / MapLibre layer order).
 */
export interface LanduseLandmark { x: number; z: number; radius_m?: number }

export function paintLanduseTexture(
  manifest: Manifest,
  doc: LanduseDoc,
  size = 2048,
  landmarks?: LanduseLandmark[],
): THREE.CanvasTexture {
  const sx = spanX(manifest);
  const sz = spanZ(manifest);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const toU = (x: number) => (x / sx) * size;
  const toV = (z: number) => (z / sz) * size;
  const mToPx = size / Math.max(sx, sz);

  // Soft green-stone urban base so unmapped outskirts read as greenery, not sand.
  ctx.fillStyle = '#aebca3';
  ctx.fillRect(0, 0, size, size);

  // Broad urban core fabric under mapped compounds (Honggutan + old town).
  const coreWash = (cx: number, cz: number, rx: number, rz: number, color: string) => {
    ctx.save();
    ctx.translate(toU(cx), toV(cz));
    ctx.scale((rx / sx) * size, (rz / sz) * size);
    const g = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(0.72, color.replace(/[\d.]+\)$/, '0.68)'));
    g.addColorStop(1, 'rgba(182,188,180,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  coreWash(1900, 2400, 2100, 2350, 'rgba(196,198,192,0.88)');
  coreWash(5200, 3200, 2500, 2250, 'rgba(196,194,188,0.86)');

  // Soft warm-stone plaza wash under each landmark collar so the procedurally infilled
  // blocks around landmarks sit on paved city ground instead of raw pale base.
  if (landmarks?.length) {
    for (const lm of landmarks) {
      const r = Math.max(90, lm.radius_m ?? 24) * 0.95 + 260;
      ctx.save();
      ctx.translate(toU(lm.x), toV(lm.z));
      ctx.scale(r * mToPx, r * mToPx);
      const g = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1);
      g.addColorStop(0, 'rgba(206,198,182,0.72)');
      g.addColorStop(0.7, 'rgba(202,195,181,0.55)');
      g.addColorStop(1, 'rgba(198,193,182,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Riverfront greenbelt hugging Ganjiang & lakes before drawing specific parks/paths.
  const traceRing = (pts: number[][]) => {
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(toU(pts[0][0]), toV(pts[0][1]));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(toU(pts[i][0]), toV(pts[i][1]));
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  for (const poly of manifest.water.river.polygons) {
    traceRing(poly);
    ctx.fillStyle = '#79a369';
    ctx.fill();
    ctx.strokeStyle = 'rgba(116,156,98,0.92)';
    ctx.lineWidth = Math.max(8, 120 * mToPx);
    ctx.stroke();
  }
  for (const lake of manifest.water.lakes) {
    traceRing(lake.polygon);
    ctx.fillStyle = '#84ad73';
    ctx.fill();
    ctx.strokeStyle = 'rgba(118,158,100,0.80)';
    ctx.lineWidth = Math.max(4, 48 * mToPx);
    ctx.stroke();
  }

  // Real OSM landuse/leisure/natural/amenity polygons in layer order.
  const traceFlat = (flat: number[]) => {
    if (flat.length < 6) return false;
    ctx.beginPath();
    ctx.moveTo(toU(flat[0]), toV(flat[1]));
    for (let i = 2; i < flat.length; i += 2) ctx.lineTo(toU(flat[i]), toV(flat[i + 1]));
    ctx.closePath();
    return true;
  };
  for (let i = 0; i < doc.areas.length; i++) {
    const [kindCode, flat] = doc.areas[i];
    const kind = doc.kinds[kindCode] ?? 'residential';
    if (!traceFlat(flat)) continue;
    ctx.fillStyle = AREA_FILL[kind] ?? '#c6c4bc';
    ctx.fill();

    // Subtle interior texture: parking bay stripes, sports pitch markings, organic park mottling.
    if (kind === 'residential' || kind === 'commercial' || kind === 'mall' || kind === 'campus'
      || kind === 'school' || kind === 'hospital' || kind === 'station' || kind === 'industrial') {
      // Paving joints + soft wear patches so sparse/unmapped urban lots read as city ground, not blank slabs.
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let k = 0; k < flat.length; k += 2) {
        if (flat[k] < minX) minX = flat[k];
        if (flat[k] > maxX) maxX = flat[k];
        if (flat[k + 1] < minZ) minZ = flat[k + 1];
        if (flat[k + 1] > maxZ) maxZ = flat[k + 1];
      }
      if ((maxX - minX) * (maxZ - minZ) > 1400) {
        ctx.save();
        ctx.clip();
        const step = 7;
        ctx.strokeStyle = 'rgba(92,88,80,0.16)';
        ctx.lineWidth = Math.max(0.5, 0.36 * mToPx);
        ctx.beginPath();
        for (let x = Math.ceil(minX / step) * step; x <= maxX; x += step) {
          ctx.moveTo(toU(x), toV(minZ));
          ctx.lineTo(toU(x), toV(maxZ));
        }
        for (let z = Math.ceil(minZ / step) * step; z <= maxZ; z += step) {
          ctx.moveTo(toU(minX), toV(z));
          ctx.lineTo(toU(maxX), toV(z));
        }
        ctx.stroke();
        for (let k = 0; k < 5; k++) {
          const px = minX + h01(i * 31 + k * 7 + 1) * (maxX - minX);
          const pz = minZ + h01(i * 37 + k * 11 + 3) * (maxZ - minZ);
          const pr = (10 + h01(i * 41 + k * 13) * 26) * mToPx;
          const g = ctx.createRadialGradient(toU(px), toV(pz), 0, toU(px), toV(pz), pr);
          const light = h01(i * 43 + k * 17) > 0.5;
          g.addColorStop(0, light ? 'rgba(255,252,244,0.10)' : 'rgba(70,66,58,0.08)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(toU(px), toV(pz), pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    if (kind === 'parking') {
      ctx.save();
      ctx.clip();
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let k = 0; k < flat.length; k += 2) {
        if (flat[k] < minX) minX = flat[k];
        if (flat[k] > maxX) maxX = flat[k];
        if (flat[k + 1] < minZ) minZ = flat[k + 1];
        if (flat[k + 1] > maxZ) maxZ = flat[k + 1];
      }
      ctx.strokeStyle = 'rgba(232,232,226,0.34)';
      ctx.lineWidth = 0.8;
      const step = 6;
      for (let x = minX; x <= maxX; x += step) {
        ctx.beginPath();
        ctx.moveTo(toU(x), toV(minZ));
        ctx.lineTo(toU(x), toV(maxZ));
        ctx.stroke();
      }
      ctx.restore();
    } else if (kind === 'park' || kind === 'wood') {
      const shade = h01(i * 17 + 3);
      ctx.fillStyle = kind === 'wood'
        ? (shade > 0.5 ? 'rgba(66,104,54,0.28)' : 'rgba(104,142,84,0.22)')
        : (shade > 0.5 ? 'rgba(148,184,114,0.24)' : 'rgba(84,124,68,0.18)');
      ctx.fill();
    }

    const stroke = AREA_STROKE[kind];
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = kind === 'pitch' ? 1.0 : 0.9;
      ctx.stroke();
    }
  }

  // Curated garden reserves (Tengwangge north garden and lakes) keep their green base under OSM compounds.
  for (let i = 0; i < PARK_ZONES.length; i++) {
    const zone = PARK_ZONES[i];
    ctx.save();
    ctx.translate(toU(zone.x), toV(zone.z));
    ctx.scale((zone.rx * mToPx), (zone.rz * mToPx));
    const g = ctx.createRadialGradient(0, 0, 0.55, 0, 0, 1);
    g.addColorStop(0, '#7ea86c');
    g.addColorStop(0.92, '#84ad70');
    g.addColorStop(1, 'rgba(132,173,112,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Real OSM internal service roads, alleys, pedestrian streets and park paths.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [clsCode, flat] of doc.paths) {
    if (flat.length < 4) continue;
    const cls = doc.path_classes[clsCode] ?? 'footway';
    const style = PATH_STYLE[cls] ?? PATH_STYLE.footway;
    ctx.beginPath();
    ctx.moveTo(toU(flat[0]), toV(flat[1]));
    for (let i = 2; i < flat.length; i += 2) ctx.lineTo(toU(flat[i]), toV(flat[i + 1]));
    ctx.strokeStyle = style.color;
    ctx.lineWidth = Math.max(0.85, style.width * mToPx);
    ctx.stroke();
  }

  // Grounded building courtyard pads & subtle ambient occlusion shadows beneath all OSM buildings.
  const pads = doc.pads;
  if (pads && pads.length >= 5) {
    ctx.fillStyle = 'rgba(34,38,38,0.34)';
    for (let i = 0; i < pads.length; i += 5) {
      const cx = pads[i], cz = pads[i + 1], w = pads[i + 2], d = pads[i + 3], yaw = pads[i + 4] / 100;
      ctx.save();
      ctx.translate(toU(cx + 2.0), toV(cz + 2.0));
      ctx.rotate(-yaw);
      ctx.fillRect(-(w * mToPx) / 2, -(d * mToPx) / 2, w * mToPx, d * mToPx);
      ctx.restore();
    }
    ctx.fillStyle = '#a49e93';
    for (let i = 0; i < pads.length; i += 5) {
      const cx = pads[i], cz = pads[i + 1], w = pads[i + 2] + 3.0, d = pads[i + 3] + 3.0, yaw = pads[i + 4] / 100;
      ctx.save();
      ctx.translate(toU(cx), toV(cz));
      ctx.rotate(-yaw);
      ctx.fillRect(-(w * mToPx) / 2, -(d * mToPx) / 2, w * mToPx, d * mToPx);
      ctx.restore();
    }
  }

  // Subtle organic grain so wide lawns and plazas never look flat.
  for (let i = 0; i < 12000; i++) {
    ctx.fillStyle = h01(i * 19 + 7) > 0.5 ? 'rgba(255,255,248,0.06)' : 'rgba(52,64,50,0.06)';
    ctx.fillRect(h01(i * 23) * size, h01(i * 29) * size, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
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

interface PadBox { x: number; z: number; hw: number; hd: number; cos: number; sin: number }

/**
 * Populate real OSM mapped trees plus deterministic park/woodland groves,
 * keeping every tree clear of roads, water, buildings, sports pitches,
 * parking lots, and existing roadside trees.
 */
export interface LanduseLandmarkRef {
  id: string;
  pos: { x: number; z: number };
  radius_m?: number;
}

export function scatterLanduseTrees(
  manifest: Manifest,
  doc: LanduseDoc,
  existing: Iterable<TreeSpot> = [],
  maxTrees = 9800,
  extraBlockers: { x: number; z: number; w: number; d: number; yaw?: number }[] = [],
  landmarks?: LanduseLandmarkRef[],
): TreeSpot[] {
  const out: TreeSpot[] = [];
  const sx = spanX(manifest);
  const sz = spanZ(manifest);

  // Spatial grid for minimum tree spacing (3.4 m).
  const tCell = 6;
  const placed = new Map<string, [number, number][]>();
  const addPlaced = (x: number, z: number) => {
    const k = `${Math.floor(x / tCell)},${Math.floor(z / tCell)}`;
    let list = placed.get(k);
    if (!list) { list = []; placed.set(k, list); }
    list.push([x, z]);
  };
  const tooClose = (x: number, z: number, minD: number): boolean => {
    const cx = Math.floor(x / tCell);
    const cz = Math.floor(z / tCell);
    const d2 = minD * minD;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = placed.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ex = list[i][0] - x;
          const ez = list[i][1] - z;
          if (ex * ex + ez * ez < d2) return true;
        }
      }
    }
    return false;
  };
  for (const t of existing) addPlaced(t.x, t.z);

  // Spatial grid for building footprints so park/compound trees never sit inside buildings.
  const bCell = 40;
  const bGrid = new Map<string, PadBox[]>();
  const pads = doc.pads;
  if (pads && pads.length >= 5) {
    for (let i = 0; i < pads.length; i += 5) {
      const yaw = pads[i + 4] / 100;
      const box: PadBox = {
        x: pads[i], z: pads[i + 1],
        hw: pads[i + 2] / 2 + 1.8, hd: pads[i + 3] / 2 + 1.8,
        cos: Math.cos(yaw), sin: Math.sin(yaw),
      };
      const r = Math.hypot(box.hw, box.hd);
      for (let cx = Math.floor((box.x - r) / bCell); cx <= Math.floor((box.x + r) / bCell); cx++) {
        for (let cz = Math.floor((box.z - r) / bCell); cz <= Math.floor((box.z + r) / bCell); cz++) {
          const k = `${cx},${cz}`;
          let list = bGrid.get(k);
          if (!list) { list = []; bGrid.set(k, list); }
          list.push(box);
        }
      }
    }
  }
  for (const eb of extraBlockers) {
    const yaw = eb.yaw ?? 0;
    const box: PadBox = { x: eb.x, z: eb.z, hw: eb.w / 2 + 1.8, hd: eb.d / 2 + 1.8, cos: Math.cos(yaw), sin: Math.sin(yaw) };
    const r = Math.hypot(box.hw, box.hd);
    for (let cx = Math.floor((box.x - r) / bCell); cx <= Math.floor((box.x + r) / bCell); cx++) {
      for (let cz = Math.floor((box.z - r) / bCell); cz <= Math.floor((box.z + r) / bCell); cz++) {
        const k = `${cx},${cz}`;
        let list = bGrid.get(k);
        if (!list) { list = []; bGrid.set(k, list); }
        list.push(box);
      }
    }
  }
  const hitsBuilding = (x: number, z: number): boolean => {
    const list = bGrid.get(`${Math.floor(x / bCell)},${Math.floor(z / bCell)}`);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const dx = x - b.x;
      const dz = z - b.z;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      if (Math.abs(lx) < b.hw && Math.abs(lz) < b.hd) return true;
    }
    return false;
  };

  // Keep trees out of sports pitches and surface parking lots.
  const noTreeAreas: { flat: number[]; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  for (const [kindCode, flat] of doc.areas) {
    const kind = doc.kinds[kindCode];
    if (kind !== 'pitch' && kind !== 'parking') continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < minX) minX = flat[i];
      if (flat[i] > maxX) maxX = flat[i];
      if (flat[i + 1] < minZ) minZ = flat[i + 1];
      if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
    }
    noTreeAreas.push({ flat, minX, maxX, minZ, maxZ });
  }
  const inNoTree = (x: number, z: number): boolean => {
    for (let i = 0; i < noTreeAreas.length; i++) {
      const a = noTreeAreas[i];
      if (x < a.minX || x > a.maxX || z < a.minZ || z > a.maxZ) continue;
      if (pointInFlatPoly(x, z, a.flat)) return true;
    }
    return false;
  };

  const landmarkClear = landmarks?.length ? buildLandmarkClearance(landmarks) : null;
  const tryAdd = (x: number, z: number, seed: number): boolean => {
    if (out.length >= maxTrees) return false;
    if (x < 10 || z < 10 || x > sx - 10 || z > sz - 10) return false;
    if (inWater(x, z, manifest)) return false;
    if (isNearRoad(x, z, manifest, 1.5)) return false;
    // Keep every landuse tree clear of landmark solids, raised plazas, approaches and curated lawns.
    if (landmarkClear && landmarkClear(x, z, 1.2)) return false;
    for (const l of LAWNS) {
      const nx = (x - l.x) / (l.rx + 2.2), nz = (z - l.z) / (l.rz + 2.2);
      if (nx * nx + nz * nz < 1) return false;
    }
    if (hitsBuilding(x, z)) return false;
    if (inNoTree(x, z)) return false;
    if (tooClose(x, z, 3.6)) return false;
    addPlaced(x, z);
    out.push({
      x: Math.round(x * 10) / 10,
      z: Math.round(z * 10) / 10,
      s: 0.78 + h01(seed * 13 + 5) * 0.62,
      r: h01(seed * 17 + 9) * Math.PI * 2,
      v: pickTreeVariant(h01(seed * 19 + 11)),
      pit: false,
    });
    return true;
  };

  // 1. Real OSM mapped tree nodes first.
  for (let i = 0; i < doc.trees.length && out.length < maxTrees; i += 2) {
    tryAdd(doc.trees[i], doc.trees[i + 1], i + 1);
  }

  // 2. Deterministic groves inside wood/park/campus polygons.
  let seq = 100000;
  for (const [kindCode, flat] of doc.areas) {
    if (out.length >= maxTrees) break;
    const kind = doc.kinds[kindCode];
    if (kind !== 'wood' && kind !== 'park' && kind !== 'campus') continue;
    const area = flatArea(flat);
    if (area < 900) continue;
    const m2PerTree = kind === 'wood' ? 380 : kind === 'park' ? 950 : 2800;
    const cap = kind === 'wood' ? 90 : kind === 'park' ? 45 : 18;
    const target = Math.min(cap, Math.floor(area / m2PerTree));
    if (target <= 0) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < minX) minX = flat[i];
      if (flat[i] > maxX) maxX = flat[i];
      if (flat[i + 1] < minZ) minZ = flat[i + 1];
      if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
    }
    let added = 0;
    const attempts = target * 4;
    for (let a = 0; a < attempts && added < target && out.length < maxTrees; a++) {
      seq++;
      const x = minX + h01(seq * 7 + 1) * (maxX - minX);
      const z = minZ + h01(seq * 11 + 3) * (maxZ - minZ);
      if (!pointInFlatPoly(x, z, flat)) continue;
      if (tryAdd(x, z, seq)) added++;
    }
  }

  // 3. Sparse courtyard / street trees inside residential, commercial and civic compounds so
  //    large unmapped lots around landmarks read as lived-in blocks instead of bare pavement.
  const urbanTreeKinds = new Set(['residential', 'commercial', 'mall', 'hospital', 'industrial']);
  for (const [kindCode, flat] of doc.areas) {
    if (out.length >= maxTrees) break;
    const kind = doc.kinds[kindCode];
    if (!urbanTreeKinds.has(kind)) continue;
    const area = flatArea(flat);
    if (area < 2600) continue;
    const target = Math.min(kind === 'residential' ? 8 : 6, Math.floor(area / 3200));
    if (target <= 0) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < minX) minX = flat[i];
      if (flat[i] > maxX) maxX = flat[i];
      if (flat[i + 1] < minZ) minZ = flat[i + 1];
      if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
    }
    let added = 0;
    const attempts = target * 6;
    for (let a = 0; a < attempts && added < target && out.length < maxTrees; a++) {
      seq++;
      const x = minX + h01(seq * 7 + 1) * (maxX - minX);
      const z = minZ + h01(seq * 11 + 3) * (maxZ - minZ);
      if (!pointInFlatPoly(x, z, flat)) continue;
      if (tryAdd(x, z, seq)) added++;
    }
  }

  // 4. Landmark collar shade trees: frame the open plaza and infill blocks around each
  //    landmark with street trees, kept off platforms, GLB solids, approaches, lawns and parks.
  if (landmarks?.length) {
    const inEllipse = (x: number, z: number, e: { x: number; z: number; rx: number; rz: number }, pad: number): boolean => {
      const nx = (x - e.x) / (e.rx + pad);
      const nz = (z - e.z) / (e.rz + pad);
      return nx * nx + nz * nz < 1;
    };
    for (let li = 0; li < landmarks.length && out.length < maxTrees; li++) {
      const lm = landmarks[li];
      const cx = lm.pos.x;
      const cz = lm.pos.z;
      const baseR = Math.max(18, (lm.radius_m || 24) * 0.95);
      const inner = baseR + 12;
      const outer = baseR + 232;
      const ap = landmarkApproach(lm.id, cx, cz);
      const solids = landmarkColliders(lm.id, cx, cz);
      const platforms = landmarkSurfaces(lm.id).filter((sf) => (sf.y ?? 0) >= 0.15 || sf.type === 'ramp');
      const blocked = (x: number, z: number): boolean => {
        if (ap && Math.hypot(x - ap.x, z - ap.z) < 16) return true;
        for (const l of LAWNS) if (inEllipse(x, z, l, 4)) return true;
        for (const p of PARK_ZONES) if (inEllipse(x, z, p, 4)) return true;
        for (const c of solids) {
          if (c.shape === 'circle') {
            if (Math.hypot(x - c.x, z - c.z) < c.r + 2.5) return true;
          } else if (c.shape === 'box') {
            const yaw = c.yaw ?? 0;
            const cos = Math.cos(yaw), sin = Math.sin(yaw);
            const dx = x - c.x, dz = z - c.z;
            const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
            const nx = Math.max(-c.w / 2, Math.min(lx, c.w / 2));
            const nz = Math.max(-c.d / 2, Math.min(lz, c.d / 2));
            if ((lx - nx) ** 2 + (lz - nz) ** 2 < 2.5 * 2.5) return true;
          }
        }
        for (const sf of platforms) {
          if (sf.type === 'ramp' || !sf.w || !sf.d) continue;
          const yaw = sf.yaw ?? 0;
          const cos = Math.cos(yaw), sin = Math.sin(yaw);
          const dx = x - (cx + sf.x), dz = z - (cz + sf.z);
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          if (Math.abs(lx) < sf.w / 2 + 2.5 && Math.abs(lz) < sf.d / 2 + 2.5) return true;
        }
        return false;
      };
      let k = 0;
      for (let rr = inner + 6; rr <= outer && out.length < maxTrees; rr += 22) {
        const count = Math.max(8, Math.floor((2 * Math.PI * rr) / 26));
        const phase = h01(li * 71 + Math.round(rr)) * (Math.PI * 2) / count;
        for (let i = 0; i < count && out.length < maxTrees; i++) {
          k++;
          if (h01(k * 7 + li * 131 + 3) > 0.52) continue;
          const ang = phase + (i / count) * Math.PI * 2;
          const jr = rr + (h01(k * 11 + li * 17 + 3) - 0.5) * 12;
          const ja = ang + ((h01(k * 13 + li * 19 + 5) - 0.5) * 5) / Math.max(24, jr);
          const x = cx + Math.sin(ja) * jr;
          const z = cz + Math.cos(ja) * jr;
          if (blocked(x, z)) continue;
          tryAdd(x, z, k * 3 + li * 1009 + 7);
        }
      }
    }
  }
  return out;
}
