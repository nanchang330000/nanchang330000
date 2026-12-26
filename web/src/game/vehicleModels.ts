import * as THREE from 'three';

export interface VehiclePalette {
  body: number;
  accent: number;
  trim: number;
  seat: number;
  glass: number;
}

const PALETTES: Record<string, VehiclePalette> = {
  vh_ebike_shared: { body: 0xf2c14e, accent: 0x262b33, trim: 0xf7f1e3, seat: 0x2b2f36, glass: 0x384654 },
  vh_ebike_personal: { body: 0x2f9c8a, accent: 0x183a34, trim: 0xf1e4cd, seat: 0x3a2f26, glass: 0x384654 },
  vh_hongcheng_car: { body: 0xc8402e, accent: 0xf3e6cf, trim: 0xf7f1e3, seat: 0x2c3036, glass: 0x324250 },
  vh_ganjiang_bike: { body: 0x2b7a96, accent: 0x1b2a33, trim: 0xf1e4cd, seat: 0x5a3d2b, glass: 0x384654 },
  vh_banfen_delivery: { body: 0xff9b28, accent: 0x23272e, trim: 0xfff3d4, seat: 0x262930, glass: 0x384654 },
  vh_hongcheng_gt: { body: 0xf4f4f0, accent: 0x1b1e24, trim: 0x1b1e24, seat: 0x242830, glass: 0x263442 },
  vh_ganjiang_cruiser: { body: 0x2e6fd8, accent: 0xeaf2ff, trim: 0xdfe8f5, seat: 0x232a33, glass: 0x30455c },
  vh_hongcheng_xl: { body: 0x2f5d50, accent: 0xd6c49a, trim: 0xf0e7d2, seat: 0x2a2f2d, glass: 0x2f4250 },
  vh_hongdu_rs: { body: 0x7a2f6e, accent: 0xf2d57a, trim: 0xf5eddc, seat: 0x241f28, glass: 0x2c3a4a },
  vh_yuzhang_gt: { body: 0x1c2733, accent: 0xd4a94e, trim: 0xe6ddc8, seat: 0x1b1d22, glass: 0x243647 },
};

export function vehiclePalette(vehicleId?: string, kind = 'ebike'): VehiclePalette {
  if (vehicleId && PALETTES[vehicleId]) return PALETTES[vehicleId];
  if (kind === 'car') return PALETTES.vh_hongcheng_car;
  if (kind === 'bike') return PALETTES.vh_ganjiang_bike;
  return PALETTES.vh_ebike_shared;
}

const CHROME = 0xd2d5d8;
const DARK_METAL = 0x24282e;
const TIRE_RUBBER = 0x1c1f23;
const ROTOR_STEEL = 0xa7aeb5;
const CALIPER_RED = 0xc93528;
const AMBER_LIGHT = 0xffae3d;
const TAIL_RED = 0xdf2f22;
const CAR_TAIL_RED = 0xe8543e;
const HEAD_WARM = 0xffe6a8;
const BRASS = 0xd8a84a;

const plateTexCache = new Map<string, THREE.CanvasTexture>();

function getPlateTexture(key: 'car' | 'ev' | 'bike'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cached = plateTexCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (key === 'car') {
    const grad = ctx.createLinearGradient(0, 0, 0, 56);
    grad.addColorStop(0, '#1d56a8');
    grad.addColorStop(1, '#123a75');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 160, 56);
    ctx.strokeStyle = '#f2f5fa';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 152, 48);
    ctx.fillStyle = '#f7f9fc';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('赣A·8801', 80, 30);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, 56);
    grad.addColorStop(0, '#e8f7ee');
    grad.addColorStop(1, '#58b878');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 160, 56);
    ctx.strokeStyle = '#183a28';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 152, 48);
    ctx.fillStyle = '#14261c';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key === 'bike' ? '赣A·骑行' : '赣A·E088', 80, 30);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateTexCache.set(key, tex);
  return tex;
}

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw, hh);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

function makeRoundedBox(w: number, h: number, d: number, r: number, bevel = 0.015): THREE.BufferGeometry {
  const s = roundedRectShape(Math.max(0.01, w - bevel * 2), Math.max(0.01, h - bevel * 2), Math.max(0.004, r));
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.005, d - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.center();
  return geo;
}

function makeArcBand(innerR: number, outerR: number, startAng: number, endAng: number, width: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.absarc(0, 0, outerR, startAng, endAng, false);
  s.absarc(0, 0, innerR, endAng, startAng, true);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 18,
  });
  geo.translate(0, 0, -width / 2);
  return geo;
}

