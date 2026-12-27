import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  genderBuild, hairColor as hairColorOf, headScale, heightScale, normalizeAppearance,
  pantsColor as pantsColorOf, skinColor as skinColorOf, type AvatarAppearance,
} from './appearance';
import { buildVrmRig, SEATED_LEG_DROP_M, seatedLegAngles, variantForAppearance, type VrmRigHandle } from './vrmAvatar';
import type { TimeOfDay } from './timeOfDay';

export const DEFAULT_PRIMARY = '#0f7a6a';
export const DEFAULT_ACCENT = '#f2c14e';
const DEFAULT_PATTERN = 'band';

export const AVATAR_ACCESSORIES = [
  'hat', 'beret', 'hairclip', 'glasses', 'roundGlasses', 'pack', 'tote', 'mask', 'headphones', 'scarf',
] as const;
export type AvatarAccessory = (typeof AVATAR_ACCESSORIES)[number];

/** Default outfit accessories when an older save has no accessories field. */
export function accessorySet(list: readonly string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const id of list ?? ['pack']) {
    if ((AVATAR_ACCESSORIES as readonly string[]).includes(id)) out.add(id);
  }
  return out;
}

const SHOE_UPPER = 0xf5f2ec;
const SHOE_MID = 0xffffff;
const SHOE_SOLE = 0xb8a388;
const CREAM = 0xf2ece1;
const DARK = 0x22252b;
const STRAP_DARK = 0x262d3a;
const STAR_RED = 0xc8402e;
const STAR_GOLD = 0xf2c14e;

// ~4.8-head-ratio youthful Chinese campus silhouette (HIP fixed at 0.80 for vehicle mounts).
const HIP = 0.80;
const HEAD_PIVOT = 1.41;
const HEAD_Y = 1.63;
const TORSO_SQUASH = 0.72;

// Graceful East Asian oval / "瓜子脸" head semi-axes (height ~0.388m, total height ~1.86m).
const HEAD_RX = 0.168;
const HEAD_RY = 0.194;
const HEAD_RZ = 0.174;

// Front spherical parameter range for the sculpted face overlay.
const FACE_PHI0 = Math.PI / 2 - 0.92;
const FACE_DPHI = 1.84;
const FACE_TH0 = 0.82;
const FACE_DTH = 1.56;
const FACE_W = 768;
const FACE_H = Math.round((FACE_W * FACE_DTH) / FACE_DPHI);

// Leg joint offsets chosen so shoe soles rest cleanly at y = 0.00.
const KNEE_OFFSET = -0.39;
const SOLE_FROM_KNEE = -0.41;

export type AvatarMount = 'none' | 'ebike' | 'bike' | 'car' | 'passenger_two' | 'passenger_car' | 'bench';

export const CAR_SEAT_LATERAL = 0.30;

/** Forward vehicle offset so the saddle/seat lands under the rider's hips. */
export function seatOffsetForVehicle(kind: string): number {
  return kind === 'car' ? 0.22 : 0.24;
}

/** Avatar root Y offset for each vehicle mount so hips rest on the seat and feet stay clear of the floor. */
export function rideHeightForVehicle(kind: string, hs = 1): number {
  if (kind === 'car' || kind === 'passenger_car') return Math.max(0.24, 1.02 - 0.685 * hs);
  if (kind === 'passenger_two') return Math.max(0.2, 0.96 - 0.685 * hs);
  if (kind === 'bike') return Math.max(0.22, 1.04 - 0.685 * hs);
  return Math.max(0.2, 1.00 - 0.685 * hs);
}

export interface Avatar {
  group: THREE.Group;
  pose(time: number, anim: string, seatedOrMount: boolean | AvatarMount, skipPhysics?: boolean, seatHeight?: number): void;
  /** Returns true if updated in-place without reloading the VRM mesh. */
  updateLook?(
    primary?: THREE.ColorRepresentation,
    accent?: THREE.ColorRepresentation,
    options?: { accessories?: readonly string[]; appearance?: AvatarAppearance },
  ): boolean;
  setTimeOfDay?(tod: TimeOfDay): void;
  dispose(): void;
}

/**
 * Adds a restrained Half-Lambert wrap lift and soft Fresnel rim light to a MeshStandardMaterial.
 * Optional hair sheen creates a silky upper-crown highlight without turning dark hair gray.
 */
function applySoftRimAndWrap(
  mat: THREE.MeshStandardMaterial,
  opts: {
    rimColor: THREE.ColorRepresentation;
    rimStrength: number;
    wrapBoost: number;
    cacheKey: string;
    rimMix?: number;
    hairSheen?: number;
  },
): THREE.MeshStandardMaterial {
  const rc = new THREE.Color(opts.rimColor);
  const rimVec = `vec3(${rc.r.toFixed(3)}, ${rc.g.toFixed(3)}, ${rc.b.toFixed(3)})`;
  const rs = opts.rimStrength.toFixed(3);
  const wb = opts.wrapBoost.toFixed(3);
  const rm = (opts.rimMix ?? 0.55).toFixed(3);
  const hs = (opts.hairSheen ?? 0).toFixed(3);
  mat.customProgramCacheKey = () => opts.cacheKey;
  mat.onBeforeCompile = (shader) => {
    const sheenBlock = opts.hairSheen
      ? `
    float _sheen = pow( max( 0.0, dot( _n, normalize( vec3( 0.10, 0.80, 0.58 ) ) ) ), 18.0 );
    float _sheenMask = smoothstep( 0.10, 0.55, _n.y ) * smoothstep( 0.15, 0.85, _ndv );
    outgoingLight += ${rimVec} * _sheen * _sheenMask * ${hs};`
      : '';
    const inject = `
  {
    vec3 _n = normalize( normal );
    vec3 _v = normalize( geometryViewDir );
    float _wrap = pow( max( 0.0, dot( _n, normalize( vec3( 0.22, 0.72, 0.45 ) ) ) * 0.5 + 0.5 ), 1.55 );
    outgoingLight += diffuseColor.rgb * _wrap * ${wb};
    float _ndv = clamp( dot( _n, _v ), 0.0, 1.0 );
    float _rim = pow( 1.0 - _ndv, 3.0 );
    float _rimMask = smoothstep( -0.35, 0.75, _n.y ) * 0.55 + 0.45;
    vec3 _rimTint = mix( diffuseColor.rgb, ${rimVec}, ${rm} );
    outgoingLight += _rimTint * _rim * _rimMask * ${rs};${sheenBlock}
  }
  #include <opaque_fragment>`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', inject);
  };
  return mat;
}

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
function sculptHeadPoint(nx: number, ny: number, nz: number, outOffset = 0): [number, number, number] {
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
function richHairHex(hex: string): string {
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

const G = {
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

// Material tiers: skin, cloth, deep silky ink hair (cool moonlight rim!), leather, metal.
const skinMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.0 }),
  { rimColor: 0xffe9d8, rimStrength: 0.18, wrapBoost: 0.09, cacheKey: 'avatar-skin-rim-v2' },
);
const clothMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0 }),
  { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.06, cacheKey: 'avatar-cloth-rim-v2' },
);
const hairMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 }),
  {
    rimColor: 0x8fa4c8,
    rimStrength: 0.20,
    wrapBoost: 0.025,
    rimMix: 0.86,
    hairSheen: 0.16,
    cacheKey: 'avatar-hair-rim-v2',
  },
);
const leatherMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.05 }),
  { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.05, cacheKey: 'avatar-leather-rim-v2' },
);
const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.68 });

