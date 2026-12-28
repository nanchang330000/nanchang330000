import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { inWater, pointInPolygon, spanX, spanZ, type BoxCollider } from './worldMath';

export interface SeawallSegment {
  x: number;
  z: number;
  len: number;
  yaw: number;
}

export interface RiverfrontClearZone {
  x: number;
  z: number;
  r: number;
}

export interface RiverfrontVisual {
  group: THREE.Group;
  segments: number;
  colliders: BoxCollider[];
  dispose(): void;
}

function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/**
 * Extract true land-facing Ganjiang bank segments from manifest river polygons,
 * filtering out world-border cuts, inter-polygon water seams, and bridge landings.
 */
export function extractBankSegments(manifest: Manifest): SeawallSegment[] {
  const polys = manifest.water?.river?.polygons ?? [];
  if (polys.length === 0) return [];
  const sx = spanX(manifest);
  const sz = spanZ(manifest);
  const out: SeawallSegment[] = [];

  for (let pi = 0; pi < polys.length; pi++) {
    const poly = polys[pi];
    if (poly.length < 3) continue;
    // Skip tiny clipped south corner tributary
    if (poly.length < 35 && pi === 3) continue;

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 8) continue;

      // Subdivide long edges into <= 42 m segments first, then filter each piece cleanly
      const parts = Math.max(1, Math.ceil(segLen / 42));
      const pLen = segLen / parts;
      const yaw = Math.atan2(dz, dx);
      const nx = -dz / segLen;
      const nz = dx / segLen;

      for (let k = 0; k < parts; k++) {
        const t = (k + 0.5) / parts;
        const mx = a[0] + dx * t;
        const mz = a[1] + dz * t;

        // Skip world boundary clip edges
        if (mx < 45 || mx > sx - 45 || mz < 45 || mz > sz - 45) continue;

        // Skip inter-polygon seams shared across open river water
        const probeA = inWater(mx + nx * 12, mz + nz * 12, manifest);
        const probeB = inWater(mx - nx * 12, mz - nz * 12, manifest);
        if (probeA && probeB) continue;
        let sharedSeam = false;
        for (let oj = 0; oj < polys.length; oj++) {
          if (oj === pi) continue;
          if (pointInPolygon(mx + nx * 8, mz + nz * 8, polys[oj]) || pointInPolygon(mx - nx * 8, mz - nz * 8, polys[oj])) {
            sharedSeam = true;
            break;
          }
        }
        if (sharedSeam) continue;

        // Keep bridge / tunnel portals clear
        let hitsCrossing = false;
        for (const br of manifest.bridges ?? []) {
          if (distToSeg(mx, mz, br.x1, br.z1, br.x2, br.z2) < br.half_width + 38) {
            hitsCrossing = true;
            break;
          }
        }
        if (hitsCrossing) continue;

        out.push({ x: mx, z: mz, len: pLen + 0.3, yaw });
      }
    }
  }
  return out;
}

/**
 * Solid colliders matching the Ganjiang granite seawall and promenade balustrade.
 * Leaves clean gaps around water-edge fishing platforms and cruise docks so
 * players can approach those interactions without getting blocked.
 */
