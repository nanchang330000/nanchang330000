import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { adaptLandmarkModel, batchStaticLandmarkMeshes, bindLandmarkModelHook, LANDMARK_MODEL_FILES, LANDMARK_PRELOAD_RADIUS_M, landmarkModelUrl, loadLandmarkModel, nearbyLandmarkModelIds } from './landmarkModels';
import type { ContentPack } from './contentTypes';

const root = path.resolve(process.cwd(), '..');
const content = JSON.parse(fs.readFileSync(path.join(root, 'content/content.json'), 'utf8')) as ContentPack;

function glbJson(file: string): { doc: Record<string, any>; bytes: number } {
  const data = fs.readFileSync(path.join(process.cwd(), 'public', file));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67);
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(data.length);
  const jsonLen = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a);
  return { doc: JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLen))), bytes: data.length };
}

describe('Blender hero landmark models', () => {
  it('maps every override to a shipped landmark and a compact Draco GLB', () => {
    const landmarkIds = new Set(content.landmarks.map((l) => l.id));
    const entries = Object.entries(LANDMARK_MODEL_FILES);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    for (const [id, file] of entries) {
      expect(landmarkIds.has(id), id).toBe(true);
      const full = path.join(process.cwd(), 'public', file);
      expect(fs.existsSync(full), full).toBe(true);
      const { doc, bytes } = glbJson(file);
      expect(bytes, file).toBeLessThan(4_000_000);
      expect(doc.extensionsUsed).toContain('KHR_draco_mesh_compression');
      expect((doc.images ?? []).length, file).toBeLessThanOrEqual(12);
      expect((doc.textures ?? []).length, file).toBeLessThanOrEqual(12);
      const emptyLeaves = (doc.nodes as Record<string, any>[]).filter(
        (n) => typeof n.mesh !== 'number' && !(Array.isArray(n.children) && n.children.length > 0),
      );
      expect(emptyLeaves, `${file} empty leaf nodes`).toEqual([]);
      expect(doc.materials.length, file).toBeGreaterThanOrEqual(15);
      expect(doc.materials.length, file).toBeLessThanOrEqual(30);
      // Trees use an embedded RGBA foliage atlas with alpha-clipped, double-sided leaf cards.
      const cutoutFoliage = (doc.materials as Record<string, any>[]).filter(
        (m) => m.alphaMode === 'MASK' && m.doubleSided === true && m.pbrMetallicRoughness?.baseColorTexture,
      );
      expect(cutoutFoliage.length, `${file} foliage cutout material`).toBeGreaterThanOrEqual(1);
      let tris = 0;
      for (const mesh of doc.meshes as { primitives: any[] }[]) {
        for (const prim of mesh.primitives) tris += doc.accessors[prim.indices].count / 3;
      }
      // world-space bounds: follow parent translations (the wheel is parented under a pivot node)
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      const nodes = doc.nodes as Record<string, any>[];
      const roots = (doc.scenes[doc.scene ?? 0]?.nodes ?? []) as number[];
      const visit = (idx: number, ox: number, oy: number, oz: number): void => {
        const node = nodes[idx];
        const t = node.translation ?? [0, 0, 0];
        const x = ox + t[0], y = oy + t[1], z = oz + t[2];
        if (typeof node.mesh === 'number') {
          for (const prim of doc.meshes[node.mesh].primitives as any[]) {
            const pos = doc.accessors[prim.attributes.POSITION];
            minX = Math.min(minX, pos.min[0] + x);
            maxX = Math.max(maxX, pos.max[0] + x);
            minY = Math.min(minY, pos.min[1] + y);
            maxY = Math.max(maxY, pos.max[1] + y);
            minZ = Math.min(minZ, pos.min[2] + z);
            maxZ = Math.max(maxZ, pos.max[2] + z);
          }
        }
        for (const child of (node.children ?? []) as number[]) visit(child, x, y, z);
      };
      for (const root of roots) visit(root, 0, 0, 0);
      expect(tris, file).toBeGreaterThan(20_000);
      expect(tris, file).toBeLessThan(400_000);
      if (id === 'lm_tengwangge') {
        expect(maxX - minX).toBeGreaterThan(255);
        expect(maxX - minX).toBeLessThan(285);
        expect(maxY - minY).toBeGreaterThan(55);
        expect(maxY - minY).toBeLessThan(62);
        expect(maxZ - minZ).toBeGreaterThan(590);
        expect(maxZ - minZ).toBeLessThan(630);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_shengjinta') {
        expect(maxX - minX).toBeGreaterThan(48);
        expect(maxX - minX).toBeLessThan(58);
        expect(maxY - minY).toBeGreaterThan(48);
        expect(maxY - minY).toBeLessThan(55);
        expect(maxZ - minZ).toBeGreaterThan(46);
        expect(maxZ - minZ).toBeLessThan(56);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_nc_star') {
        const wheelNode = (doc.nodes as Record<string, any>[]).find((n) => n.name === 'wheel');
        expect(wheelNode, `${file} wheel node`).toBeTruthy();
        if (!wheelNode) throw new Error(`${file} wheel node missing`);
        expect(wheelNode.translation[1]).toBeCloseTo(84.5, 1);
        expect(wheelNode.children.length).toBeGreaterThanOrEqual(4);
        expect(maxX - minX).toBeGreaterThan(145);
        expect(maxX - minX).toBeLessThan(156);
        expect(maxY - minY).toBeGreaterThan(154);
        expect(maxY - minY).toBeLessThan(166);
        expect(maxZ - minZ).toBeGreaterThan(58);
        expect(maxZ - minZ).toBeLessThan(72);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_qiushui_square') {
        const allNodes = doc.nodes as Record<string, any>[];
        const jetsNode = allNodes.find((n) => n.name === 'fountainJets');
        expect(jetsNode, `${file} fountainJets node`).toBeTruthy();
        if (!jetsNode) throw new Error(`${file} fountainJets node missing`);
        expect(jetsNode.children.length).toBeGreaterThanOrEqual(60);
        const mainJet = (jetsNode.children as number[]).map((i) => allNodes[i]).find((n) => n.name === 'mainJet');
        expect(mainJet, `${file} mainJet child`).toBeTruthy();
        if (!mainJet) throw new Error(`${file} mainJet missing`);
        expect(typeof mainJet.mesh).toBe('number');
        expect(mainJet.translation[1]).toBeCloseTo(1.1, 1);
        expect(maxX - minX).toBeGreaterThan(110);
        expect(maxX - minX).toBeLessThan(124);
        expect(maxY - minY).toBeGreaterThan(122);
        expect(maxY - minY).toBeLessThan(134);
        expect(maxZ - minZ).toBeGreaterThan(108);
        expect(maxZ - minZ).toBeLessThan(122);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_youmin_temple') {
        expect(maxX - minX).toBeGreaterThan(48);
        expect(maxX - minX).toBeLessThan(58);
        expect(maxY - minY).toBeGreaterThan(18);
        expect(maxY - minY).toBeLessThan(24);
        expect(maxZ - minZ).toBeGreaterThan(60);
        expect(maxZ - minZ).toBeLessThan(72);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_bayi_square') {
        expect(maxX - minX).toBeGreaterThan(224);
        expect(maxX - minX).toBeLessThan(236);
        expect(maxY - minY).toBeGreaterThan(52);
        expect(maxY - minY).toBeLessThan(56);
        expect(maxZ - minZ).toBeGreaterThan(184);
        expect(maxZ - minZ).toBeLessThan(196);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_bayi_memorial') {
        expect(maxX - minX).toBeGreaterThan(88);
        expect(maxX - minX).toBeLessThan(96);
        expect(maxY - minY).toBeGreaterThan(28);
        expect(maxY - minY).toBeLessThan(34);
        expect(maxZ - minZ).toBeGreaterThan(60);
        expect(maxZ - minZ).toBeLessThan(68);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_zhongshan_arcade') {
        expect(maxX - minX).toBeGreaterThan(106);
        expect(maxX - minX).toBeLessThan(116);
        expect(maxY - minY).toBeGreaterThan(22);
        expect(maxY - minY).toBeLessThan(27);
        expect(maxZ - minZ).toBeGreaterThan(26);
        expect(maxZ - minZ).toBeLessThan(34);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_jx_art_museum') {
        expect(maxX - minX).toBeGreaterThan(90);
        expect(maxX - minX).toBeLessThan(96);
        expect(maxY - minY).toBeGreaterThan(27);
        expect(maxY - minY).toBeLessThan(32);
        expect(maxZ - minZ).toBeGreaterThan(52);
        expect(maxZ - minZ).toBeLessThan(60);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_jx_museum') {
        expect(maxX - minX).toBeGreaterThan(84);
        expect(maxX - minX).toBeLessThan(92);
        expect(maxY - minY).toBeGreaterThan(30);
        expect(maxY - minY).toBeLessThan(36);
        expect(maxZ - minZ).toBeGreaterThan(60);
        expect(maxZ - minZ).toBeLessThan(68);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_greenland_303') {
        expect(maxX - minX).toBeGreaterThan(102);
        expect(maxX - minX).toBeLessThan(110);
        expect(maxY - minY).toBeGreaterThan(300);
        expect(maxY - minY).toBeLessThan(307);
        expect(maxZ - minZ).toBeGreaterThan(54);
        expect(maxZ - minZ).toBeLessThan(62);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_wanshougong') {
        expect(maxX - minX).toBeGreaterThan(92);
        expect(maxX - minX).toBeLessThan(100);
        expect(maxY - minY).toBeGreaterThan(12);
        expect(maxY - minY).toBeLessThan(16);
        expect(maxZ - minZ).toBeGreaterThan(76);
        expect(maxZ - minZ).toBeLessThan(84);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('preserves and clamps PBR materials with shared instances, emissive metadata and double sides', () => {
    const rootGroup = new THREE.Group();
    const src = new THREE.MeshStandardMaterial({
      name: 'roof_green', color: 0x2c7a5c, roughness: 0.12, metalness: 0.95,
      emissive: 0x112233, emissiveIntensity: 1.4, side: THREE.DoubleSide,
    });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), src);
    const b = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), src);
    const noNormals = new THREE.Mesh(new THREE.BufferGeometry(), src);
    noNormals.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    rootGroup.add(a, b, noNormals);
    const adapted = adaptLandmarkModel(rootGroup);
    expect(adapted).toBe(rootGroup);
    const ma = a.material as THREE.MeshStandardMaterial;
    const mb = b.material as THREE.MeshStandardMaterial;
    expect(ma).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(ma).toBe(mb);
    expect(ma.name).toBe('roof_green');
    expect(ma.color.getHex()).toBe(0x2c7a5c);
    expect(ma.roughness).toBeCloseTo(0.25, 6);
    expect(ma.metalness).toBeCloseTo(0.72, 6);
    expect(ma.emissive.getHex()).toBe(0x112233);
    expect(ma.emissiveIntensity).toBeCloseTo(1.4, 6);
    expect(ma.userData.hasEmissive).toBe(true);
    expect(ma.userData.baseEmissiveIntensity).toBeCloseTo(1.4, 6);
    expect(ma.side).toBe(THREE.DoubleSide);
    expect(noNormals.geometry.attributes.normal).toBeTruthy();

    const single = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    const wrapped = adaptLandmarkModel(single);
    expect(wrapped).toBeInstanceOf(THREE.Group);
    expect(wrapped.children).toContain(single);
    expect(single.material).toBeInstanceOf(THREE.MeshStandardMaterial);
  });

  it('preserves glTF alphaMode MASK cutout on foliage cards during adaptation', () => {
    const cutout = new THREE.MeshStandardMaterial({
      name: 'tree_green_light',
      color: 0x4f8849,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cutout);
    const adapted = adaptLandmarkModel(new THREE.Group().add(mesh) as THREE.Group);
    const mat = (adapted.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.alphaTest).toBeCloseTo(0.35, 6);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.transparent).toBe(false);
  });

  it('binds the named wheel node of imported landmark models to runtime hooks', () => {
    const scene = new THREE.Group();
    const base = new THREE.Group();
    base.name = 'base';
    const wheel = new THREE.Group();
    wheel.name = 'wheel';
    scene.add(base, wheel);
    const hooks = bindLandmarkModelHook('lm_nc_star', scene);
    expect(hooks.wheel).toBe(wheel);
    expect(scene.userData.wheel).toBe(wheel);
    expect(bindLandmarkModelHook('lm_nc_star', new THREE.Group())).toEqual({});
    expect(bindLandmarkModelHook('lm_tengwangge', scene)).toEqual({});

    const fountainRoot = new THREE.Group();
    const jets = new THREE.Group();
    jets.name = 'fountainJets';
    const mainJet = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 10, 6));
    mainJet.name = 'mainJet';
    jets.add(mainJet);
    fountainRoot.add(jets);
    const fHooks = bindLandmarkModelHook('lm_qiushui_square', fountainRoot);
    expect(fHooks.fountainJets).toBe(jets);
    expect(fountainRoot.userData.fountainJets).toBe(jets);
    expect(bindLandmarkModelHook('lm_qiushui_square', new THREE.Group())).toEqual({});
  });

  it('returns null for unknown landmark ids without fetching', async () => {
    const loader = {} as Parameters<typeof loadLandmarkModel>[1];
    await expect(loadLandmarkModel('lm_unknown', loader)).resolves.toBeNull();
  });

  it('prefers the per-file SHA-256 hash over world_version for model URLs', () => {
    const file = 'models/lm_tengwangge.glb';
    const url = landmarkModelUrl(file, '/', 'stale_world_version');
    expect(url).toMatch(/^\/models\/lm_tengwangge\.glb\?v=[0-9a-f]{10}$/);
    expect(url).not.toContain('stale_world_version');
    expect(landmarkModelUrl('models/untracked.glb', '/app/', 'v1')).toBe('/app/models/untracked.glb?v=v1');
  });

  it('streams only nearby hero GLBs so the first screen stays under the 3 MB budget', () => {
    const spawn = content.apartments[0].spawn;
    const ids = nearbyLandmarkModelIds(content.landmarks, spawn.x, spawn.z);
    expect(ids).toEqual(['lm_qiushui_square', 'lm_greenland_303']);
    expect(LANDMARK_PRELOAD_RADIUS_M).toBe(1400);
    const bytes = ids.reduce((sum, id) => sum + fs.readFileSync(path.join(process.cwd(), 'public', LANDMARK_MODEL_FILES[id])).length, 0);
    expect(bytes).toBeGreaterThan(0);
    // qiushui_square (225576 B) + greenland_303 (188480 B) = 414056 B (~13.2% of the 3 MB first-screen budget).
    expect(bytes).toBeLessThan(440_000);

    // Teleporting to another landmark requests its own hero asset instead of everything.
    const tengwangge = content.landmarks.find((l) => l.id === 'lm_tengwangge')!;
    const atTengwangge = nearbyLandmarkModelIds(content.landmarks, tengwangge.pos.x, tengwangge.pos.z);
    expect(atTengwangge[0]).toBe('lm_tengwangge');
    expect(atTengwangge).not.toContain('lm_nc_star');
    expect(atTengwangge).not.toContain('lm_shengjinta');

    // Far edges of the city still resolve every override once the player is close to it.
    const loaded = new Set<string>();
    for (const lm of content.landmarks) {
      for (const id of nearbyLandmarkModelIds(content.landmarks, lm.pos.x, lm.pos.z)) loaded.add(id);
    }
    expect([...loaded].sort()).toEqual(Object.keys(LANDMARK_MODEL_FILES).sort());
  });

  it('ignores landmarks without a hero override and sorts ties by id', () => {
    const landmarks = [
      { id: 'lm_tengwangge', pos: { x: 10, z: 0 } },
      { id: 'lm_shengjinta', pos: { x: 0, z: 10 } },
      { id: 'lm_plain', pos: { x: 0, z: 0 } },
    ];
    expect(nearbyLandmarkModelIds(landmarks, 0, 0, 20)).toEqual(['lm_shengjinta', 'lm_tengwangge']);
    expect(nearbyLandmarkModelIds(landmarks, 0, 0, 5)).toEqual([]);
  });

  it('batches static same-material landmark meshes while preserving dynamic hooks', () => {
    const root = new THREE.Group();
    const matA = new THREE.MeshStandardMaterial({ name: 'wall', color: 0xffffff });
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), matA);
    s2.position.set(3, 0, 0);
    const wheel = new THREE.Group();
    wheel.name = 'wheel';
    const w1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA);
    const w2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA);
    wheel.add(w1, w2);
    root.add(s1, s2, wheel);

    batchStaticLandmarkMeshes(root);

    let meshCount = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshCount++; });
    // s1 + s2 merge at the root; w1 + w2 merge inside the spinning wheel hook, which stays attached.
    expect(meshCount).toBe(2);
    expect(wheel.parent).toBe(root);
    expect(wheel.children).toHaveLength(1);
  });

  it('merges compatible solid-color PBR materials via vertex colors while isolating emissive ones', () => {
    const root = new THREE.Group();
    const stoneA = new THREE.MeshStandardMaterial({ name: 'stoneA', color: 0xccaa88, roughness: 0.7, metalness: 0.1 });
    const stoneB = new THREE.MeshStandardMaterial({ name: 'stoneB', color: 0x667788, roughness: 0.7, metalness: 0.1 });
    const lantern = new THREE.MeshStandardMaterial({ name: 'lantern', color: 0xffcc66, emissive: 0xffaa33, emissiveIntensity: 1.0, roughness: 0.7, metalness: 0.1 });
    lantern.userData.hasEmissive = true;
    lantern.userData.baseEmissiveIntensity = 1.0;

    root.add(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stoneA),
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stoneB),
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), lantern),
    );

    batchStaticLandmarkMeshes(root);

    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes).toHaveLength(2);
    const mergedSolid = meshes.find((m) => (m.material as THREE.MeshStandardMaterial).vertexColors);
    expect(mergedSolid).toBeTruthy();
    expect(mergedSolid?.geometry.attributes.color).toBeTruthy();
  });

  it('bakes procedural Lambert and Basic colors into vertex colors while skipping dynamic, individual and array-material meshes', () => {
    const root = new THREE.Group();
    const lamA = new THREE.MeshLambertMaterial({ name: 'lamA', color: 0xcc4422 });
    const lamB = new THREE.MeshLambertMaterial({ name: 'lamB', color: 0x2244cc });
    const basicA = new THREE.MeshBasicMaterial({ name: 'basicA', color: 0xffaa00 });
    const basicB = new THREE.MeshBasicMaterial({ name: 'basicB', color: 0x00aaff });
    const doubleSided = new THREE.MeshLambertMaterial({ color: 0x33aa55, side: THREE.DoubleSide });

    const s1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamA);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamB);
    s2.position.set(2, 0, 0);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), basicA);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), basicB);
    b2.position.set(0, 2, 0);
    const ds = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), doubleSided);

    const individual = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }));
    individual.userData.individual = true;
    const arrayMat = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [lamA, basicA]);

    const wheel = new THREE.Group();
    wheel.name = 'ferrisWheel';
    wheel.userData.dynamic = true;
    const w1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamA);
    const w2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamB);
    wheel.add(w1, w2);

    const jets = new THREE.Group();
    jets.userData.dynamic = true; // dynamic ancestor without a hook name
    const j1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamA);
    const j2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lamB);
    jets.add(j1, j2);

    root.add(s1, s2, b1, b2, ds, individual, arrayMat, wheel, jets);
    batchStaticLandmarkMeshes(root);

    const topMeshes: THREE.Mesh[] = [];
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.parent === root) topMeshes.push(m); });
    // lamA+lamB merged, basicA+basicB merged, doubleSided separate, individual and arrayMat kept.
    expect(topMeshes).toHaveLength(5);
    const lamMerged = topMeshes.find((m) => {
      const mat = m.material as THREE.MeshLambertMaterial;
      return mat instanceof THREE.MeshLambertMaterial && mat.vertexColors && mat.side === THREE.FrontSide;
    });
    expect(lamMerged).toBeTruthy();
    expect(lamMerged!.geometry.attributes.color).toBeTruthy();
    const basicMerged = topMeshes.find((m) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      return mat instanceof THREE.MeshBasicMaterial && mat.vertexColors;
    });
    expect(basicMerged).toBeTruthy();
    expect(basicMerged!.geometry.attributes.color).toBeTruthy();
    expect(topMeshes.some((m) => {
      const mat = m.material as THREE.MeshLambertMaterial;
      return mat instanceof THREE.MeshLambertMaterial && mat.side === THREE.DoubleSide;
    })).toBe(true);
    expect(individual.parent).toBe(root);
    expect(arrayMat.parent).toBe(root);
    expect(Array.isArray(arrayMat.material)).toBe(true);
    expect(wheel.children).toHaveLength(1);
    expect((wheel.children[0] as THREE.Mesh).isMesh).toBe(true);
    expect(jets.children).toEqual([j1, j2]);

    const colors = lamMerged!.geometry.attributes.color;
    let hasRed = false;
    let hasBlue = false;
    for (let i = 0; i < colors.count; i++) {
      const r = colors.getX(i);
      const b = colors.getZ(i);
      if (r > 0.5 && b < 0.2) hasRed = true;
      if (b > 0.5 && r < 0.2) hasBlue = true;
    }
    expect(hasRed).toBe(true);
    expect(hasBlue).toBe(true);
  });

  it('does not dispose shared cached materials or geometry still referenced by a kept mesh', () => {
    const root = new THREE.Group();
    const sharedMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
    sharedMat.userData.shared = true;
    let sharedDisposed = false;
    sharedMat.addEventListener('dispose', () => { sharedDisposed = true; });
    const otherMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    let otherDisposed = false;
    otherMat.addEventListener('dispose', () => { otherDisposed = true; });
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    let sharedGeoDisposed = false;
    sharedGeo.addEventListener('dispose', () => { sharedGeoDisposed = true; });

    const individual = new THREE.Mesh(sharedGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    individual.userData.individual = true;
    const normal = new THREE.Mesh(sharedGeo, sharedMat);
    const second = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), otherMat);
    root.add(individual, normal, second);

    batchStaticLandmarkMeshes(root);

    expect(sharedDisposed).toBe(false);
    expect(sharedGeoDisposed).toBe(false);
    expect(otherDisposed).toBe(true);
    expect(individual.parent).toBe(root);
  });

  it('keeps procedural fallback runtime hooks in landmarks.ts', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/game/landmarks.ts'), 'utf8');
    expect(src).toContain("jets.name = 'fountainJets'");
    expect(src).toContain("mainJet.name = 'mainJet'");
    expect(src).toContain('g.userData.fountainJets = jets');
    expect(src).toContain('g.userData.wheel = wheel');
  });
});
