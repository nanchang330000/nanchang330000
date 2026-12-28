import * as THREE from 'three';
import type { StreetPropKind } from './scatter';

type ColoredPart = { geo: THREE.BufferGeometry; color: number };

function boxPart(parts: ColoredPart[], w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function cylPart(parts: ColoredPart[], rt: number, rb: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0, rx = 0, rz = 0, open = false): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function icoPart(parts: ColoredPart[], r: number, detail: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(sx, sy, sz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function conePart(parts: ColoredPart[], r: number, h: number, seg: number, color: number, x: number, y: number, z: number, rx = 0, rz = 0): void {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push({ geo: g, color });
}

function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  let total = 0;
  for (const part of parts) total += part.geo.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const idx: number[] = [];
  let offset = 0;
  const c = new THREE.Color();
  for (const part of parts) {
    const p = part.geo.attributes.position;
    const n = part.geo.attributes.normal;
    c.setHex(part.color);
    for (let i = 0; i < p.count; i++) {
      pos[(offset + i) * 3] = p.getX(i);
      pos[(offset + i) * 3 + 1] = p.getY(i);
      pos[(offset + i) * 3 + 2] = p.getZ(i);
      nor[(offset + i) * 3] = n.getX(i);
      nor[(offset + i) * 3 + 1] = n.getY(i);
      nor[(offset + i) * 3 + 2] = n.getZ(i);
      col[(offset + i) * 3] = c.r;
      col[(offset + i) * 3 + 1] = c.g;
      col[(offset + i) * 3 + 2] = c.b;
    }
    const index = part.geo.index;
    if (index) {
      for (let i = 0; i < index.count; i++) idx.push(offset + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) idx.push(offset + i);
    }
    offset += p.count;
    part.geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/**
 * Street lamp: octagonal pedestal and sleeve, tapered pole, swept gooseneck
 * arm, lamp housing with a warm lens, gold finial and crimson civic banners.
 * Arm and lens extend along local +x. Kept near 330 triangles for instancing.
 */
export function makeLampPoleGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const steel = 0x343b43;
  const steelLight = 0x444c55;
  const dark = 0x272c32;
  const gold = 0xd2b05c;
  cylPart(parts, 0.27, 0.36, 0.32, 8, steel, 0, 0.16, 0);
  cylPart(parts, 0.19, 0.24, 0.12, 6, steelLight, 0, 0.38, 0, 0, 0, true);
  cylPart(parts, 0.12, 0.17, 0.86, 6, steel, 0, 0.87, 0, 0, 0, true);
  cylPart(parts, 0.115, 0.12, 0.09, 6, dark, 0, 1.34, 0, 0, 0, true);
  cylPart(parts, 0.07, 0.115, 4.45, 6, steelLight, 0, 3.62, 0, 0, 0, true);
  cylPart(parts, 0.105, 0.105, 0.08, 6, dark, 0, 5.72, 0);
  const armCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 5.7, 0),
    new THREE.Vector3(0.24, 6.24, 0),
    new THREE.Vector3(1.0, 6.08, 0),
  );
  parts.push({ geo: new THREE.TubeGeometry(armCurve, 10, 0.05, 4, false), color: steel });
  cylPart(parts, 0.026, 0.032, 0.8, 4, steel, 0.31, 5.98, 0, 0, Math.PI * 0.36, true);
  // lamp housing with layered cap and a bright warm lens
  boxPart(parts, 0.66, 0.14, 0.32, dark, 1.2, 6.04, 0);
  boxPart(parts, 0.54, 0.06, 0.24, steelLight, 1.2, 6.13, 0);
  boxPart(parts, 0.5, 0.05, 0.21, 0xfff0c4, 1.2, 5.955, 0);
  // gold finial
  cylPart(parts, 0.005, 0.075, 0.32, 5, gold, 0, 5.95, 0);
  // civic banners hanging over the sidewalk, seated directly on the two dark brackets (z = 0)
  for (const y of [4.72, 3.24]) boxPart(parts, 0.58, 0.045, 0.05, dark, 0.44, y, 0);
  boxPart(parts, 0.54, 1.42, 0.035, 0xb0332a, 0.42, 3.98, 0);
  boxPart(parts, 0.54, 0.09, 0.045, gold, 0.42, 4.62, 0);
  boxPart(parts, 0.54, 0.09, 0.045, gold, 0.42, 3.34, 0);
  return mergeColoredParts(parts);
}

/** Raised tree pit: stone surround, recessed soil and parallel bronze grate bars. */
export function makeTreePitGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const stone = 0xc7bda9;
  const stoneDark = 0xb2a792;
  const soil = 0x5a4736;
  const bronze = 0x4c463d;
  const outer = 1.72;
  const inner = 0.98;
  const bar = (outer - inner) / 2;
  const mid = (outer + inner) / 4;
  for (const s of [-1, 1]) {
    boxPart(parts, outer, 0.11, bar, stone, 0, 0.055, s * mid);
    boxPart(parts, bar, 0.11, inner, stoneDark, s * mid, 0.055, 0);
    // corner posts catch light and outline the pit
    for (const t of [-1, 1]) boxPart(parts, 0.2, 0.13, 0.2, 0xc2b7a2, s * (mid + 0.02), 0.065, t * (mid + 0.02));
  }
  boxPart(parts, inner - 0.04, 0.045, inner - 0.04, soil, 0, 0.03, 0);
  for (let i = -2; i <= 2; i++) {
    boxPart(parts, inner - 0.12, 0.03, 0.055, bronze, 0, 0.076, i * 0.18);
  }
  boxPart(parts, 0.08, 0.032, inner - 0.1, bronze, 0, 0.08, 0);
  return mergeColoredParts(parts);
}

function buildBenchGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const wood = [0x9d6b43, 0x90603a, 0xa5754b, 0x8b5b37];
  const iron = 0x353b42;
  const ironLight = 0x4a515a;
  // seat slats
  for (let i = 0; i < 5; i++) {
    const z = -0.26 + i * 0.125;
    boxPart(parts, 1.98, 0.055, 0.105, wood[i % wood.length], 0, 0.47, z);
  }
  // backrest slats, gently reclined
  for (let i = 0; i < 4; i++) {
    const y = 0.62 + i * 0.14;
    const z = -0.34 - i * 0.035;
    boxPart(parts, 1.98, 0.11, 0.045, wood[(i + 1) % wood.length], 0, y, z, -0.12);
  }
  for (const x of [-0.86, 0, 0.86]) {
    // front leg and side seat rail
    boxPart(parts, 0.075, 0.45, 0.075, iron, x, 0.225, 0.24);
    boxPart(parts, 0.075, 0.82, 0.075, iron, x, 0.41, -0.32);
    boxPart(parts, 0.075, 0.07, 0.64, ironLight, x, 0.42, -0.04);
    boxPart(parts, 0.075, 0.06, 0.58, iron, x, 0.03, -0.03);
    boxPart(parts, 0.15, 0.045, 0.12, ironLight, x, 0.025, 0.25);
  }
  // armrests on the outer frames
  for (const x of [-0.86, 0.86]) {
    boxPart(parts, 0.085, 0.06, 0.66, ironLight, x, 0.72, -0.05);
    boxPart(parts, 0.07, 0.25, 0.07, iron, x, 0.595, 0.24);
    boxPart(parts, 0.085, 0.08, 0.45, iron, x, 0.52, -0.1);
  }
  return mergeColoredParts(parts);
}

function buildPlanterGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const stone = 0xc4b8a2;
  const stoneLight = 0xd3c8b3;
  const stoneDark = 0xa99d87;
  const soil = 0x5a4635;
  const leaves = [0x4f8558, 0x5f9866, 0x43744d, 0x6ba471];
  const leafLight = [0x7cb080, 0x88ba8a];
  const blooms = [0xe04f3c, 0xf2c65a, 0xf5eee0, 0xe8869d, 0xf09346];
  boxPart(parts, 2.5, 0.1, 1.04, stoneDark, 0, 0.05, 0);
  boxPart(parts, 2.34, 0.34, 0.88, stone, 0, 0.27, 0);
  boxPart(parts, 2.44, 0.09, 0.98, stoneLight, 0, 0.485, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxPart(parts, 0.16, 0.64, 0.16, stoneLight, sx * 1.13, 0.32, sz * 0.42);
      boxPart(parts, 0.21, 0.07, 0.21, stone, sx * 1.13, 0.665, sz * 0.42);
    }
    // recessed arch motif on the long sides
    boxPart(parts, 0.08, 0.26, 0.54, stoneDark, sx * 1.18, 0.29, 0);
  }
  boxPart(parts, 2.14, 0.07, 0.68, soil, 0, 0.535, 0);
  // low shrubs, flowers and grasses in a deterministic rhythm
  for (let i = 0; i < 6; i++) {
    const x = -0.95 + i * 0.38;
    const alt = i % 2 === 0 ? 1 : -1;
    const tone = leaves[(i + 1) % leaves.length];
    icoPart(parts, 0.34, i % 2 === 0 ? 1 : 0, tone, x, 0.7 + (i % 2) * 0.04, alt * 0.08, 1.08, 0.82, 0.96, i * 0.6);
    icoPart(parts, 0.2, 0, leafLight[i % leafLight.length], x + 0.14, 0.88 + (i % 2) * 0.05, -alt * 0.14, 1.1, 0.84, 1.0, i);
    const bloomCount = 2 + (i % 2);
    for (let b = 0; b < bloomCount; b++) {
      const bx = x + (b - (bloomCount - 1) / 2) * 0.15;
      const bz = alt * 0.1 + (b % 2 ? 0.12 : -0.1);
      const by = 1.0 + ((b + i) % 3) * 0.07;
      conePart(parts, 0.035, 0.34, 4, 0x4b7e52, bx, by - 0.11, bz);
      icoPart(parts, 0.105, 0, blooms[(i + b) % blooms.length], bx, by + 0.06, bz, 1.16, 0.86, 1.16);
      if (b % 2 === 0) icoPart(parts, 0.065, 0, blooms[(i + b + 2) % blooms.length], bx + 0.11, by + 0.02, bz + 0.06, 1, 0.8, 1);
    }
    // trailing greenery over the cap stones
    if (i % 2 === 0) icoPart(parts, 0.16, 0, leaves[(i + 2) % leaves.length], x + 0.08, 0.56, alt * 0.42, 1.25, 0.72, 0.9, i);
  }
  for (let i = 0; i < 6; i++) {
    const x = -1.0 + i * 0.4;
    conePart(parts, 0.07, 0.36, 4, leafLight[i % leafLight.length], x, 0.68, (i % 2 ? 0.28 : -0.28));
  }
  return mergeColoredParts(parts);
}

function buildBinGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const dark = 0x333b40;
  const body = 0x46605c;
  const panel = 0x2f3f3d;
  const gold = 0xd7b25a;
  // Stepped stone plinth + rim band ground the bin silhouette on the pavement.
  boxPart(parts, 0.62, 0.045, 0.54, 0x262b2f, 0, 0.012, 0);
  boxPart(parts, 0.64, 0.08, 0.56, 0x8e887c, 0, 0.04, 0);
  boxPart(parts, 0.54, 0.74, 0.46, body, 0, 0.45, 0);
  boxPart(parts, 0.4, 0.48, 0.02, panel, 0, 0.45, 0.238);
  boxPart(parts, 0.46, 0.05, 0.49, gold, 0, 0.8, 0);
  boxPart(parts, 0.62, 0.1, 0.54, dark, 0, 0.89, 0);
  boxPart(parts, 0.66, 0.045, 0.58, 0x454e55, 0, 0.955, 0);
  boxPart(parts, 0.68, 0.035, 0.60, 0x6d7b74, 0, 0.975, 0);
  // top slot, two collection doors, side carry handles and sorting label
  boxPart(parts, 0.38, 0.09, 0.05, 0x1d2225, 0, 0.66, 0.245);
  for (const sx of [-1, 1]) {
    boxPart(parts, 0.14, 0.14, 0.025, 0x536b66, sx * 0.1, 0.46, 0.25);
    boxPart(parts, 0.05, 0.025, 0.035, gold, sx * 0.1, 0.56, 0.255);
    boxPart(parts, 0.04, 0.16, 0.20, dark, sx * 0.285, 0.63, 0);
  }
  boxPart(parts, 0.18, 0.06, 0.03, 0x6f9f7a, 0, 0.26, 0.252);
  return mergeColoredParts(parts);
}

/** Shared vertex-coloured geometries for street benches, flower planters and bins. */
export function makeStreetPropGeometries(): Record<StreetPropKind, THREE.BufferGeometry> {
  return {
    bench: buildBenchGeometry(),
    planter: buildPlanterGeometry(),
    bin: buildBinGeometry(),
  };
}
