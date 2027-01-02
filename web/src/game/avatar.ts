import * as THREE from 'three';
import {
  genderBuild, hairColor as hairColorOf, heightScale, normalizeAppearance,
  pantsColor as pantsColorOf, skinColor as skinColorOf, type AvatarAppearance,
} from './appearance';
import { buildVrmRig, variantForAppearance, type VrmRigHandle } from './vrmAvatar';
import type { TimeOfDay } from './timeOfDay';
import { HIP } from './avatar/constants';
import { richHairHex } from './avatar/geometry';
import { buildTorso } from './avatar/torso';
import { buildArms, buildLegs } from './avatar/limbs';
import { buildHead } from './avatar/head';
import { poseProceduralAvatar } from './avatar/pose';
import type { AvatarBuildContext } from './avatar/context';
import type { Avatar, AvatarMount } from './avatar/types';

export type { Avatar, AvatarMount } from './avatar/types';

export const DEFAULT_PRIMARY = '#0f7a6a';
export const DEFAULT_ACCENT = '#f2c14e';
const DEFAULT_PATTERN = 'band';

export const AVATAR_ACCESSORIES = [
  'hat', 'beret', 'hairclip', 'glasses', 'roundGlasses', 'pack', 'tote', 'mask', 'headphones', 'scarf',
] as const;
export type AvatarAccessory = (typeof AVATAR_ACCESSORIES)[number];

/** Default outfit accessories when an older save has no accessories field. */
export function accessorySet(list: readonly string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const id of list ?? ['pack']) {
    if ((AVATAR_ACCESSORIES as readonly string[]).includes(id)) out.add(id);
  }
  return out;
}

export const CAR_SEAT_LATERAL = 0.30;

/** Forward vehicle offset so the saddle/seat lands under the rider's hips. */
export function seatOffsetForVehicle(kind: string): number {
  return kind === 'car' ? 0.22 : 0.24;
}

/** Avatar root Y offset for each vehicle mount so hips rest on the seat and feet stay clear of the floor. */
export function rideHeightForVehicle(kind: string, hs = 1): number {
  if (kind === 'car' || kind === 'passenger_car') return Math.max(0.24, 1.02 - 0.685 * hs);
  if (kind === 'passenger_two') return Math.max(0.2, 0.96 - 0.685 * hs);
  if (kind === 'bike') return Math.max(0.22, 1.04 - 0.685 * hs);
  return Math.max(0.2, 1.00 - 0.685 * hs);
}

