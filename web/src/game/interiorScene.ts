import * as THREE from 'three';

export type InteriorLightMode = 'bright' | 'mood' | 'off';

export interface InteriorLightLevels {
  hemi: number;
  key: number;
  warm: number;
  lamp: number;
  accent: number;
  glow: boolean;
}

export function interiorLightLevels(variant: 'classic' | 'suite', mode: InteriorLightMode): InteriorLightLevels {
  const base = variant === 'suite'
    ? { hemi: 0.85, key: 0.9, warm: 16, lamp: 8, accent: 5 }
    : { hemi: 1.2, key: 2.0, warm: 14, lamp: 6, accent: 0 };
  const factor = mode === 'bright' ? 1 : mode === 'mood' ? 0.45 : 0;
  return {
    hemi: base.hemi * factor,
    key: base.key * factor,
    warm: base.warm * factor,
    lamp: base.lamp * factor,
    accent: base.accent * factor,
    glow: mode !== 'off',
  };
}

export interface InteriorModel {
  group: THREE.Group;
  update(t: number): void;
  dispose(): void;
  setLights?(mode: InteriorLightMode): void;
  setTv?(on: boolean): void;
}

/** First-person sleeves and refined hands parented to the camera. */
export function buildFirstPersonArms(cam: THREE.PerspectiveCamera): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const sleeveMat = new THREE.MeshLambertMaterial({ color: 0x185c49 });
  const cuffMat = new THREE.MeshLambertMaterial({ color: 0xebe8e0 });
  const skinMat = new THREE.MeshLambertMaterial({ color: 0xead1bf });
  const mats = [sleeveMat, cuffMat, skinMat];
  const geos: THREE.BufferGeometry[] = [];
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    // Slimmer forearm & white shirt cuff matching the VRM campus uniform
    const sleeve = add(arm, new THREE.CapsuleGeometry(0.044, 0.34, 5, 12), sleeveMat, side * 0.02, 0.03, -0.24);
    sleeve.rotation.x = -(Math.PI / 2 - 0.36);
    const cuff = add(arm, new THREE.CylinderGeometry(0.046, 0.044, 0.055, 12), cuffMat, side * 0.02, 0.095, -0.42);
    cuff.rotation.x = -(Math.PI / 2 - 0.36);
    // Graceful slender palm + wrist
    const wrist = add(arm, new THREE.CapsuleGeometry(0.026, 0.055, 4, 10), skinMat, side * 0.02, 0.115, -0.475);
    wrist.rotation.x = -(Math.PI / 2 - 0.36);
    const palm = add(arm, new THREE.SphereGeometry(0.038, 12, 10), skinMat, side * 0.02, 0.125, -0.525);
    palm.scale.set(0.95, 0.42, 1.15);
    // Subtle tapered fingers & thumb
    for (let f = 0; f < 4; f++) {
      const fx = side * 0.02 + (f - 1.5) * 0.017;
      const len = f === 1 || f === 2 ? 0.046 : f === 0 ? 0.040 : 0.034;
      const finger = add(arm, new THREE.CapsuleGeometry(0.0082, len, 3, 6), skinMat, fx, 0.122, -0.568 - len * 0.25);
      finger.rotation.x = Math.PI / 2 - 0.22;
    }
    const thumb = add(arm, new THREE.CapsuleGeometry(0.010, 0.036, 3, 6), skinMat, side * -0.024, 0.124, -0.532);
    thumb.rotation.set(Math.PI / 2 - 0.28, 0, side * 0.62);
    arm.position.set(side * 0.42, -0.48, -0.32);
    arm.rotation.z = side * 0.18;
    arm.rotation.y = side * -0.10;
    group.add(arm);
  }
  cam.add(group);
  return {
    group,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function woodFloorTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c99762';
    ctx.fillRect(0, 0, w, h);
    const rows = 8;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * 110;
      for (let x = -shift; x < w; x += 220) {
        const tone = 0.9 + ((r * 7 + x * 3) % 5) * 0.045;
        ctx.fillStyle = `rgb(${Math.round(196 * tone)}, ${Math.round(146 * tone)}, ${Math.round(93 * tone)})`;
        ctx.fillRect(x + 1, r * rh + 1, 218, rh - 2);
        ctx.strokeStyle = 'rgba(90,60,32,0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.5, r * rh + 0.5, 219, rh - 1);
      }
      ctx.strokeStyle = 'rgba(86,58,32,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, r * rh);
      ctx.lineTo(w, r * rh);
      ctx.stroke();
    }
    for (let i = 0; i < 40; i++) {
      const x = (i * 197) % w;
      const y = (i * 331) % h;
      ctx.strokeStyle = 'rgba(110,76,42,0.18)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 30, y + 4, x + 62, y + 2);
      ctx.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function rugTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#efe3cc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c8402e';
    ctx.lineWidth = 16;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#0f7a6a';
    ctx.lineWidth = 6;
    ctx.strokeRect(42, 42, w - 84, h - 84);
    // central diamond lattice
    ctx.strokeStyle = 'rgba(15,122,106,0.42)';
    ctx.lineWidth = 4;
    for (let x = 96; x <= w - 96; x += 64) {
      for (let y = 96; y <= h - 96; y += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y - 26);
        ctx.lineTo(x + 26, y);
        ctx.lineTo(x, y + 26);
        ctx.lineTo(x - 26, y);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#e5b34a';
    for (let x = 96; x <= w - 96; x += 64) {
      for (let y = 96; y <= h - 96; y += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

function cityViewTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68);
    sky.addColorStop(0, '#6c9bc6');
    sky.addColorStop(0.55, '#b9cfe0');
    sky.addColorStop(1, '#f4d2a8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // low sun
    const sunX = w * 0.7;
    const sunY = h * 0.45;
    const glow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 170);
    glow.addColorStop(0, 'rgba(255,236,196,0.95)');
    glow.addColorStop(0.35, 'rgba(255,206,142,0.55)');
    glow.addColorStop(1, 'rgba(255,196,130,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 180, sunY - 180, 360, 360);
    ctx.fillStyle = '#ffe9bd';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
    ctx.fill();
    // soft clouds
    ctx.fillStyle = 'rgba(255,244,230,0.5)';
    for (let i = 0; i < 7; i++) {
      const cx = (i * 173 + 90) % w;
      const cy = 60 + (i * 67) % 140;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 70 + (i % 3) * 24, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 44, cy + 7, 52, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const horizon = h * 0.64;
    // distant skyline
    const far: [number, number, number][] = [];
    for (let i = 0; i < 46; i++) {
      const bw = 16 + ((i * 37) % 26);
      const bh = 30 + ((i * 53) % 92);
      far.push([(i * 47) % w, bw, bh]);
    }
    ctx.fillStyle = '#8ba3b8';
    for (const [x, bw, bh] of far) ctx.fillRect(x, horizon - bh, bw, bh);
    // landmark silhouettes: Tengwang Pavilion, twin towers, ferris wheel
    ctx.fillStyle = '#6f8ba3';
    // pavilion
    const px = w * 0.17;
    ctx.fillRect(px - 34, horizon - 58, 68, 58);
    for (let tier = 0; tier < 3; tier++) {
      const tw = 112 - tier * 26;
      const ty = horizon - 62 - tier * 30;
      ctx.beginPath();
      ctx.moveTo(px - tw / 2, ty);
      ctx.quadraticCurveTo(px, ty - 26, px + tw / 2, ty);
      ctx.lineTo(px + tw / 2 - 14, ty + 12);
      ctx.lineTo(px - tw / 2 + 14, ty + 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(px - tw / 2 + 18, ty + 12, tw - 36, 12);
    }
    ctx.fillRect(px - 4, horizon - 146, 8, 34);
    // twin towers (Greenland 303)
    const tx = w * 0.56;
    const towerH = 132;
    ctx.fillStyle = '#5e7f9d';
    for (const off of [-24, 24]) {
      ctx.fillRect(tx + off - 15, horizon - towerH, 30, towerH);
      ctx.fillRect(tx + off - 10, horizon - towerH - 12, 20, 12);
      ctx.fillRect(tx + off - 4, horizon - towerH - 21, 8, 9);
    }
    ctx.fillStyle = 'rgba(238,246,252,0.5)';
    for (let r = 0; r < 12; r++) {
      ctx.fillRect(tx - 39, horizon - towerH + 14 + r * 17, 30, 3);
      ctx.fillRect(tx + 9, horizon - towerH + 14 + r * 17, 30, 3);
    }
    // ferris wheel
    ctx.strokeStyle = 'rgba(64,92,120,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w * 0.83, horizon - 62, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.83 - 36, horizon);
    ctx.lineTo(w * 0.83, horizon - 62);
    ctx.lineTo(w * 0.83 + 36, horizon);
    ctx.stroke();
    ctx.fillStyle = 'rgba(248,231,190,0.9)';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(w * 0.83 + Math.cos(a) * 52, horizon - 62 + Math.sin(a) * 52, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // river
    const riverTop = horizon;
    const river = ctx.createLinearGradient(0, riverTop, 0, h);
    river.addColorStop(0, '#d8b58f');
    river.addColorStop(0.22, '#7fa7c4');
    river.addColorStop(1, '#4e7fa3');
    ctx.fillStyle = river;
    ctx.fillRect(0, riverTop, w, h - riverTop);
    // bridge across the river
    ctx.strokeStyle = '#e8d2ac';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 36);
    ctx.quadraticCurveTo(w * 0.3, horizon + 22, w * 0.62, horizon + 44);
    ctx.stroke();
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = 'rgba(240,214,168,0.9)';
      ctx.fillRect(w * 0.06 + i * w * 0.055, horizon + 30, 3, 20);
    }
    // sun reflection + ripples
    for (let i = 0; i < 46; i++) {
      const y = horizon + 12 + (i * 79) % (h - horizon - 18);
      const len = 26 + (i * 53) % 110;
      const x = (i * 137) % w;
      ctx.strokeStyle = `rgba(255,235,205,${0.14 + ((i * 7) % 5) * 0.05})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
    // near-bank treeline
    ctx.fillStyle = '#3f5f55';
    for (let i = 0; i < 30; i++) {
      const x = i * 36 + (i % 3) * 9;
      ctx.beginPath();
      ctx.arc(x, h - 26 + (i % 4) * 4, 24 + (i % 3) * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#33504a';
    ctx.fillRect(0, h - 22, w, 22);
  });
}

function tvTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 288, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16212b');
    g.addColorStop(0.62, '#2a4a5c');
    g.addColorStop(1, '#c97b4a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // sun + river band
    ctx.fillStyle = '#f3c37a';
    ctx.beginPath();
    ctx.arc(w * 0.7, h * 0.52, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#26485e';
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
    ctx.fillStyle = 'rgba(243,195,122,0.55)';
    for (let i = 0; i < 7; i++) ctx.fillRect(w * 0.62 - i * 4, h * 0.7 + i * 10, 68 + i * 10, 4);
    // skyline
    ctx.fillStyle = '#1b2f3d';
    for (let i = 0; i < 12; i++) ctx.fillRect(i * 46 + 8, h * 0.66 - 20 - (i % 4) * 18, 28, 40 + (i % 4) * 18);
    // red seal + title
    ctx.fillStyle = 'rgba(200,64,46,0.92)';
    ctx.fillRect(42, 48, 62, 62);
    ctx.fillStyle = '#fff3df';
    ctx.font = '900 42px "Songti SC", "STSong", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('昌', 73, 80);
    ctx.fillStyle = '#f6ecd9';
    ctx.font = '700 22px "Songti SC", "STSong", serif';
    ctx.textAlign = 'left';
    ctx.fillText('一江两岸 · 夜色洪城', 118, 72);
    ctx.fillStyle = 'rgba(246,236,217,0.72)';
    ctx.font = '500 14px sans-serif';
    ctx.fillText('NANCHANG ONLINE · 城市频道', 119, 98);
  });
}

function scrollArtTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 384, (ctx, w, h) => {
    ctx.fillStyle = '#f1e6d0';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ddd0b6';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 16, w, 16);
    // ink mountains
    ctx.fillStyle = 'rgba(44,62,72,0.78)';
    ctx.beginPath();
    ctx.moveTo(24, h * 0.72);
    ctx.quadraticCurveTo(88, h * 0.42, 140, h * 0.66);
    ctx.quadraticCurveTo(192, h * 0.36, 236, h * 0.7);
    ctx.lineTo(236, h * 0.82);
    ctx.lineTo(24, h * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(64,92,104,0.55)';
    ctx.beginPath();
    ctx.moveTo(20, h * 0.82);
    ctx.quadraticCurveTo(120, h * 0.66, 236, h * 0.84);
    ctx.lineTo(236, h * 0.92);
    ctx.lineTo(20, h * 0.92);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c8402e';
    ctx.fillRect(188, 44, 26, 26);
    ctx.fillStyle = 'rgba(60,54,44,0.8)';
    ctx.font = '700 22px "Songti SC", "STSong", serif';
    ctx.textAlign = 'center';
    ctx.fillText('滕王阁', 116, h * 0.28);
    ctx.font = '500 15px "Songti SC", "STSong", serif';
    ctx.fillText('落霞与孤鹜齐飞', 116, h * 0.35);
    ctx.fillText('秋水共长天一色', 116, h * 0.4);
  });
}

function walnutFloorTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4e3322';
    ctx.fillRect(0, 0, w, h);
    const rows = 8;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * 130;
      for (let x = -shift; x < w; x += 260) {
        const tone = 0.88 + ((r * 11 + x * 5) % 7) * 0.032;
        ctx.fillStyle = `rgb(${Math.round(104 * tone)}, ${Math.round(72 * tone)}, ${Math.round(48 * tone)})`;
        ctx.fillRect(x + 1, r * rh + 1, 258, rh - 2);
        ctx.strokeStyle = 'rgba(28,16,8,0.5)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(x + 0.5, r * rh + 0.5, 259, rh - 1);
      }
      ctx.strokeStyle = 'rgba(22,12,6,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, r * rh);
      ctx.lineTo(w, r * rh);
      ctx.stroke();
    }
    for (let i = 0; i < 34; i++) {
      const x = (i * 173) % w;
      const y = (i * 277) % h;
      ctx.strokeStyle = 'rgba(150,106,68,0.2)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 26, y + 4, x + 58, y + 2);
      ctx.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function suiteRugTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 384, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#22313f');
    g.addColorStop(0.55, '#1a2632');
    g.addColorStop(1, '#141e28');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c7a25a';
    ctx.lineWidth = 12;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = 'rgba(199,162,90,0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(40, 40, w - 80, h - 80);
    // 现代几何菱格
    ctx.strokeStyle = 'rgba(199,162,90,0.35)';
    ctx.lineWidth = 2.5;
    for (let x = 70; x <= w - 70; x += 62) {
      ctx.beginPath();
      ctx.moveTo(x, 58);
      ctx.lineTo(x, h - 58);
      ctx.stroke();
    }
    for (let y = 62; y <= h - 62; y += 62) {
      ctx.beginPath();
      ctx.moveTo(58, y);
      ctx.lineTo(w - 58, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(232,196,120,0.8)';
    ctx.lineWidth = 4;
    for (let x = 70; x <= w - 70; x += 124) {
      for (let y = 62; y <= h - 62; y += 124) {
        ctx.beginPath();
        ctx.moveTo(x, y - 26);
        ctx.lineTo(x + 34, y);
        ctx.lineTo(x, y + 26);
        ctx.lineTo(x - 34, y);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#c8623e';
    for (let x = 132; x <= w - 100; x += 124) {
      for (let y = 124; y <= h - 100; y += 124) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

function nightCityViewTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.66);
    sky.addColorStop(0, '#061327');
    sky.addColorStop(0.5, '#132f4c');
    sky.addColorStop(0.86, '#394668');
    sky.addColorStop(1, '#9a6048');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const horizon = h * 0.62;
    // 星点
    for (let i = 0; i < 70; i++) {
      const sx = (i * 151 + 37) % w;
      const sy = (i * 67 + 19) % Math.round(horizon * 0.72);
      const sr = 1 + (i % 3) * 0.5;
      ctx.fillStyle = `rgba(240,246,255,${0.25 + ((i * 7) % 5) * 0.08})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 月亮
    const mx = w * 0.74;
    const my = h * 0.2;
    const glow = ctx.createRadialGradient(mx, my, 4, mx, my, 140);
    glow.addColorStop(0, 'rgba(255,240,205,0.75)');
    glow.addColorStop(0.3, 'rgba(255,220,160,0.22)');
    glow.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(mx - 150, my - 150, 300, 300);
    ctx.fillStyle = '#fff1cc';
    ctx.beginPath();
    ctx.arc(mx, my, 24, 0, Math.PI * 2);
    ctx.fill();
    // 云
    ctx.fillStyle = 'rgba(190,210,235,0.12)';
    for (let i = 0; i < 6; i++) {
      const cx = (i * 211 + 120) % w;
      const cy = 54 + ((i * 53) % 130);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 78 + (i % 3) * 22, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 远岸楼群
    for (let i = 0; i < 52; i++) {
      const bw = 16 + ((i * 37) % 26);
      const bh = 26 + ((i * 53) % 104);
      const bx = (i * 43 + 11) % w;
      ctx.fillStyle = i % 3 === 0 ? '#0d243b' : '#0a1d31';
      ctx.fillRect(bx, horizon - bh, bw, bh);
      for (let r = 0; r < Math.floor(bh / 11); r++) {
        for (let c = 0; c < 2; c++) {
          if ((i * 5 + r * 7 + c * 3) % 6 < 2) continue;
          ctx.fillStyle = (i + r + c) % 4 === 0 ? 'rgba(255,214,130,0.75)' : 'rgba(210,230,250,0.42)';
          ctx.fillRect(bx + 3 + c * (bw - 10) / 2, horizon - bh + 5 + r * 11, 3, 4);
        }
      }
    }
    // 滕王阁灯火
    const px = w * 0.16;
    const tierC = ['#173c32', '#1b4a3c', '#215746'];
    for (let tier = 0; tier < 3; tier++) {
      const tw = 118 - tier * 26;
      const ty = horizon - 10 - tier * 36;
      ctx.fillStyle = '#122d3f';
      ctx.fillRect(px - tw / 2 + 14, ty, tw - 28, 36);
      ctx.fillStyle = tierC[tier];
      ctx.beginPath();
      ctx.moveTo(px - tw / 2, ty + 2);
      ctx.quadraticCurveTo(px - tw / 2 + 8, ty - 8, px - tw / 2 + 18, ty - 6);
      ctx.lineTo(px + tw / 2 - 18, ty - 6);
      ctx.quadraticCurveTo(px + tw / 2 - 8, ty - 8, px + tw / 2, ty + 2);
      ctx.lineTo(px + tw / 2 - 16, ty + 8);
      ctx.lineTo(px - tw / 2 + 16, ty + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,208,120,0.85)';
      ctx.fillRect(px - tw / 2 + 22, ty - 5, tw - 44, 2);
      for (let k = -1; k <= 1; k++) {
        ctx.fillStyle = 'rgba(255,214,130,0.78)';
        ctx.fillRect(px + k * tw * 0.22 - 3, ty + 10, 7, 13);
      }
    }
    ctx.fillStyle = '#f2c14e';
    ctx.fillRect(px - 2, horizon - 130, 4, 28);
    ctx.beginPath();
    ctx.arc(px, horizon - 132, 4, 0, Math.PI * 2);
    ctx.fill();
    // 绿地双子塔
    const tx = w * 0.55;
    for (const [off, towerH] of [[-25, 152], [25, 140]] as [number, number][]) {
      ctx.fillStyle = '#102a44';
      ctx.fillRect(tx + off - 16, horizon - towerH, 32, towerH);
      ctx.fillRect(tx + off - 10, horizon - towerH - 12, 20, 12);
      ctx.fillStyle = '#16395b';
      ctx.fillRect(tx + off - 6, horizon - towerH - 21, 12, 9);
      ctx.strokeStyle = 'rgba(242,193,78,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx + off, horizon - towerH - 21);
      ctx.lineTo(tx + off, horizon - towerH - 38);
      ctx.stroke();
      ctx.fillStyle = '#e8543e';
      ctx.beginPath();
      ctx.arc(tx + off, horizon - towerH - 39, 2.6, 0, Math.PI * 2);
      ctx.fill();
      for (let r = 0; r < 13; r++) {
        ctx.fillStyle = r % 3 === 0 ? 'rgba(255,214,130,0.8)' : 'rgba(180,225,255,0.45)';
        ctx.fillRect(tx + off - 14, horizon - towerH + 10 + r * 10, 28, 3);
      }
    }
    // 南昌之星摩天轮
    const fx = w * 0.83;
    const fy = horizon - 68;
    ctx.strokeStyle = 'rgba(242,193,78,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fx, fy, 56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(200,222,245,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(fx - 38, horizon);
    ctx.lineTo(fx, fy);
    ctx.lineTo(fx + 38, horizon);
    ctx.stroke();
    const cabinColors = ['#e8543e', '#f2c14e', '#2fb39a', '#4f86e8', '#ff9f68', '#8e7be8'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const cx = fx + Math.cos(a) * 56;
      const cy = fy + Math.sin(a) * 56;
      ctx.strokeStyle = 'rgba(200,222,245,0.35)';
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.fillStyle = cabinColors[i % cabinColors.length];
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath();
    ctx.arc(fx, fy, 4, 0, Math.PI * 2);
    ctx.fill();
    // 江面
    const river = ctx.createLinearGradient(0, horizon, 0, h);
    river.addColorStop(0, '#25455f');
    river.addColorStop(0.5, '#132c46');
    river.addColorStop(1, '#08182c');
    ctx.fillStyle = river;
    ctx.fillRect(0, horizon, w, h - horizon);
    // 月光与灯火倒影
    const reflColors = ['rgba(255,224,150,0.5)', 'rgba(232,84,62,0.42)', 'rgba(120,210,195,0.38)', 'rgba(130,180,255,0.38)'];
    for (let i = 0; i < 72; i++) {
      const y = horizon + 10 + (i * 47) % (h - horizon - 14);
      const len = 18 + (i * 67) % 96;
      const x = (i * 139) % w;
      ctx.strokeStyle = reflColors[i % reflColors.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(242,193,78,0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 34);
    ctx.quadraticCurveTo(w * 0.32, horizon + 20, w * 0.64, horizon + 42);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = 'rgba(255,222,150,0.9)';
      ctx.fillRect(w * 0.05 + i * w * 0.05, horizon + 26, 4, 14);
    }
    // 近岸树影与路灯
    ctx.fillStyle = '#08141f';
    for (let i = 0; i < 32; i++) {
      const x = i * 34 + (i % 3) * 8;
      ctx.beginPath();
      ctx.arc(x, h - 20 + (i % 4) * 3, 22 + (i % 3) * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#060f18';
    ctx.fillRect(0, h - 18, w, 18);
    for (let i = 0; i < 9; i++) {
      const lx = 70 + i * 118;
      const lg = ctx.createRadialGradient(lx, h - 32, 1, lx, h - 32, 22);
      lg.addColorStop(0, 'rgba(255,220,150,0.9)');
      lg.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(lx - 24, h - 56, 48, 48);
    }
  });
}

function riverInkTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 320, (ctx, w, h) => {
    ctx.fillStyle = '#f3ead8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d9ccb2';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
    // 远山
    ctx.fillStyle = 'rgba(70, 96, 108, .32)';
    ctx.beginPath();
    ctx.moveTo(18, h * 0.5);
    ctx.quadraticCurveTo(70, h * 0.3, 118, h * 0.46);
    ctx.quadraticCurveTo(160, h * 0.26, 214, h * 0.48);
    ctx.lineTo(238, h * 0.56);
    ctx.lineTo(18, h * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(58, 84, 98, .42)';
    ctx.beginPath();
    ctx.moveTo(18, h * 0.58);
    ctx.quadraticCurveTo(82, h * 0.42, 142, h * 0.56);
    ctx.quadraticCurveTo(190, h * 0.44, 238, h * 0.58);
    ctx.lineTo(238, h * 0.64);
    ctx.lineTo(18, h * 0.64);
    ctx.closePath();
    ctx.fill();
    // 江面
    const water = ctx.createLinearGradient(0, h * 0.62, 0, h * 0.86);
    water.addColorStop(0, 'rgba(120, 156, 172, .45)');
    water.addColorStop(1, 'rgba(84, 120, 140, .28)');
    ctx.fillStyle = water;
    ctx.fillRect(18, h * 0.62, w - 36, h * 0.24);
    ctx.strokeStyle = 'rgba(245, 250, 252, .45)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(30 + i * 12, h * 0.69 + i * 8);
      ctx.lineTo(120 + i * 16, h * 0.69 + i * 8);
      ctx.stroke();
    }
    // 八一大桥
    ctx.strokeStyle = 'rgba(64, 74, 80, .75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(20, h * 0.62);
    ctx.quadraticCurveTo(w * 0.5, h * 0.54, w - 20, h * 0.63);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = 'rgba(64, 74, 80, .6)';
      ctx.fillRect(44 + i * 40, h * 0.57 + (i % 2) * 5, 3, 18);
    }
    // 小舟
    ctx.fillStyle = '#394850';
    ctx.beginPath();
    ctx.ellipse(158, h * 0.76, 20, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(156, h * 0.71, 2, 12);
    ctx.beginPath();
    ctx.moveTo(158, h * 0.71);
    ctx.lineTo(174, h * 0.76);
    ctx.lineTo(158, h * 0.76);
    ctx.closePath();
    ctx.fill();
    // 题字与朱印
    ctx.fillStyle = 'rgba(48, 44, 38, .86)';
    ctx.font = '700 24px "Songti SC", "STSong", serif';
    ctx.textAlign = 'center';
    const title = '赣江烟雨';
    for (let i = 0; i < title.length; i++) ctx.fillText(title[i], 36, 74 + i * 30);
    ctx.font = '500 15px "Songti SC", "STSong", serif';
    ctx.fillStyle = 'rgba(74, 68, 58, .72)';
    const sub = '一江清水入城来';
    for (let i = 0; i < sub.length; i++) ctx.fillText(sub[i], 68, 78 + i * 19);
    ctx.fillStyle = '#c8402e';
    ctx.fillRect(194, 44, 24, 24);
    ctx.fillStyle = '#fff3df';
    ctx.font = '700 15px "Songti SC", "STSong", serif';
    ctx.fillText('昌', 206, 52);
  });
}

/** Decor item ids that appendDecor knows how to place in both interiors. */
export const SUPPORTED_DECOR_IDS = [
  'decor_gramophone', 'decor_porcelain', 'decor_ink',
  'decor_teaset', 'decor_aquarium', 'decor_clock', 'decor_bonsai',
] as const;

function appendDecor(
  group: THREE.Group,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  textures: THREE.Texture[],
  matFn: (color: number, opts?: THREE.MeshLambertMaterialParameters) => THREE.MeshLambertMaterial,
  owned: string[],
  variant: 'classic' | 'suite',
): void {
  if (!owned.length) return;
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, rz = 0, material?: THREE.Material): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material ?? matFn(color));
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    group.add(mesh);
    return mesh;
  };
  const cyl = (rt: number, rb: number, h: number, color: number, x: number, y: number, z: number, seg = 14, rx = 0, rz = 0, material?: THREE.Material): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material ?? matFn(color));
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    mesh.rotation.z = rz;
    group.add(mesh);
    return mesh;
  };
  const sphere = (r: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh => {
    const geo = new THREE.SphereGeometry(r, 14, 10);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, matFn(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    group.add(mesh);
    return mesh;
  };

  if (owned.includes('decor_gramophone')) {
    const gx = variant === 'classic' ? 3.84 : 3.96;
    const gy = variant === 'classic' ? 0.56 : 0.47;
    const gz = variant === 'classic' ? -0.42 : -0.78;
    const wood = 0x4a2f1e;
    const brass = 0xc7a25a;
    box(0.42, 0.13, 0.34, wood, gx, gy + 0.065, gz);
    cyl(0.13, 0.13, 0.022, 0x1f2226, gx, gy + 0.145, gz, 22);
    cyl(0.045, 0.045, 0.024, 0xc8402e, gx, gy + 0.148, gz, 14);
    box(0.18, 0.018, 0.025, brass, gx + 0.02, gy + 0.19, gz - 0.12, 0.35);
    box(0.04, 0.05, 0.08, brass, gx + 0.22, gy + 0.09, gz);
    cyl(0.035, 0.045, 0.2, brass, gx + 0.04, gy + 0.24, gz, 12, 0, 0.55);
    const hornMat = matFn(brass, { side: THREE.DoubleSide });
    const hornGeo = new THREE.ConeGeometry(0.21, 0.42, 20, 1, true);
    geometries.push(hornGeo);
    const horn = new THREE.Mesh(hornGeo, hornMat);
    horn.position.set(gx - 0.1, gy + 0.36, gz);
    horn.rotation.z = -1.98;
    group.add(horn);
  }

  if (owned.includes('decor_porcelain')) {
    const vx = variant === 'classic' ? 1.72 : -1.78;
    const vy = 0.505;
    const vz = -3.12;
    const white = 0xf5f0e4;
    const blue = 0x2f5fa8;
    cyl(0.07, 0.09, 0.035, blue, vx, vy + 0.018, vz, 18);
    cyl(0.09, 0.115, 0.2, white, vx, vy + 0.135, vz, 20);
    cyl(0.112, 0.118, 0.024, blue, vx, vy + 0.062, vz, 20);
    cyl(0.098, 0.105, 0.028, blue, vx, vy + 0.19, vz, 20);
    sphere(0.095, white, vx, vy + 0.255, vz, 1, 0.72, 1);
    cyl(0.045, 0.068, 0.11, blue, vx, vy + 0.335, vz, 16);
    cyl(0.062, 0.048, 0.03, white, vx, vy + 0.405, vz, 18);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      sphere(0.024, blue, vx + Math.cos(a) * 0.104, vy + 0.14, vz + Math.sin(a) * 0.104);
    }
    cyl(0.012, 0.014, 0.38, 0x6b4c33, vx + 0.02, vy + 0.6, vz + 0.01, 6, 0, 0.22);
    for (const [dx, dy, dz] of [[-0.03, 0.78, 0], [0.07, 0.73, 0.03], [-0.06, 0.69, -0.02]] as [number, number, number][]) {
      sphere(0.045, 0xe8a0a8, vx + dx, vy + dy, vz + dz);
    }
  }

  if (owned.includes('decor_ink')) {
    const inkTex = riverInkTexture();
    textures.push(inkTex);
    const artMat = new THREE.MeshBasicMaterial({ map: inkTex, toneMapped: false });
    materials.push(artMat);
    const az = variant === 'classic' ? -0.9 : 1.1;
    const ax = -4.16;
    box(0.05, 1.08, 0.82, 0x3a2a1d, ax, 1.92, az);
    const artGeo = new THREE.PlaneGeometry(0.72, 0.98);
    geometries.push(artGeo);
    const art = new THREE.Mesh(artGeo, artMat);
    art.rotation.y = Math.PI / 2;
    art.position.set(ax + 0.032, 1.92, az);
    group.add(art);
    box(0.07, 0.06, 0.9, 0xb08a4a, ax + 0.01, 2.48, az);
    box(0.07, 0.06, 0.9, 0xb08a4a, ax + 0.01, 1.36, az);
  }

  if (owned.includes('decor_teaset')) {
    // 青瓷茶具：1802 摆餐桌上，2802 摆云石茶几空位，避开已有的果盘与酒杯。
    const tx = variant === 'classic' ? 2.72 : -1.38;
    const ty = variant === 'classic' ? 0.775 : 0.5;
    const tz = variant === 'classic' ? -2.45 : -0.62;
    const celadon = 0xbfd8c8;
    box(0.42, 0.018, 0.28, 0x5b4a3a, tx, ty + 0.009, tz);
    cyl(0.07, 0.085, 0.11, celadon, tx - 0.06, ty + 0.075, tz, 16);
    sphere(0.05, celadon, tx - 0.06, ty + 0.135, tz, 1, 0.5, 1);
    sphere(0.016, celadon, tx - 0.06, ty + 0.162, tz);
    cyl(0.014, 0.02, 0.09, celadon, tx + 0.02, ty + 0.09, tz, 8, 0, -0.95);
    cyl(0.012, 0.012, 0.09, celadon, tx - 0.14, ty + 0.09, tz, 8, 0, 0.55);
    for (const [dx, dz] of [[0.1, -0.07], [0.13, 0.05], [0.06, 0.08]] as [number, number][]) {
      cyl(0.026, 0.02, 0.05, celadon, tx + dx, ty + 0.03, tz + dz, 12);
    }
  }

  if (owned.includes('decor_aquarium')) {
    // 赣江鱼缸：客厅前右侧角落的木柜鱼缸，两套室内同位置。
    const ax = 2.65;
    const az = 2.55;
    box(0.66, 0.58, 0.42, 0x3d2a1d, ax, 0.29, az);
    box(0.72, 0.04, 0.48, 0x2b1d14, ax, 0.6, az);
    cyl(0.05, 0.05, 0.06, 0xc7a25a, ax - 0.16, 0.7, az + 0.18, 10);
    const glassMat = matFn(0x9fd3e3, { transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    box(0.68, 0.46, 0.44, 0x9fd3e3, ax, 0.86, az, 0, glassMat);
    const waterMat = matFn(0x2f7f96, { transparent: true, opacity: 0.55, depthWrite: false });
    box(0.62, 0.3, 0.38, 0x2f7f96, ax, 0.79, az, 0, waterMat);
    box(0.62, 0.05, 0.38, 0xcdbf9a, ax, 0.665, az);
    box(0.56, 0.03, 0.34, 0xfff0c8, ax, 1.11, az);
    for (const [dx, dz, color] of [[-0.14, 0.05, 0xe6903c], [0.06, -0.07, 0xf2c14e], [0.16, 0.06, 0xe8543e]] as [number, number, number][]) {
      sphere(0.036, color, ax + dx, 0.82, az + dz, 1.4, 0.7, 0.85);
    }
    for (const dx of [-0.22, -0.17, 0.2]) {
      cyl(0.012, 0.018, 0.18, 0x3f8a5c, ax + dx, 0.77, az - 0.05, 6);
    }
  }

  if (owned.includes('decor_clock')) {
    // 洪城座钟：挂在前墙（z = +3.4）上方，两套室内同一位置。
    const cx = 0.55;
    const cy = 2.12;
    const cz = 3.35;
    box(0.46, 0.62, 0.09, 0x4a2f1e, cx, cy, cz);
    box(0.5, 0.06, 0.12, 0x3a2416, cx, cy + 0.34, cz);
    cyl(0.225, 0.225, 0.015, 0xc7a25a, cx, cy + 0.02, cz - 0.045, 24, Math.PI / 2);
    cyl(0.2, 0.2, 0.02, 0xf1e6d0, cx, cy + 0.02, cz - 0.058, 24, Math.PI / 2);
    box(0.02, 0.14, 0.012, 0x2b2620, cx, cy + 0.085, cz - 0.072);
    box(0.11, 0.018, 0.012, 0x2b2620, cx + 0.04, cy + 0.02, cz - 0.072);
    box(0.2, 0.14, 0.02, 0x1f2226, cx, cy - 0.22, cz - 0.055);
    sphere(0.035, 0xc7a25a, cx, cy - 0.22, cz - 0.07, 1, 1, 0.5);
    cyl(0.012, 0.012, 0.16, 0xc7a25a, cx, cy - 0.15, cz - 0.07, 6);
  }

  if (owned.includes('decor_bonsai')) {
    // 香樟盆景：客厅前左侧角落木几上的盆景，两套室内同位置。
    const bx = -3.15;
    const bz = 2.55;
    box(0.42, 0.36, 0.42, 0x5a4030, bx, 0.18, bz);
    box(0.46, 0.04, 0.46, 0x3d2a1d, bx, 0.38, bz);
    cyl(0.2, 0.15, 0.2, 0x8a4f35, bx, 0.5, bz, 16);
    cyl(0.17, 0.17, 0.02, 0x3a2a1d, bx, 0.6, bz, 14);
    cyl(0.035, 0.05, 0.42, 0x5a4130, bx, 0.81, bz, 8, 0, 0.15);
    cyl(0.02, 0.028, 0.28, 0x5a4130, bx - 0.08, 1.02, bz, 6, 0, 0.75);
    cyl(0.018, 0.026, 0.26, 0x5a4130, bx + 0.09, 1.04, bz, 6, 0, -0.65);
    for (const [dx, dy, dz, r, color] of [
      [-0.16, 1.15, 0, 0.18, 0x3f7258],
      [0.16, 1.16, 0.03, 0.17, 0x4f8864],
      [0.0, 1.3, -0.04, 0.2, 0x5a9669],
      [-0.07, 1.22, 0.12, 0.14, 0x467a5c],
      [0.08, 1.24, -0.12, 0.14, 0x4f8864],
    ] as [number, number, number, number, number][]) {
      sphere(r, color, bx + dx, dy, bz + dz, 1.15, 0.82, 1.05);
    }
  }
}

function buildSuiteInterior(floor: number, decor: string[] = []): InteriorModel {
  const group = new THREE.Group();
  group.name = `interior_suite_${floor}f`;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const cache = new Map<number, THREE.MeshLambertMaterial>();
  const mat = (color: number, opts: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial => {
    if (Object.keys(opts).length === 0) {
      let m = cache.get(color);
      if (!m) { m = new THREE.MeshLambertMaterial({ color }); cache.set(color, m); materials.push(m); }
      return m;
    }
    const m = new THREE.MeshLambertMaterial({ color, ...opts });
    materials.push(m);
    return m;
  };
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, material?: THREE.Material): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material ?? mat(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const cyl = (rt: number, rb: number, h: number, color: number, x: number, y: number, z: number, seg = 14, open = false): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat(color, open ? { side: THREE.DoubleSide } : {}));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const sphere = (r: number, color: number, x: number, y: number, z: number, ws = 12, hs = 10): THREE.Mesh => {
    const geo = new THREE.SphereGeometry(r, ws, hs);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const basicMat = (color: number, opacity = 1): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
    materials.push(m);
    return m;
  };
  const glowMats: { m: THREE.MeshBasicMaterial; color: THREE.Color }[] = [];
  const registerGlow = <T extends THREE.MeshBasicMaterial>(m: T): T => { glowMats.push({ m, color: m.color.clone() }); return m; };

  const W = 8.4;
  const D = 6.8;
  const H = 3.08;
  const wallC = 0x263a45;
  const trimC = 0xb38a4b;
  const walnut = 0x4d3222;
  const walnutDark = 0x322016;
  const cream = 0xe8decc;
  const copper = 0xc8623e;
  const brass = 0xc7a25a;

  // 胡桃木地板 + 深色天花
  const floorTex = walnutFloorTexture();
  textures.push(floorTex);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  materials.push(floorMat);
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, D), floorMat);
  geometries.push(floorMesh.geometry);
  floorMesh.position.set(0, -0.04, 0);
  group.add(floorMesh);
  box(W, 0.08, D, 0x1d2831, 0, H + 0.04, 0);

  // 墙体与纸铂踢脚线
  box(0.12, H, D, wallC, -W / 2 - 0.06, H / 2, 0);
  box(0.12, H, D, wallC, W / 2 + 0.06, H / 2, 0);
  box(W, H, 0.12, wallC, 0, H / 2, D / 2 + 0.06);
  const winX0 = -3.0;
  const winX1 = 3.0;
  const sill = 0.45;
  const winTop = 2.68;
  const wallZ = -D / 2 - 0.06;
  box(winX0 + W / 2, H, 0.12, wallC, (winX0 - W / 2) / 2, H / 2, wallZ);
  box(W / 2 - winX1, H, 0.12, wallC, (W / 2 + winX1) / 2, H / 2, wallZ);
  box(winX1 - winX0, sill, 0.12, wallC, 0, sill / 2, wallZ);
  box(winX1 - winX0, H - winTop, 0.12, wallC, 0, (H + winTop) / 2, wallZ);
  box(0.06, 0.12, D, trimC, -W / 2 + 0.03, 0.06, 0);
  box(0.06, 0.12, D, trimC, W / 2 - 0.03, 0.06, 0);
  box(W, 0.12, 0.06, trimC, 0, 0.06, D / 2 - 0.03);
  // 墙顶铂金压条
  box(0.05, 0.05, D, trimC, -W / 2 + 0.03, H - 0.04, 0);
  box(0.05, 0.05, D, trimC, W / 2 - 0.03, H - 0.04, 0);

  // 高层夜景窗与阳台
  const viewTex = nightCityViewTexture();
  textures.push(viewTex);
  const viewMat = new THREE.MeshBasicMaterial({ map: viewTex, toneMapped: false, fog: false });
  materials.push(viewMat);
  const viewGeo = new THREE.PlaneGeometry(9.0, 4.5);
  geometries.push(viewGeo);
  const view = new THREE.Mesh(viewGeo, viewMat);
  view.position.set(0.1, 2.0, -4.9);
  group.add(view);
  box(7.6, 0.14, 1.5, 0x2c3138, 0, 0.35, -4.05);
  box(0.05, 0.9, 0.05, trimC, -3.5, 0.87, -4.72);
  for (let i = 0; i < 17; i++) {
    box(0.03, 0.9, 0.03, trimC, -3.5 + i * 0.4375, 0.84, -4.72);
  }
  box(7.4, 0.06, 0.08, trimC, 0.0, 1.32, -4.72);

  // 落地窗框
  const frame = (w: number, h: number, x: number, y: number): void => {
    box(w, h, 0.16, trimC, x, y, -D / 2 - 0.02);
  };
  frame(winX1 - winX0 + 0.2, 0.14, 0, winTop + 0.02);
  frame(winX1 - winX0 + 0.2, 0.12, 0, sill - 0.02);
  frame(0.14, winTop - sill + 0.16, winX0 - 0.02, (winTop + sill) / 2);
  frame(0.14, winTop - sill + 0.16, winX1 + 0.02, (winTop + sill) / 2);
  frame(0.11, winTop - sill, -0.02, (winTop + sill) / 2);
  box(winX1 - winX0 + 0.5, 0.07, 0.34, 0xd9d0be, 0, sill + 0.02, -D / 2 + 0.16);
  const glassMat = new THREE.MeshBasicMaterial({ color: 0x9fc3dc, transparent: true, opacity: 0.1, depthWrite: false });
  materials.push(glassMat);
  for (const gx of [-1.52, 1.52]) {
    const geo = new THREE.PlaneGeometry(2.96, winTop - sill - 0.06);
    geometries.push(geo);
    const pane = new THREE.Mesh(geo, glassMat);
    pane.position.set(gx, (winTop + sill) / 2, -D / 2 - 0.08);
    group.add(pane);
  }

  // 天花灯槽与餐吊灯
  const coveMat = registerGlow(basicMat(0xffd9a0));
  box(6.0, 0.04, 0.12, 0, 0, H - 0.03, -2.55, coveMat);
  box(0.12, 0.04, 4.8, 0, -3.55, H - 0.03, 0.2, coveMat);
  box(0.12, 0.04, 4.8, 0, 3.55, H - 0.03, 0.2, coveMat);
  cyl(0.012, 0.012, 0.52, 0x201812, -1.05, H - 0.26, -0.8, 6);
  const pendant = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.34, 20, 1, true), mat(trimC, { side: THREE.DoubleSide }));
  geometries.push(pendant.geometry);
  pendant.position.set(-1.05, H - 0.64, -0.8);
  group.add(pendant);
  const suiteBulbMat = registerGlow(basicMat(0xffe4ae));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), suiteBulbMat);
  geometries.push(bulb.geometry);
  bulb.position.set(-1.05, H - 0.74, -0.8);
  group.add(bulb);

  // 地毯
  const rugTex = suiteRugTexture();
  textures.push(rugTex);
  const rugMat = new THREE.MeshLambertMaterial({ map: rugTex });
  materials.push(rugMat);
  const rugGeo = new THREE.PlaneGeometry(3.9, 2.8);
  geometries.push(rugGeo);
  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-1.05, 0.012, -0.8);
  group.add(rug);

  // 米白布艺沙发与铜橘靠垫
  box(1.0, 0.3, 2.5, 0xcfc2aa, -2.72, 0.24, -0.9);
  box(0.22, 0.86, 2.5, cream, -3.22, 0.68, -0.9);
  box(0.88, 0.56, 0.25, cream, -2.72, 0.54, -2.17);
  box(0.88, 0.56, 0.25, cream, -2.72, 0.54, 0.37);
  for (const [i, cz] of [-1.62, -0.9, -0.18].entries()) {
    box(0.78, 0.18, 0.7, i === 1 ? 0xefe6d6 : cream, -2.66, 0.49, cz);
    const back = box(0.2, 0.58, 0.68, i === 1 ? 0xefe6d6 : cream, -3.08, 0.82, cz);
    back.rotation.z = -0.12;
  }
  const pillowCopper = box(0.16, 0.36, 0.36, copper, -2.97, 0.76, -1.72);
  pillowCopper.rotation.z = 0.16;
  const pillowOlive = box(0.15, 0.32, 0.32, 0x7c8a5a, -2.96, 0.74, -0.08);
  pillowOlive.rotation.z = 0.12;
  for (const lx of [-3.1, -2.4]) for (const lz of [-2.0, 0.2]) box(0.07, 0.12, 0.07, walnutDark, lx, 0.06, lz);

  // 云石圆茶几
  cyl(0.62, 0.62, 0.055, 0xf3eee4, -1.05, 0.47, -0.8, 30);
  cyl(0.36, 0.4, 0.04, trimC, -1.05, 0.03, -0.8, 20);
  cyl(0.05, 0.05, 0.42, trimC, -1.05, 0.24, -0.8, 12);
  box(0.5, 0.025, 0.34, 0x343c44, -1.08, 0.51, -1.02);
  cyl(0.075, 0.09, 0.14, 0xefe8da, -1.17, 0.6, -1.04, 12);
  cyl(0.032, 0.032, 0.03, 0xefe8da, -1.17, 0.69, -1.04, 10);
  cyl(0.034, 0.043, 0.065, 0xf4eee0, -1.0, 0.56, -0.94, 10);
  cyl(0.034, 0.043, 0.065, 0xf4eee0, -0.92, 0.56, -1.1, 10);
  box(0.3, 0.05, 0.22, 0x2f5f6a, -0.95, 0.52, -0.38);
  box(0.26, 0.04, 0.2, copper, -0.94, 0.565, -0.38);
  box(0.22, 0.035, 0.18, 0xe7b94f, -0.93, 0.605, -0.36);
  // 花瓶与小枝
  cyl(0.07, 0.09, 0.24, 0x2e3a44, -0.72, 0.62, -1.28, 14);
  for (let i = 0; i < 4; i++) {
    const stem = cyl(0.008, 0.008, 0.44, 0x7d6a45, -0.72 + (i - 1.5) * 0.03, 0.92, -1.28 + (i % 2) * 0.03, 5);
    stem.rotation.z = (i - 1.5) * 0.2;
    sphere(0.045, 0xe8d6b0, -0.72 + (i - 1.5) * 0.1, 1.15 + (i % 2) * 0.05, -1.28, 8, 6);
  }

  // 右侧胡桃木电视景墙
  box(0.08, 2.4, 4.0, walnutDark, 4.14, 1.46, -0.85);
  box(0.03, 2.4, 0.045, brass, 4.09, 1.46, -2.83);
  box(0.03, 2.4, 0.045, brass, 4.09, 1.46, 1.13);
  box(0.03, 0.045, 4.0, brass, 4.09, 2.64, -0.85);
  box(0.03, 0.045, 4.0, brass, 4.09, 0.28, -0.85);
  box(0.42, 0.38, 3.0, walnut, 3.96, 0.27, -0.85);
  for (const lz of [-2.2, 0.5]) {
    box(0.05, 0.16, 0.05, trimC, 3.82, 0.08, lz);
  }
  const tvTex = tvTexture();
  textures.push(tvTex);
  const tvMat = new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false });
  materials.push(tvMat);
  const tvGeo = new THREE.PlaneGeometry(2.15, 1.2);
  geometries.push(tvGeo);
  const screen = new THREE.Mesh(tvGeo, tvMat);
  screen.rotation.y = -Math.PI / 2;
  screen.position.set(4.035, 1.62, -0.85);
  group.add(screen);
  // 电视柜摆件
  cyl(0.1, 0.12, 0.24, 0x2f3a42, 3.9, 0.58, -2.08, 14);
  for (let i = 0; i < 4; i++) {
    const plume = sphere(0.09, 0xd9c39a, 3.9 + (i % 2) * 0.04 - 0.02, 0.88 + (i % 3) * 0.07, -2.08 + (i - 1.5) * 0.05, 8, 6);
    plume.scale.set(0.75, 1.7, 0.75);
  }
  box(0.28, 0.045, 0.2, 0x2f5f6a, 3.88, 0.5, -1.55);
  box(0.24, 0.04, 0.18, 0xe7b94f, 3.88, 0.545, -1.55);
  sphere(0.09, brass, 3.88, 0.55, 0.45, 12, 10);

  // 右墙通顶书柜与暖灯带
  box(0.04, 2.55, 1.88, walnutDark, 4.17, 1.3, 2.08);
  for (const z of [1.16, 3.0]) box(0.4, 2.55, 0.05, walnut, 3.98, 1.3, z);
  const shelfYs = [0.22, 0.74, 1.26, 1.78, 2.3];
  for (const sy of shelfYs) box(0.4, 0.05, 1.88, walnut, 3.98, sy, 2.08);
  const bookColors = [0xe8decc, copper, 0x2f7f74, 0xe7b94f, 0x5c6f8a, 0x8a5a3c, 0x3c444d];
  for (let row = 0; row < 4; row++) {
    const baseY = shelfYs[row] + 0.025;
    for (let k = 0; k < 15; k++) {
      if ((row * 5 + k * 3) % 11 === 0) continue;
      const bh = 0.24 + ((row * 7 + k * 5) % 5) * 0.032;
      const bw = 0.05 + ((row + k * 3) % 3) * 0.018;
      const bz = 1.3 + k * 0.112;
      box(0.24, bh, bw, bookColors[(row * 3 + k) % bookColors.length], 3.95, baseY + bh / 2, bz);
    }
    if (row % 2 === 1) {
      box(0.03, 0.025, 1.68, 0, 3.79, shelfYs[row] + 0.48, 2.08, basicMat(0xffd49a));
    }
  }

  // 窗边观星望远镜
  for (const [rx, rz, ox] of [[0.36, 0, -0.16], [-0.24, 0.32, 0.15], [-0.24, -0.32, 0.15]] as [number, number, number][]) {
    const leg = cyl(0.016, 0.02, 0.98, 0x23282e, -3.32 + ox, 0.47, -2.86 + rz * 0.5, 6);
    leg.rotation.z = rx;
  }
  sphere(0.075, brass, -3.32, 0.98, -2.86, 10, 8);
  const tube = cyl(0.07, 0.055, 1.05, brass, -3.32, 1.28, -2.86, 16);
  tube.rotation.x = -1.22;
  const lens = cyl(0.082, 0.082, 0.1, 0x1a222b, -3.32, 1.57, -3.31, 16);
  lens.rotation.x = -1.22;
  const finder = cyl(0.022, 0.022, 0.38, 0x2b333c, -3.23, 1.36, -2.86, 8);
  finder.rotation.x = -1.22;

  // 窗边石桌与吧凳
  cyl(0.44, 0.44, 0.05, 0xf3eee4, 2.35, 0.79, -2.35, 26);
  cyl(0.045, 0.06, 0.74, trimC, 2.35, 0.4, -2.35, 12);
  cyl(0.26, 0.3, 0.04, trimC, 2.35, 0.03, -2.35, 20);
  cyl(0.052, 0.052, 0.05, 0xefe8da, 2.22, 0.84, -2.28, 12);
  cyl(0.05, 0.05, 0.08, copper, 2.5, 0.855, -2.42, 12);
  for (const [sx, sz] of [[1.8, -2.18], [2.88, -2.52]] as [number, number][]) {
    cyl(0.2, 0.18, 0.075, 0x7a4b33, sx, 0.55, sz, 18);
    cyl(0.03, 0.03, 0.5, trimC, sx, 0.28, sz, 10);
    cyl(0.16, 0.18, 0.03, trimC, sx, 0.02, sz, 18);
  }

  // 右窗角绿植
  cyl(0.24, 0.19, 0.46, 0x303b43, 3.5, 0.23, -2.9, 14);
  cyl(0.05, 0.065, 1.15, 0x5a4130, 3.5, 0.96, -2.9, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const leaf = sphere(0.3, i % 2 ? 0x3f7258 : 0x4f8864, 3.5 + Math.cos(a) * 0.25, 1.58 + (i % 3) * 0.13, -2.9 + Math.sin(a) * 0.25, 8, 6);
    leaf.scale.set(0.45, 1.12, 0.9);
    leaf.rotation.z = Math.cos(a) * 0.5;
    leaf.rotation.x = Math.sin(a) * 0.4;
  }

  // 落地灯
  cyl(0.17, 0.21, 0.05, 0x23282e, -3.32, 0.025, 0.92, 16);
  cyl(0.022, 0.022, 1.5, trimC, -3.32, 0.79, 0.92, 8);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.31, 0.34, 18, 1, true), mat(0xd9c08c, { side: THREE.DoubleSide }));
  geometries.push(shade.geometry);
  shade.position.set(-3.32, 1.65, 0.92);
  group.add(shade);
  const suiteLampMat = registerGlow(basicMat(0xffe0a3));
  const shadeGlow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), suiteLampMat);
  geometries.push(shadeGlow.geometry);
  shadeGlow.position.set(-3.32, 1.53, 0.92);
  group.add(shadeGlow);

  // 左墙铂金圆镜与洗墙暖光
  box(0.05, 1.3, 1.7, brass, -4.11, 1.9, -0.9);
  const mirrorGeo = new THREE.PlaneGeometry(1.54, 1.14);
  geometries.push(mirrorGeo);
  const mirrorMat = new THREE.MeshBasicMaterial({ color: 0x5f7a8a, toneMapped: false });
  materials.push(mirrorMat);
  const mirror = new THREE.Mesh(mirrorGeo, mirrorMat);
  mirror.rotation.y = Math.PI / 2;
  mirror.position.set(-4.08, 1.9, -0.9);
  group.add(mirror);
  box(0.03, 0.03, 1.7, 0, -4.06, 2.6, -0.9, basicMat(0xffd49a));

  appendDecor(group, geometries, materials, textures, mat, decor, 'suite');

  // 灯光：夜景冷光 + 室内暖光
  const hemi = new THREE.HemisphereLight(0xffe7d0, 0x1c2733, 0.85);
  group.add(hemi);
  const moon = new THREE.DirectionalLight(0xb7ccff, 0.9);
  moon.position.set(-2.5, 3.2, -6);
  moon.target.position.set(0.6, 0.9, 0.6);
  group.add(moon, moon.target);
  const warm = new THREE.PointLight(0xffd39a, 16, 9, 2);
  warm.position.set(-1.05, 2.25, -0.8);
  group.add(warm);
  const lampLight = new THREE.PointLight(0xffc985, 8, 5, 2);
  lampLight.position.set(-3.0, 1.55, 0.92);
  group.add(lampLight);
  const shelfLight = new THREE.PointLight(0xffc98a, 5, 4, 2);
  shelfLight.position.set(3.35, 1.9, 2.08);
  group.add(shelfLight);

  const offGlow = new THREE.Color(0x1a1f26);
  const setLights = (mode: InteriorLightMode): void => {
    const lv = interiorLightLevels('suite', mode);
    hemi.intensity = lv.hemi;
    moon.intensity = lv.key;
    warm.intensity = lv.warm;
    lampLight.intensity = lv.lamp;
    shelfLight.intensity = lv.accent;
    for (const g of glowMats) g.m.color.copy(lv.glow ? g.color : offGlow);
  };
  const setTv = (on: boolean): void => { tvMat.color.setHex(on ? 0xffffff : 0x10151a); };

  return {
    group,
    update: () => { /* static suite; arms sway in the component */ },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
    setLights,
    setTv,
  };
}