interface Placement {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): void {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

class Assembly {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, p: Placement = {}): this {
    const g = geo.clone();
    const [x, y, z] = p.pos ?? [0, 0, 0];
    const [rx, ry, rz] = p.rot ?? [0, 0, 0];
    const [sx, sy, sz] = p.scale ?? [1, 1, 1];
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz),
      ),
    );
    tint(g, color);
    this.parts.push(g);
    return this;
  }

  rod(a: [number, number, number], b: [number, number, number], rA: number, rB: number, color: THREE.ColorRepresentation): this {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(rB, rA, len, 10);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    tint(g, color);
    this.parts.push(g);
    return this;
  }

  get empty(): boolean {
    return this.parts.length === 0;
  }

  build(): THREE.BufferGeometry {
    const normalized = this.parts.map((src) => {
      const g = src.index ? src.toNonIndexed() : src;
      if (!g.attributes.normal) g.computeVertexNormals();
      g.deleteAttribute('uv');
      return g;
    });
    const merged = mergeGeometries(normalized, false);
    for (const g of normalized) g.dispose();
    for (const g of this.parts) {
      if (!normalized.includes(g)) g.dispose();
    }
    this.parts = [];
    if (!merged) throw new Error('avatar assembly merge failed');
    return merged;
  }
}

function shadeHex(color: THREE.ColorRepresentation, f: number): string {
  return '#' + new THREE.Color(color).multiplyScalar(f).getHexString();
}

/** Restrained, crisp campus uniform texture with fine tailoring lines and refined badges. */
function paintUniform(pattern: string, primary: string, accent: string): HTMLCanvasElement {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  if (pattern === 'stripe') {
    ctx.globalAlpha = 0.86;
    ctx.fillRect(0, H * 0.48, W, H * 0.032);
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, H * 0.54, W, H * 0.012);
  } else if (pattern === 'chevron') {
    ctx.globalAlpha = 0.86;
    ctx.lineJoin = 'miter';
    ctx.lineWidth = H * 0.044;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.30);
    ctx.lineTo(W / 2, H * 0.41);
    ctx.lineTo(W, H * 0.30);
    ctx.stroke();
    ctx.lineWidth = H * 0.016;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.38);
    ctx.lineTo(W / 2, H * 0.49);
    ctx.lineTo(W, H * 0.38);
    ctx.stroke();
  } else if (pattern === 'wave') {
    const waves: [number, number, number, number][] = [
      [0.44, 0.03, 0.020, 0.84],
      [0.52, 0.025, 0.010, 0.62],
    ];
    for (const [base, amp, thick, alpha] of waves) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const x = (i / 64) * W;
        const y = H * (base + amp * Math.sin((2 * Math.PI * 2 * x) / W) - thick / 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = 64; i >= 0; i--) {
        const x = (i / 64) * W;
        const y = H * (base + amp * Math.sin((2 * Math.PI * 2 * x) / W) + thick / 2);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (pattern === 'grid') {
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 6;
    for (let k = 0; k <= 8; k++) {
      const x = (k / 8) * W;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let k = 1; k < 6; k++) {
      const y = (k / 6) * H;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (pattern === 'dots') {
    ctx.globalAlpha = 0.78;
    const cols = 8;
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / cols) * W;
        if (x < -16 || x > W + 16) continue;
        ctx.beginPath();
        ctx.arc(x, ((r + 0.5) / rows) * H, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'leaf') {
    const cols = 6;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / cols) * W;
        if (x < -20 || x > W + 20) continue;
        ctx.save();
        ctx.translate(x, ((r + 0.5) / rows) * H);
        ctx.rotate((r + c) % 2 ? 0.7 : -0.7);
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (pattern === 'wing') {
    ctx.globalAlpha = 0.88;
    const cx = W / 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 6, H * 0.32);
      ctx.bezierCurveTo(cx + side * W * 0.08, H * 0.25, cx + side * W * 0.16, H * 0.26, cx + side * W * 0.23, H * 0.34);
      ctx.bezierCurveTo(cx + side * W * 0.16, H * 0.33, cx + side * W * 0.08, H * 0.34, cx + side * 6, H * 0.37);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Refined slim 'band' piping
    ctx.globalAlpha = 0.88;
    ctx.fillRect(0, H * 0.34, W, H * 0.044);
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, H * 0.405, W, H * 0.011);
  }
  ctx.restore();

  const vertical = ctx.createLinearGradient(0, 0, 0, H);
  vertical.addColorStop(0, 'rgba(255,255,255,0.09)');
  vertical.addColorStop(0.5, 'rgba(255,255,255,0)');
  vertical.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = vertical;
  ctx.fillRect(0, 0, W, H);

  // Clean subtle slanted welt pockets
  ctx.save();
  ctx.strokeStyle = shadeHex(primary, 0.72);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(W * 0.5 + side * W * 0.075, H * 0.66);
    ctx.lineTo(W * 0.5 + side * W * 0.135, H * 0.78);
    ctx.stroke();
  }
  ctx.restore();

  // Slim crisp front zipper placket
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.fillRect(W / 2 - 2.5, H * 0.04, 5, H * 0.90);
  ctx.fillStyle = '#f2ede4';
  ctx.fillRect(W / 2 - 1.1, H * 0.04, 2.2, H * 0.90);

  // Tasteful small left-chest emblem ('昌')
  const bx = W * 0.562;
  const by = H * 0.235;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(bx, by, 17.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shadeHex(accent, 0.72);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, by, 17.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = shadeHex(primary, 0.45);
  ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('昌', bx, by + 1);

  // Refined back center '南昌' crest
  const drawBackEmblem = (cx: number): void => {
    ctx.save();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.78;
    ctx.fillRect(cx - 58, H * 0.20, 116, 4);
    ctx.globalAlpha = 0.45;
    ctx.fillRect(cx - 38, H * 0.215, 76, 2.5);
    ctx.globalAlpha = 1;

    const sy = H * 0.39;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.arc(cx, sy, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, sy, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('南昌', cx, sy + 1);

    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.74;
    ctx.fillRect(cx - 48, H * 0.76, 96, 4);
    ctx.restore();
  };
  drawBackEmblem(0);
  drawBackEmblem(W);

  return canvas;
}

/**
 * Refined East Asian youthful facial features:
 * - Graceful almond / phoenix eyes (1.45:1) with clean sclera, upper eyelid crease & crisp wing liner
 * - Deep ink-to-tea-brown gradient irises with restrained sparkling highlights
 * - Delicate distant-mountain eyebrows visible cleanly through airy bangs
 * - Minimal nose tip hint & soft petal-rose smile lip
 * - Barely-there airbrushed peach cheek mist
 */
function paintFace(hairHex: string, blink = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  const browColor = shadeHex(hairHex, 1.05);

  const at = (nx: number, ny: number): [number, number] => {
    const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));
    const phi = Math.atan2(nz, -nx);
    const th = Math.acos(Math.min(1, Math.max(-1, ny)));
    return [((phi - FACE_PHI0) / FACE_DPHI) * FACE_W, ((th - FACE_TH0) / FACE_DTH) * FACE_H];
  };

  // Warm subtle peach blush mist for healthy youthful skin
  for (const side of [-1, 1]) {
    const [bx, by] = at(side * 0.42, -0.18);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1.38, 0.58);
    const blush = ctx.createRadialGradient(0, 0, 2, 0, 0, 62);
    blush.addColorStop(0, 'rgba(242,138,128,0.28)');
    blush.addColorStop(0.55, 'rgba(242,148,136,0.12)');
    blush.addColorStop(1, 'rgba(242,148,136,0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Minimalist delicate nose shadow & tip highlight
  const [nx, ny] = at(0, -0.165);
  ctx.fillStyle = 'rgba(170,110,88,0.34)';
  ctx.beginPath();
  ctx.ellipse(nx, ny + 4, 6.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,248,242,0.40)';
  ctx.beginPath();
  ctx.ellipse(nx, ny - 6, 3.8, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gentle soft petal-rose smile lip
  const [mx, my] = at(0, -0.39);
  ctx.save();
  const lipGrad = ctx.createRadialGradient(mx, my + 8, 2, mx, my + 8, 32);
  lipGrad.addColorStop(0, 'rgba(218,116,112,0.48)');
  lipGrad.addColorStop(1, 'rgba(218,116,112,0)');
  ctx.fillStyle = lipGrad;
  ctx.beginPath();
  ctx.ellipse(mx, my + 8, 32, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(182,88,84,0.92)';
  ctx.lineWidth = 5.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mx - 31, my - 3);
  ctx.quadraticCurveTo(mx - 12, my + 12, mx, my + 9);
  ctx.quadraticCurveTo(mx + 12, my + 12, mx + 31, my - 3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(216,118,114,0.48)';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(mx - 16, my - 5);
  ctx.quadraticCurveTo(mx, my - 11, mx + 16, my - 5);
  ctx.stroke();
  ctx.restore();

  // Expressive luminous Chinese almond / phoenix eyes (readable both close-up and third-person)
  for (const side of [-1, 1]) {
    const [ex, ey] = at(side * 0.305, 0.025);
    if (blink) {
      ctx.strokeStyle = '#181418';
      ctx.lineWidth = 8.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 56, ey + 9);
      ctx.quadraticCurveTo(ex, ey + 24, ex + side * 60, ey + 2);
      ctx.stroke();
    } else {
      ctx.save();
      const eyePath = () => {
        ctx.beginPath();
        ctx.moveTo(ex - side * 56, ey + 10);
        ctx.bezierCurveTo(ex - side * 24, ey - 46, ex + side * 32, ey - 47, ex + side * 62, ey - 10);
        ctx.bezierCurveTo(ex + side * 32, ey + 34, ex - side * 24, ey + 36, ex - side * 56, ey + 10);
        ctx.closePath();
      };

      eyePath();
      ctx.fillStyle = '#fcfaf8';
      ctx.fill();

      ctx.save();
      eyePath();
      ctx.clip();

      const lidShadow = ctx.createLinearGradient(ex, ey - 40, ex, ey + 4);
      lidShadow.addColorStop(0, 'rgba(72,58,68,0.26)');
      lidShadow.addColorStop(1, 'rgba(72,58,68,0)');
      ctx.fillStyle = lidShadow;
      ctx.fillRect(ex - 72, ey - 48, 144, 54);

      const ix = ex + side * 2;
      const iy = ey - 1;
      const irisGrad = ctx.createLinearGradient(ix, iy - 38, ix, iy + 38);
      irisGrad.addColorStop(0, '#0e1017');
      irisGrad.addColorStop(0.36, '#1a1820');
      irisGrad.addColorStop(0.72, '#4f3528');
      irisGrad.addColorStop(1, '#8c5e42');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, 35.5, 38.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(12,13,18,0.75)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(ix, iy, 35.5, 38.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#0b0c12';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, 16.5, 19.0, 0, 0, Math.PI * 2);
      ctx.fill();

      const lowerGlow = ctx.createRadialGradient(ix, iy + 24, 2, ix, iy + 24, 24);
      lowerGlow.addColorStop(0, 'rgba(232,196,162,0.42)');
      lowerGlow.addColorStop(1, 'rgba(232,196,162,0)');
      ctx.fillStyle = lowerGlow;
      ctx.beginPath();
      ctx.arc(ix, iy + 24, 24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.beginPath();
      ctx.ellipse(ix - 11.5, iy - 13.5, 10.5, 8.5, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath();
      ctx.arc(ix + 11.5, iy + 12.5, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#141418';
      ctx.lineWidth = 10.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 56, ey + 9);
      ctx.bezierCurveTo(ex - side * 24, ey - 46, ex + side * 32, ey - 47, ex + side * 62, ey - 10);
      ctx.stroke();

      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(ex + side * 60, ey - 9);
      ctx.quadraticCurveTo(ex + side * 70, ey - 16, ex + side * 76, ey - 24);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(42,32,34,0.34)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ex + side * 50, ey + 6);
      ctx.quadraticCurveTo(ex + side * 16, ey + 29, ex - side * 24, ey + 24);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130,92,82,0.38)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ex - side * 42, ey - 18);
      ctx.quadraticCurveTo(ex + side * 4, ey - 58, ex + side * 54, ey - 28);
      ctx.stroke();
      ctx.restore();
    }

    // Slender arched eyebrows clearly legible under parted airy bangs
    ctx.strokeStyle = browColor;
    ctx.lineWidth = 7.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - side * 48, ey - 68);
    ctx.quadraticCurveTo(ex + side * 4, ey - 86, ex + side * 58, ey - 68);
    ctx.stroke();
  }
  return canvas;
}

const faceMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
function getFaceMaterial(hairHex: string, blink = false): THREE.MeshStandardMaterial {
  const key = `v2|${hairHex}|${blink ? 'b' : 'o'}`;
  let material = faceMaterialCache.get(key);
  if (!material) {
    const tex = new THREE.CanvasTexture(paintFace(hairHex, blink));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    material = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.0,
    });
    faceMaterialCache.set(key, material);
  }
  return material;
}

