import * as THREE from 'three';

type VrmTexVariant = 'boy' | 'girl' | 'neutral';

// Bounded LRU cache of HTMLCanvasElements (never THREE.CanvasTexture!) so VRMUtils.deepDispose
// safely disposes per-instance GPU textures while bounding RAM across heavy color customization.
const MAX_CACHE_ENTRIES = 18;
const canvasCache = new Map<string, HTMLCanvasElement>();

function getSourceImage(srcMap: THREE.Texture | null | undefined): { img: CanvasImageSource; w: number; h: number } | null {
  const img = srcMap?.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
  if (!img || typeof document === 'undefined') return null;
  const w = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 0;
  const h = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 0;
  if (w < 16 || h < 16) return null;
  return { img: img as CanvasImageSource, w, h };
}

function wrapCanvasTexture(canvas: HTMLCanvasElement, srcMap: THREE.Texture | null | undefined): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (srcMap) {
    tex.flipY = srcMap.flipY;
    tex.wrapS = srcMap.wrapS;
    tex.wrapT = srcMap.wrapT;
    tex.offset.copy(srcMap.offset);
    tex.repeat.copy(srcMap.repeat);
  }
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function getOrBuildCanvas(key: string, src: { img: CanvasImageSource; w: number; h: number }, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement | null {
  let canvas = canvasCache.get(key);
  if (canvas) {
    // Refresh LRU recency
    canvasCache.delete(key);
    canvasCache.set(key, canvas);
    return canvas;
  }
  canvas = document.createElement('canvas');
  canvas.width = src.w;
  canvas.height = src.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(src.img, 0, 0, src.w, src.h);
  paint(ctx, src.w, src.h);
  if (canvasCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = canvasCache.keys().next().value;
    if (oldest !== undefined) canvasCache.delete(oldest);
  }
  canvasCache.set(key, canvas);
  return canvas;
}


/** Parse #rgb/#rrggbb into sRGB 0-255 components (three.Color stores linear values, unsuitable for canvas pixels). */
function parseHex(hex: string): [number, number, number] {
  const raw = (hex || '').trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Split-region uniform top: keeps blouse sleeves, sailor collar and front placket in shirtColor,
 * recolors the sailor band + neck ribbon in tieColor, and recolors the knit vest in vestColor
 * while preserving every fold, seam and ribbed-hem highlight from the source atlas.
 */
export function buildUniformTopTexture(
  srcMap: THREE.Texture | null | undefined,
  vestHex: string,
  accentHex: string,
  shirtHex: string,
  tieHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `top|v2|${variant}|${vestHex}|${accentHex}|${shirtHex}|${tieHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const [vr, vg, vb] = parseHex(vestHex);
    const [ar, ag, ab] = parseHex(accentHex);
    const [sr, sg, sb] = parseHex(shirtHex);
    const [tr, tg, tb] = parseHex(tieHex);

    const splitY = Math.round(h * 0.365);
    const hemBandStart = Math.round(h * 0.905);
    const hemBandEnd = Math.round(h * 0.922);
    const ribbonYMax = Math.round(h * 0.52);
    const ribbonX0 = Math.round(w * 0.28);
    const ribbonX1 = Math.round(w * 0.72);

    for (let y = 0; y < h; y++) {
      const isHemRow = y >= hemBandStart && y < hemBandEnd;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        const isBlueCloth = y < ribbonYMax && x > ribbonX0 && x < ribbonX1
          && b - r > 24 && b > 115 && b - g > 0;
        if (isBlueCloth) {
          // Sailor collar band + neck ribbon: keep shading from source blue cloth.
          const shade = Math.max(0.35, Math.min(1.55, Math.pow(Math.max(luma, 1) / 115, 0.85)));
          d[i] = Math.min(255, Math.round(tr * shade));
          d[i + 1] = Math.min(255, Math.round(tg * shade));
          d[i + 2] = Math.min(255, Math.round(tb * shade));
          continue;
        }

        const isShirt = y < splitY || luma > 120;
        if (isShirt) {
          const shade = Math.max(0.5, Math.min(1.08, luma / 210));
          d[i] = Math.min(255, Math.round(sr * shade));
          d[i + 1] = Math.min(255, Math.round(sg * shade));
          d[i + 2] = Math.min(255, Math.round(sb * shade));
          continue;
        }

        const ref = y > h * 0.88 ? 42 : 50;
        const shade = Math.max(0.34, Math.min(1.5, Math.pow(Math.max(luma, 1) / ref, 0.85)));
        if (isHemRow && x > w * 0.06 && x < w * 0.94) {
          d[i] = Math.min(255, Math.round(ar * shade));
          d[i + 1] = Math.min(255, Math.round(ag * shade));
          d[i + 2] = Math.min(255, Math.round(ab * shade));
        } else {
          d[i] = Math.min(255, Math.round(vr * shade));
          d[i + 1] = Math.min(255, Math.round(vg * shade));
          d[i + 2] = Math.min(255, Math.round(vb * shade));
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Recolor the baked VRoid ribbon texture (blue/red atlas) to the chosen tie color preserving folds. */
export function buildTieTexture(
  srcMap: THREE.Texture | null | undefined,
  tieHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `tie|v2|${variant}|${tieHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const [tr, tg, tb] = parseHex(tieHex);
    // Reference luma = mean of opaque cloth pixels so each variant's ribbon atlas maps to full target color.
    let sum = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 16) continue;
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (luma < 8) continue;
      sum += luma;
      n++;
    }
    const refLuma = n > 0 ? Math.max(24, sum / n) : 90;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 16) continue;
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const shade = Math.max(0.32, Math.min(1.55, Math.pow(Math.max(luma, 1) / refLuma, 0.9)));
      d[i] = Math.min(255, Math.round(tr * shade));
      d[i + 1] = Math.min(255, Math.round(tg * shade));
      d[i + 2] = Math.min(255, Math.round(tb * shade));
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Luminance-normalized bottoms recolor preserving pleats, seams and boy belt details. */
export function buildBottomsTexture(
  srcMap: THREE.Texture | null | undefined,
  colorHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `bot|v2|${variant}|${colorHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const [cr, cg, cb] = parseHex(colorHex);
    const refLuma = variant === 'boy' ? 33 : 47;
    const beltSkipY = variant === 'boy' ? Math.round(h * 0.088) : 0;

    for (let y = beltSkipY; y < h; y++) {
      const vNorm = y / Math.max(1, h);
      const skirtAo = variant === 'boy'
        ? 1.0
        : (vNorm < 0.26 ? 0.88 + (vNorm / 0.26) * 0.12 : 1.0 - Math.max(0, vNorm - 0.72) * 0.28);
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] < 16) continue;
        const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (luma < 8) continue;
        const shade = Math.max(0.30, Math.min(1.48, Math.pow(luma / refLuma, 0.82))) * skirtAo;
        d[i] = Math.min(255, Math.round(cr * shade));
        d[i + 1] = Math.min(255, Math.round(cg * shade));
        d[i + 2] = Math.min(255, Math.round(cb * shade));
      }
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Recolor leather loafers/shoes while keeping stitched seams and leather highlights. */
export function buildShoesTexture(
  srcMap: THREE.Texture | null | undefined,
  colorHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `shoe|v2|${variant}|${colorHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const [cr, cg, cb] = parseHex(colorHex);

    for (let i = 0; i < d.length; i += 4) {
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const shade = Math.max(0.45, Math.min(1.65, Math.pow(Math.max(luma, 1) / 33, 1.1)));
      d[i] = Math.min(255, Math.round(cr * shade));
      d[i + 1] = Math.min(255, Math.round(cg * shade));
      d[i + 2] = Math.min(255, Math.round(cb * shade));
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Recolor eye irises with optional heterochromia (left half = x < W/2, right half = x >= W/2). */
export function buildIrisTexture(
  srcMap: THREE.Texture | null | undefined,
  leftHex: string,
  rightHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `iris|v2|${variant}|${leftHex}|${rightHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const lc = leftHex ? parseHex(leftHex) : null;
    const rc = rightHex ? parseHex(rightHex) : null;
    const half = w / 2;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = x < half ? lc : rc;
        if (!c) continue;
        const i = (y * w + x) * 4;
        if (d[i + 3] < 24) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        // Skip very bright white background/highlights and deep dark pupil core
        if (luma > 238 || luma < 26) continue;
        // Stronger saturation on lower bright gradient while keeping rich dark upper rim
        const norm = Math.max(0.22, Math.min(1.55, luma / 115));
        const mix = luma > 180 ? 0.55 : 0.88;
        const tr = Math.min(255, c[0] * norm);
        const tg = Math.min(255, c[1] * norm);
        const tb = Math.min(255, c[2] * norm);
        d[i] = Math.round(r * (1 - mix) + tr * mix);
        d[i + 1] = Math.round(g * (1 - mix) + tg * mix);
        d[i + 2] = Math.round(b * (1 - mix) + tb * mix);
      }
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Paint blush, subtle lip tint, tear moles, and freckles cleanly onto the VRoid face UV layout. */
export function buildFaceMakeupTexture(
  srcMap: THREE.Texture | null | undefined,
  blushHex: string,
  blushKind: string,
  lipHex: string,
  faceMark: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  if (!blushHex && !lipHex && faceMark === 'none') return null;
  const src = getSourceImage(srcMap);
  if (!src) return null;
  const key = `face|v2|${variant}|${blushKind}|${blushHex}|${lipHex}|${faceMark}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const drawRadial = (cx: number, cy: number, rx: number, ry: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      const [r, g, b] = parseHex(color);
      grad.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
      grad.addColorStop(0.55, `rgba(${r},${g},${b},${alpha * 0.45})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    if (blushHex) {
      const a = blushKind === 'sunburn' ? 0.44 : 0.30;
      drawRadial(w * 0.285, h * 0.655, w * 0.085, h * 0.055, blushHex, a);
      drawRadial(w * 0.715, h * 0.655, w * 0.085, h * 0.055, blushHex, a);
      if (blushKind === 'sunburn') {
        drawRadial(w * 0.50, h * 0.642, w * 0.14, h * 0.028, blushHex, 0.28);
      }
    }

    if (lipHex) {
      drawRadial(w * 0.50, h * 0.758, w * 0.062, h * 0.024, lipHex, 0.48);
    }

    if (faceMark === 'tearMoleL' || faceMark === 'tearMoleR') {
      const mx = faceMark === 'tearMoleL' ? w * 0.312 : w * 0.688;
      ctx.fillStyle = 'rgba(54, 34, 28, 0.85)';
      ctx.beginPath();
      ctx.arc(mx, h * 0.625, Math.max(2.2, w * 0.0042), 0, Math.PI * 2);
      ctx.fill();
    } else if (faceMark === 'freckles') {
      ctx.fillStyle = 'rgba(138, 86, 62, 0.42)';
      const dots = [
        [0.27, 0.645], [0.295, 0.660], [0.32, 0.648], [0.345, 0.662], [0.365, 0.644],
        [0.635, 0.644], [0.655, 0.662], [0.68, 0.648], [0.705, 0.660], [0.73, 0.645],
        [0.475, 0.642], [0.505, 0.650], [0.525, 0.640],
      ];
      for (const [fx, fy] of dots) {
        ctx.beginPath();
        ctx.arc(w * fx, h * fy, Math.max(1.8, w * 0.0032), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}

/** Optional soft sock recolor overlay onto the bare Body_00_SKIN texture? Kept separate so skin stays pure. */
export function buildBodyWithSocksTexture(
  srcMap: THREE.Texture | null | undefined,
  sockHex: string,
  variant: VrmTexVariant,
): THREE.CanvasTexture | null {
  if (!sockHex || variant === 'boy') return null;
  const src = getSourceImage(srcMap);
  if (!src) return null;
  // On VRoid female body atlases, socks occupy the darker matte band; gently remap non-skin dark leg pixels.
  const key = `sock|v2|${variant}|${sockHex}|${src.w}x${src.h}`;
  const canvas = getOrBuildCanvas(key, src, (ctx, w, h) => {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const [cr, cg, cb] = parseHex(sockHex);

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      // Identify dark brown/charcoal knee-sock pixels (avoid warm fair skin tones where R > 150)
      if (r < 92 && g < 80 && b < 80 && Math.abs(r - g) < 28) {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const shade = Math.max(0.35, Math.min(1.5, Math.pow(Math.max(luma, 1) / 48, 0.9)));
        d[i] = Math.min(255, Math.round(cr * shade));
        d[i + 1] = Math.min(255, Math.round(cg * shade));
        d[i + 2] = Math.min(255, Math.round(cb * shade));
      }
    }
    ctx.putImageData(imageData, 0, 0);
  });
  return canvas ? wrapCanvasTexture(canvas, srcMap) : null;
}
