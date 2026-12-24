import * as THREE from 'three';
import { batchStaticLandmarkMeshes } from './landmarkModels';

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
const YELLOW_WALL = 0xd8b25c;
const BRONZE = 0x8a6a3a;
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
      m.userData.shared = true;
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
    m.userData.shared = true;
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
  g.add(cyl(0.22 * scale, 0.34 * scale, 3.0 * scale, 7, mat(0x6b523a), x, baseY, z));
  g.add(cyl(0.36 * scale, 0.46 * scale, 0.34 * scale, 7, mat(0x5a4332), x, baseY, z));
  // spreading limbs
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4;
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * scale, 0.16 * scale, 1.7 * scale, 5), mat(0x5f4834));
    limb.position.set(x + Math.cos(a) * 0.48 * scale, baseY + 3.45 * scale, z + Math.sin(a) * 0.48 * scale);
    limb.rotation.z = Math.cos(a) * 0.62;
    limb.rotation.x = -Math.sin(a) * 0.62;
    g.add(limb);
  }
  const tones = [0x3f744f, 0x4f8257, 0x5d9264, 0x6aa172, 0x386a48, 0x437850];
  const blobs: [number, number, number, number, number][] = [
    [2.05, 1, 0, 4.65, 0],
    [1.6, 1, -1.45, 4.25, 0.5],
    [1.55, 1, 1.35, 4.4, -0.45],
    [1.35, 0, 0.25, 5.85, -0.2],
    [1.25, 0, 0.35, 4.1, 1.4],
    [1.2, 0, -0.45, 4.35, -1.35],
  ];
  blobs.forEach(([r, detail, bx, by, bz], i) => {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r * scale, detail), mat(tones[i % tones.length]));
    mesh.position.set(x + bx * scale, baseY + by * scale, z + bz * scale);
    mesh.scale.set(1.08, 0.88, 1.02);
    g.add(mesh);
  });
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
  m.userData.shared = true;
  curtainCache.set(key, m);
  return m;
}

// ---------- landmarks ----------

function tengwanggeCore(): THREE.Group {
  const g = new THREE.Group();
  // 明三暗七，三层重檐，绿琉璃瓦、红柱白栏，台座 9.5 m、总高约 57.5 m。
  const WALL = 0x9b3528;
  const COL = 0x7e1e15;
  const LATTICE = 0x4a1d16;
  const FRIEZE = 0x2f6f7d;
  const BALCONY = 0xe9e1cf;

  // Two-level stone terrace (12 m high in reality; 9.5 m here to keep proportions).
  g.add(box(78, 4, 56, mat(STONE), 0, 0, 0));
  g.add(box(74, 0.5, 52, mat(0x878f8c), 0, 3.6, 0));
  g.add(box(66, 5.5, 46, mat(0xb6bdb8), 0, 4, 0));
  g.add(box(64, 0.4, 44, mat(0xa2a9a5), 0, 9.3, 0));
  railing(g, 63.4, 43.4, 9.5, 0, 0, 1.0, WHITE, 2.4);
  stairs(g, 16, 8, STONE, 0, 0, 4, 28, 1, 0.9);
  stairs(g, 14, 11, 0xb6bdb8, 0, 4, 9.5, 22, 1, 0.65);
  // stone relief panels on the terrace walls
  for (const sx of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      g.add(box(5.0, 2.2, 0.26, mat(0x8a9290), sx * 33.2, 5.3, i * 8.4));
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
    // gold wind bells hanging from the four upturned eave corners
    const bellY = roof.position.y + Math.min(2.4, roofH * 0.5) - 0.45;
    for (const sx of [-1, 1]) for (const zf of [1, -1]) {
      g.add(sphere(0.26, mat(GOLD), sx * roofW * 0.47, bellY, zf * roofD * 0.46, 6, 4));
    }
    // glazed hip ridges following the roof curve from ridge ends to eave corners
    const rl = (roofW - roofD) / 2;
    const lift = Math.min(2.4, roofH * 0.5);
    const hipMat = mat(0x2f8a68);
    for (const sx of [-1, 1]) for (const zf of [1, -1]) {
      const p0 = new THREE.Vector3(sx * rl, roof.position.y + roofH + 0.12, 0);
      const t1 = 0.5;
      const p1 = new THREE.Vector3(
        sx * (roofW / 2 + (rl - roofW / 2) * t1),
        roof.position.y + roofH * Math.pow(t1, 1.18) + lift * Math.pow(1 - t1, 2) + 0.12,
        zf * (roofD / 2) * (1 - t1),
      );
      const p2 = new THREE.Vector3(sx * (roofW / 2 - 0.12), roof.position.y + lift + 0.1, zf * (roofD / 2 - 0.12));
      g.add(beam(p0, p1, 0.15, 5, hipMat));
      g.add(beam(p1, p2, 0.15, 5, hipMat));
    }
    return y + h + 0.72 + roofH;
  };

  const t1 = tier(y0, 38, 22, 11.0, 50, 32.5, 4.8, 9);
  const t2 = tier(t1 - 0.1, 31, 18, 9.0, 43, 27.5, 4.4, 7);
  const t3 = tier(t2 - 0.1, 23, 13.5, 7.6, 34, 21.5, 4.2, 5);

  // glazed ridge-end ornaments (鸱吻) on each tier
  const chiwen = (x: number, y: number, dir: number, sc: number): void => {
    const horn = box(0.6 * sc, 1.7 * sc, 0.55, mat(ROOF_GREEN_DARK), x, y, 0);
    horn.rotation.z = dir * 0.55;
    g.add(horn);
    g.add(sphere(0.34 * sc, mat(GOLD), x - dir * 0.2, y + 1.7 * sc, 0, 6, 5));
  };
  for (const sx of [-1, 1]) {
    chiwen(sx * 8.9, t1 - 0.4, sx, 1.0);
    chiwen(sx * 7.8, t2 - 0.4, sx, 0.9);
    chiwen(sx * 6.3, t3 - 0.4, sx, 0.8);
  }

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

  // terrace lantern posts, side staircases and corner flagpoles
  for (const lx of [-28, -20, -12, 12, 20, 28]) {
    g.add(cyl(0.26, 0.34, 2.6, 8, mat(0xd9d0bd), lx, 9.5, 22.2));
    g.add(box(0.8, 0.18, 0.8, mat(0xa2a9a5), lx, 12.0, 22.2));
    lantern(g, lx, 12.7, 22.2, 0.42);
  }
  for (const sx of [-1, 1]) {
    stairs(g, 6, 5, STONE, sx * 25, 0, 4, 28, 1, 0.85);
    g.add(cyl(0.14, 0.2, 11.5, 6, mat(0xbfc6cc), sx * 31.2, 9.5, 20.5));
    g.add(box(4.4, 2.6, 0.08, mat(RED), sx * 31.2 + 2.25 * sx, 17.6, 20.5));
    g.add(sphere(0.24, mat(GOLD), sx * 31.2, 21.1, 20.5, 6, 5));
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
  // stone podium ornaments with bronze urns and plaza lamp posts
  for (const sx of [-11, 11]) {
    g.add(box(2.2, 1.4, 2.2, mat(GRANITE_DARK), sx, 0, 33.5));
    g.add(box(1.6, 1.3, 1.6, mat(GRANITE), sx, 1.4, 33.5));
    g.add(cyl(0.85, 0.55, 1.1, 10, mat(BRONZE), sx, 2.7, 33.5));
    g.add(cyl(0.95, 0.95, 0.16, 10, mat(0x6f5530), sx, 3.8, 33.5));
  }
  for (const lx of [-17, 17, -34, 34]) {
    g.add(cyl(0.18, 0.26, 5.4, 8, mat(INK), lx, 0.3, 31.5));
    g.add(sphere(0.52, mat(GOLD, { emissive: 0x6b5216 }), lx, 6.2, 31.5, 8, 6));
  }

  // ---- scenic complex (simplified mirror of the GLB) ----
  const PAVE = 0xafa694;
  const PAVE_DARK = 0x8f8778;
  const MARBLE = 0xdcd3c0;
  const ROOF = 0x2a6b52;
  const ROOF_DARK = 0x1b4335;
  const roofAt = (
    w: number, d: number, h: number, x: number, y: number, z: number,
    yaw = 0, color = ROOF, ridge = false,
  ): THREE.Group => {
    const r = hipRoof(w, d, h, color, {
      cornerLift: Math.min(1.5, h * 0.6), curve: 1.2, ridge, ridgeColor: ridge ? GOLD : undefined,
      fasciaColor: ROOF_DARK, ornaments: false,
    });
    r.position.set(x, y, z);
    r.rotation.y = yaw;
    g.add(r);
    return r;
  };
  // front plaza + side court paving with axial inlay
  g.add(box(68, 0.12, 62, mat(PAVE), 0, 0, 61));
  g.add(box(34, 0.12, 34, mat(PAVE), 47, 0, 17));
  g.add(box(5.2, 0.05, 62, mat(PAVE_DARK), 0, 0.12, 61));
  g.add(box(1.1, 0.06, 62, mat(0xb6bdb8), 0, 0.12, 61));
  for (const zz of [36, 44, 50, 62, 70, 78, 88]) g.add(box(30, 0.05, 1.6, mat(PAVE_DARK), 0, 0.12, zz));
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.06, 62, mat(PAVE_DARK), sx * 33, 0.12, 61));
    g.add(box(1.4, 0.06, 34, mat(PAVE_DARK), sx * 33 + 14, 0.12, 17));
  }
  g.add(box(34, 0.06, 1.4, mat(PAVE_DARK), 47, 0.12, 0.7));
  g.add(box(34, 0.06, 1.4, mat(PAVE_DARK), 47, 0.12, 33.3));
  g.add(box(3.2, 0.05, 30, mat(0xb6bdb8), 47, 0.12, 17));
  // paired side halls + covered corridors to the gate
  for (const sx of [-1, 1]) {
    const hx = sx * 26.5;
    g.add(box(15.2, 0.85, 9.7, mat(0xd9d0bd), hx, 0, 51));
    g.add(box(11.8, 5.0, 6.3, mat(WALL), hx, 0.85, 51));
    for (const zf of [-1, 1]) {
      for (const k of [-4, 0, 4]) g.add(cyl(0.32, 0.36, 5.0, 8, mat(COL), hx + k, 0.85, 51 + zf * 2.6));
      g.add(box(8.6, 1.7, 0.16, mat(0x34231e), hx, 2.4, 51 + zf * 3.22));
      for (let k = -3; k <= 3; k++) g.add(box(0.12, 1.7, 0.2, mat(LATTICE), hx + k * 1.2, 2.4, 51 + zf * 3.28));
      g.add(box(11.6, 0.34, 0.42, mat(COL), hx, 5.15, 51 + zf * 2.75));
      g.add(box(11.6, 0.2, 0.16, mat(0x275c74), hx, 5.1, 51 + zf * 3.0));
    }
    g.add(box(12.2, 0.5, 7.0, mat(FRIEZE), hx, 5.85, 51));
    roofAt(16.2, 10.7, 2.4, hx, 6.4, 51, 0, ROOF, true);
    const cx = sx * 14.8;
    g.add(box(10.4, 0.4, 4.6, mat(0xd9d0bd), cx, 0.1, 53));
    for (const px of [-4.6, 0, 4.6]) for (const zf of [-1, 1]) {
      g.add(cyl(0.28, 0.32, 4.3, 8, mat(COL), cx + px, 0.5, 53 + zf * 1.9));
    }
    g.add(box(10.6, 0.46, 4.5, mat(FRIEZE), cx, 4.55, 53));
    roofAt(11.8, 5.6, 1.55, cx, 5.15, 53, 0, ROOF, true);
  }
  // main gate (山门) at z=56: side rooms, open central portal, long glazed roof
  g.add(box(38, 0.5, 8.4, mat(0x878f8c), 0, 0, 56));
  g.add(box(36.6, 0.35, 7.6, mat(0xb6bdb8), 0, 0.5, 56));
  for (const sx of [-1, 1]) {
    g.add(box(7.4, 5.5, 4.6, mat(WALL), sx * 6.8, 0.85, 56));
    for (const zf of [-1, 1]) {
      for (const px of [-1.8, 1.8]) {
        g.add(box(2.4, 2.1, 0.14, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), sx * 6.8 + px, 2.2, 56 + zf * 2.34));
        g.add(box(2.8, 0.18, 0.22, mat(0x7a2c20), sx * 6.8 + px, 2.1, 56 + zf * 2.4));
        g.add(box(2.8, 0.18, 0.22, mat(0x7a2c20), sx * 6.8 + px, 4.2, 56 + zf * 2.4));
      }
      for (const px of [-2.85, 2.85]) g.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), px, 0.85, 56 + zf * 2.2));
      g.add(box(7.2, 0.5, 0.6, mat(COL), 0, 5.8, 56 + zf * 2.2));
      g.add(box(6.8, 0.34, 0.2, mat(0x275c74), 0, 5.9, 56 + zf * 2.52));
      g.add(box(4.6, 1.25, 0.24, mat(0xf2c14e), 0, 7.6, 56 + zf * 2.56));
      g.add(box(4.0, 0.95, 0.3, mat(0x1f2c40), 0, 7.75, 56 + zf * 2.6));
      for (const gx of [-1.2, 0, 1.2]) g.add(box(0.55, 0.5, 0.34, mat(GOLD), gx, 7.95, 56 + zf * 2.64));
    }
  }
  g.add(box(37.2, 0.5, 5.0, mat(FRIEZE), 0, 6.35, 56));
  g.add(box(37.6, 0.18, 5.2, mat(0x275c74), 0, 6.68, 56));
  roofAt(19.2, 9.4, 2.7, 0, 6.9, 56, 0, ROOF, true);
  for (const sx of [-1, 1]) for (const zf of [-1, 1]) {
    lantern(g, sx * 3.6, 6.5, 56 + zf * 3.6, 0.36);
  }
  // 2-column 7-roof paifang at z=83
  g.add(box(34, 0.12, 8, mat(PAVE_DARK), 0, 0, 83));
  g.add(box(30, 0.14, 6.4, mat(PAVE), 0, 0.04, 83));
  for (const [px, ph] of [[-9, 9.6], [9, 9.6], [-15, 7.6], [15, 7.6]] as [number, number][]) {
    g.add(cyl(0.46, 0.55, ph, 8, mat(COL), px, 0, 83));
    g.add(cyl(0.62, 0.7, 0.4, 8, mat(0x878f8c), px, 0, 83));
  }
  g.add(box(20.8, 0.55, 0.9, mat(COL), 0, 6.45, 83));
  g.add(box(20.2, 0.5, 0.78, mat(0x275c74), 0, 7.0, 83));
  g.add(box(19.8, 0.42, 0.72, mat(FRIEZE), 0, 7.5, 83));
  g.add(box(13.4, 0.46, 0.78, mat(COL), 0, 5.55, 83));
  g.add(box(13.0, 0.38, 0.68, mat(0x275c74), 0, 6.02, 83));
  for (const zf of [-1, 1]) {
    g.add(box(5.2, 1.35, 0.2, mat(GOLD), 0, 6.55, 83 + zf * 0.55));
    g.add(box(4.6, 1.15, 0.26, mat(0x1f2c40), 0, 6.65, 83 + zf * 0.6));
    for (const gx of [-1.35, 0, 1.35]) g.add(box(0.62, 0.58, 0.3, mat(GOLD), gx, 6.95, 83 + zf * 0.64));
    for (const gx of [-6.8, -3.4, 3.4, 6.8]) lantern(g, gx, 6.0, 83 + zf * 1.0, 0.34);
  }
  for (const [rx, rw, rd, rh, ry] of [
    [0, 11.6, 5.2, 2.45, 8.35], [-7.2, 4.8, 4.5, 1.75, 7.45], [7.2, 4.8, 4.5, 1.75, 7.45],
    [-12.2, 4.6, 4.3, 1.55, 6.55], [12.2, 4.6, 4.3, 1.55, 6.55], [-16.2, 3.4, 4.1, 1.35, 5.55], [16.2, 3.4, 4.1, 1.35, 5.55],
  ] as [number, number, number, number, number][]) {
    roofAt(rw, rd, rh, rx, ry, 83, 0, ROOF, Math.abs(rx) < 10);
  }
  // south gate white marble archway (x=60, z=17, facing +x) + bronze galloping horse
  g.add(box(24, 0.12, 8, mat(PAVE), 60, 0, 17));
  for (const [lz, ch, cr] of [[24.6, 8.8, 0.46], [19.6, 10.2, 0.56], [14.4, 10.2, 0.56], [9.4, 8.8, 0.46]] as [number, number, number][]) {
    g.add(cyl(cr, cr * 1.1, ch, 10, mat(MARBLE), 60, 0, lz));
    g.add(cyl(cr * 1.6, cr * 1.8, 0.55, 10, mat(0x878f8c), 60, 0, lz));
  }
  g.add(box(0.9, 0.6, 5.9, mat(MARBLE), 60, 7.45, 17));
  g.add(box(0.96, 0.34, 5.2, mat(0x878f8c), 60, 7.58, 17));
  for (const sz of [-1, 1]) {
    g.add(box(0.82, 0.55, 5.4, mat(MARBLE), 60, 6.55, 17 + sz * 5.1));
    g.add(box(0.88, 0.3, 4.8, mat(0x878f8c), 60, 6.68, 17 + sz * 5.1));
  }
  for (const [rz, rw, rh, ry] of [[17, 8.0, 2.05, 8.2], [11.8, 4.8, 1.55, 7.35], [22.2, 4.8, 1.55, 7.35], [8.0, 4.0, 1.35, 6.55], [26.0, 4.0, 1.35, 6.55]] as [number, number, number, number][]) {
    const r = hipRoof(rw, 3.9, rh, MARBLE, { cornerLift: 1.2, curve: 1.2, fasciaColor: 0x878f8c, ornaments: false });
    r.rotation.y = Math.PI / 2;
    r.position.set(60, ry, rz);
    g.add(r);
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 1.05, 3.9, mat(GOLD), 60 + sx * 0.62, 6.98, 17));
    g.add(box(0.3, 0.85, 3.3, mat(0x1f2c40), 60 + sx * 0.66, 7.08, 17));
  }
  // bronze horse on plinth
  g.add(box(5.2, 0.5, 3.6, mat(0x878f8c), 49, 0, 17));
  g.add(box(4.0, 2.0, 2.4, mat(0xd9d0bd), 49, 0.5, 17));
  g.add(box(3.8, 0.18, 2.1, mat(MARBLE), 49, 2.5, 17));
  const hb = mat(BRONZE);
  g.add(sphere(1.0, hb, 49, 4.0, 17, 8, 6));
  g.add(sphere(0.45, hb, 50.6, 4.95, 17, 6, 5));
  g.add(beam(new THREE.Vector3(49.85, 4.25, 17), new THREE.Vector3(50.55, 4.85, 17), 0.24, 6, hb));
  g.add(beam(new THREE.Vector3(49.55, 3.85, 17), new THREE.Vector3(50.0, 2.95, 17), 0.13, 5, hb));
  g.add(sphere(0.3, mat(GOLD), 50.05, 2.85, 17, 6, 4));
  g.add(beam(new THREE.Vector3(48.4, 3.85, 17), new THREE.Vector3(47.7, 3.35, 17), 0.13, 5, hb));
  g.add(beam(new THREE.Vector3(48.4, 3.85, 17), new THREE.Vector3(48.1, 2.95, 17), 0.13, 5, hb));
  // plaza trees and lamp posts
  for (const sx of [-1, 1]) {
    for (const zz of [64, 74]) {
      const tx = sx * 22.5;
      g.add(box(2.8, 0.8, 2.8, mat(0x878f8c), tx, 0, zz));
      g.add(cyl(0.16, 0.24, 3.0, 6, mat(0x7a2c20), tx, 0.8, zz));
      g.add(sphere(1.55, mat(0x3f6b3a), tx, 4.1, zz, 7, 5));
      g.add(sphere(1.1, mat(0x557d48), tx - sx * 0.8, 4.9, zz + 0.4, 7, 5));
    }
    for (const zz of [64, 76, 88]) {
      g.add(cyl(0.09, 0.14, 5.0, 6, mat(INK), sx * 18, 0, zz));
      g.add(sphere(0.36, mat(0xffdf9e, { emissive: 0xffc66b, emissiveIntensity: 1.2 }), sx * 18, 5.15, zz, 6, 4));
      lantern(g, sx * 18, 4.1, zz, 0.38);
    }
  }
  // rear riverfront viewing deck
  g.add(box(56, 2.2, 16, mat(0x878f8c), 0, 0, -36));
  g.add(box(53, 0.12, 13, mat(PAVE_DARK), 0, 2.2, -36));
  railing(g, 52, 12.6, 2.32, 0, -36, 0.95, WHITE, 2.4);
  return g;
}

