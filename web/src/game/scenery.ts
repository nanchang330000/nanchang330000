import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { inWater, spanX, spanZ } from './worldMath';

// Warm palette shared with the HUD stylesheet: paper, ink, lime, jade, coral.
export const BUILDING_TINTS = [
  0xf3ead9, 0xe9dcc6, 0xdccbb3, 0xd3dadd, 0xe8d6c8, 0xd6c4ae,
  0xf5ecdc, 0xcdd7d1, 0xe4cbbb, 0xdfcaa9, 0xe6dccb, 0xcfc6b5,
];

/** Deterministic 0..1 hash for scenery placement. */
function h01(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

/** Sky dome: a back-side sphere with a horizon-to-zenith vertex gradient. */
export function createSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(4600, 28, 18);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const horizon = new THREE.Color(0xf3dfc7);
  const mid = new THREE.Color(0xbcd8e8);
  const zenith = new THREE.Color(0x74a8d4);
  const below = new THREE.Color(0xe8d6bd);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 4600;
    if (y < 0) {
      c.copy(below);
    } else if (y < 0.18) {
      c.copy(horizon).lerp(mid, y / 0.18);
    } else {
      c.copy(mid).lerp(zenith, Math.min(1, (y - 0.18) / 0.55));
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Soft mottled ground texture so the huge ground plane is not a flat slab. */
export function createGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ded6c5';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const x = h01(i * 3 + 1) * 512;
    const y = h01(i * 3 + 2) * 512;
    const r = 14 + h01(i * 3 + 3) * 46;
    const light = h01(i * 7 + 5) > 0.5;
    ctx.fillStyle = light ? 'rgba(240,233,219,0.20)' : 'rgba(190,178,158,0.16)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + h01(i * 5) * 0.6), h01(i * 11) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = h01(i * 13 + 7) > 0.5 ? 'rgba(255,252,244,0.16)' : 'rgba(150,140,122,0.12)';
    ctx.fillRect(h01(i * 17) * 512, h01(i * 19) * 512, 1.4, 1.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Facade texture: the top-left swatch is the roof colour, the rest is a grid of
 * floors and windows. Together with makeFacadeGeometry the top/bottom faces of
 * every building sample the roof swatch while walls sample the window grid.
 */
export function createFacadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7f1e6';
  ctx.fillRect(0, 0, size, size);
  // roof swatch (u,v < 0.08)
  ctx.fillStyle = '#b9b0a1';
  ctx.fillRect(0, 0, 22, 22);
  ctx.fillStyle = '#a79d8c';
  ctx.fillRect(0, 0, 22, 4);
  const u0 = 23;
  const u1 = size;
  const v0 = 23;
  const v1 = size;
  const cols = 9;
  const rows = 12;
  const cw = (u1 - u0) / cols;
  const rh = (v1 - v0) / rows;
  for (let r = 0; r < rows; r++) {
    const y = v0 + r * rh;
    // floor slab shadow line
    ctx.fillStyle = 'rgba(90,80,66,0.16)';
    ctx.fillRect(u0, y + rh - 3, u1 - u0, 2.5);
    ctx.fillStyle = 'rgba(255,253,246,0.55)';
    ctx.fillRect(u0, y + 1, u1 - u0, 2);
    for (let col = 0; col < cols; col++) {
      const x = u0 + col * cw + cw * 0.2;
      const ww = cw * 0.6;
      const wh = rh * 0.5;
      const wy = y + rh * 0.18;
      const lit = h01(r * 31 + col * 17 + 5) > 0.82;
      ctx.fillStyle = lit ? '#f0cf8f' : (h01(r * 13 + col * 7) > 0.55 ? '#7d93a8' : '#93a9bd');
      ctx.beginPath();
      ctx.roundRect(x, wy, ww, wh, 2.4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,62,66,0.32)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 1.5, wy + 1.5, ww * 0.42, wh * 0.28);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Unit box whose walls map to the window grid and top/bottom to the roof swatch. */
export function makeFacadeGeometry(): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face === 2 || face === 3) {
      uv.setXY(i, 0.032, 0.032); // py / ny -> roof swatch
    } else {
      uv.setXY(i, 0.09 + uv.getX(i) * 0.91, 0.09 + uv.getY(i) * 0.91);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export interface WaterLook {
  material: THREE.MeshPhongMaterial;
  texture: THREE.CanvasTexture;
}

/** Animated ripple texture + glossy material for rivers and lakes. */
export function createWaterLook(): WaterLook {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#5a97c0');
  grad.addColorStop(0.5, '#4782ab');
  grad.addColorStop(1, '#3f779f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 46; i++) {
    const x = h01(i * 5 + 1) * 256;
    const y = h01(i * 5 + 2) * 256;
    const len = 18 + h01(i * 5 + 3) * 70;
    ctx.strokeStyle = `rgba(226,242,252,${0.08 + h01(i * 5 + 4) * 0.2})`;
    ctx.lineWidth = 1 + h01(i * 5 + 5) * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - 3, x + len, y + 1);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 80, 1 / 80);
  tex.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshPhongMaterial({
    map: tex, color: 0xffffff, specular: 0xcfe6f5, shininess: 70,
    transparent: true, opacity: 0.95,
  });
  return { material, texture: tex };
}

/** Low-poly street tree: trunk plus two stacked canopies, vertex coloured. */
export function makeTreeGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.14, 0.2, 1.9, 5);
  trunk.translate(0, 0.95, 0);
  const lower = new THREE.IcosahedronGeometry(1.15, 0);
  lower.scale(1, 0.86, 1);
  lower.translate(0, 2.85, 0);
  const upper = new THREE.IcosahedronGeometry(0.82, 0);
  upper.scale(1, 0.9, 1);
  upper.translate(0.28, 3.75, -0.18);
  const parts = [trunk, lower, upper];
  const colors = [new THREE.Color(0x6d5540), new THREE.Color(0x4f865c), new THREE.Color(0x63a06e)];
  const merged = mergeColored(parts, colors);
  parts.forEach((p) => p.dispose());
  return merged;
}

function mergeColored(geos: THREE.BufferGeometry[], colors: THREE.Color[]): THREE.BufferGeometry {
  let total = 0;
  geos.forEach((g) => { total += g.attributes.position.count; });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const idx: number[] = [];
  let offset = 0;
  geos.forEach((g, gi) => {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos[(offset + i) * 3] = p.getX(i);
      pos[(offset + i) * 3 + 1] = p.getY(i);
      pos[(offset + i) * 3 + 2] = p.getZ(i);
      nor[(offset + i) * 3] = n.getX(i);
      nor[(offset + i) * 3 + 1] = n.getY(i);
      nor[(offset + i) * 3 + 2] = n.getZ(i);
      col[(offset + i) * 3] = colors[gi].r;
      col[(offset + i) * 3 + 1] = colors[gi].g;
      col[(offset + i) * 3 + 2] = colors[gi].b;
    }
    const index = g.index;
    if (index) {
      for (let i = 0; i < index.count; i++) idx.push(offset + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) idx.push(offset + i);
    }
    offset += p.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

export interface TreeSpot { x: number; z: number; s: number; r: number }

/**
 * Scatter street trees along OSM roads, bucketed by 800 m tile, skipping
 * water. Deterministic so reloads keep the same avenue trees.
 */
export function scatterTrees(manifest: Manifest): Map<string, TreeSpot[]> {
  const out = new Map<string, TreeSpot[]>();
  const tile = manifest.tile_size_m;
  const cols = manifest.grid.cols;
  const rows = manifest.grid.rows;
  const maxX = spanX(manifest);
  const maxZ = spanZ(manifest);
  const spacing = 46;
  let seq = 0;
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class === 'tunnel' || road.class === 'bridge') continue;
    const pts = road.points;
    let acc = spacing * 0.5;
    let side = 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      let d = spacing - acc;
      while (d <= len) {
        seq++;
        const off = road.width / 2 + 2.6 + h01(seq * 7) * 1.2;
        const cx = x1 + ux * d + -uz * off * side;
        const cz = z1 + uz * d + ux * off * side;
        d += spacing;
        side = -side;
        if (cx < 6 || cz < 6 || cx > maxX - 6 || cz > maxZ - 6) continue;
        if (h01(seq * 11) > 0.78) continue; // gaps in the street planting
        if (inWater(cx, cz, manifest)) continue;
        const col = Math.min(cols - 1, Math.max(0, Math.floor(cx / tile)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(cz / tile)));
        const key = `t_${col}_${row}`;
        let list = out.get(key);
        if (!list) { list = []; out.set(key, list); }
        if (list.length >= 110) continue;
        list.push({ x: Math.round(cx * 10) / 10, z: Math.round(cz * 10) / 10, s: 0.75 + h01(seq * 13) * 0.55, r: h01(seq * 17) * Math.PI * 2 });
      }
      acc = (acc + len) % spacing;
    }
  }
  return out;
}
