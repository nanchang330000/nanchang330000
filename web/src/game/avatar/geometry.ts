import * as THREE from 'three';
import { FACE_DPHI, FACE_DTH, FACE_PHI0, FACE_TH0, HEAD_RX, HEAD_RY, HEAD_RZ } from './constants';

/**
 * Soft rounded-oval anime campus face sculpt shared by head shell and face overlay.
 * Fuller mid-cheeks, shorter rounded chin, flatter facial plane and a tiny nose tip.
 */
export function sculptHeadPoint(nx: number, ny: number, nz: number, outOffset = 0): [number, number, number] {
  let x = nx;
  let y = ny;
  let z = nz;

  // Gentle high-crown cranium volume without stretching the face lengthwise.
  if (y > 0.25) {
    const c = (y - 0.25) / 0.75;
    y *= 1 + 0.03 * c * c;
  }

  // Rounded jaw taper (keeps chin soft rather than needle-pointed).
  if (y < 0.14) {
    const t = Math.min(1, (0.14 - y) / 1.14);
    x *= 1 - 0.20 * Math.pow(t, 1.7);
    if (y < -0.35 && z < 0) z *= 1 - 0.05 * t;
    // Slight vertical softening at the very bottom front so chin curve reads round.
    if (y < -0.80) y *= 1 - 0.05 * ((-y - 0.80) / 0.2) * Math.max(0, nz);
    const chinForward = Math.exp(-(((y + 0.78) * 4.8) ** 2)) * Math.exp(-((nx * 4.2) ** 2)) * Math.max(0, nz);
    z += chinForward * 0.016;
  }

  // Youthful cheek fullness ("ぷっくり" cheek volume) at mid-low cheek height.
  const cheek = Math.exp(-(((y + 0.13) * 3.8) ** 2)) * Math.exp(-(((Math.abs(nx) - 0.54) * 3.4) ** 2)) * Math.max(0, nz + 0.25);
  x *= 1 + cheek * 0.030;
  z *= 1 + cheek * 0.018;

  // Subtle facial plane flattening so eyes and blush read cleanly instead of wrapping a ball.
  if (nz > 0.25 && y > -0.62 && y < 0.38) {
    const fx = Math.exp(-((nx / 0.80) ** 4));
    const fy = Math.exp(-(((y + 0.10) / 0.52) ** 4));
    z -= 0.042 * ((nz - 0.25) / 0.75) * fx * fy;
  }

  // Tiny delicate nose tip bump.
  if (nz > 0.6 && y > -0.18 && y < 0.04) {
    const noseX = Math.exp(-((nx / 0.10) ** 2));
    const noseY = Math.exp(-(((y + 0.085) / 0.075) ** 2));
    z += noseX * noseY * 0.020;
  }

  return [x * HEAD_RX + nx * outOffset, y * HEAD_RY + ny * outOffset, z * HEAD_RZ + nz * outOffset];
}

function makeSculptedHeadGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 48, 36);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [px, py, pz] = sculptHeadPoint(pos.getX(i), pos.getY(i), pos.getZ(i), 0);
    pos.setXYZ(i, px, py, pz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makeSculptedFacePatchGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 40, 30, FACE_PHI0, FACE_DPHI, FACE_TH0, FACE_DTH);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [px, py, pz] = sculptHeadPoint(pos.getX(i), pos.getY(i), pos.getZ(i), 0.0022);
    pos.setXYZ(i, px, py, pz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Point on the hair-shell surface in head-local coordinates (theta from +Y, delta from +Z front). */
export function hairPointOnScalp(th: number, dl: number, scale = 1.065): [number, number, number] {
  const dx = Math.sin(th) * Math.sin(dl);
  const dy = Math.cos(th);
  const dz = Math.sin(th) * Math.cos(dl);
  const [px, py, pz] = sculptHeadPoint(dx, dy, dz, 0);
  return [px * scale, py * scale, pz * scale];
}

const HAIRLINE_KEYS: [number, number][] = [
  [0.0, 1.06],
  [0.55, 1.18],
  [1.0, 1.50],
  [1.35, 1.74],
  [1.75, 1.82],
  [2.35, 1.92],
  [Math.PI, 2.05],
];

function hairlineBottomTheta(a: number): number {
  for (let i = 1; i < HAIRLINE_KEYS.length; i++) {
    const [a1, t1] = HAIRLINE_KEYS[i];
    if (a <= a1) {
      const [a0, t0] = HAIRLINE_KEYS[i - 1];
      const u = (a - a0) / (a1 - a0);
      const s = (1 - Math.cos(Math.PI * u)) * 0.5;
      return t0 + (t1 - t0) * s;
    }
  }
  return HAIRLINE_KEYS[HAIRLINE_KEYS.length - 1][1];
}

/**
 * Full-coverage airy hair base shell: bottom hairline dips at temples and nape so no
 * bare skin wedges appear around ears or behind the neck. Includes an inward hem lip.
 */
function makeHairCapGeo(): THREE.BufferGeometry {
  const segPhi = 72;
  const segV = 20;
  const positions: number[] = [];
  const indices: number[] = [];
  const ringVerts = segPhi + 1;

  for (let j = 0; j <= segV; j++) {
    const v = j / segV;
    for (let i = 0; i <= segPhi; i++) {
      const dl = (i / segPhi) * Math.PI * 2 - Math.PI;
      const a = Math.abs(dl);
      const thMax = hairlineBottomTheta(a) + 0.018 * Math.cos(a * 20) * v * v;
      const th = Math.max(0.0005, thMax * v);
      const flare = 1 + 0.024 * v * v;
      const [x, y, z] = hairPointOnScalp(th, dl, 1.062 * flare);
      positions.push(x, y, z);
    }
  }
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segPhi; i++) {
      const a = j * ringVerts + i;
      const b = a + 1;
      const c = a + ringVerts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  // Inward hem lip along the bottom ring to close the shell rim cleanly.
  const lipStart = positions.length / 3;
  for (let i = 0; i <= segPhi; i++) {
    const dl = (i / segPhi) * Math.PI * 2 - Math.PI;
    const a = Math.abs(dl);
    const th = hairlineBottomTheta(a) - 0.025;
    const [x, y, z] = hairPointOnScalp(th, dl, 1.005);
    positions.push(x, y, z);
  }
  const bottomStart = segV * ringVerts;
  for (let i = 0; i < segPhi; i++) {
    indices.push(bottomStart + i, bottomStart + i + 1, lipStart + i, bottomStart + i + 1, lipStart + i + 1, lipStart + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

/**
 * Curved tapered hair strand ribbon with parallel-transport frames (zero Frenet twist).
 * `points` are head-local control points from root (buried in hair cap) to tip.
 */
export function makeRibbonLock(
  points: [number, number, number][],
  wRoot: number,
  thickRoot: number,
  segs = 12,
  flatRatio = 0.42,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const radial = 10;
  const ringVerts = radial + 1;
  const positions: number[] = [];
  const indices: number[] = [];

  let prevN: THREE.Vector3 | null = null;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const center = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    let normal: THREE.Vector3;
    if (!prevN) {
      normal = new THREE.Vector3(center.x, center.y * 0.25, center.z);
      if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
      normal.normalize();
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
      normal.normalize();
    } else {
      normal = prevN.clone().addScaledVector(tangent, -prevN.dot(tangent)).normalize();
    }
    prevN = normal;
    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();

    const rootRound = Math.min(1, 0.70 + (t / 0.12) * 0.30);
    const taper = 0.22 + 0.78 * Math.pow(Math.max(0, 1 - t), 0.78);
    const halfW = Math.max(0.0004, wRoot * 0.5 * taper * rootRound);
    const halfT = Math.max(0.0004, thickRoot * 0.5 * taper * rootRound * (1 + 0.12 * Math.sin(Math.PI * t)));

    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const sn = Math.sin(a);
      const nScale = (sn > 0 ? halfT * flatRatio : halfT * flatRatio * 0.72);
      const vx = center.x + binormal.x * Math.cos(a) * halfW + normal.x * sn * nScale;
      const vy = center.y + binormal.y * Math.cos(a) * halfW + normal.y * sn * nScale;
      const vz = center.z + binormal.z * Math.cos(a) * halfW + normal.z * sn * nScale;
      positions.push(vx, vy, vz);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * ringVerts + j;
      const b = a + 1;
      const c = a + ringVerts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Outward winding check against ring centers before non-indexed conversion.
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  let score = 0;
  for (let i = 1; i < segs; i += 2) {
    const cx = positions[i * ringVerts * 3];
    const cy = positions[i * ringVerts * 3 + 1];
    const cz = positions[i * ringVerts * 3 + 2];
    let mx = 0, my = 0, mz = 0;
    for (let j = 0; j < radial; j++) {
      const idx = i * ringVerts + j;
      mx += p.getX(idx) - cx; my += p.getY(idx) - cy; mz += p.getZ(idx) - cz;
      score += nrm.getX(idx) * (p.getX(idx) - cx) + nrm.getY(idx) * (p.getY(idx) - cy) + nrm.getZ(idx) * (p.getZ(idx) - cz);
    }
    void mx; void my; void mz;
  }
  if (score < 0) {
    const idxArr = geo.index!.array as Uint16Array | Uint32Array;
    for (let i = 0; i < idxArr.length; i += 3) {
      const tmp = idxArr[i + 1];
      idxArr[i + 1] = idxArr[i + 2];
      idxArr[i + 2] = tmp;
    }
    geo.index!.needsUpdate = true;
    geo.computeVertexNormals();
  }

  // Average seam normals so radial wrap has no shading seam.
  const na = geo.attributes.normal;
  for (let i = 0; i <= segs; i++) {
    const i0 = i * ringVerts;
    const i1 = i * ringVerts + radial;
    const nx = (na.getX(i0) + na.getX(i1)) * 0.5;
    const ny = (na.getY(i0) + na.getY(i1)) * 0.5;
    const nz = (na.getZ(i0) + na.getZ(i1)) * 0.5;
    const len = Math.hypot(nx, ny, nz) || 1;
    na.setXYZ(i0, nx / len, ny / len, nz / len);
    na.setXYZ(i1, nx / len, ny / len, nz / len);
  }
  const out = geo.toNonIndexed();
  geo.dispose();
  return out;
}

/** Torso lathe radius interpolated at world-space y (used to seat collars & straps flush). */
const TORSO_PROFILE: [number, number][] = [
  [0.862, 0.142], [0.872, 0.141], [0.905, 0.138], [0.955, 0.133], [1.045, 0.144],
  [1.125, 0.157], [1.205, 0.166], [1.272, 0.174], [1.312, 0.168], [1.352, 0.134], [1.382, 0.074], [1.400, 0.05],
];
export function torsoRadiusAtY(y: number): number {
  for (let i = 1; i < TORSO_PROFILE.length; i++) {
    const [y1, r1] = TORSO_PROFILE[i];
    if (y <= y1) {
      const [y0, r0] = TORSO_PROFILE[i - 1];
      const t = (y - y0) / Math.max(1e-5, y1 - y0);
      return r0 + (r1 - r0) * Math.min(1, Math.max(0, t));
    }
  }
  return 0.05;
}

function pushTri(arr: number[], a: number[], b: number[], c: number[]): void {
  arr.push(...a, ...b, ...c);
}

/**
 * Parametric sailor collar hugging the torso shoulder & chest surface:
 * square back flap + two front V lapels with crisp stripe inlays flush on the cloth.
 */
export function makeSailorCollarGeos(): { base: THREE.BufferGeometry; stripe: THREE.BufferGeometry } {
  const baseArr: number[] = [];
  const stripeArr: number[] = [];
  const squashZ = 0.70;

  const frontZ = (x: number, y: number): number => {
    const r = torsoRadiusAtY(y);
    const k = 1 - (x / Math.max(0.01, r)) ** 2;
    return Math.sqrt(Math.max(0, k)) * r * squashZ;
  };

  const emitQuad = (target: number[], a: number[], b: number[], c: number[], d: number[], refZ: number): void => {
    const tris: [number[], number[], number[]][] = [[a, b, c], [b, d, c]];
    for (const [p0, p1, p2] of tris) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nz * refZ >= 0) target.push(...p0, ...p1, ...p2);
      else target.push(...p0, ...p2, ...p1);
    }
  };

  // Two front V lapels lying flush on chest surface (extra offset keeps stripes proud without gaps)
  for (const sx of [-1, 1]) {
    const A = [sx * 0.046, 1.378];          // inner neck (x, y)
    const B = [sx * 0.150, 1.336];          // outer shoulder corner (x, y)
    const D = [sx * 0.0025, 1.256];         // V apex
    const C = [sx * 0.118, 1.290];          // outer lower chest
    const nu = 12, nv = 24;
    const pt = (u: number, v: number, off: number): number[] => {
      const topX = A[0] + (B[0] - A[0]) * u;
      const topY = A[1] + (B[1] - A[1]) * u;
      const botX = D[0] + (C[0] - D[0]) * u;
      const botY = D[1] + (C[1] - D[1]) * u;
      const x = topX + (botX - topX) * v;
      const y = topY + (botY - topY) * v;
      return [x, y, frontZ(x, y) + off];
    };
    const inStripe = (vm: number): boolean => (vm >= 0.74 && vm <= 0.785) || (vm >= 0.83 && vm <= 0.875);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const u0 = i / nu, u1 = (i + 1) / nu;
        const v0 = j / nv, v1 = (j + 1) / nv;
        const stripe = inStripe((v0 + v1) * 0.5);
        const off = stripe ? 0.0064 : 0.0050;
        emitQuad(stripe ? stripeArr : baseArr, pt(u0, v0, off), pt(u1, v0, off), pt(u0, v1, off), pt(u1, v1, off), 1);
      }
    }
  }

  // Square sailor back flap: inner neck arc -> straight square bottom edge flush on back surface
  const backSurfaceZ = (x: number, y: number): number => -frontZ(x, y) - 0.0045;
  const na = 28, nv = 24;
  const backPt = (u: number, v: number, off: number): number[] => {
    const ang = (Math.PI - 0.82) + u * 1.64;
    const ix = Math.sin(ang) * 0.074;
    const iz = Math.cos(ang) * 0.057;
    const iy = 1.378;
    const bx = -0.136 + u * 0.272;
    const by = 1.288;
    const x = ix + (bx - ix) * v;
    const y = iy + (by - iy) * v;
    const zLin = iz + (-0.128 - iz) * v;
    const z = Math.min(zLin, backSurfaceZ(x, y)) - off;
    return [x, y, z];
  };
  const inBackStripe = (vm: number): boolean => (vm >= 0.74 && vm <= 0.785) || (vm >= 0.83 && vm <= 0.875);
  for (let i = 0; i < na; i++) {
    for (let j = 0; j < nv; j++) {
      const u0 = i / na, u1 = (i + 1) / na;
      const v0 = j / nv, v1 = (j + 1) / nv;
      const stripe = inBackStripe((v0 + v1) * 0.5);
      const off = stripe ? 0.0014 : 0.0;
      emitQuad(stripe ? stripeArr : baseArr, backPt(u0, v0, off), backPt(u1, v0, off), backPt(u0, v1, off), backPt(u1, v1, off), -1);
    }
  }

  const make = (arr: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    return g;
  };
  return { base: make(baseArr), stripe: make(stripeArr) };
}

