import * as THREE from 'three';
import { h01 } from './scatter';

export function createLampGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,244,214,1)');
  grad.addColorStop(0.28, 'rgba(255,220,150,0.72)');
  grad.addColorStop(1, 'rgba(255,196,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Neutral, lightly mottled asphalt texture tinted by each road class material. */
export function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e2dfd8';
  ctx.fillRect(0, 0, size, size);
  // fine low-contrast wear mottling with wrapped copies so the tile repeats cleanly
  for (let i = 0; i < 46; i++) {
    const x = h01(i * 9 + 1) * size;
    const y = h01(i * 9 + 2) * size;
    const r = 8 + h01(i * 9 + 3) * 20;
    const ry = r * (0.45 + h01(i * 9 + 5) * 0.5);
    const rot = h01(i * 9 + 6) * 3.14;
    ctx.fillStyle = h01(i * 9 + 4) > 0.5 ? 'rgba(120,116,108,0.055)' : 'rgba(250,247,240,0.07)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, r, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // faint tar seams and hairline cracks
  ctx.strokeStyle = 'rgba(78,74,68,0.11)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    let x = h01(i * 19 + 1) * size;
    let y = h01(i * 19 + 2) * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (h01(i * 19 + k * 3 + 3) - 0.5) * 26;
      y += 8 + h01(i * 19 + k * 3 + 5) * 16;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // aggregate speckle
  for (let i = 0; i < 5200; i++) {
    const x = h01(i * 7 + 11) * size;
    const y = h01(i * 7 + 13) * size;
    const s = 0.8 + h01(i * 7 + 15) * 1.1;
    ctx.fillStyle = h01(i * 7 + 17) > 0.5
      ? `rgba(255,253,246,${0.08 + h01(i * 7 + 19) * 0.12})`
      : `rgba(86,82,76,${0.06 + h01(i * 7 + 21) * 0.11})`;
    ctx.fillRect(x, y, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Running-bond concrete paver texture with seams, tonal variation and light stains. */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const size = 256;
  const cell = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9cfbd';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < 4; row++) {
    const offset = row % 2 ? cell / 2 : 0;
    for (let col = -1; col < 5; col++) {
      const x = col * cell + offset;
      const y = row * cell;
      const shade = h01(row * 29 + col * 17 + 5);
      ctx.fillStyle = shade > 0.66 ? '#ddd4c3' : shade > 0.33 ? '#d5cab7' : '#cfc3ae';
      ctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
      ctx.strokeStyle = 'rgba(112,103,90,0.42)';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(x + 0.8, y + 0.8, cell - 1.6, cell - 1.6);
      ctx.fillStyle = 'rgba(255,252,244,0.22)';
      ctx.fillRect(x + 3, y + 3, cell - 6, 2);
      ctx.fillStyle = 'rgba(95,88,77,0.12)';
      ctx.fillRect(x + 3, y + cell - 5, cell - 6, 2);
    }
  }
  for (let i = 0; i < 28; i++) {
    const x = h01(i * 11 + 31) * size;
    const y = h01(i * 11 + 33) * size;
    const r = 8 + h01(i * 11 + 35) * 22;
    ctx.fillStyle = h01(i * 11 + 37) > 0.5 ? 'rgba(120,112,98,0.07)' : 'rgba(250,246,236,0.09)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = h01(i * 5 + 41) > 0.5 ? 'rgba(255,252,244,0.16)' : 'rgba(105,98,86,0.12)';
    ctx.fillRect(h01(i * 5 + 43) * size, h01(i * 5 + 45) * size, 1.3, 1.3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
