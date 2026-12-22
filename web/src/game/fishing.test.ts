import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentPack } from './contentTypes';
import {
  biteQuality, biteStartMs, cstDayString, dailyFishingPool, FISHING_ALL_BONUS, FISHING_ATTEMPTS, FISHING_DAILY_COUNT,
  FISHING_GOOD_MS, FISHING_PERFECT_MS, FISHING_POINTS, fishingQualityLabel, fishingScore, fnv1a32, mulberry32, seededShuffle,
} from './fishing';

describe('fishing scoring', () => {
  it('classifies strike timing inside the bite window', () => {
    expect(biteQuality(-1, 1600)).toBeNull();
    expect(biteQuality(0, 1600)).toBe('perfect');
    expect(biteQuality(FISHING_PERFECT_MS, 1600)).toBe('perfect');
    expect(biteQuality(FISHING_PERFECT_MS + 1, 1600)).toBe('good');
    expect(biteQuality(FISHING_GOOD_MS, 1600)).toBe('good');
    expect(biteQuality(FISHING_GOOD_MS + 1, 1600)).toBe('ok');
    expect(biteQuality(1600, 1600)).toBe('ok');
    expect(biteQuality(1601, 1600)).toBeNull();
  });

  it('awards points, full-catch bonus and caps at 100', () => {
    expect(fishingScore(['miss', 'miss', 'miss', 'miss', 'miss'])).toBe(0);
    expect(fishingScore(['ok', 'ok', 'ok', 'ok', 'ok'])).toBe(FISHING_POINTS.ok * FISHING_ATTEMPTS + FISHING_ALL_BONUS);
    expect(fishingScore(['good', 'good', 'good', 'good', 'good'])).toBe(80);
    expect(fishingScore(['perfect', 'perfect', 'perfect', 'perfect', 'perfect'])).toBe(100);
    expect(fishingScore(['perfect', 'perfect', 'perfect', 'perfect', 'miss'])).toBe(64);
    expect(fishingScore(['perfect', 'perfect', 'perfect', 'good', 'ok'])).toBe(16 * 3 + 12 + 8 + FISHING_ALL_BONUS);
  });

  it('keeps bite timing deterministic per slot seed and labels outcomes', () => {
    const a = biteStartMs(500, 0.25);
    const b = biteStartMs(500, 0.25);
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(1000);
    expect(biteStartMs(5700, 1)).toBe(5700 + 1000 + 900);
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
    const fish = [1, 2, 3, 4, 5];
    expect(seededShuffle(fish, 7)).toEqual(seededShuffle(fish, 7));
    expect(seededShuffle(fish, 7).sort()).toEqual(fish);
    expect(fishingQualityLabel('perfect')).toBe('完美提竿');
    expect(fishingQualityLabel('miss')).toBe('鱼被惊走');
  });
});

