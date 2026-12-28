import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildCruiseDock, buildFishingSpot, buildLandmark, buildNightMarket, buildRiddleStand, buildStall, buildStationSign } from './landmarks';

const LANDMARK_IDS = [
  'lm_tengwangge',
  'lm_qiushui_square',
  'lm_bayi_square',
  'lm_bayi_memorial',
  'lm_nc_star',
  'lm_wanshougong',
  'lm_shengjinta',
  'lm_greenland_303',
  'lm_jx_museum',
  'lm_jx_art_museum',
  'lm_youmin_temple',
  'lm_zhongshan_arcade',
] as const;

const EXPECTED_TRIANGLES: Record<string, number> = {
  lm_tengwangge: 73368,
  lm_qiushui_square: 44580,
  lm_bayi_square: 43724,
  lm_bayi_memorial: 34270,
  lm_nc_star: 45252,
  lm_wanshougong: 38156,
  lm_shengjinta: 25524,
  lm_greenland_303: 15780,
  lm_jx_museum: 20592,
  lm_jx_art_museum: 10156,
  lm_youmin_temple: 18358,
  lm_zhongshan_arcade: 25998,
};

const DYNAMIC_HOOK_NAMES = new Set(['wheel', 'fountainJets', 'mainJet', 'ferrisWheel']);

function isInDynamicSubtree(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.dynamic || DYNAMIC_HOOK_NAMES.has(cur.name)) return true;
    if (cur === root) break;
    cur = cur.parent;
  }
  return false;
}

function meshStats(root: THREE.Object3D): { meshes: number; staticMeshes: number; triangles: number; materials: number } {
  let meshes = 0;
  let staticMeshes = 0;
  let triangles = 0;
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    if (!isInDynamicSubtree(mesh, root)) staticMeshes++;
    const count = mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count;
    triangles += count / 3;
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => mats.add(m));
    else if (mesh.material) mats.add(mesh.material);
  });
  return { meshes, staticMeshes, triangles: Math.round(triangles), materials: mats.size };
}

