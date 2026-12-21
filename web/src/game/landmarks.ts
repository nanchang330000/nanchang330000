import * as THREE from 'three';

type Mat = THREE.MeshLambertMaterial;

function mat(color: number | string, opts: Record<string, unknown> = {}): Mat {
  return new THREE.MeshLambertMaterial({ color, ...opts });
}

function box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function cyl(rt: number, rb: number, h: number, seg: number, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function roof(radius: number, h: number, m: Mat, y: number, rotY = Math.PI / 4): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(radius, h, 4), m);
  mesh.position.y = y + h / 2;
  mesh.rotation.y = rotY;
  return mesh;
}

const INK = 0x2b2f36;
const RED = 0xc8402e;
const GOLD = 0xf2c14e;
const JADE = 0x0f7a6a;
const STONE = 0xcfc7b5;
const GLASS = 0x2f62c9;
const ROOF_DARK = 0x3a3f45;

function tengwangge(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(64, 4, 44, mat(STONE), 0, 0, 0));
  g.add(box(54, 2, 36, mat(0xe4dccb), 0, 4, 0));
  const tiers = [
    { w: 40, d: 24, h: 12, y: 6 },
    { w: 32, d: 19, h: 11, y: 21 },
    { w: 24, d: 14, h: 11, y: 35 },
  ];
  for (const t of tiers) {
    g.add(box(t.w, t.h, t.d, mat(RED), 0, t.y, 0));
    const r1 = roof(Math.max(t.w, t.d) * 0.72, 5, mat(JADE), t.y + t.h, Math.PI / 4);
    g.add(r1);
    // gold ridge caps
    g.add(box(t.w * 0.5, 0.7, t.d * 0.5, mat(GOLD), 0, t.y + t.h + 4.4, 0));
  }
  g.add(roof(13, 9, mat(JADE), 46, Math.PI / 4));
  g.add(cyl(0.4, 0.6, 6, 8, mat(GOLD), 0, 55, 0));
  // red columns along the front
  for (let i = -2; i <= 2; i++) g.add(cyl(0.5, 0.5, 12, 8, mat(0x8c1f14), i * 8, 6, 12.4));
  return g;
}

function qiushuiSquare(): THREE.Group {
  const g = new THREE.Group();
  g.add(cyl(56, 58, 0.6, 32, mat(0xe6dfd0), 0, 0, 0));
  g.add(cyl(26, 28, 0.8, 32, mat(0xb9c7d6), 0, 0.3, 0));
  const jets = new THREE.Group();
  jets.name = 'fountainJets';
  const jetMat = mat(0xdff3ff, { transparent: true, opacity: 0.85 });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 6 + (i % 3) * 5;
    const h = 6 + (i % 4) * 4;
    const j = cyl(0.25, 0.4, h, 6, jetMat, Math.cos(a) * r, 1, Math.sin(a) * r);
    jets.add(j);
  }
  const main = cyl(0.9, 1.6, 34, 8, jetMat, 0, 1, 0);
  main.name = 'mainJet';
  jets.add(main);
  jets.visible = false;
  g.add(jets);
  g.userData.fountainJets = jets;
  return g;
}

function bayiSquare(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(230, 0.4, 190, mat(0xdad2c1), 0, 0, 0));
  g.add(box(18, 6, 18, mat(0x9d9382), 0, 0.4, 0));
  g.add(box(8, 34, 8, mat(0xe9e1d0), 0, 6.4, 0));
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(3.2, 0), mat(RED, { emissive: 0x5a140c }));
  star.position.set(0, 44, 0);
  g.add(star);
  // flagpoles at the north edge of the square
  for (let i = -2; i <= 2; i++) {
    g.add(cyl(0.15, 0.2, 14, 6, mat(0xbfc6cc), i * 10, 0.4, -86));
    const flag = box(4, 2.6, 0.1, mat(RED), i * 10 + 2.1, 11.4, -86);
    g.add(flag);
  }
  return g;
}

function bayiMemorial(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(70, 0.3, 46, mat(0xd8d0be), 0, 0, 0));
  g.add(box(58, 14, 30, mat(0xbdb5a3), 0, 0.3, 0));
  g.add(box(60, 2, 32, mat(0x5a5e63), 0, 14.3, 0));
  for (let i = -2; i <= 2; i++) g.add(cyl(0.9, 0.9, 10, 8, mat(0xe7e1d2), i * 10, 0.3, 15.4));
  const plaque = box(22, 4, 0.4, mat(RED), 0, 10, 15.8);
  g.add(plaque);
  return g;
}

function ncStar(): THREE.Group {
  const g = new THREE.Group();
  g.add(cyl(14, 16, 1, 16, mat(STONE), 0, 0, 0));
  g.add(box(8, 22, 6, mat(0x9aa3ad), 0, 1, 0));
  const wheel = new THREE.Group();
  wheel.name = 'ferrisWheel';
  wheel.position.set(0, 46, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(34, 1.1, 8, 40), mat(0xe8eef7));
  wheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 4, 12), mat(RED));
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 68, 4), mat(0xd6dde8));
    spoke.position.set(0, 0, 0);
    spoke.rotation.z = a;
    wheel.add(spoke);
    const cabin = box(4.2, 4.2, 4.2, mat(i % 2 === 0 ? RED : GOLD), Math.cos(a) * 34, Math.sin(a) * 34 - 2, 0);
    wheel.add(cabin);
  }
  g.add(wheel);
  g.userData.wheel = wheel;
  return g;
}

