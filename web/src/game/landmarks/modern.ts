import * as THREE from 'three';
import { INK, RED, GOLD, GRANITE, GRANITE_DARK, WOOD, BRONZE, mat, box, cyl, sphere, stairs, lantern, hipRoof, starGeometry, tree, curtainWall } from './shared';

export function greenland303(): THREE.Group {
  const g = new THREE.Group();
  const crownGlow = mat(0xffe2a0, { emissive: 0xd9a94e, emissiveIntensity: 0.85 });
  const shaftGlow = mat(0xfff0c8, { emissive: 0xb98a3a, emissiveIntensity: 0.5 });
  g.add(box(88, 0.4, 58, mat(0xdcd4c3), 0, 0, 0));
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      g.add(box(4, 0.3, 14, mat(0x6f8f5d), sx * (24 + i * 9), 0.4, -16));
    }
  }
  // shared podium mall (4-storey glass base with stone piers, floor bands and roof garden)
  g.add(box(64, 18, 44, curtainWall(15, 4, 1), 0, 0.4, -2));
  for (let i = -4; i <= 4; i++) {
    g.add(box(1.8, 18.2, 1.6, mat(0xd6cebb), i * 7.2, 0.4, 19.6));
  }
  for (let i = 0; i < 8; i++) {
    g.add(box(0.36, 18.0, 1.0, mat(0xb9a98c), -25.2 + i * 7.2, 0.4, 20.05));
  }
  for (const by of [5.0, 9.4, 13.8]) {
    g.add(box(64.4, 0.5, 0.6, mat(0xbdb4a2), 0, by, 20.1));
    g.add(box(0.6, 0.5, 44.4, mat(0xbdb4a2), -32.05, by, -2));
    g.add(box(0.6, 0.5, 44.4, mat(0xbdb4a2), 32.05, by, -2));
  }
  g.add(box(66, 1.1, 46, mat(0xbdb4a2), 0, 18.4, -2));
  g.add(box(60, 0.8, 40, mat(0x8e9aa2), 0, 19.5, -2));
  // podium roof parapet
  g.add(box(66, 0.6, 0.4, mat(0xc6c0b2), 0, 19.5, 20.9));
  g.add(box(0.4, 0.6, 45, mat(0xc6c0b2), -32.7, 19.5, -2));
  g.add(box(0.4, 0.6, 45, mat(0xc6c0b2), 32.7, 19.5, -2));
  // podium roof gardens and glass skylights
  for (const sx of [-1, 1]) {
    g.add(box(10, 0.55, 32, mat(0x557a4d), sx * 24.5, 19.5, -2));
    g.add(box(22, 0.45, 6.5, curtainWall(4, 1, 0), sx * 10.8, 20.3, 6));
    for (const bz of [-12, -2, 8]) {
      g.add(sphere(1.1, mat(0x4f7449), sx * 24.5, 20.8, bz, 6, 5));
    }
  }
  // entrance canopy and jade sign
  g.add(box(26, 1.0, 7, mat(GOLD), 0, 8.2, 22.6));
  g.add(box(26.2, 0.16, 0.22, crownGlow, 0, 8.06, 26.15));
  for (const sx of [-1, 1]) g.add(box(0.22, 0.16, 6.6, crownGlow, sx * 13.08, 8.06, 22.6));
  g.add(box(20, 4.4, 0.4, mat(0x2f4f63), 0, 2.6, 20.05));
  g.add(box(11, 2.2, 0.4, mat(0x27364a), 0, 12.4, 20.3));
  for (let i = -2; i <= 2; i++) g.add(box(0.9, 1.1, 0.45, mat(GOLD), i * 1.9, 12.9, 20.34));
  g.add(box(18, 1.5, 0.3, mat(0x27364a), 0, 6.1, 19.75));
  for (let i = -3; i <= 3; i++) g.add(box(1.2, 0.85, 0.36, mat(0xffe2a0, { emissive: 0xd9a94e }), i * 2.1, 6.42, 19.72));
  stairs(g, 24, 4, 0xd9d0be, 0, 0.4, 2.0, 24.5, 1, 0.8);
  // podium shop sign boxes, red entrance carpet and canopy downlights
  for (const sx of [-1, 1]) {
    g.add(box(7.2, 1.4, 0.22, mat(0xd6cebb), sx * 19.5, 3.82, 20.3));
    g.add(box(6.4, 1.3, 0.3, mat(0x27364a), sx * 19.5, 3.9, 20.38));
    for (let k = -1; k <= 1; k++) g.add(box(1.1, 0.75, 0.34, mat(sx > 0 ? 0xffe2a0 : GOLD), sx * 19.5 + k * 1.7, 4.15, 20.4));
  }
  g.add(box(8, 0.05, 4.2, mat(0x9c3a2c), 0, 2.0, 22.3));
  for (let k = -2; k <= 2; k++) g.add(sphere(0.22, crownGlow, k * 4.5, 8.0, 24.5, 6, 4));

  // two 303 m towers (real Greenland Central Plaza: 303 m, 59 floors)
  for (const sx of [-1, 1]) {
    const tx = sx * 15.2;
    const glass = curtainWall(8, 60, 0);
    const tz = -2;
    // shaft (19 m square floor plate, 12 m apart so the twin silhouette reads)
    g.add(box(19, 239.6, 19, glass, tx, 18.4, tz));
    // glazed lobby collar at podium-roof level
    g.add(box(21.2, 2.4, 21.2, curtainWall(8, 1, 1), tx, 20.3, tz));
    g.add(box(22, 0.5, 22, mat(0xc6d0d6), tx, 22.7, tz));
    // corner + face fins
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(1.2, 239.6, 1.2, mat(0xb9c4cc), tx + fx * 9.0, 18.4, tz + fz * 9.0));
    }
    for (const fx of [-1, 1]) for (const off of [-4.4, 0, 4.4]) {
      g.add(box(0.5, 239.6, 0.65, mat(0xb9c4cc), tx + fx * 9.3, 18.4, tz + off));
      g.add(box(0.65, 239.6, 0.5, mat(0xb9c4cc), tx + off, 18.4, tz + fx * 9.3));
    }
    // horizontal spandrel bands and full-height corner LED strips
    for (const by of [34, 48, 104, 118, 164, 178, 214, 228]) {
      g.add(box(19.3, 0.9, 19.3, mat(0xa6b4bd), tx, by, tz));
    }
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(0.18, 212, 0.18, shaftGlow, tx + fx * 9.56, 21, tz + fz * 9.56));
    }
    // sky lobby / mechanical bands
    for (const by of [78, 140, 198, 246]) {
      g.add(box(20.2, 2.6, 20.2, mat(0xc6d0d6), tx, by, tz));
    }
    // stepped crown with warm LED edge light strips
    const crowns: [number, number, number][] = [[16.8, 9, 258], [14.0, 8, 267.8], [10.8, 7.2, 276.6]];
    for (const [cw, ch, cy] of crowns) {
      g.add(box(cw, ch, cw, curtainWall(Math.round(cw / 2.4), Math.max(2, Math.round(ch / 3)), 1), tx, cy, tz));
      for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
        g.add(box(0.5, ch, 0.5, crownGlow, tx + fx * (cw / 2 - 0.1), cy, tz + fz * (cw / 2 - 0.1)));
      }
      for (const fz of [-1, 1]) {
        g.add(box(cw, 0.28, 0.24, crownGlow, tx, cy + ch - 0.28, tz + fz * (cw / 2 - 0.1)));
        g.add(box(0.24, 0.28, cw, crownGlow, tx + fz * (cw / 2 - 0.1), cy + ch - 0.28, tz));
      }
      g.add(box(cw + 0.8, 0.8, cw + 0.8, mat(0xc6d0d6), tx, cy - 0.4, tz));
    }
    g.add(box(11.6, 0.9, 11.6, mat(0xc6d0d6), tx, 283.8, tz));
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(cyl(0.06, 0.18, 4.2, 5, mat(0xb9c4cc), tx + fx * 4.4, 284.7, tz + fz * 4.4));
      g.add(sphere(0.16, crownGlow, tx + fx * 4.4, 289.0, tz + fz * 4.4, 5, 4));
    }
    // illuminated vertical logo blocks on the front facade
    g.add(box(1.9, 10.8, 0.28, mat(0x27364a), tx, 58, tz + 9.78));
    for (let k = 0; k < 5; k++) g.add(box(1.15, 1.6, 0.32, shaftGlow, tx, 59.3 + k * 1.95, tz + 9.8));
    // vertical warm strips on the upper shaft corners
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      g.add(box(0.34, 26, 0.34, shaftGlow, tx + fx * 9.3, 232, tz + fz * 9.3));
    }
    // mast and lit beacon to 303 m
    g.add(box(3.0, 5.0, 3.0, mat(0xb9c4cc), tx, 284.7, tz));
    g.add(cyl(0.22, 0.95, 13.3, 6, mat(0xd2dae0), tx, 289.7, tz));
    g.add(sphere(0.65, mat(RED, { emissive: 0x8c1f14 }), tx, 303.0, tz, 8, 6));
  }
  // plaza paving lines, bollards, planters, lamp posts and trees
  for (let i = -3; i <= 3; i++) g.add(box(0.2, 0.04, 54, mat(0xcdc5b5), i * 11, 0.4, 0));
  for (const pz of [-21, -6, 9, 22]) g.add(box(86, 0.04, 0.2, mat(0xcdc5b5), 0, 0.4, pz));
  for (let i = -5; i <= 5; i++) {
    if (Math.abs(i) === 2) continue;
    g.add(cyl(0.22, 0.28, 0.95, 8, mat(0xb9b09c), i * 6, 0.4, 28.6));
    g.add(sphere(0.22, crownGlow, i * 6, 1.55, 28.6, 6, 4));
  }
  for (const sx of [-1, 1]) {
    for (const pz of [-14, 0, 14]) {
      g.add(box(4.6, 0.55, 8.5, mat(0xbdb4a0), sx * 39, 0.4, pz));
      g.add(box(4.0, 0.5, 7.8, mat(0x557a4d), sx * 39, 0.85, pz));
      for (let k = -2; k <= 2; k++) g.add(sphere(0.36, mat(k % 2 ? GOLD : RED), sx * 39, 1.5, pz + k * 1.5, 6, 4));
    }
    // reflecting pools, twin flagpoles and benches beside the entrance stairs
    g.add(box(10.2, 0.42, 4.4, mat(0xd9d0bd), sx * 23, 0.4, 26));
    g.add(box(9.4, 0.18, 3.6, mat(0x6fa6c8), sx * 23, 0.68, 26));
    for (const px of [14.2, 15.8]) {
      g.add(cyl(0.1, 0.16, 9.0, 6, mat(0xbfc6cc), sx * px, 0.4, 27.2));
      g.add(box(3.2, 1.7, 0.08, mat(RED), sx * px + 1.55 * sx, 6.2, 27.2));
    }
    for (const pz of [8, 19]) {
      g.add(box(3.0, 0.18, 0.9, mat(WOOD), sx * 31, 0.95, pz));
      for (const lx of [-1.2, 1.2]) g.add(box(0.16, 0.55, 0.75, mat(INK), sx * 31 + lx, 0.4, pz));
    }
  }
  for (const lx of [-36, -28, -20, 20, 28, 36]) {
    g.add(cyl(0.16, 0.24, 4.8, 8, mat(INK), lx, 0.4, 19));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.5, 19, 8, 6));
    if (Math.abs(lx) <= 30) {
      g.add(box(0.72, 2.4, 0.12, mat(RED), lx + 0.55, 3.3, 19));
      g.add(box(0.46, 0.6, 0.16, mat(GOLD), lx + 0.55, 4.9, 19));
    }
  }
  // bronze urns flanking the entrance stairs
  for (const sx of [-1, 1]) {
    g.add(box(1.6, 1.0, 1.6, mat(0xbfb7a6), sx * 14.8, 0.4, 26.5));
    g.add(cyl(0.62, 0.42, 0.9, 10, mat(GOLD), sx * 14.8, 1.4, 26.5));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x8a6a1e }), sx * 14.8, 2.3, 26.5, 8, 6));
  }
  for (const [tx, tz] of [[-34, 25], [-26, 25], [26, 25], [34, 25], [-42, 25], [42, 25],
    [-42, -25], [42, -25], [-20, 27], [20, 27]] as [number, number][]) {
    tree(g, tx, tz, 0.8, 0.4);
  }
  return g;
}

