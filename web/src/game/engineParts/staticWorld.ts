import type { Engine } from '../engine';
import * as THREE from 'three';
import { buildCruiseDock, buildFishingSpot, buildLandmark, buildNightMarket, buildRiddleStand, buildStall, buildStationSign } from '../landmarks';
import { buildBridge, bridgeColliders } from '../bridges';
import { buildGreenery, buildLawnPlants } from '../greenery';
import { buildColliderIndex, isRestorableLocation, spanX, spanZ } from '../worldMath';
import { landmarkCameraColliders, landmarkColliders, landmarkInteractRadius, landmarkSurfaces, propColliders } from '../collision';
import { collectJournalSpots } from '../journal';
import { createTeleportFx } from '../teleportFx';
import { buildRiverReflections, createFacadeEmissiveTexture, createFacadeTexture, createGroundDetailTexture, createSky, createTreeAtlasTexture, createWaterLook, createZoneGroundTexture, makeFacadeGeometry, makeTreeGeometries, makeTreeLeafGeometries, scatterTrees } from '../scenery';
import { ATMOSPHERE_PRESETS, buildHorizonHills, buildSkyDecor } from '../atmosphere';
import { buildRoadRibbons, buildRoadSurfaces, buildSurfaceHeightSampler, createAsphaltTexture, createLampGlowTexture, makeLampPoleGeometry, makeStreetPropGeometries, makeTreePitGeometry, scatterLamps, scatterStreetProps } from '../streetscape';
import { buildRoadIndex } from '../shopfronts';
import { buildViaducts } from '../viaducts';
import { buildApartmentSite } from '../residential';
import { resolveHomeApartment } from '../apartments';
import { buildRiverLife } from '../riverLife';
import { buildRiverfrontDetails } from '../riverfront';
import { buildCityWalkers } from '../cityLife';
import { buildCityTraffic } from '../traffic';
import { buildTrafficSignalSystem } from '../trafficSignals';
import { buildLandmarkSignage } from '../landmarkSignage';
import { staticSeatSpots } from '../seating';
import type { Landmark } from '../contentTypes';

/** Distance from the landing spot within which procedural landmarks are built before the first frame. */
const IMMEDIATE_LANDMARK_RANGE = 800;

function addLandmarkVisual(eng: Engine, lm: Landmark): void {
    if (!eng.landmarkGroups.has(lm.id)) {
      const group = buildLandmark(lm.id);
      if (group) {
        group.position.set(lm.pos.x, 0, lm.pos.z);
        eng.scene.add(group);
        eng.landmarkGroups.set(lm.id, group);
        if (lm.id === 'lm_qiushui_square') {
          const jets = group.userData.fountainJets as THREE.Group | undefined;
          if (jets) { eng.fountainJets = jets; jets.visible = false; }
        }
        if (lm.id === 'lm_nc_star') {
          const wheel = group.userData.wheel as THREE.Group | undefined;
          if (wheel) eng.ferrisWheel = wheel;
        }
      }
    }
    eng.staticColliders.push(...landmarkColliders(lm.id, lm.pos.x, lm.pos.z), ...landmarkCameraColliders(lm.id, lm.pos.x, lm.pos.z));
    const signage = buildLandmarkSignage(lm.id);
    if (signage) {
      signage.position.set(lm.pos.x, 0, lm.pos.z);
      eng.scene.add(signage);
    }
}

/**
 * Finish non-critical world dressing after the first interactive frame: lawn flower beds and
 * the procedural landmark groups far from the landing spot (those stream in as GLBs when the
 * player approaches; this keeps the boot splash short). Safe to call with a single landmark id
 * when a far landmark's GLB arrives before the idle pass.
 */