function wanshougong(): THREE.Group {
  const g = new THREE.Group();
  for (let i = -1; i <= 1; i++) g.add(box(2.2, 12, 2.2, mat(RED), i * 12, 0, 0));
  g.add(box(30, 1.6, 3.2, mat(ROOF_DARK), 0, 12, 0));
  g.add(box(34, 1.2, 5, mat(ROOF_DARK), 0, 15, 0));
  g.add(box(12, 1.8, 0.4, mat(GOLD), 0, 13.2, 2));
  g.add(box(26, 4, 12, mat(0xd8cfbd), 0, 0, -12));
  return g;
}

function shengjinta(): THREE.Group {
  const g = new THREE.Group();
  g.add(cyl(12, 14, 2, 8, mat(STONE), 0, 0, 0));
  let y = 2;
  for (let i = 0; i < 7; i++) {
    const r = 7.2 - i * 0.65;
    const h = 6.2 - i * 0.35;
    g.add(cyl(r * 0.82, r * 0.92, h, 8, mat(i % 2 ? 0xa3543a : 0xb9694b), 0, y, 0));
    g.add(cyl(r * 1.25, r * 1.25, 0.6, 8, mat(ROOF_DARK), 0, y + h, 0));
    y += h + 0.6;
  }
  g.add(cyl(0.3, 0.9, 7, 6, mat(GOLD), 0, y, 0));
  return g;
}

function greenland303(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(34, 3, 30, mat(STONE), 0, 0, 0));
  for (const sx of [-10, 10]) {
    g.add(box(15, 165, 15, mat(GLASS), sx, 3, 0));
    g.add(box(16, 2, 16, mat(0x9fb4d8), sx, 168, 0));
    g.add(cyl(0.3, 0.5, 12, 5, mat(0xe8eef7), sx, 170, 0));
    for (let f = 12; f < 160; f += 14) g.add(box(15.4, 0.6, 15.4, mat(0x8fb0e6), sx, f, 0));
  }
  g.add(box(26, 8, 10, mat(0xcfd6df), 0, 3, 14));
  return g;
}

function jxMuseum(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(76, 0.4, 56, mat(0xdcd4c3), 0, 0, 0));
  g.add(box(58, 20, 38, mat(0x8d8371), 0, 0.4, 0));
  g.add(box(64, 2.2, 44, mat(0x5f5749), 0, 20.4, 0));
  g.add(box(44, 5, 26, mat(0x8d8371), 0, 22.6, 0));
  g.add(box(50, 1.8, 32, mat(0x5f5749), 0, 27.6, 0));
  for (let i = -3; i <= 3; i++) g.add(cyl(1, 1, 12, 8, mat(0xe8e0cf), i * 7, 0.4, 19.4));
  return g;
}

function jxArtMuseum(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(50, 0.4, 40, mat(STONE), 0, 0, 0));
  g.add(box(40, 18, 28, mat(0xd7cfc0), 0, 0.4, 0));
  g.add(box(46, 1.6, 34, mat(RED), 0, 18.4, 0));
  const cube = box(12, 12, 12, mat(INK), 6, 22, 4);
  cube.rotation.y = 0.6;
  g.add(cube);
  return g;
}

function youminTemple(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(52, 0.4, 44, mat(0xd9d1c0), 0, 0, 0));
  g.add(box(40, 8, 22, mat(0xb3543c), 0, 0.4, 0));
  g.add(roof(34, 6, mat(GOLD), 8.4, Math.PI / 4));
  g.add(box(20, 0.8, 8, mat(ROOF_DARK), 0, 14.4, 0));
  g.add(box(2, 5, 2, mat(0x6b5b46), 0, 0.4, 14));
  return g;
}

function zhongshanArcade(): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const x = -36 + i * 24;
    g.add(box(21, 16, 18, mat(i % 2 ? 0xd9cdb7 : 0xcbbfa8), x, 0, 0));
    g.add(box(22, 1.2, 19.5, mat(0x6d6457), x, 16, 0));
    g.add(box(21, 0.5, 3, mat(ROOF_DARK), x, 4, 10));
    for (let c = -1; c <= 1; c++) g.add(cyl(0.45, 0.45, 4, 6, mat(0xe9e1d0), x + c * 7, 0, 9.4));
    g.add(box(15, 3, 0.3, mat(i % 2 ? 0x8c1f14 : 0x2f5d7a), x, 8, 9.2));
  }
  return g;
}

