import * as THREE from 'three';
import {
  blushColor as blushColorOf,
  browColor as browColorOf,
  eyeColor as eyeColorOf,
  eyeColorR as eyeColorROf,
  headScale,
  hairHighlightColor as hairHighlightColorOf,
  lipColor as lipColorOf,
  accessoryColor as accessoryColorOf,
  type AvatarAppearance,
} from '../appearance';
import { DARK, HEAD_PIVOT, HEAD_RX, HEAD_RY, HEAD_Y } from './constants';
import { G, hairPointOnScalp, makeRibbonLock } from './geometry';
import { clothMat, getHairMaterial, metalMat, skinMat } from './materials';
import { mixHex, shadeHex, type FaceStyle } from './textures';
import { getFaceMaterial } from './textures';
import { Assembly } from './assembly';
import type { AvatarBuildContext } from './context';

export interface HeadRefs {
  head: THREE.Group;
  ponytailPivot: THREE.Group | null;
  ribbonPivot: THREE.Group | null;
  ahogePivot: THREE.Group | null;
  face: THREE.Mesh;
  faceOpenMat: THREE.MeshStandardMaterial;
  faceBlinkMat: THREE.MeshStandardMaterial;
}

type Pt = [number, number, number];

export function buildHead(ctx: AvatarBuildContext, look: Required<AvatarAppearance>): HeadRefs {
  const {
    upper, accent, skinColor, skinShade, hairHex, owned, addMesh, U,
    hasHat, hasBeret, hasHairclip, hasGlasses, hasRoundGlasses, hasMask, hasHeadphones,
  } = ctx;
  const head = new THREE.Group();
  head.position.set(0, U(HEAD_PIVOT), 0);
  head.scale.set(...headScale(look.headShape));
  upper.add(head);
  const hc = HEAD_Y - HEAD_PIVOT;

  const headSkin = new Assembly();
  const headHair = new Assembly();
  const headAcc = new Assembly();
  const headLeather = new Assembly();
  const headMetal = new Assembly();

  headSkin.add(G.headSphere, skinColor, { pos: [0, hc, 0] });
  for (const sx of [-1, 1]) {
    headSkin.add(G.sphere, skinShade, {
      pos: [sx * (HEAD_RX - 0.004), hc - 0.010, 0.006],
      rot: [0, -sx * 0.14, 0],
      scale: [0.019, 0.039, 0.025],
    });
  }

  const hairMat = getHairMaterial(look.hairSheen);
  const hlHex = hairHighlightColorOf(look.hairHighlight);
  const hlColor = hlHex ? mixHex(hlHex, hairHex, 0.14) : hairHex;

  // Ribbon lock control points are relative to head center so initial ribbon frame is radial.
  const addLock = (pts: Pt[], w: number, thick: number, col = hairHex, segs = 14, flat = 0.85): void => {
    const geo = makeRibbonLock(pts, w, thick, segs, flat);
    headHair.add(geo, col, { pos: [0, hc, 0] });
    geo.dispose();
  };
  const sp = (th: number, dl: number, s: number): Pt => {
    const p = hairPointOnScalp(th, dl, s);
    return p;
  };

  // Full-coverage sculpted hair base with soft hairline
  headHair.add(G.hairCap, hairHex, { pos: [0, hc, 0] });

  // Two-layer anime bangs: continuous wide under-curtain (zero scalp slits) + sculpted over-layer strand tips
  const underCount = 9;
  const underTips = [1.29, 1.32, 1.28, 1.31, 1.27, 1.32, 1.29, 1.31, 1.30];
  const underShift = [0.03, -0.02, 0.02, -0.03, 0.02, -0.02, 0.03, -0.02, 0.01];
  for (let i = 0; i < underCount; i++) {
    const u = i / (underCount - 1);
    const dlTip = -0.88 + u * 1.76 + underShift[i];
    const dlRoot = dlTip * 0.32 - 0.10;
    addLock([
      sp(0.22, dlRoot, 1.046),
      sp(0.72, dlRoot + (dlTip - dlRoot) * 0.46, 1.094),
      sp(1.06, dlRoot + (dlTip - dlRoot) * 0.82, 1.090),
      sp(underTips[i], dlTip, 1.070),
    ], 0.116, 0.024, hairHex, 14, 0.58);
  }
  const overCount = 7;
  const overTips = [1.35, 1.41, 1.32, 1.43, 1.33, 1.42, 1.36];
  for (let i = 0; i < overCount; i++) {
    const u = i / (overCount - 1);
    const dlTip = -0.78 + u * 1.56;
    const dlRoot = dlTip * 0.30 - 0.10;
    const col = hlHex && (i === 1 || i === 4 || i === 6) ? hlColor : hairHex;
    addLock([
      sp(0.30, dlRoot, 1.078),
      sp(0.80, dlRoot + (dlTip - dlRoot) * 0.50, 1.118),
      sp(1.12, dlRoot + (dlTip - dlRoot) * 0.84, 1.110),
      sp(overTips[i], dlTip, 1.074),
    ], 0.076, 0.020, col, 14, 0.64);
  }

  // Side curtain locks framing temples, ears and cheeks cleanly
  for (const sx of [-1, 1] as const) {
    const sideDefs: [number, number, number, number][] = [
      [0.86, 1.92, 0.030, 0.082], // cheek-framing longer lock in front of ear
      [1.10, 1.86, 0.014, 0.092],
      [1.36, 1.88, 0.008, 0.094],
      [1.62, 1.90, 0.004, 0.092],
    ];
    for (const [dlBase, thEnd, drop, w] of sideDefs) {
      addLock([
        sp(0.50, sx * (dlBase - 0.14), 1.048),
        sp(1.02, sx * dlBase, 1.096),
        sp(1.50, sx * (dlBase + 0.02), 1.086),
        (() => { const p = sp(thEnd, sx * (dlBase + 0.04), 1.060); return [p[0], p[1] - drop, p[2]] as Pt; })(),
      ], w, 0.024, hairHex, 14, 0.64);
    }
  }

  const isPony = look.hairStyle === 'ponytail';
  const napeCount = 11;
  for (let i = 0; i < napeCount; i++) {
    const u = i / (napeCount - 1);
    // Span the BACK of the skull only (centered on dl = PI); never cross dl = 0 (front face).
    const dl = Math.PI + (u - 0.5) * 2 * 1.95;
    const backOff = Math.abs(Math.PI - Math.abs(Math.atan2(Math.sin(dl), Math.cos(dl))));
    if (look.hairStyle === 'short' || look.hairStyle === 'bun') {
      const jitter = (i % 3) * 0.022;
      addLock([
        sp(0.56, dl * 0.95, 1.048),
        sp(1.20, dl, 1.092),
        sp(1.74, dl, 1.086),
        sp(2.07 + jitter, dl, 1.060),
      ], 0.112, 0.024, hairHex, 14, 0.60);
    } else if (look.hairStyle === 'bob') {
      const frontness = Math.max(0, 1 - backOff / 1.4);
      const drop = 0.062 + frontness * 0.034 + (i % 2) * 0.007;
      addLock([
        sp(0.52, dl * 0.95, 1.048),
        sp(1.20, dl, 1.094),
        sp(1.76, dl * 1.01, 1.088),
        (() => {
          const p = sp(2.04, dl * 1.02, 1.048);
          return [p[0], p[1] - drop, p[2]] as Pt;
        })(),
      ], 0.112, 0.026, hairHex, 14, 0.60);
    } else if (isPony) {
      const target: Pt = [0, 0.104, -0.148];
      const a = sp(0.64, dl, 1.056);
      const b = sp(1.10, dl * 0.88, 1.098);
      const c = sp(1.20, dl * 0.52, 1.098);
      addLock([a, b, c, [target[0] + Math.sin(dl) * 0.028, target[1] + 0.006, target[2] + Math.cos(dl) * 0.026]], 0.082, 0.026, hairHex, 12, 0.68);
    }
  }

  // Outer accent layer on nape so short/bob back hair reads as feathered strands, not a smooth helmet
  if (look.hairStyle !== 'ponytail') {
    const outerNape = 8;
    for (let i = 0; i < outerNape; i++) {
      const dl = Math.PI + ((i / (outerNape - 1)) - 0.5) * 2 * 1.62;
      const col = hlHex && (i === 1 || i === 6) ? hlColor : hairHex;
      if (look.hairStyle === 'bob') {
        addLock([
          sp(1.02, dl, 1.092),
          sp(1.62, dl, 1.102),
          (() => { const p = sp(2.06, dl * 1.03, 1.060); return [p[0], p[1] - 0.060, p[2]] as Pt; })(),
        ], 0.082, 0.018, col, 11, 0.66);
      } else {
        addLock([
          sp(1.02, dl, 1.092),
          sp(1.58, dl, 1.102),
          sp(2.02 + (i % 2) * 0.045, dl, 1.066),
        ], 0.080, 0.018, col, 11, 0.66);
      }
    }
  }

  let ponytailPivot: THREE.Group | null = null;
  let ribbonPivot: THREE.Group | null = null;

  if (look.hairStyle === 'bun') {
    headHair.add(G.sphere, hairHex, { pos: [0, hc + 0.018, -0.178], scale: [0.072, 0.066, 0.064] });
    headHair.add(G.sphere, shadeHex(hairHex, 0.90), { pos: [0, hc + 0.028, -0.186], scale: [0.052, 0.050, 0.052] });
    headAcc.add(G.scrunchie, accent, { pos: [0, hc + 0.012, -0.142], rot: [0.42, 0, 0], scale: [0.86, 0.86, 0.74] });
    ribbonPivot = new THREE.Group();
    ribbonPivot.position.set(0, hc - 0.008, -0.164);
    head.add(ribbonPivot);
    const ribAsm = new Assembly();
    ribAsm.add(G.ribbonTail, accent, { pos: [-0.018, 0, 0], rot: [0.16, 0, -0.26] });
    ribAsm.add(G.ribbonTail, accent, { pos: [0.018, 0, 0], rot: [0.16, Math.PI, 0.26] });
    const ribGeo = ribAsm.build();
    owned.push(ribGeo);
    addMesh(ribGeo, clothMat, ribbonPivot);
  } else if (isPony) {
    headAcc.add(G.scrunchie, accent, { pos: [0, hc + 0.104, -0.156], rot: [1.02, 0, 0], scale: [0.86, 0.86, 0.9] });
    ponytailPivot = new THREE.Group();
    ponytailPivot.position.set(0, hc + 0.106, -0.154);
    head.add(ponytailPivot);
    const ptAsm = new Assembly();
    // Layered tapered strands replace the old smooth tube so the tail reads as flowing hair.
    const ponyCurve: Pt[] = [
      [0, 0, 0], [0, 0.040, -0.050], [0, -0.020, -0.118], [0, -0.135, -0.142], [0, -0.268, -0.116], [0, -0.352, -0.078],
    ];
    const strandOffsets: [number, number, number][] = [
      [0, 0, 0.012, ], [0.026, 0, -0.004], [-0.026, 0, -0.004],
      [0.044, -0.010, -0.018], [-0.044, -0.010, -0.018],
      [0.014, 0.004, 0.026], [-0.014, 0.004, 0.026],
    ];
    strandOffsets.forEach(([ox, oy, oz], idx) => {
      const shrink = idx === 0 ? 1.06 : 0.86 + (idx % 3) * 0.08;
      const pts = ponyCurve.map(([x, y, z], k) => {
        const t = k / (ponyCurve.length - 1);
        const spread = Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.85 + 0.15;
        return [x + ox * spread, y * shrink + oy, z + oz * spread] as Pt;
      });
      ptAsm.add(makeRibbonLock(pts, idx === 0 ? 0.088 : 0.066, idx === 0 ? 0.040 : 0.030, 18, 0.82), hairHex);
    });
    const ptGeo = ptAsm.build();
    owned.push(ptGeo);
    addMesh(ptGeo, hairMat, ponytailPivot);
  }

  // Delicate crown feather tuft (ahoge)
  let ahogePivot: THREE.Group | null = null;
  if (!hasHat && !hasBeret) {
    ahogePivot = new THREE.Group();
    ahogePivot.position.set(0.008, hc + 0.196, 0.012);
    head.add(ahogePivot);
    const ahAsm = new Assembly();
    ahAsm.add(G.crownTuft, hairHex, { pos: [0, 0, 0], scale: [0.82, 0.86, 0.82] });
    const ahGeo = ahAsm.build();
    owned.push(ahGeo);
    addMesh(ahGeo, hairMat, ahogePivot);
  }

  // Head accessories
  if (hasHat) {
    const capHex = accessoryColorOf(look.hatColor) || '#2c3550';
    headAcc.add(G.capCrown, capHex, { pos: [0, hc + 0.020, -0.006], scale: [0.176, 0.188, 0.182] });
    headAcc.add(G.capBrim, shadeHex(capHex, 0.88), { pos: [0, hc + 0.064, 0.002], rot: [0.22, 0, 0], scale: [1.0, 1, 0.97] });
    headAcc.add(G.sphere, accent, { pos: [0, hc + 0.210, -0.006], scale: [0.018, 0.010, 0.018] });
    headMetal.add(G.sphere, accent, { pos: [0, hc + 0.132, 0.154], rot: [-0.35, 0, 0], scale: [0.022, 0.014, 0.006] });
  }
  if (hasBeret) {
    const beretHex = accessoryColorOf(look.beretColor) || '#8f303c';
    const bp: Pt = [-0.016, hc + HEAD_RY * 0.86, 0.004];
    const brot: [number, number, number] = [0.16, 0.10, 0.26];
    const beretAsm = new Assembly();
    beretAsm.add(G.beretBody, beretHex, { pos: [0, 0.022, 0], scale: [1.08, 0.38, 1.06] });
    beretAsm.add(G.beretBand, shadeHex(beretHex, 0.80), { pos: [0, -0.016, 0], rot: [Math.PI / 2, 0, 0], scale: [1.04, 1.02, 1.2] });
    beretAsm.rod([0, 0.080, 0], [0.004, 0.095, 0], 0.007, 0.005, shadeHex(beretHex, 0.75));
    const bGeo = beretAsm.build();
    headAcc.add(bGeo, beretHex, { pos: bp, rot: brot });
    bGeo.dispose();
  }
  if (hasHairclip) {
    const clipHex = accessoryColorOf(look.hairclipColor) || accent;
    const [cx, cy, cz] = hairPointOnScalp(1.06, 0.64, 1.118);
    const n = new THREE.Vector3(cx, cy, cz).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const e = new THREE.Euler().setFromQuaternion(q);
    for (const off of [-0.009, 0.009]) {
      headAcc.add(G.box, clipHex, {
        pos: [cx + off * 0.8, hc + cy, cz + off * 0.6],
        rot: [e.x, e.y, e.z + 0.32],
        scale: [0.0055, 0.050, 0.005],
      });
    }
    headMetal.add(G.starCharm, clipHex, {
      pos: [cx - 0.014, hc + cy + 0.022, cz + 0.008],
      rot: [e.x, e.y, e.z],
      scale: [0.62, 0.62, 0.8],
    });
  }
  if (hasGlasses) {
    const frameHex = accessoryColorOf(look.glassesColor) || '#262932';
    for (const sx of [-1, 1]) {
      const lx = sx * 0.0535;
      headAcc.add(G.lensFrame, frameHex, { pos: [lx, hc - 0.002, 0.163], rot: [0, -sx * 0.14, 0], scale: [1.10, 0.80, 0.9] });
      headAcc.rod([sx * 0.098, hc - 0.001, 0.154], [sx * (HEAD_RX - 0.002), hc + 0.004, 0.018], 0.0042, 0.0042, frameHex);
    }
    headAcc.rod([-0.010, hc + 0.004, 0.166], [0.010, hc + 0.004, 0.166], 0.0038, 0.0038, frameHex);
  }
  if (hasRoundGlasses) {
    const frameHex = accessoryColorOf(look.glassesColor) || accent;
    for (const sx of [-1, 1]) {
      headMetal.add(G.roundLensFrame, frameHex, { pos: [sx * 0.0535, hc - 0.003, 0.164], rot: [0, -sx * 0.14, 0], scale: [1.02, 0.94, 1] });
      headMetal.rod([sx * 0.097, hc - 0.001, 0.155], [sx * (HEAD_RX - 0.002), hc + 0.004, 0.018], 0.0032, 0.0032, frameHex);
    }
    headMetal.rod([-0.009, hc + 0.003, 0.167], [0.009, hc + 0.003, 0.167], 0.0032, 0.0032, frameHex);
  }
  if (hasMask) {
    const maskHex = accessoryColorOf(look.maskColor) || '#edf4f8';
    headAcc.add(G.maskBody, maskHex, { pos: [0, hc - 0.076, 0.006], scale: [0.96, 1.0, 0.94] });
    headAcc.add(G.maskLoopR, shadeHex(maskHex, 0.85), { pos: [0, hc - 0.060, 0] });
    headAcc.add(G.maskLoopL, shadeHex(maskHex, 0.85), { pos: [0, hc - 0.060, 0] });
  }
  if (hasHeadphones) {
    const hpHex = accessoryColorOf(look.headphonesColor) || DARK;
    headAcc.add(G.headband, hpHex, { pos: [0, hc + 0.006, -0.004], rot: [0.10, 0, 0], scale: [1.02, 1.10, 1] });
    for (const sx of [-1, 1]) {
      headAcc.add(G.sphere, hpHex, { pos: [sx * (HEAD_RX + 0.012), hc - 0.006, 0.004], scale: [0.026, 0.058, 0.054] });
      headLeather.add(G.cupRing, shadeHex(hpHex, 0.7), { pos: [sx * (HEAD_RX - 0.002), hc - 0.006, 0.004], rot: [0, Math.PI / 2, 0] });
      headMetal.add(G.sphere, accent, { pos: [sx * (HEAD_RX + 0.034), hc - 0.006, 0.004], scale: [0.006, 0.040, 0.038] });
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
  if (!headLeather.empty) {
    const hlGeo = headLeather.build();
    owned.push(hlGeo);
    addMesh(hlGeo, clothMat, head);
  }
  if (!headMetal.empty) {
    const hmGeo = headMetal.build();
    owned.push(hmGeo);
    addMesh(hmGeo, metalMat, head);
  }

  const eyeLHex = eyeColorOf(look.eyeColor) || '#b46b3c';
  const eyeRHex = eyeColorROf(look.eyeColorR) || eyeLHex;
  const faceStyle: FaceStyle = {
    hairHex,
    browHex: browColorOf(look.browColor) || mixHex(hairHex, '#7c5d50', 0.32),
    eyeLHex,
    eyeRHex,
    blushHex: blushColorOf(look.blush) || '#f28c9c',
    blushId: look.blush,
    lipHex: lipColorOf(look.lip) || '#e29790',
    mark: look.faceMark,
    expression: look.expression,
  };
  const faceOpenMat = getFaceMaterial(faceStyle, false);
  const faceBlinkMat = getFaceMaterial(faceStyle, true);
  const face = new THREE.Mesh(G.facePatch, faceOpenMat);
  face.position.set(0, hc, 0);
  face.renderOrder = 2;
  head.add(face);

  return { head, ponytailPivot, ribbonPivot, ahogePivot, face, faceOpenMat, faceBlinkMat };
}
