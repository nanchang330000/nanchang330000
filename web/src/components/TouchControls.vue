<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { Engine, PromptInfo } from '../game/engine';
import {
  clampJoystickOrigin,
  compactActionVerb,
  computeMoveInput,
  haptic,
  isPointerCancelledByDrag,
  TOUCH_CONSTANTS,
  updateJoystickFollow,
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
}>();

const emit = defineEmits<{
  (e: 'toggle-view'): void;
  (e: 'stop-tour'): void;
}>();

type ActionId = 'main' | 'jump' | 'top' | 'boost' | 'brake' | 'exit' | 'view';

const joyZoneEl = ref<HTMLElement | null>(null);
const lookZoneEl = ref<HTMLElement | null>(null);

const joyState = reactive({
  active: false,
  pointerId: -1,
  originX: 0,
  originY: 0,
  knobX: 0,
  knobY: 0,
  angleDeg: 0,
  magnitude: 0,
  sprint: false,
});

const btnState = reactive<Record<ActionId, { active: boolean; cancelled: boolean; pointerId: number; ox: number; oy: number; radius: number }>>({
  main: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 29 },
  jump: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  top: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  boost: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 29 },
  brake: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 22 },
  exit: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 21 },
  view: { active: false, cancelled: false, pointerId: -1, ox: 0, oy: 0, radius: 18 },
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

// ---------- left-half floating follow joystick ----------

function onJoyDown(e: PointerEvent): void {
  if (!showPlayLayer.value || joyState.active) return;
  unlockAudio();
  wakeControls();
  e.preventDefault();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isLand = h <= 500;
  const origin = clampJoystickOrigin(
    e.clientX,
    e.clientY,
    w,
    h,
    TOUCH_CONSTANTS.JOY_RADIUS + 14,
    isLand ? 96 : 150,
    isLand ? 82 : 128,
  );
  joyState.active = true;
  joyState.pointerId = e.pointerId;
  joyState.originX = origin.x;
  joyState.originY = origin.y;
  joyZoneEl.value?.setPointerCapture?.(e.pointerId);
  applyJoyPoint(e.clientX, e.clientY);
}

function applyJoyPoint(px: number, py: number): void {
  const nextOrigin = updateJoystickFollow(
    { x: joyState.originX, y: joyState.originY },
    px,
    py,
    TOUCH_CONSTANTS.JOY_RADIUS,
    TOUCH_CONSTANTS.JOY_FOLLOW_RATIO,
  );
  joyState.originX = nextOrigin.x;
  joyState.originY = nextOrigin.y;
  const dx = px - joyState.originX;
  const dy = py - joyState.originY;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, TOUCH_CONSTANTS.JOY_RADIUS);
  const inv = dist > 0 ? clamped / dist : 0;
  joyState.knobX = dx * inv;
  joyState.knobY = dy * inv;
  if (dist > 4) joyState.angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  const move = computeMoveInput(dx, dy, TOUCH_CONSTANTS.JOY_RADIUS);
  joyState.magnitude = move.magnitude;
  joyState.sprint = move.sprint;
  props.engine?.setTouchMove(move);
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
        ref="joyZoneEl"
        class="touch-zone touch-zone-move"
        data-testid="touch-move-zone"
        @pointerdown="onJoyDown"
        @pointermove="onJoyMove"
        @pointerup="onJoyUp"
        @pointercancel="onJoyUp"
        @lostpointercapture="onJoyUp"
      />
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

      <!-- resting joystick hint ring -->
      <div v-if="!joyState.active" class="joy-rest" aria-hidden="true">
        <span class="joy-rest-knob">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
            <path d="M12 5v14M5 12h14" opacity="0.45" />
          </svg>
        </span>
      </div>

      <!-- floating Honor-of-Kings follow joystick -->
      <div
        v-else
        class="joy-float"
        :class="{ 'is-sprint': joyState.sprint }"
        :style="{ left: joyState.originX + 'px', top: joyState.originY + 'px' }"
        aria-hidden="true"
      >
        <svg v-if="joyState.magnitude > 0.05" class="joy-arc" viewBox="0 0 120 120" :style="{ transform: arcTransform }">
          <path d="M 32 22 A 48 48 0 0 1 88 22" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" />
        </svg>
        <span class="joy-knob" :style="{ transform: `translate(${joyState.knobX}px, ${joyState.knobY}px)` }" />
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
.touch-zone-move {
  left: 0;
  right: 52%;
  top: 150px;
  bottom: calc(64px + env(safe-area-inset-bottom, 0px));
}
.touch-zone-look {
  left: 48%;
  right: 0;
  top: 136px;
  bottom: calc(64px + env(safe-area-inset-bottom, 0px));
}

