import * as THREE from 'three';
import { spawnSiteProps, type SiteProp } from './apartmentSite';
import { createLampGlowTexture } from './streetscape';

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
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

/** Four window bays across one floor; tiles seamlessly with UV repeats. */
function towerTileTexture(wall: string, trim: string): THREE.CanvasTexture {
  const tex = canvasTex(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    // subtle wall panels
    for (let i = 0; i < 4; i++) {
      const x0 = i * 256;
      ctx.fillStyle = 'rgba(255,250,240,0.16)';
      ctx.fillRect(x0 + 4, 0, 10, h);
      ctx.fillStyle = 'rgba(90,76,56,0.10)';
      ctx.fillRect(x0 + 248, 0, 8, h);
    }
    // floor slab shadow and highlight
    ctx.fillStyle = 'rgba(84,70,52,0.22)';
    ctx.fillRect(0, h - 16, w, 16);
    ctx.fillStyle = 'rgba(255,252,244,0.55)';
    ctx.fillRect(0, 0, w, 6);
    const lit = [false, true, false, false];
    const curtain = [true, false, true, false];
    for (let i = 0; i < 4; i++) {
      const x0 = i * 256;
      const fx = x0 + 42;
      const fy = 38;
      const fw = 172;
      const fh = 172;
      // outer frame
      ctx.fillStyle = trim;
      ctx.fillRect(fx - 8, fy - 8, fw + 16, fh + 16);
      ctx.fillStyle = 'rgba(50,42,34,0.28)';
      ctx.fillRect(fx - 8, fy + fh + 4, fw + 16, 6);
      // glass
      const g = ctx.createLinearGradient(0, fy, 0, fy + fh);
      if (lit[i]) {
        g.addColorStop(0, '#f5d79b');
        g.addColorStop(1, '#dfae62');
      } else {
        g.addColorStop(0, '#6f93ad');
        g.addColorStop(0.55, '#4f728c');
        g.addColorStop(1, '#3d5c74');
      }
      ctx.fillStyle = g;
      ctx.fillRect(fx, fy, fw, fh);
      // sky reflection
      ctx.fillStyle = 'rgba(235,246,255,0.20)';
      ctx.beginPath();
      ctx.moveTo(fx + 8, fy + 8);
      ctx.lineTo(fx + fw * 0.55, fy + 8);
      ctx.lineTo(fx + fw * 0.22, fy + fh - 8);
      ctx.lineTo(fx + 8, fy + fh - 8);
      ctx.closePath();
      ctx.fill();
      // mullions
      ctx.fillStyle = trim;
      ctx.fillRect(fx + fw / 2 - 3, fy, 6, fh);
      ctx.fillRect(fx, fy + fh * 0.44 - 2, fw, 5);
      if (curtain[i]) {
        ctx.fillStyle = 'rgba(244,236,220,0.82)';
        ctx.fillRect(fx + 4, fy + 4, 34, fh - 8);
        ctx.fillRect(fx + fw - 38, fy + 4, 34, fh - 8);
        ctx.fillStyle = 'rgba(180,166,146,0.35)';
        for (let k = 0; k < 4; k++) ctx.fillRect(fx + 10 + k * 8, fy + 6, 2, fh - 12);
      }
      // AC unit under every other window
      if (i % 2 === 1) {
        ctx.fillStyle = '#e9e2d4';
        ctx.fillRect(x0 + 170, 214, 46, 22);
        ctx.strokeStyle = 'rgba(60,54,46,0.4)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 170, 214, 46, 22);
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function pavingTexture(): THREE.CanvasTexture {
  const tex = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#cbc2b0';
    ctx.fillRect(0, 0, w, h);
    const n = 4;
    const s = w / n;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const tone = 0.92 + (((r * 7 + c * 5) % 5) * 0.025);
        ctx.fillStyle = `rgb(${Math.round(203 * tone)}, ${Math.round(194 * tone)}, ${Math.round(176 * tone)})`;
        ctx.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);
        ctx.fillStyle = 'rgba(255,251,240,0.18)';
        ctx.fillRect(c * s + 4, r * s + 4, s - 8, 4);
      }
    }
    ctx.strokeStyle = 'rgba(104,94,78,0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
    }
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,250,240,0.18)' : 'rgba(120,108,90,0.12)';
      ctx.fillRect((i * 137) % w, (i * 211) % h, 2, 2);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function boardTexture(text: string, sub: string, bg: string, fg: string): THREE.CanvasTexture {
  return canvasTex(512, 192, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(242,193,78,0.85)';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 78px "Songti SC", "STSong", "Noto Serif SC", serif';
    ctx.fillText(text, w / 2, h * 0.44);
    ctx.font = '600 22px "Songti SC", "STSong", serif';
    ctx.fillStyle = 'rgba(255,241,209,0.78)';
    ctx.fillText(sub, w / 2, h * 0.8);
  });
}

