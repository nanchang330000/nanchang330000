import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface LawnSpec {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/** Curated park lawns tucked beside landmarks; coordinates avoid water, roads, buildings and landmark solids. */
export const LAWNS: LawnSpec[] = [
  { id: 'lawn_tengwangge', x: 4101, z: 2349, rx: 16, rz: 9 },
  { id: 'lawn_qiushui', x: 2154, z: 2195, rx: 13, rz: 8 },
  { id: 'lawn_bayi_square', x: 6290, z: 3162, rx: 16, rz: 6 },
  { id: 'lawn_bayi_memorial', x: 4862, z: 3118, rx: 16, rz: 9 },
  { id: 'lawn_nc_star', x: 1023, z: 5140, rx: 12, rz: 7 },
  { id: 'lawn_wanshougong', x: 4582, z: 3222, rx: 16, rz: 9 },
  { id: 'lawn_shengjinta', x: 5848, z: 4590, rx: 15, rz: 7 },
  { id: 'lawn_greenland_303', x: 1473, z: 1754, rx: 16, rz: 9 },
  { id: 'lawn_jx_museum', x: 3923, z: 2874, rx: 16, rz: 9 },
  { id: 'lawn_jx_art_museum', x: 6139, z: 3216, rx: 16, rz: 9 },
  { id: 'lawn_youmin_temple', x: 5606, z: 2267, rx: 16, rz: 9 },
  { id: 'lawn_zhongshan_arcade', x: 5185, z: 3061, rx: 16, rz: 9 },
];

export interface GreenTreeSpot {
  x: number;
  z: number;
  s: number;
  r: number;
  v: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** One specimen tree per lawn near the rim, clear of buildings, roads and walker loops. */
export const LAWN_TREES: GreenTreeSpot[] = LAWNS.map((lawn, i) => ({
  x: round1(lawn.x + lawn.rx * 0.5687),
  z: round1(lawn.z + lawn.rz * 0.2444),
  s: 1.04 + (i % 3) * 0.09,
  r: round1(i * 1.37),
  v: i % 3,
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
  geo.translate(spec.x, 0.026, spec.z);
  return geo;
}

/** Flat stone kerb hugging the wobbled lawn outline. */
function buildCurbGeometry(spec: LawnSpec, seed: number): THREE.BufferGeometry {
  const n = 44;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob = ellipseWobble(a, seed);
    const inner = wob * 0.985;
    const outer = wob * 1.045;
    pos.push(
      spec.x + Math.cos(a) * spec.rx * outer, 0.045, spec.z + Math.sin(a) * spec.rz * outer,
      spec.x + Math.cos(a) * spec.rx * inner, 0.045, spec.z + Math.sin(a) * spec.rz * inner,
    );
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const oi = i * 2;
    const ii = i * 2 + 1;
    const oj = j * 2;
    const ij = j * 2 + 1;
    idx.push(oi, ii, oj, ii, ij, oj);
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
  const highlightGeo = new THREE.IcosahedronGeometry(0.28, 0);
  const leafGeo = new THREE.IcosahedronGeometry(0.18, 0);
  const bloomGeo = new THREE.IcosahedronGeometry(0.13, 0);
  const tuftGeo = new THREE.ConeGeometry(0.105, 0.54, 4);
  for (let li = 0; li < lawns.length; li++) {
    const lawn = lawns[li];
    const seed = seedBase + li + 1;
    // rounded shrubs along the inner rim, leaving the specimen tree spot open
    const shrubCount = 10;
    for (let k = 0; k < shrubCount; k++) {
      const a = (k / shrubCount) * Math.PI * 2 + 0.22 + h01(seed * 97 + k) * 0.18;
      const dTree = Math.atan2(Math.sin(a - 0.405), Math.cos(a - 0.405));
      if (Math.abs(dTree) < 0.38) continue;
      const rr = 0.68 + h01(seed * 51 + k) * 0.12;
      const x = lawn.x + Math.cos(a) * lawn.rx * rr;
      const z = lawn.z + Math.sin(a) * lawn.rz * rr;
      const s = 0.9 + h01(seed * 71 + k) * 0.55;
      addPart(
        batch, shrubGeo.clone(), LEAF_TONES[(k + li) % LEAF_TONES.length],
        x, 0.42 * s, z, 1.2 * s, 0.86 * s, 1.08 * s, a,
      );
      addPart(
        batch, highlightGeo.clone(), LEAF_HIGHLIGHTS[(k + li) % LEAF_HIGHLIGHTS.length],
        x + 0.2 * s, 0.63 * s, z - 0.15 * s, 1.18 * s, 0.82 * s, 1.06 * s, a,
      );
    }
    // flower beds: four clusters of blooms over low leaves
    for (let c = 0; c < 4; c++) {
      const baseA = 0.95 + c * 1.5 + h01(seed * 131 + c) * 0.3;
      const rr = 0.73 + h01(seed * 137 + c) * 0.09;
      for (let j = 0; j < 14; j++) {
        const da = (h01(seed * 149 + c * 17 + j) - 0.5) * 0.26;
        const dr = rr + (h01(seed * 157 + c * 19 + j) - 0.5) * 0.1;
        const a = baseA + da;
        const x = lawn.x + Math.cos(a) * lawn.rx * dr;
        const z = lawn.z + Math.sin(a) * lawn.rz * dr;
        const y = 0.14 + h01(seed * 163 + c * 23 + j) * 0.14;
        addPart(batch, leafGeo.clone(), LEAF_TONES[(j + c) % LEAF_TONES.length], x, y + 0.05, z, 1.45, 0.72, 1.3, a);
        const tone = BLOOM_TONES[(c + j + li) % BLOOM_TONES.length];
        const bloomCount = 3;
        for (let b = 0; b < bloomCount; b++) {
          addPart(
            batch, bloomGeo.clone(), tone,
            x + (b - 1) * 0.2 + (h01(seed * 173 + j * 7 + b) - 0.5) * 0.1,
            0.42 + (b % 2) * 0.12 + h01(seed * 179 + j * 11 + b) * 0.1,
            z + (b - 1) * 0.08 + (h01(seed * 181 + j * 13 + b) - 0.5) * 0.16,
            1, 1, 1,
          );
        }
      }
    }
    // ornamental grass tufts along the outer band
    for (let t = 0; t < 18; t++) {
      const a = (t / 18) * Math.PI * 2 + 0.12 + h01(seed * 191 + t) * 0.15;
      const rr = 0.8 + h01(seed * 193 + t) * 0.12;
      if (Math.abs(Math.atan2(Math.sin(a - 0.405), Math.cos(a - 0.405))) < 0.2) continue;
      const x = lawn.x + Math.cos(a) * lawn.rx * rr;
      const z = lawn.z + Math.sin(a) * lawn.rz * rr;
      const s = 0.9 + h01(seed * 197 + t) * 0.6;
      addPart(
        batch, tuftGeo.clone(), LEAF_HIGHLIGHTS[(t + li) % LEAF_HIGHLIGHTS.length],
        x, 0.26 * s, z, s, s, s, a,
      );
    }
  }
  shrubGeo.dispose();
  highlightGeo.dispose();
  leafGeo.dispose();
  bloomGeo.dispose();
  tuftGeo.dispose();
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
  const curb = new THREE.Mesh(buildCurbGeometry(spec, 1), new THREE.MeshLambertMaterial({ color: 0xd1c8b5 }));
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
    const curbs = new THREE.Mesh(curbGeo, new THREE.MeshLambertMaterial({ color: 0xd1c8b5 }));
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
