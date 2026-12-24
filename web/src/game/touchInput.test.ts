import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  compactActionVerb,
  computeMoveInput,
  isPointerCancelledByDrag,
  resolveControlMode,
  sampleJoystick,
  TOUCH_CONSTANTS,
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

describe('sampleJoystick', () => {
  it('tracks the finger 1:1 for knob offset inside the travel radius', () => {
    const sample = sampleJoystick(20, -15, 52);
    expect(sample.knobX).toBeCloseTo(20, 5);
    expect(sample.knobY).toBeCloseTo(-15, 5);
    expect(sample.angleDeg).toBeCloseTo((Math.atan2(-15, 20) * 180) / Math.PI + 90, 5);
    expect(sample.move.magnitude).toBeGreaterThan(0);
    expect(sample.move.magnitude).toBeLessThan(1);
  });

  it('clamps the knob on the rim when the finger pushes past it', () => {
    const sample = sampleJoystick(100, -100, 52);
    expect(Math.hypot(sample.knobX, sample.knobY)).toBeCloseTo(52, 5);
    expect(sample.knobX).toBeCloseTo((100 / Math.hypot(100, 100)) * 52, 5);
    expect(sample.knobY).toBeCloseTo((-100 / Math.hypot(100, 100)) * 52, 5);
    expect(sample.move.magnitude).toBeCloseTo(1, 5);
    expect(sample.move.sprint).toBe(true);
  });

  it('drives forward y and sprint on an upward drag to the rim', () => {
    const sample = sampleJoystick(0, -52, 52);
    expect(sample.knobX).toBeCloseTo(0, 5);
    expect(sample.knobY).toBeCloseTo(-52, 5);
    expect(sample.angleDeg).toBeCloseTo(0, 5);
    expect(sample.move.y).toBeCloseTo(1, 5);
    expect(sample.move.x).toBeCloseTo(0, 5);
    expect(sample.move.sprint).toBe(true);
  });

  it('returns a centered knob, zero angle and ZERO_MOVE for zero drag', () => {
    const sample = sampleJoystick(0, 0, 52);
    expect(sample.knobX).toBe(0);
    expect(sample.knobY).toBe(0);
    expect(sample.angleDeg).toBe(0);
    expect(sample.move).toEqual({ x: 0, y: 0, magnitude: 0, sprint: false });
  });

  it('keeps the arc angle at zero inside the small-angle dead zone', () => {
    expect(sampleJoystick(3, 0, 52).angleDeg).toBe(0);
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
