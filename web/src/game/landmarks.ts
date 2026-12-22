import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Mat = THREE.MeshLambertMaterial;

// Paper-and-ink palette shared with the HUD stylesheet, extended with
// material colours sampled from the real Nanchang landmarks.
const INK = 0x2b2f36;
const RED = 0xc8402e;
const GOLD = 0xf2c14e;
const JADE = 0x0f7a6a;
const STONE = 0xcfc7b5;
const GLASS = 0x2f62c9;
const WHITE = 0xefe8da;
const GRANITE = 0xd6cfc0;
const GRANITE_DARK = 0xa69e8d;
const ROOF_GREEN = 0x2f7d5f;
const ROOF_GREEN_DARK = 0x235e47;
const ROOF_TILE = 0x455057;
const ROOF_TILE_DARK = 0x333b41;
const ROOF_OCHRE = 0xc2983f;
const WOOD = 0x7c3a2a;
const WOOD_DARK = 0x4a2a20;
const BRICK = 0x9c5f4a;
const BRICK_GREY = 0x8f9092;
const YELLOW_WALL = 0xd8b25c;
const BRONZE = 0x8a6a3a;
const STEEL = 0xc4ccd2;
const GLASS_PALE = 0x9fc0d8;
const DARK_GLASS = 0x3a4a56;

// ---------- material / primitive helpers ----------

const matCache = new Map<string, Mat>();

function mat(color: number | string, opts: Record<string, unknown> = {}): Mat {
  const keys = Object.keys(opts);
  if (!keys.length) {
    const key = String(color);
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      matCache.set(key, m);
    }
    return m;
  }
  return new THREE.MeshLambertMaterial({ color, ...opts });
}

/** Two-sided roof material: curved roof surfaces are built as open sheets. */
const roofMatCache = new Map<string, Mat>();
function roofMat(color: number, opts: Record<string, unknown> = {}): Mat {
  const key = `${color}:${JSON.stringify(opts)}`;
  let m = roofMatCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...opts });
    roofMatCache.set(key, m);
  }
  return m;
}

function box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function cyl(rt: number, rb: number, h: number, seg: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function sphere(r: number, m: Mat, x: number, y: number, z: number, ws = 10, hs = 8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function rot<T extends THREE.Object3D>(obj: T, rx = 0, ry = 0, rz = 0): T {
  obj.rotation.set(rx, ry, rz);
  return obj;
}

function beam(a: THREE.Vector3, b: THREE.Vector3, radius: number, seg: number, m: Mat): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, seg), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/** Staircase rising from baseY to topY, descending outward along +z (dir = 1) or -z. */
function stairs(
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
function railing(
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

function windowRow(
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

function lantern(g: THREE.Group, x: number, y: number, z: number, r = 0.42): void {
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
function hipRoofGeometry(w: number, d: number, h: number, opts: HipRoofOpts = {}): THREE.BufferGeometry {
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

function hipRoof(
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
function radialRoofGeometry(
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

function radialRoof(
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
function gableRoofGeometry(w: number, d: number, h: number): THREE.BufferGeometry {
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

function gableRoof(w: number, d: number, h: number, color: number): THREE.Group {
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
function archedWall(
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

function arcadeOpenings(width: number, count: number, margin: number, gap: number, springY: number) {
  const inner = width - margin * 2;
  const openW = (inner - gap * (count - 1)) / count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const x0 = -width / 2 + margin + i * (openW + gap);
    out.push({ x0, x1: x0 + openW, springY });
  }
  return out;
}

function starGeometry(outer: number, inner: number, depth = 0.4, points = 5): THREE.ExtrudeGeometry {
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

function tree(g: THREE.Group, x: number, z: number, scale = 1, baseY = 0): void {
  g.add(cyl(0.24 * scale, 0.34 * scale, 3.2 * scale, 6, mat(0x6b523a), x, baseY, z));
  const lower = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1 * scale, 0), mat(0x4f7a58));
  lower.position.set(x, baseY + 4.6 * scale, z);
  lower.scale.set(1, 0.85, 1);
  const upper = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 * scale, 0), mat(0x5d8b64));
  upper.position.set(x + 0.5 * scale, baseY + 6.1 * scale, z - 0.3 * scale);
  g.add(lower, upper);
}

// ---------- procedural curtain-wall texture ----------

const curtainCache = new Map<string, Mat>();

function curtainWall(rx: number, ry: number, tone = 0): Mat {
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
  curtainCache.set(key, m);
  return m;
}

// ---------- merge static meshes by material ----------

function mergeStatic(root: THREE.Object3D): void {
  const buckets = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  for (const child of [...root.children]) {
    if (child.userData.dynamic) {
      mergeStatic(child);
      keep.push(child);
      continue;
    }
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || child.userData.individual || Array.isArray(mesh.material)) {
      keep.push(child);
      continue;
    }
    mesh.updateMatrix();
    let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrix);
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    const material = mesh.material as THREE.Material;
    let bucket = buckets.get(material.uuid);
    if (!bucket) {
      bucket = { material, geos: [] };
      buckets.set(material.uuid, bucket);
    }
    bucket.geos.push(geo);
    mesh.geometry.dispose();
  }
  const merged: THREE.Mesh[] = [];
  for (const { material, geos } of buckets.values()) {
    if (geos.length === 1) {
      merged.push(new THREE.Mesh(geos[0], material));
      continue;
    }
    const combined = mergeGeometries(geos, false);
    if (combined) {
      merged.push(new THREE.Mesh(combined, material));
      for (const geo of geos) geo.dispose();
    } else {
      for (const geo of geos) merged.push(new THREE.Mesh(geo, material));
    }
  }
  root.clear();
  for (const obj of keep) root.add(obj);
  for (const mesh of merged) root.add(mesh);
}

// ---------- landmarks ----------

function tengwangge(): THREE.Group {
  const g = new THREE.Group();
  // 明三暗七，三层重檐，绿琉璃瓦、红柱白栏，台座 9.5 m、总高约 57.5 m。
  const WALL = 0xa8372a;
  const COL = 0x8c1f14;
  const LATTICE = 0x4a1d16;
  const FRIEZE = 0x2f6f7d;
  const BALCONY = 0xe9e1cf;

  // Two-level stone terrace (12 m high in reality; 9.5 m here to keep proportions).
  g.add(box(78, 4, 56, mat(STONE), 0, 0, 0));
  g.add(box(74, 0.5, 52, mat(0xb7ae9b), 0, 3.6, 0));
  g.add(box(66, 5.5, 46, mat(0xe4dccb), 0, 4, 0));
  g.add(box(64, 0.4, 44, mat(0xc9c0ad), 0, 9.3, 0));
  railing(g, 63.4, 43.4, 9.5, 0, 0, 1.0, WHITE, 2.4);
  stairs(g, 16, 8, STONE, 0, 0, 4, 28, 1, 0.9);
  stairs(g, 14, 11, 0xe4dccb, 0, 4, 9.5, 22, 1, 0.65);
  // stone relief panels on the terrace walls
  for (const sx of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      g.add(box(5.0, 2.2, 0.26, mat(0xd5ccb9), sx * 33.2, 5.3, i * 8.4));
    }
  }

  const y0 = 9.5;
  const tier = (
    baseY: number, bodyW: number, bodyD: number, bodyH: number,
    roofW: number, roofD: number, roofH: number, cols: number,
  ): number => {
    const y = baseY;
    const h = bodyH;
    // red wall body, with a foundation sinking into the roof below so no gaps show
    g.add(box(bodyW - 1.6, h + 2.4, bodyD - 1.6, mat(WALL), 0, y - 2.4, 0));
    // side lattice ribbons
    for (const sx of [-1, 1]) {
      const x = sx * (bodyW / 2 - 0.82);
      g.add(box(0.22, h * 0.3, bodyD - 4.4, mat(LATTICE), x, y + h * 0.42, 0));
      g.add(box(0.28, 0.16, bodyD - 4.0, mat(0xc9a25a), x, y + h * 0.42 + h * 0.3, 0));
      for (let k = -2; k <= 2; k++) {
        g.add(box(0.26, h * 0.3, 0.16, mat(0x7a2c20), x, y + h * 0.42, (k * (bodyD - 4.4)) / 5));
      }
    }
    // front/back colonnade + lattice window ribbon + architrave
    const cxs: number[] = [];
    for (let i = 0; i < cols; i++) cxs.push(-bodyW / 2 + 0.9 + (i * (bodyW - 1.8)) / (cols - 1));
    for (const zf of [1, -1]) {
      const zWall = zf * (bodyD / 2 - 0.86);
      g.add(box(bodyW - 3.4, h * 0.3, 0.22, mat(LATTICE), 0, y + h * 0.42, zWall));
      g.add(box(bodyW - 3.0, 0.18, 0.28, mat(0xc9a25a), 0, y + h * 0.42 + h * 0.3, zWall + zf * 0.02));
      g.add(box(bodyW - 3.0, 0.18, 0.28, mat(0xc9a25a), 0, y + h * 0.42 - 0.04, zWall + zf * 0.02));
      const mullions = Math.max(4, Math.round((bodyW - 4.4) / 1.5));
      for (let k = 0; k <= mullions; k++) {
        const mx = -(bodyW - 4.4) / 2 + (k * (bodyW - 4.4)) / mullions;
        g.add(box(0.14, h * 0.3, 0.26, mat(0x7a2c20), mx, y + h * 0.42, zWall + zf * 0.03));
      }
      for (const cx of cxs) g.add(cyl(0.42, 0.46, h, 8, mat(COL), cx, y, zf * (bodyD / 2 - 0.55)));
      g.add(box(bodyW - 0.4, 0.5, 0.5, mat(COL), 0, y + h - 0.9, zf * (bodyD / 2 - 0.6)));
    }
    // side columns
    for (const sx of [-1, 1]) {
      for (const sz of [-0.3, 0.3]) g.add(cyl(0.42, 0.46, h, 8, mat(COL), sx * (bodyW / 2 - 0.55), y, sz * bodyD));
    }
    // teal-and-gold bracket band under the eave
    g.add(box(bodyW + 1.1, 0.55, bodyD + 1.1, mat(FRIEZE), 0, y + h + 0.05, 0));
    for (const zf of [1, -1]) {
      const n = Math.max(4, Math.round(bodyW / 2.6));
      for (let i = 0; i <= n; i++) {
        const bx = -bodyW / 2 + (i * bodyW) / n;
        g.add(box(0.75, 0.34, 0.3, mat(0xe8d8a8), bx, y + h + 0.16, zf * (bodyD / 2 + 0.55)));
        g.add(box(0.42, 0.18, 0.34, mat(GOLD), bx, y + h + 0.5, zf * (bodyD / 2 + 0.56)));
      }
    }
    // white balustrade on a cream balcony slab
    g.add(box(bodyW + 3.8, 0.35, bodyD + 3.8, mat(BALCONY), 0, y + h - 0.28, 0));
    railing(g, bodyW + 3.6, bodyD + 3.6, y + h + 0.02, 0, 0, 0.95, WHITE, 2.2);

    // lower skirt eave (重檐下层) wrapping the body
    const skirt = hipRoof(bodyW + 4.8, bodyD + 4.4, 1.2, ROOF_GREEN, {
      cornerLift: 0.9, curve: 1.2, fasciaColor: ROOF_GREEN_DARK, ridge: false,
    });
    skirt.position.y = y + Math.max(1.2, h * 0.1);
    g.add(skirt);

    // main glazed roof with deep upturned eaves
    const roof = hipRoof(roofW, roofD, roofH, ROOF_GREEN, {
      cornerLift: Math.min(2.4, roofH * 0.5), curve: 1.18, ridgeColor: GOLD, fasciaColor: ROOF_GREEN_DARK,
      ornaments: true,
    });
    roof.position.y = y + h + 0.72;
    g.add(roof);
    return y + h + 0.72 + roofH;
  };

  const t1 = tier(y0, 38, 22, 11.0, 50, 32.5, 4.8, 9);
  const t2 = tier(t1 - 0.1, 31, 18, 9.0, 43, 27.5, 4.4, 7);
  const t3 = tier(t2 - 0.1, 23, 13.5, 7.6, 34, 21.5, 4.2, 5);

  // gold finial / gourd on the top ridge
  g.add(cyl(0.6, 0.95, 0.8, 8, mat(GOLD), 0, t3 - 0.3, 0));
  g.add(sphere(0.95, mat(GOLD), 0, t3 + 0.95, 0, 10, 8));
  g.add(sphere(0.62, mat(GOLD), 0, t3 + 2.15, 0, 8, 6));
  g.add(cyl(0.12, 0.26, 2.4, 6, mat(GOLD), 0, t3 + 2.7, 0));

  // central gable porch (抱厦) on the first roof
  {
    const gy = t1 - 3.7;
    const gz = 13.0;
    const gr = gableRoof(9.6, 10.8, 3.3, ROOF_GREEN);
    gr.position.set(0, gy, gz);
    g.add(gr);
    const tri = (w: number, h: number, color: number, z: number): void => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0);
      s.lineTo(w / 2, 0);
      s.lineTo(0, h);
      s.closePath();
      const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: false }), mat(color));
      mesh.position.set(0, gy, gz + 5.4 + z);
      g.add(mesh);
    };
    tri(10.4, 3.6, ROOF_GREEN_DARK, 0.0);
    tri(8.8, 3.05, 0xf0e4c8, 0.12);
    g.add(box(9.6, 0.3, 0.4, mat(GOLD), 0, gy - 0.05, gz + 5.7));
    g.add(sphere(0.55, mat(GOLD), 0, gy + 1.2, gz + 5.8, 8, 6));
  }

  // side wings and 压江亭 / 挹翠亭 on the terrace
  for (const sx of [-1, 1]) {
    const wx = sx * 27;
    g.add(box(10, 4.6, 26, mat(WALL), wx, y0, -3));
    for (const zz of [-14, -8, -2, 4, 10]) {
      g.add(cyl(0.34, 0.38, 4.6, 8, mat(COL), wx + sx * 4.75, y0, zz));
    }
    g.add(box(10.4, 0.45, 26.4, mat(FRIEZE), wx, y0 + 4.55, -3));
    const wr = hipRoof(13.6, 29.5, 2.8, ROOF_GREEN, {
      cornerLift: 1.6, curve: 1.16, ridgeColor: GOLD, fasciaColor: ROOF_GREEN_DARK, ornaments: true,
    });
    wr.position.set(wx, y0 + 5.2, -3);
    g.add(wr);
    // two-eave corner pavilion at the front of each wing
    const pz = 13;
    g.add(box(8, 0.4, 8, mat(0xd9d0bd), wx, y0, pz));
    for (const cx of [-2.9, 2.9]) for (const cz of [-2.9, 2.9]) {
      g.add(cyl(0.3, 0.34, 5.2, 8, mat(COL), wx + cx, y0, pz + cz));
    }
    g.add(box(5.4, 3.6, 5.4, mat(WALL), wx, y0, pz));
    const pr1 = hipRoof(9.8, 9.8, 2.4, ROOF_GREEN, {
      cornerLift: 1.3, ridge: false, fasciaColor: ROOF_GREEN_DARK,
    });
    pr1.position.set(wx, y0 + 4.9, pz);
    g.add(pr1);
    g.add(box(4.4, 2.8, 4.4, mat(WALL), wx, y0 + 6.6, pz));
    const pr2 = hipRoof(7.6, 7.6, 2.4, ROOF_GREEN, {
      cornerLift: 1.1, ridge: false, fasciaColor: ROOF_GREEN_DARK,
    });
    pr2.position.set(wx, y0 + 9.6, pz);
    g.add(pr2);
    g.add(cyl(0.12, 0.3, 1.5, 6, mat(GOLD), wx, y0 + 12.2, pz));
    // corridor linking the wing to the main tower
    g.add(box(4.5, 0.4, 8, mat(0xd9d0bd), sx * 21.2, y0 + 0.1, -3));
    for (const cz of [-5.2, -0.8]) g.add(cyl(0.28, 0.32, 4.4, 8, mat(COL), sx * 20.2, y0, cz));
    const cr = hipRoof(7.6, 10.4, 1.8, ROOF_GREEN, {
      cornerLift: 0.9, ridgeColor: GOLD, fasciaColor: ROOF_GREEN_DARK,
    });
    cr.rotation.y = Math.PI / 2;
    cr.position.set(sx * 21.2, y0 + 5.0, -3);
    g.add(cr);
  }

  // blue plaques with gold frames and glyphs (front and back of every tier)
  const plaque = (yBottom: number, zFace: number, w: number, h: number, glyphs: number): void => {
    for (const zf of [1, -1]) {
      g.add(box(w + 0.6, h + 0.55, 0.28, mat(GOLD), 0, yBottom, zf * (zFace + 0.16)));
      g.add(box(w, h, 0.36, mat(0x1f2c40), 0, yBottom + 0.27, zf * (zFace + 0.2)));
      for (let i = 0; i < glyphs; i++) {
        const gx = (i - (glyphs - 1) / 2) * (w / (glyphs + 0.3));
        g.add(box(w / (glyphs + 1.5), h * 0.56, 0.4, mat(GOLD), gx, yBottom + 0.27 + h * 0.22, zf * (zFace + 0.24)));
      }
    }
  };
  plaque(45.2, 6.3, 7.0, 1.9, 3);
  plaque(32.9, 8.6, 5.6, 1.65, 4);
  plaque(18.1, 10.6, 6.4, 1.85, 4);

  // red lanterns under the first-tier eave, front and back
  for (const sx of [-13, -5, 5, 13]) {
    lantern(g, sx, 20.3, 13.8, 0.48);
    lantern(g, sx, 20.3, -13.8, 0.48);
  }
  // stone podium ornaments flanking the main staircase
  for (const sx of [-11, 11]) {
    g.add(box(2.2, 1.4, 2.2, mat(GRANITE_DARK), sx, 0, 33.5));
    g.add(box(1.6, 1.3, 1.6, mat(GRANITE), sx, 1.4, 33.5));
  }
  return g;
}

