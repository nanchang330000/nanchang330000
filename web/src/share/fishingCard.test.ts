import { describe, expect, it } from 'vitest';
import { fishingCardFileName, fishingHotspotNote, fishingSummary, type FishingCardData } from './fishingCard';

const sample: FishingCardData = {
  spotId: 'fish_tengwangge',
  spotName: '滕王阁夜钓台',
  nickname: '夜钓人',
  score: 100,
  grade: 'S',
  catches: [
    { name: '赣江鲤鱼', quality: 'perfect' },
    { name: '赣江鲫鱼', quality: 'good' },
    { name: '赣江鳊鱼', quality: 'ok' },
    { name: '翘嘴鲌', quality: 'miss' },
    { name: '赣江鳜鱼', quality: 'perfect' },
  ],
  hotspotApplied: true,
  hotspotMultiplier: 1.5,
};

describe('fishing share card helpers', () => {
  it('builds safe file names for the fishing report', () => {
    expect(fishingCardFileName('fish_tengwangge')).toBe('nanchang-fishing-fish_tengwangge.png');
    expect(fishingCardFileName(' ../坏/名字 ')).toBe('nanchang-fishing-card.png');
    expect(fishingCardFileName()).toBe('nanchang-fishing-card.png');
  });

  it('summarises score, grade and caught fish', () => {
    expect(fishingSummary(sample)).toBe('100 分 · S 级 · 上鱼 4/5');
    expect(fishingSummary({ ...sample, catches: sample.catches.map((c) => ({ ...c, quality: 'miss' as const })) })).toBe('100 分 · S 级 · 上鱼 0/5');
  });

  it('shows the hotspot note only when applied', () => {
    expect(fishingHotspotNote(sample)).toBe('夜钓热点 ×1.5');
    expect(fishingHotspotNote({ ...sample, hotspotApplied: false })).toBe('');
  });
});
