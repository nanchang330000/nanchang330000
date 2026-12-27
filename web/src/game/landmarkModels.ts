import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Blender-authored hero assets under web/public; unknown landmarks keep their procedural builder. */
export const LANDMARK_MODEL_FILES: Record<string, string> = {
  lm_tengwangge: 'models/lm_tengwangge.glb',
  lm_shengjinta: 'models/lm_shengjinta.glb',
  lm_nc_star: 'models/lm_nc_star.glb',
  lm_qiushui_square: 'models/lm_qiushui_square.glb',
  lm_youmin_temple: 'models/lm_youmin_temple.glb',
  lm_bayi_square: 'models/lm_bayi_square.glb',
  lm_bayi_memorial: 'models/lm_bayi_memorial.glb',
  lm_zhongshan_arcade: 'models/lm_zhongshan_arcade.glb',
  lm_jx_art_museum: 'models/lm_jx_art_museum.glb',
  lm_jx_museum: 'models/lm_jx_museum.glb',
  lm_greenland_303: 'models/lm_greenland_303.glb',
  lm_wanshougong: 'models/lm_wanshougong.glb',
};

/** Hero GLBs stream in as the player approaches so first load stays under budget. */
export const LANDMARK_PRELOAD_RADIUS_M = 1400;

/**
 * Returns hero landmark ids within `radius` of (x, z), nearest first.
 * Only landmarks with a shipped Blender override are returned.
 */
export function nearbyLandmarkModelIds(
  landmarks: readonly { id: string; pos: { x: number; z: number } }[],
  x: number,
  z: number,
  radius = LANDMARK_PRELOAD_RADIUS_M,
): string[] {
  return landmarks
    .filter((lm) => Boolean(LANDMARK_MODEL_FILES[lm.id]))
    .map((lm) => ({ id: lm.id, d: Math.hypot(lm.pos.x - x, lm.pos.z - z) }))
    .filter((entry) => entry.d <= radius)
    .sort((a, b) => (a.d !== b.d ? a.d - b.d : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entry) => entry.id);
}

export interface LandmarkModelHooks {
  wheel?: THREE.Object3D;
  fountainJets?: THREE.Object3D;
}

/** Rebinds named animation nodes from Blender GLBs to the engine's landmark hooks. */
export function bindLandmarkModelHook(id: string, group: THREE.Object3D): LandmarkModelHooks {
  if (id === 'lm_nc_star') {
    const wheel = group.getObjectByName('wheel');
    if (wheel) {
      group.userData.wheel = wheel;
      return { wheel };
    }
  }
  if (id === 'lm_qiushui_square') {
    const jets = group.getObjectByName('fountainJets');
    if (jets) {
      group.userData.fountainJets = jets;
      return { fountainJets: jets };
    }
  }
  return {};
}

const FOLIAGE_MAT_RE = /^(leaf(_|$)|tree_green(_|$))/i;

let cachedFoliageTex: THREE.CanvasTexture | null = null;
let cachedFoliageBump: THREE.CanvasTexture | null = null;

function foliageHash(seed: number): number {
  let t = (seed * 374761393 + 668265263) | 0;
  t = (t ^ (t >>> 13)) * 1274126177 | 0;
  t = t ^ (t >>> 16);
  return ((t >>> 0) % 100000) / 100000;
}

/**
 * Neutral high-luminance leaf-dapple albedo + bump maps cached once in memory so
 * Blender landmark trees inherit painterly leaf clusters without adding GLB bytes.
 */
function getFoliageTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') return null;
  if (cachedFoliageTex && cachedFoliageBump) {
    return { map: cachedFoliageTex, bump: cachedFoliageBump };
  }
  const size = 256;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const ctx = col.getContext('2d');
  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bctx = bump.getContext('2d');
  if (!ctx || !bctx) return null;

  ctx.fillStyle = '#aebfa0';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#555555';
  bctx.fillRect(0, 0, size, size);

  const shades = ['#6e8064', '#859877', '#9fb38f', '#b8ca9f', '#d6e3be', '#f2f9e5'];
  for (let i = 0; i < 820; i++) {
    const x = foliageHash(i * 11 + 1) * size;
    const y = foliageHash(i * 11 + 2) * size;
    const rx = 4 + foliageHash(i * 11 + 3) * 9;
    const ry = rx * (0.44 + foliageHash(i * 11 + 4) * 0.42);
    const rot = foliageHash(i * 11 + 5) * Math.PI * 2;
    const tier = Math.min(shades.length - 1, Math.floor((i / 820) * shades.length));
    const gray = 60 + Math.round((tier / (shades.length - 1)) * 185);
    const drawAt = (ox: number, oy: number) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.fillStyle = shades[tier];
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      bctx.save();
      bctx.translate(x + ox, y + oy);
      bctx.rotate(rot);
      bctx.fillStyle = `rgb(${gray},${gray},${gray})`;
      bctx.beginPath();
      bctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      bctx.fill();
      bctx.restore();
    };
    drawAt(0, 0);
    if (x < 18) drawAt(size, 0);
    if (x > size - 18) drawAt(-size, 0);
    if (y < 18) drawAt(0, size);
    if (y > size - 18) drawAt(0, -size);
  }

  cachedFoliageTex = new THREE.CanvasTexture(col);
  cachedFoliageTex.wrapS = cachedFoliageTex.wrapT = THREE.RepeatWrapping;
  cachedFoliageTex.colorSpace = THREE.SRGBColorSpace;
  cachedFoliageTex.anisotropy = 4;

  cachedFoliageBump = new THREE.CanvasTexture(bump);
  cachedFoliageBump.wrapS = cachedFoliageBump.wrapT = THREE.RepeatWrapping;
  cachedFoliageBump.anisotropy = 4;
  return { map: cachedFoliageTex, bump: cachedFoliageBump };
}

/**
 * Normalize imported glTF PBR materials so landmarks keep specular highlights,
 * metallic roofs and emissive lanterns under the shared city environment map.
 */
export function adaptLandmarkModel(root: THREE.Object3D): THREE.Group {
  const group = root instanceof THREE.Group ? root : new THREE.Group();
  if (group !== root) group.add(root);
  const cache = new Map<THREE.Material, THREE.Material>();
  const convert = (src: THREE.Material): THREE.Material => {
    const cached = cache.get(src);
    if (cached) return cached;
    const std = src as THREE.MeshStandardMaterial;
    const baseEmissive = typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1;
    const isFoliage = Boolean(src.name && FOLIAGE_MAT_RE.test(src.name) && !std.map);
    const foliageTex = isFoliage ? getFoliageTextures() : null;
    const baseColor = std.color ? std.color.clone() : new THREE.Color(0xffffff);
    if (foliageTex) baseColor.multiplyScalar(1.36);
    // glTF alphaMode MASK arrives as alphaTest (cutout foliage cards); keep it or
    // the leaf cards would render as opaque rectangles.
    const srcAlphaTest = typeof (src as { alphaTest?: number }).alphaTest === 'number'
      ? (src as { alphaTest: number }).alphaTest
      : 0;
    const mat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: typeof std.roughness === 'number' ? Math.max(0.25, Math.min(0.95, std.roughness)) : (isFoliage ? 0.88 : 0.72),
      metalness: typeof std.metalness === 'number' ? Math.max(0, Math.min(0.72, std.metalness)) : (isFoliage ? 0.0 : 0.08),
      emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: baseEmissive,
      map: std.map ?? foliageTex?.map ?? null,
      normalMap: std.normalMap ?? null,
      roughnessMap: std.roughnessMap ?? null,
      metalnessMap: std.metalnessMap ?? null,
      emissiveMap: std.emissiveMap ?? null,
      alphaMap: std.alphaMap ?? null,
      aoMap: std.aoMap ?? null,
      bumpMap: std.bumpMap ?? foliageTex?.bump ?? null,
      bumpScale: foliageTex ? 0.34 : 1,
      alphaTest: srcAlphaTest,
      side: isFoliage ? THREE.DoubleSide : src.side,
      transparent: src.transparent,
      opacity: src.opacity,
      depthWrite: src.depthWrite,
      toneMapped: true,
    });
    mat.name = src.name;
    mat.userData.baseEmissiveIntensity = baseEmissive;
    mat.userData.hasEmissive = Boolean(
      std.emissiveMap || (std.emissive && (std.emissive.r + std.emissive.g + std.emissive.b) > 0.01),
    );
    cache.set(src, mat);
    return mat;
  };
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(convert);
    else if (mesh.material) mesh.material = convert(mesh.material);
    if (mesh.geometry && !mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
  });
  for (const src of cache.keys()) {
    src.dispose();
  }
  return group;
}

const DYNAMIC_HOOK_NAMES = new Set(['wheel', 'fountainJets', 'mainJet', 'ferrisWheel']);
const ROTATING_HOOK_NAMES = new Set(['wheel', 'ferrisWheel']);

type BakeableMaterial =
  | THREE.MeshStandardMaterial
  | THREE.MeshLambertMaterial
  | THREE.MeshBasicMaterial;

