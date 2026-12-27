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
type AtlasRect = { x: number; y: number; w: number; h: number };

const TREE_ATLAS = 1024;
const TREE_UV = {
  foliage: { x: 0, y: 0, w: 512, h: 512 },
  leafA: { x: 512, y: 0, w: 256, h: 256 },
  leafB: { x: 768, y: 0, w: 256, h: 256 },
  leafFlower: { x: 512, y: 256, w: 256, h: 256 },
  needleA: { x: 768, y: 256, w: 256, h: 256 },
  bark: { x: 0, y: 512, w: 256, h: 256 },
  leafTip: { x: 512, y: 512, w: 256, h: 256 },
  needleB: { x: 768, y: 512, w: 256, h: 256 },
  ginkgoA: { x: 0, y: 768, w: 256, h: 256 },
  ginkgoB: { x: 256, y: 768, w: 256, h: 256 },
  purpleCluster: { x: 512, y: 768, w: 256, h: 256 },
  pinkCluster: { x: 768, y: 768, w: 256, h: 256 },
} as const satisfies Record<string, AtlasRect>;

/** One 1024² atlas: opaque leaf field for canopy cores, bark, cutout leaf clusters and needle sprays. */
export function createTreeAtlasTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TREE_ATLAS;
  c.height = TREE_ATLAS;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, TREE_ATLAS, TREE_ATLAS);
  let seed = 0x1f2e3d4c;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) | 0;
    return ((seed >>> 0) % 100000) / 100000;
  };
  const pick = (arr: readonly string[]): string => arr[Math.floor(rnd() * arr.length) % arr.length];
  const paintLeaf = (x: number, y: number, len: number, wid: number, ang: number, color: string, alpha = 0.95): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(-len * 0.05, -wid, len * 0.5, 0);
    ctx.quadraticCurveTo(-len * 0.05, wid, -len * 0.5, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(0.7, wid * 0.08);
    ctx.beginPath();
    ctx.moveTo(-len * 0.42, 0);
    ctx.lineTo(len * 0.38, 0);
    ctx.stroke();
    ctx.restore();
  };

  // 1) Opaque leafy field used on solid canopy cores (tiles across its 512² cell).
  ctx.save();
  ctx.beginPath();
  ctx.rect(TREE_UV.foliage.x, TREE_UV.foliage.y, TREE_UV.foliage.w, TREE_UV.foliage.h);
  ctx.clip();
  ctx.fillStyle = '#386a47';
  ctx.fillRect(0, 0, 512, 512);
  const field = ['#326244', '#3c714e', '#478157', '#529061', '#5e9e6b', '#6bac76', '#7cba83'];
  for (let i = 0; i < 560; i++) {
    const x = rnd() * 512, y = rnd() * 512;
    const len = 13 + rnd() * 14, wid = 6 + rnd() * 6.5, ang = rnd() * Math.PI * 2;
    const light = Math.max(0, Math.min(1, 0.2 + rnd() * 0.52 + (1 - y / 512) * 0.22 + (1 - x / 512) * 0.1));
    const ci = Math.min(field.length - 1, Math.floor(light * field.length));
    for (const dx of [-512, 0, 512]) {
      for (const dy of [-512, 0, 512]) {
        if (x + dx > -22 && x + dx < 534 && y + dy > -22 && y + dy < 534) {
          paintLeaf(x + dx, y + dy, len, wid, ang, field[ci], 0.9);
        }
      }
    }
  }
  ctx.restore();

  // 2) Bark: opaque brown with vertical grooves, knots and mossy base.
  ctx.save();
  ctx.beginPath();
  ctx.rect(TREE_UV.bark.x, TREE_UV.bark.y, TREE_UV.bark.w, TREE_UV.bark.h);
  ctx.clip();
  ctx.fillStyle = '#6c543d';
  ctx.fillRect(TREE_UV.bark.x, TREE_UV.bark.y, 256, 256);
  for (let i = 0; i < 95; i++) {
    const x = TREE_UV.bark.x + rnd() * 256;
    const y0 = TREE_UV.bark.y + rnd() * 224;
    const len = 22 + rnd() * 96;
    ctx.strokeStyle = rnd() < 0.52 ? 'rgba(44,32,21,0.5)' : 'rgba(198,168,122,0.32)';
    ctx.lineWidth = 0.8 + rnd() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.quadraticCurveTo(x + (rnd() - 0.5) * 12, y0 + len * 0.5, x + (rnd() - 0.5) * 7, y0 + len);
    ctx.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const x = TREE_UV.bark.x + 20 + rnd() * 216, y = TREE_UV.bark.y + 20 + rnd() * 216;
    ctx.fillStyle = 'rgba(42,30,20,0.5)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rnd() * 4, 5 + rnd() * 7, rnd() * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,130,92,0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  const moss = ctx.createLinearGradient(0, TREE_UV.bark.y + 150, 0, TREE_UV.bark.y + 256);
  moss.addColorStop(0, 'rgba(82,102,58,0)');
  moss.addColorStop(1, 'rgba(76,96,54,0.38)');
  ctx.fillStyle = moss;
  ctx.fillRect(TREE_UV.bark.x, TREE_UV.bark.y + 140, 256, 116);
  ctx.restore();

  // 3) Cutout broadleaf clusters: twig fans with layered leaves (+ optional osmanthus blossoms).
  const paintCluster = (
    rect: AtlasRect,
    palette: readonly string[],
    leafLen: [number, number],
    leafWid: [number, number],
    stems: number,
    leavesPerStem: number,
    spread: number,
    flowers = false,
  ): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    // Paint inside a 15px transparent gutter to keep mipmaps from bleeding into opaque atlas cells.
    const ox = rect.x + 14, oy = rect.y + 14;
    const cx = ox + 114, cy = oy + 212;
    for (let i = 0; i < 24; i++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * spread * 1.85;
      const d = 18 + rnd() * 84;
      paintLeaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d - 6, 22 + rnd() * 12, 10 + rnd() * 6, a + (rnd() - 0.5) * 1.4, palette[0], 0.84);
    }
    for (let b = 0; b < stems; b++) {
      const t = stems === 1 ? 0 : (b / (stems - 1) - 0.5);
      let a = -Math.PI / 2 + t * spread;
      let px = cx + t * 26;
      let py = cy;
      const segLen = (112 + (1 - Math.abs(t)) * 38 + rnd() * 14) / 3;
      for (let g = 0; g < 3; g++) {
        a += t * 0.2 + (rnd() - 0.5) * 0.22;
        const nx = px + Math.cos(a) * segLen * 0.86;
        const ny = py + Math.sin(a) * segLen;
        ctx.strokeStyle = 'rgba(72,52,34,0.9)';
        ctx.lineWidth = 3.4 - g * 0.7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        const per = Math.ceil(leavesPerStem / 3);
        for (let l = 0; l < per; l++) {
          const tt = (l + 0.4) / per;
          const x = px + (nx - px) * tt;
          const y = py + (ny - py) * tt;
          const side = l % 2 ? 1 : -1;
          const la = a + side * (0.55 + rnd() * 0.5) + (rnd() - 0.5) * 0.2;
          const ll = leafLen[0] + rnd() * (leafLen[1] - leafLen[0]);
          const lw = leafWid[0] + rnd() * (leafWid[1] - leafWid[0]);
          const light = Math.max(0, Math.min(1, 0.26 + rnd() * 0.48 + (0.5 - t * side * 0.5) * 0.18 + ((oy + 232 - y) / 256) * 0.24));
          const ci = Math.min(palette.length - 1, Math.floor(light * palette.length));
          paintLeaf(x + Math.cos(la) * ll * 0.42, y + Math.sin(la) * ll * 0.42, ll, lw, la, palette[ci], 0.96);
        }
        px = nx;
        py = ny;
      }
      for (let l = 0; l < 5; l++) {
        const la = a + (rnd() - 0.5) * 1.5;
        const ll = leafLen[0] + rnd() * (leafLen[1] - leafLen[0]);
        paintLeaf(px + Math.cos(la) * ll * 0.42, py + Math.sin(la) * ll * 0.42, ll, leafWid[0] + rnd() * (leafWid[1] - leafWid[0]), la, palette[palette.length - 1 - (l % 2)], 0.95);
      }
    }
    if (flowers) {
      for (let i = 0; i < 24; i++) {
        const a = -Math.PI / 2 + (rnd() - 0.5) * spread * 1.85;
        const d = 16 + rnd() * 84;
        const fx = cx + Math.cos(a) * d, fy = cy + Math.sin(a) * d - 4;
        for (let p = 0; p < 4; p++) {
          const pa = p * Math.PI * 0.5 + i;
          ctx.fillStyle = p % 2 ? '#ffe08f' : '#f3bf50';
          ctx.beginPath();
          ctx.arc(fx + Math.cos(pa) * 2.4, fy + Math.sin(pa) * 2.4, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#c9862f';
        ctx.beginPath();
        ctx.arc(fx, fy, 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  // 4) Cutout conifer needle sprays.
  const paintNeedleSpray = (rect: AtlasRect, palette: readonly string[]): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const cx = rect.x + 14 + 114, cy = rect.y + 14 + 212;
    for (let b = 0; b < 5; b++) {
      const t = b / 4 - 0.5;
      let a = -Math.PI / 2 + t * 1.3 + (rnd() - 0.5) * 0.12;
      const len = 122 + (1 - Math.abs(t)) * 40 + rnd() * 14;
      let px = cx + t * 20, py = cy;
      const steps = Math.round(len / 4.1);
      for (let st = 0; st < steps; st++) {
        const tt = st / steps;
        a += (t * 0.18) / 3 + (rnd() - 0.5) * 0.05;
        const nx = px + Math.cos(a) * 4.1;
        const ny = py + Math.sin(a) * 4.1;
        if (st % 2 === 0) {
          ctx.strokeStyle = 'rgba(66,64,36,0.72)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
        for (const side of [-1, 1]) {
          const na = a + side * (0.82 + rnd() * 0.26);
          const nl = 13 + (1 - tt) * 8 + rnd() * 4;
          const ci = Math.min(palette.length - 1, Math.floor((0.16 + 0.52 * rnd() + 0.36 * tt) * palette.length));
          ctx.strokeStyle = palette[ci];
          ctx.lineWidth = 2.05;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl);
          ctx.stroke();
        }
        px = nx;
        py = ny;
      }
      for (let l = 0; l < 8; l++) {
        const na = a + (rnd() - 0.5) * 1.6;
        const nl = 12 + rnd() * 8;
        ctx.strokeStyle = palette[palette.length - 1 - (l % 2)];
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // 5) Ginkgo fans: golden fan-shaped leaves layered along twigs.
  const paintFan = (x: number, y: number, len: number, ang: number, color: string, alpha: number): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, len, -0.52, 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.7;
    for (const da of [-0.25, 0, 0.25]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(da) * len * 0.85, Math.sin(da) * len * 0.85);
      ctx.stroke();
    }
    ctx.restore();
  };
  const paintGinkgoCluster = (rect: AtlasRect, palette: readonly string[]): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const ox = rect.x + 14, oy = rect.y + 14;
    const cx = ox + 114, cy = oy + 212;
    // darker under-layer of fans
    for (let i = 0; i < 34; i++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * 2.0;
      const d = 12 + rnd() * 82;
      paintFan(cx + Math.cos(a) * d, cy + Math.sin(a) * d - 4, 8 + rnd() * 5, a + (rnd() - 0.5) * 1.6, palette[0], 0.85);
    }
    for (let b = 0; b < 6; b++) {
      const t = b / 5 - 0.5;
      let a = -Math.PI / 2 + t * 1.15;
      let px = cx + t * 24, py = cy;
      const segLen = (110 + (1 - Math.abs(t)) * 38 + rnd() * 12) / 3;
      for (let g = 0; g < 3; g++) {
        a += t * 0.2 + (rnd() - 0.5) * 0.2;
        const nx = px + Math.cos(a) * segLen * 0.86;
        const ny = py + Math.sin(a) * segLen;
        ctx.strokeStyle = 'rgba(78,58,36,0.88)';
        ctx.lineWidth = 2.8 - g * 0.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        for (let l = 0; l < 14; l++) {
          const tt = (l + 0.4) / 14;
          const x = px + (nx - px) * tt;
          const y = py + (ny - py) * tt;
          const side = l % 2 ? 1 : -1;
          const la = a + side * (0.55 + rnd() * 0.55);
          const light = Math.max(0, Math.min(1, 0.25 + rnd() * 0.5 + ((oy + 212 - y) / 256) * 0.25));
          const ci = Math.min(palette.length - 1, Math.floor(light * palette.length));
          paintFan(x + Math.cos(la) * 7, y + Math.sin(la) * 7, 8 + rnd() * 6, la, palette[ci], 0.95);
        }
        px = nx;
        py = ny;
      }
      for (let l = 0; l < 8; l++) {
        const la = a + (rnd() - 0.5) * 1.7;
        paintFan(px + Math.cos(la) * 7, py + Math.sin(la) * 7, 9 + rnd() * 6, la, palette[palette.length - 1 - (l % 2)], 0.95);
      }
    }
    ctx.restore();
  };

  // 6) Flowering trees: sparse green leaves under dense blossom clusters.
  const paintBlossomCluster = (rect: AtlasRect, leafPalette: readonly string[], petalPalette: readonly string[], blossoms: number): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const ox = rect.x + 14, oy = rect.y + 14;
    const cx = ox + 114, cy = oy + 212;
    for (let b = 0; b < 5; b++) {
      const t = b / 4 - 0.5;
      let a = -Math.PI / 2 + t * 1.15;
      let px = cx + t * 22, py = cy;
      const segLen = (106 + (1 - Math.abs(t)) * 36 + rnd() * 10) / 3;
      for (let g = 0; g < 3; g++) {
        a += t * 0.2 + (rnd() - 0.5) * 0.22;
        const nx = px + Math.cos(a) * segLen * 0.86;
        const ny = py + Math.sin(a) * segLen;
        ctx.strokeStyle = 'rgba(74,58,38,0.85)';
        ctx.lineWidth = 2.5 - g * 0.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        for (let l = 0; l < 3; l++) {
          const tt = (l + 0.4) / 3;
          const x = px + (nx - px) * tt;
          const y = py + (ny - py) * tt;
          const side = l % 2 ? 1 : -1;
          const la = a + side * (0.55 + rnd() * 0.5);
          const ll = 8 + rnd() * 5;
          paintLeaf(x + Math.cos(la) * ll * 0.4, y + Math.sin(la) * ll * 0.4, ll, 3.6 + rnd() * 2.8, la, leafPalette[Math.floor(rnd() * leafPalette.length) % leafPalette.length], 0.92);
        }
        px = nx;
        py = ny;
      }
      for (let l = 0; l < 4; l++) {
        const la = a + (rnd() - 0.5) * 1.5;
        const ll = 10 + rnd() * 7;
        paintLeaf(px + Math.cos(la) * ll * 0.4, py + Math.sin(la) * ll * 0.4, ll, 4.5 + rnd() * 3.5, la, leafPalette[Math.floor(rnd() * leafPalette.length) % leafPalette.length], 0.92);
      }
    }
    // Two passes of blossoms: darker larger back pass, brighter smaller front pass.
    for (let pass = 0; pass < 2; pass++) {
      const count = Math.round(blossoms * (pass === 0 ? 0.48 : 0.52));
      for (let i = 0; i < count; i++) {
        const t = (rnd() - 0.5) * 1.72;
        const a = -Math.PI / 2 + t * 0.98;
        const d = 8 + rnd() * 88;
        const fx = cx + Math.cos(a) * d;
        const fy = cy + Math.sin(a) * d * 0.95 - 5;
        const pi = pass === 0
          ? Math.floor(rnd() * petalPalette.length * 0.5) % petalPalette.length
          : Math.floor((0.45 + rnd() * 0.55) * petalPalette.length) % petalPalette.length;
        const pr = (pass === 0 ? 3.1 : 2.2) + rnd() * 1.5;
        const petals = 4 + Math.floor(rnd() * 2);
        ctx.globalAlpha = pass === 0 ? 0.9 : 0.96;
        for (let p = 0; p < petals; p++) {
          const pa = (p / petals) * Math.PI * 2 + i * 0.7;
          ctx.fillStyle = petalPalette[pi];
          ctx.beginPath();
          ctx.arc(fx + Math.cos(pa) * pr * 0.82, fy + Math.sin(pa) * pr * 0.82, pr * 0.76, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = pass === 0 ? '#c9a65a' : '#fff0b8';
        ctx.beginPath();
        ctx.arc(fx, fy, pr * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  paintCluster(TREE_UV.leafA, ['#2f5f41', '#3a6f4b', '#468054', '#53915e', '#62a26b', '#73b57b'], [14, 23], [6, 10.5], 6, 64, 1.12);
  paintCluster(TREE_UV.leafB, ['#2a593d', '#356a47', '#407a50', '#4d8c5b', '#5b9c66', '#6cad74'], [13, 21], [5.5, 10], 6, 60, 1.2);
  paintCluster(TREE_UV.leafTip, ['#4a8256', '#57935f', '#66a56b', '#77b67a', '#8ac58a', '#a0d29b'], [13, 21], [6, 10], 5, 48, 1.06);
  paintCluster(TREE_UV.leafFlower, ['#2c5d3f', '#376d48', '#437f52', '#50915c', '#5ea368', '#70b579'], [12, 19], [5, 9], 6, 54, 1.16, true);
  paintNeedleSpray(TREE_UV.needleA, ['#2e6540', '#397546', '#44864f', '#50965a', '#5da664', '#6fb676', '#84c489']);
  paintNeedleSpray(TREE_UV.needleB, ['#346b41', '#3f7b48', '#4b8c53', '#589c5f', '#66ab6b', '#78ba7b', '#8dc78b']);
  paintGinkgoCluster(TREE_UV.ginkgoA, ['#a88f2d', '#c4a834', '#d9be3e', '#ead04e', '#f3db62', '#f9e67c']);
  paintGinkgoCluster(TREE_UV.ginkgoB, ['#9b8a38', '#b59d35', '#ceae3d', '#dec24a', '#ecd25c', '#f5e07a']);
  paintBlossomCluster(TREE_UV.purpleCluster, ['#4c7248', '#5a8352', '#6b965f'], ['#7450b8', '#8a65cf', '#a07fe3', '#b696ee', '#cbb0f5', '#e0cdfd'], 128);
  paintBlossomCluster(TREE_UV.pinkCluster, ['#4c7748', '#5a8754', '#6c9a62'], ['#dc6593', '#ea80a8', '#f398ba', '#f9b0cb', '#fdc9db', '#ffe4ee'], 120);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function mapUvRect(geo: THREE.BufferGeometry, rect: AtlasRect): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, (rect.x + u * rect.w) / TREE_ATLAS, 1 - (rect.y + (1 - v) * rect.h) / TREE_ATLAS);
  }
  uv.needsUpdate = true;
}

function cylindricalUv(geo: THREE.BufferGeometry, rect: AtlasRect, nu = 1, nv = 1): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const span = Math.max(0.01, bb.max.y - bb.min.y);
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    let u = Math.atan2(pos.getZ(i), pos.getX(i)) / (Math.PI * 2) + 0.5;
    let v = Math.min(1, Math.max(0, (pos.getY(i) - bb.min.y) / span));
    if (nu > 1) { u *= nu; u -= Math.floor(u); }
    if (nv > 1) { v *= nv; v -= Math.floor(v); }
    uv[i * 2] = (rect.x + u * rect.w) / TREE_ATLAS;
    uv[i * 2 + 1] = 1 - (rect.y + (1 - v) * rect.h) / TREE_ATLAS;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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

function coloredTree(parts: TreePart[], trunkMaxY = 1.6): THREE.BufferGeometry {
  const merged = mergeColored(parts.map((p) => p.geo), parts.map((p) => new THREE.Color(p.color)));
  parts.forEach((p) => p.geo.dispose());
  const pos = merged.attributes.position;
  const nor = merged.attributes.normal;
  const col = merged.attributes.color;
  let maxY = 1;
  for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
    const grainKey = ((Math.round(x * 9.7) * 73856093) ^ (Math.round(y * 9.7) * 19349663) ^ (Math.round(z * 9.7) * 83492791)) | 0;
    const grain = 0.9 + 0.2 * treeHash(grainKey);
    let r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    if (y < trunkMaxY) {
      const ao = 0.8 + 0.2 * Math.min(1, Math.max(0, y / trunkMaxY));
      r *= ao * grain; g *= ao * grain; b *= ao * grain;
    } else {
      const t = Math.min(1, (y - trunkMaxY) / Math.max(0.6, maxY - trunkMaxY));
      const sun = Math.max(0, nx * 0.5 + ny * 0.55 + nz * 0.35);
      const shade = (0.9 + 0.18 * t) * grain;
      r = Math.min(1, r * shade + 0.04 * sun * t);
      g = Math.min(1, g * shade + 0.035 * sun * t);
      b = Math.min(1, b * shade * (1.04 - 0.06 * t));
    }
    col.setXYZ(i, r, g, b);
  }
  col.needsUpdate = true;
  merged.computeBoundingSphere();
  return merged;
}

function limbGeo(radius: number, len: number, baseY: number, tilt: number, angle: number, seg = 5): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.52, radius, len, seg);
  geo.translate(0, len / 2, 0);
  geo.rotateZ(tilt);
  geo.rotateY(angle);
  geo.translate(0, baseY, 0);
  return geo;
}

function limbTip(len: number, baseY: number, tilt: number, angle: number): [number, number, number] {
  return [
    -Math.sin(tilt) * Math.cos(angle) * len,
    baseY + Math.cos(tilt) * len,
    Math.sin(tilt) * Math.sin(angle) * len,
  ];
}

function twigGeo(radius: number, len: number, base: [number, number, number], tilt: number, angle: number, seg = 4): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.45, radius, len, seg);
  geo.translate(0, len / 2, 0);
  geo.rotateZ(tilt);
  geo.rotateY(angle);
  geo.translate(base[0], base[1], base[2]);
  return geo;
}

/**
 * Smooth, continuous tree trunk with an integrated root flare and buttress ridges.
 * One tapered lathe-like tube (no stacked cylinder seams, no detached root prongs):
 * radius tapers from base to top, flares near the ground and grows `lobes` soft root
 * ridges that melt back into the trunk within ~0.9 m.
 */
function trunkGeo(o: {
  height: number; baseR: number; topR: number;
  flare: number; lobes: number; lobeStrength: number; lobeHeight: number;
  seed: number; segments: number; rings: number; lean: number;
}): THREE.BufferGeometry {
  const segs = o.segments;
  const rings = o.rings;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const phase = treeHash(o.seed * 7 + 3) * Math.PI * 2;
  const leanX = (treeHash(o.seed * 11 + 5) - 0.5) * 2 * o.lean * o.height;
  const leanZ = (treeHash(o.seed * 13 + 9) - 0.5) * 2 * o.lean * o.height;
  for (let j = 0; j <= rings; j++) {
    // Denser rings near the base where the flare and root lobes change quickly.
    const t = Math.pow(j / rings, 1.42);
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
      uv.push(i / segs, t);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const p0 = j * (segs + 1) + i;
      const p1 = p0 + segs + 1;
      idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Smooth the shading seam where the wrapped column meets the first column.
  const nrm = geo.attributes.normal;
  for (let j = 0; j <= rings; j++) {
    const a = j * (segs + 1);
    const b = a + segs;
    const nx = nrm.getX(a) + nrm.getX(b), ny = nrm.getY(a) + nrm.getY(b), nz = nrm.getZ(a) + nrm.getZ(b);
    const len = Math.hypot(nx, ny, nz) || 1;
    nrm.setXYZ(a, nx / len, ny / len, nz / len);
    nrm.setXYZ(b, nx / len, ny / len, nz / len);
  }
  mapUvRect(geo, TREE_UV.bark);
  return geo;
}

/** Tile an atlas rect across a geometry's existing 0..1 UVs (finer leaf texture on solid cores). */
function tileUvInRect(geo: THREE.BufferGeometry, rect: AtlasRect, nu: number, nv: number): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i) * nu;
    const v = uv.getY(i) * nv;
    const fu = u - Math.floor(u), fv = v - Math.floor(v);
    uv.setXY(i, (rect.x + fu * rect.w) / TREE_ATLAS, 1 - (rect.y + (1 - fv) * rect.h) / TREE_ATLAS);
  }
  uv.needsUpdate = true;
}

