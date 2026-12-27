import * as THREE from 'three';
import { createTreeAtlasTexture, makeTreeGeometries, makeTreeLeafGeometries } from '../scenery';

export type Mat = THREE.MeshLambertMaterial;

// Paper-and-ink palette shared with the HUD stylesheet, extended with
// material colours sampled from the real Nanchang landmarks.
export const INK = 0x2b2f36;
export const RED = 0xc8402e;
export const GOLD = 0xf2c14e;
export const JADE = 0x0f7a6a;
export const STONE = 0xcfc7b5;
export const GLASS = 0x2f62c9;
export const WHITE = 0xefe8da;
export const GRANITE = 0xd6cfc0;
export const GRANITE_DARK = 0xa69e8d;
export const ROOF_GREEN = 0x2f7d5f;
export const ROOF_GREEN_DARK = 0x235e47;
export const ROOF_TILE = 0x455057;
export const ROOF_TILE_DARK = 0x333b41;
export const ROOF_OCHRE = 0xc2983f;
export const WOOD = 0x7c3a2a;
export const WOOD_DARK = 0x4a2a20;
export const YELLOW_WALL = 0xd8b25c;
export const BRONZE = 0x8a6a3a;
export const GLASS_PALE = 0x9fc0d8;
export const DARK_GLASS = 0x3a4a56;

// ---------- material / primitive helpers ----------

const matCache = new Map<string, Mat>();

export function mat(color: number | string, opts: Record<string, unknown> = {}): Mat {
  const keys = Object.keys(opts);
  if (!keys.length) {
    const key = String(color);
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      m.userData.shared = true;
      matCache.set(key, m);
    }
    return m;
  }
  return new THREE.MeshLambertMaterial({ color, ...opts });
}

/** Two-sided roof material: curved roof surfaces are built as open sheets. */
const roofMatCache = new Map<string, Mat>();
export function roofMat(color: number, opts: Record<string, unknown> = {}): Mat {
  const key = `${color}:${JSON.stringify(opts)}`;
  let m = roofMatCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...opts });
    m.userData.shared = true;
    roofMatCache.set(key, m);
  }
  return m;
}

export function box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export function cyl(rt: number, rb: number, h: number, seg: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export function sphere(r: number, m: Mat, x: number, y: number, z: number, ws = 10, hs = 8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);
  mesh.position.set(x, y, z);
  return mesh;
}

export function beam(a: THREE.Vector3, b: THREE.Vector3, radius: number, seg: number, m: Mat): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, seg), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/** Staircase rising from baseY to topY, descending outward along +z (dir = 1) or -z. */
export function stairs(
  g: THREE.Group, width: number, steps: number, color: number,
  x: number, baseY: number, topY: number, zEdge: number, dir = 1, run = 0.9,
): void {
  const rise = (topY - baseY) / steps;
  for (let i = 0; i < steps; i++) {
    const top = topY - rise * i;
    g.add(box(width, top - baseY, run, mat(color), x, baseY, zEdge + dir * run * (i + 0.5)));
  }
}

/** Railings around a rectangle: top rail, mid rail, posts. Merged later per material. */
export function railing(
  g: THREE.Group, w: number, d: number, y: number, x: number, z: number,
  h = 0.9, color = WHITE, step = 2.6, skipEdge: '' | 'front' | 'all' = '',
): void {
  const edges: [number, number, number, number, boolean][] = [
    [-w / 2, -d / 2, w / 2, -d / 2, true],
    [-w / 2, d / 2, w / 2, d / 2, skipEdge !== 'front' && skipEdge !== 'all'],
    [-w / 2, -d / 2, -w / 2, d / 2, true],
    [w / 2, -d / 2, w / 2, d / 2, true],
  ];
  for (const [x0, z0, x1, z1, keep] of edges) {
    if (!keep) continue;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(-(z1 - z0), x1 - x0);
    const mx = (x0 + x1) / 2 + x;
    const mz = (z0 + z1) / 2 + z;
    for (const ty of [0.34, h]) {
      const rail = box(len, 0.14, 0.2, mat(color), mx, y + ty - 0.07, mz);
      rail.rotation.y = yaw;
      g.add(rail);
    }
    const n = Math.max(2, Math.round(len / step) + 1);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      g.add(box(0.18, h, 0.18, mat(color), x0 + (x1 - x0) * t + x, y, z0 + (z1 - z0) * t + z));
    }
  }
}

