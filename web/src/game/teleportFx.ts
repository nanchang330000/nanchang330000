import * as THREE from 'three';

export const TELEPORT_CHARGE_S = 0.28;
export const TELEPORT_BURST_S = 0.68;
const PARTICLE_COUNT = 64;
const TAU = Math.PI * 2;

export interface TeleportFx {
  group: THREE.Group;
  /** Start drawing energy into a rune circle at (x, z) on optional ground height y. */
  charge(x: number, z: number, y?: number): void;
  /** Trigger the feathered arrival pillar, ascending rings, shockwave and motes at (x, z, y). */
  burst(x: number, z: number, y?: number): void;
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
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Crisp Bagua/compass talisman circle: fine rings, ticks, eight trigrams and inner star. */
function makeRuneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  g.translate(s / 2, s / 2);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(242,193,78,0.95)';
  g.lineWidth = 4.5;
  g.beginPath();
  g.arc(0, 0, 118, 0, TAU);
  g.stroke();
  g.strokeStyle = 'rgba(34,204,162,0.88)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(0, 0, 105, 0, TAU);
  g.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const r0 = i % 3 === 0 ? 118 : 112;
    g.lineWidth = i % 3 === 0 ? 4 : 2;
    g.strokeStyle = i % 3 === 0 ? 'rgba(255,224,132,0.95)' : 'rgba(64,218,184,0.75)';
    g.beginPath();
    g.moveTo(Math.cos(a) * 107, Math.sin(a) * 107);
    g.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.stroke();
  }
  const tri = [
    [1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1],
    [1, 1, 0], [0, 1, 0], [1, 0, 0], [0, 0, 0],
  ];
  g.strokeStyle = 'rgba(248,208,112,0.92)';
  g.lineWidth = 3.5;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    g.save();
    g.rotate(a);
    g.translate(0, -82);
    for (let j = 0; j < 3; j++) {
      const y = (j - 1) * 9;
      g.beginPath();
      if (tri[i][j]) {
        g.moveTo(-12, y);
        g.lineTo(12, y);
      } else {
        g.moveTo(-12, y);
        g.lineTo(-3.5, y);
        g.moveTo(3.5, y);
        g.lineTo(12, y);
      }
      g.stroke();
    }
    g.restore();
  }
  g.strokeStyle = 'rgba(38,214,174,0.88)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 56, 0, TAU);
  g.stroke();
  g.save();
  g.rotate(Math.PI / 4);
  g.strokeRect(-35, -35, 70, 70);
  g.restore();
  g.strokeStyle = 'rgba(242,193,78,0.90)';
  g.lineWidth = 2.5;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 46 : 16;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  for (const tex of [dotTex, runeTex]) if (tex) track(tex);

  const basic = (opts: THREE.MeshBasicMaterialParameters) => track(new THREE.MeshBasicMaterial(opts));

  // Counter-rotating celestial rune circles grounded neatly at y + 0.08
  const runeA = new THREE.Group();
  const runeB = new THREE.Group();
  group.add(runeA, runeB);
  const runeAMat = basic({
    ...(runeTex ? { map: runeTex } : {}), color: 0xf0c256, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const runeAPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(4.8, 4.8)), runeAMat);
  runeAPlane.rotation.x = -Math.PI / 2;
  runeAPlane.position.y = 0.08;
  runeAPlane.renderOrder = 7;
  runeA.add(runeAPlane);

  const runeBMat = basic({
    ...(runeTex ? { map: runeTex } : {}), color: 0x20c89c, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const runeBPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(3.2, 3.2)), runeBMat);
  runeBPlane.rotation.x = -Math.PI / 2;
  runeBPlane.position.y = 0.1;
  runeBPlane.renderOrder = 7;
  runeB.add(runeBPlane);

  // Restrained soft ground glow (normal blending so sunlit stone never clips pure white)
  const glowMat = basic({
    ...(dotTex ? { map: dotTex } : {}), color: 0x1cb890, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const glow = new THREE.Mesh(track(new THREE.PlaneGeometry(5.6, 5.6)), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.05;
  glow.renderOrder = 6;
  group.add(glow);

  // Soft Fresnel-feathered energy veil cylinder — zero hard vertical edges, never whites out the avatar
  const pillarMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uBottomColor: { value: new THREE.Color('#14b58e') },
      uTopColor: { value: new THREE.Color('#f0c256') },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNrm;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNrm = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uBottomColor;
      uniform vec3 uTopColor;
      varying vec2 vUv;
      varying vec3 vNrm;
      varying vec3 vViewPos;
      void main() {
        float ndotv = abs(dot(normalize(vNrm), normalize(vViewPos)));
        // Feather silhouette edges cleanly so the column has no sharp cylinder borders
        float edge = pow(ndotv, 1.85);
        float vert = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.28, 1.0, vUv.y));
        float streaks = 0.62 + 0.38 * sin(vUv.x * 6.28318 * 6.0 + vUv.y * 5.0 - uTime * 7.5);
        float alpha = edge * vert * streaks * uOpacity;
        if (alpha < 0.008) discard;
        vec3 col = mix(uBottomColor, uTopColor, smoothstep(0.0, 0.72, vUv.y));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  }));
  const pillar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.96, 6.8, 28, 1, true)), pillarMat);
  pillar.position.y = 3.4;
  pillar.renderOrder = 8;
  group.add(pillar);

  // Two delicate ascending rings sweeping upward around the avatar during arrival
  const liftGeo = track(new THREE.TorusGeometry(0.95, 0.032, 8, 40));
  liftGeo.rotateX(Math.PI / 2);
  const liftAMat = basic({
    color: 0x3adab4, transparent: true, opacity: 0, depthWrite: false, fog: false,
  });
  const liftA = new THREE.Mesh(liftGeo, liftAMat);
  liftA.renderOrder = 9;
  group.add(liftA);
  const liftBMat = basic({
    color: 0xf4c658, transparent: true, opacity: 0, depthWrite: false, fog: false,
  });
  const liftB = new THREE.Mesh(liftGeo, liftBMat);
  liftB.renderOrder = 9;
  group.add(liftB);

  // Expanding dual ground shockwave rings
  const ringGeo = track(new THREE.RingGeometry(0.88, 1.0, 64));
  const ringMat = basic({
    color: 0xf2c14e, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  ring.renderOrder = 8;
  group.add(ring);

  const ring2Mat = basic({
    color: 0x22c89c, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const ring2 = new THREE.Mesh(ringGeo, ring2Mat);
  ring2.rotation.x = -Math.PI / 2;
  ring2.position.y = 0.11;
  ring2.renderOrder = 8;
  group.add(ring2);

  // Crisp rising jade-cyan & warm-gold sparkle motes
  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pCol = new Float32Array(PARTICLE_COUNT * 3);
  const seeds = new Float32Array(PARTICLE_COUNT * 5);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    seeds[i * 5] = hash(i * 1.7 + 0.2) * TAU;
    seeds[i * 5 + 1] = 0.55 + hash(i * 2.3 + 0.7) * 0.6;
    seeds[i * 5 + 2] = hash(i * 3.1 + 0.4);
    seeds[i * 5 + 3] = 0.9 + hash(i * 4.3 + 0.9) * 1.5;
    const jade = i % 3 !== 0;
    seeds[i * 5 + 4] = jade ? 1 : 0;
    pCol[i * 3] = jade ? 0.18 : 0.96;
    pCol[i * 3 + 1] = jade ? 0.86 : 0.76;
    pCol[i * 3 + 2] = jade ? 0.68 : 0.30;
  }
  const pGeo = track(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(pPos, 3);
  pGeo.setAttribute('position', posAttr);
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = track(new THREE.PointsMaterial({
    size: 0.22, ...(dotTex ? { map: dotTex } : {}), vertexColors: true, transparent: true, opacity: 0,
    depthWrite: false, sizeAttenuation: true, fog: false,
  }));
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 9;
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
        r = (2.8 - 2.1 * ease) * rf * 0.78;
        y = 0.12 + (0.9 + 2.4 * k) * hf;
        ang = a0 + k * (2.4 + sp * 2.2);
      } else {
        r = (0.55 + 2.6 * ease) * rf;
        y = 0.2 + (0.8 + 3.8 * k * (0.45 + 0.55 * hf)) * (0.35 + hf * 0.85);
        ang = a0 + k * (1.8 + sp * 2.5);
      }
      pPos[i * 3] = Math.cos(ang) * r;
      pPos[i * 3 + 1] = y;
      pPos[i * 3 + 2] = Math.sin(ang) * r;
    }
    posAttr.needsUpdate = true;
  };

  let chargeT = -1;
  let burstT = -1;
  let elapsed = 0;

  const charge = (x: number, z: number, y = 0): void => {
    chargeT = 0;
    burstT = -1;
    group.position.set(x, y + 0.04, z);
    group.visible = true;
    runeA.rotation.y = 0;
    runeB.rotation.y = Math.PI * 0.25;
    runeA.scale.setScalar(1.2);
    runeB.scale.setScalar(1.3);
    runeAMat.opacity = 0.28;
    runeBMat.opacity = 0.2;
    glowMat.opacity = 0.08;
    glow.scale.setScalar(0.85);
    pillar.scale.set(0.55, 0.2, 0.55);
    pillarMat.uniforms.uOpacity.value = 0.12;
    liftAMat.opacity = 0;
    liftBMat.opacity = 0;
    ring.scale.setScalar(3.2);
    ringMat.opacity = 0.22;
    ring2.scale.setScalar(2.4);
    ring2Mat.opacity = 0;
    pMat.opacity = 0.8;
    updateParticles('charge', 0);
  };

  const burst = (x: number, z: number, y = 0): void => {
    chargeT = -1;
    burstT = 0;
    group.position.set(x, y + 0.04, z);
    group.visible = true;
    runeA.rotation.y = 0;
    runeB.rotation.y = 0.45;
    runeA.scale.setScalar(0.88);
    runeB.scale.setScalar(0.85);
    runeAMat.opacity = 0.88;
    runeBMat.opacity = 0.82;
    glow.scale.setScalar(0.95);
    glowMat.opacity = 0.26;
    pillar.scale.set(1.0, 1.0, 1.0);
    pillarMat.uniforms.uOpacity.value = 0.36;
    liftA.position.y = 0.25;
    liftA.scale.setScalar(0.88);
    liftAMat.opacity = 0.78;
    liftB.position.y = 0.15;
    liftB.scale.setScalar(1.05);
    liftBMat.opacity = 0;
    ring.scale.setScalar(0.65);
    ringMat.opacity = 0.82;
    ring2.scale.setScalar(0.45);
    ring2Mat.opacity = 0;
    pMat.opacity = 0.92;
    updateParticles('burst', 0);
  };

  const cancel = (): void => {
    chargeT = -1;
    burstT = -1;
    group.visible = false;
  };

  const update = (dt: number): void => {
    elapsed += dt;
    pillarMat.uniforms.uTime.value = elapsed;
    if (chargeT >= 0) {
      chargeT = Math.min(TELEPORT_CHARGE_S, chargeT + dt);
      const k = chargeT / TELEPORT_CHARGE_S;
      runeA.rotation.y += dt * (1.8 + 4.0 * k);
      runeB.rotation.y -= dt * (1.4 + 3.0 * k);
      runeA.scale.setScalar(1.2 - 0.32 * k);
      runeB.scale.setScalar(1.3 - 0.42 * k);
      runeAMat.opacity = 0.28 + 0.62 * k;
      runeBMat.opacity = 0.2 + 0.62 * k;
      glowMat.opacity = 0.08 + 0.18 * k;
      glow.scale.setScalar(0.85 + 0.18 * k);
      const bs = 0.55 + 0.45 * k;
      pillar.scale.set(bs, 0.2 + 0.8 * k, bs);
      pillarMat.uniforms.uOpacity.value = 0.12 + 0.24 * k;
      ring.scale.setScalar(3.2 - 2.4 * k);
      ringMat.opacity = 0.22 + 0.5 * k;
      const k2 = Math.max(0, (k - 0.25) / 0.75);
      ring2.scale.setScalar(2.4 - 1.7 * k2);
      ring2Mat.opacity = 0.5 * k2;
      liftA.position.y = 0.2 + 2.1 * k;
      liftA.scale.setScalar(1.18 - 0.28 * k);
      liftAMat.opacity = 0.65 * Math.sin(k * Math.PI);
      updateParticles('charge', k);
    } else if (burstT >= 0) {
      burstT += dt;
      const k = Math.min(1, burstT / TELEPORT_BURST_S);
      const eo = 1 - Math.pow(1 - k, 3);
      runeA.rotation.y += dt * 4.2;
      runeB.rotation.y -= dt * 3.2;
      runeA.scale.setScalar(0.88 + 0.72 * eo);
      runeB.scale.setScalar(0.85 + 0.52 * eo);
      runeAMat.opacity = 0.88 * Math.pow(1 - k, 1.7);
      runeBMat.opacity = 0.82 * Math.pow(1 - k, 1.7);
      glow.scale.setScalar(0.95 + 0.85 * eo);
      glowMat.opacity = 0.26 * Math.pow(1 - k, 2.0);
      pillar.scale.set(1.0 + 0.35 * eo, 1.0 + 0.12 * eo, 1.0 + 0.35 * eo);
      pillarMat.uniforms.uOpacity.value = 0.36 * Math.pow(1 - k, 1.5);
      // Ascending volumetric rings wrap around the player cleanly
      liftA.position.y = 0.25 + 3.1 * eo;
      liftA.scale.setScalar(0.88 + 0.42 * eo);
      liftAMat.opacity = 0.78 * Math.pow(1 - k, 1.5);
      const kb = Math.max(0, Math.min(1, (burstT - 0.1) / (TELEPORT_BURST_S - 0.1)));
      const eob = 1 - Math.pow(1 - kb, 3);
      liftB.position.y = 0.18 + 2.8 * eob;
      liftB.scale.setScalar(1.05 + 0.35 * eob);
      liftBMat.opacity = kb > 0 ? 0.68 * Math.pow(1 - kb, 1.6) : 0;
      // Crisp expanding ground ripples
      ring.scale.setScalar(0.65 + 3.8 * eo);
      ringMat.opacity = 0.82 * Math.pow(1 - k, 1.9);
      const k2 = Math.max(0, Math.min(1, (burstT - 0.08) / (TELEPORT_BURST_S - 0.08)));
      ring2.scale.setScalar(0.45 + 3.0 * (1 - Math.pow(1 - k2, 3)));
      ring2Mat.opacity = k2 > 0 ? 0.64 * Math.pow(1 - k2, 2.0) : 0;
      updateParticles('burst', k);
      pMat.opacity = 0.92 * Math.pow(1 - k, 1.3);
      if (k >= 1) {
        burstT = -1;
        group.visible = false;
      }
    }
  };

  const fovKick = (): number => {
    if (chargeT >= 0) return -0.35 - 1.4 * (chargeT / TELEPORT_CHARGE_S);
    if (burstT >= 0) {
      const k = Math.min(1, burstT / TELEPORT_BURST_S);
      return 7.5 * Math.pow(1 - k, 2.3) * Math.min(1, 0.35 + burstT / 0.06);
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
