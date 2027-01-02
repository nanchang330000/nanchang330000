import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  MToonMaterial,
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';
import {
  accessoryColor as accessoryColorOf,
  blushColor as blushColorOf,
  browColor as browColorOf,
  eyeColor as eyeColorOf,
  eyeColorR as eyeColorROf,
  hairColor as hairColorOf,
  hairHighlightColor as hairHighlightColorOf,
  headScale,
  heightScale,
  lipColor as lipColorOf,
  normalizeAppearance,
  packColor as packColorOf,
  pantsColor as pantsColorOf,
  shirtColor as shirtColorOf,
  shoeColor as shoeColorOf,
  sockColor as sockColorOf,
  tieColor as tieColorOf,
  vestColor as vestColorOf,
  type AvatarAppearance,
} from './appearance';
import type { AvatarMount } from './avatar';
import type { TimeOfDay } from './timeOfDay';
import {
  buildBodyWithSocksTexture,
  buildBottomsTexture,
  buildFaceMakeupTexture,
  buildIrisTexture,
  buildShoesTexture,
  buildTieTexture,
  buildUniformTopTexture,
} from './vrmTextures';
import { mountVrmAccessories } from './vrmAccessories';

export type VrmVariant = 'boy' | 'girl' | 'neutral';

const TARGET_HEIGHT_M = 1.78;
const VRM_FILES: Record<VrmVariant, string> = {
  boy: 'models/avatars/boy.vrm',
  girl: 'models/avatars/girl.vrm',
  neutral: 'models/avatars/neutral.vrm',
};

function vrmVersion(file: string): string {
  const hash = typeof __MODEL_HASHES__ !== 'undefined' ? __MODEL_HASHES__?.[file] : undefined;
  return hash || '2';
}

const bufferCache = new Map<VrmVariant, ArrayBuffer>();
const inflightCache = new Map<VrmVariant, Promise<ArrayBuffer | null>>();

function assetUrl(relPath: string): string {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  return `${cleanBase}${relPath.replace(/^\/+/, '')}`;
}

export function variantForAppearance(look: Required<AvatarAppearance>): VrmVariant {
  if (look.gender === 'boy') return 'boy';
  if (look.gender === 'girl') return 'girl';
  return 'neutral';
}

/** Sole drop under the baseline seated pose (upperLeg 1.50, lowerLeg -1.46, foot 0), measured in browser. */
export const SEATED_LEG_DROP_M = 0.556;

/**
 * Seated leg angles so the shoe sole rests on the ground `seatHeight` metres below the seat top.
 * Measured calibration: extending lowerLeg by `a` drops the sole ~0.37 * a m; bending it by `b`
 * with a levelled foot raises the sole ~0.22 * b^2 m.
 */
export function seatedLegAngles(
  seatHeight = SEATED_LEG_DROP_M,
): { upperLegX: number; lowerLegX: number; footX: number } {
  const h = Math.max(0.28, Math.min(0.86, seatHeight));
  if (h >= SEATED_LEG_DROP_M) {
    const a = Math.min(0.75, (h - SEATED_LEG_DROP_M) / 0.37);
    return { upperLegX: 1.50 - a, lowerLegX: -1.46 + a, footX: 0 };
  }
  const b = Math.min(1.15, Math.sqrt((SEATED_LEG_DROP_M - h) / 0.22));
  return { upperLegX: 1.50, lowerLegX: -1.46 - b, footX: b };
}

export function loadVrmBuffer(variant: VrmVariant): Promise<ArrayBuffer | null> {
  const hit = bufferCache.get(variant);
  if (hit) return Promise.resolve(hit);
  const pending = inflightCache.get(variant);
  if (pending) return pending;
  const file = VRM_FILES[variant];
  const url = assetUrl(`${file}?v=${encodeURIComponent(vrmVersion(file))}`);
  const task = fetch(url)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
      const buf = await res.arrayBuffer();
      bufferCache.set(variant, buf);
      return buf;
    })
    .catch((err) => {
      console.warn('[vrmAvatar] failed to load', url, err);
      inflightCache.delete(variant);
      return null;
    });
  inflightCache.set(variant, task);
  return task;
}

export function preloadAllVrmAvatars(): Promise<(ArrayBuffer | null)[]> {
  return Promise.all([
    loadVrmBuffer('neutral'),
    loadVrmBuffer('boy'),
    loadVrmBuffer('girl'),
  ]);
}

function makeLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  return loader;
}

function tintColorPreservingShade(base: THREE.Color, targetHex: string, mix: number, lift = 1.0): THREE.Color {
  const t = new THREE.Color(targetHex).multiplyScalar(lift);
  return base.clone().lerp(t, mix);
}

function skinMultiplyHex(skin: string): string | null {
  if (skin === 'ivory') return '#fff4ee';
  if (skin === 'peach') return '#ffe3d6';
  if (skin === 'warm') return '#f2d8bf';
  if (skin === 'wheat') return '#e3bf9e';
  if (skin === 'bronze') return '#c59270';
  return null;
}

let hairMatcapTex: THREE.CanvasTexture | null = null;

