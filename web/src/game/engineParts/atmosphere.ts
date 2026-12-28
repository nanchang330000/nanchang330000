import type { Engine } from '../engine';
import * as THREE from 'three';
import { applySkyColors, ATMOSPHERE_PRESETS, normalizeTimeOfDay, snapShadowAnchor, type TimeOfDay } from '../atmosphere';
import { AUTO_COOLDOWN_MS, AUTO_DOWNGRADE_FPS, AUTO_FALLBACK_FPS, AUTO_UPGRADE_FPS, AUTO_WARMUP_MS, nextAutoTier, qualityProfile, type QualityMode } from '../quality';

const playerFillLightMap = new WeakMap<Engine, THREE.PointLight>();

function syncPlayerNightFill(eng: Engine): void {
  let light = playerFillLightMap.get(eng);
  if (!light) {
    light = new THREE.PointLight(0xddd6cc, 0, 5.2, 1.8);
    light.name = 'player_night_fill';
    light.position.set(0.35, 2.55, 0.35);
    light.castShadow = false;
    eng.player.add(light);
    playerFillLightMap.set(eng, light);
  }
  const intensity = eng.timeOfDay === 'night' ? 0.34 : eng.timeOfDay === 'dusk' ? 0.20 : 0;
  light.intensity = intensity;
  light.visible = intensity > 0.01;
}

export function setQuality(eng: Engine, mode: string): void {
    const m: QualityMode = mode === 'low' || mode === 'medium' || mode === 'high' ? mode : 'auto';
    eng.qualityMode = m;
    eng.qualityTier = m === 'auto' ? 'medium' : m;
    eng.lowFpsWindows = 0;
    eng.highFpsWindows = 0;
    eng.lastTierChangeAt = performance.now();
    eng.highUpgradeBlockedUntil = 0;
    eng.applyQualityTier();
  }


export function applyQualityTier(eng: Engine): void {
    const profile = qualityProfile(eng.qualityTier, window.devicePixelRatio || 1);
    eng.renderer.setPixelRatio(profile.pixelRatio);
    const w = eng.canvas.clientWidth || window.innerWidth;
    const h = eng.canvas.clientHeight || window.innerHeight;
    eng.renderer.setSize(w, h, false);
    eng.treesVisible = profile.treesVisible;
    for (const m of eng.landuseTrees) m.visible = eng.treesVisible;
    for (const tile of eng.tiles.values()) {
      tile.trees?.forEach((m) => { m.visible = eng.treesVisible; });
      if (tile.treePits) tile.treePits.visible = eng.treesVisible;
    }
    const fog = eng.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.far = profile.fogFar;
      fog.near = fog.far * ATMOSPHERE_PRESETS[eng.timeOfDay].fogNearRatio;
      const p = ATMOSPHERE_PRESETS[eng.timeOfDay];
      eng.waterLook?.applyAtmosphere({
        color: p.waterColor, specular: p.waterSpecular, skyHorizon: p.sky.horizon,
        sunOffset: p.sunOffset, fogColor: p.fogColor, fogNear: fog.near, fogFar: fog.far,
      });
    }
    eng.syncShadowMode();
    if (eng.sunLight && eng.qualityTier !== 'low') {
      const sExt = eng.qualityTier === 'high' ? 40 : 52;
      const sc = eng.sunLight.shadow.camera;
      if (sc.right !== sExt) {
        sc.left = -sExt;
        sc.right = sExt;
        sc.top = sExt;
        sc.bottom = -sExt;
        sc.updateProjectionMatrix();
        eng.sunLight.shadow.needsUpdate = true;
      }
    }
    if (eng.shouldUseBloom()) {
      eng.activatePostFxForBloom(ATMOSPHERE_PRESETS[eng.timeOfDay].bloomStrength);
    } else {
      eng.postFx?.setBloom(0);
    }
    const nightMul = eng.timeOfDay === 'day' ? 0 : eng.timeOfDay === 'dusk' ? 0.55 : 1;
    const lightMul = nightMul * (eng.qualityTier === 'low' ? 0.72 : 1);
    for (const item of eng.landmarkLights) {
      item.light.visible = nightMul > 0.01;
      item.light.intensity = item.baseIntensity * lightMul;
    }
    eng.syncVehicleNightRig();
  }

  /**
   * Keep the shadow program variant stable across times of day. At night the sun
   * stays a shadow-casting light in the shader but its shadow intensity is zero
   * and the map stops updating, so toggling night does not recompile every material.
   */

