import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { inWater, spanX } from './worldMath';
import { batchStaticLandmarkMeshes } from './landmarkModels';

export interface RiverRouteDef {
  id: string;
  kind: 'sail' | 'wupeng';
  z: number;
  lateral: -1 | 0 | 1;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  scale: number;
  sailColor?: number;
}

export const RIVER_ROUTE_DEFS: RiverRouteDef[] = [
  { id: 'wupeng_qiushui', kind: 'wupeng', z: 2160, lateral: -1, rx: 68, rz: 70, speed: 0.032, phase: 1.57, scale: 1.25 },
  { id: 'sail_qiushui', kind: 'sail', z: 2160, lateral: 0, rx: 340, rz: 72, speed: 0.012, phase: 3.14, scale: 1 },
  { id: 'wupeng_bridge', kind: 'wupeng', z: 2300, lateral: -1, rx: 60, rz: 60, speed: 0.036, phase: 4.2, scale: 1.1 },
  { id: 'sail_south', kind: 'sail', z: 3000, lateral: 0, rx: 300, rz: 64, speed: 0.013, phase: 0.8, scale: 1, sailColor: 0xc8402e },
  { id: 'wupeng_star', kind: 'wupeng', z: 3600, lateral: 0, rx: 120, rz: 60, speed: 0.03, phase: 2.4, scale: 1.15 },
];

export interface RiverRoute {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
}

export interface BirdFlockDef {
  id: string;
  z: number;
  edge: -1 | 0 | 1;
  rx: number;
  rz: number;
  height: number;
  count: number;
  speed: number;
  phase: number;
}

export const BIRD_FLOCK_DEFS: BirdFlockDef[] = [
  { id: 'flock_qiushui', z: 2200, edge: -1, rx: 75, rz: 55, height: 24, count: 6, speed: 0.16, phase: 0.4 },
  { id: 'flock_mid', z: 3000, edge: 0, rx: 110, rz: 60, height: 30, count: 6, speed: 0.12, phase: 2.0 },
  { id: 'flock_south', z: 3600, edge: -1, rx: 70, rz: 50, height: 34, count: 5, speed: 0.14, phase: 3.4 },
];

export interface BirdFlockRoute {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  height: number;
  count: number;
  speed: number;
  phase: number;
}

/** Longest contiguous water span at a given z, used to keep boat and bird loops inside the river. */
export function waterSpanAt(manifest: Manifest, z: number): [number, number] | null {
  const maxX = Math.floor(spanX(manifest));
  let best: [number, number] | null = null;
  let start = -1;
  for (let x = 0; x <= maxX; x += 10) {
    const wet = inWater(x, z, manifest);
    if (wet && start < 0) start = x;
    if (!wet && start >= 0) {
      if (x - start >= 120 && (!best || x - start > best[1] - best[0])) best = [start, x - 10];
      start = -1;
    }
  }
  if (start >= 0 && maxX - start >= 120 && (!best || maxX - start > best[1] - best[0])) best = [start, maxX];
  return best;
}

export function resolveRiverRoute(manifest: Manifest, def: RiverRouteDef): RiverRoute | null {
  const span = waterSpanAt(manifest, def.z);
  if (!span) return null;
  const width = span[1] - span[0];
  const rx = Math.min(def.rx, width * 0.28);
  const margin = 24;
  const cx = def.lateral < 0 ? span[0] + margin + rx : def.lateral > 0 ? span[1] - margin - rx : (span[0] + span[1]) / 2;
  return { cx, cz: def.z, rx, rz: Math.min(def.rz, width * 0.2), speed: def.speed, phase: def.phase };
}

export function boatPoseAt(route: RiverRoute, t: number): { x: number; z: number; yaw: number; bob: number; heel: number } {
  const a = route.phase + t * route.speed;
  const x = route.cx + Math.cos(a) * route.rx;
  const z = route.cz + Math.sin(a) * route.rz;
  const dx = -Math.sin(a) * route.rx * route.speed;
  const dz = Math.cos(a) * route.rz * route.speed;
  return {
    x,
    z,
    yaw: Math.atan2(-dz, dx),
    bob: Math.sin(t * 1.7 + route.phase * 3) * 0.12,
    heel: Math.sin(t * 1.1 + route.phase * 2) * 0.045,
  };
}