function tiledBox(w: number, h: number, d: number, tileW: number, tileH: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face === 2 || face === 3) continue;
    const faceW = face < 2 ? d : w;
    uv.setXY(i, uv.getX(i) * (faceW / tileW), uv.getY(i) * (h / tileH));
  }
  uv.needsUpdate = true;
  return geo;
}

function instancedBoxes(
  items: { pos: [number, number, number]; size: [number, number, number] }[],
  material: THREE.Material,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  items.forEach((it, i) => {
    p.set(...it.pos);
    s.set(...it.size);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function buildTower(): { group: THREE.Group; textures: THREE.Texture[]; materials: THREE.Material[] } {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };
  const towerTex = towerTileTexture('#e7dac2', '#f2ead9');
  const podiumTex = towerTileTexture('#dccfb8', '#e8dfcd');
  textures.push(towerTex, podiumTex);
  const towerMat = track(new THREE.MeshLambertMaterial({ map: towerTex }));
  const podiumMat = track(new THREE.MeshLambertMaterial({ map: podiumTex }));
  const concrete = track(new THREE.MeshLambertMaterial({ color: 0xd7ccb8 }));
  const darkStone = track(new THREE.MeshLambertMaterial({ color: 0x6b5a48 }));
  const roofMat = track(new THREE.MeshLambertMaterial({ color: 0xb4a892 }));
  const glassMat = track(new THREE.MeshLambertMaterial({ color: 0xa7cbdc, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
  const doorMat = track(new THREE.MeshLambertMaterial({ color: 0x24384a }));
  const gold = track(new THREE.MeshLambertMaterial({ color: 0xe7b94f }));
  const warm = track(new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }));

  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  // footprint 22 x 16, height 42 m + subtle perimeter stone apron so the tower never floats raw in grass
  add(new THREE.BoxGeometry(25.6, 0.14, 19.6), roofMat, 0, 0.07, 0);
  add(new THREE.BoxGeometry(22.5, 0.7, 16.5), concrete, 0, 0.35, 0);
  add(tiledBox(22, 6, 16, 12.8, 3), podiumMat, 0, 3, 0);
  add(tiledBox(19.2, 33, 12.8, 12.8, 3), towerMat, 0, 22.5, 0);
  // corner piers / roof crown
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      add(new THREE.BoxGeometry(0.7, 33.2, 0.7), concrete, sx * 9.4, 22.5, sz * 6.2);
    }
  }
  add(new THREE.BoxGeometry(20.2, 0.55, 13.8), roofMat, 0, 39.3, 0);
  add(new THREE.BoxGeometry(18.4, 0.7, 12.0), concrete, 0, 39.9, 0);
  add(new THREE.BoxGeometry(4.8, 2.4, 3.2), concrete, -3.6, 41.2, -1.6);
  add(new THREE.CylinderGeometry(1.4, 1.4, 2.2, 12), concrete, 3.8, 41.1, 1.8);
  add(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6), roofMat, -3.6, 44.1, -1.6);
  const beacon = add(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe8543e, toneMapped: false }), -3.6, 45.9, -1.6);
  beacon.renderOrder = 2;

  // balconies: two bays on the river-facing east wall and two on the north wall
  const slabItems: { pos: [number, number, number]; size: [number, number, number] }[] = [];
  const railItems: { pos: [number, number, number]; size: [number, number, number] }[] = [];
  for (let f = 0; f < 11; f++) {
    const y = 6 + f * 3 + 0.2;
    for (const zc of [-3.6, 3.6]) {
      slabItems.push({ pos: [10.28, y, zc], size: [1.36, 0.16, 3.0] });
      railItems.push({ pos: [10.93, y + 0.64, zc], size: [0.07, 1.06, 2.96] });
      for (const sz of [-1, 1]) railItems.push({ pos: [10.28, y + 0.64, zc + sz * 1.46], size: [1.3, 1.06, 0.07] });
    }
    for (const xc of [-4.8, 4.8]) {
      slabItems.push({ pos: [xc, y, -7.08], size: [3.0, 0.16, 1.36] });
      railItems.push({ pos: [xc, y + 0.64, -7.73], size: [2.96, 1.06, 0.07] });
      for (const sx of [-1, 1]) railItems.push({ pos: [xc + sx * 1.46, y + 0.64, -7.08], size: [0.07, 1.06, 1.3] });
    }
  }
  group.add(instancedBoxes(slabItems, concrete));
  group.add(instancedBoxes(railItems, glassMat));

  // north entrance at local x = 4, facing the spawn point (glazed double doors + warm lobby glow)
  add(new THREE.BoxGeometry(4.8, 3.3, 0.35), darkStone, 4, 1.65, -8.02);
  add(new THREE.BoxGeometry(4.1, 2.72, 0.06), warm, 4, 1.46, -8.17);
  add(new THREE.BoxGeometry(4.1, 2.72, 0.06), glassMat, 4, 1.46, -8.22);
  add(new THREE.BoxGeometry(4.24, 0.12, 0.16), darkStone, 4, 2.82, -8.23);
  add(new THREE.BoxGeometry(4.24, 0.10, 0.14), darkStone, 4, 2.18, -8.23);
  for (const mx of [-2.05, -1.02, 0, 1.02, 2.05]) add(new THREE.BoxGeometry(0.10, 2.76, 0.14), darkStone, 4 + mx, 1.46, -8.23);
  for (const dx of [-0.28, 0.28]) add(new THREE.BoxGeometry(0.06, 0.78, 0.08), gold, 4 + dx, 1.38, -8.30);
  add(new THREE.BoxGeometry(6.6, 0.32, 3.2), concrete, 4, 3.55, -9.5);
  add(new THREE.BoxGeometry(5.4, 0.05, 2.2), warm, 4, 3.36, -9.5);
  add(new THREE.BoxGeometry(7.2, 0.22, 1.9), concrete, 4, 0.11, -8.95);
  add(new THREE.BoxGeometry(6.8, 0.44, 0.5), darkStone, 4, 0.22, -9.2);

  const signTex = boardTexture('江景公寓', 'NANCHANG RIVERSIDE · 1802', '#1f2a36', '#f2c14e');
  textures.push(signTex);
  const signMat = track(new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
  const sign = add(new THREE.PlaneGeometry(4.4, 1.35), signMat, 4, 4.55, -8.14);
  sign.rotation.y = Math.PI;

  // keep doorMat tracked cleanly so dispose() stays balanced
  void doorMat;
  // warm lobby spill under the canopy
  const lobbyLight = new THREE.PointLight(0xffc985, 9, 15, 2);
  lobbyLight.position.set(4, 2.7, -9.4);
  group.add(lobbyLight);

  return { group, textures, materials };
}

