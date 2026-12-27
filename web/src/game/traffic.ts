import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import {
  axisFromDir, collectSignalJunctions, junctionNodeKey, signalLightAt,
  type SignalAxis, type SignalJunction,
} from './trafficSignals';
import { hash2, type BoxCollider } from './worldMath';
import { collectRoadNodes } from './roadNetwork';

export interface PolyRoute {
  id: string;
  pts: [number, number][];
  cum: number[];
  totalLen: number;
  halfWidth: number;
  isBridge: boolean;
  oneway: boolean;
}

export interface GraphEdge extends PolyRoute {
  edgeId: number;
  roadIdx: number;
  fromNode: string;
  toNode: string;
  lanes: number[];
  startDir: [number, number];
  endDir: [number, number];
  signalEnd: SignalJunction | null;
  endAxis: SignalAxis;
}

export interface RoadGraph {
  edges: GraphEdge[];
  outgoing: Map<string, number[]>;
  signals: Map<string, SignalJunction>;
}

export interface TrafficCar {
  route: PolyRoute;
  edgeId: number;
  s: number;
  dist0: number;
  /** Target cruise speed (m/s). */
  cruiseSpeed: number;
  /** Current speed (m/s), smoothly modulated by signals and lead cars. */
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  color: number;
  scale: number;
  turnCount: number;
  /** Seed for deterministic turn selection at intersections. */
  seed: number;
  /** Current world pose, synced with the instanced matrices on every update. */
  x: number;
  z: number;
  yaw: number;
}

export interface CityTraffic {
  group: THREE.Group;
  count: number;
  cars: TrafficCar[];
  graph: RoadGraph;
  update(elapsed: number): void;
  setNight(active: boolean): void;
  collidersNear(x: number, z: number, range?: number): BoxCollider[];
  dispose(): void;
}

const CAR_COLORS = [
  0xe8ecef, // pearl white
  0x2d3a4b, // navy slate
  0xc8402e, // Nanchang red
  0xd4d9dc, // silver
  0x36648b, // steel blue
  0x4f5a66, // gunmetal
  0xd8b24a, // taxi gold
  0x2b6e5e, // teal
];

function buildPolyStats(pts: [number, number][]): { cum: number[]; totalLen: number } | null {
  if (pts.length < 2) return null;
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    total += d < 0.01 ? 0 : d;
    cum.push(total);
  }
  return total >= 12 ? { cum, totalLen: total } : null;
}

function unitVec(ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}

function lanesForEdge(halfWidth: number, isBridge: boolean, oneway: boolean): number[] {
  const totalW = halfWidth * 2;
  if (isBridge) {
    const roadW = totalW - Math.min(4.4, totalW * 0.078) * 2 - 0.52;
    return [roadW * 0.085, roadW * 0.255, roadW * 0.415];
  }
  if (oneway) {
    if (totalW >= 10) return [-(halfWidth - 0.35) * 0.66, 0, (halfWidth - 0.35) * 0.66];
    if (totalW >= 7) return [-(halfWidth - 0.35) * 0.5, (halfWidth - 0.35) * 0.5];
    return [0];
  }
  return [Math.max(2.0, Math.min(halfWidth * 0.44, 3.2))];
}

function sampleRoute(route: PolyRoute, s: number): { x: number; z: number; tx: number; tz: number } {
  const clamped = Math.max(0, Math.min(route.totalLen, s));
  const cum = route.cum;
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const segLen = Math.max(0.001, cum[lo + 1] - cum[lo]);
  const f = (clamped - cum[lo]) / segLen;
  const [x1, z1] = route.pts[lo];
  const [x2, z2] = route.pts[lo + 1];
  return {
    x: x1 + (x2 - x1) * f,
    z: z1 + (z2 - z1) * f,
    tx: (x2 - x1) / segLen,
    tz: (z2 - z1) / segLen,
  };
}

function poseOnEdge(edge: GraphEdge, s: number, laneOffset: number): { x: number; z: number; yaw: number } {
  const sample = sampleRoute(edge, s);
  // Right-hand offset in Three.js Y-up coords: forward × up = (-tz, 0, tx).
  const rx = -sample.tz;
  const rz = sample.tx;
  return {
    x: sample.x + rx * laneOffset,
    z: sample.z + rz * laneOffset,
    yaw: Math.atan2(sample.tx, sample.tz),
  };
}

