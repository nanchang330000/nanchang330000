// Quests, stamps, journal discoveries and title upsells. Each flow keeps both the
// server path (logged-in player) and the local path (guest) in one place.
import { api } from '../../api/client';
import { collectJournalSpots, journalProgress, journalReward, journalTitleFor, preferredTitle } from '../../game/journal';
import type { SessionDeps } from './types';

export interface StampResult {
  granted: boolean;
  reward: number;
  wallet: { balance: number };
  title_id: string;
  quest_completed?: string;
}

/** Guest-only quest completion: credits the reward locally and persists the guest save. */
export function localCompleteQuest(deps: SessionDeps, id: string): { reward: number } | null {
  const { content, guest } = deps;
  if (!content || !guest) return null;
  if (guest.quests.includes(id)) return null;
  const quest = content.quests.find((q) => q.id === id);
  const reward = content.economy.quest_rewards[id] ?? quest?.reward ?? 0;
  guest.quests.push(id);
  guest.balance += reward;
  deps.track('quest_completed', { quest_id: id });
  void deps.persistGuest();
  return { reward };
}

/** Guest-only stamp grant: pays the stamp reward, chains `q_first_stamp` and the MVP title. */
export function localGrantStamp(deps: SessionDeps, stampId: string, source: string): StampResult {
  const { content, guest } = deps;
  const base: StampResult = { granted: false, reward: 0, wallet: { balance: deps.balance }, title_id: deps.titleId };
  if (!content || !guest) return base;
  if (guest.stamps.includes(stampId)) return base;
  const st = content.stamps.find((s) => s.id === stampId);
  if (!st || !st.unlocked_in_mvp) return base;
  guest.stamps.push(stampId);
  let reward = content.economy.stamp_reward;
  guest.balance += reward;
  let questCompleted: string | undefined;
  if (!guest.quests.includes('q_first_stamp')) {
    const q = localCompleteQuest(deps, 'q_first_stamp');
    if (q) { reward += q.reward; questCompleted = 'q_first_stamp'; }
  }
  const mvp = content.stamps.filter((s) => s.unlocked_in_mvp).map((s) => s.id);
  if (mvp.every((id) => guest.stamps.includes(id))) {
    // Never downgrade a higher title (e.g. title_city_atlas from the journal).
    const nextTitle = preferredTitle(guest.titleId, 'title_new_nanchang');
    if (nextTitle) {
      guest.titleId = nextTitle;
      deps.track('title_changed', { title_id: nextTitle });
    }
  }
  deps.track('stamp_granted', { stamp_id: stampId, source });
  void deps.persistGuest();
  return { granted: true, reward, wallet: { balance: guest.balance }, title_id: guest.titleId, quest_completed: questCompleted };
}

/** Guest-only journal discovery: pays the reward once and unlocks milestone titles. */
export function guestDiscoverSpot(
  deps: SessionDeps,
  spotId: string,
): { discovered: boolean; reward: number; unlockedTitle?: string } {
  const { content, guest } = deps;
  if (!content || !guest) return { discovered: false, reward: 0 };
  if (!guest.discoveries) guest.discoveries = [];
  if (guest.discoveries.includes(spotId)) return { discovered: false, reward: 0 };
  const spots = collectJournalSpots(content, deps.manifest ?? undefined);
  if (!spots.some((s) => s.id === spotId)) return { discovered: false, reward: 0 };
  guest.discoveries.push(spotId);
  const reward = journalReward(content);
  guest.balance += reward;
  let unlockedTitle: string | undefined;
  const progress = journalProgress(spots, guest.discoveries);
  const candidate = journalTitleFor(progress.count, progress.total, content);
  const nextTitle = preferredTitle(guest.titleId, candidate);
  if (nextTitle) {
    guest.titleId = nextTitle;
    unlockedTitle = nextTitle;
    deps.track('title_changed', { title_id: nextTitle });
  }
  void deps.persistGuest();
  deps.track('journal_discovered', { spot_id: spotId, reward });
  return { discovered: true, reward, unlockedTitle };
}

export async function completeDownstairs(deps: SessionDeps): Promise<{ reward: number } | null> {
  if (deps.quests.includes('q_downstairs')) return null;
  if (deps.profile) {
    const res = await api.completeQuest('q_downstairs');
    deps.applyWallet(res.wallet.balance);
    if (res.completed) deps.applyQuest('q_downstairs');
    return { reward: res.reward };
  }
  return localCompleteQuest(deps, 'q_downstairs');
}

export async function grantStamp(deps: SessionDeps, stampId: string, source: string): Promise<StampResult> {
  if (deps.profile) {
    const res = await api.grantStamp(stampId, source);
    deps.applyWallet(res.wallet.balance);
    if (res.granted) deps.applyStamp(stampId);
    if (res.title_id) deps.applyTitle(res.title_id);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    return res;
  }
  return localGrantStamp(deps, stampId, source);
}

/**
 * Record a first visit to a journal spot. Returns discovered=false on a local duplicate or any
 * network error so the engine can retry later; never throws.
 */
export async function discoverSpot(
  deps: SessionDeps,
  spotId: string,
): Promise<{ discovered: boolean; reward: number; unlockedTitle?: string }> {
  if (!spotId || deps.discoveries.includes(spotId)) return { discovered: false, reward: 0 };
  const profile = deps.profile;
  if (profile) {
    try {
      const res = await api.journalDiscover(spotId);
      deps.applyWallet(res.wallet.balance);
      // `duplicate` means the server already has this spot; mirror it locally so the engine stops retrying.
      if (res.discovered || res.duplicate) {
        if (!profile.discoveries) profile.discoveries = [];
        if (!profile.discoveries.includes(spotId)) profile.discoveries.push(spotId);
      }
      if (res.title_changed && res.title_id) deps.applyTitle(res.title_id);
      // The server acknowledges known spots with duplicate=true; only a first
      // discovery should surface a toast/reward in the engine.
      return {
        discovered: res.discovered && !res.duplicate,
        reward: res.reward,
        unlockedTitle: res.title_changed ? res.title_id : undefined,
      };
    } catch {
      return { discovered: false, reward: 0 };
    }
  }
  return guestDiscoverSpot(deps, spotId);
}
