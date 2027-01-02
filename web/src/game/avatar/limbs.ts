import * as THREE from 'three';
import { HIP, KNEE_OFFSET, SOLE_FROM_KNEE } from './constants';
import { G } from './geometry';
import { shoeColor as shoeColorOf, shirtColor as shirtColorOf, sockColor as sockColorOf } from '../appearance';
import { clothMat, leatherMat, metalMat, skinMat } from './materials';
import { mixHex, shadeHex } from './textures';
import { Assembly } from './assembly';
import type { AvatarBuildContext } from './context';

interface ArmRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
}

interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
}

export function buildArms(ctx: AvatarBuildContext): { armL: ArmRig; armR: ArmRig } {
  const { upper, accent, look, skinColor, build, owned, addMesh, U } = ctx;
  const shirtHex = shirtColorOf(look.shirtColor);
  const shirtShade = shadeHex(shirtHex, 0.90);

  // Crisp shirt sleeves under the knit vest
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (build.shoulderX - 0.024), U(1.286), 0);
    upper.add(shoulder);

    const upperArm = new Assembly();
    upperArm.add(G.sphere, shirtHex, { pos: [-side * 0.008, 0.004, 0], scale: [0.052, 0.052, 0.052] });
    upperArm.add(G.upperArm, shirtHex, { pos: [0, 0, 0], scale: [0.96, 1, 0.96] });
    const upperGeo = upperArm.build();
    owned.push(upperGeo);
    addMesh(upperGeo, clothMat, shoulder);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.25, 0);
    shoulder.add(elbow);
    const fore = new Assembly();
    fore.add(G.sphere, shirtHex, { scale: [0.041, 0.041, 0.041] });
    fore.add(G.forearm, shirtHex, { pos: [0, 0, 0] });
    fore.add(G.cuff, shirtShade, { pos: [0, -0.214, 0] });
    fore.add(G.cuff, accent, { pos: [0, -0.204, 0], scale: [1.03, 0.18, 1.03] });
    const foreGeo = fore.build();
    owned.push(foreGeo);
    addMesh(foreGeo, clothMat, elbow);

    const hand = new Assembly();
    hand.add(G.sphere, skinColor, { pos: [0, -0.258, 0.003], scale: [0.022, 0.042, 0.015] });
    hand.add(G.sphere, skinColor, { pos: [-side * 0.018, -0.252, 0.011], rot: [0.38, 0, side * 0.32], scale: [0.010, 0.021, 0.011] });
    const handGeo = hand.build();
    owned.push(handGeo);
    addMesh(handGeo, skinMat, elbow);

    return { shoulder, elbow };
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);

  return { armL, armR };
}

export function buildLegs(ctx: AvatarBuildContext): { legL: LegRig; legR: LegRig } {
  const { fallbackGroup, accent, look, pantsHex, skinColor, build, wearsSkirt, owned, addMesh } = ctx;
  const sockLongHex = sockColorOf(look.sockColor) || '#252933';
  const sockShortHex = sockColorOf(look.sockColor) || '#ece9e4';
  const sockLum = new THREE.Color(sockLongHex).getHSL({ h: 0, s: 0, l: 0 }).l;
  const sockStripe = sockLum < 0.32 ? mixHex(sockLongHex, '#f4f1ea', 0.72) : accent;
  const shoeBase = shoeColorOf(look.shoeColor) || '#4a3227';
  const soleHex = '#221915';
  const weltHex = '#d9cfc0';
  const strapHex = shadeHex(shoeBase, 0.84);
  const goldHex = '#d9b266';

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * build.hipX, HIP, 0);
    fallbackGroup.add(hip);
    const thigh = new Assembly();
    const knee = new THREE.Group();
    knee.position.set(0, KNEE_OFFSET, 0);
    hip.add(knee);
    const calf = new Assembly();
    const sockAsm = new Assembly();
    const pantsAsm = new Assembly();

    if (wearsSkirt) {
      thigh.add(G.thighSkin, skinColor, { pos: [0, 0.004, 0] });
      calf.add(G.calfSkin, skinColor, { pos: [0, 0, 0] });
      calf.add(G.sphere, skinColor, { scale: [0.0464, 0.0475, 0.0464] });
      sockAsm.add(G.sockLong, sockLongHex, { pos: [0, -0.052, 0] });
      sockAsm.add(G.sockBand, sockStripe, { pos: [0, -0.066, 0] });
      sockAsm.add(G.sockBand, sockStripe, { pos: [0, -0.081, 0], scale: [0.994, 1, 0.994] });
    } else {
      thigh.add(G.thighPants, pantsHex, { pos: [0, 0.006, 0] });
      calf.add(G.sphere, pantsHex, { scale: [0.054, 0.054, 0.054] });
      pantsAsm.add(G.calfPants, pantsHex, { pos: [0, 0, 0] });
      sockAsm.add(G.sockShort, sockShortHex, { pos: [0, -0.322, 0] });
    }

    const thighGeo = thigh.build();
    owned.push(thighGeo);
    addMesh(thighGeo, wearsSkirt ? skinMat : clothMat, hip);

    const calfGeo = calf.build();
    owned.push(calfGeo);
    addMesh(calfGeo, wearsSkirt ? skinMat : clothMat, knee);
    if (!pantsAsm.empty) {
      const pGeo = pantsAsm.build();
      owned.push(pGeo);
      addMesh(pGeo, clothMat, knee);
    }
    const sockGeo = sockAsm.build();
    owned.push(sockGeo);
    addMesh(sockGeo, clothMat, knee);

    // Penny loafers stacked on exact SOLE_FROM_KNEE ground plane
    const y0 = SOLE_FROM_KNEE;
    const shoeLeather = new Assembly();
    shoeLeather.add(G.shoeOutsole, soleHex, { pos: [0, y0, 0], scale: [0.95, 1, 0.98] });
    shoeLeather.add(G.shoeWelt, weltHex, { pos: [0, y0 + 0.013, 0], scale: [0.95, 1, 0.98] });
    shoeLeather.add(G.shoeBody, shoeBase, { pos: [0, y0 + 0.020, 0], scale: [0.95, 1, 0.98] });
    shoeLeather.add(G.sphere, shoeBase, { pos: [0, y0 + 0.044, 0.020], rot: [-0.26, 0, 0], scale: [0.037, 0.022, 0.064] });
    shoeLeather.add(G.sphere, shoeBase, { pos: [0, y0 + 0.032, 0.094], scale: [0.040, 0.020, 0.044] });
    shoeLeather.add(G.sphere, strapHex, { pos: [0, y0 + 0.060, 0.036], rot: [-0.26, 0, 0], scale: [0.034, 0.0065, 0.011] });
    const shoeGeo = shoeLeather.build();
    owned.push(shoeGeo);
    addMesh(shoeGeo, leatherMat, knee);

    const shoeMetal = new Assembly();
    shoeMetal.add(G.box, goldHex, { pos: [0, y0 + 0.0655, 0.037], rot: [-0.26, 0, 0], scale: [0.022, 0.0035, 0.0042] });
    const smGeo = shoeMetal.build();
    owned.push(smGeo);
    addMesh(smGeo, metalMat, knee);

    return { hip, knee };
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  return { legL, legR };
}
