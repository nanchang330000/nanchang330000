import * as THREE from 'three';
import { CREAM, HIP, STAR_GOLD, STAR_RED, TORSO_SQUASH } from './constants';
import { G, makePleatedSkirtGeos, makeSailorCollarGeos, makeRibbonLock, torsoRadiusAtY } from './geometry';
import {
  accessoryColor as accessoryColorOf,
  packColor as packColorOf,
  shirtColor as shirtColorOf,
  tieColor as tieColorOf,
  vestColor as vestColorOf,
} from '../appearance';
import { applySoftRimAndWrap, clothMat, getSkirtMaterial, leatherMat, metalMat, skinMat } from './materials';
import { getUniformTexture, mixHex, shadeHex } from './textures';
import { Assembly } from './assembly';
import type { AvatarBuildContext } from './context';

export interface TorsoRefs {
  packGroup: THREE.Group | null;
  toteGroup: THREE.Group | null;
  skirtGroup: THREE.Group | null;
  charmPivot: THREE.Group | null;
  scarfTailPivot: THREE.Group | null;
}

export function buildTorso(ctx: AvatarBuildContext): TorsoRefs {
  const {
    upper, accent, accentShade, skinShade, primaryHex, accentHex, pattern,
    build, hasPack, hasTote, hasScarf, wearsSkirt, look, pantsHex, owned, addMesh, U,
  } = ctx;
  const vestHex = vestColorOf(look.vestColor) || primaryHex;
  const shirtHex = shirtColorOf(look.shirtColor);
  const tieHex = tieColorOf(look.tieColor) || accentHex;

  // Tailored knit-vest torso
  const torsoMat = applySoftRimAndWrap(
    new THREE.MeshStandardMaterial({
      map: getUniformTexture(vestHex, accentHex, shirtHex, pattern),
      roughness: 0.86,
      metalness: 0.0,
    }),
    { rimColor: 0xf4f0e8, rimStrength: 0.15, wrapBoost: 0.06, cacheKey: 'avatar-torso-rim-v3' },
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

  // Slim neck and crisp ribbed neckline (no thick donut roll)
  bodySkin.add(G.neck, skinShade, { pos: [0, U(1.414), 0] });
  body.add(G.neckTrim, shadeHex(vestHex, 0.92), {
    pos: [0, U(1.374), 0.004], rot: [Math.PI / 2, 0, 0], scale: [1.04, 0.78, 0.92],
  });

  // Parametric sailor collar hugging shoulders/chest + 3D ribbon bow at V apex
  const collarHex = shadeHex(vestHex, 0.97);
  const collarGeos = makeSailorCollarGeos();
  // Collar geometry is authored in world-space torso Y; shift into upper-local coordinates.
  body.add(collarGeos.base, collarHex, { pos: [0, -HIP, 0] });
  body.add(collarGeos.stripe, shirtHex, { pos: [0, -HIP, 0] });
  collarGeos.base.dispose();
  collarGeos.stripe.dispose();

  const bowY = U(1.252);
  body.add(G.bowLoopL, tieHex, { pos: [-0.004, bowY, 0.126], rot: [-0.08, 0.28, 0.20] });
  body.add(G.bowLoopR, tieHex, { pos: [0.004, bowY, 0.126], rot: [-0.08, -0.28, -0.20] });
  body.add(G.bowTail, tieHex, { pos: [-0.016, bowY - 0.038, 0.122], rot: [-0.10, 0.12, 0.24] });
  body.add(G.bowTail, tieHex, { pos: [0.016, bowY - 0.038, 0.122], rot: [-0.10, -0.12, -0.24] });
  body.add(G.sphere, tieHex, { pos: [0, bowY, 0.129], scale: [0.014, 0.013, 0.012] });

  let scarfTailPivot: THREE.Group | null = null;
  if (hasScarf) {
    const scarfHex = accessoryColorOf(look.scarfColor) || '#b83c32';
    body.add(G.neckTrim, scarfHex, {
      pos: [0, U(1.378), 0.006], rot: [Math.PI / 2, 0, 0], scale: [1.22, 0.96, 1.85],
    });
    scarfTailPivot = new THREE.Group();
    scarfTailPivot.position.set(0.072, U(1.332), 0.116);
    upper.add(scarfTailPivot);
    const tailAsm = new Assembly();
    tailAsm.add(G.scarfTail, scarfHex, { pos: [0, 0, 0], scale: [0.92, 0.95, 0.52] });
    tailAsm.add(G.box, accent, { pos: [0.010, -0.16, 0.012], scale: [0.056, 0.016, 0.026] });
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

  // Knife-pleated skirt on its own pivot so sitting can drape it forward over the lap
  let skirtGroup: THREE.Group | null = null;
  if (wearsSkirt) {
    const wb = new Assembly();
    wb.add(G.waistBand, shadeHex(pantsHex, 0.84), { pos: [0, U(0.914), 0], scale: [1, 1, TORSO_SQUASH] });
    const wbGeo = wb.build();
    owned.push(wbGeo);
    const wbMesh = addMesh(wbGeo, clothMat, upper);
    wbMesh.scale.x = build.torsoScaleX;

    skirtGroup = new THREE.Group();
    skirtGroup.position.set(0, U(0.906), 0);
    skirtGroup.scale.set(build.torsoScaleX, 1, 1);
    skirtGroup.userData.baseScaleX = build.torsoScaleX;
    upper.add(skirtGroup);
    const pleats = makePleatedSkirtGeos(0.152, 0.232, 0.285, 20, 0.75);
    const skirtAsm = new Assembly();
    skirtAsm.add(pleats.outer, pantsHex);
    skirtAsm.add(pleats.fold, shadeHex(pantsHex, 0.89));
    skirtAsm.add(pleats.valley, shadeHex(pantsHex, 0.62));
    pleats.outer.dispose();
    pleats.fold.dispose();
    pleats.valley.dispose();
    const skirtGeo = skirtAsm.build();
    owned.push(skirtGeo);
    addMesh(skirtGeo, getSkirtMaterial(), skirtGroup);
  }

  // Slim square campus backpack hugging the back
  let packGroup: THREE.Group | null = null;
  let charmPivot: THREE.Group | null = null;
  if (hasPack) {
    const packHex = packColorOf(look.packColor);
    packGroup = new THREE.Group();
    packGroup.scale.x = build.torsoScaleX;
    upper.add(packGroup);
    const pack = new Assembly();
    const packLeather = new Assembly();
    const packMetal = new Assembly();
    const pz = -0.164;
    const strapHex = shadeHex(packHex, 0.70);
    const mkStrap = (side: number): THREE.BufferGeometry => {
      const pts: [number, number, number][] = [];
      const frontZAt = (x: number, y: number) => {
        const r = torsoRadiusAtY(y) * build.torsoScaleX;
        return Math.sqrt(Math.max(0, 1 - (x / r) ** 2)) * torsoRadiusAtY(y) * TORSO_SQUASH;
      };
      const xs = side * 0.118;
      for (const y of [1.00, 1.10, 1.20, 1.29, 1.335]) {
        pts.push([xs, U(y), frontZAt(xs, y) + 0.006]);
      }
      pts.push([xs, U(1.352), 0.005]);
      for (const y of [1.29, 1.20, 1.10, 1.02]) {
        pts.push([xs, U(y), -(frontZAt(xs, y) + 0.004)]);
      }
      return makeRibbonLock(pts, 0.024, 0.012, 22, 0.85);
    };
    const strapGeoR = mkStrap(1);
    const strapGeoL = mkStrap(-1);
    pack.add(G.packMain, packHex, { pos: [0, U(1.115), pz], scale: [0.96, 0.97, 0.94] });
    pack.add(G.packFlap, shadeHex(packHex, 0.86), { pos: [0, U(1.222), pz - 0.005] });
    packLeather.add(G.packBottom, shadeHex(packHex, 0.74), { pos: [0, U(0.988), pz] });
    pack.add(G.packFrontPocket, shadeHex(packHex, 0.92), { pos: [0, U(1.052), pz - 0.052] });
    packMetal.add(G.packBuckle, STAR_GOLD, { pos: [-0.042, U(1.182), pz - 0.056] });
    packMetal.add(G.packBuckle, STAR_GOLD, { pos: [0.042, U(1.182), pz - 0.056] });
    packLeather.add(G.box, accentShade, { pos: [0, U(1.102), pz - 0.070], scale: [0.118, 0.007, 0.010] });
    for (const sx of [-1, 1]) {
      pack.add(G.packSidePocket, shadeHex(packHex, 0.88), { pos: [sx * 0.120, U(1.055), pz + 0.006] });
      packLeather.add(sx > 0 ? strapGeoR : strapGeoL, shadeHex(packHex, 0.72), { pos: [0, 0, 0] });
    }
    packLeather.add(G.handle, shadeHex(packHex, 0.68), { pos: [0, U(1.272), pz + 0.004] });

    const packGeo = pack.build();
    owned.push(packGeo);
    addMesh(packGeo, clothMat, packGroup);

    const plGeo = packLeather.build();
    strapGeoR.dispose();
    strapGeoL.dispose();
    owned.push(plGeo);
    addMesh(plGeo, leatherMat, packGroup);

    const pmGeo = packMetal.build();
    owned.push(pmGeo);
    addMesh(pmGeo, metalMat, packGroup);

    charmPivot = new THREE.Group();
    charmPivot.position.set(0.120, U(1.150), pz - 0.024);
    packGroup.add(charmPivot);
    const charmAsm = new Assembly();
    charmAsm.rod([0, 0, 0], [0, -0.032, 0], 0.003, 0.003, CREAM);
    charmAsm.add(G.starCharm, STAR_RED, { pos: [0, -0.052, 0] });
    charmAsm.add(G.starCharm, STAR_GOLD, { pos: [0, -0.052, -0.003], scale: [0.64, 0.64, 1.25] });
    const charmGeo = charmAsm.build();
    owned.push(charmGeo);
    addMesh(charmGeo, metalMat, charmPivot);
  }

  // Crossbody canvas school tote
  let toteGroup: THREE.Group | null = null;
  if (hasTote) {
    const toteHex = accessoryColorOf(look.toteColor) || '#eee6d6';
    toteGroup = new THREE.Group();
    toteGroup.scale.x = build.torsoScaleX;
    upper.add(toteGroup);
    const tote = new Assembly();
    const toteLeather = new Assembly();
    const side = 1;
    tote.add(G.toteBody, toteHex, { pos: [side * 0.198, U(0.79), 0.022], rot: [0, 0, -0.07] });
    tote.add(G.box, accentShade, { pos: [side * 0.200, U(0.698), 0.022], rot: [0, 0, -0.07], scale: [0.070, 0.034, 0.212] });
    toteLeather.add(G.box, shadeHex(toteHex, 0.72), { pos: [side * 0.198, U(0.868), 0.022], rot: [0, 0, -0.07], scale: [0.068, 0.014, 0.206] });
    const strapCol = shadeHex(toteHex, 0.62);
    const tzAt = (x: number, y: number) => {
      const r = torsoRadiusAtY(y);
      return Math.sqrt(Math.max(0, 1 - (x / r) ** 2)) * r * TORSO_SQUASH;
    };
    const frontChain: [number, number][] = [
      [side * 0.190, 0.87], [0.145, 0.98], [0.088, 1.10], [0.030, 1.22], [-0.032, 1.315],
    ];
    for (let i = 0; i < frontChain.length - 1; i++) {
      const [x0, y0] = frontChain[i];
      const [x1, y1] = frontChain[i + 1];
      toteLeather.rod([x0, U(y0), tzAt(x0, y0) + 0.007], [x1, U(y1), tzAt(x1, y1) + 0.007], 0.007, 0.007, strapCol);
    }
    const backChain: [number, number][] = [
      [-0.032, 1.315], [0.022, 1.22], [0.082, 1.10], [0.140, 0.98], [side * 0.192, 0.87],
    ];
    toteLeather.rod([-0.032, U(1.315), tzAt(-0.032, 1.315) + 0.007], [-0.042, U(1.352), 0.0], 0.007, 0.007, strapCol);
    toteLeather.rod([-0.042, U(1.352), 0.0], [0.0, U(1.335), -tzAt(0.0, 1.335) - 0.007], 0.007, 0.007, strapCol);
    for (let i = 0; i < backChain.length - 1; i++) {
      const [x0, y0] = backChain[i];
      const [x1, y1] = backChain[i + 1];
      toteLeather.rod([x0, U(y0), -(tzAt(x0, y0) + 0.007)], [x1, U(y1), -(tzAt(x1, y1) + 0.007)], 0.007, 0.007, strapCol);
    }
    toteMetalBadge(tote, toteHex, accentShade, U);
    const tGeo = tote.build();
    owned.push(tGeo);
    addMesh(tGeo, clothMat, toteGroup);
    const tlGeo = toteLeather.build();
    owned.push(tlGeo);
    addMesh(tlGeo, leatherMat, toteGroup);
  }

  return { packGroup, toteGroup, skirtGroup, charmPivot, scarfTailPivot };
}

function toteMetalBadge(tote: Assembly, toteHex: string, accentShade: THREE.Color, U: (y: number) => number): void {
  tote.add(G.box, accentShade, { pos: [0.232, U(0.815), 0.022], scale: [0.006, 0.028, 0.034] });
  tote.add(G.box, mixHex(toteHex, '#ffffff', 0.3), { pos: [0.233, U(0.815), 0.022], scale: [0.004, 0.016, 0.020] });
}