export function createAvatar(
  primary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
  accent: THREE.ColorRepresentation = DEFAULT_ACCENT,
  pattern: string = DEFAULT_PATTERN,
  options: {
    accessories?: readonly string[];
    appearance?: AvatarAppearance;
    useVrm?: boolean;
    onStatus?: (status: 'loading' | 'ready' | 'error') => void;
  } = {},
): Avatar {
  const acc = accessorySet(options.accessories);
  const look = normalizeAppearance(options.appearance);
  const useVrm = options.useVrm !== false;
  const hasHat = acc.has('hat');
  const hasBeret = acc.has('beret');
  const hasHairclip = acc.has('hairclip');
  const hasGlasses = acc.has('glasses');
  const hasRoundGlasses = acc.has('roundGlasses');
  const hasPack = acc.has('pack');
  const hasTote = acc.has('tote');
  const hasMask = acc.has('mask');
  const hasHeadphones = acc.has('headphones');
  const hasScarf = acc.has('scarf');
  const skinColor = skinColorOf(look.skin);
  const skinShade = new THREE.Color(skinColor).multiplyScalar(0.95);
  const hairHex = richHairHex(hairColorOf(look.hairColor));
  const pantsHex = pantsColorOf(look.pants);

  // Remap genderBuild proportionally from appearance.ts to the slim ~5.1-head frame.
  const rawBuild = genderBuild(look.gender);
  const build = {
    shoulderX: 0.205 * (rawBuild.shoulderX / 0.362),
    hipX: 0.094 * (rawBuild.hipX / 0.158),
    torsoScaleX: rawBuild.torsoScaleX,
  };

  const group = new THREE.Group();
  // Keep procedural fallback inside its own scaled sub-group so VRM height scaling is not doubled.
  const fallbackGroup = new THREE.Group();
  fallbackGroup.scale.setScalar(heightScale(look.height));
  // Procedural body stays hidden and unbuilt until VRM is disabled or fails to load.
  group.add(fallbackGroup);
  const owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  const primaryHex = '#' + new THREE.Color(primary).getHexString();
  const accentHex = '#' + new THREE.Color(accent).getHexString();
  const primaryShade = new THREE.Color(primary).multiplyScalar(0.84);
  const accentShade = new THREE.Color(accent).multiplyScalar(0.76);

  const upper = new THREE.Group();
  upper.position.y = HIP;
  fallbackGroup.add(upper);
  const U = (y: number): number => y - HIP;

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    parent.add(mesh);
    return mesh;
  };

  type ProceduralTarget = Parameters<typeof poseProceduralAvatar>[0];
  let poseTarget: ProceduralTarget | null = null;

  // The procedural body is only built when VRM is disabled or fails to load; building it eagerly
  // wasted ~134k vertices and ~50ms per avatar (including every multiplayer peer) behind a hidden group.
  const buildProcedural = (): ProceduralTarget => {
    if (poseTarget) return poseTarget;
    fallbackGroup.visible = true;
    const ctx: AvatarBuildContext = {
      fallbackGroup, upper, owned, addMesh, U,
      look, wearsSkirt: look.gender !== 'boy',
      primary, accent, pattern, primaryHex, accentHex, primaryShade, accentShade,
      skinColor, skinShade, hairHex, pantsHex, build,
      hasHat, hasBeret, hasHairclip, hasGlasses, hasRoundGlasses, hasPack, hasTote, hasMask, hasHeadphones, hasScarf,
    };
    const { packGroup, toteGroup, skirtGroup, charmPivot, scarfTailPivot } = buildTorso(ctx);
    const { armL, armR } = buildArms(ctx);
    const { legL, legR } = buildLegs(ctx);
    const { head, ponytailPivot, ribbonPivot, ahogePivot, face, faceOpenMat, faceBlinkMat } = buildHead(ctx, look);
    poseTarget = {
      group, fallbackGroup, upper, head, armL, armR, legL, legR,
      packGroup, toteGroup, skirtGroup, charmPivot, scarfTailPivot, ponytailPivot, ribbonPivot, ahogePivot,
      face, faceOpenMat, faceBlinkMat,
      idlePose: look.idlePose,
    };
    return poseTarget;
  };

  let disposed = false;
  let vrmRig: VrmRigHandle | null = null;
  let lastPoseTime = 0;
  let lastPoseAnim = 'idle';
  let lastPoseMount: AvatarMount = 'none';
  let lastSeatHeight: number | undefined;
  let lastTod: TimeOfDay = 'day';

  const pose = (
    time: number,
    anim: string,
    seatedOrMount: boolean | AvatarMount,
    skipPhysics = false,
    seatHeight?: number,
  ): void => {
    const mount: AvatarMount = typeof seatedOrMount === 'boolean'
      ? (seatedOrMount ? 'ebike' : 'none')
      : seatedOrMount;
    lastPoseTime = time;
    lastPoseAnim = anim;
    lastPoseMount = mount;
    lastSeatHeight = seatHeight;
    if (vrmRig) {
      group.position.y = 0;
      vrmRig.pose(time, anim, mount, skipPhysics, seatHeight);
      return;
    }
    if (!poseTarget) return;
    poseProceduralAvatar(poseTarget, time, anim, mount, seatHeight);
  };

  const dispose = (): void => {
    disposed = true;
    if (vrmRig) {
      group.remove(vrmRig.root);
      vrmRig.dispose();
      vrmRig = null;
    }
    for (const item of owned) item.dispose();
    owned.length = 0;
  };

  if (useVrm) {
    fallbackGroup.visible = false;
    options.onStatus?.('loading');
    void buildVrmRig(primaryHex, accentHex, look, acc)
      .then((rig) => {
        if (!rig || disposed) {
          rig?.dispose();
          if (!disposed) {
            buildProcedural();
            pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
            options.onStatus?.('error');
          }
          return;
        }
        vrmRig = rig;
        fallbackGroup.visible = false;
        group.add(rig.root);
        rig.setTimeOfDay(lastTod);
        rig.pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
        options.onStatus?.('ready');
      })
      .catch((err) => {
        console.warn('[avatar] VRM fallback to procedural:', err);
        if (!disposed) {
          buildProcedural();
          pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
          options.onStatus?.('error');
        }
      });
  } else {
    buildProcedural();
    pose(0, 'idle', false);
    options.onStatus?.('ready');
  }
  const updateLook = (
    newPrimary: THREE.ColorRepresentation = DEFAULT_PRIMARY,
    newAccent: THREE.ColorRepresentation = DEFAULT_ACCENT,
    opts: { accessories?: readonly string[]; appearance?: AvatarAppearance } = {},
  ): boolean => {
    if (!useVrm || !vrmRig) return false;
    const nextLook = normalizeAppearance(opts.appearance);
    if (variantForAppearance(nextLook) !== vrmRig.variant) return false;
    const nextAcc = accessorySet(opts.accessories);
    const pHex = '#' + new THREE.Color(newPrimary).getHexString();
    const aHex = '#' + new THREE.Color(newAccent).getHexString();
    vrmRig.updateLook(pHex, aHex, nextLook, nextAcc);
    vrmRig.pose(lastPoseTime, lastPoseAnim, lastPoseMount, false, lastSeatHeight);
    return true;
  };

  const setTimeOfDay = (tod: TimeOfDay): void => {
    lastTod = tod;
    vrmRig?.setTimeOfDay(tod);
  };

  return { group, pose, updateLook, setTimeOfDay, dispose };
}

let blobShadowTex: THREE.CanvasTexture | null = null;
export function createBlobShadow(): THREE.Mesh {
  if (!blobShadowTex) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    // Soft broad ambient grounding halo
    const halo = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    halo.addColorStop(0, 'rgba(18,16,14,0.34)');
    halo.addColorStop(0.55, 'rgba(18,16,14,0.14)');
    halo.addColorStop(1, 'rgba(18,16,14,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 128, 128);
    // Crisp tight dual-foot contact ellipses so soles never look disconnected
    for (const fx of [48, 80]) {
      ctx.save();
      ctx.translate(fx, 64);
      ctx.scale(1.0, 1.55);
      const footGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, 14);
      footGrad.addColorStop(0, 'rgba(12,10,10,0.68)');
      footGrad.addColorStop(0.65, 'rgba(12,10,10,0.28)');
      footGrad.addColorStop(1, 'rgba(12,10,10,0)');
      ctx.fillStyle = footGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    blobShadowTex = new THREE.CanvasTexture(canvas);
    blobShadowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mat = new THREE.MeshBasicMaterial({ map: blobShadowTex, transparent: true, opacity: 0.42, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.46, 28), mat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
