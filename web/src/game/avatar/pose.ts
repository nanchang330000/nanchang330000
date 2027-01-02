import type * as THREE from 'three';
import { SEATED_LEG_DROP_M, seatedLegAngles } from '../vrmAvatar';
import { HIP } from './constants';
import type { AvatarMount } from './types';

export interface ProceduralPoseTarget {
  group: THREE.Group;
  fallbackGroup: THREE.Group;
  upper: THREE.Group;
  head: THREE.Group;
  armL: { shoulder: THREE.Group; elbow: THREE.Group };
  armR: { shoulder: THREE.Group; elbow: THREE.Group };
  legL: { hip: THREE.Group; knee: THREE.Group };
  legR: { hip: THREE.Group; knee: THREE.Group };
  packGroup: THREE.Group | null;
  toteGroup: THREE.Group | null;
  skirtGroup: THREE.Group | null;
  charmPivot: THREE.Group | null;
  scarfTailPivot: THREE.Group | null;
  ponytailPivot: THREE.Group | null;
  ribbonPivot: THREE.Group | null;
  ahogePivot: THREE.Group | null;
  face: THREE.Mesh;
  faceOpenMat: THREE.MeshStandardMaterial;
  faceBlinkMat: THREE.MeshStandardMaterial;
  idlePose: string;
}

