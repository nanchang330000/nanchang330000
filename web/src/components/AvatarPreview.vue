<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { createAvatar, type Avatar } from '../game/avatar';
import type { AvatarAppearance } from '../game/appearance';

const props = defineProps<{
  primary: string;
  accent: string;
  pattern: string;
  accessories: string[];
  appearance: Required<AvatarAppearance>;
}>();

const wrapEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let pivot: THREE.Group | null = null;
let avatar: Avatar | null = null;
let raf = 0;
let ro: ResizeObserver | null = null;
let last = 0;
let yaw = 0.35;
let dragging = false;
let lastX = 0;

function mountAvatar(): void {
  if (!pivot) return;
  if (avatar) {
    pivot.remove(avatar.group);
    avatar.dispose();
    avatar = null;
  }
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

onMounted(() => {
  const canvas = canvasEl.value;
  const wrap = wrapEl.value;
  if (!canvas || !wrap) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  camera.position.set(0, 1.5, 4.75);
  camera.lookAt(0, 1.06, 0);
  scene.add(new THREE.HemisphereLight(0xfff2dc, 0x3f4a44, 1.35));
  const sun = new THREE.DirectionalLight(0xffe0b5, 2.0);
  sun.position.set(3.5, 5, 3.8);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd9f0, 0.6);
  fill.position.set(-3.5, 2.4, -3);
  scene.add(fill);
  // stage: paper turntable + shadow
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.78, 0.84, 0.1, 36),
    new THREE.MeshLambertMaterial({ color: 0x2f3c3a }),
  );
  base.position.y = -0.05;
  scene.add(base);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.022, 8, 48),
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
  scene.add(pivot);
  mountAvatar();
  resize();
  ro = new ResizeObserver(resize);
  ro.observe(wrap);
  const tick = (t: number): void => {
    if (!renderer || !scene || !camera || !pivot) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (!dragging) yaw += dt * 0.38;
    pivot.rotation.y += (yaw - pivot.rotation.y) * Math.min(1, dt * 8 + 0.08);
    avatar?.pose(t / 1000, 'idle', false);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
});

watch(
  () => [
    props.primary, props.accent, props.pattern, props.accessories.join(','),
    props.appearance.skin, props.appearance.hairStyle, props.appearance.hairColor, props.appearance.pants,
    props.appearance.headShape, props.appearance.gender, props.appearance.height,
  ],
  () => mountAvatar(),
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
    role="img"
    aria-label="3D 形象试穿，可拖动旋转"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <canvas ref="canvasEl" />
    <span class="avatar-preview-badge">3D 试穿</span>
    <span class="avatar-preview-hint">拖动旋转</span>
  </div>
</template>

<style scoped>
.avatar-preview {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 5;
  min-height: 230px;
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
}
.avatar-preview:active { cursor: grabbing; }
.avatar-preview canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.avatar-preview-badge, .avatar-preview-hint {
  position: absolute; z-index: 1; padding: 5px 9px; border-radius: 999px;
  font: 700 10.5px/1 var(--mono); letter-spacing: .08em;
  color: rgba(255, 248, 235, .86); background: rgba(12, 18, 18, .55);
  border: 1px solid rgba(255, 248, 235, .16); backdrop-filter: blur(6px); pointer-events: none;
}
.avatar-preview-badge { left: 12px; top: 12px; }
.avatar-preview-hint { right: 12px; bottom: 12px; }
</style>