function tengwangge(): THREE.Group {
  const g = new THREE.Group();
  const YAW = Math.PI / 2 - Math.PI * 17 / 180;
  const A = Math.PI * 17 / 180;
  const WALL = 0x9b3528;
  const COL = 0x7e1e15;
  const STONE = 0x9aa29e;
  const PAVE = 0xafa694;
  const ROOF = 0x2a6b52;
  const ROOF_DARK = 0x1b4335;
  const MARBLE = 0xdcd3c0;
  const ap = (s: number, l = 0): [number, number] => [s * Math.cos(A) - l * Math.sin(A), s * Math.sin(A) + l * Math.cos(A)];

  // Main pavilion: v1 core compressed to the real ~56 m plan and rotated onto the 17° east axis.
  const core = tengwanggeCore();
  core.scale.set(0.72, 1, 1);
  core.rotation.y = Math.PI / 2;
  const axis = new THREE.Group();
  axis.rotation.y = -A;
  axis.add(core);
  g.add(axis);

  const hall = (x: number, z: number, w: number, d: number, h: number, roofH: number, yaw = YAW, wall = WALL): void => {
    const hg = new THREE.Group();
    hg.position.set(x, 0, z);
    hg.rotation.y = yaw;
    hg.add(box(w + 2, 0.6, d + 2, mat(0x878f8c), 0, 0, 0));
    hg.add(box(w, h, d, mat(wall), 0, 0.6, 0));
    hg.add(box(w + 0.5, 0.42, d + 0.5, mat(0x2f6f7d), 0, 0.6 + h - 0.25, 0));
    for (const sx of [-1, 1]) {
      hg.add(box(0.14, 0.6, d - 2.2, mat(0x757d7a), sx * (w / 2 + 0.04), 0.6, 0));
      hg.add(box(0.1, h - 1.0, d - 2.8, mat(0xdcd3c0), sx * (w / 2 + 0.07), 0.6 + 0.62, 0));
      hg.add(box(0.14, h * 0.34, d * 0.34, mat(0x4a1d16), sx * (w / 2 + 0.12), 0.6 + 0.62 + (h - 0.6) * 0.42, 0));
      hg.add(box(0.15, h * 0.30, d * 0.30, mat(0x34231e), sx * (w / 2 + 0.13), 0.6 + 0.62 + (h - 0.6) * 0.44, 0));
    }
    for (let i = -2; i <= 2; i++) {
      hg.add(box(1.5, Math.min(2.2, h * 0.45), 0.16, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), i * (w / 5.6), 0.6 + h * 0.32, d / 2 + 0.09));
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      hg.add(cyl(0.28, 0.32, h, 8, mat(COL), sx * (w / 2 - 0.2), 0.6, sz * (d / 2 - 0.2)));
    }
    const r = hipRoof(w + 3.4, d + 3.4, roofH, ROOF, {
      cornerLift: Math.min(1.5, roofH * 0.65), curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false,
    });
    r.position.y = 0.6 + h + 0.2;
    hg.add(r);
    g.add(hg);
  };
  const pavilion = (x: number, z: number, r: number, yaw = YAW): void => {
    const pg = new THREE.Group();
    pg.position.set(x, 0, z);
    pg.rotation.y = yaw;
    pg.add(box(r * 1.15, 0.5, r * 1.15, mat(STONE), 0, 0, 0));
    pg.add(box(r * 0.68, r * 1.1, r * 0.68, mat(WALL), 0, 0.5, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pg.add(cyl(0.26, 0.3, r * 1.3, 8, mat(COL), sx * r * 0.42, 0.5, sz * r * 0.42));
    }
    const r1 = hipRoof(r * 1.9, r * 1.9, r * 0.45, ROOF, { cornerLift: r * 0.25, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r1.position.y = 0.5 + r * 1.15;
    pg.add(r1);
    pg.add(box(r * 0.5, r * 0.6, r * 0.5, mat(WALL), 0, 0.5 + r * 1.15, 0));
    const r2 = hipRoof(r * 1.35, r * 1.35, r * 0.42, ROOF, { cornerLift: r * 0.22, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r2.position.y = 0.5 + r * 1.65;
    pg.add(r2);
    pg.add(cyl(0.08, 0.16, r * 0.6, 6, mat(GOLD), 0, 0.5 + r * 2.0, 0));
    g.add(pg);
  };
  const plaqueAt = (x: number, y: number, z: number, yaw: number, w: number): void => {
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.rotation.y = yaw;
    pg.add(box(w + 0.4, 1.35, 0.2, mat(GOLD), 0, 0, 0));
    pg.add(box(w, 1.1, 0.26, mat(0x1f2c40), 0, 0.12, 0));
    for (const gx of [-w / 3, 0, w / 3]) pg.add(box(w / 5, 0.55, 0.3, mat(GOLD), gx, 0.4, 0));
    g.add(pg);
  };

  // East plaza paving and axial paths.
  const [px, pz] = ap(86, -2);
  const plaza = box(72, 0.12, 76, mat(PAVE), px, 0, pz);
  plaza.rotation.y = -A;
  g.add(plaza);
  for (const l of [-20, 0, 20]) {
    const [sx0, sz0] = ap(86 + l, 0);
    const strip = box(1.6, 0.06, 72, mat(0x8f8778), sx0, 0.12, sz0);
    strip.rotation.y = -A;
    g.add(strip);
  }
  // East stair approach (simplified as a stepped ramp).
  for (let i = 0; i < 16; i++) {
    const [sx0, sz0] = ap(33 + i * 1.35, 0);
    const step = box(1.0, 0.28 + i * 0.16, i < 8 ? 17 : 13, mat(i % 2 ? STONE : 0xb6bdb8), sx0, 0, sz0);
    step.rotation.y = -A;
    g.add(step);
  }

  // East gate at the street-axis crossing.
  {
    const [gx, gz] = ap(160, 0);
    const gg = new THREE.Group();
    gg.position.set(gx, 0, gz);
    gg.rotation.y = YAW;
    gg.add(box(22, 0.5, 6.4, mat(0x878f8c), 0, 0, 0));
    for (const sx of [-1, 1]) gg.add(box(7.2, 5.4, 4.6, mat(WALL), sx * 6.4, 0.5, 0));
    for (const sx of [-1, 1]) {
      gg.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), sx * 2.85, 0.5, 2.1));
      gg.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), sx * 2.85, 0.5, -2.1));
    }
    gg.add(box(15, 0.55, 4.8, mat(0x275c74), 0, 6.2, 0));
    const r = hipRoof(20, 8.8, 2.6, ROOF, { cornerLift: 1.4, curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 6.8;
    gg.add(r);
    g.add(gg);
    plaqueAt(gx, 5.1, gz + 0, YAW, 4.2);
  }
  // East ceremonial paifang beside Rongmen Road.
  {
    const pf = new THREE.Group();
    pf.position.set(212, 0, 63);
    pf.rotation.y = YAW;
    pf.add(box(20, 0.14, 5, mat(0x8f8778), 0, 0, 0));
    for (const [px0, ph] of [[-6.2, 9.2], [6.2, 9.2], [-10.6, 7.4], [10.6, 7.4]] as [number, number][]) {
      pf.add(cyl(0.5, 0.6, ph, 8, mat(COL), px0, 0, 0));
    }
    pf.add(box(15, 0.55, 0.9, mat(0x275c74), 0, 6.4, 0));
    for (const [rx, rw, ry] of [[0, 9.6, 7.6], [-5.2, 4.2, 6.8], [5.2, 4.2, 6.8], [-9.2, 3.8, 5.9], [9.2, 3.8, 5.9]] as [number, number, number][]) {
      const r = hipRoof(rw, 4.2, 1.9, ROOF, { cornerLift: 1.15, curve: 1.2, ridge: Math.abs(rx) < 1, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
      r.position.set(rx, ry, 0);
      pf.add(r);
    }
    g.add(pf);
    plaqueAt(212, 5.9, 63, YAW, 4.6);
  }
  // 25 reconstructed Song-style street shops: 12 on the east row, 13 on the south row.
  const shop = (x: number, z: number, yaw: number): void => {
    const sg = new THREE.Group();
    sg.position.set(x, 0, z);
    sg.rotation.y = yaw;
    sg.add(box(8.2, 5.8, 7.4, mat(WALL), 0, 0, 0));
    sg.add(box(8.6, 0.46, 7.6, mat(0x275c74), 0, 5.5, 0));
    sg.add(box(6.4, 1.7, 0.16, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), 0, 1.6, 3.78));
    for (const gx of [-2.2, 0, 2.2]) sg.add(box(0.18, 2.6, 0.2, mat(0x4a1d16), gx, 1.2, 3.84));
    sg.add(box(9.8, 0.5, 8.8, mat(ROOF_DARK), 0, 5.9, 0));
    const r = hipRoof(10.2, 9.0, 1.8, ROOF, { cornerLift: 1.0, curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 6.4;
    sg.add(r);
    g.add(sg);
  };
  {
    const A0: [number, number] = [168.6, -4.6];
    const B0: [number, number] = [138.6, 95.2];
    const [gx, gz] = ap(160, 0);
    const dx = B0[0] - A0[0], dz = B0[1] - A0[1];
    const rowYaw = Math.atan2(-dx, dz);
    for (let i = 0; i < 12; i++) {
      const t = (i + 0.5) / 12;
      const x = A0[0] + dx * t, z = A0[1] + dz * t;
      if (Math.hypot(x - gx, z - gz) < 10) continue;
      shop(x, z, rowYaw);
    }
    const C0: [number, number] = [129.6, 92.5];
    const D0: [number, number] = [45.3, 56.2];
    const ex = D0[0] - C0[0], ez = D0[1] - C0[1];
    const southYaw = Math.atan2(-ex, ez);
    for (let i = 0; i < 13; i++) {
      const t = (i + 0.5) / 13;
      shop(C0[0] + ex * t, C0[1] + ez * t, southYaw);
    }
  }
  // South gate marble paifang + bronze galloping horse + visitor centre.
  {
    const sg = new THREE.Group();
    sg.position.set(44, 0, 132);
    sg.rotation.y = Math.PI / 2 + 12 * Math.PI / 180;
    sg.add(box(24, 0.12, 7, mat(PAVE), 0, 0, 0));
    for (const [lx, ch] of [[-8.4, 8.6], [-2.8, 9.8], [2.8, 9.8], [8.4, 8.6]] as [number, number][]) {
      sg.add(cyl(0.5, 0.58, ch, 10, mat(MARBLE), lx, 0, 0));
    }
    for (const [lx, rw, ry] of [[0, 8.4, 7.9], [-6.2, 4.8, 7.2], [6.2, 4.8, 7.2], [-10.2, 4.2, 6.4], [10.2, 4.2, 6.4]] as [number, number, number][]) {
      const r = hipRoof(rw, 4.0, 1.9, MARBLE, { cornerLift: 1.15, curve: 1.2, fasciaColor: 0x878f8c, ornaments: false });
      r.position.set(lx, ry, 0);
      sg.add(r);
    }
    g.add(sg);
    const hg = new THREE.Group();
    hg.position.set(23, 0, 121);
    hg.add(box(5.2, 0.5, 3.6, mat(0x878f8c), 0, 0, 0));
    hg.add(box(4.0, 2.0, 2.4, mat(0xd9d0bd), 0, 0.5, 0));
    hg.add(sphere(1.0, mat(BRONZE), 0, 4.0, 0, 8, 6));
    hg.add(sphere(0.45, mat(BRONZE), 1.7, 4.95, 0, 6, 5));
    hg.add(beam(new THREE.Vector3(0.9, 4.25, 0), new THREE.Vector3(1.7, 4.85, 0), 0.24, 6, mat(BRONZE)));
    hg.add(beam(new THREE.Vector3(0.6, 3.85, 0), new THREE.Vector3(1.2, 2.95, 0), 0.13, 5, mat(BRONZE)));
    hg.add(beam(new THREE.Vector3(-0.7, 3.85, 0), new THREE.Vector3(-1.4, 3.35, 0), 0.13, 5, mat(BRONZE)));
    g.add(hg);
  }
  hall(-1, 116, 37, 10, 7.2, 2.6, Math.PI / 2 + 8 * Math.PI / 180);
  // True north/south wing pavilions + open corridors.
  pavilion(-10, 50, 6.2);
  pavilion(11, -67, 6.2);
  for (const [cx, cz, yaw] of [[-3, 38, Math.PI / 2 - 17 * Math.PI / 180], [4, -36, Math.PI / 2 - 17 * Math.PI / 180]] as [number, number, number][]) {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    cg.rotation.y = yaw;
    cg.add(box(4.6, 0.35, 20, mat(STONE), 0, 0.2, 0));
    for (const zz of [-8, -4, 0, 4, 8]) for (const sx of [-1, 1]) cg.add(cyl(0.24, 0.28, 3.8, 8, mat(COL), sx * 2.1, 0, zz));
    const r = hipRoof(6.4, 22, 1.65, ROOF, { cornerLift: 0.9, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 4.2;
    cg.add(r);
    g.add(cg);
  }
  // Jiuqu weather bridge following the OSM footbridge polyline: stone base, warm deck, rails and corner lanterns.
  const bridgePts: [number, number][] = [
    [6.1, -77.2], [11.5, -91.1], [21.7, -89.4], [21.3, -85.9], [24.0, -84.2],
    [26.8, -85.3], [31.3, -79.8], [32.9, -82.3], [36.6, -80.5], [37.6, -90.5],
  ];
  for (let i = 1; i < bridgePts.length; i++) {
    const [x1, z1] = bridgePts[i - 1], [x2, z2] = bridgePts[i];
    const len = Math.hypot(x2 - x1, z2 - z1);
    const yaw = Math.atan2(x2 - x1, z2 - z1);
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    const base = box(3.35, 0.28, len + 0.35, mat(0x757d7a), mx, 0.0, mz);
    base.rotation.y = yaw;
    g.add(base);
    const deck = box(3.0, 0.18, len + 0.25, mat(0xb6bdb8), mx, 0.2, mz);
    deck.rotation.y = yaw;
    g.add(deck);
    const runner = box(1.55, 0.06, len + 0.2, mat(0x8f8778), mx, 0.39, mz);
    runner.rotation.y = yaw;
    g.add(runner);
    for (const side of [-1, 1]) {
      const ox = -Math.sin(yaw) * side * 1.38, oz = Math.cos(yaw) * side * 1.38;
      const rail = box(0.14, 0.14, len + 0.2, mat(COL), mx + ox, 1.18, mz + oz);
      rail.rotation.y = yaw;
      g.add(rail);
      const midRail = box(0.1, 0.08, len + 0.16, mat(COL), mx + ox, 0.86, mz + oz);
      midRail.rotation.y = yaw;
      g.add(midRail);
      for (const t of [0, 0.5, 1]) {
        g.add(box(0.24, 1.1, 0.24, mat(0x757d7a), x1 + (x2 - x1) * t + ox, 0.32, z1 + (z2 - z1) * t + oz));
      }
    }
  }
  for (let i = 0; i < bridgePts.length; i++) {
    const [bx, bz] = bridgePts[i];
    const end = i === 0 || i === bridgePts.length - 1;
    g.add(box(end ? 4.2 : 3.3, 0.24, end ? 4.2 : 3.3, mat(0x878f8c), bx, 0.06, bz));
    if (end || i === 2 || i === 4 || i === 6 || i === 8) {
      for (const sx of [-1, 1]) {
        const lx = bx + sx * 1.5, lz = bz - (end && i === 0 ? 1.5 : 0) + (end && i === bridgePts.length - 1 ? 1.5 : 0);
        g.add(cyl(0.2, 0.25, 1.5, 8, mat(0x757d7a), lx, 0.2, lz));
        g.add(box(0.3, 0.34, 0.3, mat(0xd63b2a, { emissive: 0xb5321e, emissiveIntensity: 0.7 }), lx, 1.72, lz));
      }
    }
  }
  // Stone lake embankments around the north lake, pond and south lake.
  const rings: [number, number][][] = [
    [[52.3, -67.5], [59.2, -74.2], [63.1, -96.4], [54.3, -86.4], [41.6, -84.2], [35.8, -96.4], [37.7, -108.6], [34.8, -119.7], [22.1, -120.9], [9.4, -80.8], [52.3, -67.5]],
    [[35.8, -17.4], [39.7, -27.5], [31.9, -38.6], [37.7, -51.9], [44.5, -54.1], [50.4, -45.2], [44.5, -36.3], [56.2, -35.2], [64.0, -26.3], [50.4, -10.8], [44.5, -4.1], [39.7, -13.0], [35.8, -17.4]],
    [[35.8, 35.9], [24.1, 44.8], [10.4, 49.3], [1.6, 41.5], [8.4, 57.1], [6.5, 62.6], [16.2, 57.1], [28.9, 54.8], [24.1, 62.6], [34.8, 59.3], [37.7, 44.8], [35.8, 35.9]],
  ];
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [x1, z1] = ring[i - 1], [x2, z2] = ring[i];
      const ln = Math.hypot(x2 - x1, z2 - z1);
      const wall = box(0.42, 0.58, ln + 0.2, mat(0x757d7a), (x1 + x2) / 2, 0.25, (z1 + z2) / 2);
      wall.rotation.y = Math.atan2(x2 - x1, z2 - z1);
      g.add(wall);
    }
  }
  // Lakeside viewing terrace, garden trees and rockeries.
  g.add(box(8.4, 0.28, 5.2, mat(0x878f8c), 50, 0.14, -63.6));
  for (const [tx, tz, sc] of [[-12, -84, 1], [-4, -112, 0.9], [4, -64, 0.9], [10, -128, 0.9], [48, -130, 0.9], [66, -122, 0.85], [3, -38, 0.9], [24, -58, 0.9], [14, -186, 0.9], [58, -168, 0.85], [88, -150, 0.8], [20, -230, 0.9], [56, -250, 0.9], [34, -300, 0.9], [96, -280, 0.8], [42, -340, 0.9], [62, -374, 0.9], [100, -360, 0.8], [88, -430, 0.8], [124, -440, 0.8], [-24, 34, 0.9], [-22, 68, 0.9], [104, 78, 0.9]] as [number, number, number][]) {
    g.add(cyl(0.16, 0.22, 2.4 * sc, 6, mat(0x7a2c20), tx, 0.2, tz));
    g.add(sphere(1.45 * sc, mat(0x3f6b3a), tx, 3.5 * sc, tz, 8, 6));
    g.add(sphere(0.95 * sc, mat(0x557d48), tx - 0.5 * sc, 4.2 * sc, tz + 0.3 * sc, 8, 6));
  }
  for (const [rx, rz, sc] of [[-11, -70, 1], [7, -124, 0.9], [60, -126, 0.9]] as [number, number, number][]) {
    g.add(sphere(1.25 * sc, mat(0x757d7a), rx, 1.05 * sc, rz, 8, 6));
    g.add(sphere(0.9 * sc, mat(0x757d7a), rx + 1.3 * sc, 0.8 * sc, rz + 0.4 * sc, 8, 6));
  }
  // North garden: 15 named/unnamed halls, pavilions and stages.
  hall(8, -106, 32, 15, 9.2, 3.4);
  pavilion(28, -177, 6.4);
  hall(82, -172, 14, 14, 7.2, 2.6);
  hall(72, -199, 17, 13, 8.4, 2.8);
  hall(40, -267, 16, 14, 8.4, 2.8);
  hall(71, -286, 21, 15, 9.6, 3.2);
  hall(74, -304, 21, 14, 7.6, 2.8);
  pavilion(96, -316, 4.8);
  hall(82, -350, 19, 11, 8.2, 3.0);
  hall(73, -374, 17, 15, 11.2, 3.6);
  hall(93, -394, 21, 17, 9.2, 3.2);
  hall(113, -460, 11, 12, 13.5, 3.8);
  hall(24, -141, 21, 19, 8.2, 2.8);
  hall(73, -113, 26, 6.5, 4.8, 2.2);
  hall(78, -334, 21, 15, 8.6, 3.0);
  // White moon-gate garden wall and flower beds along the northern walk.
  for (const [sx0, sw] of [[-2.0, 10.25], [12.15, 7.85]] as [number, number][]) {
    g.add(box(sw, 3.7, 0.42, mat(0xefe8da), sx0 + sw / 2, 0, -123));
    g.add(box(sw, 0.42, 0.52, mat(0x878f8c), sx0 + sw / 2, 0, -123));
    g.add(box(sw + 0.3, 0.22, 0.72, mat(ROOF_DARK), sx0 + sw / 2, 3.7, -123));
  }
  g.add(box(3.9, 0.75, 0.42, mat(0xefe8da), 10.2, 2.95, -123));
  g.add(box(4.1, 0.22, 0.72, mat(ROOF_DARK), 10.2, 3.7, -123));
  for (let i = 0; i < 12; i++) {
    const a0 = i * Math.PI / 6, a1 = (i + 1) * Math.PI / 6;
    g.add(beam(
      new THREE.Vector3(10.2 + Math.cos(a0) * 1.5, 1.45 + Math.sin(a0) * 1.5, -122.75),
      new THREE.Vector3(10.2 + Math.cos(a1) * 1.5, 1.45 + Math.sin(a1) * 1.5, -122.75),
      0.14, 6, mat(ROOF_DARK),
    ));
  }
  g.add(box(3.2, 0.14, 1.1, mat(STONE), 10.2, 0.02, -123));
  g.add(box(2.0, 0.76, 0.16, mat(GOLD), 10.2, 3.05, -122.7));
  g.add(box(1.6, 0.5, 0.16, mat(0x1f2c40), 10.2, 3.18, -122.65));
  for (const [fx, fz, fyw] of [[4, -119.5, 0], [16.5, -126.5, 0.15], [47, -162, 0.55], [60, -184, -0.35], [57.5, -258, 0.35], [90, -340, 1.25], [56, -366, 1.4], [5, -148, 0.6], [33, -122, 0.25], [46, -288, 0.7], [86, -362, 1.2]] as [number, number, number][]) {
    const fg = new THREE.Group();
    fg.position.set(fx, 0, fz);
    fg.rotation.y = fyw;
    fg.add(box(3.2, 0.34, 1.4, mat(0x878f8c), 0, 0, 0));
    fg.add(box(2.84, 0.16, 1.08, mat(0x3f6b3a), 0, 0.34, 0));
    for (const k of [-1.1, -0.55, 0, 0.55, 1.1]) {
      fg.add(sphere(0.32, mat(0x557d48), k, 0.68, k % 0.55 === 0 ? 0.18 : -0.18, 6, 5));
      if (k === 0) fg.add(sphere(0.15, mat(0xd63b2a), k + 0.1, 0.95, 0.28, 6, 5));
      if (k === 1.1) fg.add(sphere(0.12, mat(0xf2c14e), k - 0.2, 0.98, -0.18, 5, 4));
    }
    g.add(fg);
  }
  // Stone lanterns, garden stele and stone table set along the northern walk.
  for (const [lx, lz] of [[3.2, -116.5], [17.8, -120.2], [35, -134.8], [46.5, -263.8], [86.5, -343.2], [83, -406.8], [68, -382.8], [58.5, -181.5]] as [number, number][]) {
    g.add(box(0.62, 0.16, 0.62, mat(0x757d7a), lx, 0, lz));
    g.add(box(0.28, 1.13, 0.28, mat(0x878f8c), lx, 0.16, lz));
    g.add(box(0.46, 0.36, 0.46, mat(0xb6bdb8), lx, 1.43, lz));
    g.add(box(0.86, 0.12, 0.86, mat(0x757d7a), lx, 1.79, lz));
    g.add(sphere(0.13, mat(0xffdf9e, { emissive: 0xffc66b, emissiveIntensity: 0.8 }), lx, 2.0, lz, 5, 4));
  }
  {
    g.add(box(2.2, 0.34, 1.0, mat(0x757d7a), 32, 0, -134.5));
    g.add(box(1.45, 1.55, 0.34, mat(0x878f8c), 32, 0.56, -134.5));
    g.add(box(1.05, 1.1, 0.08, mat(0x1f2c40), 32, 0.78, -134.28));
    g.add(box(1.85, 0.16, 0.7, mat(ROOF_DARK), 32, 2.11, -134.5));
  }
  {
    g.add(cyl(0.22, 0.32, 0.58, 8, mat(0x878f8c), 38, 0.16, -170.5));
    g.add(cyl(0.86, 0.86, 0.16, 10, mat(0x757d7a), 38, 0.74, -170.5));
    g.add(cyl(0.52, 0.52, 0.03, 10, mat(0xb6bdb8), 38, 0.9, -170.5));
    for (const [ox, oz] of [[1.35, 0], [-1.35, 0], [0, 1.35], [0, -1.35]] as [number, number][]) {
      g.add(cyl(0.32, 0.38, 0.44, 8, mat(0x878f8c), 38 + ox, 0.22, -170.5 + oz));
      g.add(cyl(0.38, 0.38, 0.12, 8, mat(0xb6bdb8), 38 + ox, 0.66, -170.5 + oz));
    }
  }
  // Courtyard low walls, pond rocks, reeds and forecourt medallion.
  for (const sx of [-1, 1]) {
    const wx = 36.5 + sx * 5.3 * Math.cos(YAW);
    const wz = -144.8 - sx * 5.3 * Math.sin(YAW);
    g.add(box(0.42, 0.34, 5.8, mat(0x757d7a), wx, 0, wz).rotateY(YAW));
    g.add(box(0.32, 1.24, 5.8, mat(0xdcd3c0), wx, 0.34, wz).rotateY(YAW));
    g.add(box(0.58, 0.16, 6.1, mat(ROOF_DARK), wx, 1.58, wz).rotateY(YAW));
  }
  for (const [bx, bz] of [[34.5, -57], [59.5, -4.8]] as [number, number][]) {
    for (let k = 0; k < 3; k++) {
      const rr = 0.62 - k * 0.22;
      g.add(sphere(rr * 0.62, mat(0x757d7a), bx + (k - 1) * 0.72, rr * 0.44, bz + (k % 2) * 0.5, 5, 4));
    }
  }
  for (const [rx, rz] of [[12, -78.5], [33, -80], [54, -69.5], [62, -105], [33.5, -53.5], [62, -30], [37.5, -6], [0.5, 39.5], [7, 61], [27.5, 62]] as [number, number][]) {
    for (let k = 0; k < 3; k++) {
      g.add(cyl(0.025, 0.075, 1.15 + 0.28 * k, 4, mat(k % 2 === 0 ? 0x557d48 : 0x3f6b3a), rx + (k - 1) * 0.3, 0, rz + (k % 2) * 0.35 - 0.15));
    }
  }
  g.add(cyl(1.35, 1.35, 0.045, 14, mat(0x8f8778), 36.5, 0.075, -144.8));
  g.add(cyl(0.78, 0.78, 0.05, 12, mat(0xb6bdb8), 36.5, 0.085, -144.8));
  // riverside embankment strip on the Ganjiang side
  const bank = box(4, 1.2, 150, mat(0x878f8c), -45, 0, 30);
  bank.rotation.y = -A;
  g.add(bank);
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
  const nozzleMat = mat(0x5e6468);
  // stepped central pedestal and inner nozzle cluster
  g.add(cyl(7.8, 8.4, 0.35, 24, mat(0xcfc7b6), 0, 0.9, 0));
  g.add(cyl(5.9, 6.5, 0.5, 24, mat(0xe0d8c8), 0, 1.2, 0));
  g.add(cyl(2.7, 3.3, 0.55, 16, mat(0xbfb7a6), 0, 1.65, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(cyl(0.16, 0.22, 0.4, 6, nozzleMat, Math.cos(a) * 4.2, 1.7, Math.sin(a) * 4.2));
  }
  // warm underwater LED dots around the basin rim
  const poolGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.add(sphere(0.22, poolGlow, Math.cos(a) * 26.8, 1.14, Math.sin(a) * 26.8, 6, 4));
  }
  const glowRed = mat(0xff5a4a, { emissive: 0xc33127, emissiveIntensity: 0.8 });
  const glowJade = mat(0x5fe0c0, { emissive: 0x1f8a72, emissiveIntensity: 0.8 });
  const glowBlue = mat(0x6fb6ff, { emissive: 0x2f6fc9, emissiveIntensity: 0.8 });
  for (const [count, rr, m] of [[16, 9.5, glowRed], [20, 15.5, glowJade], [24, 20.8, glowBlue]] as [number, number, Mat][]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.add(sphere(0.2, m, Math.cos(a) * rr, 1.12, Math.sin(a) * rr, 5, 4));
    }
  }
  // static nozzle rings so the dry pool reads as a fountain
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
  // lower riverside boardwalk and two more stair flights
  g.add(box(5, 0.35, 46, mat(0xcfc7b6), 57.6, 0, 0));
  for (const zz of [-14, 14]) {
    const flight = new THREE.Group();
    stairs(flight, 8, 2, 0xd9d0bd, 0, 0, 0.4, 0, 1, 1.0);
    flight.rotation.y = Math.PI / 2;
    flight.position.set(55, 0, zz);
    g.add(flight);
  }
  // four tall riverside light columns
  for (const zz of [-20, -9, 9, 20]) {
    g.add(cyl(0.34, 0.5, 7.4, 8, mat(0x8a7f6a), 48.2, 0.52, zz));
    g.add(box(1.2, 0.3, 1.2, mat(0x8a7f6a), 48.2, 7.8, zz));
    g.add(sphere(0.55, mat(GOLD, { emissive: 0x8a6a1e }), 48.2, 8.5, zz, 8, 6));
  }
  // riverside benches and planters facing the river
  for (const bz of [-15, -5, 5, 15]) {
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.0, 0.68, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.25, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.25, 0, 0));
    bench.position.set(51.8, 0.55, bz);
    bench.rotation.y = Math.PI / 2;
    g.add(bench);
  }
  for (const pz of [-20, -10, 10, 20]) {
    g.add(box(2.2, 0.55, 2.2, mat(0xbdb4a0), 57.8, 0.35, pz));
    g.add(box(1.8, 0.45, 1.8, mat(0x557a4d), 57.8, 0.9, pz));
    g.add(sphere(0.32, mat(pz > 0 ? GOLD : RED), 57.8, 1.55, pz, 5, 4));
  }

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
  // large stone flower urns at the four cardinal points and a second ring of benches
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const ux = Math.cos(a) * 37.8;
    const uz = Math.sin(a) * 37.8;
    g.add(box(2.2, 0.5, 2.2, mat(0xbdb4a0), ux, 0.4, uz));
    g.add(cyl(0.85, 0.6, 1.0, 10, mat(0xd9d0bd), ux, 0.9, uz));
    g.add(sphere(0.75, mat(0x557a4d), ux, 2.0, uz, 6, 5));
    g.add(sphere(0.3, mat(k % 2 ? GOLD : RED), ux + 0.2, 2.55, uz + 0.15, 5, 4));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.0, 0.68, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.25, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.25, 0, 0));
    bench.position.set(Math.cos(a) * 46.2, 0.42, Math.sin(a) * 46.2);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  // two ochre-roofed park pavilions on the west side
  for (const sz of [-1, 1]) {
    const px = -32.5;
    const pz = sz * 32.5;
    g.add(box(6, 0.35, 6, mat(0xd9d0bd), px, 0.4, pz));
    for (const cx of [-2.2, 2.2]) for (const cz of [-2.2, 2.2]) {
      g.add(cyl(0.26, 0.3, 4.2, 8, mat(0x8c1f14), px + cx, 0.75, pz + cz));
    }
    g.add(box(5.0, 0.5, 5.0, mat(0x8a5a32), px, 4.4, pz));
    const pr = hipRoof(7.4, 7.4, 2.2, ROOF_OCHRE, { ridge: false, cornerLift: 1.1, fasciaColor: 0x8a6a2a, curve: 1.15 });
    pr.position.set(px, 4.9, pz);
    g.add(pr);
    g.add(sphere(0.32, mat(GOLD), px, 7.3, pz, 6, 5));
  }

  // four flag banner poles on the diagonals
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const bx = Math.cos(a) * 43.5;
    const bz = Math.sin(a) * 43.5;
    g.add(cyl(0.14, 0.2, 8.2, 8, mat(0xbfc6cc), bx, 0.4, bz));
    g.add(sphere(0.24, mat(GOLD), bx, 8.75, bz, 6, 5));
    const banner = box(0.9, 4.0, 0.12, mat(k % 2 ? 0x2f6a58 : 0xb23a2c), bx + Math.cos(a) * 0.55, 4.3, bz + Math.sin(a) * 0.55);
    banner.rotation.y = -a + Math.PI / 2;
    g.add(banner);
    g.add(box(0.5, 0.5, 0.16, mat(GOLD), bx + Math.cos(a) * 0.55, 6.4, bz + Math.sin(a) * 0.55));
  }

  // ring of street trees and curved lawn arcs between the radial strips
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 12;
    tree(g, Math.cos(a) * 51.0, Math.sin(a) * 51.0, 0.78, 0.42);
    const arc = new THREE.Mesh(new THREE.RingGeometry(48.8, 53.6, 10, 1, a - 0.26, 0.52), mat(0x6d8f5e));
    arc.rotation.x = -Math.PI / 2;
    arc.position.y = 0.44;
    g.add(arc);
    for (let k = -2; k <= 2; k++) {
      const fa = a + k * 0.095;
      g.add(sphere(0.34, mat(k % 2 ? GOLD : RED), Math.cos(fa) * 51.6, 0.78, Math.sin(fa) * 51.6, 6, 5));
    }
  }
  // decorative outer ring inlay and low bollard lights
  const inlay = new THREE.Mesh(new THREE.RingGeometry(44.6, 46.2, 48), mat(0xcfc4ae));
  inlay.rotation.x = -Math.PI / 2;
  inlay.position.y = 0.44;
  g.add(inlay);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const tile = box(1.5, 0.05, 1.5, mat(0xc9a25a), Math.sin(a) * 45.4, 0.43, Math.cos(a) * 45.4);
    tile.rotation.y = a;
    g.add(tile);
    g.add(cyl(0.14, 0.18, 1.0, 6, mat(0x5e6468), Math.cos(a) * 39.2, 0.4, Math.sin(a) * 39.2));
    g.add(sphere(0.22, poolGlow, Math.cos(a) * 39.2, 1.55, Math.sin(a) * 39.2, 6, 4));
  }
  // west entrance portal with name plaque, urns and flags
  const portalZ = -53;
  for (const sx of [-1, 1]) {
    g.add(box(2.6, 6.4, 2.6, mat(0xe4dbca), sx * 7.2, 0.4, portalZ));
    g.add(box(2.8, 1.2, 2.8, mat(0xc9c0ad), sx * 7.2, 0.4, portalZ));
    g.add(box(3.0, 0.5, 3.0, mat(0xd9d0bd), sx * 7.2, 6.8, portalZ));
    g.add(sphere(0.36, mat(GOLD, { emissive: 0x8a6a1e }), sx * 7.2, 7.65, portalZ, 8, 6));
    // stone urn beside each pylon
    g.add(box(1.3, 0.7, 1.3, mat(GRANITE_DARK), sx * 4.4, 0.4, portalZ + 2.4));
    g.add(cyl(0.62, 0.42, 0.9, 10, mat(GRANITE), sx * 4.4, 1.1, portalZ + 2.4));
    // red flag on the approach
    g.add(cyl(0.09, 0.15, 9.5, 6, mat(0xbfc6cc), sx * 12.2, 0.4, portalZ + 0.5));
    g.add(box(3.6, 2.2, 0.08, mat(RED), sx * 12.2 + 1.85, 7.4, portalZ + 0.5));
  }
  g.add(box(17.6, 1.5, 2.2, mat(0xd9d0bd), 0, 6.35, portalZ));
  g.add(box(10.8, 1.7, 0.3, mat(0x27364a), 0, 6.25, portalZ + 1.18));
  for (let i = -1; i <= 2; i++) g.add(box(1.25, 1.05, 0.36, mat(GOLD), (i - 0.5) * 2.2, 6.58, portalZ + 1.22));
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
  // concentric paving inlays and radial strips
  for (const [inner, outer] of [[34.0, 35.2], [43.8, 45.0]] as [number, number][]) {
    const r = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48), mat(0xcfc4ae));
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.55;
    g.add(r);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strip = box(0.9, 0.05, 13, mat(0xcfc4ae), Math.cos(a) * 25.5, 0.54, Math.sin(a) * 25.5);
    strip.rotation.y = -a + Math.PI / 2;
    g.add(strip);
  }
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
    for (let k = -3; k <= 3; k++) {
      g.add(sphere(0.42, mat(k % 2 ? 0xb83a2a : GOLD), px + k * 5.6, 1.08, pz + 5.4, 6, 4));
      g.add(sphere(0.42, mat(k % 2 ? GOLD : 0xb83a2a), px + k * 5.6, 1.08, pz - 5.4, 6, 4));
    }
    tree(g, px + sx * 17, pz, 0.85, 0.9);
    tree(g, px - sx * 17, pz + sz * 10, 0.8, 0.9);
    tree(g, px + sx * 10, pz - sz * 10, 0.8, 0.9);
  }
  for (const [tx, tz] of [[-36, 30], [36, 30], [-36, -30], [36, -30]] as [number, number][]) {
    tree(g, tx, tz, 0.85, 0.4);
  }

  // stepped granite podium with relief frieze and broad front staircase
  g.add(box(42, 1.2, 30, mat(GRANITE_D2), 0, 0.4, 0));
  g.add(box(36, 1.4, 24, mat(GRANITE_M), 0, 1.6, 0));
  g.add(box(26, 2.2, 14, mat(GRANITE_L), 0, 3.0, 0));
  stairs(g, 12, 8, GRANITE_M, 0, 0.4, 1.6, 15, 1, 0.8);
  stairs(g, 20, 7, GRANITE_L, 0, 1.6, 3.0, 12, 1, 0.8);
  railing(g, 41.4, 29.4, 1.6, 0, 0, 0.72, WHITE, 2.8, 'front');
  railing(g, 35.4, 23.4, 3.0, 0, 0, 0.85, WHITE, 2.4, 'front');
  // short front rails flanking the upper staircase opening
  for (const sx of [-1, 1]) {
    for (const px of [10.8, 13.8, 16.8]) g.add(box(0.2, 0.9, 0.2, mat(WHITE), sx * px, 3.0, 11.65));
    for (const ry of [0.34, 0.85]) g.add(box(7.0, 0.13, 0.2, mat(WHITE), sx * 13.8, 3.0 + ry, 11.65));
  }
  // relief frieze band around the upper podium
  for (const zf of [1, -1]) {
    g.add(box(23, 1.7, 0.24, mat(RELIEF), 0, 3.3, zf * 7.1));
    for (let i = -4; i <= 4; i++) {
      g.add(box(1.85, 1.15, 0.3, mat(i % 2 ? 0x7d6f57 : 0x9a8868), i * 2.5, 3.55, zf * 7.16));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 1.7, 10, mat(RELIEF), sx * 13.1, 3.3, 0));
    for (let i = -3; i <= 3; i++) g.add(box(0.3, 1.15, 1.1, mat(0x7d6f57), sx * 13.16, 3.55, i * 1.3));
  }

  // pedestal blocks and tapered granite shaft
  g.add(box(9.0, 3.2, 7.0, mat(GRANITE_L), 0, 5.2, 0));
  g.add(box(6.0, 3.6, 5.2, mat(GRANITE_M), 0, 8.4, 0));
  // carved vertical grooves on the lower pedestal
  for (const zf of [1, -1]) {
    for (let i = -2; i <= 2; i++) g.add(box(0.9, 2.4, 0.24, mat(GRANITE_M), i * 1.6, 5.6, zf * 3.55));
  }
  // bronze-relief figure panels on the four sides of the upper pedestal
  for (const zf of [1, -1]) {
    g.add(box(5.2, 1.9, 0.22, mat(RELIEF), 0, 9.25, zf * 2.66));
    for (let i = -2; i <= 2; i++) g.add(box(0.78, 1.35, 0.28, mat(i % 2 ? 0x7d6f57 : 0xa08c6a), i * 1.0, 9.52, zf * 2.7));
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.22, 1.9, 4.2, mat(RELIEF), sx * 3.06, 9.25, 0));
    for (let i = -1; i <= 1; i++) g.add(box(0.28, 1.35, 1.05, mat(0x7d6f57), sx * 3.1, 9.52, i * 1.25));
  }

  const sections: [number, number, number][] = [[5.4, 9.6, 12.0], [5.0, 9.0, 21.6], [4.6, 8.4, 30.6]];
  for (const [w, h, sy] of sections) {
    g.add(box(w, h, w, mat(GRANITE_L), 0, sy, 0));
    g.add(box(w + 0.14, 0.26, w + 0.14, mat(GRANITE_M), 0, sy + 0.16, 0));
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
  // cloud relief blocks under the cap
  for (const zf of [1, -1]) {
    for (const bx of [-1.1, 1.1]) g.add(box(0.7, 0.5, 0.3, mat(GRANITE_M), bx, 41.4, zf * 1.95));
    g.add(box(1.2, 0.4, 0.34, mat(GRANITE_M), 0, 41.6, zf * 1.95));
  }
  // folded red flag sculpture on the upper side and tall antenna to ~53.6 m
  const flagCols = [FLAG_RED, 0xb02a22, 0xd0442f];
  for (let k = 0; k < 4; k++) {
    const f = box(1.5 - k * 0.14, 4.6 - k * 0.4, 0.4, mat(flagCols[k % 3]), 1.0 + k * 0.26, 42.4 + k * 0.18, -0.34 + k * 0.28);
    f.rotation.z = -0.1 - k * 0.045;
    f.rotation.y = 0.08 * (k - 1);
    g.add(f);
  }
  g.add(cyl(0.06, 0.11, 5.9, 6, mat(0x5d6166), 0, 47.7, 0));
  g.add(sphere(0.16, mat(GOLD), 0, 53.6, 0, 6, 4));
  const fStar = new THREE.Mesh(starGeometry(0.52, 0.22, 0.12), mat(GOLD));
  fStar.position.set(1.55, 44.2, 0.76);
  g.add(fStar);
  for (const fx of [-0.28, 0.28]) g.add(box(0.42, 0.16, 0.14, mat(GOLD), 1.55 + fx, 45.35, 0.76));

  // raised flag platform with five flagpoles at the north edge
  g.add(box(48, 0.8, 8, mat(0xe2dbcc), 0, 0.4, -86));
  stairs(g, 16, 2, 0xd9d1bf, 0, 0.4, 1.2, -82, 1, 1.0);
  railing(g, 47, 7.4, 1.2, 0, -86, 0.7, WHITE, 2.6, 'front');
  for (let i = -2; i <= 2; i++) {
    const fx = i * 9;
    g.add(cyl(0.1, 0.15, 14, 6, mat(0xbfc6cc), fx, 1.2, -86));
    g.add(box(4.0, 2.5, 0.08, mat(RED), fx + 2.05, 11.6, -86));
    g.add(sphere(0.18, mat(GOLD), fx, 15.3, -86, 6, 5));
  }
  // underground mall entrances with glass boxes and stone canopies
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ex = sx * 42;
    const ez = sz * 30;
    g.add(box(8.4, 2.8, 5.2, curtainWall(3, 1, 0), ex, 0.4, ez));
    g.add(box(10.4, 0.45, 7.2, mat(0xcfc7b6), ex, 3.1, ez));
    g.add(box(4.2, 0.55, 0.24, mat(0x27364a), ex, 2.55, ez + 2.66));
    for (let k = -1; k <= 1; k++) g.add(box(0.7, 0.35, 0.28, mat(GOLD), ex + k * 1.2, 2.65, ez + 2.7));
    for (const px of [-4.6, 4.6]) for (const pz of [-2.8, 2.8]) {
      g.add(cyl(0.18, 0.22, 2.8, 6, mat(0xcfc7b6), ex + px, 0.4, ez + pz));
    }
  }
  // stone planters with flowers around the outer ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = Math.cos(a) * 50.2;
    const pz = Math.sin(a) * 50.2;
    const planter = new THREE.Group();
    planter.add(box(2.8, 0.6, 1.4, mat(0xb9b09c), 0, 0.4, 0));
    planter.add(box(2.4, 0.4, 1.0, mat(0x557a4d), 0, 1.0, 0));
    for (let k = -1; k <= 1; k++) planter.add(sphere(0.34, mat(i % 2 ? GOLD : RED), k * 0.7, 1.55, 0, 5, 4));
    planter.position.set(px, 0, pz);
    planter.rotation.y = -a + Math.PI / 2;
    g.add(planter);
  }
  // south entrance name stele (granite border on the square-facing back side too)
  g.add(box(14, 2.6, 1.4, mat(0x6e6c66), 0, 0.4, 88));
  g.add(box(11.5, 1.6, 0.3, mat(0x27364a), 0, 1.1, 88.8));
  g.add(box(11.5, 1.6, 0.24, mat(0x4b5158), 0, 1.1, 87.26));
  for (let i = -2; i <= 2; i++) g.add(box(1.25, 1.0, 0.34, mat(GOLD), i * 2.0, 1.4, 88.85));
  // two tall honour flags flanking the south approach
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.18, 12.5, 6, mat(0xbfc6cc), sx * 24, 0.4, 80));
    g.add(box(4.2, 2.6, 0.08, mat(RED), sx * 24 + 2.15, 9.7, 80));
    g.add(sphere(0.22, mat(GOLD), sx * 24, 12.95, 80, 6, 4));
  }
  // lamp posts around the circular plaza and outer ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 41;
    const lz = Math.sin(a) * 41;
    g.add(cyl(0.16, 0.24, 5.2, 8, mat(INK), lx, 0.5, lz));
    g.add(sphere(0.52, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.9, lz, 8, 6));
    lantern(g, lx - Math.cos(a) * 0.75, 5.15, lz - Math.sin(a) * 0.75, 0.3);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const lx = Math.cos(a) * 55;
    const lz = Math.sin(a) * 55;
    g.add(cyl(0.14, 0.2, 4.2, 8, mat(INK), lx, 0.5, lz));
    g.add(sphere(0.42, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.15, lz, 8, 6));
  }
  // trees along the cross paths, path benches, and flags on the south approach
  for (const [tx, tz] of [[-11, -56], [11, -56], [-11, 56], [11, 56], [-46, -11], [46, -11], [-46, 11], [46, 11]] as [number, number][]) {
    tree(g, tx, tz, 0.85, 0.4);
  }
  for (const bx of [-11.5, 11.5]) {
    for (const bz of [-42, -22, 22, 42]) {
      g.add(box(1.0, 0.16, 3.0, mat(WOOD), bx, 0.82, bz));
      g.add(box(0.16, 0.7, 3.0, mat(WOOD), bx + (bx < 0 ? 0.36 : -0.36), 0.98, bz));
      for (const lz of [-1.15, 1.15]) g.add(box(0.8, 0.45, 0.16, mat(INK), bx, 0.4, bz + lz));
    }
  }
  for (const fx of [-17, -9, 9, 17]) {
    g.add(cyl(0.09, 0.14, 10.5, 6, mat(0xbfc6cc), fx, 0.4, 83));
    g.add(box(3.2, 2.0, 0.08, mat(RED), fx + 1.65, 8.2, 83));
    g.add(sphere(0.18, mat(GOLD), fx, 10.9, 83, 6, 4));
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
  for (let i = -4; i <= 4; i++) g.add(box(0.22, 0.04, 24, mat(0xb8b09f), i * 7, 0.5, 16));
  for (let j = 0; j < 4; j++) g.add(box(68, 0.04, 0.22, mat(0xb8b09f), 0, 0.5, 6 + j * 6));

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
    for (let i = 0; i < 6; i++) {
      g.add(box(1.35, 0.55, 0.5, mat(GREY_L), sx * (bw / 2 - 0.55), y0 + 0.6 + i * 2.7 + (i % 2 ? 0.35 : 0), frontZ + 0.16));
    }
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
  const archedWindow = (x: number, yBottom: number, w: number, h: number, zFace = frontZ, zf = 1): void => {
    archMesh(w + 0.55, h + 0.5, 0.24, GREY_L, x, yBottom, zf > 0 ? zFace + 0.04 : zFace - 0.28);
    archMesh(w, h, 0.18, RED_WIN, x, yBottom, zf > 0 ? zFace + 0.16 : zFace - 0.34);
    archMesh(w - 0.55, h - 0.5, 0.12, GLASS_D, x, yBottom + 0.1, zf > 0 ? zFace + 0.25 : zFace - 0.37);
    g.add(box(0.1, h - 0.9, 0.14, mat(GREY_L), x, yBottom + 0.45, zFace + zf * 0.28));
    for (const fy of [0.36, 0.66]) {
      g.add(box(w - 0.6, 0.09, 0.14, mat(GREY_L), x, yBottom + h * fy, zFace + zf * 0.28));
    }
    g.add(box(0.34, 0.45, 0.3, mat(GREY_L), x, yBottom + h + 0.28, zFace + zf * 0.08));
    g.add(box(w + 0.8, 0.18, 0.4, mat(GREY_L), x, yBottom - 0.18, zFace + zf * 0.1));
  };

  const bayXs = [-17.4, -11.6, -5.8, 0, 5.8, 11.6, 17.4];
  const backZ = bz - bd / 2;
  for (let f = 0; f < 3; f++) {
    const fy = y0 + groundH + f * floorH + 0.72;
    for (const bx of bayXs) {
      archedWindow(bx, fy, 1.6, 2.75, frontZ, 1);
      archedWindow(bx, fy, 1.6, 2.75, backZ, -1);
    }
  }
  // back ground-floor windows
  for (const bx of bayXs) {
    g.add(box(1.9, 2.9, 0.2, mat(RED_WIN), bx, y0 + 0.9, backZ - 0.06));
    g.add(box(1.4, 2.4, 0.14, mat(GLASS_D), bx, y0 + 1.15, backZ - 0.12));
    g.add(box(2.3, 0.3, 0.34, mat(GREY_L), bx, y0 + 3.95, backZ - 0.08));
  }
  // side elevation windows (left and right walls) and string courses
  for (const sx of [-1, 1]) {
    for (const sy of [groundH, groundH + floorH, groundH + 2 * floorH]) {
      g.add(box(0.44, 0.3, bd + 0.2, mat(GREY_L), sx * (bw / 2 + 0.02), y0 + sy - 0.1, bz));
    }
    for (const wz of [-15, -10, -5]) {
      for (let f = 0; f < 4; f++) {
        const wy = f === 0 ? y0 + 0.8 : y0 + groundH + (f - 1) * floorH + 0.9;
        const hh = f === 0 ? 2.9 : 2.4;
        g.add(box(0.2, hh + 0.5, 2.0, mat(GREY_L), sx * (bw / 2 + 0.05), wy - 0.25, wz));
        g.add(box(0.16, hh, 1.6, mat(RED_WIN), sx * (bw / 2 + 0.14), wy, wz));
        g.add(box(0.12, hh - 0.45, 1.15, mat(GLASS_D), sx * (bw / 2 + 0.2), wy + 0.2, wz));
        g.add(box(0.16, 0.12, 1.15, mat(RED_WIN), sx * (bw / 2 + 0.22), wy + hh * 0.55, wz));
        g.add(box(0.24, 0.2, 2.3, mat(GREY_L), sx * (bw / 2 + 0.08), wy + hh + 0.32, wz));
      }
    }
  }
  // cornice dentils and pilaster capitals
  for (const zf of [1, -1]) {
    for (let i = 0; i < 44; i++) {
      const dx = -bw / 2 + 0.9 + i * 1.03;
      g.add(box(0.48, 0.36, 0.3, mat(GREY_L), dx, topY - 0.72, zf > 0 ? frontZ + 0.42 : backZ - 0.42));
    }
  }
  for (const px of [-14.5, -8.7, 8.7, 14.5]) {
    g.add(box(0.95, 0.38, 0.55, mat(GREY_L), px, y0 + bodyH - 0.62, frontZ + 0.12));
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
  for (const lx of [-7.8, -4.6, 4.6, 7.8]) lantern(g, lx, y0 + 4.25, frontZ + 1.15, 0.36);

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

  // roof deck, vents, balustrade, central penthouse and flagpole
  g.add(box(bw + 0.9, 0.6, bd + 0.9, mat(GREY_L), 0, topY - 0.15, bz));
  g.add(box(bw - 1.2, 0.16, bd - 1.2, mat(0x707272), 0, topY + 0.3, bz));
  for (const vx of [-13, -15.5, 12.5]) {
    g.add(box(1.8, 0.9, 1.2, mat(0xb9b4a6), vx, topY + 0.46, bz + 3.4));
    g.add(box(2.1, 0.16, 1.5, mat(0x8e8f8c), vx, topY + 1.36, bz + 3.4));
  }
  // side doors with stone hoods
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 3.0, 1.9, mat(GREY_L), sx * (bw / 2 + 0.08), y0 + 0.2, bz));
    g.add(box(0.18, 2.6, 1.45, mat(RED_WIN), sx * (bw / 2 + 0.16), y0 + 0.4, bz));
    g.add(box(0.14, 2.1, 1.0, mat(GLASS_D), sx * (bw / 2 + 0.2), y0 + 0.62, bz));
    g.add(box(0.4, 0.24, 2.3, mat(GREY_L), sx * (bw / 2 + 0.12), y0 + 3.25, bz));
  }
  balustrade(bw - 0.6, topY + 0.55, frontZ - 0.1);
  balustrade(bw - 0.6, topY + 0.55, bz - bd / 2 + 0.1);
  for (const sx of [-1, 1]) for (const fz of [1, -1]) {
    g.add(box(1.3, 1.4, 1.3, mat(GREY_L), sx * (bw / 2 - 0.2), topY + 0.5, bz + fz * (bd / 2 - 0.2)));
    g.add(cyl(0.52, 0.34, 0.8, 8, mat(GREY_L), sx * (bw / 2 - 0.2), topY + 1.9, bz + fz * (bd / 2 - 0.2)));
    g.add(sphere(0.34, mat(GOLD), sx * (bw / 2 - 0.2), topY + 2.9, bz + fz * (bd / 2 - 0.2), 6, 4));
  }
  g.add(box(13.4, 4.3, 7.6, mat(GREY), 0, topY + 0.3, bz - 1));
  for (const wx of [-4.1, 0, 4.1]) {
    g.add(box(1.7, 2.3, 0.2, mat(RED_WIN), wx, topY + 1.2, bz + 2.9));
    g.add(box(1.25, 1.9, 0.14, mat(GLASS_D), wx, topY + 1.4, bz + 3.02));
  }
  g.add(box(14.2, 0.5, 8.4, mat(GREY_D), 0, topY + 4.5, bz - 1));
  for (let i = -5; i <= 5; i++) g.add(box(0.5, 0.32, 0.3, mat(GREY_L), i * 1.15, topY + 4.15, bz + 3.1));
  g.add(box(6.4, 1.1, 0.5, mat(GREY_L), 0, topY + 4.5, bz + 3.2));
  g.add(box(3.8, 0.6, 0.6, mat(GREY_D), 0, topY + 4.75, bz + 3.25));
  g.add(cyl(0.09, 0.15, 8.6, 6, mat(0xbfc6cc), 0, topY + 5.0, bz - 1));
  g.add(box(4.0, 2.4, 0.08, mat(RED), 2.05, topY + 11.2, bz - 1));

  // ---- modern exhibition wing (right side) ----
  const wingX = 32;
  const wingZ = -8;
  const wingFront = wingZ + 9;
  g.add(box(22, 13.4, 18, mat(0xe3ddd0), wingX, 0.3, wingZ));
  g.add(box(22.3, 1.4, 18.3, mat(0x8f8c82), wingX, 0.3, wingZ));
  g.add(box(22.6, 0.55, 18.6, mat(0xc9c1b0), wingX, 13.7, wingZ));
  g.add(box(18, 8.4, 0.3, curtainWall(5, 2, 1), wingX, 2.6, wingFront + 0.08));
  for (let i = -4; i <= 4; i++) g.add(box(0.45, 11.4, 0.7, mat(0xd3ccbd), wingX + i * 2.15, 1.2, wingFront + 0.22));
  for (const ly of [4.4, 7.2, 10.0]) g.add(box(19.4, 0.34, 0.5, mat(0xd8d2c5), wingX, ly, wingFront + 0.32));
  // glass entrance, stone canopy with side posts, wing sign
  g.add(box(6.0, 3.3, 0.3, mat(0x2f4f63), wingX, 0.4, wingFront + 0.1));
  for (const ox of [-2.0, 0, 2.0]) g.add(box(0.16, 3.0, 0.34, mat(GOLD), wingX + ox, 0.55, wingFront + 0.14));
  g.add(box(20, 0.55, 4.4, mat(0xd8d2c5), wingX, 4.0, wingFront + 2.1));
  for (const ox of [-8.6, 8.6]) g.add(cyl(0.26, 0.3, 3.6, 8, mat(0xe6e0d2), wingX + ox, 0.4, wingFront + 3.7));
  g.add(box(13, 1.35, 0.3, mat(0x27364a), wingX, 11.65, wingFront + 0.25));
  for (let k = -2; k <= 2; k++) g.add(box(1.45, 0.8, 0.36, mat(GOLD), wingX + k * 2.2, 11.92, wingFront + 0.28));
  // side elevation windows and roof skylight
  for (const wz of [-4, -8, -12]) {
    for (const ly of [2.2, 5.4, 8.6]) {
      g.add(box(0.24, 2.2, 1.8, mat(0xd3ccbd), wingX + 11.1, ly, wz));
      g.add(box(0.18, 1.7, 1.3, mat(0x2f4f63), wingX + 11.2, ly + 0.2, wz));
    }
  }
  g.add(box(11, 0.7, 6, curtainWall(4, 1, 1), wingX, 14.1, wingZ - 3));
  g.add(box(4.2, 1.6, 3.2, mat(0xb9b4a6), wingX - 6.5, 14.15, wingZ - 4));
  g.add(box(3.6, 1.3, 2.8, mat(0xb0ab9d), wingX + 6.8, 14.15, wingZ - 4));
  stairs(g, 10, 3, GRANITE, wingX, 0.3, 1.05, wingFront + 0.4, 1, 0.8);
  // warm downlights under the wing canopy
  for (const ox of [-6, -3, 0, 3, 6]) {
    g.add(sphere(0.16, mat(0xffe6a8, { emissive: 0xd9a94e }), wingX + ox, 3.92, wingFront + 2.4, 5, 4));
  }

  // ---- forecourt bronze statue group on a plinth ----
  g.add(box(8.4, 1.2, 4.8, mat(GRANITE_DARK), 0, 0.3, 21));
  g.add(box(7.4, 0.4, 3.8, mat(GRANITE), 0, 1.5, 21));
  g.add(box(5.0, 0.85, 0.2, mat(0x27364a), 0, 0.6, 23.45));
  for (let k = -1; k <= 1; k++) g.add(box(0.75, 0.46, 0.24, mat(GOLD), k * 1.25, 0.8, 23.48));
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.16, 0.9, 6, mat(0x4a4f55), sx * 4.7, 0.3, 18.4));
    g.add(sphere(0.22, mat(GOLD, { emissive: 0x8a6a1e }), sx * 4.7, 1.42, 18.4, 6, 4));
  }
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

  // stone bollards along the forecourt edge (centre left open) and statue spotlights
  for (const i of [-3, -2, -1, 1, 2, 3]) {
    g.add(cyl(0.2, 0.26, 1.0, 8, mat(GRANITE_DARK), i * 4.2, 0.3, 30.5));
    g.add(sphere(0.2, mat(GOLD, { emissive: 0x8a6a1e }), i * 4.2, 1.45, 30.5, 6, 4));
  }
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.16, 0.9, 6, mat(0x4a4f55), sx * 4.7, 0.3, 23.8));
    g.add(sphere(0.22, mat(GOLD, { emissive: 0x8a6a1e }), sx * 4.7, 1.42, 23.8, 6, 4));
  }
  g.add(beam(new THREE.Vector3(0.25, 3.55, 21.1), new THREE.Vector3(1.55, 4.7, 21.1), 0.075, 5, bronzeDark));
  // forecourt planters with flowers
  for (const px of [-26, -13, 13, 26]) {
    g.add(box(6.2, 0.55, 2.2, mat(0xbdb4a0), px, 0.3, 11));
    g.add(box(5.8, 0.45, 1.8, mat(0x557a4d), px, 0.85, 11));
    for (let k = -1; k <= 1; k++) g.add(sphere(0.36, mat(k % 2 ? GOLD : RED), px + k * 1.7, 1.5, 11, 6, 4));
  }
  // trees and lamp posts along the forecourt
  tree(g, -21, 16, 1.0, 0.3);
  tree(g, 19, 16, 1.0, 0.3);
  tree(g, -28, 21, 0.9, 0.3);
  tree(g, -34, 8, 0.85, 0.3);
  tree(g, 38, 14, 0.8, 0.3);
  for (const sx of [-14, 14]) {
    g.add(cyl(0.16, 0.24, 5.6, 8, mat(INK), sx, 0.3, 14));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), sx, 6.3, 14, 8, 6));
    g.add(box(0.7, 2.2, 0.12, mat(RED), sx + 0.48, 3.9, 14));
    g.add(box(0.44, 0.5, 0.16, mat(GOLD), sx + 0.48, 5.3, 14));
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
  for (const [ri, ro, c] of [[21, 24, 0xc9c0ad], [15, 16.2, 0xd3c9b5], [10, 11.4, 0xc9c0ad]] as [number, number, number][]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 36), mat(c));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.42;
    g.add(ring);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strip = box(0.8, 0.05, 9.6, mat(0xd3c9b5), Math.cos(a) * 16.2, 0.43, Math.sin(a) * 16.2);
    strip.rotation.y = -a + Math.PI / 2;
    g.add(strip);
  }
  g.add(box(32, 6.4, 11, mat(0xece6d8), 0, 0.4, 25));
  g.add(box(28, 3.0, 0.3, curtainWall(7, 2, 0), 0, 1.8, 19.45));
  g.add(box(32.6, 0.5, 11.6, mat(0xd6cfc0), 0, 6.8, 25));
  // arched canopy roof: raised centre slab with sloping wings, skylight and LED fascia
  g.add(box(34, 0.5, 9.8, mat(0xf3efe3), 0, 7.15, 24.6));
  g.add(box(18, 0.6, 10.2, mat(0xfaf7ee), 0, 7.55, 25.2));
  for (const sx of [-1, 1]) {
    const wing = box(10, 0.45, 9.6, mat(0xf3efe3), sx * 12.6, 7.35, 24.9);
    wing.rotation.z = sx * -0.16;
    g.add(wing);
  }
  g.add(box(26, 0.25, 5.5, curtainWall(5, 1, 1), 0, 8.1, 26.5));
  const canopyGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  g.add(box(33.6, 0.1, 0.16, canopyGlow, 0, 7.05, 19.8));
  for (const sx of [-1, 1]) g.add(box(0.16, 0.1, 9.6, canopyGlow, sx * 17.05, 7.05, 24.6));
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
  // mirrored ticket kiosk and queue railings
  g.add(box(4.4, 2.9, 3.2, mat(0xece6d8), 19, 0.4, 17.5));
  g.add(box(5.4, 0.4, 4.2, mat(RED), 19, 3.3, 17.5));
  g.add(box(3.0, 1.6, 0.2, mat(0x27364a), 19, 1.2, 15.8));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), 19 + i * 0.8, 1.4, 15.75));
  // two fabric waiting canopies beside the queue railings
  for (const sx of [-1, 1]) {
    const cx = sx * 11.5;
    for (const ox of [-1.5, 1.5]) for (const oz of [-1.2, 1.2]) {
      g.add(cyl(0.07, 0.09, 2.6, 5, mat(0x8a9096), cx + ox, 0.4, 15.4 + oz));
    }
    const roof = box(3.8, 0.22, 3.2, mat(sx > 0 ? 0xc33127 : 0x2f6a58), cx, 3.0, 15.4);
    roof.rotation.z = sx * -0.06;
    g.add(roof);
    g.add(box(3.9, 0.12, 0.16, mat(0xf3efe2), cx, 3.22, 15.4));
  }
  // queue railings in front of the ticket arch
  for (const rz of [16.2, 14.7]) {
    for (let k = -5; k <= 5; k++) g.add(cyl(0.08, 0.08, 1.0, 5, mat(0xc9d1d8), k * 1.1, 0.4, rz));
    g.add(box(11.4, 0.09, 0.09, mat(0xc9d1d8), 0, 1.35, rz));
  }
  // riverside boardwalk on the east side with stone rails and lamps
  g.add(box(10, 0.4, 50, mat(0xd9d0bd), 37.5, 0, 0));
  g.add(box(2.4, 0.22, 22, mat(0xcfc7b6), 31.8, 0.2, 0));
  railing(g, 0.8, 49, 0.4, 42.4, 0, 0.95, WHITE, 2.2);
  for (const bz of [-20, -10, 0, 10, 20]) {
    g.add(cyl(0.14, 0.22, 5.0, 8, mat(INK), 40.8, 0.4, bz));
    g.add(sphere(0.42, mat(GOLD, { emissive: 0x8a6a1e }), 40.8, 5.7, bz, 8, 6));
  }
  for (const bz of [-15, -5, 5, 15]) {
    g.add(box(2.8, 0.18, 0.8, mat(WOOD), 36.6, 0.62, bz));
    for (const lx of [-1.1, 1.1]) g.add(box(0.16, 0.48, 0.7, mat(INK), 36.6 + lx, 0.4, bz));
  }
  // south entrance gateway with name sign and flags
  g.add(box(28, 0.3, 8, mat(0xd9d0bd), 0, 0, 33));
  for (const sx of [-1, 1]) {
    g.add(box(2.4, 8.4, 2.4, mat(0xf3efe3), sx * 9.2, 0.35, 33));
    g.add(box(2.8, 1.2, 2.8, mat(0xd6cfc0), sx * 9.2, 0.35, 33));
    g.add(box(2.8, 0.55, 2.8, mat(0xd6cfc0), sx * 9.2, 8.2, 33));
    g.add(sphere(0.4, mat(GOLD, { emissive: 0x8a6a1e }), sx * 9.2, 9.15, 33, 8, 6));
    g.add(box(3.6, 2.2, 0.08, mat(RED), sx * 9.2 + 1.85, 11.2, 33));
    g.add(cyl(0.08, 0.12, 10.0, 6, mat(0xbfc6cc), sx * 9.2, 1.55, 33));
  }
  g.add(box(20.6, 1.5, 2.6, mat(0xece6d8), 0, 8.3, 33));
  g.add(box(11.5, 1.7, 0.3, mat(0x27364a), 0, 8.2, 34.35));
  for (let i = -2; i <= 2; i++) g.add(box(1.15, 1.05, 0.36, mat(GOLD), i * 2.05, 8.5, 34.4));
  // vertical red banners on the gateway pylons and extra flower beds
  for (const sx of [-1, 1]) {
    g.add(box(1.5, 3.6, 0.12, mat(RED), sx * 9.2, 2.9, 34.28));
    for (let k = 0; k < 3; k++) g.add(box(0.85, 0.62, 0.16, mat(GOLD), sx * 9.2, 3.55 + k * 0.92, 34.3));
    g.add(box(3.4, 0.55, 2.0, mat(0xbdb4a0), sx * 14.5, 0.35, 30.5));
    g.add(box(3.0, 0.45, 1.6, mat(0x557a4d), sx * 14.5, 0.9, 30.5));
    g.add(sphere(0.34, mat(RED), sx * 14.5 - 0.5, 1.5, 30.5, 5, 4));
    g.add(sphere(0.34, mat(GOLD), sx * 14.5 + 0.5, 1.5, 30.5, 5, 4));
  }
  for (const sx of [-1, 1]) {
    g.add(box(3.2, 0.55, 2.2, mat(0xbdb4a0), sx * 5.6, 0.35, 29.5));
    g.add(box(2.8, 0.45, 1.8, mat(0x557a4d), sx * 5.6, 0.9, 29.5));
    g.add(sphere(0.36, mat(RED), sx * 5.6 - 0.6, 1.5, 29.5, 6, 4));
    g.add(sphere(0.36, mat(GOLD), sx * 5.6 + 0.6, 1.5, 29.5, 6, 4));
  }
  // warm ground lights around the plaza edge and floodlights at the footings
  const plazaGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.85 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + Math.PI / 20;
    g.add(sphere(0.22, plazaGlow, Math.cos(a) * 28.8, 0.62, Math.sin(a) * 28.8, 6, 4));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(box(0.7, 0.5, 0.7, mat(0x3a4249), sx * 18, 1.7, sz * 5.2));
    g.add(sphere(0.26, sz > 0 ? bulbWarm : bulbWhite, sx * 18, 2.32, sz * 5.2, 6, 4));
  }
  for (const sz of [-7.7, 7.7]) g.add(sphere(0.36, bulbRed, 0, HUB_Y, sz, 6, 4));
  const hubRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.28, 5, 24), mat(0xc9d1d8));
  hubRing.position.set(0, HUB_Y, 0);
  g.add(hubRing);

  // A-frame supports either side of the wheel plane with concrete footings and ties
  const steel = mat(0xc9d1d8);
  for (const sz of [-5.2, 5.2]) {
    for (const sx of [-1, 1]) {
      g.add(beam(new THREE.Vector3(sx * 18, 1.4, sz), new THREE.Vector3(0, HUB_Y, sz), 1.0, 8, steel));
      g.add(box(4.6, 1.3, 4.0, mat(0xbfb7a6), sx * 18, 0.4, sz));
    }
    for (const y of [26, 52, 66]) {
      const half = 18 * (1 - y / HUB_Y);
      g.add(beam(new THREE.Vector3(-half, y, sz), new THREE.Vector3(half, y, sz), 0.45, 6, steel));
    }
    g.add(beam(new THREE.Vector3(-18, 1.4, sz), new THREE.Vector3(18, 1.4, sz), 0.5, 6, steel));
    // X bracing between the two legs of each A-frame
    const y1 = 28;
    const y2 = 44;
    const h1 = 18 * (1 - y1 / HUB_Y);
    const h2 = 18 * (1 - y2 / HUB_Y);
    for (const sx of [-1, 1]) {
      g.add(beam(new THREE.Vector3(sx * h1, y1, sz), new THREE.Vector3(-sx * h2, y2, sz), 0.26, 5, steel));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(beam(new THREE.Vector3(sx * 18, 1.4, -5.2), new THREE.Vector3(sx * 18, 1.4, 5.2), 0.5, 6, steel));
    g.add(beam(new THREE.Vector3(sx * 12.8, 31, -5.2), new THREE.Vector3(sx * 12.8, 31, 5.2), 0.36, 6, steel));
    const h52 = 18 * (1 - 52 / HUB_Y);
    g.add(beam(new THREE.Vector3(sx * h52, 52, -5.2), new THREE.Vector3(sx * h52, 52, 5.2), 0.3, 6, steel));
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
    const hStar = new THREE.Mesh(starGeometry(1.7, 0.7, 0.16), mat(GOLD));
    hStar.position.set(0, HUB_Y, sz + (sz > 0 ? 0.4 : -0.4));
    if (sz < 0) hStar.rotation.y = Math.PI;
    g.add(hStar);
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
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, -2.4),
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 2.4), 0.26, 5, rimMat,
    ));
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, -1.3),
      new THREE.Vector3(Math.cos(a + 0.09) * R, Math.sin(a + 0.09) * R, 2.4), 0.1, 4, mat(0xc2ccd4),
    ));
  }
  const spokeMat = mat(0xd0d8e0);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0), 0.14, 4, spokeMat,
    ));
    // warm LED dots along the spokes, every third spoke in white
    const spokeBulb = i % 3 === 0 ? bulbWhite : bulbWarm;
    for (const rr of [0.28, 0.5, 0.72]) {
      wheel.add(sphere(0.26, spokeBulb, Math.cos(a) * R * rr, Math.sin(a) * R * rr, 2.7, 5, 4));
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
  const cabinTrimMat = mat(0x3a4249);
  const cabinPostMat = mat(0x5c646c);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const cx = Math.cos(a) * R;
    const cy = Math.sin(a) * R;
    const cabin = new THREE.Group();
    cabin.add(box(4.8, 4.4, 4.2, cabinMats[i % cabinColors.length], 0, -2.2, 0));
    cabin.add(box(4.9, 1.6, 4.3, cabinGlassMat, 0, -1.2, 0));
    // side window strips and corner posts
    for (const sx of [-1, 1]) cabin.add(box(0.14, 1.3, 2.8, cabinGlassMat, sx * 2.47, -1.05, 0));
    for (const sx of [-2.35, 2.35]) for (const sz of [-2.0, 2.0]) {
      cabin.add(box(0.2, 3.1, 0.2, cabinPostMat, sx, -1.7, sz));
    }
    cabin.add(box(5.0, 0.35, 4.4, cabinTrimMat, 0, 2.2, 0));
    cabin.add(box(0.4, 0.9, 0.4, cabinPostMat, 0, 2.55, 0));
    cabin.add(sphere(0.38, bulbWarm, 0, 2.35, 2.25, 6, 4));
    cabin.add(sphere(0.32, bulbWarm, 0, 2.35, -2.25, 6, 4));
    cabin.position.set(cx, cy, 0);
    wheel.add(cabin);
  }
  g.add(wheel);
  g.userData.wheel = wheel;

  // plaza flower urns, benches, info boards and boardwalk railing lights
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const ux = Math.cos(a) * 23.5;
    const uz = Math.sin(a) * 23.5;
    g.add(box(2.0, 0.45, 2.0, mat(0xbdb4a0), ux, 0.42, uz));
    g.add(cyl(0.72, 0.52, 0.9, 10, mat(0xd9d0bd), ux, 0.85, uz));
    g.add(sphere(0.66, mat(0x557a4d), ux, 1.9, uz, 6, 5));
    g.add(sphere(0.26, mat(k % 2 ? GOLD : RED), ux + 0.18, 2.4, uz, 5, 4));
  }
  for (const a of [0.55, Math.PI - 0.55, Math.PI + 0.55, 2 * Math.PI - 0.55]) {
    const bx = Math.cos(a) * 20.5;
    const bz = Math.sin(a) * 20.5;
    const bench = new THREE.Group();
    bench.add(box(2.8, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(2.8, 0.66, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.15, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.15, 0, 0));
    bench.position.set(bx, 0.42, bz);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  for (const sx of [-1, 1]) {
    g.add(box(2.8, 1.5, 0.2, mat(0x27364a), sx * 4.4, 1.7, 31.5));
    for (const k of [-0.75, 0.75]) g.add(box(0.72, 0.6, 0.24, mat(GOLD), sx * 4.4 + k, 2.15, 31.52));
    for (const k of [-1.1, 1.1]) g.add(box(0.16, 1.7, 0.16, mat(0x4a4f55), sx * 4.4 + k, 0.35, 31.5));
  }
  for (let i = 0; i < 12; i++) {
    g.add(sphere(0.16, mat(0xffe6a8, { emissive: 0xd9a94e }), 42.4, 1.55, -22 + i * 4, 5, 4));
  }
  // roof flags on the terminal ends
  for (const sx of [-1, 1]) {
    g.add(cyl(0.08, 0.14, 6.5, 6, mat(0xbfc6cc), sx * 15.5, 7.5, 26.5));
    g.add(box(3.0, 1.9, 0.08, mat(RED), sx * 15.5 + 1.55, 12.4, 26.5));
  }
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
    if (floors >= 2) {
      const vx = cx + (brick ? 2.4 : -2.4);
      g.add(box(0.9, 1.5, 0.9, mat(0x9c9a92), vx, top + 0.9, cz + 1.4));
      g.add(box(1.2, 0.2, 1.2, mat(TILE_DARK), vx, top + 2.4, cz + 1.4));
    }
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
      // upper-floor windows with timber flower boxes
      for (let f = 1; f < floors; f++) {
        const wy = y0 + groundH + (f - 1) * floorH + 0.95;
        shopBox(u, wy, bw - 1.4, 1.5, 0.06, 0x2e3a40);
        shopBox(u, wy - 0.14, bw - 1.05, 0.16, 0.12, WOOD);
        shopBox(u, wy + 0.9, bw - 1.25, 0.18, 0.12, 0xd8d0bd);
        shopBox(u, wy - 0.34, bw - 1.3, 0.26, 0.24, 0x7a5a3a);
        shopBox(u, wy - 0.1, bw - 1.5, 0.2, 0.28, 0x557a4d);
        shopBox(u, wy + 0.04, bw - 1.8, 0.14, 0.31, (b + f) % 2 ? 0xc33127 : 0xe8b84a);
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

  // lantern strings, cloth banners and flower pots along the main lane
  for (const sz of [-4, 3, 10, 17, 24]) {
    g.add(box(9.2, 0.05, 0.05, mat(0x4a2a20), 0, 5.75, sz));
    for (const lx of [-3.2, -1.6, 0, 1.6, 3.2]) lantern(g, lx, 5.35, sz, 0.26);
  }
  for (let i = 0; i < 8; i++) {
    const sx = i % 2 ? 1 : -1;
    const bz = -5.5 + i * 4.2;
    g.add(box(1.1, 0.07, 0.07, mat(0x4a2a20), sx * 4.35, 6.15, bz));
    const cloth = box(0.08, 2.3, 0.72, mat(i % 3 === 0 ? 0x2f6a58 : 0xb23a2c), sx * 4.45, 3.9, bz + 0.36);
    g.add(cloth);
    g.add(box(0.12, 0.5, 0.42, mat(GOLD), sx * 4.48, 5.45, bz + 0.36));
    g.add(sphere(0.28, mat(GOLD), sx * 4.45, 6.15, bz, 6, 4));
  }
  for (const pz of [-6, 1, 8, 15, 22]) {
    for (const sx of [-1, 1]) {
      g.add(cyl(0.42, 0.34, 0.62, 8, mat(0x9c7a52), sx * 4.2, 0.3, pz));
      g.add(sphere(0.5, mat(0x557a4d), sx * 4.2, 1.02, pz, 6, 5));
      g.add(sphere(0.22, mat(pz % 2 ? GOLD : RED), sx * 4.2 + 0.15, 1.34, pz + 0.1, 5, 4));
    }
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
  for (const sx of [-1, 1]) {
    const horn = box(0.6, 1.7, 0.55, mat(0x2f6f5a), sx * 7.9, 13.0, -23.2);
    horn.rotation.z = sx * 0.5;
    g.add(horn);
    g.add(sphere(0.36, mat(GOLD), sx * 7.9 - sx * 0.2, 14.7, -23.2, 6, 5));
  }
  g.add(box(7.0, 1.9, 0.3, mat(GOLD), 0, 7.0, -15.3));
  g.add(box(6.2, 1.3, 0.36, mat(0x27364a), 0, 7.3, -15.27));
  for (let i = -2; i <= 2; i++) g.add(box(0.5, 0.85, 0.4, mat(GOLD), i * 1.05, 7.55, -15.25));
  for (const sx of [-12, -6, 6, 12]) lantern(g, sx, 7.2, -14.2, 0.42);
  // two side halls flanking the main temple hall
  for (const sx of [-1, 1]) {
    g.add(box(9, 5.6, 12, mat(WALL), sx * 24, 0.3, -24.5));
    g.add(box(9.2, 1.2, 12.2, mat(0x8c3a2c), sx * 24, 0.3, -24.5));
    g.add(box(10.6, 2.6, 13.6, mat(TILE), sx * 24, 5.8, -24.5));
    for (let k = -1; k <= 1; k++) {
      g.add(cyl(0.3, 0.34, 5.2, 8, mat(0x8c1f14), sx * 24 + k * 2.8, 0.3, -18.7));
    }
    g.add(box(7, 2.6, 0.24, mat(WOOD_DARK), sx * 24, 1.4, -18.5));
    for (const ly of [2.2, 3.2]) g.add(box(6.4, 0.12, 0.28, mat(GOLD), sx * 24, ly, -18.46));
    g.add(box(4.6, 1.15, 0.24, mat(GOLD), sx * 24, 5.2, -18.4));
    g.add(box(4.0, 0.8, 0.3, mat(0x27364a), sx * 24, 5.36, -18.36));
  }
  // stone lions and couplets at the temple front
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.8, 1.6, mat(GRANITE_DARK), sx * 6.4, 0.3, -12.6));
    g.add(box(0.95, 1.35, 1.1, mat(GRANITE), sx * 6.4, 1.1, -12.6));
    g.add(sphere(0.5, mat(GRANITE), sx * 6.4, 2.72, -12.5, 8, 6));
    g.add(box(0.5, 3.4, 0.2, mat(0x27364a), sx * 5.0, 3.5, -15.42));
    for (let k = 0; k < 5; k++) g.add(box(0.3, 0.42, 0.24, mat(GOLD), sx * 5.0, 3.78 + k * 0.58, -15.38));
  }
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

  // old stone well in the west back lane
  g.add(cyl(1.05, 1.1, 0.85, 10, mat(GRANITE_DARK), -18.6, 0.3, 27));
  g.add(cyl(0.82, 0.82, 0.12, 10, mat(0x3f5a66), -18.6, 1.05, 27));
  for (const lz of [-0.8, 0.8]) g.add(box(0.22, 2.4, 0.22, mat(WOOD_DARK), -18.6, 0.3, 27 + lz));
  g.add(box(0.28, 0.24, 2.1, mat(WOOD_DARK), -18.6, 2.6, 27));
  g.add(box(0.7, 0.5, 0.7, mat(0xcfc7b6), 18.6, 0.3, 27));

  // lane benches and temple forecourt flower urns
  for (const [bx, bz, side] of [[-3.7, -2.2, 1], [3.7, 4.8, -1], [-3.7, 12, 1], [3.7, 19, -1]] as [number, number, number][]) {
    g.add(box(0.62, 0.16, 2.2, mat(WOOD), bx, 0.85, bz));
    g.add(box(0.16, 0.75, 2.2, mat(WOOD), bx + side * 0.26, 0.95, bz));
    for (const lz of [-0.85, 0.85]) g.add(box(0.5, 0.5, 0.16, mat(INK), bx, 0.4, bz + lz));
  }
  for (const sx of [-1, 1]) {
    g.add(box(2.2, 0.6, 2.2, mat(0xcfc7b6), sx * 10.5, 0.3, -12.5));
    g.add(cyl(0.7, 0.5, 0.9, 10, mat(0x8c7a5c), sx * 10.5, 0.9, -12.5));
    g.add(sphere(0.62, mat(0x557a4d), sx * 10.5, 1.9, -12.5, 6, 5));
    g.add(sphere(0.24, mat(RED), sx * 10.5 + 0.2, 2.35, -12.4, 5, 4));
  }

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
  // entrance plaque and couplet boards above the door
  g.add(box(3.8, 1.25, 0.26, mat(GOLD), 0, baseY + 4.05, 6.55));
  g.add(box(3.2, 0.82, 0.32, mat(0x27364a), 0, baseY + 4.25, 6.58));
  for (let k = -1; k <= 1; k++) g.add(box(0.55, 0.58, 0.36, mat(GOLD), k * 0.95, baseY + 4.38, 6.62));
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 2.5, 0.2, mat(0x27364a), sx * 2.15, baseY + 0.9, 6.58));
    for (let k = 0; k < 4; k++) g.add(box(0.3, 0.36, 0.24, mat(GOLD), sx * 2.15, baseY + 1.2 + k * 0.5, 6.62));
  }
  const colR = 9.1;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + Math.PI / 16;
    g.add(cyl(0.3, 0.36, groundH, 8, mat(RED_POST), Math.cos(a) * colR, baseY, Math.sin(a) * colR));
  }
  g.add(cyl(9.4, 9.4, 0.55, 8, mat(RED_DARK), 0, baseY + groundH - 0.85, 0));
  // red lanterns hanging between the veranda columns
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    lantern(g, Math.cos(a) * 8.7, baseY + groundH - 1.1, Math.sin(a) * 8.7, 0.36);
  }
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
    const trim = new THREE.Mesh(new THREE.CylinderGeometry((r + 3.42) * 1.01, (r + 3.42) * 1.01, 0.12, 8, 1, true), roofMat(GOLD));
    trim.position.y = roof.position.y + 0.04;
    g.add(trim);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const cx = Math.cos(a) * (r + 3.25);
      const cz = Math.sin(a) * (r + 3.25);
      g.add(sphere(0.2, mat(GOLD), cx, y + h + 0.0, cz, 5, 4));
      g.add(cyl(0.05, 0.07, 0.42, 5, mat(ROOF_TILE_DARK), cx, y + h - 0.55, cz));
      g.add(sphere(0.13, mat(GOLD), cx, y + h - 0.62, cz, 5, 4));
    }
    y += h + 0.15 + 0.95;
  });

  // top roof + gilded finial (相轮 + 葫芦刹)
  const crown = radialRoof(8, 5.0, 0.35, 2.1, TILE, { lift: 1.3, curve: 1.15 });
  crown.position.y = y;
  g.add(crown);
  const crownTrim = new THREE.Mesh(new THREE.CylinderGeometry(5.02 * 1.01, 5.02 * 1.01, 0.12, 8, 1, true), roofMat(GOLD));
  crownTrim.position.y = crown.position.y + 0.04;
  g.add(crownTrim);
  g.add(cyl(0.7, 0.95, 0.55, 8, mat(GOLD), 0, y + 2.3, 0));
  g.add(cyl(0.16, 0.34, 3.9, 8, mat(GOLD), 0, y + 2.7, 0));
  for (const [ry, rr] of [[3.2, 0.52], [3.8, 0.44], [4.4, 0.36]] as [number, number][]) {
    g.add(cyl(rr, rr, 0.16, 8, mat(GOLD), 0, y + ry, 0));
  }
  g.add(sphere(0.72, mat(GOLD), 0, y + 5.5, 0, 10, 8));
  g.add(sphere(0.46, mat(GOLD), 0, y + 6.35, 0, 8, 6));
  g.add(cyl(0.02, 0.16, 2.8, 6, mat(GOLD), 0, y + 6.9, 0));
  // four thin chains anchoring the finial to the crown roof corners
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    g.add(beam(new THREE.Vector3(0, y + 4.3, 0), new THREE.Vector3(Math.cos(a) * 4.6, y + 1.05, Math.sin(a) * 4.6), 0.03, 4, mat(GOLD)));
  }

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
  // stone lanterns, planters, trees around the plaza
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * 19.5;
    const pz = Math.sin(a) * 19.5;
    g.add(box(0.95, 0.5, 0.95, mat(GRANITE_DARK), px, 0.35, pz));
    g.add(cyl(0.24, 0.3, 1.3, 6, mat(GRANITE), px, 0.85, pz));
    g.add(box(0.9, 0.65, 0.9, mat(GRANITE), px, 2.15, pz));
    const lr = hipRoof(1.55, 1.55, 0.55, TILE_DARK, { ridge: false, cornerLift: 0.18 });
    lr.position.set(px, 2.8, pz);
    g.add(lr);
  }
  for (const [px, pz] of [[-21.5, 0], [21.5, 0], [-15.2, -15.2], [15.2, -15.2], [-15.2, 15.2], [15.2, 15.2]] as [number, number][]) {
    const planter = new THREE.Group();
    planter.add(box(3.4, 0.6, 1.7, mat(0xb9b09c), 0, 0.35, 0));
    planter.add(box(3.0, 0.45, 1.3, mat(0x557a4d), 0, 0.95, 0));
    for (let k = -1; k <= 1; k++) planter.add(sphere(0.36, mat(k % 2 ? GOLD : RED), k * 0.9, 1.52, 0, 6, 4));
    planter.position.set(px, 0, pz);
    planter.rotation.y = Math.atan2(pz, px) + Math.PI / 2;
    g.add(planter);
  }
  for (const [ri, ro] of [[14.6, 15.4], [23.2, 24.0]] as [number, number][]) {
    const rg = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 40), mat(0xc9c0ad));
    rg.rotation.x = -Math.PI / 2;
    rg.position.y = 0.36;
    g.add(rg);
  }
  for (const sx of [-1, 1]) {
    g.add(cyl(0.1, 0.16, 9.5, 6, mat(0xbfc6cc), sx * 22.5, 0.35, 22));
    g.add(box(3.4, 2.1, 0.08, mat(RED), sx * 22.5 + 1.75, 7.8, 22));
    g.add(sphere(0.2, mat(GOLD), sx * 22.5, 9.95, 22, 6, 4));
  }
  for (const [bx, bz, ry] of [[-22, 7, Math.PI / 2], [22, 7, Math.PI / 2], [0, -24, 0], [-22, -7, -Math.PI / 2], [22, -7, -Math.PI / 2]] as [number, number, number][]) {
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.2, 0.9, mat(WOOD), 0, 0.62, 0));
    bench.add(box(3.0, 0.75, 0.16, mat(WOOD), 0, 0.82, -0.42));
    for (const lx of [-1.25, 1.25]) bench.add(box(0.18, 0.55, 0.8, mat(INK), lx, 0.35, 0));
    bench.position.set(bx, 0, bz);
    bench.rotation.y = ry;
    g.add(bench);
  }
  tree(g, -17, 10, 0.9, 0.35);
  tree(g, 17, 10, 0.9, 0.35);
  tree(g, -20, -12, 0.8, 0.35);
  tree(g, 20, -12, 0.8, 0.35);
  tree(g, -9, -22, 0.78, 0.35);
  tree(g, 9, -22, 0.78, 0.35);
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
  // shared podium mall (4-storey glass base with stone piers, floor bands and roof garden)
  g.add(box(64, 18, 44, curtainWall(15, 4, 1), 0, 0.4, -2));
  for (let i = -4; i <= 4; i++) {
    g.add(box(1.8, 18.2, 1.6, mat(0xd6cebb), i * 7.2, 0.4, 19.6));
  }
  for (let i = 0; i < 8; i++) {
    g.add(box(0.36, 18.0, 1.0, mat(0xb9a98c), -25.2 + i * 7.2, 0.4, 20.05));
  }
  for (const by of [5.0, 9.4, 13.8]) {
    g.add(box(64.4, 0.5, 0.6, mat(0xbdb4a2), 0, by, 20.1));
    g.add(box(0.6, 0.5, 44.4, mat(0xbdb4a2), -32.05, by, -2));
    g.add(box(0.6, 0.5, 44.4, mat(0xbdb4a2), 32.05, by, -2));
  }
  g.add(box(66, 1.1, 46, mat(0xbdb4a2), 0, 18.4, -2));
  g.add(box(60, 0.8, 40, mat(0x8e9aa2), 0, 19.5, -2));
  // podium roof parapet
  g.add(box(66, 0.6, 0.4, mat(0xc6c0b2), 0, 19.5, 20.9));
  g.add(box(0.4, 0.6, 45, mat(0xc6c0b2), -32.7, 19.5, -2));
  g.add(box(0.4, 0.6, 45, mat(0xc6c0b2), 32.7, 19.5, -2));
  // podium roof gardens and glass skylights
  for (const sx of [-1, 1]) {
    g.add(box(10, 0.55, 32, mat(0x557a4d), sx * 24.5, 19.5, -2));
    g.add(box(22, 0.45, 6.5, curtainWall(4, 1, 0), sx * 10.8, 20.3, 6));
    for (const bz of [-12, -2, 8]) {
      g.add(sphere(1.1, mat(0x4f7449), sx * 24.5, 20.8, bz, 6, 5));
    }
  }
  // entrance canopy and jade sign
  g.add(box(26, 1.0, 7, mat(GOLD), 0, 8.2, 22.6));
  g.add(box(26.2, 0.16, 0.22, crownGlow, 0, 8.06, 26.15));
  for (const sx of [-1, 1]) g.add(box(0.22, 0.16, 6.6, crownGlow, sx * 13.08, 8.06, 22.6));
  g.add(box(20, 4.4, 0.4, mat(0x2f4f63), 0, 2.6, 20.05));
  g.add(box(11, 2.2, 0.4, mat(0x27364a), 0, 12.4, 20.3));
  for (let i = -2; i <= 2; i++) g.add(box(0.9, 1.1, 0.45, mat(GOLD), i * 1.9, 12.9, 20.34));
  g.add(box(18, 1.5, 0.3, mat(0x27364a), 0, 6.1, 19.75));
  for (let i = -3; i <= 3; i++) g.add(box(1.2, 0.85, 0.36, mat(0xffe2a0, { emissive: 0xd9a94e }), i * 2.1, 6.42, 19.72));
  stairs(g, 24, 4, 0xd9d0be, 0, 0.4, 2.0, 24.5, 1, 0.8);
  // podium shop sign boxes, red entrance carpet and canopy downlights
  for (const sx of [-1, 1]) {
    g.add(box(7.2, 1.4, 0.22, mat(0xd6cebb), sx * 19.5, 3.82, 20.3));
    g.add(box(6.4, 1.3, 0.3, mat(0x27364a), sx * 19.5, 3.9, 20.38));
    for (let k = -1; k <= 1; k++) g.add(box(1.1, 0.75, 0.34, mat(sx > 0 ? 0xffe2a0 : GOLD), sx * 19.5 + k * 1.7, 4.15, 20.4));
  }
  g.add(box(8, 0.05, 4.2, mat(0x9c3a2c), 0, 2.0, 22.3));
  for (let k = -2; k <= 2; k++) g.add(sphere(0.22, crownGlow, k * 4.5, 8.0, 24.5, 6, 4));

  // two 303 m towers (real Greenland Central Plaza: 303 m, 59 floors)
  for (const sx of [-1, 1]) {
    const tx = sx * 15.2;
    const glass = curtainWall(8, 60, 0);
    const tz = -2;
    // shaft (19 m square floor plate, 12 m apart so the twin silhouette reads)
    g.add(box(19, 239.6, 19, glass, tx, 18.4, tz));
    // glazed lobby collar at podium-roof level
    g.add(box(21.2, 2.4, 21.2, curtainWall(8, 1, 1), tx, 20.3, tz));
    g.add(box(22, 0.5, 22, mat(0xc6d0d6), tx, 22.7, tz));
    // corner + face fins
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(1.2, 239.6, 1.2, mat(0xb9c4cc), tx + fx * 9.0, 18.4, tz + fz * 9.0));
    }
    for (const fx of [-1, 1]) for (const off of [-4.4, 0, 4.4]) {
      g.add(box(0.5, 239.6, 0.65, mat(0xb9c4cc), tx + fx * 9.3, 18.4, tz + off));
      g.add(box(0.65, 239.6, 0.5, mat(0xb9c4cc), tx + off, 18.4, tz + fx * 9.3));
    }
    // horizontal spandrel bands and full-height corner LED strips
    for (const by of [34, 48, 104, 118, 164, 178, 214, 228]) {
      g.add(box(19.3, 0.9, 19.3, mat(0xa6b4bd), tx, by, tz));
    }
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(0.18, 212, 0.18, shaftGlow, tx + fx * 9.56, 21, tz + fz * 9.56));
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
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(cyl(0.06, 0.18, 4.2, 5, mat(0xb9c4cc), tx + fx * 4.4, 284.7, tz + fz * 4.4));
      g.add(sphere(0.16, crownGlow, tx + fx * 4.4, 289.0, tz + fz * 4.4, 5, 4));
    }
    // illuminated vertical logo blocks on the front facade
    g.add(box(1.9, 10.8, 0.28, mat(0x27364a), tx, 58, tz + 9.78));
    for (let k = 0; k < 5; k++) g.add(box(1.15, 1.6, 0.32, shaftGlow, tx, 59.3 + k * 1.95, tz + 9.8));
    // vertical warm strips on the upper shaft corners
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(0.34, 26, 0.34, shaftGlow, tx + fx * 9.3, 232, tz + fz * 9.3));
    }
    // mast and lit beacon to 303 m
    g.add(box(3.0, 5.0, 3.0, mat(0xb9c4cc), tx, 284.7, tz));
    g.add(cyl(0.22, 0.95, 13.3, 6, mat(0xd2dae0), tx, 289.7, tz));
    g.add(sphere(0.65, mat(RED, { emissive: 0x8c1f14 }), tx, 303.0, tz, 8, 6));
  }
  // plaza paving lines, bollards, planters, lamp posts and trees
  for (let i = -3; i <= 3; i++) g.add(box(0.2, 0.04, 54, mat(0xcdc5b5), i * 11, 0.4, 0));
  for (const pz of [-21, -6, 9, 22]) g.add(box(86, 0.04, 0.2, mat(0xcdc5b5), 0, 0.4, pz));
  for (let i = -5; i <= 5; i++) {
    if (Math.abs(i) === 2) continue;
    g.add(cyl(0.22, 0.28, 0.95, 8, mat(0xb9b09c), i * 6, 0.4, 28.6));
    g.add(sphere(0.22, crownGlow, i * 6, 1.55, 28.6, 6, 4));
  }
  for (const sx of [-1, 1]) {
    for (const pz of [-14, 0, 14]) {
      g.add(box(4.6, 0.55, 8.5, mat(0xbdb4a0), sx * 39, 0.4, pz));
      g.add(box(4.0, 0.5, 7.8, mat(0x557a4d), sx * 39, 0.85, pz));
      for (let k = -2; k <= 2; k++) g.add(sphere(0.36, mat(k % 2 ? GOLD : RED), sx * 39, 1.5, pz + k * 1.5, 6, 4));
    }
    // reflecting pools, twin flagpoles and benches beside the entrance stairs
    g.add(box(10.2, 0.42, 4.4, mat(0xd9d0bd), sx * 23, 0.4, 26));
    g.add(box(9.4, 0.18, 3.6, mat(0x6fa6c8), sx * 23, 0.68, 26));
    for (const px of [14.2, 15.8]) {
      g.add(cyl(0.1, 0.16, 9.0, 6, mat(0xbfc6cc), sx * px, 0.4, 27.2));
      g.add(box(3.2, 1.7, 0.08, mat(RED), sx * px + 1.55 * sx, 6.2, 27.2));
    }
    for (const pz of [8, 19]) {
      g.add(box(3.0, 0.18, 0.9, mat(WOOD), sx * 31, 0.95, pz));
      for (const lx of [-1.2, 1.2]) g.add(box(0.16, 0.55, 0.75, mat(INK), sx * 31 + lx, 0.4, pz));
    }
  }
  for (const lx of [-36, -28, -20, 20, 28, 36]) {
    g.add(cyl(0.16, 0.24, 4.8, 8, mat(INK), lx, 0.4, 19));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.5, 19, 8, 6));
    if (Math.abs(lx) <= 30) {
      g.add(box(0.72, 2.4, 0.12, mat(RED), lx + 0.55, 3.3, 19));
      g.add(box(0.46, 0.6, 0.16, mat(GOLD), lx + 0.55, 4.9, 19));
    }
  }
  // bronze urns flanking the entrance stairs
  for (const sx of [-1, 1]) {
    g.add(box(1.6, 1.0, 1.6, mat(0xbfb7a6), sx * 14.8, 0.4, 26.5));
    g.add(cyl(0.62, 0.42, 0.9, 10, mat(GOLD), sx * 14.8, 1.4, 26.5));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x8a6a1e }), sx * 14.8, 2.3, 26.5, 8, 6));
  }
  for (const [tx, tz] of [[-34, 25], [-26, 25], [26, 25], [34, 25], [-42, 25], [42, 25],
    [-42, -25], [42, -25], [-20, 27], [20, 27]] as [number, number][]) {
    tree(g, tx, tz, 0.8, 0.4);
  }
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
  for (let i = -4; i <= 4; i++) g.add(box(0.18, 0.03, 62, mat(0xcbc4b7), i * 9.5, 0.355, 0));
  for (let j = -3; j <= 3; j++) g.add(box(86, 0.03, 0.18, mat(0xcbc4b7), 0, 0.355, j * 9.5));
  g.add(box(76, 0.3, 54, mat(0xcfc8ba), 0, 0.35, -2));
  g.add(box(70, 4.8, 46, mat(DARK), 0, 0.65, -4));
  // twin reflecting pools flanking the front stairs
  for (const sx of [-1, 1]) {
    g.add(box(13.6, 0.42, 4.9, mat(0xd9d0bd), sx * 23, 0.35, 27.5));
    g.add(box(12.4, 0.18, 3.7, mat(0x6fa6c8), sx * 23, 0.66, 27.5));
    for (const k of [-1, 0, 1]) g.add(cyl(0.14, 0.2, 0.5, 6, mat(0x5e6468), sx * 23 + k * 3.4, 0.78, 27.5));
    for (const k of [-1, 1]) g.add(sphere(0.2, mat(0xffe6a8, { emissive: 0xd9a94e }), sx * 23 + k * 5.4, 0.95, 27.5, 6, 4));
  }
  // rear service stairs
  stairs(g, 20, 6, 0xcfc8ba, 0, 0.4, 5.45, -26.5, -1, 0.75);
  // podium glazing band and bronze entrance portal
  g.add(box(64, 3.2, 0.4, curtainWall(14, 2, 1), 0, 1.4, 19.1));
  g.add(box(13, 4.4, 1.0, mat(0x6b5a3c), 0, 0.65, 19.6));
  g.add(box(10.5, 3.8, 0.4, mat(0x1f252a), 0, 0.9, 20.15));
  // glazed entrance doors with bronze mullions and lamps
  g.add(box(8.6, 3.2, 0.24, mat(0xa8c8dd, { emissive: 0x3a5668, emissiveIntensity: 0.5 }), 0, 1.15, 20.36));
  for (const mx of [-3.2, -1.6, 0, 1.6, 3.2]) g.add(box(0.22, 3.25, 0.34, mat(0x6b5a3c), mx, 1.1, 20.4));
  g.add(box(8.9, 0.22, 0.36, mat(GOLD), 0, 1.0, 20.42));
  for (const sx of [-1, 1]) {
    g.add(cyl(0.36, 0.42, 4.2, 10, mat(0x6b5a3c), sx * 6.2, 0.65, 20.0));
    g.add(box(1.1, 0.35, 1.1, mat(0x6b5a3c), sx * 6.2, 0.65, 20.0));
    g.add(box(1.1, 0.35, 1.1, mat(0x6b5a3c), sx * 6.2, 4.65, 20.0));
    g.add(sphere(0.28, mat(0xffe6a8, { emissive: 0xd9a94e }), sx * 8.4, 4.1, 19.9, 6, 4));
  }
  g.add(box(13.4, 0.4, 1.4, mat(GOLD), 0, 5.0, 19.7));
  // warm LED strip along the podium top edge
  const edgeGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  g.add(box(70.05, 0.14, 0.2, edgeGlow, 0, 5.12, 19.03));
  g.add(box(0.2, 0.14, 46.05, edgeGlow, -35.03, 5.12, -4));
  g.add(box(0.2, 0.14, 46.05, edgeGlow, 35.03, 5.12, -4));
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
  // stone corner posts framing the box
  for (const sx of [-1, 1]) for (const fz of [-1, 1]) {
    g.add(box(1.0, mh + 0.2, 1.0, mat(0xe2dccd), sx * (mw / 2 - 0.5), baseY, mz + fz * (md / 2 - 0.5)));
  }
  // ground-level glass band wrapping front and sides
  g.add(box(mw - 6, 2.6, 0.35, curtainWall(14, 1, 1), 0, baseY + 0.6, frontZ + 0.16));
  g.add(box(0.35, 2.6, md - 8, curtainWall(12, 1, 1), mw / 2 + 0.16, baseY + 0.6, mz));
  g.add(box(0.35, 2.6, md - 8, curtainWall(12, 1, 1), -mw / 2 - 0.16, baseY + 0.6, mz));
  // horizontal floor-joint bands between the fins and LED wall-wash strips
  for (const by of [5.2, 10.2, 15.2, 20.2]) {
    g.add(box(mw + 0.2, 0.24, 0.42, mat(0xd6d0c2), 0, baseY + by, frontZ + 0.12));
    g.add(box(mw + 0.2, 0.24, 0.42, mat(0xd6d0c2), 0, baseY + by, mz - md / 2 - 0.12));
  }
  const finGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.75 });
  g.add(box(mw - 2, 0.1, 0.16, finGlow, 0, baseY + 0.28, frontZ + 0.38));
  g.add(box(mw + 0.3, 0.1, 0.16, finGlow, 0, baseY + mh + 0.68, frontZ + 0.26));
  g.add(box(0.16, 0.1, md + 0.3, finGlow, -mw / 2 - 0.26, baseY + mh + 0.68, mz));
  g.add(box(0.16, 0.1, md + 0.3, finGlow, mw / 2 + 0.26, baseY + mh + 0.68, mz));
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
  // roof: parapet, frame and glazed inner courtyard (回字中庭), mechanical boxes
  g.add(box(mw + 0.4, 1.0, md + 0.4, mat(0xe0dacb), 0, baseY + mh - 0.2, mz));
  const roofY = baseY + mh + 0.8;
  g.add(box(26, 0.5, 16, mat(0xc9c3b6), 0, roofY, mz - 2));
  g.add(box(22, 0.5, 12, curtainWall(6, 2, 0), 0, roofY + 0.45, mz - 2));
  for (const bz of [-5.6, 5.6]) g.add(box(21, 0.18, 0.3, mat(0x2d3338), 0, roofY + 0.95, mz - 2 + bz));
  for (const bx of [-7.2, -2.4, 2.4, 7.2]) g.add(box(0.3, 0.18, 11, mat(0x2d3338), bx, roofY + 0.95, mz - 2));
  g.add(box(10, 2.2, 6, mat(0xb9b4a6), -18, baseY + mh + 0.6, mz - 8));
  g.add(box(8, 1.8, 5, mat(0xb0ab9d), 17, baseY + mh + 0.6, mz - 8));
  // rooftop photovoltaic arrays on tilted racks above the parapet
  for (const px of [-22, -8, 8, 22]) {
    const panel = box(10.5, 0.16, 5.2, mat(0x2b4d63), px, baseY + mh + 1.1, mz + 8.4);
    panel.rotation.x = -0.26;
    g.add(panel);
    g.add(box(1.2, 0.5, 4.8, mat(0x8f9aa2), px, baseY + mh + 0.78, mz + 8.4));
  }
  // vertical glazed stair cores on both side elevations
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 17, 5, curtainWall(2, 6, 0), sx * (mw / 2 + 0.55), baseY + 3.4, mz - 1));
    for (const fz of [-3.7, 1.7]) g.add(box(0.66, 17.6, 0.32, mat(0x8a6a3a), sx * (mw / 2 + 0.6), baseY + 3.1, mz - 1 + fz));
    for (const fy of [2.9, 20.2]) g.add(box(0.66, 0.32, 5.6, mat(0x8a6a3a), sx * (mw / 2 + 0.6), baseY + fy, mz - 1));
  }
  // museum sign above entrance (six characters)
  g.add(box(18.4, 2.4, 0.5, mat(0x27364a), 0, baseY - 0.2, frontZ + 1.1));
  for (let i = -2.5; i <= 2.5; i += 1) g.add(box(1.8, 1.4, 0.55, mat(GOLD), i * 2.75, baseY + 0.3, frontZ + 1.15));
  // side entrance canopy
  g.add(box(10, 0.35, 5, mat(0x5b5f63), 27, baseY - 0.3, 16.5));
  for (const px of [23.5, 30.5]) g.add(cyl(0.22, 0.26, 4.9, 8, mat(0x5b5f63), px, 0.65, 18.6));

  // bronze relief pylons flanking the front staircase
  for (const sx of [-1, 1]) {
    g.add(box(1.5, 3.8, 1.2, mat(GRANITE_DARK), sx * 16.8, 0.35, 22.5));
    g.add(box(1.1, 2.5, 0.2, mat(0x8a6a3a), sx * 16.8, 1.0, 23.14));
    for (let k = 0; k < 3; k++) g.add(box(0.72, 0.5, 0.24, mat(GOLD), sx * 16.8, 1.3 + k * 0.72, 23.16));
  }
  // bronze ding sculpture on the front plaza (museum emblem)
  const dingZ = 28.5;
  g.add(box(8.6, 0.25, 8.6, mat(0xcfc7b6), 0, 0.35, dingZ));
  g.add(box(6.5, 0.7, 6.5, mat(GRANITE_DARK), 0, 0.35, dingZ));
  for (const a of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
    g.add(cyl(0.34, 0.42, 1.9, 8, mat(BRONZE), Math.cos(a) * 1.5, 1.05, dingZ + Math.sin(a) * 1.5));
    g.add(cyl(0.46, 0.46, 0.22, 8, mat(0x6f5530), Math.cos(a) * 1.5, 1.55, dingZ + Math.sin(a) * 1.5));
  }
  g.add(cyl(2.4, 1.8, 3.0, 12, mat(0x7d6036), 0, 2.55, dingZ));
  // taotie-style band and studs around the belly
  g.add(cyl(2.46, 2.46, 0.5, 12, mat(0x8a6a3a), 0, 3.55, dingZ));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(sphere(0.16, mat(0xd6b46a), Math.cos(a) * 2.48, 4.15, dingZ + Math.sin(a) * 2.48, 5, 4));
  }
  g.add(cyl(2.55, 2.55, 0.35, 12, mat(BRONZE), 0, 5.55, dingZ));
  g.add(cyl(0.95, 1.6, 1.0, 10, mat(0x6f5530), 0, 5.9, dingZ));
  for (const sx of [-2.0, 2.0]) g.add(box(0.4, 1.7, 0.9, mat(BRONZE), sx, 5.85, dingZ));
  // bronze ding caption stele
  g.add(box(1.6, 1.1, 0.28, mat(0x4a4f55), 5.4, 0.9, dingZ + 1.2));
  g.add(box(1.3, 0.26, 0.32, mat(0x27364a), 5.4, 1.35, dingZ + 1.21));
  for (let k = -1; k <= 1; k++) g.add(box(0.24, 0.32, 0.34, mat(GOLD), 5.4 + k * 0.36, 1.62, dingZ + 1.22));
  g.add(cyl(0.12, 0.16, 0.6, 6, mat(0x4a4f55), 5.4, 0.35, dingZ + 1.2));
  // entrance queue stanchions on the podium landing
  for (const qz of [16.2, 17.4]) {
    for (let k = -3; k <= 3; k++) {
      g.add(cyl(0.06, 0.08, 0.95, 6, mat(GOLD), k * 1.9, baseY, qz));
      g.add(sphere(0.11, mat(GOLD), k * 1.9, baseY + 1.05, qz, 6, 4));
    }
    g.add(box(11.4, 0.05, 0.05, mat(0xb23a2c), 0, baseY + 0.72, qz));
  }
  // flagpoles, trees, lamps
  for (const fx of [-32, -27, 27, 32]) {
    g.add(cyl(0.1, 0.16, 12, 6, mat(0xbfc6cc), fx, 0.35, 22));
    g.add(box(4.0, 2.4, 0.08, mat(RED), fx + 2.05, 9.8, 22));
  }
  for (const [tx, tz] of [[-38, 18], [38, 18], [-38, 4], [38, 4], [-24, 30], [24, 30],
    [-41, -14], [41, -14], [-41, 10], [41, 10], [-30, -29], [-10, -29], [10, -29], [30, -29]] as [number, number][]) {
    tree(g, tx, tz, 0.9, 0.35);
  }
  // low hedges along the back and side edges of the plaza with flower dots
  g.add(box(62, 0.75, 1.1, mat(0x557a4d), 0, 0.35, -30.2));
  for (let k = -6; k <= 6; k++) g.add(sphere(0.22, mat(k % 2 ? RED : GOLD), k * 4.8, 1.25, -30.2, 5, 4));
  for (const sx of [-1, 1]) {
    g.add(box(1.1, 0.75, 46, mat(0x557a4d), sx * 42.8, 0.35, -2));
    for (let k = -3; k <= 3; k++) g.add(sphere(0.22, mat(k % 2 ? GOLD : RED), sx * 42.8, 1.25, -2 + k * 6.2, 5, 4));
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

  // plaza paving grid and podium
  g.add(box(84, 0.35, 56, mat(0xd9d1c0), 0, 0, 0));
  for (let i = -6; i <= 6; i++) g.add(box(0.16, 0.03, 54, mat(0xcbc4b6), i * 6, 0.355, 0));
  for (let j = -3; j <= 3; j++) g.add(box(82, 0.03, 0.16, mat(0xcbc4b6), 0, 0.355, j * 7));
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
  for (let i = -12; i <= 12; i++) g.add(box(0.62, 0.42, 0.42, mat(STONE_L), i * 1.45, baseY + 13.5, frontZ + 1.92));
  // entrance landing with stair balustrades and stone urns
  g.add(box(18, 0.9, 2.2, mat(GRANITE), 0, baseY, frontZ + 2.2));
  stairs(g, 18, 3, GRANITE, 0, baseY, baseY + 0.9, frontZ + 3.2, 1, 0.9);
  for (const sx of [-1, 1]) {
    g.add(box(0.32, 1.0, 3.4, mat(GRANITE), sx * 9.25, 0.35, frontZ + 2.1));
    g.add(box(1.2, 1.1, 1.2, mat(GRANITE_DARK), sx * 9.8, 0.35, frontZ + 3.8));
    g.add(cyl(0.55, 0.4, 0.8, 8, mat(GRANITE), sx * 9.8, 1.45, frontZ + 3.8));
    g.add(sphere(0.55, mat(GOLD, { emissive: 0x8a6a1e }), sx * 9.8, 2.45, frontZ + 3.8, 6, 5));
  }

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

  // rooftop flagpoles on the side wings
  for (const sx of [-1, 1]) {
    g.add(cyl(0.1, 0.16, 8.0, 6, mat(0xbfc6cc), sx * 37, baseY + 11.5, -8));
    g.add(box(3.2, 2.0, 0.08, mat(RED), sx * 37 + 1.65, baseY + 17.4, -8));
  }

  // flanking square pylons with red-brown lantern pavilions
  for (const sx of [-1, 1]) {
    const px = sx * 25.5;
    const pz = frontZ - 1.2;
    g.add(box(5.2, 20.5, 5.2, mat(STONE_W), px, baseY, pz));
    g.add(box(5.6, 2.2, 5.6, mat(BROWN), px, baseY, pz));
    g.add(box(5.8, 0.6, 5.8, mat(STONE_L), px, baseY + 19.6, pz));
    // vertical grooves, stone collars and red pennant on the pylon front
    for (const gx of [-1.4, 1.4]) g.add(box(0.35, 17.0, 0.22, mat(STONE_D), px + gx, baseY + 2.4, pz + 2.62));
    for (const cy of [6.8, 12.2, 17.4]) g.add(box(5.5, 0.4, 5.5, mat(STONE_D), px, baseY + cy, pz));
    g.add(box(3.2, 1.1, 0.2, mat(RED), px, baseY + 2.5, pz + 2.63));
    for (let k = -1; k <= 1; k++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), px + k * 0.85, baseY + 2.75, pz + 2.66));
    const pStar = new THREE.Mesh(starGeometry(0.7, 0.3, 0.14), mat(GOLD));
    pStar.position.set(px, baseY + 21.8, pz + 1.86);
    g.add(pStar);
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
    if (Math.abs(i) <= 5) g.add(sphere(0.5, mat(0xf2c14e), i * 2.0 + 1.0, iconY + 1.4, frontZ - 2.38, 6, 5));
  }
  for (const sx of [-1, 1]) {
    const stalk = box(0.5, 3.2, 0.4, mat(0xe0b03f), sx * 4.4, iconY - 1.4, frontZ - 1.45);
    stalk.rotation.z = sx * -0.3;
    g.add(stalk);
  }
  const discY = iconY + 4.3;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ray = box(0.62, 1.5, 0.4, mat(i % 2 ? 0xf2c14e : 0xe0b03f), Math.cos(a) * 6.55, discY + Math.sin(a) * 6.55 - 0.75, frontZ - 1.55);
    ray.rotation.z = a - Math.PI / 2;
    g.add(ray);
  }
  const disc = cyl(5.6, 5.6, 0.9, 28, mat(GOLD), 0, 0, 0);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(0, discY, frontZ - 1.5);
  g.add(disc);
  const star = new THREE.Mesh(starGeometry(4.3, 1.76, 0.5), mat(SIGN_RED));
  star.position.set(0, discY, frontZ - 0.95);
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
  for (const [px, pz, pw] of [[-16, 16, 4.2], [16, 16, 4.2], [-31, 20, 5.0], [31, 20, 5.0], [-9, 21, 3.4], [9, 21, 3.4]] as [number, number, number][]) {
    g.add(box(pw, 0.55, 1.8, mat(0xb9b09c), px, 0.35, pz));
    g.add(box(pw - 0.4, 0.5, 1.4, mat(0x557a4d), px, 0.9, pz));
    for (let k = -1; k <= 1; k++) g.add(sphere(0.28, mat(k % 2 ? RED : GOLD), px + k * (pw * 0.24), 1.45, pz, 6, 4));
  }
  for (const [lx, lz] of [[-19, 22], [19, 22], [-38, 15], [38, 15]] as [number, number][]) {
    g.add(cyl(0.16, 0.24, 5.0, 8, mat(INK), lx, 0.35, lz));
    g.add(sphere(0.46, mat(GOLD, { emissive: 0x8a6a1e }), lx, 5.65, lz, 8, 6));
  }
  for (const [tx, tz] of [[-31, 11], [31, 11], [-39, 4], [39, 4]] as [number, number][]) {
    tree(g, tx, tz, 0.9, 0.35);
  }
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
  // glazed ridge beast (鸱吻) helper for the hall and gate roofs
  const ridgeBeast = (x: number, y: number, z: number, dir: number, scale = 1): void => {
    const horn = box(0.55 * scale, 1.5 * scale, 0.5, mat(0x2f6f5a), x, y, z);
    horn.rotation.z = dir * 0.5;
    g.add(horn);
    g.add(sphere(0.36 * scale, mat(GOLD), x - dir * 0.15, y + 1.55 * scale, z, 6, 5));
  };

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
  railing(g, 33.4, 21.2, 1.8, 0, -5, 0.78, GRANITE, 2.7, 'front');
  // carved central ramp (御路) with gold relief medallions
  for (let i = 0; i < 4; i++) {
    g.add(box(1.9, 0.22, 0.78, mat(GRANITE_DARK), 0, 1.6 - i * 0.375, 6.62 + i * 0.8));
    g.add(sphere(0.28, mat(GOLD), 0, 1.82 - i * 0.375, 7.0 + i * 0.8, 6, 4));
  }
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
  // vertical gold-on-blue couplet boards on the veranda columns
  for (const sx of [-1, 1]) {
    g.add(box(0.72, 4.7, 0.2, mat(0x27364a), sx * 8.35, 4.1, 0.94));
    for (let k = 0; k < 5; k++) g.add(box(0.42, 0.5, 0.24, mat(GOLD), sx * 8.35, 4.42 + k * 0.82, 0.96));
  }
  // ridge beasts on the upper roof, rear hall and gate
  for (const sx of [-1, 1]) {
    ridgeBeast(sx * 5.6, 20.25, -7, sx, 1.0);
    ridgeBeast(sx * 6.1, 14.85, -20.5, sx, 0.9);
    ridgeBeast(sx * 3.8, 13.75, gz, sx, 0.72);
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
  // lantern posts along the entrance walk and courtyard trees + stone lanterns
  for (const zz of [20, 25.5]) for (const sx of [-1, 1]) {
    g.add(cyl(0.16, 0.22, 3.4, 8, mat(INK), sx * 7.4, 0.3, zz));
    lantern(g, sx * 7.4, 3.5, zz, 0.38);
  }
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
  // neon glow materials for dusk signage and arcade lighting
  const glowRed = mat(0xff5a4a, { emissive: 0xc33127, emissiveIntensity: 0.85 });
  const glowJade = mat(0x5fe0c0, { emissive: 0x1f8a72, emissiveIntensity: 0.85 });
  const glowGold = mat(0xffe08a, { emissive: 0xc99a35, emissiveIntensity: 0.85 });
  const warmGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  const glowFor = (color: number): Mat => (color === RED ? glowRed : color === JADE ? glowJade : glowGold);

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
    // projecting curtain-wall bay window on the four-storey units
    if (u.floors === 4) {
      g.add(box(5.8, 2 * floorH + 1.0, 0.9, curtainWall(2, 3, 0), cx, groundH + 0.9, faceZ + 0.4));
      for (const fx of [-2.95, 0, 2.95]) {
        g.add(box(0.22, 2 * floorH + 1.2, 1.05, mat(u.trim), cx + fx, groundH + 0.8, faceZ + 0.42));
      }
      g.add(box(6.4, 0.28, 1.15, mat(u.trim), cx, groundH + 2 * floorH + 1.6, faceZ + 0.42));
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
      g.add(box(bw - 1.5, 0.1, 0.1, warmGlow, bx, groundH - 1.08, faceZ + 0.05));
    }
    // arcade: floor slab, ceiling, arched front wall, cornice beam
    g.add(box(w, 0.35, 3.6, mat(u.trim), cx, groundH - 0.15, arcZ - 1.6));
    const openings = arcadeOpenings(w - 0.4, bays, 0.75, 0.65, 2.75);
    const arc = archedWall(w - 0.2, groundH, 0.5, u.wall, openings);
    arc.position.set(cx, 0.3, arcZ);
    g.add(arc);
    g.add(box(w + 0.2, 0.55, 0.7, mat(u.trim), cx, groundH - 0.25, arcZ));
    g.add(box(w - 1.2, 0.12, 2.4, mat(0x7a7062), cx, groundH - 0.52, arcZ - 1.7));
    g.add(box(w - 2.2, 0.08, 0.18, warmGlow, cx, groundH - 0.62, arcZ - 0.9));
    // upper floor windows, trim, balconies and AC units
    for (let f = 1; f < u.floors; f++) {
      const wy = groundH + 0.45 + (f - 1) * floorH;
      g.add(box(w - 0.3, 0.26, 0.4, mat(u.trim), cx, wy - 0.18, faceZ + 0.06));
      windowRow(g, bays, w, wy + 0.4, faceZ + 0.12, bw, 1.45, 1.85, 0xefe8da, DARK_GLASS);
      if (f === 1) {
        g.add(box(w - 0.5, 0.22, 0.9, mat(u.trim), cx, wy - 0.1, faceZ + 0.45));
        railing(g, w - 0.8, 0.7, wy + 0.12, cx, faceZ + 0.45, 0.72, WHITE, 2.8, 'front');
      }
      if (f === u.floors - 1) {
        for (let b = 0; b < bays; b++) {
          const bx = cx - w / 2 + 1.0 + bw * (b + 0.5);
          g.add(box(bw * 0.62, 0.5, 0.36, mat(u.trim), bx, wy + 2.5, faceZ + 0.18));
          g.add(box(bw * 0.46, 0.2, 0.42, mat(u.wall), bx, wy + 2.72, faceZ + 0.2));
        }
        g.add(box(w - 1.0, 0.18, 0.6, mat(u.trim), cx, wy + 0.2, faceZ + 0.55));
        railing(g, w - 1.2, 0.3, wy + 0.28, cx, faceZ + 0.75, 0.52, WHITE, 3.0, 'front');
      }
      for (let b = 0; b < bays; b += 2) {
        const ax = cx - w / 2 + 1.0 + bw * (b + 0.5) + 1.2;
        g.add(box(0.8, 0.55, 0.35, mat(0xb9bdbe), ax, wy + 2.35, faceZ + 0.3));
      }
    }
    // pilasters at unit edges and rainwater downpipes
    for (const px of [cx - w / 2 + 0.35, cx + w / 2 - 0.35]) {
      g.add(box(0.8, upperH, 0.6, mat(u.trim), px, groundH, faceZ + 0.15));
    }
    for (const px of [cx - w / 2 + 1.15, cx + w / 2 - 1.15]) {
      g.add(box(0.18, upperH, 0.18, mat(0x8f8a80), px, groundH, faceZ + 0.32));
    }
    // upper-floor perpendicular hanging signs on brackets
    for (const off of [-0.28, 0.28]) {
      const hx = cx + off * w;
      g.add(box(0.1, 0.1, 1.5, mat(0x4a4f55), hx, groundH + 5.9, faceZ + 0.75));
      g.add(box(0.16, 1.5, 1.1, glowFor(u.sign), hx, groundH + 4.55, faceZ + 1.25));
      g.add(box(0.2, 0.5, 0.6, mat(WHITE), hx, groundH + 5.15, faceZ + 1.25));
    }
    // parapet + decorative pediment with sign
    g.add(box(w, 0.8, 0.5, mat(u.trim), cx, topY, faceZ - 0.1));
    g.add(box(w * 0.38, 1.5, 0.55, mat(u.wall), cx, topY + 0.6, faceZ - 0.08));
    g.add(box(w * 0.3, 0.85, 0.24, mat(u.sign), cx, topY + 0.95, faceZ + 0.22));
    for (let k = -1; k <= 1; k++) g.add(box(0.55, 0.6, 0.28, mat(WHITE), cx + k * 1.15, topY + 1.05, faceZ + 0.25));
    // rooftop billboards on the flat-roof units
    if (ui === 0 || ui === 2 || ui === 4) {
      const bww = w * 0.62;
      const bh = 3.0 + (ui === 2 ? 0.7 : 0);
      const bz = faceZ - 4.6;
      const by = topY + 0.2;
      for (const ox of [-bww / 2 + 0.6, bww / 2 - 0.6]) {
        g.add(box(0.22, bh + 1.3, 0.22, mat(0x4a4f55), cx + ox, by, bz));
      }
      g.add(box(bww, bh, 0.32, mat(u.sign), cx, by + 1.1, bz + 0.2));
      const cols = Math.max(3, Math.round(bww / 2.0));
      for (let k = 0; k < cols; k++) {
        g.add(box(bww / cols - 0.6, bh - 1.1, 0.36, mat(0xf5efdf), cx - bww / 2 + (k + 0.5) * (bww / cols), by + 1.55, bz + 0.23));
      }
      g.add(box(bww + 1.2, 0.18, 0.7, mat(0x4a4f55), cx, by, bz + 0.3));
      g.add(box(bww + 1.0, 0.12, 0.16, warmGlow, cx, by + 0.95, bz + 0.42));
    }
    // big rooftop vertical neon signboard on two units
    if (ui === 1 || ui === 3) {
      const sx = cx + (ui === 1 ? -w * 0.32 : w * 0.3);
      const sh = ui === 1 ? 7.0 : 8.5;
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx - 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx + 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(2.6, sh - 0.8, 0.32, glowFor(u.sign), sx, topY + 0.8, faceZ + 0.42));
      const rows = Math.floor((sh - 1.4) / 1.1);
      for (let k = 0; k < rows; k++) g.add(box(1.5, 0.72, 0.36, mat(WHITE), sx, topY + 1.15 + k * 1.08, faceZ + 0.45));
    }
    // roof: flat deck with AC units, or low tile gable
    if (u.roof === 'tile') {
      const gr = gableRoof(w - 1.2, 10.6, 2.4, ROOF_TILE);
      gr.position.set(cx, topY + 0.4, faceZ - 5.2);
      g.add(gr);
    } else {
      g.add(box(w - 1.4, 0.25, 9, mat(0x706c66), cx, topY + 0.45, faceZ - 5.2));
      g.add(box(1.8, 1.4, 1.3, mat(0xb9bdbe), cx - w * 0.22, topY + 0.7, faceZ - 5.0));
      g.add(box(2.0, 1.2, 1.4, mat(0xa9adae), cx + w * 0.18, topY + 0.7, faceZ - 6.2));
      g.add(cyl(0.9, 0.9, 1.9, 8, mat(0xc9c5bc), cx + w * 0.32, topY + 0.7, faceZ - 7.4));
      g.add(cyl(0.05, 0.05, 3.4, 4, mat(0x4a4f55), cx - w * 0.34, topY + 0.7, faceZ - 7.8));
      g.add(box(1.2, 0.06, 0.06, mat(0x4a4f55), cx - w * 0.34, topY + 3.4, faceZ - 7.8));
    }
    // vertical hanging shop signs on the arcade columns
    for (const off of [-0.32, 0.32]) {
      const vx = cx + off * w;
      g.add(box(0.9, 3.4, 0.22, glowFor(u.sign), vx, groundH + 0.7, arcZ + 0.62));
      for (let k = 0; k < 4; k++) g.add(box(0.5, 0.46, 0.26, mat(WHITE), vx, groundH + 1.25 + k * 0.68, arcZ + 0.64));
    }
    // lanterns under the arcade beam
    for (let b = 0; b < bays; b += 1) {
      const lx = cx - w / 2 + 1.0 + bw * (b + 0.5);
      lantern(g, lx, groundH - 0.95, arcZ + 0.35, 0.3);
    }
  });
  // entrance archway at the west end of the street
  const archX = -54.2;
  for (const az of [5.8, 13.8]) {
    g.add(box(2.0, 8.0, 2.0, mat(0xc9a06a), archX, 0.32, az));
    g.add(box(2.4, 1.0, 2.4, mat(0x8b3a2c), archX, 0.32, az));
    g.add(box(2.4, 0.6, 2.4, mat(0x8b3a2c), archX, 8.1, az));
    g.add(sphere(0.4, mat(GOLD, { emissive: 0x8a6a1e }), archX, 9.1, az, 8, 6));
    lantern(g, archX, 6.0, az + (az < 10 ? 1.2 : -1.2), 0.4);
  }
  g.add(box(1.8, 1.5, 9.6, mat(0xd6cbb2), archX, 8.4, 9.8));
  g.add(box(0.35, 1.8, 7.2, mat(0x27364a), archX - 1.0, 8.25, 9.8));
  g.add(box(0.35, 1.8, 7.2, mat(0x27364a), archX + 1.0, 8.25, 9.8));
  for (let k = 0; k < 4; k++) {
    g.add(box(0.42, 1.05, 1.35, mat(GOLD), archX - 1.2, 8.62, 7.5 + k * 1.55));
    g.add(box(0.42, 1.05, 1.35, mat(GOLD), archX + 1.2, 8.62, 7.5 + k * 1.55));
  }
  // street trees, lamps, benches, planters, crosswalks and street furniture
  for (const lx of [-46, -30, -18, 18, 30, 46]) {
    g.add(cyl(0.13, 0.2, 6.2, 8, mat(INK), lx, 0.32, 10.6));
    g.add(sphere(0.48, mat(GOLD, { emissive: 0x6b5216 }), lx, 6.75, 10.6, 8, 6));
    g.add(sphere(0.3, mat(0x4f7449), lx + 0.35, 6.05, 10.6, 6, 4));
    g.add(sphere(0.18, mat(RED), lx + 0.5, 6.3, 10.6, 5, 4));
    g.add(beam(new THREE.Vector3(lx, 5.6, 10.6), new THREE.Vector3(lx + 1.1, 5.6, 10.6), 0.05, 4, mat(INK)));
    lantern(g, lx + 1.05, 5.05, 10.6, 0.3);
  }
  for (const tx of [-36, -12, 12, 36]) tree(g, tx, 10.2, 0.62, 0.35);
  for (const cxx of [-20, 22]) {
    for (let k = -3; k <= 3; k++) g.add(box(0.55, 0.03, 5.2, mat(0xe6dfd0), cxx + k * 1.15, 0.07, 14.5));
  }
  for (let lx = -46; lx <= 46; lx += 8) {
    if (Math.abs(lx + 20) < 5 || Math.abs(lx - 22) < 5) continue;
    g.add(box(2.6, 0.03, 0.16, mat(0xe6dfd0), lx, 0.07, 14.5));
  }
  for (const bx of [-44, -32, 20, 44]) {
    g.add(box(0.7, 0.9, 0.7, mat(0x4a4f55), bx, 0.32, 11.4));
    g.add(box(0.8, 0.14, 0.8, mat(0x2f6a58), bx, 1.22, 11.4));
  }
  // bus-stop style shelter and kiosk on the sidewalk
  g.add(box(5.0, 0.18, 2.0, mat(0x4a4f55), 30, 3.1, 11.2));
  for (const ox of [-2.2, 2.2]) g.add(cyl(0.1, 0.12, 2.8, 6, mat(0x4a4f55), 30 + ox, 0.32, 11.4));
  g.add(box(4.2, 1.9, 0.16, curtainWall(2, 1, 0), 30, 1.05, 11.6));
  g.add(box(1.1, 2.1, 1.1, mat(0x2f6a58), -28, 0.32, 11.4));
  g.add(box(1.5, 0.16, 1.5, mat(0x4a4f55), -28, 2.42, 11.4));
  g.add(box(1.1, 1.0, 0.06, mat(0xf3ead8), -28, 0.9, 12.0));
  for (const bx of [-40, -2, 36]) {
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
  // street vendor carts and pedestrian signal poles
  for (const [kx, kz, col] of [[-8, 8.8, 0xb23a2c], [15, 8.8, 0x2f6a58]] as [number, number, number][]) {
    const cart = new THREE.Group();
    cart.add(box(2.0, 0.9, 1.1, mat(0x8a5a32), 0, 0.35, 0));
    cart.add(box(2.1, 0.16, 1.2, mat(0xd9a94e), 0, 1.25, 0));
    for (const wx of [-0.7, 0.7]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 5, 12), mat(0x2b2f36));
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(wx, 0.05, 0.65);
      cart.add(wheel);
    }
    for (const px of [-0.85, 0.85]) cart.add(cyl(0.05, 0.05, 1.4, 5, mat(0x4a4f55), px, 0.9, -0.5));
    const canopy = box(2.4, 0.14, 1.6, mat(col), 0, 2.25, -0.15);
    canopy.rotation.x = 0.12;
    cart.add(canopy);
    cart.position.set(kx, 0.32, kz);
    g.add(cart);
  }
  for (const px of [-23, 25.5]) {
    g.add(cyl(0.1, 0.14, 4.6, 6, mat(0x4a4f55), px, 0.32, 9.9));
    g.add(box(0.46, 1.15, 0.4, mat(0x2f383c), px, 4.4, 9.9));
    g.add(sphere(0.14, mat(0xff5a4a, { emissive: 0xc33127 }), px, 5.35, 10.12, 5, 4));
    g.add(sphere(0.14, mat(0x5fe0c0, { emissive: 0x1f8a72 }), px, 4.85, 10.12, 5, 4));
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
  batchStaticLandmarkMeshes(g);
  return g;
}

