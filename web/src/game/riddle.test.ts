import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { RIDDLE_POINTS, riddleCorrectCount, riddleOptionKey, riddleScore } from './riddle';
import type { ContentPack } from './contentTypes';

describe('riddle scoring', () => {
  it('awards 20 points per correct answer and caps at 100', () => {
    expect(RIDDLE_POINTS).toBe(20);
    expect(riddleScore([true, true, true, true, true])).toBe(100);
    expect(riddleScore([true, false, true, null, false])).toBe(40);
    expect(riddleScore([false, false, false, false, false])).toBe(0);
    expect(riddleScore(Array(7).fill(true))).toBe(100);
    expect(riddleCorrectCount([true, null, true, false])).toBe(2);
    expect(riddleOptionKey(0)).toBe('1');
    expect(riddleOptionKey(3)).toBe('4');
  });

  it('ships a rich pool of valid Nanchang lantern riddles and reward bands', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    const cfg = content.minigames.mg_riddle;
    expect(cfg.duration_s).toBe(45);
    expect(cfg.daily_rewarded_rounds).toBe(5);
    expect((cfg.riddles ?? []).length).toBeGreaterThanOrEqual(20);
    expect(cfg.riddle_count).toBe(5);
    expect(new Set((cfg.riddles ?? []).map((r) => r.id)).size).toBe(cfg.riddles?.length);
    for (const r of cfg.riddles ?? []) {
      expect(r.prompt.length).toBeGreaterThan(6);
      expect(r.options.length).toBe(4);
      expect(r.answer_index).toBeGreaterThanOrEqual(0);
      expect(r.answer_index).toBeLessThan(r.options.length);
    }
    expect(cfg.reward_bands[0]).toEqual([90, 18]);
    expect(content.riddle_spots?.length).toBe(1);
    expect(content.riddle_spots?.[0].name).toBe('绳金塔灯谜会');
  });
});
