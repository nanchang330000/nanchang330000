import * as THREE from 'three';

type VrmAccVariant = 'boy' | 'girl' | 'neutral';

export interface VrmAccessoryMount {
  pack: THREE.Group | null;
  tote: THREE.Group | null;
  mounted: THREE.Object3D[];
  disposables: (THREE.BufferGeometry | THREE.Material)[];
}

function makeRoundedBoxGeo(w: number, h: number, d: number, r: number, bevel = 0.012): THREE.BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw * 0.85, hh * 0.85);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.008, d - bevel * 2),
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 8,
  });
  geo.translate(0, 0, -(d - bevel * 2) / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Mounts all supported VRM accessories onto normalized bone nodes.
 * Note: VRM 0.x normalized bone local space has -Z = FORWARD, +Z = BACK, -X = LEFT, +X = RIGHT, +Y = UP.
 */
export function mountVrmAccessories(opts: {
  head: THREE.Object3D | null;
  chest: THREE.Object3D | null;
  hips: THREE.Object3D | null;
  normScale: number;
  variant: VrmAccVariant;
  accessories: ReadonlySet<string>;
  primaryHex: string;
  accentHex: string;
  packHex: string;
  colors?: {
    hat?: string;
    beret?: string;
    glasses?: string;
    headphones?: string;
    scarf?: string;
    tote?: string;
    hairclip?: string;
    mask?: string;
  };
}): VrmAccessoryMount {
  const { head, chest, hips, normScale, variant, accessories, primaryHex, accentHex, packHex, colors } = opts;
  const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  const mounted: THREE.Object3D[] = [];
  const inv = 1 / normScale;

  const track = <T extends THREE.BufferGeometry | THREE.Material>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const addMesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const m = new THREE.Mesh(track(geo), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const accentMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.56, metalness: 0.08 }));
  const primaryMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.72, metalness: 0.05 }));
  const metalMat = track(new THREE.MeshStandardMaterial({ color: 0xebd28a, roughness: 0.28, metalness: 0.76 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x222630, roughness: 0.62, metalness: 0.14 }));
  const isBoy = variant === 'boy';

  // Headwear / Eyewear / Face accessories (mounted in world-scaled group attached to head bone)
  if (head) {
    const hGroup = new THREE.Group();
    hGroup.scale.setScalar(inv);
    head.add(hGroup);
    mounted.push(hGroup);
    // Approximate face/crown offsets in world meters above normalized head pivot
    const crownY = isBoy ? 0.195 : 0.185;
    const eyeY = isBoy ? 0.105 : 0.100;
    const faceZ = isBoy ? -0.124 : -0.116;
    const glassZ = isBoy ? -0.136 : -0.126;
    const headR = isBoy ? 0.118 : 0.114;

    if (accessories.has('hat')) {
      const cap = new THREE.Group();
      cap.position.set(0, crownY - 0.022, 0.008);
      hGroup.add(cap);
      const hatMat = colors?.hat ? track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors.hat), roughness: 0.72, metalness: 0.05 })) : primaryMat;
      addMesh(cap, new THREE.SphereGeometry(headR * 1.12, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), hatMat, 0, -0.012, 0);
      addMesh(cap, new THREE.CylinderGeometry(headR * 1.06, headR * 1.16, 0.012, 22, 1, false, Math.PI * 0.62, Math.PI * 0.76), hatMat, 0, -0.006, -0.056, 0.16, 0, 0);
      addMesh(cap, new THREE.SphereGeometry(0.015, 10, 8), accentMat, 0, headR * 1.09, 0);
      addMesh(cap, new THREE.BoxGeometry(0.032, 0.020, 0.010), accentMat, 0, 0.034, -headR * 1.08, 0.35, 0, 0);
    }

    if (accessories.has('beret')) {
      const beret = new THREE.Group();
      beret.position.set(-0.016, crownY + 0.012, 0.018);
      beret.rotation.set(0.20, 0.15, 0.24);
      hGroup.add(beret);
      const beretCol = colors?.beret ? new THREE.Color(colors.beret) : new THREE.Color(primaryHex).lerp(new THREE.Color('#2a1d24'), 0.22);
      const clothMat = track(new THREE.MeshStandardMaterial({ color: beretCol, roughness: 0.90, metalness: 0.0 }));
      addMesh(beret, new THREE.SphereGeometry(headR * 1.18, 26, 14), clothMat, 0, 0, 0).scale.set(1.06, 0.42, 1.06);
      addMesh(beret, new THREE.TorusGeometry(headR * 0.94, 0.012, 8, 26), darkMat, 0.006, -0.024, 0, Math.PI / 2, 0, 0);
      addMesh(beret, new THREE.CylinderGeometry(0.006, 0.008, 0.026, 8), clothMat, 0, 0.056, 0);
    }

    if (accessories.has('hairclip')) {
      const clipGroup = new THREE.Group();
      clipGroup.position.set(headR * 0.82, eyeY + 0.064, -0.072);
      clipGroup.rotation.set(-0.08, -0.52, 0.30);
      hGroup.add(clipGroup);
      const starMat = track(new THREE.MeshStandardMaterial({ color: 0xf4c85a, roughness: 0.32, metalness: 0.58 }));
      const clipAccentMat = colors?.hairclip ? track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors.hairclip), roughness: 0.52, metalness: 0.12 })) : accentMat;
      addMesh(clipGroup, new THREE.BoxGeometry(0.044, 0.010, 0.006), starMat, 0, 0, 0);
      addMesh(clipGroup, new THREE.BoxGeometry(0.036, 0.009, 0.006), clipAccentMat, -0.004, -0.016, 0.002, 0, 0, -0.18);
      addMesh(clipGroup, new THREE.OctahedronGeometry(0.012, 0), starMat, -0.022, 0.002, -0.003);
    }

    if (accessories.has('glasses')) {
      const g = new THREE.Group();
      g.position.set(0, eyeY - 0.006, glassZ);
      hGroup.add(g);
      const frameMat = colors?.glasses ? track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors.glasses), roughness: 0.42, metalness: 0.25 })) : darkMat;
      const lensMat = track(new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.14, metalness: 0.65, transparent: true, opacity: 0.88 }));
      for (const sx of [-1, 1]) {
        const lx = sx * 0.044;
        addMesh(g, new THREE.BoxGeometry(0.058, 0.038, 0.008), frameMat, lx, 0, 0, 0, sx * 0.14, 0);
        addMesh(g, new THREE.BoxGeometry(0.050, 0.030, 0.010), lensMat, lx, 0, -0.001, 0, sx * 0.14, 0);
        // Temple arm back along ear
        const arm = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx * 0.073, 0.004, 0.004),
          new THREE.Vector3(sx * (headR * 0.96), 0.002, 0.068),
          new THREE.Vector3(sx * (headR * 0.94), -0.008, 0.125),
        ]);
        addMesh(g, new THREE.TubeGeometry(arm, 8, 0.0036, 6, false), frameMat);
      }
      addMesh(g, new THREE.BoxGeometry(0.034, 0.006, 0.006), frameMat, 0, 0.006, -0.003);
    }

    if (accessories.has('roundGlasses')) {
      const g = new THREE.Group();
      g.position.set(0, eyeY - 0.008, glassZ);
      hGroup.add(g);
      const rFrameMat = colors?.glasses ? track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors.glasses), roughness: 0.28, metalness: 0.68 })) : metalMat;
      const glassMat = track(new THREE.MeshStandardMaterial({ color: 0xdceeff, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.24 }));
      for (const sx of [-1, 1]) {
        const lx = sx * 0.043;
        addMesh(g, new THREE.TorusGeometry(0.029, 0.0032, 8, 22), rFrameMat, lx, 0, 0, 0, sx * 0.14, 0);
        addMesh(g, new THREE.CircleGeometry(0.027, 20), glassMat, lx, 0, -0.001, 0, Math.PI + sx * 0.14, 0);
        const arm = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx * 0.071, 0.002, 0.005),
          new THREE.Vector3(sx * (headR * 0.96), 0.002, 0.070),
          new THREE.Vector3(sx * (headR * 0.94), -0.006, 0.126),
        ]);
        addMesh(g, new THREE.TubeGeometry(arm, 8, 0.0028, 6, false), rFrameMat);
      }
      addMesh(g, new THREE.BoxGeometry(0.032, 0.0035, 0.004), rFrameMat, 0, 0.004, -0.002);
    }

    if (accessories.has('mask')) {
      const mGroup = new THREE.Group();
      mGroup.position.set(0, eyeY - 0.056, faceZ + 0.008);
      hGroup.add(mGroup);
      const maskMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors?.mask || '#f2f6f8'), roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide }));
      addMesh(mGroup, new THREE.CylinderGeometry(0.098, 0.088, 0.068, 20, 1, true, Math.PI * 0.64, Math.PI * 0.72), maskMat, 0, 0, 0.064);
      for (const sx of [-1, 1]) {
        const loop = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx * 0.082, 0.022, -0.002),
          new THREE.Vector3(sx * (headR * 0.95), 0.020, 0.065),
          new THREE.Vector3(sx * 0.074, -0.018, 0.004),
        ]);
        addMesh(mGroup, new THREE.TubeGeometry(loop, 8, 0.0026, 6, false), maskMat);
      }
    }

    if (accessories.has('headphones')) {
      const hp = new THREE.Group();
      hp.position.set(0, eyeY + 0.008, 0.010);
      hGroup.add(hp);
      const hpBodyMat = colors?.headphones ? track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors.headphones), roughness: 0.45, metalness: 0.22 })) : darkMat;
      addMesh(hp, new THREE.TorusGeometry(headR * 1.12, 0.012, 10, 28, Math.PI), hpBodyMat, 0, 0.005, 0);
      for (const sx of [-1, 1]) {
        addMesh(hp, new THREE.CylinderGeometry(0.044, 0.044, 0.026, 18), hpBodyMat, sx * (headR * 1.09), -0.004, 0, 0, 0, Math.PI / 2);
        addMesh(hp, new THREE.TorusGeometry(0.036, 0.005, 8, 20), accentMat, sx * (headR * 1.22), -0.004, 0, 0, Math.PI / 2, 0);
      }
    }
  }

  // Scarf on chest/neck base
  if (chest && accessories.has('scarf')) {
    const sGroup = new THREE.Group();
    sGroup.scale.setScalar(inv);
    chest.add(sGroup);
    mounted.push(sGroup);
    const scarfMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(colors?.scarf || '#b83c36'), roughness: 0.94, metalness: 0.0 }));
    addMesh(sGroup, new THREE.TorusGeometry(0.088, 0.032, 12, 26), scarfMat, 0, 0.145, 0.004, Math.PI / 2, 0, 0);
    // Trailing scarf tail down front-left
    addMesh(sGroup, makeRoundedBoxGeo(0.056, 0.22, 0.024, 0.012, 0.006), scarfMat, -0.058, 0.032, -0.105, -0.08, 0.06, 0.08);
    addMesh(sGroup, makeRoundedBoxGeo(0.058, 0.024, 0.026, 0.008, 0.004), accentMat, -0.052, -0.045, -0.112, -0.08, 0.06, 0.08);
  }

  // Backpack mounted cleanly on the BACK (+Z)
  let pack: THREE.Group | null = null;
  if (chest && accessories.has('pack')) {
    pack = new THREE.Group();
    pack.scale.setScalar(inv);
    chest.add(pack);
    mounted.push(pack);
    const pBase = new THREE.Color(packHex);
    const bodyMat = track(new THREE.MeshStandardMaterial({ color: pBase, roughness: 0.78, metalness: 0.04 }));
    const flapMat = track(new THREE.MeshStandardMaterial({ color: pBase.clone().multiplyScalar(0.80), roughness: 0.72, metalness: 0.05 }));
    const pocketMat = track(new THREE.MeshStandardMaterial({ color: pBase.clone().multiplyScalar(0.88), roughness: 0.80, metalness: 0.04 }));
    const starMat = track(new THREE.MeshStandardMaterial({ color: 0xc8402e, roughness: 0.42, metalness: 0.22 }));

    const longHair = variant === 'girl';
    const bz = longHair ? 0.136 : 0.128;
    const by = longHair ? -0.048 : -0.025;
    const strapMat = track(new THREE.MeshStandardMaterial({ color: pBase.clone().multiplyScalar(0.70), roughness: 0.84, metalness: 0.02 }));
    addMesh(pack, makeRoundedBoxGeo(0.204, 0.262, 0.086, 0.046, 0.016), bodyMat, 0, by, bz);
    addMesh(pack, makeRoundedBoxGeo(0.210, 0.090, 0.090, 0.038, 0.014), flapMat, 0, by + 0.090, bz + 0.004);
    addMesh(pack, makeRoundedBoxGeo(0.206, 0.018, 0.084, 0.009, 0.005), accentMat, 0, by - 0.122, bz);
    addMesh(pack, makeRoundedBoxGeo(0.148, 0.104, 0.028, 0.022, 0.009), pocketMat, 0, by - 0.040, bz + 0.046);
    addMesh(pack, new THREE.BoxGeometry(0.100, 0.0055, 0.007), metalMat, 0, by + 0.002, bz + 0.060);
    addMesh(pack, new THREE.BoxGeometry(0.024, 0.016, 0.010), metalMat, 0, by + 0.060, bz + 0.052);
    // Padded top grab handle
    addMesh(pack, new THREE.TorusGeometry(0.028, 0.0058, 8, 18, Math.PI), strapMat, 0, by + 0.140, bz - 0.004);
    for (const sx of [-1, 1]) {
      addMesh(pack, makeRoundedBoxGeo(0.022, 0.088, 0.048, 0.011, 0.006), flapMat, sx * 0.105, by - 0.046, bz - 0.004);
      // Slim flat shoulder straps that hug the collar instead of thick dark tubes.
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.080, by + 0.098, bz - 0.032),
        new THREE.Vector3(sx * 0.088, by + 0.150, bz - 0.090),
        new THREE.Vector3(sx * 0.086, by + 0.128, -0.042),
        new THREE.Vector3(sx * 0.078, by + 0.036, -0.074),
        new THREE.Vector3(sx * 0.074, by - 0.056, -0.060),
      ]);
      addMesh(pack, new THREE.TubeGeometry(curve, 16, 0.0058, 6, false), strapMat);
      // Small strap adjuster slider on the chest run
      addMesh(pack, new THREE.BoxGeometry(0.020, 0.010, 0.006), metalMat, sx * 0.078, by + 0.030, -0.078, 0.08, 0, sx * 0.05);
    }
    addMesh(pack, new THREE.CylinderGeometry(0.0022, 0.0022, 0.028, 6), metalMat, 0.106, by + 0.034, bz + 0.024);
    addMesh(pack, new THREE.OctahedronGeometry(0.012, 0), starMat, 0.106, by + 0.016, bz + 0.024);
  }

  // Minimalist canvas crossbody tote bag with gold badge (mounted on hips/chest)
  let tote: THREE.Group | null = null;
  if (hips && accessories.has('tote')) {
    tote = new THREE.Group();
    tote.scale.setScalar(inv);
    hips.add(tote);
    mounted.push(tote);
    const toteCol = new THREE.Color(colors?.tote || '#eee6d6');
    const canvasMat = track(new THREE.MeshStandardMaterial({ color: toteCol, roughness: 0.92, metalness: 0.0 }));
    const toteStrapMat = track(new THREE.MeshStandardMaterial({ color: toteCol.clone().multiplyScalar(0.66), roughness: 0.82, metalness: 0.02 }));
    addMesh(tote, makeRoundedBoxGeo(0.068, 0.23, 0.22, 0.026, 0.009), canvasMat, 0.185, -0.04, 0.03);
    addMesh(tote, makeRoundedBoxGeo(0.072, 0.022, 0.224, 0.008, 0.004), accentMat, 0.185, -0.145, 0.03);
    addMesh(tote, new THREE.CylinderGeometry(0.018, 0.018, 0.008, 16), metalMat, 0.220, -0.02, 0.03, 0, 0, Math.PI / 2);
    // Crossbody strap diagonally across torso
    const strap = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.18, 0.07, 0.02),
      new THREE.Vector3(0.09, 0.22, -0.105),
      new THREE.Vector3(-0.08, 0.37, -0.088),
      new THREE.Vector3(-0.10, 0.40, 0.02),
      new THREE.Vector3(0.05, 0.22, 0.115),
      new THREE.Vector3(0.18, 0.07, 0.04),
    ]);
    addMesh(tote, new THREE.TubeGeometry(strap, 18, 0.0072, 6, false), toteStrapMat);
  }

  return { pack, tote, mounted, disposables };
}
