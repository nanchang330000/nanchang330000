import * as THREE from 'three';
import { INK, RED, GOLD, STONE, GRANITE, GRANITE_DARK, ROOF_GREEN_DARK, ROOF_TILE_DARK, WOOD, WOOD_DARK, BRONZE, DARK_GLASS, mat, roofMat, box, cyl, sphere, beam, stairs, railing, lantern, hipRoof, radialRoof, gableRoof, tree } from './shared';

export function wanshougong(): THREE.Group {
  const g = new THREE.Group();
  // 万寿宫历史文化街区：赣派马头墙、青砖白墙、灰瓦、木店面红灯笼，北端红柱铁柱万寿宫大殿，南端牌坊。
  const WALL = 0xebe5d7;
  const BRICK = 0x9c9a92;
  const TILE = 0x3f4a4c;
  const TILE_DARK = 0x2b3436;
  const WOOD = 0x6f4a2e;
  const WOOD_DARK = 0x4a2a20;
  const RED = 0xc23a28;

  // paving, main lane (north-south) and cross lane
  g.add(box(96, 0.3, 80, mat(0xc8c0b0), 0, 0, 0));
  g.add(box(9, 0.09, 74, mat(0xd9d2c2), 0, 0.3, 1));
  g.add(box(76, 0.09, 7, mat(0xd9d2c2), 0, 0.3, 6));
  for (let i = 0; i < 18; i++) g.add(box(8.6, 0.04, 0.2, mat(0xb7ae9b), 0, 0.39, -34 + i * 4.2));

  // stepped gable walls (马头墙) at both ends of a ridge
  const steppedGables = (
    cx: number, cz: number, fw: number, fd: number, bodyTop: number, wallColor: number,
  ): void => {
    const ridgeAlongX = fw >= fd;
    const across = ridgeAlongX ? fd : fw;
    const steps: [number, number, number][] = [
      [across, 1.35, 0], [across * 0.72, 1.85, 0.28], [across * 0.44, 2.45, 0.28],
    ];
    for (const end of [-1, 1]) {
      for (const [sw, sh, inset] of steps) {
        if (ridgeAlongX) {
          const wy = bodyTop - 0.5 + inset;
          g.add(box(0.42, sh + 0.5, sw, mat(wallColor), cx + end * (fw / 2 - 0.21), wy, cz));
          g.add(box(0.62, 0.26, sw + 0.5, mat(TILE_DARK), cx + end * (fw / 2 - 0.21), wy + sh + 0.5, cz));
        } else {
          const wy = bodyTop - 0.5 + inset;
          g.add(box(sw, sh + 0.5, 0.42, mat(wallColor), cx, wy, cz + end * (fd / 2 - 0.21)));
          g.add(box(sw + 0.5, 0.26, 0.62, mat(TILE_DARK), cx, wy + sh + 0.5, cz + end * (fd / 2 - 0.21)));
        }
      }
    }
  };

  type Face = '+x' | '-x' | '+z' | '-z';
  const shop = (
    cx: number, cz: number, fw: number, fd: number, floors: number, face: Face,
    brick = false, signColor = RED,
  ): void => {
    const groundH = 4.0;
    const floorH = 3.1;
    const bodyH = groundH + (floors - 1) * floorH + 0.5;
    const wallColor = brick ? BRICK : WALL;
    const y0 = 0.3;
    const top = y0 + bodyH;
    // body + grey brick wainscot
    g.add(box(fw, bodyH, fd, mat(wallColor), cx, y0, cz));
    g.add(box(fw + 0.12, 1.1, fd + 0.12, mat(0x8c8a83), cx, y0, cz));
    // gable roof: ridge runs along the longer footprint dimension
    const roofH = Math.min(2.6, Math.min(fw, fd) * 0.34);
    const roof = gableRoof(fw, fd, roofH, TILE);
    roof.position.set(cx, top - 0.15, cz);
    g.add(roof);
    if (floors >= 2) {
      const vx = cx + (brick ? 2.4 : -2.4);
      g.add(box(0.9, 1.5, 0.9, mat(0x9c9a92), vx, top + 0.9, cz + 1.4));
      g.add(box(1.2, 0.2, 1.2, mat(TILE_DARK), vx, top + 2.4, cz + 1.4));
    }
    steppedGables(cx, cz, fw, fd, top, brick ? 0xd9d3c5 : WALL);
    // eave overhang on the facade side
    const frontage = face === '+x' || face === '-x' ? fd : fw;
    if (face === '+x') g.add(box(1.4, 0.22, frontage + 0.8, mat(TILE_DARK), cx + fw / 2 + 0.4, top - 0.05, cz));
    else if (face === '-x') g.add(box(1.4, 0.22, frontage + 0.8, mat(TILE_DARK), cx - fw / 2 - 0.4, top - 0.05, cz));
    else if (face === '+z') g.add(box(frontage + 0.8, 0.22, 1.4, mat(TILE_DARK), cx, top - 0.05, cz + fd / 2 + 0.4));
    else g.add(box(frontage + 0.8, 0.22, 1.4, mat(TILE_DARK), cx, top - 0.05, cz - fd / 2 - 0.4));

    // facade details on the street side
    const hx = fw / 2;
    const hz = fd / 2;
    const bays = Math.max(2, Math.round(frontage / 4.2));
    const bw = (frontage - 1.2) / bays;
    const shopBox = (u: number, y: number, w: number, h: number, out: number, color: number, thick = 0.3): void => {
      if (face === '+x') g.add(box(thick, h, w, mat(color), cx + hx + out, y, cz + u));
      else if (face === '-x') g.add(box(thick, h, w, mat(color), cx - hx - out, y, cz + u));
      else if (face === '+z') g.add(box(w, h, thick, mat(color), cx + u, y, cz + hz + out));
      else g.add(box(w, h, thick, mat(color), cx + u, y, cz - hz - out));
    };
    for (let b = 0; b < bays; b++) {
      const u = -frontage / 2 + 0.6 + bw * (b + 0.5);
      // recessed timber shopfront
      shopBox(u, y0 + 0.25, bw - 0.35, 3.0, 0.04, WOOD_DARK);
      shopBox(u, y0 + 0.55, bw - 0.9, 2.1, 0.1, b % 2 ? 0x7a5a3a : 0x3a3430);
      shopBox(u - bw * 0.18, y0 + 1.3, 0.9, 0.6, 0.14, 0xd9a94e);
      // sign board with glyph blocks above the shopfront
      shopBox(u, groundH - 0.85, bw - 0.5, 0.75, 0.16, b % 2 ? signColor : 0x2f6a58);
      for (let k = -1; k <= 1; k++) shopBox(u + k * 0.75, groundH - 0.68, 0.34, 0.38, 0.22, 0xf3ead8);
      // upper-floor windows with timber flower boxes
      for (let f = 1; f < floors; f++) {
        const wy = y0 + groundH + (f - 1) * floorH + 0.95;
        shopBox(u, wy, bw - 1.4, 1.5, 0.06, 0x2e3a40);
        shopBox(u, wy - 0.14, bw - 1.05, 0.16, 0.12, WOOD);
        shopBox(u, wy + 0.9, bw - 1.25, 0.18, 0.12, 0xd8d0bd);
        shopBox(u, wy - 0.34, bw - 1.3, 0.26, 0.24, 0x7a5a3a);
        shopBox(u, wy - 0.1, bw - 1.5, 0.2, 0.28, 0x557a4d);
        shopBox(u, wy + 0.04, bw - 1.8, 0.14, 0.31, (b + f) % 2 ? 0xc33127 : 0xe8b84a);
      }
      // hanging red lantern at the bay boundary
      const lu = u - bw / 2;
      const lx = face === '+x' ? cx + hx + 0.55 : face === '-x' ? cx - hx - 0.55 : cx + lu;
      const lz = face === '+x' || face === '-x' ? cz + lu + 0.4 : face === '+z' ? cz + hz + 0.55 : cz - hz - 0.55;
      lantern(g, lx, y0 + groundH - 0.35, lz, 0.34);
    }
  };

  // lane shop rows (west row faces +x, east row faces -x)
  const westWidths = [7.6, 6.8, 8.2, 7.0, 6.2];
  const eastWidths = [6.6, 8.0, 7.2, 7.8, 7.0];
  for (const [side, widths] of [[-1, westWidths], [1, eastWidths]] as [number, number[]][]) {
    let cursor = -8.5;
    widths.forEach((w, i) => {
      const cz = cursor + w / 2;
      cursor += w + 0.25;
      const floors = i % 3 === 1 ? 3 : 2;
      shop(side * 9.8, cz, 9.6, w, floors, side < 0 ? '+x' : '-x', i === 2 || i === 3, i % 2 ? 0x2f6a58 : RED);
    });
  }
  // rear rows behind a narrow back lane
  for (const side of [-1, 1]) {
    let cursor = -8;
    const widths = [9.0, 8.0, 9.6, 8.4];
    widths.forEach((w, i) => {
      const cz = cursor + w / 2;
      cursor += w + 0.3;
      shop(side * 27.5, cz, 9.6, w, i === 1 ? 3 : 2, side < 0 ? '+x' : '-x', i % 2 === 0, i % 2 ? RED : 0x2f6a58);
    });
  }
  // south cross-street shops flanking the archway (face +z)
  for (const side of [-1, 1]) {
    let cursor = 10.5;
    const widths = [12.4, 13.2];
    widths.forEach((w, i) => {
      const cx = side * (cursor + w / 2);
      cursor += w + 0.6;
      shop(cx, 33.0, w, 8.8, i === 0 ? 3 : 2, '+z', i === 1, i % 2 ? 0x2f6a58 : RED);
    });
  }

  // lantern strings, cloth banners and flower pots along the main lane
  for (const sz of [-4, 3, 10, 17, 24]) {
    g.add(box(9.2, 0.05, 0.05, mat(0x4a2a20), 0, 5.75, sz));
    for (const lx of [-3.2, -1.6, 0, 1.6, 3.2]) lantern(g, lx, 5.35, sz, 0.26);
  }
  for (let i = 0; i < 8; i++) {
    const sx = i % 2 ? 1 : -1;
    const bz = -5.5 + i * 4.2;
    g.add(box(1.1, 0.07, 0.07, mat(0x4a2a20), sx * 4.35, 6.15, bz));
    const cloth = box(0.08, 2.3, 0.72, mat(i % 3 === 0 ? 0x2f6a58 : 0xb23a2c), sx * 4.45, 3.9, bz + 0.36);
    g.add(cloth);
    g.add(box(0.12, 0.5, 0.42, mat(GOLD), sx * 4.48, 5.45, bz + 0.36));
    g.add(sphere(0.28, mat(GOLD), sx * 4.45, 6.15, bz, 6, 4));
  }
  for (const pz of [-6, 1, 8, 15, 22]) {
    for (const sx of [-1, 1]) {
      g.add(cyl(0.42, 0.34, 0.62, 8, mat(0x9c7a52), sx * 4.2, 0.3, pz));
      g.add(sphere(0.5, mat(0x557a4d), sx * 4.2, 1.02, pz, 6, 5));
      g.add(sphere(0.22, mat(pz % 2 ? GOLD : RED), sx * 4.2 + 0.15, 1.34, pz + 0.1, 5, 4));
    }
  }

  // north: 铁柱万寿宫 main hall on a raised stone base with red columns
  g.add(box(36, 1.4, 23, mat(STONE), 0, 0.3, -26.5));
  stairs(g, 10, 4, 0xd9d1bf, 0, 0.3, 1.7, -15.0, 1, 0.8);
  g.add(box(26, 6.2, 11, mat(0x9c3a2c), 0, 1.7, -23.5));
  for (let i = -4; i <= 4; i++) {
    g.add(cyl(0.4, 0.44, 6.2, 8, mat(0x8c1f14), i * 3.1, 1.7, -17.8));
    if (Math.abs(i) <= 3) {
      g.add(box(2.1, 4.4, 0.24, mat(WOOD_DARK), i * 3.1 + 1.55, 2.0, -18.2));
      g.add(box(2.3, 0.14, 0.28, mat(0xd6b46a), i * 3.1 + 1.55, 5.0, -18.2));
    }
  }
  g.add(box(26.4, 0.5, 11.4, mat(0x2f6f7d), 0, 7.9, -23.5));
  const lowerEave = hipRoof(32, 17.5, 1.6, TILE, {
    cornerLift: 1.3, curve: 1.18, fasciaColor: TILE_DARK, ridge: false,
  });
  lowerEave.position.set(0, 8.2, -23.2);
  g.add(lowerEave);
  const hallRoof = hipRoof(34, 19, 3.4, ROOF_GREEN_DARK, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.6, fasciaColor: TILE_DARK, curve: 1.2,
  });
  hallRoof.position.set(0, 8.9, -23.2);
  g.add(hallRoof);
  for (const sx of [-1, 1]) {
    const horn = box(0.6, 1.7, 0.55, mat(0x2f6f5a), sx * 7.9, 13.0, -23.2);
    horn.rotation.z = sx * 0.5;
    g.add(horn);
    g.add(sphere(0.36, mat(GOLD), sx * 7.9 - sx * 0.2, 14.7, -23.2, 6, 5));
  }
  g.add(box(7.0, 1.9, 0.3, mat(GOLD), 0, 7.0, -15.3));
  g.add(box(6.2, 1.3, 0.36, mat(0x27364a), 0, 7.3, -15.27));
  for (let i = -2; i <= 2; i++) g.add(box(0.5, 0.85, 0.4, mat(GOLD), i * 1.05, 7.55, -15.25));
  for (const sx of [-12, -6, 6, 12]) lantern(g, sx, 7.2, -14.2, 0.42);
  // two side halls flanking the main temple hall
  for (const sx of [-1, 1]) {
    g.add(box(9, 5.6, 12, mat(WALL), sx * 24, 0.3, -24.5));
    g.add(box(9.2, 1.2, 12.2, mat(0x8c3a2c), sx * 24, 0.3, -24.5));
    g.add(box(10.6, 2.6, 13.6, mat(TILE), sx * 24, 5.8, -24.5));
    for (let k = -1; k <= 1; k++) {
      g.add(cyl(0.3, 0.34, 5.2, 8, mat(0x8c1f14), sx * 24 + k * 2.8, 0.3, -18.7));
    }
    g.add(box(7, 2.6, 0.24, mat(WOOD_DARK), sx * 24, 1.4, -18.5));
    for (const ly of [2.2, 3.2]) g.add(box(6.4, 0.12, 0.28, mat(GOLD), sx * 24, ly, -18.46));
    g.add(box(4.6, 1.15, 0.24, mat(GOLD), sx * 24, 5.2, -18.4));
    g.add(box(4.0, 0.8, 0.3, mat(0x27364a), sx * 24, 5.36, -18.36));
  }
  // stone lions and couplets at the temple front
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.8, 1.6, mat(GRANITE_DARK), sx * 6.4, 0.3, -12.6));
    g.add(box(0.95, 1.35, 1.1, mat(GRANITE), sx * 6.4, 1.1, -12.6));
    g.add(sphere(0.5, mat(GRANITE), sx * 6.4, 2.72, -12.5, 8, 6));
    g.add(box(0.5, 3.4, 0.2, mat(0x27364a), sx * 5.0, 3.5, -15.42));
    for (let k = 0; k < 5; k++) g.add(box(0.3, 0.42, 0.24, mat(GOLD), sx * 5.0, 3.78 + k * 0.58, -15.38));
  }
  // incense burner in the temple forecourt
  g.add(box(4.0, 0.5, 4.0, mat(GRANITE_DARK), 0, 0.3, -11.5));
  g.add(cyl(1.25, 1.0, 1.9, 10, mat(BRONZE), 0, 1.9, -11.5));
  g.add(cyl(1.35, 1.35, 0.22, 10, mat(0x6f5530), 0, 3.7, -11.5));

  // south mountain archway (牌坊)
  const archZ = 33.5;
  for (const x of [-9.6, -3.4, 3.4, 9.6]) {
    g.add(box(0.95, 9.4, 0.95, mat(GRANITE), x, 0.3, archZ));
    g.add(box(1.4, 0.8, 1.4, mat(GRANITE_DARK), x, 0.3, archZ));
  }
  g.add(box(22, 1.0, 1.1, mat(BRICK), 0, 8.7, archZ));
  g.add(box(16, 0.8, 1.0, mat(BRICK), 0, 6.6, archZ));
  for (const [ax, aw] of [[-6.5, 6.6], [6.5, 6.6], [0, 6.6]] as [number, number][]) {
    const r = hipRoof(aw, 2.4, 1.5, TILE, {
      ridgeColor: GOLD, cornerLift: 0.9, fasciaColor: TILE_DARK,
    });
    r.position.set(ax, ax === 0 ? 10.2 : 9.6, archZ);
    g.add(r);
  }
  g.add(box(4.6, 1.6, 0.25, mat(GOLD), 0, 7.9, archZ + 0.62));
  g.add(box(4.0, 1.1, 0.32, mat(0x27364a), 0, 8.15, archZ + 0.64));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.7, 0.36, mat(GOLD), i * 1.0, 8.35, archZ + 0.66));
  for (const sx of [-5.4, 5.4]) {
    g.add(box(1.1, 1.0, 1.1, mat(GRANITE_DARK), sx, 0.3, archZ + 3));
    g.add(box(0.8, 1.3, 0.8, mat(GRANITE), sx, 1.3, archZ + 3));
  }
  for (const sx of [-7.6, 7.6]) lantern(g, sx, 7.0, archZ + 0.8, 0.42);

  // old stone well in the west back lane
  g.add(cyl(1.05, 1.1, 0.85, 10, mat(GRANITE_DARK), -18.6, 0.3, 27));
  g.add(cyl(0.82, 0.82, 0.12, 10, mat(0x3f5a66), -18.6, 1.05, 27));
  for (const lz of [-0.8, 0.8]) g.add(box(0.22, 2.4, 0.22, mat(WOOD_DARK), -18.6, 0.3, 27 + lz));
  g.add(box(0.28, 0.24, 2.1, mat(WOOD_DARK), -18.6, 2.6, 27));
  g.add(box(0.7, 0.5, 0.7, mat(0xcfc7b6), 18.6, 0.3, 27));

  // lane benches and temple forecourt flower urns
  for (const [bx, bz, side] of [[-3.7, -2.2, 1], [3.7, 4.8, -1], [-3.7, 12, 1], [3.7, 19, -1]] as [number, number, number][]) {
    g.add(box(0.62, 0.16, 2.2, mat(WOOD), bx, 0.85, bz));
    g.add(box(0.16, 0.75, 2.2, mat(WOOD), bx + side * 0.26, 0.95, bz));
    for (const lz of [-0.85, 0.85]) g.add(box(0.5, 0.5, 0.16, mat(INK), bx, 0.4, bz + lz));
  }
  for (const sx of [-1, 1]) {
    g.add(box(2.2, 0.6, 2.2, mat(0xcfc7b6), sx * 10.5, 0.3, -12.5));
    g.add(cyl(0.7, 0.5, 0.9, 10, mat(0x8c7a5c), sx * 10.5, 0.9, -12.5));
    g.add(sphere(0.62, mat(0x557a4d), sx * 10.5, 1.9, -12.5, 6, 5));
    g.add(sphere(0.24, mat(RED), sx * 10.5 + 0.2, 2.35, -12.4, 5, 4));
  }

  // courtyard trees and stone lanterns
  tree(g, -12, 15, 1.05, 0.3);
  tree(g, 12, 15, 1.0, 0.3);
  tree(g, -21, -14, 0.9, 0.3);
  tree(g, 21, -14, 0.9, 0.3);
  tree(g, -40, 12, 0.85, 0.3);
  tree(g, -40, 24, 0.85, 0.3);
  tree(g, 40, 12, 0.85, 0.3);
  tree(g, 40, 24, 0.85, 0.3);
  for (const sx of [-4.2, 4.2]) {
    g.add(box(0.8, 0.5, 0.8, mat(GRANITE_DARK), sx, 0.3, -9.5));
    g.add(cyl(0.3, 0.36, 1.4, 6, mat(GRANITE), sx, 0.8, -9.5));
    g.add(sphere(0.45, mat(GOLD, { emissive: 0x6b5216 }), sx, 2.3, -9.5, 6, 5));
  }
  return g;
}