/**
 * Knife-pleated JK skirt panels split into 3 vertex-color buckets so pleat ridges,
 * folds and recessed valleys read crisply under any lighting. Waist at y=0, hem at y=-height.
 */
export function makePleatedSkirtGeos(
  topR: number,
  botR: number,
  height: number,
  pleats = 20,
  squash = 0.78,
): { outer: THREE.BufferGeometry; fold: THREE.BufferGeometry; valley: THREE.BufferGeometry } {
  const rings = [0, 0.28, 0.62, 1];
  const offsets: [number, number][] = [
    [0.0, 0],
    [0.34, 0],
    [0.50, 1],
    [0.84, 1],
    [1.0, 0],
  ];
  const buckets: number[][] = [[], [], []];
  const totalSamples = pleats * 4;

  const ringPoint = (rIdx: number, s: number): [number, number, number] => {
    const t = rings[rIdx];
    const baseR = topR + (botR - topR) * Math.pow(t, 1.12);
    const sWrap = ((s % totalSamples) + totalSamples) % totalSamples;
    const p = Math.floor(sWrap / 4);
    const k = sWrap % 4;
    const frac = p + offsets[k][0];
    const valleyAmt = offsets[k][1];
    const ang = (frac / pleats) * Math.PI * 2;
    const depth = (0.004 + 0.020 * t) * valleyAmt;
    const rad = baseR - depth;
    return [Math.sin(ang) * rad, -height * t, Math.cos(ang) * rad * squash];
  };

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < totalSamples; s++) {
      const k = s % 4;
      // k=0 -> outer flat pleat face (bucket 0); k=1,3 -> slanted folds (bucket 1); k=2 -> valley (bucket 2).
      const bucket = buckets[k === 0 ? 0 : k === 2 ? 2 : 1];
      const a = ringPoint(r, s);
      const b = ringPoint(r, s + 1);
      const c = ringPoint(r + 1, s);
      const d = ringPoint(r + 1, s + 1);
      bucket.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  }
  const build = (arr: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    return g;
  };
  return { outer: build(buckets[0]), fold: build(buckets[1]), valley: build(buckets[2]) };
}

