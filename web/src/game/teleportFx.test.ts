import { describe, expect, it } from 'vitest';
import { createTeleportFx, TELEPORT_BURST_S, TELEPORT_CHARGE_S } from './teleportFx';

describe('teleport fx', () => {
  it('charges, bursts and settles back to idle with an FOV kick', () => {
    const fx = createTeleportFx();
    expect(fx.group.visible).toBe(false);
    expect(fx.charging()).toBe(false);
    expect(fx.fovKick()).toBe(0);
    fx.charge(10, 20);
    expect(fx.group.visible).toBe(true);
    expect(fx.charging()).toBe(true);
    expect(fx.fovKick()).toBeLessThan(0);
    expect(fx.group.position.x).toBe(10);
    expect(fx.group.position.z).toBe(20);
    fx.update(TELEPORT_CHARGE_S * 0.5);
    expect(fx.charging()).toBe(true);
    fx.burst(30, 40);
    expect(fx.charging()).toBe(false);
    expect(fx.group.position.x).toBe(30);
    expect(fx.group.position.z).toBe(40);
    expect(fx.fovKick()).toBeGreaterThan(0);
    fx.update(0.05);
    expect(fx.group.visible).toBe(true);
    fx.update(TELEPORT_BURST_S);
    expect(fx.group.visible).toBe(false);
    expect(fx.fovKick()).toBe(0);
    fx.dispose();
  });

  it('cancel hides an in-flight charge', () => {
    const fx = createTeleportFx();
    fx.charge(1, 2);
    fx.update(0.1);
    fx.cancel();
    expect(fx.charging()).toBe(false);
    expect(fx.group.visible).toBe(false);
    fx.dispose();
  });
});
