import * as THREE from 'three';
import { TIME_OF_DAY_ORDER, type TimeOfDay } from './timeOfDay';

export { nextTimeOfDay, normalizeTimeOfDay, TIME_OF_DAY_LABELS, TIME_OF_DAY_ORDER, type TimeOfDay } from './timeOfDay';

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
    background: 0xaecce0,
    fogColor: 0xdce8f0,
    fogNearRatio: 0.24,
    sky: { below: 0xd9e3dc, horizon: 0xe3eef4, mid: 0x9ac4e2, zenith: 0x4f89be },
    hemiSky: 0xdcecff,
    hemiGround: 0x838a7c,
    hemiIntensity: 0.95,
    sunColor: 0xfff1d8,
    sunIntensity: 1.85,
    sunOffset: [180, 195, 130],
    fillColor: 0x9bc0e6,
    fillIntensity: 0.48,
    exposure: 0.96,
    envIntensity: 0.42,
    buildingEmissive: 0,
    landmarkEmissive: 0.08,
    lampOpacity: 0.08,
    bridgeStripVisible: false,
    bridgeStripIntensity: 0,
    bloomStrength: 0,
    groundTint: 0xf4f4ef,
    roadTint: 0x4b5563,
    waterColor: 0x4d8fb2,
    waterSpecular: 0xd9eefc,
    hillsColor: 0xbad0de,
    shadowsEnabled: true,
  },
  dusk: {
    id: 'dusk',
    background: 0xb99aa0,
    fogColor: 0xe3b896,
    fogNearRatio: 0.22,
    sky: { below: 0x7d6d76, horizon: 0xf2b07d, mid: 0x8284b5, zenith: 0x2c3f70 },
    hemiSky: 0xffd1ad,
    hemiGround: 0x6c6e7a,
    hemiIntensity: 0.78,
    sunColor: 0xffbc7a,
    sunIntensity: 1.45,
    sunOffset: [210, 88, 95],
    fillColor: 0x809ad1,
    fillIntensity: 0.44,
    exposure: 0.96,
    envIntensity: 0.26,
    buildingEmissive: 0.36,
    landmarkEmissive: 0.85,
    lampOpacity: 0.48,
    bridgeStripVisible: true,
    bridgeStripIntensity: 1.15,
    bloomStrength: 0.11,
    groundTint: 0xd2d0d4,
    roadTint: 0x4c5669,
    waterColor: 0x2a5178,
    waterSpecular: 0xffc690,
    hillsColor: 0x9b8696,
    shadowsEnabled: true,
  },
  night: {
    id: 'night',
    background: 0x101f3a,
    fogColor: 0x182b4d,
    fogNearRatio: 0.24,
    sky: { below: 0x101e38, horizon: 0x2c4875, mid: 0x172b50, zenith: 0x071024 },
    hemiSky: 0x6b90cc,
    hemiGround: 0x3d4f70,
    hemiIntensity: 0.82,
    sunColor: 0xa8c6eb,
    sunIntensity: 0.56,
    sunOffset: [-140, 175, -110],
    fillColor: 0x476899,
    fillIntensity: 0.36,
    exposure: 1.06,
    envIntensity: 0.16,
    buildingEmissive: 0.42,
    landmarkEmissive: 1.25,
    lampOpacity: 0.68,
    bridgeStripVisible: true,
    bridgeStripIntensity: 1.65,
    bloomStrength: 0.14,
    groundTint: 0x8ea4c4,
    roadTint: 0x546888,
    waterColor: 0x1b3763,
    waterSpecular: 0x99bce8,
    hillsColor: 0x152748,
    shadowsEnabled: false,
  },
};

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
  // Cloud cylinder is ~18x wider than tall (circumference 26.4 km vs 1.45 km height):
  // 1 px across = 25.8 m, 1 px down = 5.66 m. Puff radii are given in metres and squashed
  // into that aspect so cumulus heaps keep believable proportions instead of tall columns.
  const mx = w / (2 * Math.PI * 4200);
  const my = h / 1450;
  const puff = (cxM: number, cyM: number, rxM: number, ryM: number, shade: number, alpha: number) => {
    ctx.save();
    ctx.translate(cxM * mx, cyM * my);
    ctx.scale(Math.max(rxM * mx, 0.6), Math.max(ryM * my, 0.6));
    const g = ctx.createRadialGradient(0, -0.24, 0.04, 0, 0, 1);
    g.addColorStop(0, `rgba(${shade},${shade},${shade},${alpha})`);
    g.addColorStop(0.62, `rgba(${shade},${shade},${shade},${alpha * 0.9})`);
    g.addColorStop(0.84, `rgba(${shade},${shade},${shade},${alpha * 0.45})`);
    g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  // A cumulus heap: flat shaded base, overlapping mid puffs, bright sun-lit crown.
  const drawCloud = (baseXpx: number, baseYpx: number, spanM: number, heightM: number, seed: number, alpha: number) => {
    const baseX = baseXpx / mx;
    const baseY = baseYpx / my;
    // shaded flat underside
    puff(baseX, baseY, spanM * 0.46, spanM * 0.03 + 45, 188, alpha * 0.55);
    const n = 16 + Math.floor(detRand(seed) * 6);
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0.5;
      const env = Math.sin(t * Math.PI);
      const r = (300 + detRand(seed * 13 + i * 7) * 320) * (0.52 + 0.55 * env);
      const px = baseX + (t - 0.5) * spanM + (detRand(seed * 17 + i * 11) - 0.5) * spanM * 0.14;
      const lift = env * heightM * (0.3 + 0.6 * detRand(seed * 19 + i * 13));
      const py = baseY - r * 0.16 - lift;
      const shade = 232 - Math.round(24 * detRand(seed * 23 + i * 5) * (1 - env * 0.5));
      puff(px, py, r, r * 0.36, shade, alpha * 0.62);
    }
    // bright upper crowns
    for (let i = 0; i < 7; i++) {
      const t = 0.18 + (i / 6) * 0.64 + (detRand(seed * 31 + i * 17) - 0.5) * 0.07;
      const env = Math.sin(t * Math.PI);
      const px = baseX + (t - 0.5) * spanM * 0.72;
      const r = (250 + detRand(seed * 37 + i * 19) * 190) * (0.6 + 0.4 * env);
      const py = baseY - heightM * env * (0.7 + detRand(seed * 41 + i * 23) * 0.45) - r * 0.14;
      puff(px, py, r, r * 0.34, 254, alpha * 0.6);
    }
  };
  const clusters = 7;
  for (let i = 0; i < clusters; i++) {
    const cx = ((i + detRand(i * 31 + 3) * 0.5) / clusters) * w;
    const cy = 146 + detRand(i * 37 + 5) * 62;
    const spanM = 3800 + detRand(i * 41 + 7) * 2600;
    const heightM = 170 + detRand(i * 43 + 9) * 200;
    const alpha = 0.52 + detRand(i * 47 + 11) * 0.22;
    for (const off of [-w, 0, w]) drawCloud(cx + off, cy, spanM, heightM, i * 101 + 7, alpha);
  }
  // long thin high wisps
  for (let i = 0; i < 8; i++) {
    const cx = detRand(i * 57 + 1) * w;
    const cy = 58 + detRand(i * 59 + 3) * 40;
    const baseX = cx / mx;
    const baseY = cy / my;
    const rx = 1800 + detRand(i * 61 + 5) * 1800;
    for (const off of [-w / mx, 0, w / mx]) {
      puff(baseX + off, baseY, rx, 34 + detRand(i * 67 + 7) * 22, 250, 0.22);
    }
  }
  // Fade top and bottom edges so the cloud cylinder never shows a hard seam against the sky dome.
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.18, 'rgba(0,0,0,1)');
  fade.addColorStop(0.86, 'rgba(0,0,0,1)');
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
    ...(cloudTex ? { map: cloudTex } : {}),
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
    ...(moonTex ? { map: moonTex } : {}),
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
      cloudMat.opacity = 0.78;
      stars.visible = false;
      moon.visible = false;
    } else if (tod === 'dusk') {
      clouds.visible = true;
      cloudMat.color.setHex(0xffc99f);
      cloudMat.opacity = 0.52;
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
