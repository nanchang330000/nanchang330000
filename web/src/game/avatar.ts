import * as THREE from 'three';

export const DEFAULT_PRIMARY = '#0f7a6a';
export const DEFAULT_ACCENT = '#f2c14e';

const SKIN = 0xf0c9a6;
const HAIR = 0x2b2520;
const EYE = 0x241f1a;
const MOUTH = 0x9c4a3c;
const PANTS = 0x2e3a4a;
const SHOES = 0x24211d;

export interface Avatar {
  group: THREE.Group;
  setColors(primary: THREE.ColorRepresentation, accent: THREE.ColorRepresentation): void;
  pose(time: number, anim: string, seated: boolean): void;
}

const GEO = {
  torso: new THREE.CylinderGeometry(0.30, 0.37, 0.68, 10),
  hem: new THREE.CylinderGeometry(0.378, 0.383, 0.075, 10),
  collar: new THREE.CylinderGeometry(0.165, 0.26, 0.10, 10),
  neck: new THREE.CylinderGeometry(0.095, 0.10, 0.18, 8),
  head: new THREE.SphereGeometry(0.28, 14, 10),
  hair: new THREE.SphereGeometry(0.30, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
  eye: new THREE.SphereGeometry(0.036, 6, 5),
  mouth: new THREE.BoxGeometry(0.075, 0.022, 0.02),
  sleeve: new THREE.CylinderGeometry(0.105, 0.088, 0.5, 8),
  cuff: new THREE.CylinderGeometry(0.097, 0.097, 0.07, 8),
  hand: new THREE.SphereGeometry(0.082, 8, 6),
  leg: new THREE.CylinderGeometry(0.118, 0.095, 0.70, 8),
  shoe: new THREE.BoxGeometry(0.22, 0.16, 0.38),
  pack: new THREE.BoxGeometry(0.42, 0.48, 0.22),
  pocket: new THREE.BoxGeometry(0.28, 0.18, 0.08),
  strap: new THREE.BoxGeometry(0.07, 0.42, 0.04),
};

const flat = (color: THREE.ColorRepresentation): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial({ color, flatShading: true });

const skinMat = flat(SKIN);
const hairMat = flat(HAIR);
const eyeMat = flat(EYE);
const mouthMat = flat(MOUTH);
const pantsMat = flat(PANTS);
const shoesMat = flat(SHOES);

function place(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function createAvatar(
  primary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
  accent: THREE.ColorRepresentation = DEFAULT_ACCENT,
): Avatar {
  const group = new THREE.Group();
  const primaryMat = flat(primary);
  const accentMat = flat(accent);
  const accentDarkMat = flat(accent);

  const torso = place(group, GEO.torso, primaryMat, 0, 1.20, 0);
  torso.rotation.y = Math.PI / 10;
  for (const [geo, y] of [[GEO.hem, 0.90], [GEO.collar, 1.555]] as const) {
    const band = place(group, geo, accentMat, 0, y, 0);
    band.rotation.y = Math.PI / 10;
  }

  place(group, GEO.neck, skinMat, 0, 1.60, 0);
  place(group, GEO.head, skinMat, 0, 1.88, 0);
  const hair = place(group, GEO.hair, hairMat, 0, 1.895, 0);
  hair.rotation.x = -0.34;
  place(group, GEO.eye, eyeMat, -0.105, 1.895, 0.252);
  place(group, GEO.eye, eyeMat, 0.105, 1.895, 0.252);
  place(group, GEO.mouth, mouthMat, 0, 1.80, 0.266);

  place(group, GEO.pack, accentMat, 0, 1.22, -0.41);
  place(group, GEO.pocket, accentDarkMat, 0, 1.10, -0.545);
  place(group, GEO.strap, accentMat, -0.135, 1.34, 0.31);
  place(group, GEO.strap, accentMat, 0.135, 1.34, 0.31);

  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.345, 1.45, 0);
    place(arm, GEO.sleeve, primaryMat, 0, -0.25, 0);
    place(arm, GEO.cuff, accentMat, 0, -0.47, 0);
    place(arm, GEO.hand, skinMat, 0, -0.55, 0);
    group.add(arm);
    return arm;
  };
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.16, 0.88, 0);
    place(leg, GEO.leg, pantsMat, 0, -0.37, 0);
    place(leg, GEO.shoe, shoesMat, 0, -0.80, 0.05);
    group.add(leg);
    return leg;
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  const setColors = (p: THREE.ColorRepresentation, a: THREE.ColorRepresentation): void => {
    primaryMat.color.set(p);
    accentMat.color.set(a);
    accentDarkMat.color.set(a).multiplyScalar(0.82);
  };

  const pose = (time: number, anim: string, seated: boolean): void => {
    if (seated) {
      group.position.y = 0;
      legL.rotation.set(-1.1, 0, 0);
      legR.rotation.set(-1.1, 0, 0);
      armL.rotation.set(-1.0, 0, -0.12);
      armR.rotation.set(-1.0, 0, 0.12);
      return;
    }
    const moving = anim === 'walk' || anim === 'run';
    const running = anim === 'run';
    const phase = time * (running ? 13 : 9);
    const amp = running ? 0.85 : 0.55;
    const swing = moving ? Math.sin(phase) * amp : 0;
    legL.rotation.set(swing, 0, 0);
    legR.rotation.set(-swing, 0, 0);
    const idle = Math.sin(time * 1.6) * 0.03;
    armL.rotation.set(moving ? -swing * 0.8 : idle, 0, -0.14);
    armR.rotation.set(moving ? swing * 0.8 : -idle, 0, 0.14);
    group.position.y = moving ? Math.abs(Math.cos(phase)) * (running ? 0.07 : 0.04) : 0;
  };

  setColors(primary, accent);
  pose(0, 'idle', false);
  return { group, setColors, pose };
}