const TEXTURE_MAP_KEYS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap',
  'aoMap', 'bumpMap', 'displacementMap', 'lightMap', 'specularMap', 'envMap',
] as const;

function isBakeableSolidMaterial(mat: THREE.Material): mat is BakeableMaterial {
  if (!(
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshLambertMaterial ||
    mat instanceof THREE.MeshBasicMaterial
  )) {
    return false;
  }
  if (mat.vertexColors) return false;
  const record = mat as unknown as Record<string, unknown>;
  for (const key of TEXTURE_MAP_KEYS) {
    if (record[key]) return false;
  }
  return true;
}

function materialTraitKey(mat: BakeableMaterial, attrKey: string): string {
  const flatShading = (mat as unknown as { flatShading?: boolean }).flatShading ? 1 : 0;
  const common = [
    `s${mat.side}`,
    `t${mat.transparent ? 1 : 0}`,
    `o${Math.round(mat.opacity * 100)}`,
    `d${mat.depthWrite ? 1 : 0}`,
    `f${mat.fog ? 1 : 0}`,
    `tm${mat.toneMapped ? 1 : 0}`,
    `fs${flatShading}`,
  ].join('|');
  if (mat instanceof THREE.MeshStandardMaterial) {
    const baseEm = typeof mat.userData.baseEmissiveIntensity === 'number'
      ? mat.userData.baseEmissiveIntensity
      : mat.emissiveIntensity;
    const em = mat.emissive;
    const hasEmissive = Boolean(mat.userData.hasEmissive || (em && (em.r + em.g + em.b) > 0.0001));
    const emKey = hasEmissive
      ? `${em.getHexString()}:${Math.round(baseEm * 100)}`
      : 'noem';
    return [
      'vc', 'std', attrKey,
      `r${Math.round(mat.roughness * 20)}`,
      `m${Math.round(mat.metalness * 20)}`,
      emKey, common,
    ].join('|');
  }
  if (mat instanceof THREE.MeshLambertMaterial) {
    const em = mat.emissive;
    const hasEmissive = Boolean(em && (em.r + em.g + em.b) > 0.0001);
    const emKey = hasEmissive
      ? `${em.getHexString()}:${Math.round(mat.emissiveIntensity * 100)}`
      : 'noem';
    return ['vc', 'lam', attrKey, emKey, common].join('|');
  }
  return ['vc', 'bas', attrKey, common].join('|');
}

