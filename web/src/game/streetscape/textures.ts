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
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dedbd3';
  ctx.fillRect(0, 0, size, size);
  // Subtle longitudinal tire-wear polish tracks along driving lanes
  for (const laneX of [0.22, 0.34, 0.66, 0.78]) {
    const gx = laneX * size;
    const g = ctx.createLinearGradient(gx - 28, 0, gx + 28, 0);
    g.addColorStop(0, 'rgba(90,86,80,0)');
    g.addColorStop(0.5, 'rgba(84,80,74,0.11)');
    g.addColorStop(1, 'rgba(90,86,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(gx - 28, 0, 56, size);
  }
  // fine low-contrast wear mottling with wrapped copies so the tile repeats cleanly
  for (let i = 0; i < 96; i++) {
    const x = h01(i * 9 + 1) * size;
    const y = h01(i * 9 + 2) * size;
    const r = 14 + h01(i * 9 + 3) * 38;
    const ry = r * (0.45 + h01(i * 9 + 5) * 0.5);
    const rot = h01(i * 9 + 6) * 3.14;
    ctx.fillStyle = h01(i * 9 + 4) > 0.5 ? 'rgba(110,106,98,0.065)' : 'rgba(248,244,236,0.075)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, r, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // faint tar seams and hairline cracks
  ctx.strokeStyle = 'rgba(66,62,56,0.14)';
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 12; i++) {
    let x = h01(i * 19 + 1) * size;
    let y = h01(i * 19 + 2) * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (h01(i * 19 + k * 3 + 3) - 0.5) * 44;
      y += 14 + h01(i * 19 + k * 3 + 5) * 28;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // crisp fine aggregate speckle
  for (let i = 0; i < 14000; i++) {
    const x = h01(i * 7 + 11) * size;
    const y = h01(i * 7 + 13) * size;
    const s = 1.0 + h01(i * 7 + 15) * 1.4;
    ctx.fillStyle = h01(i * 7 + 17) > 0.5
      ? `rgba(255,252,244,${0.08 + h01(i * 7 + 19) * 0.14})`
      : `rgba(74,70,64,${0.07 + h01(i * 7 + 21) * 0.13})`;
    ctx.fillRect(x, y, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Running-bond concrete paver texture with refined seams, tonal variation and fine mineral grain. */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const size = 512;
  const cell = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d3c9b7';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < 4; row++) {
    const offset = row % 2 ? cell / 2 : 0;
    for (let col = -1; col < 5; col++) {
      const x = col * cell + offset;
      const y = row * cell;
      const shade = h01(row * 29 + col * 17 + 5);
      ctx.fillStyle = shade > 0.66 ? '#d9d0bf' : shade > 0.33 ? '#d0c6b4' : '#c7bba7';
      ctx.fillRect(x + 1.2, y + 1.2, cell - 2.4, cell - 2.4);
      // Softened hairline grout seams (less stark grid than thick 2.2px dark lines)
      ctx.strokeStyle = 'rgba(104,96,84,0.26)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(x + 0.9, y + 0.9, cell - 1.8, cell - 1.8);
      ctx.fillStyle = 'rgba(255,252,244,0.16)';
      ctx.fillRect(x + 3, y + 3, cell - 6, 2);
      ctx.fillStyle = 'rgba(92,84,74,0.09)';
      ctx.fillRect(x + 3, y + cell - 5, cell - 6, 2);
    }
  }
  for (let i = 0; i < 64; i++) {
    const x = h01(i * 11 + 31) * size;
    const y = h01(i * 11 + 33) * size;
    const r = 16 + h01(i * 11 + 35) * 44;
    ctx.fillStyle = h01(i * 11 + 37) > 0.5 ? 'rgba(116,108,94,0.065)' : 'rgba(248,244,234,0.08)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = h01(i * 5 + 41) > 0.5 ? 'rgba(255,252,244,0.14)' : 'rgba(98,90,78,0.12)';
    ctx.fillRect(h01(i * 5 + 43) * size, h01(i * 5 + 45) * size, 1.4, 1.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
