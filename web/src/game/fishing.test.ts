import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentPack } from './contentTypes';
import {
  biteQuality, biteStartMs, FISHING_ALL_BONUS, FISHING_ATTEMPTS, FISHING_GOOD_MS, FISHING_PERFECT_MS,
  FISHING_POINTS, fishingQualityLabel, fishingScore, mulberry32, seededShuffle,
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
  it('ships three spots, five fish, hotspot and the first-catch quest', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    const cfg = content.minigames.mg_fishing;
    expect(cfg.duration_s).toBe(30);
    expect(cfg.attempts).toBe(5);
    expect(cfg.fish?.length).toBe(5);
    expect(cfg.hotspot).toEqual({ start: '19:00', end: '23:00', multiplier: 1.5 });
    expect(cfg.reward_bands[0]).toEqual([90, 20]);
    expect(content.fishing_spots?.length).toBe(3);
    expect(content.quests.some((q) => q.id === 'q_fishing' && q.reward === 10)).toBe(true);
    expect(content.economy.quest_rewards.q_fishing).toBe(10);
  });
});