function bakeVertexColor(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const pos = geo.attributes.position;
  if (!pos) return;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function isDynamicNode(obj: THREE.Object3D): boolean {
  return Boolean(obj.userData?.dynamic) || DYNAMIC_HOOK_NAMES.has(obj.name);
}

function isRotatingContainer(obj: THREE.Object3D): boolean {
  return ROTATING_HOOK_NAMES.has(obj.name);
}

function hasDynamicAncestor(obj: THREE.Object3D, stop: THREE.Object3D): boolean {
  let cur = obj.parent;
  while (cur && cur !== stop) {
    if (isDynamicNode(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Merge static meshes sharing the same material — and solid-color untextured
 * PBR / Lambert / Basic materials with compatible render traits (baking color
 * into vertex colors) — while leaving dynamic hook nodes reachable.
 *
 * Protected dynamic subtrees (`fountainJets`, `mainJet`, or any other
 * `userData.dynamic` node that is not a rotating wheel) keep their children
 * untouched because the engine animates individual children. Rotating wheel
 * groups (`wheel`, `ferrisWheel`) stay intact as the animated node, while their
 * static descendants are flattened relative to the wheel into a few meshes.
 */
export function batchStaticLandmarkMeshes(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);

  interface Bucket {
    mat: THREE.Material;
    bakeColor: boolean;
    geos: THREE.BufferGeometry[];
    sources: THREE.Mesh[];
    sourceMats: Set<THREE.Material>;
  }
  interface Pending {
    container: THREE.Object3D;
    bucket: Bucket;
    merged: THREE.BufferGeometry;
    mergedMat: THREE.Material;
  }

  const pending: Pending[] = [];

  const batchWithin = (container: THREE.Object3D): void => {
    const invRoot = new THREE.Matrix4().copy(container.matrixWorld).invert();
    const buckets = new Map<string, Bucket>();

    container.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (obj === container || !mesh.isMesh || !mesh.geometry) return;
      if (isDynamicNode(mesh) || hasDynamicAncestor(mesh, container)) return;
      if (mesh.userData?.individual) return;
      if (Array.isArray(mesh.material) || !mesh.material) return;
      if (mesh.children.length > 0) return;
      const mat = mesh.material as THREE.Material;
      const g = mesh.geometry;
      const attrKey = Object.keys(g.attributes).sort().join(',');
      const canBake = isBakeableSolidMaterial(mat) && !g.attributes.color;
      const key = canBake
        ? materialTraitKey(mat, attrKey)
        : `mat|${mat.uuid}|${attrKey}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { mat, bakeColor: canBake, geos: [], sources: [], sourceMats: new Set() };
        buckets.set(key, bucket);
      }
      const clone = g.index ? g.toNonIndexed() : g.clone();
      const rel = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
      clone.applyMatrix4(rel);
      if (bucket.bakeColor && isBakeableSolidMaterial(mat)) {
        bakeVertexColor(clone, mat.color);
      }
      if (!clone.attributes.normal) clone.computeVertexNormals();
      bucket.geos.push(clone);
      bucket.sources.push(mesh);
      bucket.sourceMats.add(mat);
    });

    for (const bucket of buckets.values()) {
      if (bucket.sources.length <= 1) {
        bucket.geos.forEach((g) => g.dispose());
        continue;
      }
      const merged = mergeGeometries(bucket.geos, false);
      bucket.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      let mergedMat: THREE.Material = bucket.mat;
      if (bucket.bakeColor && bucket.sourceMats.size > 1 && isBakeableSolidMaterial(bucket.mat)) {
        const cloned = bucket.mat.clone() as BakeableMaterial;
        cloned.color.setHex(0xffffff);
        cloned.vertexColors = true;
        cloned.userData = { ...bucket.mat.userData };
        cloned.name = `batched_${bucket.mat.name || 'solid'}`;
        mergedMat = cloned;
      } else if (bucket.bakeColor) {
        // All sources share one material, so baked colors are ignored; drop them.
        merged.deleteAttribute('color');
      }
      pending.push({ container, bucket, merged, mergedMat });
    }
  };

  batchWithin(group);
  const rotating: THREE.Object3D[] = [];
  group.traverse((obj) => {
    if (obj !== group && isRotatingContainer(obj) && !hasDynamicAncestor(obj, group)) rotating.push(obj);
  });
  for (const container of rotating) batchWithin(container);

  const removedSources: THREE.Mesh[] = [];
  for (const { container, bucket, merged, mergedMat } of pending) {
    const mergedMesh = new THREE.Mesh(merged, mergedMat);
    mergedMesh.name = mergedMat.name.startsWith('batched_') ? mergedMat.name : `batched_${mergedMat.name || 'part'}`;
    for (const src of bucket.sources) {
      src.parent?.remove(src);
      removedSources.push(src);
    }
    container.add(mergedMesh);
  }

  const aliveGeometries = new Set<THREE.BufferGeometry>();
  const aliveMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) aliveGeometries.add(mesh.geometry);
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => aliveMats.add(m));
    else if (mesh.material) aliveMats.add(mesh.material);
  });

  const disposedGeos = new Set<THREE.BufferGeometry>();
  for (const src of removedSources) {
    const geo = src.geometry;
    if (geo && !aliveGeometries.has(geo) && !disposedGeos.has(geo)) {
      disposedGeos.add(geo);
      geo.dispose();
    }
  }
  for (const { bucket, mergedMat } of pending) {
    if (mergedMat === bucket.mat) continue;
    for (const srcMat of bucket.sourceMats) {
      if (aliveMats.has(srcMat)) continue;
      // Shared landmark material caches may be reused by other landmarks.
      if (srcMat.userData?.shared) continue;
      srcMat.dispose();
    }
  }
  return group;
}

/** Prefer the per-file SHA-256 build hash so rebuilt GLBs bust caches even when world_version is unchanged. */
export function landmarkModelUrl(file: string, baseUrl: string, fallbackVersion?: string): string {
  const buildHash = typeof __MODEL_HASHES__ !== 'undefined' ? __MODEL_HASHES__?.[file] : undefined;
  const version = buildHash || fallbackVersion;
  return version ? `${baseUrl}${file}?v=${encodeURIComponent(version)}` : `${baseUrl}${file}`;
}

export async function loadLandmarkModel(
  id: string,
  loader: GLTFLoader,
  baseUrl: string = import.meta.env.BASE_URL,
  version?: string,
): Promise<THREE.Group | null> {
  const file = LANDMARK_MODEL_FILES[id];
  if (!file) return null;
  const url = landmarkModelUrl(file, baseUrl, version);
  const res = await fetch(url);
  if (!res.ok) return null;
  const buffer = await res.arrayBuffer();
  const gltf = await loader.parseAsync(buffer, '');
  return batchStaticLandmarkMeshes(adaptLandmarkModel(gltf.scene));
}