function qiushuiSquare(): THREE.Group {
  const g = new THREE.Group();
  // paved plaza with concentric inlays (116 m across)
  g.add(cyl(58, 58, 0.4, 48, mat(0xe6dfd0), 0, 0, 0));
  for (const [inner, outer, color] of [[54.5, 58, 0xc9c0ad], [40, 43.5, 0xd3c7b2], [29.5, 31.5, 0xd3c7b2]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48), mat(color));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.42;
    g.add(ring);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const strip = box(1.4, 0.05, 24, mat(0xd3c7b2), Math.sin(a) * 43.5, 0.42, Math.cos(a) * 43.5);
    strip.rotation.y = a;
    g.add(strip);
  }
  // fountain basin: stone rim, water, inner island
  const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(28.6, 29.2, 1.0, 40, 1, true), roofMat(0xcfc7b5));
  basinRim.position.y = 0.9;
  g.add(basinRim);
  const rimTop = new THREE.Mesh(new THREE.RingGeometry(25.6, 29.2, 40), mat(0xe0d8c8));
  rimTop.rotation.x = -Math.PI / 2;
  rimTop.position.y = 1.42;
  g.add(rimTop);
  g.add(cyl(25.6, 25.6, 0.18, 40, mat(0x5f9cc4), 0, 0.85, 0));
  g.add(cyl(6.4, 7.0, 0.45, 24, mat(0xc7bfae), 0, 0.95, 0));
  // static nozzle rings so the dry pool reads as a fountain
  const nozzleMat = mat(0x5e6468);
  for (const [count, r] of [[12, 9], [16, 15], [20, 20.5], [24, 24.6]] as [number, number][]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.add(cyl(0.18, 0.24, 0.35, 6, nozzleMat, Math.cos(a) * r, 1.03, Math.sin(a) * r));
    }
  }
  // animated jets (hidden until the fountain window; engine pulses scale.y)
  const jets = new THREE.Group();
  jets.name = 'fountainJets';
  jets.userData.dynamic = true;
  const jetMat = new THREE.MeshLambertMaterial({ color: 0xdff3ff, transparent: true, opacity: 0.85, emissive: 0x1f3e54 });
  const jet = (x: number, z: number, h: number, rBase: number, rTop: number, baseY = 1.1): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rTop, rBase, h, 6);
    geo.translate(0, h / 2, 0);
    const mesh = new THREE.Mesh(geo, jetMat);
    mesh.position.set(x, baseY, z);
    return mesh;
  };
  const mainJet = jet(0, 0, 128, 1.35, 0.65);
  mainJet.name = 'mainJet';
  jets.add(mainJet);
  const rings: [number, number, number, number][] = [[12, 9, 22, 0.4], [16, 15, 15, 0.34], [20, 20.5, 9, 0.28], [24, 24.6, 5, 0.22]];
  for (const [count, r, h, rb] of rings) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      jets.add(jet(Math.cos(a) * r, Math.sin(a) * r, h, rb, 0.12, 1.15));
    }
  }
  jets.visible = false;
  g.add(jets);
  g.userData.fountainJets = jets;

  // riverside viewing terrace on the east (+x) edge
  g.add(box(10, 0.55, 44, mat(0xd9d0bd), 50, 0, 0));
  railing(g, 2, 43, 0.55, 54.8, 0, 1.0, WHITE);
  const eastSteps = new THREE.Group();
  stairs(eastSteps, 12, 3, 0xd9d0bd, 0, 0, 0.55, 0, 1, 1.0);
  eastSteps.rotation.y = Math.PI / 2;
  eastSteps.position.set(55, 0, 0);
  g.add(eastSteps);

  // lamp posts, benches, flower beds
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 46;
    const lz = Math.sin(a) * 46;
    g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), lx, 0.4, lz));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.3, lz, 8, 6));
    // bench facing the pool
    const bx = Math.cos(a) * 34;
    const bz = Math.sin(a) * 34;
    const bench = new THREE.Group();
    bench.add(box(3.2, 0.18, 0.9, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.2, 0.7, 0.16, mat(WOOD), 0, 0.75, -0.42));
    bench.add(box(0.18, 0.55, 0.8, mat(INK), -1.35, 0, 0));
    bench.add(box(0.18, 0.55, 0.8, mat(INK), 1.35, 0, 0));
    bench.position.set(bx, 0.4, bz);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const fx = Math.cos(a) * 36.5;
    const fz = Math.sin(a) * 36.5;
    const bed = new THREE.Group();
    bed.add(box(5.0, 0.5, 2.4, mat(0xbdb4a0), 0, 0.4, 0));
    bed.add(box(4.6, 0.5, 2.0, mat(0x557a4d), 0, 0.9, 0));
    for (let k = -1; k <= 1; k++) {
      bed.add(sphere(0.38, mat(i % 2 ? RED : GOLD), k * 1.3, 1.55, 0.2, 6, 5));
    }
    bed.position.set(fx, 0, fz);
    bed.rotation.y = -a + Math.PI / 2;
    g.add(bed);
  }
  // entrance stele
  g.add(box(9, 2.8, 0.8, mat(0x4a4f55), 0, 0.4, -52));
  g.add(box(7.4, 1.5, 0.3, mat(0x27364a), 0, 1.05, -51.55));
  for (let i = -3; i <= 3; i++) g.add(box(0.55, 1.0, 0.34, mat(GOLD), i * 0.95, 1.3, -51.5));
  return g;
}

function bayiSquare(): THREE.Group {
  const g = new THREE.Group();
  // 八一广场与八一南昌起义纪念塔：纪念塔总高约 53.6 m，花岗岩塔身、
  // 竖排金字碑文与红星，顶部红旗与细长天线；四周草坪花坛与五根旗杆。
  const GRANITE_L = 0xc9c3b4;
  const GRANITE_M = 0xb3ada0;
  const GRANITE_D2 = 0x8e8a7e;
  const RELIEF = 0x8f8066;
  const FLAG_RED = 0xc43226;

  // square paving and central circular plaza
  g.add(box(230, 0.4, 190, mat(0xdad2c1), 0, 0, 0));
  g.add(cyl(46, 46, 0.12, 40, mat(0xe6dfd0), 0, 0.4, 0));
  for (const [inner, outer] of [[30, 32.5], [17, 19]] as [number, number][]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 40), mat(0xcfc4ae));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.54;
    g.add(ring);
  }
  // cross paths
  g.add(box(9, 0.08, 180, mat(0xcfc5b1), 0, 0.4, 0));
  g.add(box(220, 0.08, 9, mat(0xcfc5b1), 0, 0.4, 0));
  // lawn parterres with hedges and flowers in four quadrants
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = sx * 62;
    const pz = sz * 48;
    g.add(box(46, 0.28, 30, mat(0xcdc4b0), px, 0.4, pz));
    g.add(box(42, 0.24, 26, mat(0x7d9a68), px, 0.68, pz));
    for (const [hx, hz, hw, hd] of [[0, 12.4, 42, 1.2], [0, -12.4, 42, 1.2], [20.4, 0, 1.2, 26], [-20.4, 0, 1.2, 26]] as [number, number, number, number][]) {
      g.add(box(hw, 0.75, hd, mat(0x4f7449), px + hx, 0.68, pz + hz));
    }
    for (let i = -2; i <= 2; i++) g.add(sphere(0.7, mat(i % 2 ? RED : GOLD), px + i * 7, 1.25, pz, 6, 5));
    tree(g, px + sx * 17, pz, 0.85, 0.4);
  }

  // stepped granite podium with relief frieze and broad front staircase
  g.add(box(42, 1.2, 30, mat(GRANITE_D2), 0, 0.4, 0));
  g.add(box(36, 1.4, 24, mat(GRANITE_M), 0, 1.6, 0));
  g.add(box(26, 2.2, 14, mat(GRANITE_L), 0, 3.0, 0));
  stairs(g, 12, 8, GRANITE_M, 0, 0.4, 1.6, 15, 1, 0.8);
  stairs(g, 20, 7, GRANITE_L, 0, 1.6, 3.0, 12, 1, 0.8);
  railing(g, 35.4, 23.4, 3.0, 0, 0, 0.85, WHITE, 2.4, 'front');
  // relief frieze band around the upper podium
  for (const zf of [1, -1]) {
    g.add(box(23, 1.7, 0.24, mat(RELIEF), 0, 3.3, zf * 7.1));
    for (let i = -3; i <= 3; i++) {
      g.add(box(2.1, 1.15, 0.3, mat(0x7d6f57), i * 3.1, 3.55, zf * 7.16));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 1.7, 10, mat(RELIEF), sx * 13.1, 3.3, 0));
  }

  // pedestal blocks and tapered granite shaft
  g.add(box(9.0, 3.2, 7.0, mat(GRANITE_L), 0, 5.2, 0));
  g.add(box(6.0, 3.6, 5.2, mat(GRANITE_M), 0, 8.4, 0));
  // carved vertical grooves on the lower pedestal
  for (const zf of [1, -1]) {
    for (let i = -2; i <= 2; i++) g.add(box(0.9, 2.4, 0.24, mat(GRANITE_M), i * 1.6, 5.6, zf * 3.55));
  }

  const sections: [number, number, number][] = [[5.4, 9.6, 12.0], [5.0, 9.0, 21.6], [4.6, 8.4, 30.6]];
  for (const [w, h, sy] of sections) {
    g.add(box(w, h, w, mat(GRANITE_L), 0, sy, 0));
    g.add(box(w + 0.25, 0.26, w + 0.25, mat(GRANITE_M), 0, sy + h - 0.26, 0));
    // shallow vertical grooves on the two side faces
    for (const sx of [-1, 1]) {
      for (const off of [-w * 0.26, 0, w * 0.26]) {
        g.add(box(0.16, h - 1.2, w + 0.1, mat(GRANITE_M), sx * (w / 2 + 0.02), sy + 0.6, off));
      }
    }
    // light marble inscription panel on front and back
    for (const zf of [1, -1]) {
      g.add(box(w * 0.56, h - 1.8, 0.22, mat(0xdcd6c6), 0, sy + 0.9, zf * (w / 2 + 0.12)));
    }
  }
  // vertical gold inscription glyphs and star badge
  const glyphRows: [number, number, number][] = [[5.4, 12.0, 3], [5.0, 21.6, 3], [4.6, 30.6, 1]];
  for (const [w, sy, count] of glyphRows) {
    for (let i = 0; i < count; i++) {
      const gy = sy + 1.6 + i * 2.45;
      for (const zf of [1, -1]) {
        g.add(box(1.05, 1.1, 0.28, mat(0xb08a34), 0, gy, zf * (w / 2 + 0.26)));
      }
    }
  }
  for (const zf of [1, -1]) {
    g.add(box(3.3, 3.0, 0.34, mat(GRANITE_M), 0, 36.0, zf * 2.5));
    const star = new THREE.Mesh(starGeometry(1.15, 0.48, 0.25), mat(GOLD));
    star.position.set(0, 37.5, zf * 2.75);
    if (zf < 0) star.rotation.y = Math.PI;
    g.add(star);
  }
  // capital blocks and top sculpture
  g.add(box(6.0, 0.9, 6.0, mat(GRANITE_M), 0, 39.0, 0));
  g.add(box(5.2, 0.8, 5.2, mat(GRANITE_L), 0, 39.9, 0));
  for (const zf of [1, -1]) {
    for (let i = -1; i <= 1; i++) g.add(box(1.1, 0.45, 0.3, mat(GRANITE_D2), i * 1.6, 39.15, zf * 3.02));
  }
  g.add(box(3.8, 3.0, 3.8, mat(GRANITE_L), 0, 40.7, 0));
  g.add(box(2.8, 2.0, 2.8, mat(GRANITE_M), 0, 43.7, 0));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 2.0, 2.0, 4), mat(GRANITE_L));
  cap.rotation.y = Math.PI / 4;
  cap.position.set(0, 46.7, 0);
  g.add(cap);
  // folded red flag sculpture on the upper side and tall antenna to ~53.6 m
  for (let k = 0; k < 3; k++) {
    const f = box(1.35 - k * 0.12, 4.4 - k * 0.35, 0.42, mat(k % 2 ? 0xb02a22 : FLAG_RED), 1.05 + k * 0.26, 42.6 + k * 0.2, -0.4 + k * 0.34);
    f.rotation.z = -0.12 - k * 0.05;
    g.add(f);
  }
  g.add(cyl(0.06, 0.11, 5.9, 6, mat(0x5d6166), 0, 47.7, 0));

  // five flagpoles at the north edge
  for (let i = -2; i <= 2; i++) {
    const fx = i * 9;
    g.add(cyl(0.1, 0.15, 14, 6, mat(0xbfc6cc), fx, 0.4, -86));
    g.add(box(4.0, 2.5, 0.08, mat(RED), fx + 2.05, 11.2, -86));
    g.add(sphere(0.18, mat(GOLD), fx, 14.6, -86, 6, 5));
  }
  // lamp posts around the circular plaza
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 41;
    const lz = Math.sin(a) * 41;
    g.add(cyl(0.16, 0.24, 5.2, 8, mat(INK), lx, 0.5, lz));
    g.add(sphere(0.52, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.9, lz, 8, 6));
  }
  return g;
}

