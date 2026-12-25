<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { buildVehicleModel } from '../game/vehicleModels';

const props = defineProps<{ vehicleId: string; kind: string }>();

const wrapEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let pivot: THREE.Group | null = null;
let model: THREE.Group | null = null;
let raf = 0;
let ro: ResizeObserver | null = null;
let last = 0;
let yaw = -0.7;
let dragging = false;
let lastX = 0;

function disposeGroup(group: THREE.Group): void {
  const mats = new Set<THREE.Material>();
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[];
    if (Array.isArray(m)) m.forEach((x) => mats.add(x));
    else if (m) mats.add(m);
  });
  mats.forEach((m) => m.dispose());
}

function mountModel(): void {
  if (!pivot) return;
  if (model) {
    pivot.remove(model);
    disposeGroup(model);
    model = null;
  }
  model = buildVehicleModel(props.kind, props.vehicleId);
  pivot.add(model);
  if (camera) {
    const dist = props.kind === 'car' ? 5.4 : 3.4;
    camera.position.set(dist * 0.72, dist * 0.38, dist * 0.74);
    camera.lookAt(0, props.kind === 'car' ? 0.85 : 0.72, 0);
  }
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
  yaw -= (e.clientX - lastX) * 0.01;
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
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(33, 1, 0.1, 60);
  camera.position.set(4.6, 2.5, 4.7);
  camera.lookAt(0, 0.85, 0);
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x5d5146, 1.35));
  const sun = new THREE.DirectionalLight(0xffd9b0, 2.1);
  sun.position.set(4.5, 6, 3.5);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd8f5, 0.55);
  fill.position.set(-4, 3, -4);
  scene.add(fill);
  // turntable
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(2.45, 2.55, 0.16, 48),
    new THREE.MeshLambertMaterial({ color: 0x252b33 }),
  );
  base.position.y = -0.08;
  scene.add(base);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.36, 0.035, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xe7b94f, toneMapped: false }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.012;
  scene.add(ring);
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(2.2, 48),
    new THREE.MeshBasicMaterial({ color: 0x3a4450, transparent: true, opacity: 0.55 }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.006;
  scene.add(glow);
  pivot = new THREE.Group();
  scene.add(pivot);
  mountModel();
  resize();
  ro = new ResizeObserver(resize);
  ro.observe(wrap);
  const tick = (t: number): void => {
    if (!renderer || !scene || !camera || !pivot) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (!dragging) yaw += dt * 0.32;
    pivot.rotation.y += (yaw - pivot.rotation.y) * Math.min(1, dt * 8 + 0.08);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
});

watch(() => [props.vehicleId, props.kind], () => mountModel());

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  ro?.disconnect();
  if (model) disposeGroup(model);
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
  model = null;
});
</script>

<template>
  <div
    ref="wrapEl"
    class="showroom"
    role="img"
    :aria-label="`3D 展车厅，可拖动旋转查看载具`"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <canvas ref="canvasEl" />
    <span class="showroom-badge">3D 展车厅</span>
    <span class="showroom-hint">拖动旋转</span>
  </div>
</template>

<style scoped>
.showroom {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  min-height: 220px;
  border-radius: 20px;
  overflow: hidden;
  border: 1px solid rgba(22, 24, 28, .14);
  background:
    radial-gradient(70% 62% at 50% 36%, rgba(122, 142, 160, .5), transparent 72%),
    linear-gradient(180deg, #333d48 0%, #232a32 62%, #171c22 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.showroom:active { cursor: grabbing; }
.showroom canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.showroom-badge, .showroom-hint {
  position: absolute;
  z-index: 1;
  padding: 5px 9px;
  border-radius: 999px;
  font: 700 10.5px/1 var(--mono);
  letter-spacing: .08em;
  color: rgba(255, 248, 235, .86);
  background: rgba(15, 19, 24, .55);
  border: 1px solid rgba(255, 248, 235, .16);
  backdrop-filter: blur(6px);
  pointer-events: none;
}
.showroom-badge { left: 12px; top: 12px; }
.showroom-hint { right: 12px; bottom: 12px; }
@media (max-width: 720px) {
  .showroom { aspect-ratio: 16 / 11; min-height: 200px; }
}
</style>
