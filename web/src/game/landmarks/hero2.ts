import * as THREE from 'three';
import { INK, RED, GOLD, JADE, WHITE, GRANITE, GRANITE_DARK, WOOD, GLASS_PALE, mat, box, cyl, sphere, beam, stairs, railing, lantern, starGeometry, tree, curtainWall } from './shared';

export function bayiMemorial(): THREE.Group {
  const g = new THREE.Group();
  // 江西大旅社：灰砖四层、连续石栏阳台、拱券窗套、中央拱门与彩色扇形窗，
  // 屋顶中部机房旗杆；右侧现代展翼与前方铜雕群。
  const GREY = 0x9c9d9b;
  const GREY_L = 0xb6b4ab;
  const GREY_D = 0x7f807d;
  const RED_WIN = 0x8c2f26;
  const GLASS_D = 0x27343c;

  // paved forecourt
  g.add(box(92, 0.3, 64, mat(0xd9d1c0), 0, 0, 0));
  g.add(box(70, 0.2, 26, mat(0xcfc7b5), 0, 0.3, 16));
  for (let i = -4; i <= 4; i++) g.add(box(0.22, 0.04, 24, mat(0xb8b09f), i * 7, 0.5, 16));
  for (let j = 0; j < 4; j++) g.add(box(68, 0.04, 0.22, mat(0xb8b09f), 0, 0.5, 6 + j * 6));

  // ---- 江西大旅社 main block ----
  const bw = 46;
  const bd = 15;
  const bz = -10;
  const y0 = 0.3;
  const groundH = 5.0;
  const floorH = 3.9;
  const bodyH = groundH + 3 * floorH; // 16.7
  const frontZ = bz + bd / 2;
  const topY = y0 + bodyH;

  g.add(box(bw, bodyH, bd, mat(GREY), 0, y0, bz));
  g.add(box(bw + 0.3, 1.2, bd + 0.3, mat(GREY_D), 0, y0, bz));
  // corner piers and upper pilasters
  for (const sx of [-1, 1]) {
    g.add(box(1.8, bodyH, 0.6, mat(GREY_L), sx * (bw / 2 - 0.9), y0, frontZ + 0.05));
    for (let i = 0; i < 6; i++) {
      g.add(box(1.35, 0.55, 0.5, mat(GREY_L), sx * (bw / 2 - 0.55), y0 + 0.6 + i * 2.7 + (i % 2 ? 0.35 : 0), frontZ + 0.16));
    }
  }
  for (const px of [-14.5, -8.7, 8.7, 14.5]) {
    g.add(box(0.7, bodyH - groundH, 0.4, mat(GREY_L), px, y0 + groundH, frontZ + 0.08));
  }
  // horizontal stone string courses
  for (const sy of [groundH, groundH + floorH, groundH + 2 * floorH]) {
    g.add(box(bw + 0.2, 0.3, 0.44, mat(GREY_L), 0, y0 + sy - 0.1, frontZ + 0.1));
  }
  g.add(box(bw + 0.3, 0.45, 0.55, mat(GREY_D), 0, y0 + groundH - 0.25, frontZ + 0.12));
  // carved pediment pieces at the two roof ends
  for (const sx of [-1, 1]) {
    const ped = new THREE.Shape();
    ped.moveTo(-3.4, 0);
    ped.lineTo(3.4, 0);
    ped.lineTo(0, 1.9);
    ped.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(ped, { depth: 0.45, bevelEnabled: false }), mat(GREY_L));
    mesh.position.set(sx * 19.4, topY + 0.7, frontZ - 0.2);
    g.add(mesh);
    g.add(box(8.4, 0.5, 0.7, mat(GREY_L), sx * 19.4, topY + 0.3, frontZ - 0.05));
  }

  // arched window frame helper
  const archMesh = (w: number, h: number, depth: number, color: number, x: number, yBottom: number, z: number): void => {
    const shape = new THREE.Shape();
    const hw = w / 2;
    const rectH = Math.max(0.1, h - hw);
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, rectH);
    shape.absarc(0, rectH, hw, 0, Math.PI, false);
    shape.lineTo(-hw, 0);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), mat(color));
    mesh.position.set(x, yBottom, z);
    g.add(mesh);
  };
  const archedWindow = (x: number, yBottom: number, w: number, h: number, zFace = frontZ, zf = 1): void => {
    archMesh(w + 0.55, h + 0.5, 0.24, GREY_L, x, yBottom, zf > 0 ? zFace + 0.04 : zFace - 0.28);
    archMesh(w, h, 0.18, RED_WIN, x, yBottom, zf > 0 ? zFace + 0.16 : zFace - 0.34);
    archMesh(w - 0.55, h - 0.5, 0.12, GLASS_D, x, yBottom + 0.1, zf > 0 ? zFace + 0.25 : zFace - 0.37);
    g.add(box(0.1, h - 0.9, 0.14, mat(GREY_L), x, yBottom + 0.45, zFace + zf * 0.28));
    for (const fy of [0.36, 0.66]) {
      g.add(box(w - 0.6, 0.09, 0.14, mat(GREY_L), x, yBottom + h * fy, zFace + zf * 0.28));
    }
    g.add(box(0.34, 0.45, 0.3, mat(GREY_L), x, yBottom + h + 0.28, zFace + zf * 0.08));
    g.add(box(w + 0.8, 0.18, 0.4, mat(GREY_L), x, yBottom - 0.18, zFace + zf * 0.1));
  };

  const bayXs = [-17.4, -11.6, -5.8, 0, 5.8, 11.6, 17.4];
  const backZ = bz - bd / 2;
  for (let f = 0; f < 3; f++) {
    const fy = y0 + groundH + f * floorH + 0.72;
    for (const bx of bayXs) {
      archedWindow(bx, fy, 1.6, 2.75, frontZ, 1);
      archedWindow(bx, fy, 1.6, 2.75, backZ, -1);
    }
  }
  // back ground-floor windows
  for (const bx of bayXs) {
    g.add(box(1.9, 2.9, 0.2, mat(RED_WIN), bx, y0 + 0.9, backZ - 0.06));
    g.add(box(1.4, 2.4, 0.14, mat(GLASS_D), bx, y0 + 1.15, backZ - 0.12));
    g.add(box(2.3, 0.3, 0.34, mat(GREY_L), bx, y0 + 3.95, backZ - 0.08));
  }
  // side elevation windows (left and right walls) and string courses
  for (const sx of [-1, 1]) {
    for (const sy of [groundH, groundH + floorH, groundH + 2 * floorH]) {
      g.add(box(0.44, 0.3, bd + 0.2, mat(GREY_L), sx * (bw / 2 + 0.02), y0 + sy - 0.1, bz));
    }
    for (const wz of [-15, -10, -5]) {
      for (let f = 0; f < 4; f++) {
        const wy = f === 0 ? y0 + 0.8 : y0 + groundH + (f - 1) * floorH + 0.9;
        const hh = f === 0 ? 2.9 : 2.4;
        g.add(box(0.2, hh + 0.5, 2.0, mat(GREY_L), sx * (bw / 2 + 0.05), wy - 0.25, wz));
        g.add(box(0.16, hh, 1.6, mat(RED_WIN), sx * (bw / 2 + 0.14), wy, wz));
        g.add(box(0.12, hh - 0.45, 1.15, mat(GLASS_D), sx * (bw / 2 + 0.2), wy + 0.2, wz));
        g.add(box(0.16, 0.12, 1.15, mat(RED_WIN), sx * (bw / 2 + 0.22), wy + hh * 0.55, wz));
        g.add(box(0.24, 0.2, 2.3, mat(GREY_L), sx * (bw / 2 + 0.08), wy + hh + 0.32, wz));
      }
    }
  }
  // cornice dentils and pilaster capitals
  for (const zf of [1, -1]) {
    for (let i = 0; i < 44; i++) {
      const dx = -bw / 2 + 0.9 + i * 1.03;
      g.add(box(0.48, 0.36, 0.3, mat(GREY_L), dx, topY - 0.72, zf > 0 ? frontZ + 0.42 : backZ - 0.42));
    }
  }
  for (const px of [-14.5, -8.7, 8.7, 14.5]) {
    g.add(box(0.95, 0.38, 0.55, mat(GREY_L), px, y0 + bodyH - 0.62, frontZ + 0.12));
  }
  // ground-floor rectangular red-framed windows
  for (const bx of bayXs) {
    if (bx === 0) continue;
    g.add(box(2.35, 3.4, 0.2, mat(GREY_L), bx, y0 + 0.55, frontZ + 0.06));
    g.add(box(1.8, 2.9, 0.18, mat(RED_WIN), bx, y0 + 0.8, frontZ + 0.16));
    g.add(box(1.35, 2.45, 0.12, mat(GLASS_D), bx, y0 + 1.05, frontZ + 0.24));
    g.add(box(0.1, 2.45, 0.14, mat(RED_WIN), bx, y0 + 1.05, frontZ + 0.27));
    g.add(box(1.35, 0.1, 0.14, mat(RED_WIN), bx, y0 + 2.2, frontZ + 0.27));
    g.add(box(1.5, 0.32, 0.34, mat(GREY_L), bx, y0 + 3.8, frontZ + 0.08));
  }

  // central arched entrance with columns and fanlight
  archMesh(5.9, 5.7, 0.45, GREY_L, 0, y0, frontZ + 0.1);
  archMesh(4.2, 5.1, 0.4, 0x23272b, 0, y0, frontZ + 0.3);
  for (const sx of [-2.6, 2.6]) {
    g.add(cyl(0.33, 0.38, 4.8, 10, mat(GREY_L), sx, y0 + 0.15, frontZ + 0.85));
    g.add(box(0.95, 0.3, 0.95, mat(GREY_L), sx, y0 + 0.15, frontZ + 0.85));
    g.add(box(0.95, 0.3, 0.95, mat(GREY_L), sx, y0 + 4.95, frontZ + 0.85));
  }
  // fanlight semicircle with coloured panes
  const fan = new THREE.Mesh(new THREE.CircleGeometry(1.75, 18, 0, Math.PI), mat(0xa8c6d8));
  fan.position.set(0, y0 + 3.6, frontZ + 0.74);
  g.add(fan);
  const fanCols = [0xc33127, 0xf2c14e, 0x2f62c9, 0x2f7d5f, 0xf2c14e];
  for (let k = 0; k < 5; k++) {
    const a = Math.PI * ((k + 0.5) / 5);
    const pane = box(0.36, 0.62, 0.1, mat(fanCols[k]), Math.cos(a) * 0.95, y0 + 3.6 + Math.sin(a) * 0.95 - 0.31, frontZ + 0.8);
    pane.rotation.z = a - Math.PI / 2;
    g.add(pane);
  }
  for (const a of [0.35, 0.85, 1.3]) {
    g.add(beam(
      new THREE.Vector3(Math.cos(a) * 1.75, y0 + 3.6 + Math.sin(a) * 1.75, frontZ + 0.82),
      new THREE.Vector3(Math.cos(a + 0.6) * 1.75, y0 + 3.6 + Math.sin(a + 0.6) * 1.75, frontZ + 0.82),
      0.05, 4, mat(0x3a3f42),
    ));
  }
  g.add(box(4.4, 0.26, 0.3, mat(GREY_L), 0, y0 + 3.5, frontZ + 0.74));
  for (const sx of [-1.3, 0, 1.3]) g.add(box(0.16, 3.4, 0.2, mat(RED_WIN), sx, y0 + 0.1, frontZ + 0.62));
  for (const lx of [-7.8, -4.6, 4.6, 7.8]) lantern(g, lx, y0 + 4.25, frontZ + 1.15, 0.36);

  // balconies with stone balustrades (3 upper floors)
  const balustrade = (w: number, y: number, z: number): void => {
    g.add(box(w, 0.16, 0.28, mat(GREY_L), 0, y, z));
    g.add(box(w, 0.15, 0.32, mat(GREY_L), 0, y + 0.92, z));
    const posts = Math.max(2, Math.round(w / 1.75));
    for (let i = 0; i <= posts; i++) {
      const px = -w / 2 + (i * w) / posts;
      g.add(box(0.32, 1.18, 0.44, mat(GREY_L), px, y - 0.05, z));
    }
    const count = Math.round(w / 0.75);
    for (let i = 1; i < count; i++) {
      const px = -w / 2 + (i * w) / count;
      g.add(box(0.16, 0.92, 0.2, mat(GREY_L), px, y + 0.04, z));
    }
  };
  for (let f = 0; f < 3; f++) {
    const by = y0 + groundH + f * floorH;
    g.add(box(bw + 1.2, 0.32, 2.3, mat(GREY_L), 0, by - 0.28, frontZ + 0.95));
    balustrade(bw + 0.6, by + 0.04, frontZ + 1.95);
    for (const sx of [-1, 1]) {
      g.add(box(0.3, 1.1, 2.1, mat(GREY_L), sx * (bw / 2 + 0.45), by + 0.04, frontZ + 0.95));
    }
  }

  // roof deck, vents, balustrade, central penthouse and flagpole
  g.add(box(bw + 0.9, 0.6, bd + 0.9, mat(GREY_L), 0, topY - 0.15, bz));
  g.add(box(bw - 1.2, 0.16, bd - 1.2, mat(0x707272), 0, topY + 0.3, bz));
  for (const vx of [-13, -15.5, 12.5]) {
    g.add(box(1.8, 0.9, 1.2, mat(0xb9b4a6), vx, topY + 0.46, bz + 3.4));
    g.add(box(2.1, 0.16, 1.5, mat(0x8e8f8c), vx, topY + 1.36, bz + 3.4));
  }
  // side doors with stone hoods
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 3.0, 1.9, mat(GREY_L), sx * (bw / 2 + 0.08), y0 + 0.2, bz));
    g.add(box(0.18, 2.6, 1.45, mat(RED_WIN), sx * (bw / 2 + 0.16), y0 + 0.4, bz));
    g.add(box(0.14, 2.1, 1.0, mat(GLASS_D), sx * (bw / 2 + 0.2), y0 + 0.62, bz));
    g.add(box(0.4, 0.24, 2.3, mat(GREY_L), sx * (bw / 2 + 0.12), y0 + 3.25, bz));
  }
  balustrade(bw - 0.6, topY + 0.55, frontZ - 0.1);
  balustrade(bw - 0.6, topY + 0.55, bz - bd / 2 + 0.1);
  for (const sx of [-1, 1]) for (const fz of [1, -1]) {
    g.add(box(1.3, 1.4, 1.3, mat(GREY_L), sx * (bw / 2 - 0.2), topY + 0.5, bz + fz * (bd / 2 - 0.2)));
    g.add(cyl(0.52, 0.34, 0.8, 8, mat(GREY_L), sx * (bw / 2 - 0.2), topY + 1.9, bz + fz * (bd / 2 - 0.2)));
    g.add(sphere(0.34, mat(GOLD), sx * (bw / 2 - 0.2), topY + 2.9, bz + fz * (bd / 2 - 0.2), 6, 4));
  }
  g.add(box(13.4, 4.3, 7.6, mat(GREY), 0, topY + 0.3, bz - 1));
  for (const wx of [-4.1, 0, 4.1]) {
    g.add(box(1.7, 2.3, 0.2, mat(RED_WIN), wx, topY + 1.2, bz + 2.9));
    g.add(box(1.25, 1.9, 0.14, mat(GLASS_D), wx, topY + 1.4, bz + 3.02));
  }
  g.add(box(14.2, 0.5, 8.4, mat(GREY_D), 0, topY + 4.5, bz - 1));
  for (let i = -5; i <= 5; i++) g.add(box(0.5, 0.32, 0.3, mat(GREY_L), i * 1.15, topY + 4.15, bz + 3.1));
  g.add(box(6.4, 1.1, 0.5, mat(GREY_L), 0, topY + 4.5, bz + 3.2));
  g.add(box(3.8, 0.6, 0.6, mat(GREY_D), 0, topY + 4.75, bz + 3.25));
  g.add(cyl(0.09, 0.15, 8.6, 6, mat(0xbfc6cc), 0, topY + 5.0, bz - 1));
  g.add(box(4.0, 2.4, 0.08, mat(RED), 2.05, topY + 11.2, bz - 1));

  // ---- modern exhibition wing (right side) ----
  const wingX = 32;
  const wingZ = -8;
  const wingFront = wingZ + 9;
  g.add(box(22, 13.4, 18, mat(0xe3ddd0), wingX, 0.3, wingZ));
  g.add(box(22.3, 1.4, 18.3, mat(0x8f8c82), wingX, 0.3, wingZ));
  g.add(box(22.6, 0.55, 18.6, mat(0xc9c1b0), wingX, 13.7, wingZ));
  g.add(box(18, 8.4, 0.3, curtainWall(5, 2, 1), wingX, 2.6, wingFront + 0.08));
  for (let i = -4; i <= 4; i++) g.add(box(0.45, 11.4, 0.7, mat(0xd3ccbd), wingX + i * 2.15, 1.2, wingFront + 0.22));
  for (const ly of [4.4, 7.2, 10.0]) g.add(box(19.4, 0.34, 0.5, mat(0xd8d2c5), wingX, ly, wingFront + 0.32));
  // glass entrance, stone canopy with side posts, wing sign
  g.add(box(6.0, 3.3, 0.3, mat(0x2f4f63), wingX, 0.4, wingFront + 0.1));
  for (const ox of [-2.0, 0, 2.0]) g.add(box(0.16, 3.0, 0.34, mat(GOLD), wingX + ox, 0.55, wingFront + 0.14));
  g.add(box(20, 0.55, 4.4, mat(0xd8d2c5), wingX, 4.0, wingFront + 2.1));
  for (const ox of [-8.6, 8.6]) g.add(cyl(0.26, 0.3, 3.6, 8, mat(0xe6e0d2), wingX + ox, 0.4, wingFront + 3.7));
  g.add(box(13, 1.35, 0.3, mat(0x27364a), wingX, 11.65, wingFront + 0.25));
  for (let k = -2; k <= 2; k++) g.add(box(1.45, 0.8, 0.36, mat(GOLD), wingX + k * 2.2, 11.92, wingFront + 0.28));
  // side elevation windows and roof skylight
  for (const wz of [-4, -8, -12]) {
    for (const ly of [2.2, 5.4, 8.6]) {
      g.add(box(0.24, 2.2, 1.8, mat(0xd3ccbd), wingX + 11.1, ly, wz));
      g.add(box(0.18, 1.7, 1.3, mat(0x2f4f63), wingX + 11.2, ly + 0.2, wz));
    }
  }
  g.add(box(11, 0.7, 6, curtainWall(4, 1, 1), wingX, 14.1, wingZ - 3));
  g.add(box(4.2, 1.6, 3.2, mat(0xb9b4a6), wingX - 6.5, 14.15, wingZ - 4));
  g.add(box(3.6, 1.3, 2.8, mat(0xb0ab9d), wingX + 6.8, 14.15, wingZ - 4));
  stairs(g, 10, 3, GRANITE, wingX, 0.3, 1.05, wingFront + 0.4, 1, 0.8);
  // warm downlights under the wing canopy
  for (const ox of [-6, -3, 0, 3, 6]) {
    g.add(sphere(0.16, mat(0xffe6a8, { emissive: 0xd9a94e }), wingX + ox, 3.92, wingFront + 2.4, 5, 4));
  }

  // ---- forecourt bronze statue group on a plinth ----
  g.add(box(8.4, 1.2, 4.8, mat(GRANITE_DARK), 0, 0.3, 21));
  g.add(box(7.4, 0.4, 3.8, mat(GRANITE), 0, 1.5, 21));
  g.add(box(5.0, 0.85, 0.2, mat(0x27364a), 0, 0.6, 23.45));
  for (let k = -1; k <= 1; k++) g.add(box(0.75, 0.46, 0.24, mat(GOLD), k * 1.25, 0.8, 23.48));
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.16, 0.9, 6, mat(0x4a4f55), sx * 4.7, 0.3, 18.4));
    g.add(sphere(0.22, mat(GOLD, { emissive: 0x8a6a1e }), sx * 4.7, 1.42, 18.4, 6, 4));
  }
  const bronze = mat(0x7a5a34);
  const bronzeDark = mat(0x5f4628);
  g.add(box(5.8, 0.16, 2.4, mat(0x8a6a3a), 0, 0.35, 21));
  g.add(cyl(0.09, 0.14, 9.5, 6, mat(0xbfc6cc), -2.7, 0.35, 20.2));
  g.add(box(3.4, 2.0, 0.08, mat(RED), -1.0, 7.5, 20.2));
  const figures: [number, number, number][] = [[-2.3, 1.85, 0], [-1.15, 2.0, 1], [0, 2.25, 2], [1.15, 1.95, 0], [2.3, 1.8, 1]];
  for (const [fx, fh, pose] of figures) {
    const yb = 1.9;
    for (const lx of [-0.17, 0.17]) g.add(box(0.24, fh * 0.48, 0.28, bronzeDark, fx + lx, yb, 21 + (pose === 2 ? lx * 0.8 : 0)));
    g.add(cyl(0.24, 0.34, fh * 0.42, 7, bronze, fx, yb + fh * 0.46, 21));
    g.add(sphere(0.24, bronze, fx, yb + fh * 0.98, 21, 8, 6));
    if (pose === 2) {
      g.add(beam(new THREE.Vector3(fx + 0.3, yb + fh * 0.8, 21), new THREE.Vector3(fx + 0.95, yb + fh * 1.18, 21), 0.09, 5, bronze));
    } else {
      g.add(beam(new THREE.Vector3(fx + 0.28, yb + fh * 0.78, 21), new THREE.Vector3(fx + 0.5, yb + fh * 0.5, 21), 0.09, 5, bronze));
    }
  }

  // stone bollards along the forecourt edge (centre left open) and statue spotlights
  for (const i of [-3, -2, -1, 1, 2, 3]) {
    g.add(cyl(0.2, 0.26, 1.0, 8, mat(GRANITE_DARK), i * 4.2, 0.3, 30.5));
    g.add(sphere(0.2, mat(GOLD, { emissive: 0x8a6a1e }), i * 4.2, 1.45, 30.5, 6, 4));
  }
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.16, 0.9, 6, mat(0x4a4f55), sx * 4.7, 0.3, 23.8));
    g.add(sphere(0.22, mat(GOLD, { emissive: 0x8a6a1e }), sx * 4.7, 1.42, 23.8, 6, 4));
  }
  g.add(beam(new THREE.Vector3(0.25, 3.55, 21.1), new THREE.Vector3(1.55, 4.7, 21.1), 0.075, 5, bronzeDark));
  // forecourt planters with flowers
  for (const px of [-26, -13, 13, 26]) {
    g.add(box(6.2, 0.55, 2.2, mat(0xbdb4a0), px, 0.3, 11));
    g.add(box(5.8, 0.45, 1.8, mat(0x557a4d), px, 0.85, 11));
    for (let k = -1; k <= 1; k++) g.add(sphere(0.36, mat(k % 2 ? GOLD : RED), px + k * 1.7, 1.5, 11, 6, 4));
  }
  // trees and lamp posts along the forecourt
  tree(g, -21, 16, 1.0, 0.3);
  tree(g, 19, 16, 1.0, 0.3);
  tree(g, -28, 21, 0.9, 0.3);
  tree(g, -34, 8, 0.85, 0.3);
  tree(g, 38, 14, 0.8, 0.3);
  for (const sx of [-14, 14]) {
    g.add(cyl(0.16, 0.24, 5.6, 8, mat(INK), sx, 0.3, 14));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), sx, 6.3, 14, 8, 6));
    g.add(box(0.7, 2.2, 0.12, mat(RED), sx + 0.48, 3.9, 14));
    g.add(box(0.44, 0.5, 0.16, mat(GOLD), sx + 0.48, 5.3, 14));
  }
  return g;
}

