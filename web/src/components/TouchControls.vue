<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { Engine, PromptInfo } from '../game/engine';
import {
  compactActionVerb,
  haptic,
  isPointerCancelledByDrag,
  sampleJoystick,
  TOUCH_CONSTANTS,
  ZERO_MOVE,
  type PlayControlMode,
  type Point2D,
} from '../game/touchInput';
import { unlockAudio } from '../game/audio';

const props = defineProps<{
  engine: Engine | null;
  mode: PlayControlMode;
  prompt: PromptInfo | null;
  firstPerson: boolean;
  dignityActive: boolean;
  touring: boolean;
  vehicleLightsOn: boolean;
  vehicleKind: string;
}>();

const emit = defineEmits<{
  (e: 'toggle-view'): void;
  (e: 'stop-tour'): void;
}>();

type ActionId = 'main' | 'jump' | 'top' | 'boost' | 'brake' | 'exit' | 'view' | 'light' | 'bell';

const joyZoneEl = ref<HTMLElement | null>(null);
const joyBaseEl = ref<HTMLElement | null>(null);
const joyKnobEl = ref<HTMLElement | null>(null);
const lookZoneEl = ref<HTMLElement | null>(null);

const joyState = reactive({
  active: false,
  pointerId: -1,
  knobX: 0,
  knobY: 0,
  angleDeg: 0,
  magnitude: 0,
  sprint: false,
});

// Captured from the fixed base on pointerdown; never follows the finger.
let joyCenter: Point2D = { x: 0, y: 0 };
let joyTravelRadius: number = TOUCH_CONSTANTS.JOY_RADIUS;

const btnState = reactive<Record<ActionId, { active: boolean; cancelled: boolean; pointerId: number; ox: number; oy: number; radius: number }>>({
  main: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 29 },
  jump: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  top: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  boost: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 29 },
  brake: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  exit: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 21 },
  view: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 18 },
  light: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 20 },
  bell: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 20 },
});

const lookPointers = new Map<number, Point2D>();
let lastPinchDist: number | null = null;
let lastTapAt = 0;
let lastTapPos: Point2D = { x: 0, y: 0 };
let lookDownPos: Point2D = { x: 0, y: 0 };
let lookMoved = false;

const idle = ref(false);
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function wakeControls(): void {
  idle.value = false;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!joyState.active && lookPointers.size === 0 && !Object.values(btnState).some((b) => b.active)) {
      idle.value = true;
    }
  }, TOUCH_CONSTANTS.IDLE_FADE_MS);
}

const showPlayLayer = computed(() => props.mode === 'on_foot' || props.mode === 'in_vehicle');
const showActions = computed(() => props.mode === 'on_foot' || props.mode === 'in_vehicle');

const mainActionKind = computed<'mount' | 'interact' | 'vehicle'>(() => {
  if (!props.prompt) return 'vehicle';
  if (props.prompt.action.includes('跨上')) return 'mount';
  return 'interact';
});

const mainActionLabel = computed(() => {
  if (!props.prompt) return '叫车';
  return compactActionVerb(props.prompt.action);
});

const topShowsCallVehicle = computed(() => props.mode === 'on_foot' && !!props.prompt && !props.dignityActive);

const arcTransform = computed(() => `rotate(${joyState.angleDeg.toFixed(1)}deg)`);

function resetJoystick(): void {
  joyState.active = false;
  joyState.pointerId = -1;
  joyState.knobX = 0;
  joyState.knobY = 0;
  joyState.angleDeg = 0;
  joyState.magnitude = 0;
  joyState.sprint = false;
  props.engine?.setTouchMove({ ...ZERO_MOVE });
}

function resetButton(id: ActionId): void {
  const b = btnState[id];
  b.active = false;
  b.cancelled = false;
  b.pointerId = -1;
  if (id === 'boost') props.engine?.setTouchBoost(false);
  if (id === 'brake') props.engine?.setTouchBrake(false);
}

function resetAll(): void {
  resetJoystick();
  lookPointers.clear();
  lastPinchDist = null;
  for (const id of Object.keys(btnState) as ActionId[]) resetButton(id);
  props.engine?.clearTouchInput();
}

