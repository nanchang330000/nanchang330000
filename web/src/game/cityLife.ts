import * as THREE from 'three';
import type { CircleCollider } from './worldMath';
import { batchStaticLandmarkMeshes } from './landmarkModels';

export type WalkerLook = 'uncle' | 'student' | 'auntie' | 'tourist' | 'hanfu' | 'jogger' | 'backpacker';

export interface WalkerSlot {
  look: WalkerLook;
  phase: number;
  dir: 1 | -1;
  speed: number;
}

export interface WalkerLoopDef {
  id: string;
  cx: number;
  cz: number;
  r: number;
  walkers: WalkerSlot[];
}

export const WALKER_LOOPS: WalkerLoopDef[] = [
  {
    id: 'loop_spawn_plaza', cx: 2049, cz: 2210, r: 6,
    walkers: [
      { look: 'uncle', phase: 0.05, dir: 1, speed: 1.05 },
      { look: 'student', phase: 0.55, dir: 1, speed: 1.2 },
      { look: 'hanfu', phase: 0.3, dir: -1, speed: 0.95 },
    ],
  },
  {
    id: 'loop_qiushui', cx: 2308, cz: 2245, r: 6,
    walkers: [
      { look: 'auntie', phase: 0.2, dir: 1, speed: 0.95 },
      { look: 'tourist', phase: 0.65, dir: 1, speed: 1.05 },
      { look: 'student', phase: 0.1, dir: -1, speed: 1.15 },
    ],
  },
  {
    id: 'loop_tengwangge', cx: 4045, cz: 2458, r: 6,
    walkers: [
      { look: 'tourist', phase: 0.4, dir: 1, speed: 1.05 },
      { look: 'student', phase: 0.72, dir: 1, speed: 1.1 },
      { look: 'auntie', phase: 0.15, dir: -1, speed: 0.95 },
    ],
  },
  {
    id: 'loop_wanshougong', cx: 4534, cz: 3172, r: 5.5,
    walkers: [
      { look: 'hanfu', phase: 0.62, dir: 1, speed: 0.88 },
      { look: 'tourist', phase: 0.25, dir: 1, speed: 1.0 },
    ],
  },
  {
    id: 'loop_star', cx: 1060, cz: 5150, r: 6,
    walkers: [
      { look: 'jogger', phase: 0.1, dir: 1, speed: 1.35 },
      { look: 'student', phase: 0.5, dir: 1, speed: 1.1 },
    ],
  },
  {
    id: 'loop_bayi', cx: 6266, cz: 3195, r: 6,
    walkers: [
      { look: 'backpacker', phase: 0.3, dir: -1, speed: 1.0 },
      { look: 'uncle', phase: 0.7, dir: 1, speed: 1.0 },
      { look: 'hanfu', phase: 0.12, dir: -1, speed: 0.9 },
    ],
  },
];

export function walkerPoseOnLoop(loop: { cx: number; cz: number; r: number }, angle: number, dir: 1 | -1): { x: number; z: number; yaw: number } {
  const x = loop.cx + Math.cos(angle) * loop.r;
  const z = loop.cz + Math.sin(angle) * loop.r;
  const dx = -Math.sin(angle) * dir;
  const dz = Math.cos(angle) * dir;
  return { x, z, yaw: Math.atan2(dx, dz) };
}

export function advanceWalkerAngle(angle: number, speed: number, dir: 1 | -1, radius: number, dt: number, paused: boolean): number {
  if (paused || dt <= 0) return wrapAngle(angle);
  const step = (Math.max(0, dt) * speed * dir) / Math.max(0.5, radius);
  return wrapAngle(angle + step);
}

function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  return ((a % twoPi) + twoPi) % twoPi;
}

interface LookStyle {
  jacket: number;
  pants: number;
  hair: number;
  skin: number;
  accent: number;
  scale: number;
  sleeve?: number;
  backpack?: boolean;
  hat?: 'cap' | 'straw';
  hairStyle?: 'short' | 'bun' | 'ponytail' | 'long';
  robe?: boolean;
}