function bayiMemorial(): THREE.Group {
  const g = new THREE.Group();
  // 江西大旅社：灰砖四层、连续石栏阳台、拱券窗套、中央拱门与彩色扇形窗，
  // 屋顶中部机房旗杆；右侧现代展翼与前方铜雕群。
  const GREY = 0x9c9d9b;
  const GREY_L = 0xb6b4ab;
  const GREY_D = 0x7f807d;
  const RED_WIN = 0x8c2f26;
  const GLASS_D = 0x27343c;

  // paved forecourt
  g.add(box(92, 0.3, 64, mat(0xd9d1c0), 0, 0, 0));
  g.add(box(70, 0.2, 26, mat(0xcfc7b5), 0, 0.3, 16));

  // ---- 江西大旅社 main block ----
  const bw = 46;
  const bd = 15;
  const bz = -10;
  const y0 = 0.3;
  const groundH = 5.0;
  const floorH = 3.9;
  const bodyH = groundH + 3 * floorH; // 16.7
  const frontZ = bz + bd / 2;
  const topY = y0 + bodyH;

  g.add(box(bw, bodyH, bd, mat(GREY), 0, y0, bz));
  g.add(box(bw + 0.3, 1.2, bd + 0.3, mat(GREY_D), 0, y0, bz));
  // corner piers and upper pilasters
  for (const sx of [-1, 1]) {
    g.add(box(1.8, bodyH, 0.6, mat(GREY_L), sx * (bw / 2 - 0.9), y0, frontZ + 0.05));
  }
  for (const px of [-14.5, -8.7, 8.7, 14.5]) {
    g.add(box(0.7, bodyH - groundH, 0.4, mat(GREY_L), px, y0 + groundH, frontZ + 0.08));
  }
  // horizontal stone string courses
  for (const sy of [groundH, groundH + floorH, groundH + 2 * floorH]) {
    g.add(box(bw + 0.2, 0.3, 0.44, mat(GREY_L), 0, y0 + sy - 0.1, frontZ + 0.1));
  }
  g.add(box(bw + 0.3, 0.45, 0.55, mat(GREY_D), 0, y0 + groundH - 0.25, frontZ + 0.12));
  // carved pediment pieces at the two roof ends
  for (const sx of [-1, 1]) {
    const ped = new THREE.Shape();
    ped.moveTo(-3.4, 0);
    ped.lineTo(3.4, 0);
    ped.lineTo(0, 1.9);
    ped.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(ped, { depth: 0.45, bevelEnabled: false }), mat(GREY_L));
    mesh.position.set(sx * 19.4, topY + 0.7, frontZ - 0.2);
    g.add(mesh);
    g.add(box(8.4, 0.5, 0.7, mat(GREY_L), sx * 19.4, topY + 0.3, frontZ - 0.05));
  }

  // arched window frame helper
  const archMesh = (w: number, h: number, depth: number, color: number, x: number, yBottom: number, z: number): void => {
    const shape = new THREE.Shape();
    const hw = w / 2;
    const rectH = Math.max(0.1, h - hw);
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, rectH);
    shape.absarc(0, rectH, hw, 0, Math.PI, false);
    shape.lineTo(-hw, 0);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), mat(color));
    mesh.position.set(x, yBottom, z);
    g.add(mesh);
  };
  const archedWindow = (x: number, yBottom: number, w: number, h: number): void => {
    archMesh(w + 0.55, h + 0.5, 0.24, GREY_L, x, yBottom, frontZ + 0.04);
    archMesh(w, h, 0.18, RED_WIN, x, yBottom, frontZ + 0.16);
    archMesh(w - 0.55, h - 0.5, 0.12, GLASS_D, x, yBottom + 0.1, frontZ + 0.25);
    g.add(box(0.1, h - 0.9, 0.14, mat(GREY_L), x, yBottom + 0.45, frontZ + 0.28));
    for (const fy of [0.36, 0.66]) {
      g.add(box(w - 0.6, 0.09, 0.14, mat(GREY_L), x, yBottom + h * fy, frontZ + 0.28));
    }
    g.add(box(0.34, 0.45, 0.3, mat(GREY_L), x, yBottom + h + 0.28, frontZ + 0.08));
  };

  const bayXs = [-17.4, -11.6, -5.8, 0, 5.8, 11.6, 17.4];
  for (let f = 0; f < 3; f++) {
    const fy = y0 + groundH + f * floorH + 0.72;
    for (const bx of bayXs) archedWindow(bx, fy, 1.6, 2.75);
  }
  // ground-floor rectangular red-framed windows
  for (const bx of bayXs) {
    if (bx === 0) continue;
    g.add(box(2.35, 3.4, 0.2, mat(GREY_L), bx, y0 + 0.55, frontZ + 0.06));
    g.add(box(1.8, 2.9, 0.18, mat(RED_WIN), bx, y0 + 0.8, frontZ + 0.16));
    g.add(box(1.35, 2.45, 0.12, mat(GLASS_D), bx, y0 + 1.05, frontZ + 0.24));
    g.add(box(0.1, 2.45, 0.14, mat(RED_WIN), bx, y0 + 1.05, frontZ + 0.27));
    g.add(box(1.35, 0.1, 0.14, mat(RED_WIN), bx, y0 + 2.2, frontZ + 0.27));
    g.add(box(1.5, 0.32, 0.34, mat(GREY_L), bx, y0 + 3.8, frontZ + 0.08));
  }

  // central arched entrance with columns and fanlight
  archMesh(5.9, 5.7, 0.45, GREY_L, 0, y0, frontZ + 0.1);
  archMesh(4.2, 5.1, 0.4, 0x23272b, 0, y0, frontZ + 0.3);
  for (const sx of [-2.6, 2.6]) {
    g.add(cyl(0.33, 0.38, 4.8, 10, mat(GREY_L), sx, y0 + 0.15, frontZ + 0.85));
    g.add(box(0.95, 0.3, 0.95, mat(GREY_L), sx, y0 + 0.15, frontZ + 0.85));
    g.add(box(0.95, 0.3, 0.95, mat(GREY_L), sx, y0 + 4.95, frontZ + 0.85));
  }
  // fanlight semicircle with coloured panes
  const fan = new THREE.Mesh(new THREE.CircleGeometry(1.75, 18, 0, Math.PI), mat(0xa8c6d8));
  fan.position.set(0, y0 + 3.6, frontZ + 0.74);
  g.add(fan);
  const fanCols = [0xc33127, 0xf2c14e, 0x2f62c9, 0x2f7d5f, 0xf2c14e];
  for (let k = 0; k < 5; k++) {
    const a = Math.PI * ((k + 0.5) / 5);
    const pane = box(0.36, 0.62, 0.1, mat(fanCols[k]), Math.cos(a) * 0.95, y0 + 3.6 + Math.sin(a) * 0.95 - 0.31, frontZ + 0.8);
    pane.rotation.z = a - Math.PI / 2;
    g.add(pane);
  }
  for (const a of [0.35, 0.85, 1.3]) {
    g.add(beam(
      new THREE.Vector3(Math.cos(a) * 1.75, y0 + 3.6 + Math.sin(a) * 1.75, frontZ + 0.82),
      new THREE.Vector3(Math.cos(a + 0.6) * 1.75, y0 + 3.6 + Math.sin(a + 0.6) * 1.75, frontZ + 0.82),
      0.05, 4, mat(0x3a3f42),
    ));
  }
  g.add(box(4.4, 0.26, 0.3, mat(GREY_L), 0, y0 + 3.5, frontZ + 0.74));
  for (const sx of [-1.3, 0, 1.3]) g.add(box(0.16, 3.4, 0.2, mat(RED_WIN), sx, y0 + 0.1, frontZ + 0.62));

  // balconies with stone balustrades (3 upper floors)
  const balustrade = (w: number, y: number, z: number): void => {
    g.add(box(w, 0.16, 0.28, mat(GREY_L), 0, y, z));
    g.add(box(w, 0.15, 0.32, mat(GREY_L), 0, y + 0.92, z));
    const posts = Math.max(2, Math.round(w / 1.75));
    for (let i = 0; i <= posts; i++) {
      const px = -w / 2 + (i * w) / posts;
      g.add(box(0.32, 1.18, 0.44, mat(GREY_L), px, y - 0.05, z));
    }
    const count = Math.round(w / 0.75);
    for (let i = 1; i < count; i++) {
      const px = -w / 2 + (i * w) / count;
      g.add(box(0.16, 0.92, 0.2, mat(GREY_L), px, y + 0.04, z));
    }
  };
  for (let f = 0; f < 3; f++) {
    const by = y0 + groundH + f * floorH;
    g.add(box(bw + 1.2, 0.32, 2.3, mat(GREY_L), 0, by - 0.28, frontZ + 0.95));
    balustrade(bw + 0.6, by + 0.04, frontZ + 1.95);
    for (const sx of [-1, 1]) {
      g.add(box(0.3, 1.1, 2.1, mat(GREY_L), sx * (bw / 2 + 0.45), by + 0.04, frontZ + 0.95));
    }
  }

  // roof balustrade, central penthouse and flagpole
  g.add(box(bw + 0.9, 0.6, bd + 0.9, mat(GREY_L), 0, topY - 0.15, bz));
  balustrade(bw - 0.6, topY + 0.55, frontZ - 0.1);
  balustrade(bw - 0.6, topY + 0.55, bz - bd / 2 + 0.1);
  g.add(box(13.4, 4.3, 7.6, mat(GREY), 0, topY + 0.3, bz - 1));
  for (const wx of [-4.1, 0, 4.1]) {
    g.add(box(1.7, 2.3, 0.2, mat(RED_WIN), wx, topY + 1.2, bz + 2.9));
    g.add(box(1.25, 1.9, 0.14, mat(GLASS_D), wx, topY + 1.4, bz + 3.02));
  }
  g.add(box(14.2, 0.5, 8.4, mat(GREY_D), 0, topY + 4.5, bz - 1));
  g.add(cyl(0.09, 0.15, 8.6, 6, mat(0xbfc6cc), 0, topY + 5.0, bz - 1));
  g.add(box(4.0, 2.4, 0.08, mat(RED), 2.05, topY + 11.2, bz - 1));

  // ---- modern exhibition wing (right side) ----
  const wingX = 32;
  const wingZ = -8;
  g.add(box(22, 13.4, 18, mat(0xe3ddd0), wingX, 0.3, wingZ));
  g.add(box(22.6, 0.5, 18.6, mat(0xc9c1b0), wingX, 13.7, wingZ));
  g.add(box(18, 8.4, 0.3, curtainWall(5, 2, 1), wingX, 2.6, wingZ + 9.08));
  for (let i = -3; i <= 3; i++) g.add(box(0.4, 11.6, 0.6, mat(0xd3ccbd), wingX + i * 2.8, 1.0, wingZ + 9.2));
  g.add(box(20, 0.7, 3.0, mat(0xd8d2c5), wingX, 5.4, wingZ + 10.2));
  stairs(g, 10, 4, GRANITE, wingX, 0.3, 1.4, wingZ + 11, 1, 0.8);

  // ---- forecourt bronze statue group on a plinth ----
  g.add(box(8.4, 1.2, 4.8, mat(GRANITE_DARK), 0, 0.3, 21));
  g.add(box(7.4, 0.4, 3.8, mat(GRANITE), 0, 1.5, 21));
  const bronze = mat(0x7a5a34);
  const bronzeDark = mat(0x5f4628);
  g.add(box(5.8, 0.16, 2.4, mat(0x8a6a3a), 0, 0.35, 21));
  g.add(cyl(0.09, 0.14, 9.5, 6, mat(0xbfc6cc), -2.7, 0.35, 20.2));
  g.add(box(3.4, 2.0, 0.08, mat(RED), -1.0, 7.5, 20.2));
  const figures: [number, number, number][] = [[-2.3, 1.85, 0], [-1.15, 2.0, 1], [0, 2.25, 2], [1.15, 1.95, 0], [2.3, 1.8, 1]];
  for (const [fx, fh, pose] of figures) {
    const yb = 1.9;
    for (const lx of [-0.17, 0.17]) g.add(box(0.24, fh * 0.48, 0.28, bronzeDark, fx + lx, yb, 21 + (pose === 2 ? lx * 0.8 : 0)));
    g.add(cyl(0.24, 0.34, fh * 0.42, 7, bronze, fx, yb + fh * 0.46, 21));
    g.add(sphere(0.24, bronze, fx, yb + fh * 0.98, 21, 8, 6));
    if (pose === 2) {
      g.add(beam(new THREE.Vector3(fx + 0.3, yb + fh * 0.8, 21), new THREE.Vector3(fx + 0.95, yb + fh * 1.18, 21), 0.09, 5, bronze));
    } else {
      g.add(beam(new THREE.Vector3(fx + 0.28, yb + fh * 0.78, 21), new THREE.Vector3(fx + 0.5, yb + fh * 0.5, 21), 0.09, 5, bronze));
    }
  }

  // trees and lamp posts along the forecourt
  tree(g, -21, 16, 1.0, 0.3);
  tree(g, 19, 16, 1.0, 0.3);
  tree(g, -28, 21, 0.9, 0.3);
  for (const sx of [-14, 14]) {
    g.add(cyl(0.16, 0.24, 5.6, 8, mat(INK), sx, 0.3, 14));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), sx, 6.3, 14, 8, 6));
  }
  return g;
}

