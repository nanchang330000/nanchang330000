import * as THREE from 'three';
import { INK, RED, GOLD, JADE, GLASS, WHITE, ROOF_TILE, mat, box, cyl, sphere, lantern } from './shared';
import { batchStaticLandmarkMeshes } from '../landmarkModels';

let breakfastSignMat: THREE.MeshLambertMaterial | null = null;
function stallSignMaterial(): THREE.MeshLambertMaterial {
  if (breakfastSignMat) return breakfastSignMat;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8e2b20';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 6;
  ctx.strokeRect(7, 7, c.width - 14, c.height - 14);
  ctx.fillStyle = '#f7df9c';
  ctx.font = 'bold 58px "PingFang SC", "Noto Sans CJK SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('拌粉 · 瓦罐汤', c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  breakfastSignMat = new THREE.MeshLambertMaterial({ map: tex });
  breakfastSignMat.userData.shared = true;
  return breakfastSignMat;
}

export function buildStall(): THREE.Group {
  const g = new THREE.Group();
  const cream = mat(0xf3e9d2);
  const wood = mat(0x8a5a32);
  const woodDark = mat(0x5c3c22);
  const clay = mat(0xc9b79a);
  const brass = mat(GOLD);
  g.add(box(4.2, 2.2, 1.7, cream, 0, 0, -0.55));
  g.add(box(4.6, 0.9, 0.8, wood, 0, 0, 1.5));
  for (const x of [-1.3, 0, 1.3]) g.add(box(0.12, 0.78, 0.06, woodDark, x, 0.06, 1.92));
  // canopy with gold valance and hanging lanterns
  const awning = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.25, 4), mat(RED));
  awning.position.y = 3.55;
  awning.rotation.y = Math.PI / 4;
  g.add(awning);
  g.add(box(5.0, 0.14, 0.08, brass, 0, 2.82, 1.96));
  for (const x of [-1.85, 1.85]) {
    g.add(cyl(0.02, 0.02, 0.34, 5, woodDark, x, 2.48, 1.86));
    g.add(sphere(0.15, mat(0xe35032), x, 2.34, 1.86, 8, 6));
    g.add(cyl(0.02, 0.02, 0.16, 5, brass, x, 2.08, 1.86));
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.58), stallSignMaterial());
  sign.position.set(0, 2.45, 1.36);
  g.add(sign);
  // soup pot, steamer, bowls and chopsticks on the counter
  g.add(cyl(0.42, 0.36, 0.44, 10, clay, -1.25, 0.9, 1.5));
  g.add(cyl(0.36, 0.36, 0.18, 10, woodDark, 0.55, 0.9, 1.5));
  g.add(cyl(0.18, 0.13, 0.11, 8, mat(WHITE), 1.45, 0.9, 1.48));
  g.add(cyl(0.18, 0.13, 0.11, 8, mat(WHITE), -0.35, 0.9, 1.52));
  g.add(cyl(0.07, 0.06, 0.26, 6, woodDark, 1.85, 0.9, 1.45));
  // vendor behind the counter
  g.add(box(0.52, 0.95, 0.3, mat(0x3e6f62), 0, 0.55, 0.62));
  g.add(box(0.4, 0.75, 0.06, mat(WHITE), 0, 0.82, 0.79));
  g.add(sphere(0.19, mat(0xd8a57a), 0, 1.74, 0.62, 10, 8));
  g.add(box(0.42, 0.08, 0.34, mat(WHITE), 0, 1.9, 0.62));
  // two low stools in front of the stall
  for (const x of [-1.35, 1.35]) {
    g.add(cyl(0.22, 0.22, 0.06, 8, wood, x, 0.42, 2.45));
    g.add(cyl(0.05, 0.06, 0.42, 6, woodDark, x, 0, 2.45));
  }
  // steam puffs
  const steam = cyl(0.5, 0.7, 1.6, 6, mat(0xffffff, { transparent: true, opacity: 0.55 }), -1.25, 1.2, 1.45);
  g.add(steam);
  return batchStaticLandmarkMeshes(g);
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
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), i % 2 === 0 ? lanternA : lanternB);
    lamp.position.set(i * 1.15, 3.0 - Math.abs(i) * 0.12, 2.0);
    g.add(lamp);
  }
  // neighbour stall with a gold awning
  g.add(box(2.6, 1.9, 2.0, mat(0xf3e9d2), 4.4, 0, 0.6));
  const awning2 = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 4), mat(GOLD));
  awning2.position.set(4.4, 3.1, 0.6);
  awning2.rotation.y = Math.PI / 4;
  g.add(awning2);
  g.add(box(1.8, 0.7, 0.12, mat(RED), 0, 2.7, 1.55));
  return batchStaticLandmarkMeshes(g);
}