/**
 * Build a directed arterial road graph split at shared arterial intersections,
 * paired with dedicated bridge corridors. Every edge runs strictly forward (s: 0 -> totalLen).
 */
export function buildRoadGraph(
  manifest: Manifest,
  signalMap?: Map<string, SignalJunction>,
): RoadGraph {
  const signals = signalMap ?? new Map(collectSignalJunctions(manifest).map((j) => [j.key, j]));
  const edges: GraphEdge[] = [];
  const outgoing = new Map<string, number[]>();

  const pushEdge = (
    id: string, roadIdx: number, pts: [number, number][],
    halfWidth: number, isBridge: boolean, oneway: boolean,
  ): void => {
    const stats = buildPolyStats(pts);
    if (!stats) return;
    if (isBridge && stats.totalLen < 140) return;
    const fromNode = junctionNodeKey(pts[0][0], pts[0][1]);
    const toNode = junctionNodeKey(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const startDir = unitVec(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    const endDir = unitVec(pts[pts.length - 2][0], pts[pts.length - 2][1], pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const signalEnd = isBridge ? null : (signals.get(toNode) ?? null);
    const edgeId = edges.length;
    edges.push({
      edgeId, id, roadIdx, fromNode, toNode, pts,
      cum: stats.cum, totalLen: stats.totalLen,
      halfWidth, isBridge, oneway,
      lanes: lanesForEdge(halfWidth, isBridge, oneway),
      startDir, endDir, signalEnd,
      endAxis: axisFromDir(endDir[0], endDir[1]),
    });
    if (!isBridge) {
      let list = outgoing.get(fromNode);
      if (!list) { list = []; outgoing.set(fromNode, list); }
      list.push(edgeId);
    }
  };

  // Three real cross-river bridges as dedicated corridors.
  for (const b of manifest.bridges) {
    if (b.kind === 'tunnel') continue;
    const pts: [number, number][] = [[b.x1, b.z1], [b.x2, b.z2]];
    const revPts: [number, number][] = [[b.x2, b.z2], [b.x1, b.z1]];
    pushEdge(b.id, -1, pts, b.half_width, true, false);
    pushEdge(b.id, -1, revPts, b.half_width, true, false);
  }

  // Shared arterial nodes tell us where to split roads so traffic can turn at intersections.
  const nodeRoads = collectRoadNodes(
    manifest,
    (road) => !road.crossing_id && road.class === 'arterial' && road.points.length >= 2,
  );

  manifest.roads.forEach((road, ri) => {
    if (road.crossing_id || road.class !== 'arterial' || road.points.length < 2) return;
    const oneway = Boolean(road.oneway);
    const hw = road.width / 2;
    const pts = road.points;
    let start = 0;
    for (let i = 1; i < pts.length; i++) {
      const isEnd = i === pts.length - 1;
      const isSplit = !isEnd && (nodeRoads.get(junctionNodeKey(pts[i][0], pts[i][1]))?.roads.size ?? 0) >= 2;
      if (!isEnd && !isSplit) continue;
      const seg = pts.slice(start, i + 1).map(([x, z]) => [x, z] as [number, number]);
      pushEdge(`road_${ri}_${start}`, ri, seg, hw, false, oneway);
      if (!oneway) {
        const rev = [...seg].reverse();
        pushEdge(`road_${ri}_${start}_r`, ri, rev, hw, false, false);
      }
      start = i;
    }
  });

  return { edges, outgoing, signals };
}

function pickNextEdge(car: TrafficCar, current: GraphEdge, graph: RoadGraph): GraphEdge | null {
  const candidates = graph.outgoing.get(current.toNode);
  if (!candidates || !candidates.length) return null;
  const nonUturn = candidates.filter((eid) => {
    const next = graph.edges[eid];
    if (next.roadIdx !== current.roadIdx) return true;
    const dot = current.endDir[0] * next.startDir[0] + current.endDir[1] * next.startDir[1];
    return dot > -0.92;
  });
  const pool = nonUturn.length ? nonUturn : candidates;
  if (pool.length === 1) return graph.edges[pool[0]];

  let best = graph.edges[pool[0]];
  let bestScore = -Infinity;
  for (let i = 0; i < pool.length; i++) {
    const next = graph.edges[pool[i]];
    const dot = current.endDir[0] * next.startDir[0] + current.endDir[1] * next.startDir[1];
    // Favor straight continuations while still allowing deterministic turns across the network.
    const jitter = hash2(car.seed * 73.1 + car.turnCount * 19.7, next.edgeId * 3.13);
    const score = dot * 0.72 + jitter * 0.55;
    if (score > bestScore) {
      bestScore = score;
      best = next;
    }
  }
  return best;
}

/** Deterministic route and vehicle selection along bridges and connected arterial edges. */
export function buildTrafficCars(
  manifest: Manifest,
  maxCars = 420,
  signalMap?: Map<string, SignalJunction>,
): TrafficCar[] {
  return buildTrafficFromGraph(buildRoadGraph(manifest, signalMap), maxCars);
}

function buildTrafficFromGraph(graph: RoadGraph, maxCars: number): TrafficCar[] {
  const cars: TrafficCar[] = [];

  // Populate the three real bridges first (5 cars per direction = 10 per bridge).
  const bridgeGroups = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    if (!e.isBridge) continue;
    let list = bridgeGroups.get(e.id);
    if (!list) { list = []; bridgeGroups.set(e.id, list); }
    list.push(e);
  }
  let ri = 0;
  for (const pair of bridgeGroups.values()) {
    const desired = 10;
    for (let k = 0; k < desired && cars.length < maxCars; k++) {
      const edge = pair[k % pair.length];
      const seed = hash2(ri * 37.3 + k * 11.7, edge.totalLen * 0.13);
      const seed2 = hash2(k * 19.1 + 3.1, ri * 23.7 + 7.9);
      const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
      const laneOffset = edge.lanes[Math.floor(seed2 * edge.lanes.length) % edge.lanes.length];
      const s = ((k + seed * 0.4) / desired) * edge.totalLen;
      const cruiseSpeed = 15 + seed2 * 6;
      const color = CAR_COLORS[Math.floor(seed * CAR_COLORS.length) % CAR_COLORS.length];
      const scale = 0.94 + seed2 * 0.14;
      const pose = poseOnEdge(edge, s, laneOffset);
      cars.push({
        route: edge, edgeId: edge.edgeId, s, dist0: s,
        cruiseSpeed, speed: cruiseSpeed, dir, laneOffset,
        color, scale, turnCount: 0, seed, ...pose,
      });
    }
    ri++;
  }

  // Spread remaining vehicles across longest arterial edges (preferring signal-connected segments).
  const arterials = graph.edges
    .filter((e) => !e.isBridge && e.totalLen >= 120)
    .sort((a, b) => {
      const bonusA = (a.signalEnd ? 160 : 0) + (graph.outgoing.get(a.toNode)?.length ? 120 : 0);
      const bonusB = (b.signalEnd ? 160 : 0) + (graph.outgoing.get(b.toNode)?.length ? 120 : 0);
      return (b.totalLen + bonusB) - (a.totalLen + bonusA);
    });

  // Spread the remaining vehicles evenly over the long-arterial list instead of piling
  // them onto the longest few edges, so most districts get some street traffic.
  const budget = Math.max(0, maxCars - cars.length);
  const chosen = Math.min(arterials.length, budget);
  for (let k = 0; k < chosen; k++) {
    const rank = Math.floor(((k + 0.5) * arterials.length) / chosen);
    const edge = arterials[rank];
    const seed = hash2((ri + rank) * 37.3 + k * 11.7, edge.totalLen * 0.13);
    const seed2 = hash2(k * 19.1 + 3.1, (ri + rank) * 23.7 + 7.9);
    const dir: 1 | -1 = edge.oneway ? 1 : (k % 2 === 0 ? 1 : -1);
    const laneOffset = edge.lanes[Math.floor(seed2 * edge.lanes.length) % edge.lanes.length];
    const clampedS = Math.min(edge.totalLen - 4, Math.max(2, (0.15 + seed * 0.7) * edge.totalLen));
    const cruiseSpeed = 10 + seed2 * 5.5;
    const color = CAR_COLORS[Math.floor(seed * CAR_COLORS.length) % CAR_COLORS.length];
    const scale = 0.94 + seed2 * 0.14;
    const pose = poseOnEdge(edge, clampedS, laneOffset);
    cars.push({
      route: edge, edgeId: edge.edgeId, s: clampedS, dist0: clampedS,
      cruiseSpeed, speed: cruiseSpeed, dir, laneOffset,
      color, scale, turnCount: 0, seed, ...pose,
    });
  }
  return cars;
}

const STEP_S = 0.1;
const MAX_STEPS_PER_UPDATE = 45;
const STOP_BUFFER_M = 2.4;
const SIGNAL_LOOKAHEAD_M = 28;
const FOLLOW_STOP_GAP_M = 6.5;
const FOLLOW_SLOW_GAP_M = 15.0;

/**
 * Advance the traffic simulation by `dt` seconds with signal compliance,
 * same-lane car-following, and connected intersection routing.
 */
export function stepTrafficCars(cars: TrafficCar[], graph: RoadGraph, simTime: number, dt: number): void {
  // Bucket cars by edge for O(n) same-lane car-following lookup.
  const byEdge = new Map<number, TrafficCar[]>();
  for (const car of cars) {
    let list = byEdge.get(car.edgeId);
    if (!list) { list = []; byEdge.set(car.edgeId, list); }
    list.push(car);
  }

  for (const car of cars) {
    const edge = graph.edges[car.edgeId];
    let targetSpeed = car.cruiseSpeed;

    // 1. Signalized intersection approach check (stop cleanly behind the painted stop bar).
    if (edge.signalEnd) {
      const stopS = Math.max(0, edge.totalLen - (edge.signalEnd.maxHalf + 5.2));
      const distToBar = stopS - car.s;
      if (distToBar >= -0.4 && distToBar <= SIGNAL_LOOKAHEAD_M) {
        const light = signalLightAt(edge.signalEnd, simTime, edge.endAxis);
        if (light === 'red' || (light === 'yellow' && distToBar > 4.0)) {
          const brake = Math.max(0, Math.min(1, (distToBar - STOP_BUFFER_M) / 14));
          targetSpeed = Math.min(targetSpeed, car.cruiseSpeed * brake);
        }
      }
    }

    // 2. Car-following on the same directed edge and lane.
    const peers = byEdge.get(car.edgeId);
    if (peers && peers.length > 1) {
      let minGap = Infinity;
      let leadSpeed = targetSpeed;
      for (const other of peers) {
        if (other === car) continue;
        if (Math.abs(other.laneOffset - car.laneOffset) > 1.4) continue;
        const gap = other.s - car.s;
        if (gap > 0 && gap < minGap) {
          minGap = gap;
          leadSpeed = other.speed;
        }
      }
      if (minGap < FOLLOW_STOP_GAP_M) {
        targetSpeed = 0;
      } else if (minGap < FOLLOW_SLOW_GAP_M) {
        const f = (minGap - FOLLOW_STOP_GAP_M) / (FOLLOW_SLOW_GAP_M - FOLLOW_STOP_GAP_M);
        targetSpeed = Math.min(targetSpeed, leadSpeed + (car.cruiseSpeed - leadSpeed) * f);
      }
    }

    // Smooth acceleration / braking so vehicles settle naturally at red lights.
    const rate = targetSpeed < car.speed ? 9.5 : 5.2;
    if (car.speed < targetSpeed) car.speed = Math.min(targetSpeed, car.speed + rate * dt);
    else car.speed = Math.max(targetSpeed, car.speed - rate * dt);

    let nextS = car.s + car.speed * dt;
    let curEdge = edge;
    let guard = 0;
    while (nextS >= curEdge.totalLen && guard < 4) {
      guard++;
      const over = nextS - curEdge.totalLen;
      if (curEdge.isBridge) {
        nextS = over % curEdge.totalLen;
        break;
      }
      const nextEdge = pickNextEdge(car, curEdge, graph);
      if (!nextEdge) {
        // True dead end: loop back to the edge start without crashing.
        nextS = over % curEdge.totalLen;
        break;
      }
      car.turnCount++;
      car.edgeId = nextEdge.edgeId;
      car.route = nextEdge;
      car.dir = nextEdge.oneway ? 1 : car.dir;
      car.laneOffset = nextEdge.lanes[Math.floor(hash2(car.seed, car.turnCount) * nextEdge.lanes.length) % nextEdge.lanes.length];
      curEdge = nextEdge;
      nextS = over;
    }
    car.s = Math.max(0, Math.min(curEdge.totalLen - 0.01, nextS));
    const pose = poseOnEdge(curEdge, car.s, car.laneOffset);
    car.x = pose.x;
    car.z = pose.z;
    car.yaw = pose.yaw;
  }
}

export function buildCityTraffic(
  manifest: Manifest,
  maxCars = 420,
  signalMap?: Map<string, SignalJunction>,
): CityTraffic | null {
  const graph = buildRoadGraph(manifest, signalMap);
  const cars = buildTrafficFromGraph(graph, maxCars);
  if (!cars.length) return null;

  const group = new THREE.Group();
  group.name = 'city_traffic';

  // Sleek extruded sedan silhouette + exposed glass cabin + wheels + taxi signs (6 instanced draw calls total).
  const profile = new THREE.Shape();
  profile.moveTo(-2.12, 0.28);
  profile.lineTo(-2.15, 0.72);
  profile.lineTo(-1.82, 0.86);
  profile.lineTo(-1.18, 0.88);
  profile.lineTo(-0.78, 1.38);
  profile.lineTo(0.58, 1.38);
  profile.lineTo(1.12, 0.88);
  profile.lineTo(1.98, 0.78);
  profile.lineTo(2.14, 0.56);
  profile.lineTo(2.12, 0.28);
  profile.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(profile, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
  bodyGeo.translate(0, 0, -0.86);
  bodyGeo.rotateY(-Math.PI / 2);

  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.21, 0.94);
  cabinShape.lineTo(-0.83, 1.46);
  cabinShape.lineTo(0.65, 1.46);
  cabinShape.lineTo(1.18, 0.94);
  cabinShape.closePath();
  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, { depth: 1.54, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 1 });
  cabinGeo.translate(0, 0, -0.77);
  cabinGeo.rotateY(-Math.PI / 2);

  // Thin painted roof cap sitting on top of the glazed greenhouse so pillars & windows read clearly.
  const roofGeo = new THREE.BoxGeometry(1.42, 0.06, 1.32);
  roofGeo.translate(0, 1.46, -0.06);
  const bodyGeoFinal = mergeSimpleGeometries([bodyGeo, roofGeo]);
  bodyGeo.dispose();
  roofGeo.dispose();

  const taxiSignGeo = new THREE.BoxGeometry(0.46, 0.16, 0.22);
  taxiSignGeo.translate(0, 1.56, -0.06);

  const wheelParts: THREE.BufferGeometry[] = [];
  for (const [wx, wz] of [[-0.86, -1.28], [0.86, -1.28], [-0.86, 1.32], [0.86, 1.32]]) {
    const w = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
    w.rotateZ(Math.PI / 2);
    w.translate(wx, 0.32, wz);
    wheelParts.push(w);
  }
  const wheelGeo = mergeSimpleGeometries(wheelParts);
  wheelParts.forEach((w) => w.dispose());

  const headGeo = new THREE.BoxGeometry(1.48, 0.14, 0.12);
  headGeo.translate(0, 0.62, 2.20);
  const tailGeo = new THREE.BoxGeometry(1.52, 0.14, 0.12);
  tailGeo.translate(0, 0.68, -2.20);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.32 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x162230, roughness: 0.18, metalness: 0.62 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.85, metalness: 0.08 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f, toneMapped: false });
  const taxiMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a, toneMapped: false });

  const n = cars.length;
  const taxiIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (cars[i].color === 0xd8b24a || cars[i].color === 0x2b6e5e) taxiIndices.push(i);
  }
  const bodies = new THREE.InstancedMesh(bodyGeoFinal, bodyMat, n);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
  const wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, n);
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);
  const tails = new THREE.InstancedMesh(tailGeo, tailMat, n);
  const taxiSigns = new THREE.InstancedMesh(taxiSignGeo, taxiMat, Math.max(1, taxiIndices.length));
  taxiSigns.visible = taxiIndices.length > 0;
  bodies.castShadow = true;
  bodies.receiveShadow = true;
  for (const mesh of [bodies, cabins, wheels, heads, tails, taxiSigns]) {
    mesh.frustumCulled = false;
  }

  const col = new THREE.Color();
  cars.forEach((car, i) => {
    col.setHex(car.color);
    bodies.setColorAt(i, col);
  });
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;

  heads.visible = false;
  tails.visible = false;
  group.add(bodies, cabins, wheels, heads, tails, taxiSigns);

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const scl = new THREE.Vector3();
  const taxiSlot = new Int16Array(n).fill(-1);
  taxiIndices.forEach((carIdx, slot) => { taxiSlot[carIdx] = slot; });

  const syncMatrices = () => {
    for (let i = 0; i < n; i++) {
      const car = cars[i];
      const yBase = car.route.isBridge ? 0.22 : 0.04;
      pos.set(car.x, yBase, car.z);
      quat.setFromEuler(eul.set(0, car.yaw, 0));
      scl.set(car.scale, car.scale, car.scale);
      mat.compose(pos, quat, scl);
      bodies.setMatrixAt(i, mat);
      cabins.setMatrixAt(i, mat);
      wheels.setMatrixAt(i, mat);
      const tSlot = taxiSlot[i];
      if (tSlot >= 0) taxiSigns.setMatrixAt(tSlot, mat);
      if (heads.visible) heads.setMatrixAt(i, mat);
      if (tails.visible) tails.setMatrixAt(i, mat);
    }
    bodies.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true;
    if (taxiSigns.visible) taxiSigns.instanceMatrix.needsUpdate = true;
    if (heads.visible) heads.instanceMatrix.needsUpdate = true;
    if (tails.visible) tails.instanceMatrix.needsUpdate = true;
  };

  let simTime = 0;
  const update = (elapsed: number) => {
    if (elapsed > simTime) {
      let remaining = elapsed - simTime;
      let steps = 0;
      while (remaining > 1e-4 && steps < MAX_STEPS_PER_UPDATE) {
        const dt = Math.min(STEP_S, remaining);
        stepTrafficCars(cars, graph, simTime, dt);
        simTime += dt;
        remaining -= dt;
        steps++;
      }
      if (remaining > 1e-4) simTime = elapsed;
    } else if (elapsed < simTime - 1e-4) {
      simTime = elapsed;
    }
    syncMatrices();
  };

  const setNight = (active: boolean) => {
    heads.visible = active;
    tails.visible = active;
    if (active) syncMatrices();
  };

  /** Oriented boxes for cars within range + 2.6 m of (x, z); d runs along the car's forward (+z local) axis. */
  const collidersNear = (x: number, z: number, range = 6): BoxCollider[] => {
    const out: BoxCollider[] = [];
    const reach = range + 2.6;
    for (let i = 0; i < n; i++) {
      const car = cars[i];
      if (Math.hypot(car.x - x, car.z - z) > reach) continue;
      out.push({
        shape: 'box',
        x: car.x,
        z: car.z,
        w: 1.92 * car.scale,
        d: 4.3 * car.scale,
        h: 1.55 * car.scale,
        yaw: car.yaw,
      });
    }
    return out;
  };

  syncMatrices();

  return {
    group,
    count: n,
    cars,
    graph,
    update,
    setNight,
    collidersNear,
    dispose: () => {
      bodyGeoFinal.dispose();
      cabinGeo.dispose();
      wheelGeo.dispose();
      taxiSignGeo.dispose();
      headGeo.dispose();
      tailGeo.dispose();
      bodyMat.dispose();
      cabinMat.dispose();
      wheelMat.dispose();
      taxiMat.dispose();
      headMat.dispose();
      tailMat.dispose();
    },
  };
}

function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIdx);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    pos.set(p.array as Float32Array, vOff * 3);
    if (n) nor.set(n.array as Float32Array, vOff * 3);
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[iOff + i] = g.index.getX(i) + vOff;
      iOff += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) idx[iOff + i] = vOff + i;
      iOff += p.count;
    }
    vOff += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