const uniformTextureCache = new Map<string, THREE.CanvasTexture>();
function getUniformTexture(primary: string, accent: string, pattern: string): THREE.CanvasTexture {
  const key = `v2|${pattern}|${primary}|${accent}`;
  let tex = uniformTextureCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(paintUniform(pattern, primary, accent));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    uniformTextureCache.set(key, tex);
  }
  return tex;
}

export function createAvatar(
  primary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
  accent: THREE.ColorRepresentation = DEFAULT_ACCENT,
  pattern: string = DEFAULT_PATTERN,
  options: {
    accessories?: readonly string[];
    appearance?: AvatarAppearance;
    useVrm?: boolean;
    onStatus?: (status: 'loading' | 'ready' | 'error') => void;
  } = {},
): Avatar {
  const acc = accessorySet(options.accessories);
  const look = normalizeAppearance(options.appearance);
  const useVrm = options.useVrm !== false;
  const hasHat = acc.has('hat');
  const hasGlasses = acc.has('glasses');
  const hasPack = acc.has('pack');
  const hasMask = acc.has('mask');
  const hasHeadphones = acc.has('headphones');
  const hasScarf = acc.has('scarf');
  const skinColor = skinColorOf(look.skin);
  const skinShade = new THREE.Color(skinColor).multiplyScalar(0.95);
  const hairHex = richHairHex(hairColorOf(look.hairColor));
  const pantsHex = pantsColorOf(look.pants);

  // Remap genderBuild proportionally from appearance.ts to the new slim 4.8-head frame.
  const rawBuild = genderBuild(look.gender);
  const build = {
    shoulderX: 0.205 * (rawBuild.shoulderX / 0.362),
    hipX: 0.094 * (rawBuild.hipX / 0.158),
    torsoScaleX: rawBuild.torsoScaleX,
  };

  const group = new THREE.Group();
  // Keep procedural fallback inside its own scaled sub-group so VRM height scaling is not doubled.
  const fallbackGroup = new THREE.Group();
  fallbackGroup.scale.setScalar(heightScale(look.height));
  // Keep the procedural body visible while the VRM rig downloads/parses so the character
  // never pops in late; it is hidden the moment the VRM rig is ready.
  group.add(fallbackGroup);
  const owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  const primaryHex = '#' + new THREE.Color(primary).getHexString();
  const accentHex = '#' + new THREE.Color(accent).getHexString();
  const primaryShade = new THREE.Color(primary).multiplyScalar(0.84);
  const accentShade = new THREE.Color(accent).multiplyScalar(0.76);

  const upper = new THREE.Group();
  upper.position.y = HIP;
  fallbackGroup.add(upper);
  const U = (y: number): number => y - HIP;

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    parent.add(mesh);
    return mesh;
  };

  // Tailored slim torso
  const torsoMat = applySoftRimAndWrap(
    new THREE.MeshStandardMaterial({
      map: getUniformTexture(primaryHex, accentHex, pattern),
      roughness: 0.88,
      metalness: 0.0,
    }),
    { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.06, cacheKey: 'avatar-torso-rim-v2' },
  );
  owned.push(torsoMat);
  const torso = addMesh(G.torso, torsoMat, upper);
  torso.position.y = -HIP;
  torso.rotation.y = Math.PI;
  torso.scale.z = TORSO_SQUASH;
  torso.scale.x = build.torsoScaleX;

  const body = new Assembly();
  const bodySkin = new Assembly();
  const bodyMetal = new Assembly();

  body.add(G.hemBand, accent, { pos: [0, U(0.752), 0], scale: [1, 1, TORSO_SQUASH] });
  // Refined zip stand-up collar & light tucked hood cowl
  body.add(G.standCollar, primaryShade, { pos: [0, U(1.388), 0.004], scale: [1, 1, 0.90] });
  body.add(G.collar, accent, { pos: [0, U(1.374), 0.006], rot: [Math.PI / 2, 0, 0], scale: [1.0, 0.92, 0.78] });
  body.add(G.hoodRoll, primaryShade, { pos: [0, U(1.356), -0.016], rot: [Math.PI * 0.44, 0, Math.PI * 0.94], scale: [1.0, 0.88, 0.82] });
  body.add(G.hoodCowl, primaryShade, { pos: [0, U(1.318), -0.132], rot: [0.34, 0, 0], scale: [0.95, 0.88, 0.88] });
  // Delicate zipper pull at center collar
  bodyMetal.add(G.box, CREAM, { pos: [0, U(1.362), 0.118], rot: [-0.22, 0, 0], scale: [0.012, 0.028, 0.009] });
  bodyMetal.add(G.sphere, STAR_GOLD, { pos: [0, U(1.374), 0.115], scale: [0.008, 0.008, 0.008] });

  // Clear, slender visible neck line above the collar
  bodySkin.add(G.neck, skinShade, { pos: [0, U(1.418), 0] });

  let scarfTailPivot: THREE.Group | null = null;
  if (hasScarf) {
    body.add(G.collar, '#b83c32', { pos: [0, U(1.382), 0.008], rot: [Math.PI / 2, 0, 0], scale: [1.14, 1.06, 1.38] });
    scarfTailPivot = new THREE.Group();
    scarfTailPivot.position.set(0.088, U(1.335), 0.125);
    upper.add(scarfTailPivot);
    const tailAsm = new Assembly();
    tailAsm.add(G.scarfTail, '#b83c32', { pos: [0, 0, 0], scale: [1.0, 1.0, 0.56] });
    tailAsm.add(G.box, accent, { pos: [0.010, -0.17, 0.012], scale: [0.062, 0.020, 0.032] });
    for (const fx of [-0.018, 0, 0.018]) {
      tailAsm.add(G.sphere, accent, { pos: [0.010 + fx, -0.224, 0.011], scale: [0.006, 0.018, 0.006] });
    }
    const tailGeo = tailAsm.build();
    owned.push(tailGeo);
    addMesh(tailGeo, clothMat, scarfTailPivot);
  }

  const bodyGeo = body.build();
  owned.push(bodyGeo);
  const bodyMesh = addMesh(bodyGeo, clothMat, upper);
  bodyMesh.scale.x = build.torsoScaleX;

  const bodySkinGeo = bodySkin.build();
  owned.push(bodySkinGeo);
  addMesh(bodySkinGeo, skinMat, upper);

  if (!bodyMetal.empty) {
    const bmGeo = bodyMetal.build();
    owned.push(bmGeo);
    const bmMesh = addMesh(bmGeo, metalMat, upper);
    bmMesh.scale.x = build.torsoScaleX;
  }

  // Minimalist slim square college backpack hugging the back closely
  let packGroup: THREE.Group | null = null;
  let charmPivot: THREE.Group | null = null;
  if (hasPack) {
    packGroup = new THREE.Group();
    packGroup.scale.x = build.torsoScaleX;
    upper.add(packGroup);
    const pack = new Assembly();
    const packLeather = new Assembly();
    const packMetal = new Assembly();
    const pz = -0.175;
    pack.add(G.packMain, '#3b4554', { pos: [0, U(1.115), pz] });
    pack.add(G.packFlap, '#2f3846', { pos: [0, U(1.225), pz - 0.006] });
    packLeather.add(G.packBottom, accentShade, { pos: [0, U(0.985), pz] });
    pack.add(G.packFrontPocket, '#333d4b', { pos: [0, U(1.052), pz - 0.056] });
    packMetal.add(G.box, CREAM, { pos: [0, U(1.096), pz - 0.074], scale: [0.125, 0.009, 0.010] });
    packMetal.add(G.box, CREAM, { pos: [0, U(1.182), pz - 0.056], scale: [0.032, 0.022, 0.014] });
    packMetal.add(G.box, STAR_GOLD, { pos: [0, U(1.182), pz - 0.064], scale: [0.020, 0.007, 0.008] });
    for (const sx of [-1, 1]) {
      pack.add(G.packSidePocket, '#2d3542', { pos: [sx * 0.126, U(1.055), pz + 0.006] });
      packLeather.add(sx > 0 ? G.packStrapR : G.packStrapL, STRAP_DARK, { pos: [sx * 0.122, U(1.035), -0.002] });
    }
    packLeather.add(G.handle, '#222832', { pos: [0, U(1.276), pz + 0.004] });

    const packGeo = pack.build();
    owned.push(packGeo);
    addMesh(packGeo, clothMat, packGroup);

    const plGeo = packLeather.build();
    owned.push(plGeo);
    addMesh(plGeo, leatherMat, packGroup);

    const pmGeo = packMetal.build();
    owned.push(pmGeo);
    addMesh(pmGeo, metalMat, packGroup);

    // Subtle red-gold star charm hanging from right side
    charmPivot = new THREE.Group();
    charmPivot.position.set(0.126, U(1.148), pz - 0.026);
    packGroup.add(charmPivot);
    const charmAsm = new Assembly();
    charmAsm.rod([0, 0, 0], [0, -0.036, 0], 0.0035, 0.0035, CREAM);
    charmAsm.add(G.starCharm, STAR_RED, { pos: [0, -0.058, 0] });
    charmAsm.add(G.starCharm, STAR_GOLD, { pos: [0, -0.058, -0.003], scale: [0.64, 0.64, 1.25] });
    const charmGeo = charmAsm.build();
    owned.push(charmGeo);
    addMesh(charmGeo, metalMat, charmPivot);
  }

  // Slender arms nested smoothly into the shoulder slope
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (build.shoulderX - 0.018), U(1.292), 0);
    upper.add(shoulder);
    const upperArm = new Assembly();
    upperArm.add(G.sphere, primary, { pos: [-side * 0.010, 0, 0], scale: [0.058, 0.056, 0.056] });
    upperArm.add(G.upperArm, primary, { pos: [0, 0, 0] });
    upperArm.add(G.sleeveBand, accent, { pos: [0, -0.068, 0] });
    const upperGeo = upperArm.build();
    owned.push(upperGeo);
    addMesh(upperGeo, clothMat, shoulder);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.255, 0);
    shoulder.add(elbow);
    const fore = new Assembly();
    fore.add(G.sphere, primary, { scale: [0.047, 0.047, 0.047] });
    fore.add(G.forearm, primary, { pos: [0, 0, 0] });
    fore.add(G.cuff, accent, { pos: [0, -0.222, 0] });
    const foreGeo = fore.build();
    owned.push(foreGeo);
    addMesh(foreGeo, clothMat, elbow);

    // Slender delicate hand with thumb contour
    const hand = new Assembly();
    hand.add(G.sphere, skinColor, { pos: [0, -0.278, 0.005], scale: [0.033, 0.046, 0.039] });
    hand.add(G.sphere, skinShade, { pos: [-side * 0.022, -0.268, 0.026], rot: [0.42, 0, side * 0.35], scale: [0.013, 0.024, 0.015] });
    const handGeo = hand.build();
    owned.push(handGeo);
    addMesh(handGeo, skinMat, elbow);

    return { shoulder, elbow };
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // Long slender straight-tapered legs + narrow low-top white sneakers
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * build.hipX, HIP, 0);
    fallbackGroup.add(hip);
    const thigh = new Assembly();
    thigh.add(G.thigh, pantsHex, { pos: [0, 0, 0] });
    thigh.add(G.box, accent, { pos: [side * 0.068, -0.185, 0], scale: [0.009, 0.25, 0.022] });
    const thighGeo = thigh.build();
    owned.push(thighGeo);
    addMesh(thighGeo, clothMat, hip);

    const knee = new THREE.Group();
    knee.position.set(0, KNEE_OFFSET, 0);
    hip.add(knee);
    const calf = new Assembly();
    calf.add(G.sphere, pantsHex, { scale: [0.059, 0.059, 0.059] });
    calf.add(G.calf, pantsHex, { pos: [0, 0, 0] });
    calf.add(G.box, accent, { pos: [side * 0.052, -0.17, 0], scale: [0.008, 0.22, 0.020] });
    calf.add(G.sock, SHOE_UPPER, { pos: [0, -0.342, 0] });
    const calfGeo = calf.build();
    owned.push(calfGeo);
    addMesh(calfGeo, clothMat, knee);

    // Narrow sleek low-top white sneaker (layered flat sole bottom at y = 0.00)
    const shoe = new Assembly();
    shoe.add(G.shoeUpper, SHOE_UPPER, { pos: [0, SOLE_FROM_KNEE + 0.050, 0.048], rot: [Math.PI / 2, 0, 0] });
    shoe.add(G.sphere, SHOE_MID, { pos: [0, SOLE_FROM_KNEE + 0.038, 0.118], rot: [-0.22, 0, 0], scale: [0.048, 0.030, 0.044] });
    shoe.add(G.box, accent, { pos: [side * 0.050, SOLE_FROM_KNEE + 0.042, 0.042], rot: [0.10, 0, 0], scale: [0.007, 0.012, 0.085] });
    shoe.add(G.shoeMidsole, SHOE_MID, { pos: [0, SOLE_FROM_KNEE + 0.022, 0.048], rot: [Math.PI / 2, 0, 0], scale: [1.0, 1.0, 0.24] });
    shoe.add(G.shoeSole, SHOE_SOLE, { pos: [0, SOLE_FROM_KNEE + 0.011, 0.048], rot: [Math.PI / 2, 0, 0], scale: [1.02, 1.01, 0.20] });
    shoe.add(G.box, accentShade, { pos: [0, SOLE_FROM_KNEE + 0.070, -0.024], rot: [0.25, 0, 0], scale: [0.016, 0.026, 0.008] });
    const shoeGeo = shoe.build();
    owned.push(shoeGeo);
    addMesh(shoeGeo, leatherMat, knee);

    return { hip, knee };
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // Sculpted East Asian head
  const head = new THREE.Group();
  head.position.set(0, U(HEAD_PIVOT), 0);
  head.scale.set(...headScale(look.headShape));
  upper.add(head);
  const H = (y: number): number => y - HEAD_PIVOT;
  const hc = H(HEAD_Y);

  const headSkin = new Assembly();
  const headHair = new Assembly();
  const headAcc = new Assembly();
  const headMetal = new Assembly();

  headSkin.add(G.headSphere, skinColor, { pos: [0, hc, 0] });
  // Delicate tucked small ears
  for (const sx of [-1, 1]) {
    headSkin.add(G.sphere, skinShade, {
      pos: [sx * (HEAD_RX - 0.005), hc - 0.012, -0.006],
      rot: [0, -sx * 0.14, 0],
      scale: [0.022, 0.044, 0.028],
    });
  }

  // High-crown silky hair base shell
  headHair.add(G.hairCap, hairHex, { pos: [0, hc + 0.012, -0.006] });
  headHair.add(G.hairShell, hairHex, { pos: [0, hc + 0.006, -0.008] });

  const lockStrand = (
    geo: THREE.BufferGeometry,
    delta: number,
    theta: number,
    sx: number,
    sy: number,
    sz: number,
    rScale = 1.01,
    tilt = 0,
  ): void => {
    const dir = new THREE.Vector3(
      Math.sin(delta) * Math.sin(theta),
      Math.cos(theta),
      Math.cos(delta) * Math.sin(theta),
    );
    const [px, py, pz] = sculptHeadPoint(dir.x, dir.y, dir.z, 0);
    const pos = new THREE.Vector3(px * rScale, hc + py * rScale, pz * rScale);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const e = new THREE.Euler().setFromQuaternion(q);
    headHair.add(geo, hairHex, { pos: [pos.x, pos.y, pos.z], rot: [e.x + tilt, e.y, e.z], scale: [sx, sy, sz] });
  };

  // Parted airy bangs gently draping over upper forehead + slender temple locks framing cheeks
  lockStrand(G.bangLock, -0.34, 0.86, 1.32, 1.18, 0.92, 1.03, -0.06);
  lockStrand(G.bangLock, 0.30, 0.86, 1.28, 1.16, 0.92, 1.03, -0.06);
  lockStrand(G.wispLock, -0.10, 0.84, 1.12, 1.08, 0.84, 1.04, -0.08);
  lockStrand(G.wispLock, 0.14, 0.85, 1.08, 1.04, 0.84, 1.04, -0.08);
  lockStrand(G.bangLock, -0.62, 0.92, 1.22, 1.18, 0.92, 1.02, -0.04);
  lockStrand(G.bangLock, 0.60, 0.92, 1.22, 1.18, 0.92, 1.02, -0.04);
  lockStrand(G.sideLock, -0.84, 1.18, 1.08, 1.06, 0.94, 1.01);
  lockStrand(G.sideLock, 0.84, 1.18, 1.08, 1.06, 0.94, 1.01);

  let ponytailPivot: THREE.Group | null = null;
  let ribbonPivot: THREE.Group | null = null;
  if (look.hairStyle === 'short') {
    // Clean feathered nape layers extending gently behind the neck
    headHair.add(G.sphere, hairHex, { pos: [0, hc - 0.032, -0.105], scale: [0.165, 0.120, 0.088] });
    lockStrand(G.backLock, Math.PI, 1.48, 1.15, 1.06, 0.90, 0.99, -0.22);
    lockStrand(G.backLock, Math.PI - 0.42, 1.50, 1.06, 1.02, 0.88, 0.98, -0.20);
    lockStrand(G.backLock, Math.PI + 0.42, 1.50, 1.06, 1.02, 0.88, 0.98, -0.20);
    lockStrand(G.backLock, Math.PI - 0.84, 1.52, 0.96, 0.95, 0.86, 0.97, -0.16);
    lockStrand(G.backLock, Math.PI + 0.84, 1.52, 0.96, 0.95, 0.86, 0.97, -0.16);
  } else if (look.hairStyle === 'bob') {
    // Soft collarbone-length inner-curled bob framing the face gracefully
    headHair.add(G.sphere, hairHex, { pos: [0, hc - 0.045, -0.108], scale: [0.180, 0.165, 0.105] });
    for (const sx of [-1, 1]) {
      lockStrand(G.bobLock, sx * 1.18, 1.24, 1.05, 1.04, 0.95, 1.00, 0.08);
      lockStrand(G.bobLock, sx * 1.52, 1.32, 1.08, 1.06, 0.96, 1.00, 0.04);
    }
    lockStrand(G.bobLock, Math.PI - 0.36, 1.48, 1.12, 1.12, 0.92, 1.00, -0.06);
    lockStrand(G.bobLock, Math.PI + 0.36, 1.48, 1.12, 1.12, 0.92, 1.00, -0.06);
    lockStrand(G.bobLock, Math.PI, 1.48, 1.18, 1.15, 0.92, 1.00, -0.08);
  } else if (look.hairStyle === 'bun') {
    // Gentle low chignon bun ("温婉低丸子/国风发髻") + slim ring + swaying ribbon tails
    headAcc.add(G.hairTie, accent, { pos: [0, hc - 0.058, -0.172], rot: [1.35, 0, 0] });
    headHair.add(G.sphere, hairHex, { pos: [0, hc - 0.065, -0.214], scale: [0.082, 0.074, 0.072] });
    ribbonPivot = new THREE.Group();
    ribbonPivot.position.set(0, hc - 0.068, -0.182);
    head.add(ribbonPivot);
    const ribAsm = new Assembly();
    ribAsm.add(G.ribbonTail, accent, { pos: [-0.020, 0, 0], rot: [0.12, 0, -0.18] });
    ribAsm.add(G.ribbonTail, accent, { pos: [0.020, 0, 0], rot: [0.12, Math.PI, 0.18] });
    const ribGeo = ribAsm.build();
    owned.push(ribGeo);
    addMesh(ribGeo, clothMat, ribbonPivot);
  } else if (look.hairStyle === 'ponytail') {
    // Sleek high-crown ponytail with wispy face-framing strands
    headAcc.add(G.hairTie, accent, { pos: [0, hc + 0.118, -0.162], rot: [0.85, 0, 0] });
    ponytailPivot = new THREE.Group();
    ponytailPivot.position.set(0, hc + 0.112, -0.155);
    head.add(ponytailPivot);
    const ptAsm = new Assembly();
    ptAsm.add(G.ponytail, hairHex, { pos: [0, 0, 0] });
    const ptGeo = ptAsm.build();
    owned.push(ptGeo);
    addMesh(ptGeo, hairMat, ponytailPivot);
  }

  // Subtle crown feather tuft (no antenna ahoge)
  let ahogePivot: THREE.Group | null = null;
  if (!hasHat) {
    ahogePivot = new THREE.Group();
    ahogePivot.position.set(0.008, hc + HEAD_RY * 1.11, 0.006);
    head.add(ahogePivot);
    const ahAsm = new Assembly();
    ahAsm.add(G.crownTuft, hairHex, { pos: [0, 0, 0] });
    const ahGeo = ahAsm.build();
    owned.push(ahGeo);
    addMesh(ahGeo, hairMat, ahogePivot);
  }

  // Scaled head accessories matched to the new oval head
  if (hasHat) {
    headAcc.add(G.capCrown, primaryShade, { pos: [0, hc + 0.012, -0.004], scale: [1.02, 1.0, 1.02] });
    headAcc.add(G.capBrim, primaryShade, { pos: [0, hc + 0.095, 0.098], rot: [0.22, 0, 0], scale: [0.96, 1.0, 0.94] });
    headMetal.add(G.sphere, accent, { pos: [0, hc + HEAD_RY * 1.17, -0.004], scale: [0.022, 0.013, 0.022] });
    headMetal.add(G.sphere, accent, { pos: [0, hc + 0.132, 0.172], rot: [-0.46, 0, 0], scale: [0.028, 0.016, 0.008] });
  }
  if (hasGlasses) {
    for (const sx of [-1, 1]) {
      const lx = sx * 0.060;
      headMetal.add(G.lensFrame, '#23262c', { pos: [lx, hc + 0.010, 0.170], rot: [0, sx * -0.18, 0], scale: [1.10, 0.78, 0.9] });
      headMetal.rod([sx * 0.110, hc + 0.012, 0.155], [sx * (HEAD_RX - 0.002), hc + 0.010, 0.026], 0.0048, 0.0048, '#23262c');
    }
    headMetal.rod([-0.012, hc + 0.012, 0.178], [0.012, hc + 0.012, 0.178], 0.0048, 0.0048, '#23262c');
  }
  if (hasMask) {
    headAcc.add(G.maskBody, '#edf4f8', { pos: [0, hc - 0.068, 0.004] });
    headAcc.add(G.maskLoopR, '#cfdce2', { pos: [0, hc - 0.036, 0] });
    headAcc.add(G.maskLoopL, '#cfdce2', { pos: [0, hc - 0.036, 0] });
  }
  if (hasHeadphones) {
    headAcc.add(G.headband, DARK, { pos: [0, hc + 0.016, 0.010], scale: [1, 1.05, 1] });
    for (const sx of [-1, 1]) {
      headAcc.add(G.sphere, DARK, { pos: [sx * (HEAD_RX + 0.014), hc - 0.006, 0.008], scale: [0.028, 0.062, 0.058] });
      headMetal.add(G.cupRing, '#181a1f', { pos: [sx * (HEAD_RX + 0.005), hc - 0.006, 0.008], rot: [0, Math.PI / 2, 0] });
      headMetal.add(G.sphere, accent, { pos: [sx * (HEAD_RX + 0.038), hc - 0.006, 0.008], scale: [0.008, 0.044, 0.042] });
    }
  }

  const headSkinGeo = headSkin.build();
  owned.push(headSkinGeo);
  addMesh(headSkinGeo, skinMat, head);

  const headHairGeo = headHair.build();
  owned.push(headHairGeo);
  addMesh(headHairGeo, hairMat, head);

  if (!headAcc.empty) {
    const haGeo = headAcc.build();
    owned.push(haGeo);
    addMesh(haGeo, clothMat, head);
  }
  if (!headMetal.empty) {
    const hmGeo = headMetal.build();
    owned.push(hmGeo);
    addMesh(hmGeo, metalMat, head);
  }

  const faceOpenMat = getFaceMaterial(hairHex, false);
  const faceBlinkMat = getFaceMaterial(hairHex, true);
  const face = new THREE.Mesh(G.facePatch, faceOpenMat);
  face.position.set(0, hc, 0);
  face.renderOrder = 2;
  head.add(face);

  let disposed = false;
  let vrmRig: VrmRigHandle | null = null;
  let lastPoseTime = 0;
  let lastPoseAnim = 'idle';
  let lastPoseMount: AvatarMount = 'none';
  let lastSeatHeight: number | undefined;
  let lastTod: TimeOfDay = 'day';

  const restZ = 0.11;
  const pose = (time: number, anim: string, seatedOrMount: boolean | AvatarMount, skipPhysics = false, seatHeight?: number): void => {
    const mount: AvatarMount = typeof seatedOrMount === 'boolean'
      ? (seatedOrMount ? 'ebike' : 'none')
      : seatedOrMount;
    lastPoseTime = time;
    lastPoseAnim = anim;
    lastPoseMount = mount;
    lastSeatHeight = seatHeight;
    if (vrmRig) {
      group.position.y = 0;
      vrmRig.pose(time, anim, mount, skipPhysics, seatHeight);
      return;
    }
    if (!fallbackGroup.visible) return;
    if (packGroup) packGroup.visible = mount !== 'car' && mount !== 'passenger_car' && mount !== 'bench';

    // Gentle natural blink every ~3.8s
    const blinkCycle = time % 3.8;
    const isBlinking = blinkCycle > 3.64 && blinkCycle < 3.77;
    const wantFaceMat = isBlinking ? faceBlinkMat : faceOpenMat;
    if (face.material !== wantFaceMat) face.material = wantFaceMat;

    // Secondary motion for hair, bun ribbons, scarf tail, tuft & backpack charm
    const moving = anim === 'walk' || anim === 'run' || anim === 'climb';
    const running = anim === 'run';
    const ridingTwo = mount === 'ebike' || mount === 'bike' || mount === 'passenger_two';
    const swaySpeed = running ? 11.8 : moving ? 8.6 : 1.9;
    const swayAmp = running ? 0.28 : moving ? 0.15 : 0.04;
    const windLift = ridingTwo ? (moving ? 0.56 : 0.18) : running ? 0.36 : anim === 'jump' ? 0.42 : moving ? 0.16 : 0.04;
    if (ponytailPivot) {
      ponytailPivot.rotation.x = windLift + Math.sin(time * swaySpeed - 0.6) * swayAmp;
      ponytailPivot.rotation.z = Math.sin(time * swaySpeed * 0.5) * swayAmp * 0.45;
    }
    if (ribbonPivot) {
      ribbonPivot.rotation.x = windLift * 0.8 + Math.sin(time * swaySpeed - 0.7) * swayAmp * 0.75;
      ribbonPivot.rotation.z = Math.cos(time * swaySpeed * 0.5) * swayAmp * 0.35;
    }
    if (scarfTailPivot) {
      scarfTailPivot.rotation.x = windLift * 0.9 + Math.sin(time * swaySpeed - 0.9) * swayAmp * 0.85;
      scarfTailPivot.rotation.z = Math.cos(time * swaySpeed * 0.5) * swayAmp * 0.35;
    }
    if (ahogePivot) {
      ahogePivot.rotation.x = -windLift * 0.30 + Math.sin(time * swaySpeed - 0.3) * swayAmp * 0.32;
      ahogePivot.rotation.z = Math.sin(time * 2.2) * (moving ? 0.08 : 0.03);
    }
    if (charmPivot) {
      charmPivot.rotation.z = Math.sin(time * swaySpeed * 0.8 + 0.4) * (moving ? 0.26 : 0.07);
      charmPivot.rotation.x = windLift * 0.42;
    }

    if (mount === 'car' || mount === 'passenger_car') {
      const isDriver = mount === 'car';
      group.position.y = 0;
      upper.position.y = HIP;
      upper.rotation.set(-0.06, 0, 0);
      head.rotation.set(0.05, Math.sin(time * 0.65) * 0.04, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        if (isDriver) {
          arm.shoulder.rotation.set(-0.92, 0, -side * 0.12);
          arm.elbow.rotation.set(-0.36, 0, 0);
        } else {
          arm.shoulder.rotation.set(-0.48, 0, -side * 0.16);
          arm.elbow.rotation.set(-0.82, 0, 0);
        }
      }
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-1.42, 0, side * 0.05);
        leg.knee.rotation.set(1.05, 0, 0);
      }
      return;
    }

    if (mount === 'bench') {
      const breath = Math.sin(time * 1.6);
      group.position.y = 0.09 - HIP;
      upper.position.y = HIP;
      upper.rotation.set(-0.08 - breath * 0.012, 0, 0);
      head.rotation.set(0.04 + Math.sin(time * 0.7) * 0.015, Math.sin(time * 0.42) * 0.14, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(-0.22, 0, -side * 0.12);
        arm.elbow.rotation.set(-0.88, 0, 0);
      }
      const angs = seatedLegAngles(seatHeight ?? SEATED_LEG_DROP_M);
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-angs.upperLegX, 0, side * 0.06);
        leg.knee.rotation.set(-angs.lowerLegX, 0, 0);
      }
      return;
    }

    if (mount === 'passenger_two') {
      const bob = moving ? Math.sin(time * 10.5) * 0.008 : 0;
      group.position.y = bob;
      upper.position.y = HIP;
      upper.rotation.set(-0.04, 0, 0);
      head.rotation.set(0.04, Math.sin(time * 0.7) * 0.06, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(-0.34, 0, -side * 0.18);
        arm.elbow.rotation.set(-0.48, 0, 0);
      }
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-1.12, 0, side * 0.14);
        leg.knee.rotation.set(1.20, 0, 0);
      }
      return;
    }

    if (mount === 'ebike' || mount === 'bike') {
      const isBike = mount === 'bike';
      const sway = moving ? Math.sin(time * 6.0) * (isBike ? 0.025 : 0.015) : Math.sin(time * 1.6) * 0.006;
      const bob = moving ? Math.sin(time * 12.0) * (isBike ? 0.01 : 0.005) : 0;
      const lean = isBike ? 0.54 : 0.46;
      group.position.y = bob;
      upper.position.y = HIP;
      upper.rotation.set(lean, 0, sway * 0.45);
      head.rotation.set(-lean * 0.85, Math.sin(time * 0.8) * 0.05, -sway * 0.7);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(isBike ? -0.92 : -0.84, 0, -side * 0.16);
        arm.elbow.rotation.set(isBike ? -0.26 : -0.32, 0, 0);
      }
      if (!moving) {
        legL.hip.rotation.set(-0.18, 0, -0.22);
        legL.knee.rotation.set(0.22, 0, 0);
        legR.hip.rotation.set(-1.14, 0, 0.08);
        legR.knee.rotation.set(1.24, 0, 0);
      } else if (isBike) {
        const pedal = Math.sin(time * 9.0) * 0.24;
        legL.hip.rotation.set(-1.02 + pedal, 0, -0.07);
        legL.knee.rotation.set(1.16 - pedal * 0.85, 0, 0);
        legR.hip.rotation.set(-1.02 - pedal, 0, 0.07);
        legR.knee.rotation.set(1.16 + pedal * 0.85, 0, 0);
      } else {
        for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
          leg.hip.rotation.set(-1.16, 0, side * 0.08);
          leg.knee.rotation.set(1.28, 0, 0);
        }
      }
      return;
    }

    if (anim === 'jump') {
      group.position.y = 0;
      upper.position.y = HIP;
      upper.rotation.set(0.14, 0, 0);
      head.rotation.set(-0.08, 0, 0);
      legL.hip.rotation.set(-0.62, 0, -0.06);
      legL.knee.rotation.set(0.92, 0, 0);
      legR.hip.rotation.set(-0.42, 0, 0.06);
      legR.knee.rotation.set(0.76, 0, 0);
      armL.shoulder.rotation.set(-0.52, 0, -0.44);
      armR.shoulder.rotation.set(-0.34, 0, 0.44);
      armL.elbow.rotation.set(-0.68, 0, 0);
      armR.elbow.rotation.set(-0.62, 0, 0);
      return;
    }

    const climbing = anim === 'climb';
    if (!moving) {
      const breath = Math.sin(time * 1.8);
      group.position.y = 0;
      upper.position.y = HIP + breath * 0.005;
      upper.rotation.set(0, Math.sin(time * 0.7) * 0.02, 0);
      head.rotation.set(0, Math.sin(time * 0.55) * 0.06, Math.sin(time * 0.9) * 0.012);
      const sway = Math.sin(time * 1.4) * 0.028;
      armL.shoulder.rotation.set(sway, 0, -restZ);
      armR.shoulder.rotation.set(-sway, 0, restZ);
      armL.elbow.rotation.set(-0.18, 0, 0);
      armR.elbow.rotation.set(-0.18, 0, 0);
      legL.hip.rotation.set(0, 0, 0);
      legL.knee.rotation.set(0, 0, 0);
      legR.hip.rotation.set(0, 0, 0);
      legR.knee.rotation.set(0, 0, 0);
      return;
    }
    if (climbing) {
      const p = time * 7.4;
      const s = Math.sin(p);
      const c = Math.cos(p);
      group.position.y = 0.02 * Math.abs(s);
      upper.position.y = HIP;
      upper.rotation.set(0.15, s * 0.05, 0);
      head.rotation.set(-0.05, -s * 0.04, 0);
      legL.hip.rotation.set(-s * 0.5, 0, 0);
      legR.hip.rotation.set(s * 0.5, 0, 0);
      legL.knee.rotation.set(Math.max(0, c) * 1.0 + 0.18, 0, 0);
      legR.knee.rotation.set(Math.max(0, -c) * 1.0 + 0.18, 0, 0);
      armL.shoulder.rotation.set(s * 0.34, 0, -restZ);
      armR.shoulder.rotation.set(-s * 0.34, 0, restZ);
      armL.elbow.rotation.set(-0.62, 0, 0);
      armR.elbow.rotation.set(-0.62, 0, 0);
      return;
    }
    const p = time * (running ? 11.8 : 8.6);
    const s = Math.sin(p);
    const c = Math.cos(p);
    const amp = running ? 0.72 : 0.48;
    const kneeAmp = running ? 1.02 : 0.62;
    const kneeBase = running ? 0.16 : 0.06;
    const bob = (running ? 0.042 : 0.024) * Math.abs(s);
    group.position.y = bob;
    upper.position.y = HIP;
    upper.rotation.set(running ? 0.14 : 0.04, s * (running ? 0.1 : 0.06), 0);
    head.rotation.set(running ? -0.09 : -0.02, -s * 0.05, 0);
    legL.hip.rotation.set(-s * amp, 0, 0);
    legR.hip.rotation.set(s * amp, 0, 0);
    legL.knee.rotation.set(Math.max(0, c) * kneeAmp + Math.max(0, s) * kneeBase, 0, 0);
    legR.knee.rotation.set(Math.max(0, -c) * kneeAmp + Math.max(0, -s) * kneeBase, 0, 0);
    const armAmp = running ? 0.68 : 0.42;
    armL.shoulder.rotation.set(s * armAmp, 0, -restZ + (running ? 0.04 : 0));
    armR.shoulder.rotation.set(-s * armAmp, 0, restZ - (running ? 0.04 : 0));
    const elbowBase = running ? 0.98 : 0.36;
    const elbowExtra = running ? 0.24 : 0.1;
    armL.elbow.rotation.set(-elbowBase - Math.max(0, -s) * elbowExtra, 0, 0);
    armR.elbow.rotation.set(-elbowBase - Math.max(0, s) * elbowExtra, 0, 0);
  };

  const dispose = (): void => {
    disposed = true;
    if (vrmRig) {
      group.remove(vrmRig.root);
      vrmRig.dispose();
      vrmRig = null;
    }
    for (const item of owned) item.dispose();
    owned.length = 0;
  };

  if (useVrm) {
    options.onStatus?.('loading');
    void buildVrmRig(primaryHex, accentHex, look, acc)
      .then((rig) => {
        if (!rig || disposed) {
          rig?.dispose();
          if (!disposed) {
            fallbackGroup.visible = true;
            pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
            options.onStatus?.('error');
          }
          return;
        }
        vrmRig = rig;
        fallbackGroup.visible = false;
        group.add(rig.root);
        rig.setTimeOfDay(lastTod);
        rig.pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
        options.onStatus?.('ready');
      })
      .catch((err) => {
        console.warn('[avatar] VRM fallback to procedural:', err);
        if (!disposed) {
          fallbackGroup.visible = true;
          pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
          options.onStatus?.('error');
        }
      });
  } else {
    pose(0, 'idle', false);
    options.onStatus?.('ready');
  }
  const updateLook = (
    newPrimary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
    newAccent: THREE.ColorRepresentation = DEFAULT_ACCENT,
    opts: { accessories?: readonly string[]; appearance?: AvatarAppearance } = {},
  ): boolean => {
    if (!useVrm || !vrmRig) return false;
    const nextLook = normalizeAppearance(opts.appearance);
    if (variantForAppearance(nextLook) !== vrmRig.variant) return false;
    const nextAcc = accessorySet(opts.accessories);
    const pHex = '#' + new THREE.Color(newPrimary).getHexString();
    const aHex = '#' + new THREE.Color(newAccent).getHexString();
    vrmRig.updateLook(pHex, aHex, nextLook, nextAcc);
    vrmRig.pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
    return true;
  };

  const setTimeOfDay = (tod: TimeOfDay): void => {
    lastTod = tod;
    vrmRig?.setTimeOfDay(tod);
  };

  return { group, pose, updateLook, setTimeOfDay, dispose };
}

let blobShadowTex: THREE.CanvasTexture | null = null;
export function createBlobShadow(): THREE.Mesh {
  if (!blobShadowTex) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    // Soft broad ambient grounding halo
    const halo = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    halo.addColorStop(0, 'rgba(18,16,14,0.34)');
    halo.addColorStop(0.55, 'rgba(18,16,14,0.14)');
    halo.addColorStop(1, 'rgba(18,16,14,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 128, 128);
    // Crisp tight dual-foot contact ellipses so soles never look disconnected
    for (const fx of [48, 80]) {
      ctx.save();
      ctx.translate(fx, 64);
      ctx.scale(1.0, 1.55);
      const footGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, 14);
      footGrad.addColorStop(0, 'rgba(12,10,10,0.68)');
      footGrad.addColorStop(0.65, 'rgba(12,10,10,0.28)');
      footGrad.addColorStop(1, 'rgba(12,10,10,0)');
      ctx.fillStyle = footGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    blobShadowTex = new THREE.CanvasTexture(canvas);
    blobShadowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mat = new THREE.MeshBasicMaterial({ map: blobShadowTex, transparent: true, opacity: 0.42, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.46, 28), mat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
