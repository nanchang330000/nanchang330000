import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './worldMath';

export interface CrossingGeometry {
  bridge_deck_length_pad: number;
  tunnel_ramp_length: number;
  tunnel_mouth_inset: number;
  tunnel_mouth_min_half: number;
  tunnel_ramp_wall_pad: number;
}

const DEFAULT_CROSSING_GEOMETRY: CrossingGeometry = {
  bridge_deck_length_pad: 80,
  tunnel_ramp_length: 78,
  tunnel_mouth_inset: 7.5,
  tunnel_mouth_min_half: 9,
  tunnel_ramp_wall_pad: 6.4,
};

export interface BridgeDef {
  id: string;
  name: string;
  kind: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half_width: number;
}

export interface BridgeMeta {
  kind: 'cable' | 'beam' | 'tunnel';
  span: number;
  length: number;
  width: number;
  pylons: number;
  cables: number;
  piers: number;
  lamps: number;
}

class GeoBatch {
  private batches = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, material: THREE.Material): void {
    let list = this.batches.get(material);
    if (!list) {
      list = [];
      this.batches.set(material, list);
    }
    list.push(geo);
  }

  box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (rx) geo.rotateX(rx);
    if (ry) geo.rotateY(ry);
    if (rz) geo.rotateZ(rz);
    geo.translate(x, y, z);
    this.add(geo, material);
  }

  cyl(rt: number, rb: number, h: number, seg: number, material: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0): void {
    const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rx) geo.rotateX(rx);
    if (rz) geo.rotateZ(rz);
    geo.translate(x, y, z);
    this.add(geo, material);
  }

  sphere(r: number, material: THREE.Material, x: number, y: number, z: number, seg = 10): void {
    const geo = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
    geo.translate(x, y, z);
    this.add(geo, material);
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, radius: number, seg: number, material: THREE.Material): void {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.05) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    this.add(geo, material);
  }

  orientedBox(a: THREE.Vector3, b: THREE.Vector3, sizeX: number, sizeZ: number, material: THREE.Material): void {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.05) return;
    const geo = new THREE.BoxGeometry(len, sizeX, sizeZ);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    this.add(geo, material);
  }

  finish(group: THREE.Group): void {
    for (const [material, list] of this.batches) {
      if (!list.length) continue;
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, material);
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
      }
      if (list.length > 1) list.forEach((g) => g.dispose());
    }
    this.batches.clear();
  }
}

interface Palette {
  asphalt: number;
  concrete: number;
  pylon: number;
  parapet: number;
  rail: number;
  sidewalk: number;
  curb: number;
  cable: number;
  lampPole: number;
  accent: number;
  structure: number;
}

function bridgePalette(id: string): Palette {
  if (id === 'br_bayidaqiao') {
    return {
      asphalt: 0x4c4e50, concrete: 0xe6ded0, pylon: 0xeee7da, parapet: 0xc8d2d8,
      rail: 0x4e6d86, sidewalk: 0xd9d1c0, curb: 0xb8ae9a, cable: 0xf1f4f5,
      lampPole: 0x35414d, accent: 0xc8402e, structure: 0xcfc6b6,
    };
  }
  if (id === 'br_chaoyangdaqiao') {
    return {
      asphalt: 0x4f5153, concrete: 0xdce3e4, pylon: 0xe9eeee, parapet: 0xb9c8cc,
      rail: 0xc9823c, sidewalk: 0xdcd7ca, curb: 0xbdb5a5, cable: 0xf4f5f1,
      lampPole: 0x3f454d, accent: 0xd18a3a, structure: 0xc8c2b5,
    };
  }
  if (id === 'br_nanchangdaqiao') {
    return {
      asphalt: 0x4d4d4c, concrete: 0xd8cfbf, pylon: 0xd8cfbf, parapet: 0xe3dccd,
      rail: 0x8a7b66, sidewalk: 0xd7ccb8, curb: 0xb5a78f, cable: 0xd8d2c4,
      lampPole: 0x3a3f45, accent: 0xb23a2c, structure: 0xb4a68e,
    };
  }
  if (id === 'br_honggu_tunnel') {
    return {
      asphalt: 0x4a4c4e, concrete: 0xd9d3c6, pylon: 0xc9c2b4, parapet: 0xbcc4c6,
      rail: 0x6a737b, sidewalk: 0xcfc7b8, curb: 0xb3a996, cable: 0xd8d2c4,
      lampPole: 0x3a3f45, accent: 0x2f62c9, structure: 0xb0a898,
    };
  }
  return {
    asphalt: 0x47494b, concrete: 0x8a8780, pylon: 0x8a8780, parapet: 0x9b9890,
    rail: 0x6f6c66, sidewalk: 0xa29f97, curb: 0x7d7a73, cable: 0xbcb8ae,
    lampPole: 0x393d42, accent: 0x2f62c9, structure: 0x74716a,
  };
}

