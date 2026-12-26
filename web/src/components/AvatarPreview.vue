<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { createAvatar, type Avatar } from '../game/avatar';
import type { AvatarAppearance } from '../game/appearance';

const props = withDefaults(defineProps<{
  primary: string;
  accent: string;
  pattern: string;
  accessories: string[];
  appearance: Required<AvatarAppearance>;
  focus?: 'full' | 'face' | 'feet';
  lighting?: 'day' | 'night';
  anim?: 'idle' | 'walk' | 'run';
  autoRotate?: boolean;
}>(), {
  focus: 'full',
  lighting: 'day',
  anim: 'idle',
  autoRotate: false,
});

const wrapEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const loadState = ref<'loading' | 'ready' | 'error'>('loading');
const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
const hintText = computed(() => (isTouch ? '单指旋转 · 双指缩放' : '拖动旋转 · 滚轮缩放'));

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let hemiLight: THREE.HemisphereLight | null = null;
let sunLight: THREE.DirectionalLight | null = null;
let rimLight: THREE.DirectionalLight | null = null;
let pivot: THREE.Group | null = null;
let avatar: Avatar | null = null;
let raf = 0;
let ro: ResizeObserver | null = null;
let last = 0;
let yaw = 0.22;
let pitch = 0.04;
let zoomOffset = 0;
let lastFocus = 'full';
let lastGender = props.appearance.gender;
const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist = 0;

// Pre-allocated vectors to avoid per-frame GC churn.
const camPos = new THREE.Vector3(0, 1.15, 4.95);
const camTarget = new THREE.Vector3(0, 0.88, 0);
const _goalPos = new THREE.Vector3();
const _goalLook = new THREE.Vector3();

function updateGoalVectors(): void {
  const f = props.focus;
  let dist = 4.95;
  let lookY = 0.88;
  let baseY = 1.05;
  if (f === 'face') {
    dist = Math.max(1.15, Math.min(2.7, 1.62 + zoomOffset * 0.42));
    lookY = 1.50;
    baseY = 1.54;
  } else if (f === 'feet') {
    dist = Math.max(1.5, Math.min(3.8, 2.35 + zoomOffset * 0.5));
    lookY = 0.34;
    baseY = 0.48;
  } else {
    dist = Math.max(2.6, Math.min(6.4, 4.95 + zoomOffset));
    lookY = 0.88;
    baseY = 1.05;
  }
  const elev = Math.sin(pitch) * dist * 0.55;
  const horiz = Math.cos(pitch * 0.65) * dist;
  _goalLook.set(0, lookY, 0);
  _goalPos.set(0, Math.max(0.22, baseY + elev), horiz);
}

function applyLighting(): void {
  if (!hemiLight || !sunLight || !rimLight) return;
  if (props.lighting === 'night') {
    hemiLight.color.setHex(0x6c80ad);
    hemiLight.groundColor.setHex(0x1f222e);
    hemiLight.intensity = 0.62;
    sunLight.color.setHex(0xffd2a1);
    sunLight.intensity = 0.85;
    rimLight.color.setHex(0x7ca2f0);
    rimLight.intensity = 1.15;
  } else {
    hemiLight.color.setHex(0xf6f4ee);
    hemiLight.groundColor.setHex(0x3b4a46);
    hemiLight.intensity = 0.92;
    sunLight.color.setHex(0xffe9ce);
    sunLight.intensity = 1.72;
    rimLight.color.setHex(0x9cb8ea);
    rimLight.intensity = 0.95;
  }
  avatar?.setTimeOfDay?.(props.lighting);
}

function mountAvatar(): void {
  if (!pivot) return;
  if (avatar) {
    pivot.remove(avatar.group);
    avatar.dispose();
    avatar = null;
  }
  loadState.value = 'loading';
  avatar = createAvatar(props.primary, props.accent, props.pattern, {
    accessories: props.accessories,
    appearance: props.appearance,
    onStatus: (s) => {
      loadState.value = s;
    },
  });
  avatar.setTimeOfDay?.(props.lighting);
  pivot.add(avatar.group);
}

