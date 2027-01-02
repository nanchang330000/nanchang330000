import * as THREE from 'three';
import { CREAM, HIP, STAR_GOLD, STAR_RED, STRAP_DARK, TORSO_SQUASH } from './constants';
import { G } from './geometry';
import { applySoftRimAndWrap, clothMat, leatherMat, metalMat, skinMat } from './materials';
import { getUniformTexture } from './textures';
import { Assembly } from './assembly';
import type { AvatarBuildContext } from './context';

export interface TorsoRefs {
  packGroup: THREE.Group | null;
  charmPivot: THREE.Group | null;
  scarfTailPivot: THREE.Group | null;
}

export function buildTorso(ctx: AvatarBuildContext): TorsoRefs {
  const {
    upper, accent, primaryShade, accentShade, skinShade, primaryHex, accentHex, pattern,
    build, hasPack, hasScarf, owned, addMesh, U,
  } = ctx;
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

  return { packGroup, charmPivot, scarfTailPivot };
}