/** Procedural stylised vehicle with smooth silhouettes, rims, fenders and cockpit details. Forward is +x. */
export function buildVehicleModel(kind = 'ebike', vehicleId?: string): THREE.Group {
  const p = vehiclePalette(vehicleId, kind);
  const group = new THREE.Group();
  group.name = `vehicle_${vehicleId ?? kind}`;
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const glowMats = new Map<number, THREE.MeshBasicMaterial>();
  const mat = (color: number, opts?: { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number }): THREE.MeshStandardMaterial => {
    const key = `${color}_${opts?.roughness ?? ''}_${opts?.metalness ?? ''}_${opts?.opacity ?? ''}`;
    let m = mats.get(key);
    if (!m) {
      const isGlass = color === p.glass;
      const isTire = color === TIRE_RUBBER;
      const isBody = color === p.body;
      const isChrome = color === CHROME || color === 0xdfe8f5 || color === 0xc9c4b8 || color === ROTOR_STEEL;
      const isGold = color === 0xd4a94e || color === BRASS;
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: opts?.roughness ?? (isGlass ? 0.12 : isBody ? 0.28 : isChrome ? 0.22 : isGold ? 0.30 : isTire ? 0.90 : 0.62),
        metalness: opts?.metalness ?? (isGlass ? 0.55 : isChrome ? 0.82 : isGold ? 0.72 : isBody ? 0.24 : 0.06),
        envMapIntensity: isGlass ? 1.25 : isChrome ? 1.15 : isBody ? 0.82 : 0.35,
        transparent: opts?.transparent ?? false,
        opacity: opts?.opacity ?? 1,
      });
      mats.set(key, m);
    }
    return m;
  };
  const glow = (color: number): THREE.MeshBasicMaterial => {
    let m = glowMats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      glowMats.set(color, m);
    }
    return m;
  };

  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent: THREE.Object3D = group): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, rz = 0, basic = false, rx = 0, ry = 0, parent: THREE.Object3D = group): THREE.Mesh =>
    add(new THREE.BoxGeometry(w, h, d), basic ? glow(color) : mat(color), x, y, z, rx, ry, rz, parent);
  const rbox = (w: number, h: number, d: number, r: number, color: number, x: number, y: number, z: number, bevel = 0.015, rz = 0, rx = 0, ry = 0, parent: THREE.Object3D = group): THREE.Mesh =>
    add(makeRoundedBox(w, h, d, r, bevel), mat(color), x, y, z, rx, ry, rz, parent);
  const cyl = (rTop: number, rBot: number, h: number, color: number, x: number, y: number, z: number, rx = 0, rz = 0, seg = 14, basic = false, parent: THREE.Object3D = group): THREE.Mesh =>
    add(new THREE.CylinderGeometry(rTop, rBot, h, seg), basic ? glow(color) : mat(color), x, y, z, rx, 0, rz, parent);
  const strut = (a: [number, number, number], b: [number, number, number], r: number, color: number, seg = 10, parent: THREE.Object3D = group): THREE.Mesh => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const len = Math.max(0.001, dir.length());
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat(color));
    mesh.position.copy(va).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent.add(mesh);
    return mesh;
  };
  const tubePath = (pts: [number, number, number][], r: number, color: number, tubularSegs = 18, radialSegs = 8, parent: THREE.Object3D = group): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, r, radialSegs, false), mat(color));
    parent.add(mesh);
    return mesh;
  };
  const addPlate = (plateKind: 'car' | 'ev' | 'bike', w: number, h: number, x: number, y: number, z: number, ry = Math.PI / 2, rz = 0): void => {
    rbox(0.025, h + 0.024, w + 0.024, 0.015, DARK_METAL, x, y, z, 0.006, rz);
    const tex = getPlateTexture(plateKind);
    const faceMat = tex
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 })
      : mat(plateKind === 'car' ? 0x1b4e96 : 0x56b577, { roughness: 0.45, metalness: 0.08 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    const sign = ry > 0 ? 1 : -1;
    face.position.set(x + sign * 0.015, y, z);
    face.rotation.y = ry;
    if (rz) face.rotation.x = rz;
    group.add(face);
  };

  const wheelMeshes: THREE.Object3D[] = [];
  const brakeLights: THREE.Mesh[] = [];

  const detailedWheel = (
    x: number,
    r: number,
    width: number,
    rimColor: number,
    style: 'car' | 'scooter' | 'road',
    z = 0,
    spokeCount = 5,
    caliperColor = CALIPER_RED,
  ): THREE.Group => {
    const wg = new THREE.Group();
    wg.position.set(x, r, z);
    const sideSign = z >= 0 ? 1 : -1;

    if (style === 'car') {
      const tireTube = r * 0.23;
      const tireR = r - tireTube;
      const tire = new THREE.Mesh(new THREE.TorusGeometry(tireR, tireTube, 12, 28), mat(TIRE_RUBBER));
      wg.add(tire);
      // Outer tire shoulder ring so sidewall reads thicker
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(tireR * 0.88, tireR * 0.88, width * 0.82, 24, 1, true), mat(rimColor));
      barrel.rotation.x = Math.PI / 2;
      wg.add(barrel);
      const innerDrum = new THREE.Mesh(new THREE.CylinderGeometry(tireR * 0.72, tireR * 0.72, width * 0.62, 18), mat(DARK_METAL));
      innerDrum.rotation.x = Math.PI / 2;
      wg.add(innerDrum);
      // Outer polished lip ring
      const lip = new THREE.Mesh(new THREE.TorusGeometry(tireR * 0.76, 0.018, 8, 24), mat(rimColor));
      lip.position.z = sideSign * (width * 0.42);
      wg.add(lip);
      // Alloy spokes
      for (let i = 0; i < spokeCount; i++) {
        const ang = (i / spokeCount) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(tireR * 0.72, 0.044, 0.03), mat(rimColor));
        spoke.position.set(Math.cos(ang) * tireR * 0.36, Math.sin(ang) * tireR * 0.36, sideSign * (width * 0.34));
        spoke.rotation.z = ang;
        wg.add(spoke);
      }
      // Brake disc rotor inside rim
      const rotor = new THREE.Mesh(new THREE.CylinderGeometry(tireR * 0.56, tireR * 0.56, 0.025, 20), mat(ROTOR_STEEL));
      rotor.rotation.x = Math.PI / 2;
      rotor.position.z = sideSign * (width * 0.14);
      wg.add(rotor);
      // Center hub cap + subtle lug ring
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.04, 14), mat(p.accent));
      cap.rotation.x = Math.PI / 2;
      cap.position.z = sideSign * (width * 0.40);
      wg.add(cap);
      // Static brake caliper mounted on main group (does not spin with wheel)
      const cal = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.07), mat(caliperColor, { roughness: 0.38, metalness: 0.35 }));
      cal.position.set(x - (x >= 0 ? 0.11 : -0.11), r + 0.04, z + sideSign * (width * 0.16));
      group.add(cal);
    } else if (style === 'scooter') {
      const tireTube = r * 0.25;
      const tireR = r - tireTube;
      const tire = new THREE.Mesh(new THREE.TorusGeometry(tireR, tireTube, 10, 24), mat(TIRE_RUBBER));
      wg.add(tire);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(tireR * 0.72, 0.015, 8, 22), mat(rimColor));
      wg.add(lip);
      for (let i = 0; i < spokeCount; i++) {
        const ang = (i / spokeCount) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(tireR * 0.68, 0.032, width * 0.38), mat(rimColor));
        spoke.position.set(Math.cos(ang) * tireR * 0.34, Math.sin(ang) * tireR * 0.34, 0);
        spoke.rotation.z = ang;
        wg.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, width * 0.92, 14), mat(DARK_METAL));
      hub.rotation.x = Math.PI / 2;
      wg.add(hub);
      // Disc brake rotor on right side
      const rotor = new THREE.Mesh(new THREE.TorusGeometry(tireR * 0.45, 0.022, 6, 18), mat(ROTOR_STEEL));
      rotor.position.z = width * 0.48;
      wg.add(rotor);
    } else {
      // Road bike: slender tire, deep-section rim, radial spokes, disc rotor
      const tireTube = 0.048;
      const tireR = r - tireTube;
      const tire = new THREE.Mesh(new THREE.TorusGeometry(tireR, tireTube, 10, 28), mat(TIRE_RUBBER));
      wg.add(tire);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(tireR - 0.046, 0.018, 7, 28), mat(rimColor));
      wg.add(rim);
      const innerRim = new THREE.Mesh(new THREE.TorusGeometry(tireR - 0.062, 0.01, 6, 28), mat(p.accent));
      wg.add(innerRim);
      for (let i = 0; i < 6; i++) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, (tireR - 0.062) * 2, 5), mat(CHROME));
        spoke.rotation.z = (i / 6) * Math.PI;
        wg.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, width + 0.04, 12), mat(DARK_METAL));
      hub.rotation.x = Math.PI / 2;
      wg.add(hub);
      const rotor = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 5, 16), mat(ROTOR_STEEL));
      rotor.position.z = -0.045;
      wg.add(rotor);
    }

    group.add(wg);
    wheelMeshes.push(wg);
    return wg;
  };

  group.userData.wheels = wheelMeshes;
  group.userData.brakeLights = brakeLights;
  group.userData.wheelRadius = kind === 'car' ? 0.36 : kind === 'bike' ? 0.37 : 0.3;

  // ==================== CARS (5 DISTINCT MODELS) ====================
  if (kind === 'car') {
    const isPandaGT = vehicleId === 'vh_hongcheng_gt';
    const isXL = vehicleId === 'vh_hongcheng_xl';
    const isRS = vehicleId === 'vh_hongdu_rs';
    const isYuzhang = vehicleId === 'vh_yuzhang_gt';

    const wheelX = isXL ? 1.24 : 1.14;
    const halfLen = isXL ? 1.84 : 1.72;
    const bodyW = 1.62;
    const rimColor = isYuzhang ? 0xd4a94e : isPandaGT ? 0x262b33 : isRS ? 0xead289 : CHROME;
    const caliperColor = isXL ? 0x2c3e50 : isYuzhang ? 0xd4a94e : CALIPER_RED;
    const spokeCount = isYuzhang ? 8 : isRS ? 6 : 5;

    for (const wx of [-wheelX, wheelX]) {
      for (const wz of [-0.79, 0.79]) {
        detailedWheel(wx, 0.36, 0.25, rimColor, 'car', wz, spokeCount, caliperColor);
      }
    }

    // Dark underbody floor pan
    rbox(halfLen * 1.92, 0.11, bodyW * 0.94, 0.04, DARK_METAL, 0, 0.48, 0, 0.02);

    // Sculpted side-profile body panels with real semicircular wheel-arch cutouts
    const archR = 0.43;
    const sideWallThickness = 0.15;
    const makeCarSideShape = (): THREE.Shape => {
      const s = new THREE.Shape();
      s.moveTo(-halfLen, 0.56);
      // Lower rear to rear arch
      s.lineTo(-wheelX - archR, 0.45);
      s.absarc(-wheelX, 0.36, archR, Math.PI - 0.22, 0.22, true);
      // Rocker sill between arches
      s.lineTo(wheelX - archR, 0.45);
      s.absarc(wheelX, 0.36, archR, Math.PI - 0.22, 0.22, true);
      // Lower front overhang up to nose
      s.lineTo(halfLen - 0.06, 0.52);
      s.quadraticCurveTo(halfLen, 0.58, halfLen, 0.78);
      s.lineTo(halfLen - 0.04, 0.96);
      // Sloped hood shoulder
      s.quadraticCurveTo(halfLen - 0.12, 1.04, halfLen - 0.34, 1.07);
      s.lineTo(0.72, 1.14);
      // Cockpit door sill dip
      s.lineTo(0.58, 1.05);
      s.lineTo(-0.78, 1.05);
      s.lineTo(-0.92, 1.14);
      // Rear deck slope
      s.lineTo(-halfLen + 0.14, 1.06);
      s.quadraticCurveTo(-halfLen + 0.02, 1.03, -halfLen, 0.92);
      s.closePath();
      return s;
    };
    const sideGeo = new THREE.ExtrudeGeometry(makeCarSideShape(), {
      depth: sideWallThickness,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 2,
      curveSegments: 14,
    });
    sideGeo.translate(0, 0, -sideWallThickness / 2);
    for (const sz of [-(bodyW / 2 - sideWallThickness / 2), bodyW / 2 - sideWallThickness / 2]) {
      add(sideGeo, mat(p.body), 0, 0, sz);
      // Subtle fender arch lip molding
      for (const wx of [-wheelX, wheelX]) {
        const lipGeo = makeArcBand(archR - 0.01, archR + 0.042, 0.20, Math.PI - 0.20, 0.055);
        add(lipGeo, mat(isPandaGT ? 0x1b1e24 : isYuzhang ? p.accent : p.body), wx, 0.36, sz + (sz > 0 ? 0.075 : -0.075));
      }
      // Door seam lines & chrome door handles
      const sSign = sz > 0 ? 1 : -1;
      box(0.016, 0.50, 0.016, DARK_METAL, 0.52, 0.78, sSign * (bodyW / 2 + 0.018));
      box(0.016, 0.50, 0.016, DARK_METAL, -0.56, 0.78, sSign * (bodyW / 2 + 0.018));
      rbox(0.18, 0.04, 0.036, 0.015, isYuzhang ? p.accent : CHROME, -0.34, 0.96, sSign * (bodyW / 2 + 0.028), 0.008);
      // Side accent waist molding placed cleanly above both wheel arches (arch lip top = 0.832)
      rbox(halfLen * 1.56, isYuzhang ? 0.048 : 0.082, 0.032, 0.014, p.accent, 0.02, 0.89, sSign * (bodyW / 2 + 0.022), 0.008);
    }

    // Center front hood block + rear trunk deck (cleanly filling between sculpted side walls)
    const hoodLen = halfLen - 0.64;
    rbox(hoodLen, 0.58, bodyW - sideWallThickness * 1.6, 0.06, p.body, 0.70 + hoodLen / 2, 0.80, 0, 0.025, -0.055);
    const trunkLen = halfLen - 0.88;
    rbox(trunkLen, 0.58, bodyW - sideWallThickness * 1.6, 0.06, p.body, -0.90 - trunkLen / 2, 0.78, 0, 0.025, 0.045);

    // Dashboard cowl & interior bulkhead
    rbox(0.36, 0.56, bodyW - 0.24, 0.04, p.body, 0.72, 0.86, 0, 0.02);
    rbox(0.28, 0.14, bodyW - 0.34, 0.03, p.seat, 0.66, 1.18, 0, 0.018);
    rbox(0.14, 0.09, 0.42, 0.02, DARK_METAL, 0.56, 1.24, -0.30, 0.01);
    box(0.02, 0.055, 0.30, 0x5cd8c8, 0.49, 1.24, -0.30, 0, true);
    // Air vents + center infotainment display
    for (const vz of [-0.52, -0.04, 0.14, 0.52]) {
      box(0.03, 0.05, 0.11, DARK_METAL, 0.51, 1.16, vz);
    }
    rbox(0.035, 0.12, 0.20, 0.015, DARK_METAL, 0.52, 1.16, 0.05, 0.006);
    box(0.01, 0.09, 0.17, 0x3b6c8c, 0.50, 1.16, 0.05);
    // Rear cabin bulkhead
    rbox(0.16, 0.58, bodyW - 0.24, 0.04, p.body, -0.88, 0.84, 0, 0.02);
    // Center console tunnel + gear shifter between driver and co-driver
    rbox(0.95, 0.24, 0.18, 0.03, p.seat, 0.10, 0.66, 0, 0.015);
    cyl(0.014, 0.018, 0.18, CHROME, 0.24, 0.86, 0, 0, -0.18, 8);
    add(new THREE.SphereGeometry(0.036, 12, 10), mat(isYuzhang || isRS ? p.accent : DARK_METAL), 0.22, 0.96, 0);

    // Sculpted bench seat + dual backrests + twin headrests (keeps driver/passenger contact at x=-0.22, top y~1.04)
    rbox(0.68, 0.18, 1.32, 0.05, p.seat, -0.22, 0.95, 0, 0.025);
    rbox(0.16, 0.54, 1.30, 0.05, p.seat, -0.58, 1.25, 0, 0.022);
    for (const hz of [-0.30, 0.30]) {
      // Quilted cushion insert & bolster per seat
      rbox(0.045, 0.44, 0.48, 0.02, p.accent, -0.49, 1.25, hz, 0.01);
      // Twin headrests
      for (const sz of [-0.07, 0.07]) cyl(0.014, 0.014, 0.12, CHROME, -0.58, 1.54, hz + sz, 0, 0, 8);
      rbox(0.11, 0.16, 0.28, 0.04, p.seat, -0.58, 1.63, hz, 0.018);
    }

    // Left-hand drive steering wheel + column (center exactly at 0.36, 1.22, -0.30 for avatar hands)
    const swGroup = new THREE.Group();
    swGroup.position.set(0.36, 1.22, -0.30);
    swGroup.rotation.z = -0.28;
    const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.027, 10, 26), mat(p.seat, { roughness: 0.48 }));
    swRim.rotation.y = Math.PI / 2;
    swGroup.add(swRim);
    const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.055, 14), mat(DARK_METAL));
    swHub.rotation.z = Math.PI / 2;
    swGroup.add(swHub);
    const swBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.062, 12), mat(isYuzhang ? p.accent : CHROME));
    swBadge.rotation.z = Math.PI / 2;
    swGroup.add(swBadge);
    for (const ang of [0, Math.PI, -Math.PI / 2]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.19), mat(CHROME));
      sp.position.set(0, Math.sin(ang) * 0.10, Math.cos(ang) * 0.10);
      sp.rotation.x = -ang;
      swGroup.add(sp);
    }
    group.add(swGroup);
    cyl(0.03, 0.034, 0.30, DARK_METAL, 0.52, 1.18, -0.30, 0, Math.PI / 2 + 0.15, 10);

    // Raked windshield with rounded frame + wipers + interior rearview mirror
    const wsH = isYuzhang ? 0.42 : 0.50;
    const wsY = isYuzhang ? 1.45 : 1.49;
    const wsTilt = isYuzhang ? 0.48 : 0.36;
    const wsFrameColor = isXL || isYuzhang ? p.accent : p.accent;
    box(0.04, wsH, 1.36, p.glass, 0.72, wsY, 0, wsTilt);
    for (const pz of [-0.69, 0.69]) {
      rbox(0.065, wsH + 0.04, 0.065, 0.02, wsFrameColor, 0.72, wsY, pz, 0.012, wsTilt);
    }
    rbox(0.075, 0.065, 1.44, 0.02, wsFrameColor, 0.72 - Math.sin(wsTilt) * (wsH / 2), wsY + Math.cos(wsTilt) * (wsH / 2), 0, 0.014);
    // Windshield wipers
    for (const wz of [-0.26, 0.20]) {
      box(0.022, 0.022, 0.34, DARK_METAL, 0.80, 1.24, wz, 0, false, -0.06, 0.08);
    }
    // Interior rearview mirror
    cyl(0.012, 0.012, 0.09, DARK_METAL, 0.62, wsY + wsH * 0.34, 0, 0, 0.2, 8);
    rbox(0.04, 0.065, 0.19, 0.014, DARK_METAL, 0.58, wsY + wsH * 0.28, 0, 0.008);

    // Sculpted side wing mirrors with stalks & reflective glass face (keeps total width < 2.0 m)
    for (const side of [-1, 1]) {
      strut([0.68, 1.18, side * 0.78], [0.64, 1.30, side * 0.87], 0.022, isYuzhang ? p.accent : p.body, 8);
      rbox(0.13, 0.095, 0.14, 0.03, isYuzhang ? p.accent : p.body, 0.63, 1.31, side * 0.89, 0.015);
      box(0.015, 0.072, 0.11, p.glass, 0.565, 1.31, side * 0.89);
    }

    // Rounded bumpers + chrome overriders + front grille
    rbox(0.24, 0.22, bodyW + 0.08, 0.06, isPandaGT ? 0x1b1e24 : DARK_METAL, halfLen + 0.04, 0.62, 0, 0.035);
    rbox(0.22, 0.22, bodyW + 0.08, 0.06, isPandaGT ? 0x1b1e24 : DARK_METAL, -halfLen - 0.04, 0.62, 0, 0.035);
    // Front grille surround + slats
    rbox(0.06, 0.20, 0.78, 0.03, DARK_METAL, halfLen + 0.02, 0.85, 0, 0.012);
    if (isXL || isYuzhang) {
      // Vertical luxury chrome/gold waterfall grille slats
      for (let i = -3; i <= 3; i++) {
        box(0.055, 0.16, 0.022, p.accent, halfLen + 0.045, 0.85, i * 0.095);
      }
    } else {
      for (const gy of [0.80, 0.85, 0.90]) {
        box(0.055, 0.02, 0.70, CHROME, halfLen + 0.045, gy, 0);
      }
    }
    // Front emblem badge
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), mat(isYuzhang || isRS || isXL ? p.accent : CHROME), halfLen + 0.055, 0.90, 0, 0, 0, Math.PI / 2);

    // Front headlamps + amber turn signals + lower fog lamps
    for (const side of [-1, 1]) {
      const pz = side * 0.56;
      rbox(0.10, 0.16, 0.28, 0.03, CHROME, halfLen + 0.005, 0.89, pz, 0.014);
      rbox(0.06, 0.115, 0.22, 0.02, HEAD_WARM, halfLen + 0.04, 0.89, pz, 0.008);
      box(0.045, 0.105, 0.21, HEAD_WARM, halfLen + 0.06, 0.89, pz, 0, true);
      // Amber turn signal corner lamp
      box(0.055, 0.085, 0.065, AMBER_LIGHT, halfLen + 0.048, 0.89, side * 0.72, 0, true);
      // Lower bumper fog lamp
      cyl(0.045, 0.048, 0.06, isPandaGT ? 0xffe26b : HEAD_WARM, halfLen + 0.12, 0.62, side * 0.52, 0, Math.PI / 2, 12, true);

      // Rear tail lamp bezel + brake light + amber turn signal + reverse dot
      rbox(0.09, 0.17, 0.34, 0.03, DARK_METAL, -halfLen + 0.01, 0.90, pz, 0.012);
      const tail = box(0.05, 0.11, 0.20, CAR_TAIL_RED, -halfLen - 0.03, 0.90, side * 0.53, 0, true);
      brakeLights.push(tail);
      box(0.045, 0.075, 0.08, AMBER_LIGHT, -halfLen - 0.028, 0.90, side * 0.68, 0, true);
    }

    // Rear exhaust tip(s)
    const pipeOffsets = isYuzhang ? [-0.56, -0.42, 0.42, 0.56] : isRS || isPandaGT ? [-0.48, 0.48] : [-0.48];
    for (const pz of pipeOffsets) {
      cyl(0.042, 0.042, 0.22, CHROME, -halfLen - 0.08, 0.46, pz, 0, Math.PI / 2, 12);
      cyl(0.028, 0.028, 0.23, DARK_METAL, -halfLen - 0.09, 0.46, pz, 0, Math.PI / 2, 10);
    }

    // Authentic Nanchang blue license plates (front & rear)
    addPlate('car', 0.44, 0.145, halfLen + 0.16, 0.60, 0, Math.PI / 2);
    addPlate('car', 0.44, 0.145, -halfLen - 0.16, 0.62, 0, -Math.PI / 2);

    // ----- Car Variant Signatures -----
    if (isPandaGT) {
      // Panda two-tone lower skirt, sculpted pop-up headlight pods, GT wing with endplates
      rbox(halfLen * 1.98, 0.22, bodyW + 0.06, 0.035, 0x1b1e24, 0, 0.54, 0, 0.02);
      for (const side of [-1, 1]) {
        rbox(0.28, 0.16, 0.30, 0.035, 0x1b1e24, halfLen - 0.30, 1.13, side * 0.50, 0.018, 0.06);
        rbox(0.05, 0.11, 0.22, 0xfff5cf, halfLen - 0.16, 1.13, side * 0.50, 0.01);
        box(0.04, 0.10, 0.20, 0xfff5cf, halfLen - 0.14, 1.13, side * 0.50, 0.06, true);
        // Rear GT wing uprights + endplates
        strut([-halfLen + 0.16, 1.04, side * 0.56], [-halfLen + 0.10, 1.32, side * 0.56], 0.032, 0x1b1e24, 8);
        rbox(0.32, 0.14, 0.03, 0.01, 0x1b1e24, -halfLen + 0.06, 1.32, side * 0.77, 0.008);
      }
      rbox(0.30, 0.048, 1.56, 0.015, 0x1b1e24, -halfLen + 0.06, 1.34, 0, 0.01, 0.14);
      // Small red front tow hook
      const tow = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 6, 14), mat(CALIPER_RED));
      tow.rotation.y = Math.PI / 2;
      tow.position.set(halfLen + 0.17, 0.52, -0.36);
      group.add(tow);
    }

    if (isXL) {
      // Executive open tourer: PROPER ANCHORED roll-bar rails connecting windshield header to rear deck (NO floating rails!)
      for (const side of [-1, 1]) {
        const rz = side * 0.69;
        tubePath([
          [0.64, 1.72, rz],
          [0.10, 1.74, rz],
          [-0.58, 1.72, rz],
          [-0.92, 1.48, rz],
          [-1.08, 1.14, rz],
        ], 0.032, p.accent, 22, 10);
        // B-pillar upright supporting mid-rail cleanly on body sill
        strut([-0.58, 1.06, rz], [-0.58, 1.72, rz], 0.028, p.accent, 8);
      }
      // Crossbar uniting rear roll hoop
      strut([-0.58, 1.72, -0.69], [-0.58, 1.72, 0.69], 0.03, p.accent, 8);
      // Tinted rear privacy deflector between rear pillars
      box(0.04, 0.36, 1.30, p.glass, -0.82, 1.36, 0, 0.12);
    }

    if (isRS) {
      // Sport coupe: hood scoop, twin racing stripes over hood & trunk, angled wing with endplates, rear diffuser
      rbox(0.46, 0.09, 0.38, 0.03, p.body, 1.18, 1.13, 0, 0.015, -0.05);
      box(0.04, 0.055, 0.28, DARK_METAL, 1.40, 1.12, 0);
      for (const side of [-1, 1]) {
        rbox(hoodLen - 0.04, 0.025, 0.13, 0.008, p.accent, 0.70 + hoodLen / 2, 1.09, side * 0.22, 0.005, -0.055);
        rbox(trunkLen - 0.04, 0.025, 0.13, 0.008, p.accent, -0.90 - trunkLen / 2, 1.09, side * 0.22, 0.005, 0.045);
        strut([-halfLen + 0.16, 1.04, side * 0.56], [-halfLen + 0.10, 1.28, side * 0.56], 0.03, p.accent, 8);
        rbox(0.28, 0.13, 0.028, 0.01, p.accent, -halfLen + 0.07, 1.28, side * 0.74, 0.008);
      }
      rbox(0.26, 0.046, 1.50, 0.015, p.accent, -halfLen + 0.07, 1.30, 0, 0.01, 0.14);
      // Rear diffuser fins
      rbox(0.18, 0.14, 1.32, 0.02, DARK_METAL, -halfLen - 0.06, 0.48, 0, 0.01);
      for (const fx of [-0.36, -0.12, 0.12, 0.36]) box(0.20, 0.12, 0.025, DARK_METAL, -halfLen - 0.10, 0.48, fx);
    }

    if (isYuzhang) {
      // Flagship GT: sleek aero front splitter, hood louvers, side intake gills, integrated ducktail, 4-fin diffuser
      rbox(0.22, 0.048, bodyW + 0.12, 0.02, DARK_METAL, halfLen + 0.06, 0.47, 0, 0.012);
      rbox(0.23, 0.022, bodyW + 0.14, 0.01, p.accent, halfLen + 0.07, 0.49, 0, 0.006);
      for (const side of [-1, 1]) {
        // Side aero skirt + gold pinstripe
        rbox(1.48, 0.07, 0.10, 0.02, DARK_METAL, 0, 0.45, side * (bodyW / 2 + 0.03), 0.01);
        rbox(1.52, 0.028, 0.028, 0.008, p.accent, 0, 0.49, side * (bodyW / 2 + 0.075), 0.005);
        // Hood heat vents & side fender gills
        box(0.26, 0.03, 0.18, DARK_METAL, 1.18, 1.10, side * 0.34, -0.05);
        for (const gi of [0, 0.08, 0.16]) {
          box(0.03, 0.16, 0.03, p.accent, 0.72 - gi, 0.78, side * (bodyW / 2 + 0.018), 0.25);
        }
      }
      // Sculpted ducktail lip spoiler
      rbox(0.20, 0.11, 1.48, 0.03, p.body, -halfLen + 0.08, 1.12, 0, 0.018, 0.36);
      rbox(0.08, 0.03, 1.46, 0.01, p.accent, -halfLen - 0.01, 1.16, 0, 0.006);
      // Multi-fin rear diffuser
      rbox(0.20, 0.18, bodyW * 0.96, 0.025, DARK_METAL, -halfLen - 0.07, 0.49, 0, 0.015);
      for (const fx of [-0.50, -0.25, 0, 0.25, 0.50]) box(0.22, 0.16, 0.024, p.accent, -halfLen - 0.12, 0.49, fx);
    }

    return group;
  }

  // ==================== ROAD BIKE (GANJIANG BIKE) ====================
  if (kind === 'bike') {
    detailedWheel(0.68, 0.37, 0.055, CHROME, 'road', 0);
    detailedWheel(-0.68, 0.37, 0.06, CHROME, 'road', 0);

    // Welded cylindrical diamond frame + subtle head tube/BB collars
    strut([-0.05, 0.44, 0], [0.43, 0.78, 0], 0.026, p.body, 12); // down tube
    strut([-0.25, 0.96, 0], [0.37, 1.02, 0], 0.023, p.body, 12); // top tube
    strut([-0.05, 0.44, 0], [-0.25, 0.96, 0], 0.025, p.body, 12); // seat tube
    strut([0.36, 1.04, 0], [0.47, 0.72, 0], 0.032, p.accent, 12); // head tube
    cyl(0.036, 0.036, 0.078, DARK_METAL, -0.05, 0.44, 0, Math.PI / 2, 0, 12); // BB shell
    cyl(0.033, 0.033, 0.055, DARK_METAL, -0.25, 0.96, 0, 0, 0.2, 10); // seat clamp
    for (const pz of [-0.068, 0.068]) {
      strut([-0.05, 0.44, pz * 0.5], [-0.68, 0.37, pz], 0.015, p.body, 8); // chainstays
      strut([-0.25, 0.94, pz * 0.42], [-0.68, 0.37, pz], 0.013, p.body, 8); // seatstays
      strut([0.47, 0.72, pz * 0.72], [0.68, 0.37, pz], 0.018, p.accent, 10); // fork blades
    }
    // Fork crown collar
    rbox(0.06, 0.045, 0.14, 0.015, CHROME, 0.47, 0.73, 0, 0.008, -0.28);

    // Stem + real curved drop handlebars + bar tape + brake hoods + brass bell
    strut([0.37, 1.02, 0], [0.42, 1.15, 0], 0.019, DARK_METAL, 10);
    cyl(0.022, 0.022, 0.48, DARK_METAL, 0.43, 1.16, 0, Math.PI / 2, 0, 10);
    for (const pz of [-0.24, 0.24]) {
      tubePath([
        [0.43, 1.16, pz],
        [0.52, 1.14, pz],
        [0.54, 1.02, pz],
        [0.46, 0.94, pz],
        [0.37, 0.94, pz],
      ], 0.021, p.seat, 16, 8);
      // Brake / shift lever hood + blade
      rbox(0.065, 0.09, 0.036, 0.012, DARK_METAL, 0.54, 1.18, pz, 0.008, -0.22);
      strut([0.55, 1.12, pz], [0.56, 1.00, pz], 0.008, CHROME, 6);
    }
    cyl(0.032, 0.036, 0.026, BRASS, 0.41, 1.20, 0.15, 0, 0, 14);

    // Contoured road saddle on angled seatpost (contact centered at -0.24, top ~1.075)
    strut([-0.24, 0.88, 0], [-0.27, 0.99, 0], 0.018, DARK_METAL, 10);
    const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.28, 6, 14), mat(p.seat, { roughness: 0.52 }));
    saddle.rotation.z = Math.PI / 2;
    saddle.scale.set(0.68, 1.0, 1.08);
    saddle.position.set(-0.24, 1.01, 0);
    group.add(saddle);

    // Drivetrain: chainring + spider + cranks + pedals + cassette + rear derailleur
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 6, 22), mat(CHROME));
    ring.rotation.y = Math.PI / 2;
    ring.position.set(-0.05, 0.44, 0.062);
    group.add(ring);
    for (let i = 0; i < 4; i++) {
      const sp = box(0.02, 0.19, 0.012, DARK_METAL, -0.05, 0.44, 0.062, (i / 4) * Math.PI);
      sp.rotation.y = Math.PI / 2;
    }
    const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.05, 0.03, 14), mat(ROTOR_STEEL));
    cassette.rotation.x = Math.PI / 2;
    cassette.position.set(-0.68, 0.37, 0.055);
    group.add(cassette);
    strut([-0.05, 0.53, 0.064], [-0.68, 0.43, 0.062], 0.009, 0x3b4046, 6);
    strut([-0.05, 0.35, 0.064], [-0.68, 0.31, 0.062], 0.009, 0x3b4046, 6);
    rbox(0.04, 0.095, 0.028, 0.008, DARK_METAL, -0.71, 0.28, 0.072, 0.006, 0.25);
    for (const side of [-1, 1]) {
      strut([-0.05, 0.44, side * 0.09], [-0.05 + side * 0.11, 0.44 + side * 0.12, side * 0.10], 0.014, DARK_METAL, 8);
      rbox(0.11, 0.026, 0.085, 0.008, DARK_METAL, -0.05 + side * 0.11, 0.44 + side * 0.12, side * 0.15, 0.005);
    }

    // Water bottle & wire cage on downtube
    cyl(0.038, 0.036, 0.18, p.trim, 0.16, 0.67, 0, 0, -0.92, 12);
    cyl(0.022, 0.038, 0.035, p.body, 0.23, 0.72, 0, 0, -0.92, 10);
    cyl(0.016, 0.016, 0.028, DARK_METAL, 0.25, 0.735, 0, 0, -0.92, 8);

    // REAL CURVED ARC FENDERS hugging front & rear tires!
    const frontFender = makeArcBand(0.402, 0.422, Math.PI * 0.22, Math.PI * 0.96, 0.075);
    add(frontFender, mat(p.trim), 0.68, 0.37, 0);
    const rearFender = makeArcBand(0.402, 0.422, Math.PI * 0.18, Math.PI * 1.04, 0.075);
    add(rearFender, mat(p.trim), -0.68, 0.37, 0);

    // Tubular rear cargo rack + 4 welded stays + tail light + plate
    for (const pz of [-0.115, 0.115]) {
      strut([-0.50, 0.85, pz], [-0.94, 0.85, pz], 0.013, DARK_METAL, 8);
      strut([-0.88, 0.85, pz], [-0.68, 0.39, pz * 0.62], 0.010, DARK_METAL, 6);
      strut([-0.56, 0.85, pz], [-0.26, 0.88, pz * 0.35], 0.010, DARK_METAL, 6);
    }
    for (const rx of [-0.52, -0.66, -0.80, -0.94]) strut([rx, 0.85, -0.115], [rx, 0.85, 0.115], 0.011, DARK_METAL, 6);
    rbox(0.055, 0.075, 0.14, 0.015, DARK_METAL, -0.965, 0.85, 0, 0.008);
    const tail = box(0.04, 0.055, 0.105, TAIL_RED, -0.99, 0.85, 0, 0, true);
    brakeLights.push(tail);
    addPlate('bike', 0.18, 0.085, -0.97, 0.72, 0, -Math.PI / 2);

    // Retro round headlamp nacelle with chrome bezel
    cyl(0.052, 0.042, 0.085, DARK_METAL, 0.54, 0.98, 0, 0, Math.PI / 2, 14);
    cyl(0.055, 0.055, 0.022, CHROME, 0.585, 0.98, 0, 0, Math.PI / 2, 14);
    cyl(0.045, 0.045, 0.016, HEAD_WARM, 0.594, 0.98, 0, 0, Math.PI / 2, 14, true);
    strut([0.42, 0.99, 0], [0.52, 0.98, 0], 0.012, CHROME, 6);
    return group;
  }

  // ==================== E-BIKES (4 DISTINCT MODELS) ====================
  const isDelivery = vehicleId === 'vh_banfen_delivery';
  const isCruiser = vehicleId === 'vh_ganjiang_cruiser';
  const isPersonal = vehicleId === 'vh_ebike_personal';

  detailedWheel(0.62, 0.30, 0.11, CHROME, 'scooter', 0, 5);
  detailedWheel(-0.62, 0.30, 0.12, isCruiser ? CHROME : 0x8e8c86, 'scooter', 0, 5);

  // Smooth rounded floorboard + ribbed anti-slip mat
  rbox(0.84, 0.095, 0.44, 0.04, p.body, -0.01, 0.44, 0, 0.022);
  rbox(0.60, 0.025, 0.34, 0.02, isPersonal ? p.trim : DARK_METAL, -0.02, 0.49, 0, 0.008);
  for (let rx = -0.24; rx <= 0.18; rx += 0.084) {
    box(0.018, 0.014, 0.28, 0x3b4046, rx, 0.503, 0);
  }
  // Folded kickstand (shown only while riding)
  const kickstandUp = new THREE.Group();
  kickstandUp.visible = false;
  strut([-0.14, 0.28, 0.17], [-0.42, 0.30, 0.22], 0.013, DARK_METAL, 6, kickstandUp);
  group.add(kickstandUp);
  group.userData.kickstandUp = kickstandUp;

  // Curved front leg-shield apron + rounded neck cowling
  rbox(0.18, 0.68, isPersonal || isCruiser ? 0.38 : 0.26, 0.075, p.body, 0.46, 0.77, 0, 0.032, -0.22);
  if (isPersonal || isCruiser) {
    // Inner contrast apron trim + chrome edge bead
    rbox(0.10, 0.56, 0.30, 0.045, p.trim, 0.41, 0.76, 0, 0.02, -0.22);
    // Curved front tie/grille insert
    rbox(0.04, 0.26, 0.07, 0.02, CHROME, 0.555, 0.78, 0, 0.01, -0.22);
  } else {
    // Shared/delivery front badge plate
    rbox(0.04, 0.14, 0.14, 0.02, p.accent, 0.555, 0.77, 0, 0.008, -0.22);
  }

  // Sculpted rounded rear body cowling (much sleeker than flat box!)
  rbox(0.68, 0.34, isPersonal ? 0.38 : isCruiser ? 0.42 : 0.30, 0.095, p.body, -0.37, 0.66, 0, 0.042, 0.10);
  if (isPersonal) {
    // Retro bulbous side pods + chrome trim line
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), mat(p.body));
      pod.scale.set(1.75, 0.85, 0.55);
      pod.position.set(-0.42, 0.66, side * 0.17);
      group.add(pod);
      rbox(0.36, 0.024, 0.024, 0.008, CHROME, -0.40, 0.70, side * 0.255, 0.005, 0.08);
    }
  }

  // Front forks + curved front & rear fenders hugging wheels
  for (const pz of [-0.095, 0.095]) {
    strut([0.51, 0.76, pz], [0.62, 0.30, pz], 0.024, isPersonal ? CHROME : p.accent, 10);
  }
  const efFender = makeArcBand(0.325, 0.352, Math.PI * 0.25, Math.PI * 0.92, 0.15);
  add(efFender, mat(isPersonal ? p.body : p.trim), 0.62, 0.30, 0);
  const erFender = makeArcBand(0.325, 0.352, Math.PI * 0.22, Math.PI * 0.85, 0.15);
  add(erFender, mat(p.body), -0.62, 0.30, 0);

  // Twin rear coil shocks (mounted cleanly below the sculpted rear cowling)
  for (const pz of [-0.145, 0.145]) {
    strut([-0.57, 0.52, pz], [-0.62, 0.34, pz * 0.76], 0.014, DARK_METAL, 8);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10), mat(isCruiser ? BRASS : CHROME));
    coil.position.set(-0.59, 0.44, pz * 0.88);
    coil.rotation.z = -0.32;
    group.add(coil);
  }

  // Contoured saddle + solid molded seat pedestal connecting seamlessly to rear cowling (zero air gap!)
  cyl(0.044, 0.052, 0.20, p.accent, -0.24, 0.80, 0, 0, 0.10, 10);
  rbox(0.46, 0.15, 0.24, 0.05, p.accent, -0.24, 0.845, 0, 0.016);
  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(isCruiser ? 0.11 : 0.095, 0.38, 6, 14), mat(p.seat, { roughness: 0.56 }));
  seat.rotation.z = Math.PI / 2;
  seat.scale.set(0.95, 0.86, isCruiser ? 1.15 : 1.04);
  seat.position.set(-0.24, 0.94, 0);
  group.add(seat);
  if (isPersonal || isCruiser) {
    // Low padded backrest lip on rear of rider saddle
    rbox(0.08, 0.12, 0.20, 0.03, p.seat, -0.49, 1.02, 0, 0.015, 0.25);
  }

  // Passenger fold-out footpegs
  for (const pz of [-0.19, 0.19]) {
    strut([-0.42, 0.48, pz * 0.78], [-0.42, 0.48, pz * 1.18], 0.015, DARK_METAL, 6);
  }

  // Tubular rear rack (starts cleanly behind rear cowling so rails never clip body) + integrated tail light + plate
  const rackZ = isPersonal ? 0.155 : isCruiser ? 0.155 : 0.135;
  for (const pz of [-rackZ, rackZ]) {
    strut([-0.68, 0.71, pz], [-0.90, 0.71, pz], 0.016, DARK_METAL, 8);
    strut([-0.82, 0.71, pz], [-0.66, 0.44, pz * 0.82], 0.013, DARK_METAL, 6);
  }
  strut([-0.90, 0.71, -rackZ], [-0.90, 0.71, rackZ], 0.016, DARK_METAL, 8);
  strut([-0.68, 0.71, -rackZ], [-0.68, 0.71, rackZ], 0.014, DARK_METAL, 8);
  rbox(0.06, 0.095, 0.19, 0.02, DARK_METAL, -0.92, 0.71, 0, 0.01);
  const tail = box(0.04, 0.072, 0.14, TAIL_RED, -0.95, 0.71, 0, 0, true);
  brakeLights.push(tail);
  addPlate('ev', 0.20, 0.095, -0.92, 0.52, 0, -Math.PI / 2);

  // Curved swept handlebar + grips + brake levers + backlit display + side mirrors
  strut([0.40, 1.02, 0], [0.29, 1.13, 0], 0.026, DARK_METAL, 10);
  tubePath([
    [0.21, 1.14, -0.29],
    [0.28, 1.15, -0.14],
    [0.29, 1.15, 0],
    [0.28, 1.15, 0.14],
    [0.21, 1.14, 0.29],
  ], 0.024, isPersonal || isCruiser ? CHROME : p.accent, 18, 10);
  for (const side of [-1, 1]) {
    cyl(0.036, 0.036, 0.13, p.seat, 0.22, 1.14, side * 0.27, Math.PI / 2, 0, 10);
    // Brake lever blade
    strut([0.27, 1.135, side * 0.20], [0.30, 1.125, side * 0.30], 0.008, CHROME, 6);
    // Side mirror stalk + housing + glass
    strut([0.27, 1.15, side * 0.21], [0.26, 1.31, side * 0.29], 0.011, isPersonal || isCruiser ? CHROME : DARK_METAL, 6);
    if (isPersonal) {
      cyl(0.056, 0.056, 0.028, CHROME, 0.26, 1.33, side * 0.30, 0, Math.PI / 2, 14);
      cyl(0.044, 0.044, 0.030, p.glass, 0.25, 1.33, side * 0.30, 0, Math.PI / 2, 14);
    } else {
      rbox(0.04, 0.07, 0.105, 0.02, DARK_METAL, 0.26, 1.33, side * 0.31, 0.01);
      box(0.014, 0.052, 0.085, p.glass, 0.235, 1.33, side * 0.31);
    }
  }
  // Backlit speedo housing
  rbox(0.08, 0.095, 0.20, 0.02, DARK_METAL, 0.32, 1.19, 0, 0.014, -0.35);
  box(0.015, 0.06, 0.15, 0xffe48e, 0.28, 1.195, 0, -0.35, true);

  // Round headlamp nacelle + chrome bezel + amber side markers
  cyl(0.095, 0.075, 0.11, DARK_METAL, 0.62, 0.89, 0, 0, Math.PI / 2, 16);
  cyl(0.098, 0.098, 0.024, CHROME, 0.675, 0.89, 0, 0, Math.PI / 2, 16);
  cyl(0.082, 0.082, 0.018, HEAD_WARM, 0.688, 0.89, 0, 0, Math.PI / 2, 16, true);
  for (const side of [-1, 1]) {
    box(0.04, 0.045, 0.06, AMBER_LIGHT, 0.56, 0.85, side * 0.14, 0, true);
  }

  // Open-top hollow wire/woven front basket with rounded rim (shared/personal/delivery)
  if (!isCruiser) {
    const bx = 0.80;
    const by = 0.88;
    const basketColor = isDelivery ? 0x2a2f36 : isPersonal ? 0xc2935c : 0xb98b56;
    const rimColor = isDelivery ? 0x1a1e24 : 0x8d6a3f;
    // Bottom tray
    rbox(0.26, 0.032, 0.34, 0.02, basketColor, bx, by - 0.085, 0, 0.008);
    // 4 side walls with hollow open interior
    rbox(0.26, 0.18, 0.026, 0.01, basketColor, bx, by, 0.16, 0.006);
    rbox(0.26, 0.18, 0.026, 0.01, basketColor, bx, by, -0.16, 0.006);
    rbox(0.026, 0.18, 0.34, 0.01, basketColor, bx + 0.125, by, 0, 0.006);
    rbox(0.026, 0.18, 0.34, 0.01, basketColor, bx - 0.125, by, 0, 0.006);
    // Upper rounded lip rails
    for (const pz of [-0.16, 0.16]) strut([bx - 0.125, by + 0.095, pz], [bx + 0.125, by + 0.095, pz], 0.016, rimColor, 8);
    for (const px of [bx - 0.125, bx + 0.125]) strut([px, by + 0.095, -0.16], [px, by + 0.095, 0.16], 0.016, rimColor, 8);
    // Mounting struts + lower diagonal brace attaching basket solidly to head tube
    for (const pz of [-0.08, 0.08]) {
      strut([0.52, 0.85, pz], [bx - 0.12, by - 0.02, pz], 0.014, DARK_METAL, 6);
      strut([0.56, 0.66, pz * 1.15], [bx + 0.04, by - 0.085, pz], 0.012, DARK_METAL, 6);
    }
  }

  // ----- E-Bike Variant Signatures -----
  if (isDelivery) {
    // Signature orange Nanchang banfen insulated delivery box (beveled, hinged lid, latches, handle, reflective strips)
    rbox(0.56, 0.50, 0.54, 0.05, 0xff7b1c, -0.76, 0.99, 0, 0.025);
    rbox(0.59, 0.08, 0.57, 0.03, 0xfff2d2, -0.76, 1.25, 0, 0.016);
    // Reflective safety bands on rear & sides
    for (const side of [-1, 1]) {
      rbox(0.48, 0.065, 0.02, 0.008, 0xfff4d6, -0.76, 0.95, side * 0.275, 0.004);
      box(0.06, 0.09, 0.022, CHROME, -0.60, 1.20, side * 0.285);
    }
    rbox(0.022, 0.075, 0.44, 0.008, 0xfff4d6, -1.045, 0.95, 0, 0.004);
    box(0.022, 0.05, 0.18, TAIL_RED, -1.05, 1.12, 0, 0, true);
    // Top carry handle
    tubePath([[-0.76, 1.28, -0.09], [-0.76, 1.34, -0.07], [-0.76, 1.34, 0.07], [-0.76, 1.28, 0.09]], 0.015, DARK_METAL, 12, 8);
    // Handlebar phone holder
    rbox(0.04, 0.095, 0.065, 0.01, DARK_METAL, 0.36, 1.24, -0.14, 0.006, -0.25);
    box(0.012, 0.075, 0.048, 0x4ba6e8, 0.34, 1.245, -0.14, -0.25, true);
  }

  if (isCruiser) {
    // Touring cruiser: curved tall windscreen on brackets, sculpted chamfered side panniers, chrome crash bar
    const ws = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 0.46, 18, 1, true, -0.62, 1.24),
      mat(p.glass, { roughness: 0.10, metalness: 0.35, transparent: true, opacity: 0.72 }),
    );
    ws.position.set(0.36, 1.24, 0);
    ws.rotation.set(0, Math.PI / 2, -0.22);
    group.add(ws);
    for (const side of [-1, 1]) {
      strut([0.46, 1.04, side * 0.11], [0.58, 1.16, side * 0.15], 0.012, CHROME, 6);
      // Chamfered touring hard-shell side panniers with latch bar & red reflector
      rbox(0.50, 0.32, 0.18, 0.055, p.body, -0.64, 0.72, side * 0.25, 0.024);
      rbox(0.46, 0.06, 0.19, 0.02, p.accent, -0.64, 0.84, side * 0.25, 0.01);
      box(0.14, 0.035, 0.025, CHROME, -0.64, 0.76, side * 0.34);
      box(0.025, 0.05, 0.10, TAIL_RED, -0.90, 0.72, side * 0.25, 0, true);
    }
    // Tubular chrome crash bar hugging front apron
    tubePath([
      [0.44, 0.56, -0.22],
      [0.64, 0.62, -0.32],
      [0.64, 0.86, -0.30],
      [0.54, 0.90, 0],
      [0.64, 0.86, 0.30],
      [0.64, 0.62, 0.32],
      [0.44, 0.56, 0.22],
    ], 0.021, CHROME, 26, 8);
  }

  // Angled side kickstand resting on ground (hidden automatically while riding)
  const kickstandDown = new THREE.Group();
  strut([-0.14, 0.24, 0.14], [-0.28, 0.015, 0.25], 0.014, DARK_METAL, 6, kickstandDown);
  rbox(0.055, 0.016, 0.038, 0.006, DARK_METAL, -0.285, 0.01, 0.255, 0.004, 0, 0, 0, kickstandDown);
  group.add(kickstandDown);
  group.userData.kickstandDown = kickstandDown;

  return group;
}

