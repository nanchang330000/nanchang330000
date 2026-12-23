import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { inWater, isNearRoad, spanX, spanZ } from './worldMath';
import { LAWN_TREES, PARK_ZONES } from './greenery';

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

/** Soft urban ground texture (cool stone + subtle green tint) so empty lots never look like desert sand. */
export function createGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c4cbc0';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 240; i++) {
    const x = h01(i * 3 + 1) * 512;
    const y = h01(i * 3 + 2) * 512;
    const r = 16 + h01(i * 3 + 3) * 52;
    const pick = h01(i * 7 + 5);
    ctx.fillStyle = pick > 0.62 ? 'rgba(130,156,120,0.16)' : pick > 0.3 ? 'rgba(216,220,214,0.18)' : 'rgba(156,162,158,0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + h01(i * 5) * 0.6), h01(i * 11) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = h01(i * 13 + 7) > 0.5 ? 'rgba(244,248,242,0.14)' : 'rgba(104,116,104,0.11)';
    ctx.fillRect(h01(i * 17) * 512, h01(i * 19) * 512, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * World-spanning ground base map derived from real water/river geometry.
 * Keeps crisp pale-stone urban fabric in the city core, subtle green riverfront
 * strips hugging the banks, and fine surface grain so plazas never read flat.
 */
export function createZoneGroundTexture(manifest: Manifest): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const sx = spanX(manifest);
  const sz = spanZ(manifest);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  // neutral pale cool-stone urban base
  ctx.fillStyle = '#cdd1cc';
  ctx.fillRect(0, 0, w, h);

  const toU = (x: number) => (x / sx) * w;
  const toV = (z: number) => (z / sz) * h;

  // gentle organic ground patches so wide open lots have texture
  for (let i = 0; i < 420; i++) {
    const x = h01(i * 3 + 1) * w;
    const y = h01(i * 3 + 2) * h;
    const r = 10 + h01(i * 3 + 3) * 34;
    const pick = h01(i * 7 + 5);
    ctx.fillStyle = pick > 0.65 ? 'rgba(154,174,146,0.16)' : pick > 0.32 ? 'rgba(226,228,222,0.22)' : 'rgba(170,174,170,0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.55 + h01(i * 5) * 0.6), h01(i * 11) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // warm grey urban core fabric (Honggutan west bank + old town east bank)
  const coreGrad = (cx: number, cz: number, rx: number, rz: number, color: string) => {
    ctx.save();
    ctx.translate(toU(cx), toV(cz));
    ctx.scale((rx / sx) * w, (rz / sz) * h);
    const g = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(0.75, color.replace(/[\d.]+\)$/, '0.62)'));
    g.addColorStop(1, 'rgba(205,209,204,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  coreGrad(1900, 2400, 2100, 2300, 'rgba(214,216,212,0.88)');
  coreGrad(5200, 3200, 2450, 2200, 'rgba(212,213,208,0.86)');

  // subtle paving grid in the urban core for human scale
  ctx.strokeStyle = 'rgba(128,136,132,0.12)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 16) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gz = 0; gz < h; gz += 16) {
    ctx.beginPath();
    ctx.moveTo(0, gz);
    ctx.lineTo(w, gz);
    ctx.stroke();
  }

  // slim green riverfront park belt along Ganjiang River and lakes (~70-110 m, never covering streets)
  const drawPoly = (poly: number[][], strokeStyle: string, lineWidth: number, fillStyle?: string) => {
    if (!poly.length) return;
    ctx.beginPath();
    poly.forEach(([x, z], i) => {
      if (i === 0) ctx.moveTo(toU(x), toV(z));
      else ctx.lineTo(toU(x), toV(z));
    });
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  for (const poly of manifest.water.river.polygons) {
    drawPoly(poly, 'rgba(124,158,112,0.62)', 12, '#7d9e72');
    drawPoly(poly, 'rgba(156,180,140,0.45)', 6);
  }
  for (const lake of manifest.water.lakes) {
    drawPoly(lake.polygon, 'rgba(124,158,112,0.52)', 7, '#85a67a');
  }

  // curated garden reserves (Tengwangge north garden and lakes)
  for (const zone of PARK_ZONES) {
    ctx.save();
    ctx.translate(toU(zone.x), toV(zone.z));
    ctx.scale((zone.rx / sx) * w, (zone.rz / sz) * h);
    ctx.fillStyle = 'rgba(126,166,108,0.92)';
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // fine concrete grain
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = h01(i * 19 + 3) > 0.5 ? 'rgba(255,255,250,0.10)' : 'rgba(68,78,70,0.08)';
    ctx.fillRect(h01(i * 23) * w, h01(i * 29) * h, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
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

/** Paired night-emissive window mask matching createFacadeTexture() pixel-for-pixel. */
export function createFacadeEmissiveTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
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
    for (let col = 0; col < cols; col++) {
      const r1 = h01(r * 31 + col * 17 + 5);
      if (r1 <= 0.66) continue;
      const x = u0 + col * cw + cw * 0.2;
      const ww = cw * 0.6;
      const wh = rh * 0.5;
      const wy = y + rh * 0.18;
      ctx.fillStyle = r1 > 0.88 ? '#d6e9ff' : '#ffd285';
      ctx.beginPath();
      ctx.roundRect(x + 1, wy + 1, ww - 2, wh - 2, 2);
      ctx.fill();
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

/** High-frequency neutral grain + organic turf mottling multiplied over the ground map in world space. */
export function createGroundDetailTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 320; i++) {
    const x = h01(i * 5 + 1) * size;
    const y = h01(i * 5 + 2) * size;
    const r = 6 + h01(i * 5 + 3) * 18;
    const bright = h01(i * 5 + 4) > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.14)' : 'rgba(130,136,128,0.14)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 3600; i++) {
    const x = h01(i * 11 + 7) * size;
    const y = h01(i * 11 + 13) * size;
    const v = h01(i * 11 + 17) > 0.5 ? 248 : 162;
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export interface WaterLook {
  material: THREE.ShaderMaterial;
  update(elapsed: number): void;
  applyAtmosphere(opts: {
    color: number;
    specular: number;
    skyHorizon: number;
    sunOffset: [number, number, number];
    fogColor: number;
    fogNear: number;
    fogFar: number;
  }): void;
  dispose(): void;
}

/** Lightweight GLSL river/lake water with dual-layer procedural ripples, Fresnel sky sheen and sun glint. */
export function createWaterLook(): WaterLook {
  const uniforms = {
    uTime: { value: 0 },
    uWaterColor: { value: new THREE.Color(0x4b93bf) },
    uSpecular: { value: new THREE.Color(0xd9eefc) },
    uSkyColor: { value: new THREE.Color(0xd9ecf7) },
    uSunDir: { value: new THREE.Vector3(160, 220, 120).normalize() },
    uFogColor: { value: new THREE.Color(0xcfe2f0) },
    uFogNear: { value: 760 },
    uFogFar: { value: 3300 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    vertexShader: `
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uWaterColor;
      uniform vec3 uSpecular;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      float wave(vec2 p) {
        float w = sin(p.x * 0.14 + uTime * 0.55) * cos(p.y * 0.11 - uTime * 0.42);
        w += 0.5 * sin(p.x * 0.31 - p.y * 0.24 + uTime * 0.85);
        w += 0.25 * cos(p.x * 0.67 + p.y * 0.53 - uTime * 1.15);
        w += 0.10 * sin(p.x * 1.85 + p.y * 1.15 + uTime * 2.2);
        w += 0.07 * sin(p.x * 0.9 - p.y * 2.4 - uTime * 1.8);
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float eps = 0.85;
        float h = wave(p);
        float hx = wave(p + vec2(eps, 0.0));
        float hz = wave(p + vec2(0.0, eps));
        vec3 N = normalize(vec3((h - hx) * 0.18, 1.0, (h - hz) * 0.18));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float band = 0.92 + 0.08 * sin(p.x * 0.015 + p.y * 0.008 + uTime * 0.15);
        vec3 baseCol = uWaterColor * (band + h * 0.045);
        vec3 col = mix(baseCol, uSkyColor, mix(0.10, 0.64, fresnel));

        vec3 H = normalize(uSunDir + V);
        float glint = pow(max(dot(N, H), 0.0), 64.0) * 0.58;
        col += uSpecular * glint;

        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.94);
      }
    `,
  });
  return {
    material,
    update: (elapsed) => {
      uniforms.uTime.value = elapsed;
    },
    applyAtmosphere: (opts) => {
      uniforms.uWaterColor.value.setHex(opts.color);
      uniforms.uSpecular.value.setHex(opts.specular);
      uniforms.uSkyColor.value.setHex(opts.skyHorizon);
      uniforms.uSunDir.value.set(opts.sunOffset[0], opts.sunOffset[1], opts.sunOffset[2]).normalize();
      uniforms.uFogColor.value.setHex(opts.fogColor);
      uniforms.uFogNear.value = opts.fogNear;
      uniforms.uFogFar.value = opts.fogFar;
    },
    dispose: () => {
      material.dispose();
    },
  };
}

export interface RiverReflections {
  group: THREE.Group;
  applyTimeOfDay(tod: 'day' | 'dusk' | 'night'): void;
  update(elapsed: number): void;
  dispose(): void;
}

function createReflectionBandTexture(colorHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  // Broken horizontal ripple shimmer bands simulating bridge and skyline reflections on Ganjiang River.
  for (let y = 0; y < h; y += 3) {
    const t = y / h;
    const edgeFade = Math.sin(t * Math.PI);
    const shimmer = 0.25 + 0.75 * h01(y * 17 + 3);
    const barW = w * (0.35 + 0.65 * edgeFade * shimmer);
    const xOff = (w - barW) * 0.5 + (h01(y * 13 + 7) - 0.5) * 10;
    const alpha = Math.pow(edgeFade, 0.75) * (0.18 + 0.45 * shimmer);
    ctx.fillStyle = colorHex;
    ctx.globalAlpha = alpha;
    ctx.fillRect(xOff, y, barW, 2);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lightweight additive water shimmer bands under bridges and key riverfront landmarks (zero extra render pass). */
export function buildRiverReflections(manifest: Manifest): RiverReflections {
  const group = new THREE.Group();
  group.name = 'river_reflections';
  const mats: THREE.MeshBasicMaterial[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const textures: THREE.CanvasTexture[] = [];
  const baseOpacities: number[] = [];

  const addBand = (x: number, z: number, width: number, length: number, rotY: number, colorHex: string, opacity: number) => {
    const tex = createReflectionBandTexture(colorHex);
    if (tex) textures.push(tex);
    const geo = new THREE.PlaneGeometry(width, length);
    geo.rotateX(-Math.PI / 2);
    geos.push(geo);
    const mat = new THREE.MeshBasicMaterial({
      map: tex ?? undefined,
      color: tex ? 0xffffff : new THREE.Color(colorHex),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    mats.push(mat);
    baseOpacities.push(opacity);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.11, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };

  for (const b of manifest.bridges) {
    if (b.kind === 'tunnel') continue;
    const mx = (b.x1 + b.x2) / 2;
    const mz = (b.z1 + b.z2) / 2;
    const dx = b.x2 - b.x1;
    const dz = b.z2 - b.z1;
    const span = Math.hypot(dx, dz);
    const rotY = -Math.atan2(dz, dx);
    const col = b.id === 'br_bayidaqiao' ? '#ff8b54' : b.id === 'br_chaoyangdaqiao' ? '#ffbd55' : '#ffe29e';
    // two flanking shimmer ribbons parallel to the bridge span
    addBand(mx, mz + 24, span * 0.88, 34, rotY, col, 0.56);
    addBand(mx, mz - 24, span * 0.88, 34, rotY, col, 0.56);
  }

  // Skyline glow shimmer bands near Honggutan CBD and Tengwangge along the river axis
  addBand(3050, 2150, 240, 620, 0.18, '#ffd480', 0.44); // Qiushui / Greenland / Tengwangge corridor
  addBand(3180, 2320, 180, 480, 0.18, '#8ec2ff', 0.36); // CBD cool glass shimmer
  addBand(2600, 3200, 210, 520, 0.22, '#ff9f66', 0.32); // Mid-river warm glow
  addBand(2050, 4200, 220, 460, 0.26, '#c89cff', 0.30); // Nanchang Star waterfront

  group.visible = false;

  const applyTimeOfDay = (tod: 'day' | 'dusk' | 'night') => {
    const mul = tod === 'day' ? 0 : tod === 'dusk' ? 0.36 : 0.85;
    group.visible = mul > 0;
    mats.forEach((m, i) => { m.opacity = baseOpacities[i] * mul; });
  };

  return {
    group,
    applyTimeOfDay,
    update: (elapsed) => {
      if (!group.visible) return;
      for (let i = 0; i < textures.length; i++) {
        textures[i].offset.y = (elapsed * (0.04 + (i % 3) * 0.015)) % 1;
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

function coloredTree(parts: { geo: THREE.BufferGeometry; color: number }[]): THREE.BufferGeometry {
  const merged = mergeColored(parts.map((p) => p.geo), parts.map((p) => new THREE.Color(p.color)));
  parts.forEach((p) => p.geo.dispose());
  // Bake gentle vertical AO + sunlit crown tint into vertex colours so canopies avoid flat plastic shading.
  const pos = merged.attributes.position;
  const col = merged.attributes.color;
  let maxY = 1;
  for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 1.6) {
      const trunkAO = 0.76 + 0.24 * Math.min(1, Math.max(0, y / 1.6));
      col.setXYZ(i, col.getX(i) * trunkAO, col.getY(i) * trunkAO, col.getZ(i) * trunkAO);
    } else {
      const t = Math.min(1, (y - 1.6) / Math.max(0.5, maxY - 1.6));
      const shade = 0.78 + 0.34 * t;
      col.setXYZ(i, Math.min(1, col.getX(i) * shade * (0.98 + 0.05 * t)), Math.min(1, col.getY(i) * shade), Math.min(1, col.getZ(i) * shade * (1.02 - 0.04 * t)));
    }
  }
  col.needsUpdate = true;
  return merged;
}

function branchGeo(radius: number, len: number, baseY: number, tilt: number, angle: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.55, radius, len, 5);
  geo.translate(0, len / 2, 0);
  geo.rotateZ(tilt);
  geo.rotateY(angle);
  geo.translate(0, baseY, 0);
  return geo;
}

/** Broad camphor tree: flared trunk, buttress roots, spreading branches and layered rounded canopy. */
function makeCamphorTree(): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
  const trunk = new THREE.CylinderGeometry(0.15, 0.26, 2.7, 7);
  trunk.translate(0, 1.35, 0);
  parts.push({ geo: trunk, color: 0x6a5038 });
  const flare = new THREE.CylinderGeometry(0.25, 0.4, 0.42, 7);
  flare.translate(0, 0.21, 0);
  parts.push({ geo: flare, color: 0x5b4531 });
  // buttress roots gripping the tree pit
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + 0.35;
    const root = new THREE.CylinderGeometry(0.055, 0.19, 0.72, 5);
    root.rotateZ(0.52);
    root.rotateY(a);
    root.translate(Math.cos(a) * 0.28, 0.26, Math.sin(a) * 0.28);
    parts.push({ geo: root, color: 0x58432f });
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.25 + 0.35;
    parts.push({ geo: branchGeo(0.07 + (i % 2) * 0.015, 1.3 + (i % 3) * 0.16, 1.8 + (i % 2) * 0.12, 0.62 + (i % 2) * 0.12, a), color: 0x614a35 });
  }
  const blobs: [number, number, number, number, number, number, number, number][] = [
    // r, detail, x, y, z, scaleX, scaleY, scaleZ
    [1.65, 1, 0, 3.65, 0, 1.14, 0.9, 1.06],
    [1.25, 1, -1.1, 3.35, 0.35, 1.06, 0.86, 1.0],
    [1.25, 1, 1.02, 3.45, -0.32, 1.08, 0.86, 1.02],
    [1.12, 0, 0.18, 4.55, -0.12, 1.08, 0.9, 1.02],
    [1.0, 0, 0.28, 3.15, 1.02, 1.06, 0.86, 1.0],
    [1.0, 0, -0.35, 3.45, -1.02, 1.05, 0.88, 1.0],
    [0.78, 0, 0.95, 4.25, 0.55, 1.0, 0.9, 1.0],
    [0.7, 0, -1.25, 4.05, -0.5, 1.04, 0.86, 1.02],
    [0.62, 0, 1.45, 3.15, 0.62, 1.0, 0.86, 1.0],
    [0.55, 0, -0.62, 2.82, 1.18, 1.02, 0.82, 1.0],
  ];
  const tones = [0x3f7a4c, 0x4c8b57, 0x468153, 0x5b9b65, 0x54925d, 0x3b7348, 0x6aa873, 0x447d50, 0x61a06b, 0x39703f];
  blobs.forEach(([r, detail, x, y, z, sx, sy, sz], i) => {
    const geo = new THREE.IcosahedronGeometry(r, detail);
    geo.scale(sx, sy, sz);
    geo.translate(x, y, z);
    parts.push({ geo, color: tones[i] });
  });
  // bright leaf sprays catching the sun on the canopy rim
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.6;
    const geo = new THREE.IcosahedronGeometry(0.46, 0);
    geo.scale(1.15, 0.72, 1.05);
    geo.translate(Math.cos(a) * 1.42, 3.95 + (i % 2) * 0.3, Math.sin(a) * 1.28);
    parts.push({ geo, color: 0x77b27b });
  }
  return coloredTree(parts);
}

/** Tall metasequoia: straight trunk with layered whorls of conical foliage and drooping boughs. */
function makeMetasequoiaTree(): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
  const trunk = new THREE.CylinderGeometry(0.085, 0.24, 5.8, 6);
  trunk.translate(0, 2.9, 0);
  parts.push({ geo: trunk, color: 0x6b533d });
  const flare = new THREE.CylinderGeometry(0.22, 0.36, 0.4, 6);
  flare.translate(0, 0.2, 0);
  parts.push({ geo: flare, color: 0x5b4633 });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + 0.2;
    const root = new THREE.CylinderGeometry(0.04, 0.14, 0.5, 5);
    root.rotateZ(0.5);
    root.rotateY(a);
    root.translate(Math.cos(a) * 0.24, 0.18, Math.sin(a) * 0.24);
    parts.push({ geo: root, color: 0x55412f });
  }
  const tiers: [number, number, number, number, number][] = [
    // radius, height, y centre, offset x, color
    [1.46, 1.5, 2.15, 0.02, 0x326644],
    [1.34, 1.55, 2.95, -0.03, 0x3a744b],
    [1.18, 1.5, 3.75, 0.03, 0x438151],
    [0.98, 1.42, 4.5, -0.02, 0x4e8d59],
    [0.78, 1.32, 5.2, 0.02, 0x5c9b65],
    [0.56, 1.2, 5.82, -0.01, 0x6aa873],
    [0.34, 1.05, 6.34, 0.01, 0x78b57e],
  ];
  tiers.forEach(([r, h, y, ox, color], i) => {
    const geo = new THREE.ConeGeometry(r, h, 8);
    geo.rotateY(i * 0.42);
    geo.translate(ox, y, i % 2 ? 0.04 : -0.04);
    parts.push({ geo, color });
  });
  // drooping lower boughs for a fuller silhouette
  for (let i = 0; i < 6; i++) {
    const a = i * (Math.PI / 3) + 0.5;
    const bough = new THREE.ConeGeometry(0.32, 1.0, 5);
    bough.rotateZ(Math.PI * 0.5);
    bough.rotateY(a);
    bough.translate(Math.cos(a) * (0.98 - (i % 2) * 0.1), 2.08 - (i % 2) * 0.16, Math.sin(a) * (0.98 - (i % 2) * 0.1));
    parts.push({ geo: bough, color: i % 2 ? 0x336743 : 0x3d7450 });
  }
  return coloredTree(parts);
}

/** Rounded osmanthus: dense canopy with leaf sprays and fragrant golden blossom clusters. */
function makeOsmanthusTree(): THREE.BufferGeometry {
  const parts: { geo: THREE.BufferGeometry; color: number }[] = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.23, 1.95, 6);
  trunk.translate(0, 0.98, 0);
  parts.push({ geo: trunk, color: 0x66503b });
  const flare = new THREE.CylinderGeometry(0.22, 0.36, 0.4, 6);
  flare.translate(0, 0.2, 0);
  parts.push({ geo: flare, color: 0x57432f });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.6 + 0.8;
    parts.push({ geo: branchGeo(0.06 + (i % 2) * 0.015, 1.05 + (i % 2) * 0.18, 1.42, 0.58 + (i % 2) * 0.1, a), color: 0x5e4835 });
  }
  const blobs: [number, number, number, number, number, number, number, number][] = [
    [1.5, 1, 0, 3.0, 0, 1.12, 0.94, 1.08],
    [1.12, 1, -0.95, 2.72, 0.26, 1.04, 0.88, 1.0],
    [1.05, 0, 0.92, 2.82, -0.24, 1.06, 0.88, 1.02],
    [0.95, 0, 0.14, 3.82, -0.08, 1.05, 0.9, 1.02],
    [0.85, 0, 0.2, 2.62, 0.92, 1.05, 0.86, 1.0],
    [0.78, 0, -0.22, 2.64, -0.9, 1.04, 0.86, 1.0],
    [0.68, 0, 1.22, 3.24, 0.32, 1.02, 0.88, 1.0],
    [0.64, 0, -1.16, 3.24, -0.2, 1.02, 0.86, 1.0],
  ];
  const tones = [0x3e7a4a, 0x4c8a56, 0x468153, 0x5c9a65, 0x4a8753, 0x3c7547, 0x63a06b, 0x528f5c];
  blobs.forEach(([r, detail, x, y, z, sx, sy, sz], i) => {
    const geo = new THREE.IcosahedronGeometry(r, detail);
    geo.scale(sx, sy, sz);
    geo.translate(x, y, z);
    parts.push({ geo, color: tones[i] });
  });
  // light leaf sprays around the crown
  for (let i = 0; i < 4; i++) {
    const a = i * 1.5 + 0.4;
    const geo = new THREE.IcosahedronGeometry(0.42, 0);
    geo.scale(1.1, 0.72, 1.05);
    geo.translate(Math.cos(a) * 1.18, 3.42 + (i % 2) * 0.26, Math.sin(a) * 1.05);
    parts.push({ geo, color: 0x79b57c });
  }
  const blossoms: [number, number, number][] = [
    [0.55, 3.35, 1.18], [-0.62, 3.12, 1.0], [1.1, 3.22, 0.35], [-1.15, 2.95, 0.35],
    [0.45, 4.15, 0.85], [-0.35, 4.32, 0.42], [0.98, 3.85, -0.55], [-0.85, 3.55, -0.72],
    [0.15, 3.5, -1.15], [0.35, 2.75, 1.25], [-0.25, 3.88, -0.95], [1.35, 2.9, -0.12],
    [-1.28, 3.45, 0.55], [0.78, 4.05, 0.9], [-0.72, 2.92, 1.1], [1.15, 3.55, 0.95],
    [-0.92, 3.95, 0.72], [0.12, 2.62, 0.42],
  ];
  blossoms.forEach(([x, y, z], i) => {
    const geo = new THREE.IcosahedronGeometry(0.115, 0);
    geo.scale(1.15, 0.95, 1.15);
    geo.translate(x, y, z);
    parts.push({ geo, color: i % 3 === 0 ? 0xffdb7a : 0xf0be4c });
  });
  return coloredTree(parts);
}

/** Street and park trees: camphor, metasequoia and osmanthus, vertex coloured. */
export function makeTreeGeometries(): THREE.BufferGeometry[] {
  return [makeCamphorTree(), makeMetasequoiaTree(), makeOsmanthusTree()];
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

export interface TreeSpot { x: number; z: number; s: number; r: number; v?: number; pit?: boolean }

/**
 * Scatter street trees along OSM roads, bucketed by 800 m tile, skipping
 * water, carriageways, junction discs, crossing decks, and nearby trees.
 * Deterministic so reloads keep the same avenue trees.
 */
export function scatterTrees(manifest: Manifest): Map<string, TreeSpot[]> {
  const out = new Map<string, TreeSpot[]>();
  const tile = manifest.tile_size_m;
  const cols = manifest.grid.cols;
  const rows = manifest.grid.rows;
  const maxX = spanX(manifest);
  const maxZ = spanZ(manifest);
  const spacing = 46;
  const treeCell = 4;
  const placed = new Map<string, [number, number][]>();
  const tooClose = (x: number, z: number, minD: number): boolean => {
    const cx = Math.floor(x / treeCell);
    const cz = Math.floor(z / treeCell);
    const minD2 = minD * minD;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = placed.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ex = list[i][0] - x;
          const ez = list[i][1] - z;
          if (ex * ex + ez * ez < minD2) return true;
        }
      }
    }
    return false;
  };
  const recordPlaced = (x: number, z: number): void => {
    const key = `${Math.floor(x / treeCell)},${Math.floor(z / treeCell)}`;
    let list = placed.get(key);
    if (!list) { list = []; placed.set(key, list); }
    list.push([x, z]);
  };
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
        // Place tree pits outside the 2.6 m raised sidewalk so soil/grates stay flush and grounded.
        const off = road.width / 2 + 3.45 + h01(seq * 7) * 0.6;
        const cx = x1 + ux * d + -uz * off * side;
        const cz = z1 + uz * d + ux * off * side;
        d += spacing;
        side = -side;
        if (cx < 6 || cz < 6 || cx > maxX - 6 || cz > maxZ - 6) continue;
        if (h01(seq * 11) > 0.78) continue; // gaps in the street planting
        const tx = Math.round(cx * 10) / 10;
        const tz = Math.round(cz * 10) / 10;
        const s = 0.75 + h01(seq * 13) * 0.55;
        if (inWater(tx, tz, manifest)) continue;
        // Keep trunk and raised tree pit (half-diagonal ~1.22*s) clear of every carriageway & junction.
        if (isNearRoad(tx, tz, manifest, Math.max(1.2, 1.0 * s))) continue;
        if (tooClose(tx, tz, 3.0)) continue;
        const col = Math.min(cols - 1, Math.max(0, Math.floor(tx / tile)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(tz / tile)));
        const key = `t_${col}_${row}`;
        let list = out.get(key);
        if (!list) { list = []; out.set(key, list); }
        if (list.length >= 110) continue;
        list.push({
          x: tx, z: tz,
          s, r: h01(seq * 17) * Math.PI * 2,
          v: Math.floor(h01(seq * 19) * 3) % 3,
          pit: true,
        });
        recordPlaced(tx, tz);
      }
      acc = (acc + len) % spacing;
    }
  }
  for (const spot of LAWN_TREES) {
    if (spot.x < 6 || spot.z < 6 || spot.x > maxX - 6 || spot.z > maxZ - 6) continue;
    if (inWater(spot.x, spot.z, manifest)) continue;
    if (isNearRoad(spot.x, spot.z, manifest, 0.5)) continue;
    const col = Math.min(cols - 1, Math.max(0, Math.floor(spot.x / tile)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(spot.z / tile)));
    const key = `t_${col}_${row}`;
    const list = out.get(key) ?? [];
    if (list.length >= 130) continue;
    if (tooClose(spot.x, spot.z, 2.4)) continue;
    list.push({ x: spot.x, z: spot.z, s: spot.s, r: spot.r, v: spot.v });
    out.set(key, list);
    recordPlaced(spot.x, spot.z);
  }
  return out;
}
