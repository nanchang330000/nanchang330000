import type { Engine } from '../engine';
import * as THREE from 'three';
import { disposeEnvironments } from './atmosphere';

export function dispose(eng: Engine): void {
    eng.disposed = true;
    cancelAnimationFrame(eng.raf);
    if (eng.discoveryToastTimer) clearTimeout(eng.discoveryToastTimer);
    eng.unbindInput();
    eng.presence?.close();
    eng.presence = null;
    for (const tile of eng.tiles.values()) {
      eng.scene.remove(tile.root);
      tile.mesh?.dispose();
      if (tile.gltf) eng.disposeObject(tile.gltf);
      tile.trees?.forEach((m) => m.dispose());
      tile.treePits?.dispose();
      tile.props?.meshes.forEach((m) => m.dispose());
      tile.lamps?.pole.dispose();
      tile.lamps?.glow.geometry.dispose();
      tile.lamps?.pool.dispose();
      tile.shopfronts?.geometry.dispose();
    }
    eng.tiles.clear();
    for (const group of eng.landmarkGroups.values()) {
      eng.scene.remove(group);
      eng.disposeObject(group, Boolean(group.userData.isGlb));
    }
    eng.landmarkGroups.clear();
    eng.landmarkMats.clear();
    for (const vis of eng.peerVisuals.values()) {
      eng.scene.remove(vis.root);
      vis.avatar?.dispose();
      if (vis.vehicle) eng.disposeObject(vis.vehicle);
    }
    eng.peerVisuals.clear();
    eng.peers.clear();
    eng.avatar?.dispose();
    eng.avatar = null;
    if (eng.vehicleMesh) {
      eng.scene.remove(eng.vehicleMesh);
      eng.disposeObject(eng.vehicleMesh);
      eng.vehicleMesh = null;
      eng.vehicleNightRig = null;
      eng.vehicleHeadlight = null;
    }
    if (eng.cockpitMesh) {
      eng.camera.remove(eng.cockpitMesh);
      eng.disposeObject(eng.cockpitMesh);
      eng.cockpitMesh = null;
    }
    eng.dracoLoader?.dispose();
    eng.dracoLoader = null;
    eng.gltfLoader = null;
    for (const m of eng.landuseTrees) {
      eng.scene.remove(m);
      m.dispose();
    }
    eng.landuseTrees = [];
    if (eng.infillVisual) {
      eng.scene.remove(eng.infillVisual.group);
      eng.infillVisual.dispose();
      eng.infillVisual = null;
    }
    if (eng.sportsCourtsVisual) {
      eng.scene.remove(eng.sportsCourtsVisual.group);
      eng.sportsCourtsVisual.dispose();
      eng.sportsCourtsVisual = null;
    }
    eng.infillGrid.clear();
    eng.infillBuildingCount = 0;
    if (eng.riverLife) {
      eng.scene.remove(eng.riverLife.group);
      eng.riverLife.dispose();
      eng.riverLife = null;
    }
    if (eng.riverfrontVisual) {
      eng.scene.remove(eng.riverfrontVisual.group);
      eng.riverfrontVisual.dispose();
      eng.riverfrontVisual = null;
    }
    if (eng.cityWalkers) {
      eng.scene.remove(eng.cityWalkers.group);
      eng.cityWalkers.dispose();
      eng.cityWalkers = null;
    }
    if (eng.cityTraffic) {
      eng.scene.remove(eng.cityTraffic.group);
      eng.cityTraffic.dispose();
      eng.cityTraffic = null;
    }
    if (eng.citySignals) {
      eng.scene.remove(eng.citySignals.group);
      eng.citySignals.dispose();
      eng.citySignals = null;
    }
    if (eng.skyDecor) {
      eng.scene.remove(eng.skyDecor.group);
      eng.skyDecor.dispose();
      eng.skyDecor = null;
    }
    if (eng.sky) {
      eng.scene.remove(eng.sky);
      eng.disposeObject(eng.sky);
      eng.sky = null;
    }
    if (eng.hills) {
      eng.scene.remove(eng.hills);
      eng.disposeObject(eng.hills);
      eng.hills = null;
    }
    if (eng.fireworksGroup) {
      eng.scene.remove(eng.fireworksGroup);
      // Fireworks are THREE.Points, which disposeObject's Mesh traversal skips.
      const burstMaps = new Set<THREE.Texture>();
      for (const burst of eng.fireworksBursts) {
        burst.points.geometry.dispose();
        if (burst.mat.map) burstMaps.add(burst.mat.map);
        burst.mat.dispose();
      }
      burstMaps.forEach((map) => map.dispose());
      eng.fireworksBursts = [];
      eng.fireworksGroup = null;
    }
    if (eng.viaductBuild) {
      eng.viaductBuild.deck.dispose();
      eng.viaductBuild.structure.dispose();
      eng.viaductBuild.markings?.dispose();
      eng.viaductBuild = null;
    }
    const roadAsphalt = eng.roadMats.arterial?.map ?? null;
    for (const mat of Object.values(eng.roadMats)) mat?.dispose();
    eng.roadMats = {};
    roadAsphalt?.dispose();
    if (eng.riverReflections) {
      eng.scene.remove(eng.riverReflections.group);
      eng.riverReflections.dispose();
      eng.riverReflections = null;
    }
    if (eng.navRibbon) {
      eng.scene.remove(eng.navRibbon);
      eng.navRibbon.geometry.dispose();
      eng.navRibbonMat?.dispose();
      eng.navRibbon = null;
      eng.navRibbonMat = null;
    }
    if (eng.navChevrons) {
      eng.scene.remove(eng.navChevrons);
      eng.navChevrons.geometry.dispose();
      (eng.navChevrons.material as THREE.Material).dispose();
      eng.navChevrons = null;
      eng.navChevronItems.length = 0;
    }
    if (eng.tpFx) {
      eng.scene.remove(eng.tpFx.group);
      eng.tpFx.dispose();
      eng.tpFx = null;
    }
    eng.tpPending = null;
    for (const m of eng.markerMeshes) {
      eng.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    eng.markerMeshes = [];
    eng.postFx?.dispose();
    eng.postFx = null;
    eng.postFxSizedForBloom = false;
    disposeEnvironments(eng);
    eng.envTex = null;
    eng.scene.environment = null;
    eng.facadeGeo?.dispose();
    if (eng.facadeMat) {
      eng.facadeMat.map?.dispose();
      eng.facadeMat.emissiveMap?.dispose();
      eng.facadeMat.dispose();
    }
    eng.treeGeos.forEach((g) => g.dispose());
    eng.treeGeos = [];
    eng.treeLeafGeos.forEach((g) => g.dispose());
    eng.treeLeafGeos = [];
    eng.treeAtlas?.dispose();
    eng.treeAtlas = null;
    eng.treeMat?.dispose();
    eng.treeLeafMat?.dispose();
    eng.treeLeafDepthMat?.dispose();
    eng.treeLeafDepthMat = null;
    eng.lampGeo?.dispose();
    eng.lampMat?.dispose();
    eng.lampGlowMat?.dispose();
    eng.lampPoolGeo?.dispose();
    eng.lampPoolMat?.dispose();
    eng.lampPoolTex?.dispose();
    eng.lampPoolTex = null;
    eng.streetMat?.dispose();
    eng.treePitGeo?.dispose();
    if (eng.propGeos) Object.values(eng.propGeos).forEach((g) => g.dispose());
    eng.shopfrontMat?.dispose();
    eng.waterLook?.dispose();
    eng.waterLook = null;
    eng.groundDetailTex?.dispose();
    eng.groundDetailTex = null;
    eng.beacon?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    eng.groundMat?.map?.dispose();
    eng.groundMat?.dispose();
    eng.groundMat = null;
    (eng.renderer as unknown as { dispose?: () => void }).dispose?.();
  }