export type InteriorVariant = 'classic' | 'suite';

export function interiorVariantFor(apartment: { id: string; style?: string }): InteriorVariant {
  return apartment.style === 'suite' || apartment.id === 'apt_2802' ? 'suite' : 'classic';
}

export function buildApartmentInterior(floor = 18, variant: InteriorVariant = 'classic', decor: string[] = []): InteriorModel {
  return variant === 'suite' ? buildSuiteInterior(floor, decor) : buildClassicInterior(floor, decor);
}

function buildClassicInterior(floor: number, decor: string[] = []): InteriorModel {
  const group = new THREE.Group();
  group.name = `interior_${floor}f`;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const cache = new Map<number, THREE.MeshLambertMaterial>();
  const mat = (color: number, opts: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial => {
    if (Object.keys(opts).length === 0) {
      let m = cache.get(color);
      if (!m) { m = new THREE.MeshLambertMaterial({ color }); cache.set(color, m); materials.push(m); }
      return m;
    }
    const m = new THREE.MeshLambertMaterial({ color, ...opts });
    materials.push(m);
    return m;
  };
  const glowMats: { m: THREE.MeshBasicMaterial; color: THREE.Color }[] = [];
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, material?: THREE.MeshLambertMaterial): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material ?? mat(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const cyl = (rt: number, rb: number, h: number, color: number, x: number, y: number, z: number, seg = 12, open = false): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat(color, open ? { side: THREE.DoubleSide } : {}));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  const W = 8.4;
  const D = 6.8;
  const H = 2.95;
  const wallC = 0xefe8da;
  const trimC = 0x5a4030;

  // floor + ceiling
  const floorTex = woodFloorTexture();
  textures.push(floorTex);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  materials.push(floorMat);
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, D), floorMat);
  geometries.push(floorMesh.geometry);
  floorMesh.position.set(0, -0.04, 0);
  group.add(floorMesh);
  box(W, 0.08, D, 0xf7f2e7, 0, H + 0.04, 0);

  // side walls + front wall
  box(0.12, H, D, wallC, -W / 2 - 0.06, H / 2, 0);
  box(0.12, H, D, wallC, W / 2 + 0.06, H / 2, 0);
  box(W, H, 0.12, wallC, 0, H / 2, D / 2 + 0.06);
  // window wall (z = -D/2) with a 6.0 x 2.1 opening
  const winX0 = -3.0;
  const winX1 = 3.0;
  const sill = 0.45;
  const winTop = 2.55;
  const wallZ = -D / 2 - 0.06;
  box(winX0 + W / 2, H, 0.12, wallC, (winX0 - W / 2) / 2, H / 2, wallZ);
  box(W / 2 - winX1, H, 0.12, wallC, (W / 2 + winX1) / 2, H / 2, wallZ);
  box(winX1 - winX0, sill, 0.12, wallC, 0, sill / 2, wallZ);
  box(winX1 - winX0, H - winTop, 0.12, wallC, 0, (H + winTop) / 2, wallZ);
  // baseboards
  box(0.06, 0.1, D, trimC, -W / 2 + 0.03, 0.05, 0);
  box(0.06, 0.1, D, trimC, W / 2 - 0.03, 0.05, 0);
  box(W, 0.1, 0.06, trimC, 0, 0.05, D / 2 - 0.03);

  // outside view, balcony and railing
  const viewTex = cityViewTexture();
  textures.push(viewTex);
  const viewMat = new THREE.MeshBasicMaterial({ map: viewTex, toneMapped: false, fog: false });
  materials.push(viewMat);
  const viewGeo = new THREE.PlaneGeometry(9.0, 4.5);
  geometries.push(viewGeo);
  const view = new THREE.Mesh(viewGeo, viewMat);
  view.position.set(0.1, 2.0, -4.9);
  group.add(view);
  box(7.6, 0.14, 1.5, 0xd7cdba, 0, 0.35, -4.05);
  box(0.06, 0.85, 0.06, 0x3b4148, -3.5, 0.85, -4.72);
  for (let i = 0; i < 17; i++) {
    box(0.035, 0.9, 0.035, 0x4a5159, -3.5 + i * 0.4375, 0.82, -4.72);
  }
  box(7.4, 0.06, 0.08, 0x4a5159, 0.0, 1.3, -4.72);

  // window frame + glass
  const frame = (w: number, h: number, x: number, y: number): void => {
    box(w, h, 0.16, trimC, x, y, -D / 2 - 0.02);
  };
  frame(winX1 - winX0 + 0.2, 0.14, 0, winTop + 0.02);
  frame(winX1 - winX0 + 0.2, 0.12, 0, sill - 0.02);
  frame(0.14, winTop - sill + 0.16, winX0 - 0.02, (winTop + sill) / 2);
  frame(0.14, winTop - sill + 0.16, winX1 + 0.02, (winTop + sill) / 2);
  frame(0.11, winTop - sill, -0.02, (winTop + sill) / 2);
  // window sill board
  box(winX1 - winX0 + 0.5, 0.07, 0.34, 0xe3d5bd, 0, sill + 0.02, -D / 2 + 0.16);
  const glassMat = new THREE.MeshBasicMaterial({ color: 0xcbe7f3, transparent: true, opacity: 0.12, depthWrite: false });
  materials.push(glassMat);
  for (const gx of [-1.52, 1.52]) {
    const geo = new THREE.PlaneGeometry(2.96, winTop - sill - 0.06);
    geometries.push(geo);
    const pane = new THREE.Mesh(geo, glassMat);
    pane.position.set(gx, (winTop + sill) / 2, -D / 2 - 0.08);
    group.add(pane);
  }

  // ceiling cove + pendant lamp above coffee table
  box(2.9, 0.07, 1.2, 0xf1e8d7, -0.9, H - 0.06, -0.9);
  cyl(0.012, 0.012, 0.5, 0x2c2f33, -1.05, H - 0.34, -0.9, 6);
  const pendant = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.34, 18, 1, true), mat(0xe7b94f, { side: THREE.DoubleSide }));
  geometries.push(pendant.geometry);
  pendant.position.set(-1.05, H - 0.68, -0.9);
  group.add(pendant);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4ae, toneMapped: false });
  materials.push(bulbMat);
  glowMats.push({ m: bulbMat, color: bulbMat.color.clone() });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), bulbMat);
  geometries.push(bulb.geometry);
  bulb.position.set(-1.05, H - 0.78, -0.9);
  group.add(bulb);

  // rug
  const rugTex = rugTexture();
  textures.push(rugTex);
  const rugMat = new THREE.MeshLambertMaterial({ map: rugTex });
  materials.push(rugMat);
  const rugGeo = new THREE.PlaneGeometry(3.5, 2.5);
  geometries.push(rugGeo);
  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-1.15, 0.012, -0.9);
  group.add(rug);

  // sofa (left side, facing the TV wall)
  const sofaC = 0x2f7f74;
  const sofaDark = 0x256960;
  box(0.95, 0.32, 2.45, sofaDark, -2.72, 0.2, -0.9);
  box(0.2, 0.82, 2.45, sofaC, -3.22, 0.62, -0.9);
  box(0.86, 0.52, 0.22, sofaC, -2.72, 0.52, -2.16);
  box(0.86, 0.52, 0.22, sofaC, -2.72, 0.52, 0.36);
  for (const [i, cz] of [-1.62, -0.9, -0.18].entries()) {
    box(0.74, 0.17, 0.68, i === 1 ? 0x358a7e : sofaC, -2.66, 0.45, cz);
    const back = box(0.2, 0.56, 0.66, i === 1 ? 0x358a7e : sofaC, -3.08, 0.78, cz);
    back.rotation.z = -0.12;
  }
  // throw pillows
  const pillow1 = box(0.16, 0.34, 0.34, 0xe7b94f, -2.98, 0.72, -1.72);
  pillow1.rotation.z = 0.16;
  const pillow2 = box(0.15, 0.3, 0.3, 0xc8402e, -2.96, 0.7, -0.08);
  pillow2.rotation.z = 0.12;
  for (const lx of [-3.1, -2.4]) for (const lz of [-2.0, 0.2]) box(0.07, 0.12, 0.07, trimC, lx, 0.06, lz);

  // coffee table + tea set
  box(1.0, 0.07, 1.55, 0x8a5d3a, -1.05, 0.42, -0.9);
  box(0.84, 0.04, 1.34, 0x754c2e, -1.05, 0.18, -0.9);
  for (const lx of [-1.44, -0.66]) for (const lz of [-1.57, -0.23]) box(0.06, 0.4, 0.06, 0x5b3b24, lx, 0.2, lz);
  // tray + teapot + cups + books
  box(0.5, 0.025, 0.34, 0x3e454d, -1.05, 0.47, -1.1);
  cyl(0.08, 0.095, 0.15, 0xe9e2d2, -1.15, 0.56, -1.12, 12);
  cyl(0.035, 0.035, 0.03, 0xe9e2d2, -1.15, 0.65, -1.12, 10);
  cyl(0.036, 0.045, 0.07, 0xf4eee0, -0.98, 0.52, -1.02, 10);
  cyl(0.036, 0.045, 0.07, 0xf4eee0, -0.9, 0.52, -1.18, 10);
  box(0.3, 0.05, 0.22, 0x0f7a6a, -1.0, 0.49, -0.5);
  box(0.26, 0.04, 0.2, 0xc8402e, -0.99, 0.535, -0.5);
  box(0.22, 0.035, 0.18, 0xe7b94f, -0.98, 0.575, -0.48);

  // TV wall on the right
  box(0.46, 0.5, 2.3, 0x7a4f30, 3.9, 0.25, -0.7);
  box(0.5, 0.06, 2.36, 0x5e3b22, 3.88, 0.52, -0.7);
  box(0.09, 1.0, 1.78, 0x191c20, 4.1, 1.55, -0.7);
  const tvTex = tvTexture();
  textures.push(tvTex);
  const tvMat = new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false });
  materials.push(tvMat);
  const tvGeo = new THREE.PlaneGeometry(1.66, 0.9);
  geometries.push(tvGeo);
  const screen = new THREE.Mesh(tvGeo, tvMat);
  screen.rotation.y = -Math.PI / 2;
  screen.position.set(4.045, 1.55, -0.7);
  group.add(screen);
  // speaker + plant on console
  box(0.12, 0.16, 0.6, 0x2d3238, 3.84, 0.62, -1.55);
  cyl(0.09, 0.11, 0.18, 0xd9d2c2, 3.86, 0.62, 0.18, 10);
  for (const a of [-0.6, 0, 0.6]) {
    const leaf = box(0.03, 0.34, 0.09, 0x4f865c, 3.86, 0.86, 0.18);
    leaf.rotation.x = a;
  }
  // framed scroll painting further along the right wall
  const artTex = scrollArtTexture();
  textures.push(artTex);
  const artMat = new THREE.MeshBasicMaterial({ map: artTex, toneMapped: false });
  materials.push(artMat);
  box(0.05, 1.18, 0.86, 0x3a2a1d, 4.11, 1.7, 0.95);
  const artGeo = new THREE.PlaneGeometry(0.76, 1.06);
  geometries.push(artGeo);
  const art = new THREE.Mesh(artGeo, artMat);
  art.rotation.y = -Math.PI / 2;
  art.position.set(4.075, 1.7, 0.95);
  group.add(art);

  // dining nook by the window (right side)
  box(1.28, 0.07, 0.78, 0x8a5d3a, 2.35, 0.74, -2.35);
  for (const lx of [1.8, 2.9]) for (const lz of [-2.65, -2.05]) box(0.06, 0.72, 0.06, 0x5b3b24, lx, 0.36, lz);
  // table items
  cyl(0.16, 0.13, 0.09, 0xf2ead8, 2.2, 0.82, -2.32, 14);
  for (const [dx, dz] of [[-0.04, 0.02], [0.06, -0.04], [0.01, 0.08]]) {
    const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mat(0xe6903c));
    geometries.push(fruit.geometry);
    fruit.position.set(2.2 + dx, 0.89, -2.32 + dz);
    group.add(fruit);
  }
  // chairs
  for (const [cx, cz, ry] of [[2.35, -1.78, 0], [2.35, -2.95, Math.PI]] as [number, number, number][]) {
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.46), mat(0x9a6b44));
    geometries.push(seat.geometry);
    seat.position.y = 0.46;
    chair.add(seat);
    for (const lx of [-0.18, 0.18]) for (const lz of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.46, 0.045), mat(trimC));
      geometries.push(leg.geometry);
      leg.position.set(lx, 0.23, lz);
      chair.add(leg);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.055), mat(0x9a6b44));
    geometries.push(back.geometry);
    back.position.set(0, 0.74, -0.2);
    chair.add(back);
    chair.position.set(cx, 0, cz);
    chair.rotation.y = ry;
    group.add(chair);
  }

  // floor lamp by the sofa
  cyl(0.16, 0.2, 0.05, 0x2b2f35, -3.3, 0.025, 0.9, 14);
  cyl(0.022, 0.022, 1.48, 0x2b2f35, -3.3, 0.78, 0.9, 8);
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0xffe0a3, toneMapped: false });
  materials.push(shadeMat);
  glowMats.push({ m: shadeMat, color: shadeMat.color.clone() });
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.34, 16, 1, true), mat(0xf2d9a4, { side: THREE.DoubleSide }));
  geometries.push(shade.geometry);
  shade.position.set(-3.3, 1.62, 0.9);
  group.add(shade);
  const shadeGlow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), shadeMat);
  geometries.push(shadeGlow.geometry);
  shadeGlow.position.set(-3.3, 1.5, 0.9);
  group.add(shadeGlow);

  // corner plant near the window: terracotta pot, soil rim and layered leaf sprays
  cyl(0.24, 0.19, 0.46, 0xb5673f, -3.55, 0.23, -2.75, 14);
  cyl(0.255, 0.245, 0.055, 0xa25a34, -3.55, 0.46, -2.75, 14);
  cyl(0.215, 0.215, 0.03, 0x4b3b2d, -3.55, 0.45, -2.75, 12);
  cyl(0.05, 0.068, 1.05, 0x6b4c33, -3.55, 0.94, -2.75, 8);
  const foliageTones = [0x3d7348, 0x4c8758, 0x5d9d68, 0x6bae72];
  const crownNodes: [number, number, number, number][] = [
    [0, 1.72, 0, 0.36],
    [-0.26, 1.56, 0.12, 0.28],
    [0.24, 1.6, -0.14, 0.28],
    [0.08, 1.52, 0.24, 0.25],
    [-0.14, 1.62, -0.22, 0.26],
    [0.18, 1.84, 0.12, 0.22],
    [-0.16, 1.8, -0.08, 0.23],
  ];
  crownNodes.forEach(([ox, oy, oz, r], i) => {
    const cluster = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(foliageTones[i % foliageTones.length]));
    geometries.push(cluster.geometry);
    cluster.scale.set(1.08, 0.84, 1.04);
    cluster.position.set(-3.55 + ox, oy, -2.75 + oz);
    cluster.rotation.y = i * 1.1;
    group.add(cluster);
  });

  appendDecor(group, geometries, materials, textures, mat, decor, 'classic');

  // lights
  const hemi = new THREE.HemisphereLight(0xfff3e2, 0x7b6a58, 1.2);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd9b0, 2.0);
  sun.position.set(-2.5, 3.2, -6);
  sun.target.position.set(0.5, 0.8, 0.8);
  group.add(sun, sun.target);
  const warm = new THREE.PointLight(0xffd39a, 14, 9, 2);
  warm.position.set(-1.05, 2.25, -0.9);
  group.add(warm);
  const lampLight = new THREE.PointLight(0xffc985, 6, 5, 2);
  lampLight.position.set(-3.0, 1.5, 0.9);
  group.add(lampLight);

  const offGlow = new THREE.Color(0x1a1f26);
  const setLights = (mode: InteriorLightMode): void => {
    const lv = interiorLightLevels('classic', mode);
    hemi.intensity = lv.hemi;
    sun.intensity = lv.key;
    warm.intensity = lv.warm;
    lampLight.intensity = lv.lamp;
    for (const g of glowMats) g.m.color.copy(lv.glow ? g.color : offGlow);
  };
  const setTv = (on: boolean): void => { tvMat.color.setHex(on ? 0xffffff : 0x10151a); };

  return {
    group,
    update: () => { /* static room; arms sway in the component */ },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
    setLights,
    setTv,
  };
}