function ncStar(): THREE.Group {
  const g = new THREE.Group();
  // 南昌之星摩天轮：轮径约 153 m、总高 160 m、60 个彩色轿厢、两侧 A 字钢支架；
  // 站房与票亭、轮缘与轮辐夜间灯珠（自发光）。
  const HUB_Y = 84.5;
  const R = 73;
  const bulbWarm = mat(0xfff0c8, { emissive: 0xe8b24a });
  const bulbWhite = mat(0xffffff, { emissive: 0xbfd8ff });
  const bulbRed = mat(0xff6b5a, { emissive: 0xc8382c });

  // plaza + modern terminal building
  g.add(cyl(30, 30, 0.4, 36, mat(0xe0d8c8), 0, 0, 0));
  const ring = new THREE.Mesh(new THREE.RingGeometry(21, 24, 36), mat(0xc9c0ad));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.42;
  g.add(ring);
  g.add(box(32, 6.4, 11, mat(0xece6d8), 0, 0.4, 25));
  g.add(box(28, 3.0, 0.3, curtainWall(7, 2, 0), 0, 1.8, 19.45));
  g.add(box(32.6, 0.5, 11.6, mat(0xd6cfc0), 0, 6.8, 25));
  // deep curved canopy with white piers and glazed entrance
  g.add(box(35, 0.6, 9.5, mat(0xf3efe3), 0, 7.2, 24.0));
  for (const px of [-15, -5, 5, 15]) {
    g.add(cyl(0.32, 0.38, 6.4, 10, mat(0xe6e0d2), px, 0.4, 19.8));
  }
  g.add(box(12, 4.2, 0.4, mat(0x2f4f63), 0, 1.5, 19.5));
  g.add(box(8.4, 1.5, 0.3, mat(0x27364a), 0, 6.2, 19.35));
  for (let i = -2; i <= 2; i++) g.add(box(0.7, 0.85, 0.36, mat(GOLD), i * 1.4, 6.5, 19.32));
  // red-gold ticket arch and side kiosk
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 5.0, 0.6, mat(RED), sx * 7.2, 0.4, 19.1));
  }
  g.add(box(15.4, 0.5, 0.7, mat(GOLD), 0, 5.3, 19.1));
  g.add(box(4.4, 2.9, 3.2, mat(0xece6d8), -19, 0.4, 17.5));
  g.add(box(5.4, 0.4, 4.2, mat(RED), -19, 3.3, 17.5));
  g.add(box(3.0, 1.6, 0.2, mat(0x27364a), -19, 1.2, 15.8));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), -19 + i * 0.8, 1.4, 15.75));

  // A-frame supports either side of the wheel plane with concrete footings and ties
  const steel = mat(0xc9d1d8);
  for (const sz of [-5.2, 5.2]) {
    for (const sx of [-1, 1]) {
      g.add(beam(new THREE.Vector3(sx * 18, 1.4, sz), new THREE.Vector3(0, HUB_Y, sz), 1.0, 8, steel));
      g.add(box(4.6, 1.3, 4.0, mat(0xbfb7a6), sx * 18, 0.4, sz));
    }
    for (const y of [26, 52]) {
      const half = 18 * (1 - y / HUB_Y);
      g.add(beam(new THREE.Vector3(-half, y, sz), new THREE.Vector3(half, y, sz), 0.45, 6, steel));
    }
    g.add(beam(new THREE.Vector3(-18, 1.4, sz), new THREE.Vector3(18, 1.4, sz), 0.5, 6, steel));
  }
  for (const sx of [-1, 1]) {
    g.add(beam(new THREE.Vector3(sx * 18, 1.4, -5.2), new THREE.Vector3(sx * 18, 1.4, 5.2), 0.5, 6, steel));
    g.add(beam(new THREE.Vector3(sx * 12.8, 31, -5.2), new THREE.Vector3(sx * 12.8, 31, 5.2), 0.36, 6, steel));
  }
  for (const sx of [-9, 9]) g.add(box(3.2, 1.2, 14, mat(0xb9b2a2), sx, 0.4, 0));
  const hub = cyl(4.4, 4.4, 14, 16, mat(0x5c646c), 0, 0, 0);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(0, HUB_Y, 0);
  g.add(hub);
  for (const sz of [-7.2, 7.2]) {
    const cap = cyl(3.1, 3.1, 0.7, 16, mat(RED), 0, 0, 0);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, HUB_Y, sz);
    g.add(cap);
  }

  // rotating wheel (engine spins wheel.rotation.z)
  const wheel = new THREE.Group();
  wheel.name = 'ferrisWheel';
  wheel.position.set(0, HUB_Y, 0);
  wheel.userData.dynamic = true;
  const rimMat = mat(0xdde4ea);
  for (const zz of [-2.4, 2.4]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 1.05, 6, 72), rimMat);
    rim.position.z = zz;
    wheel.add(rim);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.87, 0.55, 5, 64), rimMat);
    inner.position.z = zz * 0.55;
    wheel.add(inner);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, -2.4),
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 2.4), 0.32, 5, rimMat,
    ));
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, -1.3),
      new THREE.Vector3(Math.cos(a + 0.13) * R, Math.sin(a + 0.13) * R, 2.4), 0.12, 4, mat(0xc2ccd4),
    ));
  }
  const spokeMat = mat(0xd0d8e0);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, 0), 0.16, 4, spokeMat,
    ));
    // warm LED dots along the spokes
    for (const rr of [0.42, 0.68]) {
      wheel.add(sphere(0.3, bulbWarm, Math.cos(a) * R * rr, Math.sin(a) * R * rr, 2.85, 5, 4));
    }
  }
  // outer rim LEDs (two faces, alternating warm white and red)
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const mat0 = i % 6 === 0 ? bulbRed : i % 2 === 0 ? bulbWhite : bulbWarm;
    for (const zz of [3.05, -3.05]) {
      wheel.add(sphere(0.46, mat0, Math.cos(a) * R, Math.sin(a) * R, zz, 6, 4));
    }
    if (i % 2 === 0) {
      wheel.add(sphere(0.34, bulbWhite, Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, 1.6, 5, 4));
    }
  }
  // hub light ring
  for (const zz of [7.65, -7.65]) {
    const lr = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.22, 5, 24), bulbWarm);
    lr.position.z = zz;
    wheel.add(lr);
  }
  const cabinColors = [RED, GOLD, 0xf1ece0, JADE];
  const cabinGlow = [0x7a2a20, 0x6a5216, 0x4a4a3a, 0x1c4a42];
  const cabinMats = cabinColors.map((c, i) => mat(c, { emissive: cabinGlow[i], emissiveIntensity: 0.55 }));
  const cabinGlassMat = mat(GLASS_PALE, { emissive: 0x3a5668, emissiveIntensity: 0.6 });
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const cx = Math.cos(a) * R;
    const cy = Math.sin(a) * R;
    const cabin = new THREE.Group();
    cabin.add(box(4.8, 4.4, 4.2, cabinMats[i % cabinColors.length], 0, -2.2, 0));
    cabin.add(box(4.9, 1.6, 4.3, cabinGlassMat, 0, -1.2, 0));
    cabin.add(box(5.0, 0.35, 4.4, mat(0x3a4249), 0, 2.2, 0));
    cabin.add(box(0.4, 0.9, 0.4, mat(0x5c646c), 0, 2.55, 0));
    cabin.add(sphere(0.38, bulbWarm, 0, 2.35, 2.25, 6, 4));
    cabin.position.set(cx, cy, 0);
    wheel.add(cabin);
  }
  g.add(wheel);
  g.userData.wheel = wheel;

  // plaza lamp posts, trees, and standing 南昌之星 sign
  g.add(box(7.2, 1.8, 0.4, mat(0x27364a), 13, 0.4, 20.5));
  for (let i = -1; i <= 1; i++) g.add(box(1.4, 1.05, 0.45, mat(GOLD), 13 + i * 2.0, 0.8, 20.53));
  g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), 10.2, 0.4, 20.5));
  g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), 15.8, 0.4, 20.5));
  for (const [tx, tz] of [[-24, 8], [24, 8], [-26, -8], [26, -8], [-12, 27], [12, 27], [-26, 18], [26, 18]] as [number, number][]) {
    tree(g, tx, tz, 0.82, 0.4);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
    const lx = Math.cos(a) * 28.5;
    const lz = Math.sin(a) * 28.5;
    g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), lx, 0.4, lz));
    g.add(sphere(0.48, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.2, lz, 8, 6));
  }
  return g;
}

function wanshougong(): THREE.Group {
  const g = new THREE.Group();
  // 万寿宫历史文化街区：赣派马头墙、青砖白墙、灰瓦、木店面红灯笼，北端红柱铁柱万寿宫大殿，南端牌坊。
  const WALL = 0xebe5d7;
  const BRICK = 0x9c9a92;
  const TILE = 0x3f4a4c;
  const TILE_DARK = 0x2b3436;
  const WOOD = 0x6f4a2e;
  const WOOD_DARK = 0x4a2a20;
  const RED = 0xc23a28;

  // paving, main lane (north-south) and cross lane
  g.add(box(96, 0.3, 80, mat(0xc8c0b0), 0, 0, 0));
  g.add(box(9, 0.09, 74, mat(0xd9d2c2), 0, 0.3, 1));
  g.add(box(76, 0.09, 7, mat(0xd9d2c2), 0, 0.3, 6));
  for (let i = 0; i < 18; i++) g.add(box(8.6, 0.04, 0.2, mat(0xb7ae9b), 0, 0.39, -34 + i * 4.2));

  // stepped gable walls (马头墙) at both ends of a ridge
  const steppedGables = (
    cx: number, cz: number, fw: number, fd: number, bodyTop: number, wallColor: number,
  ): void => {
    const ridgeAlongX = fw >= fd;
    const across = ridgeAlongX ? fd : fw;
    const steps: [number, number, number][] = [
      [across, 1.35, 0], [across * 0.72, 1.85, 0.28], [across * 0.44, 2.45, 0.28],
    ];
    for (const end of [-1, 1]) {
      for (const [sw, sh, inset] of steps) {
        if (ridgeAlongX) {
          const wy = bodyTop - 0.5 + inset;
          g.add(box(0.42, sh + 0.5, sw, mat(wallColor), cx + end * (fw / 2 - 0.21), wy, cz));
          g.add(box(0.62, 0.26, sw + 0.5, mat(TILE_DARK), cx + end * (fw / 2 - 0.21), wy + sh + 0.5, cz));
        } else {
          const wy = bodyTop - 0.5 + inset;
          g.add(box(sw, sh + 0.5, 0.42, mat(wallColor), cx, wy, cz + end * (fd / 2 - 0.21)));
          g.add(box(sw + 0.5, 0.26, 0.62, mat(TILE_DARK), cx, wy + sh + 0.5, cz + end * (fd / 2 - 0.21)));
        }
      }
    }
  };

  type Face = '+x' | '-x' | '+z' | '-z';
  const shop = (
    cx: number, cz: number, fw: number, fd: number, floors: number, face: Face,
    brick = false, signColor = RED,
  ): void => {
    const groundH = 4.0;
    const floorH = 3.1;
    const bodyH = groundH + (floors - 1) * floorH + 0.5;
    const wallColor = brick ? BRICK : WALL;
    const y0 = 0.3;
    const top = y0 + bodyH;
    // body + grey brick wainscot
    g.add(box(fw, bodyH, fd, mat(wallColor), cx, y0, cz));
    g.add(box(fw + 0.12, 1.1, fd + 0.12, mat(0x8c8a83), cx, y0, cz));
    // gable roof: ridge runs along the longer footprint dimension
    const roofH = Math.min(2.6, Math.min(fw, fd) * 0.34);
    const roof = gableRoof(fw, fd, roofH, TILE);
    roof.position.set(cx, top - 0.15, cz);
    g.add(roof);
    steppedGables(cx, cz, fw, fd, top, brick ? 0xd9d3c5 : WALL);
    // eave overhang on the facade side
    const frontage = face === '+x' || face === '-x' ? fd : fw;
    if (face === '+x') g.add(box(1.4, 0.22, frontage + 0.8, mat(TILE_DARK), cx + fw / 2 + 0.4, top - 0.05, cz));
    else if (face === '-x') g.add(box(1.4, 0.22, frontage + 0.8, mat(TILE_DARK), cx - fw / 2 - 0.4, top - 0.05, cz));
    else if (face === '+z') g.add(box(frontage + 0.8, 0.22, 1.4, mat(TILE_DARK), cx, top - 0.05, cz + fd / 2 + 0.4));
    else g.add(box(frontage + 0.8, 0.22, 1.4, mat(TILE_DARK), cx, top - 0.05, cz - fd / 2 - 0.4));

    // facade details on the street side
    const hx = fw / 2;
    const hz = fd / 2;
    const bays = Math.max(2, Math.round(frontage / 4.2));
    const bw = (frontage - 1.2) / bays;
    const shopBox = (u: number, y: number, w: number, h: number, out: number, color: number, thick = 0.3): void => {
      if (face === '+x') g.add(box(thick, h, w, mat(color), cx + hx + out, y, cz + u));
      else if (face === '-x') g.add(box(thick, h, w, mat(color), cx - hx - out, y, cz + u));
      else if (face === '+z') g.add(box(w, h, thick, mat(color), cx + u, y, cz + hz + out));
      else g.add(box(w, h, thick, mat(color), cx + u, y, cz - hz - out));
    };
    for (let b = 0; b < bays; b++) {
      const u = -frontage / 2 + 0.6 + bw * (b + 0.5);
      // recessed timber shopfront
      shopBox(u, y0 + 0.25, bw - 0.35, 3.0, 0.04, WOOD_DARK);
      shopBox(u, y0 + 0.55, bw - 0.9, 2.1, 0.1, b % 2 ? 0x7a5a3a : 0x3a3430);
      shopBox(u - bw * 0.18, y0 + 1.3, 0.9, 0.6, 0.14, 0xd9a94e);
      // sign board with glyph blocks above the shopfront
      shopBox(u, groundH - 0.85, bw - 0.5, 0.75, 0.16, b % 2 ? signColor : 0x2f6a58);
      for (let k = -1; k <= 1; k++) shopBox(u + k * 0.75, groundH - 0.68, 0.34, 0.38, 0.22, 0xf3ead8);
      // upper-floor windows
      for (let f = 1; f < floors; f++) {
        const wy = y0 + groundH + (f - 1) * floorH + 0.95;
        shopBox(u, wy, bw - 1.4, 1.5, 0.06, 0x2e3a40);
        shopBox(u, wy - 0.14, bw - 1.05, 0.16, 0.12, WOOD);
        shopBox(u, wy + 0.9, bw - 1.25, 0.18, 0.12, 0xd8d0bd);
      }
      // hanging red lantern at the bay boundary
      const lu = u - bw / 2;
      const lx = face === '+x' ? cx + hx + 0.55 : face === '-x' ? cx - hx - 0.55 : cx + lu;
      const lz = face === '+x' || face === '-x' ? cz + lu + 0.4 : face === '+z' ? cz + hz + 0.55 : cz - hz - 0.55;
      lantern(g, lx, y0 + groundH - 0.35, lz, 0.34);
    }
  };

  // lane shop rows (west row faces +x, east row faces -x)
  const westWidths = [7.6, 6.8, 8.2, 7.0, 6.2];
  const eastWidths = [6.6, 8.0, 7.2, 7.8, 7.0];
  for (const [side, widths] of [[-1, westWidths], [1, eastWidths]] as [number, number[]][]) {
    let cursor = -8.5;
    widths.forEach((w, i) => {
      const cz = cursor + w / 2;
      cursor += w + 0.25;
      const floors = i % 3 === 1 ? 3 : 2;
      shop(side * 9.8, cz, 9.6, w, floors, side < 0 ? '+x' : '-x', i === 2 || i === 3, i % 2 ? 0x2f6a58 : RED);
    });
  }
  // rear rows behind a narrow back lane
  for (const side of [-1, 1]) {
    let cursor = -8;
    const widths = [9.0, 8.0, 9.6, 8.4];
    widths.forEach((w, i) => {
      const cz = cursor + w / 2;
      cursor += w + 0.3;
      shop(side * 27.5, cz, 9.6, w, i === 1 ? 3 : 2, side < 0 ? '+x' : '-x', i % 2 === 0, i % 2 ? RED : 0x2f6a58);
    });
  }
  // south cross-street shops flanking the archway (face +z)
  for (const side of [-1, 1]) {
    let cursor = 10.5;
    const widths = [12.4, 13.2];
    widths.forEach((w, i) => {
      const cx = side * (cursor + w / 2);
      cursor += w + 0.6;
      shop(cx, 33.0, w, 8.8, i === 0 ? 3 : 2, '+z', i === 1, i % 2 ? 0x2f6a58 : RED);
    });
  }

  // north: 铁柱万寿宫 main hall on a raised stone base with red columns
  g.add(box(36, 1.4, 23, mat(STONE), 0, 0.3, -26.5));
  stairs(g, 10, 4, 0xd9d1bf, 0, 0.3, 1.7, -15.0, 1, 0.8);
  g.add(box(26, 6.2, 11, mat(0x9c3a2c), 0, 1.7, -23.5));
  for (let i = -4; i <= 4; i++) {
    g.add(cyl(0.4, 0.44, 6.2, 8, mat(0x8c1f14), i * 3.1, 1.7, -17.8));
    if (Math.abs(i) <= 3) {
      g.add(box(2.1, 4.4, 0.24, mat(WOOD_DARK), i * 3.1 + 1.55, 2.0, -18.2));
      g.add(box(2.3, 0.14, 0.28, mat(0xd6b46a), i * 3.1 + 1.55, 5.0, -18.2));
    }
  }
  g.add(box(26.4, 0.5, 11.4, mat(0x2f6f7d), 0, 7.9, -23.5));
  const lowerEave = hipRoof(32, 17.5, 1.6, TILE, {
    cornerLift: 1.3, curve: 1.18, fasciaColor: TILE_DARK, ridge: false,
  });
  lowerEave.position.set(0, 8.2, -23.2);
  g.add(lowerEave);
  const hallRoof = hipRoof(34, 19, 3.4, ROOF_GREEN_DARK, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.6, fasciaColor: TILE_DARK, curve: 1.2,
  });
  hallRoof.position.set(0, 8.9, -23.2);
  g.add(hallRoof);
  g.add(box(7.0, 1.9, 0.3, mat(GOLD), 0, 7.0, -15.3));
  g.add(box(6.2, 1.3, 0.36, mat(0x27364a), 0, 7.3, -15.27));
  for (let i = -2; i <= 2; i++) g.add(box(0.5, 0.85, 0.4, mat(GOLD), i * 1.05, 7.55, -15.25));
  for (const sx of [-12, -6, 6, 12]) lantern(g, sx, 7.2, -14.2, 0.42);
  // incense burner in the temple forecourt
  g.add(box(4.0, 0.5, 4.0, mat(GRANITE_DARK), 0, 0.3, -11.5));
  g.add(cyl(1.25, 1.0, 1.9, 10, mat(BRONZE), 0, 1.9, -11.5));
  g.add(cyl(1.35, 1.35, 0.22, 10, mat(0x6f5530), 0, 3.7, -11.5));

  // south mountain archway (牌坊)
  const archZ = 33.5;
  for (const x of [-9.6, -3.4, 3.4, 9.6]) {
    g.add(box(0.95, 9.4, 0.95, mat(GRANITE), x, 0.3, archZ));
    g.add(box(1.4, 0.8, 1.4, mat(GRANITE_DARK), x, 0.3, archZ));
  }
  g.add(box(22, 1.0, 1.1, mat(BRICK), 0, 8.7, archZ));
  g.add(box(16, 0.8, 1.0, mat(BRICK), 0, 6.6, archZ));
  for (const [ax, aw] of [[-6.5, 6.6], [6.5, 6.6], [0, 6.6]] as [number, number][]) {
    const r = hipRoof(aw, 2.4, 1.5, TILE, {
      ridgeColor: GOLD, cornerLift: 0.9, fasciaColor: TILE_DARK,
    });
    r.position.set(ax, ax === 0 ? 10.2 : 9.6, archZ);
    g.add(r);
  }
  g.add(box(4.6, 1.6, 0.25, mat(GOLD), 0, 7.9, archZ + 0.62));
  g.add(box(4.0, 1.1, 0.32, mat(0x27364a), 0, 8.15, archZ + 0.64));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.7, 0.36, mat(GOLD), i * 1.0, 8.35, archZ + 0.66));
  for (const sx of [-5.4, 5.4]) {
    g.add(box(1.1, 1.0, 1.1, mat(GRANITE_DARK), sx, 0.3, archZ + 3));
    g.add(box(0.8, 1.3, 0.8, mat(GRANITE), sx, 1.3, archZ + 3));
  }
  for (const sx of [-7.6, 7.6]) lantern(g, sx, 7.0, archZ + 0.8, 0.42);

  // courtyard trees and stone lanterns
  tree(g, -12, 15, 1.05, 0.3);
  tree(g, 12, 15, 1.0, 0.3);
  tree(g, -21, -14, 0.9, 0.3);
  tree(g, 21, -14, 0.9, 0.3);
  tree(g, -40, 12, 0.85, 0.3);
  tree(g, -40, 24, 0.85, 0.3);
  tree(g, 40, 12, 0.85, 0.3);
  tree(g, 40, 24, 0.85, 0.3);
  for (const sx of [-4.2, 4.2]) {
    g.add(box(0.8, 0.5, 0.8, mat(GRANITE_DARK), sx, 0.3, -9.5));
    g.add(cyl(0.3, 0.36, 1.4, 6, mat(GRANITE), sx, 0.8, -9.5));
    g.add(sphere(0.45, mat(GOLD, { emissive: 0x6b5216 }), sx, 2.3, -9.5, 6, 5));
  }
  return g;
}