/** Soft cel-style hair highlight matcap: top sheen band + gentle edge rim, black elsewhere (additive). */
function getHairMatcapTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (hairMatcapTex) return hairMatcapTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  // Main curved highlight band across the upper crown (matcap uv.y ~ 0.28 -> canvas y ~ 0.72 with flipY).
  const drawBand = (cx: number, cy: number, rx: number, ry: number, rot: number, alpha: number): void => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(255,250,240,${alpha})`);
    g.addColorStop(0.42, `rgba(255,246,232,${alpha * 0.46})`);
    g.addColorStop(0.78, `rgba(255,244,228,${alpha * 0.12})`);
    g.addColorStop(1, 'rgba(255,244,228,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawBand(size * 0.48, size * 0.72, size * 0.40, size * 0.11, -0.10, 0.92);
  drawBand(size * 0.66, size * 0.62, size * 0.16, size * 0.06, 0.35, 0.55);
  drawBand(size * 0.30, size * 0.60, size * 0.10, size * 0.045, -0.35, 0.42);

  // Thin grazing rim glow around the silhouette.
  const rimG = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.36, size * 0.5, size * 0.5, size * 0.50);
  rimG.addColorStop(0, 'rgba(0,0,0,0)');
  rimG.addColorStop(0.70, 'rgba(255,244,230,0.08)');
  rimG.addColorStop(1, 'rgba(255,244,230,0.62)');
  ctx.fillStyle = rimG;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  hairMatcapTex = tex;
  return tex;
}

function resolveSheen(sheen: string): { mix: number; rimColor: [number, number, number]; power: number; matcapScale: number } {
  if (sheen === 'matte') return { mix: 1.0, rimColor: [0.025, 0.026, 0.03], power: 4.5, matcapScale: 0.0 };
  if (sheen === 'glossy') return { mix: 1.0, rimColor: [0.09, 0.09, 0.10], power: 3.6, matcapScale: 0.90 };
  return { mix: 1.0, rimColor: [0.055, 0.055, 0.065], power: 4.4, matcapScale: 0.54 };
}

function applyTex(mat: MToonMaterial, tex: THREE.CanvasTexture | null, shadeHex = '#bfc2cd'): void {
  if (!tex) return;
  mat.map = tex;
  mat.shadeMultiplyTexture = tex;
  mat.color.set(0xffffff);
  if (mat.shadeColorFactor) mat.shadeColorFactor.set(shadeHex);
}

function tuneMToonMaterial(
  mat: MToonMaterial,
  name: string,
  primaryHex: string,
  accentHex: string,
  look: Required<AvatarAppearance>,
  variant: VrmVariant,
): void {
  const low = name.toLowerCase();

  // Keep rim subtle; hair gets its own sheen matcap below.
  mat.rimLightingMixFactor = 1.0;
  mat.parametricRimColorFactor.set(0, 0, 0);
  mat.parametricRimFresnelPowerFactor = 6.0;
  mat.parametricRimLiftFactor = 0.0;
  if ('matcapTexture' in mat) mat.matcapTexture = null;
  if ('matcapFactor' in mat && mat.matcapFactor) mat.matcapFactor.set(0, 0, 0);
  // Zero VRoid's baked cloth/skin emissive streaks; hair keeps no baked blue-white sparkle either.
  if (low.includes('hair') || low.includes('skin') || low.includes('cloth')) {
    if ('emissive' in mat && mat.emissive) mat.emissive.set(0, 0, 0);
    if ('emissiveIntensity' in mat) mat.emissiveIntensity = 0;
  }
  const toony = low.includes('hair') ? 0.76 : low.includes('skin') ? 0.70 : 0.66;
  mat.shadingToonyFactor = Math.min(mat.shadingToonyFactor ?? 0.9, toony);
  if ('shadingShiftFactor' in mat) mat.shadingShiftFactor = low.includes('skin') ? -0.04 : -0.08;

  // Eliminate alpha-discard stippling & ghostly BLEND fringes on hair, skin, and clothing.
  // Verified across boy/girl/neutral VRMs: Tops, Shoes, Hair_01, Hair_02 have 0.0% transparent pixels.
  if (low.includes('tops_01_cloth') || low.includes('shoes_01_cloth') || low.includes('hair_00_hair_01') || low.includes('hair_00_hair_02')) {
    mat.transparent = false;
    mat.alphaTest = 0;
    mat.depthWrite = true;
    mat.alphaToCoverage = false;
  } else if (low.includes('hairback')) {
    // 51-52% cutout with <0.7% semi-transparent pixels: switch from BLEND to A2C MASK to kill sorting halos.
    mat.transparent = false;
    mat.depthWrite = true;
    mat.alphaTest = 0.42;
    mat.alphaToCoverage = true;
  } else if (low.includes('body_00_skin') || low.includes('bottoms_01_cloth') || low.includes('accessoryneck')) {
    mat.transparent = false;
    mat.depthWrite = true;
    mat.alphaTest = Math.max(0.45, mat.alphaTest || 0.5);
    mat.alphaToCoverage = true;
  }

  if (low.includes('tops_01_cloth')) {
    const vestHex = vestColorOf(look.vestColor) || primaryHex;
    const tieHex = tieColorOf(look.tieColor) || accentHex;
    const accent = accentHex;
    const shirtHex = shirtColorOf(look.shirtColor);
    const customTex = buildUniformTopTexture(mat.map, vestHex, accent, shirtHex, tieHex, variant);
    if (customTex) {
      applyTex(mat, customTex, '#bfc2cd');
    } else {
      mat.color.set(vestHex).lerp(new THREE.Color(0xffffff), 0.10);
      if (mat.shadeColorFactor) mat.shadeColorFactor.copy(mat.color).multiplyScalar(0.66);
    }
  } else if (low.includes('accessoryneck')) {
    const tieHex = tieColorOf(look.tieColor) || accentHex;
    const tieTex = buildTieTexture(mat.map, tieHex, variant);
    if (tieTex) applyTex(mat, tieTex, '#a89484');
    else {
      mat.color.set(tieHex);
      if (mat.shadeColorFactor) mat.shadeColorFactor.copy(mat.color).multiplyScalar(0.62);
    }
  } else if (low.includes('bottoms_01_cloth')) {
    const botTex = buildBottomsTexture(mat.map, pantsColorOf(look.pants), variant);
    if (botTex) applyTex(mat, botTex, '#b0aebf');
  } else if (low.includes('shoes_01_cloth')) {
    const shHex = shoeColorOf(look.shoeColor);
    if (shHex) {
      const shTex = buildShoesTexture(mat.map, shHex, variant);
      if (shTex) applyTex(mat, shTex, '#b8aea8');
    }
  } else if (low.includes('hair')) {
    const hiHex = hairHighlightColorOf(look.hairHighlight);
    const isSecondary = low.includes('hair_00_hair_02');
    const isBack = low.includes('hairback');
    const isHighlightLayer = hiHex && isSecondary;
    const baseHex = look.hairColor === 'ink' ? '#25222a' : hairColorOf(look.hairColor);
    const useHex = isHighlightLayer ? hiHex : baseHex;
    if (useHex) {
      mat.color.copy(tintColorPreservingShade(new THREE.Color(0xffffff), useHex, 0.90, 1.04));
      if (mat.shadeColorFactor) {
        mat.shadeColorFactor.copy(new THREE.Color(useHex)).multiplyScalar(isBack ? 0.50 : 0.56);
      }
    }
    if (isBack && !isHighlightLayer) {
      // Slightly lighter outer back hair so silhouette separates from inner layers.
      mat.color.multiplyScalar(1.06);
    }
    const sheen = resolveSheen(look.hairSheen);
    mat.rimLightingMixFactor = sheen.mix;
    mat.parametricRimColorFactor.set(sheen.rimColor[0], sheen.rimColor[1], sheen.rimColor[2]);
    mat.parametricRimFresnelPowerFactor = sheen.power;
    mat.parametricRimLiftFactor = 0.0;
    const matcap = sheen.matcapScale > 0 ? getHairMatcapTexture() : null;
    if ('matcapTexture' in mat && matcap) {
      mat.matcapTexture = matcap;
      const tint = new THREE.Color(useHex).lerp(new THREE.Color(0xffffff), 0.42);
      mat.matcapFactor.set(tint.r * sheen.matcapScale, tint.g * sheen.matcapScale, tint.b * sheen.matcapScale);
    }
  } else if (low.includes('facebrow')) {
    const bHex = browColorOf(look.browColor) || (look.hairColor !== 'ink' ? hairColorOf(look.hairColor) : '');
    if (bHex) {
      mat.color.set(bHex);
      if (mat.shadeColorFactor) mat.shadeColorFactor.copy(mat.color).multiplyScalar(0.68);
    }
  } else if (low.includes('eyeiris')) {
    const leftHex = eyeColorOf(look.eyeColor);
    const rightHex = eyeColorROf(look.eyeColorR) || leftHex;
    if (leftHex || rightHex) {
      const irisTex = buildIrisTexture(mat.map, leftHex, rightHex, variant);
      if (irisTex) applyTex(mat, irisTex, '#d8d4de');
    }
    mat.rimLightingMixFactor = 1.0;
    mat.parametricRimColorFactor.set(0, 0, 0);
    mat.parametricRimLiftFactor = 0.0;
  } else if (low.includes('eye')) {
    mat.rimLightingMixFactor = 1.0;
    mat.parametricRimColorFactor.set(0, 0, 0);
    mat.parametricRimLiftFactor = 0.0;
  } else if (low.includes('face_00_skin')) {
    const makeupTex = buildFaceMakeupTexture(mat.map, blushColorOf(look.blush), look.blush, lipColorOf(look.lip), look.faceMark, variant);
    if (makeupTex) applyTex(mat, makeupTex, '#cfa9ad');
    else if (mat.shadeColorFactor) mat.shadeColorFactor.set('#cfa9ad');
    const mul = skinMultiplyHex(look.skin);
    if (mul) mat.color.multiply(new THREE.Color(mul));
    // Slight warm attenuation keeps skin from chalking white under direct midday sunlight.
    mat.color.multiplyScalar(0.96);
    mat.rimLightingMixFactor = 1.0;
    mat.parametricRimLiftFactor = 0.0;
    mat.parametricRimColorFactor.set(0, 0, 0);
  } else if (low.includes('body_00_skin')) {
    const skTex = buildBodyWithSocksTexture(mat.map, sockColorOf(look.sockColor), variant);
    if (skTex) applyTex(mat, skTex, '#cba6ab');
    else if (mat.shadeColorFactor) mat.shadeColorFactor.set('#cba6ab');
    const mul = skinMultiplyHex(look.skin);
    if (mul) mat.color.multiply(new THREE.Color(mul));
    mat.color.multiplyScalar(0.96);
    mat.rimLightingMixFactor = 1.0;
    mat.parametricRimLiftFactor = 0.0;
    mat.parametricRimColorFactor.set(0, 0, 0);
  } else if (low.includes('skin')) {
    const mul = skinMultiplyHex(look.skin);
    if (mul) mat.color.multiply(new THREE.Color(mul));
    mat.color.multiplyScalar(0.96);
    if (mat.shadeColorFactor) mat.shadeColorFactor.set('#d8b0b0');
    mat.rimLightingMixFactor = 1.0;
    mat.parametricRimLiftFactor = 0.0;
    mat.parametricRimColorFactor.set(0, 0, 0);
  }
  mat.needsUpdate = true;
}

function tuneStandardMaterial(
  mat: THREE.MeshStandardMaterial,
  name: string,
  primaryHex: string,
  accentHex: string,
  look: Required<AvatarAppearance>,
  variant: VrmVariant,
): void {
  const low = name.toLowerCase();
  if (low.includes('tops_01_cloth')) {
    mat.color.set(vestColorOf(look.vestColor) || primaryHex).lerp(new THREE.Color(0xffffff), 0.16);
  } else if (low.includes('accessoryneck')) {
    mat.color.set(tieColorOf(look.tieColor) || accentHex);
  } else if (low.includes('bottoms_01_cloth') && look.pants !== 'navy') {
    mat.color.lerp(new THREE.Color(pantsColorOf(look.pants)), 0.62);
  } else if (low.includes('hair')) {
    if (look.hairColor === 'ink' && variant === 'boy') mat.color.set('#362c2b');
    else if (look.hairColor !== 'ink') mat.color.set(hairColorOf(look.hairColor));
  } else if (low.includes('skin')) {
    const mul = skinMultiplyHex(look.skin);
    if (mul) mat.color.multiply(new THREE.Color(mul));
  }
  mat.needsUpdate = true;
}

/**
 * Collapse the VRoid exporter's per-primitive SkinnedMeshes (46+ hair strands, 4 body-skin slices)
 * into one mesh per material slot. Cuts draw calls by ~3x while keeping skinning, outlines and
 * blendshape meshes untouched.
 */
function mergeStaticSkinnedMeshes(root: THREE.Object3D): void {
  interface Bucket {
    parent: THREE.Object3D;
    skeleton: THREE.Skeleton;
    bindMatrix: THREE.Matrix4;
    bindMatrixInverse: THREE.Matrix4;
    materials: THREE.Material[];
    meshes: THREE.SkinnedMesh[];
  }
  const buckets = new Map<string, Bucket>();
  const visit = (obj: THREE.Object3D): void => {
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      const mesh = skinned;
      const parent = mesh.parent;
      const morphKeys = mesh.geometry.morphAttributes ? Object.keys(mesh.geometry.morphAttributes) : [];
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const hasGroups = !!(mesh.geometry.groups && mesh.geometry.groups.length > 0);
      if (parent && mesh.geometry.index && mesh.skeleton && !morphKeys.length && (hasGroups || mats.length === 1)) {
        const key = `${parent.uuid}|${mesh.skeleton.uuid}|${mats.map((m) => m.uuid).join('|')}|${hasGroups ? 'g' : 's'}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            parent,
            skeleton: mesh.skeleton,
            bindMatrix: mesh.bindMatrix.clone(),
            bindMatrixInverse: mesh.bindMatrixInverse.clone(),
            materials: mats,
            meshes: [],
          };
          buckets.set(key, b);
        }
        b.meshes.push(mesh);
      }
      return;
    }
    for (const child of obj.children) visit(child);
  };
  visit(root);

  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const geos = b.meshes.map((m) => m.geometry);
    const attrKeys = Object.keys(geos[0].attributes).sort().join(',');
    if (!geos.every((g) => Object.keys(g.attributes).sort().join(',') === attrKeys)) continue;
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const first = b.meshes[0];
    const slots = b.materials.length;
    for (let i = 0; i < slots; i++) {
      const mergedMesh = new THREE.SkinnedMesh(merged, b.materials[i]);
      mergedMesh.name = slots > 1 ? `${first.name}_m${i}` : `${first.name}_merged`;
      mergedMesh.position.copy(first.position);
      mergedMesh.quaternion.copy(first.quaternion);
      mergedMesh.scale.copy(first.scale);
      mergedMesh.bind(b.skeleton, b.bindMatrix);
      mergedMesh.bindMatrixInverse.copy(b.bindMatrixInverse);
      mergedMesh.frustumCulled = false;
      mergedMesh.castShadow = first.castShadow;
      mergedMesh.receiveShadow = first.receiveShadow;
      b.parent.add(mergedMesh);
    }
    for (const m of b.meshes) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
  }
}

