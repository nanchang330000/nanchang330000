import * as THREE from 'three';
import type { Manifest } from './contentTypes';
import { inWater, isNearRoad, spanX, spanZ } from './worldMath';
import { LAWN_TREES, LAWNS, PARK_ZONES } from './greenery';
import { buildLandmarkClearance } from './collision';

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
  tex.anisotropy = 8;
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
  tex.anisotropy = 8;
  return tex;
}

/**
 * Facade texture: the top-left swatch is the roof colour, the rest is a grid of
 * floors and windows. Together with makeFacadeGeometry the top/bottom faces of
 * every building sample the roof swatch while walls sample the window grid.
 */
export function createFacadeTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f5efe4';
  ctx.fillRect(0, 0, size, size);
  // subtle concrete/plaster surface grain across walls
  for (let i = 0; i < 6500; i++) {
    ctx.fillStyle = h01(i * 11 + 3) > 0.5 ? 'rgba(255,253,248,0.14)' : 'rgba(96,86,74,0.08)';
    ctx.fillRect(h01(i * 13 + 7) * size, h01(i * 17 + 11) * size, 2, 2);
  }
  // roof swatch (u,v < 0.08)
  ctx.fillStyle = '#b4ab9c';
  ctx.fillRect(0, 0, 44, 44);
  ctx.fillStyle = '#9e9484';
  ctx.fillRect(0, 0, 44, 8);
  const u0 = 46;
  const u1 = size;
  const v0 = 46;
  const v1 = size;
  const cols = 9;
  const rows = 12;
  const cw = (u1 - u0) / cols;
  const rh = (v1 - v0) / rows;
  // subtle vertical pilaster seams breaking horizontal monotony
  for (let col = 0; col <= cols; col++) {
    const px = u0 + col * cw;
    ctx.fillStyle = 'rgba(110,100,88,0.07)';
    ctx.fillRect(px - 1, v0, 2, v1 - v0);
  }
  for (let r = 0; r < rows; r++) {
    const y = v0 + r * rh;
    // subtle floor-by-floor tonal banding
    if (r % 2 === 1) {
      ctx.fillStyle = 'rgba(120,108,92,0.045)';
      ctx.fillRect(u0, y, u1 - u0, rh);
    }
    // floor slab shadow line + drip edge highlight
    ctx.fillStyle = 'rgba(84,74,60,0.20)';
    ctx.fillRect(u0, y + rh - 5, u1 - u0, 4.5);
    ctx.fillStyle = 'rgba(255,252,244,0.52)';
    ctx.fillRect(u0, y + 2, u1 - u0, 3);
    for (let col = 0; col < cols; col++) {
      const x = u0 + col * cw + cw * 0.2;
      const ww = cw * 0.6;
      const wh = rh * 0.5;
      const wy = y + rh * 0.18;
      const rn = h01(r * 31 + col * 17 + 5);
      const rn2 = h01(r * 13 + col * 7);
      const lit = rn > 0.82;
      ctx.fillStyle = lit
        ? '#e8c98a'
        : rn2 > 0.66
          ? '#6f859a'
          : rn2 > 0.33
            ? '#849bae'
            : '#7a8a93';
      ctx.beginPath();
      ctx.roundRect(x, wy, ww, wh, 4.2);
      ctx.fill();
      // soft curtain hint inside half of the unlit windows
      if (!lit && rn2 < 0.48) {
        ctx.fillStyle = 'rgba(232,226,214,0.24)';
        ctx.fillRect(x + 2, wy + 2, ww * 0.32, wh - 4);
      }
      // slim center mullion + sill shadow
      ctx.fillStyle = 'rgba(56,60,66,0.34)';
      ctx.fillRect(x + ww * 0.5 - 1, wy, 2, wh);
      ctx.strokeStyle = 'rgba(58,60,64,0.36)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.fillRect(x + 2.5, wy + 2.5, ww * 0.42, wh * 0.26);
      ctx.fillStyle = 'rgba(72,64,54,0.22)';
      ctx.fillRect(x - 2, wy + wh + 1, ww + 4, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Paired night-emissive window mask matching createFacadeTexture() pixel-for-pixel. */
export function createFacadeEmissiveTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const u0 = 46;
  const u1 = size;
  const v0 = 46;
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
      ctx.roundRect(x + 2, wy + 2, ww - 4, wh - 4, 3.5);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  // Centered around mid-gray so mix(0.70, 1.18, ...) reads as weathered stone/concrete variation.
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, size, size);
  // Large soft wear/weathering clouds.
  for (let i = 0; i < 240; i++) {
    const x = h01(i * 5 + 1) * size;
    const y = h01(i * 5 + 2) * size;
    const rx = 22 + h01(i * 5 + 3) * 70;
    const ry = rx * (0.45 + h01(i * 5 + 9) * 0.55);
    const bright = h01(i * 5 + 4) > 0.5;
    ctx.fillStyle = bright ? 'rgba(236,236,230,0.26)' : 'rgba(56,58,54,0.28)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rx, ry, h01(i * 7 + 3) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Mid-scale mottling and soft chipped patches.
  for (let i = 0; i < 900; i++) {
    const x = h01(i * 11 + 5) * size;
    const y = h01(i * 11 + 7) * size;
    const r = 2 + h01(i * 11 + 3) * 9;
    const v = h01(i * 11 + 17) > 0.5 ? 232 : 62;
    ctx.fillStyle = `rgba(${v},${v},${v - 4},${0.22 + h01(i * 11 + 19) * 0.24})`;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, r, r * (0.5 + h01(i * 13 + 1) * 0.5), h01(i * 13 + 5) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Fine aggregate speckle for close-range grain.
  for (let i = 0; i < 14000; i++) {
    const x = h01(i * 17 + 3) * size;
    const y = h01(i * 17 + 9) * size;
    const v = h01(i * 17 + 21) > 0.5 ? 236 : 54;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.20 + h01(i * 17 + 23) * 0.26})`;
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  // Faint hairline micro-cracks / expansion joints scattered across the surface.
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let x = h01(i * 23 + 1) * size;
    let y = h01(i * 23 + 3) * size;
    let a = h01(i * 23 + 5) * Math.PI * 2;
    ctx.strokeStyle = 'rgba(52,54,50,0.26)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let seg = 0; seg < 6; seg++) {
      a += (h01(i * 29 + seg * 7) - 0.5) * 1.1;
      x += Math.cos(a) * (8 + h01(i * 31 + seg) * 14);
      y += Math.sin(a) * (8 + h01(i * 37 + seg) * 14);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 8;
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
        // Non-collinear rotated wave directions + gentle domain warp to avoid periodic moire stripes.
        vec2 q = p + vec2(sin(p.y * 0.023 + uTime * 0.09), cos(p.x * 0.019 - uTime * 0.07)) * 6.5;
        float w = 0.45 * sin(dot(q, vec2(0.085, 0.052)) + uTime * 0.48);
        w += 0.34 * sin(dot(q, vec2(-0.068, 0.118)) - uTime * 0.39);
        w += 0.24 * cos(dot(q, vec2(0.19, -0.14)) + uTime * 0.72);
        w += 0.16 * sin(dot(p, vec2(0.37, 0.41)) - uTime * 1.05);
        w += 0.10 * cos(dot(p, vec2(-0.62, 0.29)) + uTime * 1.38);
        w += 0.06 * sin(dot(p, vec2(1.13, -0.87)) - uTime * 1.9);
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float distFade = 1.0 - smoothstep(140.0, 920.0, vFogDepth);
        float eps = 0.9;
        float h = wave(p);
        float hx = wave(p + vec2(eps, 0.0));
        float hz = wave(p + vec2(0.0, eps));
        float nStrength = 0.15 * mix(0.22, 1.0, distFade);
        vec3 N = normalize(vec3((h - hx) * nStrength, 1.0, (h - hz) * nStrength));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float swell = 0.96 + 0.04 * sin(dot(p, vec2(0.007, -0.011)) + uTime * 0.12) * distFade;
        vec3 baseCol = uWaterColor * (swell + h * 0.032 * distFade);
        vec3 col = mix(baseCol, uSkyColor, mix(0.08, 0.52, fresnel));

        vec3 H = normalize(uSunDir + V);
        float glint = pow(max(dot(N, H), 0.0), 64.0) * 0.52 * mix(0.35, 1.0, distFade);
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

type TreePart = { geo: THREE.BufferGeometry; color: number };

/** Weighted species pick so most street trees stay camphor/metasequoia/osmanthus with golden and flowering accents. */
export function pickTreeVariant(h: number): number {
  const x = ((h % 1) + 1) % 1;
  if (x < 0.5) return 0;
  if (x < 0.68) return 1;
  if (x < 0.82) return 2;
  if (x < 0.9) return 3;
  if (x < 0.95) return 4;
  return 5;
}

function tintColor(hex: number, mul: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * mul)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * mul)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * mul)));
  return (r << 16) | (g << 8) | b;
}

function treeHash(n: number): number {
  let t = (Math.floor(n) * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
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

/** Smooth tapered trunk with integrated root flare and soft buttress ridges (paper-cut bark base). */
function trunkGeo(o: {
  height: number; baseR: number; topR: number;
  flare: number; lobes: number; lobeStrength: number; lobeHeight: number;
  seed: number; segments: number; rings: number; lean: number;
}): THREE.BufferGeometry {
  const segs = o.segments;
  const rings = o.rings;
  const pos: number[] = [];
  const idx: number[] = [];
  const phase = treeHash(o.seed * 7 + 3) * Math.PI * 2;
  const leanX = (treeHash(o.seed * 11 + 5) - 0.5) * 2 * o.lean * o.height;
  const leanZ = (treeHash(o.seed * 13 + 9) - 0.5) * 2 * o.lean * o.height;
  for (let j = 0; j <= rings; j++) {
    const t = Math.pow(j / rings, 1.35);
    const y = t * o.height;
    const taper = o.topR + (o.baseR - o.topR) * Math.pow(1 - t, 0.92);
    const flare = o.baseR * o.flare * Math.exp(-y / (o.height * 0.14 + 0.22));
    const lobeW = o.lobeStrength * Math.exp(-y / o.lobeHeight);
    const ox = leanX * t * t;
    const oz = leanZ * t * t;
    for (let i = 0; i <= segs; i++) {
      const a = 0.16 + (i / segs) * Math.PI * 2;
      const lobe = 0.5 + 0.5 * Math.cos(o.lobes * a + phase);
      const r = taper + flare * (1 + lobeW * 1.6 * Math.pow(lobe, 2.4));
      const wob = 1 + 0.035 * Math.sin(a * 3 + y * 0.85 + phase) * Math.min(1, y * 0.7);
      pos.push(ox + Math.cos(a) * r * wob, y, oz + Math.sin(a) * r * wob);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const p0 = j * (segs + 1) + i;
      const p1 = p0 + segs + 1;
      // Winding: outward-facing quads (x increases with angle, y increases with ring).
      idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let j = 0; j <= rings; j++) {
    const a = j * (segs + 1);
    const b = a + segs;
    const nx = nrm.getX(a) + nrm.getX(b), ny = nrm.getY(a) + nrm.getY(b), nz = nrm.getZ(a) + nrm.getZ(b);
    const len = Math.hypot(nx, ny, nz) || 1;
    nrm.setXYZ(a, nx / len, ny / len, nz / len);
    nrm.setXYZ(b, nx / len, ny / len, nz / len);
  }
  return geo;
}

function branchFromGeo(radius: number, len: number, base: [number, number, number], tilt: number, angle: number, seg = 5): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.46, radius, len, Math.max(4, seg), 1, true);
  geo.translate(0, len / 2, 0);
  geo.rotateZ(tilt);
  geo.rotateY(angle);
  geo.translate(base[0], base[1], base[2]);
  return geo;
}

function limbFrom(bx: number, by: number, bz: number, tilt: number, angle: number, len: number): [number, number, number] {
  return [
    bx - Math.sin(tilt) * Math.cos(angle) * len,
    by + Math.cos(tilt) * len,
    bz + Math.sin(tilt) * Math.sin(angle) * len,
  ];
}

// ---------------------------------------------------------------------------
// Paper-cut bonsai trees: solid two-tone scalloped cloud pads
// ---------------------------------------------------------------------------

function padOutline(theta: number, radius: number, lobes: number, phase: number): number {
  const scallop = Math.pow(Math.abs(Math.cos(lobes * theta + phase)), 0.62);
  return radius * (0.845 + 0.155 * scallop) * (1 + 0.045 * Math.sin(2 * theta + phase * 1.3));
}

function padPoint(
  lx: number, ly: number, lz: number,
  cx: number, cy: number, cz: number,
  yaw: number, tiltX: number, tiltZ: number,
): [number, number, number] {
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  let x = lx * ca + lz * sa;
  let z = -lx * sa + lz * ca;
  let y = ly;
  const ct = Math.cos(tiltX), st = Math.sin(tiltX);
  const y1 = y * ct - z * st;
  const z1 = y * st + z * ct;
  y = y1; z = z1;
  const c2 = Math.cos(tiltZ), s2 = Math.sin(tiltZ);
  const x2 = x * c2 - y * s2;
  const y2 = x * s2 + y * c2;
  return [cx + x2, cy + y2, cz + z];
}

function cloudPadParts(
  parts: TreePart[],
  cx: number, cy: number, cz: number,
  radius: number, thick: number,
  opts: {
    lobes?: number; phase?: number; yaw?: number; tiltX?: number; tiltZ?: number;
    sides?: number; topColor: number; rimColor: number;
  },
): void {
  const sides = opts.sides ?? 18;
  const lobes = opts.lobes ?? 4;
  const phase = opts.phase ?? 0;
  const yaw = opts.yaw ?? 0;
  const tiltX = opts.tiltX ?? 0;
  const tiltZ = opts.tiltZ ?? 0;
  const rings: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const th = (i / sides) * Math.PI * 2;
    rings.push([th, padOutline(th, radius, lobes, phase)]);
  }
  const P = (th: number, rr: number, yy: number): [number, number, number] =>
    padPoint(Math.cos(th) * rr, yy, Math.sin(th) * rr, cx, cy, cz, yaw, tiltX, tiltZ);

  // Top domed cap (light paper-cut layer).
  {
    const pos: number[] = [];
    const idx: number[] = [];
    const tc = P(0, 0, thick);
    pos.push(tc[0], tc[1], tc[2]);
    const addRing = (frac: number, yy: number): number => {
      const base = pos.length / 3;
      for (const [th, rr] of rings) {
        const p = P(th, rr * frac, yy);
        pos.push(p[0], p[1], p[2]);
      }
      return base;
    };
    const aBase = addRing(0.56, thick * 0.96);
    const bBase = addRing(0.93, thick * 0.78);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      idx.push(0, aBase + j, aBase + i);
      idx.push(aBase + i, aBase + j, bBase + j, aBase + i, bBase + j, bBase + i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    parts.push({ geo, color: opts.topColor });
  }

  // Rim, tucked underside and bottom cap (dark paper-cut layer).
  {
    const pos: number[] = [];
    const idx: number[] = [];
    const addRing = (frac: number, yy: number): number => {
      const base = pos.length / 3;
      for (const [th, rr] of rings) {
        const p = P(th, rr * frac, yy);
        pos.push(p[0], p[1], p[2]);
      }
      return base;
    };
    const bBase = addRing(0.93, thick * 0.78);
    const cBase = addRing(1.0, thick * 0.50);
    const dBase = addRing(0.86, thick * 0.08);
    const bc = P(0, 0, 0);
    const bottom = pos.length / 3;
    pos.push(bc[0], bc[1], bc[2]);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      idx.push(bBase + i, bBase + j, cBase + j, bBase + i, cBase + j, cBase + i);
      idx.push(cBase + i, cBase + j, dBase + j, cBase + i, dBase + j, dBase + i);
      idx.push(dBase + j, bottom, dBase + i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    parts.push({ geo, color: opts.rimColor });
  }
}

interface PaperPalette {
  light: number;
  mid: number;
  dark: number;
  trunk: number;
  trunkShade: number;
  limb: number;
  accent?: number;
  accentRim?: number;
}

interface PaperSpecies {
  seed: number;
  trunkH: number;
  trunkR: number;
  topR: number;
  cr: number;
  ry: number;
  sides: number;
  palette: PaperPalette;
  conifer?: boolean;
  accentDots?: boolean;
}

function buildPaperTree(spec: PaperSpecies): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  const pal = spec.palette;
  const seed = spec.seed;
  const trunk = trunkGeo({
    height: spec.trunkH + 0.25, baseR: spec.trunkR, topR: spec.topR,
    flare: 0.55, lobes: 4, lobeStrength: 0.42, lobeHeight: 0.36,
    seed: seed * 17 + 3, segments: 10, rings: 6, lean: 0.03,
  });
  parts.push({ geo: trunk, color: pal.trunk });
  const top = [0, spec.trunkH, 0] as [number, number, number];

  if (spec.conifer) {
    // Tall metasequoia: overlapping scalloped paper-cut pagoda tiers tapering to a leader.
    const tiers = 8;
    const span = spec.trunkH - 0.35;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const y = 1.05 + t * span;
      const r = spec.cr * (1.0 - 0.84 * Math.pow(t, 0.92));
      const thick = 1.02 - 0.15 * t;
      cloudPadParts(parts, 0, y, 0, r, thick, {
        lobes: 5, phase: i * 1.7 + seed, yaw: i * 0.9,
        sides: 11, topColor: i % 3 === 1 ? pal.mid : pal.light, rimColor: pal.dark,
      });
    }
    // Brushed trunk leader tip.
    parts.push({ geo: branchFromGeo(0.07, 0.55, [0, spec.trunkH + 0.55, 0], 0.02, 0.4, 5), color: pal.limb });
    return mergeColored(parts.map((p) => p.geo), parts.map((p) => new THREE.Color(p.color)));
  }

  const cr = spec.cr;
  const ry = spec.ry;
  const cc: [number, number, number] = [0, spec.trunkH + ry * 0.62, 0];
  const pads: { dx: number; dy: number; dz: number; r: number; t: number; yaw: number; tone: 'light' | 'mid' | 'accent' }[] = [];
  pads.push({ dx: 0.04 * cr, dy: 0.05 * ry, dz: -0.03 * cr, r: cr * 0.98, t: cr * 0.58, yaw: treeHash(seed + 1) * Math.PI, tone: 'light' });
  const baseA = treeHash(seed + 2) * Math.PI * 2;
  for (let i = 0; i < 3; i++) {
    const a = baseA + (i / 3) * Math.PI * 2 + (treeHash(seed + 3 + i) - 0.5) * 0.35;
    const rr = cr * (0.54 + treeHash(seed + 8 + i) * 0.12);
    pads.push({
      dx: Math.cos(a) * rr, dy: (treeHash(seed + 12 + i) - 0.7) * 0.34 * ry, dz: Math.sin(a) * rr,
      r: cr * (0.60 + treeHash(seed + 16 + i) * 0.12), t: cr * (0.42 + treeHash(seed + 20 + i) * 0.08),
      yaw: treeHash(seed + 24 + i) * Math.PI, tone: i === 0 ? 'mid' : 'light',
    });
  }
  pads.push({
    dx: (treeHash(seed + 30) - 0.5) * 0.26 * cr, dy: ry * 0.64, dz: (treeHash(seed + 31) - 0.5) * 0.26 * cr,
    r: cr * 0.58, t: cr * 0.42, yaw: treeHash(seed + 32) * Math.PI, tone: 'light',
  });
  const a2 = baseA + Math.PI;
  pads.push({
    dx: Math.cos(a2) * cr * 0.50, dy: -ry * 0.34, dz: Math.sin(a2) * cr * 0.50,
    r: cr * 0.58, t: cr * 0.40, yaw: treeHash(seed + 34) * Math.PI, tone: 'mid',
  });
  if (pal.accent !== undefined && pal.accentRim !== undefined) {
    // Blossom overlay caps ride above the jade base pads.
    pads.push({
      dx: -0.12 * cr, dy: ry * 0.30, dz: 0.14 * cr, r: cr * 0.62, t: cr * 0.34,
      yaw: treeHash(seed + 41) * Math.PI, tone: 'accent',
    });
    pads.push({
      dx: 0.30 * cr, dy: ry * 0.12, dz: -0.30 * cr, r: cr * 0.48, t: cr * 0.30,
      yaw: treeHash(seed + 42) * Math.PI, tone: 'accent',
    });
  }

  // Boughs reaching into the pad cluster.
  for (let i = 0; i < 5; i++) {
    const ang = baseA + (i / 5) * Math.PI * 2 + (treeHash(seed + 50 + i) - 0.5) * 0.5;
    const ot = i === 0 ? 0.76 : 0.55 + treeHash(seed + 55 + i) * 0.4;
    const p0: [number, number, number] = [0, spec.trunkH * ot, 0];
    const reach = cr * (0.46 + treeHash(seed + 60 + i) * 0.16);
    const height = ry * (-0.16 + treeHash(seed + 65 + i) * 0.42);
    const p2: [number, number, number] = [cc[0] + Math.cos(ang) * reach, cc[1] + height, cc[2] + Math.sin(ang) * reach];
    const p1: [number, number, number] = [
      cc[0] * 0.42 + p2[0] * 0.58 + Math.cos(ang) * cr * 0.10,
      p0[1] * 0.42 + p2[1] * 0.58 + ry * 0.42,
      cc[2] * 0.42 + p2[2] * 0.58 + Math.sin(ang) * cr * 0.10,
    ];
    const r0 = spec.trunkR * (0.36 + treeHash(seed + 70 + i) * 0.08);
    const len = Math.hypot(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    const tilt = Math.acos(Math.max(-1, Math.min(1, (p2[1] - p0[1]) / Math.max(0.01, len))));
    const angle = Math.atan2(p2[2] - p0[2], p2[0] - p0[0]);
    parts.push({ geo: branchFromGeo(r0, len, p0, tilt, -angle, 5), color: pal.limb });
  }

  for (let i = 0; i < pads.length; i++) {
    const pd = pads[i];
    const topColor = pd.tone === 'accent' && pal.accent !== undefined ? pal.accent : pd.tone === 'mid' ? pal.mid : pal.light;
    const rimColor = pd.tone === 'accent' && pal.accentRim !== undefined ? pal.accentRim : pal.dark;
    cloudPadParts(parts, cc[0] + pd.dx, cc[1] + pd.dy, cc[2] + pd.dz, pd.r, pd.t, {
      lobes: 3 + (Math.floor(pd.r * 97 + seed * 13) % 2),
      phase: treeHash(seed + 80 + i) * Math.PI * 2,
      yaw: pd.yaw,
      tiltX: (treeHash(seed + 90 + i) - 0.5) * 0.2,
      tiltZ: (treeHash(seed + 95 + i) - 0.5) * 0.2,
      sides: spec.sides,
      topColor, rimColor,
    });
  }

  if (spec.accentDots && pal.accent !== undefined) {
    // Small gold osmanthus blossom dots on the upper pad.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + seed;
      const rr = cr * 0.42;
      const g = new THREE.OctahedronGeometry(0.11, 0);
      g.translate(Math.cos(a) * rr, cc[1] + ry * 0.86 + (i % 2) * 0.08, Math.sin(a) * rr * 0.8);
      parts.push({ geo: g, color: pal.accent });
    }
  }
  return mergeColored(parts.map((p) => p.geo), parts.map((p) => new THREE.Color(p.color)));
}

const PAPER_SPECIES: PaperSpecies[] = [
  {
    // Camphor: broad layered jade cloud crown.
    seed: 11, trunkH: 2.6, trunkR: 0.31, topR: 0.16, cr: 1.85, ry: 1.28, sides: 15,
    palette: { light: 0x7cba85, mid: 0x62a378, dark: 0x35765f, trunk: 0x734f37, trunkShade: 0x593c29, limb: 0x624430 },
  },
  {
    // Metasequoia: tall stacked pagoda tiers.
    seed: 23, trunkH: 7.4, trunkR: 0.27, topR: 0.03, cr: 1.75, ry: 1.1, sides: 12, conifer: true,
    palette: { light: 0x78b79b, mid: 0x5fa488, dark: 0x357765, trunk: 0x684c39, trunkShade: 0x503828, limb: 0x583f2d },
  },
  {
    // Osmanthus: compact warm-jade crown with gold blossom dots.
    seed: 37, trunkH: 2.0, trunkR: 0.26, topR: 0.13, cr: 1.38, ry: 0.98, sides: 13, accentDots: true,
    palette: { light: 0x8cc086, mid: 0x6fa87b, dark: 0x428066, trunk: 0x744f37, trunkShade: 0x593c29, limb: 0x614430, accent: 0xf4c95d },
  },
  {
    // Ginkgo: golden autumn pagoda-cloud crown echoing roof golds.
    seed: 53, trunkH: 2.8, trunkR: 0.28, topR: 0.14, cr: 1.50, ry: 1.42, sides: 14,
    palette: { light: 0xf3d677, mid: 0xdfb955, dark: 0xb28536, trunk: 0x74523a, trunkShade: 0x593c29, limb: 0x654832 },
  },
  {
    // Purple blossom: jade cloud base with lavender overlay caps.
    seed: 71, trunkH: 2.3, trunkR: 0.26, topR: 0.13, cr: 1.55, ry: 1.12, sides: 11,
    palette: {
      light: 0x6daa85, mid: 0x579574, dark: 0x397a63,
      accent: 0xb79be0, accentRim: 0x7b65ad,
      trunk: 0x644635, trunkShade: 0x4b3325, limb: 0x543b2c,
    },
  },
  {
    // Pink blossom: jade cloud base with soft rose overlay caps.
    seed: 89, trunkH: 2.1, trunkR: 0.24, topR: 0.12, cr: 1.40, ry: 1.00, sides: 11,
    palette: {
      light: 0x72ad89, mid: 0x5c9877, dark: 0x3d7d66,
      accent: 0xf2a7bd, accentRim: 0xc26e8b,
      trunk: 0x644635, trunkShade: 0x4b3325, limb: 0x543b2c,
    },
  },
];

/** Paper-cut landmark-style trees: six solid two-tone scalloped canopy species (vertex-coloured). */
export function makeTreeGeometries(): THREE.BufferGeometry[] {
  return PAPER_SPECIES.map((spec) => buildPaperTree(spec));
}

export interface TreeSpot { x: number; z: number; s: number; r: number; v?: number; pit?: boolean; y?: number }

/**
 * Scatter street trees along OSM roads, bucketed by 800 m tile, skipping
 * water, carriageways, junction discs, crossing decks, and nearby trees.
 * Deterministic so reloads keep the same avenue trees.
 */
export function scatterTrees(manifest: Manifest, content?: { landmarks?: { id: string; pos: { x: number; z: number }; radius_m?: number }[] }): Map<string, TreeSpot[]> {
  const out = new Map<string, TreeSpot[]>();
  const landmarkClear = content?.landmarks?.length ? buildLandmarkClearance(content.landmarks) : null;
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
        // Never plant avenue trees inside landmark buildings, plazas, approaches or curated lawns.
        if (landmarkClear && landmarkClear(tx, tz, 1.6)) continue;
        let inLawn = false;
        for (const l of LAWNS) {
          const nx = (tx - l.x) / (l.rx + 2.2), nz = (tz - l.z) / (l.rz + 2.2);
          if (nx * nx + nz * nz < 1) { inLawn = true; break; }
        }
        if (inLawn) continue;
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
          v: pickTreeVariant(h01(seq * 19)),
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
    list.push({ x: spot.x, z: spot.z, s: spot.s, r: spot.r, v: spot.v, ...(spot.y !== undefined ? { y: spot.y } : {}) });
    out.set(key, list);
    recordPlaced(spot.x, spot.z);
  }
  return out;
}