describe('procedural landmark batching', () => {
  const built = new Map<string, THREE.Group>();
  const prevDocument = (globalThis as { document?: unknown }).document;

  beforeAll(() => {
    const noop = () => {};
    const gradient = { addColorStop: noop };
    const ctx = new Proxy({}, {
      get: (_target, prop) => (prop === 'createLinearGradient' || prop === 'createRadialGradient')
        ? () => gradient
        : noop,
      set: () => true,
    });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }),
    };
  });

  afterAll(() => {
    if (prevDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDocument;
  });

  const getLandmark = (id: string): THREE.Group => {
    let g = built.get(id);
    if (!g) {
      const made = buildLandmark(id);
      expect(made).not.toBeNull();
      g = made!;
      built.set(id, g);
    }
    return g;
  };

  it('keeps the Tengwangge world-space bounding box and merges its nested meshes', () => {
    const g = getLandmark('lm_tengwangge');
    const box = new THREE.Box3().setFromObject(g);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(240);
    expect(size.z).toBeGreaterThan(520);
    expect(size.y).toBeGreaterThan(45);
    expect(size.x).toBeCloseTo(286.155, 1);
    expect(size.y).toBeCloseTo(57.76, 1);
    expect(size.z).toBeCloseTo(613.602, 1);
    expect(box.min.x).toBeCloseTo(-68.84, 1);
    expect(box.max.x).toBeCloseTo(217.314, 1);
    expect(box.min.z).toBeCloseTo(-469.137, 1);
    expect(box.max.z).toBeCloseTo(144.465, 1);
    expect(box.min.y).toBeCloseTo(-0.2, 1);
    expect(box.max.y).toBeCloseTo(57.56, 1);

    const stats = meshStats(g);
    expect(stats.staticMeshes).toBeLessThanOrEqual(12);
  });

  it('keeps Qiushui Square fountainJets reachable as a live named dynamic group', () => {
    const g = getLandmark('lm_qiushui_square');
    const jets = g.userData.fountainJets as THREE.Group | undefined;
    expect(jets).toBeInstanceOf(THREE.Object3D);
    expect(jets?.name).toBe('fountainJets');
    expect(jets?.userData.dynamic).toBe(true);
    expect(g.getObjectByName('fountainJets')).toBe(jets);
    // The engine pulses every direct jet child, so they must stay individual meshes.
    expect(jets?.children.length).toBeGreaterThanOrEqual(60);
    expect(jets?.children.every((child) => (child as THREE.Mesh).isMesh)).toBe(true);
    const mainJet = g.getObjectByName('mainJet');
    expect(mainJet?.name).toBe('mainJet');
    expect(mainJet?.parent).toBe(jets);
  });

  it('keeps the Nanchang Star ferrisWheel reachable as a live named dynamic group', () => {
    const g = getLandmark('lm_nc_star');
    const wheel = g.userData.wheel as THREE.Group | undefined;
    expect(wheel).toBeInstanceOf(THREE.Object3D);
    expect(wheel?.name).toBe('ferrisWheel');
    expect(wheel?.userData.dynamic).toBe(true);
    expect(g.getObjectByName('ferrisWheel')).toBe(wheel);
    expect(wheel?.parent).toBe(g);
    expect(wheel?.children.length).toBeGreaterThanOrEqual(60);
    let wheelMeshes = 0;
    wheel?.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) wheelMeshes++; });
    // Static wheel spokes/cabins merge into a handful of meshes while the wheel group still spins as one node.
    expect(wheelMeshes).toBeGreaterThan(0);
    expect(wheelMeshes).toBeLessThanOrEqual(20);
  });

  it('bounds static meshes for all 12 landmarks while preserving their total triangle count', () => {
    let totalTriangles = 0;
    for (const id of LANDMARK_IDS) {
      const g = getLandmark(id);
      const stats = meshStats(g);
      expect(stats.staticMeshes, `${id} static mesh count`).toBeLessThanOrEqual(40);
      expect(stats.triangles, `${id} triangle count`).toBe(EXPECTED_TRIANGLES[id]);
      totalTriangles += stats.triangles;
    }
    expect(totalTriangles).toBe(395758);
  });

  describe('standalone venue builders', () => {
    type VenueBuilder = () => THREE.Group;
    const VENUES: { name: string; build: VenueBuilder; maxMeshes: number; triangles: number; size: [number, number, number] }[] = [
      { name: 'buildStall', build: buildStall, maxMeshes: 3, triangles: 802, size: [5.37, 4.2, 5.37] },
      { name: 'buildNightMarket', build: buildNightMarket, maxMeshes: 2, triangles: 764, size: [8.85, 4.35, 5.52] },
      { name: 'buildCruiseDock', build: buildCruiseDock, maxMeshes: 1, triangles: 1228, size: [9.0, 3.95, 5.43] },
      { name: 'buildFishingSpot', build: buildFishingSpot, maxMeshes: 2, triangles: 756, size: [5.25, 4.07, 5.2] },
      { name: 'buildRiddleStand', build: buildRiddleStand, maxMeshes: 2, triangles: 3348, size: [5.68, 3.78, 3.48] },
      { name: 'buildStationSign', build: () => buildStationSign('#c8402e'), maxMeshes: 1, triangles: 216, size: [3.2, 4.97, 0.61] },
    ];

    const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
      const out: THREE.Mesh[] = [];
      root.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) out.push(obj as THREE.Mesh); });
      return out;
    };

    // Vertex colors are baked in three's linear working space.
    const hasColor = (mesh: THREE.Mesh, hex: number, tolerance = 0.03): boolean => {
      const colors = mesh.geometry.attributes.color;
      if (!colors) return false;
      const expected = new THREE.Color(hex);
      for (let i = 0; i < colors.count; i++) {
        if (
          Math.abs(colors.getX(i) - expected.r) <= tolerance &&
          Math.abs(colors.getY(i) - expected.g) <= tolerance &&
          Math.abs(colors.getZ(i) - expected.b) <= tolerance
        ) return true;
      }
      return false;
    };

    it('batches every venue to a handful of meshes without losing triangles or bounds', () => {
      let totalMeshes = 0;
      for (const venue of VENUES) {
        const g = venue.build();
        const stats = meshStats(g);
        expect(stats.meshes, `${venue.name} mesh count`).toBeLessThanOrEqual(venue.maxMeshes);
        expect(stats.meshes, `${venue.name} mesh count`).toBeGreaterThanOrEqual(1);
        expect(stats.triangles, `${venue.name} triangle count`).toBe(venue.triangles);
        const box = new THREE.Box3().setFromObject(g);
        const size = box.getSize(new THREE.Vector3());
        expect(size.x, `${venue.name} width`).toBeCloseTo(venue.size[0], 1);
        expect(size.y, `${venue.name} height`).toBeCloseTo(venue.size[1], 1);
        expect(size.z, `${venue.name} depth`).toBeCloseTo(venue.size[2], 1);
        expect(box.min.y, `${venue.name} sits on ground`).toBeGreaterThanOrEqual(-0.05);
        expect(Number.isFinite(box.min.x + box.min.z + box.max.x + box.max.z)).toBe(true);
        // Venues carry no dynamic hook userData consumed by the engine.
        expect(g.userData).toEqual({});
        totalMeshes += stats.meshes;
      }
      // 138 meshes before batching across all six venues.
      expect(totalMeshes).toBeLessThanOrEqual(11);
    });

    it('keeps the transparent steam detail on the breakfast stall', () => {
      const g = buildStall();
      const steam = meshesOf(g).find((mesh) => (mesh.material as THREE.MeshLambertMaterial).transparent);
      expect(steam).toBeTruthy();
      const mat = steam!.material as THREE.MeshLambertMaterial;
      expect(mat.opacity).toBeCloseTo(0.55, 2);
      expect(steam!.geometry.attributes.position.count).toBeGreaterThan(0);
      // Rendered after the opaque counter/body/awning batch and sign plane.
      const opaque = meshesOf(g).filter((mesh) => mesh !== steam);
      expect(opaque).toHaveLength(2);
      expect(opaque.every((mesh) => (mesh.material as THREE.MeshLambertMaterial).transparent === false)).toBe(true);
    });

    it('preserves emissive-looking MeshBasic lantern materials as separate lit buckets', () => {
      // Night market lantern string: warm amber bulbs merged into one vertex-colored basic mesh.
      const market = buildNightMarket();
      const marketBasic = meshesOf(market).find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial);
      expect(marketBasic).toBeTruthy();
      expect((marketBasic!.material as THREE.MeshBasicMaterial).vertexColors).toBe(true);
      expect(hasColor(marketBasic!, 0xffb347)).toBe(true);
      expect(hasColor(marketBasic!, 0xffe08a)).toBe(true);

      // Fishing spot lamp keeps its single basic material untouched.
      const fishing = buildFishingSpot();
      const lamp = meshesOf(fishing).find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial);
      expect(lamp).toBeTruthy();
      const lampMat = lamp!.material as THREE.MeshBasicMaterial;
      expect(lampMat.color.getHex()).toBe(0xffd27a);
      expect(lampMat.vertexColors).toBe(false);

      // Riddle stand lanterns: red paper lanterns plus warm inner glow survive in one basic bucket.
      const riddle = buildRiddleStand();
      const riddleBasic = meshesOf(riddle).find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial);
      expect(riddleBasic).toBeTruthy();
      const riddleMat = riddleBasic!.material as THREE.MeshBasicMaterial;
      expect(riddleMat.vertexColors).toBe(true);
      expect(hasColor(riddleBasic!, 0xe8543e)).toBe(true);
      expect(hasColor(riddleBasic!, 0xffd27a)).toBe(true);
    });

    it('bakes the metro line color into the station sign geometry', () => {
      const g = buildStationSign('#c8402e');
      const meshes = meshesOf(g);
      expect(meshes).toHaveLength(1);
      const mat = meshes[0].material as THREE.MeshLambertMaterial;
      expect(mat.vertexColors).toBe(true);
      expect(hasColor(meshes[0], 0xc8402e)).toBe(true);
      expect(hasColor(meshes[0], 0xffffff)).toBe(true);
    });

    it('returns independent groups when a venue builder is called twice', () => {
      for (const venue of VENUES) {
        const first = venue.build();
        const second = venue.build();
        expect(first, `${venue.name} distinct group`).not.toBe(second);
        const firstMeshes = meshesOf(first);
        const secondMeshes = meshesOf(second);
        expect(firstMeshes.length, `${venue.name} repeat mesh count`).toBe(secondMeshes.length);
        expect(meshStats(first).triangles, `${venue.name} repeat triangles`).toBe(meshStats(second).triangles);
        const firstChildren = new Set(firstMeshes);
        for (const mesh of secondMeshes) expect(firstChildren.has(mesh)).toBe(false);
        const firstGeos = new Set(firstMeshes.map((mesh) => mesh.geometry));
        for (const mesh of secondMeshes) expect(firstGeos.has(mesh.geometry)).toBe(false);
        // Disposing/rescaling one instance must not disturb the other's geometry data.
        second.position.set(40, 0, -25);
        second.scale.setScalar(0.5);
        second.updateMatrixWorld(true);
        const sizeA = new THREE.Box3().setFromObject(first).getSize(new THREE.Vector3());
        expect(sizeA.x).toBeCloseTo(venue.size[0], 1);
        for (const mesh of firstMeshes) {
          expect(mesh.geometry.attributes.position.count).toBeGreaterThan(0);
        }
      }
    });
  });
});