/** Irregular solid foliage core; UVs sample the atlas's opaque leafy field. */
function lobeGeo(
  radius: number,
  seed: number,
  x: number, y: number, z: number,
  sx = 1, sy = 0.86, sz = 1,
  hi = false,
): THREE.BufferGeometry {
  const geo = hi ? new THREE.SphereGeometry(radius, 9, 7) : new THREE.SphereGeometry(radius, 8, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i) / radius;
    const vy = pos.getY(i) / radius;
    const vz = pos.getZ(i) / radius;
    const wob = 1
      + 0.15 * Math.sin(vx * 2.5 + seed * 1.7)
      + 0.12 * Math.sin(vy * 3.2 + seed * 0.9)
      + 0.11 * Math.cos(vz * 2.9 + seed * 2.3)
      + 0.06 * Math.sin((vx + vy + vz) * 5.1 + seed);
    pos.setXYZ(i, vx * radius * wob * sx, vy * radius * wob * sy, vz * radius * wob * sz);
  }
  geo.translate(x, y, z);
  geo.computeVertexNormals();
  // The opaque leaf field already carries dense painted leaves; tile it so solid cores
  // read as fine foliage volume instead of oversized smooth leaf blobs.
  mapUvRect(geo, TREE_UV.foliage);
  tileUvInRect(geo, TREE_UV.foliage, 2.4, 1.8);
  return geo;
}

