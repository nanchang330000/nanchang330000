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
    hillsColor: 0x8aa8b6,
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
    lampOpacity: 0.72,
    bridgeStripVisible: true,
    bridgeStripIntensity: 1.35,
    bloomStrength: 0.18,
    groundTint: 0xc2c4cc,
    roadTint: 0x3b4352,
    waterColor: 0x35648f,
    waterSpecular: 0xffd0a0,
    hillsColor: 0x636b85,
    shadowsEnabled: true,
  },
  night: {
    id: 'night',
    background: 0x0c1930,
    fogColor: 0x132444,
    fogNearRatio: 0.24,
    sky: { below: 0x0f1c33, horizon: 0x284370, mid: 0x132445, zenith: 0x060d1f },
    hemiSky: 0x456cb0,
    hemiGround: 0x2c3d59,
    hemiIntensity: 0.36,
    sunColor: 0x7ea5e0,
    sunIntensity: 0.26,
    sunOffset: [-140, 175, -110],
    fillColor: 0x2d4a7d,
    fillIntensity: 0.18,
    exposure: 1.08,
    envIntensity: 0.06,
    buildingEmissive: 1.5,
    landmarkEmissive: 1.85,
    lampOpacity: 1.0,
    bridgeStripVisible: true,
    bridgeStripIntensity: 2.2,
    bloomStrength: 0.34,
    groundTint: 0x9aaec9,
    roadTint: 0x607396,
    waterColor: 0x224c85,
    waterSpecular: 0x8bb6e8,
    hillsColor: 0x142442,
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

/** Deterministic low-poly horizon ridge ring mimicking Xishan / Meiling hills around Nanchang. */
export function buildHorizonHills(cx: number, cz: number, innerR = 3950, outerR = 4450): THREE.Mesh {
  const segs = 96;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // taller ridge toward west/northwest (Meiling direction), lower plains elsewhere
    const westBias = Math.max(0.28, 0.5 + 0.5 * Math.cos(a - Math.PI * 1.15));
    const ridge = (75 + 95 * Math.abs(Math.sin(a * 5 + 0.6)) + 55 * Math.abs(Math.sin(a * 11 + 1.8))) * westBias;
    const r = i % 2 === 0 ? innerR : outerR;
    positions.push(cx + ca * r, -20, cz + sa * r);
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
    fog: true,
    depthWrite: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'horizon_hills';
  return mesh;
}

/** Snap shadow camera anchor to whole metres to avoid swimming shadow texels. */
export function snapShadowAnchor(x: number, z: number, step = 2): [number, number] {
  return [Math.round(x / step) * step, Math.round(z / step) * step];
}