export function buildCruiseDock(): THREE.Group {
  const g = new THREE.Group();
  const timber = mat(0x9a6a3c), timberDark = mat(0x6f4a26), iron = mat(0x2b2f36);
  // wooden pier with plank seams + granite coping lip
  g.add(box(8, 0.5, 3.2, timber, 0, 0.2, 0));
  for (let i = -2; i <= 2; i++) g.add(box(7.4, 0.035, 0.08, timberDark, 0, 0.7, i * 0.62));
  g.add(box(8.1, 0.12, 0.18, mat(0xb7ae9d), 0, 0.68, 1.62));
  for (const px of [-3.4, 0, 3.4]) {
    g.add(cyl(0.16, 0.16, 1.1, 6, timberDark, px, 0.7, 1.4));
  }
  // rear promenade railing and mooring bollards along the water edge
  for (const px of [-3.8, -1.9, 0, 1.9, 3.8]) g.add(box(0.09, 0.92, 0.09, timberDark, px, 0.7, -1.45));
  g.add(box(7.85, 0.08, 0.12, timberDark, 0, 1.56, -1.45));
  g.add(box(7.85, 0.06, 0.08, timberDark, 0, 1.16, -1.45));
  for (const px of [-2.6, 0, 2.6]) {
    g.add(cyl(0.12, 0.16, 0.34, 8, iron, px, 0.7, 1.28));
    g.add(cyl(0.17, 0.17, 0.07, 8, mat(GOLD), px, 1.04, 1.28));
  }
  // dock sign with lifebuoy ring
  g.add(box(0.24, 2.6, 0.24, iron, -3.6, 0.7, -1.2));
  g.add(box(2.2, 0.8, 0.14, mat(GLASS), -3.6, 3.2, -1.2));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 6, 14), mat(RED));
  ring.position.set(-3.55, 2.0, -1.05);
  g.add(ring);
  // moored boat with windows, canopy posts, pennant and lanterns
  const boat = new THREE.Group();
  boat.add(box(5.2, 0.8, 1.9, mat(0xf6f1e6), 0, 0.25, 0));
  boat.add(box(5.4, 0.25, 2.05, mat(RED), 0, 0.05, 0));
  boat.add(box(5.25, 0.1, 1.98, mat(GOLD), 0, 0.62, 0));
  boat.add(box(2.4, 0.9, 1.5, mat(0xf3e9d2), -0.4, 1.05, 0));
  boat.add(box(2.8, 0.16, 1.8, mat(GOLD), -0.4, 1.95, 0));
  for (const side of [-1, 1]) {
    for (const wx of [-1.15, -0.62, -0.09, 0.44]) {
      boat.add(box(0.36, 0.3, 0.05, mat(GLASS), wx, 1.22, side * 0.755));
    }
  }
  boat.add(box(0.52, 1.65, 0.08, mat(0x7a3a20), 1.62, 1.05, 0));
  boat.add(cyl(0.08, 0.08, 1.2, 6, mat(INK), 1.4, 1.05, 0));
  boat.add(box(0.62, 0.28, 0.035, mat(RED), 1.68, 2.0, 0));
  for (const [lx, lz] of [[-1.85, 0.82], [-1.85, -0.82], [1.0, 0.82], [1.0, -0.82]] as const) {
    boat.add(cyl(0.025, 0.025, 0.42, 5, iron, lx, 1.95, lz));
    boat.add(sphere(0.13, mat(GOLD), lx, 2.38, lz, 8, 6));
  }
  boat.position.set(1.6, 0, 2.8);
  g.add(boat);
  return batchStaticLandmarkMeshes(g);
}

