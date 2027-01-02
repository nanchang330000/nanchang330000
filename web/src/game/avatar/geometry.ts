import * as THREE from 'three';
import { FACE_DPHI, FACE_DTH, FACE_PHI0, FACE_TH0, HEAD_RX, HEAD_RY, HEAD_RZ } from './constants';

function makeTaperedTube(
  points: [number, number, number][],
  radii: number[],
  tubularSegs: number,
  radialSegs: number,
  flattenZ = 1,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false);
  const pos = geo.attributes.position;
  const ringVerts = radialSegs + 1;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    const f = t * (radii.length - 1);
    const lo = Math.floor(f);
    const hi = Math.min(radii.length - 1, lo + 1);
    const r = radii[lo] + (radii[hi] - radii[lo]) * (f - lo);
    for (let j = 0; j < ringVerts; j++) {
      const idx = i * ringVerts + j;
      const dx = pos.getX(idx) - center.x;
      const dy = pos.getY(idx) - center.y;
      const dz = pos.getZ(idx) - center.z;
      pos.setXYZ(idx, center.x + dx * r, center.y + dy * r, center.z + dz * r * flattenZ);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared East Asian oval / tapered-chin sculpting function.
 * Used for both the head mesh and the face overlay patch so they conform 1:1.
 */
export function sculptHeadPoint(nx: number, ny: number, nz: number, outOffset = 0): [number, number, number] {
  let x = nx;
  let y = ny;
  let z = nz;

  // Slightly fuller high cranium ("高颅顶")
  if (y > 0.22) {
    const c = (y - 0.22) / 0.78;
    y *= 1 + 0.045 * c * c;
  }

  // Graceful cheekbone & jaw taper to a small rounded chin ("鹅蛋瓜子脸")
  if (y < 0.06) {
    const t = Math.min(1, (0.06 - y) / 1.06);
    const jawTaper = 1 - 0.27 * Math.pow(t, 1.55);
    x *= jawTaper;
    if (y < -0.48 && z < 0.2) z *= 0.94;
    // Slight soft chin projection in front
    const chinForward = Math.exp(-(((y + 0.78) * 4.5) ** 2)) * Math.exp(-((nx * 3.8) ** 2)) * Math.max(0, nz);
    z += chinForward * 0.025;
  }

  // Subtle soft cheek volume for youthful freshness
  const cheek = Math.exp(-(((y + 0.08) * 4.2) ** 2)) * Math.exp(-(((Math.abs(nx) - 0.56) * 4.0) ** 2)) * Math.max(0, nz + 0.1);
  x *= 1 + cheek * 0.022;
  z *= 1 + cheek * 0.015;

  // Subtle delicate nose bridge & tip in front profile
  if (nz > 0.65 && y > -0.26 && y < 0.20) {
    const noseX = Math.exp(-((nx / 0.115) ** 2));
    const noseY = Math.exp(-(((y + 0.085) / 0.18) ** 2));
    const tipBoost = Math.exp(-(((y + 0.16) / 0.075) ** 2)) * 0.45;
    z += noseX * (noseY * 0.042 + noseX * tipBoost * 0.032) * (nz - 0.65) / 0.35;
  }

  const px = x * HEAD_RX + nx * outOffset;
  const py = y * HEAD_RY + ny * outOffset;
  const pz = z * HEAD_RZ + nz * outOffset;
  return [px, py, pz];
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
  const geo = new THREE.SphereGeometry(1, 36, 28, FACE_PHI0, FACE_DPHI, FACE_TH0, FACE_DTH);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [px, py, pz] = sculptHeadPoint(pos.getX(i), pos.getY(i), pos.getZ(i), 0.0022);
    pos.setXYZ(i, px, py, pz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makeHairEllipsoid(
  rxScale: number,
  ryScale: number,
  rzScale: number,
  phiStart: number,
  phiLength: number,
  thetaStart: number,
  thetaLength: number,
  widthSegs = 40,
  heightSegs = 24,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, widthSegs, heightSegs, phiStart, phiLength, thetaStart, thetaLength);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    // Match high-crown head contour slightly inflated so hair sits light & airy without clipping.
    let lift = 1;
    if (ny > 0.22) lift += 0.045 * ((ny - 0.22) / 0.78) ** 2;
    pos.setXYZ(i, nx * HEAD_RX * rxScale, ny * HEAD_RY * ryScale * lift, nz * HEAD_RZ * rzScale);
  }
  pos.needsUpdate = true;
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

/** Smooth tapered limb capsule/sleeve lathe. */
function makeTaperedLimb(rTop: number, rBot: number, len: number, radialSegs = 22): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const capSegs = 6;
  for (let i = 0; i <= capSegs; i++) {
    const a = (Math.PI / 2) * (i / capSegs);
    pts.push(new THREE.Vector2(Math.sin(a) * rBot, -len + rBot * (1 - Math.cos(a))));
  }
  pts.push(new THREE.Vector2((rTop + rBot) * 0.505, -len * 0.5));
  for (let i = 0; i <= capSegs; i++) {
    const a = (Math.PI / 2) * (i / capSegs);
    pts.push(new THREE.Vector2(Math.cos(a) * rTop, rTop * Math.sin(a)));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Map default 'ink' (#3a2a22 warm brown) to cool jet-black ink (#17191f) for authentic East Asian hair.
 * Keep chestnut/flax/wine/silver rich and saturated instead of washing out under ACES.
 */
export function richHairHex(hex: string): string {
  const lower = hex.toLowerCase();
  if (lower === '#3a2a22') return '#17191f';
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.14) {
    return '#17191f';
  }
  // Gently deepen mid-tone dye shades so they stay rich under sunlight & rim light
  if (hsl.s > 0.12) {
    c.setHSL(hsl.h, Math.min(0.82, hsl.s * 1.12), Math.max(0.14, hsl.l * 0.88));
    return '#' + c.getHexString();
  }
  return hex;
}

export const G = {
  sphere: new THREE.SphereGeometry(1, 22, 16),
  headSphere: makeSculptedHeadGeo(),
  facePatch: makeSculptedFacePatchGeo(),
  box: new THREE.BoxGeometry(1, 1, 1),

  // Slender tailored campus jacket torso (clear waist curve & upright crisp shoulders)
  torso: new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.142, 0.728),
      new THREE.Vector2(0.178, 0.742),
      new THREE.Vector2(0.174, 0.800),
      new THREE.Vector2(0.160, 0.880),
      new THREE.Vector2(0.152, 0.950),
      new THREE.Vector2(0.164, 1.070),
      new THREE.Vector2(0.176, 1.180),
      new THREE.Vector2(0.188, 1.260),
      new THREE.Vector2(0.196, 1.310),
      new THREE.Vector2(0.162, 1.350),
      new THREE.Vector2(0.095, 1.390),
    ],
    48,
  ),
  hemBand: new THREE.CylinderGeometry(0.177, 0.179, 0.036, 48, 1, true),
  collar: new THREE.TorusGeometry(0.098, 0.022, 12, 36),
  standCollar: new THREE.CylinderGeometry(0.092, 0.098, 0.044, 36, 1, true),
  hoodRoll: new THREE.TorusGeometry(0.114, 0.028, 12, 28, Math.PI * 1.12),
  hoodCowl: makeRoundedBoxExtrude(0.195, 0.105, 0.068, 0.038, 0.016),
  neck: new THREE.CylinderGeometry(0.054, 0.062, 0.15, 20),

  // High-crown skull-hugging hair shells matched to HEAD_RX/RY/RZ
  hairCap: makeHairEllipsoid(1.075, 1.07, 1.075, 0, Math.PI * 2, 0, 1.18, 44, 24),
  hairShell: makeHairEllipsoid(1.065, 1.055, 1.065, Math.PI / 2 + 0.94, Math.PI * 2 - 1.88, 0, 2.28, 46, 28),
  // Light, feathered airy strands
  bangLock: makeTaperedTube(
    [[0, 0.022, 0], [0, -0.026, 0.016], [0, -0.072, 0.008]],
    [0.038, 0.028, 0.009],
    12,
    10,
    0.42,
  ),
  wispLock: makeTaperedTube(
    [[0, 0.018, 0], [0.003, -0.038, 0.012], [0.006, -0.095, 0.006]],
    [0.022, 0.015, 0.005],
    10,
    8,
    0.44,
  ),
  backLock: makeTaperedTube(
    [[0, 0.04, 0], [0, -0.035, -0.008], [0, -0.105, -0.018]],
    [0.054, 0.044, 0.018],
    12,
    10,
    0.50,
  ),
  sideLock: makeTaperedTube(
    [[0, 0.024, 0], [0.002, -0.052, 0.008], [-0.005, -0.135, 0.014]],
    [0.036, 0.026, 0.009],
    12,
    10,
    0.46,
  ),
  bobLock: makeTaperedTube(
    [[0, 0.03, 0], [0, -0.08, 0.004], [0, -0.185, -0.018]],
    [0.056, 0.050, 0.024],
    14,
    10,
    0.52,
  ),
  ribbonTail: makeTaperedTube(
    [[0, 0, 0], [0.008, -0.09, -0.016], [0.014, -0.18, -0.022]],
    [0.012, 0.015, 0.008],
    10,
    6,
    0.32,
  ),
  // Discreet tiny crown feather tuft (no antenna ahoge)
  crownTuft: makeTaperedTube(
    [[0, 0, 0], [0.010, 0.024, 0.008], [0.026, 0.032, 0.004]],
    [0.013, 0.010, 0.004],
    8,
    6,
    0.55,
  ),
  ponytail: makeTaperedTube(
    [
      [0, 0, 0],
      [0, 0.036, -0.052],
      [0, -0.025, -0.118],
      [0, -0.145, -0.138],
      [0, -0.285, -0.112],
      [0, -0.375, -0.075],
    ],
    [0.044, 0.062, 0.070, 0.060, 0.040, 0.012],
    22,
    14,
  ),
  hairTie: new THREE.TorusGeometry(0.052, 0.014, 10, 24),

  // Slender sleeves & arms
  upperArm: makeTaperedLimb(0.056, 0.048, 0.255, 20),
  sleeveBand: new THREE.CylinderGeometry(0.055, 0.052, 0.020, 20, 1, true),
  forearm: makeTaperedLimb(0.046, 0.036, 0.240, 20),
  cuff: new THREE.CylinderGeometry(0.042, 0.038, 0.028, 20, 1, true),

  // Long slender straight-tapered legs
  thigh: makeTaperedLimb(0.074, 0.060, 0.39, 22),
  calf: makeTaperedLimb(0.058, 0.045, 0.35, 22),
  sock: new THREE.CylinderGeometry(0.048, 0.046, 0.048, 20, 1, true),

  // Sleek narrow canvas/low-top white sneakers (width ~0.114, length ~0.245, sole ~0.032)
  shoeUpper: new THREE.CapsuleGeometry(0.050, 0.125, 10, 20),
  shoeMidsole: new THREE.CapsuleGeometry(0.055, 0.132, 8, 20),
  shoeSole: new THREE.CapsuleGeometry(0.057, 0.134, 8, 20),

  // Minimalist slim college backpack (width 0.24, height 0.31, depth 0.095)
  packMain: makeRoundedBoxExtrude(0.24, 0.31, 0.092, 0.044, 0.016),
  packFlap: makeRoundedBoxExtrude(0.246, 0.096, 0.098, 0.036, 0.014),
  packFrontPocket: makeRoundedBoxExtrude(0.175, 0.122, 0.034, 0.024, 0.010),
  packSidePocket: makeRoundedBoxExtrude(0.030, 0.105, 0.062, 0.014, 0.008),
  packBottom: makeRoundedBoxExtrude(0.244, 0.048, 0.096, 0.022, 0.010),
  packStrapR: makeTaperedTube(
    [
      [0.0, 0.24, -0.118],
      [0.008, 0.278, -0.048],
      [0.016, 0.274, 0.036],
      [0.020, 0.205, 0.098],
      [0.020, 0.095, 0.112],
      [0.014, -0.030, 0.104],
    ],
    [0.011, 0.010, 0.0095, 0.009, 0.009, 0.0085],
    18,
    8,
    0.65,
  ),
  packStrapL: makeTaperedTube(
    [
      [0.0, 0.24, -0.118],
      [-0.008, 0.278, -0.048],
      [-0.016, 0.274, 0.036],
      [-0.020, 0.205, 0.098],
      [-0.020, 0.095, 0.112],
      [-0.014, -0.030, 0.104],
    ],
    [0.011, 0.010, 0.0095, 0.009, 0.009, 0.0085],
    18,
    8,
    0.65,
  ),
  handle: new THREE.TorusGeometry(0.036, 0.0085, 8, 20, Math.PI),
  starCharm: makeStarGeo(0.026, 0.011, 0.010),

  // Scaled accessories matched to new head (0.168 x 0.194 x 0.174) & collar
  headband: new THREE.TorusGeometry(0.184, 0.016, 10, 28, Math.PI),
  cupRing: new THREE.TorusGeometry(0.056, 0.012, 10, 22),
  capCrown: makeHairEllipsoid(1.11, 1.09, 1.11, 0, Math.PI * 2, 0, 1.32, 36, 18),
  capBrim: new THREE.CylinderGeometry(0.178, 0.188, 0.014, 28, 1, false, -0.88, 1.76),
  lensFrame: new THREE.TorusGeometry(0.046, 0.0068, 8, 24),
  maskBody: new THREE.CylinderGeometry(0.176, 0.176, 0.094, 24, 1, true, -0.58, 1.16),
  maskLoopR: makeTaperedTube(
    [[0.094, -0.018, 0.148], [0.148, -0.008, 0.092], [0.168, 0.008, 0.018]],
    [0.0046, 0.0044, 0.0044],
    10,
    6,
  ),
  maskLoopL: makeTaperedTube(
    [[-0.094, -0.018, 0.148], [-0.148, -0.008, 0.092], [-0.168, 0.008, 0.018]],
    [0.0046, 0.0044, 0.0044],
    10,
    6,
  ),
  scarfTail: makeTaperedTube(
    [[0, 0, 0], [0.005, -0.11, 0.018], [0.010, -0.22, 0.012]],
    [0.028, 0.031, 0.027],
    10,
    8,
  ),
};
