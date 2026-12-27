import type { Engine } from '../engine';
import * as THREE from 'three';
import { buildColliderIndex } from '../worldMath';
import { treeCollider } from '../collision';
import type { TreeSpot } from '../scenery';
import { paintLanduseTexture, scatterLanduseTrees, type LanduseDoc } from '../landuse';
import { buildSportsCourts } from '../sportsCourts';
import { buildInfillMeshes, generateInfillBuildings, type InfillBuilding } from '../infill';

export function fetchLanduse(eng: Engine): Promise<LanduseDoc | null> {
    if (!eng.landuseDoc) {
      const wv = encodeURIComponent(eng.manifest.world_version || 'dev');
      eng.landuseDoc = fetch(`${import.meta.env.BASE_URL}world/landuse.json?v=${wv}`, { cache: 'force-cache' })
        .then(async (resp) => (resp.ok ? resp.json() as Promise<LanduseDoc> : null))
        .catch(() => null);
    }
    return eng.landuseDoc;
  }


export function computeLanduseSync(eng: Engine, doc: LanduseDoc, existingTrees: TreeSpot[]): { infill: InfillBuilding[]; spots: TreeSpot[] } {
    const infill = generateInfillBuildings(eng.manifest, doc, eng.content);
    const spots = scatterLanduseTrees(eng.manifest, doc, existingTrees, 9800, infill, eng.content.landmarks);
    return { infill, spots };
  }

  /**
   * Infill placement and landuse tree scatter are pure CPU work (~270 ms); run
   * them in a worker so boot and the first playable frame stay responsive.
   */

export async function computeLanduse(eng: Engine, doc: LanduseDoc, existingTrees: TreeSpot[]): Promise<{ infill: InfillBuilding[]; spots: TreeSpot[] }> {
    if (typeof Worker === 'undefined') return eng.computeLanduseSync(doc, existingTrees);
    try {
      return await new Promise<{ infill: InfillBuilding[]; spots: TreeSpot[] }>((resolve, reject) => {
        const worker = new Worker(new URL('../landuseWorker.ts', import.meta.url), { type: 'module' });
        const finish = (err: Error | null, value?: { infill: InfillBuilding[]; spots: TreeSpot[] }): void => {
          worker.terminate();
          if (err) reject(err);
          else resolve(value as { infill: InfillBuilding[]; spots: TreeSpot[] });
        };
        worker.onmessage = (ev: MessageEvent<{ ok: boolean; infill?: InfillBuilding[]; spots?: TreeSpot[]; error?: string }>) => {
          const data = ev.data;
          if (data?.ok && Array.isArray(data.infill) && Array.isArray(data.spots)) {
            finish(null, { infill: data.infill, spots: data.spots });
          } else {
            finish(new Error(data?.error || 'landuse worker failed'));
          }
        };
        worker.onerror = (ev) => finish(new Error(ev.message || 'landuse worker error'));
        worker.postMessage({
          manifest: eng.manifest,
          content: eng.content,
          doc,
          existingTrees,
          maxTrees: 9800,
        });
      });
    } catch {
      return eng.computeLanduseSync(doc, existingTrees);
    }
  }