function makeTrapezoidGeo(topW: number, botW: number, h: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-topW / 2, h / 2);
  s.lineTo(topW / 2, h / 2);
  s.lineTo(botW / 2, -h / 2);
  s.quadraticCurveTo(0, -h / 2 - 0.004, -botW / 2, -h / 2);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -thick / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeBowLoopGeo(side: -1 | 1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.010);
  s.quadraticCurveTo(side * 0.026, 0.034, side * 0.050, 0.032);
  s.quadraticCurveTo(side * 0.060, 0.006, side * 0.052, -0.028);
  s.quadraticCurveTo(side * 0.026, -0.026, 0, -0.010);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.0045,
    bevelSize: 0.004,
    bevelSegments: 3,
    steps: 1,
  });
  geo.translate(0, 0, -0.006);
  geo.computeVertexNormals();
  return geo;
}

function makeRoundedBoxExtrude(w: number, h: number, d: number, r: number, bevel = 0.014): THREE.BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.008, d - bevel * 2),
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 10,
  });
  geo.translate(0, 0, -(d - bevel * 2) / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeStarGeo(outerR: number, innerR: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Open-top tapered limb: flat open ring at y=0, rounded cap at y=-len (no double-cap joint rings). */
function makeOpenTopLimb(rTop: number, rBot: number, len: number, radialSegs = 24, midBulge = 0): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const capSegs = 6;
  for (let i = 0; i <= capSegs; i++) {
    const a = (Math.PI / 2) * (i / capSegs);
    pts.push(new THREE.Vector2(Math.sin(a) * rBot, -len + rBot * (1 - Math.cos(a))));
  }
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    const r = rBot + (rTop - rBot) * t + midBulge * Math.sin(Math.PI * t);
    pts.push(new THREE.Vector2(r, -len + len * t));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth tapered limb lathe from y=0 (top joint) down to y=-len (bottom rounded cap). */
function makeTaperedLimb(rTop: number, rBot: number, len: number, radialSegs = 24, midBulge = 0): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const capSegs = 6;
  for (let i = 0; i <= capSegs; i++) {
    const a = (Math.PI / 2) * (i / capSegs);
    pts.push(new THREE.Vector2(Math.sin(a) * rBot, -len + rBot * (1 - Math.cos(a))));
  }
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    const r = rBot + (rTop - rBot) * t + midBulge * Math.sin(Math.PI * t);
    pts.push(new THREE.Vector2(r, -len + len * t));
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = (Math.PI / 2) * (i / capSegs);
    pts.push(new THREE.Vector2(Math.cos(a) * rTop, rTop * Math.sin(a)));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/** Shoe footprint layer geometry with local bottom at y=0 and top at height+2*bevel. */
function makeShoeLayerGeo(wScale: number, lScale: number, height: number, bevel: number): THREE.BufferGeometry {
  const raw: [number, number][] = [
    [0, -0.070], [0.024, -0.069], [0.036, -0.056], [0.039, -0.026],
    [0.042, 0.008], [0.047, 0.052], [0.045, 0.096], [0.033, 0.131],
    [0.015, 0.143], [0, 0.145],
    [-0.015, 0.143], [-0.033, 0.131], [-0.045, 0.096], [-0.047, 0.052],
    [-0.042, 0.008], [-0.039, -0.026], [-0.036, -0.056], [-0.024, -0.069],
  ];
  const curve = new THREE.CatmullRomCurve3(raw.map(([x, y]) => new THREE.Vector3(x * wScale, y * lScale, 0)), true);
  const pts = curve.getPoints(56).map((p) => new THREE.Vector2(p.x, p.y));
  const shape = new THREE.Shape(pts);
  const depth = Math.max(0.004, height);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 3,
    steps: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox!.min.y, 0);
  geo.computeVertexNormals();
  return geo;
}

export function richHairHex(hex: string): string {
  const lower = hex.toLowerCase();
  if (lower === '#3a2a22') return '#201d26';
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.14) return '#201d26';
  if (hsl.s > 0.12) {
    c.setHSL(hsl.h, Math.min(0.80, hsl.s * 1.10), Math.max(0.16, hsl.l * 0.94));
    return '#' + c.getHexString();
  }
  return hex;
}