export function buildFishingSpot(): THREE.Group {
  // 江边夜钓台：木栈台、折叠凳、双竿、鱼护、暖灯与遮阳伞，本地 +z 朝水面
  const g = new THREE.Group();
  const woodLight = mat(0x9a6a3c), woodDark = mat(0x6f4a26), steel = mat(0x4b5158);
  g.add(box(3.8, 0.22, 2.8, woodLight, 0, 0.3, 0));
  for (let i = -1; i <= 1; i++) g.add(box(3.9, 0.06, 0.12, woodDark, 0, 0.5, i * 0.95));
  for (const [px, pz] of [[-1.65, -1.15], [1.65, -1.15], [-1.65, 1.15], [1.65, 1.15]] as const) {
    g.add(cyl(0.1, 0.12, 0.72, 6, woodDark, px, 0, pz));
  }
  // 折叠凳
  g.add(box(0.72, 0.08, 0.66, mat(0x2f6f63), -0.9, 0.86, -0.35));
  for (const [lx, lz] of [[-1.15, -0.62], [-0.65, -0.62], [-1.15, -0.08], [-0.65, -0.08]] as const) {
    g.add(box(0.07, 0.5, 0.07, steel, lx, 0.4, lz));
  }
  g.add(box(0.72, 0.55, 0.08, mat(0x2f6f63), -0.9, 0.92, -0.68));
  // 双钓竿架在竿托上，竿梢伸向水面 +z
  const rodMat = mat(0x2a2118), tipMat = mat(GOLD);
  const rodA = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.045, 3.8, 6), rodMat);
  rodA.position.set(0.55, 1.55, 0.85); rodA.rotation.x = 0.95;
  g.add(rodA);
  g.add(sphere(0.055, tipMat, 0.55, 2.65, 2.4, 6, 5));
  const rodB = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.04, 3.3, 6), rodMat);
  rodB.position.set(-0.15, 1.5, 0.75); rodB.rotation.x = 0.82; rodB.rotation.z = -0.12;
  g.add(rodB);
  g.add(box(0.95, 0.08, 0.1, steel, 0.3, 0.48, 0.3));
  // 鱼护与保温箱
  g.add(cyl(0.3, 0.34, 0.5, 10, mat(0x3c6e8f), 0.95, 0.52, -0.72));
  g.add(box(0.78, 0.46, 0.5, mat(0x2f6f63), 1.35, 0.52, -0.15));
  g.add(box(0.82, 0.07, 0.54, mat(WHITE), 1.35, 0.99, -0.15));
  // 遮阳伞
  g.add(cyl(0.055, 0.07, 2.9, 8, steel, -1.55, 0.5, -1.0));
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.66, 8), mat(0x1f5f56));
  umbrella.position.set(-1.55, 3.55, -1.0);
  g.add(umbrella);
  g.add(sphere(0.09, mat(GOLD), -1.55, 3.98, -1.0, 8, 6));
  // 暖色夜灯：灯柱 + 灯罩 + 发光灯球
  g.add(cyl(0.06, 0.07, 2.2, 8, mat(INK), 1.65, 0.5, -1.05));
  g.add(box(0.5, 0.08, 0.08, mat(INK), 1.45, 2.66, -1.05));
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.3, 10), mat(INK));
  lampShade.position.set(1.2, 2.58, -1.05);
  g.add(lampShade);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  lamp.position.set(1.2, 2.42, -1.05);
  g.add(lamp);
  // 小立牌
  g.add(box(0.12, 0.9, 0.12, woodDark, -1.6, 0.5, 0.85));
  g.add(box(0.85, 0.5, 0.1, mat(WHITE), -1.6, 1.4, 0.85));
  g.add(box(0.85, 0.12, 0.11, mat(JADE), -1.6, 1.52, 0.85));
  return batchStaticLandmarkMeshes(g);
}