const LOOKS: Record<WalkerLook, LookStyle> = {
  uncle: { jacket: 0xc8402e, pants: 0x3d4652, hair: 0xd7dbde, skin: 0xd6a47c, accent: 0xf1e4cd, scale: 0.98, hairStyle: 'short' },
  student: { jacket: 0x3f6fa8, pants: 0x232b38, hair: 0x1d1b19, skin: 0xe0b08c, accent: 0xf1ead8, scale: 0.92, sleeve: 0xf1ead8, backpack: true, hairStyle: 'short' },
  auntie: { jacket: 0xd77f8c, pants: 0x2c313c, hair: 0x595d62, skin: 0xe0b18e, accent: 0xf5e6d3, scale: 0.95, hairStyle: 'bun' },
  tourist: { jacket: 0xb79b6b, pants: 0x49627e, hair: 0x2c2622, skin: 0xd9a883, accent: 0x8b2f24, scale: 1.0, backpack: true, hat: 'cap', hairStyle: 'short' },
  hanfu: { jacket: 0x2f8a80, pants: 0x1f5a55, hair: 0x1d1b1a, skin: 0xe5b998, accent: 0xf1e4cd, scale: 0.95, sleeve: 0x3ea095, hairStyle: 'long', robe: true },
  jogger: { jacket: 0xe58a3a, pants: 0x2b3138, hair: 0x3a2a1e, skin: 0xd7a17a, accent: 0xf5f1e6, scale: 0.94, sleeve: 0xd7a17a, hairStyle: 'ponytail' },
  backpacker: { jacket: 0x4f7d5a, pants: 0xb9a888, hair: 0x2a2420, skin: 0xd6a680, accent: 0xd8b56a, scale: 1.0, backpack: true, hat: 'straw', hairStyle: 'short' },
};

export interface CityWalkers {
  group: THREE.Group;
  update(elapsed: number, playerPos?: { x: number; z: number }): void;
  collidersNear(x: number, z: number, range?: number): CircleCollider[];
  positions(): { x: number; z: number }[];
  dispose(): void;
}

