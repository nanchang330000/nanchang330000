import * as THREE from 'three';

export const TELEPORT_CHARGE_S = 0.34;
export const TELEPORT_BURST_S = 0.9;
const PARTICLE_COUNT = 84;
const TAU = Math.PI * 2;

export interface TeleportFx {
  group: THREE.Group;
  /** Start drawing energy into a rune circle at (x, z). */
  charge(x: number, z: number): void;
  /** Flash the arrival pillar, shock rings and rising particles at (x, z). */
  burst(x: number, z: number): void;
  cancel(): void;
  update(dt: number): void;
  /** Extra camera FOV in degrees for the current phase. */
  fovKick(): number;
  charging(): boolean;
  dispose(): void;
}

function hash(n: number): number {
  const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function makeDotTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Square 2D talisman circle: rings, tick marks, eight trigrams and an inner star. */
function makeRuneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  g.translate(s / 2, s / 2);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(255,224,150,0.95)';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 118, 0, TAU);
  g.stroke();
  g.strokeStyle = 'rgba(150,236,255,0.8)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(0, 0, 104, 0, TAU);
  g.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const r0 = i % 3 === 0 ? 118 : 112;
    g.lineWidth = i % 3 === 0 ? 5 : 2;
    g.strokeStyle = i % 3 === 0 ? 'rgba(255,236,180,0.95)' : 'rgba(170,232,255,0.7)';
    g.beginPath();
    g.moveTo(Math.cos(a) * 106, Math.sin(a) * 106);
    g.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.stroke();
  }
  const tri = [
    [1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1],
    [1, 1, 0], [0, 1, 0], [1, 0, 0], [0, 0, 0],
  ];
  g.strokeStyle = 'rgba(255,232,175,0.92)';
  g.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    g.save();
    g.rotate(a);
    g.translate(0, -82);
    for (let j = 0; j < 3; j++) {
      const y = (j - 1) * 9;
      g.beginPath();
      if (tri[i][j]) {
        g.moveTo(-13, y);
        g.lineTo(13, y);
      } else {
        g.moveTo(-13, y);
        g.lineTo(-3.5, y);
        g.moveTo(3.5, y);
        g.lineTo(13, y);
      }
      g.stroke();
    }
    g.restore();
  }
  g.strokeStyle = 'rgba(160,235,255,0.85)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 54, 0, TAU);
  g.stroke();
  g.save();
  g.rotate(Math.PI / 4);
  g.strokeRect(-34, -34, 68, 68);
  g.restore();
  g.strokeStyle = 'rgba(255,228,160,0.9)';
  g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 46 : 16;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 9, 0, TAU);
  g.fillStyle = 'rgba(255,246,214,0.95)';
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeBeamTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  const vg = g.createLinearGradient(0, 0, 0, h);
  vg.addColorStop(0, 'rgba(255,255,255,0)');
  vg.addColorStop(0.5, 'rgba(255,236,190,0.5)');
  vg.addColorStop(0.86, 'rgba(255,250,232,0.95)');
  vg.addColorStop(1, 'rgba(255,255,255,0.35)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 12; i++) {
    const x = 3 + i * 5 + (i % 3) * 1.5;
    g.fillStyle = `rgba(255,255,255,${0.06 + 0.05 * (i % 4)})`;
    g.fillRect(x, 0, 1.6, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createTeleportFx(): TeleportFx {
  const group = new THREE.Group();
  group.name = 'teleport_fx';
  group.visible = false;

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };
  const dotTex = makeDotTexture();
  const runeTex = makeRuneTexture();
  const beamTex = makeBeamTexture();
  for (const tex of [dotTex, runeTex, beamTex]) if (tex) track(tex);

  const basic = (opts: THREE.MeshBasicMaterialParameters) => track(new THREE.MeshBasicMaterial(opts));

  const runeA = new THREE.Group();
  const runeB = new THREE.Group();
  group.add(runeA, runeB);
  const runeAMat = basic({
    ...(runeTex ? { map: runeTex } : {}), color: 0xffe2a0, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const runeAPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 7.2)), runeAMat);
  runeAPlane.rotation.x = -Math.PI / 2;
  runeAPlane.position.y = 0.06;
  runeA.add(runeAPlane);
  const runeBMat = basic({
    ...(runeTex ? { map: runeTex } : {}), color: 0x7fdcff, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const runeBPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(4.6, 4.6)), runeBMat);
  runeBPlane.rotation.x = -Math.PI / 2;
  runeBPlane.position.y = 0.08;
  runeB.add(runeBPlane);

  const glowMat = basic({
    ...(dotTex ? { map: dotTex } : {}), color: 0xffd98a, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const glow = new THREE.Mesh(track(new THREE.PlaneGeometry(11, 11)), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.055;
  group.add(glow);

  const beamMat = basic({
    ...(beamTex ? { map: beamTex } : {}), color: 0xffd98c, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const beam = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.5, 11, 20, 1, true)), beamMat);
  beam.position.y = 5.5;
  group.add(beam);
  const coreMat = basic({
    ...(beamTex ? { map: beamTex } : {}), color: 0xfff2d6, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const core = new THREE.Mesh(track(new THREE.CylinderGeometry(0.36, 0.58, 11, 12, 1, true)), coreMat);
  core.position.y = 5.5;
  group.add(core);

  const ringGeo = track(new THREE.RingGeometry(0.86, 1.0, 64));
  const ringMat = basic({
    color: 0xffe2a0, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  group.add(ring);
  const ring2Mat = basic({
    color: 0x9deeff, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const ring2 = new THREE.Mesh(ringGeo, ring2Mat);
  ring2.rotation.x = -Math.PI / 2;
  ring2.position.y = 0.1;
  group.add(ring2);

  const flashMat = basic({
    ...(dotTex ? { map: dotTex } : {}), color: 0xfff6dc, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const flash = new THREE.Mesh(track(new THREE.PlaneGeometry(14, 14)), flashMat);
  flash.rotation.x = -Math.PI / 2;
  flash.position.y = 0.12;
  group.add(flash);

  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pCol = new Float32Array(PARTICLE_COUNT * 3);
  const seeds = new Float32Array(PARTICLE_COUNT * 5);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    seeds[i * 5] = hash(i * 1.7 + 0.2) * TAU;
    seeds[i * 5 + 1] = 0.55 + hash(i * 2.3 + 0.7) * 0.65;
    seeds[i * 5 + 2] = hash(i * 3.1 + 0.4);
    seeds[i * 5 + 3] = 0.8 + hash(i * 4.3 + 0.9) * 1.6;
    const cyan = i % 3 === 0;
    seeds[i * 5 + 4] = cyan ? 1 : 0;
    pCol[i * 3] = cyan ? 0.58 : 1;
    pCol[i * 3 + 1] = cyan ? 0.9 : 0.84;
    pCol[i * 3 + 2] = cyan ? 1 : 0.52;
  }
  const pGeo = track(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(pPos, 3);
  pGeo.setAttribute('position', posAttr);
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = track(new THREE.PointsMaterial({
    size: 0.42, ...(dotTex ? { map: dotTex } : {}), vertexColors: true, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
  }));
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  group.add(points);

  const updateParticles = (phase: 'charge' | 'burst', k: number): void => {
    const ease = 1 - Math.pow(1 - k, 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const a0 = seeds[i * 5];
      const rf = seeds[i * 5 + 1];
      const hf = seeds[i * 5 + 2];
      const sp = seeds[i * 5 + 3];
      let r: number;
      let y: number;
      let ang: number;
      if (phase === 'charge') {
        r = (3.6 - 3.0 * ease) * rf * 0.75;
        y = 0.15 + (1.1 + 3.2 * k) * hf;
        ang = a0 + k * (2.2 + sp * 2.4);
      } else {
        r = (0.45 + 4.6 * ease) * rf;
        y = 0.25 + (0.7 + 4.6 * k * (0.4 + 0.6 * hf)) * (0.4 + hf);
        ang = a0 + k * (1.5 + sp * 2.8);
      }
      pPos[i * 3] = Math.cos(ang) * r;
      pPos[i * 3 + 1] = y;
      pPos[i * 3 + 2] = Math.sin(ang) * r;
    }
    posAttr.needsUpdate = true;
  };

  let chargeT = -1;
  let burstT = -1;

  const charge = (x: number, z: number): void => {
    chargeT = 0;
    burstT = -1;
    group.position.set(x, 0.34, z);
    group.visible = true;
    runeA.rotation.y = 0;
    runeB.rotation.y = Math.PI * 0.25;
    runeA.scale.setScalar(1.15);
    runeB.scale.setScalar(1.3);
    runeAMat.opacity = 0.25;
    runeBMat.opacity = 0.15;
    glowMat.opacity = 0.08;
    glow.scale.setScalar(0.8);
    beam.scale.set(0.35, 0.12, 0.35);
    beamMat.opacity = 0;
    core.scale.set(0.35, 0.12, 0.35);
    coreMat.opacity = 0;
    ring.scale.setScalar(4.4);
    ringMat.opacity = 0.15;
    ring2.scale.setScalar(3.4);
    ring2Mat.opacity = 0;
    flash.scale.setScalar(1);
    flashMat.opacity = 0;
    pMat.opacity = 0.75;
    updateParticles('charge', 0);
  };

  const burst = (x: number, z: number): void => {
    chargeT = -1;
    burstT = 0;
    group.position.set(x, 0.34, z);
    group.visible = true;
    runeA.rotation.y = 0;
    runeB.rotation.y = 0.5;
    runeA.scale.setScalar(0.85);
    runeB.scale.setScalar(0.85);
    runeAMat.opacity = 0.9;
    runeBMat.opacity = 0.85;
    glow.scale.setScalar(0.9);
    glowMat.opacity = 0.55;
    beam.scale.set(1.35, 1.2, 1.35);
    beamMat.opacity = 0.55;
    core.scale.set(1.25, 1.1, 1.25);
    coreMat.opacity = 0.45;
    ring.scale.setScalar(0.6);
    ringMat.opacity = 0.9;
    ring2.scale.setScalar(0.4);
    ring2Mat.opacity = 0;
    flash.scale.setScalar(1);
    flashMat.opacity = 0.55;
    pMat.opacity = 0.9;
    updateParticles('burst', 0);
  };

  const cancel = (): void => {
    chargeT = -1;
    burstT = -1;
    group.visible = false;
  };

  const update = (dt: number): void => {
    if (chargeT >= 0) {
      chargeT = Math.min(TELEPORT_CHARGE_S, chargeT + dt);
      const k = chargeT / TELEPORT_CHARGE_S;
      runeA.rotation.y += dt * (1.4 + 3.6 * k);
      runeB.rotation.y -= dt * (1.0 + 2.6 * k);
      runeA.scale.setScalar(1.15 - 0.32 * k);
      runeB.scale.setScalar(1.3 - 0.4 * k);
      runeAMat.opacity = 0.25 + 0.7 * k;
      runeBMat.opacity = 0.15 + 0.7 * k;
      glowMat.opacity = 0.08 + 0.3 * k;
      glow.scale.setScalar(0.8 + 0.28 * k);
      const bs = 0.35 + 0.65 * k;
      beam.scale.set(bs, 0.12 + 0.88 * k, bs);
      beamMat.opacity = 0.06 + 0.4 * k;
      core.scale.set(bs * 0.9, 0.12 + 0.88 * k, bs * 0.9);
      coreMat.opacity = 0.04 + 0.32 * k;
      const rs = 4.4 - 3.55 * k;
      ring.scale.setScalar(rs);
      ringMat.opacity = 0.15 + 0.55 * k;
      const k2 = Math.max(0, (k - 0.25) / 0.75);
      ring2.scale.setScalar(3.4 - 2.6 * k2);
      ring2Mat.opacity = 0.55 * k2;
      updateParticles('charge', k);
    } else if (burstT >= 0) {
      burstT += dt;
      const k = Math.min(1, burstT / TELEPORT_BURST_S);
      const eo = 1 - Math.pow(1 - k, 3);
      runeA.rotation.y += dt * 5;
      runeB.rotation.y -= dt * 3.6;
      runeA.scale.setScalar(0.85 + 0.95 * eo);
      runeB.scale.setScalar(0.85 + 0.6 * eo);
      runeAMat.opacity = 0.9 * Math.pow(1 - k, 1.8);
      runeBMat.opacity = 0.85 * Math.pow(1 - k, 1.8);
      glow.scale.setScalar(0.9 + 1.3 * eo);
      glowMat.opacity = 0.55 * Math.pow(1 - k, 2.2);
      const flare = Math.min(1, burstT / 0.12);
      beam.scale.set(1 + 0.5 * flare, 1 + 0.16 * flare, 1 + 0.5 * flare);
      beamMat.opacity = 0.55 * Math.pow(1 - k, 1.6);
      core.scale.set(1 + 0.35 * flare, 1 + 0.1 * flare, 1 + 0.35 * flare);
      coreMat.opacity = 0.45 * Math.pow(1 - k, 2.2);
      ring.scale.setScalar(0.6 + 5.6 * eo);
      ringMat.opacity = 0.9 * Math.pow(1 - k, 2.0);
      const k2 = Math.max(0, Math.min(1, (burstT - 0.07) / 0.7));
      ring2.scale.setScalar(0.4 + 4.6 * (1 - Math.pow(1 - k2, 3)));
      ring2Mat.opacity = k2 > 0 ? 0.7 * Math.pow(1 - k2, 2) : 0;
      const fk = Math.min(1, burstT / 0.16);
      flash.scale.setScalar(1 + fk * 0.9);
      flashMat.opacity = 0.55 * (1 - fk);
      updateParticles('burst', k);
      pMat.opacity = 0.9 * Math.pow(1 - k, 1.3);
      if (k >= 1) {
        burstT = -1;
        group.visible = false;
      }
    }
  };

  const fovKick = (): number => {
    if (chargeT >= 0) return -0.4 - 1.8 * (chargeT / TELEPORT_CHARGE_S);
    if (burstT >= 0) {
      const k = Math.min(1, burstT / TELEPORT_BURST_S);
      return 12 * Math.pow(1 - k, 2.4) * Math.min(1, 0.35 + burstT / 0.06);
    }
    return 0;
  };

  const dispose = (): void => {
    group.removeFromParent();
    for (const d of disposables) d.dispose();
    disposables.length = 0;
  };

  return {
    group,
    charge,
    burst,
    cancel,
    update,
    fovKick,
    charging: () => chargeT >= 0,
    dispose,
  };
}