function insetRect(rect: AtlasRect, px: number): AtlasRect {
  return { x: rect.x + px, y: rect.y + px, w: rect.w - px * 2, h: rect.h - px * 2 };
}

function leafCardGeo(
  w: number, h: number, rect: AtlasRect,
  x: number, y: number, z: number,
  yaw: number, pitch: number, roll: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h, 1, 1);
  mapUvRect(geo, insetRect(rect, 6));
  geo.rotateZ(roll);
  geo.rotateX(pitch);
  geo.rotateY(yaw);
  geo.translate(x, y, z);
  return geo;
}

type LobeSeed = { x: number; y: number; z: number; r: number; count: number; rects: readonly AtlasRect[]; tint: number; seed: number };

function scatterLeafCards(parts: TreePart[], lobes: LobeSeed[]): void {
  for (const lobe of lobes) {
    for (let k = 0; k < lobe.count; k++) {
      const a = k * 2.399963 + lobe.seed * 0.61;
      const sy = lobe.count === 1 ? 0.35 : -0.08 + ((k + 0.5) / lobe.count) * 0.98;
      const rr = Math.sqrt(Math.max(0.05, 1 - sy * sy));
      const dx = Math.cos(a) * rr, dz = Math.sin(a) * rr;
      const dist = lobe.r * (0.62 + treeHash(lobe.seed * 31 + k) * 0.18);
      const cx = lobe.x + dx * dist, cy = lobe.y + sy * dist, cz = lobe.z + dz * dist;
      const yaw = Math.atan2(dx, dz) + (treeHash(lobe.seed * 37 + k) - 0.5) * 0.7;
      const pitch = -Math.asin(Math.max(-1, Math.min(1, sy))) * 0.42 + (treeHash(lobe.seed * 41 + k) - 0.5) * 0.3;
      const roll = (treeHash(lobe.seed * 43 + k) - 0.5) * 0.9;
      const w = lobe.r * (1.48 + treeHash(lobe.seed * 47 + k) * 0.36);
      const h = w * (0.82 + treeHash(lobe.seed * 53 + k) * 0.16);
      const rect = lobe.rects[k % lobe.rects.length];
      parts.push({
        geo: leafCardGeo(w, h, rect, cx, cy, cz, yaw, pitch, roll),
        color: tintColor(lobe.tint, 0.9 + treeHash(lobe.seed * 59 + k) * 0.18),
      });
    }
  }
}

