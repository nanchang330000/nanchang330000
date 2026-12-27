import type { Engine } from '../engine';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { Landmark, TileBuilding, TileDoc } from '../contentTypes';
import { bindLandmarkModelHook, loadLandmarkModel, nearbyLandmarkModelIds } from '../landmarkModels';
import { buildColliderIndex, hash2, isRestorableLocation, type Collider } from '../worldMath';
import { buildingCollider, treeCollider } from '../collision';
import { BUILDING_TINTS, type TreeSpot } from '../scenery';
import { ATMOSPHERE_PRESETS } from '../atmosphere';
import { streetPropCollider, type StreetPropKind, type StreetPropSpot } from '../streetscape';
import { buildShopfronts } from '../shopfronts';
import { type TileVisual } from './types';
import { buildDeferredWorld } from './staticWorld';

export function ensureLandmarkModels(eng: Engine, x: number, z: number): void {
    for (const id of nearbyLandmarkModelIds(eng.content.landmarks, x, z)) {
      if (eng.landmarkModelsRequested.has(id)) continue;
      const lm = eng.content.landmarks.find((l) => l.id === id);
      if (!lm) continue;
      eng.landmarkModelsRequested.add(id);
      void eng.attachLandmarkModel(id, lm);
    }
  }


export async function attachLandmarkModel(eng: Engine, id: string, lm: Landmark): Promise<void> {
    // Deferred far landmarks get their procedural group, colliders and signage right away
    // (e.g. after a map teleport before the post-boot idle pass has run).
    buildDeferredWorld(eng, id);
    try {
      const model = await loadLandmarkModel(id, eng.getGltfLoader(), import.meta.env.BASE_URL, eng.manifest.world_version);
      if (!model || eng.disposed) return;
      model.name = id;
      model.userData.isGlb = true;
      model.position.set(lm.pos.x, 0, lm.pos.z);
      const hooks = bindLandmarkModelHook(id, model);
      if (hooks.wheel) eng.ferrisWheel = hooks.wheel as THREE.Group;
      if (hooks.fountainJets) {
        eng.fountainJets = hooks.fountainJets as THREE.Group;
        hooks.fountainJets.visible = false;
      }
      const current = eng.landmarkGroups.get(id);
      if (current) {
        eng.scene.remove(current);
        eng.disposeObject(current, false);
      }
      const mats = new Set<THREE.MeshStandardMaterial>();
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const transparent = list.some((m) => m.transparent);
        mesh.castShadow = !transparent;
        mesh.receiveShadow = !transparent;
        for (const m of list) {
          if (m instanceof THREE.MeshStandardMaterial) mats.add(m);
        }
      });
      eng.landmarkMats.set(id, Array.from(mats));
      eng.applyLandmarkAtmosphere(id);
      eng.scene.add(model);
      eng.landmarkGroups.set(id, model);
    } catch {
      // keep the procedural landmark if the GLB asset is missing or fails to decode
    }
  }


export function tileKey(eng: Engine, col: number, row: number): string {
return `t_${col}_${row}`; }

export function getGltfLoader(eng: Engine): GLTFLoader {
    if (!eng.gltfLoader) {
      const loader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
      loader.setDRACOLoader(draco);
      eng.dracoLoader = draco;
      eng.gltfLoader = loader;
    }
    return eng.gltfLoader;
  }


export function disposeMaterial(eng: Engine, mat: THREE.Material, disposeTextures: boolean): void {
    // Procedural landmark materials are shared across landmarks via landmarks.ts caches.
    if (mat.userData?.shared) return;
    if (disposeTextures) {
      const rec = mat as unknown as Record<string, { dispose?: () => void } | undefined>;
      for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'bumpMap']) {
        rec[k]?.dispose?.();
      }
    }
    mat.dispose();
  }


export function disposeObject(eng: Engine, obj: THREE.Object3D, disposeTextures = true): void {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((m) => eng.disposeMaterial(m, disposeTextures));
      else if (mat) eng.disposeMaterial(mat, disposeTextures);
    });
  }