function shengjinta(): THREE.Group {
  const g = new THREE.Group();
  // 八角七层楼阁式砖塔，约 51 m：白墙红柱、红色平座栏杆、青灰翘角飞檐、金色塔刹。
  const TILE = 0x55635f;
  const TILE_DARK = 0x35413f;
  const RED_POST = 0x9c3527;
  const RED_DARK = 0x7a271c;
  const WALL = 0xede5d4;

  // octagonal plaza and two-tier stone base
  g.add(cyl(26, 26, 0.35, 8, mat(0xe0d8c8), 0, 0, 0));
  railing(g, 33, 33, 0.35, 0, 0, 0.8, GRANITE, 3.0);
  g.add(cyl(15.6, 17.0, 1.2, 8, mat(STONE), 0, 0.35, 0));
  g.add(cyl(12.4, 13.6, 1.0, 8, mat(0xdcd4c2), 0, 1.55, 0));
  stairs(g, 7, 5, STONE, 0, 0.35, 2.55, 12.8, 1, 0.85);

  const octRailing = (r: number, y: number, h: number, color: number): void => {
    const step = (Math.PI * 2) / 8;
    for (let k = 0; k < 8; k++) {
      const a0 = k * step;
      const a1 = (k + 1) * step;
      const x0 = Math.cos(a0) * r;
      const z0 = Math.sin(a0) * r;
      const x1 = Math.cos(a1) * r;
      const z1 = Math.sin(a1) * r;
      for (const ry of [y + h * 0.5, y + h]) {
        g.add(beam(new THREE.Vector3(x0, ry, z0), new THREE.Vector3(x1, ry, z1), 0.08, 4, mat(color)));
      }
      g.add(box(0.24, h + 0.2, 0.24, mat(color), x0, y, z0));
      g.add(box(0.12, h, 0.12, mat(color), (x0 + x1) / 2, y, (z0 + z1) / 2));
    }
  };

  // ground storey: open octagonal veranda (回廊) around a white core
  const baseY = 2.55;
  const groundH = 5.8;
  g.add(cyl(6.4, 6.6, groundH, 8, mat(WALL), 0, baseY, 0));
  g.add(cyl(6.9, 6.9, 0.5, 8, mat(RED_POST), 0, baseY, 0));
  g.add(cyl(6.9, 6.9, 0.5, 8, mat(RED_POST), 0, baseY + groundH - 0.5, 0));
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const wx = Math.sin(a) * 6.36;
    const wz = Math.cos(a) * 6.36;
    if (k === 0) {
      g.add(box(1.8, 3.4, 0.32, mat(0x5e2a1f), wx, baseY + 0.2, wz));
      g.add(box(2.2, 0.3, 0.38, mat(GOLD), wx, baseY + 3.55, wz));
      g.add(box(2.6, 1.2, 0.26, mat(0x27364a), wx, baseY + 4.1, wz));
    } else {
      const wb = box(1.25, 2.1, 0.32, mat(DARK_GLASS), wx, baseY + 1.6, wz);
      wb.rotation.y = a;
      g.add(wb);
      const wf = box(1.55, 0.18, 0.36, mat(RED_DARK), wx, baseY + 1.45, wz);
      wf.rotation.y = a;
      g.add(wf);
    }
  }
  const colR = 9.1;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + Math.PI / 16;
    g.add(cyl(0.3, 0.36, groundH, 8, mat(RED_POST), Math.cos(a) * colR, baseY, Math.sin(a) * colR));
  }
  g.add(cyl(9.4, 9.4, 0.55, 8, mat(RED_DARK), 0, baseY + groundH - 0.85, 0));
  const groundEave = radialRoof(8, 12.2, 7.0, 1.25, TILE, { lift: 1.7, curve: 1.15 });
  groundEave.position.y = baseY + groundH - 0.3;
  g.add(groundEave);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    g.add(sphere(0.22, mat(GOLD), Math.cos(a) * 11.8, baseY + groundH - 0.55, Math.sin(a) * 11.8, 5, 4));
  }
  let y = baseY + groundH - 0.3 + 1.25;

  // six upper storeys: white walls, red posts, red balcony railings, thin upturned eaves
  const storeys: [number, number][] = [
    [6.0, 5.3], [5.4, 4.8], [4.9, 4.3], [4.4, 3.9], [3.9, 3.5], [3.45, 3.1],
  ];
  storeys.forEach(([r, h], i) => {
    g.add(cyl(r * 0.94, r * 0.98, h, 8, mat(WALL), 0, y, 0));
    g.add(cyl(r * 0.99, r, 0.42, 8, mat(RED_POST), 0, y, 0));
    g.add(cyl(r * 0.93, r * 0.95, 0.36, 8, mat(RED_POST), 0, y + h - 0.36, 0));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.add(box(0.34, h, 0.34, mat(RED_POST), Math.cos(a) * r * 0.94, y, Math.sin(a) * r * 0.94));
    }
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      const wx = Math.sin(a) * (r * 0.97 + 0.1);
      const wz = Math.cos(a) * (r * 0.97 + 0.1);
      if (i === 0 && k === 0) {
        g.add(box(1.5, 2.3, 0.3, mat(0x5e2a1f), wx, y + 0.5, wz));
        g.add(box(1.9, 0.3, 0.36, mat(GOLD), wx, y + 2.75, wz));
      } else {
        const wb = box(0.95, 1.35, 0.28, mat(DARK_GLASS), wx, y + h * 0.38, wz);
        wb.rotation.y = a;
        g.add(wb);
        const fr = box(1.25, 0.16, 0.32, mat(RED_DARK), wx, y + h * 0.38 - 0.12, wz);
        fr.rotation.y = a;
        g.add(fr);
      }
    }
    // balcony slab + red octagonal railing
    g.add(cyl(r * 0.99 + 1.15, r * 1.02 + 1.15, 0.28, 8, mat(0xe6dcc4), 0, y + h - 0.6, 0));
    octRailing(r + 1.02, y + h - 0.35, 0.82, RED_POST);
    // bracket band + thin upturned eave
    g.add(cyl(r + 0.6, r + 0.35, 0.5, 8, mat(RED_DARK), 0, y + h - 0.5, 0));
    const roof = radialRoof(8, r + 3.4, r * 0.86, 0.95, TILE, { lift: 1.4, curve: 1.12 });
    roof.position.y = y + h + 0.15;
    g.add(roof);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.add(sphere(0.2, mat(GOLD), Math.cos(a) * (r + 3.25), y + h + 0.0, Math.sin(a) * (r + 3.25), 5, 4));
    }
    y += h + 0.15 + 0.95;
  });

  // top roof + gilded finial (相轮 + 葫芦刹)
  const crown = radialRoof(8, 5.0, 0.35, 2.1, TILE, { lift: 1.3, curve: 1.15 });
  crown.position.y = y;
  g.add(crown);
  g.add(cyl(0.7, 0.95, 0.55, 8, mat(GOLD), 0, y + 2.3, 0));
  g.add(cyl(0.16, 0.34, 3.9, 8, mat(GOLD), 0, y + 2.7, 0));
  for (const [ry, rr] of [[3.2, 0.52], [3.8, 0.44], [4.4, 0.36]] as [number, number][]) {
    g.add(cyl(rr, rr, 0.16, 8, mat(GOLD), 0, y + ry, 0));
  }
  g.add(sphere(0.72, mat(GOLD), 0, y + 5.5, 0, 10, 8));
  g.add(sphere(0.46, mat(GOLD), 0, y + 6.35, 0, 8, 6));
  g.add(cyl(0.02, 0.16, 2.8, 6, mat(GOLD), 0, y + 6.9, 0));

  // forecourt: gatehouse, incense burner, stone lanterns
  const gateZ = 21;
  g.add(box(13, 4.6, 2.0, mat(0xb23a2c), 0, 0.35, gateZ));
  const gateRoof = hipRoof(15.5, 4.6, 2.3, TILE, {
    ridgeColor: GOLD, cornerLift: 1.0, fasciaColor: TILE_DARK, ornaments: true,
  });
  gateRoof.position.set(0, 4.95, gateZ);
  g.add(gateRoof);
  for (const dx of [-3.2, 0, 3.2]) g.add(box(1.7, 3.0, 0.3, mat(0x4a2a20), dx, 0.4, gateZ + 1.02));
  g.add(box(4.4, 1.3, 0.25, mat(0x27364a), 0, 3.2, gateZ + 1.05));
  g.add(box(4.8, 0.22, 0.3, mat(GOLD), 0, 4.45, gateZ + 1.05));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.3, mat(GOLD), i * 1.0, 3.55, gateZ + 1.08));
  g.add(box(6, 0.25, 3, mat(GRANITE), 0, 0.35, gateZ + 2.6));
  // bronze incense burner
  g.add(box(4.2, 0.5, 4.2, mat(GRANITE_DARK), 0, 0.35, 13));
  for (const [lx, lz] of [[-1.2, -1.0], [1.2, -1.0], [0, 1.4]] as [number, number][]) {
    g.add(cyl(0.22, 0.28, 1.3, 6, mat(BRONZE), lx, 0.85, 13 + lz));
  }
  g.add(cyl(1.35, 1.05, 2.0, 10, mat(BRONZE), 0, 2.0, 13));
  g.add(cyl(1.45, 1.45, 0.22, 10, mat(0x6f5530), 0, 3.9, 13));
  for (const sx of [-1.35, 1.35]) g.add(cyl(0.1, 0.1, 0.9, 5, mat(BRONZE), sx, 4.0, 13));
  // stone lanterns
  for (const sx of [-8, 8]) {
    g.add(box(1.0, 0.6, 1.0, mat(GRANITE_DARK), sx, 0.35, 17));
    g.add(cyl(0.28, 0.36, 1.5, 6, mat(GRANITE), sx, 0.95, 17));
    g.add(box(1.1, 0.8, 1.1, mat(GRANITE), sx, 2.45, 17));
    const lr = hipRoof(1.8, 1.8, 0.7, TILE_DARK, { ridge: false, cornerLift: 0.2 });
    lr.position.set(sx, 3.25, 17);
    g.add(lr);
  }
  tree(g, -17, 10, 0.9, 0.35);
  tree(g, 17, 10, 0.9, 0.35);
  return g;
}