function limbFrom(bx: number, by: number, bz: number, tilt: number, angle: number, len: number): [number, number, number] {
  return [
    bx - Math.sin(tilt) * Math.cos(angle) * len,
    by + Math.cos(tilt) * len,
    bz + Math.sin(tilt) * Math.sin(angle) * len,
  ];
}

function branchFromGeo(radius: number, len: number, base: [number, number, number], tilt: number, angle: number, seg = 6): THREE.BufferGeometry {
  // Open-ended smooth tapered limbs: caps are buried inside the trunk / canopy.
  const geo = new THREE.CylinderGeometry(radius * 0.46, radius, len, Math.max(5, seg), 1, true);
  geo.translate(0, len / 2, 0);
  geo.rotateZ(tilt);
  geo.rotateY(angle);
  geo.translate(base[0], base[1], base[2]);
  return geo;
}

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

interface LimbSpec { y: number; tilt: number; angle: number; len: number; r: number }
interface BroadleafSpec {
  id: number;
  trunkH: number;
  trunkR: number;
  trunkTopR: number;
  roots: number;
  rootR: number;
  leafSize: number;
  foliageRects: readonly AtlasRect[];
  tipRects: readonly AtlasRect[];
  accentRects?: readonly AtlasRect[];
  accentChance: number;
  limbs: LimbSpec[];
  secondaries: number;
  centralExtra: number;
  twigsPerSecondary: number;
  atoms: [number, number, number, number, number][];
  cores: [number, number, number, number, number][];
}