export function resolveBirdFlock(manifest: Manifest, def: BirdFlockDef): BirdFlockRoute | null {
  const span = waterSpanAt(manifest, def.z);
  if (!span) return null;
  const width = span[1] - span[0];
  const rx = Math.min(def.rx, width * 0.2);
  const cx = def.edge < 0 ? span[0] + 110 + rx : def.edge > 0 ? span[1] - 110 - rx : (span[0] + span[1]) / 2;
  return { cx, cz: def.z, rx, rz: Math.min(def.rz, width * 0.16), height: def.height, count: def.count, speed: def.speed, phase: def.phase };
}

export function birdPoseAt(route: BirdFlockRoute, index: number, t: number): { x: number; y: number; z: number; yaw: number; flap: number } {
  const base = route.phase + t * route.speed;
  const angle = base + index * 0.42;
  const shrink = 1 - (index % 4) * 0.07;
  const x = route.cx + Math.cos(angle) * route.rx * shrink;
  const z = route.cz + Math.sin(angle) * route.rz * shrink;
  const dx = -Math.sin(angle) * route.rx * shrink;
  const dz = Math.cos(angle) * route.rz * shrink;
  const y = route.height + Math.sin(t * 0.6 + index * 1.1) * 1.8 + (index % 3) * 0.7;
  return {
    x, y, z,
    yaw: Math.atan2(-dz, dx),
    flap: Math.sin(t * 6.5 + index * 1.3 + route.phase * 3) * 0.55,
  };
}

export interface RiverLife {
  group: THREE.Group;
  update(t: number): void;
  dispose(): void;
}