export function windowRow(
  g: THREE.Group, count: number, width: number, y: number, z: number,
  spacing: number, winW = 1.6, winH = 2.0, frame = WHITE, glass = DARK_GLASS,
): void {
  const total = (count - 1) * spacing;
  for (let i = 0; i < count; i++) {
    const x = -total / 2 + i * spacing;
    g.add(box(winW + 0.24, winH + 0.24, 0.14, mat(frame), x, y - 0.12, z));
    g.add(box(winW, winH, 0.2, mat(glass), x, y, z + 0.02));
    g.add(box(0.1, winH, 0.24, mat(frame), x, y, z + 0.03));
    g.add(box(winW, 0.1, 0.24, mat(frame), x, y + winH * 0.5, z + 0.03));
  }
  void width;
}

export function lantern(g: THREE.Group, x: number, y: number, z: number, r = 0.42): void {
  g.add(sphere(r, mat(0xd63b2a), x, y, z, 8, 6));
  g.add(cyl(r * 0.45, r * 0.45, 0.14, 6, mat(GOLD), x, y + r * 0.9, z));
  g.add(cyl(r * 0.4, r * 0.4, 0.12, 6, mat(GOLD), x, y - r * 1.0, z));
  g.add(cyl(0.04, 0.04, 0.5, 4, mat(INK), x, y + r * 1.0, z));
}

// ---------- traditional roof geometry ----------

export interface HipRoofOpts {
  cornerLift?: number;
  curve?: number;
  ridge?: boolean;
  ridgeColor?: number;
}

/** Curved hip roof sheet (ridge along the longer side), eave at y=0, top y=h. */
export function hipRoofGeometry(w: number, d: number, h: number, opts: HipRoofOpts = {}): THREE.BufferGeometry {
  const W = Math.max(w, d);
  const D = Math.min(w, d);
  const rl = Math.max(0, (W - D) / 2);
  const lift = opts.cornerLift ?? Math.min(h * 0.42, W * 0.085);
  const curve = opts.curve ?? 0.78;
  const N = 6;
  const M = 6;
  const pos: number[] = [];
  const idx: number[] = [];

  const yAt = (t: number, s: number): number =>
    h * Math.pow(t, curve) + lift * Math.pow(1 - t, 2) * Math.pow(Math.abs(s), 3);
  const xHalfAt = (t: number): number => W / 2 + (rl - W / 2) * t;

  const grid = (fn: (t: number, s: number) => [number, number, number]): void => {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      for (let j = 0; j <= M; j++) {
        const s = (j / M) * 2 - 1;
        const p = fn(t, s);
        pos.push(p[0], p[1], p[2]);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = base + i * (M + 1) + j;
        const b = a + 1;
        const c = a + (M + 1);
        const dd = c + 1;
        idx.push(a, c, b, b, c, dd);
      }
    }
  };
  grid((t, s) => [s * xHalfAt(t), yAt(t, s), -(D / 2) * (1 - t)]);
  grid((t, s) => [s * xHalfAt(t), yAt(t, s), (D / 2) * (1 - t)]);
  grid((t, s) => [xHalfAt(t), yAt(t, s), s * (D / 2) * (1 - t)]);
  grid((t, s) => [-xHalfAt(t), yAt(t, s), s * (D / 2) * (1 - t)]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  if (w < d) geo.rotateY(Math.PI / 2);
  return geo;
}