/**
 * Branch-skeleton broadleaf tree: trunk splits into primary limbs, each carrying secondary
 * branches and twigs with dozens of fine leaf-cluster cards instead of giant solid balls.
 */
function buildBroadleafGeometries(spec: BroadleafSpec): { core: THREE.BufferGeometry; leaf: THREE.BufferGeometry } {
  const core: TreePart[] = [];
  const leaf: TreePart[] = [];
  const keep = (geo: THREE.BufferGeometry): void => {
    mapUvRect(geo, TREE_UV.bark);
    core.push({ geo, color: 0xffffff });
  };
  // One continuous tapered trunk with an integrated root flare and buttress ridges.
  core.push({
    geo: trunkGeo({
      height: spec.trunkH + 0.2, baseR: spec.trunkR, topR: spec.trunkTopR,
      flare: 0.55, lobes: spec.roots, lobeStrength: 0.42, lobeHeight: 0.36,
      seed: spec.id * 17 + 3, segments: 14, rings: 8, lean: 0.035,
    }),
    color: 0xffffff,
  });

  const anchors: { x: number; y: number; z: number; s: number; tint: number; seed: number }[] = [];
  const addAnchor = (x: number, y: number, z: number, s: number, tint: number, seed: number): void => {
    anchors.push({ x, y, z, s, tint, seed });
  };

  spec.limbs.forEach((lb, li) => {
    keep(branchFromGeo(lb.r, lb.len, [0, lb.y, 0], lb.tilt, lb.angle, 7));
    const tip = limbFrom(0, lb.y, 0, lb.tilt, lb.angle, lb.len);
    addAnchor(tip[0], tip[1] + 0.06, tip[2], 1.0, 0xffffff, spec.id * 1000 + li * 71 + 1);
    addAnchor(tip[0] * 0.58, lb.y + (tip[1] - lb.y) * 0.58, tip[2] * 0.58, 0.82, 0xeef6e9, spec.id * 1000 + li * 71 + 2);
    const secCount = lb.tilt < 0.4 ? spec.secondaries + spec.centralExtra : spec.secondaries;
    for (let si = 0; si < secCount; si++) {
      const frac = secCount === 1 ? 0.75 : 0.36 + (si / (secCount - 1)) * 0.56;
      const bx = tip[0] * frac, by = lb.y + (tip[1] - lb.y) * frac, bz = tip[2] * frac;
      const h = treeHash(spec.id * 211 + li * 37 + si * 11);
      const stilt = 0.4 + h * 0.42;
      const sang = lb.angle + (si % 2 ? 1 : -1) * (0.55 + treeHash(li * 19 + si * 7) * 0.6);
      const slen = (0.9 + treeHash(li * 23 + si * 13) * 0.55) * (lb.tilt < 0.4 ? 1.05 : 1);
      const sr = Math.max(0.034, lb.r * 0.52);
      keep(branchFromGeo(sr, slen, [bx, by, bz], stilt, sang, 5));
      const stip = limbFrom(bx, by, bz, stilt, sang, slen);
      addAnchor(stip[0], stip[1], stip[2], 0.84, 0xffffff, spec.id * 1000 + li * 131 + si * 17 + 3);
      const mx = bx + (stip[0] - bx) * 0.54, my = by + (stip[1] - by) * 0.54, mz = bz + (stip[2] - bz) * 0.54;
      addAnchor(mx, my + 0.08, mz, 0.68, 0xeef6e8, spec.id * 1000 + li * 131 + si * 17 + 5);
      for (let ti = 0; ti < spec.twigsPerSecondary; ti++) {
        const th = treeHash(spec.id * 307 + li * 43 + si * 19 + ti);
        const tbase: [number, number, number] = ti === 0 ? stip : [mx, my, mz];
        const ttilt = stilt + (th - 0.5) * 0.5;
        const tang = sang + (ti % 2 ? 1 : -1) * (0.5 + th * 0.5);
        const tlen = 0.5 + th * 0.4;
        const tr = Math.max(0.022, sr * 0.55);
        keep(branchFromGeo(tr, tlen, tbase, ttilt, tang, 4));
        const ttip = limbFrom(tbase[0], tbase[1], tbase[2], ttilt, tang, tlen);
        addAnchor(ttip[0], ttip[1], ttip[2], 0.62, 0xe9f3e1, spec.id * 1000 + li * 131 + si * 17 + ti * 3 + 7);
      }
    }
  });
  spec.atoms.forEach(([x, y, z, s, tint], i) => addAnchor(x, y, z, s, tint, spec.id * 1000 + 700 + i * 13));

  for (const [r, x, y, z, tint] of spec.cores) {
    core.push({ geo: lobeGeo(r, 800 + spec.id * 31 + anchors.length, x, y, z, 1.05, 0.9, 1.03, false), color: tint });
  }

  const rectFor = (seed: number, y: number, k: number): AtlasRect => {
    if (spec.accentRects && spec.accentRects.length > 0 && treeHash(seed * 71 + k * 13) < spec.accentChance) {
      return spec.accentRects[k % spec.accentRects.length];
    }
    if (y > spec.trunkH * 1.28 && treeHash(seed * 73 + k) > 0.58) return spec.tipRects[k % spec.tipRects.length];
    return spec.foliageRects[(k + Math.floor(seed)) % spec.foliageRects.length];
  };

  for (const a of anchors) {
    const n = Math.max(4, Math.round((4.0 + treeHash(a.seed * 3 + 1) * 2.6) * a.s));
    for (let k = 0; k < n; k++) {
      const ang = k * 2.399963 + a.seed * 0.7;
      const sy = -0.28 + ((k + 0.5) / n) * 1.22;
      const clampSy = Math.max(-0.92, Math.min(0.92, sy));
      const rr = Math.sqrt(Math.max(0.06, 1 - clampSy * clampSy));
      const dx = Math.cos(ang) * rr, dz = Math.sin(ang) * rr;
      const dist = spec.leafSize * a.s * (0.16 + treeHash(a.seed * 5 + k) * 0.26);
      const cx = a.x + dx * dist, cy = a.y + clampSy * dist, cz = a.z + dz * dist;
      const yaw = Math.atan2(dx, dz) + (treeHash(a.seed * 11 + k) - 0.5) * 0.95;
      const pitch = -Math.asin(clampSy) * 0.42 + (treeHash(a.seed * 13 + k) - 0.5) * 0.45;
      const roll = (treeHash(a.seed * 17 + k) - 0.5) * 1.25;
      const w = spec.leafSize * a.s * (0.96 + treeHash(a.seed * 19 + k) * 0.44);
      const h = w * (0.84 + treeHash(a.seed * 23 + k) * 0.2);
      leaf.push({
        geo: leafCardGeo(w, h, rectFor(a.seed, cy, k), cx, cy, cz, yaw, pitch, roll),
        color: tintColor(a.tint, 0.9 + treeHash(a.seed * 29 + k) * 0.18),
      });
    }
  }
  return {
    core: coloredTree(core, Math.min(2.5, spec.trunkH * 0.78)),
    leaf: coloredTree(leaf, 0.5),
  };
}

