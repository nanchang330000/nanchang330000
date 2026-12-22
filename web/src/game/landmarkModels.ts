import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Blender-authored hero assets under web/public; unknown landmarks keep their procedural builder. */
export const LANDMARK_MODEL_FILES: Record<string, string> = {
  lm_tengwangge: 'models/lm_tengwangge.glb',
  lm_shengjinta: 'models/lm_shengjinta.glb',
};

/**
 * Convert imported glTF PBR materials to the Lambert palette used by the city scene.
 * Double-sided flags, emissive lanterns and accents survive the conversion.
 */
export function adaptLandmarkModel(root: THREE.Object3D): THREE.Group {
  const group = root instanceof THREE.Group ? root : new THREE.Group();
  if (group !== root) group.add(root);
  const cache = new Map<THREE.Material, THREE.Material>();
  const convert = (src: THREE.Material): THREE.Material => {
    const cached = cache.get(src);
    if (cached) return cached;
    const std = src as THREE.MeshStandardMaterial;
    const lam = new THREE.MeshLambertMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1,
      side: src.side,
      transparent: src.transparent,
      opacity: src.opacity,
      depthWrite: src.depthWrite,
      toneMapped: true,
    });
    lam.name = src.name;
    cache.set(src, lam);
    return lam;
  };
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(convert);
    else if (mesh.material) mesh.material = convert(mesh.material);
    if (mesh.geometry && !mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
  });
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