/**
 * Warm the HTTP fetches for the 3x3 boot tiles and the landuse overlay. Called at the very
 * start of Engine.start() so downloads run in parallel with the synchronous static-world build.
 */
export function prefetchBootAssets(eng: Engine): void {
  const spawn = eng.manifest.spawn;
  const saved = eng.initialLocation;
  const resume = saved && isRestorableLocation(saved.x, saved.z, eng.manifest) ? saved : null;
  const sx = resume ? resume.x : spawn.x;
  const sz = resume ? resume.z : spawn.z;
  const size = eng.manifest.tile_size_m;
  const { cols, rows } = eng.manifest.grid;
  const pc = Math.min(cols - 1, Math.max(0, Math.floor(sx / size)));
  const pr = Math.min(rows - 1, Math.max(0, Math.floor(sz / size)));
  const wv = encodeURIComponent(eng.manifest.world_version || 'dev');
  const base = import.meta.env.BASE_URL;
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      const c = pc + dc;
      const r = pr + dr;
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const key = `t_${c}_${r}`;
      const info = eng.tileMetaMap.get(key);
      if (!info || eng.tilePrefetch.has(key)) continue;
      const pair = Promise.all([
        fetch(`${base}world/${info.file}?v=${wv}`, { cache: 'force-cache' }),
        info.glb ? fetch(`${base}world/${info.glb}?v=${wv}`, { cache: 'force-cache' }) : Promise.resolve(null),
      ]) as Promise<[Response, Response | null]>;
      pair.catch(() => undefined);
      eng.tilePrefetch.set(key, pair);
    }
  }
  void eng.fetchLanduse();
}