const CAMPHOR_SPEC: BroadleafSpec = {
  id: 0, trunkH: 3.0, trunkR: 0.34, trunkTopR: 0.17, roots: 4, rootR: 0.33, leafSize: 1.18,
  foliageRects: [TREE_UV.leafA, TREE_UV.leafB, TREE_UV.leafA, TREE_UV.leafTip],
  tipRects: [TREE_UV.leafTip, TREE_UV.leafA],
  accentChance: 0, secondaries: 2, centralExtra: 1, twigsPerSecondary: 1,
  limbs: [
    { y: 2.0, tilt: 1.0, angle: 0.35, len: 2.35, r: 0.13 },
    { y: 2.3, tilt: 0.9, angle: 2.0, len: 2.25, r: 0.12 },
    { y: 2.6, tilt: 0.78, angle: 3.7, len: 2.15, r: 0.115 },
    { y: 2.85, tilt: 0.62, angle: 5.2, len: 2.05, r: 0.11 },
    { y: 3.0, tilt: 0.16, angle: 1.2, len: 2.55, r: 0.115 },
  ],
  atoms: [
    [0.1, 5.65, -0.05, 1.05, 0xffffff],
    [-0.85, 4.7, 0.45, 0.86, 0xeaf4e3],
    [0.55, 4.2, -1.2, 0.84, 0xd7e8d0],
    [1.15, 4.6, 0.75, 0.82, 0xe3f0dc],
    [-0.45, 4.2, -1.1, 0.82, 0xdbead4],
  ],
  cores: [
    [0.52, 0.05, 4.4, -0.05, 0xdcead6],
  ],
};

const OSMANTHUS_SPEC: BroadleafSpec = {
  id: 2, trunkH: 2.2, trunkR: 0.3, trunkTopR: 0.16, roots: 4, rootR: 0.27, leafSize: 1.05,
  foliageRects: [TREE_UV.leafB, TREE_UV.leafFlower, TREE_UV.leafA, TREE_UV.leafFlower],
  tipRects: [TREE_UV.leafTip, TREE_UV.leafFlower],
  accentChance: 0, secondaries: 2, centralExtra: 1, twigsPerSecondary: 1,
  limbs: [
    { y: 1.15, tilt: 0.52, angle: 0.55, len: 2.05, r: 0.09 },
    { y: 1.2, tilt: 0.48, angle: 2.35, len: 2.0, r: 0.085 },
    { y: 1.25, tilt: 0.45, angle: 4.05, len: 2.1, r: 0.085 },
    { y: 1.3, tilt: 0.4, angle: 5.5, len: 2.15, r: 0.082 },
    { y: 1.32, tilt: 0.14, angle: 1.3, len: 2.55, r: 0.086 },
  ],
  atoms: [
    [0.05, 4.65, 0, 0.98, 0xffffff],
    [-0.75, 3.6, -0.6, 0.84, 0xd6e7cf],
    [0.8, 3.6, 0.55, 0.84, 0xdfeed8],
    [-0.2, 4.15, 0.7, 0.8, 0xe6f2df],
  ],
  cores: [
    [0.56, 0.05, 3.6, 0, 0xd6e6d0],
    [0.44, -0.65, 3.1, 0.3, 0xcfe1c9],
  ],
};

const GINKGO_SPEC: BroadleafSpec = {
  id: 3, trunkH: 3.4, trunkR: 0.3, trunkTopR: 0.15, roots: 4, rootR: 0.28, leafSize: 0.98,
  foliageRects: [TREE_UV.ginkgoA, TREE_UV.ginkgoB, TREE_UV.ginkgoA],
  tipRects: [TREE_UV.ginkgoB, TREE_UV.ginkgoA],
  accentChance: 0, secondaries: 2, centralExtra: 1, twigsPerSecondary: 1,
  limbs: [
    { y: 2.2, tilt: 0.85, angle: 0.4, len: 1.8, r: 0.11 },
    { y: 2.6, tilt: 0.78, angle: 2.1, len: 1.75, r: 0.1 },
    { y: 2.95, tilt: 0.7, angle: 3.7, len: 1.7, r: 0.1 },
    { y: 3.25, tilt: 0.58, angle: 5.1, len: 1.65, r: 0.095 },
    { y: 3.5, tilt: 0.2, angle: 1.2, len: 2.45, r: 0.105 },
  ],
  atoms: [
    [0.05, 6.25, 0, 1.0, 0xffffff],
    [0.5, 5.2, -0.5, 0.86, 0xf6f0da],
    [-0.55, 5.0, 0.4, 0.86, 0xefe8d0],
    [-0.15, 4.55, -0.4, 0.8, 0xeae2c4],
  ],
  cores: [
    [0.42, 0.05, 4.72, 0, 0xf2e7c0],
    [0.32, 0.4, 4.12, -0.22, 0xe9ddb4],
  ],
};

