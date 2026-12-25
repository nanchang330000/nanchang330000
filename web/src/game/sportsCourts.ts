import * as THREE from 'three';
import type { LanduseDoc } from './landuse';

export interface CourtPlacement {
  kind: 'basketball' | 'soccer';
  cx: number;
  cz: number;
  length: number;
  width: number;
  yaw: number;
}

export interface SportsCourtsVisual {
  group: THREE.Group;
  courts: CourtPlacement[];
  dispose(): void;
}

/**
 * Derive an approximate oriented rectangle (center, major length, minor width, yaw)
 * from the longest polygon edge of an OSM pitch ring.
 */
function orientedPitch(flat: number[]): { cx: number; cz: number; length: number; width: number; yaw: number } | null {
  const n = Math.floor(flat.length / 2);
  if (n < 3) return null;
  let bestLen = 0;
  let bestAngle = 0;
  let sx = 0;
  let sz = 0;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = flat[i * 2];
    const z = flat[i * 2 + 1];
    pts.push([x, z]);
    sx += x;
    sz += z;
  }
  const cx = sx / n;
  const cz = sz / n;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const d = Math.hypot(dx, dz);
    if (d > bestLen) {
      bestLen = d;
      bestAngle = Math.atan2(dz, dx);
    }
  }
  if (bestLen < 8) return null;
  const ca = Math.cos(-bestAngle);
  const sa = Math.sin(-bestAngle);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of pts) {
    const rx = x - cx;
    const rz = z - cz;
    const u = rx * ca - rz * sa;
    const v = rx * sa + rz * ca;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const uSpan = maxU - minU;
  const vSpan = maxV - minV;
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const caPos = Math.cos(bestAngle);
  const saPos = Math.sin(bestAngle);
  const ocx = cx + midU * caPos - midV * saPos;
  const ocz = cz + midU * saPos + midV * caPos;
  if (uSpan >= vSpan) {
    return { cx: ocx, cz: ocz, length: uSpan, width: vSpan, yaw: bestAngle };
  }
  return { cx: ocx, cz: ocz, length: vSpan, width: uSpan, yaw: bestAngle + Math.PI / 2 };
}

/** Collect basketball & soccer court placements from real OSM pitch polygons. */
export function extractSportsCourts(doc: LanduseDoc): CourtPlacement[] {
  const out: CourtPlacement[] = [];
  for (const [kindCode, flat] of doc.areas) {
    if (doc.kinds[kindCode] !== 'pitch') continue;
    const rect = orientedPitch(flat);
    if (!rect) continue;
    const { cx, cz, length, width, yaw } = rect;
    const aspect = length / Math.max(1, width);
    if (length >= 18 && length <= 42 && width >= 10 && width <= 28 && aspect <= 2.4) {
      out.push({ kind: 'basketball', cx, cz, length: Math.min(28, length * 0.88), width: Math.min(15, width * 0.86), yaw });
    } else if (length >= 55 && length <= 150 && width >= 30 && width <= 100 && aspect <= 2.5) {
      out.push({ kind: 'soccer', cx, cz, length: Math.min(105, length * 0.86), width: Math.min(68, width * 0.84), yaw });
    }
  }
  return out;
}

function makeBasketballTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Classic Chinese campus blue-green apron + terracotta-red playing surface
  ctx.fillStyle = '#3f7668';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#a84a3b';
  ctx.fillRect(20, 16, 472, 224);
  ctx.strokeStyle = 'rgba(255, 253, 246, 0.92)';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 18, 468, 220);
  // Half-court line & center circle
  ctx.beginPath();
  ctx.moveTo(256, 18);
  ctx.lineTo(256, 238);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 128, 30, 0, Math.PI * 2);
  ctx.stroke();
  // Both paint keys & 3-point arcs
  for (const side of [-1, 1]) {
    const base = side < 0 ? 22 : 490;
    const keyX = side < 0 ? 22 : 490 - 94;
    ctx.fillStyle = '#33627a';
    ctx.fillRect(keyX, 88, 94, 80);
    ctx.strokeRect(keyX, 88, 94, 80);
    ctx.beginPath();
    ctx.arc(base + (side < 0 ? 24 : -24), 128, 96, side < 0 ? -Math.PI / 2.2 : Math.PI - Math.PI / 2.2, side < 0 ? Math.PI / 2.2 : Math.PI + Math.PI / 2.2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSoccerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  // Mowed turf stripes
  const stripes = 12;
  const sw = 512 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#4d8a4b' : '#5b9c56';
    ctx.fillRect(i * sw, 0, sw + 1, 320);
  }
  ctx.strokeStyle = 'rgba(255, 253, 248, 0.88)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 16, 476, 288);
  ctx.beginPath();
  ctx.moveTo(256, 16);
  ctx.lineTo(256, 304);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 160, 42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(18, 84, 72, 152);
  ctx.strokeRect(422, 84, 72, 152);
  ctx.strokeRect(18, 122, 26, 76);
  ctx.strokeRect(468, 122, 26, 76);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Build instanced 3D basketball courts (painted slabs + hoops/backboards/rims)
 * and soccer pitches (striped turf + goal frames) directly from OSM pitch data.
 */
export function buildSportsCourts(doc: LanduseDoc): SportsCourtsVisual | null {
  const courts = extractSportsCourts(doc);
  if (courts.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'osm-sports-courts';
  const bball = courts.filter((c) => c.kind === 'basketball');
  const soccer = courts.filter((c) => c.kind === 'soccer');

  const disposables: { dispose(): void }[] = [];
  const dummy = new THREE.Object3D();

  if (bball.length > 0) {
    const tex = makeBasketballTexture();
    const slabGeo = new THREE.PlaneGeometry(1, 1);
    slabGeo.rotateX(-Math.PI / 2);
    const slabMat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.88, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const slabMesh = new THREE.InstancedMesh(slabGeo, slabMat, bball.length);
    const poleGeo = new THREE.BoxGeometry(0.18, 3.3, 0.18);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4852, roughness: 0.55, metalness: 0.45 });
    const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, bball.length * 2);
    const boardGeo = new THREE.BoxGeometry(0.08, 1.05, 1.8);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f4, roughness: 0.35, metalness: 0.1 });
    const boardMesh = new THREE.InstancedMesh(boardGeo, boardMat, bball.length * 2);
    const rimGeo = new THREE.TorusGeometry(0.24, 0.03, 6, 12);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xd6542c, roughness: 0.4, metalness: 0.5 });
    const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, bball.length * 2);

    bball.forEach((c, i) => {
      dummy.position.set(c.cx, 0.045, c.cz);
      dummy.rotation.set(0, -c.yaw, 0);
      dummy.scale.set(c.length, 1, c.width);
      dummy.updateMatrix();
      slabMesh.setMatrixAt(i, dummy.matrix);

      const cos = Math.cos(c.yaw);
      const sin = Math.sin(c.yaw);
      const half = c.length * 0.5 - 0.65;
      [-1, 1].forEach((side, sIdx) => {
        const idx = i * 2 + sIdx;
        const px = c.cx + cos * half * side;
        const pz = c.cz + sin * half * side;
        const bx = c.cx + cos * (half - 0.85) * side;
        const bz = c.cz + sin * (half - 0.85) * side;
        const rx = c.cx + cos * (half - 1.15) * side;
        const rz = c.cz + sin * (half - 1.15) * side;

        dummy.position.set(px, 1.65, pz);
        dummy.rotation.set(0, -c.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(bx, 3.25, bz);
        dummy.rotation.set(0, -c.yaw, 0);
        dummy.updateMatrix();
        boardMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(rx, 3.02, rz);
        dummy.rotation.set(0, -c.yaw, 0);
        dummy.updateMatrix();
        rimMesh.setMatrixAt(idx, dummy.matrix);
      });
    });
    slabMesh.instanceMatrix.needsUpdate = true;
    poleMesh.instanceMatrix.needsUpdate = true;
    boardMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    group.add(slabMesh, poleMesh, boardMesh, rimMesh);
    disposables.push(tex, slabGeo, slabMat, poleGeo, poleMat, boardGeo, boardMat, rimGeo, rimMat);
  }

  if (soccer.length > 0) {
    const tex = makeSoccerTexture();
    const turfGeo = new THREE.PlaneGeometry(1, 1);
    turfGeo.rotateX(-Math.PI / 2);
    const turfMat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.94, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const turfMesh = new THREE.InstancedMesh(turfGeo, turfMat, soccer.length);

    const postGeo = new THREE.BoxGeometry(0.16, 2.44, 0.16);
    const barGeo = new THREE.BoxGeometry(0.16, 0.16, 7.32);
    const goalMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.45, metalness: 0.25 });
    const postMesh = new THREE.InstancedMesh(postGeo, goalMat, soccer.length * 4);
    const barMesh = new THREE.InstancedMesh(barGeo, goalMat, soccer.length * 2);

    soccer.forEach((c, i) => {
      dummy.position.set(c.cx, 0.04, c.cz);
      dummy.rotation.set(0, -c.yaw, 0);
      dummy.scale.set(c.length, 1, c.width);
      dummy.updateMatrix();
      turfMesh.setMatrixAt(i, dummy.matrix);

      const cos = Math.cos(c.yaw);
      const sin = Math.sin(c.yaw);
      const half = c.length * 0.5 - 3.6;
      const gHalfW = 3.66;
      [-1, 1].forEach((side, sIdx) => {
        const gx = c.cx + cos * half * side;
        const gz = c.cz + sin * half * side;
        dummy.position.set(gx, 2.44, gz);
        dummy.rotation.set(0, -c.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        barMesh.setMatrixAt(i * 2 + sIdx, dummy.matrix);

        [-1, 1].forEach((ps, pIdx) => {
          const px = gx - sin * gHalfW * ps;
          const pz = gz + cos * gHalfW * ps;
          dummy.position.set(px, 1.22, pz);
          dummy.rotation.set(0, -c.yaw, 0);
          dummy.updateMatrix();
          postMesh.setMatrixAt(i * 4 + sIdx * 2 + pIdx, dummy.matrix);
        });
      });
    });
    turfMesh.instanceMatrix.needsUpdate = true;
    postMesh.instanceMatrix.needsUpdate = true;
    barMesh.instanceMatrix.needsUpdate = true;
    group.add(turfMesh, postMesh, barMesh);
    disposables.push(tex, turfGeo, turfMat, postGeo, barGeo, goalMat);
  }

  return {
    group,
    courts,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