export function jxMuseum(): THREE.Group {
  const g = new THREE.Group();
  // 江西省博物馆新馆“赣地宝盒”：约 62×38 m 方盒体量、主体高约 25 m，
  // 米白竖向格栅立面、嵌在上部的深色玻璃盒子、深色退台基座与广场青铜鼎。
  const CREAM = 0xe9e4d8;
  const FIN = 0xf2eee2;
  const DARK = 0x3c4248;

  // plaza and raised dark podium
  g.add(box(88, 0.35, 64, mat(0xd6d0c4), 0, 0, 0));
  for (let i = -4; i <= 4; i++) g.add(box(0.18, 0.03, 62, mat(0xcbc4b7), i * 9.5, 0.355, 0));
  for (let j = -3; j <= 3; j++) g.add(box(86, 0.03, 0.18, mat(0xcbc4b7), 0, 0.355, j * 9.5));
  g.add(box(76, 0.3, 54, mat(0xcfc8ba), 0, 0.35, -2));
  g.add(box(70, 4.8, 46, mat(DARK), 0, 0.65, -4));
  // twin reflecting pools flanking the front stairs
  for (const sx of [-1, 1]) {
    g.add(box(13.6, 0.42, 4.9, mat(0xd9d0bd), sx * 23, 0.35, 27.5));
    g.add(box(12.4, 0.18, 3.7, mat(0x6fa6c8), sx * 23, 0.66, 27.5));
    for (const k of [-1, 0, 1]) g.add(cyl(0.14, 0.2, 0.5, 6, mat(0x5e6468), sx * 23 + k * 3.4, 0.78, 27.5));
    for (const k of [-1, 1]) g.add(sphere(0.2, mat(0xffe6a8, { emissive: 0xd9a94e }), sx * 23 + k * 5.4, 0.95, 27.5, 6, 4));
  }
  // rear service stairs
  stairs(g, 20, 6, 0xcfc8ba, 0, 0.4, 5.45, -26.5, -1, 0.75);
  // podium glazing band and bronze entrance portal
  g.add(box(64, 3.2, 0.4, curtainWall(14, 2, 1), 0, 1.4, 19.1));
  g.add(box(13, 4.4, 1.0, mat(0x6b5a3c), 0, 0.65, 19.6));
  g.add(box(10.5, 3.8, 0.4, mat(0x1f252a), 0, 0.9, 20.15));
  // glazed entrance doors with bronze mullions and lamps
  g.add(box(8.6, 3.2, 0.24, mat(0xa8c8dd, { emissive: 0x3a5668, emissiveIntensity: 0.5 }), 0, 1.15, 20.36));
  for (const mx of [-3.2, -1.6, 0, 1.6, 3.2]) g.add(box(0.22, 3.25, 0.34, mat(0x6b5a3c), mx, 1.1, 20.4));
  g.add(box(8.9, 0.22, 0.36, mat(GOLD), 0, 1.0, 20.42));
  for (const sx of [-1, 1]) {
    g.add(cyl(0.36, 0.42, 4.2, 10, mat(0x6b5a3c), sx * 6.2, 0.65, 20.0));
    g.add(box(1.1, 0.35, 1.1, mat(0x6b5a3c), sx * 6.2, 0.65, 20.0));
    g.add(box(1.1, 0.35, 1.1, mat(0x6b5a3c), sx * 6.2, 4.65, 20.0));
    g.add(sphere(0.28, mat(0xffe6a8, { emissive: 0xd9a94e }), sx * 8.4, 4.1, 19.9, 6, 4));
  }
  g.add(box(13.4, 0.4, 1.4, mat(GOLD), 0, 5.0, 19.7));
  // warm LED strip along the podium top edge
  const edgeGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  g.add(box(70.05, 0.14, 0.2, edgeGlow, 0, 5.12, 19.03));
  g.add(box(0.2, 0.14, 46.05, edgeGlow, -35.03, 5.12, -4));
  g.add(box(0.2, 0.14, 46.05, edgeGlow, 35.03, 5.12, -4));
  // wide front stairs and side flights
  stairs(g, 30, 8, 0xcfc8ba, 0, 0.4, 5.45, 19.0, 1, 0.75);
  stairs(g, 12, 8, 0xcfc8ba, -25, 0.4, 5.45, 19.0, 1, 0.75);
  stairs(g, 12, 8, 0xcfc8ba, 25, 0.4, 5.45, 19.0, 1, 0.75);

  // main "treasure box" volume
  const baseY = 5.45;
  const mw = 62;
  const mh = 25;
  const md = 38;
  const mz = -5;
  g.add(box(mw, mh, md, mat(CREAM), 0, baseY, mz));
  const frontZ = mz + md / 2;
  // stone corner posts framing the box
  for (const sx of [-1, 1]) for (const fz of [-1, 1]) {
    g.add(box(1.0, mh + 0.2, 1.0, mat(0xe2dccd), sx * (mw / 2 - 0.5), baseY, mz + fz * (md / 2 - 0.5)));
  }
  // ground-level glass band wrapping front and sides
  g.add(box(mw - 6, 2.6, 0.35, curtainWall(14, 1, 1), 0, baseY + 0.6, frontZ + 0.16));
  g.add(box(0.35, 2.6, md - 8, curtainWall(12, 1, 1), mw / 2 + 0.16, baseY + 0.6, mz));
  g.add(box(0.35, 2.6, md - 8, curtainWall(12, 1, 1), -mw / 2 - 0.16, baseY + 0.6, mz));
  // horizontal floor-joint bands between the fins and LED wall-wash strips
  for (const by of [5.2, 10.2, 15.2, 20.2]) {
    g.add(box(mw + 0.2, 0.24, 0.42, mat(0xd6d0c2), 0, baseY + by, frontZ + 0.12));
    g.add(box(mw + 0.2, 0.24, 0.42, mat(0xd6d0c2), 0, baseY + by, mz - md / 2 - 0.12));
  }
  const finGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.75 });
  g.add(box(mw - 2, 0.1, 0.16, finGlow, 0, baseY + 0.28, frontZ + 0.38));
  g.add(box(mw + 0.3, 0.1, 0.16, finGlow, 0, baseY + mh + 0.68, frontZ + 0.26));
  g.add(box(0.16, 0.1, md + 0.3, finGlow, -mw / 2 - 0.26, baseY + mh + 0.68, mz));
  g.add(box(0.16, 0.1, md + 0.3, finGlow, mw / 2 + 0.26, baseY + mh + 0.68, mz));
  // vertical fins on all four facades
  for (let i = 0; i <= 48; i++) {
    const fx = -mw / 2 + 0.7 + (i * (mw - 1.4)) / 48;
    g.add(box(0.34, mh - 1.2, 0.62, mat(FIN), fx, baseY + 0.6, frontZ + 0.31));
    g.add(box(0.34, mh - 1.2, 0.62, mat(FIN), fx, baseY + 0.6, mz - md / 2 - 0.31));
  }
  for (let i = 0; i <= 14; i++) {
    const fz = mz - md / 2 + 1.0 + (i * (md - 2.0)) / 14;
    g.add(box(0.62, mh - 1.2, 0.34, mat(FIN), -mw / 2 - 0.31, baseY + 0.6, fz));
    g.add(box(0.62, mh - 1.2, 0.34, mat(FIN), mw / 2 + 0.31, baseY + 0.6, fz));
  }
  // two dark glazed boxes set into the upper facade
  g.add(box(15.2, 8.8, 0.7, mat(0xd8d2c4), -19, baseY + 14.6, frontZ + 0.28));
  g.add(box(13.5, 7.2, 1.2, curtainWall(5, 2, 1), -19, baseY + 15.4, frontZ + 0.55));
  g.add(box(21, 10.1, 0.75, mat(0xd8d2c4), 9, baseY + 13.3, frontZ + 0.3));
  g.add(box(19, 8.4, 1.3, curtainWall(7, 2, 0), 9, baseY + 14.2, frontZ + 0.6));
  // mullions over the glass boxes
  for (const [gx, gw] of [[-19, 13.5], [9, 19]] as [number, number][]) {
    g.add(box(gw + 0.3, 0.22, 1.5, mat(0x2d3338), gx, baseY + 19.0, frontZ + 0.66));
    for (let k = -2; k <= 2; k++) {
      g.add(box(0.16, 8.2, 1.42, mat(0x2d3338), gx + k * (gw / 6), baseY + 14.6, frontZ + 0.62));
    }
  }
  // roof: parapet, frame and glazed inner courtyard (回字中庭), mechanical boxes
  g.add(box(mw + 0.4, 1.0, md + 0.4, mat(0xe0dacb), 0, baseY + mh - 0.2, mz));
  const roofY = baseY + mh + 0.8;
  g.add(box(26, 0.5, 16, mat(0xc9c3b6), 0, roofY, mz - 2));
  g.add(box(22, 0.5, 12, curtainWall(6, 2, 0), 0, roofY + 0.45, mz - 2));
  for (const bz of [-5.6, 5.6]) g.add(box(21, 0.18, 0.3, mat(0x2d3338), 0, roofY + 0.95, mz - 2 + bz));
  for (const bx of [-7.2, -2.4, 2.4, 7.2]) g.add(box(0.3, 0.18, 11, mat(0x2d3338), bx, roofY + 0.95, mz - 2));
  g.add(box(10, 2.2, 6, mat(0xb9b4a6), -18, baseY + mh + 0.6, mz - 8));
  g.add(box(8, 1.8, 5, mat(0xb0ab9d), 17, baseY + mh + 0.6, mz - 8));
  // rooftop photovoltaic arrays on tilted racks above the parapet
  for (const px of [-22, -8, 8, 22]) {
    const panel = box(10.5, 0.16, 5.2, mat(0x2b4d63), px, baseY + mh + 1.1, mz + 8.4);
    panel.rotation.x = -0.26;
    g.add(panel);
    g.add(box(1.2, 0.5, 4.8, mat(0x8f9aa2), px, baseY + mh + 0.78, mz + 8.4));
  }
  // vertical glazed stair cores on both side elevations
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 17, 5, curtainWall(2, 6, 0), sx * (mw / 2 + 0.55), baseY + 3.4, mz - 1));
    for (const fz of [-3.7, 1.7]) g.add(box(0.66, 17.6, 0.32, mat(0x8a6a3a), sx * (mw / 2 + 0.6), baseY + 3.1, mz - 1 + fz));
    for (const fy of [2.9, 20.2]) g.add(box(0.66, 0.32, 5.6, mat(0x8a6a3a), sx * (mw / 2 + 0.6), baseY + fy, mz - 1));
  }
  // museum sign above entrance (six characters)
  g.add(box(18.4, 2.4, 0.5, mat(0x27364a), 0, baseY - 0.2, frontZ + 1.1));
  for (let i = -2.5; i <= 2.5; i += 1) g.add(box(1.8, 1.4, 0.55, mat(GOLD), i * 2.75, baseY + 0.3, frontZ + 1.15));
  // side entrance canopy
  g.add(box(10, 0.35, 5, mat(0x5b5f63), 27, baseY - 0.3, 16.5));
  for (const px of [23.5, 30.5]) g.add(cyl(0.22, 0.26, 4.9, 8, mat(0x5b5f63), px, 0.65, 18.6));

  // bronze relief pylons flanking the front staircase
  for (const sx of [-1, 1]) {
    g.add(box(1.5, 3.8, 1.2, mat(GRANITE_DARK), sx * 16.8, 0.35, 22.5));
    g.add(box(1.1, 2.5, 0.2, mat(0x8a6a3a), sx * 16.8, 1.0, 23.14));
    for (let k = 0; k < 3; k++) g.add(box(0.72, 0.5, 0.24, mat(GOLD), sx * 16.8, 1.3 + k * 0.72, 23.16));
  }
  // bronze ding sculpture on the front plaza (museum emblem)
  const dingZ = 28.5;
  g.add(box(8.6, 0.25, 8.6, mat(0xcfc7b6), 0, 0.35, dingZ));
  g.add(box(6.5, 0.7, 6.5, mat(GRANITE_DARK), 0, 0.35, dingZ));
  for (const a of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
    g.add(cyl(0.34, 0.42, 1.9, 8, mat(BRONZE), Math.cos(a) * 1.5, 1.05, dingZ + Math.sin(a) * 1.5));
    g.add(cyl(0.46, 0.46, 0.22, 8, mat(0x6f5530), Math.cos(a) * 1.5, 1.55, dingZ + Math.sin(a) * 1.5));
  }
  g.add(cyl(2.4, 1.8, 3.0, 12, mat(0x7d6036), 0, 2.55, dingZ));
  // taotie-style band and studs around the belly
  g.add(cyl(2.46, 2.46, 0.5, 12, mat(0x8a6a3a), 0, 3.55, dingZ));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(sphere(0.16, mat(0xd6b46a), Math.cos(a) * 2.48, 4.15, dingZ + Math.sin(a) * 2.48, 5, 4));
  }
  g.add(cyl(2.55, 2.55, 0.35, 12, mat(BRONZE), 0, 5.55, dingZ));
  g.add(cyl(0.95, 1.6, 1.0, 10, mat(0x6f5530), 0, 5.9, dingZ));
  for (const sx of [-2.0, 2.0]) g.add(box(0.4, 1.7, 0.9, mat(BRONZE), sx, 5.85, dingZ));
  // bronze ding caption stele
  g.add(box(1.6, 1.1, 0.28, mat(0x4a4f55), 5.4, 0.9, dingZ + 1.2));
  g.add(box(1.3, 0.26, 0.32, mat(0x27364a), 5.4, 1.35, dingZ + 1.21));
  for (let k = -1; k <= 1; k++) g.add(box(0.24, 0.32, 0.34, mat(GOLD), 5.4 + k * 0.36, 1.62, dingZ + 1.22));
  g.add(cyl(0.12, 0.16, 0.6, 6, mat(0x4a4f55), 5.4, 0.35, dingZ + 1.2));
  // entrance queue stanchions on the podium landing
  for (const qz of [16.2, 17.4]) {
    for (let k = -3; k <= 3; k++) {
      g.add(cyl(0.06, 0.08, 0.95, 6, mat(GOLD), k * 1.9, baseY, qz));
      g.add(sphere(0.11, mat(GOLD), k * 1.9, baseY + 1.05, qz, 6, 4));
    }
    g.add(box(11.4, 0.05, 0.05, mat(0xb23a2c), 0, baseY + 0.72, qz));
  }
  // flagpoles, trees, lamps
  for (const fx of [-32, -27, 27, 32]) {
    g.add(cyl(0.1, 0.16, 12, 6, mat(0xbfc6cc), fx, 0.35, 22));
    g.add(box(4.0, 2.4, 0.08, mat(RED), fx + 2.05, 9.8, 22));
  }
  for (const [tx, tz] of [[-38, 18], [38, 18], [-38, 4], [38, 4], [-24, 30], [24, 30],
    [-41, -14], [41, -14], [-41, 10], [41, 10], [-30, -29], [-10, -29], [10, -29], [30, -29]] as [number, number][]) {
    tree(g, tx, tz, 0.9, 0.35);
  }
  // low hedges along the back and side edges of the plaza with subtle blossom tufts
  g.add(box(62, 0.75, 1.1, mat(0x557a4d), 0, 0.35, -30.2));
  for (let k = -6; k <= 6; k++) {
    const tuft = sphere(0.32, mat(0x4b7d4e), k * 4.8, 1.06, -30.2, 7, 5);
    tuft.scale.set(1.25, 0.55, 1.05);
    g.add(tuft);
    g.add(sphere(0.11, mat(k % 2 ? RED : GOLD), k * 4.8, 1.22, -30.2, 6, 4));
  }
  for (const sx of [-1, 1]) {
    g.add(box(1.1, 0.75, 46, mat(0x557a4d), sx * 42.8, 0.35, -2));
    for (let k = -3; k <= 3; k++) {
      const tuft = sphere(0.32, mat(0x4b7d4e), sx * 42.8, 1.06, -2 + k * 6.2, 7, 5);
      tuft.scale.set(1.05, 0.55, 1.25);
      g.add(tuft);
      g.add(sphere(0.11, mat(k % 2 ? GOLD : RED), sx * 42.8, 1.22, -2 + k * 6.2, 6, 4));
    }
  }
  for (const sx of [-34, 34]) {
    g.add(cyl(0.16, 0.24, 5.2, 8, mat(INK), sx, 0.35, 26));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), sx, 5.9, 26, 8, 6));
  }
  return g;
}