const PURPLE_SPEC: BroadleafSpec = {
  id: 4, trunkH: 2.6, trunkR: 0.28, trunkTopR: 0.14, roots: 4, rootR: 0.26, leafSize: 1.1,
  foliageRects: [TREE_UV.leafB, TREE_UV.leafA, TREE_UV.leafB],
  tipRects: [TREE_UV.purpleCluster, TREE_UV.leafTip, TREE_UV.purpleCluster],
  accentRects: [TREE_UV.purpleCluster],
  accentChance: 0.86, secondaries: 2, centralExtra: 1, twigsPerSecondary: 1,
  limbs: [
    { y: 1.9, tilt: 1.0, angle: 0.35, len: 2.05, r: 0.115 },
    { y: 2.15, tilt: 0.9, angle: 2.0, len: 1.95, r: 0.105 },
    { y: 2.35, tilt: 0.78, angle: 3.7, len: 1.85, r: 0.1 },
    { y: 2.55, tilt: 0.6, angle: 5.2, len: 1.8, r: 0.095 },
    { y: 2.65, tilt: 0.2, angle: 1.2, len: 2.05, r: 0.1 },
  ],
  atoms: [
    [0.05, 5.15, 0, 0.98, 0xffffff],
    [-0.9, 4.1, 0.4, 0.86, 0xf3ecfa],
    [0.6, 3.8, -1.05, 0.86, 0xefe8f8],
    [-0.7, 4.2, -0.8, 0.82, 0xf5effb],
    [0.95, 4.35, 0.55, 0.82, 0xf1ebfa],
  ],
  cores: [
    [0.44, 0.05, 3.95, 0, 0xdce8d6],
  ],
};

const PINK_SPEC: BroadleafSpec = {
  id: 5, trunkH: 2.2, trunkR: 0.25, trunkTopR: 0.13, roots: 4, rootR: 0.24, leafSize: 1.02,
  foliageRects: [TREE_UV.leafB, TREE_UV.leafA, TREE_UV.leafTip],
  tipRects: [TREE_UV.pinkCluster, TREE_UV.leafTip, TREE_UV.pinkCluster],
  accentRects: [TREE_UV.pinkCluster],
  accentChance: 0.82, secondaries: 2, centralExtra: 1, twigsPerSecondary: 1,
  limbs: [
    { y: 1.65, tilt: 1.0, angle: 0.45, len: 1.75, r: 0.1 },
    { y: 1.85, tilt: 0.9, angle: 2.1, len: 1.7, r: 0.095 },
    { y: 2.05, tilt: 0.76, angle: 3.8, len: 1.65, r: 0.09 },
    { y: 2.25, tilt: 0.58, angle: 5.3, len: 1.6, r: 0.085 },
    { y: 2.3, tilt: 0.18, angle: 1.2, len: 1.95, r: 0.09 },
  ],
  atoms: [
    [0.05, 4.5, 0, 0.94, 0xffffff],
    [-0.75, 3.55, 0.35, 0.84, 0xfaf0f3],
    [0.55, 3.4, -0.9, 0.8, 0xf7eaee],
    [-0.45, 3.7, -0.7, 0.8, 0xfbf2f5],
    [0.8, 3.85, 0.5, 0.8, 0xf8edf0],
  ],
  cores: [
    [0.38, 0.05, 3.35, 0, 0xd9e5d3],
  ],
};

/** Radial fringe whorl: drooping pointed boughs around a small conical core. */
function coniferTier(radius: number, height: number, baseY: number, seed: number, sides = 9): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  pos.push(0, height, 0);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + seed * 0.61;
    const r = radius * 0.3 * (0.9 + 0.2 * treeHash(seed * 13 + i));
    pos.push(Math.cos(a) * r, height * 0.62, Math.sin(a) * r);
  }
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + seed * 0.61 + 0.16;
    const r = radius * 0.7 * (0.86 + 0.24 * treeHash(seed * 17 + i));
    pos.push(Math.cos(a) * r, height * 0.28 + (treeHash(seed * 19 + i) - 0.5) * 0.1, Math.sin(a) * r);
  }
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + seed * 0.61 + 0.3;
    const long = i % 2 === 0;
    const r = radius * (long ? 1 : 0.64) * (0.86 + 0.24 * treeHash(seed * 23 + i));
    const y = long ? -0.2 - treeHash(seed * 29 + i) * 0.1 : 0.02;
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
  }
  pos.push(0, -0.06, 0);
  const A = 1, B = 1 + sides, C = 1 + sides * 2, bottom = 1 + sides * 3;
  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    idx.push(0, A + i, A + n);
    idx.push(A + i, B + i, A + n, A + n, B + i, B + n);
    idx.push(B + i, C + i, B + n, B + n, C + i, C + n);
    idx.push(bottom, C + n, C + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const p = geo.attributes.position;
  const centerY = height * 0.3;
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), nrm = new THREE.Vector3(), cen = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
    ab.set(p.getX(ib) - p.getX(ia), p.getY(ib) - p.getY(ia), p.getZ(ib) - p.getZ(ia));
    ac.set(p.getX(ic) - p.getX(ia), p.getY(ic) - p.getY(ia), p.getZ(ic) - p.getZ(ia));
    nrm.crossVectors(ab, ac);
    cen.set(
      (p.getX(ia) + p.getX(ib) + p.getX(ic)) / 3,
      (p.getY(ia) + p.getY(ib) + p.getY(ic)) / 3 - centerY,
      (p.getZ(ia) + p.getZ(ib) + p.getZ(ic)) / 3,
    );
    if (nrm.dot(cen) < 0) { idx[t + 1] = ic; idx[t + 2] = ib; }
  }
  geo.setIndex(idx);
  geo.translate(0, baseY, 0);
  geo.computeVertexNormals();
  cylindricalUv(geo, TREE_UV.foliage, 2, 1.2);
  return geo;
}

const METASEQUOIA_TIERS = 10;

/** Tier radius / height / base elevation for the tall metasequoia: broad skirt, slim leader. */
function metasequoiaTier(i: number): { y: number; radius: number; height: number } {
  const t = i / (METASEQUOIA_TIERS - 1);
  return {
    y: 1.45 + t * 7.0,
    radius: 0.34 + 1.72 * Math.pow(1 - t, 0.92),
    height: 1.42 - 0.52 * t,
  };
}