const BUILDERS: Record<string, () => THREE.Group> = {
  lm_tengwangge: tengwangge,
  lm_qiushui_square: qiushuiSquare,
  lm_bayi_square: bayiSquare,
  lm_bayi_memorial: bayiMemorial,
  lm_nc_star: ncStar,
  lm_wanshougong: wanshougong,
  lm_shengjinta: shengjinta,
  lm_greenland_303: greenland303,
  lm_jx_museum: jxMuseum,
  lm_jx_art_museum: jxArtMuseum,
  lm_youmin_temple: youminTemple,
  lm_zhongshan_arcade: zhongshanArcade,
};

export function buildLandmark(id: string): THREE.Group | null {
  const fn = BUILDERS[id];
  if (!fn) return null;
  const g = fn();
  g.name = id;
  return g;
}

export function buildStall(): THREE.Group {
  const g = new THREE.Group();
  const body = box(4.2, 2.2, 2.6, mat(0xf3e9d2), 0, 0, 0);
  const counter = box(4.6, 0.9, 0.8, mat(0x8a5a32), 0, 0, 1.5);
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.6, 4), mat(RED));
  awning.position.y = 3.4;
  awning.rotation.y = Math.PI / 4;
  g.add(body, counter, awning);
  // steam puffs
  const steam = cyl(0.5, 0.7, 1.8, 6, mat(0xffffff, { transparent: true, opacity: 0.55 }), -1.2, 2.2, 0.4);
  g.add(steam);
  g.add(cyl(0.9, 0.9, 0.5, 10, mat(0xc9b79a), -1.2, 2.2, 0.4));
  return g;
}

export function buildNightMarket(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(4.4, 2.2, 2.6, mat(0xf0dfc0), 0, 0, 0));
  g.add(box(4.8, 0.9, 0.8, mat(0x7a4a28), 0, 0, 1.5));
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.7, 4), mat(0x4a2320));
  awning.position.y = 3.5;
  awning.rotation.y = Math.PI / 4;
  g.add(awning);
  // warm lantern string across the counter
  const lanternA = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const lanternB = new THREE.MeshBasicMaterial({ color: 0xffe08a });
  for (let i = -2; i <= 2; i++) {
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), i % 2 === 0 ? lanternA : lanternB);
    lantern.position.set(i * 1.15, 3.0 - Math.abs(i) * 0.12, 2.0);
    g.add(lantern);
  }
  // neighbour stall with a gold awning
  g.add(box(2.6, 1.9, 2.0, mat(0xf3e9d2), 4.4, 0, 0.6));
  const awning2 = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 4), mat(GOLD));
  awning2.position.set(4.4, 3.1, 0.6);
  awning2.rotation.y = Math.PI / 4;
  g.add(awning2);
  g.add(box(1.8, 0.7, 0.12, mat(RED), 0, 2.7, 1.55));
  return g;
}

export function buildCruiseDock(): THREE.Group {
  const g = new THREE.Group();
  // wooden pier
  g.add(box(8, 0.5, 3.2, mat(0x9a6a3c), 0, 0.2, 0));
  for (const px of [-3.4, 0, 3.4]) {
    g.add(cyl(0.16, 0.16, 1.1, 6, mat(0x6f4a26), px, 0.7, 1.4));
  }
  // dock sign
  g.add(box(0.24, 2.6, 0.24, mat(0x2b2f36), -3.6, 0.7, -1.2));
  g.add(box(2.2, 0.8, 0.14, mat(GLASS), -3.6, 3.2, -1.2));
  // moored boat
  const boat = new THREE.Group();
  boat.add(box(5.2, 0.8, 1.9, mat(0xf6f1e6), 0, 0.25, 0));
  boat.add(box(5.4, 0.25, 2.05, mat(RED), 0, 0.05, 0));
  boat.add(box(2.4, 0.9, 1.5, mat(0xf3e9d2), -0.4, 1.05, 0));
  boat.add(box(2.8, 0.16, 1.8, mat(GOLD), -0.4, 1.95, 0));
  boat.add(cyl(0.08, 0.08, 1.2, 6, mat(INK), 1.4, 1.05, 0));
  boat.position.set(1.6, 0, 2.8);
  g.add(boat);
  return g;
}

export function buildStationSign(lineColor: string): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.5, 3.6, 0.5, mat(0x3a3f45), 0, 0, 0));
  const sign = box(3.2, 1.3, 0.35, mat(lineColor), 0, 3.6, 0);
  g.add(sign);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 6, 16), mat(0xffffff));
  ring.position.set(0, 4.26, 0.22);
  g.add(ring);
  return g;
}

export function buildBridgeDeck(bridge: { x1: number; z1: number; x2: number; z2: number; half_width: number; kind: string }): THREE.Mesh {
  const dx = bridge.x2 - bridge.x1;
  const dz = bridge.z2 - bridge.z1;
  const len = Math.hypot(dx, dz) + 80;
  const w = bridge.half_width * 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, w), mat(bridge.kind === 'tunnel' ? 0x3b3936 : 0x7b7468));
  mesh.position.set((bridge.x1 + bridge.x2) / 2, 0.12, (bridge.z1 + bridge.z2) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx);
  return mesh;
}
