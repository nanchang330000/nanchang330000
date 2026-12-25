import type { Engine } from '../engine';
import * as THREE from 'three';
import { canStand, isNearRoad } from '../worldMath';

export function addTreeCluster(eng: Engine, cx: number, cz: number, radius: number, count: number, scale: number, withPit = false): void {
    const size = eng.manifest.tile_size_m;
    const { cols, rows } = eng.manifest.grid;
    const spawn = eng.content.apartments[0]?.spawn;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.35;
      const r = radius * (0.88 + 0.12 * (((i * 37) % 10) / 10));
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!canStand(x, z, eng.manifest)) continue;
      if (isNearRoad(x, z, eng.manifest, Math.max(1.0, 0.8 * scale))) continue;
      const onSpawnPlaza = withPit && spawn && x >= spawn.x - 21 && x <= spawn.x + 17 && z >= spawn.z - 22 && z <= spawn.z + 8;
      const col = Math.min(cols - 1, Math.max(0, Math.floor(x / size)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(z / size)));
      const key = `t_${col}_${row}`;
      const list = eng.treeMap.get(key) ?? [];
      list.push({ x, z, s: scale, r: i * 1.3, pit: onSpawnPlaza || undefined });
      eng.treeMap.set(key, list);
    }
  }


export function addMarker(eng: Engine, x: number, z: number, color: number, radius: number): void {
    eng.pendingMarkers.push({ x, z, color, radius });
  }


export function flushMarkers(eng: Engine): void {
    const items = eng.pendingMarkers;
    eng.pendingMarkers = [];
    if (items.length === 0) return;
    // Batch all POI ground markers into 2 instanced meshes (subtle ring + center disc).
    const ringGeo = new THREE.RingGeometry(0.955, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false });
    const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, items.length);

    const discGeo = new THREE.CircleGeometry(0.955, 32);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.04, depthWrite: false });
    const discInst = new THREE.InstancedMesh(discGeo, discMat, items.length);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach((it, i) => {
      const outer = Math.max(2.2, it.radius * 0.92);
      const scale = outer + Math.max(0.22, outer * 0.06);
      dummy.position.set(it.x, 0.09, it.z);
      dummy.scale.set(scale, 1, scale);
      dummy.updateMatrix();
      ringInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(it.x, 0.085, it.z);
      dummy.updateMatrix();
      discInst.setMatrixAt(i, dummy.matrix);
      col.setHex(it.color);
      ringInst.setColorAt(i, col);
      discInst.setColorAt(i, col);
    });
    ringInst.instanceMatrix.needsUpdate = true;
    discInst.instanceMatrix.needsUpdate = true;
    if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
    if (discInst.instanceColor) discInst.instanceColor.needsUpdate = true;
    ringInst.computeBoundingSphere();
    discInst.computeBoundingSphere();
    eng.scene.add(ringInst, discInst);
    eng.markerMeshes.push(ringInst, discInst);
  }

