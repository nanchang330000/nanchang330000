import * as THREE from 'three';
import type { ContentPack, Manifest } from './contentTypes';
import { canStand, inWater, spanX, spanZ } from './worldMath';

export interface LampSpot { x: number; z: number; yaw: number; s: number }

/** Deterministic 0..1 hash for street furniture placement. */
function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

type LampContent = Pick<
  ContentPack,
  'landmarks' | 'early_stalls' | 'night_markets' | 'cruises' | 'metro' | 'foods' | 'streets' | 'extra_pois' | 'apartments'
>;

function avoidZones(content: LampContent): { x: number; z: number; r: number }[] {
  const zones: { x: number; z: number; r: number }[] = [];
  for (const lm of content.landmarks ?? []) {
    zones.push({ x: lm.pos.x, z: lm.pos.z, r: Math.max(12, Math.min(52, (lm.radius_m || 20) * 0.5)) });
  }
  for (const s of content.early_stalls ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 10 });
  for (const m of content.night_markets ?? []) zones.push({ x: m.pos.x + 1.6, z: m.pos.z, r: 14 });
  for (const c of content.cruises ?? []) for (const d of c.docks) zones.push({ x: d.pos.x, z: d.pos.z, r: 11 });
  for (const s of content.metro?.stations ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 8 });
  for (const f of content.foods ?? []) zones.push({ x: f.pos.x, z: f.pos.z, r: 8 });
  for (const s of content.streets ?? []) zones.push({ x: s.pos.x, z: s.pos.z, r: 10 });
  for (const e of content.extra_pois ?? []) zones.push({ x: e.pos.x, z: e.pos.z, r: 8 });
  const apt = content.apartments?.[0];
  if (apt) {
    zones.push({ x: apt.spawn.x, z: apt.spawn.z, r: 14 });
    zones.push({ x: apt.spawn.x - 6, z: apt.spawn.z + 14, r: 16 });
  }
  return zones;
}

/**
 * Scatter street lamps along arterial and larger local roads, alternating sides,
 * bucketed by 800 m tile so the engine streams them with each GLB tile.
 */
export function scatterLamps(manifest: Manifest, content?: LampContent): Map<string, LampSpot[]> {
  const out = new Map<string, LampSpot[]>();
  const zones = content ? avoidZones(content) : [];
  const tile = manifest.tile_size_m;
  const cols = manifest.grid.cols;
  const rows = manifest.grid.rows;
  const maxX = spanX(manifest);
  const maxZ = spanZ(manifest);
  let seq = 0;
  const blocked = (x: number, z: number): boolean => {
    for (const z0 of zones) {
      const dx = x - z0.x;
      const dz = z - z0.z;
      if (dx * dx + dz * dz < z0.r * z0.r) return true;
    }
    return false;
  };
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel') continue;
    const local = road.class === 'local';
    if (local && road.width < 8) continue;
    const spacing = local ? 165 : 96;
    const pts = road.points;
    seq++;
    let toNext = spacing * (0.3 + 0.4 * h01(seq * 29));
    let side = h01(seq * 31) > 0.5 ? 1 : -1;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      let t = 0;
      while (t + toNext <= len) {
        t += toNext;
        seq++;
        const off = road.width / 2 + 2.0 + h01(seq * 7) * 0.5;
        // road normal (-uz, ux) times side; arm points back toward the carriageway
        const nx = -uz * side;
        const nz = ux * side;
        const x = x1 + ux * t + nx * off;
        const z = z1 + uz * t + nz * off;
        const yaw = Math.atan2(ux * side, uz * side);
        side = -side;
        toNext = spacing * (0.85 + 0.3 * h01(seq * 17));
        if (x < 10 || z < 10 || x > maxX - 10 || z > maxZ - 10) continue;
        if (h01(seq * 13) > 0.86) continue;
        if (!canStand(x, z, manifest) || inWater(x, z, manifest)) continue;
        if (blocked(x, z)) continue;
        const col = Math.min(cols - 1, Math.max(0, Math.floor(x / tile)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(z / tile)));
        const key = `t_${col}_${row}`;
        let list = out.get(key);
        if (!list) { list = []; out.set(key, list); }
        if (list.length >= 80) continue;
        list.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, yaw, s: local ? 0.9 : 1 });
      }
      toNext -= (len - t);
    }
  }
  return out;
}

