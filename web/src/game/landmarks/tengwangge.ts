import * as THREE from 'three';
import { GOLD, STONE, BRONZE, mat, box, cyl, sphere, beam, hipRoof } from './shared';
import { tengwanggeCore } from './tengwanggeCore';

export function tengwangge(): THREE.Group {
  const g = new THREE.Group();
  const YAW = Math.PI / 2 - Math.PI * 17 / 180;
  const A = Math.PI * 17 / 180;
  const WALL = 0x9b3528;
  const COL = 0x7e1e15;
  const STONE = 0x9aa29e;
  const PAVE = 0xafa694;
  const ROOF = 0x2a6b52;
  const ROOF_DARK = 0x1b4335;
  const MARBLE = 0xdcd3c0;
  const ap = (s: number, l = 0): [number, number] => [s * Math.cos(A) - l * Math.sin(A), s * Math.sin(A) + l * Math.cos(A)];

  // Main pavilion: v1 core compressed to the real ~56 m plan and rotated onto the 17° east axis.
  const core = tengwanggeCore();
  core.scale.set(0.72, 1, 1);
  core.rotation.y = Math.PI / 2;
  const axis = new THREE.Group();
  axis.rotation.y = -A;
  axis.add(core);
  g.add(axis);

  const hall = (x: number, z: number, w: number, d: number, h: number, roofH: number, yaw = YAW, wall = WALL): void => {
    const hg = new THREE.Group();
    hg.position.set(x, 0, z);
    hg.rotation.y = yaw;
    hg.add(box(w + 2, 0.6, d + 2, mat(0x878f8c), 0, 0, 0));
    hg.add(box(w, h, d, mat(wall), 0, 0.6, 0));
    hg.add(box(w + 0.5, 0.42, d + 0.5, mat(0x2f6f7d), 0, 0.6 + h - 0.25, 0));
    for (const sx of [-1, 1]) {
      hg.add(box(0.14, 0.6, d - 2.2, mat(0x757d7a), sx * (w / 2 + 0.04), 0.6, 0));
      hg.add(box(0.1, h - 1.0, d - 2.8, mat(0xdcd3c0), sx * (w / 2 + 0.07), 0.6 + 0.62, 0));
      hg.add(box(0.14, h * 0.34, d * 0.34, mat(0x4a1d16), sx * (w / 2 + 0.12), 0.6 + 0.62 + (h - 0.6) * 0.42, 0));
      hg.add(box(0.15, h * 0.30, d * 0.30, mat(0x34231e), sx * (w / 2 + 0.13), 0.6 + 0.62 + (h - 0.6) * 0.44, 0));
    }
    for (let i = -2; i <= 2; i++) {
      hg.add(box(1.5, Math.min(2.2, h * 0.45), 0.16, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), i * (w / 5.6), 0.6 + h * 0.32, d / 2 + 0.09));
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      hg.add(cyl(0.28, 0.32, h, 8, mat(COL), sx * (w / 2 - 0.2), 0.6, sz * (d / 2 - 0.2)));
    }
    const r = hipRoof(w + 3.4, d + 3.4, roofH, ROOF, {
      cornerLift: Math.min(1.5, roofH * 0.65), curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false,
    });
    r.position.y = 0.6 + h + 0.2;
    hg.add(r);
    g.add(hg);
  };
  const pavilion = (x: number, z: number, r: number, yaw = YAW): void => {
    const pg = new THREE.Group();
    pg.position.set(x, 0, z);
    pg.rotation.y = yaw;
    pg.add(box(r * 1.15, 0.5, r * 1.15, mat(STONE), 0, 0, 0));
    pg.add(box(r * 0.68, r * 1.1, r * 0.68, mat(WALL), 0, 0.5, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pg.add(cyl(0.26, 0.3, r * 1.3, 8, mat(COL), sx * r * 0.42, 0.5, sz * r * 0.42));
    }
    const r1 = hipRoof(r * 1.9, r * 1.9, r * 0.45, ROOF, { cornerLift: r * 0.25, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r1.position.y = 0.5 + r * 1.15;
    pg.add(r1);
    pg.add(box(r * 0.5, r * 0.6, r * 0.5, mat(WALL), 0, 0.5 + r * 1.15, 0));
    const r2 = hipRoof(r * 1.35, r * 1.35, r * 0.42, ROOF, { cornerLift: r * 0.22, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r2.position.y = 0.5 + r * 1.65;
    pg.add(r2);
    pg.add(cyl(0.08, 0.16, r * 0.6, 6, mat(GOLD), 0, 0.5 + r * 2.0, 0));
    g.add(pg);
  };
  const plaqueAt = (x: number, y: number, z: number, yaw: number, w: number): void => {
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.rotation.y = yaw;
    pg.add(box(w + 0.4, 1.35, 0.2, mat(GOLD), 0, 0, 0));
    pg.add(box(w, 1.1, 0.26, mat(0x1f2c40), 0, 0.12, 0));
    for (const gx of [-w / 3, 0, w / 3]) pg.add(box(w / 5, 0.55, 0.3, mat(GOLD), gx, 0.4, 0));
    g.add(pg);
  };

  // East plaza paving and axial paths.
  const [px, pz] = ap(86, -2);
  const plaza = box(72, 0.12, 76, mat(PAVE), px, 0, pz);
  plaza.rotation.y = -A;
  g.add(plaza);
  for (const l of [-20, 0, 20]) {
    const [sx0, sz0] = ap(86 + l, 0);
    const strip = box(1.6, 0.06, 72, mat(0x8f8778), sx0, 0.12, sz0);
    strip.rotation.y = -A;
    g.add(strip);
  }
  // East stair approach (simplified as a stepped ramp).
  for (let i = 0; i < 16; i++) {
    const [sx0, sz0] = ap(33 + i * 1.35, 0);
    const step = box(1.0, 0.28 + i * 0.16, i < 8 ? 17 : 13, mat(i % 2 ? STONE : 0xb6bdb8), sx0, 0, sz0);
    step.rotation.y = -A;
    g.add(step);
  }

  // East gate at the street-axis crossing.
  {
    const [gx, gz] = ap(160, 0);
    const gg = new THREE.Group();
    gg.position.set(gx, 0, gz);
    gg.rotation.y = YAW;
    gg.add(box(22, 0.5, 6.4, mat(0x878f8c), 0, 0, 0));
    for (const sx of [-1, 1]) gg.add(box(7.2, 5.4, 4.6, mat(WALL), sx * 6.4, 0.5, 0));
    for (const sx of [-1, 1]) {
      gg.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), sx * 2.85, 0.5, 2.1));
      gg.add(cyl(0.46, 0.5, 6.0, 8, mat(COL), sx * 2.85, 0.5, -2.1));
    }
    gg.add(box(15, 0.55, 4.8, mat(0x275c74), 0, 6.2, 0));
    const r = hipRoof(20, 8.8, 2.6, ROOF, { cornerLift: 1.4, curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 6.8;
    gg.add(r);
    g.add(gg);
    plaqueAt(gx, 5.1, gz + 0, YAW, 4.2);
  }
  // East ceremonial paifang beside Rongmen Road.
  {
    const pf = new THREE.Group();
    pf.position.set(212, 0, 63);
    pf.rotation.y = YAW;
    pf.add(box(20, 0.14, 5, mat(0x8f8778), 0, 0, 0));
    for (const [px0, ph] of [[-6.2, 9.2], [6.2, 9.2], [-10.6, 7.4], [10.6, 7.4]] as [number, number][]) {
      pf.add(cyl(0.5, 0.6, ph, 8, mat(COL), px0, 0, 0));
    }
    pf.add(box(15, 0.55, 0.9, mat(0x275c74), 0, 6.4, 0));
    for (const [rx, rw, ry] of [[0, 9.6, 7.6], [-5.2, 4.2, 6.8], [5.2, 4.2, 6.8], [-9.2, 3.8, 5.9], [9.2, 3.8, 5.9]] as [number, number, number][]) {
      const r = hipRoof(rw, 4.2, 1.9, ROOF, { cornerLift: 1.15, curve: 1.2, ridge: Math.abs(rx) < 1, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
      r.position.set(rx, ry, 0);
      pf.add(r);
    }
    g.add(pf);
    plaqueAt(212, 5.9, 63, YAW, 4.6);
  }
  // 25 reconstructed Song-style street shops: 12 on the east row, 13 on the south row.
  const shop = (x: number, z: number, yaw: number): void => {
    const sg = new THREE.Group();
    sg.position.set(x, 0, z);
    sg.rotation.y = yaw;
    sg.add(box(8.2, 5.8, 7.4, mat(WALL), 0, 0, 0));
    sg.add(box(8.6, 0.46, 7.6, mat(0x275c74), 0, 5.5, 0));
    sg.add(box(6.4, 1.7, 0.16, mat(0x7c4a2c, { emissive: 0xffb160, emissiveIntensity: 0.3 }), 0, 1.6, 3.78));
    for (const gx of [-2.2, 0, 2.2]) sg.add(box(0.18, 2.6, 0.2, mat(0x4a1d16), gx, 1.2, 3.84));
    sg.add(box(9.8, 0.5, 8.8, mat(ROOF_DARK), 0, 5.9, 0));
    const r = hipRoof(10.2, 9.0, 1.8, ROOF, { cornerLift: 1.0, curve: 1.2, ridge: true, ridgeColor: GOLD, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 6.4;
    sg.add(r);
    g.add(sg);
  };
  {
    const A0: [number, number] = [168.6, -4.6];
    const B0: [number, number] = [138.6, 95.2];
    const [gx, gz] = ap(160, 0);
    const dx = B0[0] - A0[0], dz = B0[1] - A0[1];
    const rowYaw = Math.atan2(-dx, dz);
    for (let i = 0; i < 12; i++) {
      const t = (i + 0.5) / 12;
      const x = A0[0] + dx * t, z = A0[1] + dz * t;
      if (Math.hypot(x - gx, z - gz) < 10) continue;
      shop(x, z, rowYaw);
    }
    const C0: [number, number] = [129.6, 92.5];
    const D0: [number, number] = [45.3, 56.2];
    const ex = D0[0] - C0[0], ez = D0[1] - C0[1];
    const southYaw = Math.atan2(-ex, ez);
    for (let i = 0; i < 13; i++) {
      const t = (i + 0.5) / 13;
      shop(C0[0] + ex * t, C0[1] + ez * t, southYaw);
    }
  }
  // South gate marble paifang + bronze galloping horse + visitor centre.
  {
    const sg = new THREE.Group();
    sg.position.set(44, 0, 132);
    sg.rotation.y = Math.PI / 2 + 12 * Math.PI / 180;
    sg.add(box(24, 0.12, 7, mat(PAVE), 0, 0, 0));
    for (const [lx, ch] of [[-8.4, 8.6], [-2.8, 9.8], [2.8, 9.8], [8.4, 8.6]] as [number, number][]) {
      sg.add(cyl(0.5, 0.58, ch, 10, mat(MARBLE), lx, 0, 0));
    }
    for (const [lx, rw, ry] of [[0, 8.4, 7.9], [-6.2, 4.8, 7.2], [6.2, 4.8, 7.2], [-10.2, 4.2, 6.4], [10.2, 4.2, 6.4]] as [number, number, number][]) {
      const r = hipRoof(rw, 4.0, 1.9, MARBLE, { cornerLift: 1.15, curve: 1.2, fasciaColor: 0x878f8c, ornaments: false });
      r.position.set(lx, ry, 0);
      sg.add(r);
    }
    g.add(sg);
    const hg = new THREE.Group();
    hg.position.set(23, 0, 121);
    hg.add(box(5.2, 0.5, 3.6, mat(0x878f8c), 0, 0, 0));
    hg.add(box(4.0, 2.0, 2.4, mat(0xd9d0bd), 0, 0.5, 0));
    hg.add(sphere(1.0, mat(BRONZE), 0, 4.0, 0, 8, 6));
    hg.add(sphere(0.45, mat(BRONZE), 1.7, 4.95, 0, 6, 5));
    hg.add(beam(new THREE.Vector3(0.9, 4.25, 0), new THREE.Vector3(1.7, 4.85, 0), 0.24, 6, mat(BRONZE)));
    hg.add(beam(new THREE.Vector3(0.6, 3.85, 0), new THREE.Vector3(1.2, 2.95, 0), 0.13, 5, mat(BRONZE)));
    hg.add(beam(new THREE.Vector3(-0.7, 3.85, 0), new THREE.Vector3(-1.4, 3.35, 0), 0.13, 5, mat(BRONZE)));
    g.add(hg);
  }
  hall(-1, 116, 37, 10, 7.2, 2.6, Math.PI / 2 + 8 * Math.PI / 180);
  // True north/south wing pavilions + open corridors.
  pavilion(-10, 50, 6.2);
  pavilion(11, -67, 6.2);
  for (const [cx, cz, yaw] of [[-3, 38, Math.PI / 2 - 17 * Math.PI / 180], [4, -36, Math.PI / 2 - 17 * Math.PI / 180]] as [number, number, number][]) {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    cg.rotation.y = yaw;
    cg.add(box(4.6, 0.35, 20, mat(STONE), 0, 0.2, 0));
    for (const zz of [-8, -4, 0, 4, 8]) for (const sx of [-1, 1]) cg.add(cyl(0.24, 0.28, 3.8, 8, mat(COL), sx * 2.1, 0, zz));
    const r = hipRoof(6.4, 22, 1.65, ROOF, { cornerLift: 0.9, curve: 1.2, fasciaColor: ROOF_DARK, ornaments: false });
    r.position.y = 4.2;
    cg.add(r);
    g.add(cg);
  }
  // Jiuqu weather bridge following the OSM footbridge polyline: stone base, warm deck, rails and corner lanterns.
  const bridgePts: [number, number][] = [
    [6.1, -77.2], [11.5, -91.1], [21.7, -89.4], [21.3, -85.9], [24.0, -84.2],
    [26.8, -85.3], [31.3, -79.8], [32.9, -82.3], [36.6, -80.5], [37.6, -90.5],
  ];
  for (let i = 1; i < bridgePts.length; i++) {
    const [x1, z1] = bridgePts[i - 1], [x2, z2] = bridgePts[i];
    const len = Math.hypot(x2 - x1, z2 - z1);
    const yaw = Math.atan2(x2 - x1, z2 - z1);
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    const base = box(3.35, 0.28, len + 0.35, mat(0x757d7a), mx, 0.0, mz);
    base.rotation.y = yaw;
    g.add(base);
    const deck = box(3.0, 0.18, len + 0.25, mat(0xb6bdb8), mx, 0.2, mz);
    deck.rotation.y = yaw;
    g.add(deck);
    const runner = box(1.55, 0.06, len + 0.2, mat(0x8f8778), mx, 0.39, mz);
    runner.rotation.y = yaw;
    g.add(runner);
    for (const side of [-1, 1]) {
      const ox = -Math.sin(yaw) * side * 1.38, oz = Math.cos(yaw) * side * 1.38;
      const rail = box(0.14, 0.14, len + 0.2, mat(COL), mx + ox, 1.18, mz + oz);
      rail.rotation.y = yaw;
      g.add(rail);
      const midRail = box(0.1, 0.08, len + 0.16, mat(COL), mx + ox, 0.86, mz + oz);
      midRail.rotation.y = yaw;
      g.add(midRail);
      for (const t of [0, 0.5, 1]) {
        g.add(box(0.24, 1.1, 0.24, mat(0x757d7a), x1 + (x2 - x1) * t + ox, 0.32, z1 + (z2 - z1) * t + oz));
      }
    }
  }
  for (let i = 0; i < bridgePts.length; i++) {
    const [bx, bz] = bridgePts[i];
    const end = i === 0 || i === bridgePts.length - 1;
    g.add(box(end ? 4.2 : 3.3, 0.24, end ? 4.2 : 3.3, mat(0x878f8c), bx, 0.06, bz));
    if (end || i === 2 || i === 4 || i === 6 || i === 8) {
      for (const sx of [-1, 1]) {
        const lx = bx + sx * 1.5, lz = bz - (end && i === 0 ? 1.5 : 0) + (end && i === bridgePts.length - 1 ? 1.5 : 0);
        g.add(cyl(0.2, 0.25, 1.5, 8, mat(0x757d7a), lx, 0.2, lz));
        g.add(box(0.3, 0.34, 0.3, mat(0xd63b2a, { emissive: 0xb5321e, emissiveIntensity: 0.7 }), lx, 1.72, lz));
      }
    }
  }
  // Stone lake embankments around the north lake, pond and south lake.
  const rings: [number, number][][] = [
    [[52.3, -67.5], [59.2, -74.2], [63.1, -96.4], [54.3, -86.4], [41.6, -84.2], [35.8, -96.4], [37.7, -108.6], [34.8, -119.7], [22.1, -120.9], [9.4, -80.8], [52.3, -67.5]],
    [[35.8, -17.4], [39.7, -27.5], [31.9, -38.6], [37.7, -51.9], [44.5, -54.1], [50.4, -45.2], [44.5, -36.3], [56.2, -35.2], [64.0, -26.3], [50.4, -10.8], [44.5, -4.1], [39.7, -13.0], [35.8, -17.4]],
    [[35.8, 35.9], [24.1, 44.8], [10.4, 49.3], [1.6, 41.5], [8.4, 57.1], [6.5, 62.6], [16.2, 57.1], [28.9, 54.8], [24.1, 62.6], [34.8, 59.3], [37.7, 44.8], [35.8, 35.9]],
  ];
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [x1, z1] = ring[i - 1], [x2, z2] = ring[i];
      const ln = Math.hypot(x2 - x1, z2 - z1);
      const wall = box(0.42, 0.58, ln + 0.2, mat(0x757d7a), (x1 + x2) / 2, 0.25, (z1 + z2) / 2);
      wall.rotation.y = Math.atan2(x2 - x1, z2 - z1);
      g.add(wall);
    }
  }
  // Lakeside viewing terrace, garden trees and rockeries.
  g.add(box(8.4, 0.28, 5.2, mat(0x878f8c), 50, 0.14, -63.6));
  for (const [tx, tz, sc] of [[-12, -84, 1], [-4, -112, 0.9], [4, -64, 0.9], [10, -128, 0.9], [48, -130, 0.9], [66, -122, 0.85], [3, -38, 0.9], [24, -58, 0.9], [14, -186, 0.9], [58, -168, 0.85], [88, -150, 0.8], [20, -230, 0.9], [56, -250, 0.9], [34, -300, 0.9], [96, -280, 0.8], [42, -340, 0.9], [62, -374, 0.9], [100, -360, 0.8], [88, -430, 0.8], [124, -440, 0.8], [-24, 34, 0.9], [-22, 68, 0.9], [104, 78, 0.9]] as [number, number, number][]) {
    g.add(cyl(0.16, 0.22, 2.4 * sc, 6, mat(0x7a2c20), tx, 0.2, tz));
    g.add(sphere(1.45 * sc, mat(0x3f6b3a), tx, 3.5 * sc, tz, 8, 6));
    g.add(sphere(0.95 * sc, mat(0x557d48), tx - 0.5 * sc, 4.2 * sc, tz + 0.3 * sc, 8, 6));
  }
  for (const [rx, rz, sc] of [[-11, -70, 1], [7, -124, 0.9], [60, -126, 0.9]] as [number, number, number][]) {
    g.add(sphere(1.25 * sc, mat(0x757d7a), rx, 1.05 * sc, rz, 8, 6));
    g.add(sphere(0.9 * sc, mat(0x757d7a), rx + 1.3 * sc, 0.8 * sc, rz + 0.4 * sc, 8, 6));
  }
  // North garden: 15 named/unnamed halls, pavilions and stages.
  hall(8, -106, 32, 15, 9.2, 3.4);
  pavilion(28, -177, 6.4);
  hall(82, -172, 14, 14, 7.2, 2.6);
  hall(72, -199, 17, 13, 8.4, 2.8);
  hall(40, -267, 16, 14, 8.4, 2.8);
  hall(71, -286, 21, 15, 9.6, 3.2);
  hall(74, -304, 21, 14, 7.6, 2.8);
  pavilion(96, -316, 4.8);
  hall(82, -350, 19, 11, 8.2, 3.0);
  hall(73, -374, 17, 15, 11.2, 3.6);
  hall(93, -394, 21, 17, 9.2, 3.2);
  hall(113, -460, 11, 12, 13.5, 3.8);
  hall(24, -141, 21, 19, 8.2, 2.8);
  hall(73, -113, 26, 6.5, 4.8, 2.2);
  hall(78, -334, 21, 15, 8.6, 3.0);
  // White moon-gate garden wall and flower beds along the northern walk.
  for (const [sx0, sw] of [[-2.0, 10.25], [12.15, 7.85]] as [number, number][]) {
    g.add(box(sw, 3.7, 0.42, mat(0xefe8da), sx0 + sw / 2, 0, -123));
    g.add(box(sw, 0.42, 0.52, mat(0x878f8c), sx0 + sw / 2, 0, -123));
    g.add(box(sw + 0.3, 0.22, 0.72, mat(ROOF_DARK), sx0 + sw / 2, 3.7, -123));
  }
  g.add(box(3.9, 0.75, 0.42, mat(0xefe8da), 10.2, 2.95, -123));
  g.add(box(4.1, 0.22, 0.72, mat(ROOF_DARK), 10.2, 3.7, -123));
  for (let i = 0; i < 12; i++) {
    const a0 = i * Math.PI / 6, a1 = (i + 1) * Math.PI / 6;
    g.add(beam(
      new THREE.Vector3(10.2 + Math.cos(a0) * 1.5, 1.45 + Math.sin(a0) * 1.5, -122.75),
      new THREE.Vector3(10.2 + Math.cos(a1) * 1.5, 1.45 + Math.sin(a1) * 1.5, -122.75),
      0.14, 6, mat(ROOF_DARK),
    ));
  }
  g.add(box(3.2, 0.14, 1.1, mat(STONE), 10.2, 0.02, -123));
  g.add(box(2.0, 0.76, 0.16, mat(GOLD), 10.2, 3.05, -122.7));
  g.add(box(1.6, 0.5, 0.16, mat(0x1f2c40), 10.2, 3.18, -122.65));
  for (const [fx, fz, fyw] of [[4, -119.5, 0], [16.5, -126.5, 0.15], [47, -162, 0.55], [60, -184, -0.35], [57.5, -258, 0.35], [90, -340, 1.25], [56, -366, 1.4], [5, -148, 0.6], [33, -122, 0.25], [46, -288, 0.7], [86, -362, 1.2]] as [number, number, number][]) {
    const fg = new THREE.Group();
    fg.position.set(fx, 0, fz);
    fg.rotation.y = fyw;
    fg.add(box(3.2, 0.34, 1.4, mat(0x878f8c), 0, 0, 0));
    fg.add(box(2.84, 0.16, 1.08, mat(0x3f6b3a), 0, 0.34, 0));
    for (const k of [-1.1, -0.55, 0, 0.55, 1.1]) {
      fg.add(sphere(0.32, mat(0x557d48), k, 0.68, k % 0.55 === 0 ? 0.18 : -0.18, 6, 5));
      if (k === 0) fg.add(sphere(0.15, mat(0xd63b2a), k + 0.1, 0.95, 0.28, 6, 5));
      if (k === 1.1) fg.add(sphere(0.12, mat(0xf2c14e), k - 0.2, 0.98, -0.18, 5, 4));
    }
    g.add(fg);
  }
  // Stone lanterns, garden stele and stone table set along the northern walk.
  for (const [lx, lz] of [[3.2, -116.5], [17.8, -120.2], [35, -134.8], [46.5, -263.8], [86.5, -343.2], [83, -406.8], [68, -382.8], [58.5, -181.5]] as [number, number][]) {
    g.add(box(0.62, 0.16, 0.62, mat(0x757d7a), lx, 0, lz));
    g.add(box(0.28, 1.13, 0.28, mat(0x878f8c), lx, 0.16, lz));
    g.add(box(0.46, 0.36, 0.46, mat(0xb6bdb8), lx, 1.43, lz));
    g.add(box(0.86, 0.12, 0.86, mat(0x757d7a), lx, 1.79, lz));
    g.add(sphere(0.13, mat(0xffdf9e, { emissive: 0xffc66b, emissiveIntensity: 0.8 }), lx, 2.0, lz, 5, 4));
  }
  {
    g.add(box(2.2, 0.34, 1.0, mat(0x757d7a), 32, 0, -134.5));
    g.add(box(1.45, 1.55, 0.34, mat(0x878f8c), 32, 0.56, -134.5));
    g.add(box(1.05, 1.1, 0.08, mat(0x1f2c40), 32, 0.78, -134.28));
    g.add(box(1.85, 0.16, 0.7, mat(ROOF_DARK), 32, 2.11, -134.5));
  }
  {
    g.add(cyl(0.22, 0.32, 0.58, 8, mat(0x878f8c), 38, 0.16, -170.5));
    g.add(cyl(0.86, 0.86, 0.16, 10, mat(0x757d7a), 38, 0.74, -170.5));
    g.add(cyl(0.52, 0.52, 0.03, 10, mat(0xb6bdb8), 38, 0.9, -170.5));
    for (const [ox, oz] of [[1.35, 0], [-1.35, 0], [0, 1.35], [0, -1.35]] as [number, number][]) {
      g.add(cyl(0.32, 0.38, 0.44, 8, mat(0x878f8c), 38 + ox, 0.22, -170.5 + oz));
      g.add(cyl(0.38, 0.38, 0.12, 8, mat(0xb6bdb8), 38 + ox, 0.66, -170.5 + oz));
    }
  }
  // Courtyard low walls, pond rocks, reeds and forecourt medallion.
  for (const sx of [-1, 1]) {
    const wx = 36.5 + sx * 5.3 * Math.cos(YAW);
    const wz = -144.8 - sx * 5.3 * Math.sin(YAW);
    g.add(box(0.42, 0.34, 5.8, mat(0x757d7a), wx, 0, wz).rotateY(YAW));
    g.add(box(0.32, 1.24, 5.8, mat(0xdcd3c0), wx, 0.34, wz).rotateY(YAW));
    g.add(box(0.58, 0.16, 6.1, mat(ROOF_DARK), wx, 1.58, wz).rotateY(YAW));
  }
  for (const [bx, bz] of [[34.5, -57], [59.5, -4.8]] as [number, number][]) {
    for (let k = 0; k < 3; k++) {
      const rr = 0.62 - k * 0.22;
      g.add(sphere(rr * 0.62, mat(0x757d7a), bx + (k - 1) * 0.72, rr * 0.44, bz + (k % 2) * 0.5, 5, 4));
    }
  }
  for (const [rx, rz] of [[12, -78.5], [33, -80], [54, -69.5], [62, -105], [33.5, -53.5], [62, -30], [37.5, -6], [0.5, 39.5], [7, 61], [27.5, 62]] as [number, number][]) {
    for (let k = 0; k < 3; k++) {
      g.add(cyl(0.025, 0.075, 1.15 + 0.28 * k, 4, mat(k % 2 === 0 ? 0x557d48 : 0x3f6b3a), rx + (k - 1) * 0.3, 0, rz + (k % 2) * 0.35 - 0.15));
    }
  }
  g.add(cyl(1.35, 1.35, 0.045, 14, mat(0x8f8778), 36.5, 0.075, -144.8));
  g.add(cyl(0.78, 0.78, 0.05, 12, mat(0xb6bdb8), 36.5, 0.085, -144.8));
  // riverside embankment strip on the Ganjiang side
  const bank = box(4, 1.2, 150, mat(0x878f8c), -45, 0, 30);
  bank.rotation.y = -A;
  g.add(bank);
  return g;
}

