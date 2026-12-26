import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface LawnSpec {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Optional base elevation (e.g. a landmark plaza slab) the lawn and its planting sit on. */
  y?: number;
}

/** Curated park lawns tucked beside landmarks; coordinates avoid water, roads, buildings and landmark solids. */
export interface ParkZone {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/** Curated green park reserves painted on the ground and kept clear of city infill. */
export const PARK_ZONES: ParkZone[] = [
  { id: 'park_twg_lake', x: 3993.8, z: 2340.6, rx: 60, rz: 56 },
  { id: 'park_twg_lower', x: 3999.8, z: 2267.6, rx: 42, rz: 34 },
  { id: 'park_twg_mid', x: 4005.8, z: 2177.6, rx: 42, rz: 44 },
  { id: 'park_twg_upper', x: 4027.8, z: 2067.6, rx: 38, rz: 58 },
  { id: 'park_twg_top', x: 4059.8, z: 1984.6, rx: 26, rz: 26 },
];

export const LAWNS: LawnSpec[] = [
  { id: 'lawn_tengwangge', x: 3951.8, z: 2352.6, rx: 6, rz: 5 },
  { id: 'lawn_qiushui', x: 2138, z: 2195, rx: 11, rz: 7 },
  // Bayi Square's GLB plaza slab sits at y=0.4; seat this parterre on the outer paving clear of the circular plaza.
  { id: 'lawn_bayi_square', x: 6233.7, z: 3174.6, rx: 13, rz: 6.5, y: 0.4 },
  { id: 'lawn_bayi_memorial', x: 4895, z: 3155, rx: 14, rz: 9 },
  { id: 'lawn_nc_star', x: 1050, z: 5121, rx: 12, rz: 7 },
  { id: 'lawn_wanshougong', x: 4620, z: 3222, rx: 14, rz: 8 },
  { id: 'lawn_shengjinta', x: 5848, z: 4590, rx: 15, rz: 7 },
  { id: 'lawn_greenland_303', x: 1473, z: 1754, rx: 16, rz: 9 },
  { id: 'lawn_jx_museum', x: 3925, z: 2880, rx: 16, rz: 9 },
  { id: 'lawn_jx_art_museum', x: 6140, z: 3230, rx: 16, rz: 9 },
  { id: 'lawn_youmin_temple', x: 5606, z: 2267, rx: 16, rz: 9 },
  { id: 'lawn_zhongshan_arcade', x: 5158, z: 3061, rx: 11, rz: 6 },
];

export interface GreenTreeSpot {
  x: number;
  z: number;
  s: number;
  r: number;
  v: number;
  /** Optional trunk base elevation; defaults to the ground-level street tree offset. */
  y?: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** One specimen tree per lawn near the rim, clear of buildings, roads and walker loops. */
export const LAWN_TREES: GreenTreeSpot[] = LAWNS.map((lawn, i) => ({
  x: round1(lawn.x + lawn.rx * 0.5687),
  z: round1(lawn.z + lawn.rz * 0.2444),
  s: 1.04 + (i % 3) * 0.09,
  r: round1(i * 1.37),
  v: [0, 3, 2, 4, 1, 5, 0, 2, 1, 3, 0, 5][i % 12],
  ...(lawn.y !== undefined ? { y: round1(lawn.y + 0.02) } : {}),
}));

function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

function ellipseWobble(a: number, seed: number): number {
  return 1
    + 0.045 * Math.sin(a * 3 + seed * 1.7)
    + 0.028 * Math.sin(a * 5 - seed * 0.9)
    + 0.015 * Math.sin(a * 8 + seed * 2.3);
}

/** Mottled grass with blade strokes and tiny wildflowers, tiled across every lawn. */
export function createGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6d9a54';
  ctx.fillRect(0, 0, size, size);
  const patches = ['#7ba85c', '#5f8d49', '#86b264', '#639554', '#759f58'];
  for (let i = 0; i < 70; i++) {
    const x = h01(i * 7 + 1) * size;
    const y = h01(i * 7 + 2) * size;
    const r = 10 + h01(i * 7 + 3) * 30;
    ctx.globalAlpha = 0.24 + h01(i * 7 + 4) * 0.2;
    ctx.fillStyle = patches[i % patches.length];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.45 + h01(i * 7 + 5) * 0.5), h01(i * 7 + 6) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const blades = ['rgba(55,92,45,0.5)', 'rgba(120,166,88,0.55)', 'rgba(92,142,72,0.55)', 'rgba(168,196,112,0.35)'];
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 1900; i++) {
    const x = h01(i * 11 + 3) * size;
    const y = h01(i * 11 + 5) * size;
    const dx = (h01(i * 11 + 7) - 0.5) * 5;
    const len = 3 + h01(i * 11 + 9) * 5;
    ctx.strokeStyle = blades[i % blades.length];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y - len);
    ctx.stroke();
  }
  const blooms = ['rgba(250,240,200,0.85)', 'rgba(246,205,102,0.85)', 'rgba(238,130,112,0.75)', 'rgba(226,236,250,0.8)'];
  for (let i = 0; i < 90; i++) {
    const x = h01(i * 17 + 11) * size;
    const y = h01(i * 17 + 13) * size;
    ctx.fillStyle = blooms[i % blooms.length];
    ctx.beginPath();
    ctx.arc(x, y, 0.9 + h01(i * 17 + 15) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Irregular elliptical grass patch with its own UV window into the grass texture. */
export function buildLawnSurface(spec: LawnSpec, seed: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const n = 48;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob = ellipseWobble(a, seed);
    const x = Math.cos(a) * spec.rx * wob;
    const y = Math.sin(a) * spec.rz * wob;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const offU = h01(seed * 31 + 1) * 4;
  const offV = h01(seed * 37 + 2) * 4;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = -pos.getZ(i);
    uv.setXY(i, (x / spec.rx * 0.5 + 0.5) * 2.6 + offU, (y / spec.rz * 0.5 + 0.5) * 1.7 + offV);
  }
  uv.needsUpdate = true;
  geo.translate(spec.x, 0.026 + (spec.y ?? 0), spec.z);
  return geo;
}

/** Raised stone kerb hugging the wobbled lawn outline: top face and both walls. */
function buildCurbGeometry(spec: LawnSpec, seed: number): THREE.BufferGeometry {
  const n = 44;
  const pos: number[] = [];
  const idx: number[] = [];
  const dy = spec.y ?? 0;
  const topY = 0.14 + dy;
  const baseY = 0.03 + dy;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob = ellipseWobble(a, seed);
    const inner = wob * 0.982;
    const outer = wob * 1.052;
    const xi = spec.x + Math.cos(a) * spec.rx * inner;
    const zi = spec.z + Math.sin(a) * spec.rz * inner;
    const xo = spec.x + Math.cos(a) * spec.rx * outer;
    const zo = spec.z + Math.sin(a) * spec.rz * outer;
    // 0 outer-base, 1 outer-top, 2 inner-top, 3 inner-base
    pos.push(xo, baseY, zo, xo, topY, zo, xi, topY, zi, xi, baseY, zi);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = i * 4;
    const b = j * 4;
    // top face
    idx.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    // outer wall
    idx.push(a, b, a + 1, a + 1, b, b + 1);
    // inner wall
    idx.push(a + 3, a + 2, b + 3, a + 2, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

interface ColorBatch {
  pos: number[];
  nor: number[];
  col: number[];
  idx: number[];
}

function addPart(
  batch: ColorBatch, geo: THREE.BufferGeometry, color: THREE.Color,
  x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0,
): void {
  if (sx !== 1 || sy !== 1 || sz !== 1) geo.scale(sx, sy, sz);
  if (ry) geo.rotateY(ry);
  geo.translate(x, y, z);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const base = batch.pos.length / 3;
  for (let i = 0; i < p.count; i++) {
    batch.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    batch.nor.push(n.getX(i), n.getY(i), n.getZ(i));
    batch.col.push(color.r, color.g, color.b);
  }
  const index = geo.index;
  if (index) {
    for (let i = 0; i < index.count; i++) batch.idx.push(base + index.getX(i));
  } else {
    for (let i = 0; i < p.count; i++) batch.idx.push(base + i);
  }
  geo.dispose();
}

function finalizeBatch(batch: ColorBatch): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(batch.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(batch.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(batch.col, 3));
  geo.setIndex(batch.idx);
  geo.computeBoundingSphere();
  return geo;
}

const LEAF_TONES = [0x4d7d4e, 0x5b8d54, 0x699b5e, 0x43714a].map((h) => new THREE.Color(h));
const LEAF_HIGHLIGHTS = [0x79aa68, 0x86b574, 0x6da05f].map((h) => new THREE.Color(h));
const BLOOM_TONES = [0xd94c3a, 0xf0c358, 0xf7f2e4, 0xe78a9c, 0xee8b3d].map((h) => new THREE.Color(h));

/** Shrubs, flower beds and grass tufts ringing each lawn, merged into one vertex-coloured mesh. */
function buildLawnPlantsFor(lawns: LawnSpec[], seedBase = 0): THREE.BufferGeometry {
  const batch: ColorBatch = { pos: [], nor: [], col: [], idx: [] };
  const shrubGeo = new THREE.IcosahedronGeometry(0.56, 1);
  const highlightGeo = new THREE.IcosahedronGeometry(0.28, 1);
  const leafGeo = new THREE.IcosahedronGeometry(0.16, 1);
  const bloomGeo = new THREE.IcosahedronGeometry(0.085, 1);
  const tuftGeo = new THREE.ConeGeometry(0.095, 0.48, 5);
  const stoneGeo = new THREE.BoxGeometry(0.34, 0.085, 0.17);
  const moundGeo = new THREE.IcosahedronGeometry(0.24, 1);
  for (let li = 0; li < lawns.length; li++) {
    const lawn = lawns[li];
    const dy = lawn.y ?? 0;
    const seed = seedBase + li + 1;
    // rounded shrubs along the inner rim, leaving the specimen tree spot open
    const shrubCount = 10;
    for (let k = 0; k < shrubCount; k++) {
      const a = (k / shrubCount) * Math.PI * 2 + 0.22 + h01(seed * 97 + k) * 0.18;
      const dTree = Math.atan2(Math.sin(a - 0.405), Math.cos(a - 0.405));
      if (Math.abs(dTree) < 0.38) continue;
      const rr = 0.62 + h01(seed * 51 + k) * 0.10;
      const x = lawn.x + Math.cos(a) * lawn.rx * rr;
      const z = lawn.z + Math.sin(a) * lawn.rz * rr;
      const s = 0.88 + h01(seed * 71 + k) * 0.48;
      addPart(
        batch, shrubGeo.clone(), LEAF_TONES[(k + li) % LEAF_TONES.length],
        x, dy + 0.38 * s, z, 1.2 * s, 0.80 * s, 1.08 * s, a,
      );
      addPart(
        batch, highlightGeo.clone(), LEAF_HIGHLIGHTS[(k + li) % LEAF_HIGHLIGHTS.length],
        x + 0.2 * s, dy + 0.57 * s, z - 0.15 * s, 1.15 * s, 0.72 * s, 1.02 * s, a,
      );
    }
    // flower beds: four stone-edged clusters of low flattened blooms strictly inside kerb
    for (let c = 0; c < 4; c++) {
      const baseA = 0.95 + c * 1.5 + h01(seed * 131 + c) * 0.3;
      const rr = 0.63 + h01(seed * 137 + c) * 0.06;
      // low stone edging around each bed
      for (let e = 0; e < 4; e++) {
        const ea = baseA + (e - 1.5) * 0.085;
        for (const edge of [-0.095, 0.085]) {
          const er = Math.min(0.84, rr + edge + (h01(seed * 211 + c * 13 + e) - 0.5) * 0.015);
          addPart(
            batch, stoneGeo.clone(), LEAF_HIGHLIGHTS[0].clone().lerp(new THREE.Color(0xc5b9a3), 0.82),
            lawn.x + Math.cos(ea) * lawn.rx * er, dy + 0.105,
            lawn.z + Math.sin(ea) * lawn.rz * er, 1, 1, 1, -ea + Math.PI / 2,
          );
        }
      }
      for (let j = 0; j < 14; j++) {
        const da = (h01(seed * 149 + c * 17 + j) - 0.5) * 0.24;
        const dr = Math.min(0.76, rr + (h01(seed * 157 + c * 19 + j) - 0.5) * 0.08);
        const a = baseA + da;
        const x = lawn.x + Math.cos(a) * lawn.rx * dr;
        const z = lawn.z + Math.sin(a) * lawn.rz * dr;
        const y = dy + 0.12 + h01(seed * 163 + c * 23 + j) * 0.10;
        addPart(batch, leafGeo.clone(), LEAF_TONES[(j + c) % LEAF_TONES.length], x, y + 0.03, z, 1.5, 0.58, 1.35, a);
        const tone = BLOOM_TONES[(c + j + li) % BLOOM_TONES.length];
        const bloomCount = 3;
        for (let b = 0; b < bloomCount; b++) {
          addPart(
            batch, bloomGeo.clone(), tone,
            x + (b - 1) * 0.14 + (h01(seed * 173 + j * 7 + b) - 0.5) * 0.08,
            dy + 0.26 + (b % 2) * 0.07 + h01(seed * 179 + j * 11 + b) * 0.07,
            z + (b - 1) * 0.06 + (h01(seed * 181 + j * 13 + b) - 0.5) * 0.11,
            1.1, 0.72, 1.05,
          );
        }
      }
    }
    // low flowering mounds scattered through the middle of the lawn
    for (let m = 0; m < 6; m++) {
      const a = (m / 6) * Math.PI * 2 + 0.58 + h01(seed * 223 + m) * 0.2;
      if (Math.abs(Math.atan2(Math.sin(a - 0.405), Math.cos(a - 0.405))) < 0.32) continue;
      const rr = 0.42 + h01(seed * 227 + m) * 0.1;
      const x = lawn.x + Math.cos(a) * lawn.rx * rr;
      const z = lawn.z + Math.sin(a) * lawn.rz * rr;
      const s = 0.85 + h01(seed * 229 + m) * 0.32;
      addPart(batch, moundGeo.clone(), LEAF_TONES[(m + li + 2) % LEAF_TONES.length], x, dy + 0.14 * s, z, 1.45 * s, 0.58 * s, 1.3 * s, a);
      for (let b = 0; b < 5; b++) {
        const ba = a + (b - 2) * 0.55;
        addPart(
          batch, bloomGeo.clone(), BLOOM_TONES[(m + b + li) % BLOOM_TONES.length],
          x + Math.cos(ba) * 0.22 * s, dy + 0.26 + (b % 2) * 0.05, z + Math.sin(ba) * 0.19 * s,
          1.12, 0.72, 1.08,
        );
      }
    }
    // ornamental grass tufts strictly inside the stone kerb
    for (let t = 0; t < 18; t++) {
      const a = (t / 18) * Math.PI * 2 + 0.12 + h01(seed * 191 + t) * 0.15;
      const rr = 0.72 + h01(seed * 193 + t) * 0.08;
      if (Math.abs(Math.atan2(Math.sin(a - 0.405), Math.cos(a - 0.405))) < 0.2) continue;
      const x = lawn.x + Math.cos(a) * lawn.rx * rr;
      const z = lawn.z + Math.sin(a) * lawn.rz * rr;
      const s = 0.86 + h01(seed * 197 + t) * 0.5;
      addPart(
        batch, tuftGeo.clone(), LEAF_HIGHLIGHTS[(t + li) % LEAF_HIGHLIGHTS.length],
        x, dy + 0.23 * s, z, s, s, s, a,
      );
    }
  }
  shrubGeo.dispose();
  highlightGeo.dispose();
  leafGeo.dispose();
  bloomGeo.dispose();
  tuftGeo.dispose();
  stoneGeo.dispose();
  moundGeo.dispose();
  return finalizeBatch(batch);
}

export function buildLawnPlants(): THREE.BufferGeometry {
  return buildLawnPlantsFor(LAWNS, 0);
}

/** Single lawn centred on the origin for visual previews. */
export function buildLawnShowcase(): THREE.Group {
  const spec: LawnSpec = { id: 'lawn_showcase', x: 0, z: 0, rx: 16, rz: 9 };
  const group = new THREE.Group();
  group.name = 'lawn_showcase';
  const grass = new THREE.Mesh(
    buildLawnSurface(spec, 1),
    new THREE.MeshLambertMaterial({
      map: createGrassTexture(),
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }),
  );
  const curb = new THREE.Mesh(buildCurbGeometry(spec, 1), new THREE.MeshLambertMaterial({ color: 0xd1c8b5, side: THREE.DoubleSide }));
  const plants = new THREE.Mesh(buildLawnPlantsFor([spec], 0), new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(grass, curb, plants);
  return group;
}

/** Static greenery layer: merged lawn patches, stone kerbs and merged shrubs/flowers. */
export function buildGreenery(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'greenery';
  const grassParts = LAWNS.map((lawn, i) => buildLawnSurface(lawn, i + 1));
  const grassGeo = mergeGeometries(grassParts, false) ?? grassParts[0];
  if (!grassGeo) throw new Error('failed to merge lawn surfaces');
  if (grassParts.length > 1) grassParts.forEach((g) => g.dispose());
  const grass = new THREE.Mesh(
    grassGeo,
    new THREE.MeshLambertMaterial({
      map: createGrassTexture(),
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }),
  );
  grass.name = 'lawn_surfaces';
  group.add(grass);

  const curbParts = LAWNS.map((lawn, i) => buildCurbGeometry(lawn, i + 1));
  const curbGeo = mergeGeometries(curbParts, false) ?? curbParts[0];
  if (curbGeo) {
    if (curbParts.length > 1) curbParts.forEach((g) => g.dispose());
    const curbs = new THREE.Mesh(curbGeo, new THREE.MeshLambertMaterial({ color: 0xd1c8b5, side: THREE.DoubleSide }));
    curbs.name = 'lawn_kerbs';
    group.add(curbs);
  }

  const plants = new THREE.Mesh(buildLawnPlants(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  plants.name = 'lawn_plants';
  group.add(plants);
  group.userData.lawns = LAWNS;
  group.userData.trees = LAWN_TREES;
  return group;
}
