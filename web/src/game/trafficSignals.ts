import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { hash2, inWater, isNearRoad, type CircleCollider } from './worldMath';

export type LightColor = 'green' | 'yellow' | 'red';
export type SignalAxis = 0 | 1; // 0 = East-West (|ux| >= |uz|), 1 = North-South

export const SIGNAL_CYCLE_S = 36;
export const SIGNAL_GREEN_S = 14;
export const SIGNAL_YELLOW_S = 3;
export const SIGNAL_ALL_RED_S = 1;
export const SIGNAL_HALF_CYCLE_S = SIGNAL_GREEN_S + SIGNAL_YELLOW_S + SIGNAL_ALL_RED_S; // 18

export interface SignalArm {
  key: string;
  /** Pole base position on the right-hand sidewalk of the approaching carriageway. */
  x: number;
  z: number;
  /** Outward unit vector from the junction centre along this arm. */
  ux: number;
  uz: number;
  width: number;
  axis: SignalAxis;
  /** Rotation in Three.js Y-up so local +x points left across the carriageway and local +z faces approaching drivers. */
  yaw: number;
  /** Cantilever arm length extending across the approaching lane(s). */
  armLen: number;
  /** Distance from junction centre to the stop line (matches streetscape.ts zebra + stop bar). */
  stopDist: number;
}

export interface SignalJunction {
  key: string;
  x: number;
  z: number;
  maxHalf: number;
  /** Deterministic phase offset in [0, SIGNAL_CYCLE_S) so intersections stagger naturally. */
  offsetS: number;
  arms: SignalArm[];
}

export interface TrafficSignalSystem {
  group: THREE.Group;
  junctions: SignalJunction[];
  byNode: Map<string, SignalJunction>;
  poleCount: number;
  update(elapsed: number): void;
  collidersNear(x: number, z: number, range?: number): CircleCollider[];
  dispose(): void;
}

export function junctionNodeKey(x: number, z: number): string {
  return `${Math.round(x / 2)},${Math.round(z / 2)}`;
}

export function axisFromDir(dx: number, dz: number): SignalAxis {
  return Math.abs(dx) >= Math.abs(dz) ? 0 : 1;
}

/**
 * Pure deterministic signal phase state machine.
 * Guarantee: axis 0 (EW) and axis 1 (NS) are never green or yellow simultaneously,
 * with a 1 s all-red clearance interval between every phase switch.
 */
export function signalLightAt(junction: Pick<SignalJunction, 'offsetS'>, elapsed: number, axis: SignalAxis): LightColor {
  let t = (elapsed + junction.offsetS) % SIGNAL_CYCLE_S;
  if (t < 0) t += SIGNAL_CYCLE_S;
  const start = axis === 0 ? 0 : SIGNAL_HALF_CYCLE_S;
  const local = t - start;
  if (local >= 0 && local < SIGNAL_GREEN_S) return 'green';
  if (local >= SIGNAL_GREEN_S && local < SIGNAL_GREEN_S + SIGNAL_YELLOW_S) return 'yellow';
  return 'red';
}

interface RawArm {
  roadIdx: number;
  ux: number;
  uz: number;
  width: number;
  oneway: boolean;
  isIncoming: boolean;
}

/**
 * Collect major arterial-to-arterial crossing junctions that warrant traffic signals.
 * Departure-only arms on one-way carriageways are skipped so lights only face oncoming drivers.
 */
