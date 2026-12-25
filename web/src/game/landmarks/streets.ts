import * as THREE from 'three';
import { type Mat, INK, RED, GOLD, JADE, STONE, WHITE, GRANITE, GRANITE_DARK, ROOF_GREEN_DARK, ROOF_TILE, ROOF_TILE_DARK, ROOF_OCHRE, WOOD, WOOD_DARK, YELLOW_WALL, BRONZE, DARK_GLASS, mat, box, cyl, sphere, beam, stairs, railing, windowRow, lantern, hipRoof, radialRoof, gableRoof, archedWall, arcadeOpenings, tree, curtainWall } from './shared';

export function youminTemple(): THREE.Group {
  const g = new THREE.Group();
  // 佑民寺：黄墙、重檐歇山式山门与斗拱、钟鼓楼、重檐大雄宝殿、铜佛殿与东西回廊。
  const wallCol = YELLOW_WALL;
  const capCol = ROOF_TILE_DARK;
  const hallRed = 0xb23a2c;
  const colRed = 0x8c1f14;
  const ochre = ROOF_OCHRE;
  // glazed ridge beast (鸱吻) helper for the hall and gate roofs
  const ridgeBeast = (x: number, y: number, z: number, dir: number, scale = 1): void => {
    const horn = box(0.55 * scale, 1.5 * scale, 0.5, mat(0x2f6f5a), x, y, z);
    horn.rotation.z = dir * 0.5;
    g.add(horn);
    g.add(sphere(0.36 * scale, mat(GOLD), x - dir * 0.15, y + 1.55 * scale, z, 6, 5));
  };

  // brackets (斗拱) band helper: red beam with gold/teal bracket blocks
  const brackets = (w: number, d: number, y: number, n: number, cz = 0, cx = 0): void => {
    g.add(box(w, 0.55, d, mat(0x8f2f1f), cx, y, cz));
    for (const zf of [1, -1]) {
      for (let i = 0; i <= n; i++) {
        const bx = cx + (i - n / 2) * (w / (n + 0.6));
        g.add(box(0.55, 0.4, 0.42, mat(0xd6b46a), bx, y + 0.08, cz + zf * (d / 2 + 0.2)));
        g.add(box(0.28, 0.2, 0.48, mat(0x2f6f7d), bx, y + 0.46, cz + zf * (d / 2 + 0.24)));
      }
    }
    const m = Math.max(3, Math.round((n * d) / w));
    for (const sx of [-1, 1]) {
      for (let i = 0; i <= m; i++) {
        const bz = cz - d / 2 + (i * d) / m;
        g.add(box(0.42, 0.4, 0.55, mat(0xd6b46a), cx + sx * (w / 2 + 0.2), y + 0.08, bz));
        g.add(box(0.48, 0.2, 0.28, mat(0x2f6f7d), cx + sx * (w / 2 + 0.24), y + 0.46, bz));
      }
    }
  };

  g.add(box(52, 0.3, 68, mat(0xd6cebd), 0, 0, 0));
  // yellow perimeter walls with dark tile caps and red mural panels on the street front
  const wallRun = (w: number, d: number, x: number, z: number): void => {
    g.add(box(w, 3.2, d, mat(wallCol), x, 0.3, z));
    g.add(box(w + 0.5, 0.4, d + 0.5, mat(capCol), x, 3.5, z));
  };
  wallRun(52, 0.6, 0, -30);
  wallRun(0.6, 60, -25.7, 0);
  wallRun(0.6, 60, 25.7, 0);
  wallRun(19, 0.6, -16.5, 30);
  wallRun(19, 0.6, 16.5, 30);
  for (const sx of [-1, 1]) {
    g.add(box(10.5, 1.7, 0.16, mat(0xb23a2c), sx * 16.5, 1.45, 30.4));
    for (let k = -2; k <= 2; k++) g.add(box(1.1, 0.9, 0.2, mat(GOLD), sx * 16.5 + k * 1.9, 1.85, 30.42));
  }

  // ---- 山门 gate pavilion: double eave, red columns, open passage, stone lions ----
  const gz = 29.8;
  g.add(box(14, 0.6, 2.4, mat(GRANITE), 0, 0.3, 31.4));
  for (const sx of [-1, 1]) {
    g.add(box(5.4, 5.2, 2.0, mat(wallCol), sx * 5.4, 0.3, gz));
    g.add(box(5.45, 1.2, 2.05, mat(0x9c3326), sx * 5.4, 0.3, gz));
  }
  for (const cx of [-5.4, -2.1, 2.1, 5.4]) {
    g.add(cyl(0.34, 0.38, 5.7, 8, mat(colRed), cx, 0.3, gz + 1.3));
    g.add(cyl(0.34, 0.38, 5.7, 8, mat(colRed), cx, 0.3, gz - 1.1));
  }
  // red double doors with gold studs
  g.add(box(4.3, 4.7, 0.24, mat(0x6a1f16), 0, 0.35, gz));
  g.add(box(0.08, 4.3, 0.3, mat(0x3a1510), 0, 0.55, gz + 0.02));
  for (const sx of [-1, 1]) {
    for (const ry of [1.4, 2.5, 3.6]) {
      for (const rx of [0.7, 1.4]) g.add(sphere(0.12, mat(GOLD), sx * rx, ry + 1.8, gz + 0.18, 6, 4));
    }
  }
  g.add(box(14.6, 0.7, 2.8, mat(0xa8372a), 0, 5.85, gz));
  brackets(13.4, 2.6, 6.55, 10, gz);
  const gateEave = hipRoof(17.5, 8.2, 1.8, ochre, {
    ridge: false, cornerLift: 1.7, fasciaColor: 0x8a6a2a, curve: 1.15,
  });
  gateEave.position.set(0, 7.2, gz);
  g.add(gateEave);
  // upper storey with lattice windows and 佑民寺 plaque
  g.add(box(10.6, 2.6, 3.8, mat(hallRed), 0, 8.0, gz));
  g.add(box(10.9, 0.35, 4.1, mat(0xe9e1cd), 0, 8.2, gz));
  for (const sx of [-1, 1]) {
    g.add(box(1.9, 1.35, 0.22, mat(0x5a1f16), sx * 3.4, 8.65, gz + 1.95));
    g.add(box(1.7, 0.1, 0.26, mat(GOLD), sx * 3.4, 9.05, gz + 1.97));
    g.add(box(0.1, 1.35, 0.26, mat(GOLD), sx * 3.4, 8.65, gz + 1.97));
  }
  g.add(box(5.0, 1.45, 0.26, mat(GOLD), 0, 8.55, gz + 2.02));
  g.add(box(4.4, 0.98, 0.32, mat(0x27364a), 0, 8.78, gz + 2.05));
  for (let i = -1; i <= 1; i++) g.add(box(0.62, 0.68, 0.36, mat(GOLD), i * 1.15, 8.93, gz + 2.08));
  brackets(11.2, 4.3, 10.55, 8, gz);
  const gateTop = hipRoof(13.8, 6.4, 2.4, ochre, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: 0x8a6a2a, curve: 1.15,
  });
  gateTop.position.set(0, 11.25, gz);
  g.add(gateTop);
  for (const sx of [-3.6, 3.6]) lantern(g, sx, 5.2, gz + 1.9, 0.42);
  // stone lions flanking the steps
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.85, 1.6, mat(GRANITE_DARK), sx * 7.6, 0.3, 32.6));
    g.add(box(0.95, 1.45, 1.15, mat(GRANITE), sx * 7.6, 1.15, 32.6));
    g.add(sphere(0.52, mat(GRANITE), sx * 7.6, 2.88, 32.75, 8, 6));
    g.add(box(0.85, 0.45, 0.5, mat(GRANITE_DARK), sx * 7.6, 1.75, 33.05));
  }
  stairs(g, 9, 2, GRANITE, 0, 0.3, 0.9, 32.6, 1, 0.9);

  // incense burner in the first courtyard
  g.add(box(4.4, 0.5, 4.4, mat(GRANITE_DARK), 0, 0.3, 17));
  for (const [lx, lz] of [[-1.25, -1.0], [1.25, -1.0], [0, 1.45]] as [number, number][]) {
    g.add(cyl(0.24, 0.3, 1.4, 6, mat(BRONZE), lx, 0.8, 17 + lz));
  }
  g.add(cyl(1.45, 1.1, 2.2, 12, mat(BRONZE), 0, 2.1, 17));
  g.add(cyl(1.55, 1.55, 0.24, 12, mat(0x6f5530), 0, 4.2, 17));
  const burnerLid = radialRoof(4, 1.8, 0.15, 1.1, GOLD, { lift: 0.3, fascia: false });
  burnerLid.position.set(0, 4.4, 17);
  g.add(burnerLid);

  // bell and drum pavilions
  for (const sx of [-1, 1]) {
    const px = sx * 14;
    g.add(box(6.2, 0.8, 6.2, mat(GRANITE), px, 0.3, 12));
    for (const cx of [-2.3, 2.3]) for (const cz of [-2.3, 2.3]) {
      g.add(cyl(0.28, 0.32, 5.0, 8, mat(colRed), px + cx, 1.1, 12 + cz));
    }
    g.add(box(5.2, 3.4, 5.2, mat(wallCol), px, 1.1, 12));
    g.add(box(5.25, 0.9, 5.25, mat(0x9c3326), px, 1.1, 12));
    brackets(5.6, 5.6, 4.35, 5, 12, px);
    const pr = hipRoof(8.2, 8.2, 2.6, ochre, {
      ridge: false, cornerLift: 1.25, fasciaColor: 0x8a6a2a, curve: 1.15,
    });
    pr.position.set(px, 5.0, 12);
    g.add(pr);
    g.add(cyl(0.12, 0.28, 1.1, 6, mat(GOLD), px, 7.7, 12));
  }

  // ---- 大雄宝殿 (Mahavira hall): yellow walls, red columns, double eave, brackets ----
  g.add(box(34, 1.5, 22, mat(STONE), 0, 0.3, -5));
  stairs(g, 9, 4, 0xdcd4c2, 0, 0.3, 1.8, 6.2, 1, 0.8);
  railing(g, 33.4, 21.2, 1.8, 0, -5, 0.78, GRANITE, 2.7, 'front');
  // carved central ramp (御路) with gold relief medallions
  for (let i = 0; i < 4; i++) {
    g.add(box(1.9, 0.22, 0.78, mat(GRANITE_DARK), 0, 1.6 - i * 0.375, 6.62 + i * 0.8));
    g.add(sphere(0.28, mat(GOLD), 0, 1.82 - i * 0.375, 7.0 + i * 0.8, 6, 4));
  }
  g.add(box(26, 12.4, 13, mat(wallCol), 0, 1.8, -7));
  g.add(box(26.3, 1.9, 13.3, mat(0x9c3326), 0, 1.8, -7));
  // side lattice windows
  for (const sx of [-1, 1]) {
    for (const wz of [-10, -7, -4]) {
      g.add(box(0.24, 3.6, 2.4, mat(0x5a1f16), sx * 13.1, 5.6, wz));
      g.add(box(0.28, 0.14, 2.6, mat(GOLD), sx * 13.12, 9.2, wz));
      g.add(box(0.28, 3.6, 0.14, mat(GOLD), sx * 13.12, 5.6, wz));
    }
  }
  // veranda columns
  for (let i = -3; i <= 3; i++) {
    g.add(cyl(0.4, 0.44, 8.6, 8, mat(colRed), i * 4.0, 1.8, 0.6));
  }
  // timber lattice door panels + gold lattice
  for (let i = -4; i <= 4; i++) {
    g.add(box(2.2, 5.4, 0.24, mat(WOOD_DARK), i * 2.65, 2.2, 0.35));
    for (const ly of [3.3, 4.5, 5.7, 6.9]) g.add(box(2.0, 0.12, 0.3, mat(GOLD), i * 2.65, ly, 0.37));
    g.add(box(0.12, 5.2, 0.3, mat(GOLD), i * 2.65, 2.3, 0.37));
  }
  brackets(27.4, 14.4, 9.7, 12, -7);
  const lowerEave = hipRoof(34, 19.5, 2.6, ochre, {
    ridge: false, cornerLift: 1.3, fasciaColor: 0x8a6a2a, curve: 1.25,
  });
  lowerEave.position.set(0, 10.8, -4.5);
  g.add(lowerEave);
  // upper storey + upper hip roof
  g.add(box(17, 4.6, 9, mat(hallRed), 0, 11.6, -7));
  g.add(box(17.4, 0.5, 9.4, mat(WOOD), 0, 11.6, -7));
  brackets(18.2, 10.2, 15.35, 8, -7);
  const upperRoof = hipRoof(27.5, 16.5, 3.9, ochre, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: 0x8a6a2a, curve: 1.25,
  });
  upperRoof.position.set(0, 16.2, -7);
  g.add(upperRoof);
  g.add(box(7.6, 2.1, 0.3, mat(GOLD), 0, 12.1, -2.3));
  g.add(box(6.9, 1.5, 0.36, mat(0x27364a), 0, 12.38, -2.27));
  for (let i = -2; i <= 2; i++) g.add(box(0.5, 0.85, 0.4, mat(GOLD), i * 1.1, 12.65, -2.25));
  for (const sx of [-13, -6.5, 6.5, 13]) {
    lantern(g, sx, 9.2, 1.4, 0.42);
    lantern(g, sx * 0.95, 9.2, -0.4, 0.4);
  }
  // vertical gold-on-blue couplet boards on the veranda columns
  for (const sx of [-1, 1]) {
    g.add(box(0.72, 4.7, 0.2, mat(0x27364a), sx * 8.35, 4.1, 0.94));
    for (let k = 0; k < 5; k++) g.add(box(0.42, 0.5, 0.24, mat(GOLD), sx * 8.35, 4.42 + k * 0.82, 0.96));
  }
  // ridge beasts on the upper roof, rear hall and gate
  for (const sx of [-1, 1]) {
    ridgeBeast(sx * 5.6, 20.25, -7, sx, 1.0);
    ridgeBeast(sx * 6.1, 14.85, -20.5, sx, 0.9);
    ridgeBeast(sx * 3.8, 13.75, gz, sx, 0.72);
  }

  // rear hall 铜佛殿
  g.add(box(26, 1.2, 15, mat(STONE), 0, 0.3, -22));
  g.add(box(19, 9.4, 9.5, mat(wallCol), 0, 1.5, -22));
  g.add(box(19.3, 1.5, 9.8, mat(0x9c3326), 0, 1.5, -22));
  for (let i = -2; i <= 2; i++) g.add(cyl(0.34, 0.38, 7.4, 8, mat(colRed), i * 3.8, 1.5, -15.7));
  for (let i = -2; i <= 2; i++) {
    g.add(box(2.1, 4.8, 0.24, mat(WOOD_DARK), i * 3.4, 1.8, -17.1));
    for (const ly of [2.8, 3.9, 5.0]) g.add(box(1.9, 0.12, 0.3, mat(GOLD), i * 3.4, ly, -17.08));
  }
  brackets(20.2, 10.6, 9.85, 10, -22);
  const rearRoof = hipRoof(26.5, 14.5, 4.2, ROOF_GREEN_DARK, {
    ridgeColor: GOLD, ornaments: true, cornerLift: 1.5, fasciaColor: ROOF_TILE_DARK, curve: 1.2,
  });
  rearRoof.position.set(0, 10.5, -20.5);
  g.add(rearRoof);
  g.add(box(6.4, 1.8, 0.3, mat(GOLD), 0, 9.6, -14.7));
  g.add(box(5.8, 1.25, 0.36, mat(0x27364a), 0, 9.85, -14.67));

  // side cloisters along both walls
  for (const sx of [-1, 1]) {
    const cx = sx * 20.5;
    g.add(box(5.2, 3.6, 34, mat(hallRed), cx, 0.3, -4));
    for (let i = -3; i <= 3; i++) g.add(cyl(0.22, 0.26, 3.4, 6, mat(colRed), cx - sx * 2.7, 0.3, -4 + i * 5.2));
    const croof = gableRoof(6.4, 35, 1.6, ROOF_TILE);
    croof.position.set(cx, 3.9, -4);
    g.add(croof);
  }
  // lantern posts along the entrance walk and courtyard trees + stone lanterns
  for (const zz of [20, 25.5]) for (const sx of [-1, 1]) {
    g.add(cyl(0.16, 0.22, 3.4, 8, mat(INK), sx * 7.4, 0.3, zz));
    lantern(g, sx * 7.4, 3.5, zz, 0.38);
  }
  tree(g, -9, 4, 1.05, 0.3);
  tree(g, 9, 4, 1.0, 0.3);
  tree(g, 9, 23, 0.85, 0.3);
  for (const sx of [-5.4, 5.4]) {
    g.add(box(0.95, 0.55, 0.95, mat(GRANITE_DARK), sx, 0.3, 10));
    g.add(cyl(0.26, 0.34, 1.4, 6, mat(GRANITE), sx, 0.85, 10));
    g.add(box(1.0, 0.75, 1.0, mat(GRANITE), sx, 2.25, 10));
    const lr = hipRoof(1.7, 1.7, 0.65, ROOF_TILE_DARK, { ridge: false, cornerLift: 0.2 });
    lr.position.set(sx, 3.0, 10);
    g.add(lr);
  }
  return g;
}