describe('night fishing content contract', () => {
  it('ships three spots with three slots each, twelve fish, hotspot and the first-catch quest', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    const cfg = content.minigames.mg_fishing;
    expect(cfg.duration_s).toBe(30);
    expect(cfg.attempts).toBe(5);
    expect(cfg.fish?.length).toBe(12);
    expect(new Set(cfg.fish!.map((f) => f.id)).size).toBe(12);
    for (const f of cfg.fish!) {
      expect(f.name.length).toBeGreaterThan(0);
      expect(f.rarity.length).toBeGreaterThan(0);
      expect(f.hint && f.hint.length).toBeGreaterThan(0);
    }
    expect(cfg.hotspot).toEqual({ start: '19:00', end: '23:00', multiplier: 1.5 });
    expect(cfg.reward_bands[0]).toEqual([90, 20]);
    expect(content.fishing_spots?.length).toBe(3);
    expect(content.quests.some((q) => q.id === 'q_fishing' && q.reward === 10)).toBe(true);
    expect(content.economy.quest_rewards.q_fishing).toBe(10);

    const fishIds = new Set(cfg.fish!.map((f) => f.id));
    const rarityById = new Map(cfg.fish!.map((f) => [f.id, f.rarity]));
    const allSlotIds = new Set<string>();
    const appearances = new Map<string, number>();
    for (const spot of content.fishing_spots!) {
      expect(spot.slots?.length, spot.id).toBe(3);
      const spotRarities = new Set<string>();
      for (const slot of spot.slots!) {
        expect(slot.id.startsWith(spot.id + '_'), slot.id).toBe(true);
        expect(allSlotIds.has(slot.id), slot.id).toBe(false);
        allSlotIds.add(slot.id);
        expect(slot.name.length).toBeGreaterThan(0);
        expect(slot.intro.length).toBeGreaterThan(0);
        expect(slot.fish.length, slot.id).toBeGreaterThanOrEqual(7);
        expect(slot.fish.length, slot.id).toBeLessThanOrEqual(9);
        expect(new Set(slot.fish).size, slot.id).toBe(slot.fish.length);
        for (const fid of slot.fish) {
          expect(fishIds.has(fid), slot.id + ' -> ' + fid).toBe(true);
          appearances.set(fid, (appearances.get(fid) ?? 0) + 1);
          spotRarities.add(rarityById.get(fid)!);
        }
      }
      expect(spotRarities.has('普通'), spot.id).toBe(true);
      expect(spotRarities.has('少见') || spotRarities.has('珍稀'), spot.id).toBe(true);
    }
    expect(allSlotIds.size).toBe(9);
    for (const fid of fishIds) expect(appearances.get(fid) ?? 0, fid).toBeGreaterThan(0);
    expect(appearances.get('fish_golden')).toBe(1);
  });
});

describe('night fishing daily pool', () => {
  const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
  const spot = content.fishing_spots!.find((s) => s.id === 'fish_tengwangge')!;
  const slot = spot.slots!.find((s) => s.id === 'fish_tengwangge_west')!;

  it('computes 32-bit FNV-1a hashes', () => {
    expect(fnv1a32('')).toBe(2166136261);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });

  it('matches the Go content.DailyFishingFish parity fixture', () => {
    // Same fixture as TestDailyFishingFishParityAndDeterminism in fishing_unit_test.go.
    const pick = dailyFishingPool(slot.fish, '2026-12-22', 'fish_tengwangge', 'fish_tengwangge_west');
    expect(pick).toEqual(['fish_bream', 'fish_mandarin', 'fish_golden', 'fish_crucian', 'fish_catfish']);
    expect(dailyFishingPool(slot.fish, '2026-12-22', 'fish_tengwangge', 'fish_tengwangge_west')).toEqual(pick);
    expect(FISHING_DAILY_COUNT).toBe(5);
    expect(slot.fish).toHaveLength(7);
    const otherDay = dailyFishingPool(slot.fish, '2026-01-01', 'fish_tengwangge', 'fish_tengwangge_west');
    expect(otherDay).toHaveLength(5);
    expect(otherDay).not.toEqual(pick);
  });

  it('returns every fish for short pools and handles empty pools', () => {
    const pool = ['fish_c', 'fish_a', 'fish_b'];
    const picked = dailyFishingPool(pool, '2026-12-22', 'fish_qiushui', 'fish_qiushui_bank');
    expect(picked).toHaveLength(3);
    expect([...picked].sort()).toEqual([...pool].sort());
    expect(dailyFishingPool([], '2026-12-22', 'a', 'b')).toEqual([]);
    expect(pool).toEqual(['fish_c', 'fish_a', 'fish_b']);
  });

  it('formats CST day strings at the UTC+8 boundary', () => {
    expect(cstDayString(new Date('2026-12-22T15:59:59Z'))).toBe('2026-12-22');
    expect(cstDayString(new Date('2026-12-22T16:00:00Z'))).toBe('2026-12-23');
  });
});