.joy-rest,
.touch-actions {
  transition: opacity 260ms ease;
}
.touch-root.is-idle .joy-rest,
.touch-root.is-idle .touch-actions {
  opacity: 0.34;
}

.joy-rest {
  position: fixed;
  left: max(22px, env(safe-area-inset-left, 0px));
  bottom: calc(78px + env(safe-area-inset-bottom, 0px));
  width: 100px;
  height: 100px;
  border-radius: 50%;
  border: 1.5px dashed rgba(255, 253, 248, 0.45);
  background: rgba(22, 24, 28, 0.16);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.touch-root.is-dignity .joy-rest {
  border-color: rgba(111, 211, 184, 0.65);
}
.joy-rest-knob {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: rgba(255, 253, 248, 0.24);
  border: 1px solid rgba(255, 253, 248, 0.42);
  display: grid;
  place-items: center;
  color: #fffdf8;
}
.joy-rest-knob svg {
  width: 20px;
  height: 20px;
}

.joy-float {
  position: fixed;
  width: 104px;
  height: 104px;
  margin-left: -52px;
  margin-top: -52px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 253, 248, 0.55);
  background: radial-gradient(circle, rgba(22, 24, 28, 0.08), rgba(22, 24, 28, 0.3));
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.joy-float.is-sprint {
  border-color: rgba(242, 193, 78, 0.92);
  box-shadow: 0 0 18px rgba(242, 193, 78, 0.28);
}
.touch-root.is-dignity .joy-float {
  border-color: rgba(111, 211, 184, 0.85);
}
.joy-arc {
  position: absolute;
  inset: -8px;
  width: 120px;
  height: 120px;
  color: var(--lime, #f2c14e);
  pointer-events: none;
}
.touch-root.is-dignity .joy-arc {
  color: #6fd3b8;
}
.joy-knob {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, rgba(255, 253, 248, 0.92), rgba(235, 228, 214, 0.68));
  border: 1.5px solid rgba(22, 24, 28, 0.22);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}

.touch-actions {
  position: fixed;
  right: max(18px, env(safe-area-inset-right, 0px));
  bottom: calc(74px + env(safe-area-inset-bottom, 0px));
  width: 132px;
  height: 140px;
  pointer-events: none;
}

.t-btn {
  position: absolute;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 253, 248, 0.42);
  background: rgba(22, 24, 28, 0.46);
  color: #fffdf8;
  backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0;
  pointer-events: auto;
  touch-action: none;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.24);
  transition: transform 90ms ease, background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
}
.t-btn svg {
  width: 20px;
  height: 20px;
}
.t-btn small {
  font-size: 9.5px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.02em;
}
.t-mini-mono {
  font: 800 12px/1 var(--mono, monospace);
  letter-spacing: -0.02em;
}
.t-btn.active {
  transform: scale(0.92);
}
.t-btn.cancelled {
  opacity: 0.45;
  background: rgba(200, 64, 46, 0.55);
  border-color: rgba(255, 190, 180, 0.7);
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
.t-main.kind-mount,
.t-main.kind-boost {
  background: rgba(242, 193, 78, 0.9);
  border-color: rgba(22, 24, 28, 0.72);
  color: #16181c;
}
.t-main.kind-interact {
  background: rgba(15, 122, 106, 0.92);
  border-color: rgba(255, 253, 248, 0.65);
  color: #fffdf8;
}
.t-main.kind-vehicle {
  background: rgba(255, 253, 248, 0.28);
  border-color: rgba(255, 253, 248, 0.56);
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
  background: rgba(200, 64, 46, 0.8);
  border-color: rgba(255, 253, 248, 0.55);
}
.t-sat-view {
  right: 58px;
  bottom: 92px;
  width: 36px;
  height: 36px;
}
.t-brake {
  background: rgba(22, 24, 28, 0.62);
}

.touch-tour-exit {
  position: fixed;
  right: max(16px, env(safe-area-inset-right, 0px));
  bottom: calc(82px + env(safe-area-inset-bottom, 0px));
  min-height: 38px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 253, 248, 0.45);
  background: rgba(22, 24, 28, 0.82);
  color: #f2c14e;
  font-size: 13px;
  font-weight: 800;
  pointer-events: auto;
  backdrop-filter: blur(8px);
}

@media (max-height: 500px) {
  .touch-zone-move {
    top: 90px;
    bottom: calc(56px + env(safe-area-inset-bottom, 0px));
  }
  .touch-zone-look {
    top: 84px;
    bottom: calc(56px + env(safe-area-inset-bottom, 0px));
  }
  .joy-rest {
    left: max(18px, env(safe-area-inset-left, 0px));
    bottom: calc(66px + env(safe-area-inset-bottom, 0px));
    width: 88px;
    height: 88px;
  }
  .touch-actions {
    bottom: calc(62px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