function buildPlanter(p: SiteProp, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.y = ry;
    g.add(mesh);
  };
  // stone trough with cap stones and a recessed soil bed
  add(new THREE.BoxGeometry(p.w, 0.46, p.d), mats.stone, 0, 0.23, 0);
  add(new THREE.BoxGeometry(p.w + 0.1, 0.1, p.d + 0.1), mats.stone, 0, 0.5, 0);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.16, 0.62, 0.16), mats.stone, sx * (p.w / 2 - 0.02), 0.31, p.d / 2 - 0.02);
  add(new THREE.BoxGeometry(p.w - 0.28, 0.08, p.d - 0.28), mats.soil, 0, 0.56, 0);
  const n = Math.max(4, Math.floor(p.w / 0.62));
  const leafTones = [mats.leaf, new THREE.MeshLambertMaterial({ color: 0x5f9966 }), new THREE.MeshLambertMaterial({ color: 0x43744f })];
  for (let i = 0; i < n; i++) {
    const fx = -p.w / 2 + 0.42 + (i * (p.w - 0.84)) / Math.max(1, n - 1);
    const scale = 0.86 + (i % 3) * 0.14;
    // clustered low bushes
    add(new THREE.IcosahedronGeometry(0.42, 1), leafTones[i % leafTones.length], fx, 0.78 + (i % 2) * 0.05, (i % 2 ? 0.1 : -0.06), 1.08 * scale, 0.82 * scale, 1.0 * scale, i * 0.7);
    add(new THREE.IcosahedronGeometry(0.24, 1), leafTones[(i + 1) % leafTones.length], fx + 0.2, 0.94 + (i % 2) * 0.05, -0.12, 1.1, 0.78, 1.0, i);
    // perennial blooms rising above the foliage
    const bloom = i % 3 === 0 ? mats.flowerRed : mats.flowerGold;
    for (let b = 0; b < 3; b++) {
      const bx = fx + (b - 1) * 0.17 + ((i % 2) ? 0.06 : -0.04);
      const by = 1.12 + ((b + i) % 2) * 0.12;
      const bz = 0.16 + (b - 1) * 0.16;
      add(new THREE.ConeGeometry(0.045, 0.30, 5), mats.leaf, bx, by - 0.12, bz);
      add(new THREE.IcosahedronGeometry(0.09, 1), b % 2 ? bloom : mats.flowerGold, bx, by + 0.03, bz, 1.15, 0.78, 1.15);
    }
    // small grass tufts along the front edge
    add(new THREE.ConeGeometry(0.08, 0.36, 4), leafTones[(i + 2) % leafTones.length], fx + 0.08, 0.72, p.d / 2 - 0.32, 1, 1, 1, i);
  }
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  return g;
}