export function riverfrontColliders(
  manifest: Manifest,
  clearZones: RiverfrontClearZone[] = [],
  segs: SeawallSegment[] = extractBankSegments(manifest),
): BoxCollider[] {
  const out: BoxCollider[] = [];
  for (const s of segs) {
    let blocked = false;
    for (const cz of clearZones) {
      if (Math.hypot(s.x - cz.x, s.z - cz.z) < cz.r + s.len * 0.5) {
        // Test exact segment distance so long seawall runs only drop when actually overlapping the clearance circle.
        const cos = Math.cos(s.yaw);
        const sin = Math.sin(s.yaw);
        const ax = s.x - cos * s.len * 0.5;
        const az = s.z - sin * s.len * 0.5;
        const bx = s.x + cos * s.len * 0.5;
        const bz = s.z + sin * s.len * 0.5;
        if (distToSeg(cz.x, cz.z, ax, az, bx, bz) < cz.r) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;
    out.push({
      shape: 'box',
      x: s.x,
      z: s.z,
      w: s.len,
      d: 1.35,
      h: 1.15,
      yaw: -s.yaw,
    });
  }
  return out;
}

/**
 * Add granite Ganjiang riverfront seawalls + promenade balustrades plus
 * two iconic distant horizon bridge silhouettes (英雄大桥 north, 生米大桥 south).
 */
export function buildRiverfrontDetails(manifest: Manifest, clearZones: RiverfrontClearZone[] = []): RiverfrontVisual {
  const group = new THREE.Group();
  group.name = 'ganjiang-riverfront';
  const disposables: { dispose(): void }[] = [];
  const segs = extractBankSegments(manifest);
  const colliders = riverfrontColliders(manifest, clearZones, segs);

  if (segs.length > 0) {
    // Low stone seawall embankment + coping ledge + crisp white promenade railing
    const wallGeo = new THREE.BoxGeometry(1, 0.72, 1.35);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xa4a096, roughness: 0.90, metalness: 0.04 });
    const railGeo = new THREE.BoxGeometry(1, 0.16, 0.24);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.78, metalness: 0.06 });
    const capGeo = new THREE.BoxGeometry(1, 0.12, 1.52);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xbcb6a8, roughness: 0.84, metalness: 0.05 });
    const midRailGeo = new THREE.BoxGeometry(1, 0.08, 0.14);

    const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, segs.length);
    const capMesh = new THREE.InstancedMesh(capGeo, capMat, segs.length);
    const railMesh = new THREE.InstancedMesh(railGeo, railMat, segs.length);
    const midRailMesh = new THREE.InstancedMesh(midRailGeo, railMat, segs.length);

    let postCount = 0;
    for (const s of segs) postCount += Math.max(1, Math.floor(s.len / 10));
    const postGeo = new THREE.BoxGeometry(0.32, 0.88, 0.32);
    const postMesh = new THREE.InstancedMesh(postGeo, railMat, postCount);

    const dummy = new THREE.Object3D();
    let pi = 0;
    segs.forEach((s, i) => {
      dummy.position.set(s.x, 0.02, s.z);
      dummy.rotation.set(0, -s.yaw, 0);
      dummy.scale.set(s.len, 1, 1);
      dummy.updateMatrix();
      wallMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, 0.42, s.z);
      dummy.updateMatrix();
      capMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, 0.84, s.z);
      dummy.updateMatrix();
      railMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, 0.58, s.z);
      dummy.updateMatrix();
      midRailMesh.setMatrixAt(i, dummy.matrix);

      const nPosts = Math.max(1, Math.floor(s.len / 10));
      const cos = Math.cos(s.yaw);
      const sin = Math.sin(s.yaw);
      for (let k = 0; k < nPosts && pi < postCount; k++) {
        const off = ((k + 0.5) / nPosts - 0.5) * s.len;
        dummy.position.set(s.x + cos * off, 0.44, s.z + sin * off);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMesh.setMatrixAt(pi++, dummy.matrix);
      }
    });
    postMesh.count = pi;
    wallMesh.instanceMatrix.needsUpdate = true;
    capMesh.instanceMatrix.needsUpdate = true;
    railMesh.instanceMatrix.needsUpdate = true;
    midRailMesh.instanceMatrix.needsUpdate = true;
    postMesh.instanceMatrix.needsUpdate = true;
    group.add(wallMesh, capMesh, railMesh, midRailMesh, postMesh);
    disposables.push(wallGeo, wallMat, capGeo, capMat, railGeo, railMat, midRailGeo, postGeo);
  }

  // Distant north horizon cable-stayed silhouette: 英雄大桥
  const heroMat = new THREE.MeshBasicMaterial({ color: 0x8ea0b2, transparent: true, opacity: 0.72, fog: true });
  const deckGeo = new THREE.BoxGeometry(1900, 9, 26);
  const heroDeck = new THREE.Mesh(deckGeo, heroMat);
  heroDeck.position.set(4750, 26, -260);
  const pylonGeo = new THREE.BoxGeometry(18, 138, 18);
  const heroPylonL = new THREE.Mesh(pylonGeo, heroMat);
  heroPylonL.position.set(4440, 69, -260);
  const heroPylonR = new THREE.Mesh(pylonGeo, heroMat);
  heroPylonR.position.set(5060, 69, -260);
  group.add(heroDeck, heroPylonL, heroPylonR);

  // Distant south horizon arch bridge silhouette: 生米大桥
  const shengmiMat = new THREE.MeshBasicMaterial({ color: 0x9aa9b8, transparent: true, opacity: 0.68, fog: true });
  const southDeck = new THREE.Mesh(deckGeo, shengmiMat);
  southDeck.position.set(950, 24, 7440);
  const archGeo = new THREE.TorusGeometry(190, 9, 8, 28, Math.PI);
  const arch1 = new THREE.Mesh(archGeo, shengmiMat);
  arch1.position.set(700, 24, 7440);
  const arch2 = new THREE.Mesh(archGeo, shengmiMat);
  arch2.position.set(1180, 24, 7440);
  group.add(southDeck, arch1, arch2);

  disposables.push(heroMat, shengmiMat, deckGeo, pylonGeo, archGeo);

  return {
    group,
    segments: segs.length,
    colliders,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
