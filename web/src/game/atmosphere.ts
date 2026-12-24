import * as THREE from 'three';

export type TimeOfDay = 'day' | 'dusk' | 'night';

export const TIME_OF_DAY_ORDER: TimeOfDay[] = ['day', 'dusk', 'night'];

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  day: '白天',
  dusk: '黄昏',
  night: '夜晚',
};

export interface AtmospherePreset {
  id: TimeOfDay;
  background: number;
  fogColor: number;
  fogNearRatio: number;
  sky: { below: number; horizon: number; mid: number; zenith: number };
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  sunOffset: [number, number, number];
  fillColor: number;
  fillIntensity: number;
  exposure: number;
  envIntensity: number;
  buildingEmissive: number;
  landmarkEmissive: number;
  lampOpacity: number;
  bridgeStripVisible: boolean;
  bridgeStripIntensity: number;
  bloomStrength: number;
  groundTint: number;
  roadTint: number;
  waterColor: number;
  waterSpecular: number;
  hillsColor: number;
  shadowsEnabled: boolean;
}

export const ATMOSPHERE_PRESETS: Record<TimeOfDay, AtmospherePreset> = {
  day: {
    id: 'day',
    background: 0x9ec8e8,
    fogColor: 0xcfe2f0,
    fogNearRatio: 0.28,
    sky: { below: 0xd9e3dc, horizon: 0xd9ecf7, mid: 0x86bce6, zenith: 0x3b7ec2 },
    hemiSky: 0xd8ecff,
    hemiGround: 0x8c9382,
    hemiIntensity: 1.05,
    sunColor: 0xfff3dc,
    sunIntensity: 2.25,
    sunOffset: [160, 220, 120],
    fillColor: 0x9bc4ee,
    fillIntensity: 0.55,
    exposure: 1.0,
    envIntensity: 0.48,
    buildingEmissive: 0,
    landmarkEmissive: 0.15,
    lampOpacity: 0.08,
    bridgeStripVisible: false,
    bridgeStripIntensity: 0,
    bloomStrength: 0,
    groundTint: 0xf4f4ef,
    roadTint: 0x4b5563,
    waterColor: 0x4b93bf,
    waterSpecular: 0xd9eefc,
    hillsColor: 0xaec6da,
    shadowsEnabled: true,
  },
  dusk: {
    id: 'dusk',
    background: 0xb99aa0,
    fogColor: 0xe3b896,
    fogNearRatio: 0.24,
    sky: { below: 0x7d6d76, horizon: 0xf2b07d, mid: 0x8284b5, zenith: 0x2c3f70 },
    hemiSky: 0xffd1ad,
    hemiGround: 0x6c6e7a,
    hemiIntensity: 0.85,
    sunColor: 0xffbc7a,
    sunIntensity: 1.65,
    sunOffset: [210, 88, 95],
    fillColor: 0x809ad1,
    fillIntensity: 0.48,
    exposure: 1.0,
    envIntensity: 0.28,
    buildingEmissive: 0.65,
    landmarkEmissive: 1.15,
    lampOpacity: 0.52,
    bridgeStripVisible: true,
    bridgeStripIntensity: 1.35,
    bloomStrength: 0.18,
    groundTint: 0xd2d0d4,
    roadTint: 0x4c5669,
    waterColor: 0x2a5178,
    waterSpecular: 0xffc690,
    hillsColor: 0x9b8696,
    shadowsEnabled: true,
  },
  night: {
    id: 'night',
    background: 0x0e1d38,
    fogColor: 0x182d52,
    fogNearRatio: 0.28,
    sky: { below: 0x122240, horizon: 0x314f80, mid: 0x192e54, zenith: 0x081126 },
    hemiSky: 0x6c95d8,
    hemiGround: 0x4a5f82,
    hemiIntensity: 1.02,
    sunColor: 0xa8c8ef,
    sunIntensity: 0.66,
    sunOffset: [-140, 175, -110],
    fillColor: 0x4f73ab,
    fillIntensity: 0.44,
    exposure: 1.22,
    envIntensity: 0.18,
    buildingEmissive: 0.78,
    landmarkEmissive: 1.8,
    lampOpacity: 0.72,
    bridgeStripVisible: true,
    bridgeStripIntensity: 2.2,
    bloomStrength: 0.28,
    groundTint: 0x8ea4c4,
    roadTint: 0x546888,
    waterColor: 0x0e2242,
    waterSpecular: 0x7ca6dc,
    hillsColor: 0x152748,
    shadowsEnabled: false,
  },
};