function resetCamera(): void {
  yaw = props.focus === 'face' ? 0.08 : 0.22;
  pitch = 0.04;
  zoomOffset = 0;
}

function resize(): void {
  if (!renderer || !camera || !wrapEl.value) return;
  const w = Math.max(1, wrapEl.value.clientWidth);
  const h = Math.max(1, wrapEl.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function pinchDistance(): number {
  if (activePointers.size < 2) return 0;
  const pts = [...activePointers.values()];
  return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
}

function onDown(e: PointerEvent): void {
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  if (activePointers.size === 2) lastPinchDist = pinchDistance();
}

function onMove(e: PointerEvent): void {
  const prev = activePointers.get(e.pointerId);
  if (!prev) return;
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  prev.x = e.clientX;
  prev.y = e.clientY;

  if (activePointers.size >= 2) {
    const d = pinchDistance();
    if (lastPinchDist > 0 && d > 0) {
      zoomOffset = Math.max(-1.6, Math.min(1.6, zoomOffset + (lastPinchDist - d) * 0.012));
    }
    lastPinchDist = d;
    return;
  }
  yaw -= dx * 0.012;
  pitch = Math.max(-0.18, Math.min(0.55, pitch + dy * 0.008));
}

function onUp(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) lastPinchDist = 0;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
}

function onWheel(e: WheelEvent): void {
  zoomOffset = Math.max(-1.6, Math.min(1.6, zoomOffset + e.deltaY * 0.002));
}

function captureCanvas(): HTMLCanvasElement | null {
  if (!renderer || !scene || !camera) return null;
  renderer.render(scene, camera);
  return renderer.domElement;
}

defineExpose({ resetCamera, captureCanvas });

onMounted(() => {
  const canvas = canvasEl.value;
  const wrap = wrapEl.value;
  if (!canvas || !wrap) return;
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  updateGoalVectors();
  camPos.copy(_goalPos);
  camTarget.copy(_goalLook);
  camera.position.copy(camPos);
  camera.lookAt(camTarget);

  hemiLight = new THREE.HemisphereLight(0xf6f4ee, 0x3b4a46, 0.92);
  sunLight = new THREE.DirectionalLight(0xffe9ce, 1.72);
  sunLight.position.set(3.0, 4.8, 3.8);
  rimLight = new THREE.DirectionalLight(0x9cb8ea, 0.95);
  rimLight.position.set(-2.6, 3.2, -3.6);
  scene.add(hemiLight, sunLight, rimLight);
  applyLighting();

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.74, 0.09, 36),
    new THREE.MeshLambertMaterial({ color: 0x2f3c3a }),
  );
  base.position.y = -0.045;
  scene.add(base);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.018, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0xe7b94f, toneMapped: false }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.008;
  scene.add(ring);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 28),
    new THREE.MeshBasicMaterial({ color: 0x121a19, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  scene.add(shadow);

  pivot = new THREE.Group();
  pivot.rotation.y = yaw;
  scene.add(pivot);
  mountAvatar();
  resize();
  ro = new ResizeObserver(resize);
  ro.observe(wrap);

  const tick = (t: number): void => {
    if (!renderer || !scene || !camera || !pivot) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (props.autoRotate && activePointers.size === 0) yaw += dt * 0.28;
    pivot.rotation.y += (yaw - pivot.rotation.y) * Math.min(1, dt * 8 + 0.08);
    updateGoalVectors();
    const k = Math.min(1, dt * 6 + 0.14);
    camPos.lerp(_goalPos, k);
    camTarget.lerp(_goalLook, k);
    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    avatar?.pose(t / 1000, props.anim, false);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
});

watch(() => props.focus, (f) => {
  if (f !== lastFocus) {
    lastFocus = f;
    zoomOffset = 0;
    pitch = f === 'face' ? 0.02 : 0.04;
    if (f === 'face') yaw = 0.08;
  }
});

watch(() => props.lighting, applyLighting);

watch(() => props.appearance.gender, (g) => {
  if (g !== lastGender) {
    lastGender = g;
    yaw = 0.22;
    pitch = 0.04;
  }
});

watch(
  () => [
    props.primary, props.accent, props.pattern,
    [...props.accessories].sort().join(','),
    JSON.stringify(props.appearance),
  ],
  () => {
    if (avatar?.updateLook?.(props.primary, props.accent, {
      accessories: props.accessories,
      appearance: props.appearance,
    })) {
      return;
    }
    mountAvatar();
  },
);

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  ro?.disconnect();
  if (avatar) {
    pivot?.remove(avatar.group);
    avatar.dispose();
    avatar = null;
  }
  scene?.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[];
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
  renderer?.dispose();
  renderer?.forceContextLoss();
  renderer = null;
  scene = null;
  camera = null;
  pivot = null;
});
</script>

