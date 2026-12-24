import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  genderBuild, hairColor as hairColorOf, headScale, heightScale, normalizeAppearance,
  pantsColor as pantsColorOf, skinColor as skinColorOf, type AvatarAppearance,
} from './appearance';

export const DEFAULT_PRIMARY = '#0f7a6a';
export const DEFAULT_ACCENT = '#f2c14e';
const DEFAULT_PATTERN = 'band';

export const AVATAR_ACCESSORIES = ['hat', 'glasses', 'pack', 'mask', 'headphones', 'scarf'] as const;
export type AvatarAccessory = (typeof AVATAR_ACCESSORIES)[number];

/** Default outfit accessories when an older save has no accessories field. */
export function accessorySet(list: readonly string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const id of list ?? ['pack']) {
    if ((AVATAR_ACCESSORIES as readonly string[]).includes(id)) out.add(id);
  }
  return out;
}

const SHOE_UPPER = 0xe9e1d2;
const SHOE_SOLE = 0xcfc6b5;
const CREAM = 0xece3cf;
const DARK = 0x2e2a26;

const HIP = 0.80;
const HEAD_PIVOT = 1.50;
const HEAD_Y = 1.74;
const TORSO_SQUASH = 0.86;

const R_FACE = 0.336;
const FACE_PHI0 = Math.PI / 2 - 1.05;
const FACE_DPHI = 2.10;
const FACE_TH0 = 0.95;
const FACE_DTH = 1.30;
const FACE_W = 768;
const FACE_H = Math.round((FACE_W * FACE_DTH) / FACE_DPHI);

export interface Avatar {
  group: THREE.Group;
  pose(time: number, anim: string, seated: boolean): void;
  dispose(): void;
}

const G = {
  sphere: new THREE.SphereGeometry(1, 22, 16),
  headSphere: new THREE.SphereGeometry(1, 36, 26),
  box: new THREE.BoxGeometry(1, 1, 1),
  torso: new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.28, 0.705),
      new THREE.Vector2(0.365, 0.715),
      new THREE.Vector2(0.388, 0.775),
      new THREE.Vector2(0.372, 0.86),
      new THREE.Vector2(0.35, 1.0),
      new THREE.Vector2(0.345, 1.16),
      new THREE.Vector2(0.352, 1.28),
      new THREE.Vector2(0.33, 1.37),
      new THREE.Vector2(0.265, 1.435),
      new THREE.Vector2(0.17, 1.47),
      new THREE.Vector2(0.14, 1.475),
    ],
    44,
  ),
  hemBand: new THREE.CylinderGeometry(0.395, 0.398, 0.075, 44, 1, true),
  collar: new THREE.TorusGeometry(0.185, 0.055, 14, 36),
  neck: new THREE.CylinderGeometry(0.1, 0.11, 0.16, 16),
  hairCap: new THREE.SphereGeometry(0.36, 40, 20, 0, Math.PI * 2, 0, 0.70),
  hairShell: new THREE.SphereGeometry(0.353, 44, 28, Math.PI / 2 + 1.0, Math.PI * 2 - 2.0, 0, 2.08),
  facePatch: new THREE.SphereGeometry(R_FACE, 28, 22, FACE_PHI0, FACE_DPHI, FACE_TH0, FACE_DTH),
  upperArm: new THREE.CapsuleGeometry(0.10, 0.09, 6, 16),
  sleeveBand: new THREE.CylinderGeometry(0.108, 0.108, 0.042, 22, 1, true),
  forearm: new THREE.CapsuleGeometry(0.086, 0.07, 6, 16),
  cuff: new THREE.CylinderGeometry(0.095, 0.09, 0.05, 20, 1, true),
  thigh: new THREE.CapsuleGeometry(0.115, 0.10, 6, 16),
  calf: new THREE.CapsuleGeometry(0.095, 0.105, 6, 18),
  sock: new THREE.CylinderGeometry(0.092, 0.09, 0.07, 18, 1, true),
  shoeUpper: new THREE.CapsuleGeometry(0.09, 0.13, 6, 18),
  pack: new THREE.CapsuleGeometry(0.185, 0.20, 8, 24),
  packBand: new THREE.TorusGeometry(0.193, 0.015, 10, 32),
  handle: new THREE.TorusGeometry(0.065, 0.016, 8, 20, Math.PI),
  headband: new THREE.TorusGeometry(0.345, 0.03, 8, 24, Math.PI),
};

