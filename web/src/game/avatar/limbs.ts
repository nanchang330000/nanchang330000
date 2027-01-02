import * as THREE from 'three';
import { HIP, KNEE_OFFSET, SHOE_MID, SHOE_SOLE, SHOE_UPPER, SOLE_FROM_KNEE } from './constants';
import { G } from './geometry';
import { clothMat, leatherMat, skinMat } from './materials';
import { Assembly } from './assembly';
import type { AvatarBuildContext } from './context';

export function buildArms(ctx: AvatarBuildContext): { armL: ArmRig; armR: ArmRig } {
  const { upper, primary, accent, skinColor, skinShade, build, owned, addMesh, U } = ctx;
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

  return { armL, armR };
}

interface ArmRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
}

export function buildLegs(ctx: AvatarBuildContext): { legL: LegRig; legR: LegRig } {
  const { fallbackGroup, accent, accentShade, pantsHex, build, owned, addMesh } = ctx;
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

  return { legL, legR };
}

interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
}