function buildBench(p: SiteProp, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const add = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    g.add(mesh);
  };
  // five seat slats
  for (let i = 0; i < 5; i++) add(p.w - 0.06, 0.055, 0.105, mats.wood, 0, 0.47, -0.26 + i * 0.125);
  // four reclined backrest slats
  for (let i = 0; i < 4; i++) add(p.w - 0.06, 0.11, 0.045, mats.wood, 0, 0.62 + i * 0.14, -0.34 - i * 0.035, -0.12);
  for (const dx of [-p.w / 2 + 0.22, 0, p.w / 2 - 0.22]) {
    add(0.075, 0.45, 0.075, mats.metal, dx, 0.225, 0.24);
    add(0.075, 0.82, 0.075, mats.metal, dx, 0.41, -0.32);
    add(0.075, 0.07, 0.64, mats.metal, dx, 0.42, -0.04);
    add(0.075, 0.06, 0.58, mats.metal, dx, 0.03, -0.03);
    add(0.15, 0.045, 0.12, mats.metal, dx, 0.025, 0.25);
  }
  for (const dx of [-p.w / 2 + 0.22, p.w / 2 - 0.22]) {
    add(0.085, 0.06, 0.66, mats.metal, dx, 0.72, -0.05);
    add(0.07, 0.25, 0.07, mats.metal, dx, 0.595, 0.24);
    add(0.085, 0.08, 0.45, mats.metal, dx, 0.52, -0.1);
  }
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  return g;
}

function buildRack(p: SiteProp, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const add = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  add(p.w, 0.08, p.d, mats.stone, 0, 0.04, 0);
  for (const x of [-p.w / 2 + 0.35, 0, p.w / 2 - 0.35]) {
    add(0.07, 0.86, 0.07, mats.rack, x, 0.48, -0.3);
    add(0.07, 0.86, 0.07, mats.rack, x, 0.48, 0.3);
    add(0.07, 0.07, 0.67, mats.rack, x, 0.91, 0);
  }
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  return g;
}

