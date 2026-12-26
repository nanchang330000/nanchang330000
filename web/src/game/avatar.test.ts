import { describe, expect, it } from 'vitest';
import {
  CAR_SEAT_LATERAL, accessorySet, rideHeightForVehicle, seatOffsetForVehicle,
} from './avatar';
import {
  DEFAULT_APPEARANCE, GENDER_OPTIONS, HAIR_COLOR_OPTIONS, HAIR_STYLE_OPTIONS, HEAD_SHAPE_OPTIONS,
  HEIGHT_OPTIONS, PANTS_OPTIONS, SKIN_OPTIONS, decodeCustomHex, decodeLookCode, encodeCustomHex,
  encodeLookCode, genderBuild, headScale, heightScale, normalizeAppearance, sanitizeAccessories,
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
      ...DEFAULT_APPEARANCE,
      skin: 'wheat', hairStyle: 'bun', hairColor: 'wine', pants: 'khaki',
      headShape: 'oval', gender: 'girl', height: 'tall',
    });
    expect(normalizeAppearance({ skin: 'unknown', hairStyle: 'mohawk', hairColor: 'neon', pants: 'plaid', headShape: 'x', gender: 'y', height: 'z' })).toEqual(DEFAULT_APPEARANCE);
  });

  it('round-trips custom hex color ids and compact look codes safely', () => {
    expect(encodeCustomHex('#FF88AA')).toBe('cff88aa');
    expect(decodeCustomHex('cff88aa')).toBe('#ff88aa');
    expect(encodeCustomHex('bad')).toBe('');
    expect(decodeCustomHex('#ff88aa')).toBe('');

    const normalized = normalizeAppearance({
      hairColor: 'cff66aa',
      eyeColor: 'c33aaff',
      vestColor: 'c224466',
      expression: 'wink',
      idlePose: 'wave',
      gender: 'girl',
    });
    expect(normalized.hairColor).toBe('cff66aa');
    expect(normalized.eyeColor).toBe('c33aaff');
    expect(normalized.vestColor).toBe('c224466');

    const code = encodeLookCode(normalized, ['beret', 'roundGlasses', 'tote'], 'ncu');
    expect(code.startsWith('NC2-')).toBe(true);
    const decoded = decodeLookCode(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.version).toBe(2);
    expect(decoded?.uniformId).toBe('ncu');
    expect(decoded?.accessories).toEqual(['beret', 'roundGlasses', 'tote']);
    expect(decoded?.appearance.hairColor).toBe('cff66aa');
    expect(decoded?.appearance.eyeColor).toBe('c33aaff');
    expect(decoded?.appearance.expression).toBe('wink');
    expect(decoded?.warnings).toEqual([]);

    // Backward-compatible NC1- import + conflict & unknown-key warnings
    const nc1Payload = btoa(JSON.stringify({ v: 1, u: 'ncu', a: ['hat', 'beret', 'glasses', 'roundGlasses', 'pack', 'tote'], p: { expression: 'surprised', unknownField: 'x', hatColor: 'c112233' } })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const dec1 = decodeLookCode('NC1-' + nc1Payload);
    expect(dec1?.version).toBe(1);
    expect(dec1?.accessories).toEqual(['hat', 'glasses', 'pack']);
    expect(dec1?.appearance.expression).toBe('surprised');
    expect(dec1?.appearance.hatColor).toBe('c112233');
    expect(dec1?.warnings.length).toBe(2);

    // Shared mutex group helper
    const sanitized = sanitizeAccessories(['hat', 'headphones', 'mask', 'scarf', 'pack', 'tote', 'hairclip']);
    expect(sanitized.list).toEqual(['hat', 'mask', 'pack', 'hairclip']);
    expect(sanitized.dropped).toEqual(['headphones', 'scarf', 'tote']);

    expect(decodeLookCode('garbage')).toBeNull();
    expect(decodeLookCode('NC1-!!!invalid!!!')).toBeNull();
    expect(decodeLookCode('NC2-!!!invalid!!!')).toBeNull();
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