export function hipRoof(
  w: number, d: number, h: number, color: number,
  opts: HipRoofOpts & { fasciaColor?: number; ornaments?: boolean } = {},
): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(hipRoofGeometry(w, d, h, opts), roofMat(color)));
  const fc = opts.fasciaColor ?? color;
  const t = 0.5;
  g.add(box(w, 0.34, t, mat(fc), 0, -0.34, -d / 2 + t / 2));
  g.add(box(w, 0.34, t, mat(fc), 0, -0.34, d / 2 - t / 2));
  g.add(box(t, 0.34, d, mat(fc), -w / 2 + t / 2, -0.34, 0));
  g.add(box(t, 0.34, d, mat(fc), w / 2 - t / 2, -0.34, 0));
  if (opts.ridge !== false) {
    const long = Math.max(w, d);
    const short = Math.min(w, d);
    const rl = Math.max(0.9, long - short) + 0.5;
    const rc = opts.ridgeColor ?? fc;
    const ridge = box(rl, 0.55, 0.6, mat(rc), 0, h - 0.2, 0);
    if (d > w) ridge.rotation.y = Math.PI / 2;
    g.add(ridge);
    if (opts.ornaments) {
      const ox = Math.max(0.1, (long - short) / 2);
      for (const sign of [-1, 1]) {
        const finial = box(0.7, 1.1, 0.7, mat(opts.ridgeColor ?? GOLD), 0, h + 0.1, sign * ox);
        if (d > w) finial.rotation.y = Math.PI / 2;
        g.add(finial);
      }
    }
  }
  return g;
}

/** Flared polygon eave roof: outer eave radius rOuter at y=0, rises to rInner at y=h. */
export function radialRoofGeometry(
  sides: number, rOuter: number, rInner: number, h: number,
  opts: { lift?: number; curve?: number } = {},
): THREE.BufferGeometry {
  const lift = opts.lift ?? Math.min(h * 0.35, rOuter * 0.16);
  const curve = opts.curve ?? 0.8;
  const N = 4;
  const M = 4;
  const pos: number[] = [];
  const idx: number[] = [];
  const step = (Math.PI * 2) / sides;
  for (let k = 0; k < sides; k++) {
    const a0 = k * step;
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const r = rOuter + (rInner - rOuter) * Math.pow(t, 0.85);
      for (let j = 0; j <= M; j++) {
        const s = j / M;
        const a = a0 + s * step;
        const corner = Math.pow(Math.abs(2 * s - 1), 3);
        const y = h * Math.pow(t, curve) + lift * Math.pow(1 - t, 2) * corner;
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = base + i * (M + 1) + j;
        const b = a + 1;
        const c = a + (M + 1);
        const dd = c + 1;
        idx.push(a, c, b, b, c, dd);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return geo;
}

export function radialRoof(
  sides: number, rOuter: number, rInner: number, h: number, color: number,
  opts: { lift?: number; curve?: number; fascia?: boolean } = {},
): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(radialRoofGeometry(sides, rOuter, rInner, h, opts), roofMat(color)));
  if (opts.fascia !== false) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(rOuter * 1.01, rOuter * 1.01, 0.3, sides, 1, true),
      roofMat(color, { side: THREE.DoubleSide }),
    );
    ring.position.y = -0.15;
    g.add(ring);
  }
  return g;
}

/** Gabled prism roof: ridge along x when width >= depth, else along z. */
export function gableRoofGeometry(w: number, d: number, h: number): THREE.BufferGeometry {
  const alongX = w >= d;
  const L = (alongX ? w : d) / 2;
  const C = (alongX ? d : w) / 2;
  const P = (a: number, y: number, c: number): [number, number, number] =>
    alongX ? [a, y, c] : [c, y, a];
  const verts: [number, number, number][] = [
    P(-L, 0, -C), P(L, 0, -C), P(L, 0, C), P(-L, 0, C),
    P(-L, h, 0), P(L, h, 0),
  ];
  const faces = [
    [0, 4, 5], [0, 5, 1],       // slope -z
    [2, 5, 4], [2, 4, 3],       // slope +z
    [0, 3, 4],                  // end -x
    [1, 5, 2],                  // end +x
  ];
  const pos: number[] = [];
  for (const f of faces) for (const i of f) pos.push(...verts[i]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return geo;
}

export function gableRoof(w: number, d: number, h: number, color: number): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(gableRoofGeometry(w, d, h), roofMat(color)));
  const alongX = w >= d;
  const L = alongX ? w : d;
  const ridge = box(L + 0.3, 0.3, 0.4, mat(ROOF_TILE_DARK), 0, h - 0.12, 0);
  if (!alongX) ridge.rotation.y = Math.PI / 2;
  g.add(ridge);
  return g;
}

