import { describe, expect, it } from 'vitest';
import {
  CAR_SEAT_LATERAL, accessorySet, rideHeightForVehicle, seatOffsetForVehicle,
} from './avatar';
import {
  DEFAULT_APPEARANCE, GENDER_OPTIONS, HAIR_COLOR_OPTIONS, HAIR_STYLE_OPTIONS, HEAD_SHAPE_OPTIONS,
  HEIGHT_OPTIONS, PANTS_OPTIONS, SKIN_OPTIONS, genderBuild, headScale, heightScale, normalizeAppearance,
} from './appearance';

describe('avatar accessories', () => {
  it('defaults to the backpack for old saves and filters unknown ids', () => {
    expect([...accessorySet(undefined)]).toEqual(['pack']);
    expect([...accessorySet(['hat', 'glasses', 'mask', 'headphones', 'scarf', 'unknown'])]).toEqual(['hat', 'glasses', 'mask', 'headphones', 'scarf']);
    expect([...accessorySet([])]).toEqual([]);
    expect([...accessorySet(['pack', 'hat', 'hat'])].sort()).toEqual(['hat', 'pack']);
  });
});

describe('avatar appearance', () => {
  it('offers multiple choices for every slot', () => {
    expect(SKIN_OPTIONS.length).toBeGreaterThanOrEqual(4);
    expect(HAIR_STYLE_OPTIONS.length).toBeGreaterThanOrEqual(4);
    expect(HAIR_COLOR_OPTIONS.length).toBeGreaterThanOrEqual(5);
    expect(PANTS_OPTIONS.length).toBeGreaterThanOrEqual(4);
    expect(HEAD_SHAPE_OPTIONS.length).toBeGreaterThanOrEqual(4);
    expect(GENDER_OPTIONS.length).toBeGreaterThanOrEqual(3);
    expect(HEIGHT_OPTIONS.length).toBeGreaterThanOrEqual(3);
    for (const list of [SKIN_OPTIONS, HAIR_STYLE_OPTIONS, HAIR_COLOR_OPTIONS, PANTS_OPTIONS, HEAD_SHAPE_OPTIONS, GENDER_OPTIONS, HEIGHT_OPTIONS]) {
      expect(new Set(list.map((o) => o.id)).size).toBe(list.length);
    }
    for (const o of SKIN_OPTIONS) expect(o.color).toMatch(/^#[0-9a-f]{6}$/);
    for (const o of HAIR_COLOR_OPTIONS) expect(o.color).toMatch(/^#[0-9a-f]{6}$/);
    for (const o of PANTS_OPTIONS) expect(o.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('maps head shape, gender and height ids to distinct build parameters', () => {
    const scales = HEAD_SHAPE_OPTIONS.map((o) => headScale(o.id).join(','));
    expect(new Set(scales).size).toBe(HEAD_SHAPE_OPTIONS.length);
    const heights = HEIGHT_OPTIONS.map((o) => heightScale(o.id));
    expect(Math.min(...heights)).toBeLessThan(1);
    expect(Math.max(...heights)).toBeGreaterThan(1);
    expect(genderBuild('boy').shoulderX).toBeGreaterThan(genderBuild('neutral').shoulderX);
    expect(genderBuild('girl').shoulderX).toBeLessThan(genderBuild('neutral').shoulderX);
    expect(genderBuild('boy').torsoScaleX).toBeGreaterThan(genderBuild('girl').torsoScaleX);
    expect(genderBuild('unknown')).toEqual(genderBuild('neutral'));
  });

  it('fills missing or invalid appearance fields with defaults', () => {
    expect(normalizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance({
      skin: 'wheat', hairStyle: 'bun', hairColor: 'wine', pants: 'khaki',
      headShape: 'oval', gender: 'girl', height: 'tall',
    })).toEqual({
      skin: 'wheat', hairStyle: 'bun', hairColor: 'wine', pants: 'khaki',
      headShape: 'oval', gender: 'girl', height: 'tall',
    });
    expect(normalizeAppearance({ skin: 'unknown', hairStyle: 'mohawk', hairColor: 'neon', pants: 'plaid', headShape: 'x', gender: 'y', height: 'z' })).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('avatar vehicle mount math', () => {
  it('computes positive seat offsets and ride heights for every vehicle kind', () => {
    expect(CAR_SEAT_LATERAL).toBeGreaterThan(0.2);
    expect(CAR_SEAT_LATERAL).toBeLessThan(0.45);
    expect(seatOffsetForVehicle('car')).toBeCloseTo(0.22, 3);
    expect(seatOffsetForVehicle('ebike')).toBeCloseTo(0.24, 3);
    expect(seatOffsetForVehicle('bike')).toBeCloseTo(0.24, 3);
    for (const kind of ['ebike', 'bike', 'car', 'passenger_two', 'passenger_car']) {
      const petite = rideHeightForVehicle(kind, 0.93);
      const std = rideHeightForVehicle(kind, 1.0);
      const tall = rideHeightForVehicle(kind, 1.07);
      expect(petite).toBeGreaterThanOrEqual(std);
      expect(std).toBeGreaterThanOrEqual(tall);
      expect(tall).toBeGreaterThanOrEqual(0.2);
    }
  });
});
