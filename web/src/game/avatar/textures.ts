import * as THREE from 'three';
import { FACE_DPHI, FACE_DTH, FACE_H, FACE_PHI0, FACE_TH0, FACE_W } from './constants';

export function shadeHex(color: THREE.ColorRepresentation, f: number): string {
  return '#' + new THREE.Color(color).multiplyScalar(f).getHexString();
}

export function mixHex(a: string, b: string, t: number): string {
  return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
}

function rgbaOf(hex: string, alpha: number): string {
  const s = new THREE.Color(hex).getHexString();
  const n = parseInt(s, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Tailored knit vest over crisp shirt: V-neck trim, knit rib hem, jacquard pattern and chest crest. */
function paintUniform(vestHex: string, accentHex: string, shirtHex: string, pattern: string): HTMLCanvasElement {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = vestHex;
  ctx.fillRect(0, 0, W, H);

  // Subtle knit jersey vertical ribs
  ctx.fillStyle = 'rgba(0,0,0,0.045)';
  for (let x = 0; x < W; x += 5) ctx.fillRect(x, 0, 1.6, H);
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 2.5; x < W; x += 5) ctx.fillRect(x, 0, 1.2, H);

  // Soft lighting gradient
  const vertical = ctx.createLinearGradient(0, 0, 0, H);
  vertical.addColorStop(0, 'rgba(255,255,255,0.08)');
  vertical.addColorStop(0.5, 'rgba(255,255,255,0)');
  vertical.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = vertical;
  ctx.fillRect(0, 0, W, H);

  // Uniform pattern rendered as tasteful knit motif on the vest body (chest & below, clear of V neck)
  ctx.save();
  ctx.fillStyle = accentHex;
  ctx.strokeStyle = accentHex;
  if (pattern === 'stripe') {
    ctx.globalAlpha = 0.88;
    ctx.fillRect(0, H * 0.60, W, H * 0.024);
    ctx.globalAlpha = 0.62;
    ctx.fillRect(0, H * 0.642, W, H * 0.010);
  } else if (pattern === 'chevron') {
    ctx.globalAlpha = 0.80;
    ctx.lineWidth = H * 0.026;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.55);
    ctx.lineTo(W * 0.25, H * 0.60);
    ctx.lineTo(W * 0.5, H * 0.55);
    ctx.lineTo(W * 0.75, H * 0.60);
    ctx.lineTo(W, H * 0.55);
    ctx.stroke();
  } else if (pattern === 'wave') {
    for (const [base, amp, thick, alpha] of [[0.60, 0.014, 0.011, 0.75], [0.645, 0.012, 0.007, 0.55]] as const) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(0, H * (base - thick));
      for (let i = 0; i <= 64; i++) {
        const x = (i / 64) * W;
        ctx.lineTo(x, H * (base + amp * Math.sin((4 * Math.PI * x) / W) - thick / 2));
      }
      for (let i = 64; i >= 0; i--) {
        const x = (i / 64) * W;
        ctx.lineTo(x, H * (base + amp * Math.sin((4 * Math.PI * x) / W) + thick / 2));
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (pattern === 'grid') {
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 3.5;
    for (let k = 0; k <= 10; k++) {
      const x = (k / 10) * W;
      ctx.beginPath(); ctx.moveTo(x, H * 0.32); ctx.lineTo(x, H * 0.90); ctx.stroke();
    }
    for (let k = 0; k < 6; k++) {
      const y = H * (0.36 + k * 0.095);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  } else if (pattern === 'dots') {
    ctx.globalAlpha = 0.42;
    for (let r = 0; r < 5; r++) {
      for (let c = -1; c <= 12; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / 12) * W;
        if (x < -8 || x > W + 8) continue;
        ctx.beginPath(); ctx.arc(x, H * (0.38 + r * 0.10), 3.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (pattern === 'leaf') {
    ctx.globalAlpha = 0.32;
    for (let r = 0; r < 4; r++) {
      for (let c = -1; c <= 10; c++) {
        const x = ((c + 0.5 + (r % 2) * 0.5) / 10) * W;
        if (x < -12 || x > W + 12) continue;
        ctx.save();
        ctx.translate(x, H * (0.40 + r * 0.12));
        ctx.rotate((r + c) % 2 ? 0.7 : -0.7);
        ctx.beginPath(); ctx.ellipse(0, 0, 7, 3.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  } else if (pattern === 'wing') {
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, H * 0.62, W, H * 0.014);
    // Wing motif on left chest badge area
    const cx = W * 0.568;
    const cy = H * 0.47;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 14, cy - 2);
      ctx.quadraticCurveTo(cx + side * 34, cy - 12, cx + side * 44, cy - 4);
      ctx.quadraticCurveTo(cx + side * 30, cy + 5, cx + side * 14, cy + 4);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // 'band': refined collegiate double stripe near lower chest/hem
    ctx.globalAlpha = 0.86;
    ctx.fillRect(0, H * 0.735, W, H * 0.024);
    ctx.globalAlpha = 0.62;
    ctx.fillRect(0, H * 0.778, W, H * 0.009);
  }
  ctx.restore();

  // Ribbed knit hem band
  ctx.fillStyle = shadeHex(vestHex, 0.88);
  ctx.fillRect(0, H * 0.915, W, H * 0.085);
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, H * 0.915, 2, H * 0.085);
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.82;
  ctx.fillRect(0, H * 0.912, W, 3);
  ctx.globalAlpha = 1;

  // Crisp shirt V-neck inset + knit V trim with accent piping
  const vx = W * 0.5;
  const vyTopL = W * 0.365;
  const vyTopR = W * 0.635;
  const vyApexY = H * 0.285;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(vyTopL, -4);
  ctx.lineTo(vyTopR, -4);
  ctx.lineTo(vx, vyApexY);
  ctx.closePath();
  ctx.fillStyle = shirtHex;
  ctx.fill();

  // Shirt inner collar fold shadows & placket buttons
  ctx.strokeStyle = 'rgba(70,80,100,0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(vx - W * 0.055, 0); ctx.lineTo(vx, vyApexY - 6);
  ctx.moveTo(vx + W * 0.055, 0); ctx.lineTo(vx, vyApexY - 6);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeStyle = 'rgba(90,96,110,0.30)';
  ctx.lineWidth = 1.4;
  for (const by of [H * 0.075, H * 0.145, H * 0.215]) {
    ctx.beginPath(); ctx.arc(vx, by, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Knit V rib border + accent color line
  ctx.lineJoin = 'round';
  ctx.strokeStyle = shadeHex(vestHex, 0.82);
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(vyTopL, -4);
  ctx.lineTo(vx, vyApexY);
  ctx.lineTo(vyTopR, -4);
  ctx.stroke();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(vyTopL - 4, -4);
  ctx.lineTo(vx, vyApexY - 10);
  ctx.lineTo(vyTopR + 4, -4);
  ctx.stroke();

  ctx.strokeStyle = vestHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(vyTopL - 9, -4);
  ctx.lineTo(vx, vyApexY - 22);
  ctx.lineTo(vyTopR + 9, -4);
  ctx.stroke();
  ctx.restore();

  // Delicate left-chest pocket welt & embroidered '昌' crest
  const bx = W * 0.568;
  const by = H * 0.455;
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(bx - 17, by + 32, 34, 3.2);
  ctx.fillStyle = accentHex;
  ctx.beginPath(); ctx.arc(bx, by, 14.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = shadeHex(accentHex, 0.7);
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(bx, by, 11.5, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = mixHex(vestHex, '#1b2030', 0.45);
  ctx.font = 'bold 16px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('昌', bx, by + 0.5);

  // Refined back school crest centered on the u=0 / u=1 seam
  for (const cx of [0, W]) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, H * 0.36, 30, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, H * 0.36, 25, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = accentHex;
    ctx.font = 'bold 18px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('南昌', cx, H * 0.365);
    // Small star above crest
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const r = i % 2 === 0 ? 7 : 3;
      const px = cx + Math.cos(a) * r;
      const py = H * 0.275 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return canvas;
}

export interface FaceStyle {
  hairHex: string;
  browHex: string;
  eyeLHex: string;
  eyeRHex: string;
  blushHex: string;
  blushId: string;
  lipHex: string;
  mark: string;
  expression: string;
}

/**
 * Expressive Japanese anime facial texture:
 * large luminous gradient irises (heterochromia supported), layered catchlights, double-eyelid crease,
 * delicate tapered brows, petal/blush makeup, expression-specific eyes & mouths, face marks.
 */
function paintFace(style: FaceStyle, blink: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext('2d')!;
  const {
    browHex, eyeLHex, eyeRHex, blushHex, blushId, lipHex, mark, expression,
  } = style;

  const at = (nx: number, ny: number): [number, number] => {
    const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));
    const phi = Math.atan2(nz, -nx);
    const th = Math.acos(Math.min(1, Math.max(-1, ny)));
    return [((phi - FACE_PHI0) / FACE_DPHI) * FACE_W, ((th - FACE_TH0) / FACE_DTH) * FACE_H];
  };

  // Cheek blush mist
  const blushStrength = blushId === 'none' ? 0.15 : blushId === 'sunburn' ? 0.46 : 0.36;
  const bColor = blushHex || '#f28c9c';
  for (const side of [-1, 1]) {
    const [bx, by] = at(side * 0.43, -0.165);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1.32, 0.60);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 64);
    grad.addColorStop(0, rgbaOf(bColor, blushStrength));
    grad.addColorStop(0.55, rgbaOf(bColor, blushStrength * 0.45));
    grad.addColorStop(1, rgbaOf(bColor, 0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, 64, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (blushId === 'sunburn') {
      ctx.strokeStyle = rgbaOf(bColor, 0.45);
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (const k of [-1, 0, 1]) {
        ctx.beginPath();
        ctx.moveTo(bx + k * 14 - 5, by - 8);
        ctx.lineTo(bx + k * 14 + 4, by + 8);
        ctx.stroke();
      }
    }
  }
  if (blushId === 'sunburn') {
    const [nx, ny] = at(0, -0.15);
    const grad = ctx.createRadialGradient(nx, ny, 2, nx, ny, 46);
    grad.addColorStop(0, rgbaOf(bColor, 0.20));
    grad.addColorStop(1, rgbaOf(bColor, 0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(nx, ny, 46, 0, Math.PI * 2); ctx.fill();
  }

  // Minimal nose tip shadow + tiny highlight
  const [nx, ny] = at(0, -0.17);
  ctx.fillStyle = 'rgba(176,112,92,0.34)';
  ctx.beginPath(); ctx.ellipse(nx, ny + 3, 5.4, 3.0, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,250,245,0.42)';
  ctx.beginPath(); ctx.ellipse(nx - 0.5, ny - 4.5, 3.0, 2.0, 0, 0, Math.PI * 2); ctx.fill();

  // Face marks (tear mole on character's left = +X = side +1)
  if (mark === 'tearMoleL' || mark === 'tearMoleR') {
    const s = mark === 'tearMoleL' ? 1 : -1;
    const [mx, my] = at(s * 0.45, -0.145);
    ctx.fillStyle = 'rgba(62,40,38,0.86)';
    ctx.beginPath(); ctx.arc(mx, my, 4.3, 0, Math.PI * 2); ctx.fill();
  } else if (mark === 'freckles') {
    ctx.fillStyle = 'rgba(164,98,74,0.32)';
    for (const side of [-1, 1]) {
      const pts: [number, number][] = [
        [side * 0.30, -0.125], [side * 0.37, -0.145], [side * 0.43, -0.125],
        [side * 0.48, -0.155], [side * 0.35, -0.175], [side * 0.44, -0.19],
      ];
      for (const [fx, fy] of pts) {
        const [px, py] = at(fx, fy);
        ctx.beginPath(); ctx.arc(px, py, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  const drawClosedEye = (ex: number, ey: number, side: number, happyArc: boolean) => {
    const stroke = '#1d151d';
    ctx.lineCap = 'round';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(ex - side * 50, ey + (happyArc ? 8 : 6));
    ctx.quadraticCurveTo(ex, ey + (happyArc ? -32 : 26), ex + side * 56, ey + (happyArc ? -4 : -2));
    ctx.stroke();
    // Outer lash flick
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(ex + side * 50, ey + (happyArc ? -1 : -2));
    ctx.quadraticCurveTo(ex + side * 62, ey - 8, ex + side * 70, ey - 16);
    ctx.stroke();
  };

  // Eyes (left/right on canvas by side=-1/+1; eyeColorR describes character's right eye = side -1)
  for (const side of [-1, 1]) {
    const [ex, ey] = at(side * 0.335, -0.015);
    const irisHex = side === 1 ? eyeLHex : eyeRHex;
    const isHappyEyes = expression === 'happy' && !blink;
    const isWinkEye = expression === 'wink' && !blink && side === 1;
    if (blink || isHappyEyes || isWinkEye) {
      drawClosedEye(ex, ey, side, !blink);
    } else {
      const topH = expression === 'cool' ? 30 : expression === 'surprised' ? 48 : 44;
      const botH = expression === 'cool' ? 27 : expression === 'surprised' ? 38 : 34;
      const ix0 = ex - side * 53;
      const iy0 = ey + 8;
      const ox0 = ex + side * 60;
      const oy0 = ey - (expression === 'cool' ? 1 : 7);
      const eyePath = () => {
        ctx.beginPath();
        ctx.moveTo(ix0, iy0);
        ctx.bezierCurveTo(ex - side * 26, ey - topH * 1.16, ex + side * 30, ey - topH * 1.12, ox0, oy0);
        ctx.bezierCurveTo(ex + side * 30, ey + botH * 1.06, ex - side * 24, ey + botH * 1.06, ix0, iy0);
        ctx.closePath();
      };

      ctx.save();
      eyePath();
      ctx.fillStyle = '#fdfbf9';
      ctx.fill();

      ctx.save();
      eyePath();
      ctx.clip();
      const lidShadow = ctx.createLinearGradient(ex, ey - 44, ex, ey - 4);
      lidShadow.addColorStop(0, 'rgba(96,78,98,0.26)');
      lidShadow.addColorStop(1, 'rgba(96,78,98,0)');
      ctx.fillStyle = lidShadow;
      ctx.fillRect(ex - 76, ey - 52, 152, 56);

      const icx = ex + side * 1.5;
      const icy = ey - 1;
      const irx = expression === 'surprised' ? 29.5 : 34;
      const iry = expression === 'surprised' ? 39 : 37.5;
      const irisGrad = ctx.createLinearGradient(icx, icy - iry, icx, icy + iry);
      irisGrad.addColorStop(0, mixHex(irisHex, '#14101c', 0.74));
      irisGrad.addColorStop(0.30, shadeHex(irisHex, 0.62));
      irisGrad.addColorStop(0.62, irisHex);
      irisGrad.addColorStop(1, mixHex(irisHex, '#ffe8c4', 0.44));
      ctx.fillStyle = irisGrad;
      ctx.beginPath(); ctx.ellipse(icx, icy, irx, iry, 0, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = rgbaOf(mixHex(irisHex, '#100c16', 0.78), 0.85);
      ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.ellipse(icx, icy, irx, iry, 0, 0, Math.PI * 2); ctx.stroke();

      // Pupil
      ctx.fillStyle = '#17111d';
      ctx.beginPath(); ctx.ellipse(icx, icy - 1.5, irx * 0.46, iry * 0.48, 0, 0, Math.PI * 2); ctx.fill();

      // Bottom refracted light crescent
      ctx.strokeStyle = rgbaOf(mixHex(irisHex, '#fff4dc', 0.6), 0.58);
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(icx, icy + 2, irx * 0.70, Math.PI * 0.16, Math.PI * 0.84); ctx.stroke();

      // Catchlights
      ctx.fillStyle = 'rgba(255,255,255,0.97)';
      ctx.beginPath(); ctx.ellipse(icx - 12, icy - 14, 10.2, 8.4, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath(); ctx.arc(icx + 12.5, icy + 13, 4.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.arc(icx + 15, icy - 15, 2.3, 0, Math.PI * 2); ctx.fill();
      if (expression === 'sorrow') {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath(); ctx.ellipse(icx, icy + iry - 6, irx * 0.62, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Upper lash line + outer wing
      ctx.strokeStyle = '#1c141c';
      ctx.lineCap = 'round';
      ctx.lineWidth = expression === 'cool' ? 9.4 : 10.6;
      ctx.beginPath();
      ctx.moveTo(ix0, iy0);
      ctx.bezierCurveTo(ex - side * 26, ey - topH * 1.16, ex + side * 30, ey - topH * 1.12, ox0, oy0);
      ctx.stroke();
      ctx.lineWidth = 6.4;
      ctx.beginPath();
      ctx.moveTo(ex + side * 52, oy0 + 2);
      ctx.quadraticCurveTo(ex + side * 67, ey - 14, ex + side * 78, ey - 23);
      ctx.stroke();

      // Double eyelid crease
      ctx.strokeStyle = 'rgba(126,80,72,0.42)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(ex - side * 40, ey - 18);
      ctx.quadraticCurveTo(ex + side * 4, ey - topH - 22, ex + side * 56, ey - 26);
      ctx.stroke();

      // Soft lower lid & tiny lashes
      ctx.strokeStyle = 'rgba(164,98,88,0.38)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ex - side * 40, ey + botH * 0.80);
      ctx.quadraticCurveTo(ex + side * 8, ey + botH * 1.10, ex + side * 48, ey + botH * 0.55);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(44,30,36,0.62)';
      ctx.lineWidth = 2.6;
      for (const lx of [0.22, 0.36]) {
        ctx.beginPath();
        ctx.moveTo(ex + side * (38 + lx * 30), ey + botH * (0.88 - lx * 0.4));
        ctx.lineTo(ex + side * (42 + lx * 32), ey + botH * (1.10 - lx * 0.3));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Tapered soft eyebrow
    let browLift = 0;
    let innerTilt = 0;
    if (expression === 'surprised') browLift = -20;
    else if (expression === 'cool') { browLift = 4; innerTilt = 4; }
    else if (expression === 'angry') { browLift = -2; innerTilt = 15; }
    else if (expression === 'sorrow') { browLift = -4; innerTilt = -14; }
    const [bx0, by0] = at(side * 0.335, -0.015);
    const eyeTopRef = by0 - 68 + browLift;
    ctx.save();
    ctx.fillStyle = rgbaOf(browHex, 0.90);
    ctx.beginPath();
    // Inner end (toward nose = -side) lower or raised by expression; outer tail (-side inner, +side outer)
    const inX = bx0 - side * 42;
    const inY = eyeTopRef + innerTilt;
    const pkX = bx0 + side * 2;
    const pkY = eyeTopRef - 12 + innerTilt * 0.3;
    const outX = bx0 + side * 50;
    const outY = eyeTopRef + 2 - innerTilt * 0.55;
    ctx.moveTo(inX, inY - 3.5);
    ctx.quadraticCurveTo(pkX, pkY - 5.5, outX, outY - 1);
    ctx.quadraticCurveTo(outX - side * 4, outY + 2, pkX, pkY + 4);
    ctx.quadraticCurveTo(inX + side * 8, inY + 5.5, inX, inY + 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Mouth & lip makeup
  const [mx, my] = at(0, -0.365);
  const lipLine = mixHex(lipHex, '#5a222a', 0.34);
  ctx.save();
  ctx.lineCap = 'round';
  if (expression === 'happy') {
    const w = 31, h = 28;
    ctx.beginPath();
    ctx.moveTo(mx - w, my - 6);
    ctx.quadraticCurveTo(mx, my - 12, mx + w, my - 6);
    ctx.bezierCurveTo(mx + w, my + h, mx - w, my + h, mx - w, my - 6);
    ctx.closePath();
    ctx.fillStyle = '#853945';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#e98691';
    ctx.beginPath(); ctx.ellipse(mx, my + h + 4, w * 0.8, h * 0.68, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else if (expression === 'surprised') {
    ctx.fillStyle = '#863c47';
    ctx.beginPath(); ctx.ellipse(mx, my + 4, 10.5, 13.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = lipHex;
    ctx.lineWidth = 3.4;
    ctx.stroke();
  } else if (expression === 'angry') {
    ctx.fillStyle = '#9a4a56';
    ctx.beginPath();
    ctx.moveTo(mx - 15, my - 2);
    ctx.quadraticCurveTo(mx, my - 10, mx + 15, my - 2);
    ctx.quadraticCurveTo(mx, my + 16, mx - 15, my - 2);
    ctx.fill();
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 3.2;
    ctx.stroke();
  } else if (expression === 'wink') {
    // Playful cat mouth "ω"
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(mx - 24, my - 4);
    ctx.quadraticCurveTo(mx - 11, my + 11, mx, my + 1);
    ctx.quadraticCurveTo(mx + 11, my + 11, mx + 24, my - 4);
    ctx.stroke();
  } else if (expression === 'sorrow') {
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(mx - 20, my + 3);
    ctx.quadraticCurveTo(mx, my - 8, mx + 20, my + 3);
    ctx.stroke();
  } else if (expression === 'cool') {
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(mx - 18, my + 1);
    ctx.quadraticCurveTo(mx + 2, my + 4, mx + 20, my - 4);
    ctx.stroke();
  } else {
    // Relaxed gentle petal smile
    const glow = ctx.createRadialGradient(mx, my + 6, 1, mx, my + 6, 30);
    glow.addColorStop(0, rgbaOf(lipHex, 0.36));
    glow.addColorStop(1, rgbaOf(lipHex, 0));
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.ellipse(mx, my + 6, 30, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = lipLine;
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(mx - 25, my - 4);
    ctx.quadraticCurveTo(mx, my + 12, mx + 25, my - 4);
    ctx.stroke();
    ctx.strokeStyle = rgbaOf(lipHex, 0.65);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx - 11, my + 12);
    ctx.quadraticCurveTo(mx, my + 15, mx + 11, my + 12);
    ctx.stroke();
  }
  ctx.restore();

  return canvas;
}

const faceMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
export function getFaceMaterial(style: FaceStyle, blink = false): THREE.MeshStandardMaterial {
  const key = [
    'v3', style.hairHex, style.browHex, style.eyeLHex, style.eyeRHex,
    style.blushId, style.blushHex, style.lipHex, style.mark, style.expression, blink ? 'b' : 'o',
  ].join('|');
  let material = faceMaterialCache.get(key);
  if (!material) {
    const tex = new THREE.CanvasTexture(paintFace(style, blink));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    material = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      roughness: 0.64,
      metalness: 0.0,
    });
    faceMaterialCache.set(key, material);
  }
  return material;
}

const uniformTextureCache = new Map<string, THREE.CanvasTexture>();
export function getUniformTexture(vestHex: string, accentHex: string, shirtHex: string, pattern: string): THREE.CanvasTexture {
  const key = `v3|${vestHex}|${accentHex}|${shirtHex}|${pattern}`;
  let tex = uniformTextureCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(paintUniform(vestHex, accentHex, shirtHex, pattern));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    uniformTextureCache.set(key, tex);
  }
  return tex;
}