watch(() => props.mode, (next) => {
  if (next === 'blocked' || next === 'cinematic' || next === 'passenger') {
    resetAll();
  } else {
    // Release hold buttons when swapping between on_foot and in_vehicle.
    for (const id of Object.keys(btnState) as ActionId[]) resetButton(id);
    wakeControls();
  }
});

// ---------- fixed-base joystick ----------

function onJoyDown(e: PointerEvent): void {
  if (!showPlayLayer.value || joyState.active) return;
  unlockAudio();
  wakeControls();
  e.preventDefault();
  const baseRect = joyBaseEl.value?.getBoundingClientRect();
  const knobRect = joyKnobEl.value?.getBoundingClientRect();
  if (baseRect) {
    joyCenter = { x: baseRect.left + baseRect.width / 2, y: baseRect.top + baseRect.height / 2 };
    joyTravelRadius = knobRect
      ? Math.max(16, (baseRect.width - knobRect.width) / 2 - 1)
      : TOUCH_CONSTANTS.JOY_RADIUS;
  } else {
    joyCenter = { x: e.clientX, y: e.clientY };
    joyTravelRadius = TOUCH_CONSTANTS.JOY_RADIUS;
  }
  joyState.active = true;
  joyState.pointerId = e.pointerId;
  joyZoneEl.value?.setPointerCapture?.(e.pointerId);
  applyJoyPoint(e.clientX, e.clientY);
}

function applyJoyPoint(px: number, py: number): void {
  const sample = sampleJoystick(px - joyCenter.x, py - joyCenter.y, joyTravelRadius);
  joyState.knobX = sample.knobX;
  joyState.knobY = sample.knobY;
  joyState.angleDeg = sample.angleDeg;
  joyState.magnitude = sample.move.magnitude;
  joyState.sprint = sample.move.sprint;
  props.engine?.setTouchMove(sample.move);
}

function onJoyMove(e: PointerEvent): void {
  if (!joyState.active || e.pointerId !== joyState.pointerId) return;
  wakeControls();
  e.preventDefault();
  applyJoyPoint(e.clientX, e.clientY);
}

function onJoyUp(e: PointerEvent): void {
  if (e.pointerId !== joyState.pointerId) return;
  resetJoystick();
  wakeControls();
}

// ---------- right-half look, pinch zoom & double-tap recenter ----------

function pinchDist(): number | null {
  if (lookPointers.size < 2) return null;
  const pts = [...lookPointers.values()];
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

function onLookDown(e: PointerEvent): void {
  if (!showPlayLayer.value) return;
  unlockAudio();
  wakeControls();
  e.preventDefault();
  lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lookZoneEl.value?.setPointerCapture?.(e.pointerId);
  if (lookPointers.size === 1) {
    lookDownPos = { x: e.clientX, y: e.clientY };
    lookMoved = false;
    lastPinchDist = null;
  } else if (lookPointers.size === 2) {
    lastPinchDist = pinchDist();
    lookMoved = true;
  }
}

function onLookMove(e: PointerEvent): void {
  const prev = lookPointers.get(e.pointerId);
  if (!prev) return;
  wakeControls();
  e.preventDefault();
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lookPointers.size === 1) {
    if (Math.hypot(e.clientX - lookDownPos.x, e.clientY - lookDownPos.y) > 8) lookMoved = true;
    props.engine?.orbitBy(dx * TOUCH_CONSTANTS.LOOK_SENSITIVITY, dy * TOUCH_CONSTANTS.LOOK_SENSITIVITY);
  } else if (lookPointers.size >= 2) {
    const nextDist = pinchDist();
    if (nextDist !== null && lastPinchDist !== null) {
      props.engine?.zoomBy(-(nextDist - lastPinchDist) * TOUCH_CONSTANTS.PINCH_ZOOM_SENSITIVITY);
    }
    lastPinchDist = nextDist;
  }
}