let breakfastSignMat: THREE.MeshLambertMaterial | null = null;
function stallSignMaterial(): THREE.MeshLambertMaterial {
  if (breakfastSignMat) return breakfastSignMat;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8e2b20';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 6;
  ctx.strokeRect(7, 7, c.width - 14, c.height - 14);
  ctx.fillStyle = '#f7df9c';
  ctx.font = 'bold 58px "PingFang SC", "Noto Sans CJK SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('拌粉 · 瓦罐汤', c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  breakfastSignMat = new THREE.MeshLambertMaterial({ map: tex });
  breakfastSignMat.userData.shared = true;
  return breakfastSignMat;
}

export function buildStall(): THREE.Group {
  const g = new THREE.Group();
  const cream = mat(0xf3e9d2);
  const wood = mat(0x8a5a32);
  const woodDark = mat(0x5c3c22);
  const clay = mat(0xc9b79a);
  const brass = mat(GOLD);
  g.add(box(4.2, 2.2, 1.7, cream, 0, 0, -0.55));
  g.add(box(4.6, 0.9, 0.8, wood, 0, 0, 1.5));
  for (const x of [-1.3, 0, 1.3]) g.add(box(0.12, 0.78, 0.06, woodDark, x, 0.06, 1.92));
  // canopy with gold valance and hanging lanterns
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.25, 4), mat(RED));
  awning.position.y = 3.55;
  awning.rotation.y = Math.PI / 4;
  g.add(awning);
  g.add(box(5.0, 0.14, 0.08, brass, 0, 2.82, 1.96));
  for (const x of [-1.85, 1.85]) {
    g.add(cyl(0.02, 0.02, 0.34, 5, woodDark, x, 2.48, 1.86));
    g.add(sphere(0.15, mat(0xe35032), x, 2.34, 1.86, 8, 6));
    g.add(cyl(0.02, 0.02, 0.16, 5, brass, x, 2.08, 1.86));
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.58), stallSignMaterial());
  sign.position.set(0, 2.45, 1.36);
  g.add(sign);
  // soup pot, steamer, bowls and chopsticks on the counter
  g.add(cyl(0.42, 0.36, 0.44, 10, clay, -1.25, 0.9, 1.5));
  g.add(cyl(0.36, 0.36, 0.18, 10, woodDark, 0.55, 0.9, 1.5));
  g.add(cyl(0.18, 0.13, 0.11, 8, mat(WHITE), 1.45, 0.9, 1.48));
  g.add(cyl(0.18, 0.13, 0.11, 8, mat(WHITE), -0.35, 0.9, 1.52));
  g.add(cyl(0.07, 0.06, 0.26, 6, woodDark, 1.85, 0.9, 1.45));
  // vendor behind the counter
  g.add(box(0.52, 0.95, 0.3, mat(0x3e6f62), 0, 0.55, 0.62));
  g.add(box(0.4, 0.75, 0.06, mat(WHITE), 0, 0.82, 0.79));
  g.add(sphere(0.19, mat(0xd8a57a), 0, 1.74, 0.62, 10, 8));
  g.add(box(0.42, 0.08, 0.34, mat(WHITE), 0, 1.9, 0.62));
  // two low stools in front of the stall
  for (const x of [-1.35, 1.35]) {
    g.add(cyl(0.22, 0.22, 0.06, 8, wood, x, 0.42, 2.45));
    g.add(cyl(0.05, 0.06, 0.42, 6, woodDark, x, 0, 2.45));
  }
  // steam puffs
  const steam = cyl(0.5, 0.7, 1.6, 6, mat(0xffffff, { transparent: true, opacity: 0.55 }), -1.25, 1.2, 1.45);
  g.add(steam);
  return batchStaticLandmarkMeshes(g);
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
  return batchStaticLandmarkMeshes(g);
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
  return batchStaticLandmarkMeshes(g);
}

