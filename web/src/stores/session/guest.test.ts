import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentPack } from '../../game/contentTypes';
import { defaultGuestState, guestProgressForMerge, mergeGuestDefaults } from './guest';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

describe('guest state shaping', () => {
  const content = readContent();

  it('builds default-owned inventory from the content pack', () => {
    const state = defaultGuestState(content);
    expect(state.balance).toBe(0);
    expect(state.save.inventory.vehicles).toEqual(content.vehicles.filter((v) => v.is_default_owned).map((v) => v.id));
    expect(state.save.inventory.apartments).toEqual(content.apartments.filter((a) => a.is_default_owned).map((a) => a.id));
    expect(state.save.home.apartment_id).toBe(state.save.inventory.apartments[0]);
    expect(state.save.inventory.accessories).toEqual(['pack']);
    expect(state.save.settings.quality).toBe('auto');
    expect(state.discoveries).toEqual([]);
    expect(state.fishCatches).toEqual({});
  });

  it('returns fresh defaults when stored data is absent or null', () => {
    expect(mergeGuestDefaults(content, null)).toEqual(defaultGuestState(content));
  });

  it('backfills missing fields on legacy saves and migrates bestScore/fountainDate', () => {
    const base = defaultGuestState(content);
    const legacy = {
      ...base,
      balance: 123,
      bestScore: 77,
      fountainDate: '2026-12-20',
      quests: ['q_downstairs'],
    } as Record<string, unknown>;
    delete legacy.discoveries;
    delete legacy.fishCatches;
    delete legacy.eventDates;
    delete legacy.gameRounds;
    delete legacy.gameBest;

    const merged = mergeGuestDefaults(content, legacy as unknown as typeof base);
    expect(merged.balance).toBe(123);
    expect(merged.quests).toEqual(['q_downstairs']);
    expect(merged.discoveries).toEqual([]);
    expect(merged.fishCatches).toEqual({});
    expect(merged.eventDates).toEqual({ fountain: '2026-12-20' });
    expect(merged.gameRounds).toEqual({});
    expect(merged.gameBest.mg_breakfast).toBe(77);
    expect(merged.save.inventory.vehicles.length).toBeGreaterThan(0);
  });

  it('builds a merge payload with guest progress and default accessories', () => {
    expect(guestProgressForMerge(null)).toBeUndefined();
    const base = defaultGuestState(content);
    delete (base.save.inventory as Partial<typeof base.save.inventory>).accessories;
    base.balance = 55;
    base.quests = ['q_metroride'];
    base.stamps = ['stamp_tengwangge'];
    base.discoveries = ['lm_tengwangge'];
    base.fishCatches = { fish_carp: { count: 2, best_quality: 'perfect' } };
    base.save.lastLocation = { x: 100, z: 200, yaw: 0.5 };

    const payload = guestProgressForMerge(base)!;
    expect(payload.balance).toBe(55);
    expect(payload.quests).toEqual(['q_metroride']);
    expect(payload.stamps).toEqual(['stamp_tengwangge']);
    expect(payload.discoveries).toEqual(['lm_tengwangge']);
    expect(payload.accessories).toEqual(['pack']);
    expect(payload.fish_catches).toEqual({ fish_carp: { count: 2, best_quality: 'perfect' } });
    expect(payload.last_location).toEqual({ x: 100, z: 200, yaw: 0.5 });
    expect(typeof payload.best_score).toBe('number');
  });
});