export function syncShadowMode(eng: Engine): void {
    if (!eng.sunLight) return;
    const wantShadow = eng.qualityTier !== 'low';
    if (eng.renderer.shadowMap.enabled !== wantShadow) {
      eng.renderer.shadowMap.enabled = wantShadow;
      eng.renderer.shadowMap.needsUpdate = true;
    }
    eng.sunLight.castShadow = wantShadow;
    const shadowOn = wantShadow && ATMOSPHERE_PRESETS[eng.timeOfDay].shadowsEnabled;
    eng.sunLight.shadow.intensity = shadowOn ? 1 : 0;
    eng.sunLight.shadow.autoUpdate = shadowOn;
    if (shadowOn || !eng.sunLight.shadow.map) eng.sunLight.shadow.needsUpdate = true;
  }


export function setTimeOfDay(eng: Engine, mode: TimeOfDay): void {
    const next = normalizeTimeOfDay(mode);
    eng.timeOfDay = next;
    eng.applyAtmosphere();
  }


export function shouldUseBloom(eng: Engine): boolean {
    return !eng.postFxDisabled && eng.qualityTier !== 'low' && ATMOSPHERE_PRESETS[eng.timeOfDay].bloomStrength > 0.01;
  }


export function ensurePostFx(eng: Engine): void {
    if (eng.postFxDisabled || eng.postFx || eng.postFxLoading || eng.disposed) return;
    eng.postFxLoading = true;
    void import('../postFx').then(({ createPostFx }) => {
      if (eng.disposed) return;
      eng.postFx = createPostFx(eng.renderer, eng.scene, eng.camera);
      if (eng.shouldUseBloom()) {
        eng.postFxSizedForBloom = true;
        eng.postFx.setBloom(ATMOSPHERE_PRESETS[eng.timeOfDay].bloomStrength);
      } else {
        eng.postFxSizedForBloom = false;
        eng.postFx.setBloom(0);
        // Before boot finishBoot() warms the bloom shaders at idle; if postFx arrives later, warm here.
        if (eng.booted) setTimeout(() => { if (!eng.disposed) eng.warmPostFxShaders(); }, 400);
      }
    }).catch(() => {
      // fall back to direct rendering if postprocessing fails to load or initialize
      eng.postFxDisabled = true;
      eng.postFx?.dispose();
      eng.postFx = null;
      eng.postFxSizedForBloom = false;
    }).finally(() => {
      eng.postFxLoading = false;
    });
  }


export function activatePostFxForBloom(eng: Engine, strength: number): void {
    eng.ensurePostFx();
    if (!eng.postFx) return;
    const w = eng.canvas.clientWidth || window.innerWidth;
    const h = eng.canvas.clientHeight || window.innerHeight;
    eng.postFx.resize(w, h, eng.renderer.getPixelRatio());
    eng.postFxSizedForBloom = true;
    eng.postFx.setBloom(strength);
  }

  /** Compile bloom shaders once at 8x8 behind the boot splash so the first dusk/night switch is instant. */

export function warmPostFxShaders(eng: Engine): void {
    if (!eng.postFx || eng.shouldUseBloom()) return;
    try {
      eng.postFx.resize(8, 8, 1);
      eng.postFx.setBloom(0.25);
      eng.postFx.render();
    } finally {
      eng.postFx.setBloom(0);
    }
  }


const envTexCache = new WeakMap<Engine, Partial<Record<TimeOfDay, THREE.Texture>>>();

/** Release every cached time-of-day PMREM environment texture for an engine. */
export function disposeEnvironments(eng: Engine): void {
  const cache = envTexCache.get(eng);
  if (!cache) return;
  for (const tex of Object.values(cache)) tex?.dispose();
  envTexCache.delete(eng);
}