function greenland303(): THREE.Group {
  const g = new THREE.Group();
  const crownGlow = mat(0xffe2a0, { emissive: 0xd9a94e, emissiveIntensity: 0.85 });
  const shaftGlow = mat(0xfff0c8, { emissive: 0xb98a3a, emissiveIntensity: 0.5 });
  g.add(box(88, 0.4, 58, mat(0xdcd4c3), 0, 0, 0));
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      g.add(box(4, 0.3, 14, mat(0x6f8f5d), sx * (24 + i * 9), 0.4, -16));
    }
  }
  // shared podium mall (4-storey glass base with stone piers)
  g.add(box(64, 18, 44, curtainWall(15, 4, 1), 0, 0.4, -2));
  for (let i = -4; i <= 4; i++) {
    g.add(box(1.8, 18.2, 1.6, mat(0xd6cebb), i * 7.2, 0.4, 19.6));
  }
  g.add(box(66, 1.1, 46, mat(0xbdb4a2), 0, 18.4, -2));
  g.add(box(60, 0.8, 40, mat(0x8e9aa2), 0, 19.5, -2));
  // entrance canopy and jade sign
  g.add(box(26, 1.0, 7, mat(GOLD), 0, 8.2, 22.6));
  g.add(box(20, 4.4, 0.4, mat(0x2f4f63), 0, 2.6, 20.05));
  g.add(box(11, 2.2, 0.4, mat(0x27364a), 0, 12.4, 20.3));
  for (let i = -2; i <= 2; i++) g.add(box(0.9, 1.1, 0.45, mat(GOLD), i * 1.9, 12.9, 20.34));
  g.add(box(18, 1.5, 0.3, mat(0x27364a), 0, 6.1, 19.75));
  for (let i = -3; i <= 3; i++) g.add(box(1.2, 0.85, 0.36, mat(0xffe2a0, { emissive: 0xd9a94e }), i * 2.1, 6.42, 19.72));
  stairs(g, 24, 4, 0xd9d0be, 0, 0.4, 2.0, 24.5, 1, 0.8);

  // two 303 m towers (real Greenland Central Plaza: 303 m, 59 floors)
  for (const sx of [-1, 1]) {
    const tx = sx * 15.2;
    const glass = curtainWall(8, 60, 0);
    const tz = -2;
    // shaft (19 m square floor plate, 12 m apart so the twin silhouette reads)
    g.add(box(19, 239.6, 19, glass, tx, 18.4, tz));
    // corner + face fins
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(1.2, 239.6, 1.2, mat(0xb9c4cc), tx + fx * 9.0, 18.4, tz + fz * 9.0));
    }
    for (const fx of [-1, 1]) for (const off of [-4.4, 0, 4.4]) {
      g.add(box(0.5, 239.6, 0.65, mat(0xb9c4cc), tx + fx * 9.3, 18.4, tz + off));
      g.add(box(0.65, 239.6, 0.5, mat(0xb9c4cc), tx + off, 18.4, tz + fx * 9.3));
    }
    // sky lobby / mechanical bands
    for (const by of [78, 140, 198, 246]) {
      g.add(box(20.2, 2.6, 20.2, mat(0xc6d0d6), tx, by, tz));
    }
    // stepped crown with warm LED edge light strips
    const crowns: [number, number, number][] = [[16.8, 9, 258], [14.0, 8, 267.8], [10.8, 7.2, 276.6]];
    for (const [cw, ch, cy] of crowns) {
      g.add(box(cw, ch, cw, curtainWall(Math.round(cw / 2.4), Math.max(2, Math.round(ch / 3)), 1), tx, cy, tz));
      for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
        g.add(box(0.5, ch, 0.5, crownGlow, tx + fx * (cw / 2 - 0.1), cy, tz + fz * (cw / 2 - 0.1)));
      }
      for (const fz of [-1, 1]) {
        g.add(box(cw, 0.28, 0.24, crownGlow, tx, cy + ch - 0.28, tz + fz * (cw / 2 - 0.1)));
        g.add(box(0.24, 0.28, cw, crownGlow, tx + fz * (cw / 2 - 0.1), cy + ch - 0.28, tz));
      }
      g.add(box(cw + 0.8, 0.8, cw + 0.8, mat(0xc6d0d6), tx, cy - 0.4, tz));
    }
    g.add(box(11.6, 0.9, 11.6, mat(0xc6d0d6), tx, 283.8, tz));
    // vertical warm strips on the upper shaft corners
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(0.34, 26, 0.34, shaftGlow, tx + fx * 9.3, 232, tz + fz * 9.3));
    }
    // mast and lit beacon to 303 m
    g.add(box(3.0, 5.0, 3.0, mat(0xb9c4cc), tx, 284.7, tz));
    g.add(cyl(0.22, 0.95, 13.3, 6, mat(0xd2dae0), tx, 289.7, tz));
    g.add(sphere(0.65, mat(RED, { emissive: 0x8c1f14 }), tx, 303.0, tz, 8, 6));
  }
  // plaza lamp posts and trees along the frontage
  for (const lx of [-36, -28, 28, 36]) {
    g.add(cyl(0.16, 0.24, 4.8, 8, mat(INK), lx, 0.4, 19));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.5, 19, 8, 6));
  }
  for (const tx of [-34, -26, 26, 34]) tree(g, tx, 25, 0.85, 0.4);
  return g;
}

function jxMuseum(): THREE.Group {
  const g = new THREE.Group();
  // 江西省博物馆新馆“赣地宝盒”：约 62×38 m 方盒体量、主体高约 25 m，
  // 米白竖向格栅立面、嵌在上部的深色玻璃盒子、深色退台基座与广场青铜鼎。
  const CREAM = 0xe9e4d8;
  const FIN = 0xf2eee2;
  const DARK = 0x3c4248;

  // plaza and raised dark podium
  g.add(box(88, 0.35, 64, mat(0xd6d0c4), 0, 0, 0));
  g.add(box(76, 0.3, 54, mat(0xcfc8ba), 0, 0.35, -2));
  g.add(box(70, 4.8, 46, mat(DARK), 0, 0.65, -4));
  // podium glazing band and bronze entrance portal
  g.add(box(64, 3.2, 0.4, curtainWall(14, 2, 1), 0, 1.4, 19.1));
  g.add(box(13, 4.4, 1.0, mat(0x6b5a3c), 0, 0.65, 19.6));
  g.add(box(10.5, 3.8, 0.4, mat(0x1f252a), 0, 0.9, 20.15));
  g.add(box(13.4, 0.4, 1.4, mat(GOLD), 0, 5.0, 19.7));
  // wide front stairs and side flights
  stairs(g, 30, 8, 0xcfc8ba, 0, 0.4, 5.45, 19.0, 1, 0.75);
  stairs(g, 12, 8, 0xcfc8ba, -25, 0.4, 5.45, 19.0, 1, 0.75);
  stairs(g, 12, 8, 0xcfc8ba, 25, 0.4, 5.45, 19.0, 1, 0.75);

  // main "treasure box" volume
  const baseY = 5.45;
  const mw = 62;
  const mh = 25;
  const md = 38;
  const mz = -5;
  g.add(box(mw, mh, md, mat(CREAM), 0, baseY, mz));
  const frontZ = mz + md / 2;
  // ground-level glass band visible between fins
  g.add(box(mw - 6, 2.6, 0.35, curtainWall(14, 1, 1), 0, baseY + 0.6, frontZ + 0.16));
  // vertical fins on all four facades
  for (let i = 0; i <= 48; i++) {
    const fx = -mw / 2 + 0.7 + (i * (mw - 1.4)) / 48;
    g.add(box(0.34, mh - 1.2, 0.62, mat(FIN), fx, baseY + 0.6, frontZ + 0.31));
    g.add(box(0.34, mh - 1.2, 0.62, mat(FIN), fx, baseY + 0.6, mz - md / 2 - 0.31));
  }
  for (let i = 0; i <= 14; i++) {
    const fz = mz - md / 2 + 1.0 + (i * (md - 2.0)) / 14;
    g.add(box(0.62, mh - 1.2, 0.34, mat(FIN), -mw / 2 - 0.31, baseY + 0.6, fz));
    g.add(box(0.62, mh - 1.2, 0.34, mat(FIN), mw / 2 + 0.31, baseY + 0.6, fz));
  }
  // two dark glazed boxes set into the upper facade
  g.add(box(15.2, 8.8, 0.7, mat(0xd8d2c4), -19, baseY + 14.6, frontZ + 0.28));
  g.add(box(13.5, 7.2, 1.2, curtainWall(5, 2, 1), -19, baseY + 15.4, frontZ + 0.55));
  g.add(box(21, 10.1, 0.75, mat(0xd8d2c4), 9, baseY + 13.3, frontZ + 0.3));
  g.add(box(19, 8.4, 1.3, curtainWall(7, 2, 0), 9, baseY + 14.2, frontZ + 0.6));
  // mullions over the glass boxes
  for (const [gx, gw] of [[-19, 13.5], [9, 19]] as [number, number][]) {
    g.add(box(gw + 0.3, 0.22, 1.5, mat(0x2d3338), gx, baseY + 19.0, frontZ + 0.66));
    for (let k = -2; k <= 2; k++) {
      g.add(box(0.16, 8.2, 1.42, mat(0x2d3338), gx + k * (gw / 6), baseY + 14.6, frontZ + 0.62));
    }
  }
  // roof: parapet, glazed atrium skylight, mechanical boxes
  g.add(box(mw + 0.4, 1.0, md + 0.4, mat(0xe0dacb), 0, baseY + mh - 0.2, mz));
  g.add(box(22, 0.8, 12, curtainWall(5, 2, 0), 0, baseY + mh + 0.8, mz - 2));
  g.add(box(10, 2.2, 6, mat(0xb9b4a6), -18, baseY + mh + 0.6, mz - 8));
  g.add(box(8, 1.8, 5, mat(0xb0ab9d), 17, baseY + mh + 0.6, mz - 8));
  // museum sign above entrance
  g.add(box(17, 2.4, 0.5, mat(0x27364a), 0, baseY - 0.2, frontZ + 1.1));
  for (let i = -2; i <= 2; i++) g.add(box(2.0, 1.4, 0.55, mat(GOLD), i * 3.1, baseY + 0.3, frontZ + 1.15));
  // side entrance canopy
  g.add(box(10, 0.35, 5, mat(0x5b5f63), 27, baseY - 0.3, 16.5));
  for (const px of [23.5, 30.5]) g.add(cyl(0.22, 0.26, 4.9, 8, mat(0x5b5f63), px, 0.65, 18.6));

  // bronze ding sculpture on the front plaza (museum emblem)
  const dingZ = 28.5;
  g.add(box(6.5, 0.7, 6.5, mat(GRANITE_DARK), 0, 0.35, dingZ));
  for (const a of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
    g.add(cyl(0.34, 0.42, 1.9, 8, mat(BRONZE), Math.cos(a) * 1.5, 1.05, dingZ + Math.sin(a) * 1.5));
  }
  g.add(cyl(2.4, 1.8, 3.0, 12, mat(0x7d6036), 0, 2.55, dingZ));
  g.add(cyl(2.55, 2.55, 0.35, 12, mat(BRONZE), 0, 5.55, dingZ));
  g.add(cyl(0.95, 1.6, 1.0, 10, mat(0x6f5530), 0, 5.9, dingZ));
  for (const sx of [-2.0, 2.0]) g.add(box(0.4, 1.7, 0.9, mat(BRONZE), sx, 5.85, dingZ));
  // flagpoles, trees, lamps
  for (const fx of [-32, -27, 27, 32]) {
    g.add(cyl(0.1, 0.16, 12, 6, mat(0xbfc6cc), fx, 0.35, 22));
    g.add(box(4.0, 2.4, 0.08, mat(RED), fx + 2.05, 9.8, 22));
  }
  for (const [tx, tz] of [[-38, 18], [38, 18], [-38, 4], [38, 4], [-24, 30], [24, 30]] as [number, number][]) {
    tree(g, tx, tz, 0.9, 0.35);
  }
  for (const sx of [-34, 34]) {
    g.add(cyl(0.16, 0.24, 5.2, 8, mat(INK), sx, 0.35, 26));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), sx, 5.9, 26, 8, 6));
  }
  return g;
}

function jxArtMuseum(): THREE.Group {
  const g = new THREE.Group();
  // 江西省美术馆（原江西省展览馆）：暖黄石材立面、七柱巨型门廊、
  // 两侧方形塔楼与红褐色灯亭、屋顶中央红绸、金色圆盘与红五星。
  const STONE_W = 0xdcc98f;
  const STONE_L = 0xe6d7a6;
  const STONE_D = 0xbfa46c;
  const BROWN = 0x8b3a2c;
  const BROWN_D = 0x6a2a20;
  const SIGN_RED = 0xc33127;

  // plaza and podium
  g.add(box(84, 0.35, 56, mat(0xd9d1c0), 0, 0, 0));
  g.add(box(72, 1.4, 34, mat(0xc9c0ad), 0, 0.35, -4));
  stairs(g, 26, 5, GRANITE, 0, 0.35, 1.75, 13.5, 1, 0.9);
  const baseY = 1.75;

  // main building body: warm yellow stone with brown-red plinth
  g.add(box(58, 13.5, 24, mat(STONE_W), 0, baseY, -6));
  g.add(box(58.3, 2.2, 24.3, mat(BROWN), 0, baseY, -6));
  g.add(box(59.2, 0.7, 25.2, mat(STONE_L), 0, baseY + 12.8, -6));
  g.add(box(56, 0.4, 22, mat(0x8f8a7c), 0, baseY + 13.4, -6));
  const frontZ = 6;

  // central portico: seven tall square piers with recessed glazing
  g.add(box(34, 12.0, 0.45, curtainWall(9, 3, 1), 0, baseY + 1.2, frontZ - 2.3));
  for (let i = 0; i < 7; i++) {
    const px = -15 + i * 5;
    g.add(box(1.15, 11.4, 1.8, mat(STONE_L), px, baseY + 0.6, frontZ + 0.7));
    g.add(box(1.5, 0.6, 2.2, mat(STONE_D), px, baseY + 0.1, frontZ + 0.7));
    g.add(box(1.5, 0.55, 2.2, mat(STONE_D), px, baseY + 11.4, frontZ + 0.7));
  }
  // entablature + frieze over the portico
  g.add(box(38, 2.2, 3.4, mat(STONE_W), 0, baseY + 11.9, frontZ + 0.2));
  g.add(box(36, 0.5, 0.3, mat(STONE_D), 0, baseY + 12.3, frontZ + 1.75));
  g.add(box(34, 0.5, 0.34, mat(BROWN), 0, baseY + 12.9, frontZ + 1.7));
  // entrance landing
  g.add(box(18, 0.9, 2.2, mat(GRANITE), 0, baseY, frontZ + 2.2));
  stairs(g, 18, 3, GRANITE, 0, baseY, baseY + 0.9, frontZ + 3.2, 1, 0.9);

  // side wings with vertical glazing bays
  for (const sx of [-1, 1]) {
    const wx = sx * 37;
    g.add(box(18, 11.5, 22, mat(STONE_W), wx, baseY, -6));
    g.add(box(18.3, 2.1, 22.3, mat(BROWN), wx, baseY, -6));
    g.add(box(19, 0.6, 23, mat(STONE_L), wx, baseY + 10.9, -6));
    for (let k = 0; k < 3; k++) {
      const gx = wx + (k - 1) * 5.2;
      g.add(box(3.4, 8.2, 0.4, curtainWall(4, 3, 0), gx, baseY + 1.6, -6 + 11.1));
      if (k < 2) g.add(box(0.9, 10.8, 1.0, mat(STONE_L), gx + 2.6, baseY, -6 + 11.3));
    }
  }

  // flanking square pylons with red-brown lantern pavilions
  for (const sx of [-1, 1]) {
    const px = sx * 25.5;
    const pz = frontZ - 1.2;
    g.add(box(5.2, 20.5, 5.2, mat(STONE_W), px, baseY, pz));
    g.add(box(5.6, 2.2, 5.6, mat(BROWN), px, baseY, pz));
    g.add(box(5.8, 0.6, 5.8, mat(STONE_L), px, baseY + 19.6, pz));
    for (const cx of [-2.0, 2.0]) for (const cz of [-2.0, 2.0]) {
      g.add(box(0.5, 2.8, 0.5, mat(BROWN_D), px + cx, baseY + 20.2, pz + cz));
    }
    g.add(box(3.6, 1.6, 3.6, mat(0x2f383c), px, baseY + 21.0, pz));
    g.add(box(5.8, 0.5, 5.8, mat(BROWN_D), px, baseY + 23.0, pz));
    const cap = hipRoof(6.6, 6.6, 1.5, BROWN, { ridge: false, cornerLift: 0.5, fasciaColor: BROWN_D });
    cap.position.set(px, baseY + 24.2, pz);
    g.add(cap);
    g.add(cyl(0.12, 0.28, 1.8, 6, mat(GOLD), px, baseY + 25.3, pz));
  }

  // roof icon: red banner relief, gold cloud band, gold disc and red star
  const iconY = baseY + 15.6;
  // stone attic under the icon
  g.add(box(36, 1.8, 9, mat(STONE_W), 0, baseY + 13.8, frontZ - 4.5));
  const redParts: [number, number, number][] = [[7.0, 4.6, 8.2], [5.2, 5.4, 12.8], [3.4, 4.0, 16.5]];
  for (const sx of [-1, 1]) {
    for (const [bw, bh, cxAbs] of redParts) {
      g.add(box(bw, bh, 1.2, mat(SIGN_RED), sx * cxAbs, iconY, frontZ - 3.2));
      g.add(box(bw, 0.34, 1.3, mat(BROWN), sx * cxAbs, iconY + bh - 0.2, frontZ - 3.15));
      for (let k = -1; k <= 1; k++) {
        const tipX = sx * cxAbs + k * bw * 0.28;
        g.add(box(0.3, 0.85, 0.32, mat(0xf3efe2), tipX, iconY + bh + 0.1, frontZ - 2.5));
        g.add(cyl(0.02, 0.2, 0.62, 4, mat(0xf3efe2), tipX, iconY + bh + 0.95, frontZ - 2.5));
      }
    }
  }
  for (let i = -6; i <= 6; i++) {
    g.add(sphere(0.78, mat(GOLD), i * 2.0, iconY + 0.75, frontZ - 2.4, 8, 6));
  }
  const disc = cyl(5.6, 5.6, 0.9, 28, mat(GOLD), 0, 0, 0);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(0, iconY + 4.3, frontZ - 1.5);
  g.add(disc);
  const star = new THREE.Mesh(starGeometry(4.3, 1.76, 0.5), mat(SIGN_RED));
  star.position.set(0, iconY + 4.3, frontZ - 0.95);
  g.add(star);
  // plaque and entrance banners
  g.add(box(14, 1.6, 0.3, mat(BROWN_D), 0, baseY + 10.2, frontZ + 1.9));
  for (let i = -2; i <= 2; i++) g.add(box(1.5, 0.85, 0.36, mat(GOLD), i * 2.4, baseY + 10.6, frontZ + 1.95));
  for (const sx of [-1, 1]) g.add(box(2.4, 4.2, 0.18, mat(RED), sx * 9, baseY + 1.0, frontZ + 0.1));
  // forecourt flagpoles and planters
  for (const fx of [-22, 22]) {
    g.add(cyl(0.12, 0.18, 13, 6, mat(0xbfc6cc), fx, 0.35, 18));
    g.add(box(4.2, 2.6, 0.08, mat(RED), fx + 2.15, 10.2, 18));
  }
  for (const sx of [-16, 16]) {
    g.add(box(4.2, 0.55, 1.8, mat(0xb9b09c), sx, 0.35, 16));
    g.add(box(3.8, 0.5, 1.4, mat(0x557a4d), sx, 0.9, 16));
  }
  tree(g, -31, 11, 0.9, 0.35);
  tree(g, 31, 11, 0.9, 0.35);
  return g;
}