export function zhongshanArcade(): THREE.Group {
  const g = new THREE.Group();
  // 中山路骑楼街：连续拱廊、骑楼柱、沿街店面与竖向霓虹招牌，3–4 层商住楼。
  g.add(box(106, 0.32, 24, mat(0xcfc7b6), 0, 0, 2));
  g.add(box(112, 0.06, 9, mat(0x6f6a62), 0, 0.03, 14.5));
  for (let i = 0; i < 10; i++) g.add(box(6, 0.02, 0.28, mat(0xd9d2c3), -50 + i * 11.2, 0.1, 14.5));
  // neon glow materials for dusk signage and arcade lighting
  const glowRed = mat(0xff5a4a, { emissive: 0xc33127, emissiveIntensity: 0.85 });
  const glowJade = mat(0x5fe0c0, { emissive: 0x1f8a72, emissiveIntensity: 0.85 });
  const glowGold = mat(0xffe08a, { emissive: 0xc99a35, emissiveIntensity: 0.85 });
  const warmGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  const glowFor = (color: number): Mat => (color === RED ? glowRed : color === JADE ? glowJade : glowGold);

  const units = [
    { w: 21, floors: 3, wall: 0xe6dcc8, trim: 0xb7a68c, roof: 'flat', sign: RED },
    { w: 22, floors: 4, wall: 0xd9cbb3, trim: 0x8f7a60, roof: 'tile', sign: JADE },
    { w: 18, floors: 3, wall: 0xcdbfa6, trim: 0x9a8a70, roof: 'flat', sign: GOLD },
    { w: 24, floors: 4, wall: 0xe8e0cf, trim: 0xb9a98e, roof: 'tile', sign: JADE },
    { w: 19, floors: 3, wall: 0xc9b394, trim: 0x8a6f50, roof: 'flat', sign: RED },
  ];
  let cursor = -52;
  const faceZ = 4.2;
  const arcZ = 6.8;
  units.forEach((u, ui) => {
    const w = u.w;
    const cx = cursor + w / 2;
    cursor += w;
    const groundH = 4.6;
    const floorH = 3.25;
    const upperH = (u.floors - 1) * floorH + 0.8;
    const topY = groundH + upperH;
    // upper body
    g.add(box(w - 0.2, upperH, 10.2, mat(u.wall), cx, groundH, faceZ - 5.2));
    for (let f = 1; f < u.floors; f++) {
      g.add(box(w - 0.1, 0.24, 0.3, mat(u.trim), cx, groundH + (f - 1) * floorH + 0.2, faceZ + 0.02));
    }
    // projecting curtain-wall bay window on the four-storey units
    if (u.floors === 4) {
      g.add(box(5.8, 2 * floorH + 1.0, 0.9, curtainWall(2, 3, 0), cx, groundH + 0.9, faceZ + 0.4));
      for (const fx of [-2.95, 0, 2.95]) {
        g.add(box(0.22, 2 * floorH + 1.2, 1.05, mat(u.trim), cx + fx, groundH + 0.8, faceZ + 0.42));
      }
      g.add(box(6.4, 0.28, 1.15, mat(u.trim), cx, groundH + 2 * floorH + 1.6, faceZ + 0.42));
    }
    // recessed ground shopfront
    g.add(box(w - 1.0, groundH, 0.3, mat(0x3a3430), cx, 0.3, faceZ - 0.8));
    const bays = Math.max(3, Math.round(w / 4.2));
    const bw = (w - 2.0) / bays;
    for (let b = 0; b < bays; b++) {
      const bx = cx - w / 2 + 1.0 + bw * (b + 0.5);
      const shopColor = [RED, JADE, 0xd9a94e, 0x2f62a8][(b + Math.round(cx)) & 3];
      g.add(box(bw - 0.8, 3.0, 0.22, mat(DARK_GLASS), bx, 0.55, faceZ - 0.62));
      g.add(box(bw - 1.4, 1.7, 0.26, mat(0xc8a471), bx - 0.25, 0.75, faceZ - 0.6));
      g.add(box(bw - 2.2, 2.9, 0.26, mat(0x5d4630), bx + bw / 2 - 0.75, 0.55, faceZ - 0.58));
      // fabric awning over the shopfront
      const aw = box(bw - 0.9, 0.16, 1.25, mat((b + ui) % 2 ? 0xb83a2a : 0x2f6a58), bx, groundH - 1.35, faceZ + 0.15);
      aw.rotation.x = 0.22;
      g.add(aw);
      // sign board above shop
      g.add(box(bw - 0.7, 0.8, 0.24, mat(shopColor), bx, groundH - 0.95, faceZ - 0.55));
      for (let k = 0; k < 3; k++) g.add(box(0.3, 0.34, 0.28, mat(WHITE), bx - 0.7 + k * 0.6, groundH - 0.72, faceZ - 0.52));
      g.add(box(bw - 1.5, 0.1, 0.1, warmGlow, bx, groundH - 1.08, faceZ + 0.05));
    }
    // arcade: floor slab, ceiling, arched front wall, cornice beam
    g.add(box(w, 0.35, 3.6, mat(u.trim), cx, groundH - 0.15, arcZ - 1.6));
    const openings = arcadeOpenings(w - 0.4, bays, 0.75, 0.65, 2.75);
    const arc = archedWall(w - 0.2, groundH, 0.5, u.wall, openings);
    arc.position.set(cx, 0.3, arcZ);
    g.add(arc);
    g.add(box(w + 0.2, 0.55, 0.7, mat(u.trim), cx, groundH - 0.25, arcZ));
    g.add(box(w - 1.2, 0.12, 2.4, mat(0x7a7062), cx, groundH - 0.52, arcZ - 1.7));
    g.add(box(w - 2.2, 0.08, 0.18, warmGlow, cx, groundH - 0.62, arcZ - 0.9));
    // upper floor windows, trim, balconies and AC units
    for (let f = 1; f < u.floors; f++) {
      const wy = groundH + 0.45 + (f - 1) * floorH;
      g.add(box(w - 0.3, 0.26, 0.4, mat(u.trim), cx, wy - 0.18, faceZ + 0.06));
      windowRow(g, bays, w, wy + 0.4, faceZ + 0.12, bw, 1.45, 1.85, 0xefe8da, DARK_GLASS);
      if (f === 1) {
        g.add(box(w - 0.5, 0.22, 0.9, mat(u.trim), cx, wy - 0.1, faceZ + 0.45));
        railing(g, w - 0.8, 0.7, wy + 0.12, cx, faceZ + 0.45, 0.72, WHITE, 2.8, 'front');
      }
      if (f === u.floors - 1) {
        for (let b = 0; b < bays; b++) {
          const bx = cx - w / 2 + 1.0 + bw * (b + 0.5);
          g.add(box(bw * 0.62, 0.5, 0.36, mat(u.trim), bx, wy + 2.5, faceZ + 0.18));
          g.add(box(bw * 0.46, 0.2, 0.42, mat(u.wall), bx, wy + 2.72, faceZ + 0.2));
        }
        g.add(box(w - 1.0, 0.18, 0.6, mat(u.trim), cx, wy + 0.2, faceZ + 0.55));
        railing(g, w - 1.2, 0.3, wy + 0.28, cx, faceZ + 0.75, 0.52, WHITE, 3.0, 'front');
      }
      for (let b = 0; b < bays; b += 2) {
        const ax = cx - w / 2 + 1.0 + bw * (b + 0.5) + 1.2;
        g.add(box(0.8, 0.55, 0.35, mat(0xb9bdbe), ax, wy + 2.35, faceZ + 0.3));
      }
    }
    // pilasters at unit edges and rainwater downpipes
    for (const px of [cx - w / 2 + 0.35, cx + w / 2 - 0.35]) {
      g.add(box(0.8, upperH, 0.6, mat(u.trim), px, groundH, faceZ + 0.15));
    }
    for (const px of [cx - w / 2 + 1.15, cx + w / 2 - 1.15]) {
      g.add(box(0.18, upperH, 0.18, mat(0x8f8a80), px, groundH, faceZ + 0.32));
    }
    // upper-floor perpendicular hanging signs on brackets
    for (const off of [-0.28, 0.28]) {
      const hx = cx + off * w;
      g.add(box(0.1, 0.1, 1.5, mat(0x4a4f55), hx, groundH + 5.9, faceZ + 0.75));
      g.add(box(0.16, 1.5, 1.1, glowFor(u.sign), hx, groundH + 4.55, faceZ + 1.25));
      g.add(box(0.2, 0.5, 0.6, mat(WHITE), hx, groundH + 5.15, faceZ + 1.25));
    }
    // parapet + decorative pediment with sign
    g.add(box(w, 0.8, 0.5, mat(u.trim), cx, topY, faceZ - 0.1));
    g.add(box(w * 0.38, 1.5, 0.55, mat(u.wall), cx, topY + 0.6, faceZ - 0.08));
    g.add(box(w * 0.3, 0.85, 0.24, mat(u.sign), cx, topY + 0.95, faceZ + 0.22));
    for (let k = -1; k <= 1; k++) g.add(box(0.55, 0.6, 0.28, mat(WHITE), cx + k * 1.15, topY + 1.05, faceZ + 0.25));
    // rooftop billboards on the flat-roof units
    if (ui === 0 || ui === 2 || ui === 4) {
      const bww = w * 0.62;
      const bh = 3.0 + (ui === 2 ? 0.7 : 0);
      const bz = faceZ - 4.6;
      const by = topY + 0.2;
      for (const ox of [-bww / 2 + 0.6, bww / 2 - 0.6]) {
        g.add(box(0.22, bh + 1.3, 0.22, mat(0x4a4f55), cx + ox, by, bz));
      }
      g.add(box(bww, bh, 0.32, mat(u.sign), cx, by + 1.1, bz + 0.2));
      const cols = Math.max(3, Math.round(bww / 2.0));
      for (let k = 0; k < cols; k++) {
        g.add(box(bww / cols - 0.6, bh - 1.1, 0.36, mat(0xf5efdf), cx - bww / 2 + (k + 0.5) * (bww / cols), by + 1.55, bz + 0.23));
      }
      g.add(box(bww + 1.2, 0.18, 0.7, mat(0x4a4f55), cx, by, bz + 0.3));
      g.add(box(bww + 1.0, 0.12, 0.16, warmGlow, cx, by + 0.95, bz + 0.42));
    }
    // big rooftop vertical neon signboard on two units
    if (ui === 1 || ui === 3) {
      const sx = cx + (ui === 1 ? -w * 0.32 : w * 0.3);
      const sh = ui === 1 ? 7.0 : 8.5;
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx - 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(0.22, sh, 0.22, mat(0x4a4f55), sx + 1.2, topY + 0.4, faceZ + 0.3));
      g.add(box(2.6, sh - 0.8, 0.32, glowFor(u.sign), sx, topY + 0.8, faceZ + 0.42));
      const rows = Math.floor((sh - 1.4) / 1.1);
      for (let k = 0; k < rows; k++) g.add(box(1.5, 0.72, 0.36, mat(WHITE), sx, topY + 1.15 + k * 1.08, faceZ + 0.45));
    }
    // roof: flat deck with AC units, or low tile gable
    if (u.roof === 'tile') {
      const gr = gableRoof(w - 1.2, 10.6, 2.4, ROOF_TILE);
      gr.position.set(cx, topY + 0.4, faceZ - 5.2);
      g.add(gr);
    } else {
      g.add(box(w - 1.4, 0.25, 9, mat(0x706c66), cx, topY + 0.45, faceZ - 5.2));
      g.add(box(1.8, 1.4, 1.3, mat(0xb9bdbe), cx - w * 0.22, topY + 0.7, faceZ - 5.0));
      g.add(box(2.0, 1.2, 1.4, mat(0xa9adae), cx + w * 0.18, topY + 0.7, faceZ - 6.2));
      g.add(cyl(0.9, 0.9, 1.9, 8, mat(0xc9c5bc), cx + w * 0.32, topY + 0.7, faceZ - 7.4));
      g.add(cyl(0.05, 0.05, 3.4, 4, mat(0x4a4f55), cx - w * 0.34, topY + 0.7, faceZ - 7.8));
      g.add(box(1.2, 0.06, 0.06, mat(0x4a4f55), cx - w * 0.34, topY + 3.4, faceZ - 7.8));
    }
    // vertical hanging shop signs on the arcade columns
    for (const off of [-0.32, 0.32]) {
      const vx = cx + off * w;
      g.add(box(0.9, 3.4, 0.22, glowFor(u.sign), vx, groundH + 0.7, arcZ + 0.62));
      for (let k = 0; k < 4; k++) g.add(box(0.5, 0.46, 0.26, mat(WHITE), vx, groundH + 1.25 + k * 0.68, arcZ + 0.64));
    }
    // lanterns under the arcade beam
    for (let b = 0; b < bays; b += 1) {
      const lx = cx - w / 2 + 1.0 + bw * (b + 0.5);
      lantern(g, lx, groundH - 0.95, arcZ + 0.35, 0.3);
    }
  });
  // entrance archway at the west end of the street
  const archX = -54.2;
  for (const az of [5.8, 13.8]) {
    g.add(box(2.0, 8.0, 2.0, mat(0xc9a06a), archX, 0.32, az));
    g.add(box(2.4, 1.0, 2.4, mat(0x8b3a2c), archX, 0.32, az));
    g.add(box(2.4, 0.6, 2.4, mat(0x8b3a2c), archX, 8.1, az));
    g.add(sphere(0.4, mat(GOLD, { emissive: 0x8a6a1e }), archX, 9.1, az, 8, 6));
    lantern(g, archX, 6.0, az + (az < 10 ? 1.2 : -1.2), 0.4);
  }
  g.add(box(1.8, 1.5, 9.6, mat(0xd6cbb2), archX, 8.4, 9.8));
  g.add(box(0.35, 1.8, 7.2, mat(0x27364a), archX - 1.0, 8.25, 9.8));
  g.add(box(0.35, 1.8, 7.2, mat(0x27364a), archX + 1.0, 8.25, 9.8));
  for (let k = 0; k < 4; k++) {
    g.add(box(0.42, 1.05, 1.35, mat(GOLD), archX - 1.2, 8.62, 7.5 + k * 1.55));
    g.add(box(0.42, 1.05, 1.35, mat(GOLD), archX + 1.2, 8.62, 7.5 + k * 1.55));
  }
  // street trees, lamps, benches, planters, crosswalks and street furniture
  for (const lx of [-46, -30, -18, 18, 30, 46]) {
    g.add(cyl(0.13, 0.2, 6.2, 8, mat(INK), lx, 0.32, 10.6));
    g.add(sphere(0.48, mat(GOLD, { emissive: 0x6b5216 }), lx, 6.75, 10.6, 8, 6));
    g.add(sphere(0.3, mat(0x4f7449), lx + 0.35, 6.05, 10.6, 6, 4));
    g.add(sphere(0.18, mat(RED), lx + 0.5, 6.3, 10.6, 5, 4));
    g.add(beam(new THREE.Vector3(lx, 5.6, 10.6), new THREE.Vector3(lx + 1.1, 5.6, 10.6), 0.05, 4, mat(INK)));
    lantern(g, lx + 1.05, 5.05, 10.6, 0.3);
  }
  for (const tx of [-36, -12, 12, 36]) tree(g, tx, 10.2, 0.62, 0.35);
  for (const cxx of [-20, 22]) {
    for (let k = -3; k <= 3; k++) g.add(box(0.55, 0.03, 5.2, mat(0xe6dfd0), cxx + k * 1.15, 0.07, 14.5));
  }
  for (let lx = -46; lx <= 46; lx += 8) {
    if (Math.abs(lx + 20) < 5 || Math.abs(lx - 22) < 5) continue;
    g.add(box(2.6, 0.03, 0.16, mat(0xe6dfd0), lx, 0.07, 14.5));
  }
  for (const bx of [-44, -32, 20, 44]) {
    g.add(box(0.7, 0.9, 0.7, mat(0x4a4f55), bx, 0.32, 11.4));
    g.add(box(0.8, 0.14, 0.8, mat(0x2f6a58), bx, 1.22, 11.4));
  }
  // bus-stop style shelter and kiosk on the sidewalk
  g.add(box(5.0, 0.18, 2.0, mat(0x4a4f55), 30, 3.1, 11.2));
  for (const ox of [-2.2, 2.2]) g.add(cyl(0.1, 0.12, 2.8, 6, mat(0x4a4f55), 30 + ox, 0.32, 11.4));
  g.add(box(4.2, 1.9, 0.16, curtainWall(2, 1, 0), 30, 1.05, 11.6));
  g.add(box(1.1, 2.1, 1.1, mat(0x2f6a58), -28, 0.32, 11.4));
  g.add(box(1.5, 0.16, 1.5, mat(0x4a4f55), -28, 2.42, 11.4));
  g.add(box(1.1, 1.0, 0.06, mat(0xf3ead8), -28, 0.9, 12.0));
  for (const bx of [-40, -2, 36]) {
    g.add(box(3.0, 0.16, 0.8, mat(WOOD), bx, 0.85, 10.0));
    g.add(box(0.16, 0.55, 0.7, mat(INK), bx - 1.25, 0.32, 10.0));
    g.add(box(0.16, 0.55, 0.7, mat(INK), bx + 1.25, 0.32, 10.0));
  }
  for (const px of [-50, -18, 6, 30, 48]) {
    g.add(box(2.6, 0.55, 1.4, mat(0xb9b09c), px, 0.32, 9.6));
    g.add(box(2.2, 0.5, 1.0, mat(0x557a4d), px, 0.87, 9.6));
    g.add(sphere(0.42, mat(RED), px, 1.55, 9.6, 6, 5));
    g.add(sphere(0.36, mat(GOLD), px + 0.75, 1.5, 9.6, 6, 5));
  }
  // street vendor carts and pedestrian signal poles
  for (const [kx, kz, col] of [[-8, 8.8, 0xb23a2c], [15, 8.8, 0x2f6a58]] as [number, number, number][]) {
    const cart = new THREE.Group();
    cart.add(box(2.0, 0.9, 1.1, mat(0x8a5a32), 0, 0.35, 0));
    cart.add(box(2.1, 0.16, 1.2, mat(0xd9a94e), 0, 1.25, 0));
    for (const wx of [-0.7, 0.7]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 5, 12), mat(0x2b2f36));
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(wx, 0.05, 0.65);
      cart.add(wheel);
    }
    for (const px of [-0.85, 0.85]) cart.add(cyl(0.05, 0.05, 1.4, 5, mat(0x4a4f55), px, 0.9, -0.5));
    const canopy = box(2.4, 0.14, 1.6, mat(col), 0, 2.25, -0.15);
    canopy.rotation.x = 0.12;
    cart.add(canopy);
    cart.position.set(kx, 0.32, kz);
    g.add(cart);
  }
  for (const px of [-23, 25.5]) {
    g.add(cyl(0.1, 0.14, 4.6, 6, mat(0x4a4f55), px, 0.32, 9.9));
    g.add(box(0.46, 1.15, 0.4, mat(0x2f383c), px, 4.4, 9.9));
    g.add(sphere(0.14, mat(0xff5a4a, { emissive: 0xc33127 }), px, 5.35, 10.12, 5, 4));
    g.add(sphere(0.14, mat(0x5fe0c0, { emissive: 0x1f8a72 }), px, 4.85, 10.12, 5, 4));
  }
  return g;
}