function materialSet(p: Palette): Record<string, THREE.Material> {
  const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const basic = (c: number) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
  return {
    asphalt: lam(p.asphalt),
    concrete: lam(p.concrete),
    pylon: lam(p.pylon),
    parapet: lam(p.parapet),
    rail: lam(p.rail),
    sidewalk: lam(p.sidewalk),
    curb: lam(p.curb),
    cable: lam(p.cable),
    lampPole: lam(p.lampPole),
    accent: lam(p.accent),
    structure: lam(p.structure),
    yellow: lam(0xd6b14a),
    white: lam(0xe2dfd5),
    beacon: basic(0xe8543e),
    lampGlow: basic(0xffdf9e),
    portalDark: lam(0x181b1f),
    portalSign: lam(0x2f62c9),
    portalWhite: basic(0xf6f3ea),
  };
}

function addDeck(
  batch: GeoBatch, mats: Record<string, THREE.Material>, len: number, totalW: number,
  opts: { lampSpacing?: number; parapetStyle?: 'solid' | 'balustrade'; lampDouble?: boolean } = {},
): number {
  const sidewalkW = Math.min(4.4, totalW * 0.078);
  const curbW = 0.26;
  const roadW = totalW - sidewalkW * 2 - curbW * 2;
  const half = totalW / 2;
  // structural slab + asphalt carriageway + sidewalks
  batch.box(len, 0.72, totalW, mats.structure, 0, -0.34, 0);
  batch.box(len, 0.08, roadW, mats.asphalt, 0, 0.04, 0);
  for (const side of [-1, 1]) {
    const z = side * (half - sidewalkW / 2);
    batch.box(len, 0.13, sidewalkW, mats.sidewalk, 0, 0.065, z);
    batch.box(len, 0.17, curbW, mats.curb, 0, 0.075, side * (roadW / 2 + curbW / 2));
  }
  // double yellow centre + dashed white lane dividers (lifted cleanly above asphalt to stop z-fighting)
  for (const dz of [-0.22, 0.22]) batch.box(len, 0.025, 0.14, mats.yellow, 0, 0.105, dz);
  const laneOffsets = [-roadW * 0.34, -roadW * 0.17, roadW * 0.17, roadW * 0.34];
  const dashLen = 5.0;
  const dashPitch = 12.0;
  for (const z of laneOffsets) {
    for (let x0 = -len / 2 + 6; x0 + dashLen <= len / 2 - 6; x0 += dashPitch) {
      batch.box(dashLen, 0.025, 0.11, mats.white, x0 + dashLen / 2, 0.105, z);
    }
  }
  // edge lines
  for (const side of [-1, 1]) batch.box(len, 0.025, 0.16, mats.white, 0, 0.105, side * (roadW / 2 - 0.9));

  // parapets, rails, posts
  for (const side of [-1, 1]) {
    const z = side * (half - 0.34);
    batch.box(len, 0.52, 0.42, mats.parapet, 0, 0.26, z);
    batch.box(len, 0.14, 0.3, mats.rail, 0, 1.04, z);
    const posts = Math.max(2, Math.round(len / 9));
    for (let i = 0; i <= posts; i++) {
      const x = -len / 2 + (i * len) / posts;
      batch.box(0.34, 0.74, 0.36, i % 3 === 0 ? mats.accent : mats.curb, x, 0.78, z);
    }
    if (opts.parapetStyle === 'balustrade') {
      const balusters = Math.round(len / 1.8);
      for (let i = 1; i < balusters; i++) {
        const x = -len / 2 + (i * len) / balusters;
        batch.box(0.12, 0.44, 0.14, mats.parapet, x, 0.72, z);
      }
    }
  }

  // lamp posts along both sidewalks
  const spacing = opts.lampSpacing ?? 72;
  const lamps = Math.max(2, Math.round(len / spacing));
  let count = 0;
  for (let i = 0; i <= lamps; i++) {
    const x = -len / 2 + 18 + (i * (len - 36)) / lamps;
    const sides = i % 2 === 0 ? [1, -1] : opts.lampDouble ? [1, -1] : [1];
    for (const side of sides) {
      const z = side * (half - 1.1);
      batch.cyl(0.07, 0.11, 5.2, 7, mats.lampPole, x, 2.72, z);
      const armDir = -side;
      batch.box(0.1, 0.1, 1.4, mats.lampPole, x, 5.28, z + armDir * 0.65);
      batch.cyl(0.24, 0.3, 0.22, 8, mats.parapet, x, 5.24, z + armDir * 1.32);
      batch.sphere(0.2, mats.lampGlow, x, 5.05, z + armDir * 1.32, 10);
      count++;
    }
  }
  return count;
}

