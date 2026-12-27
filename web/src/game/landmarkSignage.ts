import * as THREE from 'three';

/**
 * High-DPI CanvasTexture signage plaques and waving Five-Star Red Flags layered
 * on top of hero landmarks so real Chinese inscriptions and flag emblems render
 * crisply without exceeding Blender GLB material-slot gates (max_materials=30).
 */

interface PlaqueSpec {
  text: string;
  subtitle?: string;
  bg: string;
  fg: string;
  border?: string;
  w: number;
  h: number;
  pos: [number, number, number];
  rotY?: number;
  vertical?: boolean;
  pxW?: number;
  pxH?: number;
}

interface FlagSpec {
  /** Pole attachment X, bottom Y, Z in landmark local frame. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  dir?: 1 | -1;
}

let cachedFlagTex: THREE.CanvasTexture | null = null;

function starPoints(cx: number, cy: number, rOut: number, rIn: number, angleDeg: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = ((angleDeg + i * 36) * Math.PI) / 180;
    const r = i % 2 === 0 ? rOut : rIn;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, rOut: number, angleDeg: number, color: string): void {
  const pts = starPoints(cx, cy, rOut, rOut * 0.382, angleDeg);
  ctx.fillStyle = color;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

function getPrcFlagTexture(): THREE.CanvasTexture {
  if (cachedFlagTex) return cachedFlagTex;
  const w = 512;
  const h = 341;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#de2910';
  ctx.fillRect(0, 0, w, h);
  const gx = w / 30;
  const gy = h / 20;
  drawStar(ctx, 5 * gx, 5 * gy, 3 * gx, -90, '#ffde00');
  for (const [sx, sy] of [[10, 2], [12, 4], [12, 7], [10, 9]] as const) {
    const ang = (Math.atan2((5 - sy) * gy, (5 - sx) * gx) * 180) / Math.PI;
    drawStar(ctx, sx * gx, sy * gy, gx, ang, '#ffde00');
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedFlagTex = tex;
  return tex;
}

function makePlaqueTexture(spec: PlaqueSpec): THREE.CanvasTexture {
  const w = spec.pxW ?? (spec.vertical ? 160 : 512);
  const h = spec.pxH ?? (spec.vertical ? 640 : 128);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = spec.bg;
  ctx.fillRect(0, 0, w, h);

  if (spec.border) {
    const bw = Math.max(4, Math.round(Math.min(w, h) / 22));
    ctx.strokeStyle = spec.border;
    ctx.lineWidth = bw;
    ctx.strokeRect(bw / 2, bw / 2, w - bw, h - bw);
    ctx.lineWidth = Math.max(2, Math.round(bw / 3));
    ctx.strokeRect(bw * 1.8, bw * 1.8, w - bw * 3.6, h - bw * 3.6);
  }

  ctx.fillStyle = spec.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (spec.vertical) {
    const chars = Array.from(spec.text);
    const n = Math.max(1, chars.length);
    const step = (h - 52) / n;
    const fsize = Math.round(Math.min(w * 0.62, step * 0.82));
    ctx.font = `700 ${fsize}px "STHeiti","PingFang SC","Hiragino Sans GB",sans-serif`;
    chars.forEach((ch, i) => ctx.fillText(ch, w / 2, 26 + step * (i + 0.5)));
  } else {
    const maxW = w * 0.84;
    let fsize = Math.round(h * (spec.subtitle ? 0.46 : 0.56));
    ctx.font = `700 ${fsize}px "STHeiti","PingFang SC","Hiragino Sans GB",sans-serif`;
    const measured = ctx.measureText(spec.text).width;
    if (measured > maxW) {
      fsize = Math.max(16, Math.floor((fsize * maxW) / measured));
      ctx.font = `700 ${fsize}px "STHeiti","PingFang SC","Hiragino Sans GB",sans-serif`;
    }
    ctx.fillText(spec.text, w / 2, h * (spec.subtitle ? 0.40 : 0.51));
    if (spec.subtitle) {
      ctx.fillStyle = 'rgba(232,220,188,0.92)';
      ctx.font = `600 ${Math.round(h * 0.16)}px "PingFang SC",sans-serif`;
      ctx.fillText(spec.subtitle, w / 2, h * 0.76);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeWavingFlagMesh(spec: FlagSpec, tex: THREE.CanvasTexture): THREE.Mesh {
  const segX = 12;
  const segY = 4;
  const geo = new THREE.PlaneGeometry(spec.w, spec.h, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const dir = spec.dir ?? 1;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i); // [-w/2, w/2]
    const ly = pos.getY(i);
    const u = (lx + spec.w / 2) / spec.w; // 0 at pole, 1 at free edge
    const wave = Math.sin(u * Math.PI * 1.85) * 0.22 * u + Math.sin(u * Math.PI * 3.1 + (ly / spec.h) * 1.4) * 0.06 * u;
    const x = dir * (u * spec.w);
    pos.setXYZ(i, x, ly + spec.h / 2, wave);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(spec.x, spec.y, spec.z);
  mesh.castShadow = true;
  return mesh;
}

const PLAQUES: Record<string, PlaqueSpec[]> = {
  lm_tengwangge: [
    {
      // Han Yu stele on east podium wall (ap(23.46, -16.0))
      text: '新修滕王阁记',
      subtitle: '唐 · 韩愈',
      bg: '#1c2026', fg: '#f4c64c', border: '#c9a148',
      w: 4.95, h: 1.08, pos: [27.113, 6.375, -8.442], rotY: 1.2741, pxW: 640, pxH: 160,
    },
  ],
  lm_bayi_square: [
    {
      text: '八 一 广 场',
      subtitle: 'BAYI SQUARE · NANCHANG',
      bg: '#162234', fg: '#f4c64c', border: '#d8b048',
      w: 11.2, h: 1.48, pos: [0, 1.9, 88.91],
    },
    {
      text: '八一南昌起义纪念塔',
      bg: '#dcd6c6', fg: '#b58018', border: '#b0a692',
      w: 2.3, h: 17.6, pos: [0, 24.4, 2.84], vertical: true, pxW: 160, pxH: 768,
    },
    {
      text: '八一南昌起义纪念塔',
      bg: '#dcd6c6', fg: '#b58018', border: '#b0a692',
      w: 2.3, h: 17.6, pos: [0, 24.4, -2.84], rotY: Math.PI, vertical: true, pxW: 160, pxH: 768,
    },
  ],
  lm_bayi_memorial: [
    {
      text: '南昌八一起义纪念馆',
      bg: '#1a2434', fg: '#f4c852', border: '#d8b048',
      w: 4.8, h: 0.78, pos: [0, 1.025, 23.58],
    },
    {
      text: '南昌八一起义纪念馆',
      bg: '#1a2434', fg: '#f4c852', border: '#d8b048',
      w: 7.2, h: 0.62, pos: [0, 6.55, -2.0],
    },
  ],
  lm_wanshougong: [
    {
      text: '万 寿 宫',
      subtitle: '历史文化街区',
      bg: '#1e242e', fg: '#f6ca56', border: '#d8aa3e',
      w: 3.9, h: 1.02, pos: [0, 8.70, 34.33],
    },
    {
      text: '铁 柱 万 寿 宫',
      bg: '#1e242e', fg: '#f6ca56', border: '#d8aa3e',
      w: 6.0, h: 1.18, pos: [0, 7.95, -15.06],
    },
  ],
  lm_qiushui_square: [
    {
      // West entrance portal at z=-53: stone sign board on both faces (approach side faces -z).
      text: '秋 水 广 场',
      subtitle: 'QIUSHUI SQUARE',
      bg: '#1c2a3e', fg: '#f4c852', border: '#c9a148',
      w: 9.4, h: 1.34, pos: [0, 7.12, -54.34], rotY: Math.PI,
    },
    {
      text: '秋 水 广 场',
      subtitle: 'QIUSHUI SQUARE',
      bg: '#1c2a3e', fg: '#f4c852', border: '#c9a148',
      w: 9.4, h: 1.34, pos: [0, 7.12, -51.66],
    },
  ],
  lm_youmin_temple: [
    {
      text: '佑 民 寺',
      bg: '#2e1814', fg: '#f6cc54', border: '#deaa38',
      w: 4.25, h: 0.92, pos: [0, 9.27, 32.04],
    },
  ],
  lm_shengjinta: [
    {
      text: '绳 金 塔',
      bg: '#341814', fg: '#f6cc54', border: '#e0ac38',
      w: 3.95, h: 0.88, pos: [0, 3.75, 22.32],
    },
    {
      text: '绳 金 塔',
      bg: '#341814', fg: '#f6cc54', border: '#e0ac38',
      w: 3.95, h: 0.88, pos: [0, 3.75, 19.68], rotY: Math.PI,
    },
  ],
  lm_greenland_303: [
    {
      text: '绿地中心 303',
      subtitle: 'GREENLAND CENTRAL PLAZA',
      bg: '#12243a', fg: '#f2ca5c', border: '#78a2cc',
      w: 10.6, h: 2.05, pos: [0, 13.5, 20.53],
    },
  ],
  lm_nc_star: [
    {
      text: '南 昌 之 星',
      subtitle: 'STAR OF NANCHANG',
      bg: '#182236', fg: '#f6cc54', border: '#dcb044',
      w: 8.1, h: 1.38, pos: [0, 6.95, 19.16], rotY: Math.PI,
    },
    {
      text: '南 昌 之 星',
      subtitle: 'STAR OF NANCHANG',
      bg: '#182236', fg: '#f6cc54', border: '#dcb044',
      w: 8.1, h: 1.38, pos: [0, 6.95, 19.53],
    },
    {
      text: '南 昌 之 星',
      subtitle: 'STAR OF NANCHANG',
      bg: '#182236', fg: '#f6cc54', border: '#dcb044',
      w: 11.1, h: 1.56, pos: [0, 9.05, 34.53],
    },
  ],
};

const FLAGS: Record<string, FlagSpec[]> = {
  lm_bayi_square: [
    ...[-18, -9, 0, 9, 18].map((x): FlagSpec => ({ x: x + 0.08, y: 11.6, z: -85.92, w: 3.9, h: 2.55, dir: 1 })),
    { x: -23.9, y: 9.7, z: 80.05, w: 4.1, h: 2.65, dir: -1 },
    { x: 24.1, y: 9.7, z: 80.05, w: 4.1, h: 2.65, dir: 1 },
    ...[-17, -9, 9, 17].map((x): FlagSpec => ({ x: x + 0.06, y: 8.2, z: 83.05, w: 3.1, h: 2.05, dir: 1 })),
  ],
  lm_bayi_memorial: [
    { x: 0.1, y: 28.2, z: -10.95, w: 3.9, h: 2.55, dir: 1 },
    { x: -2.6, y: 9.5, z: 20.26, w: 3.3, h: 2.15, dir: 1 },
  ],
  lm_nc_star: [
    { x: -15.42, y: 12.1, z: 26.55, w: 2.9, h: 1.9, dir: 1 },
    { x: 15.58, y: 12.1, z: 26.55, w: 2.9, h: 1.9, dir: 1 },
    { x: -9.12, y: 9.65, z: 33.05, w: 3.6, h: 2.3, dir: -1 },
    { x: 9.28, y: 9.65, z: 33.05, w: 3.6, h: 2.3, dir: 1 },
  ],
  lm_shengjinta: [
    { x: -22.42, y: 7.45, z: 22.05, w: 3.1, h: 2.0, dir: -1 },
    { x: 22.58, y: 7.45, z: 22.05, w: 3.1, h: 2.0, dir: 1 },
  ],
  lm_greenland_303: [
    { x: -15.72, y: 6.2, z: 27.25, w: 3.0, h: 1.95, dir: -1 },
    { x: -14.12, y: 6.2, z: 27.25, w: 3.0, h: 1.95, dir: -1 },
    { x: 14.28, y: 6.2, z: 27.25, w: 3.0, h: 1.95, dir: 1 },
    { x: 15.88, y: 6.2, z: 27.25, w: 3.0, h: 1.95, dir: 1 },
  ],
};

/**
 * Build an overlay group containing crisp real-text Chinese signage plaques and
 * waving Five-Star Red Flags for a landmark (returns null when no overlays apply
 * or when running without a DOM canvas, e.g. Node unit tests).
 */
export function buildLandmarkSignage(landmarkId: string): THREE.Group | null {
  if (typeof document === 'undefined') return null;
  const plaques = PLAQUES[landmarkId];
  const flags = FLAGS[landmarkId];
  if (!plaques?.length && !flags?.length) return null;

  const group = new THREE.Group();
  group.name = `signage_${landmarkId}`;

  if (plaques) {
    for (const p of plaques) {
      const tex = makePlaqueTexture(p);
      const geo = new THREE.PlaneGeometry(p.w, p.h);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
      if (p.rotY) mesh.rotation.y = p.rotY;
      group.add(mesh);
    }
  }

  if (flags) {
    const fTex = getPrcFlagTexture();
    for (const f of flags) {
      group.add(makeWavingFlagMesh(f, fTex));
    }
  }

  return group;
}