export interface VrmRigHandle {
  vrm: VRM;
  root: THREE.Group;
  variant: VrmVariant;
  pack: THREE.Group | null;
  pose(time: number, anim: string, mount: AvatarMount, skipPhysics?: boolean, seatHeight?: number): void;
  updateLook(
    primaryHex: string,
    accentHex: string,
    look: Required<AvatarAppearance>,
    accessories: ReadonlySet<string>,
  ): void;
  setTimeOfDay(tod: TimeOfDay): void;
  dispose(): void;
}

export async function buildVrmRig(
  primaryHex: string,
  accentHex: string,
  look: Required<AvatarAppearance>,
  accessories: ReadonlySet<string>,
): Promise<VrmRigHandle | null> {
  const variant = variantForAppearance(look);
  const buf = await loadVrmBuffer(variant);
  if (!buf) return null;

  const loader = makeLoader();
  const gltf = await new Promise<Awaited<ReturnType<GLTFLoader['parseAsync']>>>((resolve, reject) => {
    loader.parse(buf.slice(0), assetUrl('models/avatars/'), resolve, reject);
  });
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) return null;

  // VRM 0.x faces -Z by spec; rotate 180° around Y so it matches the game's +Z forward.
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  mergeStaticSkinnedMeshes(vrm.scene);

  interface MatSnapshot {
    mat: MToonMaterial;
    name: string;
    map: THREE.Texture | null;
    shadeMap: THREE.Texture | null;
    color: THREE.Color;
    shadeColor: THREE.Color | null;
    tunedColor: THREE.Color;
    tunedShade: THREE.Color | null;
    tunedRimMix: number;
    tunedRimLift: number;
  }
  const mtoonSnapshots: MatSnapshot[] = [];
  let currentTod: TimeOfDay = 'day';
  const applyTodToSnapshot = (snap: MatSnapshot, tod: TimeOfDay): void => {
    const isEye = snap.name.toLowerCase().includes('eye');
    if (tod === 'night') {
      const mul = isEye ? 0.86 : 0.72;
      snap.mat.color.copy(snap.tunedColor).multiplyScalar(mul);
      if (snap.mat.shadeColorFactor && snap.tunedShade) {
        snap.mat.shadeColorFactor.copy(snap.tunedShade).multiplyScalar(0.68);
      }
      snap.mat.rimLightingMixFactor = snap.tunedRimMix * 0.25;
      snap.mat.parametricRimLiftFactor = 0;
    } else if (tod === 'dusk') {
      const warmTint = new THREE.Color(isEye ? 0xf8f2ee : 0xf4dfd0);
      snap.mat.color.copy(snap.tunedColor).multiply(warmTint).multiplyScalar(0.92);
      if (snap.mat.shadeColorFactor && snap.tunedShade) {
        snap.mat.shadeColorFactor.copy(snap.tunedShade).multiplyScalar(0.88);
      }
      snap.mat.rimLightingMixFactor = snap.tunedRimMix * 0.65;
      snap.mat.parametricRimLiftFactor = Math.min(snap.tunedRimLift, 0.005);
    } else {
      snap.mat.color.copy(snap.tunedColor);
      if (snap.mat.shadeColorFactor && snap.tunedShade) {
        snap.mat.shadeColorFactor.copy(snap.tunedShade);
      }
      snap.mat.rimLightingMixFactor = snap.tunedRimMix;
      snap.mat.parametricRimLiftFactor = snap.tunedRimLift;
    }
  };
  const generatedTex: THREE.Texture[] = [];
  const owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  const cloneCache = new Map<THREE.Material, THREE.Material>();
  vrm.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const lowMesh = mesh.name.toLowerCase();
    const isLash = lowMesh.includes('face') || lowMesh.includes('eye');
    const isHair = lowMesh.includes('hair');
    mesh.castShadow = !isLash;
    // Skip self-shadow reception on hair and face meshes to prevent blocky diagonal shadow acne.
    mesh.receiveShadow = !isLash && !isHair;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const cloned = mats.map((m) => {
      const cached = cloneCache.get(m);
      if (cached) return cached;
      const c = m.clone();
      cloneCache.set(m, c);
      owned.push(c);
      if (c instanceof MToonMaterial) {
        for (const t of [c.map, c.normalMap, c.shadeMultiplyTexture]) {
          if (t) {
            t.anisotropy = 8;
            t.needsUpdate = true;
          }
        }
        const snap: MatSnapshot = {
          mat: c,
          name: c.name || mesh.name,
          map: c.map,
          shadeMap: c.shadeMultiplyTexture ?? null,
          color: c.color.clone(),
          shadeColor: c.shadeColorFactor ? c.shadeColorFactor.clone() : null,
          tunedColor: c.color.clone(),
          tunedShade: c.shadeColorFactor ? c.shadeColorFactor.clone() : null,
          tunedRimMix: 0,
          tunedRimLift: 0,
        };
        tuneMToonMaterial(c, c.name || mesh.name, primaryHex, accentHex, look, variant);
        snap.tunedColor.copy(c.color);
        snap.tunedShade = c.shadeColorFactor ? c.shadeColorFactor.clone() : null;
        snap.tunedRimMix = c.rimLightingMixFactor;
        snap.tunedRimLift = c.parametricRimLiftFactor;
        mtoonSnapshots.push(snap);
        if (c.map && c.map !== snap.map) {
          generatedTex.push(c.map);
        }
      } else if (c instanceof THREE.MeshStandardMaterial) {
        tuneStandardMaterial(c, c.name || mesh.name, primaryHex, accentHex, look, variant);
      }
      return c;
    });
    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
  });

  const root = new THREE.Group();
  root.add(vrm.scene);

  // Measure actual standing height and ground soles flush at y = 0.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(vrm.scene);
  const rawH = Math.max(0.5, box.max.y - box.min.y);
  const baseMinY = box.min.y;
  let currentLook = look;
  let currentPrimary = primaryHex;
  let normScale = (TARGET_HEIGHT_M / rawH) * heightScale(look.height);
  vrm.scene.scale.setScalar(normScale);
  vrm.scene.position.y = -baseMinY * normScale;

  // Run SpringBone physics in character-local space (vrm.scene) so walking/running/riding
  // velocity never blasts hair horizontally backward like a stiff board.
  const hairJoints: Array<typeof vrm.springBoneManager extends null | undefined ? never : NonNullable<typeof vrm.springBoneManager>['joints'] extends Set<infer J> ? J : never> = [];
  if (vrm.springBoneManager) {
    for (const joint of vrm.springBoneManager.joints) {
      joint.center = vrm.scene;
      const bname = joint.bone.name.toLowerCase();
      if (bname.includes('skirt')) {
        joint.settings.stiffness = 1.75;
        joint.settings.dragForce = 0.78;
        joint.settings.gravityPower = 0.65;
        joint.settings.gravityDir.set(0, -1, 0);
      } else if (bname.includes('bust')) {
        joint.settings.stiffness = 1.65;
        joint.settings.dragForce = 0.65;
      } else if (bname.includes('hair')) {
        joint.settings.stiffness = 0.42;
        joint.settings.dragForce = 0.74;
        joint.settings.gravityPower = 0.72;
        joint.settings.gravityDir.set(0, -1, 0);
        hairJoints.push(joint);
      }
    }
    vrm.springBoneManager.setInitState();
  }

  const bone = (name: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(name);
  const hips = bone(VRMHumanBoneName.Hips);
  const spine = bone(VRMHumanBoneName.Spine);
  const chest = bone(VRMHumanBoneName.Chest);
  const upperChest = bone(VRMHumanBoneName.UpperChest) ?? chest ?? spine;
  const neck = bone(VRMHumanBoneName.Neck);
  const head = bone(VRMHumanBoneName.Head);
  const lShoulder = bone(VRMHumanBoneName.LeftShoulder);
  const rShoulder = bone(VRMHumanBoneName.RightShoulder);
  const lUpperArm = bone(VRMHumanBoneName.LeftUpperArm);
  const rUpperArm = bone(VRMHumanBoneName.RightUpperArm);
  const lLowerArm = bone(VRMHumanBoneName.LeftLowerArm);
  const rLowerArm = bone(VRMHumanBoneName.RightLowerArm);
  const lUpperLeg = bone(VRMHumanBoneName.LeftUpperLeg);
  const rUpperLeg = bone(VRMHumanBoneName.RightUpperLeg);
  const lLowerLeg = bone(VRMHumanBoneName.LeftLowerLeg);
  const rLowerLeg = bone(VRMHumanBoneName.RightLowerLeg);
  const lFoot = bone(VRMHumanBoneName.LeftFoot);
  const rFoot = bone(VRMHumanBoneName.RightFoot);

  // Relax all 30 finger bones with a gentle inward curl (no rigid T-pose paddle hands).
  const relaxFingers = (): void => {
    const leftFingers: Array<[VRMHumanBoneName, number]> = [
      [VRMHumanBoneName.LeftIndexProximal, 0.28], [VRMHumanBoneName.LeftIndexIntermediate, 0.34], [VRMHumanBoneName.LeftIndexDistal, 0.20],
      [VRMHumanBoneName.LeftMiddleProximal, 0.32], [VRMHumanBoneName.LeftMiddleIntermediate, 0.38], [VRMHumanBoneName.LeftMiddleDistal, 0.22],
      [VRMHumanBoneName.LeftRingProximal, 0.36], [VRMHumanBoneName.LeftRingIntermediate, 0.42], [VRMHumanBoneName.LeftRingDistal, 0.24],
      [VRMHumanBoneName.LeftLittleProximal, 0.40], [VRMHumanBoneName.LeftLittleIntermediate, 0.46], [VRMHumanBoneName.LeftLittleDistal, 0.26],
    ];
    const rightFingers: Array<[VRMHumanBoneName, number]> = [
      [VRMHumanBoneName.RightIndexProximal, -0.28], [VRMHumanBoneName.RightIndexIntermediate, -0.34], [VRMHumanBoneName.RightIndexDistal, -0.20],
      [VRMHumanBoneName.RightMiddleProximal, -0.32], [VRMHumanBoneName.RightMiddleIntermediate, -0.38], [VRMHumanBoneName.RightMiddleDistal, -0.22],
      [VRMHumanBoneName.RightRingProximal, -0.36], [VRMHumanBoneName.RightRingIntermediate, -0.42], [VRMHumanBoneName.RightRingDistal, -0.24],
      [VRMHumanBoneName.RightLittleProximal, -0.40], [VRMHumanBoneName.RightLittleIntermediate, -0.46], [VRMHumanBoneName.RightLittleDistal, -0.26],
    ];
    for (const [bn, z] of leftFingers) bone(bn)?.rotation.set(0, 0, z);
    for (const [bn, z] of rightFingers) bone(bn)?.rotation.set(0, 0, z);
    bone(VRMHumanBoneName.LeftThumbProximal)?.rotation.set(0, 0.24, 0.14);
    bone(VRMHumanBoneName.LeftThumbDistal)?.rotation.set(0, 0.16, 0.12);
    bone(VRMHumanBoneName.RightThumbProximal)?.rotation.set(0, -0.24, -0.14);
    bone(VRMHumanBoneName.RightThumbDistal)?.rotation.set(0, -0.16, -0.12);
  };
  relaxFingers();

  // Apply head shape proportion scaling to raw head bone so rendered mesh visibly updates.
  const [hx, hy, hz] = headScale(look.headShape);
  const rawHead = vrm.humanoid.getRawBoneNode(VRMHumanBoneName.Head);
  if (rawHead) rawHead.scale.set(hx, hy, hz);

  // Mount all 10 supported accessories cleanly onto normalized bones.
  let accDisposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  let accMounted: THREE.Object3D[] = [];
  let pack: THREE.Group | null = null;
  let tote: THREE.Group | null = null;

  const rebuildAccessories = (pHex: string, aHex: string, lk: Required<AvatarAppearance>, accSet: ReadonlySet<string>) => {
    for (const obj of accMounted) obj.parent?.remove(obj);
    for (const d of accDisposables) d.dispose();
    accMounted = [];
    accDisposables = [];

    const effPrimary = vestColorOf(lk.vestColor) || pHex;
    const effAccent = tieColorOf(lk.tieColor) || aHex;
    const m = mountVrmAccessories({
      head,
      chest: upperChest,
      hips,
      normScale,
      variant,
      accessories: accSet,
      primaryHex: effPrimary,
      accentHex: effAccent,
      packHex: packColorOf(lk.packColor),
      colors: {
        hat: accessoryColorOf(lk.hatColor),
        beret: accessoryColorOf(lk.beretColor),
        glasses: accessoryColorOf(lk.glassesColor),
        headphones: accessoryColorOf(lk.headphonesColor),
        scarf: accessoryColorOf(lk.scarfColor),
        tote: accessoryColorOf(lk.toteColor),
        hairclip: accessoryColorOf(lk.hairclipColor),
        mask: accessoryColorOf(lk.maskColor),
      },
    });
    accMounted = m.mounted;
    accDisposables = m.disposables;
    pack = m.pack;
    tote = m.tote;
  };
  rebuildAccessories(primaryHex, accentHex, look, accessories);

  const _backDir = new THREE.Vector3();

  const restHipsY = hips?.position.y ?? 0.9;
  const blinkPhase = (primaryHex.charCodeAt(1) + variant.charCodeAt(0)) * 0.23;
  let lastTime = 0;

  // Apply chosen resting expression preset (real VRM blendshape weights)
  const applyExpression = (blinkVal: number): void => {
    const em = vrm.expressionManager;
    if (!em) return;
    const expr = currentLook.expression;
    em.setValue('relaxed', expr === 'relaxed' ? 0.24 : expr === 'cool' ? 0.14 : 0);
    em.setValue('happy', expr === 'happy' ? 0.58 : expr === 'wink' ? 0.34 : 0);
    em.setValue('angry', expr === 'angry' ? 0.38 : expr === 'cool' ? 0.14 : 0);
    em.setValue('sad', expr === 'sorrow' ? 0.34 : 0);
    em.setValue('surprised', expr === 'surprised' ? 0.62 : 0);
    if (expr === 'wink') {
      em.setValue('blink', 0);
      em.setValue('blinkLeft', 0.95);
      em.setValue('blinkRight', 0);
    } else if (expr === 'cool') {
      em.setValue('blinkLeft', 0);
      em.setValue('blinkRight', 0);
      em.setValue('blink', Math.max(0.16, Math.min(1, blinkVal)));
    } else {
      em.setValue('blinkLeft', 0);
      em.setValue('blinkRight', 0);
      em.setValue('blink', Math.max(0, Math.min(1, blinkVal)));
    }
  };
  applyExpression(0);

  const resetPose = () => {
    for (const b of [spine, chest, neck, head, lShoulder, rShoulder, lUpperArm, rUpperArm, lLowerArm, rLowerArm, lUpperLeg, rUpperLeg, lLowerLeg, rLowerLeg, lFoot, rFoot]) {
      b?.rotation.set(0, 0, 0);
    }
    if (hips) {
      hips.position.y = restHipsY;
      hips.rotation.set(0, 0, 0);
    }
  };

  const pose = (time: number, anim: string, mount: AvatarMount, skipPhysics = false, seatHeight?: number): void => {
    const dt = lastTime > 0 ? Math.min(0.05, Math.max(0.001, time - lastTime)) : 0.016;
    lastTime = time;
    if (pack) pack.visible = mount !== 'car' && mount !== 'passenger_car' && mount !== 'bench';
    if (tote) tote.visible = mount !== 'car' && mount !== 'passenger_car' && mount !== 'bench';

    // Automatic soft blinking every ~3.9s
    const bc = (time + blinkPhase) % 3.9;
    const blinkVal = bc > 3.74 ? Math.sin(((bc - 3.74) / 0.16) * Math.PI) : 0;
    applyExpression(blinkVal);

    resetPose();

    // VRM 0.x normalized bone local space: -Z = forward, +Z = back, -X = left, +X = right, +Y = up.
    if (mount === 'bench') {
      const breath = Math.sin(time * 1.6);
      // Place thigh underside flush at player local y = 0 (seat top) for all VRMs and height presets.
      if (hips) {
        hips.position.y = baseMinY + 0.095 / normScale;
        hips.rotation.set(0, 0, 0);
      }
      if (spine) spine.rotation.set(0.08 + breath * 0.012, 0, 0);
      if (chest) chest.rotation.x = 0.03 + breath * 0.008;
      if (head) head.rotation.set(-0.04 + Math.sin(time * 0.7) * 0.015, Math.sin(time * 0.42) * 0.14, 0);
      if (lShoulder) lShoulder.rotation.z = 0.04;
      if (rShoulder) rShoulder.rotation.z = -0.04;
      if (lUpperArm) lUpperArm.rotation.set(0.20, 0, 1.28);
      if (rUpperArm) rUpperArm.rotation.set(0.20, 0, -1.28);
      if (lLowerArm) lLowerArm.rotation.set(-0.08, -0.72, 0.14);
      if (rLowerArm) rLowerArm.rotation.set(-0.08, 0.72, -0.14);
      const legs = seatedLegAngles(seatHeight);
      if (lUpperLeg) lUpperLeg.rotation.set(legs.upperLegX, 0, 0.06);
      if (rUpperLeg) rUpperLeg.rotation.set(legs.upperLegX, 0, -0.06);
      if (lLowerLeg) lLowerLeg.rotation.x = legs.lowerLegX;
      if (rLowerLeg) rLowerLeg.rotation.x = legs.lowerLegX;
      if (lFoot) lFoot.rotation.x = legs.footX;
      if (rFoot) rFoot.rotation.x = legs.footX;
    } else if (mount === 'car' || mount === 'passenger_car') {
      const driver = mount === 'car';
      // Anchor hips relative to baseMinY & normScale so boy/girl/neutral sit uniformly inside the cabin.
      if (hips) hips.position.y = baseMinY + 0.85 / normScale;
      if (spine) spine.rotation.x = 0.06;
      if (head) head.rotation.set(-0.04, Math.sin(time * 0.6) * 0.05, 0);
      if (lUpperArm) lUpperArm.rotation.set(driver ? 0.92 : 0.45, 0, 1.24);
      if (rUpperArm) rUpperArm.rotation.set(driver ? 0.92 : 0.45, 0, -1.24);
      if (lLowerArm) lLowerArm.rotation.set(0, driver ? -0.38 : -0.72, 0);
      if (rLowerArm) rLowerArm.rotation.set(0, driver ? 0.38 : 0.72, 0);
      if (lUpperLeg) lUpperLeg.rotation.set(1.42, 0, 0.05);
      if (rUpperLeg) rUpperLeg.rotation.set(1.42, 0, -0.05);
      if (lLowerLeg) lLowerLeg.rotation.x = -1.05;
      if (rLowerLeg) rLowerLeg.rotation.x = -1.05;
    } else if (mount === 'passenger_two') {
      const moving = anim === 'run' || anim === 'walk';
      if (hips) hips.position.y = baseMinY + 0.85 / normScale + (moving ? Math.sin(time * 10) * 0.008 : 0);
      if (head) head.rotation.set(-0.03, Math.sin(time * 0.7) * 0.06, 0);
      if (lUpperArm) lUpperArm.rotation.set(0.32, 0, 1.22);
      if (rUpperArm) rUpperArm.rotation.set(0.32, 0, -1.22);
      if (lLowerArm) lLowerArm.rotation.y = -0.45;
      if (rLowerArm) rLowerArm.rotation.y = 0.45;
      if (lUpperLeg) lUpperLeg.rotation.set(1.24, 0, 0.14);
      if (rUpperLeg) rUpperLeg.rotation.set(1.24, 0, -0.14);
      if (lLowerLeg) lLowerLeg.rotation.x = -1.28;
      if (rLowerLeg) rLowerLeg.rotation.x = -1.28;
    } else if (mount === 'ebike' || mount === 'bike') {
      const isBike = mount === 'bike';
      const riding = anim === 'run' || anim === 'walk';
      const lean = isBike ? 0.38 : 0.30;
      const sway = riding ? Math.sin(time * 6.0) * (isBike ? 0.022 : 0.012) : Math.sin(time * 1.5) * 0.005;
      // Anchor hips relative to baseMinY & normScale so boy/girl/neutral all sit flush on the saddle (y = 1.09 / 1.06).
      if (hips) hips.position.y = baseMinY + (isBike ? 0.80 : 0.85) / normScale;
      if (spine) spine.rotation.set(-lean * 0.65, 0, sway);
      if (chest) chest.rotation.x = -lean * 0.35;
      if (head) head.rotation.set(lean * 0.78, Math.sin(time * 0.8) * 0.05, -sway);
      if (lUpperArm) lUpperArm.rotation.set(isBike ? 0.82 : 0.72, 0, isBike ? 1.18 : 1.16);
      if (rUpperArm) rUpperArm.rotation.set(isBike ? 0.82 : 0.72, 0, isBike ? -1.18 : -1.16);
      if (lLowerArm) lLowerArm.rotation.y = isBike ? -0.22 : -0.24;
      if (rLowerArm) rLowerArm.rotation.y = isBike ? 0.22 : 0.24;
      if (isBike && riding) {
        const pedal = Math.sin(time * 9.0) * 0.24;
        if (lUpperLeg) lUpperLeg.rotation.set(1.06 - pedal, 0, 0.08);
        if (lLowerLeg) lLowerLeg.rotation.x = -1.16 + pedal * 0.8;
        if (rUpperLeg) rUpperLeg.rotation.set(1.06 + pedal, 0, -0.08);
        if (rLowerLeg) rLowerLeg.rotation.x = -1.16 - pedal * 0.8;
      } else {
        // Knees spread slightly wider around the front shield so longer thighs (boy.vrm) clear the apron cleanly.
        if (lUpperLeg) lUpperLeg.rotation.set(1.26, 0, 0.14);
        if (rUpperLeg) rUpperLeg.rotation.set(1.26, 0, -0.14);
        if (lLowerLeg) lLowerLeg.rotation.x = -1.32;
        if (rLowerLeg) rLowerLeg.rotation.x = -1.32;
      }
    } else if (anim === 'jump') {
      if (spine) spine.rotation.x = -0.14;
      if (head) head.rotation.x = 0.08;
      if (lUpperArm) lUpperArm.rotation.set(0.45, 0, 0.94);
      if (rUpperArm) rUpperArm.rotation.set(0.35, 0, -0.94);
      if (lLowerArm) lLowerArm.rotation.y = -0.55;
      if (rLowerArm) rLowerArm.rotation.y = 0.55;
      if (lUpperLeg) lUpperLeg.rotation.set(0.62, 0, 0.05);
      if (lLowerLeg) lLowerLeg.rotation.x = -0.86;
      if (rUpperLeg) rUpperLeg.rotation.set(0.38, 0, -0.05);
      if (rLowerLeg) rLowerLeg.rotation.x = -0.72;
    } else if (anim === 'climb') {
      const p = time * 7.2;
      const s = Math.sin(p);
      const c = Math.cos(p);
      if (hips) hips.position.y = restHipsY + 0.02 * Math.abs(s);
      if (spine) spine.rotation.set(-0.14, s * 0.05, 0);
      if (head) head.rotation.set(0.05, -s * 0.04, 0);
      if (lUpperLeg) lUpperLeg.rotation.x = s * 0.48;
      if (rUpperLeg) rUpperLeg.rotation.x = -s * 0.48;
      if (lLowerLeg) lLowerLeg.rotation.x = -(Math.max(0, c) * 0.92 + 0.14);
      if (rLowerLeg) rLowerLeg.rotation.x = -(Math.max(0, -c) * 0.92 + 0.14);
      if (lUpperArm) lUpperArm.rotation.set(-s * 0.34, 0, 1.30);
      if (rUpperArm) rUpperArm.rotation.set(s * 0.34, 0, -1.30);
      if (lLowerArm) lLowerArm.rotation.y = -0.45;
      if (rLowerArm) rLowerArm.rotation.y = 0.45;
    } else if (anim === 'walk' || anim === 'run') {
      const running = anim === 'run';
      const p = time * (running ? 11.2 : 8.0);
      const s = Math.sin(p);
      const c = Math.cos(p);
      const amp = running ? 0.62 : 0.38;
      const kneeAmp = running ? 0.92 : 0.52;
      const armAmp = running ? 0.62 : 0.34;
      if (hips) {
        hips.position.y = restHipsY + (running ? 0.032 : 0.016) * Math.abs(s);
        hips.rotation.y = -s * (running ? 0.07 : 0.045);
      }
      if (spine) spine.rotation.set(running ? -0.14 : -0.04, s * (running ? 0.10 : 0.06), 0);
      if (chest) chest.rotation.y = s * (running ? 0.07 : 0.035);
      if (head) head.rotation.set(running ? 0.08 : 0.02, -s * 0.05, 0);
      if (lUpperLeg) lUpperLeg.rotation.x = s * amp;
      if (rUpperLeg) rUpperLeg.rotation.x = -s * amp;
      if (lLowerLeg) lLowerLeg.rotation.x = -(Math.max(0, c) * kneeAmp + (running ? 0.10 : 0.04));
      if (rLowerLeg) rLowerLeg.rotation.x = -(Math.max(0, -c) * kneeAmp + (running ? 0.10 : 0.04));
      if (lUpperArm) lUpperArm.rotation.set(-s * armAmp, 0, running ? 1.24 : 1.32);
      if (rUpperArm) rUpperArm.rotation.set(s * armAmp, 0, running ? -1.24 : -1.32);
      if (lLowerArm) lLowerArm.rotation.y = -(running ? 0.78 : 0.24 + Math.max(0, s) * 0.12);
      if (rLowerArm) rLowerArm.rotation.y = running ? 0.78 : 0.24 + Math.max(0, -s) * 0.12;
    } else {
      // Idle stance variants
      const breath = Math.sin(time * 1.9);
      if (hips) hips.position.y = restHipsY + breath * 0.004;
      if (spine) spine.rotation.set(-breath * 0.014, Math.sin(time * 0.65) * 0.024, 0);
      if (chest) chest.rotation.x = -breath * 0.012;
      if (head) head.rotation.set(Math.sin(time * 0.8) * 0.018, Math.sin(time * 0.55) * 0.06, Math.sin(time * 0.9) * 0.016);
      if (lShoulder) lShoulder.rotation.z = 0.05;
      if (rShoulder) rShoulder.rotation.z = -0.05;

      if (currentLook.idlePose === 'cheerful') {
        if (hips) hips.rotation.y = -0.10;
        if (spine) spine.rotation.z = 0.035;
        if (head) head.rotation.set(0.02, Math.sin(time * 0.8) * 0.05, -0.06);
        if (lUpperArm) lUpperArm.rotation.set(-0.08, 0, 1.12);
        if (rUpperArm) rUpperArm.rotation.set(-0.08, 0, -1.12);
        if (lLowerArm) lLowerArm.rotation.set(0, -0.52, 0.08);
        if (rLowerArm) rLowerArm.rotation.set(0, 0.52, -0.08);
        // VRM 0.x normalized legs hang along -Y: -Z swings left leg outward (-X), +Z swings right leg outward (+X).
        if (lUpperLeg) lUpperLeg.rotation.set(0, 0.04, -0.045);
        if (rUpperLeg) rUpperLeg.rotation.set(0.04, -0.04, 0.045);
        if (lFoot) lFoot.rotation.set(0, 0.06, 0.045);
        if (rFoot) rFoot.rotation.set(-0.04, -0.06, -0.045);
      } else if (currentLook.idlePose === 'wave') {
        const w = Math.sin(time * 5.2) * 0.16;
        if (spine) spine.rotation.z = 0.035;
        if (head) head.rotation.z = -0.05;
        if (lUpperArm) lUpperArm.rotation.set(0.04, 0, 1.30);
        if (lLowerArm) lLowerArm.rotation.set(0.06, -0.22, 0);
        if (rUpperArm) rUpperArm.rotation.set(0.16, 0, 0.34 + w * 0.4);
        if (rLowerArm) rLowerArm.rotation.set(0, 0.58 + w, -0.50);
        if (lUpperLeg) lUpperLeg.rotation.set(0, 0.03, -0.038);
        if (rUpperLeg) rUpperLeg.rotation.set(0, -0.03, 0.038);
        if (lFoot) lFoot.rotation.set(0, 0.05, 0.038);
        if (rFoot) rFoot.rotation.set(0, -0.05, -0.038);
      } else if (currentLook.idlePose === 'cool') {
        if (hips) hips.rotation.y = 0.14;
        if (spine) spine.rotation.set(0.02, -0.08, -0.025);
        if (head) head.rotation.set(-0.03, -0.08, 0.025);
        if (lUpperArm) lUpperArm.rotation.set(0.06, 0, 1.29);
        if (lLowerArm) lLowerArm.rotation.set(0.06, -0.24, 0);
        if (rUpperArm) rUpperArm.rotation.set(-0.08, 0, -1.06);
        if (rLowerArm) rLowerArm.rotation.set(0, 0.58, -0.08);
        if (lUpperLeg) lUpperLeg.rotation.set(-0.03, 0.05, -0.052);
        if (rUpperLeg) rUpperLeg.rotation.set(0.04, -0.05, 0.046);
        if (lFoot) lFoot.rotation.set(0.03, 0.07, 0.052);
        if (rFoot) rFoot.rotation.set(-0.04, -0.07, -0.046);
      } else {
        const sway = Math.sin(time * 1.35) * 0.018;
        if (hips) hips.rotation.y = -0.035;
        if (chest) chest.rotation.y = 0.025;
        if (lUpperArm) lUpperArm.rotation.set(sway, 0, 1.38);
        if (rUpperArm) rUpperArm.rotation.set(-sway, 0, -1.38);
        if (lLowerArm) lLowerArm.rotation.set(0.10, -0.28, 0);
        if (rLowerArm) rLowerArm.rotation.set(0.10, 0.28, 0);
        if (lUpperLeg) lUpperLeg.rotation.set(0, 0.03, -0.038);
        if (rUpperLeg) rUpperLeg.rotation.set(0, -0.03, 0.038);
        if (lFoot) lFoot.rotation.set(0, 0.05, 0.038);
        if (rFoot) rFoot.rotation.set(0, -0.05, -0.038);
      }
    }

    // Drive gentle silky breeze trail on hair (always anchored downward by gravity).
    if (hairJoints.length > 0) {
      const ridingTwo = mount === 'ebike' || mount === 'bike' || mount === 'passenger_two';
      const trail = ridingTwo ? 0.16 : anim === 'run' ? 0.10 : anim === 'walk' || anim === 'climb' ? 0.055 : 0.0;
      const swayFreq = anim === 'run' ? 11.2 : anim === 'walk' ? 8.0 : 1.6;
      const sideFlutter = (trail > 0 ? 0.032 : 0.016) * Math.sin(time * swayFreq);
      // After rotateVRM0 (vrm.scene.rotation.y = Math.PI), vrm.scene's local +Z points BACKWARD in world space.
      vrm.scene.getWorldDirection(_backDir);
      const rightX = -_backDir.z;
      const rightZ = _backDir.x;
      const gx = _backDir.x * trail + rightX * sideFlutter;
      const gz = _backDir.z * trail + rightZ * sideFlutter;
      const gy = -1.0;
      const invLen = 1 / Math.hypot(gx, gy, gz);
      const nx = gx * invLen;
      const ny = gy * invLen;
      const nz = gz * invLen;
      for (const j of hairJoints) {
        j.settings.gravityDir.set(nx, ny, nz);
      }
    }

    // Drive live SpringBone physics (skip on distant multiplayer peers for LOD performance) & expressions
    if (skipPhysics) {
      vrm.expressionManager?.update();
      vrm.humanoid.update();
    } else {
      vrm.update(dt);
    }
  };

  // Run a tiny warmup so SpringBones settle into a natural downward rest pose on frame 1.
  pose(0, 'idle', 'none');
  for (let i = 0; i < 6; i++) vrm.update(0.016);

  let lastAccSig = [...accessories].sort().join(',');
  let lastAccent = accentHex;
  const updateLook = (
    newPrimary: string,
    newAccent: string,
    newLook: Required<AvatarAppearance>,
    newAccessories: ReadonlySet<string>,
  ): void => {
    const prevLook = currentLook;
    const prevPrimary = currentPrimary;
    const prevAccent = lastAccent;
    const nextAccSig = [...newAccessories].sort().join(',');

    currentPrimary = newPrimary;
    lastAccent = newAccent;
    currentLook = newLook;

    if (prevLook.height !== newLook.height) {
      normScale = (TARGET_HEIGHT_M / rawH) * heightScale(newLook.height);
      vrm.scene.scale.setScalar(normScale);
      vrm.scene.position.y = -baseMinY * normScale;
    }

    if (rawHead && prevLook.headShape !== newLook.headShape) {
      const [nhx, nhy, nhz] = headScale(newLook.headShape);
      rawHead.scale.set(nhx, nhy, nhz);
    }

    // Dirty-check each material slot so expression/pose/accessory edits skip heavy 2048px canvas rebuilds.
    const topDirty = prevPrimary !== newPrimary || prevAccent !== newAccent
      || prevLook.vestColor !== newLook.vestColor || prevLook.tieColor !== newLook.tieColor
      || prevLook.shirtColor !== newLook.shirtColor;
    const neckDirty = prevAccent !== newAccent || prevLook.tieColor !== newLook.tieColor;
    const botDirty = prevLook.pants !== newLook.pants;
    const shoeDirty = prevLook.shoeColor !== newLook.shoeColor;
    const hairDirty = prevLook.hairColor !== newLook.hairColor || prevLook.hairHighlight !== newLook.hairHighlight
      || prevLook.hairSheen !== newLook.hairSheen;
    const browDirty = prevLook.browColor !== newLook.browColor || prevLook.hairColor !== newLook.hairColor;
    const irisDirty = prevLook.eyeColor !== newLook.eyeColor || prevLook.eyeColorR !== newLook.eyeColorR;
    const faceDirty = prevLook.blush !== newLook.blush || prevLook.lip !== newLook.lip
      || prevLook.faceMark !== newLook.faceMark || prevLook.skin !== newLook.skin;
    const bodyDirty = prevLook.sockColor !== newLook.sockColor || prevLook.skin !== newLook.skin;

    for (const snap of mtoonSnapshots) {
      const low = snap.name.toLowerCase();
      const dirty = (low.includes('tops_01_cloth') && topDirty)
        || (low.includes('accessoryneck') && neckDirty)
        || (low.includes('bottoms_01_cloth') && botDirty)
        || (low.includes('shoes_01_cloth') && shoeDirty)
        || (low.includes('hair') && hairDirty)
        || (low.includes('facebrow') && browDirty)
        || (low.includes('eyeiris') && irisDirty)
        || (low.includes('face_00_skin') && faceDirty)
        || (low.includes('body_00_skin') && bodyDirty);
      if (!dirty) continue;

      if (snap.mat.map && snap.mat.map !== snap.map) {
        const oldIdx = generatedTex.indexOf(snap.mat.map);
        if (oldIdx >= 0) generatedTex.splice(oldIdx, 1);
        snap.mat.map.dispose();
      }
      snap.mat.map = snap.map;
      snap.mat.shadeMultiplyTexture = snap.shadeMap;
      snap.mat.color.copy(snap.color);
      if (snap.mat.shadeColorFactor && snap.shadeColor) {
        snap.mat.shadeColorFactor.copy(snap.shadeColor);
      }
      tuneMToonMaterial(snap.mat, snap.name, currentPrimary, newAccent, currentLook, variant);
      snap.tunedColor.copy(snap.mat.color);
      snap.tunedShade = snap.mat.shadeColorFactor ? snap.mat.shadeColorFactor.clone() : null;
      snap.tunedRimMix = snap.mat.rimLightingMixFactor;
      snap.tunedRimLift = snap.mat.parametricRimLiftFactor;
      applyTodToSnapshot(snap, currentTod);
      if (snap.mat.map && snap.mat.map !== snap.map) {
        generatedTex.push(snap.mat.map);
      }
    }

    const accColorsDirty = prevLook.packColor !== newLook.packColor
      || prevLook.hatColor !== newLook.hatColor || prevLook.beretColor !== newLook.beretColor
      || prevLook.glassesColor !== newLook.glassesColor || prevLook.headphonesColor !== newLook.headphonesColor
      || prevLook.scarfColor !== newLook.scarfColor || prevLook.toteColor !== newLook.toteColor
      || prevLook.hairclipColor !== newLook.hairclipColor || prevLook.maskColor !== newLook.maskColor
      || prevLook.vestColor !== newLook.vestColor || prevLook.tieColor !== newLook.tieColor
      || prevPrimary !== newPrimary || prevAccent !== newAccent || prevLook.height !== newLook.height;
    if (lastAccSig !== nextAccSig || accColorsDirty) {
      lastAccSig = nextAccSig;
      rebuildAccessories(currentPrimary, newAccent, currentLook, newAccessories);
    }
    applyExpression(0);
  };

  const setTimeOfDay = (tod: TimeOfDay): void => {
    currentTod = tod;
    for (const snap of mtoonSnapshots) applyTodToSnapshot(snap, tod);
  };

  const dispose = (): void => {
    for (const obj of accMounted) obj.parent?.remove(obj);
    for (const d of accDisposables) d.dispose();
    accMounted = [];
    accDisposables = [];
    for (const tex of generatedTex) tex.dispose();
    generatedTex.length = 0;
    for (const item of owned) item.dispose();
    owned.length = 0;
    VRMUtils.deepDispose(vrm.scene);
  };

  return { vrm, root, variant, pack, pose, updateLook, setTimeOfDay, dispose };
}

export function normalizeLookForVrm(appearance?: AvatarAppearance): Required<AvatarAppearance> {
  return normalizeAppearance(appearance);
}