function addCableStay(
  batch: GeoBatch, mats: Record<string, THREE.Material>, style: 'h' | 'a', len: number, span: number,
  totalW: number, height: number,
): { pylons: number; cables: number } {
  const towerXs = [-span * 0.172, span * 0.172];
  const half = totalW / 2;
  let cables = 0;
  for (const tx of towerXs) {
    if (style === 'h') {
      const legZ = half + 2.2;
      for (const side of [-1, 1]) {
        const z = side * legZ;
        batch.box(3.4, height + 2, 3.0, mats.pylon, tx, height / 2 - 1, z);
        batch.box(4.0, 0.8, 3.6, mats.structure, tx, 0.3, z);
        batch.sphere(0.34, mats.beacon, tx, height + 1.4, z, 10);
        batch.cyl(0.11, 0.14, 2.4, 6, mats.rail, tx, height + 2.4, z);
        // deck-level pier beneath each pylon leg
        batch.cyl(1.35, 1.65, 5.0, 10, mats.structure, tx, -3.2, z);
      }
      batch.box(3.0, 2.4, legZ * 2 + 2.4, mats.pylon, tx, 17, 0);
      batch.box(2.8, 2.7, legZ * 2 + 2.0, mats.pylon, tx, height - 8, 0);
      batch.box(3.6, 0.5, legZ * 2 + 2.6, mats.accent, tx, 17 + 1.5, 0);
    } else {
      const bottomZ = half + 2.8;
      const topZ = 3.2;
      const legs: [number, number, number][] = [];
      for (const side of [-1, 1]) {
        const a = new THREE.Vector3(tx, -1.2, side * bottomZ);
        const b = new THREE.Vector3(tx, height, side * topZ);
        batch.orientedBox(a, b, 3.0, 2.7, mats.pylon);
        batch.box(4.2, 0.9, 3.6, mats.structure, tx, 0.2, side * bottomZ);
        batch.cyl(1.4, 1.7, 5.0, 10, mats.structure, tx, -3.2, side * bottomZ);
        batch.sphere(0.34, mats.beacon, tx, height + 0.7, side * topZ, 10);
        legs.push([side, bottomZ, topZ]);
      }
      // crossbeams follow the A-frame legs
      const zAt = (y: number) => bottomZ + (topZ - bottomZ) * ((y + 1.2) / (height + 1.2));
      for (const y of [height * 0.42, height * 0.86]) {
        const z = zAt(y);
        batch.box(2.6, 2.0, z * 2 + 2.3, mats.pylon, tx, y, 0);
        batch.box(3.0, 0.36, z * 2 + 2.6, mats.accent, tx, y + 1.1, 0);
      }
    }
    // stay cables fanning both ways along the deck
    const sideList = style === 'h' ? [1, -1] : [1, -1];
    const anchorZ = half - 1.8;
    for (const side of sideList) {
      const topZ = style === 'h' ? side * (half + 2.2) : side * 3.2;
      for (const dir of [-1, 1]) {
        const offsets = [20, 42, 66, 92, 120, 150];
        offsets.forEach((off, idx) => {
          const ax = tx + dir * off;
          if (Math.abs(ax) > len / 2 - 20) return;
          const top = new THREE.Vector3(tx, height - 2.5 - idx * 1.3, topZ * 0.94);
          const bottom = new THREE.Vector3(ax, 0.95, side * anchorZ);
          batch.beam(top, bottom, 0.15, 5, mats.cable);
          cables++;
        });
      }
    }
  }
  return { pylons: towerXs.length, cables };
}

