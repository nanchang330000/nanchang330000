import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { hash2, type BoxCollider } from './worldMath';

interface PolyRoute {
  id: string;
  pts: [number, number][];
  cum: number[];
  totalLen: number;
  halfWidth: number;
  isBridge: boolean;
  oneway: boolean;
}

export interface TrafficCar {
  route: PolyRoute;
  dist0: number;
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  color: number;
  scale: number;
  /** Current world pose, synced with the instanced matrices on every update. */
  x: number;
  z: number;
  yaw: number;
}

export interface CityTraffic {
  group: THREE.Group;
  count: number;
  cars: TrafficCar[];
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

function makeRoute(id: string, pts: [number, number][], halfWidth: number, isBridge: boolean, oneway = false): PolyRoute | null {
  if (pts.length < 2) return null;
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dz = pts[i][1] - pts[i - 1][1];
    const d = Math.hypot(dx, dz);
    if (d < 0.01) {
      cum.push(total);
      continue;
    }
    total += d;
    cum.push(total);
  }
  if (total < 140) return null;
  return { id, pts, cum, totalLen: total, halfWidth, isBridge, oneway };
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
  const tx = (x2 - x1) / segLen;
  const tz = (z2 - z1) / segLen;
  return {
    x: x1 + (x2 - x1) * f,
    z: z1 + (z2 - z1) * f,
    tx,
    tz,
  };
}

function carPose(
  route: PolyRoute, dist0: number, speed: number, dir: 1 | -1, laneOffset: number, elapsed: number,
): { x: number; z: number; yaw: number } {
  const len = route.totalLen;
  let s = (dist0 + dir * speed * elapsed) % len;
  if (s < 0) s += len;
  const sample = sampleRoute(route, s);
  // right-hand traffic offset perpendicular to travel direction
  const fx = sample.tx * dir;
  const fz = sample.tz * dir;
  const rx = -fz;
  const rz = fx;
  return { x: sample.x + rx * laneOffset, z: sample.z + rz * laneOffset, yaw: Math.atan2(fx, fz) };
}

/** Deterministic route and vehicle selection along major arterial roads and cross-river bridges. */
export function buildTrafficCars(manifest: Manifest, maxCars = 92): TrafficCar[] {
  const routes: PolyRoute[] = [];
  // Always populate the three real bridges so river crossings feel alive day and night.
  for (const b of manifest.bridges) {
    if (b.kind === 'tunnel') continue;
    const r = makeRoute(b.id, [[b.x1, b.z1], [b.x2, b.z2]], b.half_width, true);
    if (r) routes.push(r);
  }

  const arterials: PolyRoute[] = [];
  for (let ri = 0; ri < manifest.roads.length; ri++) {
    const road = manifest.roads[ri];
    if (road.crossing_id || road.class !== 'arterial') continue;
    if (road.points.length < 2) continue;
    const pts = road.points.map(([x, z]) => [x, z] as [number, number]);
    const r = makeRoute(`road_${ri}`, pts, road.width / 2, false, Boolean(road.oneway));
    if (r) arterials.push(r);
  }
  arterials.sort((a, b) => b.totalLen - a.totalLen);
  for (const r of arterials.slice(0, 32)) routes.push(r);

  const cars: TrafficCar[] = [];
  for (let ri = 0; ri < routes.length && cars.length < maxCars; ri++) {
    const route = routes[ri];
    const desired = route.isBridge ? 10 : route.totalLen > 520 ? 3 : 2;
    const totalW = route.halfWidth * 2;
    const bridgeRoadW = totalW - Math.min(4.4, totalW * 0.078) * 2 - 0.52;
    const bridgeLanes = [bridgeRoadW * 0.085, bridgeRoadW * 0.255, bridgeRoadW * 0.415];
    const onewayLanes = totalW >= 10
      ? [-(route.halfWidth - 0.35) * 0.66, 0, (route.halfWidth - 0.35) * 0.66]
      : totalW >= 7
        ? [-(route.halfWidth - 0.35) * 0.5, (route.halfWidth - 0.35) * 0.5]
        : [0];
    for (let k = 0; k < desired && cars.length < maxCars; k++) {
      const seed = hash2(ri * 37.3 + k * 11.7, route.totalLen * 0.13);
      const seed2 = hash2(k * 19.1 + 3.1, ri * 23.7 + 7.9);
      const dir: 1 | -1 = route.oneway ? 1 : (k % 2 === 0 ? 1 : -1);
      const laneOffset = route.isBridge
        ? bridgeLanes[Math.floor(seed2 * bridgeLanes.length) % bridgeLanes.length]
        : route.oneway
          ? onewayLanes[k % onewayLanes.length]
          : Math.max(2.0, Math.min(route.halfWidth * 0.44, 3.2));
      const dist0 = ((k + seed * 0.4) / desired) * route.totalLen;
      const speed = (route.isBridge ? 15 : 11) + seed2 * 6;
      const color = CAR_COLORS[Math.floor(seed * CAR_COLORS.length) % CAR_COLORS.length];
      const scale = 0.94 + seed2 * 0.14;
      const pose = carPose(route, dist0, speed, dir, laneOffset, 0);
      cars.push({ route, dist0, speed, dir, laneOffset, color, scale, ...pose });
    }
  }
  return cars;
}

export function buildCityTraffic(manifest: Manifest, maxCars = 92): CityTraffic | null {
  const cars = buildTrafficCars(manifest, maxCars);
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
  // Rotate so profile +x (front of car) aligns with +z travel direction.
  bodyGeo.rotateY(-Math.PI / 2);

  // Slightly proud on sides, roof slope, windshield, and rear glass so bevelled body never hides it.
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.21, 0.94);
  cabinShape.lineTo(-0.83, 1.46);
  cabinShape.lineTo(0.65, 1.46);
  cabinShape.lineTo(1.18, 0.94);
  cabinShape.closePath();
  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, { depth: 1.92, bevelEnabled: false });
  cabinGeo.translate(0, 0, -0.96);
  cabinGeo.rotateY(-Math.PI / 2);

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
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
  const wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, n);
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);
  const tails = new THREE.InstancedMesh(tailGeo, tailMat, n);
  const taxiSigns = new THREE.InstancedMesh(taxiSignGeo, taxiMat, Math.max(1, taxiIndices.length));
  taxiSigns.visible = taxiIndices.length > 0;
  bodies.castShadow = true;
  bodies.receiveShadow = true;
  bodies.frustumCulled = false;
  cabins.frustumCulled = false;
  wheels.frustumCulled = false;
  heads.frustumCulled = false;
  tails.frustumCulled = false;
  taxiSigns.frustumCulled = false;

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

  const update = (elapsed: number) => {
    for (let i = 0; i < n; i++) {
      const car = cars[i];
      const pose = carPose(car.route, car.dist0, car.speed, car.dir, car.laneOffset, elapsed);
      car.x = pose.x;
      car.z = pose.z;
      car.yaw = pose.yaw;
      const yBase = car.route.isBridge ? 0.22 : 0.04;
      pos.set(pose.x, yBase, pose.z);
      quat.setFromEuler(eul.set(0, pose.yaw, 0));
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

  const setNight = (active: boolean) => {
    heads.visible = active;
    tails.visible = active;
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

  update(0);

  return {
    group,
    count: n,
    cars,
    update,
    setNight,
    collidersNear,
    dispose: () => {
      bodyGeo.dispose();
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