export function bakeEnvironment(eng: Engine, tod: TimeOfDay = eng.timeOfDay): void {
    let cache = envTexCache.get(eng);
    if (!cache) {
      cache = {};
      envTexCache.set(eng, cache);
    }
    const cached = cache[tod];
    if (cached) {
      eng.envTex = cached;
      eng.scene.environment = cached;
      return;
    }
    try {
      const pmrem = new THREE.PMREMGenerator(eng.renderer);
      const envScene = new THREE.Scene();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(20, 16, 12),
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
      );
      applySkyColors(dome, ATMOSPHERE_PRESETS[tod]);
      envScene.add(dome);
      const rt = pmrem.fromScene(envScene, 0.04);
      cache[tod] = rt.texture;
      eng.envTex = rt.texture;
      eng.scene.environment = eng.envTex;
      dome.geometry.dispose();
      (dome.material as THREE.Material).dispose();
      pmrem.dispose();
    } catch {
      // older software WebGL contexts can skip PMREM gracefully
    }
  }


export function applyLandmarkAtmosphere(eng: Engine, id?: string): void {
    const p = ATMOSPHERE_PRESETS[eng.timeOfDay];
    const applyMats = (mats: THREE.MeshStandardMaterial[]) => {
      for (const m of mats) {
        if (m.userData.hasEmissive) {
          const base = typeof m.userData.baseEmissiveIntensity === 'number' ? m.userData.baseEmissiveIntensity : 1;
          m.emissiveIntensity = base * p.landmarkEmissive;
        }
        m.envMapIntensity = 1;
      }
    };
    if (id) {
      const mats = eng.landmarkMats.get(id);
      if (mats) applyMats(mats);
      return;
    }
    for (const mats of eng.landmarkMats.values()) applyMats(mats);
  }


export function applyAtmosphere(eng: Engine): void {
    const p = ATMOSPHERE_PRESETS[eng.timeOfDay];
    eng.renderer.toneMappingExposure = p.exposure;
    eng.scene.background = new THREE.Color(p.background);
    eng.scene.environmentIntensity = p.envIntensity;
    bakeEnvironment(eng, eng.timeOfDay);
    const fog = eng.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.setHex(p.fogColor);
      fog.near = fog.far * p.fogNearRatio;
    }
    if (eng.sky) applySkyColors(eng.sky, p);
    eng.skyDecor?.applyTimeOfDay(eng.timeOfDay);
    eng.riverReflections?.applyTimeOfDay(eng.timeOfDay);
    if (eng.hills) (eng.hills.material as THREE.MeshBasicMaterial).color.setHex(p.hillsColor);
    if (eng.hemiLight) {
      eng.hemiLight.color.setHex(p.hemiSky);
      eng.hemiLight.groundColor.setHex(p.hemiGround);
      eng.hemiLight.intensity = p.hemiIntensity;
    }
    if (eng.sunLight) {
      eng.sunLight.color.setHex(p.sunColor);
      eng.sunLight.intensity = p.sunIntensity;
    }
    if (eng.fillLight) {
      eng.fillLight.color.setHex(p.fillColor);
      eng.fillLight.intensity = p.fillIntensity;
    }
    syncPlayerNightFill(eng);
    eng.avatar?.setTimeOfDay?.(eng.timeOfDay);
    for (const vis of eng.peerVisuals.values()) {
      vis.avatar?.setTimeOfDay?.(eng.timeOfDay);
    }
    eng.syncShadowMode();
    eng.shadowAnchor = [Number.NaN, Number.NaN];
    eng.updateShadowAnchor(eng.pos.x, eng.pos.z);

    if (eng.groundMat) eng.groundMat.color.setHex(p.groundTint);
    if (eng.groundNightUniform) eng.groundNightUniform.value = eng.timeOfDay === 'night' ? 1 : eng.timeOfDay === 'dusk' ? 0.35 : 0;
    for (const cls of Object.keys(eng.roadMats)) {
      eng.roadMats[cls].color.setHex(cls === 'tunnel' ? 0x262b35 : p.roadTint);
    }
    if (eng.waterLook) {
      const fogNear = fog ? fog.near : 760;
      const fogFar = fog ? fog.far : 3300;
      eng.waterLook.applyAtmosphere({
        color: p.waterColor, specular: p.waterSpecular, skyHorizon: p.sky.horizon,
        sunOffset: p.sunOffset, fogColor: p.fogColor, fogNear, fogFar,
      });
    }
    if (eng.lampGlowMat) eng.lampGlowMat.opacity = p.lampOpacity;
    if (eng.lampPoolMat) {
      const poolOpacity = eng.timeOfDay === 'day' ? 0 : eng.timeOfDay === 'dusk' ? 0.32 : 0.58;
      eng.lampPoolMat.opacity = poolOpacity;
      eng.lampPoolMat.visible = poolOpacity > 0.01;
    }
    for (const strip of eng.bridgeStrips) {
      strip.visible = p.bridgeStripVisible;
    }
    for (const bm of eng.bridgeMats) {
      if (eng.timeOfDay === 'day') bm.mat.color.setHex(bm.day);
      else if (eng.timeOfDay === 'dusk') bm.mat.color.setHex(bm.day).lerp(new THREE.Color(bm.night), 0.35);
      else bm.mat.color.setHex(bm.night);
    }
    const uplightMul = eng.timeOfDay === 'day' ? 0 : eng.timeOfDay === 'dusk' ? 0.55 : 1;
    const uplightTrim = eng.qualityTier === 'low' ? 0.72 : 1;
    for (const item of eng.landmarkLights) {
      item.light.visible = uplightMul > 0.01;
      item.light.intensity = item.baseIntensity * uplightMul * uplightTrim;
    }
    eng.cityTraffic?.setNight(eng.timeOfDay !== 'day');
    eng.syncVehicleNightRig();
    if (eng.facadeMat) eng.facadeMat.emissiveIntensity = p.buildingEmissive;
    for (const tile of eng.tiles.values()) {
      tile.pbrMats?.forEach((m) => {
        m.envMapIntensity = 0.45;
      });
      tile.facadeMats?.forEach((m) => {
        m.emissiveIntensity = p.buildingEmissive;
      });
    }
    eng.applyLandmarkAtmosphere();
    if (eng.shouldUseBloom()) {
      eng.activatePostFxForBloom(p.bloomStrength);
    } else {
      eng.postFx?.setBloom(0);
    }
  }


