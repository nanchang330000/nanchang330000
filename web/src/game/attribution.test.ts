import { describe, expect, it } from 'vitest';
import { attributionCardLines, attributionLabel, attributionLines, attributionMapLines } from './attribution';

const full = {
  attribution: {
    osm: '地图数据来自 OpenStreetMap 贡献者',
    gba: '部分建筑高度与轮廓来自 GlobalBuildingAtlas LoD1（CC BY-NC 4.0，Technical University of Munich, zhu-xlab）',
    disclaimer: '网上南昌为本地文化互动项目，地图与位置为示意，非精确比例。',
  },
};

describe('attribution helpers', () => {
  it('lists map, GBA and disclaimer credits in order', () => {
    expect(attributionLines(full)).toEqual([full.attribution.osm, full.attribution.gba, full.attribution.disclaimer]);
    expect(attributionLabel(full)).toContain('GlobalBuildingAtlas LoD1');
  });

  it('keeps GBA credit and licence in the two-line share card footer', () => {
    const lines = attributionCardLines(full);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('OpenStreetMap');
    expect(lines[0]).toContain('GlobalBuildingAtlas LoD1');
    expect(lines[1]).toContain('CC BY-NC 4.0');
    expect(lines[1]).toContain('Technical University of Munich, zhu-xlab');
  });

  it('still renders legacy content that only has OSM credit', () => {
    const legacy = { attribution: { osm: 'OSM', disclaimer: '示意' } };
    expect(attributionLines(legacy)).toEqual(['OSM', '示意']);
    expect(attributionCardLines(legacy)).toHaveLength(1);
    expect(attributionMapLines(legacy, '8.8 × 7.2 km')).toEqual(['© OpenStreetMap 贡献者 · 8.8 × 7.2 km']);
  });

  it('adds the three-line GBA footer to the map canvas', () => {
    const lines = attributionMapLines(full);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('© OpenStreetMap 贡献者 · 8.8 × 7.2 km');
    expect(lines.join('\n')).toContain('CC BY-NC 4.0');
    expect(lines.join('\n')).toContain('Technical University of Munich, zhu-xlab');
  });

  it('does not invent credits when the content pack is absent', () => {
    expect(attributionLines(null)).toEqual([]);
    expect(attributionCardLines({ attribution: {} })).toEqual([]);
    expect(attributionMapLines(undefined)).toEqual([]);
  });
});
