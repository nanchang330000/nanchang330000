<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as THREE from 'three';
import { buildApartmentInterior, buildFirstPersonArms, interiorVariantFor, type InteriorLightMode, type InteriorModel } from '../game/interiorScene';
import { useSessionStore } from '../stores/session';

const props = defineProps<{ apartment: { id: string; name: string; style?: string; tagline?: string } }>();
const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void }>();

const stageEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const floor = computed(() => {
  const m = props.apartment.name.match(/(\d{3,4})/);
  return m ? Math.max(1, Math.floor(Number(m[1]) / 100)) : 18;
});
const isSuite = computed(() => interiorVariantFor(props.apartment) === 'suite');
const sceneNote = computed(() => isSuite.value ? '天际江景套房 · 夜景 · 21:20' : '一江两岸 · 晴 · 11:42');
const lightMode = ref<InteriorLightMode>('bright');
const tvOn = ref(true);
const lightLabel = computed(() => (lightMode.value === 'bright' ? '明亮' : lightMode.value === 'mood' ? '氛围' : '关灯'));
const hasGramophone = computed(() => (store.saveState?.inventory.decor ?? []).includes('decor_gramophone'));
const musicOn = computed(() => store.saveState?.settings.music !== false);
function toggleGramophone(): void {
  store.updateSave((s) => { s.settings = { ...s.settings, music: !musicOn.value }; });
  store.toast(musicOn.value ? '留声机开始放片' : '留声机已停', 'info');
}
function cycleLights(): void {
  lightMode.value = lightMode.value === 'bright' ? 'mood' : lightMode.value === 'mood' ? 'off' : 'bright';
  interior?.setLights?.(lightMode.value);
}
function toggleTv(): void {
  tvOn.value = !tvOn.value;
  interior?.setTv?.(tvOn.value);
}

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let interior: InteriorModel | null = null;
let arms: THREE.Group | null = null;
let cleanupArms: (() => void) | null = null;
let raf = 0;
let ro: ResizeObserver | null = null;
let last = 0;