function buildSiteLamp(p: SiteProp, mats: Record<string, THREE.Material>, glowMat: THREE.SpriteMaterial): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  add(new THREE.CylinderGeometry(0.2, 0.28, 0.34, 8), mats.rack, 0, 0.17, 0);
  add(new THREE.CylinderGeometry(0.065, 0.095, 4.1, 8), mats.rack, 0, 2.3, 0);
  add(new THREE.BoxGeometry(1.4, 0.08, 0.08), mats.rack, 0, 4.38, 0);
  for (const sx of [-0.55, 0.55]) {
    add(new THREE.CylinderGeometry(0.18, 0.18, 0.36, 8), mats.lantern, sx, 3.98, 0);
    add(new THREE.BoxGeometry(0.26, 0.06, 0.26), mats.gold, sx, 4.2, 0);
    const spr = new THREE.Sprite(glowMat);
    spr.position.set(sx, 3.98, 0);
    spr.scale.set(1.5, 1.5, 1);
    g.add(spr);
  }
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  return g;
}

function buildSiteSign(p: SiteProp, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  for (const sx of [-0.7, 0.7]) add(new THREE.BoxGeometry(0.1, 1.9, 0.1), mats.rack, sx, 0.95, 0);
  add(new THREE.BoxGeometry(1.9, 0.95, 0.14), mats.rack, 0, 1.85, 0);
  add(new THREE.PlaneGeometry(1.76, 0.82), mats.signBoard, 0, 1.85, 0.075);
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  return g;
}

/** Detailed riverside apartment tower, paved forecourt and street furniture around spawn. */
export function buildApartmentSite(spawn: { x: number; z: number; yaw: number }): THREE.Group {
  const site = new THREE.Group();
  site.name = 'apartment_site';
  const tower = buildTower();
  tower.group.position.set(spawn.x - 6, 0, spawn.z + 14);
  site.add(tower.group);

  // paved forecourt between the tower and the street, framed with stone kerbs
  const paveTex = pavingTexture();
  paveTex.anisotropy = 8;
  paveTex.repeat.set(38 / 6, 30 / 6);
  const paveMat = new THREE.MeshLambertMaterial({ map: paveTex });
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(38, 30), paveMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(spawn.x - 2, 0.012, spawn.z - 7);
  plaza.receiveShadow = true;
  site.add(plaza);
  const kerbMat = new THREE.MeshLambertMaterial({ color: 0xbcb29e });
  const addKerb = (w: number, d: number, x: number, z: number): void => {
    const k = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, d), kerbMat);
    k.position.set(x, 0.025, z);
    k.receiveShadow = true;
    k.castShadow = true;
    site.add(k);
  };
  addKerb(38.84, 0.42, spawn.x - 2, spawn.z - 22.21);
  addKerb(0.42, 30.0, spawn.x - 21.21, spawn.z - 7);
  addKerb(0.42, 30.0, spawn.x + 17.21, spawn.z - 7);

  const mats: Record<string, THREE.Material> = {
    stone: new THREE.MeshLambertMaterial({ color: 0xc9bea9 }),
    soil: new THREE.MeshLambertMaterial({ color: 0x5d4a3a }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x4f865c }),
    flowerRed: new THREE.MeshLambertMaterial({ color: 0xd84a38 }),
    flowerGold: new THREE.MeshLambertMaterial({ color: 0xf0c358 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x9a6b44 }),
    metal: new THREE.MeshLambertMaterial({ color: 0x3a4048 }),
    rack: new THREE.MeshLambertMaterial({ color: 0x2f353d }),
    gold: new THREE.MeshLambertMaterial({ color: 0xe7b94f }),
    lantern: new THREE.MeshBasicMaterial({ color: 0xffd792, toneMapped: false }),
    signBoard: new THREE.MeshBasicMaterial({ map: boardTexture('江景公寓', 'RIVERSIDE RESIDENCE', '#8c1f14', '#ffe4a8'), toneMapped: false }),
  };
  const glowTex = createLampGlowTexture();
  const glowMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xffd58a, transparent: true, opacity: 0.62,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });

  for (const p of spawnSiteProps(spawn)) {
    if (p.kind === 'planter') site.add(buildPlanter(p, mats));
    else if (p.kind === 'bench') site.add(buildBench(p, mats));
    else if (p.kind === 'rack') site.add(buildRack(p, mats));
    else if (p.kind === 'lamp') site.add(buildSiteLamp(p, mats, glowMat));
    else site.add(buildSiteSign(p, mats));
  }
  return site;
}