function buildBeamPiers(batch: GeoBatch, mats: Record<string, THREE.Material>, len: number, span: number, totalW: number): number {
  const count = Math.max(3, Math.round(span / 118));
  const roadW = totalW - 2 * Math.min(4.4, totalW * 0.078) - 0.52;
  let piers = 0;
  for (let i = 0; i < count; i++) {
    const x = -span / 2 + ((i + 1) * span) / (count + 1);
    for (const side of [-1, 1]) {
      const z = side * roadW * 0.29;
      batch.cyl(1.05, 1.35, 5.2, 12, mats.structure, x, -3.05, z);
      batch.cyl(1.25, 1.15, 0.7, 12, mats.parapet, x, -0.25, z);
    }
    batch.box(3.1, 1.0, roadW * 0.76, mats.structure, x, -0.82, 0);
    batch.box(3.5, 0.35, roadW * 0.8, mats.parapet, x, -0.32, 0);
    // paired railing pylons above the deck for rhythm
    for (const side of [-1, 1]) {
      const z = side * (totalW / 2 - 0.34);
      batch.box(0.9, 1.85, 0.52, mats.parapet, x, 1.28, z);
      batch.box(1.15, 0.2, 0.6, mats.accent, x, 2.28, z);
    }
    piers++;
  }
  return piers;
}