export function buildFishingSpot(): THREE.Group {
  // 江边夜钓台：木栈台、折叠凳、双竿、鱼护、暖灯与遮阳伞，本地 +z 朝水面
  const g = new THREE.Group();
  const woodLight = mat(0x9a6a3c), woodDark = mat(0x6f4a26), steel = mat(0x4b5158);
  g.add(box(3.8, 0.22, 2.8, woodLight, 0, 0.3, 0));
  for (let i = -1; i <= 1; i++) g.add(box(3.9, 0.06, 0.12, woodDark, 0, 0.5, i * 0.95));
  for (const [px, pz] of [[-1.65, -1.15], [1.65, -1.15], [-1.65, 1.15], [1.65, 1.15]] as const) {
    g.add(cyl(0.1, 0.12, 0.72, 6, woodDark, px, 0, pz));
  }
  // 折叠凳
  g.add(box(0.72, 0.08, 0.66, mat(0x2f6f63), -0.9, 0.86, -0.35));
  for (const [lx, lz] of [[-1.15, -0.62], [-0.65, -0.62], [-1.15, -0.08], [-0.65, -0.08]] as const) {
    g.add(box(0.07, 0.5, 0.07, steel, lx, 0.4, lz));
  }
  g.add(box(0.72, 0.55, 0.08, mat(0x2f6f63), -0.9, 0.92, -0.68));
  // 双钓竿架在竿托上，竿梢伸向水面 +z
  const rodMat = mat(0x2a2118), tipMat = mat(GOLD);
  const rodA = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.045, 3.8, 6), rodMat);
  rodA.position.set(0.55, 1.55, 0.85); rodA.rotation.x = 0.95;
  g.add(rodA);
  g.add(sphere(0.055, tipMat, 0.55, 2.65, 2.4, 6, 5));
  const rodB = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.04, 3.3, 6), rodMat);
  rodB.position.set(-0.15, 1.5, 0.75); rodB.rotation.x = 0.82; rodB.rotation.z = -0.12;
  g.add(rodB);
  g.add(box(0.95, 0.08, 0.1, steel, 0.3, 0.48, 0.3));
  // 鱼护与保温箱
  g.add(cyl(0.3, 0.34, 0.5, 10, mat(0x3c6e8f), 0.95, 0.52, -0.72));
  g.add(box(0.78, 0.46, 0.5, mat(0x2f6f63), 1.35, 0.52, -0.15));
  g.add(box(0.82, 0.07, 0.54, mat(WHITE), 1.35, 0.99, -0.15));
  // 遮阳伞
  g.add(cyl(0.055, 0.07, 2.9, 8, steel, -1.55, 0.5, -1.0));
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.66, 8), mat(0x1f5f56));
  umbrella.position.set(-1.55, 3.55, -1.0);
  g.add(umbrella);
  g.add(sphere(0.09, mat(GOLD), -1.55, 3.98, -1.0, 8, 6));
  // 暖色夜灯：灯柱 + 灯罩 + 发光灯球
  g.add(cyl(0.06, 0.07, 2.2, 8, mat(INK), 1.65, 0.5, -1.05));
  g.add(box(0.5, 0.08, 0.08, mat(INK), 1.45, 2.66, -1.05));
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.3, 10), mat(INK));
  lampShade.position.set(1.2, 2.58, -1.05);
  g.add(lampShade);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  lamp.position.set(1.2, 2.42, -1.05);
  g.add(lamp);
  // 小立牌
  g.add(box(0.12, 0.9, 0.12, woodDark, -1.6, 0.5, 0.85));
  g.add(box(0.85, 0.5, 0.1, mat(WHITE), -1.6, 1.4, 0.85));
  g.add(box(0.85, 0.12, 0.11, mat(JADE), -1.6, 1.52, 0.85));
  return batchStaticLandmarkMeshes(g);
}