export function buildDeferredWorld(eng: Engine, onlyLandmarkId?: string): void {
    if (!onlyLandmarkId && !eng.greeneryPlantsAdded) {
      eng.greeneryPlantsAdded = true;
      const plants = new THREE.Mesh(buildLawnPlants(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      plants.name = 'lawn_plants';
      plants.receiveShadow = true;
      plants.castShadow = true;
      eng.scene.add(plants);
    }
    let collidersAdded = false;
    for (const lm of eng.deferredLandmarks) {
      if (onlyLandmarkId && lm.id !== onlyLandmarkId) continue;
      if (eng.landmarkVisualsBuilt.has(lm.id)) continue;
      eng.landmarkVisualsBuilt.add(lm.id);
      addLandmarkVisual(eng, lm);
      collidersAdded = true;
    }
    if (!onlyLandmarkId) eng.deferredLandmarks = [];
    if (collidersAdded && eng.staticColliderIndex) eng.staticColliderIndex = buildColliderIndex(eng.staticColliders, 32);
}

export function buildStaticWorld(eng: Engine): void {
    const sx = spanX(eng.manifest);
    const sz = spanZ(eng.manifest);
    const savedLoc = eng.initialLocation;
    const resume = savedLoc && isRestorableLocation(savedLoc.x, savedLoc.z, eng.manifest) ? savedLoc : null;
    const bootX = resume ? resume.x : eng.manifest.spawn.x;
    const bootZ = resume ? resume.z : eng.manifest.spawn.z;

    // sky dome, clouds/stars/moon, horizon hills and zoned ground plane
    eng.sky = createSky();
    eng.scene.add(eng.sky);
    eng.skyDecor = buildSkyDecor();
    eng.scene.add(eng.skyDecor.group);
    eng.hills = buildHorizonHills(0, 0);
    eng.scene.add(eng.hills);
    eng.tpFx = createTeleportFx();
    eng.scene.add(eng.tpFx.group);
    eng.elevationSites = eng.content.landmarks
      .map((lm) => ({ x: lm.pos.x, z: lm.pos.z, surfaces: landmarkSurfaces(lm.id) }))
      .filter((site) => site.surfaces.length > 0);

    const groundTex = createZoneGroundTexture(eng.manifest);
    const detailTex = createGroundDetailTexture();
    eng.groundDetailTex = detailTex;
    eng.groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      color: ATMOSPHERE_PRESETS.day.groundTint,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    const groundNightUniform = { value: 0 };
    eng.groundNightUniform = groundNightUniform;
    eng.groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDetailMap = { value: detailTex };
      shader.uniforms.uGroundNight = groundNightUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorldPos;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uDetailMap;\nuniform float uGroundNight;\nvarying vec3 vGroundWorldPos;')
        .replace(
          '#include <map_fragment>',
          [
            '#include <map_fragment>',
            'float gFine = texture2D(uDetailMap, vGroundWorldPos.xz * 0.42).r;',
            'float gDetail = texture2D(uDetailMap, vGroundWorldPos.xz * 0.09).r;',
            'float gMacro = texture2D(uDetailMap, vGroundWorldPos.xz * 0.017).r;',
            'diffuseColor.rgb *= mix(0.74, 1.16, gFine * 0.30 + gDetail * 0.42 + gMacro * 0.28);',
            // World-space running-bond stone paving (2.2 m x 1.1 m slabs) with anti-aliased joints,
            // per-slab tone variation and a fade where slabs shrink below a few pixels. Masked off
            // green fills (parks, riverbank belts) so painted greenery keeps its grass look.
            'vec2 gTile = vGroundWorldPos.xz / vec2(2.2, 1.1);',
            'float gRow = floor(gTile.y);',
            'gTile.x += fract(gRow * 0.5);',
            'vec2 gEdge = abs(fract(gTile - 0.5) - 0.5);',
            'vec2 gW = fwidth(gTile);',
            'vec2 gPix = gEdge / max(gW, vec2(1e-5));',
            'float gJoint = 1.0 - clamp(min(gPix.x, gPix.y), 0.0, 1.0);',
            'float gFade = clamp(1.0 - max(gW.x, gW.y) * mix(1.4, 0.85, uGroundNight), 0.0, 1.0);',
            // Classify grass from the raw ground map texel rather than the tinted diffuseColor:
            // the night groundTint is bluish (g > r), which previously masked paving off entirely at night.
            'vec3 gMapCol = texture2D(map, vMapUv).rgb;',
            'float gGreen = smoothstep(0.012, 0.075, gMapCol.g - gMapCol.r);',
            'float gPaved = (1.0 - gGreen) * gFade;',
            'float gRnd = fract(sin(dot(floor(gTile), vec2(127.1, 311.7))) * 43758.5453);',
            // Moonlit paving: at night boost per-slab tone variation, deepen joints and add a
            // faint cool lift so unlit plazas keep readable stone texture instead of flat navy.
            'diffuseColor.rgb *= 1.0 + (gRnd - 0.5) * mix(0.06, 0.22, uGroundNight) * gPaved;',
            'diffuseColor.rgb *= 1.0 - gJoint * mix(0.17, 0.36, uGroundNight) * gPaved;',
            'diffuseColor.rgb *= 1.0 + 0.34 * uGroundNight * gPaved;',
            'diffuseColor.rgb += vec3(0.030, 0.046, 0.080) * uGroundNight * gPaved;',
          ].join('\n'),
        );
    };
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      eng.groundMat,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(sx / 2, -0.14, sz / 2);
    ground.receiveShadow = true;
    eng.scene.add(ground);

    eng.bakeEnvironment();
    const dayP = ATMOSPHERE_PRESETS.day;
    eng.hemiLight = new THREE.HemisphereLight(dayP.hemiSky, dayP.hemiGround, dayP.hemiIntensity);
    eng.scene.add(eng.hemiLight);
    const sun = new THREE.DirectionalLight(dayP.sunColor, dayP.sunIntensity);
    sun.position.set(2029 + dayP.sunOffset[0], dayP.sunOffset[1], 2229 + dayP.sunOffset[2]);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 650;
    const sExt = 52;
    sun.shadow.camera.left = -sExt;
    sun.shadow.camera.right = sExt;
    sun.shadow.camera.top = sExt;
    sun.shadow.camera.bottom = -sExt;
    sun.shadow.bias = -0.00028;
    sun.shadow.normalBias = 0.020;
    eng.scene.add(sun);
    eng.scene.add(sun.target);
    eng.sunLight = sun;
    const fill = new THREE.DirectionalLight(dayP.fillColor, dayP.fillIntensity);
    fill.position.set(-1800, 1400, 4200);
    eng.scene.add(fill);
    eng.fillLight = fill;

    // shared materials for buildings and street trees
    eng.facadeGeo = makeFacadeGeometry();
    const facadeTex = createFacadeTexture();
    const facadeEmissiveTex = createFacadeEmissiveTexture();
    facadeTex.anisotropy = eng.maxAnisotropy;
    facadeEmissiveTex.anisotropy = eng.maxAnisotropy;
    eng.facadeMat = new THREE.MeshLambertMaterial({
      map: facadeTex,
      emissive: 0xffffff,
      emissiveMap: facadeEmissiveTex,
      emissiveIntensity: 0,
    });
    eng.treeGeos = makeTreeGeometries();
    eng.treeLeafGeos = makeTreeLeafGeometries();
    eng.treeAtlas = typeof document !== 'undefined' ? createTreeAtlasTexture() : null;
    if (eng.treeAtlas) eng.treeAtlas.anisotropy = eng.maxAnisotropy;
    eng.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: eng.treeAtlas ?? undefined });
    eng.treeLeafMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: eng.treeAtlas ?? undefined,
      alphaTest: 0.28,
      alphaToCoverage: eng.renderer.capabilities.isWebGL2,
      side: THREE.DoubleSide,
    });
    eng.treeLeafDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking, map: eng.treeAtlas ?? undefined, alphaTest: 0.28,
    });
    eng.treeMap = scatterTrees(eng.manifest, eng.content);
    eng.lampMap = scatterLamps(eng.manifest, eng.content);
    eng.streetMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    eng.propGeos = makeStreetPropGeometries();
    eng.treePitGeo = makeTreePitGeometry();
    eng.propMap = scatterStreetProps(eng.manifest, eng.content, { trees: eng.treeMap, lamps: eng.lampMap });
    const plaza = eng.content.landmarks.find((l) => l.id === 'lm_qiushui_square');
    if (plaza) eng.addTreeCluster(plaza.pos.x, plaza.pos.z, 68, 16, 0.95);
    const spawn = eng.content.apartments[0].spawn;
    eng.addTreeCluster(spawn.x + 14, spawn.z - 12, 12, 5, 0.8, true);
    eng.addTreeCluster(spawn.x - 13, spawn.z - 17, 5.5, 3, 0.85, true);
    eng.addTreeCluster(spawn.x + 15, spawn.z - 19, 5, 3, 0.8, true);

    // water
    const waterLook = createWaterLook();
    eng.waterLook = waterLook;
    const waterMat = waterLook.material;
    const initFog = eng.scene.fog as THREE.Fog | null;
    waterLook.applyAtmosphere({
      color: dayP.waterColor, specular: dayP.waterSpecular, skyHorizon: dayP.sky.horizon,
      sunOffset: dayP.sunOffset, fogColor: dayP.fogColor,
      fogNear: initFog ? initFog.near : 760, fogFar: initFog ? initFog.far : 3300,
    });
    const shapes: THREE.Shape[] = [];
    const addWater = (polygon: number[][]) => {
      const shape = new THREE.Shape();
      polygon.forEach(([x, z], i) => { if (i === 0) shape.moveTo(x, -z); else shape.lineTo(x, -z); });
      shapes.push(shape);
    };
    for (const poly of eng.manifest.water.river.polygons) addWater(poly);
    for (const lake of eng.manifest.water.lakes) addWater(lake.polygon);
    if (shapes.length > 0) {
      const geo = new THREE.ShapeGeometry(shapes);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, waterMat);
      // Keep water above ground (-0.03) but below sidewalks (0.022), roads (0.045) and bridges (0.054).
      mesh.position.y = 0.008;
      eng.scene.add(mesh);
    }
    eng.riverReflections = buildRiverReflections(eng.manifest);
    eng.scene.add(eng.riverReflections.group);

    // roads: one merged textured ribbon per class, with UVs for the asphalt map
    const asphalt = createAsphaltTexture();
    asphalt.anisotropy = eng.maxAnisotropy;
    eng.roadMats = {
      arterial: new THREE.MeshStandardMaterial({ color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.86, metalness: 0.05, envMapIntensity: 0.35 }),
      local: new THREE.MeshStandardMaterial({
        color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.32,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      }),
      bridge: new THREE.MeshStandardMaterial({ color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.85, metalness: 0.06, envMapIntensity: 0.36 }),
      tunnel: new THREE.MeshStandardMaterial({ color: 0x262b35, map: asphalt, roughness: 0.9, metalness: 0.04, envMapIntensity: 0.2 }),
    };
    const roadGeos = buildRoadRibbons(eng.manifest);
    for (const cls of Object.keys(roadGeos) as ('arterial' | 'local' | 'bridge' | 'tunnel')[]) {
      const geo = roadGeos[cls];
      if (geo) {
        const roadMesh = new THREE.Mesh(geo, eng.roadMats[cls] ?? eng.roadMats.arterial);
        roadMesh.receiveShadow = true;
        eng.scene.add(roadMesh);
      }
    }

    // raised viaducts and interchanges from OSM bridge=yes + layer tags
    const viaducts = buildViaducts(eng.manifest);
    eng.viaductBuild = viaducts;
    if (viaducts) {
      const deckMesh = new THREE.Mesh(viaducts.deck, eng.roadMats.bridge ?? eng.roadMats.arterial);
      deckMesh.receiveShadow = true;
      const structureMat = new THREE.MeshStandardMaterial({
        vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.03, envMapIntensity: 0.28,
      });
      const structureMesh = new THREE.Mesh(viaducts.structure, structureMat);
      structureMesh.castShadow = true;
      structureMesh.receiveShadow = true;
      eng.scene.add(deckMesh, structureMesh);
      if (viaducts.markings) {
        eng.scene.add(new THREE.Mesh(viaducts.markings, new THREE.MeshLambertMaterial({
          vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        })));
      }
      eng.staticColliders.push(...viaducts.colliders);
    }

    // sidewalks, lane markings and street lamps give the streets a human scale
    const surfaces = buildRoadSurfaces(eng.manifest);
    const swMat = surfaces.sidewalk.material as THREE.MeshStandardMaterial;
    if (swMat.map) swMat.map.anisotropy = eng.maxAnisotropy;
    swMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDetailMap = { value: detailTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSwWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSwWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uDetailMap;\nvarying vec3 vSwWorldPos;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\nfloat swMacro = texture2D(uDetailMap, vSwWorldPos.xz * 0.045).r;\nfloat swFine = texture2D(uDetailMap, vSwWorldPos.xz * 0.31).r;\ndiffuseColor.rgb *= mix(0.84, 1.09, swMacro * 0.6 + swFine * 0.4);',
        );
    };
    if (eng.groundMat?.map) eng.groundMat.map.anisotropy = eng.maxAnisotropy;
    surfaces.sidewalk.receiveShadow = true;
    surfaces.curbs.receiveShadow = true;
    surfaces.curbs.castShadow = true;
    eng.scene.add(surfaces.sidewalk, surfaces.curbs, surfaces.markings);
    eng.curbIndex = buildColliderIndex(surfaces.curbColliders);
    eng.surfaceSampler = buildSurfaceHeightSampler([
      surfaces.sidewalk.geometry,
      surfaces.curbs.geometry,
      roadGeos.arterial,
      roadGeos.local,
      roadGeos.bridge,
    ]);
    eng.lampGeo = makeLampPoleGeometry();
    eng.lampMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    eng.lampPoolTex = createLampGlowTexture();
    eng.lampGlowMat = new THREE.PointsMaterial({
      map: eng.lampPoolTex, color: 0xffd58a, size: 3.0, sizeAttenuation: true,
      transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    eng.lampPoolGeo = new THREE.PlaneGeometry(11, 11);
    eng.lampPoolGeo.rotateX(-Math.PI / 2);
    eng.lampPoolMat = new THREE.MeshBasicMaterial({
      map: eng.lampPoolTex, color: 0xffca7a, transparent: true, opacity: 0,
      visible: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    eng.shopfrontMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    eng.roadIndex = buildRoadIndex(eng.manifest);

    // park lawns, kerbs, shrubs and flower beds
    const greenery = buildGreenery(false);
    greenery.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      m.castShadow = true;
    });
    eng.scene.add(greenery);

    // bridges & tunnel portals
    eng.bridgeStrips = [];
    eng.bridgeMats = [];
    const bridgeNightColors: Record<string, number> = {
      asphalt: 0x6f82a3,
      pylon: 0xa1b5d4,
      parapet: 0x8ea4c7,
      sidewalk: 0x7c90b2,
      structure: 0x7083a3,
    };
    for (const bridge of eng.manifest.bridges) {
      const group = buildBridge(bridge, eng.manifest.crossing_geometry, eng.manifest);
      const strip = group.userData.nightStrip as THREE.Mesh | undefined;
      if (strip) eng.bridgeStrips.push(strip);
      const nm = group.userData.nightMaterials as Record<string, THREE.MeshLambertMaterial> | undefined;
      if (nm) {
        for (const [k, nightHex] of Object.entries(bridgeNightColors)) {
          const mat = nm[k];
          if (mat) eng.bridgeMats.push({ mat, day: mat.color.getHex(), night: nightHex });
        }
      }
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh === strip) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      eng.scene.add(group);
    }
    eng.staticColliders.push(...bridgeColliders(eng.manifest.bridges, eng.manifest.crossing_geometry, eng.manifest));

    // landmarks
    eng.landmarkLights = [];
    const uplightDefs: Record<string, { pos: [number, number, number]; color: number; intensity: number; distance: number }[]> = {
      lm_tengwangge: [
        { pos: [39, 16, 27], color: 0xffc97d, intensity: 42, distance: 130 },
        { pos: [47, 16, 0], color: 0xffc97d, intensity: 42, distance: 130 },
        { pos: [83, 12, 24], color: 0xffd592, intensity: 34, distance: 120 },
        { pos: [152, 12, 48], color: 0xffc97d, intensity: 30, distance: 120 },
        { pos: [75, 18, -320], color: 0xffd592, intensity: 40, distance: 220 },
      ],
      lm_shengjinta: [{ pos: [0, 20, 24], color: 0xffc97d, intensity: 34, distance: 120 }],
      lm_greenland_303: [{ pos: [0, 14, 34], color: 0xffda99, intensity: 32, distance: 120 }],
      lm_bayi_square: [{ pos: [0, 18, 22], color: 0xffd191, intensity: 30, distance: 120 }],
      lm_wanshougong: [{ pos: [0, 12, 24], color: 0xffc276, intensity: 26, distance: 110 }],
      lm_bayi_memorial: [{ pos: [0, 8, 28], color: 0xffd191, intensity: 28, distance: 110 }],
      lm_nc_star: [
        { pos: [0, 12, 24], color: 0xffd592, intensity: 30, distance: 120 },
        { pos: [18, 9, 20], color: 0x9fc6ff, intensity: 18, distance: 90 },
      ],
      lm_jx_museum: [
        { pos: [-22, 11, 30], color: 0xffc97d, intensity: 24, distance: 110 },
        { pos: [22, 11, 30], color: 0xffc97d, intensity: 24, distance: 110 },
      ],
      lm_jx_art_museum: [{ pos: [0, 10, 26], color: 0xffd592, intensity: 26, distance: 110 }],
      lm_youmin_temple: [{ pos: [0, 8, 30], color: 0xffc97d, intensity: 22, distance: 100 }],
      lm_zhongshan_arcade: [
        { pos: [-20, 8, 16], color: 0xffc276, intensity: 20, distance: 95 },
        { pos: [20, 8, 16], color: 0xffc276, intensity: 20, distance: 95 },
      ],
      lm_qiushui_square: [{ pos: [0, 9, -38], color: 0x9fc6ff, intensity: 26, distance: 140 }],
    };
    for (const lm of eng.content.landmarks) {
      const defs = uplightDefs[lm.id];
      if (defs) {
        for (const d of defs) {
          const pl = new THREE.PointLight(d.color, 0, d.distance, 1.15);
          pl.position.set(lm.pos.x + d.pos[0], d.pos[1], lm.pos.z + d.pos[2]);
          pl.visible = false;
          eng.scene.add(pl);
          eng.landmarkLights.push({ light: pl, baseIntensity: d.intensity });
        }
      }
      const distToBoot = Math.hypot(lm.pos.x - bootX, lm.pos.z - bootZ);
      if (distToBoot > IMMEDIATE_LANDMARK_RANGE) {
        eng.deferredLandmarks.push(lm);
      } else {
        eng.landmarkVisualsBuilt.add(lm.id);
        addLandmarkVisual(eng, lm);
      }
      eng.addMarker(lm.pos.x, lm.pos.z, 0xf2c14e, lm.radius_m * 0.35);
      eng.interactables.push({
        id: lm.id, kind: 'landmark', title: lm.name,
        action: lm.level === 'L2' ? '交互' : '查看',
        x: lm.pos.x, z: lm.pos.z,
        radius: landmarkInteractRadius(lm.id, lm.level === 'L2' ? 26 : 18),
        data: { landmark: lm },
      });
    }

    // metro station entrances
    const lineColors = new Map(eng.content.metro.lines.map((l) => [l.id, l.color]));
    for (const st of eng.content.metro.stations) {
      const sign = buildStationSign(lineColors.get(st.line) ?? '#c8402e');
      sign.position.set(st.pos.x, 0, st.pos.z);
      eng.scene.add(sign);
      eng.addMarker(st.pos.x, st.pos.z, 0xc8402e, 3.2);
      eng.interactables.push({
        id: st.id, kind: 'station', title: st.name.endsWith('站') ? st.name : st.name + '站',
        action: st.rideable ? '乘车' : '查看站点',
        x: st.pos.x, z: st.pos.z, radius: 10,
        data: { station: st },
      });
    }

    // early breakfast stalls
    for (const stall of eng.content.early_stalls) {
      const g = buildStall();
      g.position.set(stall.pos.x, 0, stall.pos.z);
      eng.scene.add(g);
      eng.addMarker(stall.pos.x, stall.pos.z, 0xf2c14e, 3.6);
      eng.interactables.push({
        id: stall.id, kind: 'stall', title: stall.name, action: '开始过早摊',
        x: stall.pos.x, z: stall.pos.z, radius: 7,
        data: { stall },
      });
    }

    // night market stalls (mg_stall)
    for (const market of eng.content.night_markets ?? []) {
      const g = buildNightMarket();
      g.position.set(market.pos.x, 0, market.pos.z);
      eng.scene.add(g);
      eng.addMarker(market.pos.x, market.pos.z, 0xffb347, 5);
      eng.interactables.push({
        id: market.id, kind: 'market', title: market.name, action: '摆摊',
        x: market.pos.x, z: market.pos.z, radius: 9,
        data: { market },
      });
    }

    // Ganjiang night fishing platforms (mg_fishing)
    for (const spot of eng.content.fishing_spots ?? []) {
      const g = buildFishingSpot();
      g.position.set(spot.pos.x, 0, spot.pos.z);
      g.rotation.y = spot.yaw ?? 0;
      eng.scene.add(g);
      eng.addMarker(spot.pos.x, spot.pos.z, 0x5fd4c0, 4.2);
      eng.interactables.push({
        id: spot.id, kind: 'fishing', title: spot.name, action: '夜钓',
        x: spot.pos.x, z: spot.pos.z, radius: 9,
        data: { spot },
      });
    }

    // Shengjin Tower lantern riddle stand (mg_riddle)
    for (const spot of eng.content.riddle_spots ?? []) {
      const g = buildRiddleStand();
      g.position.set(spot.pos.x, 0, spot.pos.z);
      g.rotation.y = spot.yaw ?? 0;
      eng.scene.add(g);
      eng.addMarker(spot.pos.x, spot.pos.z, 0xffb347, 4.6);
      eng.interactables.push({
        id: spot.id, kind: 'riddle', title: spot.name, action: '猜灯谜',
        x: spot.pos.x, z: spot.pos.z, radius: 9,
        data: { spot },
      });
    }

    // Ganjiang cruise docks
    for (const cruise of eng.content.cruises ?? []) {
      for (const dock of cruise.docks) {
        const g = buildCruiseDock();
        g.position.set(dock.pos.x, 0, dock.pos.z);
        eng.scene.add(g);
        eng.addMarker(dock.pos.x, dock.pos.z, 0x2f62c9, 4.2);
        eng.interactables.push({
          id: dock.id, kind: 'cruise', title: dock.name, action: '乘船',
          x: dock.pos.x, z: dock.pos.z, radius: 9,
          data: { dock, cruise },
        });
      }
    }

    // weekend fireworks bursts over the Ganjiang, east of Qiushui Square
    const fw = new THREE.Group();
    fw.position.set(2540, 0, 2240);
    const fwSprite = (() => {
      if (typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      if (!g) return null;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    })();
    const burstDefs = [
      { pos: [0, 52, 0], colorA: 0xf2c14e, colorB: 0xe8543e, offset: 0 },
      { pos: [-58, 42, 36], colorA: 0x2fb39a, colorB: 0xffe08a, offset: 0.55 },
      { pos: [60, 62, -28], colorA: 0xe8543e, colorB: 0xf2c14e, offset: 1.1 },
      { pos: [8, 74, 24], colorA: 0x4f86e8, colorB: 0xffe08a, offset: 1.6 },
    ];
    for (const def of burstDefs) {
      const count = 72;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const cA = new THREE.Color(def.colorA);
      const cB = new THREE.Color(def.colorB);
      for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const phi = i * 2.399963;
        positions[i * 3] = Math.cos(phi) * r;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = Math.sin(phi) * r;
        const c = cA.clone().lerp(cB, (i % 7) / 6);
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const pm = new THREE.PointsMaterial({
        size: 5.6, vertexColors: true, map: fwSprite, transparent: true, opacity: 1, depthWrite: false,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geo, pm);
      points.position.set(def.pos[0], def.pos[1], def.pos[2]);
      fw.add(points);
      eng.fireworksBursts.push({ points, mat: pm, offset: def.offset });
    }
    fw.visible = false;
    eng.fireworksGroup = fw;
    eng.scene.add(fw);

    // streets, foods, extra POIs
    for (const s of eng.content.streets) {
      eng.addMarker(s.pos.x, s.pos.z, 0x0f7a6a, 4.5);
      eng.interactables.push({ id: s.id, kind: 'street', title: s.name, action: '查看街区', x: s.pos.x, z: s.pos.z, radius: 14, data: { street: s } });
    }
    for (const f of eng.content.foods) {
      eng.addMarker(f.pos.x, f.pos.z, 0xc8402e, 2.4);
      eng.interactables.push({ id: f.id, kind: 'food', title: f.name, action: '查看美食', x: f.pos.x, z: f.pos.z, radius: 9, data: { food: f } });
    }
    for (const e of eng.content.extra_pois) {
      eng.addMarker(e.pos.x, e.pos.z, 0x2f62c9, 2.4);
      eng.interactables.push({ id: e.id, kind: 'extra', title: e.name, action: '查看', x: e.pos.x, z: e.pos.z, radius: 9, data: { poi: e } });
    }

    // apartment tower, paved forecourt and street furniture
    const siteApt = eng.content.apartments[0];
    const homeApt = resolveHomeApartment(eng.content.apartments, eng.store.saveState?.home.apartment_id) ?? siteApt;
    eng.scene.add(buildApartmentSite(siteApt.spawn));
    eng.addMarker(siteApt.spawn.x, siteApt.spawn.z, 0xf2c14e, 2.2);
    eng.interactables.push({
      id: homeApt.id, kind: 'apartment', title: homeApt.name, action: '查看住所',
      x: siteApt.spawn.x, z: siteApt.spawn.z, radius: 8, data: { apartment: homeApt },
    });

    eng.flushMarkers();
    // ambient river life: sailboats, wupeng boats and circling river gulls
    eng.riverLife = buildRiverLife(eng.manifest);
    eng.scene.add(eng.riverLife.group);
    const riverClearZones = [
      ...(eng.content.fishing_spots ?? []).map((s) => ({ x: s.pos.x, z: s.pos.z, r: 9 })),
      ...(eng.content.cruises ?? []).flatMap((c) => c.docks.map((d) => ({ x: d.pos.x, z: d.pos.z, r: 10 }))),
    ];
    eng.riverfrontVisual = buildRiverfrontDetails(eng.manifest, riverClearZones);
    eng.scene.add(eng.riverfrontVisual.group);
    eng.staticColliders.push(...eng.riverfrontVisual.colliders);
    // neighbourhood walkers on landmark plazas
    eng.cityWalkers = buildCityWalkers();
    eng.scene.add(eng.cityWalkers.group);
    eng.citySignals = buildTrafficSignalSystem(eng.manifest);
    if (eng.citySignals) eng.scene.add(eng.citySignals.group);
    eng.cityTraffic = buildCityTraffic(eng.manifest, 420, eng.citySignals?.byNode);
    if (eng.cityTraffic) eng.scene.add(eng.cityTraffic.group);
    void eng.fetchLanduse();

    // static colliders for stalls, night markets, docks, station signs and the apartment block
    eng.staticColliders.push(...propColliders(eng.content));
    eng.staticColliderIndex = buildColliderIndex(eng.staticColliders, 32);
    eng.staticSeats = staticSeatSpots(eng.content);

    // field journal: proximity discovery runs in update(); collect the spots once the world is built
    eng.journalSpots = collectJournalSpots(eng.content, eng.manifest);

    // waypoint beacon: tall translucent gold beam visible through buildings
    const beacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 110, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.5, depthTest: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 55;
    beam.renderOrder = 6;
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(2.0, 2.55, 36),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.14;
    halo.renderOrder = 6;
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.05, 0),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, depthTest: false }),
    );
    gem.position.y = 98;
    gem.renderOrder = 6;
    beacon.add(beam, halo, gem);
    beacon.visible = false;
    eng.beacon = beacon;
    eng.scene.add(beacon);
  }