export function buildRiverLife(manifest: Manifest): RiverLife {
  const group = new THREE.Group();
  group.name = 'river_life';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const mat = (color: number, opts: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial => {
    const m = new THREE.MeshLambertMaterial({ color, ...opts });
    materials.push(m);
    return m;
  };
  const basic = (color: number, opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, ...opts });
    materials.push(m);
    return m;
  };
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
  const mesh = (geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    return m;
  };
  const box = (w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh =>
    mesh(sharedGeo(`b:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d)), material, x, y, z);
  const cyl = (rt: number, rb: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 10): THREE.Mesh =>
    mesh(sharedGeo(`cy:${rt}:${rb}:${h}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), material, x, y, z);
  const sphere = (r: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 10): THREE.Mesh =>
    mesh(sharedGeo(`sp:${r}:${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2))), material, x, y, z);
  const tri = (pts: [number, number, number][], material: THREE.Material): THREE.Mesh => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    geo.computeVertexNormals();
    geometries.push(geo);
    return mesh(geo, material);
  };
  const rod = (a: [number, number, number], b: [number, number, number], radius: number, material: THREE.Material, seg = 5): THREE.Mesh => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const len = Math.max(0.001, dir.length());
    const geo = sharedGeo(`rod:${radius}:${len.toFixed(3)}:${seg}`, () => new THREE.CylinderGeometry(radius, radius, len, seg));
    const m = mesh(geo, material, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  };

  const wood = mat(0x8a5a34);
  const woodDark = mat(0x4b3324);
  const deck = mat(0xd9c2a0);
  const metal = mat(0x353b42);
  const hullDark = mat(0x3a2a1c);
  const canopyA = mat(0x2f241c);
  const canopyB = mat(0x3d3025);
  const whiteSail = mat(0xf7f1e3, { side: THREE.DoubleSide });
  const warm = basic(0xffd27a);
  const birdWhite = mat(0xf2f4f6);
  const birdGrey = mat(0xd5dde4);
  const beak = mat(0xe59b3c);

  const buildSail = (sailColor: number): THREE.Group => {
    const g = new THREE.Group();
    const sailAccent = mat(sailColor, { side: THREE.DoubleSide });
    // hull + tapered bow + deck + cabin
    const hull = box(7.4, 1.0, 2.4, wood, -0.2, 0.35, 0);
    g.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.4, 4), wood);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.z = 0.72;
    bow.position.set(4.5, 0.35, 0);
    geometries.push(bow.geometry);
    g.add(bow);
    g.add(box(8.0, 0.16, 2.0, deck, -0.2, 0.93, 0));
    g.add(box(0.1, 0.5, 2.48, woodDark, -0.2, 0.86, 0));
    g.add(box(2.3, 0.78, 1.5, mat(0xe9dfcc), -1.9, 1.36, 0));
    g.add(box(2.4, 0.12, 1.6, woodDark, -1.9, 1.8, 0));
    g.add(box(0.85, 0.32, 0.04, mat(0x3a4a56), -1.5, 1.42, 0.77));
    g.add(box(0.85, 0.32, 0.04, mat(0x3a4a56), -2.2, 1.42, 0.77));
    // mast + boom + sails
    g.add(cyl(0.09, 0.12, 11.2, woodDark, 0.6, 6.55, 0, 8));
    g.add(box(4.2, 0.12, 0.12, woodDark, -1.35, 3.0, 0));
    g.add(tri([[0.62, 3.0, 0.02], [0.62, 11.9, 0.02], [-3.45, 3.1, 0.02]], whiteSail));
    g.add(tri([[0.66, 3.1, 0.05], [0.66, 4.7, 0.05], [-2.95, 3.25, 0.05]], sailAccent));
    g.add(tri([[0.9, 2.7, 0.01], [0.9, 10.2, 0.01], [4.7, 1.6, 0.01]], whiteSail));
    // bowsprit + taut standing rigging + masthead pennant + stern lantern
    g.add(rod([4.45, 1.15, 0], [5.65, 1.52, 0], 0.06, woodDark, 7));
    g.add(rod([0.6, 12.05, 0], [5.6, 1.52, 0], 0.018, woodDark, 5));
    g.add(rod([0.6, 8.4, 0], [-4.05, 1.2, 0], 0.018, woodDark, 5));
    for (const sz of [-1, 1]) g.add(rod([0.6, 7.6, 0], [-0.25, 1.0, sz * 1.02], 0.016, woodDark, 5));
    g.add(tri([[0.6, 12.1, 0], [0.6, 11.45, 0], [1.45, 11.8, 0]], basic(0xc8402e, { side: THREE.DoubleSide })));
    g.add(cyl(0.04, 0.04, 1.2, woodDark, -3.4, 1.35, 0, 6));
    g.add(sphere(0.17, warm, -3.4, 2.0, 0));
    // warm cabin portholes facing both sides
    for (const pz of [-0.78, 0.78]) {
      for (const px of [-2.35, -1.9, -1.45]) {
        const port = cyl(0.105, 0.105, 0.05, pz > 0 ? warm : mat(0x3a4a56), px, 1.4, pz, 10);
        port.rotation.x = Math.PI / 2;
        g.add(port);
      }
    }
    // stern rail with varnished handrail
    for (const pz of [-0.78, 0, 0.78]) g.add(box(0.08, 0.66, 0.08, woodDark, -4.15, 1.0, pz));
    g.add(box(0.09, 0.07, 1.72, woodDark, -4.15, 1.66, 0));
    // lifebuoy accent on the cabin wall
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 6, 14), mat(0xc8402e));
    geometries.push(ring.geometry);
    ring.position.set(-1.9, 1.36, 0.8);
    g.add(ring);
    return g;
  };

  const buildWupeng = (): THREE.Group => {
    const g = new THREE.Group();
    // hull + bow + deck
    g.add(box(6.2, 0.78, 1.9, hullDark, 0.1, 0.18, 0));
    g.add(box(1.3, 0.68, 1.35, hullDark, 3.45, 0.18, 0));
    g.add(box(6.4, 0.12, 2.0, woodDark, 0.1, 0.62, 0));
    g.add(box(6.6, 0.08, 0.14, mat(0x7a5a3a), 0.1, 0.34, 0.95));
    g.add(box(6.6, 0.08, 0.14, mat(0x7a5a3a), 0.1, 0.34, -0.95));
    // arched mat canopy
    for (let i = 0; i < 5; i++) {
      const a = -1.0 + i * 0.5;
      const seg = box(2.6, 0.09, 0.6, i % 2 ? canopyA : canopyB, -0.7, 0.72 + Math.cos(a) * 0.86, Math.sin(a) * 0.76);
      seg.rotation.x = -a;
      g.add(seg);
    }
    for (const px of [-2.0, 0.6]) {
      for (const pz of [-0.72, 0.72]) g.add(box(0.08, 0.52, 0.08, canopyA, px, 0.86, pz));
    }
    // boatman with straw hat and pole
    g.add(cyl(0.16, 0.22, 0.66, mat(0x2a3440), -2.5, 1.02, 0, 8));
    g.add(sphere(0.15, mat(0xd6a27c), -2.5, 1.46, 0, 10));
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.2, 14), mat(0xd8b56a));
    hat.position.set(-2.5, 1.68, 0);
    geometries.push(hat.geometry);
    g.add(hat);
    const pole = cyl(0.025, 0.03, 2.3, wood, -2.15, 1.25, 0.15, 6);
    pole.rotation.z = 0.55;
    g.add(pole);
    // bamboo canopy ribs, woven cargo baskets and stern lantern
    const ribGeo = sharedGeo('wupeng:rib', () => new THREE.TorusGeometry(0.94, 0.032, 5, 12, Math.PI));
    for (const rx of [-1.7, -0.95, -0.2, 0.55]) {
      const rib = mesh(ribGeo, woodDark, rx, 0.72, 0);
      rib.rotation.y = Math.PI / 2;
      g.add(rib);
    }
    for (const [bx, bz] of [[-1.35, 0.32], [0.35, -0.34]] as const) {
      g.add(cyl(0.22, 0.18, 0.28, mat(0x9c7a52), bx, 0.75, bz, 10));
      g.add(cyl(0.24, 0.24, 0.05, woodDark, bx, 1.03, bz, 10));
      g.add(sphere(0.13, mat(0xc8402e), bx + 0.04, 1.1, bz, 8));
    }
    // bow & stern lanterns with warm glowing cores
    for (const [lx, lz, ly] of [[2.44, 0, 1.56], [-3.05, 0, 1.3]] as const) {
      g.add(cyl(0.035, 0.04, lx > 0 ? 0.9 : 1.05, woodDark, lx + 0.25, ly - 0.1, lz, 6));
      g.add(box(0.5, 0.06, 0.06, woodDark, lx + 0.02, ly + 0.32, lz));
      g.add(sphere(0.16, warm, lx, ly, lz));
      g.add(cyl(0.11, 0.08, 0.08, woodDark, lx, ly + 0.2, lz, 8));
      g.add(cyl(0.08, 0.11, 0.06, woodDark, lx, ly - 0.17, lz, 8));
    }
    return g;
  };

  interface BoatItem { group: THREE.Group; route: RiverRoute; scale: number }
  const boats: BoatItem[] = [];
  for (const def of RIVER_ROUTE_DEFS) {
    const route = resolveRiverRoute(manifest, def);
    if (!route) continue;
    const g = def.kind === 'sail' ? buildSail(def.sailColor ?? 0xe7b94f) : buildWupeng();
    g.scale.setScalar(def.scale);
    // Merge each boat's static hull/sail/lantern parts; boat Group transform stays animated.
    batchStaticLandmarkMeshes(g);
    group.add(g);
    boats.push({ group: g, route, scale: def.scale });
  }

  interface BirdItem { group: THREE.Group; wings: [THREE.Group, THREE.Group]; flock: BirdFlockRoute }
  const makeSweptWing = (): THREE.BufferGeometry => {
    const sections = [
      { z: 0, x: 0.06, chord: 0.30, thick: 0.075 },
      { z: -0.36, x: 0.02, chord: 0.34, thick: 0.080 },
      { z: -0.78, x: -0.06, chord: 0.27, thick: 0.060 },
      { z: -1.18, x: -0.15, chord: 0.16, thick: 0.040 },
      { z: -1.48, x: -0.23, chord: 0.025, thick: 0.010 },
    ];
    const pos: number[] = [];
    const idx: number[] = [];
    for (const sec of sections) {
      const half = sec.chord / 2;
      const t = sec.thick / 2;
      // Diamond airfoil cross-section: leading, top, trailing, bottom.
      pos.push(sec.x + half, 0, sec.z, sec.x, t, sec.z, sec.x - half, 0, sec.z, sec.x, -t, sec.z);
    }
    for (let i = 0; i < sections.length - 1; i++) {
      const a = i * 4;
      const b = a + 4;
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4;
        idx.push(a + k, b + k, a + n, a + n, b + k, b + n);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  const birdWingGeo = sharedGeo('bird:wing', makeSweptWing);
  const birdBodyGeo = sharedGeo('bird:body', () => new THREE.CapsuleGeometry(0.105, 0.36, 5, 10));
  const birdBeakGeo = sharedGeo('bird:beak', () => new THREE.ConeGeometry(0.05, 0.16, 6));
  const birdTailGeo = sharedGeo('bird:tail', () => new THREE.ConeGeometry(0.13, 0.42, 5));
  const birdCrownMat = mat(0xc8402e);
  const buildBird = (): { group: THREE.Group; wings: [THREE.Group, THREE.Group] } => {
    const g = new THREE.Group();
    const body = mesh(birdBodyGeo, birdWhite, 0, 0, 0);
    body.rotation.z = Math.PI / 2;
    g.add(body);
    const neck = cyl(0.045, 0.065, 0.26, birdWhite, 0.30, 0.12, 0, 8);
    neck.rotation.z = -0.85;
    g.add(neck);
    g.add(sphere(0.085, birdWhite, 0.43, 0.19, 0));
    const beakMesh = mesh(birdBeakGeo, beak, 0.53, 0.18, 0);
    beakMesh.rotation.z = -Math.PI / 2;
    g.add(beakMesh);
    g.add(sphere(0.032, birdCrownMat, 0.43, 0.265, 0));
    const tail = mesh(birdTailGeo, birdGrey, -0.38, 0.01, 0);
    tail.rotation.z = Math.PI / 2;
    g.add(tail);
    const wingL = new THREE.Mesh(birdWingGeo, birdGrey);
    const wingR = new THREE.Mesh(birdWingGeo, birdGrey);
    wingR.scale.z = -1;
    const pivotL = new THREE.Group();
    pivotL.userData.dynamic = true;
    pivotL.position.set(0.02, 0.02, 0);
    pivotL.add(wingL);
    const pivotR = new THREE.Group();
    pivotR.userData.dynamic = true;
    pivotR.position.set(0.02, 0.02, 0);
    pivotR.add(wingR);
    g.add(pivotL, pivotR);
    g.scale.setScalar(1.55);
    // Merge body/neck/tail; dynamic wing pivots stay intact so wings still flap individually.
    batchStaticLandmarkMeshes(g);
    return { group: g, wings: [pivotL, pivotR] };
  };
  const birds: BirdItem[] = [];
  const birdFlocks: BirdFlockRoute[] = [];
  for (const def of BIRD_FLOCK_DEFS) {
    const flock = resolveBirdFlock(manifest, def);
    if (!flock) continue;
    birdFlocks.push(flock);
    for (let i = 0; i < flock.count; i++) {
      const b = buildBird();
      group.add(b.group);
      birds.push({ group: b.group, wings: b.wings, flock });
    }
  }

  const update = (t: number): void => {
    for (const b of boats) {
      const p = boatPoseAt(b.route, t);
      b.group.position.set(p.x, p.bob - 0.12, p.z);
      b.group.rotation.y = p.yaw;
      b.group.rotation.x = p.heel;
    }
    let cursor = 0;
    for (const route of birdFlocks) {
      for (let i = 0; i < route.count; i++) {
        const b = birds[cursor++];
        if (!b) break;
        const p = birdPoseAt(route, i, t);
        b.group.position.set(p.x, p.y, p.z);
        b.group.rotation.y = p.yaw;
        b.group.rotation.z = p.flap * 0.12;
        b.wings[0].rotation.x = 0.25 + p.flap;
        b.wings[1].rotation.x = -(0.25 + p.flap);
      }
    }
  };
  update(0);

  return {
    group,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