export async function loadLanduse(eng: Engine): Promise<void> {
    try {
      const doc = await eng.fetchLanduse();
      if (eng.disposed || !doc || !doc.areas || !doc.paths) return;
      // Upgrade the 512 px base map to a crisp 2048 px OSM landuse + paths + building-pad ground map.
      if (eng.groundMat) {
        const oldMap = eng.groundMat.map;
        const tex = paintLanduseTexture(eng.manifest, doc, 2048, eng.content.landmarks.map((l) => ({ x: l.pos.x, z: l.pos.z, radius_m: l.radius_m })));
        tex.anisotropy = eng.maxAnisotropy;
        eng.groundMat.map = tex;
        eng.groundMat.needsUpdate = true;
        oldMap?.dispose();
      }
      // Instantiate 3D basketball courts (hoops/backboards/rims) & soccer pitches (turf/goals) from real OSM pitch data.
      if (!eng.sportsCourtsVisual) {
        const courts = buildSportsCourts(doc);
        if (courts) {
          eng.scene.add(courts.group);
          eng.sportsCourtsVisual = courts;
        }
      }
      const existingTrees = [...eng.treeMap.values()].flat();
      const { infill, spots: rawSpots } = await eng.computeLanduse(doc, existingTrees);
      const qiushui = eng.content.landmarks.find((l) => l.id === 'lm_qiushui_square');
      const spots = qiushui
        ? rawSpots.filter((t) => Math.hypot(t.x - qiushui.pos.x, t.z - qiushui.pos.z) >= 58)
        : rawSpots;
      if (eng.disposed) return;
      // Fill sparse residential/commercial/campus/industrial blocks with low-rise courtyard context buildings.
      if (infill.length > 0 && eng.facadeGeo && eng.facadeMat) {
        const visual = buildInfillMeshes(infill, eng.facadeGeo, eng.facadeMat);
        eng.scene.add(visual.group);
        eng.infillVisual = visual;
        eng.infillBuildingCount = infill.length;
        const cell = 120;
        for (const b of infill) {
          const k = `${Math.floor(b.x / cell)},${Math.floor(b.z / cell)}`;
          let list = eng.infillGrid.get(k);
          if (!list) { list = []; eng.infillGrid.set(k, list); }
          list.push(b);
        }
        eng.settleCollision();
      } else {
        eng.infillBuildingCount = 0;
      }
      // Populate real OSM mapped trees plus deterministic park/woodland groves in 3 instanced draw calls.
      if (eng.treeGeos.length > 0) {
        eng.landuseTreeIndex = buildColliderIndex(spots.map(treeCollider), 32);
        eng.landuseTreeSpots = spots;
        if (spots.length > 0 && !eng.disposed) {
          const variantCount = eng.treeGeos.length;
          const groups: TreeSpot[][] = Array.from({ length: variantCount }, () => []);
          for (const t of spots) {
            const vi = t.v !== undefined ? Math.abs(Math.floor(t.v)) % variantCount : 0;
            groups[vi].push(t);
          }
          const pos = new THREE.Vector3();
          const q = new THREE.Quaternion();
          const e = new THREE.Euler();
          const scale = new THREE.Vector3();
          const mat = new THREE.Matrix4();
          groups.forEach((list, vi) => {
            if (!list.length) return;
            const mesh = new THREE.InstancedMesh(eng.treeGeos[vi], eng.treeMat, list.length);
            list.forEach((t, i) => {
              pos.set(t.x, 0.02, t.z);
              q.setFromEuler(e.set(0, t.r, 0));
              scale.set(t.s, t.s, t.s);
              mat.compose(pos, q, scale);
              mesh.setMatrixAt(i, mat);
            });
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.receiveShadow = true;
            mesh.visible = eng.treesVisible;
            eng.scene.add(mesh);
            eng.landuseTrees.push(mesh);
            const leafGeo = eng.treeLeafGeos[vi];
            if (leafGeo) {
              const leaf = new THREE.InstancedMesh(leafGeo, eng.treeLeafMat, list.length);
              list.forEach((t, i) => {
                pos.set(t.x, 0.02, t.z);
                q.setFromEuler(e.set(0, t.r, 0));
                scale.set(t.s, t.s, t.s);
                mat.compose(pos, q, scale);
                leaf.setMatrixAt(i, mat);
              });
              leaf.instanceMatrix.needsUpdate = true;
              leaf.computeBoundingSphere();
              leaf.receiveShadow = false;
              leaf.visible = eng.treesVisible;
              eng.scene.add(leaf);
              eng.landuseTrees.push(leaf);
            }
          });
        }
      }
    } catch {
      // keep the base zoned ground texture if landuse.json is unavailable
    }
  }

