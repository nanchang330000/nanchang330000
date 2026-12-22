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
    const mat = new THREE.MeshStandardMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      roughness: typeof std.roughness === 'number' ? Math.max(0.25, Math.min(0.95, std.roughness)) : 0.72,
      metalness: typeof std.metalness === 'number' ? Math.max(0, Math.min(0.72, std.metalness)) : 0.08,
      emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: baseEmissive,
      map: std.map ?? null,
      normalMap: std.normalMap ?? null,
      roughnessMap: std.roughnessMap ?? null,
      metalnessMap: std.metalnessMap ?? null,
      emissiveMap: std.emissiveMap ?? null,
      alphaMap: std.alphaMap ?? null,
      aoMap: std.aoMap ?? null,
      bumpMap: std.bumpMap ?? null,
      side: src.side,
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

const DYNAMIC_HOOK_NAMES = new Set(['wheel', 'fountainJets', 'mainJet']);

function isSolidStandardMaterial(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  return !(
    mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap ||
    mat.emissiveMap || mat.alphaMap || mat.aoMap || mat.bumpMap ||
    mat.vertexColors
  );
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

/**
 * Merge static meshes sharing the same material — and solid-color untextured
 * PBR materials with compatible surface/emissive traits (baking color into
 * vertex colors) — while leaving dynamic hook subtrees (wheel, fountainJets)
 * completely untouched.
 */
export function batchStaticLandmarkMeshes(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(group.matrixWorld).invert();

  const isUnderDynamic = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== group) {
      if (DYNAMIC_HOOK_NAMES.has(cur.name)) return true;
      cur = cur.parent;
    }
    return false;
  };

  interface Bucket {
    mat: THREE.Material;
    bakeColor: boolean;
    geos: THREE.BufferGeometry[];
    sources: THREE.Mesh[];
    sourceMats: Set<THREE.Material>;
  }
  const buckets = new Map<string, Bucket>();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || isUnderDynamic(mesh) || Array.isArray(mesh.material) || !mesh.geometry) return;
    const mat = mesh.material;
    const g = mesh.geometry;
    const attrKey = Object.keys(g.attributes).sort().join(',');
    const canBake = isSolidStandardMaterial(mat) && !g.attributes.color;
    let key: string;
    if (canBake) {
      const baseEm = typeof mat.userData.baseEmissiveIntensity === 'number' ? mat.userData.baseEmissiveIntensity : mat.emissiveIntensity;
      const emKey = mat.userData.hasEmissive
        ? `${mat.emissive.getHexString()}:${Math.round(baseEm * 100)}`
        : 'noem';
      key = `vc|${attrKey}|r${Math.round(mat.roughness * 20)}|m${Math.round(mat.metalness * 20)}|${emKey}|s${mat.side}|t${mat.transparent ? 1 : 0}|o${Math.round(mat.opacity * 20)}|d${mat.depthWrite ? 1 : 0}`;
    } else {
      key = `mat|${mat.uuid}|${attrKey}`;
    }
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { mat, bakeColor: canBake, geos: [], sources: [], sourceMats: new Set() };
      buckets.set(key, bucket);
    }
    const clone = g.index ? g.toNonIndexed() : g.clone();
    const rel = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
    clone.applyMatrix4(rel);
    if (bucket.bakeColor && mat instanceof THREE.MeshStandardMaterial) {
      bakeVertexColor(clone, mat.color);
    }
    bucket.geos.push(clone);
    bucket.sources.push(mesh);
    bucket.sourceMats.add(mat);
  });

  const pending: { bucket: Bucket; merged: THREE.BufferGeometry; mergedMat: THREE.Material }[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.sources.length <= 1) {
      bucket.geos.forEach((g) => g.dispose());
      continue;
    }
    const merged = mergeGeometries(bucket.geos, false);
    bucket.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    let mergedMat: THREE.Material = bucket.mat;
    if (bucket.bakeColor && bucket.mat instanceof THREE.MeshStandardMaterial && bucket.sourceMats.size > 1) {
      const cloned = bucket.mat.clone();
      cloned.color.setHex(0xffffff);
      cloned.vertexColors = true;
      cloned.userData = { ...bucket.mat.userData };
      cloned.name = `batched_${bucket.mat.name || 'solid'}`;
      mergedMat = cloned;
    }
    pending.push({ bucket, merged, mergedMat });
  }

  for (const { bucket, merged, mergedMat } of pending) {
    const mergedMesh = new THREE.Mesh(merged, mergedMat);
    mergedMesh.name = `batched_${mergedMat.name || 'part'}`;
    for (const src of bucket.sources) {
      src.parent?.remove(src);
      src.geometry.dispose();
    }
    group.add(mergedMesh);
  }

  const aliveMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => aliveMats.add(m));
    else if (mesh.material) aliveMats.add(mesh.material);
  });
  for (const { bucket, mergedMat } of pending) {
    if (mergedMat === bucket.mat) continue;
    for (const srcMat of bucket.sourceMats) {
      if (!aliveMats.has(srcMat)) srcMat.dispose();
    }
  }
  return group;
}

export async function loadLandmarkModel(
  id: string,
  loader: GLTFLoader,
  baseUrl: string = import.meta.env.BASE_URL,
): Promise<THREE.Group | null> {
  const file = LANDMARK_MODEL_FILES[id];
  if (!file) return null;
  const res = await fetch(`${baseUrl}${file}`, { cache: 'force-cache' });
  if (!res.ok) return null;
  const buffer = await res.arrayBuffer();
  const gltf = await loader.parseAsync(buffer, '');
  return batchStaticLandmarkMeshes(adaptLandmarkModel(gltf.scene));
}