const baseYaw = 0.05;
const basePitch = -0.05;
let yaw = baseYaw;
let pitch = basePitch;
let targetYaw = baseYaw;
let targetPitch = basePitch;
let dragging = false;
let startX = 0;
let startY = 0;
let startTargetYaw = baseYaw;
let startTargetPitch = basePitch;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function resize(): void {
  if (!renderer || !camera || !stageEl.value) return;
  const w = Math.max(1, stageEl.value.clientWidth);
  const h = Math.max(1, stageEl.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function onInteriorKey(e: KeyboardEvent): void {
  if (e.code !== 'KeyE' || e.repeat) return;
  const t = e.target as HTMLElement | null;
  if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
  emit('close');
}
function onDown(e: PointerEvent): void {
  dragging = true;
  startX = e.clientX;
  startY = e.clientY;
  startTargetYaw = targetYaw;
  startTargetPitch = targetPitch;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}
function onMove(e: PointerEvent): void {
  if (!dragging) return;
  targetYaw = clamp(startTargetYaw + (e.clientX - startX) * 0.0032, -0.95, 0.95);
  targetPitch = clamp(startTargetPitch + (e.clientY - startY) * 0.0024, -0.32, 0.2);
}
function onUp(e: PointerEvent): void {
  dragging = false;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
}

onMounted(() => {
  const canvas = canvasEl.value;
  const stage = stageEl.value;
  if (!canvas || !stage) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x141a20, 1);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.05, 80);
  camera.rotation.order = 'YXZ';
  camera.position.set(0.25, 1.52, 2.55);
  scene.add(camera);
  interior = buildApartmentInterior(floor.value, interiorVariantFor(props.apartment), store.saveState?.inventory.decor ?? []);
  interior.setLights?.(lightMode.value);
  interior.setTv?.(tvOn.value);
  scene.add(interior.group);
  const armRig = buildFirstPersonArms(camera);
  arms = armRig.group;
  resize();
  ro = new ResizeObserver(resize);
  ro.observe(stage);
  const tick = (t: number): void => {
    if (!renderer || !scene || !camera) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    const k = Math.min(1, dt * 7 + 0.06);
    yaw += (targetYaw - yaw) * k;
    pitch += (targetPitch - pitch) * k;
    const idle = Math.sin(t * 0.00022) * 0.022;
    camera.rotation.y = yaw + idle;
    camera.rotation.x = pitch + Math.sin(t * 0.00017) * 0.007;
    if (arms) {
      arms.position.x = -yaw * 0.2;
      arms.position.y = Math.sin(t * 0.0017) * 0.012 + pitch * 0.16;
      arms.rotation.z = -yaw * 0.1;
    }
    interior?.update(t / 1000);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  cleanupArms = armRig.dispose;
  window.addEventListener('keydown', onInteriorKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onInteriorKey);
  cancelAnimationFrame(raf);
  ro?.disconnect();
  interior?.dispose();
  cleanupArms?.();
  renderer?.dispose();
  renderer?.forceContextLoss();
  renderer = null;
  scene = null;
  camera = null;
  interior = null;
  arms = null;
});
</script>

<template>
  <div class="panel-layer interior-layer" @click.self="emit('close')">
    <div class="interior-shell">
      <div
        ref="stageEl"
        class="interior-stage"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
      >
        <canvas ref="canvasEl" />
        <div class="interior-hud">
          <div class="interior-kicker"><i></i>室内 · 第一人称</div>
          <h2>{{ apartment.name }}</h2>
          <div class="interior-sub">{{ floor }} 层 · {{ sceneNote }}</div>
          <div v-if="apartment.tagline" class="interior-tagline">{{ apartment.tagline }}</div>
        </div>
        <div class="interior-tip">{{ store.touchUi ? '单指拖动环视 · 点「出门」离开' : '拖动鼠标环视 · E / Esc 出门' }}</div>
        <div class="interior-bottom-bar">
          <div class="interior-controls" @pointerdown.stop>
            <button class="ic-btn" @click.stop="cycleLights">灯光 · {{ lightLabel }}</button>
            <button class="ic-btn" :class="{ active: tvOn }" @click.stop="toggleTv">电视 · {{ tvOn ? '开' : '关' }}</button>
            <button v-if="hasGramophone" class="ic-btn" :class="{ active: musicOn }" @click.stop="toggleGramophone">留声机 · {{ musicOn ? '播放中' : '已停' }}</button>
          </div>
          <button class="btn gold sm interior-exit" @pointerdown.stop @click.stop="emit('close')">出门</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.interior-layer { padding: 28px 16px; }
.interior-shell { width: min(1080px, 100%); }
.interior-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: calc(100vh - 70px);
  max-height: calc(100dvh - 70px);
  border-radius: 26px;
  overflow: hidden;
  border: 1px solid rgba(255, 250, 240, .22);
  background: #141a20;
  box-shadow: 0 30px 80px rgba(6, 9, 12, .55), 0 0 0 1px rgba(22, 24, 28, .35);
  cursor: grab;
  touch-action: none;
  user-select: none;
  animation: panel-in 240ms var(--ease-out) both;
}
.interior-stage:active { cursor: grabbing; }
.interior-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.interior-hud {
  position: absolute; left: 18px; top: 18px; max-width: min(430px, calc(100% - 36px));
  padding: 12px 16px 13px; border-radius: 16px;
  color: #fbf6ea; background: rgba(15, 20, 25, .56);
  border: 1px solid rgba(251, 246, 234, .16); backdrop-filter: blur(10px);
  pointer-events: none;
}
.interior-kicker {
  display: flex; align-items: center; gap: 7px;
  font: 700 10.5px/1 var(--mono); letter-spacing: .1em; color: rgba(251, 246, 234, .72);
}
.interior-kicker i { width: 7px; height: 7px; border-radius: 50%; background: #e7b94f; box-shadow: 0 0 0 3px rgba(231, 185, 79, .25); }
.interior-hud h2 { margin: 7px 0 4px; font-family: var(--serif); font-size: 24px; font-weight: 900; letter-spacing: .03em; line-height: 1.15; }
.interior-sub { font: 600 12px/1.4 var(--mono); color: rgba(251, 246, 234, .72); letter-spacing: .04em; }
.interior-tagline { margin-top: 5px; font-size: 11.5px; line-height: 1.5; color: rgba(251, 246, 234, .62); }
.interior-tip {
  position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%);
  padding: 6px 12px; border-radius: 999px; white-space: nowrap;
  font: 600 11.5px/1 var(--mono); letter-spacing: .05em; color: rgba(251, 246, 234, .8);
  background: rgba(15, 20, 25, .5); border: 1px solid rgba(251, 246, 234, .14);
  backdrop-filter: blur(8px); pointer-events: none;
}
.interior-bottom-bar {
  position: absolute; left: 18px; right: 18px; bottom: 16px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  pointer-events: none;
}
.interior-exit {
  flex: none;
  pointer-events: auto;
  box-shadow: 0 8px 20px rgba(8, 11, 14, .35);
}
.interior-controls {
  display: flex; gap: 7px; align-items: center;
  pointer-events: auto;
}
.ic-btn {
  padding: 6px 11px; border-radius: 999px; cursor: pointer;
  font: 600 11.5px/1 var(--mono); letter-spacing: .04em; color: rgba(251, 246, 234, .88);
  background: rgba(15, 20, 25, .55); border: 1px solid rgba(251, 246, 234, .18);
  backdrop-filter: blur(8px); transition: background 150ms ease, border-color 150ms ease;
  -webkit-tap-highlight-color: transparent;
}
.ic-btn:hover { background: rgba(28, 36, 44, .72); border-color: rgba(251, 246, 234, .36); }
.ic-btn.active { color: #ffe0a3; border-color: rgba(231, 185, 79, .55); }
@media (max-width: 720px) {
  .interior-layer { align-items: flex-end; padding: 12px 10px 12px; }
  .interior-stage { aspect-ratio: 4 / 5; max-height: calc(100dvh - 24px); border-radius: 22px; }
  .interior-hud { left: 12px; top: 12px; padding: 10px 12px; }
  .interior-hud h2 { font-size: 20px; }
  .interior-tip { display: none; }
  .interior-bottom-bar { left: 10px; right: 10px; bottom: 10px; gap: 8px; }
  .interior-controls {
    flex: 1; min-width: 0; gap: 6px;
    overflow-x: auto; flex-wrap: nowrap;
    scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .interior-controls::-webkit-scrollbar { display: none; }
  .ic-btn {
    flex: none; min-height: 40px; padding: 0 12px;
    display: inline-flex; align-items: center; justify-content: center;
    white-space: nowrap; font-size: 12px;
  }
  .interior-exit {
    min-height: 40px; padding: 0 16px;
    display: inline-flex; align-items: center; justify-content: center;
    white-space: nowrap;
  }
}
</style>