function buildTunnelPortals(
  batch: GeoBatch, mats: Record<string, THREE.Material>, span: number, totalW: number,
  geom: CrossingGeometry = DEFAULT_CROSSING_GEOMETRY,
): void {
  const halfSpan = span / 2;
  const halfW = totalW / 2;
  const mouthHalf = Math.max(geom.tunnel_mouth_min_half, halfW - geom.tunnel_mouth_inset);
  const rampLen = geom.tunnel_ramp_length;
  for (const end of [-1, 1]) {
    const px = end * halfSpan;
    const out = end;
    // approach carriageway leading to each portal
    const roadX = px + out * (rampLen / 2);
    batch.box(rampLen, 0.1, mouthHalf * 2 + 5, mats.asphalt, roadX, 0.01, 0);
    // painted approach lanes and edge lines
    for (const dz of [-0.2, 0.2]) batch.box(rampLen - 4, 0.02, 0.13, mats.yellow, roadX, 0.075, dz);
    for (const side of [-1, 1]) {
      batch.box(rampLen - 4, 0.02, 0.12, mats.white, roadX, 0.075, side * mouthHalf * 0.42);
      batch.box(rampLen - 4, 0.02, 0.12, mats.white, roadX, 0.075, side * mouthHalf * 0.78);
      // concrete barrier walls with steel rail along the approach
      const zBar = side * (mouthHalf + 2.9);
      batch.box(rampLen - 3, 0.72, 0.4, mats.concrete, px + out * (rampLen / 2 + 1.5), 0.36, zBar);
      batch.box(rampLen - 3, 0.16, 0.5, mats.parapet, px + out * (rampLen / 2 + 1.5), 0.82, zBar);
      batch.box(rampLen - 3, 0.14, 0.16, mats.rail, px + out * (rampLen / 2 + 1.5), 1.02, zBar);
      // portal side walls with stepped caps
      batch.box(4.2, 6.4, 3.2, mats.concrete, px, 3.2, side * (mouthHalf + 1.6));
      batch.box(4.6, 0.7, 3.8, mats.parapet, px, 0.35, side * (mouthHalf + 1.6));
      batch.box(4.6, 0.34, 3.6, mats.parapet, px, 6.55, side * (mouthHalf + 1.6));
      // sloped wing wall flaring into the approach
      batch.box(5.4, 2.6, 0.5, mats.concrete, px + out * 4.7, 1.3, side * (mouthHalf + 2.25), 0, side * out * 0.32, 0);
      batch.box(5.7, 0.28, 0.64, mats.accent, px + out * 4.7, 2.72, side * (mouthHalf + 2.25), 0, side * out * 0.32, 0);
      // hazard chevrons on the portal jamb
      for (let c = 0; c < 3; c++) {
        batch.box(0.44, 0.34, 0.6, c % 2 ? mats.accent : mats.portalWhite, px + out * 2.2, 1.0 + c * 0.55, side * (mouthHalf + 3.22));
      }
    }
    batch.box(4.2, 1.9, mouthHalf * 2 + 6.4, mats.concrete, px, 6.75, 0);
    batch.box(4.8, 0.5, mouthHalf * 2 + 7.2, mats.accent, px, 7.9, 0);
    // coping stones and warning beacons on the portal roof
    for (const side of [-1, 1]) {
      batch.box(0.9, 0.42, 0.9, mats.parapet, px, 8.35, side * (mouthHalf + 2.6));
      batch.sphere(0.2, mats.beacon, px, 8.75, side * (mouthHalf + 2.6), 10);
    }
    // dark tunnel mouth recess + overhead sign with gantry posts
    batch.box(0.4, 5.2, mouthHalf * 2, mats.portalDark, px + out * 2.1, 2.7, 0);
    batch.box(0.3, 1.25, 11, mats.portalSign, px + out * 2.34, 6.7, 0);
    batch.box(0.32, 0.18, 8, mats.portalWhite, px + out * 2.36, 6.75, 0);
    for (const side of [-1, 1]) {
      batch.cyl(0.09, 0.11, 6.0, 6, mats.lampPole, px + out * 2.25, 3.3, side * 5.9);
    }
    // portal lamps
    for (const side of [-1, 1]) {
      batch.cyl(0.08, 0.1, 4.6, 7, mats.lampPole, px + out * 4.6, 2.3, side * (mouthHalf + 2.6));
      batch.sphere(0.24, mats.lampGlow, px + out * 4.6, 4.7, side * (mouthHalf + 2.6), 10);
    }
  }
}

