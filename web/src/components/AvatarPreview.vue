<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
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
}>(), {
  focus: 'full',
  lighting: 'day',
});

const wrapEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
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
let yaw = 0.24;
let dragging = false;
let lastX = 0;
let zoomOffset = 0;
let lastFocus = 'full';
const camPos = new THREE.Vector3(0, 1.32, 4.35);
const camTarget = new THREE.Vector3(0, 0.94, 0);

function targetCamera(): { pos: [number, number, number]; look: [number, number, number] } {
  const f = props.focus;
  if (f === 'face') {
    const z = Math.max(1.05, Math.min(2.6, 1.48 + zoomOffset * 0.4));
    return { pos: [0, 1.54, z], look: [0, 1.50, 0] };
  }
  if (f === 'feet') {
    const z = Math.max(1.5, Math.min(3.8, 2.35 + zoomOffset * 0.5));
    return { pos: [0, 0.52, z], look: [0, 0.36, 0] };
  }
  const z = Math.max(2.4, Math.min(5.6, 4.15 + zoomOffset));
  return { pos: [0, 1.26, z], look: [0, 0.92, 0] };
}

function applyLighting(): void {
  if (!hemiLight || !sunLight || !rimLight) return;
  if (props.lighting === 'night') {
    hemiLight.color.setHex(0x6c80ad);
    hemiLight.groundColor.setHex(0x1f222e);
    hemiLight.intensity = 0.65;
    sunLight.color.setHex(0xffd2a1);
    sunLight.intensity = 0.95;
    rimLight.color.setHex(0x7ca2f0);
    rimLight.intensity = 1.65;
  } else {
    hemiLight.color.setHex(0xf6f4ee);
    hemiLight.groundColor.setHex(0x3b4a46);
    hemiLight.intensity = 0.95;
    sunLight.color.setHex(0xffe9ce);
    sunLight.intensity = 1.75;
    rimLight.color.setHex(0x9cb8ea);
    rimLight.intensity = 1.15;
  }
}

function mountAvatar(): void {
  if (!pivot) return;
  if (avatar) {
    pivot.remove(avatar.group);
    avatar.dispose();
    avatar = null;
  }
  // Keep user's inspected angle when tweaking colors/accessories, but face front on gender switch
  avatar = createAvatar(props.primary, props.accent, props.pattern, {
    accessories: props.accessories,
    appearance: props.appearance,
  });
  pivot.add(avatar.group);
}

function resize(): void {
  if (!renderer || !camera || !wrapEl.value) return;
  const w = Math.max(1, wrapEl.value.clientWidth);
  const h = Math.max(1, wrapEl.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function onDown(e: PointerEvent): void {
  dragging = true;
  lastX = e.clientX;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}
function onMove(e: PointerEvent): void {
  if (!dragging) return;
  yaw -= (e.clientX - lastX) * 0.012;
  lastX = e.clientX;
}
function onUp(e: PointerEvent): void {
  dragging = false;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
}
function onWheel(e: WheelEvent): void {
  zoomOffset = Math.max(-1.4, Math.min(1.4, zoomOffset + e.deltaY * 0.002));
}

onMounted(() => {
  const canvas = canvasEl.value;
  const wrap = wrapEl.value;
  if (!canvas || !wrap) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  camera.position.copy(camPos);
  camera.lookAt(camTarget);

  hemiLight = new THREE.HemisphereLight(0xf6f4ee, 0x3b4a46, 0.95);
  sunLight = new THREE.DirectionalLight(0xffe9ce, 1.75);
  sunLight.position.set(3.0, 4.8, 3.8);
  rimLight = new THREE.DirectionalLight(0x9cb8ea, 1.15);
  rimLight.position.set(-2.6, 3.2, -3.6);
  scene.add(hemiLight, sunLight, rimLight);
  applyLighting();

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.78, 0.84, 0.1, 36),
    new THREE.MeshLambertMaterial({ color: 0x2f3c3a }),
  );
  base.position.y = -0.05;
  scene.add(base);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.020, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0xe7b94f, toneMapped: false }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.008;
  scene.add(ring);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 28),
    new THREE.MeshBasicMaterial({ color: 0x121a19, transparent: true, opacity: 0.35, depthWrite: false }),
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
    if (!dragging && props.focus === 'full') yaw += dt * 0.24;
    pivot.rotation.y += (yaw - pivot.rotation.y) * Math.min(1, dt * 8 + 0.08);
    const goal = targetCamera();
    const k = Math.min(1, dt * 6 + 0.12);
    camPos.lerp(new THREE.Vector3(...goal.pos), k);
    camTarget.lerp(new THREE.Vector3(...goal.look), k);
    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    avatar?.pose(t / 1000, 'idle', false);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
});

watch(() => props.focus, (f) => {
  if (f !== lastFocus) {
    lastFocus = f;
    zoomOffset = 0;
    if (f === 'face') yaw = 0.10;
  }
});

watch(() => props.lighting, applyLighting);

watch(() => props.appearance.gender, () => {
  yaw = 0.22;
});

watch(
  () => [
    props.primary, props.accent, props.pattern, props.accessories.join(','),
    Object.values(props.appearance).join('|'),
  ],
  () => {
    // Prefer instant zero-flicker in-place look update; fall back to full remount only on gender/variant change.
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
    aria-label="3D 形象试穿，可拖动旋转与滚轮缩放"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @wheel.prevent="onWheel"
  >
    <canvas ref="canvasEl" />
    <span class="avatar-preview-badge">3D 试穿</span>
    <span class="avatar-preview-hint">拖动旋转 · 滚轮缩放</span>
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
</style>