export function updateShadowAnchor(eng: Engine, x: number, z: number): void {
    if (!eng.sunLight || !eng.sunLight.castShadow) return;
    const [ax, az] = snapShadowAnchor(x, z, 2);
    if (ax === eng.shadowAnchor[0] && az === eng.shadowAnchor[1]) return;
    eng.shadowAnchor = [ax, az];
    const [ox, oy, oz] = ATMOSPHERE_PRESETS[eng.timeOfDay].sunOffset;
    eng.sunLight.position.set(ax + ox, oy, az + oz);
    eng.sunLight.target.position.set(ax, 0, az);
    eng.sunLight.target.updateMatrixWorld();
  }


export function adaptQuality(eng: Engine, dt: number): void {
    if (eng.qualityMode !== 'auto') return;
    const now = performance.now();
    // Ignore shader-compile and tile-streaming hitches right after boot or a tier switch.
    if (now - eng.startedAt < AUTO_WARMUP_MS || now - eng.lastTierChangeAt < AUTO_COOLDOWN_MS) {
      eng.fpsAcc = 0;
      eng.fpsFrames = 0;
      return;
    }
    eng.fpsAcc += dt;
    eng.fpsFrames += 1;
    if (eng.fpsAcc < 2) return;
    const fps = eng.fpsFrames / eng.fpsAcc;
    eng.fpsAcc = 0;
    eng.fpsFrames = 0;
    const downCut = eng.qualityTier === 'high' ? AUTO_DOWNGRADE_FPS : AUTO_FALLBACK_FPS;
    const canUpgradeHigh = eng.qualityTier !== 'medium' || now >= eng.highUpgradeBlockedUntil;
    if (fps < downCut) {
      eng.highFpsWindows = 0;
      eng.lowFpsWindows += 1;
    } else if (fps > AUTO_UPGRADE_FPS && canUpgradeHigh) {
      eng.lowFpsWindows = 0;
      eng.highFpsWindows += 1;
    } else {
      eng.lowFpsWindows = 0;
      eng.highFpsWindows = 0;
    }
    const next = nextAutoTier(eng.qualityTier, eng.lowFpsWindows, eng.highFpsWindows);
    if (!next) return;
    if (eng.qualityTier === 'high' && next === 'medium') eng.highUpgradeBlockedUntil = now + 120000;
    eng.qualityTier = next;
    eng.lowFpsWindows = 0;
    eng.highFpsWindows = 0;
    eng.lastTierChangeAt = now;
    eng.applyQualityTier();
  }