export function poseProceduralAvatar(
  target: ProceduralPoseTarget,
  time: number,
  anim: string,
  mount: AvatarMount,
  seatHeight?: number,
): void {
  const {
    group, fallbackGroup, upper, head, armL, armR, legL, legR,
    packGroup, toteGroup, skirtGroup, charmPivot, scarfTailPivot, ponytailPivot, ribbonPivot, ahogePivot,
    face, faceOpenMat, faceBlinkMat,
  } = target;
  const skirtBaseX = skirtGroup ? (skirtGroup.userData.baseScaleX as number) || 1 : 1;
  const resetSkirt = (): void => {
    if (!skirtGroup) return;
    skirtGroup.rotation.set(0, 0, 0);
    skirtGroup.scale.set(skirtBaseX, 1, 1);
  };
  const drapeSkirt = (hipXAngle: number, spread: number, dropScale: number): void => {
    if (!skirtGroup) return;
    skirtGroup.rotation.set(hipXAngle - 0.06, 0, 0);
    skirtGroup.scale.set(skirtBaseX * spread, dropScale, 1.22);
  };
  const restZ = 0.11;
    if (!fallbackGroup.visible) return;
    const bagHidden = mount === 'car' || mount === 'passenger_car' || mount === 'bench';
    if (packGroup) packGroup.visible = !bagHidden;
    if (toteGroup) toteGroup.visible = !bagHidden;
    resetSkirt();

    // Gentle natural blink every ~3.8s
    const blinkCycle = time % 3.8;
    const isBlinking = blinkCycle > 3.64 && blinkCycle < 3.77;
    const wantFaceMat = isBlinking ? faceBlinkMat : faceOpenMat;
    if (face.material !== wantFaceMat) face.material = wantFaceMat;

    // Secondary motion for hair, bun ribbons, scarf tail, tuft & backpack charm
    const moving = anim === 'walk' || anim === 'run' || anim === 'climb';
    const running = anim === 'run';
    const ridingTwo = mount === 'ebike' || mount === 'bike' || mount === 'passenger_two';
    const swaySpeed = running ? 11.8 : moving ? 8.6 : 1.9;
    const swayAmp = running ? 0.28 : moving ? 0.15 : 0.04;
    const windLift = ridingTwo ? (moving ? 0.56 : 0.18) : running ? 0.36 : anim === 'jump' ? 0.42 : moving ? 0.16 : 0.04;
    if (ponytailPivot) {
      ponytailPivot.rotation.x = windLift + Math.sin(time * swaySpeed - 0.6) * swayAmp;
      ponytailPivot.rotation.z = Math.sin(time * swaySpeed * 0.5) * swayAmp * 0.45;
    }
    if (ribbonPivot) {
      ribbonPivot.rotation.x = windLift * 0.8 + Math.sin(time * swaySpeed - 0.7) * swayAmp * 0.75;
      ribbonPivot.rotation.z = Math.cos(time * swaySpeed * 0.5) * swayAmp * 0.35;
    }
    if (scarfTailPivot) {
      scarfTailPivot.rotation.x = windLift * 0.9 + Math.sin(time * swaySpeed - 0.9) * swayAmp * 0.85;
      scarfTailPivot.rotation.z = Math.cos(time * swaySpeed * 0.5) * swayAmp * 0.35;
    }
    if (ahogePivot) {
      ahogePivot.rotation.x = -windLift * 0.30 + Math.sin(time * swaySpeed - 0.3) * swayAmp * 0.32;
      ahogePivot.rotation.z = Math.sin(time * 2.2) * (moving ? 0.08 : 0.03);
    }
    if (charmPivot) {
      charmPivot.rotation.z = Math.sin(time * swaySpeed * 0.8 + 0.4) * (moving ? 0.26 : 0.07);
      charmPivot.rotation.x = windLift * 0.42;
    }

    if (mount === 'car' || mount === 'passenger_car') {
      const isDriver = mount === 'car';
      group.position.y = 0;
      upper.position.y = HIP;
      upper.rotation.set(-0.06, 0, 0);
      head.rotation.set(0.05, Math.sin(time * 0.65) * 0.04, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        if (isDriver) {
          arm.shoulder.rotation.set(-0.92, 0, -side * 0.12);
          arm.elbow.rotation.set(-0.36, 0, 0);
        } else {
          arm.shoulder.rotation.set(-0.48, 0, -side * 0.16);
          arm.elbow.rotation.set(-0.82, 0, 0);
        }
      }
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-1.42, 0, side * 0.05);
        leg.knee.rotation.set(1.05, 0, 0);
      }
      drapeSkirt(-1.30, 1.10, 0.86);
      return;
    }

    if (mount === 'bench') {
      const breath = Math.sin(time * 1.6);
      group.position.y = 0.09 - HIP;
      upper.position.y = HIP;
      upper.rotation.set(-0.08 - breath * 0.012, 0, 0);
      head.rotation.set(0.04 + Math.sin(time * 0.7) * 0.015, Math.sin(time * 0.42) * 0.14, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(-0.22, 0, -side * 0.12);
        arm.elbow.rotation.set(-0.88, 0, 0);
      }
      const angs = seatedLegAngles(seatHeight ?? SEATED_LEG_DROP_M);
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-angs.upperLegX, 0, side * 0.06);
        leg.knee.rotation.set(-angs.lowerLegX, 0, 0);
      }
      drapeSkirt(-angs.upperLegX - 0.12, 1.08, 0.95);
      return;
    }

    if (mount === 'passenger_two') {
      const bob = moving ? Math.sin(time * 10.5) * 0.008 : 0;
      group.position.y = bob;
      upper.position.y = HIP;
      upper.rotation.set(-0.04, 0, 0);
      head.rotation.set(0.04, Math.sin(time * 0.7) * 0.06, 0);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(-0.34, 0, -side * 0.18);
        arm.elbow.rotation.set(-0.48, 0, 0);
      }
      for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
        leg.hip.rotation.set(-1.12, 0, side * 0.14);
        leg.knee.rotation.set(1.20, 0, 0);
      }
      drapeSkirt(-1.10, 1.14, 0.88);
      return;
    }

    if (mount === 'ebike' || mount === 'bike') {
      const isBike = mount === 'bike';
      const sway = moving ? Math.sin(time * 6.0) * (isBike ? 0.025 : 0.015) : Math.sin(time * 1.6) * 0.006;
      const bob = moving ? Math.sin(time * 12.0) * (isBike ? 0.01 : 0.005) : 0;
      const lean = isBike ? 0.54 : 0.46;
      group.position.y = bob;
      upper.position.y = HIP;
      upper.rotation.set(lean, 0, sway * 0.45);
      head.rotation.set(-lean * 0.85, Math.sin(time * 0.8) * 0.05, -sway * 0.7);
      for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
        arm.shoulder.rotation.set(isBike ? -0.92 : -0.84, 0, -side * 0.16);
        arm.elbow.rotation.set(isBike ? -0.26 : -0.32, 0, 0);
      }
      if (!moving) {
        legL.hip.rotation.set(-0.18, 0, -0.22);
        legL.knee.rotation.set(0.22, 0, 0);
        legR.hip.rotation.set(-1.14, 0, 0.08);
        legR.knee.rotation.set(1.24, 0, 0);
      } else if (isBike) {
        const pedal = Math.sin(time * 9.0) * 0.24;
        legL.hip.rotation.set(-1.02 + pedal, 0, -0.07);
        legL.knee.rotation.set(1.16 - pedal * 0.85, 0, 0);
        legR.hip.rotation.set(-1.02 - pedal, 0, 0.07);
        legR.knee.rotation.set(1.16 + pedal * 0.85, 0, 0);
      } else {
        for (const [leg, side] of [[legL, -1], [legR, 1]] as const) {
          leg.hip.rotation.set(-1.16, 0, side * 0.08);
          leg.knee.rotation.set(1.28, 0, 0);
        }
      }
      drapeSkirt(-1.08, 1.10, 0.86);
      return;
    }

    if (anim === 'jump') {
      group.position.y = 0;
      upper.position.y = HIP;
      upper.rotation.set(0.14, 0, 0);
      head.rotation.set(-0.08, 0, 0);
      legL.hip.rotation.set(-0.62, 0, -0.06);
      legL.knee.rotation.set(0.92, 0, 0);
      legR.hip.rotation.set(-0.42, 0, 0.06);
      legR.knee.rotation.set(0.76, 0, 0);
      armL.shoulder.rotation.set(-0.52, 0, -0.44);
      armR.shoulder.rotation.set(-0.34, 0, 0.44);
      armL.elbow.rotation.set(-0.68, 0, 0);
      armR.elbow.rotation.set(-0.62, 0, 0);
      return;
    }

    const climbing = anim === 'climb';
    if (!moving) {
      const breath = Math.sin(time * 1.8);
      const sway = Math.sin(time * 1.4) * 0.028;
      group.position.y = 0;
      upper.position.y = HIP + breath * 0.005;
      if (target.idlePose === 'cheerful') {
        const b = Math.sin(time * 2.6);
        upper.position.y = HIP + Math.abs(b) * 0.012;
        upper.rotation.set(0.02, Math.sin(time * 0.8) * 0.03, -0.03);
        head.rotation.set(-0.05 + b * 0.02, 0.06, -0.075);
        armL.shoulder.rotation.set(-0.26, 0, -0.40 + b * 0.06);
        armR.shoulder.rotation.set(-0.24, 0, 0.38 + b * 0.06);
        armL.elbow.rotation.set(-1.10, 0, 0.10);
        armR.elbow.rotation.set(-1.06, 0, -0.10);
        legL.hip.rotation.set(0, -0.06, -0.03);
        legL.knee.rotation.set(0.04, 0, 0);
        legR.hip.rotation.set(0, 0.06, 0.03);
        legR.knee.rotation.set(0.04, 0, 0);
      } else if (target.idlePose === 'wave') {
        const w = Math.sin(time * 5.4);
        upper.rotation.set(0, -0.05 + Math.sin(time * 0.7) * 0.02, -0.025);
        head.rotation.set(-0.03, -0.08, -0.06);
        armL.shoulder.rotation.set(sway, 0, -restZ - 0.01);
        armL.elbow.rotation.set(-0.20, 0, 0);
        armR.shoulder.rotation.set(-0.12, 0, 2.22 + Math.sin(time * 2.6) * 0.04);
        armR.elbow.rotation.set(0, 0, 0.34 + w * 0.28);
        legL.hip.rotation.set(0, -0.06, -0.02);
        legL.knee.rotation.set(0, 0, 0);
        legR.hip.rotation.set(0, 0.05, 0.018);
        legR.knee.rotation.set(0, 0, 0);
      } else if (target.idlePose === 'cool') {
        upper.position.y = HIP - 0.004;
        upper.rotation.set(0.02, -0.10 + Math.sin(time * 0.6) * 0.02, -0.045);
        head.rotation.set(-0.05, -0.14 + Math.sin(time * 0.55) * 0.04, 0.045);
        armL.shoulder.rotation.set(-0.06, 0, -0.15);
        armL.elbow.rotation.set(-0.46, 0, 0);
        armR.shoulder.rotation.set(0.06, 0, 0.19);
        armR.elbow.rotation.set(-0.78, 0, 0.24);
        legL.hip.rotation.set(-0.03, -0.09, -0.04);
        legL.knee.rotation.set(0.06, 0, 0);
        legR.hip.rotation.set(0.02, 0.04, 0.02);
        legR.knee.rotation.set(0, 0, 0);
      } else {
        upper.rotation.set(0, -0.04 + Math.sin(time * 0.7) * 0.022, 0.018);
        head.rotation.set(-0.02, Math.sin(time * 0.55) * 0.06 + 0.03, 0.032 + Math.sin(time * 0.9) * 0.012);
        armL.shoulder.rotation.set(sway - 0.03, 0, -restZ - 0.015);
        armR.shoulder.rotation.set(-sway - 0.02, 0, restZ - 0.005);
        armL.elbow.rotation.set(-0.22, 0, 0);
        armR.elbow.rotation.set(-0.16, 0, 0);
        legL.hip.rotation.set(0, -0.06, -0.02);
        legL.knee.rotation.set(0, 0, 0);
        legR.hip.rotation.set(0, 0.06, 0.014);
        legR.knee.rotation.set(0, 0, 0);
      }
      if (skirtGroup) {
        skirtGroup.rotation.z = Math.sin(time * 1.2) * 0.012;
      }
      return;
    }
    if (climbing) {
      const p = time * 7.4;
      const s = Math.sin(p);
      const c = Math.cos(p);
      group.position.y = 0.02 * Math.abs(s);
      upper.position.y = HIP;
      upper.rotation.set(0.15, s * 0.05, 0);
      head.rotation.set(-0.05, -s * 0.04, 0);
      legL.hip.rotation.set(-s * 0.5, 0, 0);
      legR.hip.rotation.set(s * 0.5, 0, 0);
      legL.knee.rotation.set(Math.max(0, c) * 1.0 + 0.18, 0, 0);
      legR.knee.rotation.set(Math.max(0, -c) * 1.0 + 0.18, 0, 0);
      armL.shoulder.rotation.set(s * 0.34, 0, -restZ);
      armR.shoulder.rotation.set(-s * 0.34, 0, restZ);
      armL.elbow.rotation.set(-0.62, 0, 0);
      armR.elbow.rotation.set(-0.62, 0, 0);
      return;
    }
    const p = time * (running ? 11.8 : 8.6);
    const s = Math.sin(p);
    const c = Math.cos(p);
    const amp = running ? 0.72 : 0.48;
    const kneeAmp = running ? 1.02 : 0.62;
    const kneeBase = running ? 0.16 : 0.06;
    const bob = (running ? 0.042 : 0.024) * Math.abs(s);
    group.position.y = bob;
    upper.position.y = HIP;
    upper.rotation.set(running ? 0.14 : 0.04, s * (running ? 0.1 : 0.06), 0);
    head.rotation.set(running ? -0.09 : -0.02, -s * 0.05, 0);
    legL.hip.rotation.set(-s * amp, 0, 0);
    legR.hip.rotation.set(s * amp, 0, 0);
    legL.knee.rotation.set(Math.max(0, c) * kneeAmp + Math.max(0, s) * kneeBase, 0, 0);
    legR.knee.rotation.set(Math.max(0, -c) * kneeAmp + Math.max(0, -s) * kneeBase, 0, 0);
    const armAmp = running ? 0.68 : 0.42;
    armL.shoulder.rotation.set(s * armAmp, 0, -restZ + (running ? 0.04 : 0));
    armR.shoulder.rotation.set(-s * armAmp, 0, restZ - (running ? 0.04 : 0));
    const elbowBase = running ? 0.98 : 0.36;
    const elbowExtra = running ? 0.24 : 0.1;
    armL.elbow.rotation.set(-elbowBase - Math.max(0, -s) * elbowExtra, 0, 0);
    armR.elbow.rotation.set(-elbowBase - Math.max(0, s) * elbowExtra, 0, 0);
}