<template>
  <div
    ref="wrapEl"
    class="avatar-preview"
    :class="{ night: lighting === 'night' }"
    role="img"
    :aria-label="'3D 形象试穿，' + hintText"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @dblclick="resetCamera"
    @wheel.prevent="onWheel"
  >
    <canvas ref="canvasEl" />
    <span class="avatar-preview-badge">3D 试穿</span>
    <button type="button" class="avatar-reset-btn" title="重置视角" aria-label="重置视角" @pointerdown.stop @click.stop="resetCamera">↺</button>
    <span class="avatar-preview-hint">{{ hintText }}</span>

    <div v-if="loadState === 'loading'" class="avatar-overlay">
      <span class="spinner" />
      <span>模型加载中…</span>
    </div>
    <div v-else-if="loadState === 'error'" class="avatar-overlay error">
      <span>模型加载失败，已切换简化形象</span>
      <button type="button" class="retry-btn" @pointerdown.stop @click.stop="mountAvatar">重试</button>
    </div>
  </div>
</template>

<style scoped>
.avatar-preview {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  min-height: 290px;
  border-radius: 20px;
  overflow: hidden;
  border: 1px solid rgba(22, 24, 28, .16);
  background:
    radial-gradient(70% 58% at 50% 30%, rgba(69, 104, 96, .85), transparent 72%),
    linear-gradient(180deg, #31423f 0%, #1f2c2b 62%, #131b1b 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08);
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition: background 240ms ease;
}
.avatar-preview.night {
  background:
    radial-gradient(70% 55% at 50% 25%, rgba(66, 86, 138, .72), transparent 72%),
    linear-gradient(180deg, #1b2236 0%, #121728 62%, #0a0d16 100%);
}
.avatar-preview:active { cursor: grabbing; }
.avatar-preview canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.avatar-preview-badge, .avatar-preview-hint {
  position: absolute; z-index: 1; padding: 5px 9px; border-radius: 999px;
  font: 700 10px/1 var(--mono); letter-spacing: .06em;
  color: rgba(255, 248, 235, .86); background: rgba(12, 18, 18, .55);
  border: 1px solid rgba(255, 248, 235, .16); backdrop-filter: blur(6px); pointer-events: none;
}
.avatar-preview-badge { left: 10px; top: 10px; }
.avatar-preview-hint { right: 10px; bottom: 10px; }
.avatar-reset-btn {
  position: absolute; right: 10px; top: 10px; z-index: 2;
  width: 26px; height: 26px; padding: 0; border-radius: 50%;
  border: 1px solid rgba(255, 248, 235, .24); background: rgba(12, 18, 18, .58);
  color: rgba(255, 248, 235, .92); font-size: 13px; line-height: 1; cursor: pointer;
  backdrop-filter: blur(6px); transition: background-color 140ms ease;
}
.avatar-reset-btn:hover { background: rgba(12, 18, 18, .85); }
.avatar-overlay {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 8px;
  background: rgba(14, 20, 20, .42); backdrop-filter: blur(2px);
  color: rgba(255, 248, 235, .92); font-size: 12px; font-weight: 700;
}
.avatar-overlay.error { background: rgba(28, 18, 18, .58); }
.spinner {
  width: 22px; height: 22px; border-radius: 50%;
  border: 2.5px solid rgba(255, 248, 235, .25); border-top-color: #f2c14e;
  animation: spin 0.75s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.retry-btn {
  padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(255, 248, 235, .36);
  background: rgba(242, 193, 78, .9); color: #16181c; font-size: 11px; font-weight: 800; cursor: pointer;
}
</style>