/** Unit street lamp pole + arm + head housing, arm extending along local +x. */
export function makeLampPoleGeometry(): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
  const box = (w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): void => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    parts.push({ geo: g, color });
  };
  box(0.32, 0.42, 0.32, 0x3a3f45, 0, 0.21, 0);
  box(0.15, 5.4, 0.15, 0x33383f, 0, 3.1, 0);
  box(0.1, 0.12, 0.1, 0xd7b25a, 0, 5.86, 0);
  box(1.28, 0.09, 0.09, 0x33383f, 0.6, 6.04, 0);
  box(0.52, 0.13, 0.28, 0x2c3036, 1.16, 5.97, 0);
  const total = parts.reduce((n, p) => n + p.geo.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const idx: number[] = [];
  let offset = 0;
  for (const part of parts) {
    const p = part.geo.attributes.position;
    const n = part.geo.attributes.normal;
    const c = new THREE.Color(part.color);
    for (let i = 0; i < p.count; i++) {
      pos[(offset + i) * 3] = p.getX(i);
      pos[(offset + i) * 3 + 1] = p.getY(i);
      pos[(offset + i) * 3 + 2] = p.getZ(i);
      nor[(offset + i) * 3] = n.getX(i);
      nor[(offset + i) * 3 + 1] = n.getY(i);
      nor[(offset + i) * 3 + 2] = n.getZ(i);
      col[(offset + i) * 3] = c.r;
      col[(offset + i) * 3 + 1] = c.g;
      col[(offset + i) * 3 + 2] = c.b;
    }
    const index = part.geo.index;
    if (index) {
      for (let i = 0; i < index.count; i++) idx.push(offset + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) idx.push(offset + i);
    }
    offset += p.count;
    part.geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

export function createLampGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,244,214,1)');
  grad.addColorStop(0.28, 'rgba(255,220,150,0.72)');
  grad.addColorStop(1, 'rgba(255,196,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function pushRibbon(
  pos: number[], idx: number[], points: [number, number][], halfWidth: number, y: number,
): void {
  const base = pos.length / 3;
  points.forEach(([x, z], i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    pos.push(x + px, y, z + pz, x - px, y, z - pz);
    if (i < points.length - 1) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
}

function pushQuad(pos: number[], idx: number[], cx: number, cz: number, ux: number, uz: number, len: number, width: number, y: number): void {
  const hx = ux * len / 2;
  const hz = uz * len / 2;
  const px = -uz * width / 2;
  const pz = ux * width / 2;
  const a = pos.length / 3;
  pos.push(
    cx - hx + px, y, cz - hz + pz,
    cx - hx - px, y, cz - hz - pz,
    cx + hx + px, y, cz + hz + pz,
    cx + hx - px, y, cz + hz - pz,
  );
  idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
}

/**
 * Sidewalk aprons under every road plus dashed centre lines and edge lines on
 * arterials. Both are merged into one mesh each to keep draw calls low.
 */
export function buildRoadSurfaces(manifest: Manifest): { sidewalk: THREE.Mesh; markings: THREE.Mesh } {
  const swPos: number[] = [];
  const swIdx: number[] = [];
  const mkPos: number[] = [];
  const mkIdx: number[] = [];
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel') continue;
    const isBridge = road.class === 'bridge';
    if (!isBridge) pushRibbon(swPos, swIdx, road.points, road.width / 2 + 2.6, 0.018);
    if (isBridge || road.class === 'local') continue;
    if (road.width < 6) continue;
    const pts = road.points;
    // edge lines on wider arterials
    if (road.width >= 16) {
      for (const side of [-1, 1]) {
        const edge: [number, number][] = [];
        for (let i = 0; i < pts.length; i++) {
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(pts.length - 1, i + 1)];
          const dx = next[0] - prev[0];
          const dz = next[1] - prev[1];
          const len = Math.hypot(dx, dz) || 1;
          const off = (road.width / 2 - 1.6) * side;
          edge.push([pts[i][0] + (-dz / len) * off, pts[i][1] + (dx / len) * off]);
        }
        pushRibbon(mkPos, mkIdx, edge, 0.09, 0.074);
      }
    }
    // dashed centre line
    let dashLeft = 0;
    let drawing = true;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const ux = dx / len;
      const uz = dz / len;
      let t = 0;
      while (t < len) {
        const segLen = drawing ? 4.5 : 6.5;
        const step = Math.min(segLen - dashLeft, len - t);
        if (drawing) {
          const cx = x1 + ux * (t + step / 2);
          const cz = z1 + uz * (t + step / 2);
          pushQuad(mkPos, mkIdx, cx, cz, ux, uz, step, 0.22, 0.076);
        }
        t += step;
        dashLeft += step;
        if (dashLeft >= segLen - 1e-6) {
          dashLeft = 0;
          drawing = !drawing;
        }
      }
    }
  }
  const swGeo = new THREE.BufferGeometry();
  swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
  swGeo.setIndex(swIdx);
  swGeo.computeVertexNormals();
  const sidewalk = new THREE.Mesh(swGeo, new THREE.MeshLambertMaterial({ color: 0xd2c9b8 }));
  const mkGeo = new THREE.BufferGeometry();
  mkGeo.setAttribute('position', new THREE.Float32BufferAttribute(mkPos, 3));
  mkGeo.setIndex(mkIdx);
  const markings = new THREE.Mesh(mkGeo, new THREE.MeshBasicMaterial({
    color: 0xe9d9a6, transparent: true, opacity: 0.72, depthWrite: false,
  }));
  sidewalk.matrixAutoUpdate = false;
  markings.matrixAutoUpdate = false;
  return { sidewalk, markings };
}
