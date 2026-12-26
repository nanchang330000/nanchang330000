import * as THREE from 'three';
import { type Mat, INK, RED, GOLD, WHITE, GRANITE, GRANITE_DARK, ROOF_OCHRE, WOOD, mat, roofMat, box, cyl, sphere, stairs, railing, lantern, hipRoof, starGeometry, tree, curtainWall } from './shared';

export function qiushuiSquare(): THREE.Group {
  const g = new THREE.Group();
  // paved plaza with concentric inlays (116 m across)
  g.add(cyl(58, 58, 0.4, 48, mat(0xe6dfd0), 0, 0, 0));
  for (const [inner, outer, color] of [[54.5, 58, 0xc9c0ad], [40, 43.5, 0xd3c7b2], [29.5, 31.5, 0xd3c7b2]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48), mat(color));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.42;
    g.add(ring);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const strip = box(1.4, 0.05, 24, mat(0xd3c7b2), Math.sin(a) * 43.5, 0.42, Math.cos(a) * 43.5);
    strip.rotation.y = a;
    g.add(strip);
  }
  // fountain basin: stone rim, water, inner island
  const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(28.6, 29.2, 1.0, 40, 1, true), roofMat(0xcfc7b5));
  basinRim.position.y = 0.9;
  g.add(basinRim);
  const rimTop = new THREE.Mesh(new THREE.RingGeometry(25.6, 29.2, 40), mat(0xe0d8c8));
  rimTop.rotation.x = -Math.PI / 2;
  rimTop.position.y = 1.42;
  g.add(rimTop);
  g.add(cyl(25.6, 25.6, 0.18, 40, mat(0x5f9cc4), 0, 0.85, 0));
  const nozzleMat = mat(0x5e6468);
  // stepped central pedestal and inner nozzle cluster
  g.add(cyl(7.8, 8.4, 0.35, 24, mat(0xcfc7b6), 0, 0.9, 0));
  g.add(cyl(5.9, 6.5, 0.5, 24, mat(0xe0d8c8), 0, 1.2, 0));
  g.add(cyl(2.7, 3.3, 0.55, 16, mat(0xbfb7a6), 0, 1.65, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(cyl(0.16, 0.22, 0.4, 6, nozzleMat, Math.cos(a) * 4.2, 1.7, Math.sin(a) * 4.2));
  }
  // warm underwater LED dots around the basin rim
  const poolGlow = mat(0xffe6a8, { emissive: 0xd9a94e, emissiveIntensity: 0.8 });
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.add(sphere(0.22, poolGlow, Math.cos(a) * 26.8, 1.14, Math.sin(a) * 26.8, 6, 4));
  }
  const glowRed = mat(0xff5a4a, { emissive: 0xc33127, emissiveIntensity: 0.8 });
  const glowJade = mat(0x5fe0c0, { emissive: 0x1f8a72, emissiveIntensity: 0.8 });
  const glowBlue = mat(0x6fb6ff, { emissive: 0x2f6fc9, emissiveIntensity: 0.8 });
  for (const [count, rr, m] of [[16, 9.5, glowRed], [20, 15.5, glowJade], [24, 20.8, glowBlue]] as [number, number, Mat][]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.add(sphere(0.2, m, Math.cos(a) * rr, 1.12, Math.sin(a) * rr, 5, 4));
    }
  }
  // static nozzle rings so the dry pool reads as a fountain
  for (const [count, r] of [[12, 9], [16, 15], [20, 20.5], [24, 24.6]] as [number, number][]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.add(cyl(0.18, 0.24, 0.35, 6, nozzleMat, Math.cos(a) * r, 1.03, Math.sin(a) * r));
    }
  }
  // animated jets (hidden until the fountain window; engine pulses scale.y)
  const jets = new THREE.Group();
  jets.name = 'fountainJets';
  jets.userData.dynamic = true;
  const jetMat = new THREE.MeshLambertMaterial({ color: 0xdff3ff, transparent: true, opacity: 0.85, emissive: 0x1f3e54 });
  const jet = (x: number, z: number, h: number, rBase: number, rTop: number, baseY = 1.1): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rTop, rBase, h, 6);
    geo.translate(0, h / 2, 0);
    const mesh = new THREE.Mesh(geo, jetMat);
    mesh.position.set(x, baseY, z);
    return mesh;
  };
  const mainJet = jet(0, 0, 128, 1.35, 0.65);
  mainJet.name = 'mainJet';
  jets.add(mainJet);
  const rings: [number, number, number, number][] = [[12, 9, 22, 0.4], [16, 15, 15, 0.34], [20, 20.5, 9, 0.28], [24, 24.6, 5, 0.22]];
  for (const [count, r, h, rb] of rings) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      jets.add(jet(Math.cos(a) * r, Math.sin(a) * r, h, rb, 0.12, 1.15));
    }
  }
  jets.visible = false;
  g.add(jets);
  g.userData.fountainJets = jets;

  // riverside viewing terrace on the east (+x) edge
  g.add(box(10, 0.55, 44, mat(0xd9d0bd), 50, 0, 0));
  railing(g, 2, 43, 0.55, 54.8, 0, 1.0, WHITE);
  const eastSteps = new THREE.Group();
  stairs(eastSteps, 12, 3, 0xd9d0bd, 0, 0, 0.55, 0, 1, 1.0);
  eastSteps.rotation.y = Math.PI / 2;
  eastSteps.position.set(55, 0, 0);
  g.add(eastSteps);
  // lower riverside boardwalk and two more stair flights
  g.add(box(5, 0.35, 46, mat(0xcfc7b6), 57.6, 0, 0));
  for (const zz of [-14, 14]) {
    const flight = new THREE.Group();
    stairs(flight, 8, 2, 0xd9d0bd, 0, 0, 0.4, 0, 1, 1.0);
    flight.rotation.y = Math.PI / 2;
    flight.position.set(55, 0, zz);
    g.add(flight);
  }
  // four tall riverside light columns
  for (const zz of [-20, -9, 9, 20]) {
    g.add(cyl(0.34, 0.5, 7.4, 8, mat(0x8a7f6a), 48.2, 0.52, zz));
    g.add(box(1.2, 0.3, 1.2, mat(0x8a7f6a), 48.2, 7.8, zz));
    g.add(sphere(0.55, mat(GOLD, { emissive: 0x8a6a1e }), 48.2, 8.5, zz, 8, 6));
  }
  // riverside benches and planters facing the river
  for (const bz of [-15, -5, 5, 15]) {
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.0, 0.68, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.25, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.25, 0, 0));
    bench.position.set(51.8, 0.55, bz);
    bench.rotation.y = Math.PI / 2;
    g.add(bench);
  }
  for (const pz of [-20, -10, 10, 20]) {
    g.add(box(2.2, 0.55, 2.2, mat(0xbdb4a0), 57.8, 0.35, pz));
    g.add(box(1.8, 0.45, 1.8, mat(0x557a4d), 57.8, 0.9, pz));
    for (const [ox, oz] of [[-0.42, -0.32], [0.42, -0.28], [0, 0.36]]) {
      const m = sphere(0.32, mat(0x4d7d4e), 57.8 + ox, 1.38, pz + oz, 8, 6);
      m.scale.set(1.2, 0.58, 1.15);
      g.add(m);
      g.add(sphere(0.11, mat(pz > 0 ? GOLD : RED), 57.8 + ox, 1.58, pz + oz, 8, 6));
    }
  }

  // lamp posts, benches, flower beds
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 46;
    const lz = Math.sin(a) * 46;
    g.add(cyl(0.16, 0.24, 4.6, 8, mat(INK), lx, 0.4, lz));
    g.add(sphere(0.5, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.3, lz, 8, 6));
    // bench facing the pool
    const bx = Math.cos(a) * 34;
    const bz = Math.sin(a) * 34;
    const bench = new THREE.Group();
    bench.add(box(3.2, 0.18, 0.9, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.2, 0.7, 0.16, mat(WOOD), 0, 0.75, -0.42));
    bench.add(box(0.18, 0.55, 0.8, mat(INK), -1.35, 0, 0));
    bench.add(box(0.18, 0.55, 0.8, mat(INK), 1.35, 0, 0));
    bench.position.set(bx, 0.4, bz);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const fx = Math.cos(a) * 36.5;
    const fz = Math.sin(a) * 36.5;
    const bed = new THREE.Group();
    bed.add(box(5.0, 0.5, 2.4, mat(0xbdb4a0), 0, 0.4, 0));
    bed.add(box(4.6, 0.5, 2.0, mat(0x557a4d), 0, 0.9, 0));
    for (let k = -1; k <= 1; k++) {
      const tuft = sphere(0.46, mat(0x4b7c4d), k * 1.35, 1.36, 0, 8, 6);
      tuft.scale.set(1.22, 0.52, 1.15);
      bed.add(tuft);
      for (const [ox, oz] of [[-0.22, 0.14], [0.22, -0.10], [0.02, 0.24]]) {
        bed.add(sphere(0.11, mat((i + k) % 2 ? RED : GOLD), k * 1.35 + ox, 1.56, oz, 7, 5));
      }
    }
    bed.position.set(fx, 0, fz);
    bed.rotation.y = -a + Math.PI / 2;
    g.add(bed);
  }
  // large stone flower urns at the four cardinal points and a second ring of benches
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const ux = Math.cos(a) * 37.8;
    const uz = Math.sin(a) * 37.8;
    g.add(box(2.2, 0.5, 2.2, mat(0xbdb4a0), ux, 0.4, uz));
    g.add(cyl(0.85, 0.6, 1.0, 10, mat(0xd9d0bd), ux, 0.9, uz));
    g.add(sphere(0.75, mat(0x557a4d), ux, 2.0, uz, 6, 5));
    g.add(sphere(0.3, mat(k % 2 ? GOLD : RED), ux + 0.2, 2.55, uz + 0.15, 5, 4));
  }
  for (let i = 0; i < 8; i++) {
    // Offset by PI/8 from lamp posts so benches never get impaled by lamps at radius 46.
    const a = (i / 8) * Math.PI * 2;
    const bench = new THREE.Group();
    bench.add(box(3.0, 0.18, 0.85, mat(WOOD), 0, 0.55, 0));
    bench.add(box(3.0, 0.68, 0.15, mat(WOOD), 0, 0.73, -0.4));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), -1.25, 0, 0));
    bench.add(box(0.16, 0.5, 0.75, mat(INK), 1.25, 0, 0));
    bench.position.set(Math.cos(a) * 46.2, 0.42, Math.sin(a) * 46.2);
    bench.rotation.y = -a + Math.PI / 2;
    g.add(bench);
  }
  // two ochre-roofed park pavilions on the west side
  for (const sz of [-1, 1]) {
    const px = -32.5;
    const pz = sz * 32.5;
    g.add(box(6, 0.35, 6, mat(0xd9d0bd), px, 0.4, pz));
    for (const cx of [-2.2, 2.2]) for (const cz of [-2.2, 2.2]) {
      g.add(cyl(0.26, 0.3, 4.2, 8, mat(0x8c1f14), px + cx, 0.75, pz + cz));
    }
    g.add(box(5.0, 0.5, 5.0, mat(0x8a5a32), px, 4.4, pz));
    const pr = hipRoof(7.4, 7.4, 2.2, ROOF_OCHRE, { ridge: false, cornerLift: 1.1, fasciaColor: 0x8a6a2a, curve: 1.15 });
    pr.position.set(px, 4.9, pz);
    g.add(pr);
    g.add(sphere(0.32, mat(GOLD), px, 7.3, pz, 6, 5));
  }

  // four flag banner poles on the diagonals
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const bx = Math.cos(a) * 43.5;
    const bz = Math.sin(a) * 43.5;
    g.add(cyl(0.14, 0.2, 8.2, 8, mat(0xbfc6cc), bx, 0.4, bz));
    g.add(sphere(0.24, mat(GOLD), bx, 8.75, bz, 6, 5));
    const banner = box(0.9, 4.0, 0.12, mat(k % 2 ? 0x2f6a58 : 0xb23a2c), bx + Math.cos(a) * 0.55, 4.3, bz + Math.sin(a) * 0.55);
    banner.rotation.y = -a + Math.PI / 2;
    g.add(banner);
    g.add(box(0.5, 0.5, 0.16, mat(GOLD), bx + Math.cos(a) * 0.55, 6.4, bz + Math.sin(a) * 0.55));
  }

  // ring of street trees and curved lawn arcs between the radial strips
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 12;
    tree(g, Math.cos(a) * 51.0, Math.sin(a) * 51.0, 0.78, 0.42);
    const arc = new THREE.Mesh(new THREE.RingGeometry(48.8, 53.6, 10, 1, a - 0.26, 0.52), mat(0x6d8f5e));
    arc.rotation.x = -Math.PI / 2;
    arc.position.y = 0.44;
    g.add(arc);
    for (const k of [-2, -1, 1, 2]) {
      const fa = a + k * 0.072;
      const fr = 51.2 + (k % 2 ? 0.35 : -0.35);
      const leafMound = sphere(0.44, mat(k % 2 ? 0x4d7d4e : 0x5b8d54), Math.cos(fa) * fr, 0.54, Math.sin(fa) * fr, 10, 8);
      leafMound.scale.set(1.25, 0.52, 1.15);
      g.add(leafMound);
      for (let b = 0; b < 3; b++) {
        const ba = fa + (b - 1) * 0.0045;
        const br = fr + (b === 1 ? 0.12 : -0.10);
        const blossom = sphere(0.11, mat((k + b) % 2 ? GOLD : RED), Math.cos(ba) * br, 0.72, Math.sin(ba) * br, 8, 6);
        blossom.scale.y = 0.72;
        g.add(blossom);
      }
    }
  }
  // decorative outer ring inlay and low bollard lights
  const inlay = new THREE.Mesh(new THREE.RingGeometry(44.6, 46.2, 48), mat(0xcfc4ae));
  inlay.rotation.x = -Math.PI / 2;
  inlay.position.y = 0.44;
  g.add(inlay);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const tile = box(1.5, 0.05, 1.5, mat(0xc9a25a), Math.sin(a) * 45.4, 0.43, Math.cos(a) * 45.4);
    tile.rotation.y = a;
    g.add(tile);
    g.add(cyl(0.14, 0.18, 1.0, 6, mat(0x5e6468), Math.cos(a) * 39.2, 0.4, Math.sin(a) * 39.2));
    g.add(sphere(0.22, poolGlow, Math.cos(a) * 39.2, 1.55, Math.sin(a) * 39.2, 6, 4));
  }
  // west entrance portal with name plaque, urns and flags
  const portalZ = -53;
  for (const sx of [-1, 1]) {
    g.add(box(2.6, 6.4, 2.6, mat(0xe4dbca), sx * 7.2, 0.4, portalZ));
    g.add(box(2.8, 1.2, 2.8, mat(0xc9c0ad), sx * 7.2, 0.4, portalZ));
    g.add(box(3.0, 0.5, 3.0, mat(0xd9d0bd), sx * 7.2, 6.8, portalZ));
    g.add(sphere(0.36, mat(GOLD, { emissive: 0x8a6a1e }), sx * 7.2, 7.65, portalZ, 8, 6));
    // stone urn beside each pylon
    g.add(box(1.3, 0.7, 1.3, mat(GRANITE_DARK), sx * 4.4, 0.4, portalZ + 2.4));
    g.add(cyl(0.62, 0.42, 0.9, 10, mat(GRANITE), sx * 4.4, 1.1, portalZ + 2.4));
    // red flag on the approach
    g.add(cyl(0.09, 0.15, 9.5, 6, mat(0xbfc6cc), sx * 12.2, 0.4, portalZ + 0.5));
    g.add(box(3.6, 2.2, 0.08, mat(RED), sx * 12.2 + 1.85, 7.4, portalZ + 0.5));
  }
  g.add(box(17.6, 1.5, 2.2, mat(0xd9d0bd), 0, 6.35, portalZ));
  g.add(box(10.8, 1.7, 0.3, mat(0x27364a), 0, 6.25, portalZ + 1.18));
  for (let i = -1; i <= 2; i++) g.add(box(1.25, 1.05, 0.36, mat(GOLD), (i - 0.5) * 2.2, 6.58, portalZ + 1.22));
  return g;
}