export async function loadTile(eng: Engine, col: number, row: number): Promise<void> {
    const { cols, rows } = eng.manifest.grid;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return;
    const key = eng.tileKey(col, row);
    if (eng.tiles.has(key) || eng.loadingTiles.has(key)) return;
    const info = eng.tileMetaMap.get(key);
    if (!info) return;
    eng.loadingTiles.add(key);
    try {
      const wv = encodeURIComponent(eng.manifest.world_version || 'dev');
      const prefetch = eng.tilePrefetch.get(key);
      eng.tilePrefetch.delete(key);
      let pair: [Response, Response | null] | null = null;
      if (prefetch) {
        try {
          const [r, g] = await prefetch;
          if (r.ok && (!g || g.ok)) pair = [r, g];
        } catch {
          pair = null;
        }
      }
      if (!pair) {
        pair = await Promise.all([
          fetch(`${import.meta.env.BASE_URL}world/${info.file}?v=${wv}`, { cache: 'force-cache' }),
          info.glb ? fetch(`${import.meta.env.BASE_URL}world/${info.glb}?v=${wv}`, { cache: 'force-cache' }) : Promise.resolve(null),
        ]);
      }
      const [res, glbRes] = pair;
      if (!res.ok) throw new Error('tile ' + key);
      const doc = (await res.json()) as TileDoc;
      if (eng.disposed || eng.tiles.has(key)) return;
      const root = new THREE.Group();
      root.name = key;
      let mesh: THREE.InstancedMesh | undefined;
      let gltfObj: THREE.Object3D | undefined;
      let facadeMats: THREE.MeshStandardMaterial[] | undefined;
      let pbrMats: THREE.MeshStandardMaterial[] | undefined;
      let renderedByGltf = false;
      if (glbRes && glbRes.ok) {
        try {
          const buffer = await glbRes.arrayBuffer();
          const gltf = await eng.getGltfLoader().parseAsync(buffer, '');
          gltfObj = gltf.scene;
          const p = ATMOSPHERE_PRESETS[eng.timeOfDay];
          const foundEm = new Set<THREE.MeshStandardMaterial>();
          const foundPbr = new Set<THREE.MeshStandardMaterial>();
          gltfObj.traverse((obj) => {
            const mObj = obj as THREE.Mesh;
            if (!mObj.isMesh) return;
            mObj.castShadow = true;
            mObj.receiveShadow = true;
            const list = Array.isArray(mObj.material) ? mObj.material : [mObj.material];
            for (const m of list) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.envMapIntensity = 0.45;
                for (const tex of [m.map, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap]) {
                  if (tex && tex.anisotropy !== eng.maxAnisotropy) {
                    tex.anisotropy = eng.maxAnisotropy;
                    tex.needsUpdate = true;
                  }
                }
                foundPbr.add(m);
                if (m.emissiveMap) {
                  m.emissiveIntensity = p.buildingEmissive;
                  foundEm.add(m);
                }
              }
            }
          });
          if (foundEm.size) facadeMats = Array.from(foundEm);
          if (foundPbr.size) pbrMats = Array.from(foundPbr);
          root.add(gltfObj);
          renderedByGltf = true;
        } catch {
          renderedByGltf = false;
        }
      }
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const pos = new THREE.Vector3();
      const scale = new THREE.Vector3();
      const color = new THREE.Color();
      if (!renderedByGltf && doc.buildings.length > 0) {
        // fallback when the GLB is missing or fails to parse
        const count = doc.buildings.length;
        mesh = new THREE.InstancedMesh(eng.facadeGeo, eng.facadeMat, count);
        doc.buildings.forEach((b, i) => {
          pos.set(b.x, b.h / 2, b.z);
          q.setFromEuler(e.set(0, b.yaw ?? 0, 0));
          scale.set(b.w, b.h, b.d);
          m.compose(pos, q, scale);
          mesh!.setMatrixAt(i, m);
          const idx = Math.floor(hash2(b.x, b.z) * BUILDING_TINTS.length) % BUILDING_TINTS.length;
          color.setHex(BUILDING_TINTS[idx]);
          mesh!.setColorAt(i, color);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        root.add(mesh);
      }

      let trees: THREE.InstancedMesh[] | undefined;
      const spots = (eng.treeMap.get(key) ?? []).filter((t) => !doc.buildings.some((b) => treeHitsBuilding(t, b)));
      if (spots.length > 0 && eng.treeGeos.length > 0) {
        const variantCount = eng.treeGeos.length;
        const groups: TreeSpot[][] = Array.from({ length: variantCount }, () => []);
        for (const t of spots) {
          const vi = t.v !== undefined
            ? Math.abs(Math.floor(t.v)) % variantCount
            : Math.floor(hash2(t.x, t.z) * variantCount) % variantCount;
          groups[vi].push(t);
        }
        trees = [];
        groups.forEach((list, vi) => {
          if (!list.length) return;
          const mesh = new THREE.InstancedMesh(eng.treeGeos[vi], eng.treeMat, list.length);
          list.forEach((t, i) => {
            pos.set(t.x, t.y ?? (t.pit ? 0.14 : 0.02), t.z);
            q.setFromEuler(e.set(0, t.r, 0));
            scale.set(t.s, t.s, t.s);
            m.compose(pos, q, scale);
            mesh.setMatrixAt(i, m);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.visible = eng.treesVisible;
          root.add(mesh);
          trees!.push(mesh);
          const leafGeo = eng.treeLeafGeos[vi];
          if (leafGeo) {
            const leaf = new THREE.InstancedMesh(leafGeo, eng.treeLeafMat, list.length);
            list.forEach((t, i) => {
              pos.set(t.x, t.y ?? (t.pit ? 0.14 : 0.02), t.z);
              q.setFromEuler(e.set(0, t.r, 0));
              scale.set(t.s, t.s, t.s);
              m.compose(pos, q, scale);
              leaf.setMatrixAt(i, m);
            });
            leaf.instanceMatrix.needsUpdate = true;
            leaf.computeBoundingSphere();
            leaf.castShadow = true;
            leaf.receiveShadow = false;
            if (eng.treeLeafDepthMat) leaf.customDepthMaterial = eng.treeLeafDepthMat;
            leaf.visible = eng.treesVisible;
            root.add(leaf);
            trees!.push(leaf);
          }
        });
      }
      let treePits: THREE.InstancedMesh | undefined;
      const pitSpots = spots.filter((t) => t.pit);
      if (pitSpots.length > 0) {
        treePits = new THREE.InstancedMesh(eng.treePitGeo, eng.streetMat, pitSpots.length);
        pitSpots.forEach((t, i) => {
          pos.set(t.x, 0.118, t.z);
          q.setFromEuler(e.set(0, t.r, 0));
          scale.set(t.s, t.s, t.s);
          m.compose(pos, q, scale);
          treePits!.setMatrixAt(i, m);
        });
        treePits.instanceMatrix.needsUpdate = true;
        treePits.computeBoundingSphere();
        treePits.visible = eng.treesVisible;
        root.add(treePits);
      }
      let lamps: TileVisual['lamps'];
      const lampSpots = (eng.lampMap.get(key) ?? []).filter((l) => !doc.buildings.some((b) => spotHitsBuilding(l.x, l.z, 0.6, b)));
      if (lampSpots.length > 0) {
        const pole = new THREE.InstancedMesh(eng.lampGeo, eng.lampMat, lampSpots.length);
        const pool = new THREE.InstancedMesh(eng.lampPoolGeo, eng.lampPoolMat, lampSpots.length);
        const glowPos = new Float32Array(lampSpots.length * 3);
        lampSpots.forEach((l, i) => {
          pos.set(l.x, 0.118, l.z);
          q.setFromEuler(e.set(0, l.yaw, 0));
          scale.set(l.s, l.s, l.s);
          m.compose(pos, q, scale);
          pole.setMatrixAt(i, m);
          const gx = l.x + Math.cos(l.yaw) * 1.2 * l.s;
          const gz = l.z - Math.sin(l.yaw) * 1.2 * l.s;
          glowPos[i * 3] = gx;
          glowPos[i * 3 + 1] = 0.118 + 5.95 * l.s;
          glowPos[i * 3 + 2] = gz;
          pos.set(gx, 0.128, gz);
          q.identity();
          scale.set(l.s, 1, l.s);
          m.compose(pos, q, scale);
          pool.setMatrixAt(i, m);
        });
        pole.instanceMatrix.needsUpdate = true;
        pole.computeBoundingSphere();
        pole.castShadow = true;
        pool.instanceMatrix.needsUpdate = true;
        pool.computeBoundingSphere();
        pool.renderOrder = 1;
        const glowGeo = new THREE.BufferGeometry();
        glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
        const glow = new THREE.Points(glowGeo, eng.lampGlowMat);
        root.add(pole, glow, pool);
        lamps = { pole, glow, pool, spots: lampSpots };
      }
      let propsVisual: TileVisual['props'];
      const propSpots = (eng.propMap.get(key) ?? []).filter((p) => !doc.buildings.some((b) => spotHitsBuilding(p.x, p.z, 0.85, b)));
      if (propSpots.length > 0) {
        const meshes: THREE.InstancedMesh[] = [];
        const byKind: Record<StreetPropKind, StreetPropSpot[]> = { bench: [], planter: [], bin: [] };
        for (const p of propSpots) byKind[p.kind].push(p);
        (Object.keys(byKind) as StreetPropKind[]).forEach((kind) => {
          const list = byKind[kind];
          if (!list.length) return;
          const mesh = new THREE.InstancedMesh(eng.propGeos[kind], eng.streetMat, list.length);
          list.forEach((p, i) => {
            pos.set(p.x, eng.elevationAt(p.x, p.z, 0).y, p.z);
            q.setFromEuler(e.set(0, p.yaw, 0));
            scale.set(1, 1, 1);
            m.compose(pos, q, scale);
            mesh.setMatrixAt(i, m);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          root.add(mesh);
          meshes.push(mesh);
        });
        propsVisual = { meshes, spots: propSpots };
      }
      let shopfronts: THREE.Mesh | undefined;
      if (eng.roadIndex) {
        const signGeo = buildShopfronts(doc.buildings, eng.roadIndex);
        if (signGeo) {
          shopfronts = new THREE.Mesh(signGeo, eng.shopfrontMat);
          root.add(shopfronts);
        }
      }
      const tileColliders: Collider[] = doc.buildings.map(buildingCollider);
      for (const tr of spots) tileColliders.push(treeCollider(tr));
      for (const lp of lampSpots) tileColliders.push({ shape: 'circle', x: lp.x, z: lp.z, r: 0.2, h: 5.6 });
      for (const sp of propSpots) tileColliders.push(streetPropCollider(sp));
      const colliderIndex = buildColliderIndex(tileColliders, 32);
      // parseAsync and the instancing work above span multiple awaits; the engine may have
      // been disposed while they ran, so release the freshly built root instead of leaking it.
      if (eng.disposed) {
        mesh?.dispose();
        if (gltfObj) eng.disposeObject(gltfObj);
        trees?.forEach((m) => m.dispose());
        treePits?.dispose();
        propsVisual?.meshes.forEach((m) => m.dispose());
        lamps?.pole.dispose();
        lamps?.glow.geometry.dispose();
        lamps?.pool.dispose();
        shopfronts?.geometry.dispose();
        return;
      }
      eng.scene.add(root);
      eng.tiles.set(key, { root, mesh, gltf: gltfObj, facadeMats, pbrMats, trees, treePits, lamps, props: propsVisual, shopfronts, buildings: doc.buildings, colliderIndex });
      eng.noteBootTile(key);
    } catch {
      // tile fetch failure leaves the tile empty; the next stream tick retries
    } finally {
      eng.loadingTiles.delete(key);
    }
  }


export function updateStreaming(eng: Engine, now: number, force = false): void {
    // during boot only the 3x3 core tiles are requested, so they don't compete for bandwidth
    if (!eng.booted) return;
    if (!force && now - eng.streamAt < 300) return;
    eng.streamAt = now;
    const size = eng.manifest.tile_size_m;
    const pc = Math.floor(eng.pos.x / size);
    const pr = Math.floor(eng.pos.z / size);
    const loadR = 2;
    const keepR = 3;
    // Queue missing tiles nearest-first and cap concurrent fetches to keep frame pacing smooth.
    const want: { c: number; r: number; d: number }[] = [];
    for (let dc = -loadR; dc <= loadR; dc++) {
      for (let dr = -loadR; dr <= loadR; dr++) {
        const c = pc + dc;
        const r = pr + dr;
        const k = eng.tileKey(c, r);
        if (!eng.tiles.has(k) && !eng.loadingTiles.has(k) && eng.tileMetaMap.has(k)) {
          want.push({ c, r, d: dc * dc + dr * dr });
        }
      }
    }
    want.sort((a, b) => a.d - b.d);
    const maxConcurrent = 6;
    for (const item of want) {
      if (eng.loadingTiles.size >= maxConcurrent) break;
      void eng.loadTile(item.c, item.r);
    }
    for (const [key, visual] of eng.tiles) {
      const [, c, r] = key.split('_');
      const col = Number(c);
      const row = Number(r);
      if (Math.abs(col - pc) > keepR || Math.abs(row - pr) > keepR) {
        eng.scene.remove(visual.root);
        visual.mesh?.dispose();
        if (visual.gltf) eng.disposeObject(visual.gltf);
        visual.trees?.forEach((m) => m.dispose());
        visual.treePits?.dispose();
        visual.props?.meshes.forEach((m) => m.dispose());
        visual.lamps?.pole.dispose();
        visual.lamps?.glow.geometry.dispose();
        visual.lamps?.pool.dispose();
        visual.shopfronts?.geometry.dispose();
        eng.tiles.delete(key);
      }
    }
  }


export function prewarm(eng: Engine): void {
    const size = eng.manifest.tile_size_m;
    const { cols, rows } = eng.manifest.grid;
    const pc = Math.min(cols - 1, Math.max(0, Math.floor(eng.pos.x / size)));
    const pr = Math.min(rows - 1, Math.max(0, Math.floor(eng.pos.z / size)));
    // the first screen waits for the 3x3 tiles around the player and reports real progress
    eng.bootTargets = new Set<string>();
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const c = pc + dc;
        const r = pr + dr;
        if (c >= 0 && r >= 0 && c < cols && r < rows) eng.bootTargets.add(eng.tileKey(c, r));
      }
    }
    eng.bootLoaded = new Set();
    eng.bootStartedAt = performance.now();
    eng.cb.onBootProgress?.(0, eng.bootTargets.size);
    for (const key of eng.bootTargets) {
      const [, c, r] = key.split('_');
      void eng.loadTile(Number(c), Number(r));
    }
    const spawnKey = eng.tileKey(pc, pr);
    const check = () => {
      if (eng.disposed || eng.booted || eng.bootFinishing) return;
      const total = eng.bootTargets?.size ?? 0;
      const loaded = eng.bootLoaded.size;
      if (loaded >= total) {
        eng.bootFinishing = true;
        eng.cb.onBootProgress?.(total, total);
        eng.finishBoot();
        return;
      }
      // never trap the player behind the splash if one tile keeps failing
      if (performance.now() - eng.bootStartedAt > 12000 && eng.tiles.has(spawnKey)) {
        eng.bootFinishing = true;
        eng.cb.onBootProgress?.(total, total);
        eng.finishBoot();
        return;
      }
      setTimeout(check, 60);
    };
    setTimeout(check, 40);
  }


export function noteBootTile(eng: Engine, key: string): void {
    if (!eng.bootTargets || eng.booted || !eng.bootTargets.has(key) || eng.bootLoaded.has(key)) return;
    eng.bootLoaded.add(key);
    eng.cb.onBootProgress?.(eng.bootLoaded.size, eng.bootTargets.size);
  }


export function finishBoot(eng: Engine): void {
    if (eng.booted || eng.disposed) return;
    eng.booted = true;
    eng.updateStreaming(performance.now(), true);
    eng.cb.onBootReady(Math.round(performance.now()));
    // Heavy optional work runs after the first interactive frame: the VRM avatar upgrade
    // (10 MB download + parse) and the bloom shader pre-compile would otherwise delay the
    // character appearing. The procedural avatar is already visible at this point.
    const idle = (fn: () => void, timeout: number, fallbackMs: number): void => {
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') ric(() => { if (!eng.disposed) fn(); }, { timeout });
      else setTimeout(() => { if (!eng.disposed) fn(); }, fallbackMs);
    };
    setTimeout(() => idle(() => eng.buildDeferredWorld(), 900, 200), 80);
    setTimeout(() => idle(() => eng.enableVrmAvatar(), 1800, 900), 350);
    setTimeout(() => idle(() => { if (eng.postFx && !eng.shouldUseBloom()) eng.warmPostFxShaders(); }, 1500, 700), 250);
  }

  // ---------- interactions ----------


function spotHitsBuilding(x: number, z: number, pad: number, b: TileBuilding): boolean {
  const yaw = b.yaw ?? 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const dx = x - b.x;
  const dz = z - b.z;
  if (Math.abs(dx) > Math.hypot(b.w, b.d) / 2 + 3 || Math.abs(dz) > Math.hypot(b.w, b.d) / 2 + 3) return false;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < b.w / 2 + pad && Math.abs(lz) < b.d / 2 + pad;
}

function treeHitsBuilding(t: TreeSpot, b: TileBuilding): boolean {
  return spotHitsBuilding(t.x, t.z, 1.4, b);
}