/** Facade slab with arched openings cut out (骑楼 arcade, verandas). */
export function archedWall(
  width: number, height: number, depth: number, color: number,
  openings: { x0: number; x1: number; springY: number }[],
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2, height);
  shape.lineTo(-width / 2, height);
  shape.closePath();
  for (const o of openings) {
    const half = (o.x1 - o.x0) / 2;
    const cx = (o.x0 + o.x1) / 2;
    const hole = new THREE.Path();
    hole.moveTo(o.x0, 0);
    hole.lineTo(o.x0, o.springY);
    hole.absarc(cx, o.springY, half, Math.PI, 0, true);
    hole.lineTo(o.x1, 0);
    hole.closePath();
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -depth / 2);
  return new THREE.Mesh(geo, mat(color));
}

export function arcadeOpenings(width: number, count: number, margin: number, gap: number, springY: number) {
  const inner = width - margin * 2;
  const openW = (inner - gap * (count - 1)) / count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const x0 = -width / 2 + margin + i * (openW + gap);
    out.push({ x0, x1: x0 + openW, springY });
  }
  return out;
}

export function starGeometry(outer: number, inner: number, depth = 0.4, points = 5): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

interface FallbackTreeAssets {
  cores: THREE.BufferGeometry[];
  leaves: THREE.BufferGeometry[];
  coreMat: THREE.MeshLambertMaterial;
  leafMat: THREE.MeshLambertMaterial;
}

let fallbackTreeAssets: FallbackTreeAssets | null = null;

/** Reuse the rebuilt street-tree models (smooth trunk + alpha-cutout leaf cards) for fallback landmarks. */
function getFallbackTreeAssets(): FallbackTreeAssets {
  if (!fallbackTreeAssets) {
    const coreMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    coreMat.userData.shared = true;
    const leafMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: createTreeAtlasTexture(),
      alphaTest: 0.28,
      side: THREE.DoubleSide,
    });
    leafMat.userData.shared = true;
    fallbackTreeAssets = {
      cores: makeTreeGeometries(),
      leaves: makeTreeLeafGeometries(),
      coreMat,
      leafMat,
    };
  }
  return fallbackTreeAssets;
}

export function tree(g: THREE.Group, x: number, z: number, scale = 1, baseY = 0): void {
  const assets = getFallbackTreeAssets();
  const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  const variant = Math.floor(h * 6) % 6;
  const yaw = (h * 37.7) % (Math.PI * 2);
  const core = new THREE.Mesh(assets.cores[variant].clone(), assets.coreMat);
  const leaf = new THREE.Mesh(assets.leaves[variant].clone(), assets.leafMat);
  for (const mesh of [core, leaf]) {
    mesh.position.set(x, baseY, z);
    mesh.scale.setScalar(scale);
    mesh.rotation.y = yaw;
    g.add(mesh);
  }
}

// ---------- procedural curtain-wall texture ----------

const curtainCache = new Map<string, Mat>();

export function curtainWall(rx: number, ry: number, tone = 0): Mat {
  const key = `${rx}:${ry}:${tone}`;
  const cached = curtainCache.get(key);
  if (cached) return cached;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const bases = ['#3e6e94', '#34566f', '#486f86'];
  const lights = ['#6f9cbe', '#5d86a4', '#7ba6c4'];
  const lits = ['#e6c886', '#f0d79f'];
  ctx.fillStyle = bases[tone % bases.length];
  ctx.fillRect(0, 0, size, size);
  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const h = ((r * 73 + col * 41 + tone * 17) % 100) / 100;
      ctx.fillStyle = h > 0.86 ? lits[(r + col) % lits.length] : lights[(r + col) % lights.length];
      ctx.globalAlpha = 0.35 + h * 0.35;
      ctx.fillRect(col * cw + 2, r * rh + 2, cw - 4, rh - 10);
      ctx.globalAlpha = 1;
      // sky reflection band
      ctx.fillStyle = 'rgba(220,238,250,0.22)';
      ctx.fillRect(col * cw + 3, r * rh + 3, cw * 0.45, 5);
      // spandrel
      ctx.fillStyle = 'rgba(24,42,58,0.55)';
      ctx.fillRect(col * cw, r * rh + rh - 8, cw, 8);
    }
  }
  // mullions
  ctx.fillStyle = 'rgba(206,220,230,0.85)';
  for (let col = 0; col <= cols; col++) ctx.fillRect(col * cw - 1, 0, 2, size);
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * rh - 1, size, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshLambertMaterial({ map: tex });
  m.userData.shared = true;
  curtainCache.set(key, m);
  return m;
}

