import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  collectJournalSpots, JOURNAL_CHAPTERS, journalProgress, journalReward, journalTitleFor,
  nearestUndiscovered, preferredTitle, titleRank,
} from './journal';
import type { ContentPack } from './contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

describe('Nanchang field journal', () => {
  const content = readContent();
  const spots = collectJournalSpots(content);

  it('derives every map POI once and groups them into five chapters', () => {
    expect(spots.length).toBe(54);
    expect(new Set(spots.map((s) => s.id)).size).toBe(54);
    for (const s of spots) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.desc.length).toBeGreaterThan(0);
      expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
    }
    expect(spots.filter((s) => s.kind === 'bridge').every((s) => s.radius === 0)).toBe(true);
    expect(spots.filter((s) => s.kind !== 'bridge').every((s) => s.radius >= 16)).toBe(true);
    const progress = journalProgress(spots, []);
    expect(progress.total).toBe(54);
    expect(progress.chapters.map((c) => c.id)).toEqual(JOURNAL_CHAPTERS.map((c) => c.id));
    expect(Object.fromEntries(progress.chapters.map((c) => [c.id, c.total]))).toEqual({
      landmark: 12, street: 8, fire: 16, transit: 14, river: 4,
    });
  });

  it('tracks discovered counts per chapter and overall percent', () => {
    const discovered = ['lm_tengwangge', 'stamp_placeholder'].filter((id) => spots.some((s) => s.id === id));
    const some = ['lm_tengwangge', 'street_wanshougong', 'food_banfen', 'ms_qiushui'];
    const progress = journalProgress(spots, some);
    expect(progress.count).toBe(4);
    expect(progress.pct).toBe(Math.round((4 / 54) * 100));
    expect(progress.chapters.find((c) => c.id === 'landmark')?.count).toBe(1);
    expect(progress.chapters.find((c) => c.id === 'street')?.count).toBe(1);
    expect(progress.chapters.find((c) => c.id === 'fire')?.count).toBe(1);
    expect(progress.chapters.find((c) => c.id === 'transit')?.count).toBe(1);
    expect(discovered).toEqual(['lm_tengwangge']);
  });

  it('picks the nearest undiscovered spot and returns null once everything is recorded', () => {
    const home = content.apartments[0].spawn;
    const next = nearestUndiscovered(spots, [], home.x, home.z);
    expect(next).not.toBeNull();
    expect(['ms_qiushui', 'poi_bike_apt']).not.toContain(next!.spot.id);
    const all = spots.map((s) => s.id);
    expect(nearestUndiscovered(spots, all, home.x, home.z)).toBeNull();
    const exceptOne = all.filter((id) => id !== 'lm_nc_star');
    const last = nearestUndiscovered(spots, exceptOne, home.x, home.z);
    expect(last?.spot.id).toBe('lm_nc_star');
  });

  it('pays one reward per first visit and unlocks two milestone titles', () => {
    expect(journalReward(content)).toBe(5);
    expect(journalReward({ ...content, journal: { reward: 0, milestones: [] } })).toBe(0);
    expect(journalReward({ ...content, journal: { reward: Number.NaN, milestones: [] } })).toBe(5);
    expect(journalReward({ ...content, journal: { reward: Number.POSITIVE_INFINITY, milestones: [] } })).toBe(5);
    expect(journalReward({ ...content, journal: { reward: -3, milestones: [] } })).toBe(5);
    expect(journalTitleFor(0, 54, content)).toBeNull();
    expect(journalTitleFor(19, 54, content)).toBeNull();
    expect(journalTitleFor(20, 54, content)).toBe('title_city_walker');
    expect(journalTitleFor(53, 54, content)).toBe('title_city_walker');
    expect(journalTitleFor(54, 54, content)).toBe('title_city_atlas');
    const titleIds = new Set(content.titles.map((t) => t.id));
    for (const m of content.journal?.milestones ?? []) expect(titleIds.has(m.title_id)).toBe(true);
    expect(titleRank('title_new_resident')).toBe(0);
    expect(preferredTitle('title_new_resident', 'title_city_walker')).toBe('title_city_walker');
    expect(preferredTitle('title_new_nanchang', 'title_city_walker')).toBeNull();
    expect(preferredTitle('title_city_walker', 'title_city_atlas')).toBe('title_city_atlas');
    expect(preferredTitle('title_city_atlas', 'title_city_walker')).toBeNull();
    expect(preferredTitle('title_new_resident', null)).toBeNull();
  });
});