export function collectSignalJunctions(
  manifest: Manifest,
  minArms = 3,
  minMaxWidth = 10.5,
): SignalJunction[] {
  const nodes = new Map<string, {
    sx: number; sz: number; n: number; roads: Set<number>; maxHalf: number; arms: RawArm[];
  }>();

  manifest.roads.forEach((road, ri) => {
    if (road.crossing_id || road.class !== 'arterial') return;
    const pts = road.points;
    const oneway = Boolean(road.oneway);
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      const key = junctionNodeKey(x, z);
      let nd = nodes.get(key);
      if (!nd) {
        nd = { sx: 0, sz: 0, n: 0, roads: new Set(), maxHalf: 0, arms: [] };
        nodes.set(key, nd);
      }
      nd.sx += x;
      nd.sz += z;
      nd.n++;
      nd.roads.add(ri);
      nd.maxHalf = Math.max(nd.maxHalf, road.width / 2);
      for (const ni of [i - 1, i + 1]) {
        if (ni < 0 || ni >= pts.length) continue;
        const dx = pts[ni][0] - x;
        const dz = pts[ni][1] - z;
        const len = Math.hypot(dx, dz);
        if (len < 2.0) continue;
        // ni < i means traffic traveling in vertex order enters the junction from this arm.
        nd.arms.push({ roadIdx: ri, ux: dx / len, uz: dz / len, width: road.width, oneway, isIncoming: ni < i });
      }
    }
  });

  const out: SignalJunction[] = [];
  for (const [key, nd] of nodes) {
    if (nd.roads.size < 2 || nd.maxHalf * 2 < minMaxWidth) continue;
    // Dedupe nearly collinear arms pointing in the same outward direction.
    const unique: RawArm[] = [];
    for (const a of nd.arms) {
      if (unique.some((u) => a.ux * u.ux + a.uz * u.uz > 0.92)) continue;
      unique.push(a);
    }
    if (unique.length < minArms) continue;
    // Require a true crossing rather than a straight road split into two ways.
    let hasCross = false;
    for (let i = 0; i < unique.length && !hasCross; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        if (Math.abs(unique[i].ux * unique[j].ux + unique[i].uz * unique[j].uz) < 0.78) {
          hasCross = true;
          break;
        }
      }
    }
    if (!hasCross) continue;

    const jx = nd.sx / nd.n;
    const jz = nd.sz / nd.n;
    const stopDist = nd.maxHalf + 5.2;
    const arms: SignalArm[] = [];
    for (const a of unique) {
      // One-way departure-only arms have no approaching traffic to signal.
      if (a.oneway && !a.isIncoming) continue;
      // Right-hand side for a driver traveling inward along (-ux, -uz) is (uz, -ux).
      const rightX = a.uz;
      const rightZ = -a.ux;
      const baseLat = a.width / 2 + 0.9;
      // Nudge pole slightly along the arm or further onto the sidewalk if the nominal spot lands in a road or water.
      let placed: { x: number; z: number; dist: number } | null = null;
      const nudges: [number, number][] = [
        [0, 0], [0, 0.9], [3.0, 0], [3.0, 0.9], [6.0, 0], [6.0, 0.9], [0, 1.8], [4.5, 1.8], [8.5, 0.9],
      ];
      for (const [dDist, dLat] of nudges) {
        const d = stopDist + dDist;
        const lat = baseLat + dLat;
        const cx = Math.round((jx + a.ux * d + rightX * lat) * 10) / 10;
        const cz = Math.round((jz + a.uz * d + rightZ * lat) * 10) / 10;
        if (inWater(cx, cz, manifest)) continue;
        if (isNearRoad(cx, cz, manifest, 0.3)) continue;
        placed = { x: cx, z: cz, dist: d };
        break;
      }
      if (!placed) continue;
      // Rotate local +z to face outward (+ux, +uz) toward approaching traffic.
      // Check: with rotateY(yaw), local +z -> (sin, cos) = (ux, uz); local +x -> (cos, -sin) = (uz, -ux) = right!
      // Therefore the cantilever extends along local -x (left, over the approaching lane).
      const yaw = Math.atan2(a.ux, a.uz);
      const armLen = Math.min(5.2, Math.max(2.6, a.width * 0.45));
      arms.push({
        key,
        x: Math.round(placed.x * 10) / 10,
        z: Math.round(placed.z * 10) / 10,
        ux: a.ux,
        uz: a.uz,
        width: a.width,
        axis: axisFromDir(a.ux, a.uz),
        yaw,
        armLen,
        stopDist: placed.dist,
      });
    }
    if (!arms.length) continue;
    const offsetS = hash2(jx * 0.17, jz * 0.23) * SIGNAL_CYCLE_S;
    out.push({ key, x: jx, z: jz, maxHalf: nd.maxHalf, offsetS, arms });
  }
  // Keep deterministic ordering independent of map insertion quirks.
  out.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.z - b.z));
  return out;
}