function youminTemple(): THREE.Group {
  const g = new THREE.Group();
  // 佑民寺：黄墙、重檐歇山式山门与斗拱、钟鼓楼、重檐大雄宝殿、铜佛殿与东西回廊。
  const wallCol = YELLOW_WALL;
  const capCol = ROOF_TILE_DARK;
  const hallRed = 0xb23a2c;
  const colRed = 0x8c1f14;
  const ochre = ROOF_OCHRE;

  // brackets (斗拱) band helper: red beam with gold/teal bracket blocks
  const brackets = (w: number, d: number, y: number, n: number, cz = 0, cx = 0): void => {
    g.add(box(w, 0.55, d, mat(0x8f2f1f), cx, y, cz));
    for (const zf of [1, -1]) {
      for (let i = 0; i <= n; i++) {
        const bx = cx + (i - n / 2) * (w / (n + 0.6));
        g.add(box(0.55, 0.4, 0.42, mat(0xd6b46a), bx, y + 0.08, cz + zf * (d / 2 + 0.2)));
        g.add(box(0.28, 0.2, 0.48, mat(0x2f6f7d), bx, y + 0.46, cz + zf * (d / 2 + 0.24)));
      }
    }
    const m = Math.max(3, Math.round((n * d) / w));
    for (const sx of [-1, 1]) {
      for (let i = 0; i <= m; i++) {
        const bz = cz - d / 2 + (i * d) / m;
        g.add(box(0.42, 0.4, 0.55, mat(0xd6b46a), cx + sx * (w / 2 + 0.2), y + 0.08, bz));
        g.add(box(0.48, 0.2, 0.28, mat(0x2f6f7d), cx + sx * (w / 2 + 0.24), y + 0.46, bz));
      }
    }
  };

  g.add(box(52, 0.3, 68, mat(0xd6cebd), 0, 0, 0));
  // yellow perimeter walls with dark tile caps and red mural panels on the street front
  const wallRun = (w: number, d: number, x: number, z: number): void => {
    g.add(box(w, 3.2, d, mat(wallCol), x, 0.3, z));
    g.add(box(w + 0.5, 0.4, d + 0.5, mat(capCol), x, 3.5, z));
  };
  wallRun(52, 0.6, 0, -30);
  wallRun(0.6, 60, -25.7, 0);
  wallRun(0.6, 60, 25.7, 0);
  wallRun(19, 0.6, -16.5, 30);
  wallRun(19, 0.6, 16.5, 30);
  for (const sx of [-1, 1]) {
    g.add(box(10.5, 1.7, 0.16, mat(0xb23a2c), sx * 16.5, 1.45, 30.4));
    for (let k = -2; k <= 2; k++) g.add(box(1.1, 0.9, 0.2, mat(GOLD), sx * 16.5 + k * 1.9, 1.85, 30.42));
  }

  // ---- 山门 gate pavilion: double eave, red columns, open passage, stone lions ----
  const gz = 29.8;
  g.add(box(14, 0.6, 2.4, mat(GRANITE), 0, 0.3, 31.4));
  for (const sx of [-1, 1]) {
    g.add(box(5.4, 5.2, 2.0, mat(wallCol), sx * 5.4, 0.3, gz));
    g.add(box(5.45, 1.2, 2.05, mat(0x9c3326), sx * 5.4, 0.3, gz));
  }
  for (const cx of [-5.4, -2.1, 2.1, 5.4]) {
    g.add(cyl(0.34, 0.38, 5.7, 8, mat(colRed), cx, 0.3, gz + 1.3));
    g.add(cyl(0.34, 0.38, 5.7, 8, mat(colRed), cx, 0.3, gz - 1.1));
  }
  // red double doors with gold studs
  g.add(box(4.3, 4.7, 0.24, mat(0x6a1f16), 0, 0.35, gz));
  g.add(box(0.08, 4.3, 0.3, mat(0x3a1510), 0, 0.55, gz + 0.02));
  for (const sx of [-1, 1]) {
    for (const ry of [1.4, 2.5, 3.6]) {
      for (const rx of [0.7, 1.4]) g.add(sphere(0.12, mat(GOLD), sx * rx, ry + 1.8, gz + 0.18, 6, 4));
    }
  }
  g.add(box(14.6, 0.7, 2.8, mat(0xa8372a), 0, 5.85, gz));
  brackets(13.4, 2.6, 6.55, 10, gz);
  const gateEave = hipRoof(17.5, 8.2, 1.8, ochre, {
    ridge: false, cornerLift: 1.7, fasciaColor: 0x8a6a2a, curve: 1.15,
  });
  gateEave.position.set(0, 7.2, gz);
  g.add(gateEave);
  // upper storey with lattice windows and 佑民寺 plaque
  g.add(box(10.6, 2.6, 3.8, mat(hallRed), 0, 8.0, gz));
  g.add(box(10.9, 0.35, 4.1, mat(0xe9e1cd), 0, 8.2, gz));
  for (const sx of [-1, 1]) {
    g.add(box(1.9, 1.35, 0.22, mat(0x5a1f16), sx * 3.4, 8.65, gz + 1.95));
    g.add(box(1.7, 0.1, 0.26, mat(GOLD), sx * 3.4, 9.05, gz + 1.97));
    g.add(box(0.1, 1.35, 0.26, mat(GOLD), sx * 3.4, 8.65, gz + 1.97));
  }
  g.add(box(5.0, 1.45, 0.26, mat(GOLD), 0, 8.55, gz + 2.02));
  g.add(box(4.4, 0.98, 0.32, mat(0x27364a), 0, 8.78, gz + 2.05));
  for (let i = -1; i <= 1; i++) g.add(box(0.62, 0.68, 0.36, mat(GOLD), i * 1.15, 8.93, gz + 2.08));
  brackets(11.2, 4.3, 10.55, 8, gz);
  const gateTop = hipRoof(13.8, 6.4, 2.4, ochre, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: 0x8a6a2a, curve: 1.15,
  });
  gateTop.position.set(0, 11.25, gz);
  g.add(gateTop);
  for (const sx of [-3.6, 3.6]) lantern(g, sx, 5.2, gz + 1.9, 0.42);
  // stone lions flanking the steps
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.85, 1.6, mat(GRANITE_DARK), sx * 7.6, 0.3, 32.6));
    g.add(box(0.95, 1.45, 1.15, mat(GRANITE), sx * 7.6, 1.15, 32.6));
    g.add(sphere(0.52, mat(GRANITE), sx * 7.6, 2.88, 32.75, 8, 6));
    g.add(box(0.85, 0.45, 0.5, mat(GRANITE_DARK), sx * 7.6, 1.75, 33.05));
  }
  stairs(g, 9, 2, GRANITE, 0, 0.3, 0.9, 32.6, 1, 0.9);

  // incense burner in the first courtyard
  g.add(box(4.4, 0.5, 4.4, mat(GRANITE_DARK), 0, 0.3, 17));
  for (const [lx, lz] of [[-1.25, -1.0], [1.25, -1.0], [0, 1.45]] as [number, number][]) {
    g.add(cyl(0.24, 0.3, 1.4, 6, mat(BRONZE), lx, 0.8, 17 + lz));
  }
  g.add(cyl(1.45, 1.1, 2.2, 12, mat(BRONZE), 0, 2.1, 17));
  g.add(cyl(1.55, 1.55, 0.24, 12, mat(0x6f5530), 0, 4.2, 17));
  const burnerLid = radialRoof(4, 1.8, 0.15, 1.1, GOLD, { lift: 0.3, fascia: false });
  burnerLid.position.set(0, 4.4, 17);
  g.add(burnerLid);

  // bell and drum pavilions
  for (const sx of [-1, 1]) {
    const px = sx * 14;
    g.add(box(6.2, 0.8, 6.2, mat(GRANITE), px, 0.3, 12));
    for (const cx of [-2.3, 2.3]) for (const cz of [-2.3, 2.3]) {
      g.add(cyl(0.28, 0.32, 5.0, 8, mat(colRed), px + cx, 1.1, 12 + cz));
    }
    g.add(box(5.2, 3.4, 5.2, mat(wallCol), px, 1.1, 12));
    g.add(box(5.25, 0.9, 5.25, mat(0x9c3326), px, 1.1, 12));
    brackets(5.6, 5.6, 4.35, 5, 12, px);
    const pr = hipRoof(8.2, 8.2, 2.6, ochre, {
      ridge: false, cornerLift: 1.25, fasciaColor: 0x8a6a2a, curve: 1.15,
    });
    pr.position.set(px, 5.0, 12);
    g.add(pr);
    g.add(cyl(0.12, 0.28, 1.1, 6, mat(GOLD), px, 7.7, 12));
  }

  // ---- 大雄宝殿 (Mahavira hall): yellow walls, red columns, double eave, brackets ----
  g.add(box(34, 1.5, 22, mat(STONE), 0, 0.3, -5));
  stairs(g, 9, 4, 0xdcd4c2, 0, 0.3, 1.8, 6.2, 1, 0.8);
  g.add(box(26, 12.4, 13, mat(wallCol), 0, 1.8, -7));
  g.add(box(26.3, 1.9, 13.3, mat(0x9c3326), 0, 1.8, -7));
  // side lattice windows
  for (const sx of [-1, 1]) {
    for (const wz of [-10, -7, -4]) {
      g.add(box(0.24, 3.6, 2.4, mat(0x5a1f16), sx * 13.1, 5.6, wz));
      g.add(box(0.28, 0.14, 2.6, mat(GOLD), sx * 13.12, 9.2, wz));
      g.add(box(0.28, 3.6, 0.14, mat(GOLD), sx * 13.12, 5.6, wz));
    }
  }
  // veranda columns
  for (let i = -3; i <= 3; i++) {
    g.add(cyl(0.4, 0.44, 8.6, 8, mat(colRed), i * 4.0, 1.8, 0.6));
  }
  // timber lattice door panels + gold lattice
  for (let i = -4; i <= 4; i++) {
    g.add(box(2.2, 5.4, 0.24, mat(WOOD_DARK), i * 2.65, 2.2, 0.35));
    for (const ly of [3.3, 4.5, 5.7, 6.9]) g.add(box(2.0, 0.12, 0.3, mat(GOLD), i * 2.65, ly, 0.37));
    g.add(box(0.12, 5.2, 0.3, mat(GOLD), i * 2.65, 2.3, 0.37));
  }
  brackets(27.4, 14.4, 9.7, 12, -7);
  const lowerEave = hipRoof(34, 19.5, 2.6, ochre, {
    ridge: false, cornerLift: 1.3, fasciaColor: 0x8a6a2a, curve: 1.25,
  });
  lowerEave.position.set(0, 10.8, -4.5);
  g.add(lowerEave);
  // upper storey + upper hip roof
  g.add(box(17, 4.6, 9, mat(hallRed), 0, 11.6, -7));
  g.add(box(17.4, 0.5, 9.4, mat(WOOD), 0, 11.6, -7));
  brackets(18.2, 10.2, 15.35, 8, -7);
  const upperRoof = hipRoof(27.5, 16.5, 3.9, ochre, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: 0x8a6a2a, curve: 1.25,
  });
  upperRoof.position.set(0, 16.2, -7);
  g.add(upperRoof);
  g.add(box(7.6, 2.1, 0.3, mat(GOLD), 0, 12.1, -2.3));
  g.add(box(6.9, 1.5, 0.36, mat(0x27364a), 0, 12.38, -2.27));
  for (let i = -2; i <= 2; i++) g.add(box(0.5, 0.85, 0.4, mat(GOLD), i * 1.1, 12.65, -2.25));
  for (const sx of [-13, -6.5, 6.5, 13]) {
    lantern(g, sx, 9.2, 1.4, 0.42);
    lantern(g, sx * 0.95, 9.2, -0.4, 0.4);
  }

  // rear hall 铜佛殿
  g.add(box(26, 1.2, 15, mat(STONE), 0, 0.3, -22));
  g.add(box(19, 9.4, 9.5, mat(wallCol), 0, 1.5, -22));
  g.add(box(19.3, 1.5, 9.8, mat(0x9c3326), 0, 1.5, -22));
  for (let i = -2; i <= 2; i++) g.add(cyl(0.34, 0.38, 7.4, 8, mat(colRed), i * 3.8, 1.5, -15.7));
  for (let i = -2; i <= 2; i++) {
    g.add(box(2.1, 4.8, 0.24, mat(WOOD_DARK), i * 3.4, 1.8, -17.1));
    for (const ly of [2.8, 3.9, 5.0]) g.add(box(1.9, 0.12, 0.3, mat(GOLD), i * 3.4, ly, -17.08));
  }
  brackets(20.2, 10.6, 9.85, 10, -22);
  const rearRoof = hipRoof(26.5, 14.5, 4.2, ROOF_GREEN_DARK, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: ROOF_TILE_DARK, curve: 1.2,
  });
  rearRoof.position.set(0, 10.5, -20.5);
  g.add(rearRoof);
  g.add(box(6.4, 1.8, 0.3, mat(GOLD), 0, 9.6, -14.7));
  g.add(box(5.8, 1.25, 0.36, mat(0x27364a), 0, 9.85, -14.67));

  // side cloisters along both walls
  for (const sx of [-1, 1]) {
    const cx = sx * 20.5;
    g.add(box(5.2, 3.6, 34, mat(hallRed), cx, 0.3, -4));
    for (let i = -3; i <= 3; i++) g.add(cyl(0.22, 0.26, 3.4, 6, mat(colRed), cx - sx * 2.7, 0.3, -4 + i * 5.2));
    const croof = gableRoof(6.4, 35, 1.6, ROOF_TILE);
    croof.position.set(cx, 3.9, -4);
    g.add(croof);
  }
  // courtyard trees + stone lanterns
  tree(g, -9, 4, 1.05, 0.3);
  tree(g, 9, 4, 1.0, 0.3);
  tree(g, 9, 23, 0.85, 0.3);
  for (const sx of [-5.4, 5.4]) {
    g.add(box(0.95, 0.55, 0.95, mat(GRANITE_DARK), sx, 0.3, 10));
    g.add(cyl(0.26, 0.34, 1.4, 6, mat(GRANITE), sx, 0.85, 10));
    g.add(box(1.0, 0.75, 1.0, mat(GRANITE), sx, 2.25, 10));
    const lr = hipRoof(1.7, 1.7, 0.65, ROOF_TILE_DARK, { ridge: false, cornerLift: 0.2 });
    lr.position.set(sx, 3.0, 10);
    g.add(lr);
  }
  return g;
}

