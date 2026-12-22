import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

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
      side: src.side,
      transparent: src.transparent,
      opacity: src.opacity,
      depthWrite: src.depthWrite,
      toneMapped: true,
    });
    mat.name = src.name;
    mat.userData.baseEmissiveIntensity = baseEmissive;
    mat.userData.hasEmissive = Boolean(std.emissive && (std.emissive.r + std.emissive.g + std.emissive.b) > 0.01);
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
    const s = src as unknown as Record<string, { dispose?: () => void } | undefined>;
    for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'bumpMap']) {
      s[k]?.dispose?.();
    }
    src.dispose();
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
  return adaptLandmarkModel(gltf.scene);
}