const COLOR_ON: Record<LightColor, THREE.Color> = {
  red: new THREE.Color(0xff3b30),
  yellow: new THREE.Color(0xffcc00),
  green: new THREE.Color(0x28d160),
};
const COLOR_OFF: Record<LightColor, THREE.Color> = {
  red: new THREE.Color(0x2d1212),
  yellow: new THREE.Color(0x2d2610),
  green: new THREE.Color(0x0f2a18),
};

function mergeParts(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let verts = 0;
  let indices = 0;
  for (const g of geos) {
    verts += g.attributes.position.count;
    indices += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const idx = new Uint32Array(indices);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array as Float32Array, vOff * 3);
    nor.set(g.attributes.normal.array as Float32Array, vOff * 3);
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[iOff + i] = g.index.getX(i) + vOff;
      iOff += g.index.count;
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) idx[iOff + i] = vOff + i;
      iOff += g.attributes.position.count;
    }
    vOff += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/**
 * Build instanced 3D traffic signals (5 draw calls total for the entire city)
 * coupled directly to the pure SignalJunction state machines.
 */
export function buildTrafficSignalSystem(manifest: Manifest): TrafficSignalSystem | null {
  const junctions = collectSignalJunctions(manifest);
  const arms: { j: SignalJunction; arm: SignalArm }[] = [];
  const byNode = new Map<string, SignalJunction>();
  for (const j of junctions) {
    byNode.set(j.key, j);
    for (const arm of j.arms) arms.push({ j, arm });
  }
  if (!arms.length) return null;

  // Spatial bucket index for lightweight pole collision queries.
  const cell = 32;
  const grid = new Map<string, SignalArm[]>();
  for (const { arm } of arms) {
    const k = `${Math.floor(arm.x / cell)},${Math.floor(arm.z / cell)}`;
    let list = grid.get(k);
    if (!list) { list = []; grid.set(k, list); }
    list.push(arm);
  }

  // Unit geometry in pole-local frame: cantilever extends along -x to x = -1.0 (scaled per arm via head offset).
  // Use a single normalized 3.8 m mast arm so every pole stays in one instanced mesh.
  const baseGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.35, 8);
  baseGeo.translate(0, 0.175, 0);
  const postGeo = new THREE.CylinderGeometry(0.085, 0.115, 5.6, 8);
  postGeo.translate(0, 2.8, 0);
  const mastGeo = new THREE.BoxGeometry(3.8, 0.14, 0.14);
  mastGeo.translate(-1.9, 5.38, 0);
  const braceGeo = new THREE.BoxGeometry(1.1, 0.08, 0.08);
  braceGeo.rotateZ(-0.6);
  braceGeo.translate(-0.42, 4.98, 0);
  const poleGeo = mergeParts([baseGeo, postGeo, mastGeo, braceGeo]);

  // Horizontal signal head hanging near the mast tip, facing local +z toward approaching drivers.
  const houseGeo = new THREE.BoxGeometry(1.36, 0.5, 0.34);
  houseGeo.translate(-2.9, 5.38, 0.08);
  const bezelGeo = new THREE.BoxGeometry(1.48, 0.62, 0.04);
  bezelGeo.translate(-2.9, 5.38, -0.09);
  const backRibGeo = new THREE.BoxGeometry(1.22, 0.06, 0.06);
  backRibGeo.translate(-2.9, 5.38, -0.12);
  const mountTopGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8);
  mountTopGeo.translate(-2.9, 5.66, 0.0);
  const mountArmGeo = new THREE.BoxGeometry(0.18, 0.10, 0.22);
  mountArmGeo.translate(-2.9, 5.44, -0.08);
  const visorParts: THREE.BufferGeometry[] = [houseGeo, bezelGeo, backRibGeo, mountTopGeo, mountArmGeo];
  for (const lx of [-3.34, -2.9, -2.46]) {
    const vTop = new THREE.BoxGeometry(0.32, 0.036, 0.22);
    vTop.translate(lx, 5.56, 0.32);
    const vSideL = new THREE.BoxGeometry(0.032, 0.22, 0.16);
    vSideL.translate(lx - 0.15, 5.45, 0.29);
    const vSideR = new THREE.BoxGeometry(0.032, 0.22, 0.16);
    vSideR.translate(lx + 0.15, 5.45, 0.29);
    const rearPod = new THREE.CylinderGeometry(0.13, 0.145, 0.04, 10);
    rearPod.rotateX(Math.PI / 2);
    rearPod.translate(lx, 5.38, -0.12);
    visorParts.push(vTop, vSideL, vSideR, rearPod);
  }
  const housingGeo = mergeParts(visorParts);

  const mkLens = (lx: number) => {
    const g = new THREE.CircleGeometry(0.145, 12);
    g.translate(lx, 5.38, 0.27);
    return g;
  };
  const redGeo = mkLens(-3.34);
  const yellowGeo = mkLens(-2.9);
  const greenGeo = mkLens(-2.46);

  const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b434d });
  const housingMat = new THREE.MeshLambertMaterial({ color: 0x2f3742 });
  const redMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const yellowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

  const n = arms.length;
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, n);
  const housings = new THREE.InstancedMesh(housingGeo, housingMat, n);
  const reds = new THREE.InstancedMesh(redGeo, redMat, n);
  const yellows = new THREE.InstancedMesh(yellowGeo, yellowMat, n);
  const greens = new THREE.InstancedMesh(greenGeo, greenMat, n);
  poles.castShadow = true;
  for (const mesh of [poles, housings, reds, yellows, greens]) {
    mesh.frustumCulled = false;
  }

  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const scl = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < n; i++) {
    const { arm } = arms[i];
    pos.set(arm.x, 0.118, arm.z);
    q.setFromEuler(e.set(0, arm.yaw, 0));
    m.compose(pos, q, scl);
    poles.setMatrixAt(i, m);
    housings.setMatrixAt(i, m);
    reds.setMatrixAt(i, m);
    yellows.setMatrixAt(i, m);
    greens.setMatrixAt(i, m);
  }
  for (const mesh of [poles, housings, reds, yellows, greens]) {
    mesh.instanceMatrix.needsUpdate = true;
  }

  const lastState = new Uint8Array(n).fill(255); // 0=red, 1=yellow, 2=green
  const update = (elapsed: number) => {
    let dirty = false;
    for (let i = 0; i < n; i++) {
      const { j, arm } = arms[i];
      const light = signalLightAt(j, elapsed, arm.axis);
      const code = light === 'red' ? 0 : light === 'yellow' ? 1 : 2;
      if (lastState[i] === code) continue;
      lastState[i] = code;
      dirty = true;
      reds.setColorAt(i, light === 'red' ? COLOR_ON.red : COLOR_OFF.red);
      yellows.setColorAt(i, light === 'yellow' ? COLOR_ON.yellow : COLOR_OFF.yellow);
      greens.setColorAt(i, light === 'green' ? COLOR_ON.green : COLOR_OFF.green);
    }
    if (dirty) {
      if (reds.instanceColor) reds.instanceColor.needsUpdate = true;
      if (yellows.instanceColor) yellows.instanceColor.needsUpdate = true;
      if (greens.instanceColor) greens.instanceColor.needsUpdate = true;
    }
  };
  update(0);

  const group = new THREE.Group();
  group.name = 'traffic_signals';
  group.add(poles, housings, reds, yellows, greens);

  const collidersNear = (x: number, z: number, range = 6): CircleCollider[] => {
    const out: CircleCollider[] = [];
    const r = Math.ceil(range / cell);
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const list = grid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const a of list) {
          if (Math.hypot(a.x - x, a.z - z) <= range + 0.5) {
            out.push({ shape: 'circle', x: a.x, z: a.z, r: 0.18, h: 5.6 });
          }
        }
      }
    }
    return out;
  };

  return {
    group,
    junctions,
    byNode,
    poleCount: n,
    update,
    collidersNear,
    dispose: () => {
      poleGeo.dispose();
      housingGeo.dispose();
      redGeo.dispose();
      yellowGeo.dispose();
      greenGeo.dispose();
      poleMat.dispose();
      housingMat.dispose();
      redMat.dispose();
      yellowMat.dispose();
      greenMat.dispose();
    },
  };
}