export function buildRiddleStand(): THREE.Group {
  // 绳金塔灯谜台：木构灯架、黛瓦檐口、三盏红灯笼、纸签灯谜与案台，正面朝 +z
  const g = new THREE.Group();
  const post = mat(0x7c3a2a), postDark = mat(0x4a2a20), paper = mat(0xefe4cc);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xe8543e });
  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const glow = (r: number, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), material);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // 台基与四柱
  g.add(box(4.8, 0.22, 2.9, mat(0x9c7a55), 0, 0, 0));
  for (const px of [-2.0, 2.0]) {
    for (const pz of [-1.05, 1.05]) g.add(cyl(0.13, 0.15, 3.0, 8, post, px, 0.22, pz));
  }
  // 横梁与匾额
  g.add(box(4.5, 0.22, 0.24, postDark, 0, 3.0, 1.05));
  g.add(box(4.5, 0.22, 0.24, postDark, 0, 3.0, -1.05));
  g.add(box(4.5, 0.2, 0.2, post, 0, 3.02, 0));
  g.add(box(2.3, 0.58, 0.15, mat(0x2f2a24), 0, 2.42, 1.1));
  g.add(box(2.05, 0.38, 0.17, paper, 0, 2.5, 1.12));
  g.add(box(0.35, 0.26, 0.18, mat(RED), -0.72, 2.56, 1.13));
  g.add(box(0.35, 0.26, 0.18, mat(RED), 0, 2.56, 1.13));
  g.add(box(0.35, 0.26, 0.18, mat(RED), 0.72, 2.56, 1.13));
  // 黛瓦双坡顶
  const roofL = box(5.4, 0.16, 0.95, mat(ROOF_TILE), 0, 3.28, -0.52);
  roofL.rotation.x = 0.42; g.add(roofL);
  const roofR = box(5.4, 0.16, 0.95, mat(ROOF_TILE), 0, 3.28, 0.52);
  roofR.rotation.x = -0.42; g.add(roofR);
  g.add(box(5.3, 0.16, 0.18, mat(GOLD), 0, 3.58, 0));
  for (const px of [-2.7, 2.7]) g.add(box(0.28, 0.16, 0.28, mat(GOLD), px, 3.62, 0));
  // 灯笼串（暖光）
  for (let i = 0; i < 3; i++) {
    const lx = -1.45 + i * 1.45;
    g.add(cyl(0.012, 0.012, 0.5, 5, mat(INK), lx, 2.5, 1.24));
    const body = glow(0.33, lampMat, lx, 2.5, 1.24);
    body.scale.set(0.88, 1.05, 0.88);
    glow(0.13, lampGlow, lx, 2.5, 1.45);
    g.add(cyl(0.14, 0.14, 0.08, 8, mat(GOLD), lx, 2.83, 1.24));
    g.add(cyl(0.12, 0.12, 0.07, 8, mat(GOLD), lx, 2.11, 1.24));
    g.add(box(0.05, 0.3, 0.05, mat(RED), lx, 1.84, 1.24));
  }
  // 灯谜纸签
  for (let i = 0; i < 5; i++) {
    const sx = -1.55 + i * 0.775;
    g.add(box(0.03, 0.86, 0.03, mat(INK), sx, 2.06, 0.98));
    g.add(box(0.5, 0.75, 0.04, paper, sx, 1.28, 0.98));
    g.add(box(0.36, 0.08, 0.05, mat(RED), sx, 1.84, 0.99));
    g.add(box(0.3, 0.06, 0.05, mat(INK), sx, 1.64, 0.99));
    g.add(box(0.24, 0.06, 0.05, mat(INK), sx, 1.48, 0.99));
  }
  // 案台与卷轴
  g.add(box(2.6, 0.62, 0.85, mat(0x8a5a34), 0, 0.22, 1.55));
  g.add(box(2.75, 0.08, 0.95, mat(0x6f4a26), 0, 0.84, 1.55));
  g.add(box(0.62, 0.12, 0.2, paper, -0.75, 0.92, 1.5));
  g.add(cyl(0.06, 0.06, 0.34, 8, mat(RED), -0.45, 0.92, 1.42));
  g.add(cyl(0.06, 0.06, 0.34, 8, mat(GOLD), -0.25, 0.92, 1.62));
  g.add(sphere(0.12, mat(GOLD), 0.82, 1.04, 1.52, 10, 8));
  // 地脚小灯笼
  for (const lx of [-2.35, 2.35]) {
    g.add(cyl(0.09, 0.11, 0.32, 8, mat(INK), lx, 0, 1.35));
    glow(0.18, lampMat, lx, 0.52, 1.35);
    glow(0.07, lampGlow, lx, 0.52, 1.45);
  }
  return batchStaticLandmarkMeshes(g);
}

export function buildStationSign(lineColor: string): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.5, 3.6, 0.5, mat(0x3a3f45), 0, 0, 0));
  const sign = box(3.2, 1.3, 0.35, mat(lineColor), 0, 3.6, 0);
  g.add(sign);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 6, 16), mat(0xffffff));
  ring.position.set(0, 4.26, 0.22);
  g.add(ring);
  return batchStaticLandmarkMeshes(g);
}
