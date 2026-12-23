/**
 * Pure mobile touch-control math, types, and state machine shared by
 * TouchControls.vue and Engine. Zero DOM dependencies for deterministic tests.
 */

export type PlayControlMode = 'on_foot' | 'in_vehicle' | 'passenger' | 'cinematic' | 'blocked';

export interface MoveInput {
  /** Screen-right component in [-1, 1]. */
  x: number;
  /** Screen-forward component in [-1, 1]. */
  y: number;
  /** Radial magnitude in [0, 1] after deadzone and curve shaping. */
  magnitude: number;
  /** True when full-tilt sprint threshold is crossed (or Shift on desktop). */
  sprint: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export const TOUCH_CONSTANTS = {
  JOY_RADIUS: 52,
  JOY_DEADZONE: 0.14,
  JOY_SPRINT_THRESHOLD: 0.85,
  JOY_FOLLOW_RATIO: 0.35,
  LOOK_SENSITIVITY: 0.0045,
  PINCH_ZOOM_SENSITIVITY: 0.032,
  CANCEL_RADIUS_MULT: 1.4,
  JUMP_BUFFER_MS: 120,
  RECENTER_DELAY_MS: 1200,
  IDLE_FADE_MS: 3000,
  DOUBLE_TAP_MS: 280,
  DOUBLE_TAP_DIST: 28,
} as const;

export const ZERO_MOVE: MoveInput = { x: 0, y: 0, magnitude: 0, sprint: false };

/** Compute a normalized, deadzone-filtered, gently curved joystick MoveInput. */
export function computeMoveInput(
  dx: number,
  dy: number,
  radius: number = TOUCH_CONSTANTS.JOY_RADIUS,
  deadzone: number = TOUCH_CONSTANTS.JOY_DEADZONE,
  sprintThreshold: number = TOUCH_CONSTANTS.JOY_SPRINT_THRESHOLD,
): MoveInput {
  const safeR = Math.max(1, radius);
  const rawDist = Math.hypot(dx, dy);
  const norm = Math.min(1, rawDist / safeR);
  if (norm <= deadzone) return { ...ZERO_MOVE };
  const ux = dx / rawDist;
  // Screen Y increases downward, forward movement is upward (-dy).
  const uy = -dy / rawDist;
  const linear = (norm - deadzone) / (1 - deadzone);
  // Subtle quadratic-ish ease so low tilt allows slow sightseeing strolls.
  const curved = Math.pow(linear, 1.35);
  return {
    x: ux * curved,
    y: uy * curved,
    magnitude: curved,
    sprint: norm + 1e-6 >= sprintThreshold,
  };
}

/**
 * Honor-of-Kings style joystick follow: once the thumb pushes outside the outer
 * ring, pull the base center toward the thumb so quick reversals stay effortless.
 */
export function updateJoystickFollow(
  origin: Point2D,
  px: number,
  py: number,
  radius: number = TOUCH_CONSTANTS.JOY_RADIUS,
  followRatio: number = TOUCH_CONSTANTS.JOY_FOLLOW_RATIO,
): Point2D {
  const dx = px - origin.x;
  const dy = py - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= radius) return origin;
  const excess = (dist - radius) * Math.max(0, Math.min(1, followRatio));
  const inv = 1 / dist;
  return {
    x: origin.x + dx * inv * excess,
    y: origin.y + dy * inv * excess,
  };
}

/** Single-source mode selector driving HUD visibility and button sets. */
export function resolveControlMode(flags: {
  panelOpen: boolean;
  touring: boolean;
  ferris: boolean;
  passenger: boolean;
  riding: boolean;
}): PlayControlMode {
  if (flags.panelOpen) return 'blocked';
  if (flags.touring || flags.ferris) return 'cinematic';
  if (flags.passenger) return 'passenger';
  if (flags.riding) return 'in_vehicle';
  return 'on_foot';
}

/** True when a finger pressed on a button drags outside the cancel ring. */
export function isPointerCancelledByDrag(
  origin: Point2D,
  px: number,
  py: number,
  buttonRadius: number,
  mult: number = TOUCH_CONSTANTS.CANCEL_RADIUS_MULT,
): boolean {
  return Math.hypot(px - origin.x, py - origin.y) > buttonRadius * mult;
}

/** Shortest signed angle delta from current to target in [-PI, PI]. */
export function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Clamp a floating joystick origin cleanly inside viewport safe bounds. */
export function clampJoystickOrigin(
  x: number,
  y: number,
  width: number,
  height: number,
  padX: number,
  padTop: number,
  padBottom: number,
): Point2D {
  return {
    x: Math.max(padX, Math.min(Math.max(padX, width - padX), x)),
    y: Math.max(padTop, Math.min(Math.max(padTop, height - padBottom), y)),
  };
}

/** Map a verbose interaction action into a crisp 2-char button verb for mobile circles. */
export function compactActionVerb(action: string | null | undefined): string {
  if (!action) return '交互';
  const a = action.trim();
  if (a.includes('跨上') || a.includes('上车')) return '跨上';
  if (a.includes('下车')) return '下车';
  if (a.includes('进站') || a.includes('地铁')) return '进站';
  if (a.includes('盖章') || a.includes('打卡')) return '盖章';
  if (a.includes('登船') || a.includes('游船')) return '登船';
  if (a.includes('钓')) return '垂钓';
  if (a.includes('谜')) return '猜谜';
  if (a.includes('开局') || a.includes('过早') || a.includes('摆摊')) return '开摊';
  if (a.includes('查看')) return '查看';
  return a.length > 2 ? a.slice(0, 2) : a;
}

/** Safe light haptic pulse; silently no-ops where unsupported (e.g., iOS Safari). */
export function haptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch { /* ignore unsupported haptic errors */ }
}