const matte = new THREE.MeshLambertMaterial({ vertexColors: true });

interface Placement {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): void {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

class Assembly {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, p: Placement = {}): this {
    const g = geo.clone();
    const [x, y, z] = p.pos ?? [0, 0, 0];
    const [rx, ry, rz] = p.rot ?? [0, 0, 0];
    const [sx, sy, sz] = p.scale ?? [1, 1, 1];
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz),
      ),
    );
    tint(g, color);
    this.parts.push(g);
    return this;
  }

  addFacing(
    geo: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    scale: THREE.Vector3,
  ): this {
    const g = geo.clone();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(pos, q, scale));
    tint(g, color);
    this.parts.push(g);
    return this;
  }

  rod(a: [number, number, number], b: [number, number, number], rA: number, rB: number, color: THREE.ColorRepresentation): this {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(rB, rA, len, 10);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    tint(g, color);
    this.parts.push(g);
    return this;
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts, false);
    for (const g of this.parts) g.dispose();
    this.parts = [];
    if (!merged) throw new Error('avatar assembly merge failed');
    return merged;
  }
}

function shadeHex(color: THREE.ColorRepresentation, f: number): string {
  return '#' + new THREE.Color(color).multiplyScalar(f).getHexString();
}

function paintUniform(pattern: string, primary: string, accent: string): HTMLCanvasElement {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  if (pattern === 'stripe') {
    ctx.globalAlpha = 0.92;
    ctx.fillRect(0, H * 0.5, W, H * 0.055);
    ctx.fillRect(0, H * 0.6, W, H * 0.022);
  } else if (pattern === 'chevron') {
    ctx.globalAlpha = 0.92;
    ctx.lineJoin = 'miter';
    ctx.lineWidth = H * 0.075;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.3);
    ctx.lineTo(W / 2, H * 0.43);
    ctx.lineTo(W, H * 0.3);
    ctx.stroke();
    ctx.lineWidth = H * 0.03;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.42);
    ctx.lineTo(W / 2, H * 0.55);
    ctx.lineTo(W, H * 0.42);
    ctx.stroke();
  } else if (pattern === 'wave') {
    const waves: [number, number, number, number][] = [
      [0.44, 0.04, 0.032, 0.92],
      [0.56, 0.035, 0.015, 0.8],
    ];
    for (const [base, amp, thick, alpha] of waves) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const x = (i / 64) * W;
        const y = H * (base + amp * Math.sin((2 * Math.PI * 2 * x) / W) - thick / 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = 64; i >= 0; i--) {
        const x = (i / 64) * W;
        const y = H * (base + amp * Math.sin((2 * Math.PI * 2 * x) / W) + thick / 2);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (pattern === 'grid') {
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 10;
    for (let k = 0; k <= 8; k++) {
      const x = (k / 8) * W;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let k = 1; k < 6; k++) {
      const y = (k / 6) * H;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (pattern === 'dots') {
    ctx.globalAlpha = 0.9;
    const cols = 8;
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / cols) * W;
        if (x < -16 || x > W + 16) continue;
        ctx.beginPath();
        ctx.arc(x, ((r + 0.5) / rows) * H, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'leaf') {
    const cols = 6;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / cols) * W;
        if (x < -20 || x > W + 20) continue;
        ctx.save();
        ctx.translate(x, ((r + 0.5) / rows) * H);
        ctx.rotate((r + c) % 2 ? 0.7 : -0.7);
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = shadeHex(primary, 0.6);
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 1.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (pattern === 'wing') {
    ctx.globalAlpha = 0.95;
    const cx = W / 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 8, H * 0.33);
      ctx.bezierCurveTo(cx + side * W * 0.1, H * 0.24, cx + side * W * 0.2, H * 0.25, cx + side * W * 0.285, H * 0.36);
      ctx.bezierCurveTo(cx + side * W * 0.2, H * 0.34, cx + side * W * 0.1, H * 0.35, cx + side * 8, H * 0.39);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.globalAlpha = 0.92;
    ctx.fillRect(0, H * 0.35, W, H * 0.115);
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, H * 0.495, W, H * 0.022);
  }
  ctx.restore();

  const vertical = ctx.createLinearGradient(0, 0, 0, H);
  vertical.addColorStop(0, 'rgba(255,255,255,0.10)');
  vertical.addColorStop(0.45, 'rgba(255,255,255,0)');
  vertical.addColorStop(1, 'rgba(0,0,0,0.20)');
  ctx.fillStyle = vertical;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H * 0.36, 10, W / 2, H * 0.36, W * 0.42);
  glow.addColorStop(0, 'rgba(255,255,255,0.10)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  ctx.strokeStyle = shadeHex(primary, 0.68);
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.335, H * 0.635);
  ctx.lineTo(W * 0.665, H * 0.635);
  ctx.lineTo(W * 0.715, H * 0.88);
  ctx.lineTo(W * 0.285, H * 0.88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.fillRect(W / 2 - 4.5, H * 0.085, 9, H * 0.83);
  ctx.fillStyle = '#efe8d8';
  ctx.fillRect(W / 2 - 2.5, H * 0.085, 5, H * 0.83);

  const bx = W * 0.665;
  const by = H * 0.29;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(bx, by, 27, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shadeHex(accent, 0.7);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(bx, by, 27, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = shadeHex(primary, 0.55);
  ctx.font = 'bold 32px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('昌', bx, by + 1);
  return canvas;
}

function paintFace(hairHex: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  const browColor = shadeHex(hairHex, 0.78);
  const at = (x: number, y: number): [number, number] => {
    const z = Math.sqrt(Math.max(0.0001, R_FACE * R_FACE - x * x - y * y));
    const phi = Math.atan2(z, -x);
    const th = Math.acos(Math.min(1, Math.max(-1, y / R_FACE)));
    return [((phi - FACE_PHI0) / FACE_DPHI) * FACE_W, ((th - FACE_TH0) / FACE_DTH) * FACE_H];
  };

  for (const side of [-1, 1]) {
    const [bx, by] = at(side * 0.185, -0.055);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1, 0.62);
    const blush = ctx.createRadialGradient(0, 0, 2, 0, 0, 38);
    blush.addColorStop(0, 'rgba(240,126,108,0.46)');
    blush.addColorStop(1, 'rgba(240,126,108,0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const [nx, ny] = at(0, -0.042);
  ctx.fillStyle = 'rgba(196,120,92,0.55)';
  ctx.beginPath();
  ctx.arc(nx, ny, 5, 0, Math.PI * 2);
  ctx.fill();

  const [mx, my] = at(0, -0.108);
  ctx.strokeStyle = '#a25243';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mx - 22, my - 2);
  ctx.quadraticCurveTo(mx, my + 16, mx + 22, my - 2);
  ctx.stroke();

  for (const side of [-1, 1]) {
    const [ex, ey] = at(side * 0.122, 0.018);
    ctx.fillStyle = '#3a2922';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 27, 35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7b5136';
    ctx.beginPath();
    ctx.ellipse(ex, ey + 10, 18, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a1c16';
    ctx.beginPath();
    ctx.ellipse(ex, ey + 2, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 9, ey - 15, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(ex + 10, ey + 12, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#241813';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 27, 35, 0, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();

    ctx.strokeStyle = browColor;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex + side * 23, ey - 54);
    ctx.quadraticCurveTo(ex, ey - 67, ex - side * 20, ey - 57);
    ctx.stroke();
  }
  return canvas;
}

const faceMaterialCache = new Map<string, THREE.MeshLambertMaterial>();
function getFaceMaterial(hairHex: string): THREE.MeshLambertMaterial {
  let material = faceMaterialCache.get(hairHex);
  if (!material) {
    const tex = new THREE.CanvasTexture(paintFace(hairHex));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    material = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false });
    faceMaterialCache.set(hairHex, material);
  }
  return material;
}

const uniformTextureCache = new Map<string, THREE.CanvasTexture>();
function getUniformTexture(primary: string, accent: string, pattern: string): THREE.CanvasTexture {
  const key = `${pattern}|${primary}|${accent}`;
  let tex = uniformTextureCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(paintUniform(pattern, primary, accent));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    uniformTextureCache.set(key, tex);
  }
  return tex;
}

export function createAvatar(
  primary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
  accent: THREE.ColorRepresentation = DEFAULT_ACCENT,
  pattern: string = DEFAULT_PATTERN,
  options: { accessories?: readonly string[]; appearance?: AvatarAppearance } = {},
): Avatar {
  const acc = accessorySet(options.accessories);
  const look = normalizeAppearance(options.appearance);
  const hasHat = acc.has('hat');
  const hasGlasses = acc.has('glasses');
  const hasPack = acc.has('pack');
  const hasMask = acc.has('mask');
  const hasHeadphones = acc.has('headphones');
  const hasScarf = acc.has('scarf');
  const skinColor = skinColorOf(look.skin);
  const skinShade = new THREE.Color(skinColor).multiplyScalar(0.93);
  const hairHex = hairColorOf(look.hairColor);
  const pantsHex = pantsColorOf(look.pants);
  const build = genderBuild(look.gender);
  const group = new THREE.Group();
  group.scale.setScalar(heightScale(look.height));
  const owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  const primaryHex = '#' + new THREE.Color(primary).getHexString();
  const accentHex = '#' + new THREE.Color(accent).getHexString();
  const primaryShade = new THREE.Color(primary).multiplyScalar(0.84);
  const accentShade = new THREE.Color(accent).multiplyScalar(0.75);

  const upper = new THREE.Group();
  upper.position.y = HIP;
  group.add(upper);
  const U = (y: number): number => y - HIP;

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    parent.add(mesh);
    return mesh;
  };

  const torsoMat = new THREE.MeshLambertMaterial({ map: getUniformTexture(primaryHex, accentHex, pattern) });
  owned.push(torsoMat);
  const torso = addMesh(G.torso, torsoMat, upper);
  torso.position.y = -HIP;
  torso.rotation.y = Math.PI;
  torso.scale.z = TORSO_SQUASH;
  torso.scale.x = build.torsoScaleX;

  const body = new Assembly();
  body.add(G.hemBand, accent, { pos: [0, U(0.765), 0], scale: [1, 1, TORSO_SQUASH] });
  body.add(G.collar, accent, { pos: [0, U(1.452), 0.012], rot: [Math.PI / 2, 0, 0], scale: [1, 0.94, 1] });
  body.add(G.sphere, primaryShade, { pos: [0, U(1.4), -0.225], scale: [0.21, 0.11, 0.11] });
  body.add(G.neck, skinShade, { pos: [0, U(1.47), 0] });
  if (hasScarf) {
    // 围巾：加厚一圈绕颈，前侧垂下一截
    body.add(G.collar, '#c8402e', { pos: [0, U(1.435), 0.012], rot: [Math.PI / 2, 0, 0], scale: [1.16, 1.16, 1.6] });
    body.add(G.box, '#c8402e', { pos: [0.16, U(1.24), 0.31], rot: [0.1, 0, 0.08], scale: [0.13, 0.34, 0.05] });
    body.add(G.box, accent, { pos: [0.165, U(1.13), 0.325], rot: [0.1, 0, 0.08], scale: [0.135, 0.045, 0.055] });
  }

  body.rod([-0.072, U(1.438), 0.25], [-0.088, U(1.30), 0.322], 0.013, 0.013, CREAM);
  body.rod([0.072, U(1.438), 0.25], [0.088, U(1.30), 0.322], 0.013, 0.013, CREAM);
  body.add(G.sphere, DARK, { pos: [-0.088, U(1.292), 0.323], scale: [0.02, 0.024, 0.02] });
  body.add(G.sphere, DARK, { pos: [0.088, U(1.292), 0.323], scale: [0.02, 0.024, 0.02] });

  if (hasPack) {
    body.add(G.pack, accent, { pos: [0, U(1.165), -0.415], scale: [1, 1, 0.6] });
    body.add(G.sphere, accentShade, { pos: [0, U(1.045), -0.52], scale: [0.125, 0.15, 0.06] });
    body.add(G.box, CREAM, { pos: [0, U(1.115), -0.572], scale: [0.15, 0.016, 0.018] });
    body.add(G.packBand, CREAM, { pos: [0, U(1.235), -0.415], rot: [Math.PI / 2, 0, 0], scale: [1, 0.6, 1] });
    body.add(G.box, DARK, { pos: [-0.075, U(1.235), -0.545], scale: [0.05, 0.05, 0.028] });
    body.add(G.handle, accentShade, { pos: [0, U(1.44), -0.40] });
  }
  for (const sx of [-1, 1]) {
    body.add(G.box, accentShade, { pos: [sx * 0.152, U(1.2), 0.305], rot: [-0.06, 0, 0], scale: [0.075, 0.36, 0.036] });
    body.add(G.box, CREAM, { pos: [sx * 0.152, U(1.095), 0.321], rot: [-0.06, 0, 0], scale: [0.088, 0.05, 0.046] });
  }
  const bodyGeo = body.build();
  owned.push(bodyGeo);
  const bodyMesh = addMesh(bodyGeo, matte, upper);
  bodyMesh.scale.x = build.torsoScaleX;

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * build.shoulderX, U(1.355), 0);
    upper.add(shoulder);
    const upperArm = new Assembly();
    upperArm.add(G.upperArm, primary, { pos: [0, -0.145, 0] });
    upperArm.add(G.sleeveBand, accent, { pos: [0, -0.072, 0] });
    const upperGeo = upperArm.build();
    owned.push(upperGeo);
    addMesh(upperGeo, matte, shoulder);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    shoulder.add(elbow);
    const fore = new Assembly();
    fore.add(G.sphere, primary, { scale: [0.092, 0.092, 0.092] });
    fore.add(G.forearm, primary, { pos: [0, -0.121, 0] });
    fore.add(G.cuff, accent, { pos: [0, -0.205, 0] });
    fore.add(G.sphere, skinColor, { pos: [0, -0.27, 0.006], scale: [0.086, 0.082, 0.09] });
    const foreGeo = fore.build();
    owned.push(foreGeo);
    addMesh(foreGeo, matte, elbow);
    return { shoulder, elbow };
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * build.hipX, HIP, 0);
    group.add(hip);
    const thigh = new Assembly();
    thigh.add(G.thigh, pantsHex, { pos: [0, -0.165, 0] });
    thigh.add(G.box, accent, { pos: [side * 0.112, -0.17, 0], scale: [0.018, 0.2, 0.05] });
    const thighGeo = thigh.build();
    owned.push(thighGeo);
    addMesh(thighGeo, matte, hip);

    const knee = new THREE.Group();
    knee.position.set(0, -0.33, 0);
    hip.add(knee);
    const calf = new Assembly();
    calf.add(G.sphere, pantsHex, { scale: [0.1, 0.1, 0.1] });
    calf.add(G.calf, pantsHex, { pos: [0, -0.1475, 0] });
    calf.add(G.box, accent, { pos: [side * 0.092, -0.15, 0], scale: [0.016, 0.17, 0.045] });
    calf.add(G.sock, accent, { pos: [0, -0.30, 0] });
    calf.add(G.shoeUpper, SHOE_UPPER, { pos: [0, -0.365, 0.052], rot: [Math.PI / 2, 0, 0] });
    calf.add(G.box, accent, { pos: [0, -0.3, 0.08], rot: [-0.18, 0, 0], scale: [0.11, 0.03, 0.12] });
    calf.add(G.box, SHOE_SOLE, { pos: [0, -0.437, 0.052], scale: [0.195, 0.058, 0.33] });
    calf.add(G.box, accentShade, { pos: [0, -0.355, -0.082], scale: [0.085, 0.07, 0.03] });
    const calfGeo = calf.build();
    owned.push(calfGeo);
    addMesh(calfGeo, matte, knee);
    return { hip, knee };
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  const head = new THREE.Group();
  head.position.set(0, U(HEAD_PIVOT), 0);
  head.scale.set(...headScale(look.headShape));
  upper.add(head);
  const H = (y: number): number => y - HEAD_PIVOT;
  const hc = H(HEAD_Y);

  const headAsm = new Assembly();
  headAsm.add(G.headSphere, skinColor, { pos: [0, hc, 0], scale: [0.33, 0.33, 0.33] });
  for (const sx of [-1, 1]) {
    headAsm.add(G.sphere, skinShade, { pos: [sx * 0.322, H(1.735), -0.005], scale: [0.05, 0.075, 0.06] });
  }
  headAsm.add(G.hairCap, hairHex, { pos: [0, hc + 0.005, -0.012] });
  headAsm.add(G.hairShell, hairHex, { pos: [0, hc + 0.002, -0.008] });

  const lock = (delta: number, theta: number, sx: number, sy: number, sz: number, r = 0.325): void => {
    const dir = new THREE.Vector3(
      Math.sin(delta) * Math.sin(theta),
      Math.cos(theta),
      Math.cos(delta) * Math.sin(theta),
    );
    const pos = new THREE.Vector3(dir.x * r, hc + dir.y * r, dir.z * r);
    headAsm.addFacing(G.sphere, hairHex, pos, dir, new THREE.Vector3(sx, sy, sz));
  };
  // 额前与鬓角碎发所有发型共用
  lock(0, 0.92, 0.078, 0.105, 0.05);
  lock(-0.4, 0.9, 0.085, 0.11, 0.05);
  lock(0.4, 0.9, 0.085, 0.11, 0.05);
  lock(-0.78, 1.0, 0.085, 0.125, 0.052);
  lock(0.78, 1.0, 0.085, 0.125, 0.052);
  lock(-1.08, 1.3, 0.06, 0.14, 0.05, 0.318);
  lock(1.08, 1.3, 0.06, 0.14, 0.05, 0.318);
  if (look.hairStyle === 'short') {
    lock(-1.22, 1.7, 0.05, 0.15, 0.05, 0.31);
    lock(1.22, 1.7, 0.05, 0.15, 0.05, 0.31);
    lock(Math.PI, 1.5, 0.095, 0.16, 0.045, 0.332);
    lock(Math.PI - 0.55, 1.5, 0.088, 0.15, 0.045, 0.328);
    lock(Math.PI + 0.55, 1.5, 0.088, 0.15, 0.045, 0.328);
    lock(Math.PI - 1.05, 1.58, 0.07, 0.135, 0.045, 0.322);
    lock(Math.PI + 1.05, 1.58, 0.07, 0.135, 0.045, 0.322);
  } else if (look.hairStyle === 'bob') {
    // 齐肩发：两侧与后脑增加发量，发尾到下颌
    headAsm.add(G.sphere, hairHex, { pos: [0, hc - 0.01, -0.2], scale: [0.35, 0.26, 0.18] });
    for (const sx of [-1, 1]) {
      headAsm.add(G.sphere, hairHex, { pos: [sx * 0.29, hc + 0.01, 0.02], scale: [0.1, 0.23, 0.2] });
    }
    lock(-1.22, 1.7, 0.052, 0.16, 0.05, 0.312);
    lock(1.22, 1.7, 0.052, 0.16, 0.05, 0.312);
  } else if (look.hairStyle === 'bun') {
    // 丸子头：后上方盘一个发髻配发圈
    headAsm.add(G.sphere, hairHex, { pos: [0, hc + 0.25, -0.32], scale: [0.19, 0.17, 0.17] });
    headAsm.add(G.sphere, accent, { pos: [0, hc + 0.26, -0.2], scale: [0.115, 0.05, 0.07] });
  } else if (look.hairStyle === 'ponytail') {
    // 高马尾：头顶收束，发尾垂到肩后
    headAsm.add(G.sphere, hairHex, { pos: [0, hc + 0.3, -0.25], scale: [0.17, 0.16, 0.16] });
    headAsm.add(G.sphere, accent, { pos: [0, hc + 0.25, -0.36], scale: [0.095, 0.06, 0.07] });
    headAsm.add(G.sphere, hairHex, { pos: [0, hc - 0.02, -0.45], scale: [0.15, 0.3, 0.13] });
  }

  headAsm.rod([0.01, H(2.095), 0.015], [0.055, H(2.205), 0.05], 0.024, 0.016, hairHex);
  headAsm.rod([0.055, H(2.205), 0.05], [0.105, H(2.24), 0.005], 0.016, 0.006, hairHex);

  if (hasHat) {
    // 棒球帽：帽冠与配色随校服主色，帽檐朝前
    headAsm.add(G.sphere, primaryShade, { pos: [0, hc + 0.26, -0.02], scale: [0.36, 0.21, 0.36] });
    headAsm.add(G.box, primaryShade, { pos: [0, hc + 0.19, 0.3], rot: [-0.12, 0, 0], scale: [0.46, 0.035, 0.3] });
    headAsm.add(G.sphere, accent, { pos: [0, hc + 0.475, -0.02], scale: [0.045, 0.026, 0.045] });
    headAsm.add(G.box, accent, { pos: [0, hc + 0.31, 0.335], scale: [0.1, 0.05, 0.02] });
  }
  if (hasGlasses) {
    // 墨镜：镜片贴在面部前方，镜腿绕到耳侧
    for (const sx of [-1, 1]) {
      headAsm.add(G.sphere, DARK, { pos: [sx * 0.118, H(1.775), 0.31], scale: [0.112, 0.064, 0.03] });
      headAsm.add(G.box, DARK, { pos: [sx * 0.258, H(1.78), 0.17], scale: [0.02, 0.026, 0.26] });
    }
    headAsm.add(G.box, DARK, { pos: [0, H(1.79), 0.34], scale: [0.09, 0.022, 0.026] });
  }
  if (hasMask) {
    // 口罩：遮住口鼻，两侧挂绳绕到耳后
    headAsm.add(G.sphere, '#e6eff3', { pos: [0, H(1.615), 0.305], scale: [0.21, 0.095, 0.06] });
    for (const sx of [-1, 1]) {
      headAsm.add(G.box, '#cfdde3', { pos: [sx * 0.25, H(1.645), 0.17], scale: [0.022, 0.024, 0.24] });
    }
  }
  if (hasHeadphones) {
    // 头戴耳机：头梁跨过头顶，两侧耳罩包住耳朵
    headAsm.add(G.headband, DARK, { pos: [0, hc, 0], scale: [1, 1, 1] });
    for (const sx of [-1, 1]) {
      headAsm.add(G.sphere, DARK, { pos: [sx * 0.35, hc, 0.0], scale: [0.065, 0.13, 0.13] });
      headAsm.add(G.box, accent, { pos: [sx * 0.385, hc, 0], scale: [0.022, 0.14, 0.1] });
    }
  }

  const headGeo = headAsm.build();
  owned.push(headGeo);
  addMesh(headGeo, matte, head);

  const face = new THREE.Mesh(G.facePatch, getFaceMaterial(hairHex));
  face.position.set(0, hc, 0);
  face.renderOrder = 2;
  head.add(face);

  const restZ = 0.14;
  const pose = (time: number, anim: string, seated: boolean): void => {
    if (seated) {
      // 骑行坐姿：臀部落在车座，上身前倾约 33°，双手握住车把，双脚踩在踏板上
      const moving = anim === 'run';
      const sway = moving ? Math.sin(time * 6.4) * 0.022 : Math.sin(time * 1.7) * 0.007;
      const bob = moving ? Math.sin(time * 12.8) * 0.006 : 0;
      group.position.y = bob;
      upper.position.y = HIP;
      upper.rotation.set(0.58, 0, sway * 0.5);
      head.rotation.set(-0.5, Math.sin(time * 0.8) * 0.05, -sway * 0.8);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(-1.2 + sway * 0.25, 0, -side * 0.18);
        arm.elbow.rotation.set(0.18, 0, 0);
      }
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-1.0, 0, side * 0.06);
        leg.knee.rotation.set(1.22, 0, 0);
      }
      return;
    }
    const climbing = anim === 'climb';
    const moving = anim === 'walk' || anim === 'run' || climbing;
    const running = anim === 'run';
    if (!moving) {
      const breath = Math.sin(time * 1.8);
      group.position.y = 0;
      upper.position.y = HIP + breath * 0.006;
      upper.rotation.set(0, Math.sin(time * 0.7) * 0.02, 0);
      head.rotation.set(0, Math.sin(time * 0.55) * 0.07, Math.sin(time * 0.9) * 0.015);
      const sway = Math.sin(time * 1.4) * 0.035;
      armL.shoulder.rotation.set(sway, 0, -restZ);
      armR.shoulder.rotation.set(-sway, 0, restZ);
      armL.elbow.rotation.set(-0.24, 0, 0);
      armR.elbow.rotation.set(-0.24, 0, 0);
      legL.hip.rotation.set(0, 0, 0);
      legL.knee.rotation.set(0, 0, 0);
      legR.hip.rotation.set(0, 0, 0);
      legR.knee.rotation.set(0, 0, 0);
      return;
    }
    if (climbing) {
      // climbing stairs: slower cadence, higher knee lift, forward lean, hands raised a little
      const p = time * 7.4;
      const s = Math.sin(p);
      const c = Math.cos(p);
      group.position.y = 0.02 * Math.abs(s);
      upper.position.y = HIP;
      upper.rotation.set(0.15, s * 0.05, 0);
      head.rotation.set(-0.05, -s * 0.04, 0);
      legL.hip.rotation.set(-s * 0.5, 0, 0);
      legR.hip.rotation.set(s * 0.5, 0, 0);
      legL.knee.rotation.set(Math.max(0, c) * 1.0 + 0.18, 0, 0);
      legR.knee.rotation.set(Math.max(0, -c) * 1.0 + 0.18, 0, 0);
      armL.shoulder.rotation.set(s * 0.34, 0, -restZ);
      armR.shoulder.rotation.set(-s * 0.34, 0, restZ);
      armL.elbow.rotation.set(-0.62, 0, 0);
      armR.elbow.rotation.set(-0.62, 0, 0);
      return;
    }
    const p = time * (running ? 12.5 : 9);
    const s = Math.sin(p);
    const c = Math.cos(p);
    const amp = running ? 0.95 : 0.55;
    const kneeAmp = running ? 1.25 : 0.72;
    const bob = (running ? 0.05 : 0.03) * Math.abs(s);
    group.position.y = bob;
    upper.position.y = HIP;
    upper.rotation.set(running ? 0.1 : 0.04, s * (running ? 0.12 : 0.07), 0);
    head.rotation.set(running ? -0.06 : -0.02, -s * 0.06, 0);
    legL.hip.rotation.set(-s * amp, 0, 0);
    legR.hip.rotation.set(s * amp, 0, 0);
    legL.knee.rotation.set(Math.max(0, c) * kneeAmp, 0, 0);
    legR.knee.rotation.set(Math.max(0, -c) * kneeAmp, 0, 0);
    const armAmp = running ? 0.8 : 0.45;
    armL.shoulder.rotation.set(s * armAmp, 0, -restZ + (running ? 0.04 : 0));
    armR.shoulder.rotation.set(-s * armAmp, 0, restZ - (running ? 0.04 : 0));
    const elbowBase = running ? 1.05 : 0.4;
    const elbowExtra = running ? 0.25 : 0.1;
    armL.elbow.rotation.set(-elbowBase - Math.max(0, -s) * elbowExtra, 0, 0);
    armR.elbow.rotation.set(-elbowBase - Math.max(0, s) * elbowExtra, 0, 0);
  };

  const dispose = (): void => {
    for (const item of owned) item.dispose();
    owned.length = 0;
  };

  pose(0, 'idle', false);
  return { group, pose, dispose };
}

let blobShadowMat: THREE.MeshBasicMaterial | null = null;
export function createBlobShadow(): THREE.Mesh {
  if (!blobShadowMat) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(18,15,12,0.5)');
    grad.addColorStop(0.5, 'rgba(18,15,12,0.26)');
    grad.addColorStop(1, 'rgba(18,15,12,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    blobShadowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  }
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.78, 28), blobShadowMat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
