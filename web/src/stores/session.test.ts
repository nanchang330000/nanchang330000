import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { useSessionStore } from './session';
import { api } from '../api/client';
import { collectJournalSpots } from '../game/journal';
import type { ContentPack } from '../game/contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

describe('session store journal discoveries (guest)', () => {
  const content = readContent();
  const spots = collectJournalSpots(content);

  beforeEach(() => {
    setActivePinia(createPinia());
  });

  function guestStore(): ReturnType<typeof useSessionStore> {
    const store = useSessionStore();
    store.content = content;
    store.guest = store.defaultGuestState();
    return store;
  }

  it('pays the reward once per spot and ignores repeats', async () => {
    const store = guestStore();
    const first = await store.discoverSpot('lm_tengwangge');
    expect(first).toEqual({ discovered: true, reward: 5, unlockedTitle: undefined });
    expect(store.discoveries).toEqual(['lm_tengwangge']);
    expect(store.balance).toBe(5);

    const again = await store.discoverSpot('lm_tengwangge');
    expect(again).toEqual({ discovered: false, reward: 0 });
    expect(store.discoveries).toEqual(['lm_tengwangge']);
    expect(store.balance).toBe(5);
  });

  it('unlocks the milestone titles at 20 spots and at full collection', async () => {
    const store = guestStore();
    for (const s of spots.slice(0, 19)) {
      expect((await store.discoverSpot(s.id)).unlockedTitle).toBeUndefined();
    }
    const twentieth = await store.discoverSpot(spots[19].id);
    expect(twentieth.unlockedTitle).toBe('title_city_walker');
    expect(store.titleId).toBe('title_city_walker');

    for (const s of spots.slice(20, spots.length - 1)) await store.discoverSpot(s.id);
    const last = await store.discoverSpot(spots[spots.length - 1].id);
    expect(last.unlockedTitle).toBe('title_city_atlas');
    expect(store.titleId).toBe('title_city_atlas');
    expect(store.discoveries.length).toBe(spots.length);
    expect(store.balance).toBe(spots.length * 5);
  });

  it('backfills discoveries for older guest saves and forwards them when merging', () => {
    const store = guestStore();
    const base = store.defaultGuestState();
    const legacy: Record<string, unknown> = { ...base };
    delete legacy.discoveries;
    expect(store.mergeGuestDefaults(legacy as unknown as typeof base).discoveries).toEqual([]);
    expect(store.mergeGuestDefaults({ ...base, discoveries: ['lm_tengwangge'] }).discoveries).toEqual(['lm_tengwangge']);

    store.guest = { ...base, discoveries: ['lm_tengwangge', 'street_wanshougong'] };
    expect(store.guestProgressForMerge()?.discoveries).toEqual(['lm_tengwangge', 'street_wanshougong']);
  });
});

describe('journal discovery duplicate normalization', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('returns discovered=false for a server duplicate but still mirrors it locally', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.profile = {
      wallet: { balance: 10 }, discoveries: [], resident: { title_id: 'title_new_resident' },
    } as unknown as typeof store.profile;
    const spy = vi.spyOn(api, 'journalDiscover').mockResolvedValue({
      discovered: true, duplicate: true, spot_id: 'lm_tengwangge', reward: 0,
      wallet: { balance: 10 }, title_id: 'title_new_resident', title_changed: false,
    });
    const res = await store.discoverSpot('lm_tengwangge');
    expect(res).toEqual({ discovered: false, reward: 0, unlockedTitle: undefined });
    expect(store.profile?.discoveries).toEqual(['lm_tengwangge']);
    spy.mockRestore();
  });

  it('returns discovered=true for a first server discovery', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.profile = {
      wallet: { balance: 10 }, discoveries: [], resident: { title_id: 'title_new_resident' },
    } as unknown as typeof store.profile;
    const spy = vi.spyOn(api, 'journalDiscover').mockResolvedValue({
      discovered: true, duplicate: false, spot_id: 'lm_tengwangge', reward: 5,
      wallet: { balance: 15 }, title_id: 'title_new_resident', title_changed: false,
    });
    const res = await store.discoverSpot('lm_tengwangge');
    expect(res).toEqual({ discovered: true, reward: 5, unlockedTitle: undefined });
    expect(store.balance).toBe(15);
    expect(store.profile?.discoveries).toEqual(['lm_tengwangge']);
    spy.mockRestore();
  });
});

describe('guest stamp titles', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('promotes to title_new_nanchang on all MVP stamps without downgrading title_city_atlas', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.guest.stamps = store.content.stamps.filter((s) => s.unlocked_in_mvp).map((s) => s.id).slice(0, -1);
    store.guest.titleId = 'title_city_atlas';
    const last = store.content.stamps.filter((s) => s.unlocked_in_mvp).slice(-1)[0];
    store.localGrantStamp(last.id, 'test');
    expect(store.titleId).toBe('title_city_atlas');
  });

  it('still upgrades title_new_resident to title_new_nanchang on all MVP stamps', () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.guest.stamps = store.content.stamps.filter((s) => s.unlocked_in_mvp).map((s) => s.id).slice(0, -1);
    store.guest.titleId = 'title_new_resident';
    const last = store.content.stamps.filter((s) => s.unlocked_in_mvp).slice(-1)[0];
    store.localGrantStamp(last.id, 'test');
    expect(store.titleId).toBe('title_new_nanchang');
  });
});

describe('logged-in poem wallet apply', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('applies the returned wallet balance exactly once', async () => {
    const store = useSessionStore();
    store.profile = { wallet: { balance: 0 } } as unknown as typeof store.profile;
    const poem = vi.spyOn(api, 'poem').mockResolvedValue({
      correct: 3, passed: false, stamp_granted: false, reward: 0, wallet: { balance: 123 },
    });
    const applyWallet = vi.spyOn(store, 'applyWallet');
    await store.readPoem([0, 0, 0, 0, 0]);
    expect(poem).toHaveBeenCalledTimes(1);
    expect(applyWallet).toHaveBeenCalledTimes(1);
    expect(applyWallet).toHaveBeenCalledWith(123);
    expect(store.profile?.wallet.balance).toBe(123);
    poem.mockRestore();
  });
});

describe('guest fountain attendance persistence', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('persists the reward and date even when the fountain stamp is already owned', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.guest.stamps = ['stamp_qiushui'];
    store.guest.quests = ['q_first_stamp'];
    store.guest.balance = 100;
    const persist = vi.spyOn(store, 'persistGuest');

    const res = await store.attendFountain();
    expect(res.granted).toBe(true);
    expect(res.stamp_granted).toBe(false);
    expect(store.balance).toBe(100 + store.content!.economy.fountain_daily.reward);
    expect(store.guest.fountainDate).not.toBe('');
    expect(persist).toHaveBeenCalled();

    const again = await store.attendFountain();
    expect(again.granted).toBe(false);
    expect(again.reward).toBe(0);
  });
});

describe('guest teleport coin cost', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('charges teleport_cost from guest balance and rejects when balance is too low', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.guest.balance = 25;

    const first = await store.payTeleport('lm_tengwangge', 4100, 2380);
    expect(first).toEqual({ cost: 10, balance: 15 });
    expect(store.balance).toBe(15);

    await store.payTeleport('lm_tengwangge', 4100, 2380);
    expect(store.balance).toBe(5);

    await expect(store.payTeleport('lm_tengwangge', 4100, 2380)).rejects.toThrow('insufficient');
    expect(store.balance).toBe(5);
  });
});