export function normalizeTimeOfDay(value: unknown): TimeOfDay {
  return value === 'dusk' || value === 'night' || value === 'day' ? value : 'day';
}

export function nextTimeOfDay(current: TimeOfDay): TimeOfDay {
  const idx = TIME_OF_DAY_ORDER.indexOf(current);
  return TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length];
}

export function applySkyColors(skyMesh: THREE.Mesh, preset: AtmospherePreset): void {
  const pos = skyMesh.geometry.attributes.position;
  let col = skyMesh.geometry.attributes.color as THREE.BufferAttribute | undefined;
  if (!col || col.count !== pos.count) {
    col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    skyMesh.geometry.setAttribute('color', col);
  }
  const below = new THREE.Color(preset.sky.below);
  const horizon = new THREE.Color(preset.sky.horizon);
  const mid = new THREE.Color(preset.sky.mid);
  const zenith = new THREE.Color(preset.sky.zenith);
  const c = new THREE.Color();
  const radius = Math.max(1, skyMesh.geometry.boundingSphere?.radius ?? 4600);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / radius;
    if (y < 0) c.copy(below);
    else if (y < 0.18) c.copy(horizon).lerp(mid, y / 0.18);
    else c.copy(mid).lerp(zenith, Math.min(1, (y - 0.18) / 0.55));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

/** Deterministic smooth horizon ridge ring mimicking Xishan / Meiling hills around Nanchang. */
export function buildHorizonHills(cx: number, cz: number, innerR = 3950, outerR = 4200): THREE.Mesh {
  const segs = 160;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Smoothly taller range toward west/northwest (Meiling direction), gentle low hills elsewhere.
    const westBias = 0.24 + 0.76 * Math.pow(0.5 + 0.5 * Math.cos(a - Math.PI * 1.15), 1.6);
    const wave =
      0.55 +
      0.24 * Math.sin(a * 5 + 0.6) +
      0.14 * Math.sin(a * 11 + 1.8) +
      0.08 * Math.sin(a * 19 + 0.3) +
      0.05 * Math.sin(a * 31 + 2.4);
    const ridge = Math.max(22, (48 + 150 * wave) * westBias);
    const r = innerR + (outerR - innerR) * (0.5 + 0.5 * Math.sin(a * 3 + 0.7));
    positions.push(cx + ca * r, -140, cz + sa * r);
    positions.push(cx + ca * r, ridge, cz + sa * r);
  }
  for (let i = 0; i < segs; i++) {
    const b0 = i * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    indices.push(b0, t0, b1, b1, t0, t1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({
    color: ATMOSPHERE_PRESETS.day.hillsColor,
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.72,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'horizon_hills';
  mesh.renderOrder = -6;
  mesh.frustumCulled = false;
  return mesh;
}

/** Snap shadow camera anchor to whole metres to avoid swimming shadow texels. */
export function snapShadowAnchor(x: number, z: number, step = 2): [number, number] {
  return [Math.round(x / step) * step, Math.round(z / step) * step];
}

export interface SkyDecor {
  group: THREE.Group;
  clouds: THREE.Mesh;
  stars: THREE.Points;
  moon: THREE.Sprite;
  applyTimeOfDay(tod: TimeOfDay): void;
  update(elapsed: number, cameraPos: THREE.Vector3): void;
  dispose(): void;
}

function detRand(seed: number): number {
  let t = (Math.imul(seed, 374761393) + 668265263) | 0;
  t = Math.imul(t ^ (t >>> 13), 1274126177) | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

function createCloudTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  for (let i = 0; i < 42; i++) {
    const cx = detRand(i * 7 + 1) * w;
    const cy = 48 + detRand(i * 7 + 2) * 145;
    const rx = 44 + detRand(i * 7 + 3) * 86;
    const ry = 10 + detRand(i * 7 + 4) * 20;
    const alpha = 0.24 + detRand(i * 7 + 5) * 0.28;
    for (const off of [-w, 0, w]) {
      const grad = ctx.createRadialGradient(cx + off, cy, 4, cx + off, cy, rx);
      grad.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(2)})`);
      grad.addColorStop(0.55, `rgba(255,255,255,${(alpha * 0.45).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.translate(cx + off, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  // Fade top and bottom edges so the cloud cylinder never shows a hard seam against the sky dome.
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.22, 'rgba(0,0,0,1)');
  fade.addColorStop(0.78, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMoonTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const glow = ctx.createRadialGradient(64, 64, 16, 64, 64, 62);
  glow.addColorStop(0, 'rgba(255,246,214,0.58)');
  glow.addColorStop(0.45, 'rgba(200,224,255,0.20)');
  glow.addColorStop(1, 'rgba(200,224,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s, s);
  // Carve the crescent on a separate scratch canvas so the glow stays intact behind it.
  const moonC = document.createElement('canvas');
  moonC.width = s;
  moonC.height = s;
  const mctx = moonC.getContext('2d');
  if (mctx) {
    mctx.fillStyle = '#fff6dc';
    mctx.beginPath();
    mctx.arc(64, 64, 24, 0, Math.PI * 2);
    mctx.fill();
    mctx.globalCompositeOperation = 'destination-out';
    mctx.beginPath();
    mctx.arc(76, 56, 20, 0, Math.PI * 2);
    mctx.fill();
    ctx.drawImage(moonC, 0, 0);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lightweight cloud band, deterministic starfield, and crescent moon synced to time of day. */
export function buildSkyDecor(): SkyDecor {
  const group = new THREE.Group();
  group.name = 'sky_decor';

  const cloudTex = createCloudTexture();
  const cloudGeo = new THREE.CylinderGeometry(4200, 4200, 1450, 48, 1, true);
  cloudGeo.translate(0, 920, 0);
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex ?? undefined,
    color: 0xffffff,
    transparent: true,
    opacity: 0.52,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.renderOrder = -9;
  clouds.frustumCulled = false;

  const starCount = 260;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = detRand(i * 11 + 3) * Math.PI * 2;
    const phi = 0.16 + detRand(i * 11 + 5) * 1.18;
    const r = 4350;
    starPos[i * 3] = r * Math.cos(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.sin(phi);
    starPos[i * 3 + 2] = r * Math.cos(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xeaf2ff,
    size: 16,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    fog: false,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -8;
  stars.frustumCulled = false;

  const moonTex = createMoonTexture();
  const moonMat = new THREE.SpriteMaterial({
    map: moonTex ?? undefined,
    color: 0xfff6dc,
    transparent: true,
    opacity: 0.95,
    fog: false,
    depthWrite: false,
  });
  const moon = new THREE.Sprite(moonMat);
  moon.position.set(-1850, 1650, -3400);
  moon.scale.set(420, 420, 1);
  moon.renderOrder = -7;

  group.add(clouds, stars, moon);

  const applyTimeOfDay = (tod: TimeOfDay) => {
    if (tod === 'day') {
      clouds.visible = true;
      cloudMat.color.setHex(0xffffff);
      cloudMat.opacity = 0.56;
      stars.visible = false;
      moon.visible = false;
    } else if (tod === 'dusk') {
      clouds.visible = true;
      cloudMat.color.setHex(0xffc99f);
      cloudMat.opacity = 0.44;
      stars.visible = true;
      starMat.opacity = 0.28;
      moon.visible = true;
      moonMat.opacity = 0.45;
    } else {
      clouds.visible = true;
      cloudMat.color.setHex(0x283e63);
      cloudMat.opacity = 0.06;
      stars.visible = true;
      starMat.opacity = 0.88;
      moon.visible = true;
      moonMat.opacity = 0.96;
    }
  };
  applyTimeOfDay('day');

  return {
    group,
    clouds,
    stars,
    moon,
    applyTimeOfDay,
    update: (elapsed, cameraPos) => {
      group.position.copy(cameraPos);
      clouds.rotation.y = elapsed * 0.0028;
    },
    dispose: () => {
      cloudGeo.dispose();
      cloudMat.dispose();
      cloudTex?.dispose();
      starGeo.dispose();
      starMat.dispose();
      moonMat.dispose();
      moonTex?.dispose();
    },
  };
}