export function jxArtMuseum(): THREE.Group {
  const g = new THREE.Group();
  // 江西省美术馆（原江西省展览馆）：暖黄石材立面、七柱巨型门廊、
  // 两侧方形塔楼与红褐色灯亭、屋顶中央红绸、金色圆盘与红五星。
  const STONE_W = 0xdcc98f;
  const STONE_L = 0xe6d7a6;
  const STONE_D = 0xbfa46c;
  const BROWN = 0x8b3a2c;
  const BROWN_D = 0x6a2a20;
  const SIGN_RED = 0xc33127;

  // plaza paving grid and podium
  g.add(box(84, 0.35, 56, mat(0xd9d1c0), 0, 0, 0));
  for (let i = -6; i <= 6; i++) g.add(box(0.16, 0.03, 54, mat(0xcbc4b6), i * 6, 0.355, 0));
  for (let j = -3; j <= 3; j++) g.add(box(82, 0.03, 0.16, mat(0xcbc4b6), 0, 0.355, j * 7));
  g.add(box(72, 1.4, 34, mat(0xc9c0ad), 0, 0.35, -4));
  stairs(g, 26, 5, GRANITE, 0, 0.35, 1.75, 13.5, 1, 0.9);
  const baseY = 1.75;

  // main building body: warm yellow stone with brown-red plinth
  g.add(box(58, 13.5, 24, mat(STONE_W), 0, baseY, -6));
  g.add(box(58.3, 2.2, 24.3, mat(BROWN), 0, baseY, -6));
  g.add(box(59.2, 0.7, 25.2, mat(STONE_L), 0, baseY + 12.8, -6));
  g.add(box(56, 0.4, 22, mat(0x8f8a7c), 0, baseY + 13.4, -6));
  const frontZ = 6;

  // central portico: seven tall square piers with recessed glazing
  g.add(box(34, 12.0, 0.45, curtainWall(9, 3, 1), 0, baseY + 1.2, frontZ - 2.3));
  for (let i = 0; i < 7; i++) {
    const px = -15 + i * 5;
    g.add(box(1.15, 11.4, 1.8, mat(STONE_L), px, baseY + 0.6, frontZ + 0.7));
    g.add(box(1.5, 0.6, 2.2, mat(STONE_D), px, baseY + 0.1, frontZ + 0.7));
    g.add(box(1.5, 0.55, 2.2, mat(STONE_D), px, baseY + 11.4, frontZ + 0.7));
  }
  // entablature + frieze over the portico
  g.add(box(38, 2.2, 3.4, mat(STONE_W), 0, baseY + 11.9, frontZ + 0.2));
  g.add(box(36, 0.5, 0.3, mat(STONE_D), 0, baseY + 12.3, frontZ + 1.75));
  g.add(box(34, 0.5, 0.34, mat(BROWN), 0, baseY + 12.9, frontZ + 1.7));
  for (let i = -12; i <= 12; i++) g.add(box(0.62, 0.42, 0.42, mat(STONE_L), i * 1.45, baseY + 13.5, frontZ + 1.92));
  // entrance landing with stair balustrades and stone urns
  g.add(box(18, 0.9, 2.2, mat(GRANITE), 0, baseY, frontZ + 2.2));
  stairs(g, 18, 3, GRANITE, 0, baseY, baseY + 0.9, frontZ + 3.2, 1, 0.9);
  for (const sx of [-1, 1]) {
    g.add(box(0.32, 1.0, 3.4, mat(GRANITE), sx * 9.25, 0.35, frontZ + 2.1));
    g.add(box(1.2, 1.1, 1.2, mat(GRANITE_DARK), sx * 9.8, 0.35, frontZ + 3.8));
    g.add(cyl(0.55, 0.4, 0.8, 8, mat(GRANITE), sx * 9.8, 1.45, frontZ + 3.8));
    g.add(sphere(0.55, mat(GOLD, { emissive: 0x8a6a1e }), sx * 9.8, 2.45, frontZ + 3.8, 6, 5));
  }

  // side wings with vertical glazing bays
  for (const sx of [-1, 1]) {
    const wx = sx * 37;
    g.add(box(18, 11.5, 22, mat(STONE_W), wx, baseY, -6));
    g.add(box(18.3, 2.1, 22.3, mat(BROWN), wx, baseY, -6));
    g.add(box(19, 0.6, 23, mat(STONE_L), wx, baseY + 10.9, -6));
    for (let k = 0; k < 3; k++) {
      const gx = wx + (k - 1) * 5.2;
      g.add(box(3.4, 8.2, 0.4, curtainWall(4, 3, 0), gx, baseY + 1.6, -6 + 11.1));
      if (k < 2) g.add(box(0.9, 10.8, 1.0, mat(STONE_L), gx + 2.6, baseY, -6 + 11.3));
    }
  }

  // rooftop flagpoles on the side wings
  for (const sx of [-1, 1]) {
    g.add(cyl(0.1, 0.16, 8.0, 6, mat(0xbfc6cc), sx * 37, baseY + 11.5, -8));
    g.add(box(3.2, 2.0, 0.08, mat(RED), sx * 37 + 1.65, baseY + 17.4, -8));
  }

  // flanking square pylons with red-brown lantern pavilions
  for (const sx of [-1, 1]) {
    const px = sx * 25.5;
    const pz = frontZ - 1.2;
    g.add(box(5.2, 20.5, 5.2, mat(STONE_W), px, baseY, pz));
    g.add(box(5.6, 2.2, 5.6, mat(BROWN), px, baseY, pz));
    g.add(box(5.8, 0.6, 5.8, mat(STONE_L), px, baseY + 19.6, pz));
    // vertical grooves, stone collars and red pennant on the pylon front
    for (const gx of [-1.4, 1.4]) g.add(box(0.35, 17.0, 0.22, mat(STONE_D), px + gx, baseY + 2.4, pz + 2.62));
    for (const cy of [6.8, 12.2, 17.4]) g.add(box(5.5, 0.4, 5.5, mat(STONE_D), px, baseY + cy, pz));
    g.add(box(3.2, 1.1, 0.2, mat(RED), px, baseY + 2.5, pz + 2.63));
    for (let k = -1; k <= 1; k++) g.add(box(0.5, 0.6, 0.24, mat(GOLD), px + k * 0.85, baseY + 2.75, pz + 2.66));
    const pStar = new THREE.Mesh(starGeometry(0.7, 0.3, 0.14), mat(GOLD));
    pStar.position.set(px, baseY + 21.8, pz + 1.86);
    g.add(pStar);
    for (const cx of [-2.0, 2.0]) for (const cz of [-2.0, 2.0]) {
      g.add(box(0.5, 2.8, 0.5, mat(BROWN_D), px + cx, baseY + 20.2, pz + cz));
    }
    g.add(box(3.6, 1.6, 3.6, mat(0x2f383c), px, baseY + 21.0, pz));
    g.add(box(5.8, 0.5, 5.8, mat(BROWN_D), px, baseY + 23.0, pz));
    const cap = hipRoof(6.6, 6.6, 1.5, BROWN, { ridge: false, cornerLift: 0.5, fasciaColor: BROWN_D });
    cap.position.set(px, baseY + 24.2, pz);
    g.add(cap);
    g.add(cyl(0.12, 0.28, 1.8, 6, mat(GOLD), px, baseY + 25.3, pz));
  }

  // roof icon: red banner relief, gold cloud band, gold disc and red star
  const iconY = baseY + 15.6;
  // stone attic under the icon
  g.add(box(36, 1.8, 9, mat(STONE_W), 0, baseY + 13.8, frontZ - 4.5));
  const redParts: [number, number, number][] = [[7.0, 4.6, 8.2], [5.2, 5.4, 12.8], [3.4, 4.0, 16.5]];
  for (const sx of [-1, 1]) {
    for (const [bw, bh, cxAbs] of redParts) {
      g.add(box(bw, bh, 1.2, mat(SIGN_RED), sx * cxAbs, iconY, frontZ - 3.2));
      g.add(box(bw, 0.34, 1.3, mat(BROWN), sx * cxAbs, iconY + bh - 0.2, frontZ - 3.15));
      for (let k = -1; k <= 1; k++) {
        const tipX = sx * cxAbs + k * bw * 0.28;
        g.add(box(0.3, 0.85, 0.32, mat(0xf3efe2), tipX, iconY + bh + 0.1, frontZ - 2.5));
        g.add(cyl(0.02, 0.2, 0.62, 4, mat(0xf3efe2), tipX, iconY + bh + 0.95, frontZ - 2.5));
      }
    }
  }
  for (let i = -6; i <= 6; i++) {
    g.add(sphere(0.78, mat(GOLD), i * 2.0, iconY + 0.75, frontZ - 2.4, 8, 6));
    if (Math.abs(i) <= 5) g.add(sphere(0.5, mat(0xf2c14e), i * 2.0 + 1.0, iconY + 1.4, frontZ - 2.38, 6, 5));
  }
  for (const sx of [-1, 1]) {
    const stalk = box(0.5, 3.2, 0.4, mat(0xe0b03f), sx * 4.4, iconY - 1.4, frontZ - 1.45);
    stalk.rotation.z = sx * -0.3;
    g.add(stalk);
  }
  const discY = iconY + 4.3;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ray = box(0.62, 1.5, 0.4, mat(i % 2 ? 0xf2c14e : 0xe0b03f), Math.cos(a) * 6.55, discY + Math.sin(a) * 6.55 - 0.75, frontZ - 1.55);
    ray.rotation.z = a - Math.PI / 2;
    g.add(ray);
  }
  const disc = cyl(5.6, 5.6, 0.9, 28, mat(GOLD), 0, 0, 0);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(0, discY, frontZ - 1.5);
  g.add(disc);
  const star = new THREE.Mesh(starGeometry(4.3, 1.76, 0.5), mat(SIGN_RED));
  star.position.set(0, discY, frontZ - 0.95);
  g.add(star);
  // plaque and entrance banners
  g.add(box(14, 1.6, 0.3, mat(BROWN_D), 0, baseY + 10.2, frontZ + 1.9));
  for (let i = -2; i <= 2; i++) g.add(box(1.5, 0.85, 0.36, mat(GOLD), i * 2.4, baseY + 10.6, frontZ + 1.95));
  for (const sx of [-1, 1]) g.add(box(2.4, 4.2, 0.18, mat(RED), sx * 9, baseY + 1.0, frontZ + 0.1));
  // forecourt flagpoles and planters
  for (const fx of [-22, 22]) {
    g.add(cyl(0.12, 0.18, 13, 6, mat(0xbfc6cc), fx, 0.35, 18));
    g.add(box(4.2, 2.6, 0.08, mat(RED), fx + 2.15, 10.2, 18));
  }
  for (const [px, pz, pw] of [[-16, 16, 4.2], [16, 16, 4.2], [-31, 20, 5.0], [31, 20, 5.0], [-9, 21, 3.4], [9, 21, 3.4]] as [number, number, number][]) {
    g.add(box(pw, 0.55, 1.8, mat(0xb9b09c), px, 0.35, pz));
    g.add(box(pw - 0.4, 0.5, 1.4, mat(0x557a4d), px, 0.9, pz));
    for (let k = -1; k <= 1; k++) g.add(sphere(0.28, mat(k % 2 ? RED : GOLD), px + k * (pw * 0.24), 1.45, pz, 6, 4));
  }
  for (const [lx, lz] of [[-19, 22], [19, 22], [-38, 15], [38, 15]] as [number, number][]) {
    g.add(cyl(0.16, 0.24, 5.0, 8, mat(INK), lx, 0.35, lz));
    g.add(sphere(0.46, mat(GOLD, { emissive: 0x8a6a1e }), lx, 5.65, lz, 8, 6));
  }
  for (const [tx, tz] of [[-31, 11], [31, 11], [-39, 4], [39, 4]] as [number, number][]) {
    tree(g, tx, tz, 0.9, 0.35);
  }
  return g;
}