export const G = {
  sphere: new THREE.SphereGeometry(1, 22, 16),
  headSphere: makeSculptedHeadGeo(),
  facePatch: makeSculptedFacePatchGeo(),
  box: new THREE.BoxGeometry(1, 1, 1),

  // Tailored knit-vest torso (waist taper + clean shoulder slope, sits over pleated skirt waistband).
  torso: new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.141, 0.872),
      new THREE.Vector2(0.138, 0.905),
      new THREE.Vector2(0.133, 0.955),
      new THREE.Vector2(0.144, 1.045),
      new THREE.Vector2(0.157, 1.125),
      new THREE.Vector2(0.166, 1.205),
      new THREE.Vector2(0.174, 1.272),
      new THREE.Vector2(0.168, 1.312),
      new THREE.Vector2(0.134, 1.352),
      new THREE.Vector2(0.074, 1.382),
    ],
    48,
  ),
  waistBand: new THREE.CylinderGeometry(0.147, 0.149, 0.030, 48, 1, true),
  neckTrim: new THREE.TorusGeometry(0.066, 0.012, 12, 32),
  neck: new THREE.CylinderGeometry(0.044, 0.049, 0.115, 20),
  sailorBack: makeTrapezoidGeo(0.112, 0.228, 0.130, 0.011),
  sailorFront: makeTrapezoidGeo(0.068, 0.038, 0.142, 0.010),
  sailorStripe: new THREE.BoxGeometry(0.19, 0.008, 0.004),
  bowLoopL: makeBowLoopGeo(-1),
  bowLoopR: makeBowLoopGeo(1),
  bowTail: makeTrapezoidGeo(0.024, 0.032, 0.072, 0.008),

  // Hair
  hairCap: makeHairCapGeo(),
  ribbonTail: makeRibbonLock([[0, 0, 0], [0.007, -0.06, -0.010], [0.011, -0.118, -0.016]], 0.032, 0.012, 8, 0.72),
  crownTuft: makeRibbonLock([[0, 0, 0], [0.012, 0.028, 0.006], [0.036, 0.040, -0.002]], 0.024, 0.012, 8, 0.5),
  hairTie: new THREE.TorusGeometry(0.044, 0.012, 10, 24),
  scrunchie: new THREE.TorusGeometry(0.048, 0.019, 10, 22),

  // Slender uniform sleeves & shirt cuffs
  upperArm: makeOpenTopLimb(0.050, 0.042, 0.250, 24, 0.002),
  forearm: makeOpenTopLimb(0.040, 0.031, 0.228, 24, 0.0015),
  cuff: new THREE.CylinderGeometry(0.035, 0.033, 0.024, 22, 1, true),
  shirtCuff: new THREE.CylinderGeometry(0.031, 0.030, 0.014, 22, 1, true),
  hand: new THREE.SphereGeometry(1, 18, 14),

  // Legs, socks & loafers (sole bottom anchored at SOLE_FROM_KNEE = -0.41 from knee pivot)
  thighSkin: makeOpenTopLimb(0.071, 0.047, 0.40, 28, 0.003),
  thighPants: makeOpenTopLimb(0.073, 0.055, 0.39, 24, 0.004),
  calfSkin: makeOpenTopLimb(0.047, 0.033, 0.345, 26, 0.005),
  calfPants: makeOpenTopLimb(0.054, 0.042, 0.305, 24, 0.004),
  sockLong: makeOpenTopLimb(0.0505, 0.0365, 0.315, 26, 0.004),
  sockShort: new THREE.CylinderGeometry(0.039, 0.036, 0.062, 22, 1, false),
  sockBand: new THREE.CylinderGeometry(0.0528, 0.0524, 0.009, 28, 1, true),

  shoeOutsole: makeShoeLayerGeo(1.0, 1.0, 0.009, 0.003),
  shoeWelt: makeShoeLayerGeo(0.97, 0.99, 0.006, 0.0025),
  shoeBody: makeShoeLayerGeo(0.92, 0.96, 0.026, 0.012),

  // Backpack & tote
  packMain: makeRoundedBoxExtrude(0.226, 0.292, 0.090, 0.042, 0.015),
  packFlap: makeRoundedBoxExtrude(0.232, 0.092, 0.096, 0.034, 0.013),
  packFrontPocket: makeRoundedBoxExtrude(0.162, 0.112, 0.030, 0.022, 0.009),
  packSidePocket: makeRoundedBoxExtrude(0.028, 0.098, 0.058, 0.013, 0.007),
  packBottom: makeRoundedBoxExtrude(0.230, 0.044, 0.094, 0.020, 0.009),
  packBuckle: new THREE.BoxGeometry(0.020, 0.024, 0.008),
  packStrapR: makeRibbonLock([
    [0.0, 0.24, -0.118], [0.008, 0.276, -0.048], [0.016, 0.272, 0.036],
    [0.020, 0.205, 0.098], [0.020, 0.095, 0.112], [0.014, -0.030, 0.104],
  ], 0.022, 0.014, 14, 0.75),
  packStrapL: makeRibbonLock([
    [0.0, 0.24, -0.118], [-0.008, 0.276, -0.048], [-0.016, 0.272, 0.036],
    [-0.020, 0.205, 0.098], [-0.020, 0.095, 0.112], [-0.014, -0.030, 0.104],
  ], 0.022, 0.014, 14, 0.75),
  handle: new THREE.TorusGeometry(0.034, 0.0075, 8, 20, Math.PI),
  starCharm: makeStarGeo(0.024, 0.010, 0.009),
  toteBody: makeRoundedBoxExtrude(0.064, 0.215, 0.205, 0.022, 0.008),

  // Accessories
  headband: new THREE.TorusGeometry(0.174, 0.014, 10, 28, Math.PI),
  cupRing: new THREE.TorusGeometry(0.052, 0.011, 10, 22),
  capCrown: new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, 1.32),
  capBrim: new THREE.CylinderGeometry(0.170, 0.180, 0.012, 28, 1, false, -0.88, 1.76),
  beretBody: new THREE.SphereGeometry(0.178, 32, 18),
  beretBand: new THREE.TorusGeometry(0.152, 0.010, 8, 28),
  lensFrame: new THREE.TorusGeometry(0.042, 0.0055, 8, 28),
  roundLensFrame: new THREE.TorusGeometry(0.045, 0.0042, 8, 28),
  maskBody: new THREE.CylinderGeometry(0.166, 0.166, 0.090, 24, 1, true, -0.58, 1.16),
  maskLoopR: makeRibbonLock([[0.088, -0.016, 0.14], [0.14, -0.006, 0.086], [0.158, 0.008, 0.016]], 0.007, 0.007, 8, 1),
  maskLoopL: makeRibbonLock([[-0.088, -0.016, 0.14], [-0.14, -0.006, 0.086], [-0.158, 0.008, 0.016]], 0.007, 0.007, 8, 1),
  scarfTail: makeRibbonLock([[0, 0, 0], [0.004, -0.10, 0.016], [0.010, -0.20, 0.012]], 0.052, 0.022, 10),
};