export function buildRiddleStand(): THREE.Group {
  // 绳金塔灯谜台：木构灯架、黛瓦檐口、三盏红灯笼、纸签灯谜与案台，正面朝 +z
  const g = new THREE.Group();
  const post = mat(0x7c3a2a), postDark = mat(0x4a2a20), paper = mat(0xefe4cc);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xe8543e });
  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const glow = (r: number, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), material);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // 台基与四柱
  g.add(box(4.8, 0.22, 2.9, mat(0x9c7a55), 0, 0, 0));
  for (const px of [-2.0, 2.0]) {
    for (const pz of [-1.05, 1.05]) g.add(cyl(0.13, 0.15, 3.0, 8, post, px, 0.22, pz));
  }
  // 横梁与匾额
  g.add(box(4.5, 0.22, 0.24, postDark, 0, 3.0, 1.05));
  g.add(box(4.5, 0.22, 0.24, postDark, 0, 3.0, -1.05));
  g.add(box(4.5, 0.2, 0.2, post, 0, 3.02, 0));
  g.add(box(2.3, 0.58, 0.15, mat(0x2f2a24), 0, 2.42, 1.1));
  g.add(box(2.05, 0.38, 0.17, paper, 0, 2.5, 1.12));
  g.add(box(0.35, 0.26, 0.18, mat(RED), -0.72, 2.56, 1.13));
  g.add(box(0.35, 0.26, 0.18, mat(RED), 0, 2.56, 1.13));
  g.add(box(0.35, 0.26, 0.18, mat(RED), 0.72, 2.56, 1.13));
  // 黛瓦双坡顶
  const roofL = box(5.4, 0.16, 0.95, mat(ROOF_TILE), 0, 3.28, -0.52);
  roofL.rotation.x = 0.42; g.add(roofL);
  const roofR = box(5.4, 0.16, 0.95, mat(ROOF_TILE), 0, 3.28, 0.52);
  roofR.rotation.x = -0.42; g.add(roofR);
  g.add(box(5.3, 0.16, 0.18, mat(GOLD), 0, 3.58, 0));
  for (const px of [-2.7, 2.7]) g.add(box(0.28, 0.16, 0.28, mat(GOLD), px, 3.62, 0));
  // 灯笼串（暖光）
  for (let i = 0; i < 3; i++) {
    const lx = -1.45 + i * 1.45;
    g.add(cyl(0.012, 0.012, 0.5, 5, mat(INK), lx, 2.5, 1.24));
    const body = glow(0.33, lampMat, lx, 2.5, 1.24);
    body.scale.set(0.88, 1.05, 0.88);
    glow(0.13, lampGlow, lx, 2.5, 1.45);
    g.add(cyl(0.14, 0.14, 0.08, 8, mat(GOLD), lx, 2.83, 1.24));
    g.add(cyl(0.12, 0.12, 0.07, 8, mat(GOLD), lx, 2.11, 1.24));
    g.add(box(0.05, 0.3, 0.05, mat(RED), lx, 1.84, 1.24));
  }
  // 灯谜纸签
  for (let i = 0; i < 5; i++) {
    const sx = -1.55 + i * 0.775;
    g.add(box(0.03, 0.86, 0.03, mat(INK), sx, 2.06, 0.98));
    g.add(box(0.5, 0.75, 0.04, paper, sx, 1.28, 0.98));
    g.add(box(0.36, 0.08, 0.05, mat(RED), sx, 1.84, 0.99));
    g.add(box(0.3, 0.06, 0.05, mat(INK), sx, 1.64, 0.99));
    g.add(box(0.24, 0.06, 0.05, mat(INK), sx, 1.48, 0.99));
  }
  // 案台与卷轴
  g.add(box(2.6, 0.62, 0.85, mat(0x8a5a34), 0, 0.22, 1.55));
  g.add(box(2.75, 0.08, 0.95, mat(0x6f4a26), 0, 0.84, 1.55));
  g.add(box(0.62, 0.12, 0.2, paper, -0.75, 0.92, 1.5));
  g.add(cyl(0.06, 0.06, 0.34, 8, mat(RED), -0.45, 0.92, 1.42));
  g.add(cyl(0.06, 0.06, 0.34, 8, mat(GOLD), -0.25, 0.92, 1.62));
  g.add(sphere(0.12, mat(GOLD), 0.82, 1.04, 1.52, 10, 8));
  // 地脚小灯笼
  for (const lx of [-2.35, 2.35]) {
    g.add(cyl(0.09, 0.11, 0.32, 8, mat(INK), lx, 0, 1.35));
    glow(0.18, lampMat, lx, 0.52, 1.35);
    glow(0.07, lampGlow, lx, 0.52, 1.45);
  }
  return batchStaticLandmarkMeshes(g);
}

export function buildStationSign(lineColor: string): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.5, 3.6, 0.5, mat(0x3a3f45), 0, 0, 0));
  const sign = box(3.2, 1.3, 0.35, mat(lineColor), 0, 3.6, 0);
  g.add(sign);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 6, 16), mat(0xffffff));
  ring.position.set(0, 4.26, 0.22);
  g.add(ring);
  return batchStaticLandmarkMeshes(g);
}
