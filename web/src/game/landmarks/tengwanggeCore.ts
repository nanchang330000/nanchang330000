import * as THREE from 'three';
import { INK, RED, GOLD, STONE, WHITE, GRANITE, GRANITE_DARK, ROOF_GREEN, ROOF_GREEN_DARK, BRONZE, mat, box, cyl, sphere, beam, stairs, railing, lantern, hipRoof, gableRoof } from './shared';

export function tengwanggeCore(): THREE.Group {
  const g = new THREE.Group();
  // 明三暗七，三层重檐，绿琉璃瓦、红柱白栏，台座 9.5 m、总高约 57.5 m。
  const WALL = 0x9b3528;
  const COL = 0x7e1e15;
  const LATTICE = 0x4a1d16;
  const FRIEZE = 0x2f6f7d;
  const BALCONY = 0xe9e1cf;

  // Two-level stone terrace (12 m high in reality; 9.5 m here to keep proportions).
  g.add(box(78, 4, 56, mat(STONE), 0, 0, 0));
  g.add(box(74, 0.5, 52, mat(0x878f8c), 0, 3.6, 0));
  g.add(box(66, 5.5, 46, mat(0xb6bdb8), 0, 4, 0));
  g.add(box(64, 0.4, 44, mat(0xa2a9a5), 0, 9.3, 0));
  railing(g, 63.4, 43.4, 9.5, 0, 0, 1.0, WHITE, 2.4);
  stairs(g, 16, 8, STONE, 0, 0, 4, 28, 1, 0.9);
  stairs(g, 14, 11, 0xb6bdb8, 0, 4, 9.5, 22, 1, 0.65);
  // stone relief panels on the terrace walls
  for (const sx of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      g.add(box(5.0, 2.2, 0.26, mat(0x8a9290), sx * 33.2, 5.3, i * 8.4));
    }
  }

  const y0 = 9.5;
  const tier = (
    baseY: number, bodyW: number, bodyD: number, bodyH: number,
    roofW: number, roofD: number, roofH: number, cols: number,
  ): number => {
    const y = baseY;
    const h = bodyH;
    // red wall body, with a foundation sinking into the roof below so no gaps show
    g.add(box(bodyW - 1.6, h + 2.4, bodyD - 1.6, mat(WALL), 0, y - 2.4, 0));
    // side lattice ribbons
    for (const sx of [-1, 1]) {
      const x = sx * (bodyW / 2 - 0.82);
      g.add(box(0.22, h * 0.3, bodyD - 4.4, mat(LATTICE), x, y + h * 0.42, 0));
      g.add(box(0.28, 0.16, bodyD - 4.0, mat(0xc9a25a), x, y + h * 0.42 + h * 0.3, 0));
      for (let k = -2; k <= 2; k++) {
        g.add(box(0.26, h * 0.3, 0.16, mat(0x7a2c20), x, y + h * 0.42, (k * (bodyD - 4.4)) / 5));
      }
    }
    // front/back colonnade + lattice window ribbon + architrave
    const cxs: number[] = [];
    for (let i = 0; i < cols; i++) cxs.push(-bodyW / 2 + 0.9 + (i * (bodyW - 1.8)) / (cols - 1));
    for (const zf of [1, -1]) {
      const zWall = zf * (bodyD / 2 - 0.86);
      g.add(box(bodyW - 3.4, h * 0.3, 0.22, mat(LATTICE), 0, y + h * 0.42, zWall));
      g.add(box(bodyW - 3.0, 0.18, 0.28, mat(0xc9a25a), 0, y + h * 0.42 + h * 0.3, zWall + zf * 0.02));
      g.add(box(bodyW - 3.0, 0.18, 0.28, mat(0xc9a25a), 0, y + h * 0.42 - 0.04, zWall + zf * 0.02));
      const mullions = Math.max(4, Math.round((bodyW - 4.4) / 1.5));
      for (let k = 0; k <= mullions; k++) {
        const mx = -(bodyW - 4.4) / 2 + (k * (bodyW - 4.4)) / mullions;
        g.add(box(0.14, h * 0.3, 0.26, mat(0x7a2c20), mx, y + h * 0.42, zWall + zf * 0.03));
      }
      for (const cx of cxs) g.add(cyl(0.42, 0.46, h, 8, mat(COL), cx, y, zf * (bodyD / 2 - 0.55)));
      g.add(box(bodyW - 0.4, 0.5, 0.5, mat(COL), 0, y + h - 0.9, zf * (bodyD / 2 - 0.6)));
    }
    // side columns
    for (const sx of [-1, 1]) {
      for (const sz of [-0.3, 0.3]) g.add(cyl(0.42, 0.46, h, 8, mat(COL), sx * (bodyW / 2 - 0.55), y, sz * bodyD));
    }
    // teal-and-gold bracket band under the eave
    g.add(box(bodyW + 1.1, 0.55, bodyD + 1.1, mat(FRIEZE), 0, y + h + 0.05, 0));
    for (const zf of [1, -1]) {
      const n = Math.max(4, Math.round(bodyW / 2.6));
      for (let i = 0; i <= n; i++) {
        const bx = -bodyW / 2 + (i * bodyW) / n;
        g.add(box(0.75, 0.34, 0.3, mat(0xe8d8a8), bx, y + h + 0.16, zf * (bodyD / 2 + 0.55)));
        g.add(box(0.42, 0.18, 0.34, mat(GOLD), bx, y + h + 0.5, zf * (bodyD / 2 + 0.56)));
      }
    }
    // white balustrade on a cream balcony slab
    g.add(box(bodyW + 3.8, 0.35, bodyD + 3.8, mat(BALCONY), 0, y + h - 0.28, 0));
    railing(g, bodyW + 3.6, bodyD + 3.6, y + h + 0.02, 0, 0, 0.95, WHITE, 2.2);

    // lower skirt eave (重檐下层) wrapping the body
    const skirt = hipRoof(bodyW + 4.8, bodyD + 4.4, 1.2, ROOF_GREEN, {
      cornerLift: 0.9, curve: 1.2, fasciaColor: ROOF_GREEN_DARK, ridge: false,
    });
    skirt.position.y = y + Math.max(1.2, h * 0.1);
    g.add(skirt);

    // main glazed roof with deep upturned eaves
    const roof = hipRoof(roofW, roofD, roofH, ROOF_GREEN, {
      cornerLift: Math.min(2.4, roofH * 0.5), curve: 1.18, ridgeColor: GOLD, fasciaColor: ROOF_GREEN_DARK,
      ornaments: true,
    });
    roof.position.y = y + h + 0.72;
    g.add(roof);
    // gold wind bells hanging from the four upturned eave corners
    const bellY = roof.position.y + Math.min(2.4, roofH * 0.5) - 0.45;
    for (const sx of [-1, 1]) for (const zf of [1, -1]) {
      g.add(sphere(0.26, mat(GOLD), sx * roofW * 0.47, bellY, zf * roofD * 0.46, 6, 4));
    }
    // glazed hip ridges following the roof curve from ridge ends to eave corners
    const rl = (roofW - roofD) / 2;
    const lift = Math.min(2.4, roofH * 0.5);
    const hipMat = mat(0x2f8a68);
    for (const sx of [-1, 1]) for (const zf of [1, -1]) {
      const p0 = new THREE.Vector3(sx * rl, roof.position.y + roofH + 0.12, 0);
      const t1 = 0.5;
      const p1 = new THREE.Vector3(
        sx * (roofW / 2 + (rl - roofW / 2) * t1),
        roof.position.y + roofH * Math.pow(t1, 1.18) + lift * Math.pow(1 - t1, 2) + 0.12,
        zf * (roofD / 2) * (1 - t1),
      );
      const p2 = new THREE.Vector3(sx * (roofW / 2 - 0.12), roof.position.y + lift + 0.1, zf * (roofD / 2 - 0.12));
      g.add(beam(p0, p1, 0.15, 5, hipMat));
      g.add(beam(p1, p2, 0.15, 5, hipMat));
    }
    return y + h + 0.72 + roofH;
  };

  const t1 = tier(y0, 38, 22, 11.0, 50, 32.5, 4.8, 9);
  const t2 = tier(t1 - 0.1, 31, 18, 9.0, 43, 27.5, 4.4, 7);
  const t3 = tier(t2 - 0.1, 23, 13.5, 7.6, 34, 21.5, 4.2, 5);

  // glazed ridge-end ornaments (鸱吻) on each tier
  const chiwen = (x: number, y: number, dir: number, sc: number): void => {
    const horn = box(0.6 * sc, 1.7 * sc, 0.55, mat(ROOF_GREEN_DARK), x, y, 0);
    horn.rotation.z = dir * 0.55;
    g.add(horn);
    g.add(sphere(0.34 * sc, mat(GOLD), x - dir * 0.2, y + 1.7 * sc, 0, 6, 5));
  };
  for (const sx of [-1, 1]) {
    chiwen(sx * 8.9, t1 - 0.4, sx, 1.0);
    chiwen(sx * 7.8, t2 - 0.4, sx, 0.9);
    chiwen(sx * 6.3, t3 - 0.4, sx, 0.8);
  }

  // gold finial / gourd on the top ridge
  g.add(cyl(0.6, 0.95, 0.8, 8, mat(GOLD), 0, t3 - 0.3, 0));
  g.add(sphere(0.95, mat(GOLD), 0, t3 + 0.95, 0, 10, 8));
  g.add(sphere(0.62, mat(GOLD), 0, t3 + 2.15, 0, 8, 6));
  g.add(cyl(0.12, 0.26, 2.4, 6, mat(GOLD), 0, t3 + 2.7, 0));

  // central gable porch (抱厦) on the first roof
  {
    const gy = t1 - 3.7;
    const gz = 13.0;
    const gr = gableRoof(9.6, 10.8, 3.3, ROOF_GREEN);
    gr.position.set(0, gy, gz);
    g.add(gr);
    const tri = (w: number, h: number, color: number, z: number): void => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0);
      s.lineTo(w / 2, 0);
      s.lineTo(0, h);
      s.closePath();
      const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: false }), mat(color));
      mesh.position.set(0, gy, gz + 5.4 + z);
      g.add(mesh);
    };
    tri(10.4, 3.6, ROOF_GREEN_DARK, 0.0);
    tri(8.8, 3.05, 0xf0e4c8, 0.12);
    g.add(box(9.6, 0.3, 0.4, mat(GOLD), 0, gy - 0.05, gz + 5.7));
    g.add(sphere(0.55, mat(GOLD), 0, gy + 1.2, gz + 5.8, 8, 6));
  }

  // terrace lantern posts, side staircases and corner flagpoles
  for (const lx of [-28, -20, -12, 12, 20, 28]) {
    g.add(cyl(0.26, 0.34, 2.6, 8, mat(0xd9d0bd), lx, 9.5, 22.2));
    g.add(box(0.8, 0.18, 0.8, mat(0xa2a9a5), lx, 12.0, 22.2));
    lantern(g, lx, 12.7, 22.2, 0.42);
  }
  for (const sx of [-1, 1]) {
    stairs(g, 6, 5, STONE, sx * 25, 0, 4, 28, 1, 0.85);
    g.add(cyl(0.14, 0.2, 11.5, 6, mat(0xbfc6cc), sx * 31.2, 9.5, 20.5));
    g.add(box(4.4, 2.6, 0.08, mat(RED), sx * 31.2 + 2.25 * sx, 17.6, 20.5));
    g.add(sphere(0.24, mat(GOLD), sx * 31.2, 21.1, 20.5, 6, 5));
  }

  // blue plaques with gold frames and glyphs (front and back of every tier)
  const plaque = (yBottom: number, zFace: number, w: number, h: number, glyphs: number): void => {
    for (const zf of [1, -1]) {
      g.add(box(w + 0.6, h + 0.55, 0.28, mat(GOLD), 0, yBottom, zf * (zFace + 0.16)));
      g.add(box(w, h, 0.36, mat(0x1f2c40), 0, yBottom + 0.27, zf * (zFace + 0.2)));
      for (let i = 0; i < glyphs; i++) {
        const gx = (i - (glyphs - 1) / 2) * (w / (glyphs + 0.3));
        g.add(box(w / (glyphs + 1.5), h * 0.56, 0.4, mat(GOLD), gx, yBottom + 0.27 + h * 0.22, zf * (zFace + 0.24)));
      }
    }
  };
  plaque(45.2, 6.3, 7.0, 1.9, 3);
  plaque(32.9, 8.6, 5.6, 1.65, 4);
  plaque(18.1, 10.6, 6.4, 1.85, 4);

  // red lanterns under the first-tier eave, front and back
  for (const sx of [-13, -5, 5, 13]) {
    lantern(g, sx, 20.3, 13.8, 0.48);
    lantern(g, sx, 20.3, -13.8, 0.48);
  }
  // stone podium ornaments with bronze urns and plaza lamp posts
  for (const sx of [-11, 11]) {
    g.add(box(2.2, 1.4, 2.2, mat(GRANITE_DARK), sx, 0, 33.5));
    g.add(box(1.6, 1.3, 1.6, mat(GRANITE), sx, 1.4, 33.5));
    g.add(cyl(0.85, 0.55, 1.1, 10, mat(BRONZE), sx, 2.7, 33.5));
    g.add(cyl(0.95, 0.95, 0.16, 10, mat(0x6f5530), sx, 3.8, 33.5));
  }
  for (const lx of [-17, 17, -34, 34]) {
    g.add(cyl(0.18, 0.26, 5.4, 8, mat(INK), lx, 0.3, 31.5));
    g.add(sphere(0.52, mat(GOLD, { emissive: 0x6b5216 }), lx, 6.2, 31.5, 8, 6));
  }

  // ---- scenic complex (simplified mirror of the GLB) ----
  const PAVE = 0xafa694;
  const PAVE_DARK = 0x8f8778;
  const MARBLE = 0xdcd3c0;
  const ROOF = 0x2a6b52;
  const ROOF_DARK = 0x1b4335;
  const roofAt = (
    w: number, d: number, h: number, x: number, y: number, z: number,
    yaw = 0, color = ROOF, ridge = false,
  ): THREE.Group => {
    const r = hipRoof(w, d, h, color, {
      cornerLift: Math.min(1.5, h * 0.6), curve: 1.2, ridge, ridgeColor: ridge ? GOLD : undefined,
      fasciaColor: ROOF_DARK, ornaments: false,
    });
    r.position.set(x, y, z);
    r.rotation.y = yaw;
    g.add(r);
    return r;
  };
  // front plaza + side court paving with axial inlay
  g.add(box(68, 0.12, 62, mat(PAVE), 0, 0, 61));
  g.add(box(34, 0.12, 34, mat(PAVE), 47, 0, 17));
  g.add(box(5.2, 0.05, 62, mat(PAVE_DARK), 0, 0.12, 61));
  g.add(box(1.1, 0.06, 62, mat(0xb6bdb8), 0, 0.12, 61));
  for (const zz of [36, 44, 50, 62, 70, 78, 88]) g.add(box(30, 0.05, 1.6, mat(PAVE_DARK), 0, 0.12, zz));
  for (const sx of [-1, 1]) {
    g.add(box(1.4, 0.06, 62, mat(PAVE_DARK), sx * 33, 0.12, 61));
    g.add(box(1.4, 0.06, 34, mat(PAVE_DARK), sx * 33 + 14, 0.12, 17));
  }
  g.add(box(34, 0.06, 1.4, mat(PAVE_DARK), 47, 0.12, 0.7));
  g.add(box(34, 0.06, 1.4, mat(PAVE_DARK), 47, 0.12, 33.3));
  g.add(box(3.2, 0.05, 30, mat(0xb6bdb8), 47, 0.12, 17));
  // paired side halls + covered corridors to the gate
  for (const sx of [-1, 1]) {
    const hx = sx * 26.5;
    g.add(box(15.2, 0.85, 9.7, mat(0xd9d0bd), hx, 0, 51));
    g.add(box(11.8, 5.0, 6.3, mat(WALL), hx, 0.85, 51));
    for (const zf of [-1, 1]) {
      for (const k of [-4, 0, 4]) g.add(cyl(0.32, 0.36, 5.0, 8, mat(COL), hx + k, 0.85, 51 + zf * 2.6));
      g.add(box(8.6, 1.7, 0.16, mat(0x34231e), hx, 2.4, 51 + zf * 3.22));
      for (let k = -3; k <= 3; k++) g.add(box(0.12, 1.7, 0.2, mat(LATTICE), hx + k * 1.2, 2.4, 51 + zf * 3.28));
      g.add(box(11.6, 0.34, 0.42, mat(COL), hx, 5.15, 51 + zf * 2.75));
      g.add(box(11.6, 0.2, 0.16, mat(0x275c74), hx, 5.1, 51 + zf * 3.0));
    }
    g.add(box(12.2, 0.5, 7.0, mat(FRIEZE), hx, 5.85, 51));
    roofAt(16.2, 10.7, 2.4, hx, 6.4, 51, 0, ROOF, true);
    const cx = sx * 14.8;
    g.add(box(10.4, 0.4, 4.6, mat(0xd9d0bd), cx, 0.1, 53));
    for (const px of [-4.6, 0, 4.6]) for (const zf of [-1, 1]) {
      g.add(cyl(0.28, 0.32, 4.3, 8, mat(COL), cx + px, 0.5, 53 + zf * 1.9));
    }
    g.add(box(10.6, 0.46, 4.5, mat(FRIEZE), cx, 4.55, 53));
    roofAt(11.8, 5.6, 1.55, cx, 5.15, 53, 0, ROOF, true);
  }
  // main gate (山门) at z=56: side rooms, open central portal, long glazed roof
  g.add(box(38, 0.5, 8.4, mat(0x878f8c), 0, 0, 56));
  g.add(box(36.6, 0.35, 7.6, mat(0xb6bdb8), 0, 0.5, 56));
  for (const sx of [-1, 1]) {
    g.add(box(7.4, 5.5, 4.6, mat(WALL), sx * 6.8, 0.85, 56));
    for (const zf of [-1, 1]) {
      for (const px of [-1.8, 1.8]) {
        g.add(box(2.4, 2.1, 0.14, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), sx * 6.8 + px, 2.2, 56 + zf * 2.34));
        g.add(box(2.8, 0.18, 0.22, mat(0x7a2c20), sx * 6.8 + px, 2.1, 56 + zf * 2.4));
        g.add(box(2.8, 0.18, 0.22, mat(0x7a2c20), sx * 6.8 + px, 4.2, 56 + zf * 2.4));
      }
      for (const px of [-2.85, 2.85]) g.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), px, 0.85, 56 + zf * 2.2));
      g.add(box(7.2, 0.5, 0.6, mat(COL), 0, 5.8, 56 + zf * 2.2));
      g.add(box(6.8, 0.34, 0.2, mat(0x275c74), 0, 5.9, 56 + zf * 2.52));
      g.add(box(4.6, 1.25, 0.24, mat(0xf2c14e), 0, 7.6, 56 + zf * 2.56));
      g.add(box(4.0, 0.95, 0.3, mat(0x1f2c40), 0, 7.75, 56 + zf * 2.6));
      for (const gx of [-1.2, 0, 1.2]) g.add(box(0.55, 0.5, 0.34, mat(GOLD), gx, 7.95, 56 + zf * 2.64));
    }
  }
  g.add(box(37.2, 0.5, 5.0, mat(FRIEZE), 0, 6.35, 56));
  g.add(box(37.6, 0.18, 5.2, mat(0x275c74), 0, 6.68, 56));
  roofAt(19.2, 9.4, 2.7, 0, 6.9, 56, 0, ROOF, true);
  for (const sx of [-1, 1]) for (const zf of [-1, 1]) {
    lantern(g, sx * 3.6, 6.5, 56 + zf * 3.6, 0.36);
  }
  // 2-column 7-roof paifang at z=83
  g.add(box(34, 0.12, 8, mat(PAVE_DARK), 0, 0, 83));
  g.add(box(30, 0.14, 6.4, mat(PAVE), 0, 0.04, 83));
  for (const [px, ph] of [[-9, 9.6], [9, 9.6], [-15, 7.6], [15, 7.6]] as [number, number][]) {
    g.add(cyl(0.46, 0.55, ph, 8, mat(COL), px, 0, 83));
    g.add(cyl(0.62, 0.7, 0.4, 8, mat(0x878f8c), px, 0, 83));
  }
  g.add(box(20.8, 0.55, 0.9, mat(COL), 0, 6.45, 83));
  g.add(box(20.2, 0.5, 0.78, mat(0x275c74), 0, 7.0, 83));
  g.add(box(19.8, 0.42, 0.72, mat(FRIEZE), 0, 7.5, 83));
  g.add(box(13.4, 0.46, 0.78, mat(COL), 0, 5.55, 83));
  g.add(box(13.0, 0.38, 0.68, mat(0x275c74), 0, 6.02, 83));
  for (const zf of [-1, 1]) {
    g.add(box(5.2, 1.35, 0.2, mat(GOLD), 0, 6.55, 83 + zf * 0.55));
    g.add(box(4.6, 1.15, 0.26, mat(0x1f2c40), 0, 6.65, 83 + zf * 0.6));
    for (const gx of [-1.35, 0, 1.35]) g.add(box(0.62, 0.58, 0.3, mat(GOLD), gx, 6.95, 83 + zf * 0.64));
    for (const gx of [-6.8, -3.4, 3.4, 6.8]) lantern(g, gx, 6.0, 83 + zf * 1.0, 0.34);
  }
  for (const [rx, rw, rd, rh, ry] of [
    [0, 11.6, 5.2, 2.45, 8.35], [-7.2, 4.8, 4.5, 1.75, 7.45], [7.2, 4.8, 4.5, 1.75, 7.45],
    [-12.2, 4.6, 4.3, 1.55, 6.55], [12.2, 4.6, 4.3, 1.55, 6.55], [-16.2, 3.4, 4.1, 1.35, 5.55], [16.2, 3.4, 4.1, 1.35, 5.55],
  ] as [number, number, number, number, number][]) {
    roofAt(rw, rd, rh, rx, ry, 83, 0, ROOF, Math.abs(rx) < 10);
  }
  // south gate white marble archway (x=60, z=17, facing +x) + bronze galloping horse
  g.add(box(24, 0.12, 8, mat(PAVE), 60, 0, 17));
  for (const [lz, ch, cr] of [[24.6, 8.8, 0.46], [19.6, 10.2, 0.56], [14.4, 10.2, 0.56], [9.4, 8.8, 0.46]] as [number, number, number][]) {
    g.add(cyl(cr, cr * 1.1, ch, 10, mat(MARBLE), 60, 0, lz));
    g.add(cyl(cr * 1.6, cr * 1.8, 0.55, 10, mat(0x878f8c), 60, 0, lz));
  }
  g.add(box(0.9, 0.6, 5.9, mat(MARBLE), 60, 7.45, 17));
  g.add(box(0.96, 0.34, 5.2, mat(0x878f8c), 60, 7.58, 17));
  for (const sz of [-1, 1]) {
    g.add(box(0.82, 0.55, 5.4, mat(MARBLE), 60, 6.55, 17 + sz * 5.1));
    g.add(box(0.88, 0.3, 4.8, mat(0x878f8c), 60, 6.68, 17 + sz * 5.1));
  }
  for (const [rz, rw, rh, ry] of [[17, 8.0, 2.05, 8.2], [11.8, 4.8, 1.55, 7.35], [22.2, 4.8, 1.55, 7.35], [8.0, 4.0, 1.35, 6.55], [26.0, 4.0, 1.35, 6.55]] as [number, number, number, number][]) {
    const r = hipRoof(rw, 3.9, rh, MARBLE, { cornerLift: 1.2, curve: 1.2, fasciaColor: 0x878f8c, ornaments: false });
    r.rotation.y = Math.PI / 2;
    r.position.set(60, ry, rz);
    g.add(r);
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 1.05, 3.9, mat(GOLD), 60 + sx * 0.62, 6.98, 17));
    g.add(box(0.3, 0.85, 3.3, mat(0x1f2c40), 60 + sx * 0.66, 7.08, 17));
  }
  // bronze horse on plinth
  g.add(box(5.2, 0.5, 3.6, mat(0x878f8c), 49, 0, 17));
  g.add(box(4.0, 2.0, 2.4, mat(0xd9d0bd), 49, 0.5, 17));
  g.add(box(3.8, 0.18, 2.1, mat(MARBLE), 49, 2.5, 17));
  const hb = mat(BRONZE);
  g.add(sphere(1.0, hb, 49, 4.0, 17, 8, 6));
  g.add(sphere(0.45, hb, 50.6, 4.95, 17, 6, 5));
  g.add(beam(new THREE.Vector3(49.85, 4.25, 17), new THREE.Vector3(50.55, 4.85, 17), 0.24, 6, hb));
  g.add(beam(new THREE.Vector3(49.55, 3.85, 17), new THREE.Vector3(50.0, 2.95, 17), 0.13, 5, hb));
  g.add(sphere(0.3, mat(GOLD), 50.05, 2.85, 17, 6, 4));
  g.add(beam(new THREE.Vector3(48.4, 3.85, 17), new THREE.Vector3(47.7, 3.35, 17), 0.13, 5, hb));
  g.add(beam(new THREE.Vector3(48.4, 3.85, 17), new THREE.Vector3(48.1, 2.95, 17), 0.13, 5, hb));
  // plaza trees and lamp posts
  for (const sx of [-1, 1]) {
    for (const zz of [64, 74]) {
      const tx = sx * 22.5;
      g.add(box(2.8, 0.8, 2.8, mat(0x878f8c), tx, 0, zz));
      g.add(cyl(0.16, 0.24, 3.0, 6, mat(0x7a2c20), tx, 0.8, zz));
      g.add(sphere(1.55, mat(0x3f6b3a), tx, 4.1, zz, 7, 5));
      g.add(sphere(1.1, mat(0x557d48), tx - sx * 0.8, 4.9, zz + 0.4, 7, 5));
    }
    for (const zz of [64, 76, 88]) {
      g.add(cyl(0.09, 0.14, 5.0, 6, mat(INK), sx * 18, 0, zz));
      g.add(sphere(0.36, mat(0xffdf9e, { emissive: 0xffc66b, emissiveIntensity: 1.2 }), sx * 18, 5.15, zz, 6, 4));
      lantern(g, sx * 18, 4.1, zz, 0.38);
    }
  }
  // rear riverfront viewing deck
  g.add(box(56, 2.2, 16, mat(0x878f8c), 0, 0, -36));
  g.add(box(53, 0.12, 13, mat(PAVE_DARK), 0, 2.2, -36));
  railing(g, 52, 12.6, 2.32, 0, -36, 0.95, WHITE, 2.4);
  return g;
}