/** Tall metasequoia: one continuous flared trunk to the leader, slim inner whorls and drooping boughs. */
function makeMetasequoiaTree(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  parts.push({
    geo: trunkGeo({
      height: 9.35, baseR: 0.26, topR: 0.022, flare: 0.42, lobes: 4,
      lobeStrength: 0.24, lobeHeight: 0.34, seed: 61, segments: 12, rings: 12, lean: 0.012,
    }),
    color: 0xffffff,
  });
  const tints = [0xd9e8d4, 0xdfecd9, 0xe4f0df, 0xe9f3e5, 0xeef6ea, 0xf2f9ef, 0xf5fbf2, 0xf8fcf5, 0xfbfdf9, 0xffffff];
  for (let i = 0; i < METASEQUOIA_TIERS; i++) {
    const { y, radius, height } = metasequoiaTier(i);
    parts.push({ geo: coniferTier(radius * 0.3, height * 0.84, y, 3 + i * 7, 8), color: tints[i] });
  }
  return coloredTree(parts, 1.4);
}

function makeMetasequoiaLeaves(): THREE.BufferGeometry {
  const parts: TreePart[] = [];
  for (let i = 0; i < METASEQUOIA_TIERS; i++) {
    const { y: baseY, radius, height } = metasequoiaTier(i);
    const t = i / (METASEQUOIA_TIERS - 1);
    const tint = i < 3 ? 0xb9d1b4 : i < 6 ? 0xd2e6cd : i < 8 ? 0xe8f4e3 : 0xf6fbf2;
    // Outer whorl of drooping needle boughs
    const outer = 8;
    for (let k = 0; k < outer; k++) {
      const angle = (k / outer) * Math.PI * 2 + i * 0.79 + treeHash(i * 31 + k) * 0.4;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const rad = radius * (0.42 + treeHash(i * 33 + k) * 0.08);
      const cy = baseY + height * (0.3 + treeHash(i * 35 + k) * 0.08);
      const yaw = Math.atan2(-dz, dx);
      const roll = -(0.2 + (1 - t) * 0.22 + treeHash(i * 37 + k) * 0.16);
      const pitch = (treeHash(i * 41 + k) - 0.5) * 0.24;
      const w = radius * (1.14 + treeHash(i * 43 + k) * 0.3);
      const h = height * (1.04 + treeHash(i * 47 + k) * 0.24);
      const rect = (i + k) % 2 === 0 ? TREE_UV.needleA : TREE_UV.needleB;
      parts.push({
        geo: leafCardGeo(w, h, rect, dx * rad, cy, dz * rad, yaw, pitch, roll),
        color: tintColor(tint, 0.92 + treeHash(i * 53 + k) * 0.14),
      });
    }
    // Inner crown sprays wrap the trunk so the core reads as continuous foliage
    const inner = 4;
    for (let k = 0; k < inner; k++) {
      const angle = ((k + 0.5) / inner) * Math.PI * 2 + i * 1.37;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const rad = radius * 0.14;
      const cy = baseY + height * 0.68;
      const yaw = Math.atan2(-dz, dx);
      const roll = -(0.04 + treeHash(i * 59 + k) * 0.12);
      const pitch = (treeHash(i * 61 + k) - 0.5) * 0.2;
      const w = radius * (0.76 + treeHash(i * 67 + k) * 0.18);
      const h = height * (0.92 + treeHash(i * 71 + k) * 0.16);
      parts.push({
        geo: leafCardGeo(w, h, k % 2 ? TREE_UV.needleA : TREE_UV.needleB, dx * rad, cy, dz * rad, yaw, pitch, roll),
        color: tintColor(0xeef8e9, 0.95 + treeHash(i * 73 + k) * 0.1),
      });
    }
  }
  // Leader shoot: upright needle sprays over the top tiers so the crown ends in a soft tip.
  for (let k = 0; k < 5; k++) {
    const angle = (k / 5) * Math.PI * 2 + 0.35;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const rad = 0.07 + k * 0.012;
    const cy = 8.62 + (k % 2) * 0.18;
    const yaw = Math.atan2(-dz, dx);
    const roll = -(0.06 + treeHash(900 + k) * 0.08);
    const w = 0.62 + treeHash(910 + k) * 0.14;
    const h = 1.25 + treeHash(920 + k) * 0.2;
    parts.push({
      geo: leafCardGeo(w, h, k % 2 ? TREE_UV.needleA : TREE_UV.needleB, dx * rad, cy, dz * rad, yaw, 0.05, roll),
      color: tintColor(0xf4fbf0, 0.96 + treeHash(930 + k) * 0.08),
    });
  }
  return coloredTree(parts, 0.9);
}

function makeCamphorTree(): THREE.BufferGeometry { return buildBroadleafGeometries(CAMPHOR_SPEC).core; }
function makeCamphorLeaves(): THREE.BufferGeometry { return buildBroadleafGeometries(CAMPHOR_SPEC).leaf; }
function makeOsmanthusTree(): THREE.BufferGeometry { return buildBroadleafGeometries(OSMANTHUS_SPEC).core; }
function makeOsmanthusLeaves(): THREE.BufferGeometry { return buildBroadleafGeometries(OSMANTHUS_SPEC).leaf; }
function makeGinkgoTree(): THREE.BufferGeometry { return buildBroadleafGeometries(GINKGO_SPEC).core; }
function makeGinkgoLeaves(): THREE.BufferGeometry { return buildBroadleafGeometries(GINKGO_SPEC).leaf; }
function makePurpleTree(): THREE.BufferGeometry { return buildBroadleafGeometries(PURPLE_SPEC).core; }
function makePurpleLeaves(): THREE.BufferGeometry { return buildBroadleafGeometries(PURPLE_SPEC).leaf; }
function makePinkTree(): THREE.BufferGeometry { return buildBroadleafGeometries(PINK_SPEC).core; }
function makePinkLeaves(): THREE.BufferGeometry { return buildBroadleafGeometries(PINK_SPEC).leaf; }

/** Street and park trees: camphor, metasequoia, osmanthus, ginkgo, purple and pink blossom variants. */
export function makeTreeGeometries(): THREE.BufferGeometry[] {
  return [makeCamphorTree(), makeMetasequoiaTree(), makeOsmanthusTree(), makeGinkgoTree(), makePurpleTree(), makePinkTree()];
}

/** Alpha-tested leaf-cluster and needle-spray cards layered along each tree's branch skeleton. */
export function makeTreeLeafGeometries(): THREE.BufferGeometry[] {
  return [makeCamphorLeaves(), makeMetasequoiaLeaves(), makeOsmanthusLeaves(), makeGinkgoLeaves(), makePurpleLeaves(), makePinkLeaves()];
}

function mergeColored(geos: THREE.BufferGeometry[], colors: THREE.Color[]): THREE.BufferGeometry {
  let total = 0;
  geos.forEach((g) => { total += g.attributes.position.count; });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const idx: number[] = [];
  let offset = 0;
  geos.forEach((g, gi) => {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const t = g.attributes.uv;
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
      uv[(offset + i) * 2] = t ? t.getX(i) : 0;
      uv[(offset + i) * 2 + 1] = t ? t.getY(i) : 0;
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
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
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