function buildNightStrip(bridge: BridgeDef, meta: BridgeMeta, len: number, span: number, totalW: number): THREE.Mesh | null {
  if (meta.kind === 'tunnel') return null;
  const color = bridge.id === 'br_bayidaqiao' ? 0xff7b4d : bridge.id === 'br_chaoyangdaqiao' ? 0xffb347 : 0xffdf99;
  const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const batch = new GeoBatch();
  const half = totalW / 2;
  for (const side of [-1, 1]) {
    const zDeck = side * (half - 0.16);
    batch.box(len, 0.22, 0.22, mat, 0, 1.12, zDeck);
    batch.box(len, 0.24, 0.18, mat, 0, -0.58, side * half);
  }
  if (meta.kind === 'cable') {
    const towerXs = [-span * 0.172, span * 0.172];
    const height = bridge.id === 'br_bayidaqiao' ? 62 : 58;
    const style = bridge.id === 'br_bayidaqiao' ? 'h' : 'a';
    for (const tx of towerXs) {
      if (style === 'h') {
        const legZ = half + 2.2;
        for (const side of [-1, 1]) {
          batch.box(0.28, height, 0.28, mat, tx + 1.75, height / 2, side * legZ);
          batch.box(0.28, height, 0.28, mat, tx - 1.75, height / 2, side * legZ);
        }
        batch.box(0.32, 0.42, legZ * 2 + 2.6, mat, tx + 1.6, 17, 0);
        batch.box(0.32, 0.42, legZ * 2 + 2.2, mat, tx + 1.5, height - 8, 0);
      } else {
        const bottomZ = half + 2.8;
        const topZ = 3.2;
        for (const side of [-1, 1]) {
          batch.orientedBox(
            new THREE.Vector3(tx + 1.55, 0, side * bottomZ),
            new THREE.Vector3(tx + 1.55, height, side * topZ),
            0.28, 0.28, mat,
          );
          batch.orientedBox(
            new THREE.Vector3(tx - 1.55, 0, side * bottomZ),
            new THREE.Vector3(tx - 1.55, height, side * topZ),
            0.28, 0.28, mat,
          );
        }
      }
    }
  }
  const holder = new THREE.Group();
  batch.finish(holder);
  const mesh = holder.children[0] as THREE.Mesh | undefined;
  if (!mesh) return null;
  mesh.name = `night_strip_${bridge.id}`;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Detailed procedural bridge group, local +x along bridge, centred on the midpoint. */
/** Render-space bridge frame shared by geometry and colliders: local +x along the deck. */
function bridgeFrame(b: BridgeDef, geom: CrossingGeometry = DEFAULT_CROSSING_GEOMETRY) {
  const dx = b.x2 - b.x1;
  const dz = b.z2 - b.z1;
  const span = Math.hypot(dx, dz);
  const len = span + geom.bridge_deck_length_pad;
  const half = b.half_width;
  const yaw = -Math.atan2(dz, dx);
  const cx = (b.x1 + b.x2) / 2;
  const cz = (b.z1 + b.z2) / 2;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const toWorld = (lx: number, lz: number): [number, number] => [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];
  return { span, len, half, yaw, toWorld };
}

/**
 * Solid colliders matching the rendered bridge and tunnel geometry: deck
 * parapets/rails (too tall to jump), deck lamp posts, and the tunnel approach
 * barrier walls, portal jambs, wing walls, gantry posts and portal lamp poles.
 */
export function bridgeColliders(bridges: BridgeDef[], geom: CrossingGeometry = DEFAULT_CROSSING_GEOMETRY): Collider[] {
  const out: Collider[] = [];
  for (const b of bridges) {
    const f = bridgeFrame(b, geom);
    const pushBox = (lx: number, lz: number, w: number, d: number, h: number, yawLocal = 0): void => {
      const [x, z] = f.toWorld(lx, lz);
      out.push({ shape: 'box', x, z, w, d, h, yaw: f.yaw + yawLocal });
    };
    const pushCircle = (lx: number, lz: number, r: number, h: number): void => {
      const [x, z] = f.toWorld(lx, lz);
      out.push({ shape: 'circle', x, z, r, h });
    };
    if (b.kind === 'tunnel') {
      const mouthHalf = Math.max(9, f.half - 7.5);
      for (const end of [-1, 1]) {
        const px = (end * f.span) / 2;
        for (const side of [-1, 1]) {
          // concrete barrier + steel rail along the approach
          pushBox(px + end * 40.5, side * (mouthHalf + 2.9), 75, 0.4, 1.15);
          // portal jamb and sloped wing wall
          pushBox(px, side * (mouthHalf + 1.6), 4.2, 3.2, 6.9);
          pushBox(px + end * 4.7, side * (mouthHalf + 2.25), 5.4, 0.5, 2.9, side * end * 0.32);
          // overhead sign gantry post and portal lamp pole
          pushCircle(px + end * 2.25, side * 5.9, 0.2, 6.2);
          pushCircle(px + end * 4.6, side * (mouthHalf + 2.6), 0.18, 4.8);
        }
      }
      continue;
    }
    const cable = b.id === 'br_bayidaqiao' || b.id === 'br_chaoyangdaqiao';
    for (const side of [-1, 1]) {
      // parapet + top rail at the deck edge
      pushBox(0, side * (f.half - 0.34), f.len, 0.42, 1.12);
    }
    const spacing = cable ? 74 : 68;
    const lamps = Math.max(2, Math.round(f.len / spacing));
    for (let i = 0; i <= lamps; i++) {
      const lx = -f.len / 2 + 18 + (i * (f.len - 36)) / lamps;
      const sides = i % 2 === 0 ? [1, -1] : cable ? [1, -1] : [1];
      for (const side of sides) pushCircle(lx, side * (f.half - 1.1), 0.2, 5.3);
    }
  }
  return out;
}

export function buildBridge(bridge: BridgeDef, geom: CrossingGeometry = DEFAULT_CROSSING_GEOMETRY): THREE.Group {
  const group = new THREE.Group();
  group.name = `bridge_${bridge.id}`;
  const dx = bridge.x2 - bridge.x1;
  const dz = bridge.z2 - bridge.z1;
  const span = Math.hypot(dx, dz);
  const len = span + geom.bridge_deck_length_pad;
  const totalW = bridge.half_width * 2;
  const pal = bridgePalette(bridge.id);
  const mats = materialSet(pal);
  const batch = new GeoBatch();
  const meta: BridgeMeta = {
    kind: bridge.kind === 'tunnel' ? 'tunnel' : (bridge.id === 'br_bayidaqiao' || bridge.id === 'br_chaoyangdaqiao') ? 'cable' : 'beam',
    span: Math.round(span), length: Math.round(len), width: Math.round(totalW),
    pylons: 0, cables: 0, piers: 0, lamps: 0,
  };

  if (bridge.kind === 'tunnel') {
    buildTunnelPortals(batch, mats, span, totalW, geom);
  } else {
    meta.lamps = addDeck(batch, mats, len, totalW, {
      lampSpacing: meta.kind === 'cable' ? 74 : 68,
      parapetStyle: bridge.id === 'br_nanchangdaqiao' ? 'balustrade' : 'solid',
      lampDouble: meta.kind === 'cable',
    });
    if (meta.kind === 'cable') {
      const style = bridge.id === 'br_bayidaqiao' ? 'h' : 'a';
      const height = bridge.id === 'br_bayidaqiao' ? 62 : 58;
      const r = addCableStay(batch, mats, style, len, span, totalW, height);
      meta.pylons = r.pylons;
      meta.cables = r.cables;
    } else {
      meta.piers = buildBeamPiers(batch, mats, len, span, totalW);
    }
  }
  batch.finish(group);
  const strip = buildNightStrip(bridge, meta, len, span, totalW);
  if (strip) {
    group.add(strip);
    group.userData.nightStrip = strip;
  }
  group.position.set((bridge.x1 + bridge.x2) / 2, meta.kind === 'tunnel' ? 0 : 0.12, (bridge.z1 + bridge.z2) / 2);
  group.rotation.y = -Math.atan2(dz, dx);
  group.userData.bridgeMeta = meta;
  group.userData.nightMaterials = {
    asphalt: mats.asphalt,
    pylon: mats.pylon,
    parapet: mats.parapet,
    sidewalk: mats.sidewalk,
    structure: mats.structure,
  };
  group.userData.attribution = 'OpenStreetMap';
  return group;
}