export function ncStar(): THREE.Group {
  const g = new THREE.Group();
  // 南昌之星摩天轮：轮径约 153 m、总高 160 m、60 个彩色轿厢、两侧 A 字钢支架；
  // 站房与票亭、轮缘与轮辐夜间灯珠（自发光）。
  const HUB_Y = 84.5;
  const R = 73;
  const bulbWarm = mat(0xfff0c8, { emissive: 0xe8b24a });
  const bulbWhite = mat(0xffffff, { emissive: 0xbfd8ff });
  const bulbRed = mat(0xff6b5a, { emissive: 0xc8382c });

  // plaza + modern terminal building
  g.add(cyl(30, 30, 0.4, 36, mat(0xe0d8c8), 0, 0, 0));
  for (const [ri, ro, c] of [[21, 24, 0xc9c0ad], [15, 16.2, 0xd3c9b5], [10, 11.4, 0xc9c0ad]] as [number, number, number][]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 36), mat(c));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.42;
    g.add(ring);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strip = box(0.8, 0.05, 9.6, mat(0xd3c9b5), Math.cos(a) * 16.2, 0.43, Math.sin(a) * 16.2);
    strip.rotation.y = -a + Math.PI / 2;
    g.add(strip);
  }
  g.add(box(32, 6.4, 11, mat(0xece6d8), 0, 0.4, 25));
  g.add(box(28, 3.0, 0.3, curtainWall(7, 2, 0), 0, 1.8, 19.45));
  g.add(box(32.6, 0.5, 11.6, mat(0xd6cfc0), 0, 6.8, 25));
  // arched canopy roof: raised centre slab with sloping wings, skylight and LED fascia
  g.add(box(34, 0.5, 9.8, mat(0xf3efe3), 0, 7.15, 24.6));
  g.add(box(18, 0.6, 10.2, mat(0xfaf7ee), 0, 7.55, 25.2));
  for (const sx of [-1, 1]) {
    const wing = box(10, 0.45, 9.6, mat(0xf3efe3), sx * 12.6, 7.35, 24.9);
    wing.rotation.z = sx * -0.16;
    g.add(wing);
  }
  g.add(box(26, 0.25, 5.5, curtainWall(5, 1, 1), 0, 8.1, 26.5));
  const canopyGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  g.add(box(33.6, 0.1, 0.16, canopyGlow, 0, 7.05, 19.8));
  for (const sx of [-1, 1]) g.add(box(0.16, 0.1, 9.6, canopyGlow, sx * 17.05, 7.05, 24.6));
  for (const px of [-15, -5, 5, 15]) {
    g.add(cyl(0.32, 0.38, 6.4, 10, mat(0xe6e0d2), px, 0.4, 19.8));
  }
  g.add(box(12, 4.2, 0.4, mat(0x2f4f63), 0, 1.5, 19.5));
  g.add(box(8.4, 1.5, 0.3, mat(0x27364a), 0, 6.2, 19.35));
  for (let i = -2; i <= 2; i++) g.add(box(0.7, 0.85, 0.36, mat(GOLD), i * 1.4, 6.5, 19.32));
  // red-gold ticket arch and side kiosk
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 5.0, 0.6, mat(RED), sx * 7.2, 0.4, 19.1));
  }
  g.add(box(15.4, 0.5, 0.7, mat(GOLD), 0, 5.3, 19.1));
  g.add(box(4.4, 2.9, 3.2, mat(0xece6d8), -19, 0.4, 17.5));
  g.add(box(5.4, 0.4, 4.2, mat(RED), -19, 3.3, 17.5));
  g.add(box(3.0, 1.6, 0.2, mat(0x27364a), -19, 1.2, 15.8));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), -19 + i * 0.8, 1.4, 15.75));
  // mirrored ticket kiosk and queue railings
  g.add(box(4.4, 2.9, 3.2, mat(0xece6d8), 19, 0.4, 17.5));
  g.add(box(5.4, 0.4, 4.2, mat(RED), 19, 3.3, 17.5));
  g.add(box(3.0, 1.6, 0.2, mat(0x27364a), 19, 1.2, 15.8));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), 19 + i * 0.8, 1.4, 15.75));
  // two fabric waiting canopies beside the queue railings
  for (const sx of [-1, 1]) {
    const cx = sx * 11.5;
    for (const ox of [-1.5, 1.5]) for (const oz of [-1.2, 1.2]) {
      g.add(cyl(0.07, 0.09, 2.6, 5, mat(0x8a9096), cx + ox, 0.4, 15.4 + oz));
    }
    const roof = box(3.8, 0.22, 3.2, mat(sx > 0 ? 0xc33127 : 0x2f6a58), cx, 3.0, 15.4);
    roof.rotation.z = sx * -0.06;
    g.add(roof);
    g.add(box(3.9, 0.12, 0.16, mat(0xf3efe2), cx, 3.22, 15.4));
  }
  // queue railings in front of the ticket arch
  for (const rz of [16.2, 14.7]) {
    for (let k = -5; k <= 5; k++) g.add(cyl(0.08, 0.08, 1.0, 5, mat(0xc9d1d8), k * 1.1, 0.4, rz));
    g.add(box(11.4, 0.09, 0.09, mat(0xc9d1d8), 0, 1.35, rz));
  }
  // riverside boardwalk on the east side with stone rails and lamps
  g.add(box(10, 0.4, 50, mat(0xd9d0bd), 37.5, 0, 0));
  g.add(box(2.4, 0.22, 22, mat(0xcfc7b6), 31.8, 0.2, 0));
  railing(g, 0.8, 49, 0.4, 42.4, 0, 0.95, WHITE, 2.2);
  for (const bz of [-20, -10, 0, 10, 20]) {
    g.add(cyl(0.14, 0.22, 5.0, 8, mat(INK), 40.8, 0.4, bz));
    g.add(sphere(0.42, mat(GOLD, { emissive: 0x8a6a1e }), 40.8, 5.7, bz, 8, 6));
  }
  for (const bz of [-15, -5, 5, 15]) {
    g.add(box(2.8, 0.18, 0.8, mat(WOOD), 36.6, 0.62, bz));
    for (const lx of [-1.1, 1.1]) g.add(box(0.16, 0.48, 0.7, mat(INK), 36.6 + lx, 0.4, bz));
  }
  // south entrance gateway with name sign and flags
  g.add(box(28, 0.3, 8, mat(0xd9d0bd), 0, 0, 33));
  for (const sx of [-1, 1]) {
    g.add(box(2.4, 8.4, 2.4, mat(0xf3efe3), sx * 9.2, 0.35, 33));
    g.add(box(2.8, 1.2, 2.8, mat(0xd6cfc0), sx * 9.2, 0.35, 33));
    g.add(box(2.8, 0.55, 2.8, mat(0xd6cfc0), sx * 9.2, 8.2, 33));
    g.add(sphere(0.4, mat(GOLD, { emissive: 0x8a6a1e }), sx * 9.2, 9.15, 33, 8, 6));
    g.add(box(3.6, 2.2, 0.08, mat(RED), sx * 9.2 + 1.85, 11.2, 33));
    g.add(cyl(0.08, 0.12, 10.0, 6, mat(0xbfc6cc), sx * 9.2, 1.55, 33));
  }
  g.add(box(20.6, 1.5, 2.6, mat(0xece6d8), 0, 8.3, 33));
  g.add(box(11.5, 1.7, 0.3, mat(0x27364a), 0, 8.2, 34.35));
  for (let i = -2; i <= 2; i++) g.add(box(1.15, 1.05, 0.36, mat(GOLD), i * 2.05, 8.5, 34.4));
  // vertical red banners on the gateway pylons and extra flower beds
  for (const sx of [-1, 1]) {
    g.add(box(1.5, 3.6, 0.12, mat(RED), sx * 9.2, 2.9, 34.28));
    for (let k = 0; k < 3; k++) g.add(box(0.85, 0.62, 0.16, mat(GOLD), sx * 9.2, 3.55 + k * 0.92, 34.3));
    g.add(box(3.4, 0.55, 2.0, mat(0xbdb4a0), sx * 14.5, 0.35, 30.5));
    g.add(box(3.0, 0.45, 1.6, mat(0x557a4d), sx * 14.5, 0.9, 30.5));
    g.add(sphere(0.34, mat(RED), sx * 14.5 - 0.5, 1.5, 30.5, 5, 4));
    g.add(sphere(0.34, mat(GOLD), sx * 14.5 + 0.5, 1.5, 30.5, 5, 4));
  }
  for (const sx of [-1, 1]) {
    g.add(box(3.2, 0.55, 2.2, mat(0xbdb4a0), sx * 5.6, 0.35, 29.5));
    g.add(box(2.8, 0.45, 1.8, mat(0x557a4d), sx * 5.6, 0.9, 29.5));
    g.add(sphere(0.36, mat(RED), sx * 5.6 - 0.6, 1.5, 29.5, 6, 4));
    g.add(sphere(0.36, mat(GOLD), sx * 5.6 + 0.6, 1.5, 29.5, 6, 4));
  }
  // warm ground lights around the plaza edge and floodlights at the footings
  const plazaGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.85 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + Math.PI / 20;
    g.add(sphere(0.22, plazaGlow, Math.cos(a) * 28.8, 0.62, Math.sin(a) * 28.8, 6, 4));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(box(0.7, 0.5, 0.7, mat(0x3a4249), sx * 18, 1.7, sz * 5.2));
    g.add(sphere(0.26, sz > 0 ? bulbWarm : bulbWhite, sx * 18, 2.32, sz * 5.2, 6, 4));
  }
  for (const sz of [-7.7, 7.7]) g.add(sphere(0.36, bulbRed, 0, HUB_Y, sz, 6, 4));
  const hubRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.28, 5, 24), mat(0xc9d1d8));
  hubRing.position.set(0, HUB_Y, 0);
  g.add(hubRing);

  // A-frame supports either side of the wheel plane with concrete footings and ties
  const steel = mat(0xc9d1d8);
  for (const sz of [-5.2, 5.2]) {
    for (const sx of [-1, 1]) {
      g.add(beam(new THREE.Vector3(sx * 18, 1.4, sz), new THREE.Vector3(0, HUB_Y, sz), 1.0, 8, steel));
      g.add(box(4.6, 1.3, 4.0, mat(0xbfb7a6), sx * 18, 0.4, sz));
    }
    for (const y of [26, 52, 66]) {
      const half = 18 * (1 - y / HUB_Y);
      g.add(beam(new THREE.Vector3(-half, y, sz), new THREE.Vector3(half, y, sz), 0.45, 6, steel));
    }
    g.add(beam(new THREE.Vector3(-18, 1.4, sz), new THREE.Vector3(18, 1.4, sz), 0.5, 6, steel));
    // X bracing between the two legs of each A-frame
    const y1 = 28;
    const y2 = 44;
    const h1 = 18 * (1 - y1 / HUB_Y);
    const h2 = 18 * (1 - y2 / HUB_Y);
    for (const sx of [-1, 1]) {
      g.add(beam(new THREE.Vector3(sx * h1, y1, sz), new THREE.Vector3(-sx * h2, y2, sz), 0.26, 5, steel));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(beam(new THREE.Vector3(sx * 18, 1.4, -5.2), new THREE.Vector3(sx * 18, 1.4, 5.2), 0.5, 6, steel));
    g.add(beam(new THREE.Vector3(sx * 12.8, 31, -5.2), new THREE.Vector3(sx * 12.8, 31, 5.2), 0.36, 6, steel));
    const h52 = 18 * (1 - 52 / HUB_Y);
    g.add(beam(new THREE.Vector3(sx * h52, 52, -5.2), new THREE.Vector3(sx * h52, 52, 5.2), 0.3, 6, steel));
  }
  for (const sx of [-9, 9]) g.add(box(3.2, 1.2, 14, mat(0xb9b2a2), sx, 0.4, 0));
  const hub = cyl(4.4, 4.4, 14, 16, mat(0x5c646c), 0, 0, 0);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(0, HUB_Y, 0);
  g.add(hub);
  for (const sz of [-7.2, 7.2]) {
    const cap = cyl(3.1, 3.1, 0.7, 16, mat(RED), 0, 0, 0);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, HUB_Y, sz);
    g.add(cap);
    const hStar = new THREE.Mesh(starGeometry(1.7, 0.7, 0.16), mat(GOLD));
    hStar.position.set(0, HUB_Y, sz + (sz > 0 ? 0.4 : -0.4));
    if (sz < 0) hStar.rotation.y = Math.PI;
    g.add(hStar);
  }

  // rotating wheel (engine spins wheel.rotation.z)
  const wheel = new THREE.Group();
  wheel.name = 'ferrisWheel';
  wheel.position.set(0, HUB_Y, 0);
  wheel.userData.dynamic = true;
  const rimMat = mat(0xdde4ea);
  for (const zz of [-2.4, 2.4]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 1.05, 6, 72), rimMat);
    rim.position.z = zz;
    wheel.add(rim);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.87, 0.55, 5, 64), rimMat);
    inner.position.z = zz * 0.55;
    wheel.add(inner);
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, -2.4),
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 2.4), 0.26, 5, rimMat,
    ));
    wheel.add(beam(
      new THREE.Vector3(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, -1.3),
      new THREE.Vector3(Math.cos(a + 0.09) * R, Math.sin(a + 0.09) * R, 2.4), 0.1, 4, mat(0xc2ccd4),
    ));
  }
  const spokeMat = mat(0xd0d8e0);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    wheel.add(beam(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0), 0.14, 4, spokeMat,
    ));
    // warm LED dots along the spokes, every third spoke in white
    const spokeBulb = i % 3 === 0 ? bulbWhite : bulbWarm;
    for (const rr of [0.28, 0.5, 0.72]) {
      wheel.add(sphere(0.26, spokeBulb, Math.cos(a) * R * rr, Math.sin(a) * R * rr, 2.7, 5, 4));
    }
  }
  // outer rim LEDs (two faces, alternating warm white and red)
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const mat0 = i % 6 === 0 ? bulbRed : i % 2 === 0 ? bulbWhite : bulbWarm;
    for (const zz of [3.05, -3.05]) {
      wheel.add(sphere(0.46, mat0, Math.cos(a) * R, Math.sin(a) * R, zz, 6, 4));
    }
    if (i % 2 === 0) {
      wheel.add(sphere(0.34, bulbWhite, Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87, 1.6, 5, 4));
    }
  }
  // hub light ring
  for (const zz of [7.65, -7.65]) {
    const lr = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.22, 5, 24), bulbWarm);
    lr.position.z = zz;
    wheel.add(lr);
  }
  const cabinColors = [RED, GOLD, 0xf1ece0, JADE];
  const cabinGlow = [0x7a2a20, 0x6a5216, 0x4a4a3a, 0x1c4a42];
  const cabinMats = cabinColors.map((c, i) => mat(c, { emissive: cabinGlow[i], emissiveIntensity: 0.55 }));
  const cabinGlassMat = mat(GLASS_PALE, { emissive: 0x3a5668, emissiveIntensity: 0.6 });
  const cabinTrimMat = mat(0x3a4249);
  const cabinPostMat = mat(0x5c646c);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const cx = Math.cos(a) * R;
    const cy = Math.sin(a) * R;
    const cabin = new THREE.Group();
    cabin.add(box(4.8, 4.4, 4.2, cabinMats[i % cabinColors.length], 0, -2.2, 0));
    cabin.add(box(4.9, 1.6, 4.3, cabinGlassMat, 0, -1.2, 0));
    // side window strips and corner posts
    for (const sx of [-1, 1]) cabin.add(box(0.14, 1.3, 2.8, cabinGlassMat, sx * 2.47, -1.05, 0));
    for (const sx of [-2.35, 2.35]) for (const sz of [-2.0, 2.0]) {
      cabin.add(box(0.2, 3.1, 0.2, cabinPostMat, sx, -1.7, sz));
    }
    cabin.add(box(5.0, 0.35, 4.4, cabinTrimMat, 0, 2.2, 0));
    cabin.add(box(0.4, 0.9, 0.4, cabinPostMat, 0, 2.55, 0));
    cabin.add(sphere(0.38, bulbWarm, 0, 2.35, 2.25, 6, 4));
    cabin.add(sphere(0.32, bulbWarm, 0, 2.35, -2.25, 6, 4));
    cabin.position.set(cx, cy, 0);
    wheel.add(cabin);
  }
  g.add(wheel);
  g.userData.wheel = wheel;

  // plaza flower urns, benches, info boards and boardwalk railing lights
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const ux = Math.cos(a) * 23.5;
    const uz = Math.sin(a) * 23.5;
    g.add(box(2.0, 0.45, 2.0, mat(0xbdb4a0), ux, 0.42, uz));
    g.add(cyl(0.72, 0.52, 0.9, 10, mat(0xd9d0bd), ux, 0.85, uz));
    g.add(sphere(0.66, mat(0x557a4d), ux, 1.9, uz, 6, 5));
    g.add(sphere(0.26, mat(k % 2 ? GOLD : RED), ux + 0.18, 2.4, uz, 5, 4));
  }
  for (const a of [0.55, Math.PI - 0.55, Math.PI + 0.55, 2 * Math.PI - 0.55]) {
    const bx = Math.cos(a) * 20.5;
    const bz = Math.sin(a) * 20.5;
    const bench = new THREE.Group();
    bench.add(box(2.8, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(2.8, 0.66, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.15, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.15, 0, 0));
    bench.position.set(bx, 0.42, bz);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  for (const sx of [-1, 1]) {
    g.add(box(2.8, 1.5, 0.2, mat(0x27364a), sx * 4.4, 1.7, 31.5));
    for (const k of [-0.75, 0.75]) g.add(box(0.72, 0.6, 0.24, mat(GOLD), sx * 4.4 + k, 2.15, 31.52));
    for (const k of [-1.1, 1.1]) g.add(box(0.16, 1.7, 0.16, mat(0x4a4f55), sx * 4.4 + k, 0.35, 31.5));
  }
  for (let i = 0; i < 12; i++) {
    g.add(sphere(0.16, mat(0xffe6a8, { emissive: 0xd9a94e }), 42.4, 1.55, -22 + i * 4, 5, 4));
  }
  // roof flags on the terminal ends
  for (const sx of [-1, 1]) {
    g.add(cyl(0.08, 0.14, 6.5, 6, mat(0xbfc6cc), sx * 15.5, 7.5, 26.5));
    g.add(box(3.0, 1.9, 0.08, mat(RED), sx * 15.5 + 1.55, 12.4, 26.5));
  }
  // plaza lamp posts, trees, and standing 南昌之星 sign
  g.add(box(7.2, 1.8, 0.4, mat(0x27364a), 13, 0.4, 20.5));
  for (let i = -1; i <= 1; i++) g.add(box(1.4, 1.05, 0.45, mat(GOLD), 13 + i * 2.0, 0.8, 20.53));
  g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), 10.2, 0.4, 20.5));
  g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), 15.8, 0.4, 20.5));
  for (const [tx, tz] of [[-24, 8], [24, 8], [-26, -8], [26, -8], [-12, 27], [12, 27], [-26, 18], [26, 18]] as [number, number][]) {
    tree(g, tx, tz, 0.82, 0.4);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
    const lx = Math.cos(a) * 28.5;
    const lz = Math.sin(a) * 28.5;
    g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), lx, 0.4, lz));
    g.add(sphere(0.48, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.2, lz, 8, 6));
  }
  return g;
}

