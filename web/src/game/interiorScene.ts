import * as THREE from 'three';

export interface InteriorModel {
  group: THREE.Group;
  update(t: number): void;
  dispose(): void;
}

/** First-person sleeves and hands parented to the camera. */
export function buildFirstPersonArms(cam: THREE.PerspectiveCamera): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const sleeveMat = new THREE.MeshLambertMaterial({ color: 0x263445 });
  const skinMat = new THREE.MeshLambertMaterial({ color: 0xd39b72 });
  const mats = [sleeveMat, skinMat];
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
    const sleeve = add(arm, new THREE.CapsuleGeometry(0.098, 0.56, 5, 12), sleeveMat, side * 0.03, 0.02, -0.27);
    sleeve.rotation.x = -(Math.PI / 2 - 0.42);
    const hand = add(arm, new THREE.SphereGeometry(0.078, 14, 12), skinMat, side * 0.03, 0.175, -0.63);
    hand.scale.set(0.92, 0.66, 1.1);
    const thumb = add(arm, new THREE.CapsuleGeometry(0.024, 0.05, 3, 8), skinMat, side * -0.045, 0.175, -0.64);
    thumb.rotation.z = side * 0.7;
    arm.position.set(side * 0.37, -0.37, -0.16);
    arm.rotation.z = side * 0.24;
    arm.rotation.y = side * -0.14;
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

export function buildApartmentInterior(floor = 18): InteriorModel {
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
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.34, 16, 1, true), mat(0xf2d9a4, { side: THREE.DoubleSide }));
  geometries.push(shade.geometry);
  shade.position.set(-3.3, 1.62, 0.9);
  group.add(shade);
  const shadeGlow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), shadeMat);
  geometries.push(shadeGlow.geometry);
  shadeGlow.position.set(-3.3, 1.5, 0.9);
  group.add(shadeGlow);

  // corner plant near the window
  cyl(0.24, 0.19, 0.46, 0xb5673f, -3.55, 0.23, -2.75, 12);
  cyl(0.055, 0.07, 1.05, 0x6b4c33, -3.55, 0.92, -2.75, 8);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), mat(i % 2 ? 0x4f865c : 0x5f9a6c));
    geometries.push(leaf.geometry);
    leaf.scale.set(0.45, 1.1, 0.9);
    leaf.position.set(-3.55 + Math.cos(a) * 0.26, 1.52 + (i % 3) * 0.12, -2.75 + Math.sin(a) * 0.26);
    leaf.rotation.z = Math.cos(a) * 0.5;
    leaf.rotation.x = Math.sin(a) * 0.4;
    group.add(leaf);
  }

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

  return {
    group,
    update: () => { /* static room; arms sway in the component */ },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