export function bayiSquare(): THREE.Group {
  const g = new THREE.Group();
  // 八一广场与八一南昌起义纪念塔：纪念塔总高约 53.6 m，花岗岩塔身、
  // 竖排金字碑文与红星，顶部红旗与细长天线；四周草坪花坛与五根旗杆。
  const GRANITE_L = 0xc9c3b4;
  const GRANITE_M = 0xb3ada0;
  const GRANITE_D2 = 0x8e8a7e;
  const RELIEF = 0x8f8066;
  const FLAG_RED = 0xc43226;

  // square paving and central circular plaza
  g.add(box(230, 0.4, 190, mat(0xdad2c1), 0, 0, 0));
  g.add(cyl(46, 46, 0.12, 40, mat(0xe6dfd0), 0, 0.4, 0));
  for (const [inner, outer] of [[30, 32.5], [17, 19]] as [number, number][]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 40), mat(0xcfc4ae));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.54;
    g.add(ring);
  }
  // cross paths
  g.add(box(9, 0.08, 180, mat(0xcfc5b1), 0, 0.4, 0));
  g.add(box(220, 0.08, 9, mat(0xcfc5b1), 0, 0.4, 0));
  // concentric paving inlays and radial strips
  for (const [inner, outer] of [[34.0, 35.2], [43.8, 45.0]] as [number, number][]) {
    const r = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48), mat(0xcfc4ae));
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.55;
    g.add(r);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strip = box(0.9, 0.05, 13, mat(0xcfc4ae), Math.cos(a) * 25.5, 0.54, Math.sin(a) * 25.5);
    strip.rotation.y = -a + Math.PI / 2;
    g.add(strip);
  }
  // lawn parterres with hedges and flowers in four quadrants
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = sx * 62;
    const pz = sz * 48;
    g.add(box(46, 0.28, 30, mat(0xcdc4b0), px, 0.4, pz));
    g.add(box(42, 0.24, 26, mat(0x7d9a68), px, 0.68, pz));
    for (const [hx, hz, hw, hd] of [[0, 12.4, 42, 1.2], [0, -12.4, 42, 1.2], [20.4, 0, 1.2, 26], [-20.4, 0, 1.2, 26]] as [number, number, number, number][]) {
      g.add(box(hw, 0.75, hd, mat(0x4f7449), px + hx, 0.68, pz + hz));
    }
    for (let i = -2; i <= 2; i++) {
      const m = sphere(0.92, mat(0x4b7d4e), px + i * 7, 1.05, pz, 8, 6);
      m.scale.set(1.3, 0.55, 1.15);
      g.add(m);
      for (const [ox, oz] of [[-0.45, 0.25], [0.45, -0.2], [0, -0.42]]) {
        g.add(sphere(0.18, mat(i % 2 ? RED : GOLD), px + i * 7 + ox, 1.46, pz + oz, 7, 5));
      }
    }
    for (let k = -3; k <= 3; k++) {
      for (const dz of [5.4, -5.4]) {
        const m = sphere(0.56, mat(0x558453), px + k * 5.6, 0.96, pz + dz, 8, 6);
        m.scale.set(1.25, 0.52, 1.1);
        g.add(m);
        g.add(sphere(0.14, mat((k + (dz > 0 ? 0 : 1)) % 2 ? 0xb83a2a : GOLD), px + k * 5.6, 1.24, pz + dz, 7, 5));
      }
    }
    tree(g, px + sx * 17, pz, 0.85, 0.9);
    tree(g, px - sx * 17, pz + sz * 10, 0.8, 0.9);
    tree(g, px + sx * 10, pz - sz * 10, 0.8, 0.9);
  }
  for (const [tx, tz] of [[-36, 30], [36, 30], [-36, -30], [36, -30]] as [number, number][]) {
    tree(g, tx, tz, 0.85, 0.4);
  }

  // stepped granite podium with relief frieze and broad front staircase
  g.add(box(42, 1.2, 30, mat(GRANITE_D2), 0, 0.4, 0));
  g.add(box(36, 1.4, 24, mat(GRANITE_M), 0, 1.6, 0));
  g.add(box(26, 2.2, 14, mat(GRANITE_L), 0, 3.0, 0));
  stairs(g, 12, 8, GRANITE_M, 0, 0.4, 1.6, 15, 1, 0.8);
  stairs(g, 20, 7, GRANITE_L, 0, 1.6, 3.0, 12, 1, 0.8);
  railing(g, 41.4, 29.4, 1.6, 0, 0, 0.72, WHITE, 2.8, 'front');
  railing(g, 35.4, 23.4, 3.0, 0, 0, 0.85, WHITE, 2.4, 'front');
  // short front rails flanking the upper staircase opening
  for (const sx of [-1, 1]) {
    for (const px of [10.8, 13.8, 16.8]) g.add(box(0.2, 0.9, 0.2, mat(WHITE), sx * px, 3.0, 11.65));
    for (const ry of [0.34, 0.85]) g.add(box(7.0, 0.13, 0.2, mat(WHITE), sx * 13.8, 3.0 + ry, 11.65));
  }
  // relief frieze band around the upper podium
  for (const zf of [1, -1]) {
    g.add(box(23, 1.7, 0.24, mat(RELIEF), 0, 3.3, zf * 7.1));
    for (let i = -4; i <= 4; i++) {
      g.add(box(1.85, 1.15, 0.3, mat(i % 2 ? 0x7d6f57 : 0x9a8868), i * 2.5, 3.55, zf * 7.16));
    }
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.24, 1.7, 10, mat(RELIEF), sx * 13.1, 3.3, 0));
    for (let i = -3; i <= 3; i++) g.add(box(0.3, 1.15, 1.1, mat(0x7d6f57), sx * 13.16, 3.55, i * 1.3));
  }

  // pedestal blocks and tapered granite shaft
  g.add(box(9.0, 3.2, 7.0, mat(GRANITE_L), 0, 5.2, 0));
  g.add(box(6.0, 3.6, 5.2, mat(GRANITE_M), 0, 8.4, 0));
  // carved vertical grooves on the lower pedestal
  for (const zf of [1, -1]) {
    for (let i = -2; i <= 2; i++) g.add(box(0.9, 2.4, 0.24, mat(GRANITE_M), i * 1.6, 5.6, zf * 3.55));
  }
  // bronze-relief figure panels on the four sides of the upper pedestal
  for (const zf of [1, -1]) {
    g.add(box(5.2, 1.9, 0.22, mat(RELIEF), 0, 9.25, zf * 2.66));
    for (let i = -2; i <= 2; i++) g.add(box(0.78, 1.35, 0.28, mat(i % 2 ? 0x7d6f57 : 0xa08c6a), i * 1.0, 9.52, zf * 2.7));
  }
  for (const sx of [-1, 1]) {
    g.add(box(0.22, 1.9, 4.2, mat(RELIEF), sx * 3.06, 9.25, 0));
    for (let i = -1; i <= 1; i++) g.add(box(0.28, 1.35, 1.05, mat(0x7d6f57), sx * 3.1, 9.52, i * 1.25));
  }

  const sections: [number, number, number][] = [[5.4, 9.6, 12.0], [5.0, 9.0, 21.6], [4.6, 8.4, 30.6]];
  for (const [w, h, sy] of sections) {
    g.add(box(w, h, w, mat(GRANITE_L), 0, sy, 0));
    g.add(box(w + 0.14, 0.26, w + 0.14, mat(GRANITE_M), 0, sy + 0.16, 0));
    g.add(box(w + 0.25, 0.26, w + 0.25, mat(GRANITE_M), 0, sy + h - 0.26, 0));
    // shallow vertical grooves on the two side faces
    for (const sx of [-1, 1]) {
      for (const off of [-w * 0.26, 0, w * 0.26]) {
        g.add(box(0.16, h - 1.2, w + 0.1, mat(GRANITE_M), sx * (w / 2 + 0.02), sy + 0.6, off));
      }
    }
    // light marble inscription panel on front and back
    for (const zf of [1, -1]) {
      g.add(box(w * 0.56, h - 1.8, 0.22, mat(0xdcd6c6), 0, sy + 0.9, zf * (w / 2 + 0.12)));
    }
  }
  // vertical gold inscription glyphs and star badge
  const glyphRows: [number, number, number][] = [[5.4, 12.0, 3], [5.0, 21.6, 3], [4.6, 30.6, 1]];
  for (const [w, sy, count] of glyphRows) {
    for (let i = 0; i < count; i++) {
      const gy = sy + 1.6 + i * 2.45;
      for (const zf of [1, -1]) {
        g.add(box(1.05, 1.1, 0.28, mat(0xb08a34), 0, gy, zf * (w / 2 + 0.26)));
      }
    }
  }
  for (const zf of [1, -1]) {
    g.add(box(3.3, 3.0, 0.34, mat(GRANITE_M), 0, 36.0, zf * 2.5));
    const star = new THREE.Mesh(starGeometry(1.15, 0.48, 0.25), mat(GOLD));
    star.position.set(0, 37.5, zf * 2.75);
    if (zf < 0) star.rotation.y = Math.PI;
    g.add(star);
  }
  // capital blocks and top sculpture
  g.add(box(6.0, 0.9, 6.0, mat(GRANITE_M), 0, 39.0, 0));
  g.add(box(5.2, 0.8, 5.2, mat(GRANITE_L), 0, 39.9, 0));
  for (const zf of [1, -1]) {
    for (let i = -1; i <= 1; i++) g.add(box(1.1, 0.45, 0.3, mat(GRANITE_D2), i * 1.6, 39.15, zf * 3.02));
  }
  g.add(box(3.8, 3.0, 3.8, mat(GRANITE_L), 0, 40.7, 0));
  g.add(box(2.8, 2.0, 2.8, mat(GRANITE_M), 0, 43.7, 0));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 2.0, 2.0, 4), mat(GRANITE_L));
  cap.rotation.y = Math.PI / 4;
  cap.position.set(0, 46.7, 0);
  g.add(cap);
  // cloud relief blocks under the cap
  for (const zf of [1, -1]) {
    for (const bx of [-1.1, 1.1]) g.add(box(0.7, 0.5, 0.3, mat(GRANITE_M), bx, 41.4, zf * 1.95));
    g.add(box(1.2, 0.4, 0.34, mat(GRANITE_M), 0, 41.6, zf * 1.95));
  }
  // folded red flag sculpture on the upper side and tall antenna to ~53.6 m
  const flagCols = [FLAG_RED, 0xb02a22, 0xd0442f];
  for (let k = 0; k < 4; k++) {
    const f = box(1.5 - k * 0.14, 4.6 - k * 0.4, 0.4, mat(flagCols[k % 3]), 1.0 + k * 0.26, 42.4 + k * 0.18, -0.34 + k * 0.28);
    f.rotation.z = -0.1 - k * 0.045;
    f.rotation.y = 0.08 * (k - 1);
    g.add(f);
  }
  g.add(cyl(0.06, 0.11, 5.9, 6, mat(0x5d6166), 0, 47.7, 0));
  g.add(sphere(0.16, mat(GOLD), 0, 53.6, 0, 6, 4));
  const fStar = new THREE.Mesh(starGeometry(0.52, 0.22, 0.12), mat(GOLD));
  fStar.position.set(1.55, 44.2, 0.76);
  g.add(fStar);
  for (const fx of [-0.28, 0.28]) g.add(box(0.42, 0.16, 0.14, mat(GOLD), 1.55 + fx, 45.35, 0.76));

  // raised flag platform with five flagpoles at the north edge
  g.add(box(48, 0.8, 8, mat(0xe2dbcc), 0, 0.4, -86));
  stairs(g, 16, 2, 0xd9d1bf, 0, 0.4, 1.2, -82, 1, 1.0);
  railing(g, 47, 7.4, 1.2, 0, -86, 0.7, WHITE, 2.6, 'front');
  for (let i = -2; i <= 2; i++) {
    const fx = i * 9;
    g.add(cyl(0.1, 0.15, 14, 6, mat(0xbfc6cc), fx, 1.2, -86));
    g.add(box(4.0, 2.5, 0.08, mat(RED), fx + 2.05, 11.6, -86));
    g.add(sphere(0.18, mat(GOLD), fx, 15.3, -86, 6, 5));
  }
  // underground mall entrances with glass boxes and stone canopies
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ex = sx * 42;
    const ez = sz * 30;
    g.add(box(8.4, 2.8, 5.2, curtainWall(3, 1, 0), ex, 0.4, ez));
    g.add(box(10.4, 0.45, 7.2, mat(0xcfc7b6), ex, 3.1, ez));
    g.add(box(4.2, 0.55, 0.24, mat(0x27364a), ex, 2.55, ez + 2.66));
    for (let k = -1; k <= 1; k++) g.add(box(0.7, 0.35, 0.28, mat(GOLD), ex + k * 1.2, 2.65, ez + 2.7));
    for (const px of [-4.6, 4.6]) for (const pz of [-2.8, 2.8]) {
      g.add(cyl(0.18, 0.22, 2.8, 6, mat(0xcfc7b6), ex + px, 0.4, ez + pz));
    }
  }
  // stone planters with flowers around the outer ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = Math.cos(a) * 50.2;
    const pz = Math.sin(a) * 50.2;
    const planter = new THREE.Group();
    planter.add(box(2.8, 0.6, 1.4, mat(0xb9b09c), 0, 0.4, 0));
    planter.add(box(2.4, 0.4, 1.0, mat(0x557a4d), 0, 1.0, 0));
    for (let k = -1; k <= 1; k++) planter.add(sphere(0.34, mat(i % 2 ? GOLD : RED), k * 0.7, 1.55, 0, 5, 4));
    planter.position.set(px, 0, pz);
    planter.rotation.y = -a + Math.PI / 2;
    g.add(planter);
  }
  // south entrance name stele (granite border on the square-facing back side too)
  g.add(box(14, 2.6, 1.4, mat(0x6e6c66), 0, 0.4, 88));
  g.add(box(11.5, 1.6, 0.3, mat(0x27364a), 0, 1.1, 88.8));
  g.add(box(11.5, 1.6, 0.24, mat(0x4b5158), 0, 1.1, 87.26));
  for (let i = -2; i <= 2; i++) g.add(box(1.25, 1.0, 0.34, mat(GOLD), i * 2.0, 1.4, 88.85));
  // two tall honour flags flanking the south approach
  for (const sx of [-1, 1]) {
    g.add(cyl(0.12, 0.18, 12.5, 6, mat(0xbfc6cc), sx * 24, 0.4, 80));
    g.add(box(4.2, 2.6, 0.08, mat(RED), sx * 24 + 2.15, 9.7, 80));
    g.add(sphere(0.22, mat(GOLD), sx * 24, 12.95, 80, 6, 4));
  }
  // lamp posts around the circular plaza and outer ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 41;
    const lz = Math.sin(a) * 41;
    g.add(cyl(0.16, 0.24, 5.2, 8, mat(INK), lx, 0.5, lz));
    g.add(sphere(0.52, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.9, lz, 8, 6));
    lantern(g, lx - Math.cos(a) * 0.75, 5.15, lz - Math.sin(a) * 0.75, 0.3);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const lx = Math.cos(a) * 55;
    const lz = Math.sin(a) * 55;
    g.add(cyl(0.14, 0.2, 4.2, 8, mat(INK), lx, 0.5, lz));
    g.add(sphere(0.42, mat(GOLD, { emissive: 0x6b5216 }), lx, 5.15, lz, 8, 6));
  }
  // trees along the cross paths, path benches, and flags on the south approach
  for (const [tx, tz] of [[-11, -56], [11, -56], [-11, 56], [11, 56], [-46, -11], [46, -11], [-46, 11], [46, 11]] as [number, number][]) {
    tree(g, tx, tz, 0.85, 0.4);
  }
  for (const bx of [-11.5, 11.5]) {
    for (const bz of [-42, -22, 22, 42]) {
      g.add(box(1.0, 0.16, 3.0, mat(WOOD), bx, 0.82, bz));
      g.add(box(0.16, 0.7, 3.0, mat(WOOD), bx + (bx < 0 ? 0.36 : -0.36), 0.98, bz));
      for (const lz of [-1.15, 1.15]) g.add(box(0.8, 0.45, 0.16, mat(INK), bx, 0.4, bz + lz));
    }
  }
  for (const fx of [-17, -9, 9, 17]) {
    g.add(cyl(0.09, 0.14, 10.5, 6, mat(0xbfc6cc), fx, 0.4, 83));
    g.add(box(3.2, 2.0, 0.08, mat(RED), fx + 1.65, 8.2, 83));
    g.add(sphere(0.18, mat(GOLD), fx, 10.9, 83, 6, 4));
  }
  return g;
}

