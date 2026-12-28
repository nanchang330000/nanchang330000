import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FORTUNE_SLIPS,
  loadTwgProgress,
  POETRY_PUZZLES,
  RUBBING_ITEMS,
  TIME_PRESETS,
  VIEW_PRESETS,
  checkVerseAnswer,
  defaultProgress,
  drawFortuneSlip,
  getShuffledTokens,
  isAllRubbingsCollected,
  mapAnswersToOriginal,
  markRubbingCollected,
  shuffleQuestionOptions,
} from './tengwanggeActivities';

afterEach(() => { vi.unstubAllGlobals(); });

describe('tengwangge quiz option shuffling', () => {
  it('preserves all options and maps picked display indices back to original indices', () => {
    const q1 = shuffleQuestionOptions('落霞与孤鹜齐飞下一句？', ['秋水共长天一色', '春江花月夜', '黄河之水天上来', '大江东去'], 42);
    const q2 = shuffleQuestionOptions('《滕王阁序》作者是谁？', ['王勃', '韩愈', '李白', '白居易'], 99);

    expect(q1.options.map((o) => o.label).sort()).toEqual(['秋水共长天一色', '春江花月夜', '黄河之水天上来', '大江东去'].sort());
    expect(q1.options.map((o) => o.originalIndex).sort()).toEqual([0, 1, 2, 3]);

    const picked1 = q1.options.findIndex((o) => o.originalIndex === 0);
    const picked2 = q2.options.findIndex((o) => o.originalIndex === 0);
    expect(mapAnswersToOriginal([q1, q2], [picked1, picked2])).toEqual([0, 0]);
  });

  it('produces different orders across seeds so answers are not fixed at A', () => {
    const opts = ['A_correct', 'B', 'C', 'D'];
    const firstPositions = new Set<number>();
    for (let s = 1; s <= 12; s += 1) {
      const q = shuffleQuestionOptions('题干', opts, s * 17);
      firstPositions.add(q.options.findIndex((o) => o.originalIndex === 0));
    }
    expect(firstPositions.size).toBeGreaterThan(1);
  });

  it('returns -1 for out-of-range display index', () => {
    const q = shuffleQuestionOptions('题干', ['一', '二'], 7);
    expect(mapAnswersToOriginal([q], [99])).toEqual([-1]);
  });
});

describe('tengwangge flying-flower verse puzzles', () => {
  it('includes at least 6 classic verses with required lines', () => {
    expect(POETRY_PUZZLES.length).toBeGreaterThanOrEqual(6);
    const joined = POETRY_PUZZLES.map((p) => p.tokens.join('')).join('|');
    expect(joined).toContain('落霞与孤鹜齐飞');
    expect(joined).toContain('秋水共长天一色');
    expect(joined).toContain('渔舟唱晚');
    expect(joined).toContain('雁阵惊寒');
    expect(joined).toContain('闲云潭影日悠悠');
    expect(joined).toContain('阁中帝子今何在');
    expect(joined).toContain('滕王高阁临江渚');
  });

  it('shuffles tokens with distractors and validates completion & correctness', () => {
    const puzzle = POETRY_PUZZLES[0];
    const pool = getShuffledTokens(puzzle, 123);
    expect(pool.length).toBe(puzzle.tokens.length + puzzle.distractors.length);
    for (const tok of puzzle.tokens) {
      expect(pool).toContain(tok);
    }

    expect(checkVerseAnswer(puzzle, puzzle.tokens.slice(0, 2))).toEqual({ complete: false, correct: false });
    expect(checkVerseAnswer(puzzle, puzzle.tokens)).toEqual({ complete: true, correct: true });
    const wrong = [...puzzle.tokens];
    [wrong[0], wrong[1]] = [wrong[1], wrong[0]];
    expect(checkVerseAnswer(puzzle, wrong)).toEqual({ complete: true, correct: false });
  });
});

describe('tengwangge plaque & stele rubbings', () => {
  it('contains all 5 required inscriptions and tracks deduplicated completion', () => {
    expect(RUBBING_ITEMS.length).toBeGreaterThanOrEqual(5);
    const titles = RUBBING_ITEMS.map((r) => r.title);
    for (const name of ['滕王阁', '西江第一楼', '瑰伟绝特', '栋宇凌空', '新修滕王阁记']) {
      expect(titles).toContain(name);
    }

    let collected: string[] = [];
    expect(isAllRubbingsCollected(collected)).toBe(false);
    collected = markRubbingCollected(collected, RUBBING_ITEMS[0].id);
    collected = markRubbingCollected(collected, RUBBING_ITEMS[0].id);
    expect(collected.length).toBe(1);

    for (const item of RUBBING_ITEMS) {
      collected = markRubbingCollected(collected, item.id);
    }
    expect(isAllRubbingsCollected(collected)).toBe(true);
    expect(collected.length).toBe(RUBBING_ITEMS.length);
  });
});

describe('tengwangge viewpoints, time presets and fortune slips', () => {
  it('provides 3 time presets, 4 view presets and at least 8 fortune slips', () => {
    expect(TIME_PRESETS.map((t) => t.id)).toEqual(['day', 'dusk', 'night']);
    expect(VIEW_PRESETS.length).toBe(4);
    expect(FORTUNE_SLIPS.length).toBeGreaterThanOrEqual(8);

    const slip0 = drawFortuneSlip(0);
    const slipWrap = drawFortuneSlip(FORTUNE_SLIPS.length);
    expect(slip0.id).toBe(slipWrap.id);
    expect(drawFortuneSlip(-3).id).toBe(FORTUNE_SLIPS[3 % FORTUNE_SLIPS.length].id);
    const randomSlip = drawFortuneSlip();
    expect(FORTUNE_SLIPS.some((s) => s.id === randomSlip.id)).toBe(true);
  });

  it('handles non-finite fortune seeds and Infinity streaks defensively', () => {
    const nanSlip = drawFortuneSlip(Number.NaN);
    const infSlip = drawFortuneSlip(Number.POSITIVE_INFINITY);
    expect(FORTUNE_SLIPS).toContain(nanSlip);
    expect(FORTUNE_SLIPS).toContain(infSlip);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => '{"bestStreak":1e999,"currentStreak":1e999,"completedPoetryIds":["p"],"collectedRubbings":[]}',
      },
    });
    const loaded = loadTwgProgress();
    expect(loaded.bestStreak).toBe(0);
    expect(loaded.currentStreak).toBe(0);
    expect(loaded.completedPoetryIds).toEqual(['p']);
  });

  it('creates clean default progress state', () => {
    expect(defaultProgress()).toEqual({
      bestStreak: 0,
      currentStreak: 0,
      completedPoetryIds: [],
      collectedRubbings: [],
    });
  });
});
