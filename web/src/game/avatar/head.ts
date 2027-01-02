import * as THREE from 'three';
import { headScale, type AvatarAppearance } from '../appearance';
import { DARK, HEAD_PIVOT, HEAD_RX, HEAD_RY, HEAD_Y } from './constants';
import { G, sculptHeadPoint } from './geometry';
import { clothMat, hairMat, metalMat, skinMat } from './materials';
import { Assembly } from './assembly';
import { getFaceMaterial } from './textures';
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

export function buildHead(ctx: AvatarBuildContext, look: Required<AvatarAppearance>): HeadRefs {
  const { upper, accent, primaryShade, skinColor, skinShade, hairHex, hasHat, hasGlasses, hasMask, hasHeadphones, owned, addMesh, U } = ctx;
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

  return { head, ponytailPivot, ribbonPivot, ahogePivot, face, faceOpenMat, faceBlinkMat };
}
