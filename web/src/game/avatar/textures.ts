import * as THREE from 'three';
import { FACE_DPHI, FACE_DTH, FACE_H, FACE_PHI0, FACE_TH0, FACE_W } from './constants';

function shadeHex(color: THREE.ColorRepresentation, f: number): string {
  return '#' + new THREE.Color(color).multiplyScalar(f).getHexString();
}

/** Restrained, crisp campus uniform texture with fine tailoring lines and refined badges. */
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
    ctx.globalAlpha = 0.86;
    ctx.fillRect(0, H * 0.48, W, H * 0.032);
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, H * 0.54, W, H * 0.012);
  } else if (pattern === 'chevron') {
    ctx.globalAlpha = 0.86;
    ctx.lineJoin = 'miter';
    ctx.lineWidth = H * 0.044;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.30);
    ctx.lineTo(W / 2, H * 0.41);
    ctx.lineTo(W, H * 0.30);
    ctx.stroke();
    ctx.lineWidth = H * 0.016;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.38);
    ctx.lineTo(W / 2, H * 0.49);
    ctx.lineTo(W, H * 0.38);
    ctx.stroke();
  } else if (pattern === 'wave') {
    const waves: [number, number, number, number][] = [
      [0.44, 0.03, 0.020, 0.84],
      [0.52, 0.025, 0.010, 0.62],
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
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 6;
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
    ctx.globalAlpha = 0.78;
    const cols = 8;
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / cols) * W;
        if (x < -16 || x > W + 16) continue;
        ctx.beginPath();
        ctx.arc(x, ((r + 0.5) / rows) * H, 6, 0, Math.PI * 2);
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
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (pattern === 'wing') {
    ctx.globalAlpha = 0.88;
    const cx = W / 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 6, H * 0.32);
      ctx.bezierCurveTo(cx + side * W * 0.08, H * 0.25, cx + side * W * 0.16, H * 0.26, cx + side * W * 0.23, H * 0.34);
      ctx.bezierCurveTo(cx + side * W * 0.16, H * 0.33, cx + side * W * 0.08, H * 0.34, cx + side * 6, H * 0.37);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Refined slim 'band' piping
    ctx.globalAlpha = 0.88;
    ctx.fillRect(0, H * 0.34, W, H * 0.044);
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, H * 0.405, W, H * 0.011);
  }
  ctx.restore();

  const vertical = ctx.createLinearGradient(0, 0, 0, H);
  vertical.addColorStop(0, 'rgba(255,255,255,0.09)');
  vertical.addColorStop(0.5, 'rgba(255,255,255,0)');
  vertical.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = vertical;
  ctx.fillRect(0, 0, W, H);

  // Clean subtle slanted welt pockets
  ctx.save();
  ctx.strokeStyle = shadeHex(primary, 0.72);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(W * 0.5 + side * W * 0.075, H * 0.66);
    ctx.lineTo(W * 0.5 + side * W * 0.135, H * 0.78);
    ctx.stroke();
  }
  ctx.restore();

  // Slim crisp front zipper placket
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.fillRect(W / 2 - 2.5, H * 0.04, 5, H * 0.90);
  ctx.fillStyle = '#f2ede4';
  ctx.fillRect(W / 2 - 1.1, H * 0.04, 2.2, H * 0.90);

  // Tasteful small left-chest emblem ('昌')
  const bx = W * 0.562;
  const by = H * 0.235;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(bx, by, 17.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shadeHex(accent, 0.72);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, by, 17.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = shadeHex(primary, 0.45);
  ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('昌', bx, by + 1);

  // Refined back center '南昌' crest
  const drawBackEmblem = (cx: number): void => {
    ctx.save();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.78;
    ctx.fillRect(cx - 58, H * 0.20, 116, 4);
    ctx.globalAlpha = 0.45;
    ctx.fillRect(cx - 38, H * 0.215, 76, 2.5);
    ctx.globalAlpha = 1;

    const sy = H * 0.39;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.arc(cx, sy, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, sy, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('南昌', cx, sy + 1);

    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.74;
    ctx.fillRect(cx - 48, H * 0.76, 96, 4);
    ctx.restore();
  };
  drawBackEmblem(0);
  drawBackEmblem(W);

  return canvas;
}

/**
 * Refined East Asian youthful facial features:
 * - Graceful almond / phoenix eyes (1.45:1) with clean sclera, upper eyelid crease & crisp wing liner
 * - Deep ink-to-tea-brown gradient irises with restrained sparkling highlights
 * - Delicate distant-mountain eyebrows visible cleanly through airy bangs
 * - Minimal nose tip hint & soft petal-rose smile lip
 * - Barely-there airbrushed peach cheek mist
 */
function paintFace(hairHex: string, blink = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  const browColor = shadeHex(hairHex, 1.05);

  const at = (nx: number, ny: number): [number, number] => {
    const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));
    const phi = Math.atan2(nz, -nx);
    const th = Math.acos(Math.min(1, Math.max(-1, ny)));
    return [((phi - FACE_PHI0) / FACE_DPHI) * FACE_W, ((th - FACE_TH0) / FACE_DTH) * FACE_H];
  };

  // Warm subtle peach blush mist for healthy youthful skin
  for (const side of [-1, 1]) {
    const [bx, by] = at(side * 0.42, -0.18);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1.38, 0.58);
    const blush = ctx.createRadialGradient(0, 0, 2, 0, 0, 62);
    blush.addColorStop(0, 'rgba(242,138,128,0.28)');
    blush.addColorStop(0.55, 'rgba(242,148,136,0.12)');
    blush.addColorStop(1, 'rgba(242,148,136,0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Minimalist delicate nose shadow & tip highlight
  const [nx, ny] = at(0, -0.165);
  ctx.fillStyle = 'rgba(170,110,88,0.34)';
  ctx.beginPath();
  ctx.ellipse(nx, ny + 4, 6.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,248,242,0.40)';
  ctx.beginPath();
  ctx.ellipse(nx, ny - 6, 3.8, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gentle soft petal-rose smile lip
  const [mx, my] = at(0, -0.39);
  ctx.save();
  const lipGrad = ctx.createRadialGradient(mx, my + 8, 2, mx, my + 8, 32);
  lipGrad.addColorStop(0, 'rgba(218,116,112,0.48)');
  lipGrad.addColorStop(1, 'rgba(218,116,112,0)');
  ctx.fillStyle = lipGrad;
  ctx.beginPath();
  ctx.ellipse(mx, my + 8, 32, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(182,88,84,0.92)';
  ctx.lineWidth = 5.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mx - 31, my - 3);
  ctx.quadraticCurveTo(mx - 12, my + 12, mx, my + 9);
  ctx.quadraticCurveTo(mx + 12, my + 12, mx + 31, my - 3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(216,118,114,0.48)';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(mx - 16, my - 5);
  ctx.quadraticCurveTo(mx, my - 11, mx + 16, my - 5);
  ctx.stroke();
  ctx.restore();

  // Expressive luminous Chinese almond / phoenix eyes (readable both close-up and third-person)
  for (const side of [-1, 1]) {
    const [ex, ey] = at(side * 0.305, 0.025);
    if (blink) {
      ctx.strokeStyle = '#181418';
      ctx.lineWidth = 8.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 56, ey + 9);
      ctx.quadraticCurveTo(ex, ey + 24, ex + side * 60, ey + 2);
      ctx.stroke();
    } else {
      ctx.save();
      const eyePath = () => {
        ctx.beginPath();
        ctx.moveTo(ex - side * 56, ey + 10);
        ctx.bezierCurveTo(ex - side * 24, ey - 46, ex + side * 32, ey - 47, ex + side * 62, ey - 10);
        ctx.bezierCurveTo(ex + side * 32, ey + 34, ex - side * 24, ey + 36, ex - side * 56, ey + 10);
        ctx.closePath();
      };

      eyePath();
      ctx.fillStyle = '#fcfaf8';
      ctx.fill();

      ctx.save();
      eyePath();
      ctx.clip();

      const lidShadow = ctx.createLinearGradient(ex, ey - 40, ex, ey + 4);
      lidShadow.addColorStop(0, 'rgba(72,58,68,0.26)');
      lidShadow.addColorStop(1, 'rgba(72,58,68,0)');
      ctx.fillStyle = lidShadow;
      ctx.fillRect(ex - 72, ey - 48, 144, 54);

      const ix = ex + side * 2;
      const iy = ey - 1;
      const irisGrad = ctx.createLinearGradient(ix, iy - 38, ix, iy + 38);
      irisGrad.addColorStop(0, '#0e1017');
      irisGrad.addColorStop(0.36, '#1a1820');
      irisGrad.addColorStop(0.72, '#4f3528');
      irisGrad.addColorStop(1, '#8c5e42');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, 35.5, 38.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(12,13,18,0.75)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(ix, iy, 35.5, 38.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#0b0c12';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, 16.5, 19.0, 0, 0, Math.PI * 2);
      ctx.fill();

      const lowerGlow = ctx.createRadialGradient(ix, iy + 24, 2, ix, iy + 24, 24);
      lowerGlow.addColorStop(0, 'rgba(232,196,162,0.42)');
      lowerGlow.addColorStop(1, 'rgba(232,196,162,0)');
      ctx.fillStyle = lowerGlow;
      ctx.beginPath();
      ctx.arc(ix, iy + 24, 24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.beginPath();
      ctx.ellipse(ix - 11.5, iy - 13.5, 10.5, 8.5, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath();
      ctx.arc(ix + 11.5, iy + 12.5, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#141418';
      ctx.lineWidth = 10.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 56, ey + 9);
      ctx.bezierCurveTo(ex - side * 24, ey - 46, ex + side * 32, ey - 47, ex + side * 62, ey - 10);
      ctx.stroke();

      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(ex + side * 60, ey - 9);
      ctx.quadraticCurveTo(ex + side * 70, ey - 16, ex + side * 76, ey - 24);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(42,32,34,0.34)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ex + side * 50, ey + 6);
      ctx.quadraticCurveTo(ex + side * 16, ey + 29, ex - side * 24, ey + 24);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130,92,82,0.38)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ex - side * 42, ey - 18);
      ctx.quadraticCurveTo(ex + side * 4, ey - 58, ex + side * 54, ey - 28);
      ctx.stroke();
      ctx.restore();
    }

    // Slender arched eyebrows clearly legible under parted airy bangs
    ctx.strokeStyle = browColor;
    ctx.lineWidth = 7.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - side * 48, ey - 68);
    ctx.quadraticCurveTo(ex + side * 4, ey - 86, ex + side * 58, ey - 68);
    ctx.stroke();
  }
  return canvas;
}

const faceMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
export function getFaceMaterial(hairHex: string, blink = false): THREE.MeshStandardMaterial {
  const key = `v2|${hairHex}|${blink ? 'b' : 'o'}`;
  let material = faceMaterialCache.get(key);
  if (!material) {
    const tex = new THREE.CanvasTexture(paintFace(hairHex, blink));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    material = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.0,
    });
    faceMaterialCache.set(key, material);
  }
  return material;
}

const uniformTextureCache = new Map<string, THREE.CanvasTexture>();
export function getUniformTexture(primary: string, accent: string, pattern: string): THREE.CanvasTexture {
  const key = `v2|${pattern}|${primary}|${accent}`;
  let tex = uniformTextureCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(paintUniform(pattern, primary, accent));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    uniformTextureCache.set(key, tex);
  }
  return tex;
}