function zhongshanArcade(): THREE.Group {
  const g = new THREE.Group();
  // 中山路骑楼街：连续拱廊、骑楼柱、沿街店面与竖向霓虹招牌，3–4 层商住楼。
  g.add(box(106, 0.32, 24, mat(0xcfc7b6), 0, 0, 2));
  g.add(box(112, 0.06, 9, mat(0x6f6a62), 0, 0.03, 14.5));
  for (let i = 0; i < 10; i++) g.add(box(6, 0.02, 0.28, mat(0xd9d2c3), -50 + i * 11.2, 0.1, 14.5));

  const units = [
    { w: 21, floors: 3, wall: 0xe6dcc8, trim: 0xb7a68c, roof: 'flat', sign: RED },
    { w: 22, floors: 4, wall: 0xd9cbb3, trim: 0x8f7a60, roof: 'tile', sign: JADE },
    { w: 18, floors: 3, wall: 0xcdbfa6, trim: 0x9a8a70, roof: 'flat', sign: GOLD },
    { w: 24, floors: 4, wall: 0xe8e0cf, trim: 0xb9a98e, roof: 'tile', sign: JADE },
    { w: 19, floors: 3, wall: 0xc9b394, trim: 0x8a6f50, roof: 'flat', sign: RED },
  ];
  let cursor = -52;
  const faceZ = 4.2;
  const arcZ = 6.8;
  units.forEach((u, ui) => {
    const w = u.w;
    const cx = cursor + w / 2;
    cursor += w;
    const groundH = 4.6;
    const floorH = 3.25;
    const upperH = (u.floors - 1) * floorH + 0.8;
    const topY = groundH + upperH;
    // upper body
    g.add(box(w - 0.2, upperH, 10.2, mat(u.wall), cx, groundH, faceZ - 5.2));
    for (let f = 1; f < u.floors; f++) {
      g.add(box(w - 0.1, 0.24, 0.3, mat(u.trim), cx, groundH + (f - 1) * floorH + 0.2, faceZ + 0.02));
    }
    // recessed ground shopfront
    g.add(box(w - 1.0, groundH, 0.3, mat(0x3a3430), cx, 0.3, faceZ - 0.8));
    const bays = Math.max(3, Math.round(w / 4.2));
    const bw = (w - 2.0) / bays;
    for (let b = 0; b < bays; b++) {
      const bx = cx - w / 2 + 1.0 + bw * (b + 0.5);
      const shopColor = [RED, JADE, 0xd9a94e, 0x2f62a8][(b + Math.round(cx)) & 3];
      g.add(box(bw - 0.8, 3.0, 0.22, mat(DARK_GLASS), bx, 0.55, faceZ - 0.62));
      g.add(box(bw - 1.4, 1.7, 0.26, mat(0xc8a471), bx - 0.25, 0.75, faceZ - 0.6));
      g.add(box(bw - 2.2, 2.9, 0.26, mat(0x5d4630), bx + bw / 2 - 0.75, 0.55, faceZ - 0.58));
      // fabric awning over the shopfront
      const aw = box(bw - 0.9, 0.16, 1.25, mat((b + ui) % 2 ? 0xb83a2a : 0x2f6a58), bx, groundH - 1.35, faceZ + 0.15);
      aw.rotation.x = 0.22;
      g.add(aw);
      // sign board above shop
      g.add(box(bw - 0.7, 0.8, 0.24, mat(shopColor), bx, groundH - 0.95, faceZ - 0.55));
      for (let k = 0; k < 3; k++) g.add(box(0.3, 0.34, 0.28, mat(WHITE), bx - 0.7 + k * 0.6, groundH - 0.72, faceZ - 0.52));
    }
    // arcade: floor slab, ceiling, arched front wall, cornice beam
    g.add(box(w, 0.35, 3.6, mat(u.trim), cx, groundH - 0.15, arcZ - 1.6));
    const openings = arcadeOpenings(w - 0.4, bays, 0.75, 0.65, 2.75);
    const arc = archedWall(w - 0.2, groundH, 0.5, u.wall, openings);
    arc.position.set(cx, 0.3, arcZ);
    g.add(arc);
    g.add(box(w + 0.2, 0.55, 0.7, mat(u.trim), cx, groundH - 0.25, arcZ));
    g.add(box(w - 1.2, 0.12, 2.4, mat(0x7a7062), cx, groundH - 0.52, arcZ - 1.7));
    // upper floor windows, trim, balconies and AC units
    for (let f = 1; f < u.floors; f++) {
      const wy = groundH + 0.45 + (f - 1) * floorH;
      g.add(box(w - 0.3, 0.26, 0.4, mat(u.trim), cx, wy - 0.18, faceZ + 0.06));
      windowRow(g, bays, w, wy + 0.4, faceZ + 0.12, bw, 1.45, 1.85, 0xefe8da, DARK_GLASS);
      if (f === 1) {
        g.add(box(w - 0.5, 0.22, 0.9, mat(u.trim), cx, wy - 0.1, faceZ + 0.45));
        railing(g, w - 0.8, 0.7, wy + 0.12, cx, faceZ + 0.45, 0.72, WHITE, 2.8, 'front');
      }
      for (let b = 0; b < bays; b += 2) {
        const ax = cx - w / 2 + 1.0 + bw * (b + 0.5) + 1.2;
        g.add(box(0.8, 0.55, 0.35, mat(0xb9bdbe), ax, wy + 2.35, faceZ + 0.3));
      }
    }
    // pilasters at unit edges
    for (const px of [cx - w / 2 + 0.35, cx + w / 2 - 0.35]) {
      g.add(box(0.8, upperH, 0.6, mat(u.trim), px, groundH, faceZ + 0.15));
    }
    // parapet + decorative pediment with sign
    g.add(box(w, 0.8, 0.5, mat(u.trim), cx, topY, faceZ - 0.1));
    g.add(box(w * 0.38, 1.5, 0.55, mat(u.wall), cx, topY + 0.6, faceZ - 0.08));
    g.add(box(w * 0.3, 0.85, 0.24, mat(u.sign), cx, topY + 0.95, faceZ + 0.22));
    for (let k = -1; k <= 1; k++) g.add(box(0.55, 0.6, 0.28, mat(WHITE), cx + k * 1.15, topY + 1.05, faceZ + 0.25));
    // big rooftop vertical neon signboard on two units
    if (ui === 1 || ui === 3) {
      const sx = cx + (ui === 1 ? -w * 0.32 : w * 0.3);
      const sh = ui === 1 ? 7.0 : 8.5;
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx - 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx + 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(2.6, sh - 0.8, 0.32, mat(u.sign), sx, topY + 0.8, faceZ + 0.42));
      const rows = Math.floor((sh - 1.4) / 1.1);
      for (let k = 0; k < rows; k++) g.add(box(1.5, 0.72, 0.36, mat(WHITE), sx, topY + 1.15 + k * 1.08, faceZ + 0.45));
    }
    // roof: flat deck with AC units, or low tile gable
    if (u.roof === 'tile') {
      const gr = gableRoof(w - 1.2, 10.6, 2.4, ROOF_TILE);
      gr.position.set(cx, topY + 0.4, faceZ - 5.2);
      g.add(gr);
    } else {
      g.add(box(w - 1.4, 0.2, 9, mat(0x706c66), cx, topY + 0.45, faceZ - 5.2));
      g.add(box(1.8, 1.4, 1.3, mat(0xb9bdbe), cx - w * 0.22, topY + 0.6, faceZ - 5.0));
      g.add(box(2.0, 1.2, 1.4, mat(0xa9adae), cx + w * 0.18, topY + 0.6, faceZ - 6.2));
    }
    // vertical hanging shop signs on the arcade columns
    for (const off of [-0.32, 0.32]) {
      const vx = cx + off * w;
      g.add(box(0.9, 3.4, 0.22, mat(u.sign), vx, groundH + 0.7, arcZ + 0.62));
      for (let k = 0; k < 4; k++) g.add(box(0.5, 0.46, 0.26, mat(WHITE), vx, groundH + 1.25 + k * 0.68, arcZ + 0.64));
    }
    // lanterns under the arcade beam
    for (let b = 0; b < bays; b += 1) {
      const lx = cx - w / 2 + 1.0 + bw * (b + 0.5);
      lantern(g, lx, groundH - 0.95, arcZ + 0.35, 0.3);
    }
  });
  // street trees, lamps, benches, planters along the sidewalk
  for (const lx of [-42, -24, 24, 42]) {
    g.add(cyl(0.13, 0.2, 6.2, 8, mat(INK), lx, 0.32, 10.6));
    g.add(sphere(0.48, mat(GOLD, { emissive: 0x6b5216 }), lx, 6.75, 10.6, 8, 6));
  }
  for (const tx of [-36, -12, 12, 36]) tree(g, tx, 10.2, 0.62, 0.35);
  for (const bx of [-24, 0, 24]) {
    g.add(box(3.0, 0.16, 0.8, mat(WOOD), bx, 0.85, 10.0));
    g.add(box(0.16, 0.55, 0.7, mat(INK), bx - 1.25, 0.32, 10.0));
    g.add(box(0.16, 0.55, 0.7, mat(INK), bx + 1.25, 0.32, 10.0));
  }
  for (const px of [-50, -18, 6, 30, 48]) {
    g.add(box(2.6, 0.55, 1.4, mat(0xb9b09c), px, 0.32, 9.6));
    g.add(box(2.2, 0.5, 1.0, mat(0x557a4d), px, 0.87, 9.6));
    g.add(sphere(0.42, mat(RED), px, 1.55, 9.6, 6, 5));
    g.add(sphere(0.36, mat(GOLD), px + 0.75, 1.5, 9.6, 6, 5));
  }
  return g;
}

const BUILDERS: Record<string, () => THREE.Group> = {
  lm_tengwangge: tengwangge,
  lm_qiushui_square: qiushuiSquare,
  lm_bayi_square: bayiSquare,
  lm_bayi_memorial: bayiMemorial,
  lm_nc_star: ncStar,
  lm_wanshougong: wanshougong,
  lm_shengjinta: shengjinta,
  lm_greenland_303: greenland303,
  lm_jx_museum: jxMuseum,
  lm_jx_art_museum: jxArtMuseum,
  lm_youmin_temple: youminTemple,
  lm_zhongshan_arcade: zhongshanArcade,
};

export function buildLandmark(id: string): THREE.Group | null {
  const fn = BUILDERS[id];
  if (!fn) return null;
  const g = fn();
  g.name = id;
  mergeStatic(g);
  return g;
}

export function buildStall(): THREE.Group {
  const g = new THREE.Group();
  const body = box(4.2, 2.2, 2.6, mat(0xf3e9d2), 0, 0, 0);
  const counter = box(4.6, 0.9, 0.8, mat(0x8a5a32), 0, 0, 1.5);
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.6, 4), mat(RED));
  awning.position.y = 3.4;
  awning.rotation.y = Math.PI / 4;
  g.add(body, counter, awning);
  // steam puffs
  const steam = cyl(0.5, 0.7, 1.8, 6, mat(0xffffff, { transparent: true, opacity: 0.55 }), -1.2, 2.2, 0.4);
  g.add(steam);
  g.add(cyl(0.9, 0.9, 0.5, 10, mat(0xc9b79a), -1.2, 2.2, 0.4));
  return g;
}

export function buildNightMarket(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(4.4, 2.2, 2.6, mat(0xf0dfc0), 0, 0, 0));
  g.add(box(4.8, 0.9, 0.8, mat(0x7a4a28), 0, 0, 1.5));
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.7, 4), mat(0x4a2320));
  awning.position.y = 3.5;
  awning.rotation.y = Math.PI / 4;
  g.add(awning);
  // warm lantern string across the counter
  const lanternA = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const lanternB = new THREE.MeshBasicMaterial({ color: 0xffe08a });
  for (let i = -2; i <= 2; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), i % 2 === 0 ? lanternA : lanternB);
    lamp.position.set(i * 1.15, 3.0 - Math.abs(i) * 0.12, 2.0);
    g.add(lamp);
  }
  // neighbour stall with a gold awning
  g.add(box(2.6, 1.9, 2.0, mat(0xf3e9d2), 4.4, 0, 0.6));
  const awning2 = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 4), mat(GOLD));
  awning2.position.set(4.4, 3.1, 0.6);
  awning2.rotation.y = Math.PI / 4;
  g.add(awning2);
  g.add(box(1.8, 0.7, 0.12, mat(RED), 0, 2.7, 1.55));
  return g;
}

export function buildCruiseDock(): THREE.Group {
  const g = new THREE.Group();
  // wooden pier
  g.add(box(8, 0.5, 3.2, mat(0x9a6a3c), 0, 0.2, 0));
  for (const px of [-3.4, 0, 3.4]) {
    g.add(cyl(0.16, 0.16, 1.1, 6, mat(0x6f4a26), px, 0.7, 1.4));
  }
  // dock sign
  g.add(box(0.24, 2.6, 0.24, mat(0x2b2f36), -3.6, 0.7, -1.2));
  g.add(box(2.2, 0.8, 0.14, mat(GLASS), -3.6, 3.2, -1.2));
  // moored boat
  const boat = new THREE.Group();
  boat.add(box(5.2, 0.8, 1.9, mat(0xf6f1e6), 0, 0.25, 0));
  boat.add(box(5.4, 0.25, 2.05, mat(RED), 0, 0.05, 0));
  boat.add(box(2.4, 0.9, 1.5, mat(0xf3e9d2), -0.4, 1.05, 0));
  boat.add(box(2.8, 0.16, 1.8, mat(GOLD), -0.4, 1.95, 0));
  boat.add(cyl(0.08, 0.08, 1.2, 6, mat(INK), 1.4, 1.05, 0));
  boat.position.set(1.6, 0, 2.8);
  g.add(boat);
  return g;
}

export function buildStationSign(lineColor: string): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.5, 3.6, 0.5, mat(0x3a3f45), 0, 0, 0));
  const sign = box(3.2, 1.3, 0.35, mat(lineColor), 0, 3.6, 0);
  g.add(sign);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 6, 16), mat(0xffffff));
  ring.position.set(0, 4.26, 0.22);
  g.add(ring);
  return g;
}

export function buildBridgeDeck(bridge: { x1: number; z1: number; x2: number; z2: number; half_width: number; kind: string }): THREE.Mesh {
  const dx = bridge.x2 - bridge.x1;
  const dz = bridge.z2 - bridge.z1;
  const len = Math.hypot(dx, dz) + 80;
  const w = bridge.half_width * 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, w), mat(bridge.kind === 'tunnel' ? 0x3b3936 : 0x7b7468));
  mesh.position.set((bridge.x1 + bridge.x2) / 2, 0.12, (bridge.z1 + bridge.z2) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx);
  return mesh;
}
