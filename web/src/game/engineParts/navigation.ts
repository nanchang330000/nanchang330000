import type { Engine } from '../engine';
import * as THREE from 'three';
import { buildNavGraph, computeNavRoute, evaluateNavGuidance, type NavPoint } from '../navigation';
import { dist } from '../worldMath';
import { MAX_NAV_CHEVRONS } from './types';

export function ensureNavRibbon(eng: Engine): THREE.Mesh {
    if (!eng.navRibbon) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uTotalDist: { value: 120 },
          uBaseColor: { value: new THREE.Color('#0b946e') },
          uCoreColor: { value: new THREE.Color('#7cf7cf') },
        },
        vertexShader: `
          varying vec2 vUv;
          varying float vDist;
          void main() {
            vUv = uv;
            vDist = uv.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uTotalDist;
          uniform vec3 uBaseColor;
          uniform vec3 uCoreColor;
          varying vec2 vUv;
          varying float vDist;
          void main() {
            float across = abs(vUv.x - 0.5) * 2.0;
            float outer = pow(max(0.0, 1.0 - across), 1.45);
            float core = exp(-across * across * 16.0);
            float flow = 0.74 + 0.26 * sin(vDist * 0.68 - uTime * 4.0);
            float fadeStart = smoothstep(2.0, 5.2, vDist);
            float fadeEnd = (1.0 - smoothstep(130.0, 200.0, vDist)) * smoothstep(0.0, 2.2, uTotalDist - vDist);
            float alpha = (outer * 0.50 + core * 0.42) * flow * fadeStart * fadeEnd;
            if (alpha < 0.01) discard;
            vec3 col = mix(uBaseColor, uCoreColor, clamp(core * 0.72, 0.0, 1.0));
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      mesh.visible = false;
      eng.navRibbonMat = mat;
      eng.navRibbon = mesh;
      eng.scene.add(mesh);
    }
    return eng.navRibbon;
  }


export function ensureNavChevrons(eng: Engine): THREE.InstancedMesh {
    if (!eng.navChevrons) {
      // Swept aerodynamic V-wing chevron lying flat on XZ, tip pointing +Z.
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.44);
      shape.lineTo(0.64, -0.30);
      shape.lineTo(0.42, -0.38);
      shape.lineTo(0, 0.11);
      shape.lineTo(-0.42, -0.38);
      shape.lineTo(-0.64, -0.30);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.055, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0.0275, 0);

      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, MAX_NAV_CHEVRONS);
      mesh.count = 0;
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      mesh.visible = false;
      eng.navChevrons = mesh;
      eng.scene.add(mesh);
    }
    return eng.navChevrons;
  }


export function animateNavGuide(eng: Engine): void {
    if (eng.navRibbon?.visible && eng.navRibbonMat) {
      eng.navRibbonMat.uniforms.uTime.value = eng.elapsed;
    }
    if (eng.navChevrons?.visible && eng.navChevronItems.length > 0) {
      const dummy = eng.navDummy;
      const col = eng.navColTmp;
      const base = eng.navBaseCol;
      const glow = eng.navGlowCol;
      const t = eng.elapsed;
      for (let i = 0; i < eng.navChevronItems.length; i++) {
        const it = eng.navChevronItems[i];
        const wave = Math.pow(Math.max(0, Math.sin(it.s * 0.24 - t * 4.2)), 3.0);
        const s = it.scale * (1 + 0.14 * wave);
        dummy.position.set(it.x, it.y + wave * 0.055, it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        eng.navChevrons.setMatrixAt(i, dummy.matrix);
        col.copy(base).lerp(glow, wave * 0.88);
        eng.navChevrons.setColorAt(i, col);
      }
      eng.navChevrons.instanceMatrix.needsUpdate = true;
      if (eng.navChevrons.instanceColor) eng.navChevrons.instanceColor.needsUpdate = true;
    }
  }


export function updateNavRibbonGeometry(eng: Engine, ahead: NavPoint[]): void {
    const mesh = eng.ensureNavRibbon();
    const chevrons = eng.ensureNavChevrons();
    if (ahead.length < 2) {
      mesh.visible = false;
      chevrons.visible = false;
      eng.navChevronItems.length = 0;
      return;
    }
    const key = ahead.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join('|');
    if (key === eng.navRibbonKey && mesh.visible) return;
    eng.navRibbonKey = key;

    // Build cumulative arc length along aheadPoints.
    const cum = new Array<number>(ahead.length);
    cum[0] = 0;
    for (let i = 1; i < ahead.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(ahead[i].x - ahead[i - 1].x, ahead[i].z - ahead[i - 1].z);
    }
    const totalLen = cum[cum.length - 1];
    if (totalLen < 2.6) {
      mesh.visible = false;
      chevrons.visible = false;
      eng.navChevronItems.length = 0;
      return;
    }

    // Trim the first 2.0 m so the guide starts smoothly ahead of the player, never under their shoes.
    const startOffset = 2.0;
    const trimmed: { x: number; z: number; s: number }[] = [];
    for (let i = 1; i < ahead.length; i++) {
      const a = ahead[i - 1];
      const b = ahead[i];
      const sa = cum[i - 1];
      const sb = cum[i];
      if (sb <= startOffset) continue;
      if (trimmed.length === 0) {
        const t = sb > sa ? (startOffset - sa) / (sb - sa) : 0;
        trimmed.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: startOffset });
      }
      trimmed.push({ x: b.x, z: b.z, s: sb });
    }

    if (trimmed.length >= 2) {
      const hwBase = 0.78;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < trimmed.length; i++) {
        const p = trimmed[i];
        const prev = trimmed[Math.max(0, i - 1)];
        const next = trimmed[Math.min(trimmed.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dz = next.z - prev.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        // Subtle width taper right as the trail emerges ahead of the player.
        const emerge = Math.min(1, Math.max(0.25, (p.s - startOffset) / 2.8));
        const hw = hwBase * emerge;
        const y = Math.max(0.22, eng.elevationAt(p.x, p.z).y + 0.16);
        positions.push(p.x - nx * hw, y, p.z - nz * hw);
        positions.push(p.x + nx * hw, y, p.z + nz * hw);
        uvs.push(0, p.s, 1, p.s);
        if (i > 0) {
          const b = (i - 1) * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      mesh.geometry.dispose();
      mesh.geometry = geo;
      if (eng.navRibbonMat) {
        eng.navRibbonMat.uniforms.uTotalDist.value = totalLen;
      }
      mesh.visible = true;
    } else {
      mesh.visible = false;
    }

    // Place evenly spaced sculpted 3D floating chevrons starting 3.0 m ahead of the player.
    eng.navChevronItems.length = 0;
    const step = 3.8;
    const maxS = Math.min(totalLen - 1.2, 160);
    let targetS = 3.0;
    let segIdx = 1;
    while (targetS <= maxS && eng.navChevronItems.length < MAX_NAV_CHEVRONS) {
      while (segIdx < ahead.length - 1 && cum[segIdx] < targetS) segIdx++;
      const a = ahead[segIdx - 1];
      const b = ahead[segIdx];
      const segLen = cum[segIdx] - cum[segIdx - 1];
      const t = segLen > 1e-4 ? Math.max(0, Math.min(1, (targetS - cum[segIdx - 1]) / segLen)) : 0;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const y = Math.max(0.36, eng.elevationAt(x, z).y + 0.30);
      const nearScale = Math.min(1, 0.80 + ((targetS - 3.0) / 4.2) * 0.20);
      const farScale = targetS > 95 ? Math.max(0.45, 1 - ((targetS - 95) / 70) * 0.55) : 1;
      eng.navChevronItems.push({ x, y, z, yaw, s: targetS, scale: nearScale * farScale });
      targetS += step;
    }
    chevrons.count = eng.navChevronItems.length;
    chevrons.visible = eng.navChevronItems.length > 0;
    eng.animateNavGuide();
  }


export function getNavRoute(eng: Engine): readonly NavPoint[] | null {
    return eng.navRoute?.points ?? null;
  }


export function setWaypoint(eng: Engine, x: number, z: number, label: string): void {
    eng.waypoint = { x, z, label };
    if (eng.beacon) {
      eng.beacon.position.set(x, 0, z);
      eng.beacon.visible = true;
    }
    if (!eng.navGraph && eng.manifest) {
      eng.navGraph = buildNavGraph(eng.manifest);
    }
    eng.navRoute = eng.navGraph
      ? computeNavRoute(eng.navGraph, { x: eng.pos.x, z: eng.pos.z }, { x, z })
      : null;
    eng.navOffRouteSince = 0;
    eng.navLastRerouteAt = performance.now();
    eng.navRibbonKey = '';
    if (eng.navRoute) {
      const guide = evaluateNavGuidance(eng.navRoute, eng.pos, eng.camYaw, eng.riding ? 12 : 4.5);
      eng.updateNavRibbonGeometry(guide.aheadPoints);
      eng.cb.onMinimap({
        x: eng.pos.x,
        z: eng.pos.z,
        yaw: eng.camYaw,
        route: eng.navRoute.points,
        nav: {
          dist: guide.remainingDist,
          angle: guide.arrowAngle,
          maneuver: guide.nextStep.maneuver,
          headline: guide.headline,
          subline: guide.subline,
          distToNext: guide.distToNext,
          etaSec: guide.etaSec,
          crossings: guide.route.crossings,
          routed: guide.route.routed,
          offRoute: guide.offRoute,
        },
      });
    }
  }


export function clearWaypoint(eng: Engine): void {
    eng.waypoint = null;
    eng.navRoute = null;
    eng.navRibbonKey = '';
    eng.navOffRouteSince = 0;
    if (eng.beacon) eng.beacon.visible = false;
    if (eng.navRibbon) eng.navRibbon.visible = false;
    if (eng.navChevrons) {
      eng.navChevrons.visible = false;
      eng.navChevrons.count = 0;
    }
    eng.navChevronItems.length = 0;
  }