/** Compact camera-space cockpit foreground attached while riding in first-person mode. */
export function buildFirstPersonCockpit(kind = 'ebike', vehicleId?: string): THREE.Group {
  const p = vehiclePalette(vehicleId, kind);
  const g = new THREE.Group();
  g.name = 'fp_cockpit';
  const mat = (color: number, rough = 0.52, metal = 0.18) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const glow = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

  if (kind === 'car') {
    const isPandaGT = vehicleId === 'vh_hongcheng_gt';
    const isRS = vehicleId === 'vh_hongdu_rs';
    const isYuzhang = vehicleId === 'vh_yuzhang_gt';
    // Camera is shifted left to the LHD seat; wheel & cluster sit at x = 0.
    const hood = new THREE.Mesh(makeRoundedBox(1.52, 0.08, 0.90, 0.04, 0.015), mat(p.body, 0.3, 0.25));
    hood.position.set(0.26, -0.44, -0.96);
    g.add(hood);
    const dash = new THREE.Mesh(makeRoundedBox(1.46, 0.14, 0.30, 0.04, 0.015), mat(0x1e2228, 0.68, 0.08));
    dash.position.set(0.26, -0.34, -0.58);
    g.add(dash);
    const binnacle = new THREE.Mesh(makeRoundedBox(0.32, 0.09, 0.16, 0.03, 0.01), mat(0x16191e, 0.6, 0.1));
    binnacle.position.set(0, -0.20, -0.56);
    g.add(binnacle);
    const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.052, 0.015), glow(0x7be8d0));
    cluster.position.set(0, -0.20, -0.478);
    g.add(cluster);

    // Steering wheel group with 3 spokes & center badge
    const swGroup = new THREE.Group();
    swGroup.position.set(0, -0.27, -0.44);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.018, 10, 26), mat(0x171a1f, 0.48, 0.1));
    swGroup.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 14), mat(0x20242a, 0.5, 0.2));
    hub.rotation.x = Math.PI / 2;
    swGroup.add(hub);
    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.034, 12), mat(isYuzhang ? p.accent : CHROME, 0.25, 0.8));
    emblem.rotation.x = Math.PI / 2;
    swGroup.add(emblem);
    for (const ang of [0, Math.PI, -Math.PI / 2]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.018), mat(CHROME, 0.28, 0.72));
      sp.position.set(Math.cos(ang) * 0.068, Math.sin(ang) * 0.068, 0);
      sp.rotation.z = ang;
      swGroup.add(sp);
    }
    g.add(swGroup);
    g.userData.steering = swGroup;

    // A-pillar windshield frame hints at left & right edges
    for (const sx of [-0.62, 0.98]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.05), mat(p.accent, 0.4, 0.3));
      pillar.position.set(sx, 0.02, -0.58);
      pillar.rotation.set(0.32, 0, sx < 0 ? -0.18 : 0.18);
      g.add(pillar);
    }
    if (isPandaGT) {
      for (const sx of [-0.50, 0.50]) {
        const pop = new THREE.Mesh(makeRoundedBox(0.18, 0.10, 0.16, 0.02, 0.01), mat(0x1b1e24, 0.5, 0.2));
        pop.position.set(0.26 + sx, -0.35, -1.24);
        g.add(pop);
      }
    }
    if (isRS) {
      for (const sx of [-0.18, 0.18]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.86), mat(p.accent, 0.35, 0.25));
        stripe.position.set(0.26 + sx, -0.394, -0.96);
        g.add(stripe);
      }
    }
    return g;
  }

  // Handlebar, grips, brake levers, mirrors, backlit speed display for e-bike / road bike
  const steerGroup = new THREE.Group();
  steerGroup.position.set(0, -0.28, -0.54);
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, -0.01, 0.06),
    new THREE.Vector3(-0.18, 0.01, -0.02),
    new THREE.Vector3(0, 0.01, -0.03),
    new THREE.Vector3(0.18, 0.01, -0.02),
    new THREE.Vector3(0.42, -0.01, 0.06),
  ]);
  const bar = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 18, 0.018, 8, false), mat(kind === 'bike' ? DARK_METAL : p.accent, 0.32, 0.5));
  steerGroup.add(bar);
  for (const sx of [-0.36, 0.36]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 10), mat(p.seat, 0.72, 0.05));
    grip.rotation.z = Math.PI / 2;
    grip.rotation.y = sx < 0 ? 0.26 : -0.26;
    grip.position.set(sx, -0.006, 0.038);
    steerGroup.add(grip);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.018), mat(CHROME, 0.25, 0.8));
    lever.position.set(sx * 0.74, -0.01, -0.03);
    steerGroup.add(lever);
    if (kind === 'ebike') {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), mat(DARK_METAL, 0.5, 0.4));
      stalk.position.set(sx * 0.82, 0.08, 0.0);
      stalk.rotation.z = sx < 0 ? 0.25 : -0.25;
      steerGroup.add(stalk);
      const mir = new THREE.Mesh(makeRoundedBox(0.11, 0.07, 0.025, 0.018, 0.006), mat(DARK_METAL, 0.4, 0.3));
      mir.position.set(sx * 0.90, 0.16, 0.0);
      steerGroup.add(mir);
      const mirGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.048), mat(0x7d9bb2, 0.14, 0.65));
      mirGlass.position.set(sx * 0.90, 0.16, 0.015);
      steerGroup.add(mirGlass);
    }
  }
  g.add(steerGroup);
  g.userData.steering = steerGroup;

  const meter = new THREE.Mesh(makeRoundedBox(0.15, 0.068, 0.035, 0.014, 0.006), mat(0x1e2228, 0.6, 0.1));
  meter.position.set(0, -0.23, -0.57);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.01), glow(0xffe08a));
  screen.position.set(0, -0.23, -0.548);
  g.add(meter, screen);

  if (kind === 'ebike') {
    if (vehicleId === 'vh_ganjiang_cruiser') {
      const ws = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.34, 0.26, 16, 1, true, -0.7, 1.4),
        new THREE.MeshStandardMaterial({ color: p.glass, roughness: 0.1, metalness: 0.35, transparent: true, opacity: 0.52 }),
      );
      ws.position.set(0, -0.10, -0.70);
      ws.rotation.x = -0.22;
      g.add(ws);
    } else {
      const bc = vehicleId === 'vh_banfen_delivery' ? 0x2a2f36 : 0xb98b56;
      const basket = new THREE.Mesh(makeRoundedBox(0.32, 0.13, 0.24, 0.025, 0.01), mat(bc, 0.72, 0.08));
      basket.position.set(0, -0.36, -0.78);
      g.add(basket);
    }
  }
  return g;
}
