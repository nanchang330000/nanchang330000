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

  it('ignores unknown journal spots without paying or recording them', async () => {
    const store = guestStore();
    const res = await store.discoverSpot('unknown_spot_id');
    expect(res).toEqual({ discovered: false, reward: 0 });
    expect(store.discoveries).toEqual([]);
    expect(store.balance).toBe(0);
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

describe('guest daily boundaries follow server-synced time', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  function guestStore(): ReturnType<typeof useSessionStore> {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    return store;
  }

  it('records guest minigame rounds on the server CST day even when the device clock differs', async () => {
    const store = guestStore();
    const serverDate = new Date('2030-01-02T12:00:00+08:00');
    store.serverOffsetMs = serverDate.getTime() - Date.now();
    await store.startMinigame('mg_riddle');
    await store.finishMinigame('mg_riddle', null, 100, []);
    expect(store.guest?.gameRounds.mg_riddle?.day).toBe('2030-01-02');
  });

  it('keys guest fountain attendance and fireworks attendance by server CST day', async () => {
    const store = guestStore();
    const serverDate = new Date('2030-01-05T20:31:00+08:00'); // Saturday fireworks window
    expect(serverDate.getUTCDay()).toBe(6);
    store.serverOffsetMs = serverDate.getTime() - Date.now();
    const fw = await store.attendEvent('ev_fireworks_sat');
    expect(fw.granted).toBe(true);
    expect(store.guest?.eventDates.ev_fireworks_sat).toBe('2030-01-05');
    const repeat = await store.attendEvent('ev_fireworks_sat');
    expect(repeat.granted).toBe(false);

    const noon = new Date('2030-01-05T12:00:00+08:00');
    store.serverOffsetMs = noon.getTime() - Date.now();
    await store.attendFountain();
    expect(store.guest?.fountainDate).toBe('2030-01-05');
    expect(store.guest?.eventDates.fountain).toBe('2030-01-05');
  });
});

describe('guest fountain event parity', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('grants stamp_qiushui and q_first_stamp and blocks a second claim via attendFountain', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.serverOffsetMs = new Date('2030-01-05T19:35:00+08:00').getTime() - Date.now();
    const economy = store.content.economy;

    const res = await store.attendEvent('ev_fountain_daily');
    expect(res.granted).toBe(true);
    expect(res.stamp_granted).toBe(true);
    expect(res.quest_completed).toBe('q_first_stamp');
    expect(res.reward).toBe(10 + economy.stamp_reward + economy.quest_rewards.q_first_stamp);
    expect(store.guest?.stamps).toContain('stamp_qiushui');
    expect(store.guest?.quests).toContain('q_first_stamp');
    expect(store.guest?.fountainDate).toBe('2030-01-05');

    const again = await store.attendEvent('ev_fountain_daily');
    expect(again.granted).toBe(false);
    const viaDedicated = await store.attendFountain();
    expect(viaDedicated.granted).toBe(false);
  });
});

describe('guest poem attempt persistence', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('persists attempts on failed and already-stamped passing runs', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    store.guest.stamps = ['stamp_tengwangge'];
    store.guest.quests = ['q_first_stamp'];
    const task = store.content!.landmark_tasks.find((t) => t.id === 'task_tengwangge_poem')!;
    const wrong = task.questions.map(() => -1);
    const right = task.questions.map((q) => q.answer_index);
    const persist = vi.spyOn(store, 'persistGuest');

    const failed = await store.readPoem(wrong);
    expect(failed.passed).toBe(false);
    expect(store.guest.poemAttempts).toBe(1);
    const passed = await store.readPoem(right);
    expect(passed.passed).toBe(true);
    expect(passed.stamp_granted).toBe(false);
    expect(store.guest.poemAttempts).toBe(2);
    expect(persist).toHaveBeenCalled();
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

describe('guest transit guards', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('rejects an unknown metro destination instead of throwing a TypeError', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = store.defaultGuestState();
    await expect(store.completeMetro('guest-ride', 'st_qiushui', 'st_missing', Date.now() - 20_000))
      .rejects.toThrow('站点不存在');
  });

  it('reports a missing guest save when completing a metro ride', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = null;
    const to = store.content.metro.rideable_segments[0].to;
    await expect(store.completeMetro('guest-ride', 'from', to, Date.now() - 20_000))
      .rejects.toThrow('游客存档缺失');
  });
});

describe('profile minigame guards', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('rejects a missing sessionId instead of falling back to the guest path', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.profile = { wallet: { balance: 0 } } as unknown as typeof store.profile;
    await expect(store.finishMinigame('mg_breakfast', null, 80, []))
      .rejects.toThrow('小游戏会话缺失');
  });
});

describe('guest poem guards', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('reports a missing poem task configuration instead of crashing', async () => {
    const store = useSessionStore();
    const content = readContent();
    store.content = { ...content, landmark_tasks: [] };
    store.guest = store.defaultGuestState();
    await expect(store.readPoem([0, 0, 0, 0, 0])).rejects.toThrow('诗词任务配置缺失');
  });
});

describe('guest economy guards', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('reports missing content instead of dereferencing null in attendFountain', async () => {
    const store = useSessionStore();
    store.content = null;
    store.guest = store.defaultGuestState();
    await expect(store.attendFountain()).rejects.toThrow('内容未加载');
  });

  it('reports missing guest save instead of dereferencing null in checkinAlumni', async () => {
    const store = useSessionStore();
    store.content = readContent();
    store.guest = null;
    await expect(store.checkinAlumni('uniform_1')).rejects.toThrow('游客存档缺失');
  });
});