export function buildCityWalkers(): CityWalkers {
  const group = new THREE.Group();
  group.name = 'city_walkers';
  const geometries: THREE.BufferGeometry[] = [];
  const geoCache = new Map<string, THREE.BufferGeometry>();
  const sharedGeo = <T extends THREE.BufferGeometry>(key: string, make: () => T): T => {
    let g = geoCache.get(key) as T | undefined;
    if (!g) {
      g = make();
      geoCache.set(key, g);
      geometries.push(g);
    }
    return g;
  };
  const gBox = (w: number, h: number, d: number) => sharedGeo(`b:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
  const gCyl = (rt: number, rb: number, h: number, seg: number) => sharedGeo(`cy:${rt}:${rb}:${h}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
  const gCap = (r: number, l: number, cs: number, rs: number) => sharedGeo(`ca:${r}:${l}:${cs}:${rs}`, () => new THREE.CapsuleGeometry(r, l, cs, rs));
  const gSph = (r: number, ws: number, hs: number, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) =>
    sharedGeo(`sp:${r}:${ws}:${hs}:${ps}:${pl}:${ts}:${tl}`, () => new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl));
  const gCone = (r: number, h: number, seg: number) => sharedGeo(`co:${r}:${h}:${seg}`, () => new THREE.ConeGeometry(r, h, seg));
  const materials: THREE.Material[] = [];
  const matCache = new Map<number, THREE.MeshLambertMaterial>();
  const mat = (color: number): THREE.MeshLambertMaterial => {
    let m = matCache.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      m.userData.shared = true;
      matCache.set(color, m);
      materials.push(m);
    }
    return m;
  };
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0a0d10, transparent: true, opacity: 0.22, depthWrite: false });
  materials.push(shadowMat);
  const shadowGeo = new THREE.CircleGeometry(0.4, 18);
  geometries.push(shadowGeo);

  interface Walker {
    loop: WalkerLoopDef;
    slot: WalkerSlot;
    root: THREE.Group;
    body: THREE.Group;
    legL: THREE.Group;
    legR: THREE.Group;
    armL: THREE.Group;
    armR: THREE.Group;
    angle: number;
    x: number;
    z: number;
    yaw: number;
    stride: number;
    swing: number;
  }
  const walkers: Walker[] = [];

  const buildWalker = (loop: WalkerLoopDef, slot: WalkerSlot): Walker => {
    const look = LOOKS[slot.look];
    const root = new THREE.Group();
    root.name = `walker_${slot.look}`;
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);
    const body = new THREE.Group();
    root.add(body);

    const addMesh = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, parent: THREE.Object3D = body): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat(color));
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // torso / robe
    if (look.robe) {
      addMesh(gCyl(0.175, 0.30, 1.12, 14), look.jacket, 0, 0.85, 0);
      addMesh(gBox(0.34, 0.07, 0.22), look.accent, 0, 1.10, 0.01);
      addMesh(gBox(0.42, 0.44, 0.18), look.sleeve ?? look.jacket, 0, 1.19, -0.01);
    } else {
      addMesh(gCap(0.175, 0.38, 6, 12), look.jacket, 0, 1.14, 0);
      // Soft collar & subtle zipper accent instead of thick white box slab
      addMesh(gCyl(0.085, 0.115, 0.06, 12), look.accent, 0, 1.43, 0.02);
      addMesh(gBox(0.022, 0.34, 0.018), look.accent, 0, 1.18, 0.172);
      addMesh(gCyl(0.165, 0.175, 0.16, 12), look.pants, 0, 0.82, 0);
    }
    if (look.backpack) {
      addMesh(gCap(0.11, 0.20, 4, 10), look.accent, 0, 1.16, -0.21).scale.set(1.22, 1.0, 0.62);
      addMesh(gBox(0.032, 0.32, 0.018), 0x2d323b, -0.105, 1.22, 0.165);
      addMesh(gBox(0.032, 0.32, 0.018), 0x2d323b, 0.105, 1.22, 0.165);
      addMesh(gBox(0.18, 0.11, 0.04), look.pants, 0, 1.07, -0.27);
    }
    if (slot.look === 'tourist') {
      addMesh(gBox(0.20, 0.12, 0.08), 0x2a2d31, 0, 1.24, 0.19);
      addMesh(gCyl(0.046, 0.056, 0.07, 10), 0x15181b, 0, 1.24, 0.26);
    }

    // head + hair / eyes / hat
    const head = addMesh(gSph(0.165, 16, 12), look.skin, 0, 1.63, 0);
    head.scale.set(0.92, 1.06, 0.94);
    for (const sx of [-1, 1]) {
      addMesh(gSph(0.018, 8, 6), 0x222026, sx * 0.054, 1.635, 0.145);
    }
    addMesh(gSph(0.174, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), look.hair, 0, 1.65, -0.01);
    if (look.hairStyle === 'bun') addMesh(gSph(0.085, 10, 8), look.hair, 0, 1.77, -0.14);
    if (look.hairStyle === 'ponytail') {
      const tail = addMesh(gCap(0.046, 0.24, 4, 8), look.hair, 0, 1.56, -0.20);
      tail.rotation.x = 0.35;
    }
    if (look.hairStyle === 'long') {
      addMesh(gCap(0.13, 0.36, 4, 10), look.hair, 0, 1.36, -0.14);
    }
    if (look.hat === 'cap') {
      addMesh(gSph(0.180, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), look.accent, 0, 1.68, 0);
      addMesh(gBox(0.24, 0.028, 0.19), look.accent, 0, 1.69, 0.18);
    } else if (look.hat === 'straw') {
      const hat = addMesh(gCone(0.28, 0.11, 16), look.accent, 0, 1.81, 0);
      hat.scale.y = 0.9;
      addMesh(gCyl(0.18, 0.18, 0.022, 16), look.accent, 0, 1.76, 0);
    }

    // legs
    const legPivot = (side: -1 | 1): THREE.Group => {
      const p = new THREE.Group();
      p.name = side < 0 ? 'legL' : 'legR';
      p.userData.dynamic = true;
      p.position.set(side * 0.125, 0.78, 0);
      body.add(p);
      if (!look.robe) addMesh(gCap(0.08, 0.5, 4, 9), look.pants, 0, -0.34, 0, p);
      else addMesh(gCap(0.07, 0.42, 4, 9), look.pants, 0, -0.36, 0, p);
      addMesh(gBox(0.16, 0.09, 0.27), 0x2b2f36, 0, -0.7, 0.05, p);
      return p;
    };
    const legL = legPivot(-1);
    const legR = legPivot(1);

    // arms
    const armPivot = (side: -1 | 1): THREE.Group => {
      const p = new THREE.Group();
      p.name = side < 0 ? 'armL' : 'armR';
      p.userData.dynamic = true;
      p.position.set(side * 0.31, 1.35, 0);
      body.add(p);
      const sleeveColor = look.sleeve ?? look.jacket;
      addMesh(gCap(look.robe ? 0.085 : 0.065, look.robe ? 0.46 : 0.38, 4, 9), sleeveColor, 0, -0.27, 0, p);
      addMesh(gSph(0.062, 10, 8), look.skin, 0, -0.53, 0, p);
      return p;
    };
    const armL = armPivot(-1);
    const armR = armPivot(1);

    // Merge the static torso/head/accessory meshes on the body while leaving
    // the dynamic limb pivots (and the root shadow) intact, then merge the
    // static meshes inside each animated pivot.
    batchStaticLandmarkMeshes(body);
    for (const pivot of [legL, legR, armL, armR]) batchStaticLandmarkMeshes(pivot);

    root.scale.setScalar(look.scale);
    group.add(root);
    const angle = slot.phase * Math.PI * 2;
    const pose = walkerPoseOnLoop(loop, angle, slot.dir);
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.yaw;
    return {
      loop, slot, root, body, legL, legR, armL, armR,
      angle, x: pose.x, z: pose.z, yaw: pose.yaw, stride: slot.phase * 12, swing: 0,
    };
  };

  for (const loop of WALKER_LOOPS) {
    for (const slot of loop.walkers) walkers.push(buildWalker(loop, slot));
  }

  let last = -1;

  const update = (elapsed: number, playerPos?: { x: number; z: number }): void => {
    const dt = last < 0 ? 0 : Math.max(0, Math.min(0.05, elapsed - last));
    last = elapsed;
    for (const w of walkers) {
      const nextAngle = advanceWalkerAngle(w.angle, w.slot.speed, w.slot.dir, w.loop.r, dt, false);
      const nextPose = walkerPoseOnLoop(w.loop, nextAngle, w.slot.dir);
      const nearPlayer = !!playerPos && Math.hypot(playerPos.x - nextPose.x, playerPos.z - nextPose.z) < 1.65;
      const angle = nearPlayer ? w.angle : nextAngle;
      const pose = nearPlayer ? { x: w.x, z: w.z, yaw: w.yaw } : nextPose;
      w.angle = angle;
      w.x = pose.x;
      w.z = pose.z;
      const targetYaw = nearPlayer && playerPos ? Math.atan2(playerPos.x - w.x, playerPos.z - w.z) : pose.yaw;
      let diff = targetYaw - w.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      w.yaw += diff * Math.min(1, dt * 9);
      w.root.position.set(w.x, 0, w.z);
      w.root.rotation.y = w.yaw;
      const targetSwing = nearPlayer ? 0 : Math.sin(w.stride) * 0.55;
      w.swing += (targetSwing - w.swing) * Math.min(1, dt * 11);
      if (!nearPlayer) w.stride += dt * w.slot.speed * 5.4;
      w.legL.rotation.x = w.swing;
      w.legR.rotation.x = -w.swing;
      w.armL.rotation.x = -w.swing * 0.72;
      w.armR.rotation.x = w.swing * 0.72;
      w.body.position.y = nearPlayer ? 0 : Math.abs(Math.sin(w.stride)) * 0.035;
      w.body.rotation.z = nearPlayer ? Math.sin(elapsed * 1.6 + w.stride) * 0.015 : 0;
    }
  };
  update(0);

  return {
    group,
    update,
    collidersNear: (x: number, z: number, range = 16): CircleCollider[] => {
      const out: CircleCollider[] = [];
      for (const w of walkers) {
        if (Math.hypot(w.x - x, w.z - z) <= range) out.push({ shape: 'circle', x: w.x, z: w.z, r: 0.34, h: 1.8 });
      }
      return out;
    },
    positions: () => walkers.map((w) => ({ x: w.x, z: w.z })),
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