function onLookUp(e: PointerEvent): void {
  if (!lookPointers.has(e.pointerId)) return;
  const wasSingle = lookPointers.size === 1;
  lookPointers.delete(e.pointerId);
  lastPinchDist = pinchDist();
  if (wasSingle && !lookMoved) {
    const now = performance.now();
    const d = Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y);
    if (now - lastTapAt <= TOUCH_CONSTANTS.DOUBLE_TAP_MS && d <= TOUCH_CONSTANTS.DOUBLE_TAP_DIST) {
      props.engine?.recenterCamera();
      haptic(10);
      lastTapAt = 0;
    } else {
      lastTapAt = now;
      lastTapPos = { x: e.clientX, y: e.clientY };
    }
  }
  wakeControls();
}

// ---------- action cluster buttons with slide-out cancel ----------

function onBtnDown(id: ActionId, radius: number, e: PointerEvent): void {
  unlockAudio();
  wakeControls();
  e.preventDefault();
  e.stopPropagation();
  const el = e.currentTarget as HTMLElement | null;
  el?.setPointerCapture?.(e.pointerId);
  const rect = el?.getBoundingClientRect();
  const ox = rect ? rect.left + rect.width / 2 : e.clientX;
  const oy = rect ? rect.top + rect.height / 2 : e.clientY;
  const b = btnState[id];
  b.active = true;
  b.cancelled = false;
  b.pointerId = e.pointerId;
  b.ox = ox;
  b.oy = oy;
  b.radius = radius;
  if (id === 'boost') props.engine?.setTouchBoost(true);
  if (id === 'brake') props.engine?.setTouchBrake(true);
  if (id === 'jump') {
    props.engine?.queueJump();
    haptic(8);
  }
}

function onBtnMove(id: ActionId, e: PointerEvent): void {
  const b = btnState[id];
  if (!b.active || e.pointerId !== b.pointerId) return;
  e.preventDefault();
  const out = isPointerCancelledByDrag({ x: b.ox, y: b.oy }, e.clientX, e.clientY, b.radius);
  if (out !== b.cancelled) {
    b.cancelled = out;
    if (id === 'boost') props.engine?.setTouchBoost(!out);
    if (id === 'brake') props.engine?.setTouchBrake(!out);
  }
}

function commitAction(id: ActionId): void {
  if (!props.engine) return;
  if (id === 'main') {
    if (props.prompt) props.engine.onInteractKey();
    else props.engine.toggleVehicle();
    haptic(10);
  } else if (id === 'top') {
    if (topShowsCallVehicle.value) props.engine.toggleVehicle();
    else emit('toggle-view');
    haptic(10);
  } else if (id === 'exit') {
    props.engine.dismountVehicle();
    haptic(12);
  } else if (id === 'view') {
    emit('toggle-view');
    haptic(8);
  } else if (id === 'light') {
    props.engine.toggleVehicleLights();
    haptic(10);
  } else if (id === 'bell') {
    props.engine.ringVehicleBell();
    haptic(12);
  }
}

function onBtnUp(id: ActionId, e: PointerEvent): void {
  const b = btnState[id];
  if (e.pointerId !== b.pointerId) return;
  e.preventDefault();
  const shouldCommit = b.active && !b.cancelled;
  resetButton(id);
  if (shouldCommit) commitAction(id);
  wakeControls();
}

function onBtnCancel(id: ActionId, e: PointerEvent): void {
  if (e.pointerId !== btnState[id].pointerId) return;
  resetButton(id);
}

function onVisibilityChange(): void {
  if (document.hidden) resetAll();
}