export function shengjinta(): THREE.Group {
  const g = new THREE.Group();
  // 八角七层楼阁式砖塔，约 51 m：白墙红柱、红色平座栏杆、青灰翘角飞檐、金色塔刹。
  const TILE = 0x55635f;
  const TILE_DARK = 0x35413f;
  const RED_POST = 0x9c3527;
  const RED_DARK = 0x7a271c;
  const WALL = 0xede5d4;

  // octagonal plaza and two-tier stone base
  g.add(cyl(26, 26, 0.35, 8, mat(0xe0d8c8), 0, 0, 0));
  railing(g, 33, 33, 0.35, 0, 0, 0.8, GRANITE, 3.0);
  g.add(cyl(15.6, 17.0, 1.2, 8, mat(STONE), 0, 0.35, 0));
  g.add(cyl(12.4, 13.6, 1.0, 8, mat(0xdcd4c2), 0, 1.55, 0));
  stairs(g, 7, 5, STONE, 0, 0.35, 2.55, 12.8, 1, 0.85);

  const octRailing = (r: number, y: number, h: number, color: number): void => {
    const step = (Math.PI * 2) / 8;
    for (let k = 0; k < 8; k++) {
      const a0 = k * step;
      const a1 = (k + 1) * step;
      const x0 = Math.cos(a0) * r;
      const z0 = Math.sin(a0) * r;
      const x1 = Math.cos(a1) * r;
      const z1 = Math.sin(a1) * r;
      for (const ry of [y + h * 0.5, y + h]) {
        g.add(beam(new THREE.Vector3(x0, ry, z0), new THREE.Vector3(x1, ry, z1), 0.08, 4, mat(color)));
      }
      g.add(box(0.24, h + 0.2, 0.24, mat(color), x0, y, z0));
      g.add(box(0.12, h, 0.12, mat(color), (x0 + x1) / 2, y, (z0 + z1) / 2));
    }
  };

  // ground storey: open octagonal veranda (回廊) around a white core
  const baseY = 2.55;
  const groundH = 5.8;
  g.add(cyl(6.4, 6.6, groundH, 8, mat(WALL), 0, baseY, 0));
  g.add(cyl(6.9, 6.9, 0.5, 8, mat(RED_POST), 0, baseY, 0));
  g.add(cyl(6.9, 6.9, 0.5, 8, mat(RED_POST), 0, baseY + groundH - 0.5, 0));
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const wx = Math.sin(a) * 6.36;
    const wz = Math.cos(a) * 6.36;
    if (k === 0) {
      g.add(box(1.8, 3.4, 0.32, mat(0x5e2a1f), wx, baseY + 0.2, wz));
      g.add(box(2.2, 0.3, 0.38, mat(GOLD), wx, baseY + 3.55, wz));
      g.add(box(2.6, 1.2, 0.26, mat(0x27364a), wx, baseY + 4.1, wz));
    } else {
      const wb = box(1.25, 2.1, 0.32, mat(DARK_GLASS), wx, baseY + 1.6, wz);
      wb.rotation.y = a;
      g.add(wb);
      const wf = box(1.55, 0.18, 0.36, mat(RED_DARK), wx, baseY + 1.45, wz);
      wf.rotation.y = a;
      g.add(wf);
    }
  }
  // entrance plaque and couplet boards above the door
  g.add(box(3.8, 1.25, 0.26, mat(GOLD), 0, baseY + 4.05, 6.55));
  g.add(box(3.2, 0.82, 0.32, mat(0x27364a), 0, baseY + 4.25, 6.58));
  for (let k = -1; k <= 1; k++) g.add(box(0.55, 0.58, 0.36, mat(GOLD), k * 0.95, baseY + 4.38, 6.62));
  for (const sx of [-1, 1]) {
    g.add(box(0.5, 2.5, 0.2, mat(0x27364a), sx * 2.15, baseY + 0.9, 6.58));
    for (let k = 0; k < 4; k++) g.add(box(0.3, 0.36, 0.24, mat(GOLD), sx * 2.15, baseY + 1.2 + k * 0.5, 6.62));
  }
  const colR = 9.1;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + Math.PI / 16;
    g.add(cyl(0.3, 0.36, groundH, 8, mat(RED_POST), Math.cos(a) * colR, baseY, Math.sin(a) * colR));
  }
  g.add(cyl(9.4, 9.4, 0.55, 8, mat(RED_DARK), 0, baseY + groundH - 0.85, 0));
  // red lanterns hanging between the veranda columns
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    lantern(g, Math.cos(a) * 8.7, baseY + groundH - 1.1, Math.sin(a) * 8.7, 0.36);
  }
  const groundEave = radialRoof(8, 12.2, 7.0, 1.25, TILE, { lift: 1.7, curve: 1.15 });
  groundEave.position.y = baseY + groundH - 0.3;
  g.add(groundEave);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    g.add(sphere(0.22, mat(GOLD), Math.cos(a) * 11.8, baseY + groundH - 0.55, Math.sin(a) * 11.8, 5, 4));
  }
  let y = baseY + groundH - 0.3 + 1.25;

  // six upper storeys: white walls, red posts, red balcony railings, thin upturned eaves
  const storeys: [number, number][] = [
    [6.0, 5.3], [5.4, 4.8], [4.9, 4.3], [4.4, 3.9], [3.9, 3.5], [3.45, 3.1],
  ];
  storeys.forEach(([r, h], i) => {
    g.add(cyl(r * 0.94, r * 0.98, h, 8, mat(WALL), 0, y, 0));
    g.add(cyl(r * 0.99, r, 0.42, 8, mat(RED_POST), 0, y, 0));
    g.add(cyl(r * 0.93, r * 0.95, 0.36, 8, mat(RED_POST), 0, y + h - 0.36, 0));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.add(box(0.34, h, 0.34, mat(RED_POST), Math.cos(a) * r * 0.94, y, Math.sin(a) * r * 0.94));
    }
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      const wx = Math.sin(a) * (r * 0.97 + 0.1);
      const wz = Math.cos(a) * (r * 0.97 + 0.1);
      if (i === 0 && k === 0) {
        g.add(box(1.5, 2.3, 0.3, mat(0x5e2a1f), wx, y + 0.5, wz));
        g.add(box(1.9, 0.3, 0.36, mat(GOLD), wx, y + 2.75, wz));
      } else {
        const wb = box(0.95, 1.35, 0.28, mat(DARK_GLASS), wx, y + h * 0.38, wz);
        wb.rotation.y = a;
        g.add(wb);
        const fr = box(1.25, 0.16, 0.32, mat(RED_DARK), wx, y + h * 0.38 - 0.12, wz);
        fr.rotation.y = a;
        g.add(fr);
      }
    }
    // balcony slab + red octagonal railing
    g.add(cyl(r * 0.99 + 1.15, r * 1.02 + 1.15, 0.28, 8, mat(0xe6dcc4), 0, y + h - 0.6, 0));
    octRailing(r + 1.02, y + h - 0.35, 0.82, RED_POST);
    // bracket band + thin upturned eave
    g.add(cyl(r + 0.6, r + 0.35, 0.5, 8, mat(RED_DARK), 0, y + h - 0.5, 0));
    const roof = radialRoof(8, r + 3.4, r * 0.86, 0.95, TILE, { lift: 1.4, curve: 1.12 });
    roof.position.y = y + h + 0.15;
    g.add(roof);
    const trim = new THREE.Mesh(new THREE.CylinderGeometry((r + 3.42) * 1.01, (r + 3.42) * 1.01, 0.12, 8, 1, true), roofMat(GOLD));
    trim.position.y = roof.position.y + 0.04;
    g.add(trim);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const cx = Math.cos(a) * (r + 3.25);
      const cz = Math.sin(a) * (r + 3.25);
      g.add(sphere(0.2, mat(GOLD), cx, y + h + 0.0, cz, 5, 4));
      g.add(cyl(0.05, 0.07, 0.42, 5, mat(ROOF_TILE_DARK), cx, y + h - 0.55, cz));
      g.add(sphere(0.13, mat(GOLD), cx, y + h - 0.62, cz, 5, 4));
    }
    y += h + 0.15 + 0.95;
  });

  // top roof + gilded finial (相轮 + 葫芦刹)
  const crown = radialRoof(8, 5.0, 0.35, 2.1, TILE, { lift: 1.3, curve: 1.15 });
  crown.position.y = y;
  g.add(crown);
  const crownTrim = new THREE.Mesh(new THREE.CylinderGeometry(5.02 * 1.01, 5.02 * 1.01, 0.12, 8, 1, true), roofMat(GOLD));
  crownTrim.position.y = crown.position.y + 0.04;
  g.add(crownTrim);
  g.add(cyl(0.7, 0.95, 0.55, 8, mat(GOLD), 0, y + 2.3, 0));
  g.add(cyl(0.16, 0.34, 3.9, 8, mat(GOLD), 0, y + 2.7, 0));
  for (const [ry, rr] of [[3.2, 0.52], [3.8, 0.44], [4.4, 0.36]] as [number, number][]) {
    g.add(cyl(rr, rr, 0.16, 8, mat(GOLD), 0, y + ry, 0));
  }
  g.add(sphere(0.72, mat(GOLD), 0, y + 5.5, 0, 10, 8));
  g.add(sphere(0.46, mat(GOLD), 0, y + 6.35, 0, 8, 6));
  g.add(cyl(0.02, 0.16, 2.8, 6, mat(GOLD), 0, y + 6.9, 0));
  // four thin chains anchoring the finial to the crown roof corners
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    g.add(beam(new THREE.Vector3(0, y + 4.3, 0), new THREE.Vector3(Math.cos(a) * 4.6, y + 1.05, Math.sin(a) * 4.6), 0.03, 4, mat(GOLD)));
  }

  // forecourt: gatehouse, incense burner, stone lanterns
  const gateZ = 21;
  g.add(box(13, 4.6, 2.0, mat(0xb23a2c), 0, 0.35, gateZ));
  const gateRoof = hipRoof(15.5, 4.6, 2.3, TILE, {
    ridgeColor: GOLD, cornerLift: 1.0, fasciaColor: TILE_DARK, ornaments: true,
  });
  gateRoof.position.set(0, 4.95, gateZ);
  g.add(gateRoof);
  for (const dx of [-3.2, 0, 3.2]) g.add(box(1.7, 3.0, 0.3, mat(0x4a2a20), dx, 0.4, gateZ + 1.02));
  g.add(box(4.4, 1.3, 0.25, mat(0x27364a), 0, 3.2, gateZ + 1.05));
  g.add(box(4.8, 0.22, 0.3, mat(GOLD), 0, 4.45, gateZ + 1.05));
  for (let i = -1; i <= 1; i++) g.add(box(0.5, 0.6, 0.3, mat(GOLD), i * 1.0, 3.55, gateZ + 1.08));
  g.add(box(6, 0.25, 3, mat(GRANITE), 0, 0.35, gateZ + 2.6));
  // bronze incense burner
  g.add(box(4.2, 0.5, 4.2, mat(GRANITE_DARK), 0, 0.35, 13));
  for (const [lx, lz] of [[-1.2, -1.0], [1.2, -1.0], [0, 1.4]] as [number, number][]) {
    g.add(cyl(0.22, 0.28, 1.3, 6, mat(BRONZE), lx, 0.85, 13 + lz));
  }
  g.add(cyl(1.35, 1.05, 2.0, 10, mat(BRONZE), 0, 2.0, 13));
  g.add(cyl(1.45, 1.45, 0.22, 10, mat(0x6f5530), 0, 3.9, 13));
  for (const sx of [-1.35, 1.35]) g.add(cyl(0.1, 0.1, 0.9, 5, mat(BRONZE), sx, 4.0, 13));
  // stone lanterns
  for (const sx of [-8, 8]) {
    g.add(box(1.0, 0.6, 1.0, mat(GRANITE_DARK), sx, 0.35, 17));
    g.add(cyl(0.28, 0.36, 1.5, 6, mat(GRANITE), sx, 0.95, 17));
    g.add(box(1.1, 0.8, 1.1, mat(GRANITE), sx, 2.45, 17));
    const lr = hipRoof(1.8, 1.8, 0.7, TILE_DARK, { ridge: false, cornerLift: 0.2 });
    lr.position.set(sx, 3.25, 17);
    g.add(lr);
  }
  // stone lanterns, planters, trees around the plaza
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * 19.5;
    const pz = Math.sin(a) * 19.5;
    g.add(box(0.95, 0.5, 0.95, mat(GRANITE_DARK), px, 0.35, pz));
    g.add(cyl(0.24, 0.3, 1.3, 6, mat(GRANITE), px, 0.85, pz));
    g.add(box(0.9, 0.65, 0.9, mat(GRANITE), px, 2.15, pz));
    const lr = hipRoof(1.55, 1.55, 0.55, TILE_DARK, { ridge: false, cornerLift: 0.18 });
    lr.position.set(px, 2.8, pz);
    g.add(lr);
  }
  for (const [px, pz] of [[-21.5, 0], [21.5, 0], [-15.2, -15.2], [15.2, -15.2], [-15.2, 15.2], [15.2, 15.2]] as [number, number][]) {
    const planter = new THREE.Group();
    planter.add(box(3.4, 0.6, 1.7, mat(0xb9b09c), 0, 0.35, 0));
    planter.add(box(3.0, 0.45, 1.3, mat(0x557a4d), 0, 0.95, 0));
    for (let k = -1; k <= 1; k++) planter.add(sphere(0.36, mat(k % 2 ? GOLD : RED), k * 0.9, 1.52, 0, 6, 4));
    planter.position.set(px, 0, pz);
    planter.rotation.y = Math.atan2(pz, px) + Math.PI / 2;
    g.add(planter);
  }
  for (const [ri, ro] of [[14.6, 15.4], [23.2, 24.0]] as [number, number][]) {
    const rg = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 40), mat(0xc9c0ad));
    rg.rotation.x = -Math.PI / 2;
    rg.position.y = 0.36;
    g.add(rg);
  }
  for (const sx of [-1, 1]) {
    g.add(cyl(0.1, 0.16, 9.5, 6, mat(0xbfc6cc), sx * 22.5, 0.35, 22));
    g.add(box(3.4, 2.1, 0.08, mat(RED), sx * 22.5 + 1.75, 7.8, 22));
    g.add(sphere(0.2, mat(GOLD), sx * 22.5, 9.95, 22, 6, 4));
  }
  for (const [bx, bz, ry] of [[-22, 7, Math.PI / 2], [22, 7, Math.PI / 2], [0, -24, 0], [-22, -7, -Math.PI / 2], [22, -7, -Math.PI / 2]] as [number, number, number][]) {
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.2, 0.9, mat(WOOD), 0, 0.62, 0));
    bench.add(box(3.0, 0.75, 0.16, mat(WOOD), 0, 0.82, -0.42));
    for (const lx of [-1.25, 1.25]) bench.add(box(0.18, 0.55, 0.8, mat(INK), lx, 0.35, 0));
    bench.position.set(bx, 0, bz);
    bench.rotation.y = ry;
    g.add(bench);
  }
  tree(g, -17, 10, 0.9, 0.35);
  tree(g, 17, 10, 0.9, 0.35);
  tree(g, -20, -12, 0.8, 0.35);
  tree(g, 20, -12, 0.8, 0.35);
  tree(g, -9, -22, 0.78, 0.35);
  tree(g, 9, -22, 0.78, 0.35);
  return g;
}

