import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  clampJoystickOrigin,
  compactActionVerb,
  computeMoveInput,
  isPointerCancelledByDrag,
  resolveControlMode,
  TOUCH_CONSTANTS,
  updateJoystickFollow,
} from './touchInput';

describe('computeMoveInput', () => {
  it('filters input inside the deadzone', () => {
    const inside = computeMoveInput(4, -4, 52, 0.14);
    expect(inside).toEqual({ x: 0, y: 0, magnitude: 0, sprint: false });
  });

  it('maps screen-up drag to positive forward y and right drag to positive x', () => {
    const up = computeMoveInput(0, -52);
    expect(up.x).toBeCloseTo(0, 5);
    expect(up.y).toBeCloseTo(1, 5);
    expect(up.magnitude).toBeCloseTo(1, 5);
    expect(up.sprint).toBe(true);

    const right = computeMoveInput(30, 0);
    expect(right.x).toBeGreaterThan(0);
    expect(right.y).toBeCloseTo(0, 5);
    expect(right.sprint).toBe(false);
  });

  it('shapes gentle tilts below linear for smooth strolling', () => {
    const mid = computeMoveInput(0, -30, 52, 0.14, 0.85);
    const linear = (30 / 52 - 0.14) / (1 - 0.14);
    expect(mid.magnitude).toBeGreaterThan(0);
    expect(mid.magnitude).toBeLessThan(linear);
    expect(mid.sprint).toBe(false);
  });

  it('clamps magnitude at 1 and flags sprint at threshold', () => {
    const far = computeMoveInput(120, -120);
    expect(far.magnitude).toBeCloseTo(1, 5);
    expect(far.sprint).toBe(true);

    const justSprint = computeMoveInput(0, -TOUCH_CONSTANTS.JOY_RADIUS * TOUCH_CONSTANTS.JOY_SPRINT_THRESHOLD);
    expect(justSprint.sprint).toBe(true);
  });
});

describe('updateJoystickFollow', () => {
  it('keeps origin fixed when thumb stays within radius', () => {
    const origin = { x: 100, y: 600 };
    expect(updateJoystickFollow(origin, 130, 590, 52, 0.35)).toEqual(origin);
  });

  it('pulls origin toward the thumb once outside the outer ring', () => {
    const origin = { x: 100, y: 600 };
    const next = updateJoystickFollow(origin, 200, 600, 52, 0.35);
    // excess = (100 - 52) * 0.35 = 16.8
    expect(next.x).toBeCloseTo(116.8, 3);
    expect(next.y).toBeCloseTo(600, 3);
  });
});

describe('resolveControlMode', () => {
  const base = { panelOpen: false, touring: false, ferris: false, passenger: false, riding: false };

  it('prioritizes blocked > cinematic > passenger > in_vehicle > on_foot', () => {
    expect(resolveControlMode({ ...base, panelOpen: true, touring: true, riding: true })).toBe('blocked');
    expect(resolveControlMode({ ...base, touring: true, passenger: true, riding: true })).toBe('cinematic');
    expect(resolveControlMode({ ...base, ferris: true, riding: true })).toBe('cinematic');
    expect(resolveControlMode({ ...base, passenger: true, riding: true })).toBe('passenger');
    expect(resolveControlMode({ ...base, riding: true })).toBe('in_vehicle');
    expect(resolveControlMode(base)).toBe('on_foot');
  });
});

describe('geometry & labels', () => {
  it('detects slide-out cancel beyond 1.4x button radius', () => {
    expect(isPointerCancelledByDrag({ x: 0, y: 0 }, 40, 0, 29, 1.4)).toBe(false);
    expect(isPointerCancelledByDrag({ x: 0, y: 0 }, 42, 0, 29, 1.4)).toBe(true);
  });

  it('returns shortest signed angle delta across +-PI seam', () => {
    expect(angleDiff(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(0.2, 5);
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(-0.2, 5);
  });

  it('clamps floating joystick origin into safe viewport bounds', () => {
    expect(clampJoystickOrigin(10, 900, 390, 844, 64, 160, 130)).toEqual({ x: 64, y: 714 });
    expect(clampJoystickOrigin(380, 100, 390, 844, 64, 160, 130)).toEqual({ x: 326, y: 160 });
  });

  it('maps verbose action phrases to crisp 2-char verbs', () => {
    expect(compactActionVerb('跨上')).toBe('跨上');
    expect(compactActionVerb('进站搭乘地铁')).toBe('进站');
    expect(compactActionVerb('打卡盖章')).toBe('盖章');
    expect(compactActionVerb('登上赣江游船')).toBe('登船');
    expect(compactActionVerb('开始垂钓')).toBe('垂钓');
    expect(compactActionVerb('查看灯谜')).toBe('猜谜');
    expect(compactActionVerb('过早开摊')).toBe('开摊');
    expect(compactActionVerb('')).toBe('交互');
  });
});