onMounted(() => {
  wakeControls();
  window.addEventListener('blur', resetAll);
  window.addEventListener('orientationchange', resetAll);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  if (idleTimer) clearTimeout(idleTimer);
  resetAll();
  window.removeEventListener('blur', resetAll);
  window.removeEventListener('orientationchange', resetAll);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div class="touch-root" :class="{ 'is-idle': idle, 'is-dignity': dignityActive }" aria-hidden="false">
    <!-- capture layers sit below HUD cards/dock and action buttons -->
    <template v-if="showPlayLayer">
      <div
        ref="lookZoneEl"
        class="touch-zone touch-zone-look"
        data-testid="touch-look-zone"
        @pointerdown="onLookDown"
        @pointermove="onLookMove"
        @pointerup="onLookUp"
        @pointercancel="onLookUp"
        @lostpointercapture="onLookUp"
      />

      <div class="joy-anchor" aria-hidden="true">
        <div
          ref="joyZoneEl"
          class="touch-zone touch-zone-move"
          data-testid="touch-move-zone"
          @pointerdown="onJoyDown"
          @pointermove="onJoyMove"
          @pointerup="onJoyUp"
          @pointercancel="onJoyUp"
          @lostpointercapture="onJoyUp"
        />
        <div ref="joyBaseEl" class="joy-base" :class="{ 'is-active': joyState.active, 'is-sprint': joyState.sprint }">
          <svg v-if="joyState.magnitude > 0.05" class="joy-arc" viewBox="0 0 120 120" :style="{ transform: arcTransform }">
            <path d="M 32 22 A 48 48 0 0 1 88 22" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" />
          </svg>
          <span ref="joyKnobEl" class="joy-knob" :style="{ transform: `translate(${joyState.knobX}px, ${joyState.knobY}px)` }">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
              <path d="M12 5v14M5 12h14" opacity="0.45" />
            </svg>
          </span>
        </div>
      </div>
    </template>

    <!-- compact thumb-arc action cluster -->
    <div v-if="showActions" class="touch-actions" :data-mode="mode">
      <template v-if="mode === 'on_foot'">
        <button
          type="button"
          class="t-btn t-sat t-sat-top"
          :class="{ active: btnState.top.active, cancelled: btnState.top.cancelled }"
          :aria-label="topShowsCallVehicle ? '叫车' : (firstPerson ? '切回第三人称' : '切到第一人称')"
          data-testid="touch-top"
          @pointerdown="onBtnDown('top', 22, $event)"
          @pointermove="onBtnMove('top', $event)"
          @pointerup="onBtnUp('top', $event)"
          @pointercancel="onBtnCancel('top', $event)"
          @lostpointercapture="onBtnCancel('top', $event)"
        >
          <svg v-if="topShowsCallVehicle" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="17" r="2.5"/><circle cx="17.5" cy="17" r="2.5"/><path d="M6.5 17 10 9h4.5l3 8M9 12h6M13 6h3"/></svg>
          <span v-else class="t-mini-mono">{{ firstPerson ? '3P' : '1P' }}</span>
          <small>{{ topShowsCallVehicle ? '叫车' : '视角' }}</small>
        </button>

        <button
          type="button"
          class="t-btn t-sat t-sat-left"
          :class="{ active: btnState.jump.active, cancelled: btnState.jump.cancelled }"
          aria-label="跳跃"
          data-testid="touch-jump"
          @pointerdown="onBtnDown('jump', 22, $event)"
          @pointermove="onBtnMove('jump', $event)"
          @pointerup="onBtnUp('jump', $event)"
          @pointercancel="onBtnCancel('jump', $event)"
          @lostpointercapture="onBtnCancel('jump', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V6M7 11l5-5 5 5"/></svg>
          <small>跳</small>
        </button>

        <button
          type="button"
          class="t-btn t-main"
          :class="[`kind-${mainActionKind}`, { active: btnState.main.active, cancelled: btnState.main.cancelled }]"
          :aria-label="mainActionLabel"
          data-testid="touch-main"
          @pointerdown="onBtnDown('main', 29, $event)"
          @pointermove="onBtnMove('main', $event)"
          @pointerup="onBtnUp('main', $event)"
          @pointercancel="onBtnCancel('main', $event)"
          @lostpointercapture="onBtnCancel('main', $event)"
        >
          <svg v-if="mainActionKind === 'vehicle' || mainActionKind === 'mount'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="17" r="2.5"/><circle cx="17.5" cy="17" r="2.5"/><path d="M6.5 17 10 9h4.5l3 8M9 12h6M13 6h3"/></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.5"/><path d="m9.5 12 1.8 1.8 3.6-3.8"/></svg>
          <small>{{ mainActionLabel }}</small>
        </button>
      </template>

      <template v-else-if="mode === 'in_vehicle'">
        <!-- separated exit door button above boost to prevent accidental bail-out -->
        <button
          type="button"
          class="t-btn t-sat t-sat-door"
          :class="{ active: btnState.exit.active, cancelled: btnState.exit.cancelled }"
          aria-label="下车"
          data-testid="touch-exit"
          @pointerdown="onBtnDown('exit', 21, $event)"
          @pointermove="onBtnMove('exit', $event)"
          @pointerup="onBtnUp('exit', $event)"
          @pointercancel="onBtnCancel('exit', $event)"
          @lostpointercapture="onBtnCancel('exit', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>
          <small>下车</small>
        </button>

        <button
          type="button"
          class="t-btn t-sat t-sat-view"
          :class="{ active: btnState.view.active, cancelled: btnState.view.cancelled }"
          :aria-label="firstPerson ? '切回第三人称' : '切到第一人称'"
          data-testid="touch-view"
          @pointerdown="onBtnDown('view', 18, $event)"
          @pointermove="onBtnMove('view', $event)"
          @pointerup="onBtnUp('view', $event)"
          @pointercancel="onBtnCancel('view', $event)"
          @lostpointercapture="onBtnCancel('view', $event)"
        >
          <span class="t-mini-mono">{{ firstPerson ? '3P' : '1P' }}</span>
        </button>

        <button
          type="button"
          class="t-btn t-sat t-sat-left t-brake"
          :class="{ active: btnState.brake.active, cancelled: btnState.brake.cancelled }"
          aria-label="刹停"
          data-testid="touch-brake"
          @pointerdown="onBtnDown('brake', 22, $event)"
          @pointermove="onBtnMove('brake', $event)"
          @pointerup="onBtnUp('brake', $event)"
          @pointercancel="onBtnCancel('brake', $event)"
          @lostpointercapture="onBtnCancel('brake', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>
          <small>刹停</small>
        </button>

        <button
          type="button"
          class="t-btn t-main kind-boost"
          :class="{ active: btnState.boost.active, cancelled: btnState.boost.cancelled }"
          aria-label="按住加速"
          data-testid="touch-boost"
          @pointerdown="onBtnDown('boost', 29, $event)"
          @pointermove="onBtnMove('boost', $event)"
          @pointerup="onBtnUp('boost', $event)"
          @pointercancel="onBtnCancel('boost', $event)"
          @lostpointercapture="onBtnCancel('boost', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"/></svg>
          <small>加速</small>
        </button>

        <button
          type="button"
          class="t-btn t-sat t-sat-light"
          :class="{ active: btnState.light.active, cancelled: btnState.light.cancelled, 'is-on': vehicleLightsOn }"
          :aria-label="vehicleLightsOn ? '关闭车灯' : '打开车灯'"
          :aria-pressed="vehicleLightsOn"
          data-testid="touch-light"
          @pointerdown="onBtnDown('light', 20, $event)"
          @pointermove="onBtnMove('light', $event)"
          @pointerup="onBtnUp('light', $event)"
          @pointercancel="onBtnCancel('light', $event)"
          @lostpointercapture="onBtnCancel('light', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.2 1.1 2V16h5v-.2c0-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z"/></svg>
          <small>车灯</small>
        </button>

        <button
          type="button"
          class="t-btn t-sat t-sat-bell"
          :class="{ active: btnState.bell.active, cancelled: btnState.bell.cancelled }"
          :aria-label="vehicleKind === 'car' ? '按喇叭' : '按车铃'"
          data-testid="touch-bell"
          @pointerdown="onBtnDown('bell', 20, $event)"
          @pointermove="onBtnMove('bell', $event)"
          @pointerup="onBtnUp('bell', $event)"
          @pointercancel="onBtnCancel('bell', $event)"
          @lostpointercapture="onBtnCancel('bell', $event)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>
          <small>{{ vehicleKind === 'car' ? '喇叭' : '车铃' }}</small>
        </button>
      </template>
    </div>

    <!-- cinematic aerial tour exit pill -->
    <button
      v-if="mode === 'cinematic' && touring"
      type="button"
      class="touch-tour-exit"
      @click="emit('stop-tour')"
    >
      退出巡游
    </button>
  </div>
</template>

<style scoped>
.touch-root {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
.touch-zone {
  position: fixed;
  pointer-events: auto;
  touch-action: none;
}
.touch-zone-look {
  inset: 0;
  z-index: 1;
}
.joy-anchor {
  position: fixed;
  left: max(22px, env(safe-area-inset-left, 0px));
  bottom: calc(78px + env(safe-area-inset-bottom, 0px));
  width: 112px;
  height: 112px;
  z-index: 2;
  pointer-events: none;
}
.joy-anchor .touch-zone-move {
  position: absolute;
  inset: -28px;
  z-index: 1;
}

.joy-base,
.touch-actions {
  transition: opacity 260ms ease;
}
.touch-root.is-idle .joy-base,
.touch-root.is-idle .touch-actions {
  opacity: 0.34;
}

.joy-base {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 253, 248, 0.5);
  background: radial-gradient(circle at 50% 40%, rgba(255, 253, 248, 0.16), rgba(22, 24, 28, 0.26) 72%);
  box-shadow: inset 0 0 0 6px rgba(255, 253, 248, 0.06), 0 10px 24px rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  pointer-events: none;
  transition: opacity 260ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
.joy-base::before {
  content: "";
  position: absolute;
  inset: -7px;
  border-radius: 50%;
  border: 1.5px dashed rgba(255, 253, 248, 0.28);
  pointer-events: none;
}
.joy-base.is-active {
  border-color: rgba(255, 253, 248, 0.78);
  background: radial-gradient(circle at 50% 42%, rgba(255, 253, 248, 0.18), rgba(22, 24, 28, 0.34) 72%);
}
.joy-base.is-sprint {
  border-color: rgba(242, 193, 78, 0.95);
  box-shadow: 0 0 22px rgba(242, 193, 78, 0.34), inset 0 0 0 5px rgba(242, 193, 78, 0.12);
}
.touch-root.is-dignity .joy-base {
  border-color: rgba(111, 211, 184, 0.65);
}
.joy-arc {
  position: absolute;
  inset: -4px;
  width: 120px;
  height: 120px;
  color: var(--lime, #f2c14e);
  pointer-events: none;
}
.touch-root.is-dignity .joy-arc {
  color: #6fd3b8;
}
.joy-knob {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 28%, #fffdf8, #e9e1d2 72%);
  border: 1.5px solid rgba(22, 24, 28, 0.2);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.32), inset 0 -3px 6px rgba(22, 24, 28, 0.12), inset 0 2px 2px rgba(255, 255, 255, 0.85);
  display: grid;
  place-items: center;
  color: rgba(22, 24, 28, 0.62);
}
.joy-knob svg {
  width: 18px;
  height: 18px;
}

.touch-actions {
  position: fixed;
  right: max(18px, env(safe-area-inset-right, 0px));
  bottom: calc(74px + env(safe-area-inset-bottom, 0px));
  width: 176px;
  height: 140px;
  z-index: 3;
  pointer-events: none;
}

.t-btn {
  position: absolute;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 253, 248, 0.42);
  background: linear-gradient(180deg, rgba(32, 36, 42, 0.64), rgba(18, 20, 24, 0.5));
  color: #fffdf8;
  backdrop-filter: blur(10px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0;
  pointer-events: auto;
  touch-action: none;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.16);
  transition: transform 90ms ease, background-color 140ms ease, border-color 140ms ease, opacity 140ms ease, box-shadow 140ms ease;
}
.t-btn svg {
  width: 20px;
  height: 20px;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.25));
}
.t-btn small {
  font-size: 9.5px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.04em;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
}
.t-mini-mono {
  font: 800 12px/1 var(--mono, monospace);
  letter-spacing: -0.02em;
}
.t-btn.active {
  transform: scale(0.92);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.28), inset 0 2px 4px rgba(0, 0, 0, 0.2);
}
.t-btn.cancelled {
  opacity: 0.45;
  background: rgba(200, 64, 46, 0.55);
  border-color: rgba(255, 190, 180, 0.7);
}
.t-btn.is-on {
  background: linear-gradient(180deg, #f8d273, var(--lime, #f2c14e) 58%, #e2ae37);
  border-color: rgba(22, 24, 28, 0.78);
  color: #16181c;
  box-shadow: 0 8px 20px rgba(184, 137, 27, 0.42), 0 0 16px rgba(242, 193, 78, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.6), inset 0 -2px 4px rgba(120, 80, 0, 0.18);
}
.t-btn.is-on svg {
  filter: none;
}
.t-btn.is-on small {
  text-shadow: none;
}

.t-main {
  right: 0;
  bottom: 0;
  width: 60px;
  height: 60px;
}
.t-main svg {
  width: 22px;
  height: 22px;
}
.t-main small {
  font-size: 10.5px;
}
.t-main {
  border-width: 2px;
}
.t-main.kind-mount,
.t-main.kind-boost {
  background: linear-gradient(180deg, #f8d273, var(--lime, #f2c14e) 58%, #e2ae37);
  border-color: rgba(22, 24, 28, 0.78);
  color: #16181c;
  box-shadow: 0 10px 24px rgba(184, 137, 27, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.6), inset 0 -2px 4px rgba(120, 80, 0, 0.18);
}
.t-main.kind-mount small,
.t-main.kind-boost small {
  text-shadow: none;
}
.t-main.kind-mount svg,
.t-main.kind-boost svg {
  filter: none;
}
.t-main.kind-interact {
  background: linear-gradient(180deg, #1b9a86, var(--jade, #0f7a6a) 62%, #0b6457);
  border-color: rgba(255, 253, 248, 0.78);
  color: #fffdf8;
  box-shadow: 0 10px 24px rgba(8, 70, 60, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.26), inset 0 -2px 4px rgba(0, 30, 26, 0.25);
}
.t-main.kind-vehicle {
  background: linear-gradient(180deg, rgba(255, 253, 248, 0.32), rgba(255, 253, 248, 0.16));
  border-color: rgba(255, 253, 248, 0.62);
  color: #fffdf8;
}

.t-sat {
  width: 44px;
  height: 44px;
}
.t-sat-left {
  right: 74px;
  bottom: 4px;
}
.t-sat-top {
  right: 4px;
  bottom: 78px;
}
.t-sat-door {
  right: 4px;
  bottom: 88px;
  width: 42px;
  height: 42px;
  background: linear-gradient(180deg, #dc5a46, var(--coral, #c8402e) 62%, #a93525);
  border-color: rgba(255, 253, 248, 0.6);
  box-shadow: 0 8px 18px rgba(140, 40, 26, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.t-sat-view {
  right: 58px;
  bottom: 92px;
  width: 36px;
  height: 36px;
}
.t-brake {
  background: linear-gradient(180deg, rgba(44, 48, 55, 0.82), rgba(22, 24, 28, 0.74));
}
.t-sat-light {
  right: 114px;
  bottom: 60px;
  width: 44px;
  height: 44px;
}
.t-sat-bell {
  right: 114px;
  bottom: 10px;
  width: 44px;
  height: 44px;
}

.touch-tour-exit {
  position: fixed;
  right: max(16px, env(safe-area-inset-right, 0px));
  bottom: calc(82px + env(safe-area-inset-bottom, 0px));
  min-height: 38px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid rgba(242, 193, 78, 0.42);
  background: linear-gradient(180deg, rgba(42, 46, 53, 0.92), rgba(22, 24, 28, 0.92));
  color: #f2c14e;
  font-size: 13px;
  font-weight: 800;
  pointer-events: auto;
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

@media (max-height: 500px) {
  .joy-anchor {
    left: max(18px, env(safe-area-inset-left, 0px));
    bottom: calc(66px + env(safe-area-inset-bottom, 0px));
    width: 92px;
    height: 92px;
  }
  .joy-anchor .touch-zone-move {
    inset: -24px;
  }
  .joy-arc {
    inset: -6px;
    width: 104px;
    height: 104px;
  }
  .touch-actions {
    bottom: calc(62px + env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 360px) {
  .t-sat-light,
  .t-sat-bell {
    right: 96px;
  }
}
</style>
